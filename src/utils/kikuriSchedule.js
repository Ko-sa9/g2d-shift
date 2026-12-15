// 木クリ月間勤務表（週ブロック表・A4縦印刷）用の純粋計算ヘルパー

const normalizeAscii = (val) =>
  String(val || '')
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, (s) => String.fromCharCode(s.charCodeAt(0) - 0xfee0))
    .trim()
    .toUpperCase();

/**
 * 木クリ出勤シフトの並び順グループを返す
 * 0: I（木2等・上段）
 * 1: K（木日・下段）
 * 2: O（木半・下段）
 */
export const getKikuriShiftSortRank = (shiftDef) => {
  if (!shiftDef) return 0;
  const code = normalizeAscii(shiftDef.code);
  const label = normalizeAscii(shiftDef.label);
  const slot = String(shiftDef.shiftSlot || '').trim();
  if (code === 'O' || label === 'O' || label.includes('木半') || slot === 'half') return 2;
  if (code === 'K' || label === 'K' || label.includes('木日') || slot === 'day') return 1;
  return 0;
};

/**
 * 指定年月の月曜始まり週ブロック配列（各週7日: null または 1..daysInMonth）を生成
 */
export const buildMondayFirstWeeks = (year, month) => {
  const daysInMonth = new Date(year, month, 0).getDate();
  const firstDowSunFirst = new Date(year, month - 1, 1).getDay(); // 0=日..6=土
  const firstDowMonFirst = (firstDowSunFirst + 6) % 7; // 0=月..6=日
  const cells = [];
  for (let i = 0; i < firstDowMonFirst; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);

  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7));
  }
  return weeks;
};

/**
 * 指定日の木クリ出勤メンバーを抽出・整列（上段: I等 / 下段: K, O / 同一区分内は職員設定順）
 */
export const getKikuriDayMembers = ({
  day,
  staffList = [],
  shiftData = {},
  taskData = {},
  shiftDefs = {},
  categoryDefs = {},
  isKikuriCategoryFn,
}) => {
  if (!day) return [];
  const members = [];
  staffList.forEach((staff, staffOrderIdx) => {
    const shiftCode = shiftData?.[staff.id]?.[day];
    if (!shiftCode) return;
    const shiftDef = shiftDefs?.[shiftCode];
    if (!shiftDef) return;
    const effType = shiftDef.type || (categoryDefs?.[shiftDef.category]?.kind === 'role' ? 'task' : 'shift');
    if (effType !== 'shift') return;
    const cat = categoryDefs?.[shiftDef.category];
    const isKikuri =
      typeof isKikuriCategoryFn === 'function'
        ? isKikuriCategoryFn(cat)
        : Boolean(cat && (cat.id === 'kikuri' || String(cat.label || '').includes('木クリ')));
    if (!isKikuri) return;

    const taskCode = taskData?.[staff.id]?.[day] || '';
    const taskDef = taskCode ? shiftDefs?.[taskCode] || null : null;
    members.push({
      staff,
      staffOrderIdx,
      shiftCode,
      shiftDef,
      sortRank: getKikuriShiftSortRank(shiftDef),
      taskCode,
      taskDef,
      taskLabel: taskDef ? taskDef.label : taskCode,
    });
  });

  members.sort((a, b) => {
    if (a.sortRank !== b.sortRank) return a.sortRank - b.sortRank;
    return a.staffOrderIdx - b.staffOrderIdx;
  });
  return members;
};
