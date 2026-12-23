/**
 * TacTeQ お問い合わせ — 6〜7ステップ LIFF wizard（クロス・壁紙選択時は専用ステップを追加）
 * ?page=tacteq-inquiry&id={FORM_ID}
 */

import {
  CONSULTATION_TYPES,
  CUSTOMER_TYPES,
  HOUSING_TYPES,
  DAMAGE_CAUSES,
  UNDER_CONSTRUCTION_OPTIONS,
  DEADLINE_OPTIONS,
  REQUEST_PREFERENCES,
  CONTACT_METHODS,
  FIRE_INSURANCE_OPTIONS,
  FIRST_TIME_OPTIONS,
  WALLPAPER_FINISH_OPTIONS,
  WALLPAPER_MODEL_KNOWN_OPTIONS,
  WALLPAPER_MODEL_KNOWN_YES,
  WALLPAPER_YES_NO_AVAILABLE_OPTIONS,
  WALLPAPER_SOURCE_CANDIDATES,
  areasForConsultation,
  needsAreaDetail,
  isWallpaperTarget,
  isPartialWallpaperRepair,
  needsWallpaperSourceCheck,
  getTacteqSteps,
  validateWallpaperAnswers,
  buildTacteqSubmissionData,
  needsPhone,
  needsEmail,
  lookupJapaneseAddress,
  type TacteqStepId,
} from './tacteq-inquiry-fields.js';

declare const liff: {
  init(config: { liffId: string }): Promise<void>;
  isLoggedIn(): boolean;
  login(opts?: { redirectUri?: string }): void;
  getProfile(): Promise<{ userId: string; displayName: string }>;
  getIDToken(): string | null;
  isInClient(): boolean;
  closeWindow(): void;
};

interface WizardState {
  step: TacteqStepId;
  consultationType: string;
  targetAreas: string[];
  targetAreaDetail: string;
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
  privacyConsent: boolean;
  lineUserId: string;
  displayName: string;
  formId: string;
}

const state: WizardState = {
  step: 'consultation',
  consultationType: '',
  targetAreas: [],
  targetAreaDetail: '',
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
  customerType: '',
  housingType: '',
  damageCause: '',
  underConstruction: '',
  customerName: '',
  furigana: '',
  postalCode: '',
  address: '',
  city: '',
  primaryPurpose: '',
  deadlinePreference: '',
  specificDeadlineDate: '',
  workScheduleNotes: '',
  requestPreference: '',
  budgetSense: '',
  firstTimeRepair: '',
  noticedSince: '',
  contactMethods: [],
  phone: '',
  email: '',
  fireInsurance: '',
  privacyConsent: false,
  lineUserId: '',
  displayName: '',
  formId: '',
};

function getApp(): HTMLElement {
  return document.getElementById('app')!;
}

