// Speicher: Versionen, Konflikte und viele Änderungen gleichzeitig. Postgres nur, wenn ORBIT_TEST_DATABASE_URL gesetzt ist.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { EMPTY_SYNC } from '../../src/lib/sync/data';
import { createTodo } from '../src/orbit';
import { memoryStore, pgStore, update, type Store } from '../src/store';

async function exercise(store: Store) {
  const start = await store.read();
  const first = createTodo(start.data, { title: 'Eins', category: 'Schule' }).data;
  const v1 = await store.write(start.version, first);
  assert.equal(v1, start.version + 1);
  assert.equal(await store.write(start.version, EMPTY_SYNC), null, 'alte Version wird abgelehnt');

  // Zehn Änderungen gleichzeitig, wie Claude und App durcheinander: keine geht verloren.
  await Promise.all(
    Array.from({ length: 10 }, (_, i) => update(store, (data) => ({ data: createTodo(data, { title: `Nr ${i}`, category: 'Schule' }).data, result: null }))),
  );
  // Die App speichert dazwischen (andere Version): update versucht es mit dem neuen Stand noch einmal.
  const mid = await store.read();
  let sneaked = false;
  const racing: Store = {
    ...store,
    async read() {
      const state = await store.read();
      if (!sneaked) {
        sneaked = true;
        await store.write(state.version, createTodo(state.data, { title: 'Von der App', category: 'Privat' }).data);
      }
      return state;
    },
  };
  await update(racing, (data) => ({ data: createTodo(data, { title: 'Von Claude', category: 'Privat' }).data, result: null }));
  const titles = Object.values((await store.read()).data.tasks).map((t) => t.title);
  assert.ok(titles.includes('Von der App') && titles.includes('Von Claude'));
  assert.equal((await store.read()).version, mid.version + 2);

  const end = await store.read();
  assert.equal(end.version, start.version + 13);
  assert.equal(Object.keys(end.data.tasks).length, Object.keys(start.data.tasks).length + 13);
  assert.equal(Object.values(end.data.tags).filter((t) => t.name === 'Schule').length, 1);
}

test('Speicher im Speicher', async () => {
  await exercise(await memoryStore());
});

test('Speicher in einer Datei überlebt einen Neustart', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orbit-'));
  try {
    const file = join(dir, 'orbit.data.json');
    const store = await memoryStore(file);
    await exercise(store);
    await store.close();
    const again = await memoryStore(file);
    assert.equal((await again.read()).version, 13);
    assert.equal((await again.read()).id, (await store.read()).id, 'gleiche Kennung nach dem Neustart');
    assert.notEqual((await (await memoryStore()).read()).id, (await store.read()).id, 'neue Datenbank, neue Kennung');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Speicher in Postgres', { skip: !process.env.ORBIT_TEST_DATABASE_URL && 'ORBIT_TEST_DATABASE_URL fehlt' }, async () => {
  const store = pgStore(process.env.ORBIT_TEST_DATABASE_URL!);
  try {
    await exercise(store);
    const { id } = await store.read();
    await exercise(store);
    assert.equal((await store.read()).id, id);
  } finally {
    await store.close();
  }
});
