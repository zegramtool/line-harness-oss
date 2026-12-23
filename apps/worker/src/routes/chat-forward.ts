import { Hono } from 'hono';
import { getFriendById, getLineAccountById, jstNow } from '@line-crm/db';
import { LineClient, type ImageMessage, type TextMessage } from '@line-crm/line-sdk';
import type { Env } from '../index.js';
import { parseImagePayloads } from '../services/push-friend-message.js';

type Item = ImageMessage | TextMessage;
type Job = {
  id: string; target_id: string; line_user_id: string; account_id: string | null;
  messages: string; retry_keys: string; accepted: number; expires: number;
};
class InvalidSelection extends Error {}

function storedImageKey(env: Env['Bindings'], raw: string, requestUrl: string) {
  const origins = [env.WORKER_PUBLIC_URL, env.WORKER_URL || requestUrl].filter(Boolean)
    .map(value => new URL(value!).origin);
  let url: URL;
  try { url = new URL(raw); }
  catch { throw new InvalidSelection('この画像の保存先を確認できません。'); }
  if (raw.length > 2000 || url.protocol !== 'https:' || !origins.includes(url.origin) ||
      url.username || url.password || url.search || url.hash || !/^\/images\/[\w.-]+$/.test(url.pathname)) {
    throw new InvalidSelection('この画像の保存先を確認できません。');
  }
  return url.pathname.slice('/images/'.length);
}

async function checkImage(env: Env['Bindings'], item: ImageMessage, requestUrl: string) {
  const metadata = new Map<string, R2Object | null>();
  for (const [raw, limit] of [[item.originalContentUrl, 10], [item.previewImageUrl, 1]] as const) {
    const key = storedImageKey(env, raw, requestUrl);
    if (!metadata.has(key)) metadata.set(key, await env.IMAGES.head(key));
    const obj = metadata.get(key);
    if (!obj || !['image/jpeg', 'image/png'].includes(obj.httpMetadata?.contentType ?? '')) {
      throw new InvalidSelection('保存画像が見つからないか、JPEG・PNG以外の形式です。');
    }
    if (!obj.size || obj.size > limit * 1024 * 1024) {
      throw new InvalidSelection('画像のサイズを確認してください（本体10MB、プレビュー1MBまで）。');
    }
  }
}

