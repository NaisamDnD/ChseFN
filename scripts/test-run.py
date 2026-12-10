"""Full Kaani Cup rehearsal against the live site and Discord.

Seeds 20 fake duos, posts a lobby code, plays 6 games (standings screenshot after each),
announces the champions and MVP, then waits for you to check Discord and cleans everything up.

Run from the repo root:  python scripts/test-run.py
Needs ADMIN_PASSWORD and DISCORD_BOT_TOKEN in .dev.vars, and wrangler logged in.
"""
import argparse
import json
import random
import re
import subprocess
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = "https://chsefn.nrgnaisam.workers.dev"
DISCORD = "https://discord.com/api/v10"
BOT_USER_ID = "1580161611870634026"
GAMES = 6
TEAM_NAMES = [
    "Island Kings", "Reef Raiders", "Atoll Snipers", "Male Mavericks", "Lagoon Legends",
    "Coral Crushers", "Wave Riders", "Dhoni Squad", "Tuna Titans", "Sandbar Sharks",
    "Monsoon Mob", "Palm Phantoms", "Blue Hole Boys", "Hulhu Hunters", "Addu Aces",
    "Laamu Lords", "Boduberu Beats", "Sunset Snipers", "Tide Breakers", "Manta Mafia",
]
# Fake Discord ids sit far below real snowflakes, so they never collide with real players.
FAKE_ID_BASE = 9000

vars_text = (ROOT / ".dev.vars").read_text()
env = dict(re.findall(r'^(\w+)="?(.*?)"?\s*$', vars_text, re.M))
WRANGLER_CONFIG = json.loads(re.sub(r"^\s*//.*$", "", (ROOT / "wrangler.jsonc").read_text(), flags=re.M))["vars"]
CHANNELS = [WRANGLER_CONFIG[k] for k in (
    "DISCORD_LOBBY_CHANNEL_ID", "DISCORD_LEADERBOARD_CHANNEL_ID", "DISCORD_ANNOUNCEMENTS_CHANNEL_ID")]


def http(url, method="GET", body=None, headers=None):
    req = urllib.request.Request(
        url, method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Content-Type": "application/json", "User-Agent": "kaani-test-run", **(headers or {})})
    with urllib.request.urlopen(req, timeout=120) as res:
        raw = res.read()
        return json.loads(raw) if raw else None


def site(path, method="GET", body=None):
    return http(SITE + path, method, body, {"Authorization": f"Bearer {env['ADMIN_PASSWORD']}"})


def discord(path, method="GET"):
    return http(DISCORD + path, method, headers={"Authorization": f"Bot {env['DISCORD_BOT_TOKEN']}"})


def d1(sql):
    subprocess.run(f'npx wrangler d1 execute chsefn --remote --command "{sql}"',
                   cwd=ROOT, shell=True, check=True, capture_output=True)


def snowflake_now():
    return (int(time.time() * 1000) - 1420070400000) << 22


def seed_teams():
    rows = ",".join(
        f"('{name}','TestP{i}a','TestP{i}b','test{i}a','{FAKE_ID_BASE + i * 2}',"
        f"'test{i}b','{FAKE_ID_BASE + i * 2 + 1}','2026-01-01T00:00:00Z')"
        for i, name in enumerate(TEAM_NAMES, 1))
    d1("INSERT INTO teams (name,player1,player2,discord1,discord1_id,discord2,discord2_id,created_at) VALUES " + rows)


def play_games(teams, gap):
    rng = random.Random()
    for game in range(1, GAMES + 1):
        order = rng.sample(teams, len(teams))
        body = {"results": [{"teamId": t["id"], "placement": i + 1, "kills": rng.randint(0, 12)}
                            for i, t in enumerate(order)]}
        if game == GAMES:
            body["winnerSkins"] = ["Peely", "Jonesy The First"]
            body["mvp"] = {"teamId": order[0]["id"], "player": 1, "skin": "Fishstick"}
        print(f"Game {game}: {site(f'/api/admin/games/{game}', 'PUT', body)}")
        top = site("/api/leaderboard")["leaderboard"][:3]
        print("   top 3:", ", ".join(f"{r['name']} {r['points']}" for r in top))
        if game < GAMES:
            # Browser Rendering refuses screenshots launched seconds apart on the free plan.
            time.sleep(gap)


def clean_up(since):
    d1("DELETE FROM results; DELETE FROM teams WHERE discord1 LIKE 'test%'")
    deleted = 0
    for channel in CHANNELS:
        for msg in discord(f"/channels/{channel}/messages?limit=50&after={since}"):
            if msg["author"]["id"] == BOT_USER_ID:
                discord(f"/channels/{channel}/messages/{msg['id']}", "DELETE")
                deleted += 1
                time.sleep(0.5)
    print(f"Removed the fake teams and results, and deleted {deleted} test posts from Discord.")


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--gap", type=int, default=70, help="seconds between games (default 70)")
    args = parser.parse_args()

    if site("/api/admin/teams")["teams"]:
        raise SystemExit("Teams are already registered. Refusing to run so real signups are never touched.")

    since = snowflake_now()
    try:
        seed_teams()
        teams = site("/api/admin/teams")["teams"]
        print(f"Seeded {len(teams)} fake teams.")
        print("Lobby code:", site("/api/admin/lobby", "POST", {"game": 1, "code": "TESTRUN"}))
        play_games(teams, args.gap)
        input("\nDone. Check Discord and the site, then press Enter to clean up... ")
    finally:
        clean_up(since)


if __name__ == "__main__":
    main()
