using Jellyfin.Plugin.LibraryStatistics.Services;
using Xunit;

namespace Jellyfin.Plugin.LibraryStatistics.Tests;

public sealed class MkvLanguageInspectorTests
{
    [Fact]
    public void Parse_UsesMkvmergeIdsForUnidentifiedAudioAndSubtitles()
    {
        const string json = """
            {
              "container": { "type": "Matroska" },
              "tracks": [
                { "id": 0, "type": "video", "properties": { "language": "und" } },
                { "id": 1, "type": "audio", "codec": "AAC", "properties": { "language": "und", "track_name": "Main" } },
                { "id": 4, "type": "audio", "properties": { "language_ietf": "de-DE", "language": "ger" } },
                { "id": 8, "type": "subtitles", "codec": "SubRip/SRT", "properties": { "language_ietf": "und" } }
              ]
            }
            """;

        string path = Path.Combine(Path.GetTempPath(), "film.mkv");
        MkvLanguageInspection result = MkvLanguageInspector.Parse(json, path);

        Assert.Equal([1, 8], result.Tracks.Select(track => track.Id));
        Assert.Equal(["Audio", "Subtitle"], result.Tracks.Select(track => track.Type));
        Assert.Equal("Main", result.Tracks[0].Name);
        Assert.Equal(Path.Combine(Path.GetTempPath(), "language-fixed"), result.OutputDirectory);
        Assert.Equal(Path.Combine(Path.GetTempPath(), "language-fixed", "film.mkv"), result.OutputPath);
    }

    [Fact]
    public void Parse_RejectsOtherContainers()
    {
        Assert.Throws<InvalidOperationException>(() => MkvLanguageInspector.Parse(
            """{"container":{"type":"MPEG-4"},"tracks":[]}""", "film.mkv"));
    }
}
