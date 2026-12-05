import { useSyncExternalStore } from 'react';

import { useStore } from './storage';
import { connect, disconnect, normalizeUrl, syncConfigStore, syncNow, syncStatus } from './sync/engine';

/** Verbindung zum Orbit-Server (für Claude und weitere Geräte): Stand, Status und Aktionen für die Einstellungen. */
export function useSync() {
  const { value: config, loaded } = useStore(syncConfigStore());
  const { busy, error } = useSyncExternalStore(syncStatus.subscribe, syncStatus.get, syncStatus.get);
  return {
    loaded,
    connected: !!config.url && !!config.token,
    url: config.url,
    token: config.token,
    lastSync: config.lastSync,
    busy,
    error,
    connect,
    disconnect,
    syncNow,
    /** Adresse, die in Claude als Connector eingetragen wird. */
    connectorUrl: config.url ? `${normalizeUrl(config.url)}/mcp` : '',
  };
}
