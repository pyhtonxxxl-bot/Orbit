// Abgleich mit dem Orbit-Server: Todos, Habits und Kategorien laufen zwischen der App, weiteren Geräten und Claude
// (über den Server) hin und her. Jedes Gerät merkt sich den Stand beim letzten Abgleich (`base`); daraus und aus dem
// eigenen und dem Server-Stand wird zusammengeführt (merge.ts). Gespeichert wird auf dem Server nur, wenn sich dort
// seitdem nichts geändert hat, sonst wird mit dem neuen Stand noch einmal zusammengeführt.

import { AppState, Platform } from 'react-native';

import { storeFor } from '../storage';
import { habitsStore } from '../useHabits';
import { tagsStore } from '../useTags';
import { tasksStore } from '../useTasks';
import { EMPTY_SYNC, dedupeTags, fromSyncData, parseSyncData, toSyncData, type SyncData } from './data';
import { deepEqual, merge3 } from './merge';

export type SyncConfig = {
  /** Adresse des Orbit-Servers, z. B. https://orbit-mcp.onrender.com */
  url: string;
  /** ORBIT_TOKEN des Servers. */
  token: string;
  /** Kennung der Server-Datenbank beim letzten Abgleich. Ist sie neu, gibt es keinen gemeinsamen Ausgangspunkt mehr. */
  serverId: string;
  /** Stand beim letzten Abgleich: der gemeinsame Ausgangspunkt fürs Zusammenführen. */
  base: SyncData | null;
  version: number;
  lastSync: number | null;
};

const CONFIG_KEY = 'orbit.sync.v1';
const EMPTY_CONFIG: SyncConfig = { url: '', token: '', serverId: '', base: null, version: 0, lastSync: null };

/** Immer dieselbe Reihenfolge der Felder wie beim Einlesen, sonst legt der Speicher bei jedem Laden eine Sicherung an. */
function makeConfig(c: SyncConfig): SyncConfig {
  return { url: c.url, token: c.token, serverId: c.serverId, base: c.base, version: c.version, lastSync: c.lastSync };
}

function parseConfig(raw: string): SyncConfig {
  const r = JSON.parse(raw) as Partial<Record<keyof SyncConfig, unknown>> | null;
  if (!r || typeof r !== 'object') throw new Error('Unerwartetes Format');
  return makeConfig({
    url: typeof r.url === 'string' ? r.url : '',
    token: typeof r.token === 'string' ? r.token : '',
    serverId: typeof r.serverId === 'string' ? r.serverId : '',
    base: r.base && typeof r.base === 'object' ? parseSyncData(r.base) : null,
    version: typeof r.version === 'number' && Number.isInteger(r.version) ? r.version : 0,
    lastSync: typeof r.lastSync === 'number' ? r.lastSync : null,
  });
}

export const syncConfigStore = () => storeFor(CONFIG_KEY, parseConfig, EMPTY_CONFIG);

// ---------------------------------------------------------------------------------------------
// Status (nur im Speicher)

export type SyncStatus = { busy: boolean; error: string | null };
let status: SyncStatus = { busy: false, error: null };
const statusListeners = new Set<() => void>();
function setStatus(next: Partial<SyncStatus>) {
  status = { ...status, ...next };
  statusListeners.forEach((listener) => listener());
}
export const syncStatus = {
  get: () => status,
  subscribe: (listener: () => void) => {
    statusListeners.add(listener);
    return () => {
      statusListeners.delete(listener);
    };
  },
};

// ---------------------------------------------------------------------------------------------
// Server

class SyncError extends Error {}

