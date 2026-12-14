// 職員食事表（固定4ブロック・シフト自動反映・日別上書き・Excel貼り付け用TSV生成）ロジック

export const DEFAULT_MEAL_CONFIG = {
  enabled: false,
  lunch: true,
  dinner: true,
  kikuri: true,
  half: false,
};

export const MEAL_MARK_KIMIZU = '○'; // 本院（君津）
export const MEAL_MARK_KIKURI = '◎'; // 木クリ

export const WEEKDAY_LABELS = ['日', '月', '火', '水', '木', '金', '土'];

/**
 * 職員の食事設定（☑️注文 / ☑️昼 / ☑️夜 / ☑️木クリ / ☑️半休）を正規化
 * 旧形式 mealPlan ('none'|'both'|'lunch'|'dinner') からの後方互換にも対応
 */
export const normalizeMealConfig = (mealConfig, legacyMealPlan = null) => {
  if (mealConfig && typeof mealConfig === 'object') {
    return {
      enabled: Boolean(mealConfig.enabled),
      lunch: mealConfig.lunch !== undefined ? Boolean(mealConfig.lunch) : true,
      dinner: mealConfig.dinner !== undefined ? Boolean(mealConfig.dinner) : true,
      kikuri: mealConfig.kikuri !== undefined ? Boolean(mealConfig.kikuri) : true,
      half: mealConfig.half !== undefined ? Boolean(mealConfig.half) : false,
    };
  }
  if (legacyMealPlan === 'both') {
    return { enabled: true, lunch: true, dinner: true, kikuri: true, half: false };
  }
  if (legacyMealPlan === 'lunch') {
    return { enabled: true, lunch: true, dinner: false, kikuri: true, half: false };
  }
  if (legacyMealPlan === 'dinner') {
    return { enabled: true, lunch: false, dinner: true, kikuri: false, half: false };
  }
  return { ...DEFAULT_MEAL_CONFIG };
};

export const resolveStaffMealConfig = (staff) =>
  normalizeMealConfig(staff?.mealConfig, staff?.mealPlan);

export const formatMealConfigSummary = (mealConfig) => {
  const mc = normalizeMealConfig(mealConfig);
  if (!mc.enabled) return '対象外';
  const parts = [];
  if (mc.lunch) parts.push('昼');
  if (mc.dinner) parts.push('夜');
  if (mc.kikuri) parts.push('木クリ');
  if (mc.half) parts.push('半休');
  return parts.length > 0 ? parts.join('・') : '手動のみ';
};

export const getMealConfigShortBadges = (mealConfig) => {
  const mc = normalizeMealConfig(mealConfig);
  if (!mc.enabled) return [];
  const badges = [];
  if (mc.lunch) badges.push({ key: 'lunch', label: '昼', cls: 'bg-sky-100 text-sky-800' });
  if (mc.dinner) badges.push({ key: 'dinner', label: '夜', cls: 'bg-indigo-100 text-indigo-800' });
  if (mc.kikuri) badges.push({ key: 'kikuri', label: '木', cls: 'bg-amber-100 text-amber-800' });
  if (mc.half) badges.push({ key: 'half', label: '半', cls: 'bg-emerald-100 text-emerald-800' });
  if (badges.length === 0) {
    badges.push({ key: 'manual', label: '手動', cls: 'bg-gray-100 text-gray-600' });
  }
  return badges;
};

export const normalizeMealMark = (value, slot = 'lunch') => {
  if (value === MEAL_MARK_KIMIZU) return MEAL_MARK_KIMIZU;
  if (value === MEAL_MARK_KIKURI && slot === 'lunch') return MEAL_MARK_KIKURI;
  return '';
};

export const resolveMealCategoryKind = (catDef) => {
  if (!catDef) return 'basic';
  const id = String(catDef.id || '').toLowerCase();
  const label = String(catDef.label || '');
  if (catDef.kind === 'off' || id === 'off' || label.includes('休')) return 'off';
  if (catDef.kind === 'req' || id === 'req' || label.includes('希望')) return 'req';
  if (catDef.kind === 'role' || id === 'role' || label.includes('役割')) return 'role';
  if (catDef.kind) return catDef.kind;
  if (id === 'me' || label.includes('ME')) return 'me';
  if (id === 'basic' || label.includes('その他')) return 'basic';
  return 'facility';
};

const resolveCatKind = resolveMealCategoryKind;

export const isKikuriCategory = (catDef) => {
  if (!catDef) return false;
  const id = String(catDef.id || '').toLowerCase();
  const label = String(catDef.label || '');
  return id === 'kikuri' || label.includes('木クリ') || label.includes('木更津');
};

