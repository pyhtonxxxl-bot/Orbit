// Zusammenführen und Austauschformat (aus der App, src/lib/sync).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { dedupeTags, fromSyncData, parseSyncData, toSyncData, type SyncData } from '../../src/lib/sync/data';
import { deepEqual, merge3 } from '../../src/lib/sync/merge';
import type { TaskMap } from '../../src/lib/tasks';

const tasks: TaskMap = {
  '2026-12-07': [
    { id: 'a', title: 'Mathe', done: false, createdAt: 1, tags: ['schule'], due: '2026-12-09', log: { '2026-12-07': { done: true } } },
    { id: 'b', title: 'Einkaufen', done: true, createdAt: 2 },
  ],
  '2026-12-08': [{ id: 'c', title: 'Referat', done: false, createdAt: 3, on: ['2026-12-08'] }],
};
const habits = [{ id: 'h', title: 'Lesen', createdAt: 1, done: ['2026-12-06'], days: [0, 2, 4] }];
const tags = [
  { id: 'schule', name: 'Schule' },
  { id: 'privat', name: 'Privat' },
];

test('Hin und zurück ändert nichts', () => {
  const data = toSyncData(tasks, habits, tags);
  const back = fromSyncData(data);
  assert.deepEqual(back.tasks, tasks);
  assert.deepEqual(back.habits, habits);
  assert.deepEqual(back.tags, tags);
  assert.deepEqual(parseSyncData(JSON.parse(JSON.stringify(data))), data);
});

test('Unbrauchbares fällt beim Prüfen weg', () => {
  const data = parseSyncData({
    tasks: { x: { id: 'x', title: 'ok', done: false, createdAt: 1, start: '2026-12-07', order: 0 }, y: { id: 'y', title: 1 }, z: { id: 'other', title: 't', done: false, start: '2026-12-07', order: 0 } },
    habits: { h: { id: 'h', title: 'Lesen', done: 'nein', order: 0 } },
    tags: [1, 2],
  });
  assert.deepEqual(Object.keys(data.tasks), ['x']);
  assert.deepEqual(data.habits, {});
  assert.deepEqual(data.tags, {});
});

test('deepEqual achtet nicht auf die Reihenfolge der Felder', () => {
  assert.ok(deepEqual({ a: 1, b: [1, { c: 2, d: 3 }] }, { b: [1, { d: 3, c: 2 }], a: 1 }));
  assert.ok(!deepEqual({ a: [1, 2] }, { a: [2, 1] }));
});

const base = toSyncData(tasks, habits, tags);
const edit = (fn: (d: SyncData) => void): SyncData => {
  const copy = structuredClone(base);
  fn(copy);
  return copy;
};

test('Änderungen von beiden Seiten an verschiedenen Einträgen kommen beide durch', () => {
  const local = edit((d) => {
    d.tasks.b.title = 'Einkaufen gehen';
  });
  const remote = edit((d) => {
    d.tasks.z = { id: 'z', title: 'Von Claude', done: false, createdAt: 9, start: '2026-12-09', order: 0 };
  });
  const merged = merge3(base, local, remote) as SyncData;
  assert.equal(merged.tasks.b.title, 'Einkaufen gehen');
  assert.equal(merged.tasks.z.title, 'Von Claude');
});

test('Am selben Eintrag werden verschiedene Felder vereint, Haken an verschiedenen Tagen auch', () => {
  const local = edit((d) => {
    d.tasks.a.title = 'Mathe lernen';
    d.tasks.a.log = { ...d.tasks.a.log, '2026-12-08': { done: true } };
    d.habits.h.done = ['2026-12-06', '2026-12-07'];
  });
  const remote = edit((d) => {
    d.tasks.a.log = { ...d.tasks.a.log, '2026-12-09': { done: true } };
    d.habits.h.done = ['2026-12-06', '2026-12-09'];
  });
  const merged = merge3(base, local, remote) as SyncData;
  assert.equal(merged.tasks.a.title, 'Mathe lernen');
  assert.deepEqual(Object.keys(merged.tasks.a.log ?? {}).sort(), ['2026-12-07', '2026-12-08', '2026-12-09']);
  assert.deepEqual(merged.habits.h.done, ['2026-12-06', '2026-12-07', '2026-12-09']);
});

test('Gelöscht bleibt gelöscht, wenn die andere Seite nichts geändert hat', () => {
  const local = edit((d) => {
    delete d.tasks.b;
  });
  const merged = merge3(base, local, base) as SyncData;
  assert.equal(merged.tasks.b, undefined);
  const merged2 = merge3(base, base, local) as SyncData;
  assert.equal(merged2.tasks.b, undefined);
});

test('Haken wegnehmen auf einer Seite gewinnt gegen Unverändertes', () => {
  const local = edit((d) => {
    d.habits.h.done = [];
  });
  const remote = edit((d) => {
    d.habits.h.done = ['2026-12-06', '2026-12-09'];
  });
  const merged = merge3(base, local, remote) as SyncData;
  assert.deepEqual(merged.habits.h.done, ['2026-12-09']);
});

test('Erster Abgleich: ohne Ausgangspunkt wird zusammengelegt, bei Konflikt gewinnt der Server', () => {
  const device = toSyncData({}, [], [{ id: 'schule', name: 'Schule' }, { id: 'arbeit', name: 'Arbeit' }]);
  const server = toSyncData(tasks, habits, [{ id: 'schule', name: 'Uni' }]);
  const merged = merge3({ tasks: {}, habits: {}, tags: {} }, device, server, false) as SyncData;
  assert.equal(merged.tags.schule.name, 'Uni');
  assert.ok(merged.tags.arbeit);
  assert.equal(Object.keys(merged.tasks).length, 3);
});

test('Doppelte Kategorien werden zusammengelegt, Todos zeigen auf die verbleibende', () => {
  const data = edit((d) => {
    d.tags.x1 = { id: 'x1', name: 'schule', order: 5 };
    d.tasks.b.tags = ['x1'];
  });
  const clean = dedupeTags(data);
  assert.equal(clean.tags.x1, undefined);
  assert.deepEqual(clean.tasks.b.tags, ['schule']);
  assert.equal(dedupeTags(base), base);
});