/** `orbit-mcp.onrender.com/mcp/` → `https://orbit-mcp.onrender.com` (auch die Connector-Adresse wird erkannt). */
export function normalizeUrl(input: string): string {
  let url = input.trim().replace(/\/+$/, '').replace(/\/mcp$/i, '').replace(/\/+$/, '');
  if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`;
  return url;
}

type Server = { url: string; token: string };

/** Erster Aufruf nach einer Pause: Render weckt den kostenlosen Server erst auf, das dauert bis zu einer Minute. */
const TIMEOUT_MS = 75_000;

async function call(server: Server, method: 'GET' | 'PUT', path: string, body?: unknown): Promise<{ status: number; json: any }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(`${server.url}${path}`, {
      method,
      headers: { Authorization: `Bearer ${server.token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch {
    throw new SyncError('Server nicht erreichbar. Stimmt die Adresse, und bist du online?');
  } finally {
    clearTimeout(timer);
  }
  if (response.status === 401) throw new SyncError('Der Schlüssel stimmt nicht.');
  if (response.status === 503) throw new SyncError('Auf dem Server fehlt der Schlüssel (ORBIT_TOKEN).');
  if (response.status === 404) throw new SyncError('Unter dieser Adresse läuft kein Orbit-Server.');
  if (!response.ok && response.status !== 409) throw new SyncError(`Der Server antwortet mit Fehler ${response.status}.`);
  try {
    return { status: response.status, json: await response.json() };
  } catch {
    throw new SyncError('Unter dieser Adresse läuft kein Orbit-Server.');
  }
}

const versionOf = (json: any): number => {
  if (!json || !Number.isInteger(json.version)) throw new SyncError('Unerwartete Antwort vom Server.');
  return json.version;
};

const idOf = (json: any): string => {
  if (!json || typeof json.id !== 'string' || !json.id) throw new SyncError('Unerwartete Antwort vom Server.');
  return json.id;
};

// ---------------------------------------------------------------------------------------------
// Abgleich

const appStores = () => [tasksStore(), habitsStore(), tagsStore()] as const;

function readLocal(): SyncData {
  const [tasks, habits, tags] = appStores();
  return toSyncData(tasks.get().value, habits.get().value, tags.get().value);
}

/** Während der Abgleich selbst schreibt, lösen die Änderungen keinen neuen Abgleich aus. */
let applying = false;

function writeLocal(current: SyncData, next: SyncData) {
  const [tasks, habits, tags] = appStores();
  const app = fromSyncData(next);
  applying = true;
  try {
    if (!deepEqual(current.tasks, next.tasks)) tasks.set(app.tasks);
    if (!deepEqual(current.habits, next.habits)) habits.set(app.habits);
    if (!deepEqual(current.tags, next.tags)) tags.set(app.tags);
  } finally {
    applying = false;
  }
}

const sameServer = (a: Server, b: Server) => a.url === b.url && a.token === b.token;

/** Ein Durchgang. Gibt zurück, ob gleich noch einer nötig ist (es wurde währenddessen lokal geändert). */
async function syncOnce(): Promise<boolean> {
  const configStore = syncConfigStore();
  await configStore.whenLoaded();
  const config = configStore.get().value;
  if (!config.url || !config.token) return false;
  const stores = appStores();
  await Promise.all(stores.map((s) => s.whenLoaded()));
  // Konnte etwas nicht gelesen werden, sähe es wie gelöscht aus: dann lieber gar nicht abgleichen.
  if (!stores.every((s) => s.canSave())) {
    throw new SyncError('Die Daten auf diesem Gerät ließen sich nicht lesen. Der Abgleich pausiert, damit nichts verloren geht.');
  }

  const local = readLocal();
  // Ging auf dem Gerät beim Lesen etwas verloren, ist das Fehlende nicht gelöscht: nur zusammenlegen.
  let base = stores.some((s) => s.damaged()) ? null : config.base;
  let serverId = config.serverId;
  /**
   * Stand vom Server übernehmen. Ist es eine andere Datenbank als beim letzten Mal (abgelaufen und neu angelegt),
   * sähe ihr leerer Stand aus wie „alles gelöscht“. Dann gibt es keinen Ausgangspunkt mehr: nur zusammenlegen.
   */
  const fromServer = (json: any) => {
    const id = idOf(json);
    if (id !== serverId) {
      serverId = id;
      base = null;
    }
    return { version: versionOf(json), data: parseSyncData(json.data) };
  };

  let remote: { version: number; data: SyncData } | null = null;
  if (base && deepEqual(local, base)) {
    // Hier hat sich nichts geändert: reicht die Versionsnummer, ist nichts zu tun.
    const { json } = await call(config, 'GET', `/api/data?known=${config.version}`);
    if (json?.unchanged && idOf(json) === serverId) remote = { version: versionOf(json), data: base };
    else if (!json?.unchanged) remote = fromServer(json);
  }
  if (!remote) remote = fromServer((await call(config, 'GET', '/api/data')).json);

  let merged: SyncData = remote.data;
  for (let attempt = 0; ; attempt += 1) {
    merged = dedupeTags(parseSyncData(merge3(base ?? EMPTY_SYNC, local, remote.data, base !== null)));
    if (deepEqual(merged, remote.data)) break;
    const { status: code, json } = await call(config, 'PUT', '/api/data', { baseVersion: remote.version, data: merged });
    if (code !== 409) {
      remote = { version: versionOf(json), data: merged };
      break;
    }
    // Inzwischen hat jemand anderes gespeichert (Claude oder ein anderes Gerät): mit dessen Stand neu zusammenführen.
    if (attempt >= 3) throw new SyncError('Gerade ändern zu viele gleichzeitig. Gleich noch einmal.');
    remote = fromServer(json);
  }

  // Inzwischen getrennt oder anderer Server: Ergebnis verwerfen.
  if (!sameServer(configStore.get().value, config)) return false;
  // Was während des Abgleichs auf dem Gerät geändert wurde, bleibt erhalten und geht beim nächsten Mal mit.
  const now = readLocal();
  const final = deepEqual(now, local) ? merged : dedupeTags(parseSyncData(merge3(local, now, merged)));
  writeLocal(now, final);
  configStore.set((c) => makeConfig({ ...c, serverId, base: merged, version: remote.version, lastSync: Date.now() }));
  stores.forEach((s) => s.repaired());
  return !deepEqual(final, merged);
}

let running: Promise<void> | null = null;
let again = false;

/** Jetzt abgleichen. Läuft schon einer, kommt danach noch einer. */
export function syncNow(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    setStatus({ busy: true });
    try {
      do {
        again = false;
        if (await syncOnce()) again = true;
      } while (again);
      setStatus({ busy: false, error: null });
    } catch (error) {
      setStatus({ busy: false, error: error instanceof SyncError ? error.message : 'Abgleich fehlgeschlagen.' });
    }
  })().finally(() => {
    running = null;
  });
  return running;
}

