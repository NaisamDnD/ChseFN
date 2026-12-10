"""Full Kaani Cup rehearsal against the live site and Discord.

Fills the free slots with fake duos, posts a lobby code, plays 6 games (standings screenshot
after each), announces the champions and MVP, checks the lobby reminders arrived, then waits
for you to check Discord and cleans everything up.

Also covers teammates without Discord: every other fake duo has none, and the champion duo
(which wins every game) is one of them, with its teammate as MVP. So the champion post should
tag one player and name the other, and the MVP post should have no tag.

Real teams stay registered, always place last with 0 kills, and are never deleted.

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
from datetime import datetime

ROOT = Path(__file__).resolve().parent.parent
SITE = "https://chsefn.nrgnaisam.workers.dev"
DISCORD = "https://discord.com/api/v10"
BOT_USER_ID = "1580161611870634026"
GAMES = 6
MAX_TEAMS = 20
REMINDERS = ["5 minutes left", "1 minute left", "is live"]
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


def seed_teams(count):
    def teammate(i):
        # Odd-numbered duos have no teammate Discord; team 1 is the champion.
        return "NULL,NULL" if i % 2 else f"'test{i}b','{FAKE_ID_BASE + i * 2 + 1}'"
    rows = ",".join(
        f"('{name}','TestP{i}a','TestP{i}b','test{i}a','{FAKE_ID_BASE + i * 2}',"
        f"{teammate(i)},'2026-01-01T00:00:00Z')"
        for i, name in enumerate(TEAM_NAMES[:count], 1))
    d1("INSERT INTO teams (name,player1,player2,discord1,discord1_id,discord2,discord2_id,created_at) VALUES " + rows)


def play_games(fake, real, gap):
    rng = random.Random()
    champion, others = fake[0], fake[1:]
    for game in range(1, GAMES + 1):
        order = [champion] + rng.sample(others, len(others)) + real
        body = {"results": [{"teamId": t["id"], "placement": i + 1,
                             "kills": 0 if t in real else 12 if t is champion else rng.randint(0, 12)}
                            for i, t in enumerate(order)]}
        if game == GAMES:
            body["winnerSkins"] = ["Peely", "Jonesy The First"]
            body["mvp"] = {"teamId": champion["id"], "player": 2, "skin": "Fishstick"}
        print(f"Game {game}: {site(f'/api/admin/games/{game}', 'PUT', body)}")
        top = site("/api/leaderboard")["leaderboard"][:3]
        print("   top 3:", ", ".join(f"{r['name']} {r['points']}" for r in top))
        if game < GAMES:
            # Browser Rendering refuses screenshots launched seconds apart on the free plan.
            time.sleep(gap)


def check_reminders(start_unix, since):
    wait = start_unix + 90 - time.time()
    if wait > 0:
        print(f"Waiting {int(wait)}s for the lobby reminders (game goes live at "
              f"{datetime.fromtimestamp(start_unix):%H:%M:%S})...")
        time.sleep(wait)
    posts = [m["content"] for m in discord(f"/channels/{CHANNELS[0]}/messages?limit=50&after={since}")
             if m["author"]["id"] == BOT_USER_ID]
    for reminder in REMINDERS:
        print(f"   {'PASS' if any(reminder in p for p in posts) else 'FAIL'}  reminder '{reminder}'")


def check_final_posts(since, champion):
    posts = [m["content"] for m in discord(f"/channels/{CHANNELS[2]}/messages?limit=50&after={since}")
             if m["author"]["id"] == BOT_USER_ID]
    champ = next((p for p in posts if "Champions:" in p), "")
    mvp = next((p for p in posts if "MVP:" in p), "")
    print(f"   {'PASS' if champion['player2'] in champ and f'<@{champion['discord1Id']}>' in champ else 'FAIL'}"
          "  champion post tags the signer and names the teammate")
    print(f"   {'PASS' if mvp and '<@' not in mvp.replace('<@&', '') else 'FAIL'}  MVP post has no tag")


def clean_up(since):
    d1("DELETE FROM results; DELETE FROM scheduled_posts; DELETE FROM teams WHERE discord1 LIKE 'test%'")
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

    existing = site("/api/admin/teams")
    if existing["results"]:
        raise SystemExit("Game results already exist. Refusing to run, because cleanup deletes all results.")
    real = existing["teams"]

    since = snowflake_now()
    try:
        seed_teams(MAX_TEAMS - len(real))
        fake = [t for t in site("/api/admin/teams")["teams"] if t["discord1"].startswith("test")]
        print(f"Seeded {len(fake)} fake teams alongside {len(real)} real team(s).")
        lobby = site("/api/admin/lobby", "POST", {"game": 1, "code": "TESTRUN"})
        print("Lobby code:", lobby)
        play_games(fake, real, args.gap)
        print("Checking the new features:")
        check_final_posts(since, fake[0])
        check_reminders(lobby["startUnix"], since)
        input("\nDone. Check Discord and the site, then press Enter to clean up... ")
    finally:
        clean_up(since)


if __name__ == "__main__":
    main()
