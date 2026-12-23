/** TacTeQ 問い合わせフォーム — 選択肢・フィールド定義（LIFF / Notion / 返信で共有） */

export const TOTAL_STEPS = 6;

export type TacteqStepId =
  | 'consultation'
  | 'areas'
  | 'wallpaper'
  | 'property'
  | 'basic'
  | 'schedule'
  | 'contact';

export const CONSULTATION_TYPES = [
  '傷の修繕',
  '劣化の修繕',
  'リフォーム',
  '床鳴り',
  '塗装',
  'その他のご相談',
] as const;

export const WALLPAPER_AREA_OPTION = 'クロス・壁紙';

export const ALL_AREAS = [
  '床',
  WALLPAPER_AREA_OPTION,
  '枠',
  'ドア',
  'カウンター',
  'コンクリート',
  'ガラス',
  '家具',
  'アルミサッシ',
  '金属系',
  '石材系',
  '自由入力',
];

export const PAINT_AREAS = ['枠', 'ドア', '家具', 'アルミサッシ', '金属系', 'その他'];

export const WALLPAPER_PARTIAL_REPAIR_OPTION = '費用を抑えたい：穴の周辺だけを部分補修したい';

export const WALLPAPER_FINISH_OPTIONS = [
  WALLPAPER_PARTIAL_REPAIR_OPTION,
  '仕上がりを優先したい：壁1面の貼り替えも検討できる',
  '統一感を優先したい：部屋全体の貼り替えも検討できる',
] as const;

export const WALLPAPER_MODEL_KNOWN_YES = 'YES（分かる）';
export const WALLPAPER_MODEL_KNOWN_NO = 'NO（不明）';
export const WALLPAPER_MODEL_KNOWN_OPTIONS = [
  WALLPAPER_MODEL_KNOWN_YES,
  WALLPAPER_MODEL_KNOWN_NO,
] as const;

export const WALLPAPER_AVAILABLE_YES = 'YES（ある）';
export const WALLPAPER_AVAILABLE_NO = 'NO（ない）';
export const WALLPAPER_YES_NO_AVAILABLE_OPTIONS = [
  WALLPAPER_AVAILABLE_YES,
  WALLPAPER_AVAILABLE_NO,
] as const;

export const WALLPAPER_SOURCE_CANDIDATES = [
  {
    key: 'wallpaper_source_sliding_door',
    number: '1',
    title: '引き戸の裏にある壁',
    shortTitle: '引き戸の裏',
    description: '枠で区切られた、普段隠れる壁',
    imagePath: '/tacteq/wallpaper-source-1-sliding-door.jpg',
  },
  {
    key: 'wallpaper_source_closet_ceiling',
    number: '2',
    title: '物入れの天井',
    shortTitle: '物入れの天井',
    description: '狭い収納の、壁紙が貼られた天井',
    imagePath: '/tacteq/wallpaper-source-2-closet-ceiling.jpg',
  },
  {
    key: 'wallpaper_source_toilet_wall',
    number: '3',
    title: 'トイレなどの壁・天井',
    shortTitle: 'トイレ等の壁・天井',
    description: '角や見切りで区切られた小さな面',
    imagePath: '/tacteq/wallpaper-source-3-toilet-wall.jpg',
  },
] as const;

export const CUSTOMER_TYPES = ['業者様', '個人様'] as const;

export const HOUSING_TYPES = [
  '持家（戸建て）',
  '持家（マンション）',
  '賃貸・借家',
  '店舗',
] as const;

export const DAMAGE_CAUSES = [
  '業者様がお客様先で傷をつけてしまったケース',
  'お客様ご自身で傷をつけてしまったケース',
  '経年劣化',
  'その他',
] as const;

export const UNDER_CONSTRUCTION_OPTIONS = ['はい', 'いいえ', 'わからない'] as const;

export const DEADLINE_OPTIONS = [
  '緊急（できる限り早く）',
  '1週間以内',
  '1ヶ月以内',
  'いつでもいい',
] as const;

export const REQUEST_PREFERENCES = [
  '費用重視',
  '仕上がり重視',
  'プロに相談して決めたい',
] as const;

export const CONTACT_METHODS = ['LINE', '電話', 'ショートメール', 'メール'] as const;

export const FIRE_INSURANCE_OPTIONS = [
  '使用予定',
  '問い合わせ中',
  '使用しない',
  'わからない',
] as const;

