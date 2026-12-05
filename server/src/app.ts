// Der Orbit-Server über HTTP:
//   /mcp        die Verbindung für Claude (MCP, Streamable HTTP, ohne Sitzungen)
//   /api/data   Abgleich mit der App: Stand holen (GET) und speichern (PUT, nur wenn die Version noch stimmt)
//   /health     für Render: läuft der Server?
// Alles außer /health und / braucht den Schlüssel (ORBIT_TOKEN) als „Authorization: Bearer …“.

import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';

import { parseSyncData } from '../../src/lib/sync/data';
import { createMcpServer } from './mcp';
import type { Store } from './store';

const API_LIMIT = 5 * 1024 * 1024;
const MCP_LIMIT = 1024 * 1024;

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const digest = (value: string) => createHash('sha256').update(value).digest();

/** Schlüssel aus „Authorization: Bearer …“, „Authorization: …“ oder „X-Api-Key: …“. */
function presentedKey(req: IncomingMessage): string {
  const auth = req.headers.authorization?.trim() ?? '';
  if (auth) return auth.replace(/^bearer\s+/i, '').trim();
  const apiKey = req.headers['x-api-key'];
  return (Array.isArray(apiKey) ? apiKey[0] : apiKey)?.trim() ?? '';
}

function cors(res: ServerResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'authorization, x-api-key, content-type, mcp-session-id, mcp-protocol-version, last-event-id');
  res.setHeader('Access-Control-Expose-Headers', 'mcp-session-id, mcp-protocol-version');
  res.setHeader('Access-Control-Max-Age', '86400');
}

function send(res: ServerResponse, status: number, body: unknown) {
  if (res.headersSent) return;
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(text);
}

async function readJson(req: IncomingMessage, limit: number): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new HttpError(413, 'Zu groß.');
    chunks.push(chunk as Buffer);
  }
  if (!size) return undefined;
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Kein gültiges JSON.');
  }
}

/** Die öffentliche Adresse des Servers, wie Render sie weiterreicht. */
function origin(req: IncomingMessage): string {
  const proto = String(req.headers['x-forwarded-proto'] ?? 'http').split(',')[0].trim();
  return `${proto}://${req.headers.host ?? 'localhost'}`;
}

export function createApp({ token, store }: { token: string; store: Store }): Server {
  const expected = token ? digest(token) : null;
  const authorized = (req: IncomingMessage) => {
    const key = presentedKey(req);
    return !!expected && !!key && timingSafeEqual(digest(key), expected);
  };

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname.replace(/\/+$/, '') || '/';
    cors(res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204).end();
      return;
    }

    if (path === '/health') return send(res, 200, 'ok');
    if (path === '/') {
      return send(
        res,
        200,
        `Orbit-Server läuft.\n\nAdresse für Claude (Connector): ${origin(req)}/mcp\nAnmeldung: API key = dein ORBIT_TOKEN (als Authorization: Bearer).\n${token ? '' : '\nACHTUNG: ORBIT_TOKEN ist nicht gesetzt, alle Anfragen werden abgelehnt.\n'}`,
      );
    }
    if (path !== '/mcp' && path !== '/api/data') return send(res, 404, { error: 'Nicht gefunden.' });

    if (!expected) return send(res, 503, { error: 'Auf dem Server fehlt ORBIT_TOKEN.' });
    if (!authorized(req)) {
      res.setHeader('WWW-Authenticate', 'Bearer realm="orbit"');
      return send(res, 401, { error: 'Schlüssel fehlt oder ist falsch.' });
    }

    if (path === '/api/data') {
      if (req.method === 'GET') {
        const state = await store.read();
        // Kennt die App diese Version schon, reicht die Nummer (mit der Kennung, falls die Datenbank neu ist).
        if (url.searchParams.get('known') === String(state.version)) return send(res, 200, { id: state.id, version: state.version, unchanged: true });
        return send(res, 200, state);
      }
      if (req.method === 'PUT') {
        const body = (await readJson(req, API_LIMIT)) as { baseVersion?: unknown; data?: unknown } | undefined;
        if (!body || !Number.isInteger(body.baseVersion)) throw new HttpError(400, 'baseVersion fehlt.');
        const version = await store.write(body.baseVersion as number, parseSyncData(body.data));
        if (version === null) return send(res, 409, await store.read());
        return send(res, 200, { version });
      }
      return send(res, 405, { error: 'Nur GET und PUT.' });
    }

    // MCP ohne Sitzungen: jede Nachricht ist eine eigene Anfrage, Antworten kommen direkt als JSON.
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return send(res, 405, { jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null });
    }
    const body = await readJson(req, MCP_LIMIT);
    const server = createMcpServer(store);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      transport.close().catch(() => {});
      server.close().catch(() => {});
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  }

  return createServer((req, res) => {
    const started = Date.now();
    res.on('finish', () => {
      // Nur Methode, Pfad und Status, nie Inhalte oder Schlüssel.
      console.log(`${req.method} ${(req.url ?? '').split('?')[0]} ${res.statusCode} ${Date.now() - started}ms`);
    });
    handle(req, res).catch((error: unknown) => {
      if (error instanceof HttpError) return send(res, error.status, { error: error.message });
      console.error('Fehler:', error);
      send(res, 500, { error: 'Interner Fehler.' });
    });
  });
}