/**
 * 1ヶ月を固定4ブロック（1〜8日 / 9〜16日 / 17〜24日 / 25日〜月末）に分割
 */
export const getMealBlocks = (year, month) => {
  const daysInMonth = new Date(year, month, 0).getDate();
  const ranges = [
    [1, Math.min(8, daysInMonth)],
    [9, Math.min(16, daysInMonth)],
    [17, Math.min(24, daysInMonth)],
    [25, daysInMonth],
  ];

  return ranges.map(([startDay, endDay], index) => {
    const days = [];
    for (let d = startDay; d <= endDay; d++) {
      days.push(d);
    }
    return {
      id: `block_${index + 1}`,
      index,
      startDay,
      endDay,
      days,
      label: `${startDay}〜${endDay}日`,
      fullRangeLabel: `${year}年${month}月${startDay}日 ～ ${year}年${month}月${endDay}日`,
    };
  });
};

/**
 * 半日出勤シフト（E / H / O / Z1 等：職員の「☑️半休」チェックで注文有無を制御する対象）かどうか判定
 */
export const isHalfWorkMealShift = (shiftCode, shiftDefs = {}, categoryDefs = {}) => {
  if (!shiftCode) return false;
  const def = shiftDefs[shiftCode];
  if (!def || def.type === 'task') return false;

  const catDef = categoryDefs[def.category];
  const catKind = resolveCatKind(catDef);
  if (catKind === 'off' || catKind === 'req' || catKind === 'role') return false;
  if (catKind === 'basic') return false;

  const codeUpper = String(def.code || shiftCode).trim().toUpperCase();
  const labelTrim = String(def.label || '').trim();
  return (
    def.shiftSlot === 'half' ||
    Boolean(def.isHalfWorkShift) ||
    ['E', 'H', 'O', 'Z1'].includes(codeUpper) ||
    labelTrim.includes('半')
  );
};

/**
 * シフト定義から初期の食事自動判定ルール（昼: ''|'○'|'◎', 夕: ''|'○'）を算出
 * - 昼 ○（本院）: 坂田・君津・じんクリ・ME室の通常シフト + 出勤 + 本院系半日シフト（E/H/Z1等は職員の☑️半休ON時のみ反映）
 * - 昼 ◎（木クリ）: 木クリの通常シフト + 木クリ半日シフト（O等は職員の☑️半休＆☑️木クリON時のみ反映）
 * - 夕 ○（本院）: 3クールシフト（A, F等 ※木クリ夕はなし）
 * - 対象外: 公出・研修、休み・希望・タスク・未入力
 */
export const getDefaultShiftMealRule = (shiftCode, shiftDefs = {}, categoryDefs = {}) => {
  if (!shiftCode) return { lunch: '', dinner: '' };
  const def = shiftDefs[shiftCode];
  if (!def || def.type === 'task') return { lunch: '', dinner: '' };

  const catDef = categoryDefs[def.category];
  const catKind = resolveCatKind(catDef);
  if (catKind === 'off' || catKind === 'req' || catKind === 'role') {
    return { lunch: '', dinner: '' };
  }

  const codeUpper = String(def.code || shiftCode).trim().toUpperCase();
  const labelTrim = String(def.label || '').trim();
  const kikuri = isKikuriCategory(catDef);

  // その他（basic）カテゴリ: 「出勤」のみ昼○、公出・研修などは対象外
  if (catKind === 'basic') {
    const isShukkin =
      codeUpper === '/' ||
      labelTrim === '出勤' ||
      (labelTrim.includes('出勤') && !labelTrim.includes('公出') && !labelTrim.includes('半'));
    return {
      lunch: isShukkin ? MEAL_MARK_KIMIZU : '',
      dinner: '',
    };
  }

  // 半日出勤シフト（E / H / O / Z1 等）: 初期ルールとして木クリは◎、それ以外は○（実注文は職員の☑️半休チェックで制御）
  if (isHalfWorkMealShift(shiftCode, shiftDefs, categoryDefs)) {
    return {
      lunch: kikuri ? MEAL_MARK_KIKURI : MEAL_MARK_KIMIZU,
      dinner: '',
    };
  }

  // 3クール判定
  const isCool3 =
    def.shiftSlot === 'cool3' ||
    codeUpper === 'A' ||
    codeUpper === 'F' ||
    labelTrim.endsWith('3');

  // 午後開始のみシフト（M: 12:20-22:00 等）は昼対象外（じんクリZ/Z2は昼対象）
  const isAfternoonOnly =
    codeUpper === 'M' ||
    (catDef?.id !== 'jinkuri' &&
      typeof def.startTime === 'string' &&
      /^\d{2}:\d{2}$/.test(def.startTime) &&
      def.startTime >= '12:00');

  if (catKind === 'facility' || catKind === 'me') {
    if (kikuri) {
      return {
        lunch: isAfternoonOnly ? '' : MEAL_MARK_KIKURI,
        dinner: '',
      };
    }
    return {
      lunch: isAfternoonOnly ? '' : MEAL_MARK_KIMIZU,
      dinner: isCool3 ? MEAL_MARK_KIMIZU : '',
    };
  }

  return { lunch: '', dinner: '' };
};

