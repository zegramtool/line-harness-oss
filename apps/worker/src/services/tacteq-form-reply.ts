import type { Message } from '@line-crm/line-sdk';
import {
  formatTargetAreasStringForDisplay,
  hasNonWallpaperAreas,
  isWallpaperSubmissionData,
  TACTEQ_FIELD_LABELS,
  TACTEQ_FIELD_ORDER,
} from '../client/tacteq-inquiry-fields.js';
import { buildPdfLinkFlex } from './pdf-flex-message.js';
import { buildMessage } from './step-delivery.js';

export { TACTEQ_FIELD_LABELS };

export const TACTEQ_ESTIMATE_PHOTO_GUIDE_R2_KEY = 'welcome-estimate-photo-guide.png';

/** 期限なし固定キー（チャットPDFの files/ 配下ではない） */
export const TACTEQ_REPAIR_FLOW_PDF_R2_KEY = 'tacteq-repair-flow.pdf';
export const TACTEQ_REPAIR_FLOW_PDF_FILE_NAME = '傷リペアの作業の流れ.pdf';

/** この相談種別のとき、作業フロー PDF を自動送信する */
export const TACTEQ_REPAIR_FLOW_PDF_CONSULTATION_TYPES = ['傷の修繕', '劣化の修繕'] as const;

export function shouldSendRepairFlowPdf(consultationType: unknown): boolean {
  const value = String(consultationType ?? '').trim();
  return (TACTEQ_REPAIR_FLOW_PDF_CONSULTATION_TYPES as readonly string[]).includes(value);
}

export const PHOTO_REQUEST_TEXT = `お問い合わせありがとうございます。受け付けました。

続いて、お見積り用の写真（①アップ ②約50cm ③全景）をこのLINEに送ってください。
動画を送っていただけると状況がより分かりやすく、大変ありがたいです。
👇参考画像の通りに撮影をお願いいたします。`;

export const WALLPAPER_PHOTO_GUIDE_BLOCK = `【必須】対象の壁全体（床から天井まで・左右の壁の端まで）が写った写真
加えて、穴・キズのアップ、品番ラベル、予備の壁紙や候補場所の写真（ある場合）もお送りください。

※ 部分補修は色差や継ぎ目が残る場合があります。現地の状態を確認して判断します。
※ 壁紙を切ったり剥がしたりする必要はありません。`;

export const WALLPAPER_PHOTO_REQUEST_TEXT = `お問い合わせありがとうございます。受け付けました。

続いて、お見積り用の写真をこのLINEに送ってください。
${WALLPAPER_PHOTO_GUIDE_BLOCK}
動画を送っていただけると状況がより分かりやすく、大変ありがたいです。
👇撮影時の距離感などは参考画像もご活用ください。`;

/** 傷・劣化相談時、作業フロー PDF の直前に送る案内文 */
export const REPAIR_FLOW_INTRO_TEXT = '作業の流れはこちらです。';

function formatValue(value: unknown): string {
  if (value === undefined || value === null || value === '') return '—';
  if (Array.isArray(value)) return value.length === 0 ? '—' : value.join('、');
  return String(value);
}

function normalizeSubmissionData(data: Record<string, unknown>): Record<string, unknown> {
  const detail = String(data.target_area_detail ?? '').trim();
  if (!detail || data.target_areas === undefined || data.target_areas === null) return data;

  const areasStr = String(data.target_areas);
  const normalizedAreas = formatTargetAreasStringForDisplay(areasStr, detail);
  const mergedIntoAreas = normalizedAreas !== areasStr;

  return {
    ...data,
    target_areas: normalizedAreas,
    ...(mergedIntoAreas ? { target_area_detail: undefined } : {}),
  };
}

function buildSummaryRows(data: Record<string, unknown>) {
  const normalized = normalizeSubmissionData(data);
  const rows: Array<{ label: string; value: string }> = [];
  for (const key of TACTEQ_FIELD_ORDER) {
    const value = normalized[key];
    if (value === undefined || value === null || value === '') continue;
    rows.push({
      label: TACTEQ_FIELD_LABELS[key] ?? key,
      value: formatValue(value),
    });
  }
  return rows;
}

