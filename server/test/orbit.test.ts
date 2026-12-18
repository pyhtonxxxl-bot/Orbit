// Die Werkzeuge für Claude: anlegen, abhaken, lesen.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { dateKey, addDays } from '../../src/lib/date';
import { EMPTY_SYNC, fromSyncData, toSyncData } from '../../src/lib/sync/data';
import { tasksOn } from '../../src/lib/tasks';
import { OrbitError, checkHabit, checkTodo, createHabit, createTodo, listHabits, listTodos, today } from '../src/orbit';

const day = (n: number) => dateKey(addDays(new Date(), n));

test('Todo anlegen: Standard-Kategorie bekommt ihre feste ID, neue Kategorie wird angelegt', () => {
  const a = createTodo(EMPTY_SYNC, { title: '  Mathe   lernen ', category: 'schule' });
  assert.equal(a.task.title, 'Mathe lernen');
  assert.deepEqual(a.task.tags, ['schule']);
  assert.equal(a.data.tags.schule.name, 'Schule');
  assert.equal(a.task.start, today());

  const b = createTodo(a.data, { title: 'Joggen', category: 'Sport', day: day(1) });
  const sport = Object.values(b.data.tags).find((t) => t.name === 'Sport');
  assert.ok(sport && sport.id !== 'sport');
  assert.deepEqual(b.task.tags, [sport.id]);
  assert.match(b.message, /neue Kategorie/);

  const c = createTodo(b.data, { title: 'Noch was', category: 'SCHULE' });
  assert.deepEqual(c.task.tags, ['schule']);
  assert.equal(c.task.order, 1);
});

test('Todo mit „Bis“ steht jeden Tag in der Liste und wird pro Tag abgehakt', () => {
  const { data, task } = createTodo(EMPTY_SYNC, { title: 'Referat', category: 'Schule', due: day(2) });
  const list = fromSyncData(data).tasks;
  assert.equal(tasksOn(list, day(0)).length, 1);
  assert.equal(tasksOn(list, day(2))[0].dueHere, true);
  assert.equal(tasksOn(list, day(3)).length, 0);

  const checked = checkTodo(data, { id: task.id, day: day(1) }).data;
  const after = fromSyncData(checked).tasks;
  assert.equal(tasksOn(after, day(1))[0].done, true);
  assert.equal(tasksOn(after, day(0))[0].done, false);

  assert.throws(() => checkTodo(data, { id: task.id, day: day(5) }), OrbitError);
  const unchecked = checkTodo(checked, { id: task.id, day: day(1), done: false }).data;
  assert.equal(unchecked.tasks[task.id].log, undefined);
});

test('Todo abhaken per Titel, unbekannte ID gibt eine verständliche Meldung', () => {
  const { data } = createTodo(EMPTY_SYNC, { title: 'Einkaufen', category: 'Privat' });
  const res = checkTodo(data, { id: 'einkaufen' });
  assert.equal(Object.values(res.data.tasks)[0].done, true);
  assert.throws(() => checkTodo(data, { id: 'gibtsnicht' }), /list_todos/);
});

test('Ungültige Daten werden abgelehnt', () => {
  assert.throws(() => createTodo(EMPTY_SYNC, { title: 'x', category: 'Schule', day: '2026-02-30' }), OrbitError);
  assert.throws(() => createTodo(EMPTY_SYNC, { title: '   ', category: 'Schule' }), OrbitError);
  assert.throws(() => listTodos(EMPTY_SYNC, { from: day(0), to: day(-1) }), OrbitError);
});

test('Habit anlegen und abhaken, nur an seinen Tagen', () => {
  const all = createHabit(EMPTY_SYNC, { title: 'Lesen' });
  assert.equal(all.habit.days, undefined);
  const { data, habit } = createHabit(all.data, { title: 'Joggen', weekdays: ['Fr', 'Mo', 'Mo'] });
  assert.deepEqual(habit.days, [0, 4]);
  const checked = checkHabit(data, { id: all.habit.id, day: day(0) }).data;
  assert.deepEqual(checked.habits[all.habit.id].done, [day(0)]);
  // Ein Tag, der weder Montag noch Freitag ist:
  let other = 0;
  while ([1, 5].includes(addDays(new Date(), other).getDay())) other += 1;
  assert.throws(() => checkHabit(data, { id: habit.id, day: day(other) }), OrbitError);
  assert.match(listHabits(checked, {}), /\[x\] Lesen/);
});

test('Liste zeigt Kategorie, Status und ID', () => {
  const data = toSyncData(
    { [day(0)]: [{ id: 't1', title: 'Mathe', done: true, createdAt: 1, tags: ['schule'] }] },
    [],
    [{ id: 'schule', name: 'Schule' }],
  );
  const text = listTodos(data, {});
  assert.match(text, /\[x\] Mathe · Schule · ID t1/);
  assert.doesNotMatch(listTodos(data, { includeDone: false }), /Mathe/);
});
