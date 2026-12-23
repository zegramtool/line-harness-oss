import { afterEach, describe, expect, test, vi } from 'vitest';
import { backupTacteqFormToNotion } from './tacteq-notion-backup.js';
import { TACTEQ_FORM_NAME } from './tacteq-form-notify.js';

afterEach(() => vi.unstubAllGlobals());

const dummyDb = {} as unknown as D1Database;

describe('backupTacteqFormToNotion', () => {
  test('クロス・壁紙項目を含む送信データを Notion プロパティへマッピングする', async () => {
    const fetchMock = vi.fn(async () => Response.json({ id: 'page-1' }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await backupTacteqFormToNotion(dummyDb, 'secret_test', {
      formName: TACTEQ_FORM_NAME,
      friendId: null,
      lineAccountId: null,
      submissionId: 'sub-1',
      submittedAt: '2026-12-23T15:00:00+09:00',
      databaseIdOverride: '1234567890abcdef1234567890abcdef',
      displayNameOverride: '山田 太郎',
      submissionData: {
        customer_name: '山田 太郎',
        consultation_type: '傷の修繕',
        target_areas: 'クロス・壁紙',
        wallpaper_finish_preference: '費用を抑えたい：穴の周辺だけを部分補修したい',
        wallpaper_model_known: 'YES（分かる）',
        wallpaper_model_number: 'サンゲツ SP9701',
        wallpaper_spare_available: 'NO（ない）',
        wallpaper_source_sliding_door: 'YES（ある）',
        wallpaper_damage_size: '約5cm × 5cm',
        wallpaper_wall_width: '約2.5m',
        wallpaper_ceiling_height: '約2.4m',
      },
    });

    expect(result).toEqual({ ok: true, notionPageId: 'page-1' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body.properties['壁紙のご希望の仕上がり・ご予算'].rich_text[0].text.content).toBe(
      '費用を抑えたい：穴の周辺だけを部分補修したい',
    );
    expect(body.properties['傷の大きさ'].rich_text[0].text.content).toBe('約5cm × 5cm');
    expect(body.properties['大体の壁の幅'].rich_text[0].text.content).toBe('約2.5m');
    expect(body.properties['天井までの高さ'].rich_text[0].text.content).toBe('約2.4m');
  });

  test('Notion DB に壁紙列が未同期でも 400 時に既存列のみでフォールバック保存する', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ message: '傷の大きさ is not a property that exists.' }),
          { status: 400 },
        ),
      )
      .mockResolvedValueOnce(Response.json({ id: 'page-fallback' }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await backupTacteqFormToNotion(dummyDb, 'secret_test', {
      formName: TACTEQ_FORM_NAME,
      friendId: null,
      lineAccountId: null,
      submissionId: 'sub-2',
      submittedAt: '2026-12-23T15:00:00+09:00',
      databaseIdOverride: '1234567890abcdef1234567890abcdef',
      displayNameOverride: '佐藤 花子',
      submissionData: {
        customer_name: '佐藤 花子',
        consultation_type: '傷の修繕',
        target_areas: 'クロス・壁紙',
        wallpaper_finish_preference: '仕上がりを優先したい：壁1面の貼り替えも検討できる',
        wallpaper_damage_size: '約8cm',
      },
    });

    expect(result).toEqual({ ok: true, notionPageId: 'page-fallback' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const retryBody = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    expect(retryBody.properties['対象箇所'].rich_text[0].text.content).toBe('クロス・壁紙');
    expect(retryBody.properties['傷の大きさ']).toBeUndefined();
  });
});
