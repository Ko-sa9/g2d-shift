// 年度別 休暇・年休カウント管理ユーティリティ（4月1日〜翌年3月31日）

export const roundHalf = (val) => {
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 2) / 2;
};

export const formatLeaveDays = (val) => {
  const r = roundHalf(val);
  if (Object.is(r, -0)) return '0';
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
};

export const getFiscalYear = (year, month) => {
  const y = Number(year);
  const m = Number(month);
  return m >= 4 ? y : y - 1;
};

export const FISCAL_MONTH_ORDER = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3];

export const formatPartContractLabel = (staff) => {
  if (!staff || staff.jobTitle !== 'パート') return null;
  const minRaw = staff.contractWorkDaysMin;
  const maxRaw = staff.contractWorkDaysMax;
  const hasMin = minRaw !== undefined && minRaw !== null && minRaw !== '' && !isNaN(Number(minRaw));
  const hasMax = maxRaw !== undefined && maxRaw !== null && maxRaw !== '' && !isNaN(Number(maxRaw));
  if (!hasMin && !hasMax) return null;
  const minVal = hasMin
    ? Math.max(1, Math.min(6, Math.round(Number(minRaw))))
    : Math.max(1, Math.min(6, Math.round(Number(maxRaw))));
  const maxVal = hasMax
    ? Math.max(minVal, Math.min(6, Math.round(Number(maxRaw))))
    : minVal;
  return minVal === maxVal ? `週${minVal}日` : `週${minVal}〜${maxVal}日`;
};

export const getFiscalYearMonths = (fiscalYear) => {
  const fy = Number(fiscalYear);
  const list = [];
  for (let m = 4; m <= 12; m++) {
    list.push({ year: fy, month: m, scheduleId: `schedule_${fy}_${m}` });
  }
  for (let m = 1; m <= 3; m++) {
    list.push({ year: fy + 1, month: m, scheduleId: `schedule_${fy + 1}_${m}` });
  }
  return list;
};

export const LEAVE_SCOPE_OPTIONS = [
  { value: 'fulltime', label: '正職員' },
  { value: 'parttime', label: 'パート' },
  { value: 'excluded', label: '対象外' },
];

export const SPECIAL_LEAVE_TYPES = [
  { value: '', label: 'なし（通常）', shortLabel: '' },
  { value: 'sekkyu', label: '積休（積立から減算）', shortLabel: '積休' },
  { value: 'kango', label: '子看（子の看護休暇・特休欄に(子)表示）', shortLabel: '子看' },
  { value: 'kekkon', label: '結婚（結婚休暇・特休欄に(結)表示）', shortLabel: '結婚' },
  { value: 'tokkyu', label: 'その他特休（慶弔・忌引等）', shortLabel: '特休' },
  { value: 'einen', label: '永年休', shortLabel: '永年休' },
  { value: 'refresh', label: 'リフレ（リフレッシュ休暇）', shortLabel: 'リフレ' },
  { value: 'travel', label: '旅行', shortLabel: '旅行' },
];

export const SPECIAL_LEAVE_BADGE_META = [
  { key: 'refresh', label: 'リフレ', shortLabel: 'リ', colorClass: 'bg-amber-50 text-amber-800 border-amber-200' },
  { key: 'kango', label: '子', shortLabel: '子', colorClass: 'bg-pink-50 text-pink-800 border-pink-200' },
  { key: 'einen', label: '永', shortLabel: '永', colorClass: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  { key: 'kekkon', label: '結', shortLabel: '結', colorClass: 'bg-rose-50 text-rose-800 border-rose-200' },
  { key: 'travel', label: '旅', shortLabel: '旅', colorClass: 'bg-teal-50 text-teal-800 border-teal-200' },
];

// 就業規則ベース 年次有給休暇 付与日数プリセット（参考選択用）
export const REGULAR_GRANT_PRESETS = [
  { label: '初年度（6か月経過）', days: 10 },
  { label: '2年目', days: 11 },
  { label: '3年目以降', days: 20 },
];

export const PARTTIME_TENURE_LABELS = ['初年度', '2年目', '3年目', '4年目', '5年目', '6年目', '7年目〜'];

export const PARTTIME_GRANT_PRESETS = [
  { id: 'w5', label: '週30h以上 / 週5日以上（年217日〜）', days: [10, 11, 12, 14, 16, 18, 20] },
  { id: 'w4', label: '週30h未満・週4日（年169〜216日）', days: [7, 8, 9, 10, 12, 13, 15] },
  { id: 'w3', label: '週30h未満・週3日（年121〜168日）', days: [5, 6, 6, 8, 9, 10, 11] },
  { id: 'w2', label: '週30h未満・週2日（年73〜120日）', days: [3, 4, 4, 5, 6, 6, 7] },
  { id: 'w1', label: '週30h未満・週1日（年48〜72日）', days: [1, 2, 2, 2, 3, 3, 3] },
];

const normalizeHalfStepDay = (val) => {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return 0;
  if (num >= 0.75) return 1;
  if (num >= 0.25) return 0.5;
  return 0;
};

const normalizeAsciiToken = (str) =>
  String(str || '')
    .trim()
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, (s) => String.fromCharCode(s.charCodeAt(0) - 0xfee0))
    .toUpperCase();

const HALF_WORK_LABEL_TOKENS = new Set(['E', 'H', 'O', 'Z1']);

/**
 * シフト定義から複合休暇カウント設定を解決する（未設定の既存データはラベル・カテゴリから互換推定）
 */
