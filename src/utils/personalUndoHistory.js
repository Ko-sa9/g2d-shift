/**
 * 管理者ごとの自分専用・セル差分ベース Undo / Redo ユーティリティ
 * - 他の管理者が同時編集した別セルを一切消さずに、自分の操作で変更したセルだけを戻す・進める
 * - 同じセルが後から他の管理者によって変更されていた場合は競合として検出する
 */

export const MAX_PERSONAL_UNDO_ENTRIES = 50;

const cloneVal = (val) => {
  if (val === undefined || val === null) return null;
  if (typeof val !== 'object') return val;
  return JSON.parse(JSON.stringify(val));
};

const normalizeCellState = (snap, staffId, dayKey) => {
  const s = snap?.shifts?.[staffId]?.[dayKey] ?? null;
  const t = snap?.tasks?.[staffId]?.[dayKey] ?? null;
  const ui = snap?.userInputs?.[staffId]?.[dayKey] ?? null;
  const b = Boolean(snap?.bells?.[staffId]?.[dayKey]);
  const l = Boolean(snap?.leaders?.[staffId]?.[dayKey]);
  const hm = snap?.halfDayModes?.[staffId]?.[dayKey] ?? null;
  return {
    shift: s || null,
    task: t || null,
    userInput: ui ? cloneVal(ui) : null,
    bell: b,
    leader: l,
    halfDayMode: hm || null,
  };
};

const stableCellSignature = (cell) => {
  if (!cell) return '';
  const ui = cell.userInput;
  let normalizedUi = null;
  if (ui && typeof ui === 'object') {
    const sorted = {};
    Object.keys(ui)
      .sort()
      .forEach((k) => {
        if (ui[k] !== undefined) sorted[k] = ui[k];
      });
    normalizedUi = sorted;
  } else if (ui !== null && ui !== undefined) {
    normalizedUi = ui;
  }
  return JSON.stringify({
    shift: cell.shift || null,
    task: cell.task || null,
    userInput: normalizedUi,
    bell: Boolean(cell.bell),
    leader: Boolean(cell.leader),
    halfDayMode: cell.halfDayMode || null,
  });
};

export const isSameCellState = (a, b) => stableCellSignature(a) === stableCellSignature(b);

const collectAllCellKeys = (snap) => {
  const map = new Map(); // staffId -> Set(dayKey)
  if (!snap || typeof snap !== 'object') return map;
  const fields = ['shifts', 'tasks', 'userInputs', 'bells', 'leaders', 'halfDayModes'];
  fields.forEach((field) => {
    const obj = snap[field];
    if (!obj || typeof obj !== 'object') return;
    Object.entries(obj).forEach(([sid, dayMap]) => {
      if (!dayMap || typeof dayMap !== 'object') return;
      if (!map.has(sid)) map.set(sid, new Set());
      const dSet = map.get(sid);
      Object.keys(dayMap).forEach((d) => dSet.add(String(d)));
    });
  });
  return map;
};

/**
 * 2つのスケジュールスナップショット間のセル単位の差分を抽出
 */
export const computeScheduleCellDiffs = (beforeSnap, afterSnap) => {
  const keysA = collectAllCellKeys(beforeSnap);
  const keysB = collectAllCellKeys(afterSnap);
  const allStaffIds = new Set([...keysA.keys(), ...keysB.keys()]);

  const diffs = [];
  allStaffIds.forEach((staffId) => {
    const days = new Set([
      ...(keysA.get(staffId) || []),
      ...(keysB.get(staffId) || []),
    ]);
    const sortedDays = Array.from(days).sort((a, b) => Number(a) - Number(b));
    sortedDays.forEach((dayKey) => {
      const before = normalizeCellState(beforeSnap, staffId, dayKey);
      const after = normalizeCellState(afterSnap, staffId, dayKey);
      if (!isSameCellState(before, after)) {
        diffs.push({
          staffId: String(staffId),
          day: String(dayKey),
          before,
          after,
        });
      }
    });
  });
  return diffs;
};

