import { describe, expect, test } from 'vitest';
import {
  ALL_AREAS,
  WALLPAPER_AREA_OPTION,
  WALLPAPER_AVAILABLE_NO,
  WALLPAPER_AVAILABLE_YES,
  WALLPAPER_FINISH_OPTIONS,
  WALLPAPER_MODEL_KNOWN_NO,
  WALLPAPER_MODEL_KNOWN_YES,
  WALLPAPER_PARTIAL_REPAIR_OPTION,
  WALLPAPER_SOURCE_CANDIDATES,
  buildTacteqSubmissionData,
  getTacteqSteps,
  hasNonWallpaperAreas,
  isPartialWallpaperRepair,
  isWallpaperSubmissionData,
  isWallpaperTarget,
  needsWallpaperSourceCheck,
  validateWallpaperAnswers,
  type TacteqSubmissionInput,
  type WallpaperAnswers,
} from './tacteq-inquiry-fields.js';

function emptyWallpaperAnswers(overrides: Partial<WallpaperAnswers> = {}): WallpaperAnswers {
  return {
    wallpaperFinishPreference: '',
    wallpaperModelKnown: '',
    wallpaperModelNumber: '',
    wallpaperSpareAvailable: '',
    wallpaperSourceSlidingDoor: '',
    wallpaperSourceClosetCeiling: '',
    wallpaperSourceToiletWall: '',
    wallpaperDamageSize: '',
    wallpaperWallWidth: '',
    wallpaperCeilingHeight: '',
    ...overrides,
  };
}

function baseSubmissionInput(overrides: Partial<TacteqSubmissionInput> = {}): TacteqSubmissionInput {
  return {
    consultationType: '傷の修繕',
    targetAreas: ['床'],
    targetAreaDetail: '',
    ...emptyWallpaperAnswers(),
    customerType: '個人様',
    housingType: '持家（戸建て）',
    damageCause: 'お客様ご自身で傷をつけてしまったケース',
    underConstruction: 'いいえ',
    customerName: '山田 太郎',
    furigana: 'ヤマダ タロウ',
    postalCode: '',
    address: '',
    city: '岡崎市',
    primaryPurpose: '傷を直したい',
    deadlinePreference: '1ヶ月以内',
    specificDeadlineDate: '',
    workScheduleNotes: '',
    requestPreference: '費用重視',
    budgetSense: '',
    firstTimeRepair: 'はい',
    noticedSince: '',
    contactMethods: ['LINE'],
    phone: '',
    email: '',
    fireInsurance: '使用しない',
    ...overrides,
  };
}

