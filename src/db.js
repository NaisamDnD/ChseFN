import { DatabaseSync } from 'node:sqlite';

export function createDb(dbPath) {
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS teams (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      player1 TEXT NOT NULL,
      player2 TEXT NOT NULL,
      discord TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS results (
      game INTEGER NOT NULL,
      team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      placement INTEGER NOT NULL,
      kills INTEGER NOT NULL,
      PRIMARY KEY (game, team_id)
    );
  `);

  const insertTeamStmt = db.prepare(`
    INSERT INTO teams (name, player1, player2, discord, created_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  const selectTeamsStmt = db.prepare(`
    SELECT id, name, player1, player2, discord, created_at AS createdAt
    FROM teams
    ORDER BY id ASC
  `);
  const deleteTeamStmt = db.prepare('DELETE FROM teams WHERE id = ?');
  const deleteGameResultsStmt = db.prepare('DELETE FROM results WHERE game = ?');
  const insertResultStmt = db.prepare(`
    INSERT INTO results (game, team_id, placement, kills)
    VALUES (?, ?, ?, ?)
  `);
  const selectResultsStmt = db.prepare(`
    SELECT game, team_id AS teamId, placement, kills
    FROM results
    ORDER BY game ASC, placement ASC, team_id ASC
  `);

  function inTransaction(fn) {
    db.exec('BEGIN');
    try {
      const value = fn();
      db.exec('COMMIT');
      return value;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  return {
    addTeam({ name, player1, player2, discord }) {
      const createdAt = new Date().toISOString();
      const info = insertTeamStmt.run(name, player1, player2, discord, createdAt);
      return {
        id: Number(info.lastInsertRowid),
        name,
        player1,
        player2,
        discord,
        createdAt,
      };
    },

    listTeams() {
      return selectTeamsStmt.all().map((row) => ({
        id: row.id,
        name: row.name,
        player1: row.player1,
        player2: row.player2,
        discord: row.discord,
        createdAt: row.createdAt,
      }));
    },

    deleteTeam(id) {
      const info = deleteTeamStmt.run(id);
      return info.changes > 0;
    },

    replaceGameResults(game, rows) {
      inTransaction(() => {
        deleteGameResultsStmt.run(game);
        for (const row of rows) {
          insertResultStmt.run(game, row.teamId, row.placement, row.kills);
        }
      });
    },

    listResults() {
      return selectResultsStmt.all().map((row) => ({
        game: row.game,
        teamId: row.teamId,
        placement: row.placement,
        kills: row.kills,
      }));
    },

    close() {
      db.close();
    },
  };
}
