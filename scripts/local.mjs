import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import { extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { handler } from '../server/http.js';

const root = new URL('../', import.meta.url);
const dist = new URL('dist/', root);
const assets = new Map([
  ['/', 'index.html'], ['/index.html', 'index.html'], ['/estilos.css', 'estilos.css'],
  ['/cotizar.js', 'cotizar.js'], ['/assets/admin.js', 'assets/admin.js'], ['/assets/admin.css', 'assets/admin.css']
]);
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

export function openDb(file) {
  const db = new DatabaseSync(file);
  db.exec(readFileSync(new URL('migrations/0001_cotizaciones.sql', root), 'utf8'));

  function prepare(sql, args = []) {
    const statement = db.prepare(sql);
    const execute = () => {
      if (statement.columns().length) return { results: statement.all(...args), meta: { changes: 0 } };
      const info = statement.run(...args);
      return { results: [], meta: { changes: info.changes } };
    };
    return { bind: (...values) => prepare(sql, values), first: async () => statement.get(...args) || null,
      run: async () => execute(), execute };
  }

  return {
    prepare,
    async batch(statements) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const results = statements.map((statement) => statement.execute());
        db.exec('COMMIT');
        return results;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    close: () => db.close()
  };
}

export function createApp(db, config = process.env) {
  const env = { ...config, NEXUS_LOCAL: '1', DB: db };
  return createServer(async (incoming, outgoing) => {
    try {
      const origin = 'http://127.0.0.1:' + outgoing.socket.localPort;
      if (incoming.headers.host !== new URL(origin).host || !incoming.url.startsWith('/') || incoming.url.startsWith('//')) {
        outgoing.writeHead(400).end();
        return;
      }
      const url = new URL(origin + incoming.url);
      if (url.pathname === '/admin' || url.pathname.startsWith('/admin/') || url.pathname.startsWith('/api/')) {
        const hasBody = !['GET', 'HEAD'].includes(incoming.method);
        const request = new Request(url, {
          method: incoming.method, headers: incoming.headers,
          ...(hasBody ? { body: Readable.toWeb(incoming), duplex: 'half' } : {})
        });
        const result = await handler({ request, env });
        outgoing.writeHead(result.status, Object.fromEntries(result.headers));
        outgoing.end(Buffer.from(await result.arrayBuffer()));
        return;
      }
      const asset = assets.get(url.pathname);
      if (!asset || !['GET', 'HEAD'].includes(incoming.method)) {
        outgoing.writeHead(404).end('Página no encontrada.');
        return;
      }
      const bytes = await readFile(new URL(asset, dist));
      outgoing.writeHead(200, { 'Content-Type': mime[extname(asset)] + '; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
      outgoing.end(incoming.method === 'HEAD' ? undefined : bytes);
    } catch (error) {
      console.error('Nexus local request failed', error.name);
      if (!outgoing.headersSent) outgoing.writeHead(500);
      outgoing.end();
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  mkdirSync(new URL('.local/', root), { recursive: true });
  const file = new URL('.local/nexus.sqlite', root);
  const db = openDb(file);
  const server = createApp(db);
  const port = Number(process.env.PORT || 8788);
  server.listen(port, '127.0.0.1', () => console.log('Nexus Telecom: http://127.0.0.1:' + server.address().port));
  process.once('SIGINT', () => server.close(() => { db.close(); process.exit(0); }));
}
