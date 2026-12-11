// Reads a Fortnite .replay and writes a results page in FNPR's HTML format,
// so the admin "Import" upload (src/fnpr.js) accepts it unchanged.
// Usage: kaani-replay [path-to.replay]   (default: newest replay in Fortnite's Demos folder)
using System.Net;
using System.Text;
using FortniteReplayReader;
using Unreal.Core.Models.Enums;

Console.OutputEncoding = Encoding.UTF8;
var replayPath = args.Length > 0 ? args[0] : NewestReplay();
Console.WriteLine($"Reading {replayPath}");
var replay = new ReplayReader(parseMode: ParseMode.Normal).ReadReplay(replayPath);

var players = replay.PlayerData?.ToList() ?? [];
var teams = (replay.TeamData ?? []).OrderBy(t => t.Placement ?? int.MaxValue).ToList();
var teamSize = teams.Count == 0 ? 1 : teams.Max(t => players.Count(p => p.TeamIndex == t.TeamIndex));
var title = $"Replay analysis {Path.GetFileNameWithoutExtension(replayPath)}";

var html = new StringBuilder();
html.Append($"<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>{Enc(title)}</title><style>")
    .Append("body{font-family:system-ui,sans-serif;background:#0d1117;color:#e6e9ef;margin:24px}table{border-collapse:collapse}")
    .Append("th,td{border:1px solid #2a3140;padding:4px 10px;white-space:nowrap;font-size:13px}th{background:#161b26}")
    .Append("tr.mine td{background:#3a1d1d}td.bot{color:#8a93a6}code{color:#5cc8ff}</style></head><body>")
    .Append($"<h1>{Enc(title)}</h1>")
    .Append($"<p>Mode: <b>{Enc(replay.GameData.CurrentPlaylist ?? "-")}</b></p>")
    .Append($"<p>SessionID: <code>{Enc(replay.GameData.GameSessionId ?? "-")}</code></p>")
    .Append("<table><thead><tr><th>Place</th><th>Elims</th>");
for (var i = 1; i <= teamSize; i++) html.Append($"<th>Player {i}</th>");
html.Append("</tr></thead><tbody>");

foreach (var team in teams)
{
    var members = players.Where(p => p.TeamIndex == team.TeamIndex).ToList();
    var kills = team.TeamKills ?? (uint)members.Sum(p => p.Kills ?? 0);
    html.Append(members.Any(p => p.IsReplayOwner) ? "<tr class=\"mine\">" : "<tr>")
        .Append($"<td>{(team.Placement?.ToString() ?? "-")}</td><td>{kills}</td>");
    foreach (var p in members)
    {
        // Same cell format FNPR uses: "(kills) name" for players, bare name with class="bot" for bots.
        var name = Enc(p.PlayerName ?? p.EpicId ?? "unknown");
        html.Append(p.IsBot ? $"<td class=\"bot\">{name}</td>" : $"<td>({p.Kills ?? 0}) {name}</td>");
    }
    for (var i = members.Count; i < teamSize; i++) html.Append("<td></td>");
    html.Append("</tr>");
}
html.Append("</tbody></table><p style=\"color:#8a93a6\">Made with kaani-replay (FortniteReplayReader)</p></body></html>");

var outPath = Path.Combine(
    Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads",
    Path.GetFileNameWithoutExtension(replayPath) + ".html");
File.WriteAllText(outPath, html.ToString(), new UTF8Encoding(false));

Console.WriteLine($"{teams.Count} teams, {players.Count} players. Top 3:");
foreach (var t in teams.Take(3))
    Console.WriteLine($"  #{t.Placement}: {string.Join(" & ", players.Where(p => p.TeamIndex == t.TeamIndex).Select(p => p.PlayerName))}");
if (teams.Any(t => t.Placement is null))
    Console.WriteLine("Warning: some teams have no placement. Was the recording stopped before the match ended?");
Console.WriteLine($"Saved {outPath}. Upload it in /admin under Import.");
// Double-clicked (no arguments): keep the window open so the summary can be read.
if (args.Length == 0)
{
    Console.WriteLine("Press Enter to close.");
    Console.ReadLine();
}

static string Enc(string s) => WebUtility.HtmlEncode(s);

static string NewestReplay()
{
    var demos = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "FortniteGame", "Saved", "Demos");
    return new DirectoryInfo(demos).GetFiles("*.replay").MaxBy(f => f.LastWriteTimeUtc)?.FullName
        ?? throw new FileNotFoundException($"No .replay files in {demos}");
}
