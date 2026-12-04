import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import worker, { type Env } from '../index.js';
import { sampleDatabase } from '../../test/sample-database.js';

function setup() {
  const { db, sqlite } = sampleDatabase();
  sqlite.exec(`INSERT INTO line_accounts(id,channel_id,name,channel_access_token,channel_secret)
    VALUES ('a','1','A','test','test'),('b','2','B','test','test');
    INSERT INTO friends(id,line_user_id,display_name,line_account_id) VALUES ('one','U1','One','a'),('two','U2','Two','b');`);
  const add = sqlite.prepare(`INSERT INTO messages_log(id, friend_id,line_account_id,message_type,source,content,direction,created_at)
    VALUES (?,?,?,?,?,?,'incoming','2026-01-01')`);
  for (let i=0; i<40; i++) add.run(String(i), 'one', 'a', 'text', 'user', 'abc'.repeat(300));
  add.run('foreign', 'two', 'b', 'text', 'user', 'hidden');
  add.run('moved', 'one', 'b', 'text', 'user', 'hidden');
  add.run('unknown', 'one', null, 'text', 'user', 'hidden');
  add.run('image', 'one', 'a', 'image', 'user', 'hidden');
  add.run('menu', 'one', 'a', 'text', 'postback', 'hidden');
  const token = '1'.repeat(64);
  const auth = 'Summary ' + token;
  const env = { DB: db, SUMMARY_READER_CONFIG: 'a:' + createHash('sha256').update(token).digest('hex') };
  const read = (path: string, authorization = auth, method = 'GET') =>
    worker.fetch(new Request('https://worker.test' + path, { method, headers: { Authorization: authorization } }), env as unknown as Env['Bindings']);
  return { read, sqlite, token, auth };
}

test('lists and reads only recent explicitly attributed human text from the configured account', async () => {
  const { read, sqlite } = setup();
  const list = await read('/api/summary-reader/talks');
  expect(list.headers.get('Cache-Control')).toContain('no-store');
  expect(await list.json()).toEqual({ success: true, data: { accountId: 'a', items: [
    { friendId: 'one', lineAccountId: 'a', friendName: 'One', status: null }] } });
  const res = await read('/api/summary-reader/talks/one');
  const { data } = await res.json() as { data: { messages: {id:string; content:string}[] } };
  expect(data.messages.map(m => m.id)).toEqual(Array.from({length:32}, (_,i) => String(i+8)));
  expect(data.messages[0].content.length).toBe(500);
  expect((await read('/api/summary-reader/talks/two')).status).toBe(404);
  sqlite.exec("UPDATE line_accounts SET is_active=0 WHERE id='a'");
  expect((await read('/api/summary-reader/talks/one')).status).toBe(404);
});

test('dedicated authentication cannot select another scope, log in as staff or send', async () => {
  const { read, token, auth } = setup();
  const path = '/api/summary-reader/talks';
  for (const header of ['', 'Summary ' + '2'.repeat(64), 'Bearer ' + token]) {
    expect((await read(path, header)).status).toBe(401);
  }
  expect((await read(path + '?lineAccountId=b')).status).toBe(400);
  expect((await read(path, auth, 'POST')).status).toBe(400);
  for (const header of [auth, 'Bearer ' + token]) {
    expect((await read('/api/line-accounts', header)).status).toBe(401);
    expect((await read('/api/chats/one/messages', header, 'POST')).status).toBe(401);
  }
});
