// Was die Werkzeuge für Claude mit den Orbit-Daten machen: lesen, anlegen, abhaken. Alles reine Funktionen auf dem
// Austauschformat (SyncData); die Regeln kommen aus der App selbst (src/lib), damit Claude genau das sieht und anlegt,
// was auch die App zeigt und anlegen würde.

import { formatDay, formatWeekdays } from '../../src/lib/calendar';
import { addDays, dateKey, fromDateKey } from '../../src/lib/date';
import { isScheduled, normalizeDays, streak, streakText, type Habit } from '../../src/lib/habits';
import { DEFAULT_TAGS } from '../../src/lib/tags';
import { newId } from '../../src/lib/id';
import { fromSyncData, nextOrder, type SyncData, type SyncHabit, type SyncTag, type SyncTask } from '../../src/lib/sync/data';
import { formatHours, lastDay, tasksOn, withLog, type Task } from '../../src/lib/tasks';

/** Ein Fehler, den Claude lesen und der Person erklären soll (falsche ID, Datum, …). */
export class OrbitError extends Error {}

export const WEEKDAY_NAMES = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'] as const;
export type WeekdayName = (typeof WEEKDAY_NAMES)[number];

/** Heute als `dateKey`, in der Zeitzone des Servers (auf Render: TZ=Europe/Berlin). */
export const today = () => dateKey(new Date());

const shift = (day: string, days: number) => dateKey(addDays(fromDateKey(day), days));

/** `Mo 7. Dez.`, mit „(heute)“, „(morgen)“ oder „(gestern)“. */
function dayLabel(day: string): string {
  const now = today();
  const note = day === now ? ' (heute)' : day === shift(now, 1) ? ' (morgen)' : day === shift(now, -1) ? ' (gestern)' : '';
  return `${formatDay(day)}${note}`;
}

/** Prüft ein Datum (`2026-12-07`), auch dass es den Tag wirklich gibt. */
export function checkDay(day: string, what: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || dateKey(fromDateKey(day)) !== day) {
    throw new OrbitError(`${what}: „${day}“ ist kein gültiges Datum. Bitte als JJJJ-MM-TT angeben, z. B. ${today()}.`);
  }
  return day;
}

const clean = (text: string) => text.replace(/\s+/g, ' ').trim();

function sortedTags(data: SyncData): SyncTag[] {
  return Object.values(data.tags).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

function findTag(data: SyncData, name: string): SyncTag | undefined {
  const wanted = clean(name).toLowerCase();
  return Object.values(data.tags).find((t) => t.name.toLowerCase() === wanted);
}

/** Kategorie mit diesem Namen, sonst neu angelegt (wie in der App: gleiche Namen nur einmal). */
function ensureTag(data: SyncData, name: string): { data: SyncData; tag: SyncTag; created: boolean } {
  const existing = findTag(data, name);
  if (existing) return { data, tag: existing, created: false };
  const title = clean(name);
  if (!title) throw new OrbitError('Die Kategorie braucht einen Namen.');
  // Eine Standard-Kategorie (Schule, Arbeit, Privat) bekommt ihre feste ID, damit sie sich beim ersten Abgleich mit
  // der gleichnamigen in der App verbindet, statt doppelt dazustehen.
  const standard = DEFAULT_TAGS.find((t) => t.name.toLowerCase() === title.toLowerCase() && !data.tags[t.id]);
  const tag: SyncTag = { id: standard?.id ?? newId(), name: standard?.name ?? title, order: nextOrder(Object.values(data.tags)) };
  return { data: { ...data, tags: { ...data.tags, [tag.id]: tag } }, tag, created: true };
}

/** Ein Eintrag per ID, notfalls per genauem Titel (wenn er eindeutig ist). */
function find<T extends { id: string; title: string }>(records: Record<string, T>, idOrTitle: string, kind: string, listTool: string): T {
  const key = idOrTitle.trim();
  if (records[key]) return records[key];
  const matches = Object.values(records).filter((r) => r.title.toLowerCase() === clean(key).toLowerCase());
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) {
    throw new OrbitError(`Es gibt mehrere ${kind} mit dem Titel „${clean(key)}“. Bitte die ID angeben (siehe ${listTool}).`);
  }
  throw new OrbitError(`Kein ${kind} mit der ID oder dem Titel „${key}“. Die IDs stehen in ${listTool}.`);
}

// ---------------------------------------------------------------------------------------------
// Todos

export type NewTodo = { title: string; category: string; day?: string; due?: string; link?: string };