/** Verbindet mit einem Orbit-Server (prüft Adresse und Schlüssel) und gleicht gleich ab. Wirft mit Meldung. */
export async function connect(urlInput: string, tokenInput: string): Promise<void> {
  const server = { url: normalizeUrl(urlInput), token: tokenInput.trim() };
  if (!server.url) throw new Error('Bitte die Adresse des Servers eintragen.');
  if (!server.token) throw new Error('Bitte den Schlüssel eintragen.');
  try {
    idOf((await call(server, 'GET', '/api/data?known=-1')).json);
  } catch (error) {
    throw new Error(error instanceof SyncError ? error.message : 'Verbinden fehlgeschlagen.');
  }
  // Neu verbunden: kein gemeinsamer Ausgangspunkt, beim ersten Abgleich wird nur zusammengelegt, nie gelöscht.
  syncConfigStore().set(makeConfig({ ...server, serverId: '', base: null, version: 0, lastSync: null }));
  setStatus({ error: null });
  await syncNow();
}

/** Trennt die Verbindung. Die Daten auf dem Gerät und auf dem Server bleiben, wie sie sind. */
export function disconnect() {
  syncConfigStore().set(EMPTY_CONFIG);
  setStatus({ error: null });
}

// ---------------------------------------------------------------------------------------------
// Wann abgeglichen wird

const POLL_MS = 60_000;

const visible = () => (Platform.OS === 'web' ? typeof document === 'undefined' || document.visibilityState === 'visible' : AppState.currentState === 'active');
const configured = () => {
  const c = syncConfigStore().get().value;
  return !!c.url && !!c.token;
};

/**
 * Beim Start, nach jeder Änderung (kurz verzögert), wenn die App wieder in den Vordergrund kommt und jede Minute,
 * solange sie offen ist (so kommt an, was Claude angelegt hat). Gibt eine Funktion zum Aufräumen zurück.
 */
export function startSync(): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const soon = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (configured()) void syncNow();
    }, 1500);
  };

  const unsubscribe = appStores().map((store) => {
    let previous = store.get();
    return store.subscribe(() => {
      const next = store.get();
      // Das erste Laden ist keine Änderung, und was der Abgleich selbst schreibt, auch nicht.
      const changed = previous.loaded && next.value !== previous.value;
      previous = next;
      if (changed && !applying) soon();
    });
  });
  unsubscribe.push(syncConfigStore().subscribe(() => {}));

  const poll = setInterval(() => {
    if (visible() && configured()) void syncNow();
  }, POLL_MS);

  const onVisible = () => {
    if (visible() && configured()) void syncNow();
  };
  let removeVisibility: () => void;
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisible);
    removeVisibility = () => document.removeEventListener('visibilitychange', onVisible);
  } else {
    const sub = AppState.addEventListener('change', onVisible);
    removeVisibility = () => sub.remove();
  }

  void syncConfigStore()
    .whenLoaded()
    .then(() => {
      if (configured()) void syncNow();
    });

  return () => {
    if (timer) clearTimeout(timer);
    clearInterval(poll);
    removeVisibility();
    unsubscribe.forEach((fn) => fn());
  };
}
