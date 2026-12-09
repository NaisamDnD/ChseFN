export function createDb(d1) {
  return {
    async addTeam({ name, player1, player2, discord }) {
      const createdAt = new Date().toISOString();
      const info = await d1
        .prepare(
          `INSERT INTO teams (name, player1, player2, discord, created_at)
           VALUES (?, ?, ?, ?, ?)`
        )
        .bind(name, player1, player2, discord, createdAt)
        .run();

      return {
        id: Number(info.meta.last_row_id),
        name,
        player1,
        player2,
        discord,
        createdAt,
      };
    },

    async listTeams() {
      const { results } = await d1
        .prepare(
          `SELECT id, name, player1, player2, discord, created_at AS createdAt
           FROM teams
           ORDER BY id ASC`
        )
        .all();

      return results.map((row) => ({
        id: row.id,
        name: row.name,
        player1: row.player1,
        player2: row.player2,
        discord: row.discord,
        createdAt: row.createdAt,
      }));
    },

    async deleteTeam(id) {
      const info = await d1
        .prepare('DELETE FROM teams WHERE id = ?')
        .bind(id)
        .run();
      return (info.meta?.changes ?? 0) > 0;
    },

    async replaceGameResults(game, rows) {
      const statements = [
        d1.prepare('DELETE FROM results WHERE game = ?').bind(game),
        ...rows.map((row) =>
          d1
            .prepare(
              `INSERT INTO results (game, team_id, placement, kills)
               VALUES (?, ?, ?, ?)`
            )
            .bind(game, row.teamId, row.placement, row.kills)
        ),
      ];
      await d1.batch(statements);
    },

    async listResults() {
      const { results } = await d1
        .prepare(
          `SELECT game, team_id AS teamId, placement, kills
           FROM results
           ORDER BY game ASC, placement ASC, team_id ASC`
        )
        .all();

      return results.map((row) => ({
        game: row.game,
        teamId: row.teamId,
        placement: row.placement,
        kills: row.kills,
      }));
    },
  };
}
