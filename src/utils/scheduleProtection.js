// スケジュール保存時の個人入力保護・最新マージ・Excel読込時の希望バッジ＆理由保全ユーティリティ

/**
 * userInputs[staffId][day] のエントリをオブジェクト形式に正規化（旧 boolean / string 互換）
 */
export const normalizeUserInputRecord = (rawEntry, currentShiftCode = null, currentTaskCode = null) => {
  if (!rawEntry) return {};
  if (rawEntry === true) {
    const migrated = {};
    if (currentShiftCode) migrated.shift = currentShiftCode;
    if (currentTaskCode) migrated.task = currentTaskCode;
    return migrated;
  }
  if (typeof rawEntry === 'string') {
    return { shift: rawEntry };
  }
  if (typeof rawEntry === 'object') {
    const cloned = { ...rawEntry };
    if (cloned.teamShiftBy === 'opera') cloned.teamShiftBy = 'ope';
    if (cloned.teamTaskBy === 'opera') cloned.teamTaskBy = 'ope';
    if (cloned.editedShiftBy === 'opera') cloned.editedShiftBy = 'ope';
    if (cloned.editedTaskBy === 'opera') cloned.editedTaskBy = 'ope';
    return cloned;
  }
  return {};
};

/**
 * userInputs エントリに保持すべき履歴・理由・管理者メタデータがあるか判定
 */
export const hasAnyUserInputMeta = (entry) =>
  Boolean(
    entry &&
      typeof entry === 'object' &&
      (entry.shift ||
        entry.task ||
        entry.reason ||
        entry.teamShiftBy ||
        entry.teamTaskBy ||
        entry.editedShiftBy ||
        entry.editedShiftByName ||
        entry.editedShiftAt ||
        entry.editedTaskBy ||
        entry.editedBellBy ||
        entry.editedLeaderBy)
  );

/**
 * ISO日時文字列を "M/D HH:mm" 形式へ整形（無効値時は空文字）
 */