describe('tacteq wallpaper branch helpers', () => {
  test('ALL_AREAS にクロス・壁紙が含まれ、選択または自由入力で判定できる', () => {
    expect(ALL_AREAS).toContain(WALLPAPER_AREA_OPTION);
    expect(WALLPAPER_SOURCE_CANDIDATES).toHaveLength(3);
    expect(isWallpaperTarget([WALLPAPER_AREA_OPTION])).toBe(true);
    expect(isWallpaperTarget(['床', WALLPAPER_AREA_OPTION])).toBe(true);
    expect(isWallpaperTarget(['自由入力'], 'リビングの壁紙の穴')).toBe(true);
    expect(isWallpaperTarget(['自由入力'], '廊下クロスの剥がれ')).toBe(true);
    expect(isWallpaperTarget(['床', 'アルミサッシ'], '')).toBe(false);
  });

  test('クロス・壁紙の選択有無でステップ構成（6ステップ / 7ステップ）が切り替わる', () => {
    expect(getTacteqSteps(false)).toEqual([
      'consultation',
      'areas',
      'property',
      'basic',
      'schedule',
      'contact',
    ]);
    expect(getTacteqSteps(true)).toEqual([
      'consultation',
      'areas',
      'wallpaper',
      'property',
      'basic',
      'schedule',
      'contact',
    ]);
  });

  test('部分補修のみ 02（同じ壁紙の有無）を表示し、予備がない場合のみ 03（採取場所）を表示する', () => {
    expect(isPartialWallpaperRepair(WALLPAPER_PARTIAL_REPAIR_OPTION)).toBe(true);
    expect(isPartialWallpaperRepair(WALLPAPER_FINISH_OPTIONS[1])).toBe(false);
    expect(isPartialWallpaperRepair(WALLPAPER_FINISH_OPTIONS[2])).toBe(false);

    expect(needsWallpaperSourceCheck(WALLPAPER_PARTIAL_REPAIR_OPTION, WALLPAPER_AVAILABLE_NO)).toBe(true);
    expect(needsWallpaperSourceCheck(WALLPAPER_PARTIAL_REPAIR_OPTION, WALLPAPER_AVAILABLE_YES)).toBe(false);
    expect(needsWallpaperSourceCheck(WALLPAPER_FINISH_OPTIONS[1], WALLPAPER_AVAILABLE_NO)).toBe(false);
  });

  test('validateWallpaperAnswers: 分岐ごとの必須・任意バリデーション', () => {
    expect(validateWallpaperAnswers(emptyWallpaperAnswers())).toBeTruthy();

    // 壁1面 / 部屋全体は 02・03 なし & サイズ3項目任意で通過
    expect(
      validateWallpaperAnswers(
        emptyWallpaperAnswers({ wallpaperFinishPreference: WALLPAPER_FINISH_OPTIONS[1] }),
      ),
    ).toBeNull();
    expect(
      validateWallpaperAnswers(
        emptyWallpaperAnswers({ wallpaperFinishPreference: WALLPAPER_FINISH_OPTIONS[2] }),
      ),
    ).toBeNull();

    // 部分補修は 02 の A/B が必須
    expect(
      validateWallpaperAnswers(
        emptyWallpaperAnswers({ wallpaperFinishPreference: WALLPAPER_PARTIAL_REPAIR_OPTION }),
      ),
    ).toBeTruthy();

    // 部分補修 + 予備あり → 03 不要、品番入力・サイズ3項目も任意で通過
    expect(
      validateWallpaperAnswers(
        emptyWallpaperAnswers({
          wallpaperFinishPreference: WALLPAPER_PARTIAL_REPAIR_OPTION,
          wallpaperModelKnown: WALLPAPER_MODEL_KNOWN_YES,
          wallpaperSpareAvailable: WALLPAPER_AVAILABLE_YES,
        }),
      ),
    ).toBeNull();

    // 部分補修 + 予備なし → 03 の採取候補1〜3が必須
    expect(
      validateWallpaperAnswers(
        emptyWallpaperAnswers({
          wallpaperFinishPreference: WALLPAPER_PARTIAL_REPAIR_OPTION,
          wallpaperModelKnown: WALLPAPER_MODEL_KNOWN_NO,
          wallpaperSpareAvailable: WALLPAPER_AVAILABLE_NO,
          wallpaperSourceSlidingDoor: WALLPAPER_AVAILABLE_YES,
        }),
      ),
    ).toBeTruthy();

    expect(
      validateWallpaperAnswers(
        emptyWallpaperAnswers({
          wallpaperFinishPreference: WALLPAPER_PARTIAL_REPAIR_OPTION,
          wallpaperModelKnown: WALLPAPER_MODEL_KNOWN_NO,
          wallpaperSpareAvailable: WALLPAPER_AVAILABLE_NO,
          wallpaperSourceSlidingDoor: WALLPAPER_AVAILABLE_YES,
          wallpaperSourceClosetCeiling: WALLPAPER_AVAILABLE_NO,
          wallpaperSourceToiletWall: WALLPAPER_AVAILABLE_NO,
        }),
      ),
    ).toBeNull();
  });

  test('buildTacteqSubmissionData: 部分補修（予備なし）＋追加3項目を正しく組み立てる', () => {
    const data = buildTacteqSubmissionData(
      baseSubmissionInput({
        targetAreas: [WALLPAPER_AREA_OPTION],
        wallpaperFinishPreference: WALLPAPER_PARTIAL_REPAIR_OPTION,
        wallpaperModelKnown: WALLPAPER_MODEL_KNOWN_YES,
        wallpaperModelNumber: 'サンゲツ SP9701',
        wallpaperSpareAvailable: WALLPAPER_AVAILABLE_NO,
        wallpaperSourceSlidingDoor: WALLPAPER_AVAILABLE_YES,
        wallpaperSourceClosetCeiling: WALLPAPER_AVAILABLE_NO,
        wallpaperSourceToiletWall: WALLPAPER_AVAILABLE_YES,
        wallpaperDamageSize: '約5cm × 5cm',
        wallpaperWallWidth: '約2.5m',
        wallpaperCeilingHeight: '約2.4m',
      }),
    );

    expect(data.target_areas).toBe('クロス・壁紙');
    expect(data.wallpaper_finish_preference).toBe(WALLPAPER_PARTIAL_REPAIR_OPTION);
    expect(data.wallpaper_model_known).toBe(WALLPAPER_MODEL_KNOWN_YES);
    expect(data.wallpaper_model_number).toBe('サンゲツ SP9701');
    expect(data.wallpaper_spare_available).toBe(WALLPAPER_AVAILABLE_NO);
    expect(data.wallpaper_source_sliding_door).toBe(WALLPAPER_AVAILABLE_YES);
    expect(data.wallpaper_source_closet_ceiling).toBe(WALLPAPER_AVAILABLE_NO);
    expect(data.wallpaper_source_toilet_wall).toBe(WALLPAPER_AVAILABLE_YES);
    expect(data.wallpaper_damage_size).toBe('約5cm × 5cm');
    expect(data.wallpaper_wall_width).toBe('約2.5m');
    expect(data.wallpaper_ceiling_height).toBe('約2.4m');
    expect(isWallpaperSubmissionData(data)).toBe(true);
    expect(hasNonWallpaperAreas(data)).toBe(false);
  });

  test('buildTacteqSubmissionData: 壁1面貼り替え選択時は 02・03 を除外しサイズ3項目のみ保持する', () => {
    const data = buildTacteqSubmissionData(
      baseSubmissionInput({
        targetAreas: [WALLPAPER_AREA_OPTION],
        wallpaperFinishPreference: WALLPAPER_FINISH_OPTIONS[1],
        // 画面操作で過去に入力されていた値が残っていても送らない
        wallpaperModelKnown: WALLPAPER_MODEL_KNOWN_YES,
        wallpaperModelNumber: '旧入力',
        wallpaperSpareAvailable: WALLPAPER_AVAILABLE_NO,
        wallpaperSourceSlidingDoor: WALLPAPER_AVAILABLE_YES,
        wallpaperDamageSize: '約10cm × 8cm',
        wallpaperWallWidth: '約3.6m',
        wallpaperCeilingHeight: '約2.4m',
      }),
    );

    expect(data.wallpaper_finish_preference).toBe(WALLPAPER_FINISH_OPTIONS[1]);
    expect(data.wallpaper_model_known).toBeUndefined();
    expect(data.wallpaper_model_number).toBeUndefined();
    expect(data.wallpaper_spare_available).toBeUndefined();
    expect(data.wallpaper_source_sliding_door).toBeUndefined();
    expect(data.wallpaper_damage_size).toBe('約10cm × 8cm');
    expect(data.wallpaper_wall_width).toBe('約3.6m');
    expect(data.wallpaper_ceiling_height).toBe('約2.4m');
  });

  test('buildTacteqSubmissionData: クロス・壁紙以外の選択時は壁紙項目を一切含めない', () => {
    const data = buildTacteqSubmissionData(
      baseSubmissionInput({
        targetAreas: ['床', 'アルミサッシ'],
        wallpaperFinishPreference: WALLPAPER_PARTIAL_REPAIR_OPTION,
        wallpaperDamageSize: '約5cm',
      }),
    );

    expect(data.wallpaper_finish_preference).toBeUndefined();
    expect(data.wallpaper_damage_size).toBeUndefined();
    expect(isWallpaperSubmissionData(data)).toBe(false);
    expect(hasNonWallpaperAreas(data)).toBe(true);
  });

  test('buildTacteqSubmissionData: 自由入力に壁紙を含む場合は壁紙分岐として送信する', () => {
    const data = buildTacteqSubmissionData(
      baseSubmissionInput({
        targetAreas: ['自由入力'],
        targetAreaDetail: '寝室の壁紙の破れ',
        wallpaperFinishPreference: WALLPAPER_FINISH_OPTIONS[2],
        wallpaperWallWidth: '約3m',
      }),
    );

    expect(data.target_areas).toBe('寝室の壁紙の破れ');
    expect(data.wallpaper_finish_preference).toBe(WALLPAPER_FINISH_OPTIONS[2]);
    expect(data.wallpaper_wall_width).toBe('約3m');
    expect(isWallpaperSubmissionData(data)).toBe(true);
  });
});
