import { useCallback } from 'react';

import { newId } from './id';
import { storeFor, useStore } from './storage';
import { DEFAULT_TAGS, parseTags } from './tags';

export * from './tags';

const STORAGE_KEY = 'orbit.tags.v1';

/** Der gespeicherte Stand, auch für den Abgleich mit dem Orbit-Server. */
export const tagsStore = () => storeFor(STORAGE_KEY, parseTags, DEFAULT_TAGS);

/** Kategorien für Aufgaben (z. B. „Schule“), bearbeitbar in den Einstellungen. Gespeichert als „Tags“. */
export function useTags() {
  const { value: tags, setValue: setTags, loaded } = useStore(tagsStore());

  /** Legt eine Kategorie an (gleiche Namen nur einmal) und gibt ihre ID zurück, damit sie gleich gewählt werden kann. */
  const add = useCallback(
    (name: string): string | undefined => {
      const trimmed = name.trim();
      if (!trimmed) return undefined;
      const existing = tags.find((t) => t.name.toLowerCase() === trimmed.toLowerCase());
      if (existing) return existing.id;
      const id = newId();
      setTags((prev) =>
        prev.some((t) => t.name.toLowerCase() === trimmed.toLowerCase()) ? prev : [...prev, { id, name: trimmed }],
      );
      return id;
    },
    [tags, setTags],
  );

  const rename = useCallback(
    (id: string, name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      setTags((prev) => prev.map((t) => (t.id === id ? { ...t, name: trimmed } : t)));
    },
    [setTags],
  );

  /** Löscht den Tag. Aufgaben behalten die ID, sie wird einfach nicht mehr angezeigt. */
  const remove = useCallback(
    (id: string) => {
      setTags((prev) => prev.filter((t) => t.id !== id));
    },
    [setTags],
  );

  return { tags, loaded, add, rename, remove };
}
