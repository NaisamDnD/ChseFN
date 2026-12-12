const TEAM_COLUMNS =
  'id, name, player1, player2, discord1, discord1_id AS discord1Id, discord2, discord2_id AS discord2Id, created_at AS createdAt, reserve';

export function createDb(d1) {
  function mapTeamRow(row) {
    return {
      id: row.id,
      name: row.name,
      player1: row.player1,
      player2: row.player2,
      discord1: row.discord1,
      discord1Id: row.discord1Id,
      discord2: row.discord2,
      discord2Id: row.discord2Id,
      createdAt: row.createdAt,
      reserve: Boolean(row.reserve),
    };
  }

  return {
    async addTeam({
      name,
      player1,
      player2,
      discord1,
      discord1Id,
      discord2,
      discord2Id,
      reserve = false,
    }) {
      const createdAt = new Date().toISOString();
      const info = await d1
        .prepare(
          `INSERT INTO teams (name, player1, player2, discord1, discord1_id, discord2, discord2_id, created_at, reserve)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          name,
          player1,
          player2,
          discord1,
          discord1Id,
          discord2,
          discord2Id,
          createdAt,
          reserve ? 1 : 0
        )
        .run();

      return {
        id: Number(info.meta.last_row_id),
        name,
        player1,
        player2,
        discord1,
        discord1Id,
        discord2,
        discord2Id,
        createdAt,
        reserve,
      };
    },

    async getTeam(id) {
      const { results } = await d1
        .prepare(
          `SELECT ${TEAM_COLUMNS}
           FROM teams
           WHERE id = ?`
        )
        .bind(id)
        .all();

      return results[0] ? mapTeamRow(results[0]) : null;
    },

    // Teams in the tournament; the waitlist comes from listReserves.
    async listTeams() {
      const { results } = await d1
        .prepare(`SELECT ${TEAM_COLUMNS} FROM teams WHERE reserve = 0 ORDER BY id ASC`)
        .all();
      return results.map(mapTeamRow);
    },

    async listReserves() {
      const { results } = await d1
        .prepare(`SELECT ${TEAM_COLUMNS} FROM teams WHERE reserve = 1 ORDER BY id ASC`)
        .all();
      return results.map(mapTeamRow);
    },

    // One statement, so two slots opening at once never promote the same reserve.
    async promoteReserve() {
      const { results } = await d1
        .prepare(
          `UPDATE teams SET reserve = 0
           WHERE id = (SELECT id FROM teams WHERE reserve = 1 ORDER BY id LIMIT 1)
           RETURNING ${TEAM_COLUMNS}`
        )
        .all();
      return results[0] ? mapTeamRow(results[0]) : null;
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

    async replaceScheduledPosts(posts) {
      await d1.batch([
        d1.prepare('DELETE FROM scheduled_posts'),
        ...posts.map((post) =>
          d1
            .prepare('INSERT INTO scheduled_posts (channel_id, send_at, content) VALUES (?, ?, ?)')
            .bind(post.channelId, post.sendAt, post.content)
        ),
      ]);
    },

    // Deleting and returning in one statement means overlapping cron runs never send a post twice.
    async takeDuePosts(nowUnix) {
      const { results } = await d1
        .prepare(
          `DELETE FROM scheduled_posts WHERE send_at <= ?
           RETURNING channel_id AS channelId, send_at AS sendAt, content`
        )
        .bind(nowUnix)
        .all();
      return results.sort((a, b) => a.sendAt - b.sendAt);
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
