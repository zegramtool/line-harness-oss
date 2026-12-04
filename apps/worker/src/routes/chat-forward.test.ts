import { afterEach, expect, test, vi } from 'vitest';
import { sampleDatabase } from '../../test/sample-database.js';
import { Hono } from 'hono';
import { chatForward } from './chat-forward.js';
import type { Env } from '../index.js';

const url = 'https://example.test/images/photo.jpg';
const image = JSON.stringify({ originalContentUrl: url, previewImageUrl: url });
afterEach(() => vi.unstubAllGlobals());

function setup() {
  const { db, sqlite } = sampleDatabase();
  sqlite.exec(`INSERT INTO line_accounts(id,channel_id,name,channel_access_token,channel_secret)
    VALUES ('a','test','test','mock-token','mock'),('b','other','other','unused','unused');
    INSERT INTO friends(id,line_user_id,display_name,line_account_id)
    VALUES ('source','user1','元','a'),('target','user2','先','a'),('other','user3','他','b');`);
  const head = vi.fn(async () => ({ size: 200, httpMetadata: { contentType: 'image/jpeg' } }));
  const env = { DB: db,
    WORKER_URL: 'https://example.test', IMAGES: { head } };
  const api = new Hono<Env>();
  api.use('*', async (c, next) => { c.set('staff', { id: 'tester', name: 'test', role: 'staff' }); await next(); });
  api.route('/', chatForward);
  const add = (id: string, type = 'text', content = id, friend = 'source') =>
    sqlite.prepare(`INSERT INTO messages_log(id,friend_id,message_type,content,created_at,direction)
      VALUES(?,?,?,?,'2026-01-01','incoming')`).run(id, friend, type, content);
  async function post(path: string, body: unknown) {
    const res = await api.request('/api/chats/source/forward/' + path, { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, env);
    expect(res.status).toBe(200);
    return res.json();
  }
  const push = vi.fn(async (_url: string, _init: RequestInit) => new Response());
  vi.stubGlobal('fetch', push);
  async function restore(id: string) {
    const response = await api.request('/api/chats/source/forward/' + id, {}, env);
    return response.json();
  }
  return { sqlite, add, post, push, head, restore };
}

test('pins recipient and mixed order at preview, resumes a partially accepted push with the same key', async () => {
  const { add, post, push, sqlite, restore } = setup();
  for (const id of ['one', 'two', 'three', 'four', 'five', 'six']) {
    if (id === 'two') add(id, 'image', image);
    else add(id);
  }
  const p = await post('preview', { target: 'target', ids: ['six','four','three','one','five','two'] });
  expect(p.name).toBe('先');
  expect(p.items.map((i: { text?: string }) => i.text ?? 'photo')).toEqual(['one','photo','three','four','five','six']);
  const send = (offset: number, target = 'target') => post(p.id + '/send', { target, offset });
  expect((await send(0, 'other')).error).toBeTruthy();
  expect(push).not.toHaveBeenCalled();
  expect(await send(0)).toEqual({ accepted: 5 });
  expect(JSON.parse(String(push.mock.calls[0][1].body))).toEqual({ to: 'user2', messages: p.items.slice(0,5) });
  push.mockRejectedValueOnce(new Error('lost response'));
  expect((await send(5)).error).toBeTruthy();
  expect(await restore(p.id)).toMatchObject({ target: p.target, items: p.items, accepted: 5 });
  push.mockResolvedValueOnce(new Response(null, { status: 409, headers: { 'x-line-accepted-request-id': 'accepted' } }));
  expect(await send(5)).toEqual({ accepted: 6 });
  expect(push.mock.calls[1]).toEqual(push.mock.calls[2]);
  expect(push.mock.calls[1][1].headers).toHaveProperty('X-Line-Retry-Key');
  expect(await send(5)).toEqual({ accepted: 6 });
  expect(push).toHaveBeenCalledTimes(3);
  expect(sqlite.prepare("SELECT count(*) AS n FROM messages_log WHERE friend_id='target'").get().n).toBe(6);
});

test('rejects other conversations, expired media, oversized previews and external URLs before a push', async () => {
  const { add, post, head, push } = setup();
  add('private', 'text', 'another conversation', 'target');
  add('photo', 'image', image);
  add('missing', 'image', '[画像]');
  add('external', 'image', image.replaceAll('example.test', 'elsewhere.test'));
  const preview = (id: string, target = 'target') => post('preview', { target, ids: [id] });
  for (const id of ['private','missing','external']) expect((await preview(id)).error).toBeTruthy();
  expect((await preview('photo','other')).error).toBeTruthy();
  head.mockResolvedValueOnce({ size: 2000000, httpMetadata: { contentType: 'image/jpeg' } });
  expect((await preview('photo')).error).toContain('サイズ');
  head.mockResolvedValueOnce(null);
  expect((await preview('photo')).error).toBeTruthy();
  const p = await preview('photo');
  head.mockResolvedValueOnce(null);
  const send = () => post(p.id + '/send', { target: 'target', offset: 0 });
  expect((await send()).error).toBeTruthy();
  expect(push).not.toHaveBeenCalled();
  expect(await send()).toEqual({ accepted: 1 });
});
