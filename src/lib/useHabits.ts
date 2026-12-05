import { useCallback } from 'react';

import { normalizeDays, parseHabits, type Habit } from './habits';
import { newId } from './id';
import { storeFor, useStore } from './storage';

export * from './habits';

const STORAGE_KEY = 'orbit.habits.v1';
const EMPTY: Habit[] = [];

/** Der gespeicherte Stand, auch für den Abgleich mit dem Orbit-Server. */
export const habitsStore = () => storeFor(STORAGE_KEY, parseHabits, EMPTY);

/** Habits: was sich wiederholt, mit einem frischen Kästchen an jedem Tag, an dem es ansteht. */
export function useHabits() {
  const { value: habits, setValue: setHabits, loaded } = useStore(habitsStore());

  /** Neues Habit, standardmäßig jeden Tag. */
  const add = useCallback(
    (title: string, days?: number[]) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      const habit: Habit = { id: newId(), title: trimmed, createdAt: Date.now(), done: [] };
      const normalized = days && normalizeDays(days);
      if (normalized) habit.days = normalized;
      setHabits((prev) => [...prev, habit]);
    },
    [setHabits],
  );

  const rename = useCallback(
    (id: string, title: string) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      setHabits((prev) => prev.map((h) => (h.id === id ? { ...h, title: trimmed } : h)));
    },
    [setHabits],
  );

  /** An welchen Wochentagen es sich wiederholt. Mindestens ein Tag bleibt immer übrig. */
  const setDays = useCallback(
    (id: string, days: number[]) => {
      if (days.length === 0) return;
      setHabits((prev) =>
        prev.map((h) => {
          if (h.id !== id) return h;
          const next: Habit = { ...h, days: normalizeDays(days) };
          if (!next.days) delete next.days;
          return next;
        }),
      );
    },
    [setHabits],
  );

  /** Hakt `day` ab oder nimmt den Haken wieder weg. */
  const toggle = useCallback(
    (id: string, day: string) => {
      setHabits((prev) =>
        prev.map((h) => {
          if (h.id !== id) return h;
          const done = h.done.includes(day) ? h.done.filter((d) => d !== day) : [...h.done, day].sort();
          return { ...h, done };
        }),
      );
    },
    [setHabits],
  );

  const remove = useCallback(
    (id: string) => {
      setHabits((prev) => prev.filter((h) => h.id !== id));
    },
    [setHabits],
  );

  return { habits, loaded, add, rename, setDays, toggle, remove };
}