export const chatForward = new Hono<Env>();
// Read through the staff session and the source message. Never accept a client-supplied R2 key.
chatForward.get('/api/chats/:source/messages/:id/photos/:index', async c => {
  const { source, id, index } = c.req.param();
  const row = await c.env.DB.prepare(`SELECT m.content FROM messages_log m JOIN friends f ON f.id = m.friend_id
    WHERE f.id = ? AND m.id = ? AND m.message_type = 'image'
    AND (m.line_account_id IS NULL OR m.line_account_id IS f.line_account_id)
    AND (m.delivery_type IS NULL OR m.delivery_type != 'test') AND (m.source IS NULL OR m.source != 'inbox_ack')`)
    .bind(source, id).first<{ content: string }>();
  if (!row || !/^\d+$/.test(index)) return c.notFound();
  let key: string;
  try {
    const parsed = JSON.parse(row.content);
    const item = (Array.isArray(parsed) ? parsed : [parsed])[Number(index)];
    key = storedImageKey(c.env, item.originalContentUrl || item.previewImageUrl, c.req.url);
  } catch { return c.notFound(); }
  const object = await c.env.IMAGES.get(key);
  const type = object?.httpMetadata?.contentType;
  if (!object?.size || !type || !['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(type)) return c.notFound();
  return new Response(object.body, { headers: { 'Content-Type': type, 'Cache-Control': 'private, no-store' } });
});

chatForward.post('/api/chats/:source/forward/preview', async c => {
  const { target, ids } = (await c.req.json().catch(() => null)) ?? {};
  const source = c.req.param('source');
  if (typeof target !== 'string' || source === target || !Array.isArray(ids) || !ids.length ||
      ids.length > 25 || !ids.every(id => typeof id === 'string') || new Set(ids).size !== ids.length) {
    return c.json({ error: '別の転送先と1〜25件のメッセージを選んでください。' });
  }
  const db = c.env.DB;
  const [from, to] = await Promise.all([getFriendById(db, source), getFriendById(db, target)]);
  if (!from || !to || from.line_account_id !== to.line_account_id || from.line_user_id === to.line_user_id) {
    return c.json({ error: '同じ公式アカウントの別トークを選んでください。' });
  }
  const rows = await db.prepare(`SELECT message_type, content FROM messages_log WHERE friend_id = ?
    AND (line_account_id IS NULL OR line_account_id IS ?)
    AND id IN (${ids.map(() => '?').join(',')}) AND (delivery_type IS NULL OR delivery_type != 'test')
    AND (source IS NULL OR source != 'inbox_ack') ORDER BY created_at, rowid`).bind(source, from.line_account_id, ...ids)
    .all<{ message_type: string; content: string }>();
  if (rows.results.length !== ids.length) return c.json({ error: '転送元の選択内容を確認してください。' });
  const items: Item[] = [];
  for (const row of rows.results) {
    if (row.message_type === 'text' && row.content && row.content.length <= 5000) {
      items.push({ type: 'text', text: row.content });
    } else if (row.message_type === 'image') {
      let images;
      try { images = parseImagePayloads(row.content); }
      catch { return c.json({ error: '取得できない画像があります。選択を解除してください。' }); }
      for (const { originalContentUrl, previewImageUrl } of images) {
        const item = { type: 'image' as const, originalContentUrl, previewImageUrl };
        if (items.length >= 25) return c.json({ error: '一度に転送できるのは25件までです。' });
        try { await checkImage(c.env, item, c.req.url); }
        catch (err) {
          if (err instanceof InvalidSelection) return c.json({ error: err.message });
          throw err;
        }
        items.push(item);
      }
    } else return c.json({ error: '5000文字以内のテキストと保存済み画像を選んでください。' });
  }
  if (items.length > 25) return c.json({ error: '一度に転送できるのは25件までです。' });
  const id = crypto.randomUUID();
  const keys = Array.from({ length: Math.ceil(items.length / 5) }, () => crypto.randomUUID());
  await db.prepare(`INSERT INTO chat_forward_jobs
        (id,actor,source_id,target_id,line_user_id,account_id,messages,retry_keys,expires) VALUES (?,?,?,?,?,?,?,?,?)`)
      .bind(id, c.get('staff').id, source, target, to.line_user_id, to.line_account_id, JSON.stringify(items),
        JSON.stringify(keys), Date.now() + 3600_000).run();
  return c.json({ id, target, name: to.display_name || '名前なし', items });
});

// Restore after navigation using an opaque ID. Conversation content stays out of browser storage.
chatForward.get('/api/chats/:source/forward/:job', async c => {
  c.header('Cache-Control', 'no-store');
  const job = await c.env.DB.prepare(`SELECT j.*, t.display_name FROM chat_forward_jobs j
    JOIN friends t ON t.id = j.target_id AND t.line_user_id = j.line_user_id AND t.line_account_id IS j.account_id
    JOIN friends s ON s.id = j.source_id AND s.line_account_id IS j.account_id
    WHERE j.id = ? AND j.source_id = ? AND j.actor = ? AND j.expires > ?`)
    .bind(c.req.param('job'), c.req.param('source'), c.get('staff').id, Date.now())
    .first<Job & { display_name: string | null }>();
  if (!job) return c.json({ error: '転送の確認期限が切れたか、アカウントが変わりました。転送先の履歴をご確認ください。' });
  return c.json({ id: job.id, name: job.display_name || '名前なし', target: job.target_id,
    accepted: job.accepted, items: JSON.parse(job.messages) });
});

chatForward.post('/api/chats/:source/forward/:job/send', async c => {
  const db = c.env.DB;
  const { target, offset } = (await c.req.json().catch(() => null)) ?? {};
  if (typeof target !== 'string' || !Number.isInteger(offset) || offset < 0) {
    return c.json({ error: '転送内容を再度確認してください。' });
  }
  const job = await db.prepare('SELECT * FROM chat_forward_jobs WHERE id = ? AND source_id = ? AND target_id = ? AND actor = ?')
    .bind(c.req.param('job'), c.req.param('source'), target, c.get('staff').id).first<Job>();
  if (!job || job.expires <= Date.now()) return c.json({ error: '確認の有効期限が切れました。転送先の履歴をご確認ください。' });
  const from = await getFriendById(db, c.req.param('source'));
  const to = await getFriendById(db, job.target_id);
  if (!from || !to || from.line_account_id !== job.account_id || to.line_account_id !== job.account_id ||
      to.line_user_id !== job.line_user_id) return c.json({ error: '転送先のアカウント情報が変更されました。' });
  const items: Item[] = JSON.parse(job.messages);
  if (offset !== job.accepted || job.accepted === items.length) return c.json({ accepted: job.accepted });
  const batch = items.slice(offset, offset + 5);
  const token = job.account_id ? (await getLineAccountById(db, job.account_id))?.channel_access_token
    : c.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token) return c.json({ error: '転送先の公式アカウントを確認できません。' });
  try {
    for (const item of batch) if (item.type === 'image') await checkImage(c.env, item, c.req.url);
    await new LineClient(token).pushMessage(job.line_user_id, batch, JSON.parse(job.retry_keys)[offset / 5]);
  } catch (err) {
    return c.json({ error: err instanceof InvalidSelection ? err.message : 'LINEの受付を確認できません。同じ転送を再試行できます。' });
  }
  // A lost response or concurrent retry reuses both the LINE key and the log IDs.
  const now = jstNow();
  await db.batch([
    ...batch.map((item, i) => db.prepare(`INSERT INTO messages_log
      (id,friend_id,line_account_id,direction,message_type,content,source,created_at)
      VALUES (?,?,?,'outgoing',?,?,'manual',?) ON CONFLICT(id) DO NOTHING`)
      .bind(job.id + '-' + (offset + i), job.target_id, job.account_id, item.type,
        item.type === 'text' ? item.text : JSON.stringify(item), now)),
    db.prepare('UPDATE chat_forward_jobs SET accepted = ? WHERE id = ? AND accepted = ?')
      .bind(offset + batch.length, job.id, offset),
  ]);
  return c.json({ accepted: offset + batch.length });
});