/** Wie „+ Aufgabe hinzufügen“ in der App: erst die Kategorie, dann die Beschreibung, optional „Bis“. */
export function createTodo(data: SyncData, input: NewTodo): { data: SyncData; message: string; task: SyncTask } {
  const title = clean(input.title);
  if (!title) throw new OrbitError('Das Todo braucht eine Beschreibung.');
  if (title.length > 300) throw new OrbitError('Die Beschreibung ist zu lang (höchstens 300 Zeichen).');
  const day = checkDay(input.day ?? today(), 'Tag');
  const due = input.due ? checkDay(input.due, 'Bis') : undefined;
  const { data: withTag, tag, created } = ensureTag(data, input.category);

  // Liegt „Bis“ vor dem Tag, beginnt die Aufgabe eben dort (wie in der App).
  const start = due && due < day ? due : day;
  const task: Task = { id: newId(), title, done: false, createdAt: Date.now() };
  if (due) task.due = due;
  const link = input.link?.trim();
  if (link) task.link = link;
  task.tags = [tag.id];
  const sameDay = Object.values(withTag.tasks).filter((t) => t.start === start);
  const record: SyncTask = { ...task, start, order: nextOrder(sameDay) };

  const end = lastDay(task, start);
  const when = end === start ? `am ${dayLabel(start)}` : `vom ${dayLabel(start)} bis ${dayLabel(end)} (jeden Tag einzeln abzuhaken)`;
  const message =
    `Angelegt: „${title}“ in ${tag.name}${created ? ' (neue Kategorie)' : ''}, ${when}. ID: ${record.id}` +
    (start < today() ? '\nHinweis: Der Tag liegt in der Vergangenheit.' : '');
  return { data: { ...withTag, tasks: { ...withTag.tasks, [record.id]: record } }, message, task: record };
}

export type CheckTodo = { id: string; day?: string; done?: boolean };

/** Hakt ein Todo ab (oder nimmt den Haken weg). Über mehrere Tage gilt der Haken nur für den einen Tag. */
export function checkTodo(data: SyncData, input: CheckTodo): { data: SyncData; message: string } {
  const record = find(data.tasks, input.id, 'Todo', 'list_todos');
  const done = input.done ?? true;
  const { start, order, ...task } = record;
  const end = lastDay(task, start);
  let next: Task;
  let when = '';
  if (end === start) {
    next = { ...task, done };
  } else {
    const day = checkDay(input.day ?? today(), 'Tag');
    const listed = day >= start && day <= end && (!Array.isArray(task.on) || day === end || task.on.includes(day));
    if (!listed) {
      throw new OrbitError(
        `„${task.title}“ steht am ${formatDay(day)} nicht in der Liste (läuft vom ${formatDay(start)} bis ${formatDay(end)}). Bitte einen Tag angeben, an dem es dran ist.`,
      );
    }
    next = withLog(task, day, { done });
    when = ` für ${dayLabel(day)}`;
  }
  const updated: SyncTask = { ...next, start, order };
  const message = done ? `Abgehakt${when}: „${task.title}“.` : `Haken entfernt${when}: „${task.title}“.`;
  return { data: { ...data, tasks: { ...data.tasks, [record.id]: updated } }, message };
}

export type TodoRange = { from?: string; to?: string; includeDone?: boolean };

/** Die Todos Tag für Tag, so wie sie in der App in der Liste stehen. */
export function listTodos(data: SyncData, input: TodoRange): string {
  const from = checkDay(input.from ?? today(), 'Von');
  const to = checkDay(input.to ?? shift(from, 6), 'Bis');
  if (to < from) throw new OrbitError('„Bis“ liegt vor „Von“.');
  if (to > shift(from, 61)) throw new OrbitError('Bitte höchstens zwei Monate auf einmal abfragen.');
  const includeDone = input.includeDone ?? true;
  const { tasks } = fromSyncData(data);
  const names = Object.fromEntries(Object.values(data.tags).map((t) => [t.id, t.name]));

  const lines = [`Todos von ${formatDay(from)} bis ${formatDay(to)} (heute: ${formatDay(today())})`];
  let open = 0;
  let total = 0;
  for (let day = from; day <= to; day = shift(day, 1)) {
    const items = tasksOn(tasks, day).filter((o) => includeDone || !o.done);
    lines.push('', dayLabel(day));
    if (!items.length) lines.push('  (nichts)');
    for (const o of items) {
      total += 1;
      if (!o.done) open += 1;
      const parts = [`  [${o.done ? 'x' : ' '}] ${o.task.title}`];
      const category = o.task.tags?.map((id) => names[id]).find(Boolean);
      if (category) parts.push(category);
      if (o.ranged) parts.push(o.dueHere ? 'heute fällig' : `bis ${formatDay(lastDay(o.task, o.start))}`);
      if (o.hours) parts.push(formatHours(o.hours));
      if (o.task.link) parts.push(`Link: ${o.task.link}`);
      parts.push(`ID ${o.task.id}`);
      lines.push(parts.join(' · '));
    }
  }
  lines.push('', `${total} Einträge, davon ${open} offen. Mehrtägige Todos stehen an jedem ihrer Tage und werden pro Tag abgehakt.`);
  return lines.join('\n');
}