export const resolveShiftLeaveConfig = (def, categoryDefs = {}, helpers = {}) => {
  const empty = {
    paidLeaveDays: 0,
    furikyuUseDays: 0,
    specialLeaveType: '',
    isHalfWorkShift: false,
  };
  if (!def) return empty;

  const {
    getEffectiveShiftType,
    getCategoryKindById,
    isKoushutsuShiftDef,
    isNonWorkOrKoushutsuShiftDef,
  } = helpers;

  const effType = getEffectiveShiftType
    ? getEffectiveShiftType(def, categoryDefs)
    : def.type || 'shift';
  if (effType !== 'shift') return empty;

  const catKind = getCategoryKindById
    ? getCategoryKindById(def.category, categoryDefs)
    : categoryDefs?.[def.category]?.kind || '';
  const lbl = String(def.label || '').trim();
  const lblNorm = normalizeAsciiToken(lbl);
  const codeNorm = normalizeAsciiToken(def.code);
  const isKoushutsu = isKoushutsuShiftDef
    ? isKoushutsuShiftDef(def, categoryDefs)
    : lbl.includes('公出');
  const isNonWork = isNonWorkOrKoushutsuShiftDef
    ? isNonWorkOrKoushutsuShiftDef(def, categoryDefs)
    : catKind === 'off' || catKind === 'req' || isKoushutsu;

  // 1) 半日出勤シフト（平日 年/振トグル ＆ 祝日 +0.5日振休発生）
  let isHalfWorkShift = false;
  if (typeof def.isHalfWorkShift === 'boolean') {
    isHalfWorkShift = def.isHalfWorkShift;
  } else if (!isNonWork && (catKind === 'facility' || catKind === 'me' || catKind === 'basic')) {
    if (
      def.shiftSlot === 'half' ||
      def.time === 'Short' ||
      HALF_WORK_LABEL_TOKENS.has(lblNorm) ||
      HALF_WORK_LABEL_TOKENS.has(codeNorm) ||
      lbl.includes('半')
    ) {
      isHalfWorkShift = true;
    }
  }

  // 2) 年休消化日数（0 / 0.5 / 1）
  let paidLeaveDays = 0;
  if (def.paidLeaveDays !== undefined && def.paidLeaveDays !== null && def.paidLeaveDays !== '') {
    paidLeaveDays = normalizeHalfStepDay(def.paidLeaveDays);
  } else if (!isHalfWorkShift) {
    if (
      lbl.includes('半年') ||
      lbl.includes('半休') ||
      lbl.includes('半有') ||
      lbl.includes('AM休') ||
      lbl.includes('PM休') ||
      lbl.includes('午前休') ||
      lbl.includes('午後休')
    ) {
      paidLeaveDays = 0.5;
    } else if (
      lbl.includes('年休') ||
      lbl.includes('有休') ||
      lbl.includes('有給') ||
      lbl === '年' ||
      lbl === '有' ||
      (codeNorm === 'Y' && catKind === 'off')
    ) {
      paidLeaveDays = 1;
    }
  }

  // 3) 振休消化日数（0 / 0.5 / 1）
  let furikyuUseDays = 0;
  if (def.furikyuUseDays !== undefined && def.furikyuUseDays !== null && def.furikyuUseDays !== '') {
    furikyuUseDays = normalizeHalfStepDay(def.furikyuUseDays);
  } else if (!isHalfWorkShift) {
    if (lbl.includes('半振') || lbl.includes('半代')) {
      furikyuUseDays = 0.5;
    } else if (
      lbl.includes('振休') ||
      lbl.includes('代休') ||
      lbl === '振' ||
      lbl === '代' ||
      (codeNorm === 'H' && catKind === 'off')
    ) {
      furikyuUseDays = 1;
    }
  }

  // 4) その他特別休暇種別
  let specialLeaveType = '';
  if (typeof def.specialLeaveType === 'string' && def.specialLeaveType !== '') {
    specialLeaveType = def.specialLeaveType;
  } else if (def.specialLeaveType !== '' && catKind !== 'facility' && catKind !== 'me') {
    if (lbl.includes('積休') || lbl.includes('積立') || lbl === '積') {
      specialLeaveType = 'sekkyu';
    } else if (lbl.includes('子看') || lbl.includes('看護') || lbl === '子') {
      specialLeaveType = 'kango';
    } else if (lbl.includes('結婚') || lbl.includes('結休') || lbl === '結') {
      specialLeaveType = 'kekkon';
    } else if (lbl.includes('永年') || lbl === '永') {
      specialLeaveType = 'einen';
    } else if (lbl.includes('リフレ') || lbl.includes('ﾘﾌﾚ') || lbl === 'リ' || (codeNorm === 'R' && catKind === 'off')) {
      specialLeaveType = 'refresh';
    } else if (lbl.includes('旅行') || lbl === '旅' || lbl.includes('旅休')) {
      specialLeaveType = 'travel';
    } else if (
      lbl.includes('特休') ||
      lbl.includes('特別') ||
      lbl.includes('慶弔') ||
      lbl.includes('忌引')
    ) {
      specialLeaveType = 'tokkyu';
    }
  } else if (def.specialLeaveType === '' && catKind !== 'facility' && catKind !== 'me') {
    // 以前の設定保存で空文字が残った既存シフトでも、明確な特別休暇名なら自動救済
    if (lbl.includes('旅行') || lbl === '旅' || lbl.includes('旅休')) {
      specialLeaveType = 'travel';
    }
  }

  // 5) 日曜入力可・日曜出勤時の振休発生日数（0 / 0.5 / 1）
  const allowSunday =
    def.allowSunday === true
      ? true
      : def.allowSunday === false
        ? false
        : isKoushutsu;
  const sundayFurikyuEarnDays =
    def.sundayFurikyuEarnDays !== undefined &&
    def.sundayFurikyuEarnDays !== null &&
    def.sundayFurikyuEarnDays !== '' &&
    Number.isFinite(Number(def.sundayFurikyuEarnDays))
      ? roundHalf(Math.max(0, Math.min(1, Number(def.sundayFurikyuEarnDays))))
      : 0;

  return {
    paidLeaveDays,
    furikyuUseDays,
    specialLeaveType,
    isHalfWorkShift,
    allowSunday,
    sundayFurikyuEarnDays,
  };
};

/**
 * 特定セル（シフト＋曜日/祝日＋halfDayMode）の年休・振休・特別休暇カウント効果を解決する
 */
export const resolveCellLeaveEffect = ({
  shiftDef,
  categoryDefs = {},
  isHolidayOrClosed = false,
  isSunday = false,
  halfDayMode = null,
  helpers = {},
}) => {
  const zero = {
    isHalfWorkShift: false,
    resolvedHalfDayMode: null,
    isExplicitFurikyuHalfUse: false,
    paidLeaveUsed: 0,
    furikyuEarned: 0,
    furikyuUsed: 0,
    specialLeaveType: '',
    specialLeaveDays: 0,
  };
  if (!shiftDef) return zero;

  const { isNonWorkOrKoushutsuShiftDef } = helpers;
  const cfg = resolveShiftLeaveConfig(shiftDef, categoryDefs, helpers);

  // 日曜日は通常休暇消化は行わず、シフト設定の「日曜出勤で振休発生（0 / 0.5 / 1）」のみを反映
  if (isSunday) {
    return {
      ...zero,
      furikyuEarned: cfg.sundayFurikyuEarnDays || 0,
    };
  }

  const isWorkShift = isNonWorkOrKoushutsuShiftDef
    ? !isNonWorkOrKoushutsuShiftDef(shiftDef, categoryDefs)
    : true;

  if (cfg.isHalfWorkShift) {
    const defaultMode = isHolidayOrClosed ? 'furikyu_earn' : 'paid';
    const mode =
      halfDayMode === 'paid' || halfDayMode === 'furikyu_use' || halfDayMode === 'furikyu_earn'
        ? halfDayMode
        : defaultMode;

    return {
      isHalfWorkShift: true,
      resolvedHalfDayMode: mode,
      isExplicitFurikyuHalfUse: !isHolidayOrClosed && mode === 'furikyu_use',
      paidLeaveUsed: mode === 'paid' ? 0.5 : 0,
      furikyuEarned: mode === 'furikyu_earn' ? 0.5 : 0,
      furikyuUsed: mode === 'furikyu_use' ? 0.5 : 0,
      specialLeaveType: cfg.specialLeaveType || '',
      specialLeaveDays: cfg.specialLeaveType ? 0.5 : 0,
    };
  }

  const paidLeaveUsed = isSunday ? 0 : cfg.paidLeaveDays;
  const furikyuUsed = isSunday ? 0 : cfg.furikyuUseDays;
  const furikyuEarned = !isSunday && isHolidayOrClosed && isWorkShift ? 1 : 0;
  const specialLeaveType = isSunday ? '' : cfg.specialLeaveType;
  const specialLeaveDays = specialLeaveType
    ? paidLeaveUsed === 0.5 || furikyuUsed === 0.5
      ? 0.5
      : 1
    : 0;

  return {
    isHalfWorkShift: false,
    resolvedHalfDayMode: null,
    isExplicitFurikyuHalfUse: false,
    paidLeaveUsed,
    furikyuEarned,
    furikyuUsed,
    specialLeaveType,
    specialLeaveDays,
  };
};

/**
 * 職員ごとの年度マスタ設定を解決（未登録時は役職ベースのデフォルト値を返す）
 */
