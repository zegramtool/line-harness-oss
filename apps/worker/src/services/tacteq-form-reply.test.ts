import { describe, expect, test } from 'vitest';
import {
  buildTacteqFormReplyMessages,
  PHOTO_REQUEST_TEXT,
  REPAIR_FLOW_INTRO_TEXT,
  shouldSendRepairFlowPdf,
  TACTEQ_REPAIR_FLOW_PDF_R2_KEY,
  WALLPAPER_PHOTO_GUIDE_BLOCK,
  WALLPAPER_PHOTO_REQUEST_TEXT,
} from './tacteq-form-reply.js';

describe('shouldSendRepairFlowPdf', () => {
  test('傷の修繕 / 劣化の修繕 で true', () => {
    expect(shouldSendRepairFlowPdf('傷の修繕')).toBe(true);
    expect(shouldSendRepairFlowPdf('劣化の修繕')).toBe(true);
  });

  test('その他の相談では false', () => {
    expect(shouldSendRepairFlowPdf('リフォーム')).toBe(false);
    expect(shouldSendRepairFlowPdf('床鳴り')).toBe(false);
    expect(shouldSendRepairFlowPdf('塗装')).toBe(false);
    expect(shouldSendRepairFlowPdf('')).toBe(false);
    expect(shouldSendRepairFlowPdf(undefined)).toBe(false);
  });
});

describe('buildTacteqFormReplyMessages', () => {
  const base = {
    displayName: '山田',
    workerPublicUrl: 'https://example.workers.dev',
  };

  test.each([
    ['業者様', true, true], ['個人様', true, false], ['業者様', false, false],
  ] as const)('お客様区分 %s、初回 %s の名刺依頼', (customer_type, firstInquiry, expected) => {
    const messages = buildTacteqFormReplyMessages({ ...base, firstInquiry,
      submissionData: { customer_type, consultation_type: '傷の修繕' } });
    expect(messages).toHaveLength(5);
    const request = messages[1].type === 'text' ? messages[1].text : '';
    expect(request).toContain(PHOTO_REQUEST_TEXT);
    expect(request.includes('名刺')).toBe(expected);
    expect(request.includes('そのままご相談')).toBe(expected);
  });

  test('傷の修繕では写真依頼の次に案内テキスト＋PDF（計5通）', () => {
    const messages = buildTacteqFormReplyMessages({
      ...base,
      submissionData: {
        consultation_type: '傷の修繕',
        customer_name: '山田',
        city: '岡崎市',
      },
    });
    // サマリー → 写真依頼 → 撮影見本 → 作業流れ案内 → PDF
    expect(messages).toHaveLength(5);
    expect(messages.map((m) => m.type)).toEqual(['flex', 'text', 'image', 'text', 'flex']);
    expect(messages[1].type === 'text' && messages[1].text).toBe(PHOTO_REQUEST_TEXT);
    expect(messages[3].type === 'text' && messages[3].text).toBe(REPAIR_FLOW_INTRO_TEXT);
    const pdfFlex = JSON.stringify(messages[4]);
    expect(pdfFlex).toContain(TACTEQ_REPAIR_FLOW_PDF_R2_KEY);
    expect(pdfFlex).toContain('/images/tacteq-repair-flow.pdf');
    expect(pdfFlex).toContain('PDFを開く');
  });

  test('劣化の修繕でも写真依頼の後に案内＋PDF', () => {
    const messages = buildTacteqFormReplyMessages({
      ...base,
      submissionData: { consultation_type: '劣化の修繕' },
    });
    expect(messages).toHaveLength(5);
    expect(messages.map((m) => m.type)).toEqual(['flex', 'text', 'image', 'text', 'flex']);
    expect(messages[3].type === 'text' && messages[3].text).toBe(REPAIR_FLOW_INTRO_TEXT);
    expect(JSON.stringify(messages[4])).toContain('tacteq-repair-flow.pdf');
  });

  test('リフォームでは PDF なしの 3 通', () => {
    const messages = buildTacteqFormReplyMessages({
      ...base,
      submissionData: { consultation_type: 'リフォーム' },
    });
    expect(messages).toHaveLength(3);
    expect(messages.map((m) => m.type)).toEqual(['flex', 'text', 'image']);
    expect(JSON.stringify(messages)).not.toContain('tacteq-repair-flow.pdf');
    expect(JSON.stringify(messages)).not.toContain(REPAIR_FLOW_INTRO_TEXT);
  });

  test('クロス・壁紙単独の相談では壁紙用の写真案内・注意事項と回答サマリーを返す', () => {
    const messages = buildTacteqFormReplyMessages({
      ...base,
      firstInquiry: true,
      submissionData: {
        consultation_type: '傷の修繕',
        target_areas: 'クロス・壁紙',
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
        customer_type: '業者様',
        customer_name: '佐藤',
      },
    });
    expect(messages).toHaveLength(5);
    const flexJson = JSON.stringify(messages[0]);
    expect(flexJson).toContain('壁紙のご希望の仕上がり・ご予算');
    expect(flexJson).toContain('サンゲツ SP9701');
    expect(flexJson).toContain('採取候補① 引き戸の裏にある壁');
    expect(flexJson).toContain('傷の大きさ');
    expect(flexJson).toContain('約5cm × 5cm');
    expect(flexJson).toContain('大体の壁の幅');
    expect(flexJson).toContain('天井までの高さ');

    const photoText = messages[1].type === 'text' ? messages[1].text : '';
    expect(photoText).toContain(WALLPAPER_PHOTO_REQUEST_TEXT);
    expect(photoText).toContain('【必須】対象の壁全体（床から天井まで・左右の壁の端まで）が写った写真');
    expect(photoText).toContain('壁紙を切ったり剥がしたりする必要はありません');
    expect(photoText).toContain('名刺');
  });

  test('床とクロス・壁紙の複合選択では通常案内＋壁紙用の写真案内を両方含める', () => {
    const messages = buildTacteqFormReplyMessages({
      ...base,
      submissionData: {
        consultation_type: '傷の修繕',
        target_areas: '床、クロス・壁紙',
        wallpaper_finish_preference: '仕上がりを優先したい：壁1面の貼り替えも検討できる',
      },
    });
    expect(messages).toHaveLength(5);
    const photoText = messages[1].type === 'text' ? messages[1].text : '';
    expect(photoText).toContain(PHOTO_REQUEST_TEXT);
    expect(photoText).toContain(WALLPAPER_PHOTO_GUIDE_BLOCK);
  });
});
