/** Kurze, praktisch eindeutige ID für neue Einträge. Ohne React, damit auch der Orbit-Server sie nutzen kann. */
export function newId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}
