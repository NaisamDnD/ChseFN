import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const MIGRATIONS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'migrations'
);

export function createFakeD1() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');

  const migrationFiles = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of migrationFiles) {
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    sqlite.exec(sql);
  }

  function makeStatement(sql, params = []) {
    return {
      _sql: sql,
      _params: params,
      bind(...nextParams) {
        return makeStatement(sql, nextParams);
      },
      async run() {
        const info = sqlite.prepare(sql).run(...params);
        return {
          success: true,
          results: [],
          meta: {
            changes: Number(info.changes),
            last_row_id: Number(info.lastInsertRowid),
          },
        };
      },
      async all() {
        const rows = sqlite.prepare(sql).all(...params);
        return {
          success: true,
          results: rows,
          meta: {},
        };
      },
    };
  }

  return {
    prepare(sql) {
      return makeStatement(sql);
    },

    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const outputs = [];
        for (const stmt of statements) {
          const isRead = /^\s*(SELECT|PRAGMA|WITH)\b/i.test(stmt._sql);
          if (isRead) {
            outputs.push(await stmt.all());
          } else {
            outputs.push(await stmt.run());
          }
        }
        sqlite.exec('COMMIT');
        return outputs;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },

    close() {
      sqlite.close();
    },
  };
}
