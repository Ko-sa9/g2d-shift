import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  X,
  Utensils,
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  Settings,
  User,
  Users,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  GripVertical,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { doc, onSnapshot, setDoc, updateDoc } from 'firebase/firestore';
import { createSafeBackdropProps } from '../utils/modalBackdrop';
import {
  MEAL_MARK_KIMIZU,
  MEAL_MARK_KIKURI,
  WEEKDAY_LABELS,
  resolveMealCategoryKind,
  resolveStaffMealConfig,
  getMealConfigShortBadges,
  getMealBlocks,
  resolveShiftMealRule,
  getOrderedMealStaff,
  computeBlockSummary,
  computeStaffMonthlyMealSummary,
  buildMealBlockTsv,
  getNextMealOverrideOnClick,
  applyStaffMealOverride,
} from '../utils/mealSchedule';

const copyTextToClipboard = async (text) => {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // フォールバックへ
    }
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    textarea.style.top = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
};

const getDefaultBlockIndexForMonth = (year, month) => {
  const now = new Date();
  if (now.getFullYear() === year && now.getMonth() + 1 === month) {
    const d = now.getDate();
    if (d <= 8) return 0;
    if (d <= 16) return 1;
    if (d <= 24) return 2;
    return 3;
  }
  return 0;
};

