import { Hono } from 'hono';
import {
  getOperators,
  getOperatorById,
  createOperator,
  updateOperator,
  deleteOperator,
  getChats,
  getChatById,
  createChat,
  getFriendById,
  getLineAccountById,
  updateChat,
  consolidateChatsForFriend,
  getUnreadFriendCount,
  inferChatStatus,
  jstNow,
  createScheduledMessage,
  parseScheduledAtMs,
  getPendingScheduledMessagesForFriend,
  UNDO_SEND_DELAY_MS,
  undoSendScheduledAt,
  isUndoSendWindow,
} from '@line-crm/db';
import { delayThenDeliverScheduledMessage } from '../services/scheduled-message-delivery.js';
import type { Env } from '../index.js';

const chats = new Hono<Env>();

function clampLoadingSeconds(value: number | undefined): number {
  const n = Number.isFinite(value) ? Math.floor(value as number) : 5;
  return Math.min(60, Math.max(5, n));
}

async function startLoadingAnimation(
  accessToken: string,
  chatId: string,
  loadingSeconds: number,
): Promise<void> {
  const response = await fetch('https://api.line.me/v2/bot/chat/loading/start', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ chatId, loadingSeconds }),
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(
      detail
        ? `LINE API error: ${response.status} - ${detail}`
        : `LINE API error: ${response.status}`,
    );
  }
}

type ChatLike = {
  id: string;
  friend_id: string;
  operator_id: string | null;
  status: string;
  notes: string | null;
  last_message_at: string | null;
  created_at: string;
  updated_at: string;
};

// id は chats.id もしくは friend.id のどちらか。friend.id のときは chats 行を遅延作成する。
// push / broadcast / scenario 配信だけを受けた友だちもチャット画面に現れるため、ここで lazy create が必要。
// 新規作成する場合は、最後が incoming なら unread、そうでなければ resolved。
// last_message_at は messages_log の実際の最終時刻を使う（jstNow を入れると一覧並び順が壊れるため）。
async function resolveOrCreateChat(db: D1Database, id: string): Promise<ChatLike | null> {
  const existing = await getChatById(db, id);
  if (existing) {
    const merged = await consolidateChatsForFriend(db, existing.friend_id);
    return (merged ?? existing) as ChatLike;
  }
  const friend = await getFriendById(db, id);
  if (!friend) return null;
  const byFriend = await consolidateChatsForFriend(db, friend.id);
  if (byFriend) return byFriend as ChatLike;

  const lastMsg = await db
    .prepare(
      `SELECT created_at AS last, direction
       FROM messages_log
       WHERE friend_id = ? AND (delivery_type IS NULL OR delivery_type != 'test')
       ORDER BY created_at DESC LIMIT 1`,
    )
    .bind(friend.id)
    .first<{ last: string | null; direction: string | null }>();
  const newId = crypto.randomUUID();
  const now = jstNow();
  const lastMessageAt = lastMsg?.last ?? null;
  const seedStatus = inferChatStatus({
    storedStatus: null,
    lastMessageDirection: lastMsg?.direction,
  });
  // 同時実行で二重挿入されないように WHERE NOT EXISTS で原子挿入。挿入結果に関わらず最古行を返して収束。
  await db
    .prepare(
      `INSERT INTO chats (id, friend_id, status, last_message_at, created_at, updated_at)
       SELECT ?, ?, ?, ?, ?, ?
       WHERE NOT EXISTS (SELECT 1 FROM chats WHERE friend_id = ?)`,
    )
    .bind(newId, friend.id, seedStatus, lastMessageAt, now, now, friend.id)
    .run();
  return (await consolidateChatsForFriend(db, friend.id))! as ChatLike;
}

