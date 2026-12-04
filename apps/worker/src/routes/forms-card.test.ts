import { afterEach, expect, test, vi } from 'vitest';
import { sampleDatabase } from '../../test/sample-database.js';
import { forms } from './forms.js';
import { TACTEQ_FORM_NAME } from '../services/tacteq-form-notify.js';
import { verifyCallerLineUserId } from '../services/liff-auth.js';

vi.mock('../services/liff-auth.js', () => ({ verifyCallerLineUserId: vi.fn() }));
afterEach(() => vi.unstubAllGlobals());

test('初回の業者のみ任意の名刺を依頼し、継続中・個人の受付と写真案内も維持する', async () => {
  const { db, sqlite } = sampleDatabase();
  sqlite.prepare('INSERT INTO forms(id,name) VALUES(?,?)').run('sample', TACTEQ_FORM_NAME);
  sqlite.exec("INSERT INTO friends(id,line_user_id) VALUES('vendor','U1'),('customer','U2')");
  const push = vi.fn(async () => new Response());
  vi.stubGlobal('fetch', push);
  async function submit(user: string, customer_type: string) {
    vi.mocked(verifyCallerLineUserId).mockResolvedValueOnce(user);
    const tasks: Promise<unknown>[] = [];
    const res = await forms.request('/api/forms/sample/submit', { method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: { customer_type, consultation_type: '傷の修繕' } }),
    }, { DB: db, LINE_CHANNEL_ACCESS_TOKEN: 'mock' }, { waitUntil: p => tasks.push(p) });
    await Promise.all(tasks);
    expect(res.status).toBe(201);
    expect(push).toHaveBeenCalledTimes(1);
    const [url, init] = push.mock.calls[0];
    expect(url).toBe('https://api.line.me/v2/bot/message/push');
    const payload = JSON.parse(init.body);
    expect(payload.to).toBe(user);
    expect(payload.messages).toHaveLength(5);
    expect(payload.messages[1].text).toContain('お見積り用の写真');
    push.mockClear();
    return payload.messages[1].text;
  }
  expect(await submit('U1', '業者様')).toContain('名刺');
  expect(await submit('U1', '業者様')).not.toContain('名刺');
  expect(await submit('U2', '個人様')).not.toContain('名刺');
});
