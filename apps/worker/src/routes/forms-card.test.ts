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

test('クロス・壁紙の回答がD1・友だちmetadata・自動返信へ保存反映され、通常カテゴリも回帰しない', async () => {
  const { db, sqlite } = sampleDatabase();
  const fields = JSON.stringify([
    { name: 'consultation_type', label: '今回のご相談', type: 'text', required: true },
    { name: 'target_areas', label: '対象箇所', type: 'text', required: true },
    { name: 'wallpaper_finish_preference', label: '壁紙のご希望の仕上がり・ご予算', type: 'text', required: false },
    { name: 'wallpaper_damage_size', label: '傷の大きさ', type: 'text', required: false },
    { name: 'wallpaper_wall_width', label: '大体の壁の幅', type: 'text', required: false },
    { name: 'wallpaper_ceiling_height', label: '天井までの高さ', type: 'text', required: false },
  ]);
  sqlite
    .prepare('INSERT INTO forms(id,name,fields,save_to_metadata) VALUES(?,?,?,1)')
    .run('tacteq-wall', TACTEQ_FORM_NAME, fields);
  sqlite.exec("INSERT INTO friends(id,line_user_id,display_name) VALUES('f-wall','UW1','クロス様'),('f-wood','UW2','床様')");

  const push = vi.fn(async () => new Response());
  vi.stubGlobal('fetch', push);

  // 1) クロス・壁紙（部分補修＋サイズ3項目）
  vi.mocked(verifyCallerLineUserId).mockResolvedValueOnce('UW1');
  const tasks1: Promise<unknown>[] = [];
  const res1 = await forms.request(
    '/api/forms/tacteq-wall/submit',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        data: {
          consultation_type: '傷の修繕',
          target_areas: 'クロス・壁紙',
          customer_type: '個人様',
          wallpaper_finish_preference: '費用を抑えたい：穴の周辺だけを部分補修したい',
          wallpaper_model_known: 'YES（分かる）',
          wallpaper_model_number: 'サンゲツ SP9701',
          wallpaper_spare_available: 'NO（ない）',
          wallpaper_source_sliding_door: 'YES（ある）',
          wallpaper_source_closet_ceiling: 'NO（ない）',
          wallpaper_source_toilet_wall: 'NO（ない）',
          wallpaper_damage_size: '約5cm × 5cm',
          wallpaper_wall_width: '約2.5m',
          wallpaper_ceiling_height: '約2.4m',
        },
      }),
    },
    { DB: db, LINE_CHANNEL_ACCESS_TOKEN: 'mock' },
    { waitUntil: (p) => tasks1.push(p) },
  );
  await Promise.all(tasks1);
  expect(res1.status).toBe(201);

  const subRow = sqlite
    .prepare('SELECT data FROM form_submissions WHERE friend_id=?')
    .get('f-wall') as { data: string };
  const savedSub = JSON.parse(subRow.data) as Record<string, string>;
  expect(savedSub.wallpaper_finish_preference).toBe('費用を抑えたい：穴の周辺だけを部分補修したい');
  expect(savedSub.wallpaper_damage_size).toBe('約5cm × 5cm');
  expect(savedSub.wallpaper_wall_width).toBe('約2.5m');
  expect(savedSub.wallpaper_ceiling_height).toBe('約2.4m');

  const friendRow = sqlite
    .prepare('SELECT metadata FROM friends WHERE id=?')
    .get('f-wall') as { metadata: string };
  expect(JSON.parse(friendRow.metadata)).toMatchObject({
    wallpaper_model_number: 'サンゲツ SP9701',
    wallpaper_source_sliding_door: 'YES（ある）',
  });

  const payload1 = JSON.parse(String(push.mock.calls[0][1]?.body));
  expect(payload1.messages).toHaveLength(5);
  expect(JSON.stringify(payload1.messages[0])).toContain('傷の大きさ');
  expect(payload1.messages[1].text).toContain('【必須】対象の壁全体（床から天井まで・左右の壁の端まで）が写った写真');
  expect(payload1.messages[1].text).toContain('壁紙を切ったり剥がしたりする必要はありません');

  // 2) 通常カテゴリ（床）は壁紙項目なしで 201 通過し、通常写真案内を返す
  push.mockClear();
  vi.mocked(verifyCallerLineUserId).mockResolvedValueOnce('UW2');
  const tasks2: Promise<unknown>[] = [];
  const res2 = await forms.request(
    '/api/forms/tacteq-wall/submit',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        data: {
          consultation_type: '傷の修繕',
          target_areas: '床',
          customer_type: '個人様',
        },
      }),
    },
    { DB: db, LINE_CHANNEL_ACCESS_TOKEN: 'mock' },
    { waitUntil: (p) => tasks2.push(p) },
  );
  await Promise.all(tasks2);
  expect(res2.status).toBe(201);
  const payload2 = JSON.parse(String(push.mock.calls[0][1]?.body));
  expect(payload2.messages[1].text).toContain('①アップ ②約50cm ③全景');
  expect(payload2.messages[1].text).not.toContain('壁紙を切ったり剥がしたり');
});