/**
 * 食事設定タブでのカスタムルールを加味したシフト食事ルールを解決
 */
export const resolveShiftMealRule = (
  shiftCode,
  shiftDefs = {},
  categoryDefs = {},
  shiftMealRules = {}
) => {
  const defaultRule = getDefaultShiftMealRule(shiftCode, shiftDefs, categoryDefs);
  if (!shiftCode) {
    return { ...defaultRule, defaultLunch: '', defaultDinner: '', isCustom: false };
  }
  const custom = shiftMealRules && typeof shiftMealRules === 'object' ? shiftMealRules[shiftCode] : null;
  if (custom && typeof custom === 'object') {
    const lunch =
      custom.lunch !== undefined ? normalizeMealMark(custom.lunch, 'lunch') : defaultRule.lunch;
    const dinner =
      custom.dinner !== undefined ? normalizeMealMark(custom.dinner, 'dinner') : defaultRule.dinner;
    const isCustom = lunch !== defaultRule.lunch || dinner !== defaultRule.dinner;
    return {
      lunch,
      dinner,
      defaultLunch: defaultRule.lunch,
      defaultDinner: defaultRule.dinner,
      isCustom,
    };
  }
  return {
    lunch: defaultRule.lunch,
    dinner: defaultRule.dinner,
    defaultLunch: defaultRule.lunch,
    defaultDinner: defaultRule.dinner,
    isCustom: false,
  };
};

/**
 * 食事対象職員（mealConfig.enabled === true）を食事表専用の並び順（staffOrder）で整列して返す
 */
export const getOrderedMealStaff = (staffList = [], staffOrder = []) => {
  const active = (Array.isArray(staffList) ? staffList : []).filter(
    (s) => s && resolveStaffMealConfig(s).enabled
  );
  const orderMap = new Map();
  (Array.isArray(staffOrder) ? staffOrder : []).forEach((id, idx) => {
    if (id && !orderMap.has(id)) orderMap.set(id, idx);
  });
  const baseIndexMap = new Map();
  active.forEach((s, idx) => baseIndexMap.set(s.id, idx));

  return [...active].sort((a, b) => {
    const oa = orderMap.has(a.id) ? orderMap.get(a.id) : Number.MAX_SAFE_INTEGER;
    const ob = orderMap.has(b.id) ? orderMap.get(b.id) : Number.MAX_SAFE_INTEGER;
    if (oa !== ob) return oa - ob;
    return (baseIndexMap.get(a.id) ?? 0) - (baseIndexMap.get(b.id) ?? 0);
  });
};

/**
 * 1職員・1日分の昼・夕マークを解決（自動反映＋日別手動上書き）
 */
export const resolveStaffDayMeal = ({
  staff,
  shiftCode,
  shiftDefs = {},
  categoryDefs = {},
  shiftMealRules = {},
  overrideForDay = null,
}) => {
  const mc = resolveStaffMealConfig(staff);
  const rule = resolveShiftMealRule(shiftCode, shiftDefs, categoryDefs, shiftMealRules);
  const isHalfShift = isHalfWorkMealShift(shiftCode, shiftDefs, categoryDefs);

  let autoLunch = '';
  if (mc.enabled) {
    if (isHalfShift) {
      if (mc.half) {
        if (rule.lunch === MEAL_MARK_KIMIZU) {
          autoLunch = MEAL_MARK_KIMIZU;
        } else if (rule.lunch === MEAL_MARK_KIKURI && mc.kikuri) {
          autoLunch = MEAL_MARK_KIKURI;
        }
      }
    } else {
      if (rule.lunch === MEAL_MARK_KIMIZU && mc.lunch) {
        autoLunch = MEAL_MARK_KIMIZU;
      } else if (rule.lunch === MEAL_MARK_KIKURI && mc.kikuri) {
        autoLunch = MEAL_MARK_KIKURI;
      }
    }
  }
  const autoDinner = mc.enabled && mc.dinner ? rule.dinner : '';

  const hasLunchOverride =
    overrideForDay && Object.prototype.hasOwnProperty.call(overrideForDay, 'lunch') && overrideForDay.lunch !== undefined;
  const hasDinnerOverride =
    overrideForDay && Object.prototype.hasOwnProperty.call(overrideForDay, 'dinner') && overrideForDay.dinner !== undefined;

  const lunch = hasLunchOverride ? normalizeMealMark(overrideForDay.lunch, 'lunch') : autoLunch;
  const dinner = hasDinnerOverride ? normalizeMealMark(overrideForDay.dinner, 'dinner') : autoDinner;

  return {
    lunch,
    dinner,
    autoLunch,
    autoDinner,
    lunchOverridden: hasLunchOverride && lunch !== autoLunch,
    dinnerOverridden: hasDinnerOverride && dinner !== autoDinner,
    rule,
  };
};

