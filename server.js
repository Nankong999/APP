import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { draftOffline, draftWithOpenAI, InputError, validateItems, validateNotes } from './drafts.js';

const publicFiles = new Map([
  ['/', ['index.html', 'text/html']], ['/styles.css', ['styles.css', 'text/css']],
  ['/app.js', ['app.js', 'text/javascript']], ['/template.js', ['template.js', 'text/javascript']],
]);

const fixtures = [
  { id: 'AH-101', name: 'Maya Chen', subject: 'MSc applications', sample: {
    goals: 'Targeting an MSc in Data Science, with a September intake.',
    progress: 'Official transcript received. English test score report received.',
    questions: 'Recommendation letter status is not confirmed. The application deadline is unknown.',
    followUp: 'Verify the application deadline at the next meeting. Student will ask their referee about the letter.',
  } },
  { id: 'AH-102', name: 'Eli Morgan', subject: 'Research programme shortlist', sample: {
    goals: 'Interested in graduate programmes in human-computer interaction.',
    progress: 'Draft research proposal received.', questions: 'Supervisor availability is not confirmed.',
    followUp: 'Compare the programme entry requirements before the next consultation.',
  } },
  { id: 'AH-103', name: 'Nora Sato', subject: 'Application documents', sample: {
    goals: 'Preparing an application for an Information Science master’s.',
    progress: 'First draft of the statement of purpose received.', questions: 'The referee deadline is unknown.',
    followUp: 'Review the statement of purpose together at the next consultation.',
  } },
];

const headers = {
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
};

function json(response, code, payload) {
  response.writeHead(code, { ...headers, 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(payload));
}

async function requestBody(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new InputError('Send the request as JSON.');
  }
  const buffers = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 128_000) throw new InputError('Request is too large.');
    buffers.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(buffers));
    if (body && !Array.isArray(body) && typeof body === 'object') return body;
  } catch {
    // Respond with the same message for malformed JSON and a non-object body.
  }
  throw new InputError('The request must be a valid JSON object.');
}

export function createApp({ database = ':memory:', key = '', model = '', fetcher = fetch } = {}) {
  if (database !== ':memory:') mkdirSync(dirname(database), { recursive: true });
  const db = new DatabaseSync(database);
  db.exec(`CREATE TABLE IF NOT EXISTS handoffs (
    case_id TEXT PRIMARY KEY, notes TEXT NOT NULL, items TEXT NOT NULL,
    revision INTEGER NOT NULL, confirmed_at TEXT NOT NULL
  )`);
  const get = db.prepare('SELECT * FROM handoffs WHERE case_id = ?');
  const save = db.prepare(`INSERT INTO handoffs (case_id, notes, items, revision, confirmed_at) VALUES (?, ?, ?, 1, ?)
    ON CONFLICT(case_id) DO UPDATE SET notes = excluded.notes, items = excluded.items,
    revision = handoffs.revision + 1, confirmed_at = excluded.confirmed_at WHERE handoffs.revision = ?`);
  const seed = fixtures[1];
  db.prepare(`INSERT OR IGNORE INTO handoffs VALUES (?, ?, ?, 1, ?)`).run(
    seed.id, JSON.stringify(seed.sample), JSON.stringify(draftOffline(seed.sample)), '2026-01-15T09:00:00Z',
  );

  const info = (item) => {
    const row = get.get(item.id);
    const saved = row ? { notes: JSON.parse(row.notes), items: JSON.parse(row.items), revision: row.revision, confirmedAt: row.confirmed_at } : null;
    return { ...item, saved };
  };
  const useOpenAI = Boolean(key && model);

  const server = createServer(async (req, res) => {
    try {
      const path = new URL(req.url, 'http://localhost').pathname;
      const file = publicFiles.get(path);
      if (req.method === 'GET' && file) {
        const [name, type] = file;
        const content = await readFile(new URL(`./public/${name}`, import.meta.url));
        res.writeHead(200, { ...headers, 'Content-Type': `${type}; charset=utf-8` });
        return res.end(content);
      }
      if (req.method === 'GET' && path === '/api/cases') {
        return json(res, 200, { cases: fixtures.map(info), mode: useOpenAI ? 'openai' : 'offline' });
      }
      if (req.method === 'POST' && path === '/api/drafts') {
        const { notes, allowOpenAI } = await requestBody(req);
        const validated = validateNotes(notes);
        if (useOpenAI && allowOpenAI === true) {
          try {
            const items = await draftWithOpenAI(validated, { key, model, fetcher });
            return json(res, 200, { items, mode: 'openai' });
          } catch {
            return json(res, 200, { items: draftOffline(validated), mode: 'offline', fallback: true });
          }
        }
        return json(res, 200, { items: draftOffline(validated), mode: 'offline' });
      }
      const match = /^\/api\/cases\/(AH-10[1-3])\/confirm$/.exec(path);
      if (req.method === 'POST' && match) {
        const item = fixtures.find(({ id }) => id === match[1]);
        const { notes, items, revision } = await requestBody(req);
        const validated = validateNotes(notes);
        const checked = validateItems(items, validated);
        if (!Number.isSafeInteger(revision) || revision < 0) throw new InputError('The saved version number is missing.');
        const current = get.get(item.id)?.revision ?? 0;
        if (current !== revision) return json(res, 409, { error: 'A newer card has been saved. Reload to see it before starting a new draft.' });
        const result = save.run(item.id, JSON.stringify(validated), JSON.stringify(checked), new Date().toISOString(), revision);
        if (result.changes === 0) return json(res, 409, { error: 'A newer card has been saved. Reload to see it before starting a new draft.' });
        return json(res, 200, info(item));
      }
      return json(res, 404, { error: 'This page or case was not found.' });
    } catch (error) {
      if (error instanceof InputError) return json(res, 400, { error: error.message });
      console.error(error.name, 'request failed');
      return json(res, 500, { error: 'Something went wrong. Your existing saved card is unchanged.' });
    }
  });
  server.once('close', () => db.close());
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const database = process.env.HANDOFF_DB || fileURLToPath(new URL('./data/handoff.sqlite', import.meta.url));
  const server = createApp({ database, key: process.env.OPENAI_API_KEY, model: process.env.OPENAI_MODEL });
  const port = Number(process.env.PORT ?? 4173);
  server.listen(port, '127.0.0.1', () => console.log(`Advisor Handoff is ready at http://127.0.0.1:${server.address().port}`));
}