export const resolveStaffLedgerEntry = (staff, ledgerDoc = null) => {
  const saved = ledgerDoc?.staffEntries?.[staff?.id] || null;
  const defaultScope =
    staff?.jobTitle === '顧問'
      ? 'excluded'
      : staff?.jobTitle === 'パート'
        ? 'parttime'
        : 'fulltime';
  const scope =
    saved?.scope === 'fulltime' || saved?.scope === 'parttime' || saved?.scope === 'excluded'
      ? saved.scope
      : defaultScope;

  const defaultGranted =
    scope === 'excluded'
      ? 0
      : Number.isFinite(Number(staff?.annualPaidLeaveDays))
        ? roundHalf(Number(staff.annualPaidLeaveDays))
        : scope === 'parttime'
          ? 0
          : 20;

  const parseAllowance = (val) => {
    if (val === '' || val === null || val === undefined) return null;
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 ? roundHalf(n) : null;
  };

  return {
    scope,
    accumulated: saved?.accumulated !== undefined && saved?.accumulated !== '' ? roundHalf(Math.max(0, Number(saved.accumulated) || 0)) : 0,
    carryOver: saved?.carryOver !== undefined && saved?.carryOver !== '' ? roundHalf(Math.max(0, Number(saved.carryOver) || 0)) : 0,
    granted: saved?.granted !== undefined && saved?.granted !== '' ? roundHalf(Math.max(0, Number(saved.granted) || 0)) : defaultGranted,
    initialUsedAdjustment:
      saved?.initialUsedAdjustment !== undefined && saved?.initialUsedAdjustment !== ''
        ? roundHalf(Math.max(0, Number(saved.initialUsedAdjustment) || 0))
        : 0,
    specialAllowances: {
      kango: parseAllowance(saved?.specialAllowances?.kango),
      kekkon: parseAllowance(saved?.specialAllowances?.kekkon),
      tokkyu: parseAllowance(saved?.specialAllowances?.tokkyu),
      einen: parseAllowance(saved?.specialAllowances?.einen),
      refresh:
        saved?.specialAllowances && 'refresh' in saved.specialAllowances
          ? parseAllowance(saved.specialAllowances.refresh)
          : scope === 'excluded'
            ? null
            : 3,
      travel:
        saved?.specialAllowances && 'travel' in saved.specialAllowances
          ? parseAllowance(saved.specialAllowances.travel)
          : scope === 'excluded'
            ? null
            : 1,
    },
    note: typeof saved?.note === 'string' ? saved.note : '',
  };
};

/**
 * 1ヶ月の年休イベント配列を紙台帳用の「1日マス配列（0.5日は斜線ペアリング）」に変換
 */
export const buildLedgerDayCells = (events = []) => {
  const cells = [];
  let openHalfCell = null;
  events.forEach((ev) => {
    if (ev.amount >= 1) {
      cells.push({
        type: 'full',
        day: ev.day,
        shiftLabel: ev.shiftLabel,
      });
    } else if (ev.amount > 0) {
      if (openHalfCell) {
        openHalfCell.bottomDay = ev.day;
        openHalfCell.bottomShiftLabel = ev.shiftLabel;
        openHalfCell = null;
      } else {
        const nextCell = {
          type: 'half',
          topDay: ev.day,
          topShiftLabel: ev.shiftLabel,
          bottomDay: null,
          bottomShiftLabel: '',
        };
        cells.push(nextCell);
        openHalfCell = nextCell;
      }
    }
  });
  return cells;
};

/**
 * 年度（4月〜翌3月）各月の「日曜を除く祝日・外来休診日数」を自動算出
 */
export const getAutoHolidayQuotaByMonth = (fiscalYear, clinicClosedDays = [], helpers = {}) => {
  const { getDaysInMonth, isSunday, isHoliday } = helpers;
  const fyMonths = getFiscalYearMonths(fiscalYear);
  const result = {};
  fyMonths.forEach(({ year: y, month: m }) => {
    const daysCount = getDaysInMonth ? getDaysInMonth(y, m) : new Date(y, m, 0).getDate();
    let count = 0;
    for (let d = 1; d <= daysCount; d++) {
      const isSun = isSunday ? isSunday(y, m, d) : new Date(y, m - 1, d).getDay() === 0;
      if (isSun) continue;
      const isHol = isHoliday ? isHoliday(y, m, d, clinicClosedDays) : false;
      if (isHol) count++;
    }
    result[m] = count;
  });
  return result;
};

/**
 * 年度の各月（4〜翌3月）における指定休・祝日振休の基準枠数を解決
 */
export const resolveMonthlyOffQuotas = (fiscalYear, ledgerDoc = null, clinicClosedDays = [], helpers = {}) => {
  const autoHolidays = getAutoHolidayQuotaByMonth(fiscalYear, clinicClosedDays, helpers);
  const savedDesignated = ledgerDoc?.monthlyDesignatedOffQuotas || {};
  const savedHoliday = ledgerDoc?.monthlyHolidayOffQuotas || {};
  const byMonth = {};
  [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3].forEach((m) => {
    const rawDes = savedDesignated[m] ?? savedDesignated[String(m)];
    const designatedQuota =
      rawDes !== undefined && rawDes !== null && rawDes !== '' && Number.isFinite(Number(rawDes))
        ? Math.max(0, Math.min(10, Math.floor(Number(rawDes))))
        : 4;
    const rawHol = savedHoliday[m] ?? savedHoliday[String(m)];
    const isHolidayOverridden =
      rawHol !== undefined && rawHol !== null && rawHol !== '' && Number.isFinite(Number(rawHol));
    const autoHolidayQuota = autoHolidays[m] ?? 0;
    const holidayQuota = isHolidayOverridden
      ? Math.max(0, Math.min(10, Math.floor(Number(rawHol))))
      : autoHolidayQuota;
    byMonth[m] = {
      designatedQuota,
      autoHolidayQuota,
      holidayQuota,
      isHolidayOverridden,
    };
  });
  return byMonth;
};

/**
 * 指定休シフト（表示名に「指定」を含む、または休みカテゴリのコード S）かどうかを判定
 */
export const isDesignatedOffShiftDef = (def, categoryDefs = {}, helpers = {}) => {
  if (!def) return false;
  if (def.offSubType === 'holiday_off') return false;
  const { getEffectiveShiftType, getCategoryKindById } = helpers;
  const effType = getEffectiveShiftType ? getEffectiveShiftType(def, categoryDefs) : def.type || 'shift';
  if (effType !== 'shift') return false;
  const lbl = String(def.label || '').trim();
  const codeNorm = normalizeAsciiToken(def.code);
  const catKind = getCategoryKindById
    ? getCategoryKindById(def.category, categoryDefs)
    : categoryDefs?.[def.category]?.kind || '';
  if (lbl.includes('指定')) return true;
  if (codeNorm === 'S' && catKind === 'off') return true;
  return false;
};

/**
 * 祝日・休診休シフト（offSubType === 'holiday_off'）かどうかを判定
 */
export const isHolidayOffShiftDef = (def) => Boolean(def && def.offSubType === 'holiday_off');

export const MAX_ANNUAL_ACCUMULATION_ADD = 7;
export const MAX_TOTAL_ACCUMULATION = 14;

/**
 * 前年度台帳と前年度12ヶ月スケジュールから、次年度の「今年度付与・前年度繰越・積立」の
 * 引き継ぎ候補（プレビュー行）を一括計算する。
 *
 * ルール（正職員・パート共通、対象外は除く）：
 * - 今年度付与: 前年度の今年度付与（granted）を引き継ぎ
 * - 前年度繰越: 前年度の今年度付与残（remGranted、0.5日単位そのまま）
 * - 積立: 前年度の積立残（remAccumulated）＋ min(7, 前年度の繰越残 remCarryOver) を累計上限14日でキャップ（0.5日端数そのまま）
 */
