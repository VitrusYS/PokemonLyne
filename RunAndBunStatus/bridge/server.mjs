import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateSnapshot } from './validate.mjs';
import { createSseClient } from './sse-client.mjs';

export async function startBridge({
  file,
  port = 55641,
  origins = [],
  interval = 250,
  staleMs = 3000,
} = {}) {
  if (!file) throw new Error('A feed file is required');
  const allowed = new Set(origins),
    clients = new Set();
  let state = {
    apiVersion: 1,
    connection: 'waiting',
    snapshot: null,
    observationSnapshot: null,
    error: null,
    receivedAt: null,
  };
  let stopped = false,
    modified = 0,
    signature = '',
    eventId = 0,
    lastBroadcast = '';
  const envelope = () => ({
    ...state,
    sourceUpdatedAt: modified ? new Date(modified).toISOString() : null,
  });
  function broadcast() {
    const body = JSON.stringify(envelope());
    if (body === lastBroadcast) return;
    lastBroadcast = body;
    const event = `id: ${++eventId}\nevent: state\ndata: ${body}\n\n`;
    for (const client of clients) client.send(event);
  }
  async function poll() {
    try {
      const stat = await fs.stat(file);
      if (stat.size > 2 * 1024 * 1024) throw new Error('Feed exceeds 2 MiB');
      const sig = `${stat.mtimeMs}:${stat.size}`;
      if (sig !== signature) {
        const s = validateSnapshot(JSON.parse(await fs.readFile(file, 'utf8')));
        modified = stat.mtimeMs;
        signature = sig;
        state.receivedAt = new Date().toISOString();
        if (s.kind === 'error') {
          state.connection = 'error';
          state.error = s.error;
          state.observationSnapshot = s.observations?.length ? s : null;
        } else {
          state.snapshot = s;
          state.observationSnapshot = null;
          state.error = null;
          state.connection = 'live';
        }
      }
      if (!state.error) state.connection = Date.now() - modified > staleMs ? 'stale' : 'live';
    } catch (e) {
      if (e.code === 'ENOENT') {
        if (modified && Date.now() - modified > staleMs) state.connection = 'stale';
      } else {
        state.connection = 'error';
        state.observationSnapshot = null;
        state.error = { code: 'INVALID_FEED', message: e.message };
        signature = '';
      }
    }
    broadcast();
    if (!stopped) timer = setTimeout(poll, interval);
  }
  const server = http.createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const host = (req.headers.host || '').split(':')[0];
    if (!['127.0.0.1', 'localhost'].includes(host)) {
      res.writeHead(403);
      return res.end('Invalid host');
    }
    const origin = req.headers.origin;
    const selfOrigin = `http://${req.headers.host}`;
    if (origin && origin !== selfOrigin && !allowed.has(origin)) {
      res.writeHead(403);
      return res.end('Origin not allowed');
    }
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
      res.writeHead(204);
      return res.end();
    }
    if (req.method !== 'GET') {
      res.writeHead(405, { Allow: 'GET, OPTIONS' });
      return res.end();
    }
    const route = req.url?.split('?')[0];
    if (route === '/v1/state') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify(envelope()));
    }
    if (route === '/v1/events') {
      if (clients.size >= 32) {
        res.writeHead(503);
        return res.end('Too many subscribers');
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      const client = createSseClient(res, () => clients.delete(client));
      clients.add(client);
      client.send(`retry: 1000\nevent: state\ndata: ${JSON.stringify(envelope())}\n\n`);
      return;
    }
    if (route === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(
        JSON.stringify({ ok: true, connection: state.connection, sourceFile: path.resolve(file) }),
      );
    }
    res.writeHead(404);
    res.end('Use GET /v1/state or GET /v1/events');
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  let timer;
  await poll();
  const heartbeat = setInterval(() => {
    for (const client of clients) client.heartbeat();
  }, 15000);
  return {
    port: server.address().port,
    async close() {
      stopped = true;
      clearTimeout(timer);
      clearInterval(heartbeat);
      for (const client of clients) client.close();
      await new Promise((r) => server.close(r));
    },
  };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2),
    options = {
      file: path.resolve(fileURLToPath(new URL('../live-state.json', import.meta.url))),
      origins: [],
    };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--file') options.file = path.resolve(args[++i]);
    else if (args[i] === '--port') options.port = Number(args[++i]);
    else if (args[i] === '--origin') options.origins.push(args[++i]);
    else throw new Error('Unknown argument: ' + args[i]);
  }
  const bridge = await startBridge(options);
  console.log(`Run & Bun bridge: http://127.0.0.1:${bridge.port}/v1/state`);
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, () => bridge.close().then(() => process.exit()));
}