function buildInquirySummaryFlex(displayName: string, data: Record<string, unknown>) {
  const rows = buildSummaryRows(data);

  // 1行1項目のコンパクト表示で全項目を1枚の Flex に収める
  const answerRows = rows.map((row) => ({
    type: 'box' as const,
    layout: 'vertical' as const,
    margin: 'sm' as const,
    contents: [
      {
        type: 'text' as const,
        text: `${row.label}\n${row.value}`,
        size: 'xs' as const,
        color: '#333333',
        wrap: true,
      },
    ],
  }));

  const titleName = String(data.customer_name ?? displayName ?? '');

  return {
    type: 'bubble',
    size: 'giga',
    header: {
      type: 'box',
      layout: 'vertical',
      contents: [
        { type: 'text', text: 'お問い合わせ内容', size: 'lg', weight: 'bold', color: '#333333' },
        {
          type: 'text',
          text: titleName ? `${titleName} 様` : '送信内容',
          size: 'xs',
          color: '#888888',
          margin: 'sm',
        },
      ],
      paddingAll: '16px',
      backgroundColor: '#FFF5E6',
    },
    body: {
      type: 'box',
      layout: 'vertical',
      contents: answerRows,
      paddingAll: '16px',
    },
  };
}

function buildPhotoRequestText(submissionData: Record<string, unknown>): string {
  if (!isWallpaperSubmissionData(submissionData)) {
    return PHOTO_REQUEST_TEXT;
  }
  if (hasNonWallpaperAreas(submissionData)) {
    return `${PHOTO_REQUEST_TEXT}\n\n【クロス・壁紙補修の写真について】\n${WALLPAPER_PHOTO_GUIDE_BLOCK}`;
  }
  return WALLPAPER_PHOTO_REQUEST_TEXT;
}

/** TacTeQ フォーム送信後にトークへ送るメッセージ群 */
export function buildTacteqFormReplyMessages(opts: {
  displayName: string;
  submissionData: Record<string, unknown>;
  workerPublicUrl: string;
  firstInquiry?: boolean;
}): Message[] {
  const baseUrl = opts.workerPublicUrl.replace(/\/$/, '');
  const imageUrl = `${baseUrl}/images/${TACTEQ_ESTIMATE_PHOTO_GUIDE_R2_KEY}`;
  const flex = buildInquirySummaryFlex(opts.displayName, opts.submissionData);

  const messages: Message[] = [
    buildMessage('flex', JSON.stringify(flex), 'お問い合わせ内容'),
  ];

  // 写真撮影のお願い → 撮影見本画像
  const cardRequest = opts.firstInquiry && opts.submissionData.customer_type === '業者様'
    ? '\n\nスムーズにお見積りをご案内するため、お見積り用の写真とは別に、名刺の写真もこのトークにお送りください。お手元にない場合は、そのままご相談いただけます。'
    : '';
  messages.push(buildMessage('text', buildPhotoRequestText(opts.submissionData) + cardRequest));
  messages.push(
    buildMessage('image', JSON.stringify({ originalContentUrl: imageUrl, previewImageUrl: imageUrl })),
  );

  // 傷・劣化の相談時は、写真依頼の直後に案内テキスト＋作業フロー PDF を追加
  if (shouldSendRepairFlowPdf(opts.submissionData.consultation_type)) {
    const pdfUrl = `${baseUrl}/images/${TACTEQ_REPAIR_FLOW_PDF_R2_KEY}`;
    const pdfFlex = buildPdfLinkFlex(TACTEQ_REPAIR_FLOW_PDF_FILE_NAME, pdfUrl);
    messages.push(buildMessage('text', REPAIR_FLOW_INTRO_TEXT));
    messages.push(buildMessage('flex', JSON.stringify(pdfFlex), `${TACTEQ_REPAIR_FLOW_PDF_FILE_NAME}（PDF）`));
  }

  return messages;
}
