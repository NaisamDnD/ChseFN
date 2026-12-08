import { DatabaseSync } from 'node:sqlite';

export function createDb(dbPath) {
  const db = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS teams (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      players JSON NOT NULL
    );

    CREATE TABLE IF NOT EXISTS results (
      game INTEGER NOT NULL,
      team_id TEXT NOT NULL,
      placement INTEGER NOT NULL,
      kills INTEGER NOT NULL,
      source TEXT NOT NULL CHECK (source IN ('yunite', 'admin')),
      PRIMARY KEY (game, team_id, source)
    );
  `);

  const deleteAllTeamsStmt = db.prepare('DELETE FROM teams');
  const insertTeamStmt = db.prepare(
    'INSERT INTO teams (id, name, players) VALUES (?, ?, ?)'
  );
  const upsertResultStmt = db.prepare(`
    INSERT INTO results (game, team_id, placement, kills, source)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (game, team_id, source) DO UPDATE SET
      placement = excluded.placement,
      kills = excluded.kills
  `);
  const deleteAdminStmt = db.prepare(
    "DELETE FROM results WHERE game = ? AND team_id = ? AND source = 'admin'"
  );
  const selectTeamsStmt = db.prepare(
    'SELECT id, name, players FROM teams ORDER BY name COLLATE NOCASE, id'
  );
  const selectEffectiveResultsStmt = db.prepare(`
    SELECT r.game, r.team_id AS teamId, r.placement, r.kills, r.source
    FROM results r
    WHERE r.source = 'admin'
       OR NOT EXISTS (
         SELECT 1 FROM results a
         WHERE a.game = r.game AND a.team_id = r.team_id AND a.source = 'admin'
       )
    ORDER BY r.game ASC, r.placement ASC, r.team_id ASC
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
    replaceTeams(list) {
      inTransaction(() => {
        deleteAllTeamsStmt.run();
        for (const team of list) {
          insertTeamStmt.run(
            String(team.id),
            String(team.name),
            JSON.stringify(team.players ?? [])
          );
        }
      });
    },

    upsertResults(list, source) {
      inTransaction(() => {
        for (const row of list) {
          upsertResultStmt.run(
            row.game,
            String(row.teamId),
            row.placement,
            row.kills,
            source
          );
        }
      });
    },

    deleteAdminResult(game, teamId) {
      const info = deleteAdminStmt.run(game, String(teamId));
      return info.changes > 0;
    },

    listTeams() {
      return selectTeamsStmt.all().map((row) => ({
        id: row.id,
        name: row.name,
        players: JSON.parse(row.players),
      }));
    },

    listResults() {
      return selectEffectiveResultsStmt.all().map((row) => ({
        game: row.game,
        teamId: row.teamId,
        placement: row.placement,
        kills: row.kills,
        source: row.source,
      }));
    },

    close() {
      db.close();
    },
  };
}
