/**
 * 年間日曜待機番の交代（スワップ）および「元に戻ったときの交代表示解除」判定ロジック
 */

export const normalizeDayList = (days) => {
  if (!Array.isArray(days)) return [];
  return Array.from(
    new Set(days.map((d) => Number(d)).filter((n) => Number.isInteger(n) && n >= 1 && n <= 31))
  ).sort((a, b) => a - b);
};

export const sameDayList = (a, b) => {
  const na = normalizeDayList(a);
  const nb = normalizeDayList(b);
  if (na.length !== nb.length) return false;
  return na.every((v, idx) => v === nb[idx]);
};

export const cloneMonthDayMap = (map) => {
  const out = {};
  if (!map || typeof map !== 'object') return out;
  Object.entries(map).forEach(([sid, monthMap]) => {
    if (!monthMap || typeof monthMap !== 'object') return;
    const mCopy = {};
    Object.entries(monthMap).forEach(([mKey, days]) => {
      if (Array.isArray(days)) {
        mCopy[String(mKey)] = normalizeDayList(days);
      }
    });
    if (Object.keys(mCopy).length > 0) {
      out[sid] = mCopy;
    }
  });
  return out;
};

/**
 * 既存の交代ノート文字列（例: "山田と交代（元:12,19）" / "山田と交代（元:なし）"）から元の配列を推定
 * 見つからない場合は null を返す
 */
export const parseOriginalDaysFromSwapNote = (noteText) => {
  const s = String(noteText || '').trim();
  if (!s) return null;
  const m = s.match(/（元:([^）]+)）/);
  if (!m) return null;
  const inner = m[1].trim();
  if (!inner || inner === 'なし') return [];
  const nums = inner
    .split(/[,、\s]+/)
    .map((v) => Number(v))
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 31);
  return normalizeDayList(nums);
};

const getBaseDays = (baseMap, staffId, mKey) => {
  if (!baseMap || !baseMap[staffId]) return undefined;
  if (!Object.prototype.hasOwnProperty.call(baseMap[staffId], mKey)) return undefined;
  return normalizeDayList(baseMap[staffId][mKey]);
};

const setBaseDays = (baseMap, staffId, mKey, days) => {
  if (!baseMap[staffId]) baseMap[staffId] = {};
  baseMap[staffId][mKey] = normalizeDayList(days);
};

const clearSwapNote = (notesMap, staffId, mKey) => {
  if (!notesMap[staffId]) return;
  const mCopy = { ...notesMap[staffId] };
  delete mCopy[mKey];
  if (Object.keys(mCopy).length > 0) {
    notesMap[staffId] = mCopy;
  } else {
    delete notesMap[staffId];
  }
};

const setSwapNote = (notesMap, staffId, mKey, text) => {
  notesMap[staffId] = { ...(notesMap[staffId] || {}), [mKey]: text };
};

/**
 * 年間待機番の交代（スワップ）を適用し、元に戻ったセルの「交代」表示を自動で解除する
 */
