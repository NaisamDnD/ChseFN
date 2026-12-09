-- Recreates results and teams for per-player Discord verification; drops any existing rows.
DROP TABLE IF EXISTS results;
DROP TABLE IF EXISTS teams;

CREATE TABLE teams (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  player1 TEXT NOT NULL,
  player2 TEXT NOT NULL,
  discord1 TEXT NOT NULL,
  discord1_id TEXT NOT NULL UNIQUE,
  discord2 TEXT NOT NULL,
  discord2_id TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE TABLE results (
  game INTEGER NOT NULL,
  team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  placement INTEGER NOT NULL,
  kills INTEGER NOT NULL,
  PRIMARY KEY (game, team_id)
);
