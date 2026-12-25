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

/**
 * 勤務変更（交換）申請の承認に伴う日曜ベルの交換を年間日曜待機番予定データへ反映する
 * - 同日（例: 12日(日) ベルあり ⇔ ベルなし）: ベルの担当を相手へ移し「交代」表記を付与
 * - 別日（例: 12日(日) ベルあり ⇔ 19日(日) ベルあり）: 同月内の日曜ベル日付同士を入れ替え双方に「交代」表記を付与
 * - 元の原本割り当て（baseAssignments）に戻ったセルは「交代」表記を自動解除
 */
export const applyScheduleBellSwapToAnnualPlan = ({
  assignments = {},
  baseAssignments = {},
  swapNotes = {},
  month,
  requesterId,
  requesterDay,
  requesterHadBell,
  requesterDayIsSunday,
  targetStaffId,
  targetDay,
  targetHadBell,
  targetDayIsSunday,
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

  const mKey = String(Number(month));
  const d1 = Number(requesterDay);
  const d2 = Number(targetDay || requesterDay);
  const s1 = requesterId;
  const s2 = targetStaffId;

  if (!s1 || !s2 || s1 === s2 || !Number.isInteger(Number(month))) {
    return {
      changed: false,
      revertedAll: false,
      nextAssignments,
      nextBaseAssignments: nextBase,
      nextSwapNotes: nextNotes,
    };
  }

  const sameDay = d1 === d2;
  const move1To2 = Boolean(requesterDayIsSunday && requesterHadBell && !(sameDay && targetHadBell));
  const move2To1 = Boolean(targetDayIsSunday && targetHadBell && !(sameDay && requesterHadBell));

  if (!move1To2 && !move2To1) {
    return {
      changed: false,
      revertedAll: false,
      nextAssignments,
      nextBaseAssignments: nextBase,
      nextSwapNotes: nextNotes,
    };
  }

  // 1. 変更前状態の補完（年間表にまだ未登録でも、勤務表上で持っていた日曜ベルを原本として整合させる）
  const s1Before = normalizeDayList([
    ...(nextAssignments[s1]?.[mKey] || []),
    ...(move1To2 ? [d1] : []),
  ]);
  const s2Before = normalizeDayList([
    ...(nextAssignments[s2]?.[mKey] || []),
    ...(move2To1 ? [d2] : []),
  ]);

  const ensureBase = (sid, beforeDays) => {
    if (getBaseDays(nextBase, sid, mKey) !== undefined) return;
    const existingNote = swapNotes?.[sid]?.[mKey] || '';
    const parsedFromNote = parseOriginalDaysFromSwapNote(existingNote);
    if (parsedFromNote !== null) {
      setBaseDays(nextBase, sid, mKey, parsedFromNote);
      return;
    }
    if (existingNote.includes('から交代')) {
      setBaseDays(nextBase, sid, mKey, []);
      return;
    }
    setBaseDays(nextBase, sid, mKey, beforeDays);
  };

  ensureBase(s1, s1Before);
  ensureBase(s2, s2Before);

  // 2. 日曜ベルの日付を入れ替え／移動
  const s1AfterSet = new Set(s1Before);
  const s2AfterSet = new Set(s2Before);
  if (move1To2) {
    s1AfterSet.delete(d1);
    s2AfterSet.add(d1);
  }
  if (move2To1) {
    s2AfterSet.delete(d2);
    s1AfterSet.add(d2);
  }

  const s1After = normalizeDayList(Array.from(s1AfterSet));
  const s2After = normalizeDayList(Array.from(s2AfterSet));

  if (s1After.length > 0) {
    if (!nextAssignments[s1]) nextAssignments[s1] = {};
    nextAssignments[s1][mKey] = s1After;
  } else if (nextAssignments[s1]) {
    delete nextAssignments[s1][mKey];
    if (Object.keys(nextAssignments[s1]).length === 0) delete nextAssignments[s1];
  }

  if (s2After.length > 0) {
    if (!nextAssignments[s2]) nextAssignments[s2] = {};
    nextAssignments[s2][mKey] = s2After;
  } else if (nextAssignments[s2]) {
    delete nextAssignments[s2][mKey];
    if (Object.keys(nextAssignments[s2]).length === 0) delete nextAssignments[s2];
  }

  // 3. 原本と比較し、元に戻っていれば「交代」表記を削除、変わっていれば「交代」表記を付与
  const s1Name = getStaffName(s1);
  const s2Name = getStaffName(s2);
  let revertedAll = true;

  [
    { sid: s1, afterDays: s1After, partnerName: s2Name },
    { sid: s2, afterDays: s2After, partnerName: s1Name },
  ].forEach(({ sid, afterDays, partnerName }) => {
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
    setSwapNote(nextNotes, sid, mKey, `${partnerName}と交代（元:${origDays.join(',') || 'なし'}）`);
  });

  return {
    changed: true,
    revertedAll,
    nextAssignments,
    nextBaseAssignments: nextBase,
    nextSwapNotes: nextNotes,
  };
};

/**
 * 履歴の「戻る（Undo）／進む（Redo）／履歴ジャンプ」等で当月勤務表の日曜ベルが変わった際、
 * 年間日曜待機番予定表の当月分と「交代」表記を自動同期する（他月のデータは不変）
 */
export const syncMonthSundayBellsToAnnualPlan = ({
  assignments = {},
  baseAssignments = {},
  swapNotes = {},
  month,
  sundayDaysInMonth = [],
  prevBells = {},
  nextBells = {},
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

  const mKey = String(Number(month));
  const sundaySet = new Set(normalizeDayList(sundayDaysInMonth));
  if (!Number.isInteger(Number(month)) || sundaySet.size === 0) {
    return {
      changed: false,
      revertedAll: false,
      nextAssignments,
      nextBaseAssignments: nextBase,
      nextSwapNotes: nextNotes,
    };
  }

  const extractSundayBellMap = (bellsObj) => {
    const out = {};
    if (!bellsObj || typeof bellsObj !== 'object') return out;
    Object.entries(bellsObj).forEach(([sid, dayMap]) => {
      if (!dayMap || typeof dayMap !== 'object') return;
      const days = [];
      Object.entries(dayMap).forEach(([dStr, val]) => {
        const dNum = Number(dStr);
        if (val && sundaySet.has(dNum)) {
          days.push(dNum);
        }
      });
      if (days.length > 0) {
        out[sid] = normalizeDayList(days);
      }
    });
    return out;
  };

  const prevSunByStaff = extractSundayBellMap(prevBells);
  const nextSunByStaff = extractSundayBellMap(nextBells);

  const staffIdsInDiff = new Set([
    ...Object.keys(prevSunByStaff),
    ...Object.keys(nextSunByStaff),
  ]);
  const changedStaffIds = [];
  staffIdsInDiff.forEach((sid) => {
    if (!sameDayList(prevSunByStaff[sid] || [], nextSunByStaff[sid] || [])) {
      changedStaffIds.push(sid);
    }
  });

  if (changedStaffIds.length === 0) {
    return {
      changed: false,
      revertedAll: false,
      nextAssignments,
      nextBaseAssignments: nextBase,
      nextSwapNotes: nextNotes,
    };
  }

  // 原本（baseAssignments）が未記録の変更対象職員を補完
  changedStaffIds.forEach((sid) => {
    if (getBaseDays(nextBase, sid, mKey) !== undefined) return;
    const existingNote = swapNotes?.[sid]?.[mKey] || '';
    const parsedFromNote = parseOriginalDaysFromSwapNote(existingNote);
    if (parsedFromNote !== null) {
      setBaseDays(nextBase, sid, mKey, parsedFromNote);
      return;
    }
    if (existingNote.includes('から交代')) {
      setBaseDays(nextBase, sid, mKey, []);
      return;
    }
    const existingAnnualDays = normalizeDayList(nextAssignments[sid]?.[mKey]);
    setBaseDays(nextBase, sid, mKey, existingAnnualDays.length > 0 ? existingAnnualDays : (prevSunByStaff[sid] || []));
  });

  // 当月分の assignments を復元後の日曜ベル状態へ同期（変更対象職員分）
  changedStaffIds.forEach((sid) => {
    const afterDays = nextSunByStaff[sid] || [];
    if (afterDays.length > 0) {
      if (!nextAssignments[sid]) nextAssignments[sid] = {};
      nextAssignments[sid][mKey] = afterDays;
    } else if (nextAssignments[sid]) {
      delete nextAssignments[sid][mKey];
      if (Object.keys(nextAssignments[sid]).length === 0) {
        delete nextAssignments[sid];
      }
    }
  });

  // 原本の担当者を逆引きして「進む（Redo）」時にも正確な相手名で交代表記を復元できるようにする
  const findOriginalOwnerOfDays = (days, excludeSid) => {
    for (const d of days) {
      for (const [sid, mMap] of Object.entries(nextBase)) {
        if (sid === excludeSid) continue;
        const baseArr = normalizeDayList(mMap?.[mKey]);
        if (baseArr.includes(d)) return sid;
      }
      for (const [sid, prevArr] of Object.entries(prevSunByStaff)) {
        if (sid === excludeSid) continue;
        if (prevArr.includes(d)) return sid;
      }
    }
    return null;
  };

  let revertedAll = true;
  changedStaffIds.forEach((sid) => {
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

    const addedDays = afterDays.filter((d) => !origDays.includes(d));
    const partnerSid = findOriginalOwnerOfDays(addedDays.length > 0 ? addedDays : afterDays, sid);
    const partnerName = partnerSid ? getStaffName(partnerSid) : '';
    const noteText = partnerName
      ? `${partnerName}と交代（元:${origDays.join(',') || 'なし'}）`
      : `交代（元:${origDays.join(',') || 'なし'}）`;
    setSwapNote(nextNotes, sid, mKey, noteText);
  });

  return {
    changed: true,
    revertedAll,
    nextAssignments,
    nextBaseAssignments: nextBase,
    nextSwapNotes: nextNotes,
  };
};


