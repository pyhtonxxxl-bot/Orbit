import { useCallback } from 'react';

import { newId } from './id';
import { storeFor, useStore } from './storage';
import { dayLog, lastDay, normalizeOn, parseTasks, withLog, type Task, type TaskDetails, type TaskMap } from './tasks';

export * from './tasks';

const STORAGE_KEY = 'orbit.tasks.v1';
const EMPTY: TaskMap = {};

/** Der gespeicherte Stand, auch für den Abgleich mit dem Orbit-Server. */
export const tasksStore = () => storeFor(STORAGE_KEY, parseTasks, EMPTY);

/** Todos: Aufgaben an einem Tag oder, mit „Bis“, über mehrere Tage. */
export function useTasks() {
  const { value: tasks, setValue: setTasks, loaded } = useStore(tasksStore());

  /** Ändert eine Aufgabe in ihrer Liste (Starttag `start`). */
  const change = useCallback(
    (start: string, id: string, fn: (task: Task) => Task) => {
      setTasks((prev) => {
        const list = prev[start] ?? [];
        if (!list.some((t) => t.id === id)) return prev;
        return { ...prev, [start]: list.map((t) => (t.id === id ? fn(t) : t)) };
      });
    },
    [setTasks],
  );

  /** Neue Aufgabe ab `day`. Liegt „Bis“ davor, beginnt sie eben dort. */
  const add = useCallback(
    (day: string, details: TaskDetails) => {
      const title = details.title.trim();
      if (!title) return;
      const start = details.due && details.due < day ? details.due : day;
      const task: Task = { id: newId(), title, done: false, createdAt: Date.now() };
      if (details.due) task.due = details.due;
      if (details.link) task.link = details.link;
      if (details.tags?.length) task.tags = details.tags;
      const on = normalizeOn(details.on, start, lastDay(task, start));
      if (on) task.on = on;
      setTasks((prev) => ({ ...prev, [start]: [...(prev[start] ?? []), task] }));
    },
    [setTasks],
  );

  /**
   * Ändert Beschreibung, „Bis“, Tage, Link oder Tags. Ein „Bis“ vor dem Starttag verlegt die Aufgabe dorthin
   * (dann ist es ein einzelner Tag). Gibt den Starttag zurück, an dem sie danach liegt.
   */
  const update = useCallback(
    (start: string, id: string, patch: Partial<TaskDetails>): string => {
      const target = patch.due && patch.due < start ? patch.due : start;
      setTasks((prev) => {
        const list = prev[start] ?? [];
        const task = list.find((t) => t.id === id);
        if (!task) return prev;
        let next: Task = { ...task, ...patch };
        // Leere Felder ganz weglassen, damit die gespeicherten Daten schlank bleiben.
        if (!next.due) delete next.due;
        if (!next.link) delete next.link;
        if (!next.tags?.length) delete next.tags;
        // Gewählte Tage passen sich an einen neuen Zeitraum an.
        const on = normalizeOn(next.on, target, lastDay(next, target));
        if (on) next.on = on;
        else delete next.on;
        // Wechsel zwischen einem Tag und mehreren: der Haken des Starttags wandert mit.
        const wasRanged = lastDay(task, start) !== start;
        const isRanged = lastDay(next, target) !== target;
        if (!wasRanged && isRanged && task.done) next = withLog({ ...next, done: false }, target, { done: true });
        if (wasRanged && !isRanged) next = { ...withLog(next, target, { done: false }), done: !!dayLog(task, target)?.done };
        if (target === start) return { ...prev, [start]: list.map((t) => (t.id === id ? next : t)) };
        return { ...prev, [start]: list.filter((t) => t.id !== id), [target]: [...(prev[target] ?? []), next] };
      });
      return target;
    },
    [setTasks],
  );

  /** Hakt die Aufgabe an `day` ab oder nimmt den Haken weg. */
  const toggle = useCallback(
    (start: string, id: string, day: string) => {
      change(start, id, (t) =>
        lastDay(t, start) !== start ? withLog(t, day, { done: !dayLog(t, day)?.done }) : { ...t, done: !t.done },
      );
    },
    [change],
  );

  /** Gearbeitete Stunden an `day`; ohne Zahl wird der Eintrag gelöscht. */
  const setHours = useCallback(
    (start: string, id: string, day: string, hours: number | undefined) => {
      change(start, id, (t) => withLog(t, day, { hours }));
    },
    [change],
  );

  const remove = useCallback(
    (start: string, id: string) => {
      setTasks((prev) => ({ ...prev, [start]: (prev[start] ?? []).filter((t) => t.id !== id) }));
    },
    [setTasks],
  );

  return { tasks, loaded, add, update, toggle, setHours, remove };
}
