using System.Diagnostics;
using System.Text.Json;

namespace Jellyfin.Plugin.LibraryStatistics.Services;

/// <summary>Reads MKVToolNix's input track IDs for command previews.</summary>
public static class MkvLanguageInspector
{
    /// <summary>Identifies the tracks in a scanned MKV without changing it.</summary>
    public static async Task<MkvLanguageInspection> InspectAsync(string path, CancellationToken cancellationToken)
    {
        if (!Path.IsPathFullyQualified(path) || !Path.GetExtension(path).Equals(".mkv", StringComparison.OrdinalIgnoreCase))
        {
            throw new ArgumentException("The scanned item is not a local MKV file.", nameof(path));
        }

        if (!File.Exists(path))
        {
            throw new FileNotFoundException("The MKV is not accessible at its scanned path.");
        }

        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(20));
        using var process = new Process
        {
            StartInfo = new ProcessStartInfo("mkvmerge")
            {
                ArgumentList = { "-J", path },
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true
            }
        };

        try
        {
            process.Start();
        }
        catch (System.ComponentModel.Win32Exception ex)
        {
            throw new InvalidOperationException("mkvmerge is not installed in the Jellyfin container or is not on PATH.", ex);
        }

        try
        {
            Task<string> output = process.StandardOutput.ReadToEndAsync(timeout.Token);
            Task<string> error = process.StandardError.ReadToEndAsync(timeout.Token);
            await process.WaitForExitAsync(timeout.Token).ConfigureAwait(false);
            string json = await output.ConfigureAwait(false);
            string stderr = await error.ConfigureAwait(false);
            if (process.ExitCode != 0)
            {
                throw new InvalidOperationException("mkvmerge could not inspect this MKV: " + stderr.Trim());
            }

            return Parse(json, path);
        }
        catch (OperationCanceledException)
        {
            if (!process.HasExited) process.Kill(entireProcessTree: true);
            if (cancellationToken.IsCancellationRequested) throw;
            throw new InvalidOperationException("mkvmerge took too long to inspect this MKV.");
        }
    }

    internal static MkvLanguageInspection Parse(string json, string path)
    {
        using JsonDocument document = JsonDocument.Parse(json);
        JsonElement root = document.RootElement;
        if (!root.TryGetProperty("container", out JsonElement container)
            || !container.TryGetProperty("type", out JsonElement containerType)
            || !string.Equals(containerType.GetString(), "Matroska", StringComparison.OrdinalIgnoreCase))
        {
            throw new InvalidOperationException("mkvmerge did not identify a Matroska file.");
        }

        List<MkvLanguageTrack> tracks = [];
        foreach (JsonElement track in root.GetProperty("tracks").EnumerateArray())
        {
            string type = track.GetProperty("type").GetString() ?? string.Empty;
            if (type is not ("audio" or "subtitles")) continue;
            JsonElement properties = track.GetProperty("properties");
            string language = properties.TryGetProperty("language_ietf", out JsonElement ietf) && ietf.ValueKind == JsonValueKind.String
                ? ietf.GetString() ?? string.Empty
                : properties.TryGetProperty("language", out JsonElement legacy) && legacy.ValueKind == JsonValueKind.String ? legacy.GetString() ?? string.Empty : string.Empty;
            if (!string.IsNullOrEmpty(language) && !language.Equals("und", StringComparison.OrdinalIgnoreCase)) continue;
            tracks.Add(new MkvLanguageTrack
            {
                Id = track.GetProperty("id").GetInt32(),
                Type = type == "subtitles" ? "Subtitle" : "Audio",
                Codec = track.TryGetProperty("codec", out JsonElement codec) ? codec.GetString() ?? string.Empty : string.Empty,
                Name = properties.TryGetProperty("track_name", out JsonElement name) ? name.GetString() ?? string.Empty : string.Empty
            });
        }

        string directory = Path.GetDirectoryName(path) ?? string.Empty;
        string stem = Path.GetFileNameWithoutExtension(path);
        string outputPath = Path.Combine(directory, stem + ".language-fixed.mkv");
        for (int index = 2; File.Exists(outputPath); index++)
        {
            outputPath = Path.Combine(directory, stem + ".language-fixed-" + index + ".mkv");
        }

        return new MkvLanguageInspection { Path = path, OutputPath = outputPath, Tracks = tracks };
    }
}

/// <summary>Input and output paths with unidentified embedded tracks.</summary>
public sealed class MkvLanguageInspection
{
    public string Path { get; set; } = string.Empty;
    public string OutputPath { get; set; } = string.Empty;
    public List<MkvLanguageTrack> Tracks { get; set; } = [];
}

/// <summary>An unidentified audio or subtitle track from mkvmerge identification.</summary>
public sealed class MkvLanguageTrack
{
    public int Id { get; set; }
    public string Type { get; set; } = string.Empty;
    public string Codec { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
}
