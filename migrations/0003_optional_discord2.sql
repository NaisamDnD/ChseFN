-- Player 2's Discord becomes optional. SQLite can't relax NOT NULL in place, so both tables are
-- rebuilt; results move to a table pointing at teams_new first so dropping teams cascades nothing.
CREATE TABLE teams_new (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  player1 TEXT NOT NULL,
  player2 TEXT NOT NULL,
  discord1 TEXT NOT NULL,
  discord1_id TEXT NOT NULL UNIQUE,
  discord2 TEXT,
  discord2_id TEXT UNIQUE,
  created_at TEXT NOT NULL
);
INSERT INTO teams_new SELECT id, name, player1, player2, discord1, discord1_id, discord2, discord2_id, created_at FROM teams;

CREATE TABLE results_new (
  game INTEGER NOT NULL,
  team_id INTEGER NOT NULL REFERENCES teams_new(id) ON DELETE CASCADE,
  placement INTEGER NOT NULL,
  kills INTEGER NOT NULL,
  PRIMARY KEY (game, team_id)
);
INSERT INTO results_new SELECT game, team_id, placement, kills FROM results;

DROP TABLE results;
DROP TABLE teams;
ALTER TABLE teams_new RENAME TO teams;
ALTER TABLE results_new RENAME TO results;