const MealScheduleModal = ({
  isOpen,
  onClose,
  initialYear,
  initialMonth,
  currentYear,
  currentMonth,
  currentShiftData = {},
  deadlineDay = null,
  staffList = [],
  shiftDefs = {},
  categoryDefs = {},
  clinicClosedDays = [],
  isHolidayFn,
  mealSettings = {},
  appUser = null,
  isEditable = false,
  db,
  appId,
  onUpdateStaffMealConfig,
  onUpdateMealSettings,
  onNotify,
}) => {
  const myStaff = useMemo(
    () => (appUser?.role === 'staff' && appUser?.id ? staffList.find((s) => s.id === appUser.id) || null : null),
    [appUser, staffList]
  );

  const defaultTab = isEditable ? 'all' : myStaff ? 'personal' : 'all';

  const [viewYear, setViewYear] = useState(initialYear);
  const [viewMonth, setViewMonth] = useState(initialMonth);
  const [activeTab, setActiveTab] = useState(defaultTab);
  const [activeBlockIdx, setActiveBlockIdx] = useState(() =>
    getDefaultBlockIndexForMonth(initialYear, initialMonth)
  );
  const [settingsSubTab, setSettingsSubTab] = useState('staff'); // 'staff' | 'shifts'
  const [personalBlockFilter, setPersonalBlockFilter] = useState('all'); // 'all' | '0' | '1' | '2' | '3'

  const [remoteShiftData, setRemoteShiftData] = useState({});
  const [isLoadingMonth, setIsLoadingMonth] = useState(false);
  const [overrides, setOverrides] = useState({});
  const [savingCellKey, setSavingCellKey] = useState(null);
  const [copiedBlockId, setCopiedBlockId] = useState(null);
  const [dragStaffId, setDragStaffId] = useState(null);
  const copyTimerRef = useRef(null);
  const wasOpenRef = useRef(false);
  const myRowRef = useRef(null);

  // モーダルを開いた瞬間のみ初期年月・初期タブへ同期（操作中のstaffList更新でタブが戻らないようにする）
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setViewYear(initialYear);
      setViewMonth(initialMonth);
      setActiveTab(isEditable ? 'all' : myStaff ? 'personal' : 'all');
      setActiveBlockIdx(getDefaultBlockIndexForMonth(initialYear, initialMonth));
      setCopiedBlockId(null);
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, initialYear, initialMonth, isEditable, myStaff]);

  // 個人ユーザー（myStaff）が全体食事表タブを開いたとき、自分の行へ自動スクロール
  const myStaffId = myStaff?.id || null;
  useEffect(() => {
    if (!isOpen || activeTab !== 'all' || !myStaffId) return;
    const rafId = requestAnimationFrame(() => {
      myRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    return () => cancelAnimationFrame(rafId);
  }, [isOpen, activeTab, myStaffId, activeBlockIdx, viewYear, viewMonth]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const isViewingCurrentMonth = viewYear === currentYear && viewMonth === currentMonth;

  // 別月表示時は対象月のシフトをリアルタイム購読
  useEffect(() => {
    if (!isOpen || !db || !appId) return;
    if (isViewingCurrentMonth) {
      setIsLoadingMonth(false);
      return;
    }
    let cancelled = false;
    setIsLoadingMonth(true);
    const scheduleId = `schedule_${viewYear}_${viewMonth}`;
    const ref = doc(db, 'artifacts', appId, 'public', 'data', 'schedules', scheduleId);
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (cancelled) return;
        const data = snap.exists() ? snap.data() : null;
        // 一般職員が今月以降の「締切後かつ未確定」月を食事表で開いた場合は、作成中シフトが漏れないよう空にする
        let maskRemoteShifts = false;
        if (appUser?.role === 'staff' && !data?.isFinalized) {
          const now = new Date();
          const curYm = now.getFullYear() * 12 + (now.getMonth() + 1);
          const targetYm = viewYear * 12 + viewMonth;
          const dlDay = parseInt(deadlineDay, 10);
          if (targetYm >= curYm && dlDay && !isNaN(dlDay)) {
            const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
            const dlDate = new Date(viewYear, viewMonth - 2, dlDay);
            const dlStr = `${dlDate.getFullYear()}-${String(dlDate.getMonth() + 1).padStart(2, '0')}-${String(dlDate.getDate()).padStart(2, '0')}`;
            if (todayStr > dlStr) {
              maskRemoteShifts = true;
            }
          }
        }
        setRemoteShiftData(maskRemoteShifts ? {} : data?.shifts || {});
        setIsLoadingMonth(false);
      },
      (err) => {
        console.error('Meal modal schedule load error:', err);
        if (!cancelled) {
          setRemoteShiftData({});
          setIsLoadingMonth(false);
        }
      }
    );
    return () => {
      cancelled = true;
      unsub();
    };
  }, [isOpen, db, appId, viewYear, viewMonth, isViewingCurrentMonth, appUser?.role, deadlineDay]);

  // 当該月の食事手動上書きドキュメント（mealOrders/meal_YYYY_M）をリアルタイム購読
  useEffect(() => {
    if (!isOpen || !db || !appId) return;
    let cancelled = false;
    const mealDocId = `meal_${viewYear}_${viewMonth}`;
    const ref = doc(db, 'artifacts', appId, 'public', 'data', 'mealOrders', mealDocId);
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (cancelled) return;
        const data = snap.exists() ? snap.data() : null;
        setOverrides(data && typeof data.overrides === 'object' ? data.overrides : {});
      },
      (err) => {
        console.error('Meal overrides load error:', err);
        if (!cancelled) setOverrides({});
      }
    );
    return () => {
      cancelled = true;
      unsub();
    };
  }, [isOpen, db, appId, viewYear, viewMonth]);

  const effectiveShiftData = isViewingCurrentMonth ? currentShiftData : remoteShiftData;
  const staffOrder = useMemo(
    () => (Array.isArray(mealSettings?.staffOrder) ? mealSettings.staffOrder : []),
    [mealSettings]
  );
  const shiftMealRules = useMemo(
    () =>
      mealSettings?.shiftMealRules && typeof mealSettings.shiftMealRules === 'object'
        ? mealSettings.shiftMealRules
        : {},
    [mealSettings]
  );

  const blocks = useMemo(() => getMealBlocks(viewYear, viewMonth), [viewYear, viewMonth]);
  const activeBlock = blocks[activeBlockIdx] || blocks[0];

  const orderedMealStaff = useMemo(
    () => getOrderedMealStaff(staffList, staffOrder),
    [staffList, staffOrder]
  );

  const inactiveMealStaff = useMemo(
    () => staffList.filter((s) => s && !resolveStaffMealConfig(s).enabled),
    [staffList]
  );

  const activeBlockSummary = useMemo(
    () =>
      computeBlockSummary({
        block: activeBlock,
        orderedStaff: orderedMealStaff,
        shiftData: effectiveShiftData,
        shiftDefs,
        categoryDefs,
        shiftMealRules,
        overrides,
      }),
    [activeBlock, orderedMealStaff, effectiveShiftData, shiftDefs, categoryDefs, shiftMealRules, overrides]
  );

  const myMonthlySummary = useMemo(() => {
    if (!myStaff) return null;
    return computeStaffMonthlyMealSummary({
      staff: myStaff,
      year: viewYear,
      month: viewMonth,
      shiftData: effectiveShiftData,
      shiftDefs,
      categoryDefs,
      shiftMealRules,
      overrides,
    });
  }, [myStaff, viewYear, viewMonth, effectiveShiftData, shiftDefs, categoryDefs, shiftMealRules, overrides]);

  // 1職員分の overrides を Firestore へ安全に部分更新（他職員の変更と衝突しない）
  const persistStaffOverrides = useCallback(
    async (staffId, nextStaffOverrides, cellKey = null) => {
      if (!db || !appId || !staffId) return;
      setOverrides((prev) => {
        const next = { ...prev };
        if (Object.keys(nextStaffOverrides).length === 0) {
          delete next[staffId];
        } else {
          next[staffId] = nextStaffOverrides;
        }
        return next;
      });
      if (cellKey) setSavingCellKey(cellKey);

      const mealDocId = `meal_${viewYear}_${viewMonth}`;
      const ref = doc(db, 'artifacts', appId, 'public', 'data', 'mealOrders', mealDocId);
      const nowIso = new Date().toISOString();

      try {
        await updateDoc(ref, {
          [`overrides.${staffId}`]: nextStaffOverrides,
          updatedAt: nowIso,
        });
      } catch (err) {
        if (err?.code === 'not-found') {
          try {
            await setDoc(
              ref,
              {
                year: viewYear,
                month: viewMonth,
                overrides: {
                  [staffId]: nextStaffOverrides,
                },
                updatedAt: nowIso,
              },
              { merge: true }
            );
          } catch (setErr) {
            console.error('Meal override setDoc error:', setErr);
          }
        } else {
          console.error('Meal override updateDoc error:', err);
        }
      } finally {
        if (cellKey) setSavingCellKey((prev) => (prev === cellKey ? null : prev));
      }
    },
    [db, appId, viewYear, viewMonth]
  );

  // 全体食事表でのセル操作
  const handleGridCellClick = useCallback(
    (staff, day, slot, cell, mode = 'admin') => {
      const canEditThisRow = isEditable || (myStaff && myStaff.id === staff.id);
      if (!canEditThisRow) return;

      const currentMark = slot === 'lunch' ? cell.lunch : cell.dinner;
      const autoMark = slot === 'lunch' ? cell.autoLunch : cell.autoDinner;
      const ruleMark = slot === 'lunch' ? cell.rule?.lunch || '' : cell.rule?.dinner || '';

      const nextOverrideVal = getNextMealOverrideOnClick({
        slot,
        currentMark,
        autoMark,
        ruleMark,
        mode: isEditable && mode === 'admin' ? 'admin' : 'personal',
      });
      const nextStaffOverrides = applyStaffMealOverride(
        overrides?.[staff.id] || {},
        day,
        slot,
        nextOverrideVal
      );
      persistStaffOverrides(staff.id, nextStaffOverrides, `${staff.id}_${day}_${slot}`);
    },
    [isEditable, myStaff, overrides, persistStaffOverrides]
  );

  // 指定セルを自動反映に戻す
  const handleResetCellToAuto = useCallback(
    (staffId, day, slot) => {
      const canEditThisRow = isEditable || (myStaff && myStaff.id === staffId);
      if (!canEditThisRow) return;
      const nextStaffOverrides = applyStaffMealOverride(
        overrides?.[staffId] || {},
        day,
        slot,
        undefined
      );
      persistStaffOverrides(staffId, nextStaffOverrides, `${staffId}_${day}_${slot}`);
    },
    [isEditable, myStaff, overrides, persistStaffOverrides]
  );

  // 個人画面でのタップスイッチ操作（昼: ○/◎のトグル＆切替、夜: ○のON/OFF）
  const handleTogglePersonalMark = useCallback(
    (staff, day, slot, targetMark, cell) => {
      if (!staff) return;
      const currentMark = slot === 'lunch' ? cell.lunch : cell.dinner;
      const autoMark = slot === 'lunch' ? cell.autoLunch : cell.autoDinner;
      const nextVal = currentMark === targetMark ? '' : targetMark;
      const nextOverrideVal = nextVal === autoMark ? undefined : nextVal;
      const nextStaffOverrides = applyStaffMealOverride(
        overrides?.[staff.id] || {},
        day,
        slot,
        nextOverrideVal
      );
      persistStaffOverrides(staff.id, nextStaffOverrides, `${staff.id}_${day}_${slot}`);
    },
    [overrides, persistStaffOverrides]
  );

  // 自分の当月手動変更をすべて自動反映に戻す
  const handleResetAllMyOverrides = useCallback(() => {
    if (!myStaff) return;
    if (!window.confirm(`${viewYear}年${viewMonth}月の手動変更をすべてシフト自動反映に戻しますか？`)) {
      return;
    }
    persistStaffOverrides(myStaff.id, {});
    onNotify?.('手動変更をすべてシフト自動反映に戻しました');
  }, [myStaff, viewYear, viewMonth, persistStaffOverrides, onNotify]);

  // ブロックTSVコピー（○/◎データのみ）
  const handleCopyBlock = useCallback(async () => {
    if (!activeBlock) return;
    const tsv = buildMealBlockTsv({
      block: activeBlock,
      orderedStaff: orderedMealStaff,
      shiftData: effectiveShiftData,
      shiftDefs,
      categoryDefs,
      shiftMealRules,
      overrides,
    });
    const ok = await copyTextToClipboard(tsv);
    if (ok) {
      setCopiedBlockId(activeBlock.id);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedBlockId(null), 2200);
      onNotify?.(
        `食事表（${activeBlock.label} / ${orderedMealStaff.length}名×${activeBlock.days.length * 2}列）をコピーしました`
      );
    } else {
      onNotify?.('クリップボードへのコピーに失敗しました');
    }
  }, [
    activeBlock,
    orderedMealStaff,
    effectiveShiftData,
    shiftDefs,
    categoryDefs,
    shiftMealRules,
    overrides,
    onNotify,
  ]);

  // 並び順の移動（上下 / ドラッグ&ドロップ）
  const handleMoveMealStaff = useCallback(
    (staffId, direction) => {
      if (!isEditable || !onUpdateMealSettings) return;
      const ids = orderedMealStaff.map((s) => s.id);
      const idx = ids.indexOf(staffId);
      if (idx < 0) return;
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= ids.length) return;
      const nextIds = [...ids];
      [nextIds[idx], nextIds[targetIdx]] = [nextIds[targetIdx], nextIds[idx]];
      onUpdateMealSettings({
        ...mealSettings,
        staffOrder: nextIds,
      });
    },
    [isEditable, orderedMealStaff, mealSettings, onUpdateMealSettings]
  );

  const handleDropMealStaff = useCallback(
    (sourceId, targetId) => {
      if (!isEditable || !onUpdateMealSettings || !sourceId || !targetId || sourceId === targetId) return;
      const ids = orderedMealStaff.map((s) => s.id);
      const fromIdx = ids.indexOf(sourceId);
      const toIdx = ids.indexOf(targetId);
      if (fromIdx < 0 || toIdx < 0) return;
      const nextIds = [...ids];
      const [moved] = nextIds.splice(fromIdx, 1);
      nextIds.splice(toIdx, 0, moved);
      onUpdateMealSettings({
        ...mealSettings,
        staffOrder: nextIds,
      });
    },
    [isEditable, orderedMealStaff, mealSettings, onUpdateMealSettings]
  );

  const handleResetStaffOrder = useCallback(() => {
    if (!isEditable || !onUpdateMealSettings) return;
    onUpdateMealSettings({
      ...mealSettings,
      staffOrder: [],
    });
    onNotify?.('食事表の並び順を職員設定の順に戻しました');
  }, [isEditable, mealSettings, onUpdateMealSettings, onNotify]);

  // 職員の食事チェック設定（☑️注文 / ☑️昼 / ☑️夜 / ☑️木クリ）を変更（管理者または本人のみ）
  const handleChangeStaffMealConfig = useCallback(
    (staff, patch) => {
      const canEdit = isEditable || (myStaff && staff && myStaff.id === staff.id);
      if (!canEdit || !onUpdateStaffMealConfig || !staff) return;
      const prevConfig = resolveStaffMealConfig(staff);
      const nextConfig = { ...prevConfig, ...patch };
      onUpdateStaffMealConfig(staff.id, nextConfig);

      if (isEditable && onUpdateMealSettings && Object.prototype.hasOwnProperty.call(patch, 'enabled')) {
        const currentIds = orderedMealStaff.map((s) => s.id);
        if (nextConfig.enabled && !currentIds.includes(staff.id)) {
          onUpdateMealSettings({
            ...mealSettings,
            staffOrder: [...currentIds, staff.id],
          });
        } else if (!nextConfig.enabled && currentIds.includes(staff.id)) {
          onUpdateMealSettings({
            ...mealSettings,
            staffOrder: currentIds.filter((id) => id !== staff.id),
          });
        }
      }
    },
    [isEditable, myStaff, onUpdateStaffMealConfig, onUpdateMealSettings, orderedMealStaff, mealSettings]
  );

  // 対象シフトルールの変更
  const handleChangeShiftMealRule = useCallback(
    (shiftCode, slot, value) => {
      if (!isEditable || !onUpdateMealSettings) return;
      const current = resolveShiftMealRule(shiftCode, shiftDefs, categoryDefs, shiftMealRules);
      const nextLunch = slot === 'lunch' ? value : current.lunch;
      const nextDinner = slot === 'dinner' ? value : current.dinner;
      const nextRules = { ...shiftMealRules };

      if (nextLunch === current.defaultLunch && nextDinner === current.defaultDinner) {
        delete nextRules[shiftCode];
      } else {
        nextRules[shiftCode] = {
          lunch: nextLunch,
          dinner: nextDinner,
        };
      }
      onUpdateMealSettings({
        ...mealSettings,
        shiftMealRules: nextRules,
      });
    },
    [isEditable, onUpdateMealSettings, shiftDefs, categoryDefs, shiftMealRules, mealSettings]
  );

  const handleResetAllShiftRules = useCallback(() => {
    if (!isEditable || !onUpdateMealSettings) return;
    if (!window.confirm('すべての対象シフト設定を初期ルールに戻しますか？')) return;
    onUpdateMealSettings({
      ...mealSettings,
      shiftMealRules: {},
    });
    onNotify?.('対象シフト設定を初期ルールに戻しました');
  }, [isEditable, onUpdateMealSettings, mealSettings, onNotify]);

  // 食事設定タブ用のカテゴリ別シフト一覧（休み・希望・役割タスクを確実に除外）
  const groupedWorkShifts = useMemo(() => {
    const cats = Object.values(categoryDefs || {})
      .filter((c) => {
        if (!c) return false;
        const kind = resolveMealCategoryKind(c);
        return kind !== 'off' && kind !== 'req' && kind !== 'role';
      })
      .sort((a, b) => (a.order ?? 999) - (b.order ?? 999));

    const groups = cats
      .map((cat) => {
        const shifts = Object.values(shiftDefs || {})
          .filter((s) => s && s.type !== 'task' && s.category === cat.id)
          .sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
        return { category: cat, shifts };
      })
      .filter((g) => g.shifts.length > 0);

    return groups;
  }, [categoryDefs, shiftDefs]);

  const handleMoveMonth = (delta) => {
    let nextM = viewMonth + delta;
    let nextY = viewYear;
    if (nextM < 1) {
      nextM = 12;
      nextY -= 1;
    } else if (nextM > 12) {
      nextM = 1;
      nextY += 1;
    }
    setViewYear(nextY);
    setViewMonth(nextM);
    setActiveBlockIdx(getDefaultBlockIndexForMonth(nextY, nextM));
    setCopiedBlockId(null);
  };

  const checkIsHoliday = (d) => {
    if (typeof isHolidayFn === 'function') {
      return isHolidayFn(viewYear, viewMonth, d, clinicClosedDays);
    }
    return false;
  };

  if (!isOpen) return null;

  const customRuleCount = Object.keys(shiftMealRules).length;
  const filteredPersonalItems = (myMonthlySummary?.items || []).filter((item) => {
    if (personalBlockFilter === 'all') return true;
    const b = blocks[Number(personalBlockFilter)];
    return b ? item.day >= b.startDay && item.day <= b.endDay : true;
  });

  const renderMonthSelector = () => (
    <div className="inline-flex items-center bg-white border border-amber-200 rounded-lg px-1 py-0.5 shadow-2xs shrink-0">
      <button
        type="button"
        onClick={() => handleMoveMonth(-1)}
        className="p-1 text-amber-800 hover:bg-amber-50 rounded"
        title="前月"
        aria-label="前月"
      >
        <ChevronLeft size={16} />
      </button>
      <span className="px-2 text-xs sm:text-sm font-extrabold text-gray-800 whitespace-nowrap">
        {viewYear}年{viewMonth}月
      </span>
      <button
        type="button"
        onClick={() => handleMoveMonth(1)}
        className="p-1 text-amber-800 hover:bg-amber-50 rounded"
        title="翌月"
        aria-label="翌月"
      >
        <ChevronRight size={16} />
      </button>
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-[130] bg-black/50 flex items-center justify-center p-2 sm:p-4"
      {...createSafeBackdropProps(onClose)}
    >
      <div
        className="bg-white rounded-xl shadow-2xl w-full max-w-6xl h-[92dvh] flex flex-col overflow-hidden border border-amber-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ヘッダー（常に1行・タブはアイコンのみ・右上に×） */}
        <div className="px-3 sm:px-5 py-2.5 sm:py-3 bg-gradient-to-r from-amber-50 to-orange-50 border-b border-amber-200 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-amber-500 text-white flex items-center justify-center shadow-sm shrink-0">
              <Utensils size={17} />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold text-amber-950 truncate">
                職員食事表
              </h2>
              <p className="text-[11px] text-amber-800/80 hidden sm:block">
                シフトから自動反映（○ / ◎）・Excel貼り付けコピー対応
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* メインタブ切替（アイコンのみ） */}
            <div className="inline-flex rounded-lg border border-amber-200 bg-white p-0.5">
              {myStaff && (
                <button
                  type="button"
                  onClick={() => setActiveTab('personal')}
                  title="自分の食事"
                  aria-label="自分の食事"
                  className={`p-1.5 sm:p-2 rounded-md transition flex items-center justify-center ${
                    activeTab === 'personal'
                      ? 'bg-amber-500 text-white shadow-xs'
                      : 'text-gray-600 hover:text-amber-800 hover:bg-amber-50'
                  }`}
                >
                  <User size={16} />
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveTab('all')}
                title="全体食事表"
                aria-label="全体食事表"
                className={`p-1.5 sm:p-2 rounded-md transition flex items-center justify-center ${
                  activeTab === 'all'
                    ? 'bg-amber-500 text-white shadow-xs'
                    : 'text-gray-600 hover:text-amber-800 hover:bg-amber-50'
                }`}
              >
                <Users size={16} />
              </button>
              {isEditable && (
                <button
                  type="button"
                  onClick={() => setActiveTab('settings')}
                  title="食事設定"
                  aria-label="食事設定"
                  className={`p-1.5 sm:p-2 rounded-md transition flex items-center justify-center ${
                    activeTab === 'settings'
                      ? 'bg-amber-500 text-white shadow-xs'
                      : 'text-gray-600 hover:text-amber-800 hover:bg-amber-50'
                  }`}
                >
                  <Settings size={16} />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-gray-500 hover:bg-amber-100/70 hover:text-gray-800 transition shrink-0"
              aria-label="閉じる"
              title="閉じる"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* コンテンツ本体 */}
        <div className="flex-1 overflow-hidden flex flex-col bg-gray-50">
          {isLoadingMonth && (
            <div className="px-4 py-1.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-800 flex items-center gap-2">
              <Loader2 size={14} className="animate-spin" />
              <span>{viewYear}年{viewMonth}月のシフトデータを読み込み中...</span>
            </div>
          )}

          {/* ==================== タブ1: 全体食事表 ==================== */}
          {activeTab === 'all' && (
            <div className="flex-1 flex flex-col overflow-hidden">
              {/* 年月・期間切替＋コピーバー（横並びで高さ確保） */}
              <div className="px-3 sm:px-5 py-2 bg-white border-b flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                  {renderMonthSelector()}
                  <div className="flex flex-wrap items-center gap-1">
                    {blocks.map((b, idx) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => {
                          setActiveBlockIdx(idx);
                          setCopiedBlockId(null);
                        }}
                        className={`px-2.5 sm:px-3 py-1 rounded-lg text-xs font-bold border transition ${
                          activeBlockIdx === idx
                            ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                            : 'bg-white text-gray-700 border-gray-300 hover:bg-amber-50 hover:border-amber-300'
                        }`}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleCopyBlock}
                  disabled={orderedMealStaff.length === 0}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-extrabold border shadow-xs transition shrink-0 ${
                    copiedBlockId === activeBlock?.id
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : orderedMealStaff.length === 0
                        ? 'bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed'
                        : 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-400'
                  }`}
                  title="既存Excelの該当ブロックへそのまま貼り付けできる形式で○/◎データのみコピーします"
                >
                  {copiedBlockId === activeBlock?.id ? (
                    <>
                      <Check size={14} />
                      <span>コピーしました</span>
                    </>
                  ) : (
                    <>
                      <Copy size={14} />
                      <span>コピー</span>
                    </>
                  )}
                </button>
              </div>

              {/* 凡例・操作説明 */}
              <div className="px-3 sm:px-5 py-1.5 bg-amber-50/50 border-b text-[11px] text-gray-600 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1">
                    <span className="font-extrabold text-gray-800 text-xs">○</span> 君津
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="font-extrabold text-gray-800 text-xs">◎</span> 木クリ
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="inline-block w-2 h-2 rounded-full bg-orange-500" /> 手動変更あり
                  </span>
                </div>
                <div className="text-[11px] text-gray-500">
                  {isEditable
                    ? '※セルをクリックで変更（右クリックでシフト自動反映に戻す）'
                    : myStaff
                      ? '※ご自身の行はタップで変更可（全体コピーは誰でも利用できます）'
                      : '※「コピー」で提出用Excelへそのまま貼り付けできます'}
                </div>
              </div>

              {/* 食事表テーブル */}
              {orderedMealStaff.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                  <Utensils size={40} className="text-amber-300 mb-3" />
                  <p className="text-sm font-bold text-gray-700 mb-1">
                    食事表の対象職員がまだ設定されていません
                  </p>
                  <p className="text-xs text-gray-500 mb-4">
                    {isEditable
                      ? '「食事設定」タブまたは「職員設定」から、食事を注文する職員の「注文」チェックをONにしてください。'
                      : '管理者が対象職員を設定すると、ここに食事表が表示されます。'}
                  </p>
                  {isEditable && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('settings')}
                      className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
                    >
                      <Settings size={14} />
                      <span>食事設定を開く</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex-1 overflow-auto p-2 sm:p-3">
                  <div className="w-fit sm:mx-auto bg-white border border-gray-300 rounded-lg shadow-xs overflow-hidden">
                    <table className="w-auto table-fixed border-collapse text-xs select-none">
                      <thead className="sticky top-0 z-20 bg-white shadow-xs">
                        {/* 1行目: 日付・曜日 */}
                        <tr>
                          <th
                            rowSpan={2}
                            className="sticky left-0 z-30 bg-amber-50 border-b border-r border-gray-300 px-2.5 py-2 text-left w-[148px] md:w-[178px]"
                          >
                            <div className="font-extrabold text-amber-950 text-xs md:text-[13px]">臨床工学科</div>
                            <div className="text-[10px] md:text-[11px] font-normal text-amber-800/80">
                              対象 {orderedMealStaff.length}名
                            </div>
                          </th>
                          {activeBlock.days.map((d) => {
                            const dow = new Date(viewYear, viewMonth - 1, d).getDay();
                            const isSun = dow === 0;
                            const isSat = dow === 6;
                            const isHol = checkIsHoliday(d);
                            const headerColor =
                              isSun || isHol
                                ? 'bg-red-50 text-red-700'
                                : isSat
                                  ? 'bg-blue-50 text-blue-700'
                                  : 'bg-gray-50 text-gray-800';
                            return (
                              <th
                                key={d}
                                colSpan={2}
                                className={`border-b border-r border-gray-300 px-1 py-1 md:py-1.5 text-center font-extrabold ${headerColor}`}
                              >
                                <span className="text-xs md:text-[13px]">{d}</span>
                                <span className="text-[10px] md:text-[11px] ml-0.5 font-bold">
                                  ({WEEKDAY_LABELS[dow]})
                                </span>
                              </th>
                            );
                          })}
                        </tr>
                        {/* 2行目: 昼 / 夕 */}
                        <tr>
                          {activeBlock.days.map((d) => (
                            <React.Fragment key={d}>
                              <th className="border-b border-r border-gray-200 bg-gray-50/90 px-1 py-1 text-center text-[10px] md:text-[11px] font-bold text-gray-600 w-[34px] md:w-[37px]">
                                昼
                              </th>
                              <th className="border-b border-r border-gray-300 bg-gray-100/70 px-1 py-1 text-center text-[10px] md:text-[11px] font-bold text-gray-600 w-[34px] md:w-[37px]">
                                夕
                              </th>
                            </React.Fragment>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {activeBlockSummary.rows.map((row, rowIndex) => {
                          const isMyRow = Boolean(myStaff && myStaff.id === row.staff.id);
                          const canEditRow = isEditable || isMyRow;
                          const badges = getMealConfigShortBadges(resolveStaffMealConfig(row.staff));
                          return (
                            <tr
                              key={row.staff.id}
                              ref={isMyRow ? myRowRef : null}
                              className={`border-b border-gray-200 ${
                                isMyRow ? 'bg-blue-50/60' : rowIndex % 2 === 1 ? 'bg-gray-50/40' : 'bg-white'
                              }`}
                            >
                              <td
                                className={`sticky left-0 z-10 border-r border-gray-300 px-2 md:px-2.5 py-1.5 whitespace-nowrap w-[148px] md:w-[178px] ${
                                  isMyRow
                                    ? 'bg-blue-50 shadow-[inset_3px_0_0_0_#2563eb]'
                                    : rowIndex % 2 === 1
                                      ? 'bg-gray-50'
                                      : 'bg-white'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="text-[10px] md:text-[11px] text-gray-400 w-4 text-right shrink-0">
                                      {rowIndex + 1}
                                    </span>
                                    <span
                                      className={`font-bold text-xs md:text-[13px] truncate ${
                                        isMyRow ? 'text-blue-800' : 'text-gray-800'
                                      }`}
                                    >
                                      {row.staff.name}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-0.5 shrink-0">
                                    {badges.map((b) => (
                                      <span
                                        key={b.key}
                                        className={`text-[9px] font-bold px-1 py-0.5 rounded leading-none ${b.cls}`}
                                      >
                                        {b.label}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              </td>
                              {activeBlock.days.map((d) => {
                                const cell = row.cellsByDay[d];
                                const shiftLabel = cell.shiftCode
                                  ? shiftDefs[cell.shiftCode]?.label || cell.shiftCode
                                  : '未入力';
                                const lunchKey = `${row.staff.id}_${d}_lunch`;
                                const dinnerKey = `${row.staff.id}_${d}_dinner`;
                                return (
                                  <React.Fragment key={d}>
                                    {/* 昼セル */}
                                    <td
                                      onClick={() =>
                                        canEditRow &&
                                        handleGridCellClick(
                                          row.staff,
                                          d,
                                          'lunch',
                                          cell,
                                          isEditable ? 'admin' : 'personal'
                                        )
                                      }
                                      onContextMenu={(e) => {
                                        if (!canEditRow || !cell.lunchOverridden) return;
                                        e.preventDefault();
                                        handleResetCellToAuto(row.staff.id, d, 'lunch');
                                      }}
                                      title={`${row.staff.name} ${viewMonth}/${d} 昼｜シフト: ${shiftLabel}（自動: ${cell.autoLunch || 'なし'}）${
                                        cell.lunchOverridden ? ' ※手動変更済（右クリックで自動に戻す）' : ''
                                      }`}
                                      className={`relative border-r border-gray-200 px-1 py-1.5 text-center w-[34px] md:w-[37px] transition ${
                                        canEditRow ? 'cursor-pointer hover:bg-amber-100/70' : ''
                                      } ${cell.lunchOverridden ? 'bg-orange-50/80' : ''} ${
                                        savingCellKey === lunchKey ? 'opacity-60' : ''
                                      }`}
                                    >
                                      {cell.lunchOverridden && (
                                        <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-orange-500" />
                                      )}
                                      <span className="text-sm md:text-base font-extrabold leading-none text-gray-800">
                                        {cell.lunch || ''}
                                      </span>
                                    </td>
                                    {/* 夕セル */}
                                    <td
                                      onClick={() =>
                                        canEditRow &&
                                        handleGridCellClick(
                                          row.staff,
                                          d,
                                          'dinner',
                                          cell,
                                          isEditable ? 'admin' : 'personal'
                                        )
                                      }
                                      onContextMenu={(e) => {
                                        if (!canEditRow || !cell.dinnerOverridden) return;
                                        e.preventDefault();
                                        handleResetCellToAuto(row.staff.id, d, 'dinner');
                                      }}
                                      title={`${row.staff.name} ${viewMonth}/${d} 夕｜シフト: ${shiftLabel}（自動: ${cell.autoDinner || 'なし'}）${
                                        cell.dinnerOverridden ? ' ※手動変更済（右クリックで自動に戻す）' : ''
                                      }`}
                                      className={`relative border-r border-gray-300 px-1 py-1.5 text-center w-[34px] md:w-[37px] transition ${
                                        canEditRow ? 'cursor-pointer hover:bg-amber-100/70' : ''
                                      } ${
                                        cell.dinnerOverridden ? 'bg-orange-50/80' : 'bg-gray-50/30'
                                      } ${savingCellKey === dinnerKey ? 'opacity-60' : ''}`}
                                    >
                                      {cell.dinnerOverridden && (
                                        <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-orange-500" />
                                      )}
                                      <span className="text-sm md:text-base font-extrabold leading-none text-gray-800">
                                        {cell.dinner || ''}
                                      </span>
                                    </td>
                                  </React.Fragment>
                                );
                              })}
                            </tr>
                          );
                        })}

                        {/* 集計行（君津合計 / 木クリ合計 / 合計） */}
                        <tr className="border-t-2 border-gray-400 bg-gray-50 font-bold">
                          <td className="sticky left-0 z-10 bg-gray-50 border-r border-gray-300 px-2.5 py-1.5 text-gray-800">
                            君津合計 <span className="font-extrabold">(○)</span>
                          </td>
                          {activeBlock.days.map((d) => (
                            <React.Fragment key={d}>
                              <td className="border-r border-gray-200 px-1 py-1.5 text-center text-gray-800">
                                {activeBlockSummary.kimitsuCounts[d]?.lunch || 0}
                              </td>
                              <td className="border-r border-gray-300 px-1 py-1.5 text-center text-gray-800">
                                {activeBlockSummary.kimitsuCounts[d]?.dinner || 0}
                              </td>
                            </React.Fragment>
                          ))}
                        </tr>
                        <tr className="border-t border-gray-200 bg-gray-50/70 font-bold">
                          <td className="sticky left-0 z-10 bg-gray-50 border-r border-gray-300 px-2.5 py-1.5 text-gray-800">
                            木クリ合計 <span className="font-extrabold">(◎)</span>
                          </td>
                          {activeBlock.days.map((d) => (
                            <React.Fragment key={d}>
                              <td className="border-r border-gray-200 px-1 py-1.5 text-center text-gray-800">
                                {activeBlockSummary.kikuriCounts[d]?.lunch || 0}
                              </td>
                              <td className="border-r border-gray-300 px-1 py-1.5 text-center text-gray-800">
                                {activeBlockSummary.kikuriCounts[d]?.dinner || 0}
                              </td>
                            </React.Fragment>
                          ))}
                        </tr>
                        <tr className="border-t border-gray-300 bg-gray-100 font-extrabold">
                          <td className="sticky left-0 z-10 bg-gray-100 border-r border-gray-300 px-2.5 py-1.5 text-gray-900">
                            合計
                          </td>
                          {activeBlock.days.map((d) => (
                            <React.Fragment key={d}>
                              <td className="border-r border-gray-200 px-1 py-1.5 text-center text-gray-900">
                                {activeBlockSummary.totalCounts[d]?.lunch || 0}
                              </td>
                              <td className="border-r border-gray-300 px-1 py-1.5 text-center text-gray-900">
                                {activeBlockSummary.totalCounts[d]?.dinner || 0}
                              </td>
                            </React.Fragment>
                          ))}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ==================== タブ2: 自分の食事 ==================== */}
          {activeTab === 'personal' && myStaff && (() => {
            const myMc = resolveStaffMealConfig(myStaff);
            return (
              <div className="flex-1 flex flex-col overflow-hidden">
                {!myMc.enabled ? (
                  <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
                    <AlertCircle size={38} className="text-amber-400 mb-3" />
                    <p className="text-sm font-bold text-gray-800 mb-1">
                      {myStaff.name} さんは現在「食事注文の対象外」になっています
                    </p>
                    <p className="text-xs text-gray-500 mb-4 max-w-md">
                      下の「注文」にチェックを入れると食事表の対象になり、ご自身の注文確認・編集ができるようになります（自動保存）。
                    </p>
                    <div className="inline-flex flex-wrap items-center justify-center gap-2.5 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5 text-xs font-bold mb-5 shadow-2xs">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer text-amber-950">
                        <input
                          type="checkbox"
                          className="w-4 h-4 accent-amber-600"
                          checked={false}
                          onChange={(e) =>
                            handleChangeStaffMealConfig(myStaff, { enabled: e.target.checked })
                          }
                        />
                        <span>注文</span>
                      </label>
                      <span className="text-amber-400 select-none">：</span>
                      <label className="inline-flex items-center gap-1 cursor-pointer text-sky-800 opacity-60">
                        <input
                          type="checkbox"
                          className="w-3.5 h-3.5 accent-sky-600"
                          checked={myMc.lunch}
                          onChange={(e) =>
                            handleChangeStaffMealConfig(myStaff, { lunch: e.target.checked })
                          }
                        />
                        <span>昼</span>
                      </label>
                      <label className="inline-flex items-center gap-1 cursor-pointer text-indigo-800 opacity-60">
                        <input
                          type="checkbox"
                          className="w-3.5 h-3.5 accent-indigo-600"
                          checked={myMc.dinner}
                          onChange={(e) =>
                            handleChangeStaffMealConfig(myStaff, { dinner: e.target.checked })
                          }
                        />
                        <span>夜</span>
                      </label>
                      <label className="inline-flex items-center gap-1 cursor-pointer text-amber-800 opacity-60">
                        <input
                          type="checkbox"
                          className="w-3.5 h-3.5 accent-amber-500"
                          checked={myMc.kikuri}
                          onChange={(e) =>
                            handleChangeStaffMealConfig(myStaff, { kikuri: e.target.checked })
                          }
                        />
                        <span>木クリ</span>
                      </label>
                      <label className="inline-flex items-center gap-1 cursor-pointer text-emerald-800 opacity-60">
                        <input
                          type="checkbox"
                          className="w-3.5 h-3.5 accent-emerald-600"
                          checked={myMc.half}
                          onChange={(e) =>
                            handleChangeStaffMealConfig(myStaff, { half: e.target.checked })
                          }
                        />
                        <span>半休</span>
                      </label>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('all')}
                      className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
                    >
                      <Users size={14} />
                      <span>全体食事表を見る</span>
                    </button>
                  </div>
                ) : (
                  <>
                    {/* サマリー・設定バー（名前＋チェックボックス、下段に年月＋期間タブ横並び） */}
                    <div className="px-3 sm:px-5 py-2 bg-white border-b shrink-0 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-extrabold text-gray-800">
                            {myStaff.name}
                          </span>
                          {/* 自分の基本注文チェック設定（本人変更可・自動保存） */}
                          <div className="inline-flex flex-wrap items-center gap-2 bg-amber-50/80 border border-amber-200 rounded-lg px-2.5 py-1 text-xs font-bold">
                            <label className="inline-flex items-center gap-1 cursor-pointer text-amber-950">
                              <input
                                type="checkbox"
                                className="w-3.5 h-3.5 accent-amber-600"
                                checked={myMc.enabled}
                                onChange={(e) =>
                                  handleChangeStaffMealConfig(myStaff, { enabled: e.target.checked })
                                }
                              />
                              <span>注文</span>
                            </label>
                            <span className="text-amber-400 select-none">：</span>
                            <label className="inline-flex items-center gap-1 cursor-pointer text-sky-800">
                              <input
                                type="checkbox"
                                className="w-3.5 h-3.5 accent-sky-600"
                                checked={myMc.lunch}
                                onChange={(e) =>
                                  handleChangeStaffMealConfig(myStaff, { lunch: e.target.checked })
                                }
                              />
                              <span>昼</span>
                            </label>
                            <label className="inline-flex items-center gap-1 cursor-pointer text-indigo-800">
                              <input
                                type="checkbox"
                                className="w-3.5 h-3.5 accent-indigo-600"
                                checked={myMc.dinner}
                                onChange={(e) =>
                                  handleChangeStaffMealConfig(myStaff, { dinner: e.target.checked })
                                }
                              />
                              <span>夜</span>
                            </label>
                            <label className="inline-flex items-center gap-1 cursor-pointer text-amber-800">
                              <input
                                type="checkbox"
                                className="w-3.5 h-3.5 accent-amber-500"
                                checked={myMc.kikuri}
                                onChange={(e) =>
                                  handleChangeStaffMealConfig(myStaff, { kikuri: e.target.checked })
                                }
                              />
                              <span>木クリ</span>
                            </label>
                            <label className="inline-flex items-center gap-1 cursor-pointer text-emerald-800">
                              <input
                                type="checkbox"
                                className="w-3.5 h-3.5 accent-emerald-600"
                                checked={myMc.half}
                                onChange={(e) =>
                                  handleChangeStaffMealConfig(myStaff, { half: e.target.checked })
                                }
                              />
                              <span>半休</span>
                            </label>
                          </div>
                        </div>
                        {myMonthlySummary?.overrideCount > 0 && (
                          <button
                            type="button"
                            onClick={handleResetAllMyOverrides}
                            className="text-[11px] font-bold text-orange-700 hover:text-orange-900 bg-orange-50 hover:bg-orange-100 border border-orange-200 px-2.5 py-1 rounded-lg flex items-center gap-1 transition"
                          >
                            <RotateCcw size={12} />
                            <span>手動変更({myMonthlySummary.overrideCount}件)を全て自動に戻す</span>
                          </button>
                        )}
                      </div>

                    {/* 年月＋期間フィルタ横並び＋案内 */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {renderMonthSelector()}
                        <div className="flex flex-wrap items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setPersonalBlockFilter('all')}
                            className={`px-2.5 py-1 rounded-md text-xs font-bold border transition ${
                              personalBlockFilter === 'all'
                                ? 'bg-amber-600 text-white border-amber-600'
                                : 'bg-white text-gray-600 border-gray-300 hover:bg-amber-50'
                            }`}
                          >
                            全日程
                          </button>
                          {blocks.map((b, idx) => (
                            <button
                              key={b.id}
                              type="button"
                              onClick={() => setPersonalBlockFilter(String(idx))}
                              className={`px-2 py-1 rounded-md text-xs font-bold border transition ${
                                personalBlockFilter === String(idx)
                                  ? 'bg-amber-600 text-white border-amber-600'
                                  : 'bg-white text-gray-600 border-gray-300 hover:bg-amber-50'
                              }`}
                            >
                              {b.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <p className="text-[11px] text-gray-500">
                        ※○ / ◎ をタップして切替・解除（自動保存）
                      </p>
                    </div>
                  </div>

                  {/* 日別リスト */}
                  <div className="flex-1 overflow-y-auto p-2.5 sm:p-4">
                    <div className="max-w-xl mx-auto bg-white border border-gray-200 rounded-xl shadow-xs overflow-hidden">
                      {/* 列見出し（昼 / 夜） */}
                      <div className="sticky top-0 z-10 px-3 sm:px-4 py-1.5 bg-gray-50 border-b border-gray-200 flex items-center justify-between gap-2 text-[11px] font-extrabold text-gray-600">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-16 shrink-0">日付</span>
                          <span>シフト</span>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className="w-[74px] text-center">昼</span>
                          <span className="w-[38px] text-center">夜</span>
                          <span className="w-[24px]" />
                        </div>
                      </div>

                      <div className="divide-y divide-gray-100">
                        {filteredPersonalItems.map((item) => {
                          const isSun = item.weekday === 0;
                          const isSat = item.weekday === 6;
                          const isHol = checkIsHoliday(item.day);
                          const dayColor =
                            isSun || isHol
                              ? 'text-red-600'
                              : isSat
                                ? 'text-blue-600'
                                : 'text-gray-800';
                          const shiftDef = item.shiftCode ? shiftDefs[item.shiftCode] : null;
                          const shiftLabel = shiftDef?.label || item.shiftCode || '―';
                          const lunchKey = `${myStaff.id}_${item.day}_lunch`;
                          const dinnerKey = `${myStaff.id}_${item.day}_dinner`;

                          return (
                            <div
                              key={item.day}
                              className={`px-3 sm:px-4 py-1.5 flex items-center justify-between gap-2 ${
                                isSun || isHol ? 'bg-red-50/25' : ''
                              }`}
                            >
                              {/* 日付＋シフト */}
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className={`w-16 shrink-0 font-extrabold text-xs sm:text-sm ${dayColor}`}>
                                  {viewMonth}/{item.day}
                                  <span className="text-[11px] ml-0.5 font-bold">
                                    ({WEEKDAY_LABELS[item.weekday]})
                                  </span>
                                </div>
                                <span
                                  className={`px-2 py-0.5 rounded text-xs font-bold border min-w-[44px] text-center truncate ${
                                    item.shiftCode
                                      ? 'bg-gray-50 border-gray-200 ' + (shiftDef?.text || 'text-gray-800')
                                      : 'bg-gray-50/60 border-gray-100 text-gray-400'
                                  }`}
                                >
                                  {shiftLabel}
                                </span>
                              </div>

                              {/* 昼（○ / ◎ スイッチ）・夜（○ トグル） */}
                              <div className="flex items-center gap-3 shrink-0">
                                {/* 昼列: ○ / ◎ */}
                                <div className="relative flex items-center justify-center gap-1.5 w-[74px]">
                                  <button
                                    type="button"
                                    disabled={savingCellKey === lunchKey}
                                    onClick={() =>
                                      handleTogglePersonalMark(
                                        myStaff,
                                        item.day,
                                        'lunch',
                                        MEAL_MARK_KIMIZU,
                                        item
                                      )
                                    }
                                    className={`w-8 h-8 rounded-lg text-sm font-extrabold border transition flex items-center justify-center ${
                                      item.lunch === MEAL_MARK_KIMIZU
                                        ? 'bg-blue-600 text-white border-blue-600 shadow-2xs hover:bg-blue-700'
                                        : 'bg-white text-gray-300 border-gray-200 hover:border-blue-300 hover:text-blue-600'
                                    }`}
                                  >
                                    ○
                                  </button>
                                  <button
                                    type="button"
                                    disabled={savingCellKey === lunchKey}
                                    onClick={() =>
                                      handleTogglePersonalMark(
                                        myStaff,
                                        item.day,
                                        'lunch',
                                        MEAL_MARK_KIKURI,
                                        item
                                      )
                                    }
                                    className={`w-8 h-8 rounded-lg text-sm font-extrabold border transition flex items-center justify-center ${
                                      item.lunch === MEAL_MARK_KIKURI
                                        ? 'bg-amber-500 text-white border-amber-500 shadow-2xs hover:bg-amber-600'
                                        : 'bg-white text-gray-300 border-gray-200 hover:border-amber-300 hover:text-amber-600'
                                    }`}
                                  >
                                    ◎
                                  </button>
                                  {item.lunchOverridden && (
                                    <span
                                      className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-orange-500 border border-white pointer-events-none"
                                      title="手動変更済"
                                    />
                                  )}
                                </div>

                                {/* 夜列: ○ */}
                                <div className="relative flex items-center justify-center w-[38px]">
                                  <button
                                    type="button"
                                    disabled={savingCellKey === dinnerKey}
                                    onClick={() =>
                                      handleTogglePersonalMark(
                                        myStaff,
                                        item.day,
                                        'dinner',
                                        MEAL_MARK_KIMIZU,
                                        item
                                      )
                                    }
                                    className={`w-8 h-8 rounded-lg text-sm font-extrabold border transition flex items-center justify-center ${
                                      item.dinner === MEAL_MARK_KIMIZU
                                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs hover:bg-indigo-700'
                                        : 'bg-white text-gray-300 border-gray-200 hover:border-indigo-300 hover:text-indigo-600'
                                    }`}
                                  >
                                    ○
                                  </button>
                                  {item.dinnerOverridden && (
                                    <span
                                      className="absolute -top-0.5 right-0 w-2 h-2 rounded-full bg-orange-500 border border-white pointer-events-none"
                                      title="手動変更済"
                                    />
                                  )}
                                </div>

                                {/* この日の手動変更リセット */}
                                {item.lunchOverridden || item.dinnerOverridden ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      let nextOv = overrides?.[myStaff.id] || {};
                                      nextOv = applyStaffMealOverride(nextOv, item.day, 'lunch', undefined);
                                      nextOv = applyStaffMealOverride(nextOv, item.day, 'dinner', undefined);
                                      persistStaffOverrides(myStaff.id, nextOv);
                                    }}
                                    className="w-[24px] h-7 flex items-center justify-center rounded-md text-orange-600 hover:bg-orange-50 transition"
                                    title="この日をシフト自動反映に戻す"
                                  >
                                    <RotateCcw size={13} />
                                  </button>
                                ) : (
                                  <div className="w-[24px]" />
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
            );
          })()}

          {/* ==================== タブ3: 食事設定（管理者専用） ==================== */}
          {activeTab === 'settings' && isEditable && (
            <div className="flex-1 flex flex-col overflow-hidden">
              {/* サブタブ */}
              <div className="px-3 sm:px-5 py-2.5 bg-white border-b flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="inline-flex rounded-lg border border-gray-200 bg-gray-100 p-0.5">
                  <button
                    type="button"
                    onClick={() => setSettingsSubTab('staff')}
                    className={`px-3 py-1 rounded-md text-xs font-bold transition ${
                      settingsSubTab === 'staff'
                        ? 'bg-white text-amber-800 shadow-xs'
                        : 'text-gray-600 hover:text-gray-800'
                    }`}
                  >
                    対象職員・並び順（{orderedMealStaff.length}名）
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettingsSubTab('shifts')}
                    className={`px-3 py-1 rounded-md text-xs font-bold transition flex items-center gap-1.5 ${
                      settingsSubTab === 'shifts'
                        ? 'bg-white text-amber-800 shadow-xs'
                        : 'text-gray-600 hover:text-gray-800'
                    }`}
                  >
                    <span>対象シフト設定</span>
                    {customRuleCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-extrabold">
                        カスタム {customRuleCount}
                      </span>
                    )}
                  </button>
                </div>

                <div className="text-[11px] text-gray-500">
                  ※すべての変更は自動で保存されます
                </div>
              </div>

              {/* サブタブA: 対象職員・並び順 */}
              {settingsSubTab === 'staff' && (
                <div className="flex-1 overflow-y-auto p-3 sm:p-5">
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 max-w-6xl mx-auto">
                    {/* 左: 対象職員（並び替え可能） */}
                    <div className="bg-white border border-amber-200 rounded-xl shadow-xs flex flex-col overflow-hidden">
                      <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-2">
                        <div>
                          <h3 className="text-xs sm:text-sm font-extrabold text-amber-950">
                            食事表に載せる職員（専用並び順）
                          </h3>
                          <p className="text-[11px] text-amber-800/80">
                            「注文」ONの職員が表示されます。各チェック（昼・夜・木クリ・半休）が入った区分のみ自動注文されます
                          </p>
                        </div>
                        {staffOrder.length > 0 && (
                          <button
                            type="button"
                            onClick={handleResetStaffOrder}
                            className="text-[11px] font-bold text-amber-800 hover:bg-amber-100 px-2 py-1 rounded border border-amber-300 shrink-0"
                            title="職員設定の表示順に戻す"
                          >
                            順番リセット
                          </button>
                        )}
                      </div>

                      {orderedMealStaff.length === 0 ? (
                        <div className="p-6 text-center text-xs text-gray-400">
                          右側の「対象外の職員」で「注文」にチェックを入れると、こちらへ移行します。
                        </div>
                      ) : (
                        <div className="divide-y divide-gray-100 max-h-[62vh] overflow-y-auto">
                          {orderedMealStaff.map((staff, idx) => {
                            const mc = resolveStaffMealConfig(staff);
                            return (
                              <div
                                key={staff.id}
                                draggable
                                onDragStart={() => setDragStaffId(staff.id)}
                                onDragOver={(e) => e.preventDefault()}
                                onDrop={(e) => {
                                  e.preventDefault();
                                  handleDropMealStaff(dragStaffId, staff.id);
                                  setDragStaffId(null);
                                }}
                                onDragEnd={() => setDragStaffId(null)}
                                className={`px-3 py-2 flex flex-wrap items-center justify-between gap-2 hover:bg-amber-50/40 cursor-grab active:cursor-grabbing ${
                                  dragStaffId === staff.id ? 'opacity-50 bg-amber-50' : ''
                                }`}
                              >
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <GripVertical size={14} className="text-gray-400 shrink-0" />
                                  <span className="text-[11px] font-bold text-gray-400 w-5 text-right shrink-0">
                                    {idx + 1}
                                  </span>
                                  <div className="min-w-0">
                                    <div className="text-xs font-bold text-gray-800 truncate">
                                      {staff.name}
                                    </div>
                                    <div className="text-[10px] text-gray-400">{staff.jobTitle}</div>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2 shrink-0">
                                  <div className="inline-flex flex-wrap items-center gap-2 bg-amber-50/60 border border-amber-200/80 rounded-lg px-2 py-1 text-[11px] font-bold">
                                    <label className="inline-flex items-center gap-1 cursor-pointer text-amber-950">
                                      <input
                                        type="checkbox"
                                        className="w-3.5 h-3.5 accent-amber-600"
                                        checked={mc.enabled}
                                        onChange={(e) =>
                                          handleChangeStaffMealConfig(staff, { enabled: e.target.checked })
                                        }
                                      />
                                      <span>注文</span>
                                    </label>
                                    <span className="text-amber-400 select-none">：</span>
                                    <label className="inline-flex items-center gap-1 cursor-pointer text-sky-800">
                                      <input
                                        type="checkbox"
                                        className="w-3.5 h-3.5 accent-sky-600"
                                        checked={mc.lunch}
                                        onChange={(e) =>
                                          handleChangeStaffMealConfig(staff, { lunch: e.target.checked })
                                        }
                                      />
                                      <span>昼</span>
                                    </label>
                                    <label className="inline-flex items-center gap-1 cursor-pointer text-indigo-800">
                                      <input
                                        type="checkbox"
                                        className="w-3.5 h-3.5 accent-indigo-600"
                                        checked={mc.dinner}
                                        onChange={(e) =>
                                          handleChangeStaffMealConfig(staff, { dinner: e.target.checked })
                                        }
                                      />
                                      <span>夜</span>
                                    </label>
                                    <label className="inline-flex items-center gap-1 cursor-pointer text-amber-800">
                                      <input
                                        type="checkbox"
                                        className="w-3.5 h-3.5 accent-amber-500"
                                        checked={mc.kikuri}
                                        onChange={(e) =>
                                          handleChangeStaffMealConfig(staff, { kikuri: e.target.checked })
                                        }
                                      />
                                      <span>木クリ</span>
                                    </label>
                                    <label className="inline-flex items-center gap-1 cursor-pointer text-emerald-800">
                                      <input
                                        type="checkbox"
                                        className="w-3.5 h-3.5 accent-emerald-600"
                                        checked={mc.half}
                                        onChange={(e) =>
                                          handleChangeStaffMealConfig(staff, { half: e.target.checked })
                                        }
                                      />
                                      <span>半休</span>
                                    </label>
                                  </div>

                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      disabled={idx === 0}
                                      onClick={() => handleMoveMealStaff(staff.id, 'up')}
                                      className="p-1 rounded border border-gray-200 hover:bg-gray-100 disabled:opacity-30"
                                      title="上へ移動"
                                    >
                                      <ArrowUp size={13} />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={idx === orderedMealStaff.length - 1}
                                      onClick={() => handleMoveMealStaff(staff.id, 'down')}
                                      className="p-1 rounded border border-gray-200 hover:bg-gray-100 disabled:opacity-30"
                                      title="下へ移動"
                                    >
                                      <ArrowDown size={13} />
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* 右: 対象外の職員（注文チェックで左へ移行） */}
                    <div className="bg-white border border-gray-200 rounded-xl shadow-xs flex flex-col overflow-hidden">
                      <div className="px-4 py-2.5 bg-gray-50 border-b border-gray-200">
                        <h3 className="text-xs sm:text-sm font-extrabold text-gray-800">
                          対象外の職員（{inactiveMealStaff.length}名）
                        </h3>
                        <p className="text-[11px] text-gray-500">
                          「注文」にチェックを入れると左側の食事表対象へ移行します（職員設定とも連動）
                        </p>
                      </div>

                      {inactiveMealStaff.length === 0 ? (
                        <div className="p-6 text-center text-xs text-gray-400">
                          すべての職員が食事対象になっています。
                        </div>
                      ) : (
                        <div className="divide-y divide-gray-100 max-h-[62vh] overflow-y-auto">
                          {inactiveMealStaff.map((staff) => {
                            const mc = resolveStaffMealConfig(staff);
                            return (
                              <div
                                key={staff.id}
                                className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 hover:bg-gray-50"
                              >
                                <div className="min-w-0">
                                  <div className="text-xs font-bold text-gray-700 truncate">
                                    {staff.name}
                                  </div>
                                  <div className="text-[10px] text-gray-400">{staff.jobTitle}</div>
                                </div>
                                <div className="inline-flex flex-wrap items-center gap-2 bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 text-[11px] font-bold shrink-0">
                                  <label className="inline-flex items-center gap-1 cursor-pointer text-gray-800">
                                    <input
                                      type="checkbox"
                                      className="w-3.5 h-3.5 accent-amber-600"
                                      checked={false}
                                      onChange={(e) =>
                                        handleChangeStaffMealConfig(staff, { enabled: e.target.checked })
                                      }
                                    />
                                    <span>注文</span>
                                  </label>
                                  <span className="text-gray-300 select-none">：</span>
                                  <label className="inline-flex items-center gap-1 cursor-pointer text-gray-500">
                                    <input
                                      type="checkbox"
                                      className="w-3.5 h-3.5 accent-sky-600"
                                      checked={mc.lunch}
                                      onChange={(e) =>
                                        handleChangeStaffMealConfig(staff, { lunch: e.target.checked })
                                      }
                                    />
                                    <span>昼</span>
                                  </label>
                                  <label className="inline-flex items-center gap-1 cursor-pointer text-gray-500">
                                    <input
                                      type="checkbox"
                                      className="w-3.5 h-3.5 accent-indigo-600"
                                      checked={mc.dinner}
                                      onChange={(e) =>
                                        handleChangeStaffMealConfig(staff, { dinner: e.target.checked })
                                      }
                                    />
                                    <span>夜</span>
                                  </label>
                                  <label className="inline-flex items-center gap-1 cursor-pointer text-gray-500">
                                    <input
                                      type="checkbox"
                                      className="w-3.5 h-3.5 accent-amber-500"
                                      checked={mc.kikuri}
                                      onChange={(e) =>
                                        handleChangeStaffMealConfig(staff, { kikuri: e.target.checked })
                                      }
                                    />
                                    <span>木クリ</span>
                                  </label>
                                  <label className="inline-flex items-center gap-1 cursor-pointer text-gray-500">
                                    <input
                                      type="checkbox"
                                      className="w-3.5 h-3.5 accent-emerald-600"
                                      checked={mc.half}
                                      onChange={(e) =>
                                        handleChangeStaffMealConfig(staff, { half: e.target.checked })
                                      }
                                    />
                                    <span>半休</span>
                                  </label>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* サブタブB: 対象シフト設定 */}
              {settingsSubTab === 'shifts' && (
                <div className="flex-1 overflow-y-auto p-3 sm:p-5">
                  <div className="max-w-3xl mx-auto space-y-3">
                    <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-amber-900">
                        各シフトの自動反映を <strong>○ / ◎</strong> のタップで切替・解除します（昼は ○/◎ スイッチ、夜は ○ で有効化）。
                      </p>
                      {customRuleCount > 0 && (
                        <button
                          type="button"
                          onClick={handleResetAllShiftRules}
                          className="text-xs font-bold text-amber-900 bg-white hover:bg-amber-100 border border-amber-300 px-2.5 py-1 rounded-lg flex items-center gap-1 shrink-0"
                        >
                          <RotateCcw size={12} />
                          <span>すべて初期ルールに戻す</span>
                        </button>
                      )}
                    </div>

                    {/* 共通の列見出し（昼 / 夜） */}
                    <div className="sticky top-0 z-10 bg-gray-100/95 backdrop-blur-xs border border-gray-200 rounded-lg px-4 py-1.5 flex items-center justify-between gap-2 text-[11px] font-extrabold text-gray-600 shadow-2xs">
                      <span>シフト</span>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="w-[74px] text-center">昼</span>
                        <span className="w-[38px] text-center">夜</span>
                        <span className="w-[24px]" />
                      </div>
                    </div>

                    {groupedWorkShifts.map(({ category, shifts }) => (
                      <div
                        key={category.id}
                        className="bg-white border border-gray-200 rounded-xl shadow-xs overflow-hidden"
                      >
                        <div className="px-4 py-1.5 bg-gray-50 border-b border-gray-200 flex items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded text-xs font-bold ${
                              category.color || 'bg-gray-100 text-gray-800'
                            }`}
                          >
                            {category.label}
                          </span>
                          <span className="text-[11px] text-gray-500">
                            {shifts.length}シフト
                          </span>
                        </div>

                        <div className="divide-y divide-gray-100">
                          {shifts.map((sh) => {
                            const resolved = resolveShiftMealRule(
                              sh.code,
                              shiftDefs,
                              categoryDefs,
                              shiftMealRules
                            );
                            return (
                              <div
                                key={sh.code}
                                className="px-4 py-1.5 flex items-center justify-between gap-2 hover:bg-gray-50/70"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span
                                    className={`inline-flex items-center justify-center min-w-[44px] px-2 py-0.5 rounded border border-gray-200 bg-white font-extrabold text-xs shrink-0 ${
                                      sh.text || 'text-gray-800'
                                    }`}
                                  >
                                    {sh.label || sh.code}
                                  </span>
                                  <div className="text-[11px] text-gray-500 truncate">
                                    <span className="font-mono text-gray-700 font-bold">
                                      {sh.code}
                                    </span>
                                    {sh.time && sh.time !== '-' && (
                                      <span className="ml-1.5 text-gray-400">{sh.time}</span>
                                    )}
                                  </div>
                                  {resolved.isCustom && (
                                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-orange-100 text-orange-800 shrink-0">
                                      変更済
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center gap-3 shrink-0">
                                  {/* 昼列: ○ / ◎ スイッチ */}
                                  <div className="flex items-center justify-center gap-1.5 w-[74px]">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleChangeShiftMealRule(
                                          sh.code,
                                          'lunch',
                                          resolved.lunch === MEAL_MARK_KIMIZU ? '' : MEAL_MARK_KIMIZU
                                        )
                                      }
                                      className={`w-8 h-8 rounded-lg text-sm font-extrabold border transition flex items-center justify-center ${
                                        resolved.lunch === MEAL_MARK_KIMIZU
                                          ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                                          : 'bg-white text-gray-300 border-gray-200 hover:border-blue-300 hover:text-blue-600'
                                      }`}
                                    >
                                      ○
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleChangeShiftMealRule(
                                          sh.code,
                                          'lunch',
                                          resolved.lunch === MEAL_MARK_KIKURI ? '' : MEAL_MARK_KIKURI
                                        )
                                      }
                                      className={`w-8 h-8 rounded-lg text-sm font-extrabold border transition flex items-center justify-center ${
                                        resolved.lunch === MEAL_MARK_KIKURI
                                          ? 'bg-amber-500 text-white border-amber-500 shadow-2xs'
                                          : 'bg-white text-gray-300 border-gray-200 hover:border-amber-300 hover:text-amber-600'
                                      }`}
                                    >
                                      ◎
                                    </button>
                                  </div>

                                  {/* 夜列: ○ トグル */}
                                  <div className="flex items-center justify-center w-[38px]">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleChangeShiftMealRule(
                                          sh.code,
                                          'dinner',
                                          resolved.dinner === MEAL_MARK_KIMIZU ? '' : MEAL_MARK_KIMIZU
                                        )
                                      }
                                      className={`w-8 h-8 rounded-lg text-sm font-extrabold border transition flex items-center justify-center ${
                                        resolved.dinner === MEAL_MARK_KIMIZU
                                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                                          : 'bg-white text-gray-300 border-gray-200 hover:border-indigo-300 hover:text-indigo-600'
                                      }`}
                                    >
                                      ○
                                    </button>
                                  </div>

                                  {resolved.isCustom ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const nextRules = { ...shiftMealRules };
                                        delete nextRules[sh.code];
                                        onUpdateMealSettings?.({
                                          ...mealSettings,
                                          shiftMealRules: nextRules,
                                        });
                                      }}
                                      className="w-[24px] h-7 flex items-center justify-center rounded text-orange-600 hover:bg-orange-50"
                                      title="初期ルールに戻す"
                                    >
                                      <RotateCcw size={13} />
                                    </button>
                                  ) : (
                                    <div className="w-[24px]" />
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default MealScheduleModal;