// ---------------------------------------------------------------------------------------------
// Habits

export type NewHabit = { title: string; weekdays?: WeekdayName[] };

/** Wie in den Einstellungen: Name und die Wochentage, an denen es sich wiederholt (ohne Angabe jeden Tag). */
export function createHabit(data: SyncData, input: NewHabit): { data: SyncData; message: string; habit: SyncHabit } {
  const title = clean(input.title);
  if (!title) throw new OrbitError('Das Habit braucht einen Namen.');
  if (title.length > 120) throw new OrbitError('Der Name ist zu lang (höchstens 120 Zeichen).');
  const days = input.weekdays?.length ? normalizeDays(input.weekdays.map((d) => WEEKDAY_NAMES.indexOf(d))) : undefined;
  const habit: Habit = { id: newId(), title, createdAt: Date.now(), done: [] };
  if (days) habit.days = days;
  const record: SyncHabit = { ...habit, order: nextOrder(Object.values(data.habits)) };
  const message = `Angelegt: Habit „${title}“, ${days ? formatWeekdays(days) : 'jeden Tag'}. ID: ${record.id}`;
  return { data: { ...data, habits: { ...data.habits, [record.id]: record } }, message, habit: record };
}

export type CheckHabit = { id: string; day?: string; done?: boolean };

export function checkHabit(data: SyncData, input: CheckHabit): { data: SyncData; message: string } {
  const record = find(data.habits, input.id, 'Habit', 'list_habits');
  const day = checkDay(input.day ?? today(), 'Tag');
  if (!isScheduled(record, fromDateKey(day))) {
    throw new OrbitError(`„${record.title}“ steht nur ${formatWeekdays(record.days ?? [])} an, nicht am ${formatDay(day)}.`);
  }
  const done = input.done ?? true;
  const others = record.done.filter((d) => d !== day);
  const updated: SyncHabit = { ...record, done: done ? [...others, day].sort() : others };
  const message = `${done ? 'Abgehakt' : 'Haken entfernt'} für ${dayLabel(day)}: Habit „${record.title}“.`;
  return { data: { ...data, habits: { ...data.habits, [record.id]: updated } }, message };
}

/** Alle Habits mit ihren Tagen; für einen Tag, ob sie anstehen und erledigt sind, dazu die Serie. */
export function listHabits(data: SyncData, input: { day?: string }): string {
  const day = checkDay(input.day ?? today(), 'Tag');
  const date = fromDateKey(day);
  const { habits } = fromSyncData(data);
  if (!habits.length) return 'Noch keine Habits angelegt.';
  const due = habits.filter((h) => isScheduled(h, date));
  const other = habits.filter((h) => !isScheduled(h, date));
  const lines = [`Habits am ${dayLabel(day)}:`];
  if (!due.length) lines.push('  (heute keins dran)');
  for (const h of due) {
    const parts = [`  [${h.done.includes(day) ? 'x' : ' '}] ${h.title}`, h.days ? formatWeekdays(h.days) : 'jeden Tag'];
    const count = streak(h, date);
    if (count) parts.push(streakText(count, true, !h.days || h.days.length === 7));
    parts.push(`ID ${h.id}`);
    lines.push(parts.join(' · '));
  }
  if (other.length) {
    lines.push('', 'An dem Tag nicht dran:');
    for (const h of other) lines.push(`  ${h.title} · ${formatWeekdays(h.days ?? [])} · ID ${h.id}`);
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------------------------------------
// Kategorien

export function listCategories(data: SyncData): string {
  const tags = sortedTags(data);
  if (!tags.length) return 'Noch keine Kategorien. Beim Anlegen eines Todos entsteht sie automatisch.';
  return `Kategorien für Todos: ${tags.map((t) => t.name).join(', ')}.`;
}