export const computePrevYearCarryOverPreview = ({
  prevFiscalYear,
  staffList = [],
  draftEntries = {},
  baseLedgerDoc = null,
  prevLedgerDoc = null,
  prevSchedulesById = {},
  shiftDefs = {},
  categoryDefs = {},
  clinicClosedDays = [],
  helpers = {},
}) => {
  const prevStaffEntries = prevLedgerDoc?.staffEntries || null;
  const prevFyMonths = getFiscalYearMonths(prevFiscalYear);
  let finalizedMonthsCount = 0;
  prevFyMonths.forEach(({ scheduleId }) => {
    if (prevSchedulesById?.[scheduleId]?.isFinalized) finalizedMonthsCount += 1;
  });

  if (!prevStaffEntries || typeof prevStaffEntries !== 'object') {
    return {
      prevFiscalYear,
      finalizedMonthsCount,
      totalMonthsCount: prevFyMonths.length,
      rows: [],
      eligibleCount: 0,
      fulltimeCount: 0,
      parttimeCount: 0,
    };
  }

  const prevSummary = computeFiscalYearLeaveSummary({
    fiscalYear: prevFiscalYear,
    staffList,
    schedulesById: prevSchedulesById,
    ledgerDoc: prevLedgerDoc,
    shiftDefs,
    categoryDefs,
    clinicClosedDays,
    helpers,
  });

  const rows = [];
  let eligibleCount = 0;
  let fulltimeCount = 0;
  let parttimeCount = 0;

  staffList.forEach((staff) => {
    if (!staff?.id) return;
    const cur = draftEntries[staff.id] || resolveStaffLedgerEntry(staff, baseLedgerDoc);
    const prevSaved = prevStaffEntries[staff.id] || null;
    const prevStat = prevSummary.byStaff[staff.id] || null;

    if (cur.scope === 'excluded') {
      rows.push({
        staff,
        status: 'excluded',
        reason: '当年度対象外',
        scope: cur.scope,
        current: cur,
      });
      return;
    }

    const hasPrevEntry = Boolean(prevSaved && prevSaved.scope !== 'excluded' && prevStat);
    if (!hasPrevEntry) {
      rows.push({
        staff,
        status: 'no_prev',
        reason: prevSaved?.scope === 'excluded' ? '前年度対象外' : '前年度データなし',
        scope: cur.scope,
        current: cur,
      });
      return;
    }

    const prevGranted = roundHalf(Math.max(0, Number(prevStat.entry.granted) || 0));
    const prevCarryOver = roundHalf(Math.max(0, Number(prevStat.entry.carryOver) || 0));
    const prevAccumulated = roundHalf(Math.max(0, Number(prevStat.entry.accumulated) || 0));
    const prevPaidUsed = roundHalf(Math.max(0, Number(prevStat.paidUsedTotal) || 0));
    const prevSekkyuUsed = roundHalf(Math.max(0, Number(prevStat.sekkyuUsed) || 0));
    const prevRemGranted = roundHalf(Math.max(0, Number(prevStat.remGranted) || 0));
    const prevRemCarryOver = roundHalf(Math.max(0, Number(prevStat.remCarryOver) || 0));
    const prevRemAccumulated = roundHalf(Math.max(0, Number(prevStat.remAccumulated) || 0));

    const nextGranted = prevGranted;
    const nextCarryOver = prevRemGranted;
    const addedAccumulatedRaw = roundHalf(Math.min(MAX_ANNUAL_ACCUMULATION_ADD, prevRemCarryOver));
    const nextAccumulated = roundHalf(
      Math.min(MAX_TOTAL_ACCUMULATION, prevRemAccumulated + addedAccumulatedRaw)
    );
    const actualAddedAccumulated = roundHalf(Math.max(0, nextAccumulated - prevRemAccumulated));
    const lostDays = roundHalf(Math.max(0, prevRemCarryOver - actualAddedAccumulated));

    eligibleCount += 1;
    if (cur.scope === 'parttime') parttimeCount += 1;
    else fulltimeCount += 1;

    rows.push({
      staff,
      status: 'eligible',
      scope: cur.scope,
      current: {
        granted: roundHalf(Number(cur.granted) || 0),
        carryOver: roundHalf(Number(cur.carryOver) || 0),
        accumulated: roundHalf(Number(cur.accumulated) || 0),
      },
      prev: {
        granted: prevGranted,
        carryOver: prevCarryOver,
        accumulated: prevAccumulated,
        paidUsed: prevPaidUsed,
        sekkyuUsed: prevSekkyuUsed,
        remGranted: prevRemGranted,
        remCarryOver: prevRemCarryOver,
        remAccumulated: prevRemAccumulated,
      },
      next: {
        granted: nextGranted,
        carryOver: nextCarryOver,
        accumulated: nextAccumulated,
        addedAccumulated: actualAddedAccumulated,
        lostDays,
      },
      changes: {
        granted: roundHalf(Number(cur.granted) || 0) !== nextGranted,
        carryOver: roundHalf(Number(cur.carryOver) || 0) !== nextCarryOver,
        accumulated: roundHalf(Number(cur.accumulated) || 0) !== nextAccumulated,
      },
    });
  });

  return {
    prevFiscalYear,
    finalizedMonthsCount,
    totalMonthsCount: prevFyMonths.length,
    rows,
    eligibleCount,
    fulltimeCount,
    parttimeCount,
  };
};

/**
 * プレビュー結果から選択された項目（granted / carryOver / accumulated）だけをドラフトへ反映する
 * overrides（{ [staffId]: { granted?, carryOver?, accumulated? } }）が指定された項目は手修正値を優先する
 */
export const applyPrevYearCarryOverPreview = ({
  preview,
  draftEntries = {},
  baseLedgerDoc = null,
  options = { granted: true, carryOver: true, accumulated: true },
  overrides = {},
}) => {
  const nextEntries = { ...draftEntries };
  const applyGranted = Boolean(options?.granted);
  const applyCarryOver = Boolean(options?.carryOver);
  const applyAccumulated = Boolean(options?.accumulated);
  let updatedStaffCount = 0;

  if (!preview || !Array.isArray(preview.rows)) {
    return { nextEntries, updatedStaffCount };
  }

  const resolveFieldValue = (staffId, field, fallbackVal, maxVal = 40) => {
    const rawOv = overrides?.[staffId]?.[field];
    if (rawOv !== undefined && rawOv !== null && rawOv !== '' && Number.isFinite(Number(rawOv))) {
      return roundHalf(Math.max(0, Math.min(maxVal, Number(rawOv))));
    }
    return fallbackVal;
  };

  preview.rows.forEach((row) => {
    if (row.status !== 'eligible' || !row.staff?.id) return;
    const staffId = row.staff.id;
    const cur = nextEntries[staffId] || resolveStaffLedgerEntry(row.staff, baseLedgerDoc);
    const patch = {};
    let hasChange = false;

    if (applyGranted) {
      const nextVal = resolveFieldValue(staffId, 'granted', row.next.granted, 40);
      patch.granted = nextVal;
      if (roundHalf(Number(cur.granted) || 0) !== nextVal) hasChange = true;
    }
    if (applyCarryOver) {
      const nextVal = resolveFieldValue(staffId, 'carryOver', row.next.carryOver, 40);
      patch.carryOver = nextVal;
      if (roundHalf(Number(cur.carryOver) || 0) !== nextVal) hasChange = true;
    }
    if (applyAccumulated) {
      const nextVal = resolveFieldValue(staffId, 'accumulated', row.next.accumulated, MAX_TOTAL_ACCUMULATION);
      patch.accumulated = nextVal;
      if (roundHalf(Number(cur.accumulated) || 0) !== nextVal) hasChange = true;
    }

    if (Object.keys(patch).length > 0) {
      nextEntries[staffId] = {
        ...cur,
        ...patch,
      };
      if (hasChange) updatedStaffCount += 1;
    }
  });

  return { nextEntries, updatedStaffCount };
};