/**
 * 個人アカウント管理者は職員ID、共通パスワード管理者はブラウザセッションIDで操作者を識別
 */
export const buildPersonalHistoryOwnerKey = (appUser, browserSessionId) => {
  if (!appUser || appUser.role !== 'admin') return '';
  if (appUser.authSource === 'staff' && appUser.id) {
    return `staff:${String(appUser.id)}`;
  }
  return `browser:${String(browserSessionId || 'default')}`;
};

/**
 * 自分専用のセッション履歴スタックに1操作を追加
 */
export const pushPersonalHistoryEntry = (stack, entry) => {
  const past = Array.isArray(stack?.past) ? stack.past : [];
  if (!entry || !Array.isArray(entry.cellDiffs) || entry.cellDiffs.length === 0) {
    return {
      past,
      future: Array.isArray(stack?.future) ? stack.future : [],
    };
  }
  return {
    past: [...past, entry].slice(-MAX_PERSONAL_UNDO_ENTRIES),
    future: [],
  };
};

/**
 * 対象セル群を戻す/進める前に、他管理者等によって後から上書きされた競合セルを検出
 * - direction === 'undo': 現在セルが diff.after と一致していなければ競合
 * - direction === 'redo': 現在セルが diff.before と一致していなければ競合
 */
export const detectPersonalHistoryConflicts = (currentSnap, cellDiffs = [], direction = 'undo') => {
  const conflicts = [];
  (cellDiffs || []).forEach((diff) => {
    const currentCell = normalizeCellState(currentSnap, diff.staffId, diff.day);
    const expectedCell = direction === 'redo' ? diff.before : diff.after;
    if (!isSameCellState(currentCell, expectedCell)) {
      conflicts.push({
        staffId: diff.staffId,
        day: diff.day,
        currentCell,
        expectedCell,
        targetCell: direction === 'redo' ? diff.after : diff.before,
      });
    }
  });
  return conflicts;
};

/**
 * 現在のスナップショットに対し、自分が変更したセル差分だけをピンポイントで適用
 * （他の管理者が同時編集した別セルは一切変更せずそのまま維持）
 */
export const applyPersonalCellDiffs = (currentSnap, cellDiffs = [], direction = 'undo') => {
  const next = {
    shifts: cloneVal(currentSnap?.shifts || {}) || {},
    tasks: cloneVal(currentSnap?.tasks || {}) || {},
    userInputs: cloneVal(currentSnap?.userInputs || {}) || {},
    bells: cloneVal(currentSnap?.bells || {}) || {},
    leaders: cloneVal(currentSnap?.leaders || {}) || {},
    halfDayModes: cloneVal(currentSnap?.halfDayModes || {}) || {},
  };

  const setOrDelete = (rootObj, sid, dayKey, value) => {
    const hasVal = value !== null && value !== undefined && value !== false && value !== '';
    if (hasVal) {
      if (!rootObj[sid] || typeof rootObj[sid] !== 'object') rootObj[sid] = {};
      rootObj[sid][dayKey] = cloneVal(value);
    } else if (rootObj[sid] && typeof rootObj[sid] === 'object') {
      delete rootObj[sid][dayKey];
      if (Object.keys(rootObj[sid]).length === 0) {
        delete rootObj[sid];
      }
    }
  };

  (cellDiffs || []).forEach((diff) => {
    const target = direction === 'redo' ? diff.after : diff.before;
    const sid = String(diff.staffId);
    const dayKey = String(diff.day);
    setOrDelete(next.shifts, sid, dayKey, target.shift);
    setOrDelete(next.tasks, sid, dayKey, target.task);
    setOrDelete(next.userInputs, sid, dayKey, target.userInput);
    setOrDelete(next.bells, sid, dayKey, target.bell ? true : false);
    setOrDelete(next.leaders, sid, dayKey, target.leader ? true : false);
    setOrDelete(next.halfDayModes, sid, dayKey, target.halfDayMode);
  });

  return next;
};