export const FIRST_TIME_OPTIONS = ['はい', 'いいえ'] as const;

export const TACTEQ_FIELD_LABELS: Record<string, string> = {
  consultation_type: '今回のご相談',
  target_areas: '対象箇所',
  target_area_detail: '対象箇所（詳細）',
  wallpaper_finish_preference: '壁紙のご希望の仕上がり・ご予算',
  wallpaper_model_known: '壁紙のメーカー・品番',
  wallpaper_model_number: '壁紙のメーカー・品番（詳細）',
  wallpaper_spare_available: '予備の壁紙（キープクロス）',
  wallpaper_source_sliding_door: '採取候補① 引き戸の裏にある壁',
  wallpaper_source_closet_ceiling: '採取候補② 物入れの天井',
  wallpaper_source_toilet_wall: '採取候補③ トイレなどの壁・天井',
  wallpaper_damage_size: '傷の大きさ',
  wallpaper_wall_width: '大体の壁の幅',
  wallpaper_ceiling_height: '天井までの高さ',
  customer_type: 'お客様区分',
  housing_type: 'お住まいの種類',
  damage_cause: '原因は？',
  under_construction: '工事中の物件',
  customer_name: 'お名前',
  furigana: 'フリガナ',
  postal_code: '郵便番号',
  address: '住所',
  city: '物件の所在地',
  primary_purpose: '一番の目的',
  deadline_preference: 'ご希望の完了期日',
  specific_deadline_date: '具体的な希望日',
  work_schedule_notes: '作業希望日・不可日',
  request_preference: 'ご要望',
  budget_sense: 'ご予算感',
  first_time_repair: 'お見積り・リペアは初めて',
  noticed_since: '気になり始めた時期',
  contact_method: 'ご希望の連絡手段',
  phone: 'お電話番号',
  email: 'メールアドレス',
  fire_insurance: '火災保険の使用',
  privacy_consent: '個人情報同意',
};

export const TACTEQ_FIELD_ORDER = [
  'consultation_type',
  'target_areas',
  'target_area_detail',
  'wallpaper_finish_preference',
  'wallpaper_model_known',
  'wallpaper_model_number',
  'wallpaper_spare_available',
  'wallpaper_source_sliding_door',
  'wallpaper_source_closet_ceiling',
  'wallpaper_source_toilet_wall',
  'wallpaper_damage_size',
  'wallpaper_wall_width',
  'wallpaper_ceiling_height',
  'customer_type',
  'housing_type',
  'damage_cause',
  'under_construction',
  'customer_name',
  'furigana',
  'postal_code',
  'address',
  'city',
  'primary_purpose',
  'deadline_preference',
  'specific_deadline_date',
  'work_schedule_notes',
  'request_preference',
  'budget_sense',
  'first_time_repair',
  'noticed_since',
  'contact_method',
  'phone',
  'email',
  'fire_insurance',
] as const;

export const WALLPAPER_FIELD_KEYS = [
  'wallpaper_finish_preference',
  'wallpaper_model_known',
  'wallpaper_model_number',
  'wallpaper_spare_available',
  'wallpaper_source_sliding_door',
  'wallpaper_source_closet_ceiling',
  'wallpaper_source_toilet_wall',
  'wallpaper_damage_size',
  'wallpaper_wall_width',
  'wallpaper_ceiling_height',
] as const;

export function areasForConsultation(type: string): string[] {
  if (type === '床鳴り') return ['床'];
  if (type === '塗装') return PAINT_AREAS;
  return ALL_AREAS;
}

export function needsAreaDetail(areas: string[]): boolean {
  return areas.some((a) => a === '自由入力' || a === 'その他');
}

export function isWallpaperText(text: string): boolean {
  return /クロス|壁紙/.test(text);
}

export function isWallpaperTarget(areas: readonly string[], detail = ''): boolean {
  return (
    areas.some((a) => a === WALLPAPER_AREA_OPTION || isWallpaperText(a)) ||
    isWallpaperText(detail)
  );
}

export function isPartialWallpaperRepair(finishPreference: string): boolean {
  return finishPreference === WALLPAPER_PARTIAL_REPAIR_OPTION;
}

export function needsWallpaperSourceCheck(
  finishPreference: string,
  spareAvailable: string,
): boolean {
  return isPartialWallpaperRepair(finishPreference) && spareAvailable === WALLPAPER_AVAILABLE_NO;
}