/**
 * 年度（4月〜翌3月）の全月スケジュールから職員ごとの年休・積立・特休・指定休・祝日振休集計を一括計算
 */
export const computeFiscalYearLeaveSummary = ({
  fiscalYear,
  staffList = [],
  schedulesById = {},
  ledgerDoc = null,
  shiftDefs = {},
  categoryDefs = {},
  clinicClosedDays = [],
  helpers = {},
}) => {
  const {
    getDaysInMonth,
    isSunday,
    isHoliday,
    getEffectiveShiftType,
    getCategoryKindById,
    isNonWorkOrKoushutsuShiftDef,
    isWorkRequestShiftDef,
  } = helpers;
  const fyMonths = getFiscalYearMonths(fiscalYear);
  const monthlyOffQuotas = resolveMonthlyOffQuotas(fiscalYear, ledgerDoc, clinicClosedDays, helpers);
  const byStaff = {};

  staffList.forEach((staff) => {
    const entry = resolveStaffLedgerEntry(staff, ledgerDoc);
    const isFulltime = entry.scope === 'fulltime';
    const monthlyPaidEvents = {};
    const monthlyPaidCells = {};
    const monthlyPaidTotals = {};
    const monthlyDesignatedEvents = {};
    const monthlyDesignatedCells = {};
    const monthlyDesignatedTotals = {};
    const monthlyHolidayOffEvents = {};
    const monthlyHolidayOffCells = {};
    const monthlyHolidayOffTotals = {};
    const monthlySundayFurikyuEarned = {};
    const monthHasScheduleData = {};
    const specialEvents = {
      sekkyu: [],
      kango: [],
      kekkon: [],
      tokkyu: [],
      einen: [],
      refresh: [],
      travel: [],
    };
    const specialCounts = {
      sekkyu: 0,
      kango: 0,
      kekkon: 0,
      tokkyu: 0,
      einen: 0,
      refresh: 0,
      travel: 0,
    };
    const combinedTokkyuEvents = [];
    let paidUsedFromSchedules = 0;

    fyMonths.forEach(({ year: y, month: m, scheduleId }) => {
      const sched = schedulesById[scheduleId] || null;
      const staffShifts = sched?.shifts?.[staff.id] || {};
      const staffHalfModes = sched?.halfDayModes?.[staff.id] || {};
      const staffUserInputs = sched?.userInputs?.[staff.id] || {};
      const isMonthFinalized = Boolean(sched?.isFinalized);
      const daysCount = getDaysInMonth ? getDaysInMonth(y, m) : new Date(y, m, 0).getDate();
      const events = [];
      const designatedEvents = [];
      const holidayOffEvents = [];
      let monthPaidSum = 0;
      let monthDesignatedSum = 0;
      let monthHolidayOffSum = 0;
      let monthSundayFurikyuEarnedSum = 0;

      // 未作成月（希望休や「日勤・3以外・委・出勤」等の出勤希望のみ先に入力されている未来月など）で
      // 空欄を公休誤カウントしないため、施設・ME室の実勤務シフトが確定・配置されている月のみ集計対象とする
      let assignedFacilityWorkDays = 0;
      for (let d = 1; d <= daysCount; d++) {
        const isSun = isSunday ? isSunday(y, m, d) : new Date(y, m - 1, d).getDay() === 0;
        if (isSun) continue;
        const c = staffShifts[d];
        if (!c) continue;
        const df = shiftDefs[c];
        if (!df) continue;
        const effType = getEffectiveShiftType ? getEffectiveShiftType(df, categoryDefs) : df.type || 'shift';
        if (effType !== 'shift') continue;
        const catKind = getCategoryKindById
          ? getCategoryKindById(df.category, categoryDefs)
          : categoryDefs?.[df.category]?.kind || '';
        // 施設・ME室の実勤務シフトのみをカウント（希望・休み・その他基本カテゴリは除外）
        if (catKind !== 'facility' && catKind !== 'me') continue;
        if (isWorkRequestShiftDef && isWorkRequestShiftDef(df, categoryDefs)) continue;
        if (isNonWorkOrKoushutsuShiftDef && isNonWorkOrKoushutsuShiftDef(df, categoryDefs)) continue;
        // 未確定月で本人が希望として直接入力したままのセルは除外（旧boolean形式 true も対応）
        const rawReq = staffUserInputs[d];
        const reqShiftCode =
          rawReq === true ? c : typeof rawReq === 'string' ? rawReq : rawReq?.shift || '';
        if (!isMonthFinalized && reqShiftCode && reqShiftCode === c) continue;
        assignedFacilityWorkDays += 1;
      }
      const hasWorkOrOffShiftInMonth = isMonthFinalized
        ? assignedFacilityWorkDays >= 1
        : assignedFacilityWorkDays >= 3;
      monthHasScheduleData[m] = hasWorkOrOffShiftInMonth;

      for (let d = 1; d <= daysCount; d++) {
        const isSun = isSunday ? isSunday(y, m, d) : new Date(y, m - 1, d).getDay() === 0;
        const isHol = isHoliday ? isHoliday(y, m, d, clinicClosedDays) : false;
        const code = staffShifts[d];
        const def = code ? shiftDefs[code] : null;

        if (!def) {
          // 正職員かつシフト作成済み月の日曜以外の祝日・休診日の空欄のみ「祝日・振休」として計上
          // （平日の空欄は指定休には含めず、指定休は「指定」シフトが入力されているセルのみをカウントする）
          if (isFulltime && hasWorkOrOffShiftInMonth && !isSun && isHol) {
            holidayOffEvents.push({
              year: y,
              month: m,
              day: d,
              amount: 1,
              shiftCode: '',
              shiftLabel: '祝日・休診休',
            });
            monthHolidayOffSum = roundHalf(monthHolidayOffSum + 1);
          }
          continue;
        }

        const effect = resolveCellLeaveEffect({
          shiftDef: def,
          categoryDefs,
          isHolidayOrClosed: isHol,
          isSunday: isSun,
          halfDayMode: staffHalfModes[d] || null,
          helpers,
        });

        if (isFulltime && isSun && effect.furikyuEarned > 0) {
          monthSundayFurikyuEarnedSum = roundHalf(monthSundayFurikyuEarnedSum + effect.furikyuEarned);
        }

        if (isFulltime && !isSun) {
          if (isDesignatedOffShiftDef(def, categoryDefs, helpers)) {
            designatedEvents.push({
              year: y,
              month: m,
              day: d,
              amount: 1,
              shiftCode: code,
              shiftLabel: def.label || code,
            });
            monthDesignatedSum = roundHalf(monthDesignatedSum + 1);
          }
          if (isHolidayOffShiftDef(def)) {
            holidayOffEvents.push({
              year: y,
              month: m,
              day: d,
              amount: 1,
              shiftCode: code,
              shiftLabel: def.label || '祝日・休診休',
            });
            monthHolidayOffSum = roundHalf(monthHolidayOffSum + 1);
          }
          // 祝日・休診日に半日出勤（振休発生+0.5日）をした場合、残りの半日休み（0.5日）を祝日・振休カウントへ計上
          if (isHol && effect.isHalfWorkShift && effect.resolvedHalfDayMode === 'furikyu_earn') {
            holidayOffEvents.push({
              year: y,
              month: m,
              day: d,
              amount: 0.5,
              shiftCode: code,
              shiftLabel: `${def.label || code}・祝日半休`,
            });
            monthHolidayOffSum = roundHalf(monthHolidayOffSum + 0.5);
          }
          if (effect.furikyuUsed > 0) {
            holidayOffEvents.push({
              year: y,
              month: m,
              day: d,
              amount: effect.furikyuUsed,
              shiftCode: code,
              shiftLabel: def.label || code,
            });
            monthHolidayOffSum = roundHalf(monthHolidayOffSum + effect.furikyuUsed);
          }
        }

        if (effect.paidLeaveUsed > 0) {
          events.push({
            year: y,
            month: m,
            day: d,
            amount: effect.paidLeaveUsed,
            shiftCode: code,
            shiftLabel: def.label || code,
            isHalfWork: effect.isHalfWorkShift,
          });
          monthPaidSum = roundHalf(monthPaidSum + effect.paidLeaveUsed);
        }

        if (effect.specialLeaveType && specialEvents[effect.specialLeaveType]) {
          const evObj = {
            year: y,
            month: m,
            day: d,
            days: effect.specialLeaveDays,
            shiftCode: code,
            shiftLabel: def.label || code,
            specialType: effect.specialLeaveType,
          };
          specialEvents[effect.specialLeaveType].push(evObj);
          specialCounts[effect.specialLeaveType] = roundHalf(
            specialCounts[effect.specialLeaveType] + effect.specialLeaveDays
          );
          if (
            effect.specialLeaveType === 'kango' ||
            effect.specialLeaveType === 'kekkon' ||
            effect.specialLeaveType === 'tokkyu'
          ) {
            combinedTokkyuEvents.push(evObj);
          }
        }
      }

      monthlyPaidEvents[m] = events;
      monthlyPaidCells[m] = buildLedgerDayCells(events);
      monthlyPaidTotals[m] = monthPaidSum;
      monthlyDesignatedEvents[m] = designatedEvents;
      monthlyDesignatedCells[m] = buildLedgerDayCells(designatedEvents);
      monthlyDesignatedTotals[m] = monthDesignatedSum;
      monthlyHolidayOffEvents[m] = holidayOffEvents;
      monthlyHolidayOffCells[m] = buildLedgerDayCells(holidayOffEvents);
      monthlyHolidayOffTotals[m] = monthHolidayOffSum;
      monthlySundayFurikyuEarned[m] = roundHalf(monthSundayFurikyuEarnedSum);
      paidUsedFromSchedules = roundHalf(paidUsedFromSchedules + monthPaidSum);
    });

    const paidUsedTotal = roundHalf(paidUsedFromSchedules + entry.initialUsedAdjustment);
    // 消化順序：前年度繰越 → 今年度付与
    const remCarryOver = roundHalf(Math.max(0, entry.carryOver - paidUsedTotal));
    const overflowToGranted = roundHalf(Math.max(0, paidUsedTotal - entry.carryOver));
    const remGranted = roundHalf(Math.max(0, entry.granted - overflowToGranted));

    const regularTotal = roundHalf(entry.carryOver + entry.granted);
    const regularRem = roundHalf(Math.max(0, regularTotal - paidUsedTotal));
    const isRegularOver = paidUsedTotal > regularTotal;

    const sekkyuUsed = specialCounts.sekkyu;
    const remAccumulated = roundHalf(Math.max(0, entry.accumulated - sekkyuUsed));
    const isAccumulatedOver = sekkyuUsed > entry.accumulated;

    const grandTotal = roundHalf(entry.accumulated + entry.carryOver + entry.granted);
    const grandRem = roundHalf(Math.max(0, grandTotal - paidUsedTotal - sekkyuUsed));

    // 年5日取得義務（管理対象かつ今年度付与10日以上）
    const requiresFiveDays = entry.scope !== 'excluded' && entry.granted >= 10;
    const fiveDayRemaining = requiresFiveDays ? roundHalf(Math.max(0, 5 - paidUsedTotal)) : 0;
    const fiveDayMet = !requiresFiveDays || paidUsedTotal >= 5;

    const tooltipLines = [
      `${fiscalYear}年度 年休内訳（前年度繰越→今年度付与の順に消化）`,
      `前年度: ${formatLeaveDays(remCarryOver)}/${formatLeaveDays(entry.carryOver)}`,
      `今年度: ${formatLeaveDays(remGranted)}/${formatLeaveDays(entry.granted)}`,
      `積立: ${formatLeaveDays(remAccumulated)}/${formatLeaveDays(entry.accumulated)}`,
      `総数: ${formatLeaveDays(grandRem)}/${formatLeaveDays(grandTotal)}`,
      `年度取得計: ${formatLeaveDays(paidUsedTotal)}日${
        entry.initialUsedAdjustment > 0
          ? `（シフト ${formatLeaveDays(paidUsedFromSchedules)}日 ＋ 期初調整 ${formatLeaveDays(entry.initialUsedAdjustment)}日）`
          : ''
      }`,
    ];
    if (requiresFiveDays) {
      tooltipLines.push(
        fiveDayMet
          ? '年5日取得義務: 達成済'
          : `年5日取得義務: あと ${formatLeaveDays(fiveDayRemaining)}日`
      );
    }

    const specialStats = {};
    ['refresh', 'kango', 'einen', 'kekkon', 'travel', 'tokkyu'].forEach((k) => {
      const allowance = entry.specialAllowances?.[k] ?? null;
      const used = specialCounts[k] || 0;
      const hasAllowance = allowance !== null && allowance > 0;
      const rem = hasAllowance ? roundHalf(Math.max(0, allowance - used)) : 0;
      const isOver = hasAllowance ? used > allowance : false;
      const evs = specialEvents[k] || [];
      const datesStr = evs.map((ev) => `${ev.month}/${ev.day}${ev.days === 0.5 ? '(半)' : ''}`).join(', ');
      const labelMap = {
        refresh: 'リフレッシュ休暇',
        kango: '子の看護休暇',
        einen: '永年休',
        kekkon: '結婚休暇',
        travel: '旅行休暇',
        tokkyu: 'その他特休',
      };
      const title = labelMap[k] || k;
      const tooltip = hasAllowance
        ? `${title}: 残 ${formatLeaveDays(rem)}日 / 付与 ${formatLeaveDays(allowance)}日（取得 ${formatLeaveDays(used)}日${datesStr ? `：${datesStr}` : ''}）${isOver ? ` ※${formatLeaveDays(used - allowance)}日超過` : ''}`
        : `${title}: 取得 ${formatLeaveDays(used)}日${datesStr ? `（${datesStr}）` : ''}（付与枠未設定）`;
      specialStats[k] = {
        key: k,
        allowance,
        used,
        rem,
        isOver,
        hasAllowance,
        shouldShowBadge: entry.scope !== 'excluded' && (hasAllowance || used > 0),
        tooltip,
      };
    });

    byStaff[staff.id] = {
      staffId: staff.id,
      entry,
      monthlyPaidEvents,
      monthlyPaidCells,
      monthlyPaidTotals,
      monthlyDesignatedEvents,
      monthlyDesignatedCells,
      monthlyDesignatedTotals,
      monthlyHolidayOffEvents,
      monthlyHolidayOffCells,
      monthlyHolidayOffTotals,
      monthlySundayFurikyuEarned,
      monthHasScheduleData,
      paidUsedFromSchedules,
      paidUsedTotal,
      remCarryOver,
      remGranted,
      regularTotal,
      regularRem,
      isRegularOver,
      sekkyuUsed,
      remAccumulated,
      isAccumulatedOver,
      grandTotal,
      grandRem,
      requiresFiveDays,
      fiveDayRemaining,
      fiveDayMet,
      specialEvents,
      specialCounts,
      specialStats,
      combinedTokkyuEvents,
      tooltip: tooltipLines.join('\n'),
    };
  });

  return {
    fiscalYear,
    fyMonths,
    monthlyOffQuotas,
    byStaff,
  };
};

