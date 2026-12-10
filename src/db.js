const TEAM_SELECT = `
  SELECT id, name, player1, player2, discord1, discord1_id AS discord1Id,
         discord2, discord2_id AS discord2Id, created_at AS createdAt
  FROM teams
`;

const TEAM_INSERT_FIELDS = [
  ['name', 'name'],
  ['player1', 'player1'],
  ['player2', 'player2'],
  ['discord1', 'discord1'],
  ['discord1_id', 'discord1Id'],
  ['discord2', 'discord2'],
  ['discord2_id', 'discord2Id'],
  ['created_at', 'createdAt'],
];

const TEAM_INSERT_SQL = `INSERT INTO teams (${TEAM_INSERT_FIELDS.map(([col]) => col).join(', ')}) VALUES (${TEAM_INSERT_FIELDS.map(() => '?').join(', ')})`;

export function publicTeam({ id, name, player1, player2 }) {
  return { id, name, player1, player2 };
}

export function createDb(d1) {
  return {
    async addTeam(team) {
      const record = { ...team, createdAt: new Date().toISOString() };
      const values = TEAM_INSERT_FIELDS.map(([, key]) => record[key]);
      const info = await d1.prepare(TEAM_INSERT_SQL).bind(...values).run();
      return { id: Number(info.meta.last_row_id), ...record };
    },

    async getTeam(id) {
      const { results } = await d1
        .prepare(`${TEAM_SELECT} WHERE id = ?`)
        .bind(id)
        .all();
      return results[0] ? { ...results[0] } : null;
    },

    async listTeams() {
      const { results } = await d1
        .prepare(`${TEAM_SELECT} ORDER BY id ASC`)
        .all();
      return results.map((row) => ({ ...row }));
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
      return results.map((row) => ({ ...row }));
    },
  };
}