export function getTacteqSteps(includeWallpaper: boolean): TacteqStepId[] {
  return includeWallpaper
    ? ['consultation', 'areas', 'wallpaper', 'property', 'basic', 'schedule', 'contact']
    : ['consultation', 'areas', 'property', 'basic', 'schedule', 'contact'];
}

export function isWallpaperSubmissionData(data: Record<string, unknown>): boolean {
  if (typeof data.wallpaper_finish_preference === 'string' && data.wallpaper_finish_preference.trim() !== '') {
    return true;
  }
  const areas = Array.isArray(data.target_areas)
    ? data.target_areas.map(String)
    : typeof data.target_areas === 'string'
      ? data.target_areas.split('、').map((s) => s.trim()).filter(Boolean)
      : [];
  const detail = typeof data.target_area_detail === 'string' ? data.target_area_detail : '';
  return isWallpaperTarget(areas, detail);
}

export function hasNonWallpaperAreas(data: Record<string, unknown>): boolean {
  const areas = Array.isArray(data.target_areas)
    ? data.target_areas.map(String)
    : typeof data.target_areas === 'string'
      ? data.target_areas.split('、').map((s) => s.trim()).filter(Boolean)
      : [];
  return areas.some((part) => part !== '' && part !== WALLPAPER_AREA_OPTION && !isWallpaperText(part));
}

export interface WallpaperAnswers {
  wallpaperFinishPreference: string;
  wallpaperModelKnown: string;
  wallpaperModelNumber: string;
  wallpaperSpareAvailable: string;
  wallpaperSourceSlidingDoor: string;
  wallpaperSourceClosetCeiling: string;
  wallpaperSourceToiletWall: string;
  wallpaperDamageSize: string;
  wallpaperWallWidth: string;
  wallpaperCeilingHeight: string;
}

export function validateWallpaperAnswers(answers: WallpaperAnswers): string | null {
  if (!answers.wallpaperFinishPreference) {
    return 'ご希望の仕上がり・ご予算を選択してください';
  }
  if (isPartialWallpaperRepair(answers.wallpaperFinishPreference)) {
    if (!answers.wallpaperModelKnown || !answers.wallpaperSpareAvailable) {
      return '同じ壁紙（クロス）の有無について必須項目を選択してください';
    }
    if (needsWallpaperSourceCheck(answers.wallpaperFinishPreference, answers.wallpaperSpareAvailable)) {
      if (
        !answers.wallpaperSourceSlidingDoor ||
        !answers.wallpaperSourceClosetCeiling ||
        !answers.wallpaperSourceToiletWall
      ) {
        return '同じ壁紙を採取できる場所（1〜3）について選択してください';
      }
    }
  }
  return null;
}

export interface TacteqSubmissionInput extends WallpaperAnswers {
  consultationType: string;
  targetAreas: string[];
  targetAreaDetail: string;
  customerType: string;
  housingType: string;
  damageCause: string;
  underConstruction: string;
  customerName: string;
  furigana: string;
  postalCode: string;
  address: string;
  city: string;
  primaryPurpose: string;
  deadlinePreference: string;
  specificDeadlineDate: string;
  workScheduleNotes: string;
  requestPreference: string;
  budgetSense: string;
  firstTimeRepair: string;
  noticedSince: string;
  contactMethods: string[];
  phone: string;
  email: string;
  fireInsurance: string;
}

