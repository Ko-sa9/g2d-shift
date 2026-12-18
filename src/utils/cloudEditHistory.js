// 管理者向けの月別変更履歴（Undo / Redo・状態移行）をクラウド（Firestore）で共有するためのユーティリティ
// ・目次ドキュメント（メタデータ配列のみ・軽量）とスナップショット本体ドキュメント（1件=1ドキュメント）を分離し、
//   Firestore の 1ドキュメント上限（1MB）を確実に回避する。

export const MAX_CLOUD_HISTORY_ENTRIES = 50;

export const createHistorySnapshotId = () =>
  `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

export const buildCloudSnapshotDocId = (scheduleId, snapshotId) =>
  `${String(scheduleId)}__${String(snapshotId)}`;

export const sanitizeHistoryActionMeta = (meta = {}) => {
  const src = meta && typeof meta === 'object' ? meta : {};
  const cleaned = {
    id: String(src.id || ''),
    label: String(src.label || 'シフト編集'),
    detail: String(src.detail || ''),
    timeStr: String(src.timeStr || ''),
    actorName: String(src.actorName || ''),
    actorScope: String(src.actorScope || ''),
    actorScopeLabel: String(src.actorScopeLabel || ''),
  };
  if (Array.isArray(src.touchedUserInputCells) && src.touchedUserInputCells.length > 0) {
    cleaned.touchedUserInputCells = src.touchedUserInputCells
      .filter((c) => c && c.staffId && c.day)
      .map((c) => ({
        staffId: String(c.staffId),
        day: Number(c.day),
        ...(c.field ? { field: String(c.field) } : {}),
      }));
  }
  return cleaned;
};

export const sanitizeCloudHistoryEntry = (entry) => {
  if (!entry || typeof entry !== 'object') return null;
  const snapshotId = String(entry.snapshotId || entry.actionMeta?.id || '').trim();
  if (!snapshotId) return null;
  return {
    snapshotId,
    actionMeta: sanitizeHistoryActionMeta({
      ...(entry.actionMeta || {}),
      id: entry.actionMeta?.id || snapshotId,
    }),
  };
};

export const sanitizeCloudHistoryDoc = (raw) => {
  if (!raw || typeof raw !== 'object') return { past: [], future: [] };
  const past = Array.isArray(raw.past)
    ? raw.past.map(sanitizeCloudHistoryEntry).filter(Boolean).slice(-MAX_CLOUD_HISTORY_ENTRIES)
    : [];
  const future = Array.isArray(raw.future)
    ? raw.future.map(sanitizeCloudHistoryEntry).filter(Boolean).slice(0, MAX_CLOUD_HISTORY_ENTRIES)
    : [];
  return { past, future };
};

export const collectHistorySnapshotIds = (history) => {
  const clean = sanitizeCloudHistoryDoc(history);
  const ids = new Set();
  clean.past.forEach((e) => ids.add(e.snapshotId));
  clean.future.forEach((e) => ids.add(e.snapshotId));
  return Array.from(ids);
};

/**
 * 新しい操作を履歴末尾に追加し、future と 50件超過分の削除対象 snapshotId を返す
 */
export const computePushHistoryState = (currentHistory, newEntry) => {
  const clean = sanitizeCloudHistoryDoc(currentHistory);
  const sanitizedEntry = sanitizeCloudHistoryEntry(newEntry);
  if (!sanitizedEntry) {
    return { nextHistory: clean, removedSnapshotIds: [] };
  }

  const combinedPast = [...clean.past, sanitizedEntry];
  const overflowPast =
    combinedPast.length > MAX_CLOUD_HISTORY_ENTRIES
      ? combinedPast.slice(0, combinedPast.length - MAX_CLOUD_HISTORY_ENTRIES)
      : [];
  const nextPast = combinedPast.slice(-MAX_CLOUD_HISTORY_ENTRIES);
  const nextHistory = { past: nextPast, future: [] };

  const activeIds = new Set(nextPast.map((e) => e.snapshotId));
  const removedSet = new Set();
  [...overflowPast, ...clean.future].forEach((e) => {
    if (e?.snapshotId && !activeIds.has(e.snapshotId)) {
      removedSet.add(e.snapshotId);
    }
  });

  return {
    nextHistory,
    removedSnapshotIds: Array.from(removedSet),
  };
};

/**
 * 1つ戻る（Undo）後の履歴配列と復元対象 snapshotId を計算する
 */
export const computeUndoHistoryState = (currentHistory, currentSnapshotId) => {
  const clean = sanitizeCloudHistoryDoc(currentHistory);
  if (clean.past.length === 0) return null;
  const lastEntry = clean.past[clean.past.length - 1];
  const nextPast = clean.past.slice(0, -1);
  const nextFutureRaw = [
    {
      snapshotId: String(currentSnapshotId),
      actionMeta: lastEntry.actionMeta,
    },
    ...clean.future,
  ];
  const overflowFuture =
    nextFutureRaw.length > MAX_CLOUD_HISTORY_ENTRIES
      ? nextFutureRaw.slice(MAX_CLOUD_HISTORY_ENTRIES)
      : [];
  const nextFuture = nextFutureRaw.slice(0, MAX_CLOUD_HISTORY_ENTRIES);
  const nextHistory = { past: nextPast, future: nextFuture };

  const activeIds = new Set(collectHistorySnapshotIds(nextHistory));
  const removedSnapshotIds = overflowFuture
    .map((e) => e.snapshotId)
    .filter((id) => id && id !== lastEntry.snapshotId && !activeIds.has(id));

  return {
    nextHistory,
    targetEntry: lastEntry,
    targetSnapshotId: lastEntry.snapshotId,
    skipCells: Array.isArray(lastEntry.actionMeta?.touchedUserInputCells)
      ? lastEntry.actionMeta.touchedUserInputCells
      : [],
    removedSnapshotIds,
  };
};

/**
 * 1つ進む（Redo）後の履歴配列と復元対象 snapshotId を計算する
 */
export const computeRedoHistoryState = (currentHistory, currentSnapshotId) => {
  const clean = sanitizeCloudHistoryDoc(currentHistory);
  if (clean.future.length === 0) return null;
  const nextEntry = clean.future[0];
  const nextPastRaw = [
    ...clean.past,
    {
      snapshotId: String(currentSnapshotId),
      actionMeta: nextEntry.actionMeta,
    },
  ];
  const overflowPast =
    nextPastRaw.length > MAX_CLOUD_HISTORY_ENTRIES
      ? nextPastRaw.slice(0, nextPastRaw.length - MAX_CLOUD_HISTORY_ENTRIES)
      : [];
  const nextPast = nextPastRaw.slice(-MAX_CLOUD_HISTORY_ENTRIES);
  const nextFuture = clean.future.slice(1);
  const nextHistory = { past: nextPast, future: nextFuture };

  const activeIds = new Set(collectHistorySnapshotIds(nextHistory));
  const removedSnapshotIds = overflowPast
    .map((e) => e.snapshotId)
    .filter((id) => id && id !== nextEntry.snapshotId && !activeIds.has(id));

  return {
    nextHistory,
    targetEntry: nextEntry,
    targetSnapshotId: nextEntry.snapshotId,
    skipCells: Array.isArray(nextEntry.actionMeta?.touchedUserInputCells)
      ? nextEntry.actionMeta.touchedUserInputCells
      : [],
    removedSnapshotIds,
  };
};

/**
 * 履歴一覧の任意ステップへ移行した後の履歴配列と復元対象 snapshotId を計算する
 */
export const computeJumpHistoryState = (currentHistory, targetStep, currentSnapshotId) => {
  const clean = sanitizeCloudHistoryDoc(currentHistory);
  const currentStep = clean.past.length;
  const totalActions = clean.past.length + clean.future.length;
  if (targetStep === currentStep || targetStep < 0 || targetStep > totalActions) return null;

  const allActions = [
    ...clean.past.map((p) => p.actionMeta),
    ...clean.future.map((f) => f.actionMeta),
  ];
  const allStateIds = [
    ...clean.past.map((p) => p.snapshotId),
    String(currentSnapshotId),
    ...clean.future.map((f) => f.snapshotId),
  ];

  const nextPast = Array.from({ length: targetStep }, (_, i) => ({
    snapshotId: allStateIds[i],
    actionMeta: allActions[i],
  }));
  const nextFuture = Array.from({ length: totalActions - targetStep }, (_, idx) => {
    const i = targetStep + idx;
    return {
      snapshotId: allStateIds[i + 1],
      actionMeta: allActions[i],
    };
  });

  const fromIdx = Math.min(currentStep, targetStep);
  const toIdx = Math.max(currentStep, targetStep);
  const skipCells = [];
  for (let i = fromIdx; i < toIdx; i++) {
    if (Array.isArray(allActions[i]?.touchedUserInputCells)) {
      skipCells.push(...allActions[i].touchedUserInputCells);
    }
  }

  return {
    nextHistory: { past: nextPast, future: nextFuture },
    targetSnapshotId: allStateIds[targetStep],
    skipCells,
    removedSnapshotIds: [],
  };
};