function escapeHtml(str: string): string {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function injectStyles(): void {
  if (document.getElementById('tacteq-inquiry-styles')) return;
  const style = document.createElement('style');
  style.id = 'tacteq-inquiry-styles';
  style.textContent = `
    .tq-page { max-width: 480px; margin: 0 auto; padding: 16px 16px 32px; font-family: -apple-system, BlinkMacSystemFont, 'Hiragino Sans', sans-serif; }
    .tq-header { text-align: center; margin-bottom: 16px; }
    .tq-header h1 { font-size: 20px; color: #222; margin: 0 0 8px; }
    .tq-steps { display: flex; gap: 6px; justify-content: center; margin-bottom: 12px; flex-wrap: wrap; }
    .tq-step-dot { width: 8px; height: 8px; border-radius: 50%; background: #ddd; }
    .tq-step-dot.active { background: #06C755; }
    .tq-card { background: #fff; border-radius: 12px; padding: 20px; box-shadow: 0 1px 3px rgba(0,0,0,0.08); }
    .tq-label { display: block; font-size: 14px; font-weight: 600; color: #333; margin-bottom: 10px; }
    .tq-hint { font-size: 12px; color: #666; margin: -6px 0 10px; line-height: 1.5; }
    .tq-required { color: #e53e3e; }
    .tq-optional { font-size: 11px; font-weight: 500; color: #666; background: #f2f4f7; padding: 2px 6px; border-radius: 4px; margin-left: 6px; }
    .tq-options { display: flex; flex-direction: column; gap: 10px; }
    .tq-options-inline { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .tq-option {
      display: flex; align-items: flex-start; gap: 10px; padding: 12px 14px;
      border: 1.5px solid #e0e0e0; border-radius: 10px; background: #fafafa;
      font-size: 14px; cursor: pointer; line-height: 1.4;
    }
    .tq-option.selected { border-color: #06C755; background: #e8faf0; }
    .tq-option input { accent-color: #06C755; width: 18px; height: 18px; margin-top: 2px; flex-shrink: 0; }
    .tq-input, .tq-textarea {
      width: 100%; padding: 12px; border: 1.5px solid #e0e0e0; border-radius: 8px;
      font-size: 16px; box-sizing: border-box; background: #fafafa;
    }
    .tq-input:focus, .tq-textarea:focus { outline: none; border-color: #06C755; background: #fff; }
    .tq-input[readonly] { background: #f0f0f0; color: #555; }
    .tq-textarea { min-height: 72px; resize: vertical; }
    .tq-field { margin-bottom: 18px; }
    .tq-section { padding-top: 16px; margin-top: 16px; border-top: 1px solid #eef0f2; }
    .tq-section:first-child { padding-top: 0; margin-top: 0; border-top: none; }
    .tq-section-head { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
    .tq-badge {
      display: inline-flex; align-items: center; justify-content: center;
      min-width: 26px; height: 22px; padding: 0 6px; border-radius: 6px;
      background: #0F766E; color: #fff; font-size: 12px; font-weight: 700; flex-shrink: 0;
    }
    .tq-section-title { font-size: 15px; font-weight: 700; color: #1f2937; margin: 0; line-height: 1.35; }
    .tq-note-amber {
      background: #FFF7E0; border: 1px solid #F3D999; border-radius: 8px;
      padding: 10px 12px; font-size: 12px; color: #6B4E00; line-height: 1.6; margin-top: 10px;
    }
    .tq-note-teal {
      background: #E9F7F5; border: 1px solid #BFE5DF; border-radius: 8px;
      padding: 10px 12px; font-size: 12px; color: #0F524C; line-height: 1.6; margin-top: 10px;
    }
    .tq-note-gray {
      background: #F5F7F9; border: 1px solid #E2E8F0; border-radius: 8px;
      padding: 10px 12px; font-size: 12px; color: #475569; line-height: 1.6; margin-top: 10px;
    }
    .tq-photo-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 10px 0 14px; }
    .tq-photo-item { margin: 0; text-align: center; }
    .tq-photo-item img {
      width: 100%; height: auto; display: block; border-radius: 8px;
      border: 1px solid #e2e8f0; background: #f8fafc;
    }
    .tq-photo-item figcaption { font-size: 11px; color: #475569; margin-top: 4px; line-height: 1.3; }
    .tq-source-card {
      border: 1px solid #e5e7eb; border-radius: 10px; padding: 12px; margin-bottom: 10px; background: #fcfdfd;
    }
    .tq-source-card-title { font-size: 13px; font-weight: 700; color: #1f2937; margin: 0 0 2px; }
    .tq-source-card-desc { font-size: 12px; color: #64748b; margin: 0 0 8px; }
    .tq-row { display: flex; gap: 10px; }
    .tq-row .tq-field { flex: 1; }
    .tq-actions { display: flex; gap: 10px; margin-top: 20px; }
    .tq-btn {
      flex: 1; padding: 14px; border: none; border-radius: 10px; font-size: 16px;
      font-weight: 700; cursor: pointer;
    }
    .tq-btn-primary { background: #FF8C00; color: #fff; }
    .tq-btn-secondary { background: #f0f0f0; color: #333; }
    .tq-btn:disabled { opacity: 0.5; cursor: not-allowed; }
    .tq-error { color: #e53e3e; font-size: 13px; margin-top: 8px; }
    .tq-privacy { font-size: 12px; color: #666; line-height: 1.6; margin-bottom: 10px; }
    .tq-success { text-align: center; padding: 32px 16px; }
    .tq-success h2 { color: #06C755; margin-bottom: 12px; }
    .tq-success p { color: #555; line-height: 1.6; font-size: 15px; }
  `;
  document.head.appendChild(style);
}

function hasWallpaperSelected(): boolean {
  return isWallpaperTarget(state.targetAreas, state.targetAreaDetail);
}

function stepDots(): string {
  const steps = getTacteqSteps(hasWallpaperSelected());
  return steps
    .map((stepId) => `<span class="tq-step-dot${state.step === stepId ? ' active' : ''}"></span>`)
    .join('');
}

function renderRadioOptions(
  name: string,
  options: readonly string[] | string[],
  selected: string,
): string {
  return options
    .map(
      (opt) => `
      <label class="tq-option${selected === opt ? ' selected' : ''}">
        <input type="radio" name="${escapeHtml(name)}" value="${escapeHtml(opt)}"${selected === opt ? ' checked' : ''} />
        <span>${escapeHtml(opt)}</span>
      </label>`,
    )
    .join('');
}

function renderCheckboxOptions(name: string, options: string[], selected: string[]): string {
  return options
    .map(
      (opt) => `
      <label class="tq-option${selected.includes(opt) ? ' selected' : ''}">
        <input type="checkbox" name="${escapeHtml(name)}" value="${escapeHtml(opt)}"${selected.includes(opt) ? ' checked' : ''} />
        <span>${escapeHtml(opt)}</span>
      </label>`,
    )
    .join('');
}

function syncOptionHighlights(): void {
  document.querySelectorAll<HTMLInputElement>('.tq-option input').forEach((input) => {
    input.addEventListener('change', () => {
      if (input.type === 'radio') {
        document.querySelectorAll<HTMLInputElement>(`input[name="${CSS.escape(input.name)}"]`).forEach((peer) => {
          peer.closest('.tq-option')?.classList.toggle('selected', peer.checked);
        });
      } else {
        input.closest('.tq-option')?.classList.toggle('selected', input.checked);
      }
    });
  });
}

function showError(message: string): void {
  const err = document.getElementById('step-error');
  if (err) {
    err.textContent = message;
    err.hidden = false;
  }
}

function clearError(): void {
  const err = document.getElementById('step-error');
  if (err) err.hidden = true;
}

function bindBack(targetStep: TacteqStepId): void {
  document.getElementById('back-btn')?.addEventListener('click', () => {
    state.step = targetStep;
    render();
    window.scrollTo?.(0, 0);
  });
}

function bindNext(validate: () => boolean, nextStep: TacteqStepId | (() => TacteqStepId)): void {
  document.getElementById('next-btn')?.addEventListener('click', () => {
    if (!validate()) return;
    state.step = typeof nextStep === 'function' ? nextStep() : nextStep;
    render();
    window.scrollTo?.(0, 0);
  });
}

function renderShell(title: string, subtitle: string, body: string, actions: string): string {
  return `
    <div class="tq-page">
      <div class="tq-header">
        <h1>${escapeHtml(title)}</h1>
        ${subtitle ? `<p style="font-size:13px;color:#888;margin:0 0 8px;">${escapeHtml(subtitle)}</p>` : ''}
        <div class="tq-steps">${stepDots()}</div>
      </div>
      <div class="tq-card">
        ${body}
        <p class="tq-error" id="step-error" hidden></p>
        <div class="tq-actions">${actions}</div>
      </div>
    </div>`;
}

function renderWallpaperStep(): void {
  const app = getApp();
  const isPartial = isPartialWallpaperRepair(state.wallpaperFinishPreference);
  const showModelInput = isPartial && state.wallpaperModelKnown === WALLPAPER_MODEL_KNOWN_YES;
  const showSourceSection = needsWallpaperSourceCheck(
    state.wallpaperFinishPreference,
    state.wallpaperSpareAvailable,
  );

  const sourceValues: Record<string, string> = {
    wallpaper_source_sliding_door: state.wallpaperSourceSlidingDoor,
    wallpaper_source_closet_ceiling: state.wallpaperSourceClosetCeiling,
    wallpaper_source_toilet_wall: state.wallpaperSourceToiletWall,
  };

  const photoGridHtml = WALLPAPER_SOURCE_CANDIDATES.map(
    (c) => `
      <figure class="tq-photo-item">
        <img src="${escapeHtml(c.imagePath)}" alt="${escapeHtml(`${c.number} ${c.title}`)}" loading="lazy" />
        <figcaption>${escapeHtml(`${c.number}. ${c.shortTitle}`)}</figcaption>
      </figure>`,
  ).join('');

  const sourceCardsHtml = WALLPAPER_SOURCE_CANDIDATES.map(
    (c) => `
      <div class="tq-source-card">
        <p class="tq-source-card-title">${escapeHtml(`${c.number} ${c.title}`)} <span class="tq-required">*</span></p>
        <p class="tq-source-card-desc">${escapeHtml(c.description)}</p>
        <div class="tq-options-inline">
          ${renderRadioOptions(c.key, WALLPAPER_YES_NO_AVAILABLE_OPTIONS, sourceValues[c.key] ?? '')}
        </div>
      </div>`,
  ).join('');

  app.innerHTML = renderShell(
    'クロス・壁紙の詳細確認',
    '補修方法をご提案するため、以下の項目をご確認ください',
    `<div class="tq-section">
       <div class="tq-section-head">
         <span class="tq-badge">01</span>
         <h2 class="tq-section-title">ご希望の仕上がり・ご予算 <span class="tq-required">*</span></h2>
       </div>
       <p class="tq-hint" style="margin-top:0;">ご希望に近いものをお選びください</p>
       <div class="tq-options">
         ${renderRadioOptions('wallpaper_finish_preference', WALLPAPER_FINISH_OPTIONS, state.wallpaperFinishPreference)}
       </div>
     </div>

     <div class="tq-section" id="wallpaper-section-02" style="${isPartial ? '' : 'display:none'}">
       <div class="tq-section-head">
         <span class="tq-badge">02</span>
         <h2 class="tq-section-title">同じ壁紙（クロス）はありますか？</h2>
       </div>
       <p class="tq-hint" style="margin-top:0;">部分補修をご検討の場合にお伺いしています</p>

       <div class="tq-field">
         <p class="tq-label">A. 今の壁紙のメーカー・品番は分かりますか？ <span class="tq-required">*</span></p>
         <p class="tq-hint">施工時の資料や、余った壁紙のラベルをご確認ください。</p>
         <div class="tq-options-inline">
           ${renderRadioOptions('wallpaper_model_known', WALLPAPER_MODEL_KNOWN_OPTIONS, state.wallpaperModelKnown)}
         </div>
       </div>

       <div class="tq-field" id="wallpaper-model-number-field" style="${showModelInput ? '' : 'display:none'}">
         <label class="tq-label" for="wallpaper-model-number">メーカー・品番<span class="tq-optional">任意</span></label>
         <p class="tq-hint">分かる範囲でご入力ください（ラベル写真の送付でも構いません）</p>
         <input class="tq-input" id="wallpaper-model-number" type="text" value="${escapeHtml(state.wallpaperModelNumber)}" placeholder="例：サンゲツ SP9701、リリカラ LB9201" />
       </div>

       <div class="tq-field" style="margin-bottom:0;">
         <p class="tq-label">B. 施工時に余った同じ壁紙（キープクロス）はありますか？ <span class="tq-required">*</span></p>
         <p class="tq-hint">品番が分からない場合も、予備の壁紙を探してください。</p>
         <div class="tq-options-inline">
           ${renderRadioOptions('wallpaper_spare_available', WALLPAPER_YES_NO_AVAILABLE_OPTIONS, state.wallpaperSpareAvailable)}
         </div>
       </div>

       <div class="tq-note-amber">
         <strong>同じ品番でも、製造ロットや経年変化によって色・質感の差が出る場合があります。</strong><br />
         施工時の余りがあれば、品番と一緒に写真をお送りください。
       </div>
     </div>

     <div class="tq-section" id="wallpaper-section-03" style="${showSourceSection ? '' : 'display:none'}">
       <div class="tq-section-head">
         <span class="tq-badge">03</span>
         <h2 class="tq-section-title">同じ壁紙を採取できる場所はありますか？</h2>
       </div>
       <p class="tq-hint" style="margin-top:0;">
         予備がない場合は、目立たない場所から既存のクロスを採取して傷の補修に使い、採取した場所は似た柄のクロスで貼り直す方法があります。
       </p>
       <div class="tq-photo-grid">${photoGridHtml}</div>
       ${sourceCardsHtml}
       <div class="tq-note-teal">
         <strong>条件：</strong>傷の大きさの約2倍を確保でき、似たクロスを貼り直しても目立ちにくい場所。
       </div>
     </div>

     <div class="tq-section">
       <div class="tq-section-head">
         <span class="tq-badge">目安</span>
         <h2 class="tq-section-title">傷・壁のサイズについて</h2>
       </div>
       <p class="tq-hint" style="margin-top:0;">すべての補修方法でお見積りの参考になります（分かる範囲・目安で構いません）</p>

       <div class="tq-field">
         <label class="tq-label" for="wallpaper-damage-size">傷の大きさ<span class="tq-optional">任意</span></label>
         <input class="tq-input" id="wallpaper-damage-size" type="text" value="${escapeHtml(state.wallpaperDamageSize)}" placeholder="例：約5cm × 5cm、直径3cmほどの穴" />
       </div>
       <div class="tq-field">
         <label class="tq-label" for="wallpaper-wall-width">大体の壁の幅<span class="tq-optional">任意</span></label>
         <input class="tq-input" id="wallpaper-wall-width" type="text" value="${escapeHtml(state.wallpaperWallWidth)}" placeholder="例：約2.5m（または250cm）" />
       </div>
       <div class="tq-field" style="margin-bottom:0;">
         <label class="tq-label" for="wallpaper-ceiling-height">天井までの高さ<span class="tq-optional">任意</span></label>
         <input class="tq-input" id="wallpaper-ceiling-height" type="text" value="${escapeHtml(state.wallpaperCeilingHeight)}" placeholder="例：約2.4m（または240cm）" />
       </div>
     </div>

     <div class="tq-section">
       <div class="tq-section-head">
         <span class="tq-badge">04</span>
         <h2 class="tq-section-title">ご回答と写真をお送りください</h2>
       </div>
       <p class="tq-hint" style="margin-top:0;">すべての補修方法で必要です（フォーム送信後にLINEトークへお送りください）</p>
       <div class="tq-note-teal" style="margin-top:0;">
         <strong>【必須】対象の壁全体（床から天井まで・左右の壁の端まで）が写った写真</strong><br />
         加えて、穴・キズのアップ、品番ラベル、予備の壁紙や候補場所の写真（ある場合）。
       </div>
       <div class="tq-note-gray">
         ※ 部分補修は色差や継ぎ目が残る場合があります。現地の状態を確認して判断します。<br />
         ※ 壁紙を切ったり剥がしたりする必要はありません。
       </div>
     </div>`,
    `<button type="button" class="tq-btn tq-btn-secondary" id="back-btn">戻る</button>
     <button type="button" class="tq-btn tq-btn-primary" id="next-btn">次へ</button>`,
  );

  syncOptionHighlights();

  const updateWallpaperVisibility = () => {
    const partial = isPartialWallpaperRepair(state.wallpaperFinishPreference);
    const sec02 = document.getElementById('wallpaper-section-02');
    const sec03 = document.getElementById('wallpaper-section-03');
    const modelField = document.getElementById('wallpaper-model-number-field');
    if (sec02) sec02.style.display = partial ? '' : 'none';
    if (modelField) {
      modelField.style.display =
        partial && state.wallpaperModelKnown === WALLPAPER_MODEL_KNOWN_YES ? '' : 'none';
    }
    if (sec03) {
      sec03.style.display = needsWallpaperSourceCheck(
        state.wallpaperFinishPreference,
        state.wallpaperSpareAvailable,
      )
        ? ''
        : 'none';
    }
  };

  document.querySelectorAll<HTMLInputElement>('input[name="wallpaper_finish_preference"]').forEach((el) => {
    el.addEventListener('change', () => {
      state.wallpaperFinishPreference = el.value;
      updateWallpaperVisibility();
    });
  });

  document.querySelectorAll<HTMLInputElement>('input[name="wallpaper_model_known"]').forEach((el) => {
    el.addEventListener('change', () => {
      state.wallpaperModelKnown = el.value;
      updateWallpaperVisibility();
    });
  });

  document.querySelectorAll<HTMLInputElement>('input[name="wallpaper_spare_available"]').forEach((el) => {
    el.addEventListener('change', () => {
      state.wallpaperSpareAvailable = el.value;
      updateWallpaperVisibility();
    });
  });

  for (const candidate of WALLPAPER_SOURCE_CANDIDATES) {
    document.querySelectorAll<HTMLInputElement>(`input[name="${candidate.key}"]`).forEach((el) => {
      el.addEventListener('change', () => {
        if (candidate.key === 'wallpaper_source_sliding_door') {
          state.wallpaperSourceSlidingDoor = el.value;
        } else if (candidate.key === 'wallpaper_source_closet_ceiling') {
          state.wallpaperSourceClosetCeiling = el.value;
        } else if (candidate.key === 'wallpaper_source_toilet_wall') {
          state.wallpaperSourceToiletWall = el.value;
        }
      });
    });
  }

  const saveTextInputs = () => {
    state.wallpaperModelNumber =
      (document.getElementById('wallpaper-model-number') as HTMLInputElement | null)?.value.trim() ?? '';
    state.wallpaperDamageSize =
      (document.getElementById('wallpaper-damage-size') as HTMLInputElement | null)?.value.trim() ?? '';
    state.wallpaperWallWidth =
      (document.getElementById('wallpaper-wall-width') as HTMLInputElement | null)?.value.trim() ?? '';
    state.wallpaperCeilingHeight =
      (document.getElementById('wallpaper-ceiling-height') as HTMLInputElement | null)?.value.trim() ?? '';
  };

  document.getElementById('back-btn')?.addEventListener('click', () => {
    saveTextInputs();
    state.step = 'areas';
    render();
    window.scrollTo?.(0, 0);
  });

  bindNext(() => {
    saveTextInputs();
    const finish = document.querySelector<HTMLInputElement>('input[name="wallpaper_finish_preference"]:checked');
    const modelKnown = document.querySelector<HTMLInputElement>('input[name="wallpaper_model_known"]:checked');
    const spare = document.querySelector<HTMLInputElement>('input[name="wallpaper_spare_available"]:checked');
    const slidingDoor = document.querySelector<HTMLInputElement>(
      'input[name="wallpaper_source_sliding_door"]:checked',
    );
    const closetCeiling = document.querySelector<HTMLInputElement>(
      'input[name="wallpaper_source_closet_ceiling"]:checked',
    );
    const toiletWall = document.querySelector<HTMLInputElement>(
      'input[name="wallpaper_source_toilet_wall"]:checked',
    );

    state.wallpaperFinishPreference = finish?.value ?? '';
    state.wallpaperModelKnown = modelKnown?.value ?? '';
    state.wallpaperSpareAvailable = spare?.value ?? '';
    state.wallpaperSourceSlidingDoor = slidingDoor?.value ?? '';
    state.wallpaperSourceClosetCeiling = closetCeiling?.value ?? '';
    state.wallpaperSourceToiletWall = toiletWall?.value ?? '';

    const err = validateWallpaperAnswers(state);
    if (err) {
      showError(err);
      return false;
    }
    clearError();
    return true;
  }, 'property');
}

function render(): void {
  injectStyles();
  const app = getApp();

  if (state.step === 'consultation') {
    app.innerHTML = renderShell(
      'お問い合わせ',
      '',
      `<p class="tq-label">今回のご相談 <span class="tq-required">*</span></p>
       <div class="tq-options">${renderRadioOptions('consultation', CONSULTATION_TYPES, state.consultationType)}</div>`,
      `<button type="button" class="tq-btn tq-btn-primary" id="next-btn">次へ</button>`,
    );
    syncOptionHighlights();
    bindNext(() => {
      const selected = document.querySelector<HTMLInputElement>('input[name="consultation"]:checked');
      if (!selected) {
        showError('ご相談内容を選択してください');
        return false;
      }
      state.consultationType = selected.value;
      const validAreas = areasForConsultation(state.consultationType);
      state.targetAreas = state.targetAreas.filter((a) => validAreas.includes(a));
      clearError();
      return true;
    }, 'areas');
    return;
  }

  if (state.step === 'areas') {
    const areas = areasForConsultation(state.consultationType);
    app.innerHTML = renderShell(
      '対象箇所',
      state.consultationType,
      `<p class="tq-label">対象箇所 <span class="tq-required">*</span></p>
       <p class="tq-hint">複数選択できます</p>
       <div class="tq-options">${renderCheckboxOptions('target_areas', areas, state.targetAreas)}</div>
       <div class="tq-field" id="detail-field" style="margin-top:16px;${needsAreaDetail(state.targetAreas) ? '' : 'display:none'}">
         <label class="tq-label" for="area-detail">詳細（自由入力） <span class="tq-required">*</span></label>
         <input class="tq-input" id="area-detail" type="text" value="${escapeHtml(state.targetAreaDetail)}" placeholder="例：キッチンカウンター脇の床、リビングのクロス" />
       </div>`,
      `<button type="button" class="tq-btn tq-btn-secondary" id="back-btn">戻る</button>
       <button type="button" class="tq-btn tq-btn-primary" id="next-btn">次へ</button>`,
    );
    syncOptionHighlights();
    document.querySelectorAll('input[name="target_areas"]').forEach((el) => {
      el.addEventListener('change', () => {
        state.targetAreas = [...document.querySelectorAll<HTMLInputElement>('input[name="target_areas"]:checked')].map(
          (x) => x.value,
        );
        const detailField = document.getElementById('detail-field');
        if (detailField) detailField.style.display = needsAreaDetail(state.targetAreas) ? '' : 'none';
      });
    });
    bindBack('consultation');
    bindNext(
      () => {
        const checked = [...document.querySelectorAll<HTMLInputElement>('input[name="target_areas"]:checked')];
        if (checked.length === 0) {
          showError('対象箇所を1つ以上選択してください');
          return false;
        }
        state.targetAreas = checked.map((x) => x.value);
        state.targetAreaDetail =
          (document.getElementById('area-detail') as HTMLInputElement | null)?.value.trim() ?? '';
        if (needsAreaDetail(state.targetAreas) && !state.targetAreaDetail) {
          showError('詳細を入力してください');
          return false;
        }
        clearError();
        return true;
      },
      () => (hasWallpaperSelected() ? 'wallpaper' : 'property'),
    );
    return;
  }

  if (state.step === 'wallpaper') {
    renderWallpaperStep();
    return;
  }

  if (state.step === 'property') {
    app.innerHTML = renderShell(
      'お客様・物件',
      '',
      `<div class="tq-field">
         <p class="tq-label">お客様区分 <span class="tq-required">*</span></p>
         <div class="tq-options">${renderRadioOptions('customer_type', CUSTOMER_TYPES, state.customerType)}</div>
       </div>
       <div class="tq-field">
         <p class="tq-label">お住まいの種類 <span class="tq-required">*</span></p>
         <div class="tq-options">${renderRadioOptions('housing_type', HOUSING_TYPES, state.housingType)}</div>
       </div>
       <div class="tq-field">
         <p class="tq-label">原因は？ <span class="tq-required">*</span></p>
         <div class="tq-options">${renderRadioOptions('damage_cause', DAMAGE_CAUSES, state.damageCause)}</div>
       </div>
       <div class="tq-field">
         <p class="tq-label">工事中の物件ですか？ <span class="tq-required">*</span></p>
         <div class="tq-options">${renderRadioOptions('under_construction', UNDER_CONSTRUCTION_OPTIONS, state.underConstruction)}</div>
       </div>`,
      `<button type="button" class="tq-btn tq-btn-secondary" id="back-btn">戻る</button>
       <button type="button" class="tq-btn tq-btn-primary" id="next-btn">次へ</button>`,
    );
    syncOptionHighlights();
    bindBack(hasWallpaperSelected() ? 'wallpaper' : 'areas');
    bindNext(() => {
      const customer = document.querySelector<HTMLInputElement>('input[name="customer_type"]:checked');
      const housing = document.querySelector<HTMLInputElement>('input[name="housing_type"]:checked');
      const damageCause = document.querySelector<HTMLInputElement>('input[name="damage_cause"]:checked');
      const construction = document.querySelector<HTMLInputElement>('input[name="under_construction"]:checked');
      if (!customer || !housing || !damageCause || !construction) {
        showError('必須項目を選択してください');
        return false;
      }
      state.customerType = customer.value;
      state.housingType = housing.value;
      state.damageCause = damageCause.value;
      state.underConstruction = construction.value;
      clearError();
      return true;
    }, 'basic');
    return;
  }

  if (state.step === 'basic') {
    app.innerHTML = renderShell(
      '基本情報',
      '',
      `<div class="tq-field">
         <label class="tq-label" for="customer-name">お名前 <span class="tq-required">*</span></label>
         <input class="tq-input" id="customer-name" type="text" value="${escapeHtml(state.customerName)}" placeholder="例：山田 太郎" />
       </div>
       <div class="tq-field">
         <label class="tq-label" for="furigana">フリガナ <span class="tq-required">*</span></label>
         <input class="tq-input" id="furigana" type="text" value="${escapeHtml(state.furigana)}" placeholder="例：ヤマダ タロウ" />
       </div>
       <div class="tq-field">
         <label class="tq-label" for="postal-code">郵便番号</label>
         <p class="tq-hint">入力すると住所が自動入力されます（任意）</p>
         <input class="tq-input" id="postal-code" type="text" inputmode="numeric" value="${escapeHtml(state.postalCode)}" placeholder="例：4440840" maxlength="8" />
       </div>
       <div class="tq-field">
         <label class="tq-label" for="address">住所（自動入力）</label>
         <input class="tq-input" id="address" type="text" value="${escapeHtml(state.address)}" placeholder="郵便番号から自動入力" />
       </div>
       <div class="tq-field">
         <label class="tq-label" for="city">物件の所在地 <span class="tq-required">*</span></label>
         <input class="tq-input" id="city" type="text" value="${escapeHtml(state.city)}" placeholder="例：岡崎市" />
       </div>`,
      `<button type="button" class="tq-btn tq-btn-secondary" id="back-btn">戻る</button>
       <button type="button" class="tq-btn tq-btn-primary" id="next-btn">次へ</button>`,
    );
    const postalEl = document.getElementById('postal-code') as HTMLInputElement;
    postalEl?.addEventListener('blur', () => void lookupZipAndFill());
    bindBack('property');
    bindNext(() => {
      state.customerName = (document.getElementById('customer-name') as HTMLInputElement).value.trim();
      state.furigana = (document.getElementById('furigana') as HTMLInputElement).value.trim();
      state.postalCode = (document.getElementById('postal-code') as HTMLInputElement).value.trim();
      state.address = (document.getElementById('address') as HTMLInputElement).value.trim();
      state.city = (document.getElementById('city') as HTMLInputElement).value.trim();
      if (!state.customerName || !state.furigana || !state.city) {
        showError('お名前・フリガナ・物件の所在地は必須です');
        return false;
      }
      clearError();
      return true;
    }, 'schedule');
    return;
  }

  if (state.step === 'schedule') {
    app.innerHTML = renderShell(
      'ご希望・スケジュール',
      '',
      `<div class="tq-field">
         <label class="tq-label" for="primary-purpose">この問い合わせの一番の目的は何ですか？ <span class="tq-required">*</span></label>
         <textarea class="tq-textarea" id="primary-purpose" placeholder="例：キッチン床の傷を直したい">${escapeHtml(state.primaryPurpose)}</textarea>
       </div>
       <div class="tq-field">
         <p class="tq-label">ご希望の完了期日 <span class="tq-required">*</span></p>
         <div class="tq-options">${renderRadioOptions('deadline', DEADLINE_OPTIONS, state.deadlinePreference)}</div>
       </div>
       <div class="tq-field">
         <label class="tq-label" for="specific-deadline">具体的な希望日</label>
         <p class="tq-hint">具体的な希望があれば入力してください</p>
         <input class="tq-input" id="specific-deadline" type="text" value="${escapeHtml(state.specificDeadlineDate)}" placeholder="例：6月下旬、平日午前中など" />
       </div>
       <div class="tq-field">
         <label class="tq-label" for="work-schedule">作業希望日／不可日</label>
         <p class="tq-hint">不可の日もあれば入力してください</p>
         <textarea class="tq-textarea" id="work-schedule" placeholder="例：土日は不可、来週の火曜は作業可能">${escapeHtml(state.workScheduleNotes)}</textarea>
       </div>
       <div class="tq-field">
         <p class="tq-label">ご要望 <span class="tq-required">*</span></p>
         <div class="tq-options">${renderRadioOptions('request_preference', REQUEST_PREFERENCES, state.requestPreference)}</div>
       </div>
       <div class="tq-field">
         <label class="tq-label" for="budget-sense">ご予算感は決まっていますか？</label>
         <p class="tq-hint">決まっていれば入力してください（任意）</p>
         <input class="tq-input" id="budget-sense" type="text" value="${escapeHtml(state.budgetSense)}" placeholder="例：5〜10万円、まだ決まっていない" />
       </div>
       <div class="tq-field">
         <p class="tq-label">お見積り・リペアは初めてですか？ <span class="tq-required">*</span></p>
         <div class="tq-options">${renderRadioOptions('first_time', FIRST_TIME_OPTIONS, state.firstTimeRepair)}</div>
       </div>
       <div class="tq-field">
         <label class="tq-label" for="noticed-since">いつ頃から気になり始めましたか？</label>
         <input class="tq-input" id="noticed-since" type="text" value="${escapeHtml(state.noticedSince)}" placeholder="任意（例：先月から）" />
       </div>`,
      `<button type="button" class="tq-btn tq-btn-secondary" id="back-btn">戻る</button>
       <button type="button" class="tq-btn tq-btn-primary" id="next-btn">次へ</button>`,
    );
    syncOptionHighlights();
    bindBack('basic');
    bindNext(() => {
      state.primaryPurpose = (document.getElementById('primary-purpose') as HTMLTextAreaElement).value.trim();
      const deadline = document.querySelector<HTMLInputElement>('input[name="deadline"]:checked');
      const requestPref = document.querySelector<HTMLInputElement>('input[name="request_preference"]:checked');
      const firstTime = document.querySelector<HTMLInputElement>('input[name="first_time"]:checked');
      if (!state.primaryPurpose || !deadline || !requestPref || !firstTime) {
        showError('必須項目を入力・選択してください');
        return false;
      }
      state.deadlinePreference = deadline.value;
      state.specificDeadlineDate = (document.getElementById('specific-deadline') as HTMLInputElement).value.trim();
      state.workScheduleNotes = (document.getElementById('work-schedule') as HTMLTextAreaElement).value.trim();
      state.requestPreference = requestPref.value;
      state.budgetSense = (document.getElementById('budget-sense') as HTMLInputElement).value.trim();
      state.firstTimeRepair = firstTime.value;
      state.noticedSince = (document.getElementById('noticed-since') as HTMLInputElement).value.trim();
      clearError();
      return true;
    }, 'contact');
    return;
  }

  // Final step: contact
  app.innerHTML = renderShell(
    '連絡方法・確認',
    '',
    `<div class="tq-field">
       <p class="tq-label">ご希望の連絡手段 <span class="tq-required">*</span></p>
       <p class="tq-hint">複数選択できます</p>
       <div class="tq-options">${renderCheckboxOptions('contact_method', [...CONTACT_METHODS], state.contactMethods)}</div>
     </div>
     <div class="tq-field" id="phone-field">
       <label class="tq-label" for="phone">お電話番号${needsPhone(state.contactMethods) ? ' <span class="tq-required">*</span>' : ''}</label>
       <p class="tq-hint">お急ぎの方は電話番号を入力してください</p>
       <input class="tq-input" id="phone" type="tel" value="${escapeHtml(state.phone)}" placeholder="例：09012345678" />
     </div>
     <div class="tq-field" id="email-field" style="${needsEmail(state.contactMethods) ? '' : 'display:none'}">
       <label class="tq-label" for="email">メールアドレス <span class="tq-required">*</span></label>
       <input class="tq-input" id="email" type="email" value="${escapeHtml(state.email)}" placeholder="例：name@example.com" />
     </div>
     <div class="tq-field">
       <p class="tq-label">火災保険の使用について <span class="tq-required">*</span></p>
       <p class="tq-hint">住まいの傷にはご契約の火災保険・借家人賠償が適用できる場合があります</p>
       <div class="tq-options">${renderRadioOptions('fire_insurance', FIRE_INSURANCE_OPTIONS, state.fireInsurance)}</div>
     </div>
     <div class="tq-field">
       <p class="tq-privacy">ご入力いただいた個人情報は、お問い合わせの対応およびサービス提供のために利用させていただきます。</p>
       <label class="tq-option${state.privacyConsent ? ' selected' : ''}">
         <input type="checkbox" id="privacy-consent"${state.privacyConsent ? ' checked' : ''} />
         <span>個人情報の取り扱いについて同意する <span class="tq-required">*</span></span>
       </label>
     </div>`,
    `<button type="button" class="tq-btn tq-btn-secondary" id="back-btn">戻る</button>
     <button type="button" class="tq-btn tq-btn-primary" id="submit-btn">送信する</button>`,
  );

  syncOptionHighlights();
  bindBack('schedule');
  document.querySelectorAll('input[name="contact_method"]').forEach((el) => {
    el.addEventListener('change', () => {
      state.contactMethods = [
        ...document.querySelectorAll<HTMLInputElement>('input[name="contact_method"]:checked'),
      ].map((x) => x.value);
      const phoneLabel = document.querySelector('#phone-field .tq-label');
      const emailField = document.getElementById('email-field');
      if (phoneLabel) {
        phoneLabel.innerHTML = `お電話番号${needsPhone(state.contactMethods) ? ' <span class="tq-required">*</span>' : ''}`;
      }
      if (emailField) emailField.style.display = needsEmail(state.contactMethods) ? '' : 'none';
    });
  });
  document.getElementById('privacy-consent')?.addEventListener('change', (e) => {
    state.privacyConsent = (e.target as HTMLInputElement).checked;
    const label = (e.target as HTMLInputElement).closest('.tq-option');
    label?.classList.toggle('selected', state.privacyConsent);
  });
  document.getElementById('submit-btn')?.addEventListener('click', () => void submitForm());
}

async function lookupZipAndFill(): Promise<void> {
  const postalEl = document.getElementById('postal-code') as HTMLInputElement | null;
  const addressEl = document.getElementById('address') as HTMLInputElement | null;
  const cityEl = document.getElementById('city') as HTMLInputElement | null;
  if (!postalEl) return;
  const addr = await lookupJapaneseAddress(postalEl.value);
  if (!addr) return;
  if (addressEl) addressEl.value = addr;
  if (cityEl && !cityEl.value.trim()) {
    const m = addr.match(/(.+?[都道府県])(.+?[市区町村])/);
    if (m) cityEl.value = m[2];
  }
}

function collectContactStep(): boolean {
  const contactChecked = [...document.querySelectorAll<HTMLInputElement>('input[name="contact_method"]:checked')];
  const fire = document.querySelector<HTMLInputElement>('input[name="fire_insurance"]:checked');
  const privacy = document.getElementById('privacy-consent') as HTMLInputElement | null;

  if (contactChecked.length === 0 || !fire) {
    showError('必須項目を選択してください');
    return false;
  }

  state.contactMethods = contactChecked.map((x) => x.value);
  state.phone = (document.getElementById('phone') as HTMLInputElement).value.trim();
  state.email = (document.getElementById('email') as HTMLInputElement).value.trim();
  state.fireInsurance = fire.value;
  state.privacyConsent = privacy?.checked ?? false;

  if (needsPhone(state.contactMethods) && !state.phone) {
    showError('お電話番号を入力してください');
    return false;
  }
  if (needsEmail(state.contactMethods) && !state.email) {
    showError('メールアドレスを入力してください');
    return false;
  }
  if (!state.privacyConsent) {
    showError('個人情報の取り扱いに同意してください');
    return false;
  }
  clearError();
  return true;
}

function buildSubmissionData(): Record<string, string> {
  return buildTacteqSubmissionData(state);
}

async function submitForm(): Promise<void> {
  if (!collectContactStep()) return;

  const btn = document.getElementById('submit-btn') as HTMLButtonElement | null;
  if (btn) {
    btn.disabled = true;
    btn.textContent = '送信中...';
  }

  try {
    const res = await fetch(`/api/forms/${state.formId}/submit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(liff.getIDToken() ? { Authorization: `Bearer ${liff.getIDToken()}` } : {}),
      },
      body: JSON.stringify({ lineUserId: state.lineUserId, data: buildSubmissionData() }),
    });
    const json = (await res.json()) as { success?: boolean; error?: string };
    if (!res.ok || !json.success) throw new Error(json.error ?? '送信に失敗しました');
    renderSuccess();
  } catch (err) {
    showError(err instanceof Error ? err.message : '送信に失敗しました');
    if (btn) {
      btn.disabled = false;
      btn.textContent = '送信する';
    }
  }
}

const SUCCESS_PHOTO_TEXT = `お問い合わせありがとうございます。送信が完了しました。

続いて、お見積り用の写真（①アップ ②約50cm ③全景）をこのLINEのトークに送ってください。
動画を送っていただけると状況がより分かりやすく、大変ありがたいです。`;

const SUCCESS_WALLPAPER_PHOTO_TEXT = `お問い合わせありがとうございます。送信が完了しました。

続いて、お見積り用の写真をこのLINEのトークに送ってください。
【必須】対象の壁全体（床から天井まで・左右の壁の端まで）が写った写真
加えて、穴・キズのアップ、品番ラベル、予備の壁紙や候補場所の写真（ある場合）もお送りください。
動画を送っていただけると状況がより分かりやすく、大変ありがたいです。

※ 部分補修は色差や継ぎ目が残る場合があります。現地の状態を確認して判断します。
※ 壁紙を切ったり剥がしたりする必要はありません。`;

function renderSuccess(): void {
  const text = hasWallpaperSelected() ? SUCCESS_WALLPAPER_PHOTO_TEXT : SUCCESS_PHOTO_TEXT;
  getApp().innerHTML = `
    <div class="tq-page">
      <div class="tq-card tq-success">
        <h2>送信完了</h2>
        <p style="text-align:left;white-space:pre-line;">${escapeHtml(text)}</p>
        ${liff.isInClient() ? '<button type="button" class="tq-btn tq-btn-primary" id="close-btn" style="margin-top:24px;max-width:200px;margin-left:auto;margin-right:auto;display:block;">閉じる</button>' : ''}
      </div>
    </div>`;
  document.getElementById('close-btn')?.addEventListener('click', () => liff.closeWindow());
}

function renderError(message: string): void {
  injectStyles();
  getApp().innerHTML = `<div class="tq-page"><div class="tq-card"><p class="tq-error">${escapeHtml(message)}</p></div></div>`;
}

export async function initTacteqInquiry(formId: string | null): Promise<void> {
  if (!formId) {
    renderError('フォームIDが指定されていません');
    return;
  }
  state.formId = formId;

  try {
    const profile = await liff.getProfile();
    state.lineUserId = profile.userId;
    state.displayName = profile.displayName;
    if (!state.customerName) state.customerName = profile.displayName;
  } catch {
    renderError('LINEプロフィールの取得に失敗しました');
    return;
  }

  const res = await fetch(`/api/forms/${formId}`);
  if (!res.ok) {
    renderError('フォームが見つかりません');
    return;
  }
  const json = (await res.json()) as { success?: boolean; data?: { isActive?: boolean } };
  if (!json.success || !json.data?.isActive) {
    renderError('このフォームは現在受付を停止しています');
    return;
  }

  render();
}
