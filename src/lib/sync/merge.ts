// Zusammenführen wie bei Git: aus dem gemeinsamen letzten Stand (`base`) und zwei geänderten Fassungen (`local` aus
// der App, `remote` vom Server, wo auch Claude schreibt) wird eine. Was nur eine Seite geändert hat, wird übernommen.
// Haben beide denselben Eintrag geändert, wird Feld für Feld zusammengeführt; erst wenn beide dasselbe Feld
// verschieden geändert haben, gewinnt eine Seite. Ohne React, der Server nutzt es nicht, aber die Tests.

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** Gleicher Inhalt, egal in welcher Reihenfolge die Felder stehen (die Datenbank sortiert sie um). */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  if (isRecord(a) && isRecord(b)) {
    const keysA = Object.keys(a).filter((k) => a[k] !== undefined);
    const keysB = Object.keys(b).filter((k) => b[k] !== undefined);
    return keysA.length === keysB.length && keysA.every((k) => deepEqual(a[k], b[k]));
  }
  return false;
}

/**
 * Felder, die Mengen von Tagen sind: hier werden Haken von beiden Seiten vereint, statt dass eine Seite gewinnt
 * (z. B. hakt Claude ein Habit für Dienstag ab, während am Handy Montag abgehakt wurde).
 */
const SET_FIELDS = new Set(['done', 'on']);

/** Ebene der Felder eines Eintrags: Daten → Sammlung (tasks) → Eintrag (ID) → Feld. */
const FIELD_DEPTH = 3;

function mergeSets(base: unknown[], local: unknown[], remote: unknown[]): unknown[] {
  const b = new Set(base);
  const l = new Set(local);
  const r = new Set(remote);
  const out: unknown[] = [];
  for (const x of [...local, ...remote]) {
    if (out.includes(x)) continue;
    // Bleibt, wenn beide es haben oder eine Seite es neu dazugetan hat; wer es weggenommen hat, gewinnt.
    if ((l.has(x) && r.has(x)) || (l.has(x) && !b.has(x)) || (r.has(x) && !b.has(x))) out.push(x);
  }
  const sorted = (list: unknown[]) => list.every((x, i) => i === 0 || String(list[i - 1]) <= String(x));
  if (sorted(local) && sorted(remote)) out.sort((x, y) => String(x).localeCompare(String(y)));
  return out;
}

/**
 * Drei Stände zu einem. `undefined` heißt „gibt es nicht“ (nie angelegt oder gelöscht).
 * `preferLocal`: wer bei einem echten Konflikt gewinnt. Beim allerersten Abgleich eines Geräts gewinnt der Server,
 * damit z. B. eine auf dem PC umbenannte Kategorie nicht vom Standardnamen am Handy überschrieben wird.
 */
export function merge3(base: unknown, local: unknown, remote: unknown, preferLocal = true, depth = 0, key = ''): unknown {
  if (deepEqual(local, remote)) return local;
  if (deepEqual(local, base)) return remote;
  if (deepEqual(remote, base)) return local;
  // Beide haben geändert, und zwar verschieden.
  if (isRecord(local) && isRecord(remote)) {
    const b = isRecord(base) ? base : {};
    const out: Record<string, unknown> = {};
    // Was nur noch in `base` steht, haben beide gelöscht.
    for (const k of new Set([...Object.keys(local), ...Object.keys(remote)])) {
      const value = merge3(b[k], local[k], remote[k], preferLocal, depth + 1, k);
      if (value !== undefined) out[k] = value;
    }
    return out;
  }
  if (depth === FIELD_DEPTH && SET_FIELDS.has(key) && Array.isArray(local) && Array.isArray(remote)) {
    return mergeSets(Array.isArray(base) ? base : [], local, remote);
  }
  return preferLocal ? local : remote;
}