export const applyAnnualBellSwap = ({
  assignments = {},
  baseAssignments = {},
  swapNotes = {},
  src,
  dst,
  getStaffName = (id) => String(id || ''),
}) => {
  const nextAssignments = cloneMonthDayMap(assignments);
  const nextBase = cloneMonthDayMap(baseAssignments);
  const nextNotes = {};
  Object.entries(swapNotes || {}).forEach(([sid, mMap]) => {
    if (mMap && typeof mMap === 'object') {
      nextNotes[sid] = { ...mMap };
    }
  });

  if (!src || !dst || (src.staffId === dst.staffId && src.month === dst.month)) {
    return {
      changed: false,
      revertedAll: false,
      nextAssignments,
      nextBaseAssignments: nextBase,
      nextSwapNotes: nextNotes,
    };
  }

  const sKey = String(src.month);
  const dKey = String(dst.month);
  const srcDays = normalizeDayList(nextAssignments[src.staffId]?.[sKey]);
  const dstDays = normalizeDayList(nextAssignments[dst.staffId]?.[dKey]);

  if (srcDays.length === 0 && dstDays.length === 0) {
    return {
      changed: false,
      revertedAll: false,
      nextAssignments,
      nextBaseAssignments: nextBase,
      nextSwapNotes: nextNotes,
    };
  }

  // 1. 原本（baseAssignments）が未記録の影響セルを補完（既存データへの後方互換対応含む）
  const ensureBase = (sid, mKey, fallbackDays) => {
    if (getBaseDays(nextBase, sid, mKey) !== undefined) return;
    const existingNote = swapNotes?.[sid]?.[mKey] || '';
    const parsedFromNote = parseOriginalDaysFromSwapNote(existingNote);
    if (parsedFromNote !== null) {
      setBaseDays(nextBase, sid, mKey, parsedFromNote);
      return;
    }
    if (existingNote.includes('から交代')) {
      // 別月交代で相手から移ってきた既存セルは元が空だったとみなす
      setBaseDays(nextBase, sid, mKey, []);
      return;
    }
    setBaseDays(nextBase, sid, mKey, fallbackDays);
  };

  if (src.month === dst.month) {
    ensureBase(src.staffId, sKey, srcDays);
    ensureBase(dst.staffId, dKey, dstDays);
  } else {
    const srcNotePrev = swapNotes?.[src.staffId]?.[sKey] || '';
    const dstNotePrev = swapNotes?.[dst.staffId]?.[dKey] || '';
    ensureBase(src.staffId, sKey, srcDays);
    ensureBase(dst.staffId, dKey, dstDays);

    // 既存データで別月交代済み（"〇〇から交代"）だった枠を戻す場合、受け取り先（元の持ち主）の原本を補完
    const dstSKeyPrev = normalizeDayList(nextAssignments[dst.staffId]?.[sKey]);
    if (getBaseDays(nextBase, dst.staffId, sKey) === undefined) {
      if (srcNotePrev.includes('から交代') && dstSKeyPrev.length === 0) {
        setBaseDays(nextBase, dst.staffId, sKey, srcDays);
      } else {
        setBaseDays(nextBase, dst.staffId, sKey, dstSKeyPrev);
      }
    }
    const srcDKeyPrev = normalizeDayList(nextAssignments[src.staffId]?.[dKey]);
    if (getBaseDays(nextBase, src.staffId, dKey) === undefined) {
      if (dstNotePrev.includes('から交代') && srcDKeyPrev.length === 0) {
        setBaseDays(nextBase, src.staffId, dKey, dstDays);
      } else {
        setBaseDays(nextBase, src.staffId, dKey, srcDKeyPrev);
      }
    }
  }

  // 2. 割り当てを実際に交代
  if (src.month === dst.month) {
    if (!nextAssignments[src.staffId]) nextAssignments[src.staffId] = {};
    if (!nextAssignments[dst.staffId]) nextAssignments[dst.staffId] = {};
    if (dstDays.length > 0) nextAssignments[src.staffId][sKey] = dstDays;
    else delete nextAssignments[src.staffId][sKey];
    if (srcDays.length > 0) nextAssignments[dst.staffId][dKey] = srcDays;
    else delete nextAssignments[dst.staffId][dKey];
  } else {
    if (nextAssignments[src.staffId]) delete nextAssignments[src.staffId][sKey];
    if (nextAssignments[dst.staffId]) delete nextAssignments[dst.staffId][dKey];
    if (srcDays.length > 0) {
      if (!nextAssignments[dst.staffId]) nextAssignments[dst.staffId] = {};
      nextAssignments[dst.staffId][sKey] = normalizeDayList([
        ...(nextAssignments[dst.staffId][sKey] || []),
        ...srcDays,
      ]);
    }
    if (dstDays.length > 0) {
      if (!nextAssignments[src.staffId]) nextAssignments[src.staffId] = {};
      nextAssignments[src.staffId][dKey] = normalizeDayList([
        ...(nextAssignments[src.staffId][dKey] || []),
        ...dstDays,
      ]);
    }
  }

  // 空になった職員キーを掃除
  Object.keys(nextAssignments).forEach((sid) => {
    if (Object.keys(nextAssignments[sid] || {}).length === 0) {
      delete nextAssignments[sid];
    }
  });

  // 3. 影響セルごとに原本と比較し、元に戻っていれば交代ノートを削除、異なれば交代ノートを記録
  const srcName = getStaffName(src.staffId);
  const dstName = getStaffName(dst.staffId);
  const affectedCells =
    src.month === dst.month
      ? [
          { sid: src.staffId, mKey: sKey, partnerName: dstName, isSameMonth: true },
          { sid: dst.staffId, mKey: dKey, partnerName: srcName, isSameMonth: true },
        ]
      : [
          { sid: src.staffId, mKey: sKey, partnerName: dstName, isSameMonth: false },
          { sid: dst.staffId, mKey: dKey, partnerName: srcName, isSameMonth: false },
          { sid: dst.staffId, mKey: sKey, partnerName: srcName, isSameMonth: false },
          { sid: src.staffId, mKey: dKey, partnerName: dstName, isSameMonth: false },
        ];

  let revertedAll = true;
  affectedCells.forEach(({ sid, mKey, partnerName, isSameMonth }) => {
    const afterDays = normalizeDayList(nextAssignments[sid]?.[mKey]);
    const origDays = getBaseDays(nextBase, sid, mKey) ?? [];

    if (sameDayList(afterDays, origDays)) {
      clearSwapNote(nextNotes, sid, mKey);
      return;
    }

    revertedAll = false;
    if (afterDays.length === 0) {
      clearSwapNote(nextNotes, sid, mKey);
      return;
    }

    if (isSameMonth) {
      setSwapNote(nextNotes, sid, mKey, `${partnerName}と交代（元:${origDays.join(',') || 'なし'}）`);
    } else {
      setSwapNote(nextNotes, sid, mKey, `${partnerName}から交代`);
    }
  });

  return {
    changed: true,
    revertedAll,
    nextAssignments,
    nextBaseAssignments: nextBase,
    nextSwapNotes: nextNotes,
  };
};
