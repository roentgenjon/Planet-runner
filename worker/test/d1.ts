/**
 * Minimaler D1-Ersatz auf Basis von node:sqlite (nur für Tests): führt die echten Migrationen aus,
 * damit die API-Tests gegen dasselbe Schema laufen wie in Produktion.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

type Param = string | number | null;

class Statement {
  params: Param[] = [];
  readonly db: DatabaseSync;
  readonly sql: string;

  constructor(db: DatabaseSync, sql: string) {
    this.db = db;
    this.sql = sql;
  }

  bind(...params: Param[]): this {
    this.params = params;
    return this;
  }

  async first<T>(): Promise<T | null> {
    return (this.db.prepare(this.sql).get(...this.params) as T | undefined) ?? null;
  }

  async all<T>(): Promise<{ results: T[]; meta: Record<string, number> }> {
    return { results: this.db.prepare(this.sql).all(...this.params) as T[], meta: {} };
  }

  async run(): Promise<{ results: never[]; meta: { changes: number; last_row_id: number } }> {
    const r = this.db.prepare(this.sql).run(...this.params);
    return { results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
}

export function createDb(): D1Database {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  const dir = new URL('../migrations/', import.meta.url);
  for (const file of readdirSync(dir).sort()) db.exec(readFileSync(new URL(file, dir), 'utf8'));
  const fake = {
    prepare: (sql: string) => new Statement(db, sql),
    async batch(statements: Statement[]) {
      db.exec('BEGIN');
      try {
        const out = [];
        for (const s of statements) {
          const sql = s.sql;
          const isRead = /^\s*select/i.test(sql);
          out.push(isRead ? await s.all() : await s.run());
        }
        db.exec('COMMIT');
        return out;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
  return fake as unknown as D1Database;
}
