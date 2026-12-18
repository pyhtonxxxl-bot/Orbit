// Die Werkzeuge, die Claude über die Verbindung („Connector“) bekommt. Texte auf Deutsch, weil die Daten und die
// Person deutsch sind. Jede Anfrage bekommt einen frischen MCP-Server (zustandslos), die Daten liegen im Store.

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import * as z from 'zod';

import { formatDay } from '../../src/lib/calendar';
import {
  OrbitError,
  WEEKDAY_NAMES,
  checkHabit,
  checkTodo,
  createHabit,
  createTodo,
  listCategories,
  listHabits,
  listTodos,
  today,
} from './orbit';
import { update, type Store } from './store';

const day = (what: string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum als JJJJ-MM-TT')
    .describe(what);

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const ADD = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
const CHECK = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

function instructions(): string {
  return [
    'Orbit ist die private Life-Tracking-App der Person, du hilfst wie ein Sekretär.',
    'Todos: Aufgaben an einem Tag, jede in genau einer Kategorie (z. B. Schule, Arbeit, Privat). Mit „Bis“ steht ein Todo an jedem Tag bis zu diesem Datum in der Liste und wird pro Tag abgehakt.',
    'Habits: wiederkehrend an bestimmten Wochentagen, an jedem dieser Tage einzeln abzuhaken.',
    `Heute ist ${formatDay(today())} (${today()}), Zeitzone Europe/Berlin. Daten immer als JJJJ-MM-TT.`,
    'Änderungen erscheinen in der App, sobald sie das nächste Mal abgleicht (geöffnet oder innerhalb einer Minute).',
    'Antworte der Person auf Deutsch, außer sie schreibt in einer anderen Sprache.',
  ].join('\n');
}

const ok = (text: string): CallToolResult => ({ content: [{ type: 'text', text }] });

/** Fehler, die Claude erklären kann, kommen als Text zurück; alles andere als kurze, allgemeine Meldung. */
async function run(work: () => Promise<string>): Promise<CallToolResult> {
  try {
    return ok(await work());
  } catch (error) {
    if (error instanceof OrbitError) return { content: [{ type: 'text', text: error.message }], isError: true };
    console.error('Werkzeug fehlgeschlagen:', error);
    return {
      content: [{ type: 'text', text: 'Der Orbit-Server konnte das gerade nicht erledigen (Datenbank nicht erreichbar?). Bitte gleich noch einmal versuchen.' }],
      isError: true,
    };
  }
}

export function createMcpServer(store: Store): McpServer {
  const server = new McpServer({ name: 'orbit', title: 'Orbit', version: '1.0.0' }, { instructions: instructions() });
  const read = async () => (await store.read()).data;

  server.registerTool(
    'list_todos',
    {
      title: 'Todos lesen',
      description:
        'Zeigt die Todos Tag für Tag, so wie sie in Orbit in der Liste stehen: erledigt [x] oder offen [ ], Kategorie, „bis“ bei mehrtägigen, und die ID zum Abhaken. Ohne Angaben die nächsten 7 Tage ab heute.',
      inputSchema: {
        from: day('Erster Tag, Standard: heute').optional(),
        to: day('Letzter Tag (einschließlich), Standard: 6 Tage nach „from“. Höchstens zwei Monate.').optional(),
        include_done: z.boolean().optional().describe('Auch erledigte zeigen (Standard: ja)'),
      },
      annotations: READ,
    },
    async ({ from, to, include_done }) => run(async () => listTodos(await read(), { from, to, includeDone: include_done })),
  );

  server.registerTool(
    'create_todo',
    {
      title: 'Todo anlegen',
      description:
        'Legt ein Todo in Orbit an. Jedes Todo gehört in genau eine Kategorie: nimm eine vorhandene (list_categories) oder einen neuen Namen, dann wird die Kategorie angelegt. Ohne Tag landet es bei heute. Mit „due“ steht es an jedem Tag bis dahin in der Liste (z. B. „bis Freitag lernen“).',
      inputSchema: {
        title: z.string().min(1).max(300).describe('Beschreibung, kurz wie in einer Liste, z. B. „Mathe Kapitel 3 lernen“'),
        category: z.string().min(1).max(60).describe('Name der Kategorie, z. B. „Schule“'),
        day: day('Tag, an dem es (zuerst) in der Liste steht, Standard: heute').optional(),
        due: day('Optional: bis wann (einschließlich). Dann steht es an jedem Tag von „day“ bis hierhin in der Liste.').optional(),
        link: z.string().max(2000).optional().describe('Optional: ein Link, z. B. zur Aufgabe oder zum Dokument'),
      },
      annotations: ADD,
    },
    async (input) => run(() => update(store, (data) => {
      const { data: next, message } = createTodo(data, input);
      return { data: next, result: message };
    })),
  );

  server.registerTool(
    'check_todo',
    {
      title: 'Todo abhaken',
      description:
        'Hakt ein Todo ab oder nimmt den Haken weg. Mehrtägige Todos werden pro Tag abgehakt, dafür „day“ angeben (Standard: heute). Die ID steht in list_todos; ein eindeutiger, genauer Titel geht auch.',
      inputSchema: {
        id: z.string().min(1).describe('ID aus list_todos (oder der genaue Titel)'),
        day: day('Bei mehrtägigen Todos: welcher Tag, Standard: heute').optional(),
        done: z.boolean().optional().describe('true = abhaken (Standard), false = Haken wegnehmen'),
      },
      annotations: CHECK,
    },
    async (input) => run(() => update(store, (data) => {
      const { data: next, message } = checkTodo(data, input);
      return { data: next, result: message };
    })),
  );

  server.registerTool(
    'list_habits',
    {
      title: 'Habits lesen',
      description: 'Zeigt alle Habits mit ihren Wochentagen und für einen Tag, ob sie dran und erledigt sind, dazu die Serie und die ID.',
      inputSchema: {
        day: day('Tag, Standard: heute').optional(),
      },
      annotations: READ,
    },
    async ({ day: d }) => run(async () => listHabits(await read(), { day: d })),
  );

  server.registerTool(
    'create_habit',
    {
      title: 'Habit anlegen',
      description: 'Legt ein Habit an, das sich an bestimmten Wochentagen wiederholt (ohne Angabe jeden Tag), z. B. „Lesen“ oder „Joggen“ Mo, Mi, Fr.',
      inputSchema: {
        title: z.string().min(1).max(120).describe('Name, z. B. „Lesen“'),
        weekdays: z.array(z.enum(WEEKDAY_NAMES)).min(1).max(7).optional().describe('Wochentage, z. B. ["Mo","Mi","Fr"]. Ohne Angabe: jeden Tag.'),
      },
      annotations: ADD,
    },
    async (input) => run(() => update(store, (data) => {
      const { data: next, message } = createHabit(data, input);
      return { data: next, result: message };
    })),
  );

  server.registerTool(
    'check_habit',
    {
      title: 'Habit abhaken',
      description: 'Hakt ein Habit für einen Tag ab oder nimmt den Haken weg. Geht nur an Tagen, an denen es dran ist.',
      inputSchema: {
        id: z.string().min(1).describe('ID aus list_habits (oder der genaue Name)'),
        day: day('Tag, Standard: heute').optional(),
        done: z.boolean().optional().describe('true = abhaken (Standard), false = Haken wegnehmen'),
      },
      annotations: CHECK,
    },
    async (input) => run(() => update(store, (data) => {
      const { data: next, message } = checkHabit(data, input);
      return { data: next, result: message };
    })),
  );

  server.registerTool(
    'list_categories',
    {
      title: 'Kategorien lesen',
      description: 'Zeigt die Kategorien, in die Todos kommen (z. B. Schule, Arbeit, Privat).',
      annotations: READ,
    },
    async () => run(async () => listCategories(await read())),
  );

  return server;
}
