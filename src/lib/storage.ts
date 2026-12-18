import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore, type Dispatch, type SetStateAction } from 'react';
import { Platform } from 'react-native';

export { newId } from './id';

type Stored<T> = {
  value: T;
  setValue: Dispatch<SetStateAction<T>>;
  /** Lesen ist fertig (die UI darf erscheinen). */
  loaded: boolean;
};

type Snapshot<T> = { value: T; loaded: boolean };

/**
 * Ein gespeicherter Wert, den sich alle teilen, die denselben Schlüssel nutzen: jede Seite, und der Abgleich mit dem
 * Orbit-Server, der von außerhalb von React liest und schreibt.
 */
export type Store<T> = {
  /** Aktueller Stand. Ändert sich nur das Objekt, wenn sich wirklich etwas geändert hat. */
  get: () => Snapshot<T>;
  set: Dispatch<SetStateAction<T>>;
  /** Meldet jede Änderung. Das erste Abonnement startet das Lesen. */
  subscribe: (listener: () => void) => () => void;
  /** Wartet, bis gelesen ist (startet das Lesen, falls nötig). */
  whenLoaded: () => Promise<void>;
  /** Lesen hat geklappt, Speichern ist sicher. Sonst darf auch der Abgleich nichts schreiben. */
  canSave: () => boolean;
  /**
   * Beim Lesen ging etwas verloren (das Original liegt in einer Sicherung). Was fehlt, ist nicht gelöscht: der Abgleich
   * legt dann nur zusammen und holt es vom Server zurück, statt das Fehlen weiterzugeben.
   */
  damaged: () => boolean;
  /** Nach einem erfolgreichen Abgleich ist der Stand wieder vollständig. */
  repaired: () => void;
};

const stores = new Map<string, Store<unknown>>();

/**
 * Der Store für einen Schlüssel, beim ersten Aufruf angelegt. Gespeichert wird am Handy auf dem Gerät (AsyncStorage),
 * im Browser im localStorage. `parse` liest gespeicherte Daten und wirft, wenn sie unbrauchbar sind.
 */
export function storeFor<T>(key: string, parse: (raw: string) => T, empty: T): Store<T> {
  const existing = stores.get(key);
  if (existing) return existing as Store<T>;
  const store = createStore(key, parse, empty);
  stores.set(key, store as Store<unknown>);
  return store;
}

function createStore<T>(key: string, parse: (raw: string) => T, empty: T): Store<T> {
  let snapshot: Snapshot<T> = { value: empty, loaded: false };
  let canSave = false;
  let damaged = false;
  let loading: Promise<void> | null = null;
  let writing: Promise<void> = Promise.resolve();
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((listener) => listener());

  // Nacheinander schreiben, damit ein älterer Stand nie einen neueren überholt.
  const save = () => {
    if (!canSave) return;
    const raw = JSON.stringify(snapshot.value);
    writing = writing.then(() => AsyncStorage.setItem(key, raw)).catch(() => {});
  };

  const load = () => {
    loading ??= (async () => {
      try {
        // Ein zweiter Versuch, falls das Lesen nur kurz hakt.
        const raw = await AsyncStorage.getItem(key).catch(() => AsyncStorage.getItem(key));
        if (raw) {
          let clean = empty;
          try {
            clean = parse(raw);
          } catch {}
          // Ging beim Einlesen etwas verloren (kaputtes JSON, unbekannte Felder), das Original sichern,
          // bevor es beim nächsten Speichern überschrieben wird. Jede Sicherung bekommt einen eigenen Schlüssel.
          if (JSON.stringify(clean) !== raw) {
            damaged = true;
            await AsyncStorage.setItem(`${key}.backup.${Date.now()}`, raw).catch(() => {});
          }
          snapshot = { value: clean, loaded: false };
        }
        canSave = true;
        save();
      } catch {
        // Lesen endgültig fehlgeschlagen: nicht speichern, damit nie ein leerer Stand über echte Daten geschrieben wird.
      }
      snapshot = { ...snapshot, loaded: true };
      emit();
    })();
    return loading;
  };

  // Im Browser: Änderungen aus einem anderen Tab übernehmen, statt sie später zu überschreiben.
  let watching = false;
  const watchOtherTabs = () => {
    if (watching || Platform.OS !== 'web' || typeof window === 'undefined') return;
    watching = true;
    window.addEventListener('storage', (e: StorageEvent) => {
      if (e.key !== key && e.key !== null) return;
      try {
        snapshot = { ...snapshot, value: e.newValue ? parse(e.newValue) : empty };
        emit();
      } catch {}
    });
  };

  return {
    get: () => snapshot,
    set: (action) => {
      const next = typeof action === 'function' ? (action as (prev: T) => T)(snapshot.value) : action;
      if (Object.is(next, snapshot.value)) return;
      snapshot = { ...snapshot, value: next };
      save();
      emit();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      watchOtherTabs();
      load();
      return () => {
        listeners.delete(listener);
      };
    },
    whenLoaded: () => {
      watchOtherTabs();
      return load();
    },
    canSave: () => canSave,
    damaged: () => damaged,
    repaired: () => {
      damaged = false;
    },
  };
}

/** Zustand aus einem Store, wie `useState`, nur gespeichert und mit allen geteilt, die denselben Store nutzen. */
export function useStore<T>(store: Store<T>): Stored<T> {
  const { value, loaded } = useSyncExternalStore(store.subscribe, store.get, store.get);
  return { value, setValue: store.set, loaded };
}

/**
 * Lokal gespeicherter Zustand unter `key`. `parse` und `empty` müssen feste Werte sein (außerhalb der Komponente
 * definiert); wer denselben Schlüssel nutzt, bekommt denselben Stand.
 */
export function useStoredState<T>(key: string, parse: (raw: string) => T, empty: T): Stored<T> {
  return useStore(storeFor(key, parse, empty));
}
