// Habits ohne React: Typ und reine Funktionen. Die App nutzt sie über useHabits, der Orbit-Server direkt.

import { addDays, dateKey } from './date';

export type Habit = {
  id: string;
  title: string;
  createdAt: number;
  /** Tage, an denen das Habit erledigt war, als `dateKey()`. */
  done: string[];
  /** Wochentage, an denen es sich wiederholt: 0 = Montag … 6 = Sonntag. Fehlt = jeden Tag. */
  days?: number[];
};

export function isHabit(value: unknown): value is Habit {
  const h = value as Partial<Habit> | null;
  return (
    !!h &&
    typeof h.id === 'string' &&
    typeof h.title === 'string' &&
    Array.isArray(h.done) &&
    h.done.every((d) => typeof d === 'string') &&
    (h.days === undefined || (Array.isArray(h.days) && h.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)))
  );
}

/** Liest gespeicherte Habits. Wirft, wenn sie nicht lesbar sind, statt still mit `[]` weiterzumachen. */
export function parseHabits(raw: string): Habit[] {
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error('Unerwartetes Format');
  return parsed.filter(isHabit);
}

/** Montag = 0 … Sonntag = 6. */
export function weekdayIndex(date: Date): number {
  return (date.getDay() + 6) % 7;
}

/** Steht das Habit an diesem Tag an? */
export function isScheduled(habit: Habit, date: Date): boolean {
  return !habit.days || habit.days.includes(weekdayIndex(date));
}

/** Wiederholt es sich jeden Tag? */
export function isDaily(habit: Habit): boolean {
  return !habit.days || habit.days.length === 7;
}

/**
 * Serie: wie oft in Folge das Habit an seinen Tagen erledigt war, bis heute. Tage, an denen es nicht
 * ansteht, zählen nicht und reißen nichts. Ist es heute noch offen, reißt die Serie erst morgen.
 */
export function streak(habit: Habit, today: Date): number {
  if (habit.days && habit.days.length === 0) return 0;
  const done = new Set(habit.done);
  let day = isScheduled(habit, today) && done.has(dateKey(today)) ? today : addDays(today, -1);
  let count = 0;
  // Höchstens zehn Jahre zurück, damit eine Lücke in den Daten nie zur Endlosschleife wird.
  for (let i = 0; i < 3660; i += 1) {
    if (isScheduled(habit, day)) {
      if (!done.has(dateKey(day))) break;
      count += 1;
    }
    day = addDays(day, -1);
  }
  return count;
}

/** `3 Tage in Folge` (täglich) bzw. `3× in Folge`, kurz `3 Tage` / `3×`. Ohne Serie leer. */
export function streakText(count: number, long = true, daily = true): string {
  if (count === 0) return '';
  const short = daily ? `${count} ${count === 1 ? 'Tag' : 'Tage'}` : `${count}×`;
  return long ? `${short} in Folge` : short;
}

/** Sortiert, ohne Doppelte; alle sieben Tage heißt „jeden Tag“ und wird gar nicht gespeichert. */
export function normalizeDays(days: number[]): number[] | undefined {
  const clean = [...new Set(days)].filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b);
  return clean.length === 7 ? undefined : clean;
}
