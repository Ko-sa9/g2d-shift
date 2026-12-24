/**
 * 全体勤務表の右側「説明（凡例）」列のデータ生成ユーティリティ（表示専用・集計/AIロジック非干渉）
 */

export const DEFAULT_ROLE_LEGEND_DESCRIPTIONS = {
  A: '1クール待機',
  P: '2クール待機',
  N: '3クール待機',
  B: 'ベッド配置',
  K: '機械番',
  task_A: '1クール待機',
  task_P: '2クール待機',
  task_N: '3クール待機',
  task_B: 'ベッド配置',
  task_K: '機械番',
};

const FALLBACK_WORK_SLOT_META = {
  cool3: { label: '3クール', badgeClass: 'bg-indigo-100 text-indigo-700 border-indigo-200' },
  cool2: { label: '2クール', badgeClass: 'bg-sky-100 text-sky-700 border-sky-200' },
  day: { label: '日勤', badgeClass: 'bg-emerald-100 text-emerald-700 border-emerald-200' },
  half: { label: '半日', badgeClass: 'bg-purple-100 text-purple-700 border-purple-200' },
  other: { label: 'その他', badgeClass: 'bg-gray-100 text-gray-600 border-gray-200' },
};

/**
 * "07:50" -> "7:50" のように時刻の先頭ゼロのみ取り除く
 */
export const formatClockWithoutLeadingZero = (raw) => {
  const s = String(raw || '').trim();
  if (!s) return '';
  const m = s.match(/^0?(\d{1,2}):(\d{2})$/);
  if (!m) return s;
  return `${Number(m[1])}:${m[2]}`;
};

/**
 * シフト定義から凡例用の勤務時間文字列を生成（例: "7:50~22:00", "13:30~", 未設定時は ""）
 */
export const formatLegendShiftTime = (shiftDef) => {
  if (!shiftDef) return '';
  const start = formatClockWithoutLeadingZero(shiftDef.startTime);
  const end = formatClockWithoutLeadingZero(shiftDef.endTime);
  if (start && end) return `${start}~${end}`;
  if (start) return `${start}~`;
  if (end) return `~${end}`;

  const fallbackTime = String(shiftDef.time || '').trim();
  if (!fallbackTime) return '';
  const rangeMatch = fallbackTime.match(/^(\d{1,2}:\d{2})\s*[-~〜]\s*(\d{1,2}:\d{2})?$/);
  if (rangeMatch) {
    const fStart = formatClockWithoutLeadingZero(rangeMatch[1]);
    const fEnd = formatClockWithoutLeadingZero(rangeMatch[2]);
    return fEnd ? `${fStart}~${fEnd}` : `${fStart}~`;
  }
  return '';
};

/**
 * 役割（タスク）の凡例用説明文を解決
 * - 明示的に string が保存されていれば（空文字含む）その値を採用（空文字＝凡例非表示）
 * - 未設定（undefined / null）の既存データのみ既定値（A/P/N/B/K）にフォールバック
 */
export const resolveRoleLegendDescription = (taskDef) => {
  if (!taskDef) return '';
  if (typeof taskDef.legendDescription === 'string') {
    return taskDef.legendDescription.trim();
  }
  const byLabel = DEFAULT_ROLE_LEGEND_DESCRIPTIONS[String(taskDef.label || '').trim()];
  if (byLabel) return byLabel;
  const byCode = DEFAULT_ROLE_LEGEND_DESCRIPTIONS[String(taskDef.code || '').trim()];
  return byCode || '';
};

/**
 * カテゴリ設定の並び順で、各施設・ME室のシフト表示名と勤務時間をグループ化して返す
 */
