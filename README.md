<div align="center">
  <img src="images/icon.png" alt="Library Statistics" width="128" />
  <h1>Library Statistics for Jellyfin (Proof of Concept)</h1>
  <p>Library storage, media-format statistics and merged-version duplicate analysis.</p>
</div>

> [!CAUTION]
> **This is a proof of concept, written with AI.** It is provided for testing, with no
> guarantee of support, bug fixes or troubleshooting. Test it before relying on it on a
> production server.

Library Statistics scans the media already indexed by Jellyfin and turns its stored
MediaInfo into a compact dashboard. It is read-only: it does not modify library items,
media files, watch history or merged versions.

The scope and dashboard are based on the library-analysis part of
[Jellyfin Helper](https://github.com/JellyPlugins/jellyfin-helper), without its cleanup,
recommendation, discovery, Arr/Seerr or web-client modification features.

## What it shows

- Jellyfin Helper-style category cards for movies, TV shows, music, trickplay, subtitles
  and all measured files.
- A storage-distribution bar and per-library table for video, audio, subtitles, images,
  trickplay, metadata and other sidecar files.
- Per-library or whole-server donut charts for containers, detailed resolution tiers,
  video codecs, video and music audio codecs, bitrate tiers, dynamic range, and audio and
  subtitle languages.
- Expandable format rows that reveal the exact matching file paths.
- A cumulative storage and media-file timeline built from Jellyfin's indexed media dates.
- Scrollable Largest and Latest views for movies and aggregate series storage.
- Movies and series episodes that Jellyfin has grouped as multiple merged versions.
- The exact indexed path, container, size, runtime and video/audio/subtitle MediaInfo for
  every version.
- The latest completed scan after a Jellyfin restart.
- Fast background scans with visible phase and percentage progress. The normal scan uses
  Jellyfin's index; a separate full storage scan also measures images, metadata,
  subtitles and trickplay.
- Persistent duplicate review states. Any result can be marked allowed, and an optional
  rule automatically allows exactly one 4K plus one 1080p version.
- Series-level expandable duplicate groups with one-click approval for all duplicate
  episodes in a series, plus a confirmed reset for all manual review decisions.
- A folder audit for allowed movie versions that still share the same parent folder.
- A language audit grouped by exact audio or subtitle language sets, with German plus
  the inferred original language as the normal combination and dedicated expandable
  views for single or unidentified languages.
- Russian-only and Russian plus any additional language are also treated as standard.
- For an MKV with unidentified embedded audio or subtitles, **Fix MKV language** runs
  `mkvmerge -J` in the Jellyfin container, shows its track IDs, and generates a command
  with the full source and output paths. German, English and Russian are first in the
  language picker. The command creates a new file and is never run automatically;
  MKVToolNix must be installed in the container and the media path must be accessible.
  The command creates a `language-fixed` subfolder beside the source MKV and writes
  the new MKV there with the original filename. It stops if that output already exists.
  The Copy button uses the browser clipboard when available and falls back to selecting
  the command for copying on Jellyfin pages served over HTTP.
- **Scan season MKVs** and **Scan series MKVs** inspect every indexed MKV in that scope,
  including episodes hidden by language filters. Non-MKV episodes are reported and
  skipped. At most three MKVs are inspected at a time. After all files have been
  inspected, set a language for every unidentified
  track using the bulk audio/subtitle selectors or per-file choices, then copy the
  full-path commands. Each command creates its source folder's `language-fixed`
  subfolder and keeps the original filename. If any file cannot be inspected, the
  batch command is withheld.
- A separate resolution-availability audit for titles without a 1080p version, with
  4K-only, 1080p-only, 720p-only, lower-quality, unknown and mixed-quality filters.
- Closed-by-default language, resolution, series, season and collection groups, with
  close-all controls and one-click allowance for either an exact heading or a nested group.
- Open audit groups remain open after a review update. Group approvals are reversible,
  and checkboxes allow several visible items to be approved or returned to review together.
- Folder-root approval batches a whole Movies or Series root rather than an individual
  movie or show folder; for example, an episode below `Series/The Mentalist/Season 01`
  is assigned to the `Series` folder scope.
- Persistent language and resolution exceptions that return to review when the indexed
  language metadata or physical version set changes.
- Matching episodes are grouped by a whole series when every episode has the same
  language or quality properties. Mixed series fall back to matching full or partial
  seasons, including Specials, while movies use matching subsets of their TMDb collection.
  Each matching group can be allowed in one action.
- A separate view for ambiguous multipart episodes.

## Merged-version duplicates

The duplicate view starts with Jellyfin's merged media sources, then also finds separate
Jellyfin items using metadata detected by Jellyfin. Movies match by IMDb/TMDb/TVDb ID or,
when those IDs are absent, by title and year. Episodes require the series identity,
Jellyfin's parent-season number, episode number and episode title. When either coordinate
is missing, the item is eligible only through Jellyfin's own merged media sources and is
not cross-matched to a separate item.

File and folder names are never duplicate criteria. Paths are used only to verify that a
metadata match represents distinct physical versions and to show where those versions
are stored.

A result is listed only when the matched items resolve to two or more distinct media paths.
Series are checked per episode and displayed under the series title. When Jellyfin returns
the same merged set through each underlying item, the plugin normalizes the paths so the
group and its statistics are counted only once.

Results can be filtered by media type, library, title, episode or path.
Enable **Only Jellyfin merged versions** to exclude the additional provider-ID and
title-based duplicate matches.

Review decisions are stored in an atomically replaced state database with automatic
backup recovery. A decision applies only to the exact version set that was reviewed;
adding or replacing a version returns the group to review. Paths identify the version
set but are never used to decide whether two items are duplicates.

## Configuration

Open **Dashboard → Plugins → Library Statistics**.

- Use **Settings** to exclude libraries from scans.
- Select the circular scan button at the top to refresh the dashboard.
- Use **Run full storage scan** in Settings when sidecar and trickplay totals also need to
  be refreshed.
- Use **Duplicates** to compare merged and separately indexed duplicate versions, toggle
  the exact 4K + 1080p allowance, and show or hide synchronized MediaInfo panels. Alternate
  Jellyfin series entries with the same provider identity are combined into one series block.
- Use **Folder audit** to find allowed movie versions that should be moved into separate
  folders.
- Use **Languages** to group files by their exact audio or subtitle languages, find
  unidentified tracks, and allow intentional German-only or other exceptions. The
  original language is inferred from an explicitly named original track, the default
  non-German track, or the first known non-German track, in that order. Movies are the
  default media type; Russian-only and Russian combinations are standard. Use the folder
  selector or item checkboxes to review many entries in one update.
- Use **Resolution** to audit titles by their available resolution versions. Its default
  view hides titles that have the normal 1080p option, and a separate filter finds titles
  without 4K. Movies are the default media type. Exact quality sets such as **Only 4K**
  are collapsible and use the same series, season and collection hierarchy. Folder and
  selected-item batch review are available here as well.
- Use **Media formats** to switch the format-distribution charts between the whole server
  and one library. These charts include only movies and episodes, so music, theme audio
  and generic video extras do not affect the container or format breakdowns.

Exclusions are stored by Jellyfin virtual-folder ID, so renaming a library does not include
it again accidentally.

Language, resolution and total-runtime audits include only Jellyfin movies and episodes.
Season-zero specials remain included; generic videos such as featurettes and
behind-the-scenes material are excluded.

## Install from the plugin repository

Add this URL in **Dashboard → Plugins → Repositories**:

```text
https://raw.githubusercontent.com/ch-bauer/jellyfin-plugin-library-statistics/main/manifest.json
```

Install **Library Statistics** from the catalogue and restart Jellyfin.

## Manual install

Download the latest zip from
[Releases](https://github.com/ch-bauer/jellyfin-plugin-library-statistics/releases), extract
it into its own folder inside Jellyfin's `plugins` directory, and restart the server.

Common plugin directories are `/config/plugins/` in the official Docker image and
`%ProgramData%\Jellyfin\Server\plugins\` on Windows.

## Build

Requires the .NET 9 SDK.

```powershell
./build.ps1
```

The script runs the test suite and creates `dist/library-statistics_1.3.0.14.zip`.

GitHub Actions restores, builds, tests and retains an artifact for every push and pull
request. Pushing a matching `v*` tag builds the minimal Jellyfin zip, creates the GitHub
release, calculates its MD5 and updates `manifest.json` automatically.

## Compatibility

- Jellyfin **10.11.11**
- .NET 9

## License

GPL-3.0-or-later — see [LICENSE](LICENSE).
