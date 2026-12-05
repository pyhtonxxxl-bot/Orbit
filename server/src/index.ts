// Startet den Orbit-Server. Umgebungsvariablen:
//   ORBIT_TOKEN      Schlüssel für App und Claude (auf Render automatisch erzeugt)
//   DATABASE_URL     Postgres (auf Render aus der Datenbank „orbit-db“); ohne: im Speicher
//   ORBIT_DATA_FILE  ohne Datenbank: Datei, in der der Stand liegt (zum Ausprobieren)
//   PORT             von Render gesetzt
//   TZ               Zeitzone für „heute“, Standard Europe/Berlin

import { createApp } from './app';
import { memoryStore, pgStore } from './store';

process.env.TZ ||= 'Europe/Berlin';

const token = (process.env.ORBIT_TOKEN ?? '').trim();
const port = Number(process.env.PORT) || 3000;
const databaseUrl = process.env.DATABASE_URL?.trim();

const store = databaseUrl ? pgStore(databaseUrl) : await memoryStore(process.env.ORBIT_DATA_FILE);
if (!token) console.error('ORBIT_TOKEN fehlt: der Server lehnt alle Anfragen ab, bis er gesetzt ist.');
if (!databaseUrl) {
  console.warn(
    process.env.ORBIT_DATA_FILE
      ? `Keine DATABASE_URL: Daten liegen in ${process.env.ORBIT_DATA_FILE}.`
      : 'Keine DATABASE_URL: Daten liegen nur im Speicher und sind beim Neustart weg.',
  );
}

const server = createApp({ token, store });
server.listen(port, () => console.log(`Orbit-Server hört auf Port ${port}.`));

const stop = () => {
  server.close(() => {
    store.close().finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(0), 5000).unref();
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
