import { Hono } from 'hono';
import type { Env } from '../index.js';

type ReaderEnv = Env & { Variables: { summaryAccount: string } };
export const summaryReader = new Hono<ReaderEnv>();

// Never elevate this credential to a staff identity. The two GET handlers are
// mounted before staff auth and own their authentication and response schema.
summaryReader.use('*', async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  const header = c.req.header('Authorization') || '';
  const match = /^Summary ([a-f0-9]{64})$/.exec(header);
  const config = c.env.SUMMARY_READER_CONFIG?.split(':');
  if (!match || config?.length !== 2 || !config[0] || !/^[a-f0-9]{64}$/.test(config[1])) {
    return c.json({ success: false }, 401);
  }
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(match[1])));
  let difference = 0;
  for (let i = 0; i < bytes.length; i++) {
    difference |= bytes[i] ^ parseInt(config[1].slice(i * 2, i * 2 + 2), 16);
  }
  if (difference) return c.json({ success: false }, 401);
  if (c.req.method !== 'GET' || new URL(c.req.url).search) return c.json({ success: false }, 400);
  c.set('summaryAccount', config[0]);
  return next();
});

// Only explicitly attributed human text. A friend's account can change, so a
// current friend-account match alone does not establish message provenance.
const eligible = `m.line_account_id = f.line_account_id AND m.message_type = 'text'
  AND (m.delivery_type IS NULL OR m.delivery_type <> 'test')
  AND ((m.direction='incoming' AND COALESCE(m.source,'user') IN ('user','csv_import'))
    OR (m.direction='outgoing' AND m.source IN ('manual','csv_import')))`;

summaryReader.get('/talks', async c => {
  const accountId = c.get('summaryAccount');
  const db = c.env.DB;
  const active = await db.prepare('SELECT 1 FROM line_accounts WHERE id=? AND is_active=1').bind(accountId).first();
  if (!active) return c.json({ success: false }, 403);
  const { results } = await db.prepare(`SELECT f.id AS friendId, f.line_account_id AS lineAccountId,
    f.display_name AS friendName, (SELECT c.status FROM chats c WHERE c.friend_id=f.id
      AND c.line_account_id=f.line_account_id ORDER BY c.updated_at DESC, c.rowid DESC LIMIT 1) AS status
    FROM friends f JOIN messages_log m ON m.friend_id=f.id
    WHERE f.line_account_id=? AND ${eligible}
    GROUP BY f.id ORDER BY MAX(m.created_at) DESC, f.id`).bind(accountId).all();
  return c.json({ success: true, data: { accountId, items: results } });
});

summaryReader.get('/talks/:id', async c => {
  const accountId = c.get('summaryAccount');
  const fid = c.req.param('id');
  const { results } = await c.env.DB.prepare(`SELECT m.id, m.direction, m.source, m.message_type AS messageType,
    substr(m.content,1,500) AS content, m.created_at AS createdAt
    FROM friends f JOIN line_accounts a ON a.id=f.line_account_id AND a.is_active=1
    JOIN messages_log m ON m.friend_id=f.id
    WHERE f.id=? AND f.line_account_id=? AND ${eligible}
    ORDER BY m.created_at DESC, m.rowid DESC LIMIT 32`).bind(fid, accountId).all();
  if (!results.length) return c.json({ success: false }, 404);
  return c.json({ success: true, data: { friend: { friendId: fid, lineAccountId: accountId }, messages: results.reverse() } });
});

summaryReader.all('*', c => c.json({ success: false }, 404));