export const buildFacilityShiftLegendGroups = ({
  shiftDefs = {},
  categoryDefs = {},
  resolveCategoryKind,
  getEffectiveShiftType,
  resolveShiftWorkSlot,
  getShiftWorkSlotMeta,
}) => {
  const getKind = (cat) =>
    typeof resolveCategoryKind === 'function' ? resolveCategoryKind(cat) : cat?.kind || 'facility';
  const getEffType = (shift) =>
    typeof getEffectiveShiftType === 'function'
      ? getEffectiveShiftType(shift, categoryDefs)
      : shift?.type || 'shift';
  const getSlotVal = (shift) => {
    if (typeof resolveShiftWorkSlot === 'function') {
      return resolveShiftWorkSlot(shift, categoryDefs);
    }
    if (!shift?.shiftSlot) return null;
    return shift.shiftSlot === 'cool1' ? 'day' : shift.shiftSlot;
  };
  const getSlotMeta = (slotVal) => {
    if (!slotVal) return null;
    if (typeof getShiftWorkSlotMeta === 'function') {
      return getShiftWorkSlotMeta(slotVal);
    }
    return FALLBACK_WORK_SLOT_META[slotVal] || FALLBACK_WORK_SLOT_META.other;
  };

  const targetCats = Object.values(categoryDefs)
    .filter((cat) => {
      if (!cat) return false;
      const k = getKind(cat);
      return k === 'facility' || k === 'me';
    })
    .sort((a, b) => (a.order ?? 99) - (b.order ?? 99));

  const allShifts = Object.values(shiftDefs)
    .filter((s) => s && getEffType(s) === 'shift' && !s.hideLabelOnGrid)
    .sort((a, b) => {
      const oa = a.order ?? 999;
      const ob = b.order ?? 999;
      if (oa !== ob) return oa - ob;
      return String(a.code || '').localeCompare(String(b.code || ''));
    });

  return targetCats
    .map((cat) => {
      const items = allShifts
        .filter((s) => s.category === cat.id)
        .map((s) => {
          const slotVal = getSlotVal(s);
          const slotMeta = getSlotMeta(slotVal);
          return {
            code: s.code,
            label: String(s.label || s.code || '').trim(),
            slotValue: slotVal || '',
            slotLabel: slotMeta?.label || '',
            slotBadgeClass: slotMeta?.badgeClass || FALLBACK_WORK_SLOT_META.other.badgeClass,
            timeText: formatLegendShiftTime(s),
            textClass: s.text || 'text-gray-800',
          };
        })
        .filter((item) => item.label);
      return {
        id: cat.id,
        label: cat.label,
        colorClass: cat.color || 'bg-gray-100 text-gray-800',
        items,
      };
    })
    .filter((g) => g.items.length > 0);
};

/**
 * 説明が設定されている役割（タスク）のみ凡例リストとして返す
 */
export const buildRoleLegendItems = ({
  shiftDefs = {},
  categoryDefs = {},
  getEffectiveShiftType,
}) => {
  const getEffType = (shift) =>
    typeof getEffectiveShiftType === 'function'
      ? getEffectiveShiftType(shift, categoryDefs)
      : shift?.type || 'shift';

  return Object.values(shiftDefs)
    .filter((s) => s && getEffType(s) === 'task')
    .sort((a, b) => {
      const oa = a.order ?? 999;
      const ob = b.order ?? 999;
      if (oa !== ob) return oa - ob;
      return String(a.code || '').localeCompare(String(b.code || ''));
    })
    .map((taskDef) => ({
      code: taskDef.code,
      label: String(taskDef.label || taskDef.code || '').trim(),
      description: resolveRoleLegendDescription(taskDef),
      textClass: taskDef.text || 'text-gray-800',
    }))
    .filter((item) => item.label && item.description);
};

/**
 * 全体表で実際に使用しているセル背景色の凡例項目を返す
 */
export const buildColorLegendItems = ({
  categoryDefs = {},
  resolveLightBgFromCategory,
}) => {
  const cats = Object.values(categoryDefs).filter(Boolean);
  const sakaCat = cats.find((c) => c.id === 'saka' || String(c.label || '').includes('坂'));
  const kimiCat = cats.find((c) => c.id === 'kimi' || String(c.label || '').includes('君'));

  const sakaBg =
    typeof resolveLightBgFromCategory === 'function' && sakaCat
      ? resolveLightBgFromCategory(null, sakaCat)
      : 'bg-blue-100';
  const kimiBg =
    typeof resolveLightBgFromCategory === 'function' && kimiCat
      ? resolveLightBgFromCategory(null, kimiCat)
      : 'bg-green-100';

  return [
    { id: 'saka_leader', label: '坂田リーダー', bgClass: sakaBg },
    { id: 'kimi_leader', label: '君津リーダー', bgClass: kimiBg },
    { id: 'me_leader', label: 'ME室リーダー', bgClass: 'bg-gray-200' },
    { id: 'urgent_bell', label: '緊急待機', bgClass: 'bg-orange-200' },
    { id: 'hhd_team', label: 'HHD班', bgClass: 'bg-yellow-100' },
  ];
};
