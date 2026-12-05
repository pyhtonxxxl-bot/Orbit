// Der Server über HTTP: Schlüssel, Abgleich mit Versionen und die MCP-Verbindung mit dem echten MCP-Client.
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import { EMPTY_SYNC, toSyncData } from '../../src/lib/sync/data';
import { createApp } from '../src/app';
import { memoryStore } from '../src/store';

// Antworten des Servers, nur so genau wie die Tests sie brauchen.
type Json = { id: string; version: number; unchanged?: boolean; data: { tasks: Record<string, { title: string }> } };
const json = async (res: Response) => (await res.json()) as Json;

const TOKEN = 'geheim+/=123';
let base = '';
let close: () => Promise<void>;

before(async () => {
  const store = await memoryStore();
  const server = createApp({ token: TOKEN, store });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => new Promise((resolve) => server.close(() => resolve()));
});
after(() => close());

const auth = { Authorization: `Bearer ${TOKEN}` };

test('Ohne oder mit falschem Schlüssel: 401', async () => {
  assert.equal((await fetch(`${base}/api/data`)).status, 401);
  assert.equal((await fetch(`${base}/api/data`, { headers: { Authorization: 'Bearer falsch' } })).status, 401);
  assert.equal((await fetch(`${base}/mcp`, { method: 'POST' })).status, 401);
  assert.equal((await fetch(`${base}/api/data`, { headers: { 'x-api-key': TOKEN } })).status, 200);
  assert.equal((await fetch(`${base}/health`)).status, 200);
});

test('Abgleich: speichern nur mit passender Version, sonst 409 mit dem aktuellen Stand', async () => {
  const first = await json(await fetch(`${base}/api/data`, { headers: auth }));
  const data = toSyncData({ '2026-12-07': [{ id: 'a', title: 'Mathe', done: false, createdAt: 1 }] }, [], []);
  const put = await fetch(`${base}/api/data`, { method: 'PUT', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ baseVersion: first.version, data }) });
  assert.equal(put.status, 200);
  const { version } = await json(put);
  assert.equal(version, first.version + 1);

  const stale = await fetch(`${base}/api/data`, { method: 'PUT', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ baseVersion: first.version, data: EMPTY_SYNC }) });
  assert.equal(stale.status, 409);
  const current = await json(stale);
  assert.equal(current.version, version);
  assert.equal(current.data.tasks.a.title, 'Mathe');

  const known = await json(await fetch(`${base}/api/data?known=${version}`, { headers: auth }));
  assert.deepEqual(known, { id: first.id, version, unchanged: true });
  assert.match(first.id, /^[0-9a-f-]{36}$/);
  assert.equal(current.id, first.id);
});

test('MCP: Werkzeuge auflisten, Todo anlegen und lesen', async () => {
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: auth } }));
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ['check_habit', 'check_todo', 'create_habit', 'create_todo', 'list_categories', 'list_habits', 'list_todos']);
  assert.ok(tools.every((t) => t.annotations && typeof t.annotations.readOnlyHint === 'boolean'));

  const created = await client.callTool({ name: 'create_todo', arguments: { title: 'Vokabeln', category: 'Schule' } });
  assert.match(JSON.stringify(created.content), /Angelegt/);
  const listed = await client.callTool({ name: 'list_todos', arguments: {} });
  assert.match(JSON.stringify(listed.content), /Vokabeln · Schule/);

  const bad = await client.callTool({ name: 'check_todo', arguments: { id: 'gibtsnicht' } });
  assert.equal(bad.isError, true);
  await client.close();

  // Was Claude angelegt hat, sieht die App beim nächsten Abgleich.
  const state = await json(await fetch(`${base}/api/data`, { headers: auth }));
  assert.ok(Object.values(state.data.tasks).some((t) => t.title === 'Vokabeln'));
});
