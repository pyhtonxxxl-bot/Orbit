// Wo der Server die Orbit-Daten aufhebt: in Postgres (auf Render über DATABASE_URL), zum Ausprobieren im Speicher
// oder in einer Datei. Es gibt genau einen Stand mit einer Versionsnummer; gespeichert wird nur, wenn die Version noch
// stimmt. So überschreibt nie ein Gerät, was ein anderes oder Claude inzwischen geändert hat.

import { randomUUID } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';

import pg from 'pg';

import { EMPTY_SYNC, parseSyncData, type SyncData } from '../../src/lib/sync/data';

/**
 * `id` bleibt für eine Datenbank immer gleich. Ändert es sich (die kostenlose Datenbank ist abgelaufen und neu angelegt),
 * weiß die App, dass der leere Stand kein „alles gelöscht“ ist, und legt nur zusammen.
 */
export type State = { id: string; version: number; data: SyncData; updatedAt: string | null };

export interface Store {
  read(): Promise<State>;
  /** Speichert, wenn noch `baseVersion` gilt, und gibt die neue Version zurück; sonst `null`. */
  write(baseVersion: number, data: SyncData): Promise<number | null>;
  close(): Promise<void>;
}

// Änderungen über diesen Server (Claude) laufen nacheinander, damit sie sich nicht gegenseitig ausbremsen.
const queues = new WeakMap<Store, Promise<unknown>>();
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Lesen, ändern, speichern in einem Zug. Kommt etwas dazwischen (die App gleicht gerade ab), wird es mit dem neuen
 * Stand nach einer kurzen Pause noch einmal versucht. `fn` gibt neue Daten zurück oder keine, wenn sich nichts ändert.
 */
export function update<T>(store: Store, fn: (data: SyncData) => { data?: SyncData; result: T }): Promise<T> {
  const run = (queues.get(store) ?? Promise.resolve()).catch(() => {}).then(async () => {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      if (attempt) await pause(Math.random() * 40 * 2 ** Math.min(attempt, 4));
      const { version, data } = await store.read();
      const { data: next, result } = fn(data);
      if (!next) return result;
      if ((await store.write(version, next)) !== null) return result;
    }
    throw new Error('Zu viele gleichzeitige Änderungen, bitte gleich noch einmal versuchen.');
  });
  queues.set(store, run);
  return run;
}

// ---------------------------------------------------------------------------------------------
// Postgres

const SETUP = `
CREATE TABLE IF NOT EXISTS orbit_state (
  id smallint PRIMARY KEY,
  store_id text NOT NULL,
  version integer NOT NULL,
  data json NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO orbit_state (id, store_id, version, data) VALUES (1, $2, 0, $1::json) ON CONFLICT (id) DO NOTHING;
`;

export function pgStore(connectionString: string): Store {
  const pool = new pg.Pool({ connectionString, max: 3, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 15_000 });
  pool.on('error', (error) => console.error('Datenbank:', error.message));
  // Tabelle beim ersten Zugriff anlegen. Klappt es nicht (Datenbank startet noch), beim nächsten Mal erneut.
  let ready: Promise<void> | null = null;
  const setup = () => {
    ready ??= (async () => {
      const client = await pool.connect();
      try {
        // Zwei Befehle mit Parameter gehen nicht in einem Aufruf.
        const [create, insert] = SETUP.trim().split(';\n');
        await client.query(create);
        await client.query(insert, [JSON.stringify(EMPTY_SYNC), randomUUID()]);
      } finally {
        client.release();
      }
    })().catch((error: unknown) => {
      ready = null;
      throw error;
    });
    return ready;
  };

  return {
    async read() {
      await setup();
      const { rows } = await pool.query<{ store_id: string; version: number; data: unknown; updated_at: Date }>(
        'SELECT store_id, version, data, updated_at FROM orbit_state WHERE id = 1',
      );
      const row = rows[0];
      if (!row) throw new Error('orbit_state ist leer.');
      return { id: row.store_id, version: row.version, data: parseSyncData(row.data), updatedAt: row.updated_at.toISOString() };
    },
    async write(baseVersion, data) {
      await setup();
      const { rows } = await pool.query<{ version: number }>(
        'UPDATE orbit_state SET data = $1::json, version = version + 1, updated_at = now() WHERE id = 1 AND version = $2 RETURNING version',
        [JSON.stringify(data), baseVersion],
      );
      return rows[0]?.version ?? null;
    },
    close: () => pool.end(),
  };
}

// ---------------------------------------------------------------------------------------------
// Speicher oder Datei (zum Ausprobieren auf dem eigenen Rechner)

export async function memoryStore(file?: string): Promise<Store> {
  let state: State = { id: randomUUID(), version: 0, data: EMPTY_SYNC, updatedAt: null };
  if (file) {
    try {
      const saved = JSON.parse(await readFile(file, 'utf8')) as Partial<State>;
      state = {
        id: typeof saved.id === 'string' && saved.id ? saved.id : state.id,
        version: typeof saved.version === 'number' ? saved.version : 0,
        data: parseSyncData(saved.data),
        updatedAt: typeof saved.updatedAt === 'string' ? saved.updatedAt : null,
      };
    } catch {}
  }
  let writing = Promise.resolve();
  return {
    async read() {
      return state;
    },
    async write(baseVersion, data) {
      if (baseVersion !== state.version) return null;
      state = { id: state.id, version: state.version + 1, data, updatedAt: new Date().toISOString() };
      if (file) {
        const raw = JSON.stringify(state);
        writing = writing.catch(() => {}).then(async () => {
          await writeFile(`${file}.tmp`, raw);
          await rename(`${file}.tmp`, file);
        });
        await writing;
      }
      return state.version;
    },
    async close() {
      await writing;
    },
  };
}