async function resolveFriendAndAccessToken(
  db: D1Database,
  friendId: string,
  defaultAccessToken: string,
) {
  const friend = await getFriendById(db, friendId);
  if (!friend) {
    return { friend: null, accessToken: defaultAccessToken };
  }

  if (!friend.line_account_id) {
    return { friend, accessToken: defaultAccessToken };
  }

  const account = await getLineAccountById(db, friend.line_account_id);
  if (!account) {
    return { friend, accessToken: defaultAccessToken };
  }

  return { friend, accessToken: account.channel_access_token };
}

// ========== オペレーターCRUD ==========

chats.get('/api/operators', async (c) => {
  try {
    const items = await getOperators(c.env.DB);
    return c.json({
      success: true,
      data: items.map((o) => ({
        id: o.id,
        name: o.name,
        email: o.email,
        role: o.role,
        isActive: Boolean(o.is_active),
        createdAt: o.created_at,
        updatedAt: o.updated_at,
      })),
    });
  } catch (err) {
    console.error('GET /api/operators error:', err);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

chats.post('/api/operators', async (c) => {
  try {
    const body = await c.req.json<{ name: string; email: string; role?: string }>();
    if (!body.name || !body.email) return c.json({ success: false, error: 'name and email are required' }, 400);
    const item = await createOperator(c.env.DB, body);
    return c.json({ success: true, data: { id: item.id, name: item.name, email: item.email, role: item.role } }, 201);
  } catch (err) {
    console.error('POST /api/operators error:', err);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

chats.put('/api/operators/:id', async (c) => {
  try {
    const id = c.req.param('id');
    const body = await c.req.json();
    await updateOperator(c.env.DB, id, body);
    const updated = await getOperatorById(c.env.DB, id);
    if (!updated) return c.json({ success: false, error: 'Not found' }, 404);
    return c.json({ success: true, data: { id: updated.id, name: updated.name, email: updated.email, role: updated.role, isActive: Boolean(updated.is_active) } });
  } catch (err) {
    console.error('PUT /api/operators/:id error:', err);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

chats.delete('/api/operators/:id', async (c) => {
  try {
    await deleteOperator(c.env.DB, c.req.param('id'));
    return c.json({ success: true, data: null });
  } catch (err) {
    console.error('DELETE /api/operators/:id error:', err);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

// ========== チャットCRUD ==========

chats.get('/api/chats', async (c) => {
  try {
    const status = c.req.query('status') ?? undefined;
    const operatorId = c.req.query('operatorId') ?? undefined;
    const lineAccountId = c.req.query('lineAccountId') ?? undefined;
    const unansweredOnly =
      c.req.query('unansweredOnly') === 'true' || c.req.query('unansweredOnly') === '1';

    let unansweredIds: Set<string> | null = null;
    if (unansweredOnly) {
      const { getUnansweredFriendIds } = await import('../services/unanswered-inbox.js');
      unansweredIds = await getUnansweredFriendIds(c.env.DB);
      // 空 Set のとき = 未対応ゼロ。早期 return で空配列を返す。
      if (unansweredIds.size === 0) {
        return c.json({ success: true, data: [] });
      }
    }

    // List everyone who has any message history (incoming or outgoing — push/broadcast/scenario included)
    // PLUS any chats row that exists even before any messages_log entry is written.
    // Source = messages_log ∪ chats.friend_id; chats は status/operator/notes 用に LEFT JOIN で最新1件だけ採用。
    //
    // recent_msg CTE で friend_id ごとに最新の messages_log 行をひとつ取得し、本文 preview と
    // direction (incoming/outgoing) を一覧に出す。
    //
    // パフォーマンス対策:
    //   1. lineAccountId 指定時は scoped_friends CTE で先に対象 friend を絞ってから messages_log
    //      を ranking する (アカ別 inbox が他アカの履歴をスキャンしないように)。
    //   2. content は text のみ先頭 200 文字まで切り詰めて返す (flex/image など raw JSON を返すと
    //      broadcast 後の rows で multi-MB レスポンスになる)。
    const accountFilterSql = lineAccountId
      ? `friend_id IN (SELECT id FROM friends WHERE line_account_id = ?)`
      : `1=1`;
    let sql = `
      WITH activity AS (
        SELECT friend_id, MAX(created_at) AS last_message_at
        FROM messages_log
        WHERE (delivery_type IS NULL OR delivery_type != 'test')
          AND ${accountFilterSql}
        GROUP BY friend_id
        UNION ALL
        SELECT friend_id, last_message_at
        FROM chats
        WHERE ${accountFilterSql}
      ),
      deduped AS (
        SELECT friend_id, MAX(last_message_at) AS last_message_at
        FROM activity
        GROUP BY friend_id
      ),
      -- preview は **最新の incoming (ユーザー発)** を優先する。auto_reply / scenario 等の
      -- outbound が直後に書き込まれて preview を上書きすると「ユーザーが何と言ったか」が
      -- 一覧から見えなくなる (operator triage の主目的が損なわれる)。
      -- incoming が無い (broadcast push など outbound only) chat は最新 outbound にフォールバック。
      -- text 以外 (flex/image/sticker 等) は content を NULL にして payload size を抑える
      -- (フロントは type で 📋 Flex / 📷 画像 等のラベルを出すので content は不要)。
      -- preview は **常に最新メッセージ** を表示する。postback (rich menu tap) も含む。
      -- preview text と displayed time を揃えるための単純化 (deprioritize すると
      -- 「最新は postback だが preview は古い text」の time mismatch が起きるため)。
      -- 注: postback.data が opaque な JSON token だと一覧で人間には読めない値が出るが、
      -- それは admin が rich menu の postback.data を人間向け文言にすべき config 問題。
      -- (LINE 仕様: postback.displayText は admin が設定可能、それを data に揃えるのが推奨)
      ranked_in AS (
        SELECT friend_id,
          CASE WHEN message_type = 'text' THEN SUBSTR(content, 1, 200) ELSE NULL END AS content,
          direction, message_type, created_at,
          ROW_NUMBER() OVER (PARTITION BY friend_id ORDER BY created_at DESC) AS rn
        FROM messages_log
        WHERE direction = 'incoming'
          AND (delivery_type IS NULL OR delivery_type != 'test')
          AND ${accountFilterSql}
      ),
      ranked_any AS (
        SELECT friend_id,
          CASE WHEN message_type = 'text' THEN SUBSTR(content, 1, 200) ELSE NULL END AS content,
          direction, message_type, created_at,
          ROW_NUMBER() OVER (PARTITION BY friend_id ORDER BY created_at DESC) AS rn
        FROM messages_log
        WHERE (delivery_type IS NULL OR delivery_type != 'test')
          AND ${accountFilterSql}
      ),
      -- ra (any direction の最新) を master にして、ri (incoming の最新) を LEFT JOIN。
      -- COALESCE で ri 優先 → incoming があればそれ、無ければ outbound にフォールバック。
      -- created_at も preview の元メッセージに合わせて返す (一覧の時刻と preview text が
      -- 別メッセージを指して mismatch する事故を防ぐ)。
      recent_msg AS (
        SELECT
          ra.friend_id,
          COALESCE(ri.content, ra.content) AS content,
          COALESCE(ri.direction, ra.direction) AS direction,
          COALESCE(ri.message_type, ra.message_type) AS message_type,
          COALESCE(ri.created_at, ra.created_at) AS preview_at,
          ra.direction AS last_any_direction
        FROM (SELECT * FROM ranked_any WHERE rn = 1) ra
        LEFT JOIN (SELECT * FROM ranked_in WHERE rn = 1) ri ON ra.friend_id = ri.friend_id
      ),
      -- consolidateChatsForFriend と同じ優先度で status/notes/operator をマージ（一覧と詳細のズレ防止）
      chat_merged AS (
        SELECT
          friend_id,
          MAX(CASE status
            WHEN 'in_progress' THEN 3
            WHEN 'unread' THEN 2
            WHEN 'resolved' THEN 1
            ELSE 0
          END) AS status_rank,
          MAX(updated_at) AS updated_at,
          MIN(created_at) AS created_at
        FROM chats
        GROUP BY friend_id
      ),
      chat_notes AS (
        SELECT friend_id, notes,
          ROW_NUMBER() OVER (PARTITION BY friend_id ORDER BY updated_at DESC) AS rn
        FROM chats
        WHERE notes IS NOT NULL AND notes != ''
      ),
      chat_operator AS (
        SELECT friend_id, operator_id,
          ROW_NUMBER() OVER (PARTITION BY friend_id ORDER BY updated_at DESC) AS rn
        FROM chats
        WHERE operator_id IS NOT NULL
      )
      SELECT
        f.id AS id,
        f.id AS friend_id,
        f.display_name,
        f.picture_url,
        f.line_user_id,
        f.line_account_id,
        co.operator_id,
        CASE
          WHEN cm.status_rank = 3 THEN 'in_progress'
          WHEN cm.status_rank = 2 THEN 'unread'
          WHEN cm.status_rank = 1 THEN 'resolved'
          WHEN rm.last_any_direction = 'incoming' THEN 'unread'
          ELSE 'resolved'
        END AS status,
        cn.notes,
        -- 並びと時刻は最新アクティビティ。preview 本文だけ incoming 優先。
        d.last_message_at AS last_message_at,
        rm.content AS last_message_content,
        rm.direction AS last_message_direction,
        rm.message_type AS last_message_type,
        COALESCE(cm.created_at, d.last_message_at) AS created_at,
        COALESCE(cm.updated_at, d.last_message_at) AS updated_at
      FROM deduped d
      INNER JOIN friends f ON f.id = d.friend_id
      LEFT JOIN chat_merged cm ON cm.friend_id = f.id
      LEFT JOIN chat_notes cn ON cn.friend_id = f.id AND cn.rn = 1
      LEFT JOIN chat_operator co ON co.friend_id = f.id AND co.rn = 1
      LEFT JOIN recent_msg rm ON rm.friend_id = f.id
    `;
    // accountFilterSql に '?' が複数 (4 箇所) あるので、bindings は事前に積んでおく。
    const ctePrebindings: unknown[] = lineAccountId
      ? [lineAccountId, lineAccountId, lineAccountId, lineAccountId]
      : [];
    const conditions: string[] = [];
    const bindings: unknown[] = [];

    if (status) {
      conditions.push(`CASE
        WHEN cm.status_rank = 3 THEN 'in_progress'
        WHEN cm.status_rank = 2 THEN 'unread'
        WHEN cm.status_rank = 1 THEN 'resolved'
        WHEN rm.last_any_direction = 'incoming' THEN 'unread'
        ELSE 'resolved'
      END = ?`);
      bindings.push(status);
    }
    if (operatorId) {
      conditions.push('co.operator_id = ?');
      bindings.push(operatorId);
    }
    if (lineAccountId) {
      conditions.push('f.line_account_id = ?');
      bindings.push(lineAccountId);
    }

    if (conditions.length > 0) {
      sql += ' WHERE ' + conditions.join(' AND ');
    }
    sql += ' ORDER BY d.last_message_at DESC';

    // CTE 内 placeholder (4 個) → 外側 WHERE placeholder の順に bind する
    const allBindings = [...ctePrebindings, ...bindings];
    const stmt = allBindings.length > 0
      ? c.env.DB.prepare(sql).bind(...allBindings)
      : c.env.DB.prepare(sql);
    const result = await stmt.all();

    let data = result.results.map((ch: Record<string, unknown>) => ({
      id: ch.id as string,
      friendId: ch.friend_id,
      lineAccountId: ch.line_account_id,
      friendName: ch.display_name || '名前なし',
      friendPictureUrl: ch.picture_url || null,
      operatorId: ch.operator_id,
      status: ch.status,
      notes: ch.notes,
      lastMessageAt: ch.last_message_at,
      lastMessageContent: ch.last_message_content || null,
      lastMessageDirection: ch.last_message_direction || null,
      lastMessageType: ch.last_message_type || null,
      createdAt: ch.created_at,
      updatedAt: ch.updated_at,
    }));

    if (unansweredIds) {
      data = data.filter((row) => unansweredIds!.has(row.id));
      data.sort((a, b) => String(b.lastMessageAt ?? '').localeCompare(String(a.lastMessageAt ?? '')));
    }

    return c.json({ success: true, data });
  } catch (err) {
    console.error('GET /api/chats error:', err);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

// 未読件数（ホーム画面バッジ / メニューバッジ用）。:id より前に置く。
chats.get('/api/chats/unread-count', async (c) => {
  try {
    const count = await getUnreadFriendCount(c.env.DB);
    return c.json({ success: true, data: { count } });
  } catch (err) {
    console.error('GET /api/chats/unread-count error:', err);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

chats.get('/api/chats/:id', async (c) => {
  try {
    const rawId = c.req.param('id');

    // id は chats.id または friend.id のどちらでもOK。
    // 優先順: chats.id 一致 → friend.id のとき chats.friend_id 最新行 → 何も無ければ friend のみで synthetic
    let chatRow = await getChatById(c.env.DB, rawId);
    let friendId: string | null = null;

    if (!chatRow) {
      const friendRow = await getFriendById(c.env.DB, rawId);
      if (!friendRow) return c.json({ success: false, error: 'Chat not found' }, 404);
      friendId = friendRow.id;
      const merged = await consolidateChatsForFriend(c.env.DB, friendRow.id);
      if (merged) {
        chatRow = merged as Awaited<ReturnType<typeof getChatById>>;
      }
    }

    const resolvedFriendId = chatRow?.friend_id ?? friendId!;
    // 公開 ID は常に friend_id に統一する（lazy-create で ID が変わるのを防ぐため）。
    const responseId = resolvedFriendId;
    const operatorId = chatRow?.operator_id ?? null;
    const notes = chatRow?.notes ?? null;
    const lastMessageAt = chatRow?.last_message_at ?? null;
    const createdAt = chatRow?.created_at ?? null;

    const friend = await c.env.DB
      .prepare(`SELECT display_name, picture_url, line_user_id, line_account_id FROM friends WHERE id = ?`)
      .bind(resolvedFriendId)
      .first<{ display_name: string | null; picture_url: string | null; line_user_id: string; line_account_id: string | null }>();

    // 新しい1000件を取って昇順に戻す。LIMIT 200 ASC だと古い200件だけで broadcast/scenario 等の
    // 新しい push が欠落していた（Shu で 481件中 281件欠落のバグあり）。一覧側と同様に test 配信は除外。
    // 現状の最重量ユーザー(481件)の2倍バッファ。これ以上の履歴はページング未実装（Phase 2 TODO）。
    const messages = await c.env.DB
      .prepare(
        `SELECT id, friend_id, direction, message_type, content, created_at
         FROM messages_log
         WHERE friend_id = ? AND (delivery_type IS NULL OR delivery_type != 'test')
           AND (source IS NULL OR source != 'inbox_ack')
         ORDER BY created_at DESC, rowid DESC LIMIT 1000`,
      )
      .bind(resolvedFriendId)
      .all();
    messages.results = (messages.results as Record<string, unknown>[]).reverse();
    const newest = messages.results[messages.results.length - 1] as
      | { direction?: string }
      | undefined;
    const status = inferChatStatus({
      storedStatus: chatRow?.status,
      lastMessageDirection: newest?.direction ?? null,
    });

    return c.json({
      success: true,
      data: {
        id: responseId,
        friendId: resolvedFriendId,
        lineAccountId: friend?.line_account_id ?? null,
        friendName: friend?.display_name || '名前なし',
        friendPictureUrl: friend?.picture_url || null,
        operatorId,
        status,
        notes,
        lastMessageAt,
        createdAt,
        messages: (messages.results as Record<string, unknown>[]).map((m) => ({
          id: m.id,
          direction: m.direction,
          messageType: m.message_type,
          content: m.content,
          createdAt: m.created_at,
        })),
      },
    });
  } catch (err) {
    console.error('GET /api/chats/:id error:', err);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

chats.post('/api/chats', async (c) => {
  try {
    const body = await c.req.json<{ friendId: string; operatorId?: string; lineAccountId?: string | null }>();
    if (!body.friendId) return c.json({ success: false, error: 'friendId is required' }, 400);
    const item = await createChat(c.env.DB, body);
    // Save line_account_id if provided
    if (body.lineAccountId) {
      await c.env.DB.prepare(`UPDATE chats SET line_account_id = ? WHERE id = ?`)
        .bind(body.lineAccountId, item.id).run();
    }
    return c.json({ success: true, data: { id: item.id, friendId: item.friend_id, status: item.status } }, 201);
  } catch (err) {
    console.error('POST /api/chats error:', err);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

// チャットのアサイン/ステータス更新/ノート更新
chats.put('/api/chats/:id', async (c) => {
  try {
    const id = c.req.param('id');
    const resolved = await resolveOrCreateChat(c.env.DB, id);
    if (!resolved) return c.json({ success: false, error: 'Not found' }, 404);
    const body = await c.req.json<{ operatorId?: string | null; status?: string; notes?: string | null }>();
    const updates: Partial<{ operatorId: string | null; status: string; notes: string }> = {};
    if (body.operatorId !== undefined) updates.operatorId = body.operatorId;
    if (body.status !== undefined) updates.status = body.status;
    if (body.notes !== undefined) updates.notes = body.notes ?? '';
    await updateChat(c.env.DB, resolved.id, updates);
    const updated = await getChatById(c.env.DB, resolved.id);
    if (!updated) return c.json({ success: false, error: 'Not found' }, 404);
    return c.json({
      success: true,
      // 公開 ID は friend_id に統一
      data: { id: updated.friend_id, friendId: updated.friend_id, operatorId: updated.operator_id, status: updated.status, notes: updated.notes },
    });
  } catch (err) {
    console.error('PUT /api/chats/:id error:', err);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

// オペレーター入力中のローディング表示を開始
chats.post('/api/chats/:id/loading', async (c) => {
  try {
    const chatId = c.req.param('id');
    const chat = await resolveOrCreateChat(c.env.DB, chatId);
    if (!chat) return c.json({ success: false, error: 'Chat not found' }, 404);

    let loadingSecondsInput: number | undefined;
    try {
      const body = await c.req.json<{ loadingSeconds?: number }>();
      loadingSecondsInput = body.loadingSeconds;
    } catch {
      loadingSecondsInput = undefined;
    }
    const loadingSeconds = clampLoadingSeconds(loadingSecondsInput);

    const { friend, accessToken } = await resolveFriendAndAccessToken(
      c.env.DB,
      chat.friend_id,
      c.env.LINE_CHANNEL_ACCESS_TOKEN,
    );
    if (!friend) return c.json({ success: false, error: 'Friend not found' }, 404);

    await startLoadingAnimation(
      accessToken,
      friend.line_user_id,
      loadingSeconds,
    );

    return c.json({ success: true, data: { started: true, loadingSeconds } });
  } catch (err) {
    console.error('POST /api/chats/:id/loading error:', err);
    const message = err instanceof Error ? err.message : 'Internal server error';
    return c.json({ success: false, error: message }, 500);
  }
});

// オペレーターからメッセージ送信（即時 or 予約）
chats.post('/api/chats/:id/send', async (c) => {
  try {
    const chatId = c.req.param('id');
    const chat = await resolveOrCreateChat(c.env.DB, chatId);
    if (!chat) return c.json({ success: false, error: 'Chat not found' }, 404);

    const body = await c.req.json<{ messageType?: string; content: string; scheduledAt?: string }>();
    if (!body.content) return c.json({ success: false, error: 'content is required' }, 400);

    const { friend } = await resolveFriendAndAccessToken(
      c.env.DB,
      chat.friend_id,
      c.env.LINE_CHANNEL_ACCESS_TOKEN,
    );
    if (!friend) return c.json({ success: false, error: 'Friend not found' }, 404);

    const messageType = body.messageType ?? 'text';
    const lineAccountId = (friend as { line_account_id?: string | null }).line_account_id ?? null;

    if (body.scheduledAt?.trim()) {
      const scheduledMs = parseScheduledAtMs(body.scheduledAt);
      if (!Number.isFinite(scheduledMs)) {
        return c.json({ success: false, error: 'Invalid scheduledAt' }, 400);
      }
      if (scheduledMs <= Date.now()) {
        return c.json({ success: false, error: 'scheduledAt must be in the future' }, 400);
      }

      const scheduled = await createScheduledMessage(c.env.DB, {
        friendId: friend.id,
        chatId: chat.id,
        messageType: messageType as 'text' | 'image' | 'flex' | 'file',
        messageContent: body.content,
        scheduledAt: body.scheduledAt,
        lineAccountId,
      });

      return c.json({
        success: true,
        data: {
          scheduled: true,
          id: scheduled.id,
          scheduledAt: scheduled.scheduled_at,
        },
      });
    }

    const scheduled = await createScheduledMessage(c.env.DB, {
      friendId: friend.id,
      chatId: chat.id,
      messageType: messageType as 'text' | 'image' | 'flex' | 'file',
      messageContent: body.content,
      scheduledAt: undoSendScheduledAt(),
      lineAccountId,
    });

    try {
      const ctx = c.executionCtx as ExecutionContext;
      ctx.waitUntil(
        delayThenDeliverScheduledMessage(
          c.env.DB,
          c.env.LINE_CHANNEL_ACCESS_TOKEN,
          scheduled.id,
          UNDO_SEND_DELAY_MS,
        ).catch((err) => {
          console.error('undo-send waitUntil delivery failed:', scheduled.id, err);
        }),
      );
    } catch (kickErr) {
      console.warn('waitUntil unavailable, cron/client will send undo message:', kickErr);
    }

    return c.json({
      success: true,
      data: {
        delayed: true,
        undo: true,
        undoSeconds: UNDO_SEND_DELAY_MS / 1000,
        id: scheduled.id,
        scheduledAt: scheduled.scheduled_at,
      },
    });
  } catch (err) {
    console.error('POST /api/chats/:id/send error:', err);
    const message = err instanceof Error ? err.message : 'Internal server error';
    return c.json({ success: false, error: message }, 500);
  }
});

// 予約送信一覧（pending）
chats.get('/api/chats/:id/scheduled-messages', async (c) => {
  try {
    const chat = await resolveOrCreateChat(c.env.DB, c.req.param('id'));
    if (!chat) return c.json({ success: false, error: 'Chat not found' }, 404);

    const rows = await getPendingScheduledMessagesForFriend(c.env.DB, chat.friend_id);
    return c.json({
      success: true,
      data: rows.map((r) => ({
        id: r.id,
        friendId: r.friend_id,
        messageType: r.message_type,
        messageContent: r.message_content,
        scheduledAt: r.scheduled_at,
        status: r.status,
        createdAt: r.created_at,
        undo: isUndoSendWindow(r.created_at, r.scheduled_at),
      })),
    });
  } catch (err) {
    console.error('GET /api/chats/:id/scheduled-messages error:', err);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

export { chats };
