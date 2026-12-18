// Das Format, in dem Orbit und der Orbit-Server Todos, Habits und Kategorien austauschen. Ohne React, damit der
// Server dieselben Funktionen nutzt. Jeder Eintrag steht unter seiner ID, so lassen sich Änderungen von zwei Seiten
// Eintrag für Eintrag zusammenführen (siehe merge.ts).

import { isHabit, type Habit } from '../habits';
import { DEFAULT_TAGS, isTag, type Tag } from '../tags';
import { isTask, type Task, type TaskMap } from '../tasks';

/** Ein Todo mit seinem Starttag und dem Platz in der Liste dieses Tages. */
export type SyncTask = Task & { start: string; order: number };
export type SyncHabit = Habit & { order: number };
export type SyncTag = Tag & { order: number };

export type SyncData = {
  tasks: Record<string, SyncTask>;
  habits: Record<string, SyncHabit>;
  tags: Record<string, SyncTag>;
};

export const EMPTY_SYNC: SyncData = { tasks: {}, habits: {}, tags: {} };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_TAG_IDS = new Set(DEFAULT_TAGS.map((t) => t.id));

/** Aus den gespeicherten Daten der App. */
export function toSyncData(tasks: TaskMap, habits: Habit[], tags: Tag[]): SyncData {
  const out: SyncData = { tasks: {}, habits: {}, tags: {} };
  for (const start of Object.keys(tasks).sort()) {
    tasks[start].forEach((task, order) => {
      if (!out.tasks[task.id]) out.tasks[task.id] = { ...task, start, order };
    });
  }
  habits.forEach((habit, order) => {
    if (!out.habits[habit.id]) out.habits[habit.id] = { ...habit, order };
  });
  tags.forEach((tag, order) => {
    if (!out.tags[tag.id]) out.tags[tag.id] = { ...tag, order };
  });
  return out;
}

const byOrder = (a: { order: number; id: string; createdAt?: number }, b: { order: number; id: string; createdAt?: number }) =>
  a.order - b.order || (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0) || a.id.localeCompare(b.id);

/** Zurück in die Form der App: Todos nach Starttag, Habits und Kategorien als Listen. */
export function fromSyncData(data: SyncData): { tasks: TaskMap; habits: Habit[]; tags: Tag[] } {
  const tasks: TaskMap = {};
  const sorted = Object.values(data.tasks).sort((a, b) => a.start.localeCompare(b.start) || byOrder(a, b));
  for (const { start, order, ...task } of sorted) (tasks[start] ??= []).push(task);
  const habits = Object.values(data.habits)
    .sort(byOrder)
    .map(({ order, ...habit }) => habit);
  const tags = Object.values(data.tags)
    .sort(byOrder)
    .map(({ order, ...tag }) => tag);
  return { tasks, habits, tags };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const isOrder = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * Prüft Daten von außen (vom Server oder von der App) und lässt Unbrauchbares weg, statt zu scheitern.
 * Was durchkommt, kann die App ohne Weiteres speichern und anzeigen.
 */
export function parseSyncData(raw: unknown): SyncData {
  const out: SyncData = { tasks: {}, habits: {}, tags: {} };
  if (!isRecord(raw)) return out;
  if (isRecord(raw.tasks)) {
    for (const [id, value] of Object.entries(raw.tasks)) {
      if (!isTask(value) || value.id !== id) continue;
      const t = value as unknown as Record<string, unknown>;
      if (typeof t.start !== 'string' || !DAY.test(t.start) || !isOrder(t.order)) continue;
      out.tasks[id] = value as SyncTask;
    }
  }
  if (isRecord(raw.habits)) {
    for (const [id, value] of Object.entries(raw.habits)) {
      if (!isHabit(value) || value.id !== id || !isOrder((value as Partial<SyncHabit>).order)) continue;
      out.habits[id] = value as SyncHabit;
    }
  }
  if (isRecord(raw.tags)) {
    for (const [id, value] of Object.entries(raw.tags)) {
      if (!isTag(value) || value.id !== id || !isOrder((value as Partial<SyncTag>).order)) continue;
      out.tags[id] = value as SyncTag;
    }
  }
  return out;
}

/** Nächster freier Platz am Ende einer Liste. */
export function nextOrder(records: { order: number }[]): number {
  return records.reduce((max, r) => Math.max(max, r.order + 1), 0);
}

/**
 * Kategorien mit gleichem Namen (z. B. auf zwei Geräten getrennt angelegt) zu einer zusammenlegen. Es bleibt die
 * Standard-Kategorie bzw. die weiter oben stehende; Todos zeigen danach auf sie. Auf jedem Gerät gleich gerechnet.
 */
export function dedupeTags(data: SyncData): SyncData {
  const standard = (tag: SyncTag) => (DEFAULT_TAG_IDS.has(tag.id) ? 0 : 1);
  const sorted = Object.values(data.tags).sort((a, b) => standard(a) - standard(b) || a.order - b.order || a.id.localeCompare(b.id));
  const kept = new Map<string, string>();
  const remap: Record<string, string> = {};
  for (const tag of sorted) {
    const name = tag.name.trim().toLowerCase();
    const keep = kept.get(name);
    if (keep) remap[tag.id] = keep;
    else kept.set(name, tag.id);
  }
  if (!Object.keys(remap).length) return data;
  const tags = Object.fromEntries(Object.entries(data.tags).filter(([id]) => !remap[id]));
  const tasks = Object.fromEntries(
    Object.entries(data.tasks).map(([id, task]) => {
      if (!task.tags?.some((t) => remap[t])) return [id, task];
      return [id, { ...task, tags: [...new Set(task.tags.map((t) => remap[t] ?? t))] }];
    }),
  );
  return { ...data, tasks, tags };
}