const LEAVE_THEME_PALETTES = {
  gray: {
    headerBtn: 'bg-gray-100 hover:bg-gray-200 text-gray-700 border-gray-300',
    modalHeader: 'bg-gray-100 border-gray-300',
    iconText: 'text-gray-700',
    yearBoxBorder: 'border-gray-300',
    yearBtnHover: 'hover:bg-gray-100',
    yearText: 'text-gray-900',
    loadingText: 'text-gray-700',
    tabWrapperBorder: 'border-gray-300',
    tabActive: 'bg-gray-700 text-white shadow-xs',
    tabInactiveHover: 'hover:bg-gray-100',
    closeBtnHover: 'hover:bg-gray-200',
    printAllBtn: 'bg-gray-700 hover:bg-gray-800',
    staffHoverText: 'group-hover:text-gray-900',
    personalBar: 'bg-gray-100/70 border-gray-200',
    personalBtn: 'text-gray-700 hover:bg-gray-100',
    personalSubText: 'text-gray-500',
    personalInnerBorder: 'border-gray-200',
  },
  pink: {
    headerBtn: 'bg-pink-50 hover:bg-pink-100 text-pink-700 border-pink-300',
    modalHeader: 'bg-pink-50 border-pink-200',
    iconText: 'text-pink-600',
    yearBoxBorder: 'border-pink-300',
    yearBtnHover: 'hover:bg-pink-50',
    yearText: 'text-pink-900',
    loadingText: 'text-pink-700',
    tabWrapperBorder: 'border-pink-200',
    tabActive: 'bg-pink-600 text-white shadow-xs',
    tabInactiveHover: 'hover:bg-pink-50',
    closeBtnHover: 'hover:bg-pink-100',
    printAllBtn: 'bg-pink-600 hover:bg-pink-700',
    staffHoverText: 'group-hover:text-pink-700',
    personalBar: 'bg-pink-50/50 border-pink-100',
    personalBtn: 'text-pink-800 hover:bg-pink-50',
    personalSubText: 'text-pink-700/80',
    personalInnerBorder: 'border-pink-100',
  },
  red: {
    headerBtn: 'bg-red-50 hover:bg-red-100 text-red-700 border-red-300',
    modalHeader: 'bg-red-50 border-red-200',
    iconText: 'text-red-700',
    yearBoxBorder: 'border-red-300',
    yearBtnHover: 'hover:bg-red-50',
    yearText: 'text-red-900',
    loadingText: 'text-red-700',
    tabWrapperBorder: 'border-red-200',
    tabActive: 'bg-red-600 text-white shadow-xs',
    tabInactiveHover: 'hover:bg-red-50',
    closeBtnHover: 'hover:bg-red-100',
    printAllBtn: 'bg-red-600 hover:bg-red-700',
    staffHoverText: 'group-hover:text-red-700',
    personalBar: 'bg-red-50/50 border-red-100',
    personalBtn: 'text-red-800 hover:bg-red-50',
    personalSubText: 'text-red-700/80',
    personalInnerBorder: 'border-red-100',
  },
  rose: {
    headerBtn: 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-300',
    modalHeader: 'bg-rose-50 border-rose-200',
    iconText: 'text-rose-700',
    yearBoxBorder: 'border-rose-300',
    yearBtnHover: 'hover:bg-rose-50',
    yearText: 'text-rose-900',
    loadingText: 'text-rose-700',
    tabWrapperBorder: 'border-rose-200',
    tabActive: 'bg-rose-600 text-white shadow-xs',
    tabInactiveHover: 'hover:bg-rose-50',
    closeBtnHover: 'hover:bg-rose-100',
    printAllBtn: 'bg-rose-600 hover:bg-rose-700',
    staffHoverText: 'group-hover:text-rose-700',
    personalBar: 'bg-rose-50/50 border-rose-100',
    personalBtn: 'text-rose-800 hover:bg-rose-50',
    personalSubText: 'text-rose-700/80',
    personalInnerBorder: 'border-rose-100',
  },
  blue: {
    headerBtn: 'bg-blue-50 hover:bg-blue-100 text-blue-700 border-blue-300',
    modalHeader: 'bg-blue-50 border-blue-200',
    iconText: 'text-blue-700',
    yearBoxBorder: 'border-blue-300',
    yearBtnHover: 'hover:bg-blue-50',
    yearText: 'text-blue-900',
    loadingText: 'text-blue-700',
    tabWrapperBorder: 'border-blue-200',
    tabActive: 'bg-blue-600 text-white shadow-xs',
    tabInactiveHover: 'hover:bg-blue-50',
    closeBtnHover: 'hover:bg-blue-100',
    printAllBtn: 'bg-blue-600 hover:bg-blue-700',
    staffHoverText: 'group-hover:text-blue-700',
    personalBar: 'bg-blue-50/50 border-blue-100',
    personalBtn: 'text-blue-800 hover:bg-blue-50',
    personalSubText: 'text-blue-700/80',
    personalInnerBorder: 'border-blue-100',
  },
  green: {
    headerBtn: 'bg-green-50 hover:bg-green-100 text-green-700 border-green-300',
    modalHeader: 'bg-green-50 border-green-200',
    iconText: 'text-green-700',
    yearBoxBorder: 'border-green-300',
    yearBtnHover: 'hover:bg-green-50',
    yearText: 'text-green-900',
    loadingText: 'text-green-700',
    tabWrapperBorder: 'border-green-200',
    tabActive: 'bg-green-600 text-white shadow-xs',
    tabInactiveHover: 'hover:bg-green-50',
    closeBtnHover: 'hover:bg-green-100',
    printAllBtn: 'bg-green-600 hover:bg-green-700',
    staffHoverText: 'group-hover:text-green-700',
    personalBar: 'bg-green-50/50 border-green-100',
    personalBtn: 'text-green-800 hover:bg-green-50',
    personalSubText: 'text-green-700/80',
    personalInnerBorder: 'border-green-100',
  },
  yellow: {
    headerBtn: 'bg-yellow-50 hover:bg-yellow-100 text-yellow-800 border-yellow-300',
    modalHeader: 'bg-yellow-50 border-yellow-200',
    iconText: 'text-yellow-700',
    yearBoxBorder: 'border-yellow-300',
    yearBtnHover: 'hover:bg-yellow-50',
    yearText: 'text-yellow-900',
    loadingText: 'text-yellow-700',
    tabWrapperBorder: 'border-yellow-200',
    tabActive: 'bg-yellow-600 text-white shadow-xs',
    tabInactiveHover: 'hover:bg-yellow-50',
    closeBtnHover: 'hover:bg-yellow-100',
    printAllBtn: 'bg-yellow-600 hover:bg-yellow-700',
    staffHoverText: 'group-hover:text-yellow-800',
    personalBar: 'bg-yellow-50/50 border-yellow-100',
    personalBtn: 'text-yellow-900 hover:bg-yellow-50',
    personalSubText: 'text-yellow-800/80',
    personalInnerBorder: 'border-yellow-100',
  },
  purple: {
    headerBtn: 'bg-purple-50 hover:bg-purple-100 text-purple-700 border-purple-300',
    modalHeader: 'bg-purple-50 border-purple-200',
    iconText: 'text-purple-700',
    yearBoxBorder: 'border-purple-300',
    yearBtnHover: 'hover:bg-purple-50',
    yearText: 'text-purple-900',
    loadingText: 'text-purple-700',
    tabWrapperBorder: 'border-purple-200',
    tabActive: 'bg-purple-600 text-white shadow-xs',
    tabInactiveHover: 'hover:bg-purple-50',
    closeBtnHover: 'hover:bg-purple-100',
    printAllBtn: 'bg-purple-600 hover:bg-purple-700',
    staffHoverText: 'group-hover:text-purple-700',
    personalBar: 'bg-purple-50/50 border-purple-100',
    personalBtn: 'text-purple-800 hover:bg-purple-50',
    personalSubText: 'text-purple-700/80',
    personalInnerBorder: 'border-purple-100',
  },
  orange: {
    headerBtn: 'bg-orange-50 hover:bg-orange-100 text-orange-700 border-orange-300',
    modalHeader: 'bg-orange-50 border-orange-200',
    iconText: 'text-orange-700',
    yearBoxBorder: 'border-orange-300',
    yearBtnHover: 'hover:bg-orange-50',
    yearText: 'text-orange-900',
    loadingText: 'text-orange-700',
    tabWrapperBorder: 'border-orange-200',
    tabActive: 'bg-orange-600 text-white shadow-xs',
    tabInactiveHover: 'hover:bg-orange-50',
    closeBtnHover: 'hover:bg-orange-100',
    printAllBtn: 'bg-orange-600 hover:bg-orange-700',
    staffHoverText: 'group-hover:text-orange-700',
    personalBar: 'bg-orange-50/50 border-orange-100',
    personalBtn: 'text-orange-800 hover:bg-orange-50',
    personalSubText: 'text-orange-700/80',
    personalInnerBorder: 'border-orange-100',
  },
  amber: {
    headerBtn: 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-300',
    modalHeader: 'bg-amber-50 border-amber-200',
    iconText: 'text-amber-700',
    yearBoxBorder: 'border-amber-300',
    yearBtnHover: 'hover:bg-amber-50',
    yearText: 'text-amber-900',
    loadingText: 'text-amber-700',
    tabWrapperBorder: 'border-amber-200',
    tabActive: 'bg-amber-600 text-white shadow-xs',
    tabInactiveHover: 'hover:bg-amber-50',
    closeBtnHover: 'hover:bg-amber-100',
    printAllBtn: 'bg-amber-600 hover:bg-amber-700',
    staffHoverText: 'group-hover:text-amber-800',
    personalBar: 'bg-amber-50/50 border-amber-100',
    personalBtn: 'text-amber-900 hover:bg-amber-50',
    personalSubText: 'text-amber-800/80',
    personalInnerBorder: 'border-amber-100',
  },
  indigo: {
    headerBtn: 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-300',
    modalHeader: 'bg-indigo-50 border-indigo-200',
    iconText: 'text-indigo-700',
    yearBoxBorder: 'border-indigo-300',
    yearBtnHover: 'hover:bg-indigo-50',
    yearText: 'text-indigo-900',
    loadingText: 'text-indigo-700',
    tabWrapperBorder: 'border-indigo-200',
    tabActive: 'bg-indigo-600 text-white shadow-xs',
    tabInactiveHover: 'hover:bg-indigo-50',
    closeBtnHover: 'hover:bg-indigo-100',
    printAllBtn: 'bg-indigo-600 hover:bg-indigo-700',
    staffHoverText: 'group-hover:text-indigo-700',
    personalBar: 'bg-indigo-50/50 border-indigo-100',
    personalBtn: 'text-indigo-800 hover:bg-indigo-50',
    personalSubText: 'text-indigo-700/80',
    personalInnerBorder: 'border-indigo-100',
  },
  teal: {
    headerBtn: 'bg-teal-50 hover:bg-teal-100 text-teal-700 border-teal-300',
    modalHeader: 'bg-teal-50 border-teal-200',
    iconText: 'text-teal-700',
    yearBoxBorder: 'border-teal-300',
    yearBtnHover: 'hover:bg-teal-50',
    yearText: 'text-teal-900',
    loadingText: 'text-teal-700',
    tabWrapperBorder: 'border-teal-200',
    tabActive: 'bg-teal-600 text-white shadow-xs',
    tabInactiveHover: 'hover:bg-teal-50',
    closeBtnHover: 'hover:bg-teal-100',
    printAllBtn: 'bg-teal-600 hover:bg-teal-700',
    staffHoverText: 'group-hover:text-teal-700',
    personalBar: 'bg-teal-50/50 border-teal-100',
    personalBtn: 'text-teal-800 hover:bg-teal-50',
    personalSubText: 'text-teal-700/80',
    personalInnerBorder: 'border-teal-100',
  },
  sky: {
    headerBtn: 'bg-sky-50 hover:bg-sky-100 text-sky-700 border-sky-300',
    modalHeader: 'bg-sky-50 border-sky-200',
    iconText: 'text-sky-700',
    yearBoxBorder: 'border-sky-300',
    yearBtnHover: 'hover:bg-sky-50',
    yearText: 'text-sky-900',
    loadingText: 'text-sky-700',
    tabWrapperBorder: 'border-sky-200',
    tabActive: 'bg-sky-600 text-white shadow-xs',
    tabInactiveHover: 'hover:bg-sky-50',
    closeBtnHover: 'hover:bg-sky-100',
    printAllBtn: 'bg-sky-600 hover:bg-sky-700',
    staffHoverText: 'group-hover:text-sky-700',
    personalBar: 'bg-sky-50/50 border-sky-100',
    personalBtn: 'text-sky-800 hover:bg-sky-50',
    personalSubText: 'text-sky-700/80',
    personalInnerBorder: 'border-sky-100',
  },
  emerald: {
    headerBtn: 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-300',
    modalHeader: 'bg-emerald-50 border-emerald-200',
    iconText: 'text-emerald-700',
    yearBoxBorder: 'border-emerald-300',
    yearBtnHover: 'hover:bg-emerald-50',
    yearText: 'text-emerald-900',
    loadingText: 'text-emerald-700',
    tabWrapperBorder: 'border-emerald-200',
    tabActive: 'bg-emerald-600 text-white shadow-xs',
    tabInactiveHover: 'hover:bg-emerald-50',
    closeBtnHover: 'hover:bg-emerald-100',
    printAllBtn: 'bg-emerald-600 hover:bg-emerald-700',
    staffHoverText: 'group-hover:text-emerald-700',
    personalBar: 'bg-emerald-50/40 border-emerald-100',
    personalBtn: 'text-emerald-800 hover:bg-emerald-50/90',
    personalSubText: 'text-emerald-700/80',
    personalInnerBorder: 'border-emerald-100/80',
  },
};

/**
 * 「休み」カテゴリの設定色から年間休暇管理簿の基本カラーテーマを解決する
 */
export const resolveLeaveThemeByOffCategory = (categoryDefs = {}) => {
  const offCat =
    categoryDefs?.off ||
    Object.values(categoryDefs || {}).find(
      (c) => c && (c.kind === 'off' || c.id === 'off' || String(c.label || '').includes('休み'))
    ) ||
    null;
  const colorStr = String(offCat?.color || '');
  const matches = colorStr.match(/\b(?:bg|text)-([a-z]+)-\d+\b/g) || [];
  for (const cls of matches) {
    const hue = cls.split('-')[1];
    if (hue && LEAVE_THEME_PALETTES[hue]) {
      return LEAVE_THEME_PALETTES[hue];
    }
  }
  return LEAVE_THEME_PALETTES.gray;
};