/**
 * ブロック単位のセル行列と集計（君津合計○・木クリ合計◎・合計）を計算
 */
export const computeBlockSummary = ({
  block,
  orderedStaff = [],
  shiftData = {},
  shiftDefs = {},
  categoryDefs = {},
  shiftMealRules = {},
  overrides = {},
}) => {
  const days = block?.days || [];
  const kimitsuCounts = {};
  const kikuriCounts = {};
  const totalCounts = {};

  days.forEach((d) => {
    kimitsuCounts[d] = { lunch: 0, dinner: 0 };
    kikuriCounts[d] = { lunch: 0, dinner: 0 };
    totalCounts[d] = { lunch: 0, dinner: 0 };
  });

  const rows = orderedStaff.map((staff) => {
    const staffShifts = shiftData?.[staff.id] || {};
    const staffOverrides = overrides?.[staff.id] || {};
    const cellsByDay = {};
    let rowKimitsu = 0;
    let rowKikuri = 0;

    days.forEach((d) => {
      const shiftCode = staffShifts[d] || staffShifts[String(d)] || '';
      const overrideForDay = staffOverrides[String(d)] || staffOverrides[d] || null;
      const cell = resolveStaffDayMeal({
        staff,
        shiftCode,
        shiftDefs,
        categoryDefs,
        shiftMealRules,
        overrideForDay,
      });
      cellsByDay[d] = { ...cell, shiftCode };

      if (cell.lunch === MEAL_MARK_KIMIZU) {
        kimitsuCounts[d].lunch += 1;
        totalCounts[d].lunch += 1;
        rowKimitsu += 1;
      } else if (cell.lunch === MEAL_MARK_KIKURI) {
        kikuriCounts[d].lunch += 1;
        totalCounts[d].lunch += 1;
        rowKikuri += 1;
      }

      if (cell.dinner === MEAL_MARK_KIMIZU) {
        kimitsuCounts[d].dinner += 1;
        totalCounts[d].dinner += 1;
        rowKimitsu += 1;
      }
    });

    return {
      staff,
      cellsByDay,
      rowKimitsu,
      rowKikuri,
      rowTotal: rowKimitsu + rowKikuri,
    };
  });

  return {
    rows,
    kimitsuCounts,
    kikuriCounts,
    totalCounts,
  };
};

/**
 * 1職員の月間食事集計を計算（個人画面用）
 */
export const computeStaffMonthlyMealSummary = ({
  staff,
  year,
  month,
  shiftData = {},
  shiftDefs = {},
  categoryDefs = {},
  shiftMealRules = {},
  overrides = {},
}) => {
  const daysInMonth = new Date(year, month, 0).getDate();
  const staffShifts = shiftData?.[staff?.id] || {};
  const staffOverrides = overrides?.[staff?.id] || {};

  const items = [];
  let lunchKimitsu = 0;
  let lunchKikuri = 0;
  let dinnerKimitsu = 0;
  let overrideCount = 0;

  for (let d = 1; d <= daysInMonth; d++) {
    const shiftCode = staffShifts[d] || staffShifts[String(d)] || '';
    const overrideForDay = staffOverrides[String(d)] || staffOverrides[d] || null;
    const resolved = resolveStaffDayMeal({
      staff,
      shiftCode,
      shiftDefs,
      categoryDefs,
      shiftMealRules,
      overrideForDay,
    });

    if (resolved.lunch === MEAL_MARK_KIMIZU) lunchKimitsu += 1;
    else if (resolved.lunch === MEAL_MARK_KIKURI) lunchKikuri += 1;
    if (resolved.dinner === MEAL_MARK_KIMIZU) dinnerKimitsu += 1;
    if (resolved.lunchOverridden) overrideCount += 1;
    if (resolved.dinnerOverridden) overrideCount += 1;

    items.push({
      day: d,
      weekday: new Date(year, month - 1, d).getDay(),
      shiftCode,
      ...resolved,
    });
  }

  return {
    items,
    lunchKimitsu,
    lunchKikuri,
    lunchTotal: lunchKimitsu + lunchKikuri,
    dinnerKimitsu,
    totalMeals: lunchKimitsu + lunchKikuri + dinnerKimitsu,
    overrideCount,
  };
};

