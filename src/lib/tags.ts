// Kategorien (im Code „Tags“) ohne React. Die App nutzt sie über useTags, der Orbit-Server direkt.

export type Tag = { id: string; name: string };

// Für den Anfang, in den Einstellungen änderbar.
export const DEFAULT_TAGS: Tag[] = [
  { id: 'schule', name: 'Schule' },
  { id: 'arbeit', name: 'Arbeit' },
  { id: 'privat', name: 'Privat' },
];

export function isTag(value: unknown): value is Tag {
  const t = value as Partial<Tag> | null;
  return !!t && typeof t.id === 'string' && typeof t.name === 'string';
}

/** Liest gespeicherte Tags. Wirft, wenn sie nicht lesbar sind. */
export function parseTags(raw: string): Tag[] {
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error('Unerwartetes Format');
  return parsed.filter(isTag);
}
