import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp } from '../server.js';
import { draftOffline, draftWithOpenAI, validateItems } from '../drafts.js';

const notes = {
  goals: 'Targeting a master’s in Information Science.',
  progress: 'Transcript received. Reference letter not yet received.',
  questions: 'The application deadline is unknown.',
  followUp: 'Verify the application deadline at the next meeting.',
};

async function start(options) {
  const server = createApp(options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    get: (path) => fetch(base + path),
    post: (path, payload) => fetch(base + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    }),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('offline draft preserves unknown deadlines and original notes', () => {
  const items = draftOffline(notes);
  assert.deepEqual(items.map(({ category }) => category), ['confirmed', 'confirmed', 'pending', 'pending', 'action']);
  assert.ok(items.every(({ text, sourceField, quote }) => text === quote && notes[sourceField].includes(quote)));
  assert.throws(() => validateItems([{ category: 'action', text: 'April deadline', sourceField: 'questions', quote: 'April' }], notes), /verbatim/);
});

test('OpenAI request uses the template fields and validates the source excerpts', async () => {
  const items = [{ category: 'confirmed', text: 'Transcript received', sourceField: 'progress', quote: 'Transcript received.' }];
  const fetcher = async (url, request) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const payload = JSON.parse(request.body);
    assert.equal(payload.store, false);
    assert.deepEqual(JSON.parse(payload.input), notes);
    assert.equal(payload.text.format.strict, true);
    const output = [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ items }) }] }];
    return Response.json({ status: 'completed', output });
  };
  assert.deepEqual(await draftWithOpenAI(notes, { key: 'test-only', model: 'test-model', fetcher }), items);
  items[0].quote = 'Transcript was approved';
  await assert.rejects(draftWithOpenAI(notes, { key: 'test-only', model: 'test-model', fetcher }), /verbatim/);
});

test('draft does not save, confirmed edits survive restart, and stale writes fail', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'advisor-handoff-'));
  const database = join(dir, 'test.sqlite');
  let app = await start({ database });
  try {
    const draft = await (await app.post('/api/drafts', { notes })).json();
    assert.equal(draft.mode, 'offline');
    const initial = await (await app.get('/api/cases')).json();
    assert.equal(initial.cases[0].saved, null);
    draft.items[0].text = 'Student plans to apply for an Information Science master’s.';
    draft.items.push({ category: 'action', text: 'Advisor to prepare the checklist.', sourceField: null, quote: null });
    const path = '/api/cases/AH-101/confirm';
    const payload = { notes, items: draft.items, revision: 0 };
    const first = await app.post(path, payload);
    assert.equal(first.status, 200);
    assert.equal((await first.json()).saved.revision, 1);
    assert.equal((await app.post(path, payload)).status, 409);
    await app.close();
    app = await start({ database });
    const reopened = await (await app.get('/api/cases')).json();
    assert.deepEqual(reopened.cases[0].saved.items, draft.items);
    assert.deepEqual(reopened.cases[0].saved.notes, notes);
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('API failures fall back, and OpenAI is only called when selected', async () => {
  let calls = 0;
  const app = await start({ key: 'test-only', model: 'test-model', fetcher: async () => {
    calls++;
    return Response.json({}, { status: 503 });
  } });
  try {
    const offline = await (await app.post('/api/drafts', { notes })).json();
    assert.equal(offline.mode, 'offline');
    assert.equal(calls, 0);
    const fallback = await (await app.post('/api/drafts', { notes, allowOpenAI: true })).json();
    assert.equal(calls, 1);
    assert.equal(fallback.fallback, true);
    assert.deepEqual(fallback.items, offline.items);
    assert.equal((await app.post('/api/drafts', { notes: null })).status, 400);
  } finally {
    await app.close();
  }
});
