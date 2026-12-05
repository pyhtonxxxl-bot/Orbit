# Orbit

Eine minimalistische Life-Tracking-App fürs Handy **und** den PC, dein privater Manager statt zehn einzelner Apps.

- **Start:** ein ruhiger Sperrbildschirm: links ein unscharfer Statuenkopf, rechts ORBIT. Du entsperrst am Handy, indem du die Leiste nach rechts wischst, am PC mit **gedrückter Leertaste**.
- **Startseite:** Begrüßung, dann dein Tag aufgeteilt in **Habits** (jeden Tag dasselbe abhaken) und **Todos** (Aufgaben für heute), darunter die kommenden Werkzeuge. Die Seitenleiste (am Handy über das Menü-Symbol) führt zu allen Seiten.
- **Habits:** jeden Tag eine frische Liste mit Kästchen, aufgebaut wie die Todos. Welche Habits an welchen Wochentagen anstehen, legst du in den Einstellungen fest. Dazu die Serie („10 Tage in Folge“).
- **Todos:** ein Wochen-Planer im Stil von [weekstack.io](https://weekstack.io/), sieben gestapelte Tagesbänder von hell nach dunkel. Neue Aufgaben fragen zuerst nach der Kategorie (z. B. Schule, Arbeit, Privat), dann nach dem Namen. Jede Aufgabe kann ein „Bis“-Datum (dann steht sie jeden Tag bis dahin drin, oder nur an den Tagen, die du im Mini-Kalender wählst), gearbeitete Stunden, einen Link und Tags haben.
- **Kalender:** verbindet deinen Google Kalender. Orbit schlägt aus deinen Terminen Todos und Habits vor (Lernen ab ein paar Tagen vor einer Klausur, Training als Habit, Termine zum Nicht-Vergessen). Du übernimmst jeden Vorschlag einzeln, änderst Titel oder Wochentage oder ignorierst ihn. Auf Wunsch macht Claude die Vorschläge (mit deinem eigenen Anthropic-Schlüssel), sonst rechnet Orbit nach Regeln auf dem Gerät.
- **Health Zyklus:** feste Zeiten fürs Essen und Training, mit Studien begründet. Erst liest du, warum (kurz, in eigenen Worten, mit Links zu den Studien), dann gibst du Körper, Alltag, Gewohnheiten und Gesundheit an und drehst am **Tagesrad** deinen Schlaf, deine Mahlzeiten und dein Training zurecht. Orbit rechnet daraus Tagesbedarf, Eiweiß pro Mahlzeit, dein Leistungshoch und wie lange jede Muskelgruppe Erholung braucht (Superkompensation). Jeden Tag hakst du Mahlzeiten ab und trägst Trainings ein.
- **Claude als Sekretär:** In Claude sagst du „Leg mir für morgen Vokabeln lernen in Schule an“ oder „Was steht diese Woche an?“, und Claude liest, legt an und hakt ab, direkt in Orbit. Dafür läuft ein kleiner eigener Orbit-Server (kostenlos bei Render), mit dem sich deine Geräte abgleichen. Einrichten: siehe [Claude verbinden](#claude-verbinden).
- **Einstellungen:** Habits anlegen und festlegen, an welchen Tagen sie sich wiederholen; Kategorien (z. B. Schule) anlegen, umbenennen und löschen; Claude verbinden; die Darstellung zwischen Hell und Dunkel (schwarz/grau) umschalten.

**Am PC** liegt die ganze Woche offen da, links der Tag, rechts die Aufgaben:

<img src="docs/screens/pc.png" width="820" />

**Am Handy** tippst du einen Tag an, er klappt auf:

| Heute aufgeklappt | Woche |
| --- | --- |
| <img src="docs/screens/heute.png" width="260" /> | <img src="docs/screens/woche.png" width="260" /> |

## Was die Todos können

- Woche von Montag bis Sonntag, heute mit Datum und Uhrzeit
- Ein Tag ist offen (beim Start heute), ein Klick auf einen anderen Tag klappt diesen auf und die übrigen zu, am Handy wie am PC
- Neue Aufgabe: „+ Aufgabe hinzufügen“, das Plus unten (am Handy schwebend unten rechts) oder die Taste **N**
- Abhaken mit dem Kästchen, danach fragt eine kleine Zeile nach den gearbeiteten **Stunden** (½, 1, 2, 3 oder eine eigene Zahl, überspringen geht)
- Ein Klick auf die Beschreibung öffnet ein kleines Fenster (am PC rechts über der Liste, am Handy von unten) mit:
  - **Bis:** die Aufgabe steht jeden Tag bis dahin in der Liste, wird pro Tag abgehakt und ist am letzten Tag orange markiert („Fällig“, danach „Überfällig“)
  - **Tage:** mit Bis wählst du im Mini-Kalender, an welchen Tagen davor sie in der Liste steht (sonst jeden Tag; der Fälligkeitstag ist immer dabei)
  - **Stunden:** für den Tag, plus Summe über alle Tage
  - **Link:** einfügen und mit einem Klick öffnen
  - **Tags:** z. B. Schule, Arbeit, Privat
  - Schließen mit × oder **Escape**, löschen mit „Aufgabe löschen“
- Zwischen den Wochen blättern, am PC auch mit den Tasten **←** **→**, **T** springt zu heute
- Speichert lokal: am Handy auf dem Gerät, am PC im Browser
- Ab 860 px Inhaltsbreite (Fenster ohne Seitenleiste) automatisch das PC-Layout, darunter das Handy-Layout

## Am PC starten

Einmalig [Node.js](https://nodejs.org/) (LTS-Version) installieren. Dann im Projektordner:

```bash
npm install
npm run web
```

Danach öffnet sich Orbit im Browser, meist unter http://localhost:8081.

## Online stellen (Render)

Orbit im Browser besteht nur aus fertigen Dateien (`dist/`), dafür braucht es keinen Server. Auf Render deshalb als **Static Site** anlegen, nicht als Web Service: Static Sites sind kostenlos, schlafen nie ein und zeigen keinen „Service waking up“-Bildschirm.

1. [Render Dashboard](https://dashboard.render.com/) → **New** → **Blueprint** → dieses Repo wählen. Render liest `render.yaml` und legt die Static Site „orbit“ an (Build: `npm ci && npm run build:web`, Ordner: `dist`), dazu den Orbit-Server „orbit-mcp“ und die Datenbank „orbit-db“ für Claude (siehe [Claude verbinden](#claude-verbinden)). Hast du den Blueprint schon, übernimmt Render die neuen Teile beim nächsten Sync (Blueprint → **Manual Sync**).
2. Einen alten **Web Service** für Orbit löschen (Service → Settings → Delete), sonst bleibt dessen Adresse beim Lade-Bildschirm hängen.

Jeder Push auf `main` baut die Seite automatisch neu.

## Am Handy starten

```bash
npm run start
```

Den QR-Code mit der App **Expo Go** (iPhone/Android) scannen.

## Mit Claude Code weiterbauen

Das Repo ist für [Claude Code](https://claude.ai/code) eingerichtet:

- **`CLAUDE.md`** enthält die Projektregeln: Design-Prinzipien, beide Layouts (Handy + PC), Deutsch als UI-Sprache und die Prüfbefehle. Claude liest sie bei jeder Session automatisch.
- **`.claude/hooks/session-start.sh`** installiert in Cloud-Sessions (claude.ai/code) automatisch alle Pakete.
- **CI** (`.github/workflows/ci.yml`) prüft jeden Pull Request: Typecheck, Lint, Web-Build, und für den Server Typecheck und Tests (mit Postgres).

Beispiel-Prompts für die nächsten Schritte:

> „Füge eine minimalistische Navigation hinzu: Woche · Training · Essen. Gleicher Graustufen-Look, am PC und am Handy.“

> „Baue den Trainingsplan-Editor: Pläne mit Übungen, Sätzen, Wiederholungen und Gewicht. Übungen sollen sich per Drag & Drop sortieren lassen.“

## Prüfen

```bash
npm run typecheck   # TypeScript
npm run lint        # ESLint
npm run build:web   # Web-Build nach dist/
cd server && npm run typecheck && npm test   # Orbit-Server
```

## Struktur

```
src/app/_layout.tsx        Fonts, Sperrbildschirm, App-Hülle
src/app/index.tsx          Startseite (Willkommen, Habits und Todos von heute, Werkzeuge)
src/app/habits.tsx         Habits als Tagesliste mit Serie
src/app/todos.tsx          Der Wochen-Planer
src/components/gate/       Sperrbildschirm und Wisch-Leiste zum Entsperren
src/components/shell/      Seitenleiste, Schublade fürs Handy, Kopfzeile
assets/lock/               Statuenkopf (Original und unscharfe Fassung, siehe scripts/make-lock-image.py)
src/app/einstellungen.tsx  Einstellungen (Habits, Tags, Darstellung)
src/app/kalender.tsx       Kalender: verbinden, Vorschläge prüfen, KI
src/app/zyklus/           Health Zyklus: Übersicht, Studien, Einrichten
src/components/health/    Tagesrad, Erholungskurve, Formular-Bausteine
src/components/            DayBand, TaskList, TaskItem, TaskPanel, DatePicker, HabitItem, Checkbox, WeekFooter
src/lib/date.ts            Wochen- und Datumslogik (deutsch)
src/lib/storage.ts         Lokales Speichern (ein gemeinsamer Speicher je Schlüssel)
src/lib/tasks.ts           Todos: reine Funktionen (auch der Server nutzt sie)
src/lib/useTasks.ts        Todos (Bis, Tage, Stunden, Link, Tags)
src/lib/useTags.ts         Tags
src/lib/useTaskPanel.ts    Welche Aufgabe im Fenster offen ist
src/lib/useHabits.ts       Habits und Serien (reine Funktionen in habits.ts, Kategorien in tags.ts)
src/lib/sync/              Abgleich mit dem Orbit-Server (Format, Zusammenführen, Ablauf)
src/components/ClaudeConnect.tsx  Einstellungen → Claude: Server verbinden, Connector-Anleitung
server/                    Orbit-Server: Claude-Connector (MCP) und Abgleich, eigenes Node-Paket
render.yaml                Render-Blueprint: App, Orbit-Server, Datenbank
src/lib/calendar.ts        Kalender: Termine und Vorschläge nach Regeln
src/lib/google.ts          Google Kalender lesen (nur im Browser)
src/lib/ai.ts              Vorschläge mit Claude
src/lib/health.ts          Health Zyklus: alle Rechnungen (Bedarf, Zeiten, Erholung)
src/lib/studies.ts         Studien-Texte und Quellen
src/lib/useHealth.ts       Health Zyklus speichern
src/lib/useLayout.ts       Handy- oder PC-Layout je nach Fensterbreite
src/theme.ts               Farben (Hell und Dunkel), Schrift, Abstände (hier wird der Look justiert)
src/lib/theme.tsx          Hell/Dunkel umschalten und merken
public/index.html          HTML-Hülle für den Browser
```

## Google Kalender verbinden

Orbit hat keinen eigenen Server. Deshalb braucht es einmal einen eigenen Google-Zugang (OAuth-Client-ID), etwa 10 Minuten:

1. In der [Google Cloud Console](https://console.cloud.google.com/projectcreate) ein Projekt anlegen, z. B. „Orbit“.
2. Die [Google Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com) aktivieren.
3. Den [OAuth-Zustimmungsbildschirm](https://console.cloud.google.com/apis/credentials/consent) einrichten: Typ „Extern“, App-Name „Orbit“, deine E-Mail. Unter „Testnutzer“ deine eigene Google-Adresse eintragen. Die App kann im Testmodus bleiben, dann kann sich nur anmelden, wen du dort einträgst.
4. Unter [Anmeldedaten](https://console.cloud.google.com/apis/credentials) eine „OAuth-Client-ID“ vom Typ „Webanwendung“ erstellen. Bei „Autorisierte JavaScript-Quellen“ `https://orbit-e610.onrender.com` eintragen (zum Testen am Rechner zusätzlich `http://localhost:8081`).
5. Die Client-ID (endet auf `.apps.googleusercontent.com`) in Orbit unter **Kalender → Einrichten** einfügen. Oder als Umgebungsvariable `EXPO_PUBLIC_GOOGLE_CLIENT_ID` bei Render eintragen, dann gilt sie auf jedem Gerät.

Orbit fragt nur Lese-Zugriff an und speichert den Google-Zugang nicht. Verbinden geht im Browser (auch am Handy unter orbit-e610.onrender.com).

**KI-Vorschläge (optional):** Unter **Kalender → Mit KI** einen eigenen API-Schlüssel aus der [Anthropic Console](https://console.anthropic.com/settings/keys) eintragen. Er bleibt nur auf deinem Gerät. An Claude gehen nur Titel, Tag und Uhrzeit der Termine. Jeder Durchlauf kostet über dein Anthropic-Konto wenige Cent.

## Claude verbinden

Damit Claude deine Todos und Habits lesen, anlegen und abhaken kann, braucht Orbit einen kleinen eigenen Server, der im Internet erreichbar ist. Er läuft kostenlos bei Render und hebt deine Daten in einer Datenbank auf; deine Geräte gleichen sich mit ihm ab. Etwa 10 Minuten:

1. **Server starten:** [Render Dashboard](https://dashboard.render.com/blueprints) → **New** → **Blueprint** → dieses Repo wählen (oder einen bestehenden Orbit-Blueprint per **Manual Sync** aktualisieren). Render legt „orbit-mcp“ (Server) und „orbit-db“ (Datenbank) an.
2. **Adresse und Schlüssel holen:** bei „orbit-mcp“ oben die Adresse kopieren (z. B. `https://orbit-mcp.onrender.com`), unter **Environment** den Wert von `ORBIT_TOKEN` (Render hat ihn zufällig erzeugt; er ist dein Passwort, nicht weitergeben).
3. **Orbit verbinden:** in Orbit **Einstellungen → Claude** Adresse und Schlüssel eintragen, **Verbinden**. Deine Todos, Habits und Kategorien wandern dabei auf den Server, nichts wird gelöscht. Weitere Geräte (Handy, PC) verbindest du genauso, dann haben alle denselben Stand.
4. **In Claude hinzufügen:** in Claude unter [Connectors](https://claude.ai/customize/connectors) → **Add** → **Add custom connector**:
   - Name: `Orbit`, URL: deine Adresse mit `/mcp` am Ende, z. B. `https://orbit-mcp.onrender.com/mcp` (Orbit zeigt sie dir zum Kopieren).
   - Anmeldung: **API key**, bei **Send as** „Authorization: Bearer“, dann den Schlüssel allein einfügen.
   - Gibt es kein „API key“: **No sign-in** wählen und unter **Request headers** `authorization` mit dem Wert `Bearer ` plus Schlüssel eintragen (mit Leerzeichen nach Bearer).
   - Im Free-Tarif geht ein Custom Connector, in Pro und Max mehrere.
5. **Fertig.** Im Chat über **+** den Connector Orbit einschalten und z. B. sagen: „Leg mir für morgen Vokabeln lernen in Schule an“ oder „Was steht diese Woche an?“.

In **Claude Code** geht es auch: `claude mcp add --transport http orbit https://orbit-mcp.onrender.com/mcp --header "Authorization: Bearer DEIN_SCHLÜSSEL"`.

**Was Claude kann:** Todos lesen (auch mehrere Wochen), anlegen (mit Kategorie, Tag, „Bis“, Link), abhaken (bei mehrtägigen pro Tag); Habits lesen, anlegen (mit Wochentagen), abhaken; Kategorien lesen. Löschen kann Claude nichts.

**Gut zu wissen:**
- Der kostenlose Server schläft nach 15 Minuten ohne Anfrage ein und braucht beim nächsten Mal bis zu einer Minute zum Aufwachen. Klappt eine Anfrage in Claude deshalb nicht, einfach noch einmal fragen.
- Die kostenlose Datenbank bei Render läuft **30 Tage** nach dem Anlegen ab. Danach hast du 14 Tage, sie auf einen bezahlten Plan zu heben, sonst löscht Render sie samt Daten. Die kostenlose Datenbank hat außerdem keine Backups ([Render: Deploy for Free](https://render.com/docs/free)). Deine Daten liegen aber zusätzlich auf jedem verbundenen Gerät. Läuft die Datenbank ab, legst du eine neue an (z. B. Blueprint → **Manual Sync**). Orbit merkt, dass es eine neue Datenbank ist, und lädt beim nächsten Abgleich alles vom Gerät wieder hoch, ohne etwas zu löschen. Oder du hebst die Datenbank rechtzeitig auf den kleinsten bezahlten Plan.
- Der Schlüssel bleibt auf deinen Geräten und geht nur an deinen eigenen Server. Wer ihn hat, kann deine Todos lesen und ändern. Neuer Schlüssel: bei „orbit-mcp“ unter Environment `ORBIT_TOKEN` ändern, dann Orbit neu verbinden und den Connector in Claude entfernen und neu hinzufügen.

Was als Nächstes kommt und welche Skills du dafür brauchst, steht in [docs/ROADMAP.md](docs/ROADMAP.md).