/**
 * 既存Excel貼り付け用のTSV（○/◎データのみ）を生成
 * - 行: orderedStaff順
 * - 列: block.daysの各日について [昼, 夕] をタブ区切り
 * - 改行: CRLF (\r\n)
 */
export const buildMealBlockTsv = ({
  block,
  orderedStaff = [],
  shiftData = {},
  shiftDefs = {},
  categoryDefs = {},
  shiftMealRules = {},
  overrides = {},
}) => {
  const summary = computeBlockSummary({
    block,
    orderedStaff,
    shiftData,
    shiftDefs,
    categoryDefs,
    shiftMealRules,
    overrides,
  });

  const days = block?.days || [];
  const lines = summary.rows.map((row) => {
    const cols = [];
    days.forEach((d) => {
      const cell = row.cellsByDay[d];
      cols.push(cell?.lunch || '');
      cols.push(cell?.dinner || '');
    });
    return cols.join('\t');
  });

  return lines.join('\r\n');
};

/**
 * セルクリック時の次の値を決定（自動値に戻った場合は override を解除するために undefined を返す）
 * @returns {string|undefined} undefined=自動反映に戻す / ''|'○'|'◎'=手動上書き値
 */
export const getNextMealOverrideOnClick = ({
  slot,
  currentMark,
  autoMark,
  ruleMark = '',
  mode = 'admin',
}) => {
  if (slot === 'dinner') {
    const nextVal = currentMark === MEAL_MARK_KIMIZU ? '' : MEAL_MARK_KIMIZU;
    return nextVal === autoMark ? undefined : nextVal;
  }

  // lunch
  if (mode === 'personal') {
    // 個人画面: 1タップで「注文する ↔ 外す」を直感的にトグル
    if (currentMark) {
      return '' === autoMark ? undefined : '';
    }
    const preferred = autoMark || ruleMark || MEAL_MARK_KIMIZU;
    return preferred === autoMark ? undefined : preferred;
  }

  // 管理者画面（全体食事表）:
  // autoMark === '○' -> '' -> '◎' -> '○'(自動)
  // autoMark === '◎' -> '' -> '○' -> '◎'(自動)
  // autoMark === ''  -> '○' -> '◎' -> ''(自動)
  let nextVal = '';
  if (autoMark === MEAL_MARK_KIMIZU) {
    if (currentMark === MEAL_MARK_KIMIZU) nextVal = '';
    else if (currentMark === '') nextVal = MEAL_MARK_KIKURI;
    else nextVal = MEAL_MARK_KIMIZU;
  } else if (autoMark === MEAL_MARK_KIKURI) {
    if (currentMark === MEAL_MARK_KIKURI) nextVal = '';
    else if (currentMark === '') nextVal = MEAL_MARK_KIMIZU;
    else nextVal = MEAL_MARK_KIKURI;
  } else {
    if (currentMark === '') nextVal = MEAL_MARK_KIMIZU;
    else if (currentMark === MEAL_MARK_KIMIZU) nextVal = MEAL_MARK_KIKURI;
    else nextVal = '';
  }

  return nextVal === autoMark ? undefined : nextVal;
};

/**
 * staffOverrides オブジェクトに 1セルの変更を適用した新しいオブジェクトを返す（空になった日キーは自動掃除）
 */
export const applyStaffMealOverride = (staffOverrides = {}, day, slot, nextOverrideVal) => {
  const dayKey = String(day);
  const nextStaffOverrides = { ...(staffOverrides || {}) };
  const currentDay = { ...(nextStaffOverrides[dayKey] || {}) };

  if (nextOverrideVal === undefined) {
    delete currentDay[slot];
  } else {
    currentDay[slot] = normalizeMealMark(nextOverrideVal, slot);
  }

  if (Object.keys(currentDay).length === 0) {
    delete nextStaffOverrides[dayKey];
  } else {
    nextStaffOverrides[dayKey] = currentDay;
  }

  return nextStaffOverrides;
};