export function buildTacteqSubmissionData(input: TacteqSubmissionInput): Record<string, string> {
  const hasFreeInputArea = needsAreaDetail(input.targetAreas);
  const data: Record<string, string> = {
    consultation_type: input.consultationType,
    target_areas: formatTargetAreasForSubmission(input.targetAreas, input.targetAreaDetail),
    customer_type: input.customerType,
    housing_type: input.housingType,
    damage_cause: input.damageCause,
    under_construction: input.underConstruction,
    customer_name: input.customerName,
    furigana: input.furigana,
    city: input.city,
    primary_purpose: input.primaryPurpose,
    deadline_preference: input.deadlinePreference,
    request_preference: input.requestPreference,
    first_time_repair: input.firstTimeRepair,
    contact_method: input.contactMethods.join('、'),
    fire_insurance: input.fireInsurance,
    privacy_consent: '同意済み',
  };
  // 詳細は target_areas に統合済みのため、自由入力選択時は別フィールドに重複保存しない
  if (input.targetAreaDetail && !hasFreeInputArea) {
    data.target_area_detail = input.targetAreaDetail;
  }

  if (isWallpaperTarget(input.targetAreas, input.targetAreaDetail)) {
    if (input.wallpaperFinishPreference) {
      data.wallpaper_finish_preference = input.wallpaperFinishPreference;
    }
    if (isPartialWallpaperRepair(input.wallpaperFinishPreference)) {
      if (input.wallpaperModelKnown) {
        data.wallpaper_model_known = input.wallpaperModelKnown;
      }
      if (input.wallpaperModelKnown === WALLPAPER_MODEL_KNOWN_YES && input.wallpaperModelNumber.trim()) {
        data.wallpaper_model_number = input.wallpaperModelNumber.trim();
      }
      if (input.wallpaperSpareAvailable) {
        data.wallpaper_spare_available = input.wallpaperSpareAvailable;
      }
      if (needsWallpaperSourceCheck(input.wallpaperFinishPreference, input.wallpaperSpareAvailable)) {
        if (input.wallpaperSourceSlidingDoor) {
          data.wallpaper_source_sliding_door = input.wallpaperSourceSlidingDoor;
        }
        if (input.wallpaperSourceClosetCeiling) {
          data.wallpaper_source_closet_ceiling = input.wallpaperSourceClosetCeiling;
        }
        if (input.wallpaperSourceToiletWall) {
          data.wallpaper_source_toilet_wall = input.wallpaperSourceToiletWall;
        }
      }
    }
    if (input.wallpaperDamageSize.trim()) {
      data.wallpaper_damage_size = input.wallpaperDamageSize.trim();
    }
    if (input.wallpaperWallWidth.trim()) {
      data.wallpaper_wall_width = input.wallpaperWallWidth.trim();
    }
    if (input.wallpaperCeilingHeight.trim()) {
      data.wallpaper_ceiling_height = input.wallpaperCeilingHeight.trim();
    }
  }

  if (input.postalCode) data.postal_code = input.postalCode;
  if (input.address) data.address = input.address;
  if (input.specificDeadlineDate) data.specific_deadline_date = input.specificDeadlineDate;
  if (input.workScheduleNotes) data.work_schedule_notes = input.workScheduleNotes;
  if (input.budgetSense) data.budget_sense = input.budgetSense;
  if (input.noticedSince) data.noticed_since = input.noticedSince;
  if (input.phone) data.phone = input.phone;
  if (input.email) data.email = input.email;
  return data;
}

/** チェックボックスの「自由入力」「その他」を、ユーザーが入力した詳細テキストに置き換える */
export function formatTargetAreasForSubmission(areas: string[], detail: string): string {
  const trimmed = detail.trim();
  return areas
    .map((area) => (needsAreaDetail([area]) && trimmed ? trimmed : area))
    .join('、');
}

/** 保存済み回答の表示用（旧データで「自由入力」のまま残っている場合の補正） */
export function formatTargetAreasStringForDisplay(areasStr: string, detail: string): string {
  const trimmed = detail.trim();
  if (!areasStr || !trimmed) return areasStr;
  return areasStr
    .split('、')
    .map((part) => (needsAreaDetail([part.trim()]) ? trimmed : part))
    .join('、');
}

function normalizeContactMethods(methods: string | readonly string[]): readonly string[] {
  if (Array.isArray(methods)) return methods;
  if (!methods) return [];
  return String(methods)
    .split('、')
    .map((m) => m.trim())
    .filter(Boolean);
}

export function needsPhone(methods: string | readonly string[]): boolean {
  return normalizeContactMethods(methods).some((m) => m === '電話' || m === 'ショートメール');
}

export function needsEmail(methods: string | readonly string[]): boolean {
  return normalizeContactMethods(methods).some((m) => m === 'メール');
}

export async function lookupJapaneseAddress(postalCode: string): Promise<string | null> {
  const digits = postalCode.replace(/\D/g, '');
  if (digits.length !== 7) return null;
  try {
    const res = await fetch(`https://zipcloud.ibsnet.co.jp/api/search?zipcode=${digits}`);
    const json = (await res.json()) as {
      results?: Array<{ address1: string; address2: string; address3: string }>;
    };
    const row = json.results?.[0];
    if (!row) return null;
    return `${row.address1}${row.address2}${row.address3}`;
  } catch {
    return null;
  }
}