export const formatAdminEditDateTime = (isoStr) => {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  const mm = d.getMonth() + 1;
  const dd = d.getDate();
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}/${dd} ${hh}:${mi}`;
};

/**
 * 管理者画面のマウスオーバー用：シフトの編集者名・編集日時テキストを生成
 * - 一般職員向けには呼び出さない前提（呼び出し側で appUser.role === 'admin' を判定）
 * - 既存データ（editedShiftByName 未記録）では空文字を返す
 */
export const formatAdminShiftEditorTooltip = (rawEntry, hasCurrentShift) => {
  if (!rawEntry || typeof rawEntry !== 'object') return '';
  const editorName = String(rawEntry.editedShiftByName || '').trim();
  if (!editorName) return '';
  const timeStr = formatAdminEditDateTime(rawEntry.editedShiftAt);
  const action = rawEntry.editedShiftAction || (hasCurrentShift ? 'set' : 'clear');

  if (!hasCurrentShift) {
    if (action !== 'clear') return '';
    const prevLabel = String(rawEntry.editedShiftPrevLabel || '').trim();
    const detailParts = [timeStr, prevLabel ? `元:${prevLabel}` : ''].filter(Boolean);
    return `【管理者削除】${editorName}${detailParts.length > 0 ? `（${detailParts.join('・')}）` : ''}`;
  }

  return `編集者: ${editorName}${timeStr ? `（${timeStr}）` : ''}`;
};

/**
 * Excel読込時に上段シフトが上書き・空欄クリアされても、個人が入れた希望バッジと理由が確実に残るよう userInputs を整形
 * - 旧 boolean 形式の userInputs があれば上書き前の currentShiftData から希望コードを確定保全
 * - Excel側が空欄で上段シフトが空欄クリアされたセルは editedShiftBy / teamShiftBy を外し、
 *   「管理者が手動で空欄確定したセル」と誤認されて個人カレンダーの希望バッジが消えるのを防ぐ
 */
export const prepareUserInputsForExcelImport = ({
  currentShiftData = {},
  currentTaskData = {},
  currentUserInputs = {},
  nextShifts = {},
}) => {
  const nextUserInputs = {};

  Object.keys(currentUserInputs || {}).forEach((staffId) => {
    const staffMap = currentUserInputs[staffId];
    if (!staffMap || typeof staffMap !== 'object') return;
    const cleanStaffMap = {};

    Object.keys(staffMap).forEach((dayKey) => {
      const beforeShift = currentShiftData?.[staffId]?.[dayKey] ?? currentShiftData?.[staffId]?.[Number(dayKey)] ?? null;
      const beforeTask = currentTaskData?.[staffId]?.[dayKey] ?? currentTaskData?.[staffId]?.[Number(dayKey)] ?? null;
      const entry = normalizeUserInputRecord(staffMap[dayKey], beforeShift, beforeTask);

      const afterShift = nextShifts?.[staffId]?.[dayKey] ?? nextShifts?.[staffId]?.[Number(dayKey)] ?? null;
      if (!afterShift && beforeShift) {
        // Excelの空欄によってクリアされたセルは未割当状態に戻す（個人希望バッジ・理由はそのまま残す）
        delete entry.editedShiftBy;
        delete entry.teamShiftBy;
        delete entry.editedShiftByName;
        delete entry.editedShiftAt;
        delete entry.editedShiftAction;
        delete entry.editedShiftPrevLabel;
      } else if (afterShift && afterShift !== beforeShift) {
        // Excelから別シフトが入った場合も元の個人希望(entry.shift)と理由(entry.reason)は保持
        delete entry.teamShiftBy;
        delete entry.editedShiftByName;
        delete entry.editedShiftAt;
        delete entry.editedShiftAction;
        delete entry.editedShiftPrevLabel;
      }

      if (hasAnyUserInputMeta(entry)) {
        cleanStaffMap[dayKey] = entry;
      }
    });

    if (Object.keys(cleanStaffMap).length > 0) {
      nextUserInputs[staffId] = cleanStaffMap;
    }
  });

  return nextUserInputs;
};

/**
 * 個人カレンダーで「休み希望（休）」かつ「上段シフトが空欄」のセルを空欄表示にするか判定
 * - シフト確定済（isScheduleFinalized === true）のとき: 空欄にする
 * - 管理者が画面上で明示的に手動クリア（editedShiftBy が記録されている）したとき: 祝日・休診等の確定空欄として空欄にする
 * - 作成途中のExcel読込などで未入力空欄になっているだけのとき: false を返し、個人カレンダーにも「休(希)」バッジと理由を残す
 */
export const shouldHideClearedOffHopeOnPersonalCalendar = ({
  hasUpperShift,
  reqShiftCode,
  reqShiftDef,
  rawUserEntry,
  isScheduleFinalized,
  isTrueOffFn,
  isReqCatFn,
}) => {
  if (hasUpperShift || !reqShiftCode) return false;

  const isOffHope =
    reqShiftCode === 'HOPE' ||
    Boolean(
      reqShiftDef &&
        (typeof isTrueOffFn === 'function' ? isTrueOffFn(reqShiftDef) : false) &&
        ((typeof isReqCatFn === 'function' ? isReqCatFn(reqShiftDef.category) : false) ||
          reqShiftDef.label === '希望' ||
          reqShiftDef.label === '休')
    );

  if (!isOffHope) return false;
  if (isScheduleFinalized) return true;

  const explicitlyClearedByAdmin = Boolean(
    rawUserEntry && typeof rawUserEntry === 'object' && rawUserEntry.editedShiftBy
  );
  return explicitlyClearedByAdmin;
};

/**
 * 一括保存（Undo/Redo履歴復元・AI自動作成完了時など）の直前に、
 * サーバー上の最新データ（latestServerData）にある個人入力（希望シフト・タスク・理由）が巻き戻って消えないよう保護マージする
 *
 * - baselineData がある場合（AI自動作成など）:
 *   baseline 時点から latestServerData 時点でスタッフ本人が新規入力・変更・取消したセルを検出し、最新側を優先適用する
 * - baselineData がない場合（過去スナップショットへの Undo 復元など）:
 *   latestServerData にある本人希望（shift / task / reason）が復元先スナップショットに存在しない（スナップショット後に入力された）場合、
 *   希望メタデータを引き継ぎ、さらに管理者未編集の本人入力セルであれば上段 shifts / 下段 tasks も消さずに保持する
 */
export const mergeLatestPersonalInputsOnBulkSave = ({
  targetShifts = {},
  targetTasks = {},
  targetUserInputs = {},
  latestServerData = null,
  baselineData = null,
  skipProtectionCells = [],
}) => {
  const mergedShifts = {};
  Object.keys(targetShifts || {}).forEach((sid) => {
    mergedShifts[sid] = { ...(targetShifts[sid] || {}) };
  });
  const mergedTasks = {};
  Object.keys(targetTasks || {}).forEach((sid) => {
    mergedTasks[sid] = { ...(targetTasks[sid] || {}) };
  });
  const mergedUserInputs = {};
  Object.keys(targetUserInputs || {}).forEach((sid) => {
    const map = {};
    Object.keys(targetUserInputs[sid] || {}).forEach((d) => {
      const norm = normalizeUserInputRecord(
        targetUserInputs[sid][d],
        mergedShifts[sid]?.[d],
        mergedTasks[sid]?.[d]
      );
      if (hasAnyUserInputMeta(norm)) map[d] = norm;
    });
    if (Object.keys(map).length > 0) mergedUserInputs[sid] = map;
  });

  if (!latestServerData || typeof latestServerData !== 'object') {
    return { shifts: mergedShifts, tasks: mergedTasks, userInputs: mergedUserInputs, protectedCount: 0 };
  }

  const latestShifts = latestServerData.shifts || {};
  const latestTasks = latestServerData.tasks || {};
  const latestInputs = latestServerData.userInputs || {};

  let protectedCount = 0;

  if (baselineData && typeof baselineData === 'object') {
    // モードA: AI自動作成などの処理開始時点(baseline)以降にサーバーへ入った個人入力差分を保護
    const baseShifts = baselineData.shifts || {};
    const baseTasks = baselineData.tasks || {};
    const baseInputs = baselineData.userInputs || {};

    const staffIds = new Set([...Object.keys(latestInputs), ...Object.keys(baseInputs)]);
    staffIds.forEach((sid) => {
      const days = new Set([
        ...Object.keys(latestInputs[sid] || {}),
        ...Object.keys(baseInputs[sid] || {}),
      ]);
      days.forEach((d) => {
        const lShift = latestShifts[sid]?.[d] ?? null;
        const lTask = latestTasks[sid]?.[d] ?? null;
        const bShift = baseShifts[sid]?.[d] ?? null;
        const bTask = baseTasks[sid]?.[d] ?? null;

        const lEntry = normalizeUserInputRecord(latestInputs[sid]?.[d], lShift, lTask);
        const bEntry = normalizeUserInputRecord(baseInputs[sid]?.[d], bShift, bTask);

        const staffShiftChanged = (lEntry.shift || null) !== (bEntry.shift || null);
        const staffReasonChanged = (lEntry.reason || '') !== (bEntry.reason || '');
        const staffTaskChanged = (lEntry.task || null) !== (bEntry.task || null);

        if (!staffShiftChanged && !staffReasonChanged && !staffTaskChanged) return;

        const curEntry = normalizeUserInputRecord(
          mergedUserInputs[sid]?.[d],
          mergedShifts[sid]?.[d],
          mergedTasks[sid]?.[d]
        );

        if (staffShiftChanged) {
          if (lEntry.shift) {
            curEntry.shift = lEntry.shift;
            if (!lEntry.editedShiftBy && !lEntry.teamShiftBy && lShift === lEntry.shift) {
              mergedShifts[sid] = { ...(mergedShifts[sid] || {}), [d]: lShift };
              delete curEntry.editedShiftBy;
              delete curEntry.teamShiftBy;
            }
          } else {
            delete curEntry.shift;
            if (!lShift && bShift === bEntry.shift) {
              if (mergedShifts[sid]) {
                delete mergedShifts[sid][d];
                if (Object.keys(mergedShifts[sid]).length === 0) delete mergedShifts[sid];
              }
            }
          }
          protectedCount++;
        }

        if (staffReasonChanged) {
          if (lEntry.reason) curEntry.reason = lEntry.reason;
          else delete curEntry.reason;
          protectedCount++;
        }

        if (staffTaskChanged) {
          if (lEntry.task) {
            curEntry.task = lEntry.task;
            if (!lEntry.editedTaskBy && !lEntry.teamTaskBy && lTask === lEntry.task) {
              mergedTasks[sid] = { ...(mergedTasks[sid] || {}), [d]: lTask };
              delete curEntry.editedTaskBy;
              delete curEntry.teamTaskBy;
            }
          } else {
            delete curEntry.task;
            if (!lTask && bTask === bEntry.task) {
              if (mergedTasks[sid]) {
                delete mergedTasks[sid][d];
                if (Object.keys(mergedTasks[sid]).length === 0) delete mergedTasks[sid];
              }
            }
          }
          protectedCount++;
        }

        if (hasAnyUserInputMeta(curEntry)) {
          mergedUserInputs[sid] = { ...(mergedUserInputs[sid] || {}), [d]: curEntry };
        } else if (mergedUserInputs[sid]) {
          delete mergedUserInputs[sid][d];
          if (Object.keys(mergedUserInputs[sid]).length === 0) delete mergedUserInputs[sid];
        }
      });
    });
  } else {
    // モードB: Undo/履歴復元時 — 過去スナップショット後に個人が入れた希望・シフトを巻き戻し消去から保護
    // ただし、今回Undo/Redo対象となる管理者自身の代理入力・本人切替・希望取消セル（skipProtectionCells）は保護対象外とし、元の状態へ忠実に巻き戻す
    const skipProtectionSet = new Set(Array.isArray(skipProtectionCells) ? skipProtectionCells : []);
    Object.keys(latestInputs).forEach((sid) => {
      Object.keys(latestInputs[sid] || {}).forEach((d) => {
        if (skipProtectionSet.has(`${sid}_${d}`)) return;
        const lShift = latestShifts[sid]?.[d] ?? null;
        const lTask = latestTasks[sid]?.[d] ?? null;
        const lEntry = normalizeUserInputRecord(latestInputs[sid]?.[d], lShift, lTask);
        if (!lEntry.shift && !lEntry.reason && !lEntry.task) return;

        const snapShift = mergedShifts[sid]?.[d] ?? null;
        const snapTask = mergedTasks[sid]?.[d] ?? null;
        const snapEntry = normalizeUserInputRecord(mergedUserInputs[sid]?.[d], snapShift, snapTask);

        let touched = false;

        // スナップショット時点に個人シフト希望が無かった（後からスタッフが入れた）場合、希望と未編集シフトを保護
        if (lEntry.shift && !snapEntry.shift) {
          snapEntry.shift = lEntry.shift;
          if (!snapShift && !lEntry.editedShiftBy && !lEntry.teamShiftBy && lShift === lEntry.shift) {
            mergedShifts[sid] = { ...(mergedShifts[sid] || {}), [d]: lShift };
          }
          touched = true;
        }

        if (lEntry.reason && !snapEntry.reason) {
          snapEntry.reason = lEntry.reason;
          touched = true;
        }

        if (lEntry.task && !snapEntry.task) {
          snapEntry.task = lEntry.task;
          if (!snapTask && !lEntry.editedTaskBy && !lEntry.teamTaskBy && lTask === lEntry.task) {
            mergedTasks[sid] = { ...(mergedTasks[sid] || {}), [d]: lTask };
          }
          touched = true;
        }

        if (touched) {
          protectedCount++;
          if (hasAnyUserInputMeta(snapEntry)) {
            mergedUserInputs[sid] = { ...(mergedUserInputs[sid] || {}), [d]: snapEntry };
          }
        }
      });
    });
  }

  return {
    shifts: mergedShifts,
    tasks: mergedTasks,
    userInputs: mergedUserInputs,
    protectedCount,
  };
};
