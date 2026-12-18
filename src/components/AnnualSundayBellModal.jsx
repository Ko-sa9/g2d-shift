import React, { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from 'react';
import {
  X,
  Bell,
  ChevronLeft,
  ChevronRight,
  Wand2,
  ArrowLeftRight,
  Printer,
  RefreshCw,
  AlertTriangle,
  Check,
  Loader2,
  Trash2,
  PauseCircle,
  PlayCircle,
  GripHorizontal,
} from 'lucide-react';
import { doc, getDoc, setDoc, updateDoc, onSnapshot } from 'firebase/firestore';
import { computePaperFitMetrics } from '../utils/printExport';
import { createSafeBackdropProps } from '../utils/modalBackdrop';

const MONTHS_1_TO_12 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

// 指定年月の全日曜日（日付配列）を返す
const getSundaysInMonth = (year, month) => {
  const daysInMonth = new Date(year, month, 0).getDate();
  const sundays = [];
  for (let d = 1; d <= daysInMonth; d++) {
    if (new Date(year, month - 1, d).getDay() === 0) {
      sundays.push(d);
    }
  }
  return sundays;
};

// 指定年の1〜12月すべての全日曜日マップを返す
const getSundaysByMonthForYear = (year) => {
  const map = {};
  MONTHS_1_TO_12.forEach((m) => {
    map[m] = getSundaysInMonth(year, m);
  });
  return map;
};

// 氏名の姓だけ（短縮表示用）
const getShortStaffName = (name = '') => {
  const trimmed = String(name || '').trim();
  if (!trimmed) return '';
  const parts = trimmed.split(/[\s\u3000]+/);
  return parts[0] || trimmed;
};

// assignments[staffId][monthStr] の正規化（重複排除＆昇順ソート）
const normalizeAssignments = (raw) => {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  Object.entries(raw).forEach(([sid, monthMap]) => {
    if (!monthMap || typeof monthMap !== 'object') return;
    const cleanMonths = {};
    Object.entries(monthMap).forEach(([mKey, daysVal]) => {
      const mNum = Number(mKey);
      if (!Number.isInteger(mNum) || mNum < 1 || mNum > 12) return;
      const arr = Array.isArray(daysVal)
        ? daysVal
        : daysVal !== null && daysVal !== undefined && daysVal !== ''
          ? [Number(daysVal)]
          : [];
      const uniq = Array.from(new Set(arr.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 1 && n <= 31))).sort(
        (a, b) => a - b
      );
      if (uniq.length > 0) {
        cleanMonths[String(mNum)] = uniq;
      }
    });
    if (Object.keys(cleanMonths).length > 0) {
      out[sid] = cleanMonths;
    }
  });
  return out;
};

// 指定年の1月第1日曜の担当者IDを取得
const findJanFirstSundayStaffId = (assignments, year) => {
  const janSundays = getSundaysInMonth(year, 1);
  if (janSundays.length === 0) return null;
  const firstSun = janSundays[0];
  for (const [sid, monthMap] of Object.entries(assignments || {})) {
    const arr = monthMap?.['1'];
    if (Array.isArray(arr) && arr.includes(firstSun)) {
      return sid;
    }
  }
  return null;
};

// 年間ローテーションを自動生成（全52〜53週の日曜を順番に割当）
const buildAnnualRotationAssignments = ({ year, activeStaffList, startStaffId, direction }) => {
  if (!Array.isArray(activeStaffList) || activeStaffList.length === 0) return {};
  const n = activeStaffList.length;
  let cursor = activeStaffList.findIndex((s) => s.id === startStaffId);
  if (cursor < 0) cursor = direction === 'up' ? n - 1 : 0;

  const step = direction === 'up' ? -1 : 1;
  const nextAssignments = {};
  const sundaysByMonth = getSundaysByMonthForYear(year);

  MONTHS_1_TO_12.forEach((m) => {
    const mKey = String(m);
    sundaysByMonth[m].forEach((sunDay) => {
      const staff = activeStaffList[cursor];
      if (!nextAssignments[staff.id]) nextAssignments[staff.id] = {};
      if (!nextAssignments[staff.id][mKey]) nextAssignments[staff.id][mKey] = [];
      nextAssignments[staff.id][mKey].push(sunDay);
      cursor = (cursor + step + n) % n;
    });
  });

  return normalizeAssignments(nextAssignments);
};

// 対象月の勤務表（schedules/schedule_{year}_{month}）の日曜ベルのみを年間予定表に合わせて同期（平日・土曜ベルは一切維持）
const syncMonthsSundayBellsToSchedules = async ({ db, appId, targetYear, monthsToSync, assignments }) => {
  const uniqueMonths = Array.from(
    new Set((monthsToSync || []).map((m) => Number(m)).filter((m) => Number.isInteger(m) && m >= 1 && m <= 12))
  );
  if (uniqueMonths.length === 0) return;

  await Promise.all(
    uniqueMonths.map(async (m) => {
      const mKey = String(m);
      const sundays = getSundaysInMonth(targetYear, m);
      const sundaySet = new Set(sundays);
      const scheduleId = `schedule_${targetYear}_${m}`;
      const scheduleRef = doc(db, 'artifacts', appId, 'public', 'data', 'schedules', scheduleId);
      const snap = await getDoc(scheduleRef);
      const existingData = snap.exists() ? snap.data() : {};
      const existingBells = existingData.bells && typeof existingData.bells === 'object' ? existingData.bells : {};

      // 既存の平日・土曜ベルを残しつつ、日曜ベルのみクリア
      const nextBells = {};
      Object.entries(existingBells).forEach(([sid, dayMap]) => {
        if (!dayMap || typeof dayMap !== 'object') return;
        const kept = {};
        Object.entries(dayMap).forEach(([dKey, val]) => {
          const dNum = Number(dKey);
          if (!sundaySet.has(dNum) && val) {
            kept[dKey] = val;
          }
        });
        if (Object.keys(kept).length > 0) {
          nextBells[sid] = kept;
        }
      });

      // 年間予定表で割り当てられている日曜ベルをセット
      Object.entries(assignments || {}).forEach(([sid, monthMap]) => {
        const days = monthMap?.[mKey];
        if (!Array.isArray(days) || days.length === 0) return;
        days.forEach((dNum) => {
          if (!sundaySet.has(Number(dNum))) return;
          if (!nextBells[sid]) nextBells[sid] = {};
          nextBells[sid][String(dNum)] = true;
        });
      });

      if (snap.exists()) {
        // updateDoc を使うことで bells マップ全体を安全に置換（setDoc+merge だと削除した日曜キーが残ってしまうため）
        await updateDoc(scheduleRef, {
          bells: nextBells,
          updatedAt: new Date().toISOString(),
        });
      } else {
        // まだ勤務表ドキュメントが無い月でも、日曜ベルが1件以上ある場合のみ作成して先行反映
        if (Object.keys(nextBells).length > 0) {
          await setDoc(
            scheduleRef,
            {
              shifts: {},
              tasks: {},
              bells: nextBells,
              leaders: {},
              userInputs: {},
              updatedAt: new Date().toISOString(),
            },
            { merge: true }
          );
        }
      }
    })
  );
};

export default function AnnualSundayBellModal({
  isOpen,
  onClose,
  initialYear,
  staffList,
  appUser,
  isEditable,
  db,
  appId,
  onNotify,
}) {
  const [targetYear, setTargetYear] = useState(initialYear || new Date().getFullYear());
  const [assignments, setAssignments] = useState({});
  const [pausedStaffIds, setPausedStaffIds] = useState([]);
  const [swapNotes, setSwapNotes] = useState({});
  const [currentRotationMeta, setCurrentRotationMeta] = useState(null);
  const [prevYearAssignments, setPrevYearAssignments] = useState({});
  const [prevYearRotationMeta, setPrevYearRotationMeta] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  // ピッカー（セルクリックで日曜ボタン選択・fixed自動配置＆ドラッグ移動対応）
  const [pickerCell, setPickerCell] = useState(null); // { staffId, month, rect }
  const pickerPopoverRef = useRef(null);
  const pickerManualPosRef = useRef(null);
  // 逆引きピッカー（下部SUNDAYセルクリックで職員選択・fixed自動配置＆ドラッグ移動対応）
  const [sundayQuickPicker, setSundayQuickPicker] = useState(null); // { month, day, rect }
  const sundayPopoverRef = useRef(null);
  const sundayManualPosRef = useRef(null);
  // ドラッグ移動共通制御
  const popupDragCleanupRef = useRef(null);
  const popupJustDraggedRef = useRef(false);
  // 交代（スワップ）モード
  const [swapMode, setSwapMode] = useState(false);
  const [swapSource, setSwapSource] = useState(null); // { staffId, month }
  // ローテーション自動作成パネル
  const [showRotatePanel, setShowRotatePanel] = useState(false);
  const [rotDirection, setRotDirection] = useState('up'); // 'up' (下から上: 写真と同じ) | 'down' (上から下)
  const [rotStartStaffId, setRotStartStaffId] = useState('');
  const [rotBlockSize, setRotBlockSize] = useState(4);
  const [rotAutoShiftHint, setRotAutoShiftHint] = useState('');
  const printRootRef = useRef(null);
  const printInnerRef = useRef(null);
  const [printFit, setPrintFit] = useState({ width: 740, height: 1000, scale: 1 });

  const handlePrintA4 = () => {
    const rootEl = printRootRef.current;
    const innerEl = printInnerRef.current;
    if (rootEl && innerEl) {
      const prevStyle = rootEl.getAttribute('style') || '';
      rootEl.style.display = 'block';
      rootEl.style.position = 'fixed';
      rootEl.style.left = '-99999px';
      rootEl.style.top = '0';
      rootEl.style.visibility = 'hidden';
      const w = innerEl.offsetWidth || 740;
      const h = innerEl.offsetHeight || 1000;
      if (prevStyle) {
        rootEl.setAttribute('style', prevStyle);
      } else {
        rootEl.removeAttribute('style');
      }
      const metrics = computePaperFitMetrics({
        paperSize: 'A4',
        orientation: 'portrait',
        marginMm: 6,
        contentWidth: w,
        contentHeight: h,
        fitMode: 'auto',
        allowUpscale: true,
        minScale: 0.25,
        maxScale: 1.4,
      });
      setPrintFit({ width: w, height: h, scale: metrics.autoFitScale });
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          window.print();
        });
      });
      return;
    }
    window.print();
  };

  // 共通: 選択セルの右側へ表示し、右端なら左側へ自動反転＋縦方向も画面内へ収める位置計算
  const positionPopoverBesideCell = useCallback((el, rect, manualPosRef) => {
    if (!el || !rect) return;
    const margin = 12;
    const gap = 6;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pw = el.offsetWidth || 224;
    const ph = el.offsetHeight || 220;

    if (manualPosRef.current) {
      const clampedLeft = Math.max(margin, Math.min(manualPosRef.current.left, vw - pw - margin));
      const clampedTop = Math.max(margin, Math.min(manualPosRef.current.top, vh - ph - margin));
      manualPosRef.current = { left: clampedLeft, top: clampedTop };
      el.style.left = `${Math.round(clampedLeft)}px`;
      el.style.top = `${Math.round(clampedTop)}px`;
      el.style.visibility = 'visible';
      return;
    }

    // 横方向: 基本はセルの右側、右端にはみ出す場合はセルの左側へ自動反転
    let left = rect.right + gap;
    if (left + pw > vw - margin) {
      const leftSide = rect.left - pw - gap;
      if (leftSide >= margin) {
        left = leftSide;
      } else {
        left = Math.max(margin, vw - pw - margin);
      }
    }
    left = Math.max(margin, Math.min(left, vw - pw - margin));

    // 縦方向: 基本はセル上端揃え、画面下端からはみ出す場合は下端に収まる高さまで上へスライド
    let top = rect.top;
    if (top + ph > vh - margin) {
      top = vh - ph - margin;
    }
    top = Math.max(margin, top);

    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
    el.style.visibility = 'visible';
  }, []);

  // 共通: GPU translate3d による1:1スムーズドラッグ移動ハンドラ（シフト表ポップアップと同様）
  const startPopoverDrag = useCallback((e, popoverRef, manualPosRef) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.target instanceof Element && e.target.closest('button')) return;
    const popupEl = popoverRef.current;
    if (!popupEl) return;

    e.preventDefault();
    e.stopPropagation();

    if (popupDragCleanupRef.current) {
      popupDragCleanupRef.current();
    }

    const handleEl = e.currentTarget;
    const pointerId = e.pointerId;
    try {
      handleEl.setPointerCapture?.(pointerId);
    } catch {
      // ignore
    }

    const rect = popupEl.getBoundingClientRect();
    const originLeft = rect.left;
    const originTop = rect.top;
    const pw = rect.width;
    const ph = rect.height;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const minLeft = margin;
    const maxLeft = Math.max(margin, vw - pw - margin);
    const minTop = margin;
    const maxTop = Math.max(margin, vh - ph - margin);

    const startX = e.clientX;
    const startY = e.clientY;
    let lastDx = 0;
    let lastDy = 0;
    let hasMoved = false;

    const prevUserSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'grabbing';
    popupEl.style.left = `${originLeft}px`;
    popupEl.style.top = `${originTop}px`;
    popupEl.style.willChange = 'transform';

    const onPointerMove = (moveEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      const rawDx = moveEvent.clientX - startX;
      const rawDy = moveEvent.clientY - startY;
      if (!hasMoved && Math.abs(rawDx) + Math.abs(rawDy) < 1) return;
      hasMoved = true;

      const targetLeft = Math.max(minLeft, Math.min(originLeft + rawDx, maxLeft));
      const targetTop = Math.max(minTop, Math.min(originTop + rawDy, maxTop));
      lastDx = targetLeft - originLeft;
      lastDy = targetTop - originTop;
      popupEl.style.transform = `translate3d(${lastDx}px, ${lastDy}px, 0)`;
    };

    const cleanup = (endEvent) => {
      if (endEvent && endEvent.pointerId !== undefined && endEvent.pointerId !== pointerId) return;
      try {
        if (handleEl.hasPointerCapture?.(pointerId)) {
          handleEl.releasePointerCapture(pointerId);
        }
      } catch {
        // ignore
      }
      document.body.style.userSelect = prevUserSelect;
      document.body.style.cursor = prevCursor;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      handleEl.removeEventListener('lostpointercapture', cleanup);
      if (popupDragCleanupRef.current === cleanup) {
        popupDragCleanupRef.current = null;
      }

      popupEl.style.transform = '';
      popupEl.style.willChange = '';
      if (hasMoved) {
        const finalLeft = originLeft + lastDx;
        const finalTop = originTop + lastDy;
        manualPosRef.current = { left: finalLeft, top: finalTop };
        popupEl.style.left = `${Math.round(finalLeft)}px`;
        popupEl.style.top = `${Math.round(finalTop)}px`;
        popupJustDraggedRef.current = true;
        setTimeout(() => {
          popupJustDraggedRef.current = false;
        }, 100);
      }
    };

    popupDragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
    handleEl.addEventListener('lostpointercapture', cleanup);
  }, []);

  // 日曜ピッカーの表示位置をセルの右横（端は左横）へ自動配置
  useLayoutEffect(() => {
    if (!pickerCell || !pickerCell.rect) {
      pickerManualPosRef.current = null;
      return;
    }
    const update = () => positionPopoverBesideCell(pickerPopoverRef.current, pickerCell.rect, pickerManualPosRef);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [pickerCell, assignments, positionPopoverBesideCell]);

  // 下部SUNDAY逆引きピッカーの表示位置もセルの右横（端は左横）へ自動配置
  useLayoutEffect(() => {
    if (!sundayQuickPicker || !sundayQuickPicker.rect) {
      sundayManualPosRef.current = null;
      return;
    }
    const update = () =>
      positionPopoverBesideCell(sundayPopoverRef.current, sundayQuickPicker.rect, sundayManualPosRef);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [sundayQuickPicker, positionPopoverBesideCell]);

  // アンマウント時にドラッグリスナーを確実にクリーンアップ
  useEffect(() => {
    return () => {
      if (popupDragCleanupRef.current) {
        popupDragCleanupRef.current();
      }
    };
  }, []);

  // モーダルを開いたときに現在の表示年へ合わせる
  useEffect(() => {
    if (isOpen && initialYear) {
      setTargetYear(initialYear);
      setPickerCell(null);
      setSundayQuickPicker(null);
      setSwapMode(false);
      setSwapSource(null);
    }
  }, [isOpen, initialYear]);

  // 対象職員一覧（職員設定で「日曜ベル可能」がONの人、または既に当年の割当がある人）
  const eligibleStaffList = useMemo(() => {
    return (staffList || []).filter((s) => Boolean(s.canSundayBell) || Boolean(assignments[s.id]));
  }, [staffList, assignments]);

  // ローテ対象の稼働職員（休止中を除く）
  const activeRotationStaffList = useMemo(() => {
    const pausedSet = new Set(pausedStaffIds);
    return eligibleStaffList.filter((s) => Boolean(s.canSundayBell) && !pausedSet.has(s.id));
  }, [eligibleStaffList, pausedStaffIds]);

  const sundaysByMonth = useMemo(() => getSundaysByMonthForYear(targetYear), [targetYear]);

  // Firestore購読（対象年＋前年読込）
  useEffect(() => {
    if (!isOpen || !db || !appId) return;
    let cancelled = false;
    setIsLoading(true);
    const docRef = doc(db, 'artifacts', appId, 'public', 'data', 'annualSundayBells', `year_${targetYear}`);
    const unsub = onSnapshot(
      docRef,
      (snap) => {
        if (cancelled) return;
        if (snap.exists()) {
          const d = snap.data();
          setAssignments(normalizeAssignments(d.assignments || {}));
          setPausedStaffIds(Array.isArray(d.pausedStaffIds) ? d.pausedStaffIds : []);
          setSwapNotes(d.swapNotes && typeof d.swapNotes === 'object' ? d.swapNotes : {});
          setCurrentRotationMeta(d.rotationMeta || null);
          if (d.rotationMeta?.direction === 'up' || d.rotationMeta?.direction === 'down') {
            setRotDirection(d.rotationMeta.direction);
          }
        } else {
          setAssignments({});
          setPausedStaffIds([]);
          setSwapNotes({});
          setCurrentRotationMeta(null);
        }
        setIsLoading(false);
      },
      () => {
        if (!cancelled) setIsLoading(false);
      }
    );

    // 前年データ（毎年1ブロックずらし自動算出用）を取得
    const prevRef = doc(db, 'artifacts', appId, 'public', 'data', 'annualSundayBells', `year_${targetYear - 1}`);
    getDoc(prevRef)
      .then((prevSnap) => {
        if (cancelled) return;
        if (prevSnap.exists()) {
          const pd = prevSnap.data();
          setPrevYearAssignments(normalizeAssignments(pd.assignments || {}));
          setPrevYearRotationMeta(pd.rotationMeta || null);
        } else {
          setPrevYearAssignments({});
          setPrevYearRotationMeta(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPrevYearAssignments({});
          setPrevYearRotationMeta(null);
        }
      });

    return () => {
      cancelled = true;
      unsub();
    };
  }, [isOpen, targetYear, db, appId]);

  // 前年データ＆巡回方向に応じて「毎年1ブロックずらし」の開始職員を自動提案
  useEffect(() => {
    if (activeRotationStaffList.length === 0) {
      setRotStartStaffId('');
      setRotAutoShiftHint('');
      return;
    }
    const n = activeRotationStaffList.length;
    const prevJanSundaysCount = getSundaysInMonth(targetYear - 1, 1).length || 4;
    const effectiveDir =
      prevYearRotationMeta?.direction === 'up' || prevYearRotationMeta?.direction === 'down'
        ? prevYearRotationMeta.direction
        : rotDirection;
    const step = effectiveDir === 'up' ? -1 : 1;

    const prevJanFirstSid = findJanFirstSundayStaffId(prevYearAssignments, targetYear - 1);
    if (prevJanFirstSid) {
      const prevIdx = activeRotationStaffList.findIndex((s) => s.id === prevJanFirstSid);
      if (prevIdx >= 0) {
        // 前年1月のブロック（通常4名分）だけ1ブロックずらす
        const shiftedIdx = (((prevIdx + step * prevJanSundaysCount) % n) + n) % n;
        const shiftedStaff = activeRotationStaffList[shiftedIdx];
        const prevStaff = activeRotationStaffList[prevIdx];
        setRotBlockSize(prevJanSundaysCount);
        setRotStartStaffId(shiftedStaff.id);
        setRotAutoShiftHint(
          `${targetYear - 1}年1月開始（${prevStaff.name}）から1ブロック（${prevJanSundaysCount}名）ずらしを自動設定`
        );
        return;
      }
    }

    // 前年データが無い場合は基準年(2026)からの年差×1ブロック(4名)でずらし位置を計算
    const baseBlock = 4;
    const yearDelta = targetYear - 2026;
    const baseIdx = effectiveDir === 'up' ? n - 1 : 0;
    const shiftedIdx = (((baseIdx + step * yearDelta * baseBlock) % n) + n) % n;
    setRotBlockSize(baseBlock);
    setRotStartStaffId(activeRotationStaffList[shiftedIdx].id);
    setRotAutoShiftHint(
      yearDelta === 0
        ? '1月第1日曜の開始職員を選択してください（翌年からは自動で1ブロックずつずれます）'
        : `前年データ未登録のため、2026年基準から${Math.abs(yearDelta)}ブロック分ずらした職員を仮選択`
    );
  }, [activeRotationStaffList, prevYearAssignments, prevYearRotationMeta, targetYear, rotDirection]);

  // 各日曜日の担当者リスト（抜け漏れ・重複チェック用）
  const sundayAssigneeMap = useMemo(() => {
    const map = {};
    const staffById = {};
    (staffList || []).forEach((s) => {
      staffById[s.id] = s;
    });
    MONTHS_1_TO_12.forEach((m) => {
      const mKey = String(m);
      map[m] = {};
      sundaysByMonth[m].forEach((d) => {
        map[m][d] = [];
      });
      Object.entries(assignments).forEach(([sid, monthMap]) => {
        const days = monthMap?.[mKey];
        if (!Array.isArray(days)) return;
        days.forEach((d) => {
          if (map[m][d] && staffById[sid]) {
            map[m][d].push(staffById[sid]);
          }
        });
      });
    });
    return map;
  }, [assignments, staffList, sundaysByMonth]);

  // 全体サマリー（未割当日曜数・重複日曜数・全日曜数）
  const yearSummary = useMemo(() => {
    let totalSundays = 0;
    let unassignedCount = 0;
    let duplicateCount = 0;
    MONTHS_1_TO_12.forEach((m) => {
      sundaysByMonth[m].forEach((d) => {
        totalSundays += 1;
        const cnt = (sundayAssigneeMap[m]?.[d] || []).length;
        if (cnt === 0) unassignedCount += 1;
        else if (cnt > 1) duplicateCount += 1;
      });
    });
    return { totalSundays, unassignedCount, duplicateCount };
  }, [sundaysByMonth, sundayAssigneeMap]);

  // 各職員の年間回数
  const staffAnnualCountMap = useMemo(() => {
    const map = {};
    eligibleStaffList.forEach((s) => {
      let total = 0;
      const monthMap = assignments[s.id] || {};
      Object.values(monthMap).forEach((arr) => {
        if (Array.isArray(arr)) total += arr.length;
      });
      map[s.id] = total;
    });
    return map;
  }, [eligibleStaffList, assignments]);

  // 保存＋対象月の勤務表ベル自動同期
  const persistAndSync = async ({
    nextAssignments,
    nextPausedStaffIds = pausedStaffIds,
    nextSwapNotes = swapNotes,
    monthsToSync = [],
    rotationMeta = null,
    noticeText = '',
  }) => {
    if (!isEditable) return;
    const clean = normalizeAssignments(nextAssignments);
    setAssignments(clean);
    setPausedStaffIds(nextPausedStaffIds);
    setSwapNotes(nextSwapNotes);
    setIsSyncing(true);
    try {
      const docRef = doc(db, 'artifacts', appId, 'public', 'data', 'annualSundayBells', `year_${targetYear}`);
      const nextMeta = rotationMeta !== null ? rotationMeta : currentRotationMeta;
      const payload = {
        year: targetYear,
        assignments: clean,
        pausedStaffIds: nextPausedStaffIds,
        swapNotes: nextSwapNotes,
        rotationMeta: nextMeta || null,
        updatedAt: new Date().toISOString(),
      };
      if (rotationMeta !== null) {
        setCurrentRotationMeta(rotationMeta);
      }
      // merge: true はネストしたマップの削除キーを残してしまうため、ドキュメント全体を置換保存する
      await setDoc(docRef, payload);
      if (monthsToSync.length > 0) {
        await syncMonthsSundayBellsToSchedules({
          db,
          appId,
          targetYear,
          monthsToSync,
          assignments: clean,
        });
      }
      if (noticeText && onNotify) {
        onNotify(noticeText);
      }
    } catch (err) {
      console.error('年間待機番の保存・同期に失敗:', err);
      alert('年間待機番の保存・勤務表同期に失敗しました。通信状況を確認してください。');
    } finally {
      setIsSyncing(false);
    }
  };

  // 日曜ピッカーで対象セルの日付をON/OFF（他人の同日曜から移動オプション付き）
  const handleToggleSundayInCell = async (staffId, monthNum, sundayDay, { moveFromOthers = true } = {}) => {
    const mKey = String(monthNum);
    const next = normalizeAssignments(assignments);
    const curDays = next[staffId]?.[mKey] || [];
    const exists = curDays.includes(sundayDay);

    if (exists) {
      const filtered = curDays.filter((d) => d !== sundayDay);
      if (filtered.length > 0) next[staffId][mKey] = filtered;
      else if (next[staffId]) delete next[staffId][mKey];
    } else {
      if (moveFromOthers) {
        Object.keys(next).forEach((otherSid) => {
          if (otherSid === staffId) return;
          const otherArr = next[otherSid]?.[mKey];
          if (Array.isArray(otherArr) && otherArr.includes(sundayDay)) {
            const rem = otherArr.filter((d) => d !== sundayDay);
            if (rem.length > 0) next[otherSid][mKey] = rem;
            else delete next[otherSid][mKey];
          }
        });
      }
      if (!next[staffId]) next[staffId] = {};
      next[staffId][mKey] = [...curDays, sundayDay];
    }

    await persistAndSync({
      nextAssignments: next,
      monthsToSync: [monthNum],
      noticeText: `${targetYear}年${monthNum}月${sundayDay}日の日曜ベルを勤務表へ反映しました`,
    });
  };

  // セルをクリア
  const handleClearCell = async (staffId, monthNum) => {
    const mKey = String(monthNum);
    const next = normalizeAssignments(assignments);
    if (next[staffId]?.[mKey]) {
      delete next[staffId][mKey];
    }
    const nextNotes = { ...swapNotes };
    if (nextNotes[staffId]?.[mKey]) {
      const mCopy = { ...nextNotes[staffId] };
      delete mCopy[mKey];
      nextNotes[staffId] = mCopy;
    }
    setPickerCell(null);
    await persistAndSync({
      nextAssignments: next,
      nextSwapNotes: nextNotes,
      monthsToSync: [monthNum],
      noticeText: `${targetYear}年${monthNum}月の該当セルをクリアし勤務表へ反映しました`,
    });
  };

  // 交代（スワップ）実行
  const handleSwapCells = async (src, dst) => {
    if (src.staffId === dst.staffId && src.month === dst.month) {
      setSwapSource(null);
      return;
    }
    const sKey = String(src.month);
    const dKey = String(dst.month);
    const next = normalizeAssignments(assignments);
    const srcDays = [...(next[src.staffId]?.[sKey] || [])];
    const dstDays = [...(next[dst.staffId]?.[dKey] || [])];

    if (srcDays.length === 0 && dstDays.length === 0) {
      setSwapSource(null);
      return;
    }

    // 同じ月同士なら日付を入れ替え、別月ならそれぞれの月の担当を入れ替える（元の月セルから消して相手先へ移す）
    if (src.month === dst.month) {
      if (!next[src.staffId]) next[src.staffId] = {};
      if (!next[dst.staffId]) next[dst.staffId] = {};
      if (dstDays.length > 0) next[src.staffId][sKey] = dstDays;
      else delete next[src.staffId][sKey];
      if (srcDays.length > 0) next[dst.staffId][dKey] = srcDays;
      else delete next[dst.staffId][dKey];
    } else {
      // 別月間の交代：AのsKey日付をBのsKeyへ、BのdKey日付をAのdKeyへ移す
      if (next[src.staffId]) delete next[src.staffId][sKey];
      if (next[dst.staffId]) delete next[dst.staffId][dKey];
      if (srcDays.length > 0) {
        if (!next[dst.staffId]) next[dst.staffId] = {};
        next[dst.staffId][sKey] = [...(next[dst.staffId][sKey] || []), ...srcDays];
      }
      if (dstDays.length > 0) {
        if (!next[src.staffId]) next[src.staffId] = {};
        next[src.staffId][dKey] = [...(next[src.staffId][dKey] || []), ...dstDays];
      }
    }

    const srcStaff = eligibleStaffList.find((s) => s.id === src.staffId);
    const dstStaff = eligibleStaffList.find((s) => s.id === dst.staffId);
    const nextNotes = { ...swapNotes };
    const recordNote = (sid, mKey, text) => {
      nextNotes[sid] = { ...(nextNotes[sid] || {}), [mKey]: text };
    };
    if (src.month === dst.month) {
      if (dstDays.length > 0) {
        recordNote(src.staffId, sKey, `${getShortStaffName(dstStaff?.name)}と交代（元:${srcDays.join(',')}）`);
      }
      if (srcDays.length > 0) {
        recordNote(dst.staffId, dKey, `${getShortStaffName(srcStaff?.name)}と交代（元:${dstDays.join(',') || 'なし'}）`);
      }
    } else {
      if (srcDays.length > 0) {
        recordNote(dst.staffId, sKey, `${getShortStaffName(srcStaff?.name)}から交代`);
      }
      if (dstDays.length > 0) {
        recordNote(src.staffId, dKey, `${getShortStaffName(dstStaff?.name)}から交代`);
      }
    }

    setSwapSource(null);
    await persistAndSync({
      nextAssignments: next,
      nextSwapNotes: nextNotes,
      monthsToSync: src.month === dst.month ? [src.month] : [src.month, dst.month],
      noticeText: `${getShortStaffName(srcStaff?.name)} ⇔ ${getShortStaffName(dstStaff?.name)} の待機番を交代し勤務表へ反映しました`,
    });
  };

  // 休止（グレー行）の切替
  const handleTogglePauseStaff = async (staffId) => {
    if (!isEditable) return;
    const isPaused = pausedStaffIds.includes(staffId);
    const nextPaused = isPaused
      ? pausedStaffIds.filter((id) => id !== staffId)
      : [...pausedStaffIds, staffId];
    await persistAndSync({
      nextAssignments: assignments,
      nextPausedStaffIds: nextPaused,
      monthsToSync: [],
      noticeText: isPaused ? '休止を解除しました' : '年間待機番ローテから一時休止（グレー表示）にしました',
    });
  };

  // 年間ローテーション自動作成（毎年1ブロックずらし）
  const handleAutoGenerateYear = async () => {
    if (!isEditable) return;
    if (activeRotationStaffList.length === 0) {
      alert('日曜ベル可能な稼働職員がいません。先に設定＞職員管理で「日曜ベル」にチェックを入れてください。');
      return;
    }
    const hasExisting = Object.keys(assignments).length > 0;
    if (
      hasExisting &&
      !window.confirm(
        `${targetYear}年の既存の年間待機番予定をすべて上書きしてローテーション自動作成し、1〜12月の日曜ベルへ反映します。よろしいですか？`
      )
    ) {
      return;
    }

    const nextAssignments = buildAnnualRotationAssignments({
      year: targetYear,
      activeStaffList: activeRotationStaffList,
      startStaffId: rotStartStaffId,
      direction: rotDirection,
    });

    setShowRotatePanel(false);
    setPickerCell(null);
    await persistAndSync({
      nextAssignments,
      nextSwapNotes: {},
      monthsToSync: MONTHS_1_TO_12,
      rotationMeta: {
        direction: rotDirection,
        startStaffId: rotStartStaffId,
        blockSize: rotBlockSize,
        generatedAt: new Date().toISOString(),
      },
      noticeText: `${targetYear}年の年間待機番を自動作成し、1〜12月の日曜ベルへ反映しました`,
    });
  };

  // 1ブロック手動シフト（プレビューボタンで開始職員を1ブロック分ずらす）
  const handleShiftStartByOneBlock = (deltaBlocks) => {
    if (activeRotationStaffList.length === 0) return;
    const n = activeRotationStaffList.length;
    const curIdx = Math.max(
      0,
      activeRotationStaffList.findIndex((s) => s.id === rotStartStaffId)
    );
    const step = rotDirection === 'up' ? -1 : 1;
    const nextIdx = (((curIdx + step * deltaBlocks * rotBlockSize) % n) + n) % n;
    setRotStartStaffId(activeRotationStaffList[nextIdx].id);
  };

  // 全12ヶ月の勤務表へ再同期
  const handleSyncAllMonths = async () => {
    if (!isEditable) return;
    setIsSyncing(true);
    try {
      await syncMonthsSundayBellsToSchedules({
        db,
        appId,
        targetYear,
        monthsToSync: MONTHS_1_TO_12,
        assignments,
      });
      if (onNotify) onNotify(`${targetYear}年の1〜12月の日曜ベルを勤務表へ全件再同期しました`);
    } catch (err) {
      console.error('全月再同期に失敗:', err);
      alert('勤務表への再同期に失敗しました。');
    } finally {
      setIsSyncing(false);
    }
  };

  // 年間表をクリア
  const handleClearYear = async () => {
    if (!isEditable) return;
    if (
      !window.confirm(
        `${targetYear}年の年間待機番予定をすべて消去し、1〜12月の日曜ベルを解除しますか？（平日・土曜のベルは維持されます）`
      )
    ) {
      return;
    }
    await persistAndSync({
      nextAssignments: {},
      nextSwapNotes: {},
      monthsToSync: MONTHS_1_TO_12,
      noticeText: `${targetYear}年の年間待機番と日曜ベルをクリアしました`,
    });
  };

  if (!isOpen) return null;

  const pausedSet = new Set(pausedStaffIds);

  return (
    <>
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 6mm;
          }
          #annual-bell-print-root {
            display: block !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          #annual-bell-print-root * {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
        }
      `}</style>

      {/* 画面表示用モーダル（印刷時は非表示） */}
      <div
        className="fixed inset-0 z-[120] print:hidden bg-black/50 flex items-center justify-center p-2 sm:p-4"
        {...createSafeBackdropProps(() => {
          if (popupJustDraggedRef.current) {
            popupJustDraggedRef.current = false;
            return;
          }
          setPickerCell(null);
          setSundayQuickPicker(null);
          onClose();
        })}
      >
        <div
          className="bg-white rounded-xl shadow-2xl w-full max-w-6xl max-h-[94vh] flex flex-col overflow-hidden border border-gray-200"
          onClick={(e) => {
            e.stopPropagation();
            if (popupJustDraggedRef.current) {
              popupJustDraggedRef.current = false;
              return;
            }
            setPickerCell(null);
            setSundayQuickPicker(null);
          }}
        >
          {/* ヘッダー */}
          <div className="px-3 sm:px-5 py-3 border-b bg-gradient-to-r from-orange-50 to-amber-50 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
              <div className="flex items-center gap-1.5 font-extrabold text-sm sm:text-lg text-orange-950">
                <Bell size={20} className="text-orange-600 shrink-0" />
                <span>年間待機番予定表（{targetYear}）</span>
              </div>
              <div className="flex items-center bg-white rounded-lg border border-orange-200 p-0.5 shadow-2xs">
                <button
                  type="button"
                  onClick={() => setTargetYear((y) => y - 1)}
                  className="p-1 hover:bg-orange-100 rounded text-orange-800"
                  title="前年"
                >
                  <ChevronLeft size={16} />
                </button>
                <span className="px-2 text-xs sm:text-sm font-extrabold text-orange-950">{targetYear}年</span>
                <button
                  type="button"
                  onClick={() => setTargetYear((y) => y + 1)}
                  className="p-1 hover:bg-orange-100 rounded text-orange-800"
                  title="翌年"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
              {isSyncing && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-100 text-orange-800 text-[11px] font-bold">
                  <Loader2 size={12} className="animate-spin" />
                  勤務表へ同期中...
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {isEditable && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setShowRotatePanel((prev) => !prev);
                      setSwapMode(false);
                      setSwapSource(null);
                    }}
                    className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border transition ${
                      showRotatePanel
                        ? 'bg-indigo-600 text-white border-indigo-700'
                        : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border-indigo-200'
                    }`}
                  >
                    <Wand2 size={14} />
                    <span>ローテ自動作成</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSwapMode((prev) => !prev);
                      setSwapSource(null);
                      setShowRotatePanel(false);
                    }}
                    className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border transition ${
                      swapMode
                        ? 'bg-blue-600 text-white border-blue-700 shadow-xs'
                        : 'bg-white hover:bg-blue-50 text-blue-700 border-blue-200'
                    }`}
                  >
                    <ArrowLeftRight size={14} />
                    <span>{swapMode ? '交代モードON' : '交代(スワップ)'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSyncAllMonths}
                    disabled={isSyncing}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-white hover:bg-orange-50 text-orange-800 border border-orange-200 transition disabled:opacity-50"
                    title="この年間予定表の内容で1〜12月の日曜ベルを再同期します"
                  >
                    <RefreshCw size={13} />
                    <span className="hidden sm:inline">勤務表へ再同期</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleClearYear}
                    disabled={isSyncing}
                    className="flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-bold bg-white hover:bg-red-50 text-red-600 border border-red-200 transition disabled:opacity-50"
                    title={`${targetYear}年の予定をすべてクリア`}
                  >
                    <Trash2 size={13} />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={handlePrintA4}
                title="A4サイズで印刷（1ページ自動フィット）"
                aria-label="A4印刷"
                className="flex items-center justify-center w-8 h-8 rounded-lg bg-slate-700 hover:bg-slate-800 text-white transition"
              >
                <Printer size={15} />
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 hover:bg-gray-200 rounded-lg text-gray-500"
                title="閉じる"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          {/* ステータス＆案内バー */}
          <div className="px-3 sm:px-5 py-2 border-b bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 font-bold text-slate-700">
                対象職員: {activeRotationStaffList.length}名
                {pausedStaffIds.length > 0 && `（休止 ${pausedStaffIds.length}名）`}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 font-bold text-slate-700">
                年間日曜: {yearSummary.totalSundays}日
              </span>
              {yearSummary.unassignedCount > 0 ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-100 text-red-700 border border-red-300 font-bold">
                  <AlertTriangle size={12} />
                  未割当: {yearSummary.unassignedCount}週
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold">
                  <Check size={12} />
                  全日曜割当済
                </span>
              )}
              {yearSummary.duplicateCount > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 font-bold">
                  <AlertTriangle size={12} />
                  重複: {yearSummary.duplicateCount}週
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-500">
              {isEditable ? (
                swapMode ? (
                  <span className="font-bold text-blue-700">
                    {swapSource
                      ? `交代先セルをクリックしてください（交代元: ${
                          eligibleStaffList.find((s) => s.id === swapSource.staffId)?.name || ''
                        } ${swapSource.month}月）`
                      : '交代元のセルをクリックし、続けて交代先のセルをクリックしてください'}
                  </span>
                ) : (
                  <span>※セルクリックでその月の日曜を選択できます（保存と同時に該当月の日曜ベル色へ自動反映）</span>
                )
              ) : (
                <span>※閲覧専用（ご自身の行が青色で強調表示されます）</span>
              )}
            </div>
          </div>

          {/* ローテーション自動作成パネル（管理者のみ） */}
          {isEditable && showRotatePanel && (
            <div className="px-4 py-3 bg-indigo-50/80 border-b border-indigo-200 space-y-2 shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-xs sm:text-sm text-indigo-950 flex items-center gap-1.5">
                  <Wand2 size={15} className="text-indigo-600" />
                  <span>{targetYear}年 年間ローテーション自動作成（毎年1ブロックずらし対応）</span>
                </div>
                {rotAutoShiftHint && (
                  <span className="text-[11px] font-bold text-indigo-700 bg-white px-2 py-0.5 rounded border border-indigo-200">
                    {rotAutoShiftHint}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-end gap-3 text-xs">
                <div>
                  <label className="block text-[11px] font-bold text-indigo-900 mb-1">1月第1日曜の開始職員</label>
                  <div className="flex items-center gap-1">
                    <select
                      className="border border-indigo-300 rounded px-2 py-1.5 bg-white font-bold text-xs min-w-[160px]"
                      value={rotStartStaffId}
                      onChange={(e) => setRotStartStaffId(e.target.value)}
                    >
                      {activeRotationStaffList.map((s, idx) => (
                        <option key={s.id} value={s.id}>
                          {idx + 1}. {s.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => handleShiftStartByOneBlock(-1)}
                      className="px-2 py-1.5 bg-white hover:bg-indigo-100 border border-indigo-200 rounded text-[11px] font-bold text-indigo-800"
                      title="開始位置を1ブロック戻す"
                    >
                      -1ﾌﾞﾛｯｸ
                    </button>
                    <button
                      type="button"
                      onClick={() => handleShiftStartByOneBlock(1)}
                      className="px-2 py-1.5 bg-white hover:bg-indigo-100 border border-indigo-200 rounded text-[11px] font-bold text-indigo-800"
                      title="開始位置を1ブロック進める"
                    >
                      +1ﾌﾞﾛｯｸ
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-indigo-900 mb-1">巡回方向</label>
                  <select
                    className="border border-indigo-300 rounded px-2 py-1.5 bg-white font-bold text-xs"
                    value={rotDirection}
                    onChange={(e) => setRotDirection(e.target.value)}
                  >
                    <option value="up">下から上へ巡回（紙表と同じ）</option>
                    <option value="down">上から下へ巡回</option>
                  </select>
                </div>
                <button
                  type="button"
                  onClick={handleAutoGenerateYear}
                  disabled={isSyncing || activeRotationStaffList.length === 0}
                  className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-xs transition disabled:opacity-50"
                >
                  この条件で1年分を自動作成
                </button>
              </div>
            </div>
          )}

          {/* メイン表エリア */}
          <div className="flex-1 overflow-auto p-3 sm:p-4 bg-white">
            {isLoading ? (
              <div className="flex items-center justify-center py-20 text-gray-500 gap-2">
                <Loader2 size={20} className="animate-spin text-orange-500" />
                <span>読み込み中...</span>
              </div>
            ) : eligibleStaffList.length === 0 ? (
              <div className="text-center py-16 text-gray-500 space-y-2">
                <Bell size={32} className="mx-auto text-gray-300" />
                <p className="font-bold text-sm text-gray-700">「日曜ベル可能」に設定された職員がまだいません</p>
                <p className="text-xs">
                  設定 ＞ 職員管理 の「日曜ベル」列（または職員情報の編集モーダル）で対象職員にチェックを入れてください。
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="overflow-x-auto border border-gray-300 rounded-lg">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="bg-sky-100/80 text-slate-800">
                        <th className="sticky left-0 z-20 bg-sky-100 border-b border-r border-gray-300 px-1.5 py-1.5 w-8 text-center font-bold">
                          No
                        </th>
                        <th className="sticky left-8 z-20 bg-sky-100 border-b border-r border-gray-300 px-2.5 py-1.5 min-w-[116px] text-left font-bold">
                          氏名
                        </th>
                        {MONTHS_1_TO_12.map((m) => (
                          <th
                            key={m}
                            className="border-b border-r border-gray-300 px-1 py-1.5 min-w-[48px] text-center font-extrabold"
                          >
                            {m}
                          </th>
                        ))}
                        <th className="border-b border-gray-300 px-1.5 py-1.5 w-12 text-center font-bold bg-amber-50 text-amber-900">
                          計
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {eligibleStaffList.map((staff, idx) => {
                        const isPaused = pausedSet.has(staff.id);
                        const isMe = appUser?.role === 'staff' && appUser.id === staff.id;
                        const annualCnt = staffAnnualCountMap[staff.id] || 0;
                        return (
                          <tr
                            key={staff.id}
                            className={
                              isPaused
                                ? 'bg-gray-300/70 text-gray-500'
                                : isMe
                                  ? 'bg-blue-50/70'
                                  : idx % 2 === 1
                                    ? 'bg-slate-50/40'
                                    : 'bg-white'
                            }
                          >
                            <td
                              className={`sticky left-0 z-10 border-b border-r border-gray-300 px-1.5 py-1 text-center text-[11px] font-bold ${
                                isPaused ? 'bg-gray-300/80 text-gray-500' : isMe ? 'bg-blue-50 text-blue-700' : 'bg-white text-gray-500'
                              }`}
                            >
                              {idx + 1}
                            </td>
                            <td
                              className={`sticky left-8 z-10 border-b border-r border-gray-300 px-2 py-1 font-bold whitespace-nowrap ${
                                isPaused ? 'bg-gray-300/80 text-gray-500' : isMe ? 'bg-blue-50 text-blue-900' : 'bg-white text-gray-800'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="flex items-center gap-1">
                                  <span>{staff.name}</span>
                                  {isMe && (
                                    <span className="px-1 py-0.2 rounded bg-blue-600 text-white text-[9px] font-bold">
                                      自分
                                    </span>
                                  )}
                                  {isPaused && (
                                    <span className="px-1 py-0.2 rounded bg-gray-500 text-white text-[9px] font-bold">
                                      休止
                                    </span>
                                  )}
                                </span>
                                {isEditable && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleTogglePauseStaff(staff.id);
                                    }}
                                    className="text-gray-400 hover:text-gray-700 p-0.5 rounded"
                                    title={isPaused ? '休止を解除してローテに戻す' : '一時休止（グレー表示・ローテ除外）'}
                                  >
                                    {isPaused ? <PlayCircle size={13} /> : <PauseCircle size={13} />}
                                  </button>
                                )}
                              </div>
                            </td>
                            {MONTHS_1_TO_12.map((m) => {
                              const mKey = String(m);
                              const days = assignments[staff.id]?.[mKey] || [];
                              const note = swapNotes[staff.id]?.[mKey] || '';
                              const isPickerOpen = pickerCell?.staffId === staff.id && pickerCell?.month === m;
                              const isSwapSrc = swapSource?.staffId === staff.id && swapSource?.month === m;
                              const hasDup = days.some((d) => (sundayAssigneeMap[m]?.[d]?.length || 0) > 1);

                              return (
                                <td
                                  key={m}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (!isEditable) return;
                                    if (swapMode) {
                                      if (!swapSource) {
                                        if (days.length === 0) return;
                                        setSwapSource({ staffId: staff.id, month: m });
                                      } else {
                                        handleSwapCells(swapSource, { staffId: staff.id, month: m });
                                      }
                                      return;
                                    }
                                    setSundayQuickPicker(null);
                                    pickerManualPosRef.current = null;
                                    if (isPickerOpen) {
                                      setPickerCell(null);
                                    } else {
                                      const r = e.currentTarget.getBoundingClientRect();
                                      setPickerCell({
                                        staffId: staff.id,
                                        month: m,
                                        rect: { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height },
                                      });
                                    }
                                  }}
                                  title={
                                    note
                                      ? `${staff.name} ${m}月: ${days.map((d) => `${m}/${d}`).join(', ')}\n(${note})`
                                      : days.length > 0
                                        ? `${staff.name} ${m}月: ${days.map((d) => `${m}/${d}`).join(', ')}`
                                        : isEditable
                                          ? `クリックして${m}月の日曜を割当`
                                          : ''
                                  }
                                  className={`relative border-b border-r border-gray-300 px-1 py-1 text-center font-bold transition ${
                                    isEditable ? 'cursor-pointer hover:bg-orange-50' : ''
                                  } ${
                                    isPickerOpen
                                      ? 'ring-2 ring-inset ring-orange-500 bg-orange-50'
                                      : isSwapSrc
                                        ? 'bg-blue-200 ring-2 ring-inset ring-blue-600 text-blue-950'
                                        : hasDup
                                          ? 'bg-amber-100 text-amber-900'
                                          : days.length > 0 && !isPaused
                                            ? 'bg-orange-100/70 text-orange-950'
                                            : ''
                                  }`}
                                >
                                  {days.length > 0 ? (
                                    <div className="flex flex-col items-center leading-tight">
                                      <span className="text-xs font-extrabold">{days.join(', ')}</span>
                                      {note && (
                                        <span className="text-[8px] font-normal text-blue-700 leading-none truncate max-w-[44px]">
                                          交代
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-transparent select-none">-</span>
                                  )}
                                </td>
                              );
                            })}
                            <td className="border-b border-gray-300 px-1.5 py-1 text-center font-extrabold text-amber-900 bg-amber-50/40">
                              {annualCnt > 0 ? annualCnt : '-'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* 案④：下部 {targetYear} SUNDAY 一覧（抜け漏れ・重複リアルタイムチェック＆逆引き割当） */}
                <div className="border border-orange-300 rounded-lg overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="bg-orange-200/80 text-orange-950">
                        <th className="border-b border-r border-orange-300 px-2 py-1.5 w-24 text-center font-extrabold">
                          {targetYear} SUNDAY
                        </th>
                        {MONTHS_1_TO_12.map((m) => (
                          <th key={m} className="border-b border-r last:border-r-0 border-orange-300 px-1 py-1 text-center font-extrabold min-w-[54px]">
                            {m}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {[0, 1, 2, 3, 4].map((rowIdx) => (
                        <tr key={rowIdx}>
                          {rowIdx === 0 && (
                            <td
                              rowSpan={5}
                              className="border-r border-orange-300 bg-orange-100/70 text-center font-extrabold text-orange-950 align-middle px-2"
                            >
                              <div className="text-xs">{targetYear}</div>
                              <div className="text-[11px] tracking-wider">SUNDAY</div>
                            </td>
                          )}
                          {MONTHS_1_TO_12.map((m) => {
                            const sunDay = sundaysByMonth[m][rowIdx];
                            if (!sunDay) {
                              return (
                                <td
                                  key={m}
                                  className="border-b border-r last:border-r-0 border-orange-200 bg-gray-50 text-center text-gray-300 select-none"
                                  style={{
                                    backgroundImage:
                                      'linear-gradient(to bottom right, transparent calc(50% - 0.5px), #d1d5db 50%, transparent calc(50% + 0.5px))',
                                  }}
                                >
                                  &nbsp;
                                </td>
                              );
                            }
                            const assignees = sundayAssigneeMap[m]?.[sunDay] || [];
                            const isUnassigned = assignees.length === 0;
                            const isDuplicate = assignees.length > 1;
                            const isQuickOpen = sundayQuickPicker?.month === m && sundayQuickPicker?.day === sunDay;

                            return (
                              <td
                                key={m}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (!isEditable) return;
                                  setPickerCell(null);
                                  sundayManualPosRef.current = null;
                                  if (isQuickOpen) {
                                    setSundayQuickPicker(null);
                                  } else {
                                    const r = e.currentTarget.getBoundingClientRect();
                                    setSundayQuickPicker({
                                      month: m,
                                      day: sunDay,
                                      rect: { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height },
                                    });
                                  }
                                }}
                                title={
                                  isUnassigned
                                    ? `${m}/${sunDay}（日）: 未割当（クリックで担当者を選択）`
                                    : `${m}/${sunDay}（日）: ${assignees.map((a) => a.name).join('・')}${isDuplicate ? ' ⚠️重複' : ''}`
                                }
                                className={`relative border-b border-r last:border-r-0 border-orange-200 px-1 py-1 text-center transition ${
                                  isEditable ? 'cursor-pointer hover:ring-2 hover:ring-inset hover:ring-orange-400' : ''
                                } ${
                                  isQuickOpen
                                    ? 'ring-2 ring-inset ring-orange-500 bg-orange-100'
                                    : isDuplicate
                                      ? 'bg-amber-100 text-amber-900 font-extrabold'
                                      : isUnassigned
                                        ? 'bg-red-100/80 text-red-700 font-extrabold'
                                        : 'bg-emerald-50/50 text-gray-800'
                                }`}
                              >
                                <div className="text-[11px] font-bold leading-tight">{sunDay}</div>
                                <div
                                  className={`text-[9px] leading-tight truncate max-w-[54px] mx-auto ${
                                    isDuplicate
                                      ? 'text-amber-800 font-bold'
                                      : isUnassigned
                                        ? 'text-red-600 font-bold'
                                        : 'text-emerald-800'
                                  }`}
                                >
                                  {isUnassigned
                                    ? '未割当'
                                    : assignees.map((a) => getShortStaffName(a.name)).join('・')}
                                </div>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 案①：日曜ボタン選択ピッカー（セルの右側表示・右端は左側へ自動反転・ドラッグで自由移動） */}
      {isEditable && pickerCell && (() => {
        const targetStaff = eligibleStaffList.find((s) => s.id === pickerCell.staffId);
        if (!targetStaff) return null;
        const m = pickerCell.month;
        const days = assignments[targetStaff.id]?.[String(m)] || [];
        return (
          <div
            ref={pickerPopoverRef}
            onClick={(e) => e.stopPropagation()}
            style={{
              top: `${pickerCell.rect.top}px`,
              left: `${pickerCell.rect.right + 6}px`,
              visibility: 'hidden',
            }}
            className="fixed z-[160] print:hidden w-56 bg-white rounded-lg shadow-2xl border border-orange-300 p-2.5 text-left"
          >
            <div
              onPointerDown={(e) => startPopoverDrag(e, pickerPopoverRef, pickerManualPosRef)}
              title="ドラッグして自由に移動できます"
              className="flex items-center justify-between gap-1 mb-1.5 pb-1.5 border-b border-gray-100 cursor-grab active:cursor-grabbing select-none touch-none"
            >
              <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-gray-800">
                <GripHorizontal size={13} className="text-orange-400 shrink-0" />
                <span>
                  {getShortStaffName(targetStaff.name)} / {m}月の日曜
                </span>
              </span>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setPickerCell(null)}
                className="text-gray-400 hover:text-gray-600 p-0.5 rounded"
              >
                <X size={13} />
              </button>
            </div>
            <div className="space-y-1">
              {sundaysByMonth[m].map((sunDay) => {
                const isMine = days.includes(sunDay);
                const assignees = sundayAssigneeMap[m]?.[sunDay] || [];
                const others = assignees.filter((a) => a.id !== targetStaff.id);
                return (
                  <button
                    key={sunDay}
                    type="button"
                    onClick={() => handleToggleSundayInCell(targetStaff.id, m, sunDay, { moveFromOthers: true })}
                    className={`w-full flex items-center justify-between px-2 py-1.5 rounded border text-[11px] font-bold transition ${
                      isMine
                        ? 'bg-orange-500 text-white border-orange-600'
                        : others.length > 0
                          ? 'bg-gray-50 hover:bg-orange-50 text-gray-700 border-gray-200'
                          : 'bg-white hover:bg-orange-50 text-gray-800 border-orange-200'
                    }`}
                  >
                    <span>
                      {m}/{sunDay}（日）
                    </span>
                    <span className={`text-[10px] ${isMine ? 'text-orange-100' : 'text-gray-500'}`}>
                      {isMine
                        ? '選択中'
                        : others.length > 0
                          ? `済:${others.map((o) => getShortStaffName(o.name)).join(',')}`
                          : '未割当'}
                    </span>
                  </button>
                );
              })}
            </div>
            {days.length > 0 && (
              <button
                type="button"
                onClick={() => handleClearCell(targetStaff.id, m)}
                className="mt-2 w-full py-1 rounded text-[11px] font-bold text-red-600 hover:bg-red-50 border border-red-200 transition"
              >
                このセルをクリア
              </button>
            )}
          </div>
        );
      })()}

      {/* 案④：下部SUNDAY逆引き担当者ピッカー（セルの右側表示・右端は左側へ自動反転・ドラッグで自由移動） */}
      {isEditable && sundayQuickPicker && (() => {
        const m = sundayQuickPicker.month;
        const sunDay = sundayQuickPicker.day;
        const assignees = sundayAssigneeMap[m]?.[sunDay] || [];
        return (
          <div
            ref={sundayPopoverRef}
            onClick={(e) => e.stopPropagation()}
            style={{
              top: `${sundayQuickPicker.rect.top}px`,
              left: `${sundayQuickPicker.rect.right + 6}px`,
              visibility: 'hidden',
            }}
            className="fixed z-[160] print:hidden w-52 max-h-64 flex flex-col bg-white rounded-lg shadow-2xl border border-orange-300 p-2 text-left"
          >
            <div
              onPointerDown={(e) => startPopoverDrag(e, sundayPopoverRef, sundayManualPosRef)}
              title="ドラッグして自由に移動できます"
              className="flex items-center justify-between gap-1 mb-1 pb-1 border-b border-gray-100 shrink-0 cursor-grab active:cursor-grabbing select-none touch-none"
            >
              <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-gray-800">
                <GripHorizontal size={13} className="text-orange-400 shrink-0" />
                <span>{m}/{sunDay}（日）の担当</span>
              </span>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setSundayQuickPicker(null)}
                className="text-gray-400 hover:text-gray-600 p-0.5 rounded"
              >
                <X size={12} />
              </button>
            </div>
            <div className="space-y-0.5 overflow-y-auto">
              {activeRotationStaffList.map((st) => {
                const isAssigned = assignees.some((a) => a.id === st.id);
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => {
                      handleToggleSundayInCell(st.id, m, sunDay, { moveFromOthers: true });
                      setSundayQuickPicker(null);
                    }}
                    className={`w-full flex items-center justify-between px-2 py-1 rounded text-[11px] font-bold transition ${
                      isAssigned
                        ? 'bg-orange-500 text-white'
                        : 'hover:bg-orange-50 text-gray-700'
                    }`}
                  >
                    <span>{st.name}</span>
                    <span className={`text-[9px] ${isAssigned ? 'text-orange-100' : 'text-gray-400'}`}>
                      年{staffAnnualCountMap[st.id] || 0}回
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* 案⑤：A4縦1枚カラー印刷用シート（画面表示と同じカラー・要素を自動フィットでそのまま出力） */}
      <div id="annual-bell-print-root" ref={printRootRef} className="hidden print:block bg-white text-gray-800">
        <div
          style={{
            width: `${Math.ceil(printFit.width * printFit.scale) + 2}px`,
            height: `${Math.ceil(printFit.height * printFit.scale) + 2}px`,
            overflow: 'hidden',
          }}
        >
          <div
            ref={printInnerRef}
            className="space-y-2.5 bg-white"
            style={{
              width: '740px',
              transform: `scale(${printFit.scale})`,
              transformOrigin: 'top left',
            }}
          >
        {/* タイトルヘッダー */}
        <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-gradient-to-r from-orange-50 to-amber-50 border border-orange-200">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-orange-500 text-white">
              <Bell size={13} />
            </span>
            <span className="font-extrabold text-sm text-orange-950">
              年間日曜待機番予定表（{targetYear}年）
            </span>
          </div>
          <div className="flex items-center gap-2 text-[10px] font-bold">
            <span className="px-1.5 py-0.5 rounded bg-orange-100 text-orange-900 border border-orange-200">
              対象 {eligibleStaffList.length}名
            </span>
            {pausedStaffIds.length > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-gray-200 text-gray-700">
                休止 {pausedStaffIds.length}名
              </span>
            )}
          </div>
        </div>

        {/* 上段：メイン年間予定表（画面と同一カラー・要素） */}
        <div className="border border-gray-300 rounded-lg overflow-hidden">
          <table className="w-full border-collapse text-[10px]">
            <thead>
              <tr className="bg-sky-100/80 text-slate-800">
                <th className="bg-sky-100 border-b border-r border-gray-300 px-1 py-1 w-6 text-center font-bold">
                  No
                </th>
                <th className="bg-sky-100 border-b border-r border-gray-300 px-2 py-1 w-28 text-left font-bold">
                  氏名
                </th>
                {MONTHS_1_TO_12.map((m) => (
                  <th
                    key={m}
                    className="border-b border-r border-gray-300 px-0.5 py-1 text-center font-extrabold"
                  >
                    {m}
                  </th>
                ))}
                <th className="border-b border-gray-300 px-1 py-1 w-8 text-center font-bold bg-amber-50 text-amber-900">
                  計
                </th>
              </tr>
            </thead>
            <tbody>
              {eligibleStaffList.map((staff, idx) => {
                const isPaused = pausedSet.has(staff.id);
                const isMe = appUser?.role === 'staff' && appUser.id === staff.id;
                const annualCnt = staffAnnualCountMap[staff.id] || 0;
                return (
                  <tr
                    key={staff.id}
                    className={
                      isPaused
                        ? 'bg-gray-300/70 text-gray-500'
                        : isMe
                          ? 'bg-blue-50/70'
                          : idx % 2 === 1
                            ? 'bg-slate-50/40'
                            : 'bg-white'
                    }
                  >
                    <td
                      className={`border-b border-r border-gray-300 px-1 py-0.5 text-center text-[9px] font-bold ${
                        isPaused
                          ? 'bg-gray-300/80 text-gray-500'
                          : isMe
                            ? 'bg-blue-50 text-blue-700'
                            : 'text-gray-500'
                      }`}
                    >
                      {idx + 1}
                    </td>
                    <td
                      className={`border-b border-r border-gray-300 px-1.5 py-0.5 font-bold whitespace-nowrap ${
                        isPaused
                          ? 'bg-gray-300/80 text-gray-500'
                          : isMe
                            ? 'bg-blue-50 text-blue-900'
                            : 'text-gray-800'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1">
                        <span>{staff.name}</span>
                        {isMe && (
                          <span className="px-1 py-0.2 rounded bg-blue-600 text-white text-[8px] font-bold">
                            自分
                          </span>
                        )}
                        {isPaused && (
                          <span className="px-1 py-0.2 rounded bg-gray-500 text-white text-[8px] font-bold">
                            休止
                          </span>
                        )}
                      </span>
                    </td>
                    {MONTHS_1_TO_12.map((m) => {
                      const mKey = String(m);
                      const days = assignments[staff.id]?.[mKey] || [];
                      const note = swapNotes[staff.id]?.[mKey] || '';
                      const hasDup = days.some((d) => (sundayAssigneeMap[m]?.[d]?.length || 0) > 1);
                      return (
                        <td
                          key={m}
                          className={`border-b border-r border-gray-300 px-0.5 py-0.5 text-center font-bold ${
                            hasDup
                              ? 'bg-amber-100 text-amber-900'
                              : days.length > 0 && !isPaused
                                ? 'bg-orange-100/70 text-orange-950'
                                : ''
                          }`}
                        >
                          {days.length > 0 ? (
                            <div className="flex flex-col items-center leading-tight">
                              <span className="text-[10px] font-extrabold">{days.join(', ')}</span>
                              {note && (
                                <span className="text-[7px] font-normal text-blue-700 leading-none">
                                  交代
                                </span>
                              )}
                            </div>
                          ) : (
                            ''
                          )}
                        </td>
                      );
                    })}
                    <td className="border-b border-gray-300 px-1 py-0.5 text-center font-extrabold text-amber-900 bg-amber-50/40">
                      {annualCnt > 0 ? annualCnt : '-'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* 下段：{targetYear} SUNDAY 一覧（担当者名・状態カラー込みで画面と同一再現） */}
        <div className="border border-orange-300 rounded-lg overflow-hidden">
          <table className="w-full border-collapse text-[10px]">
            <thead>
              <tr className="bg-orange-200/80 text-orange-950">
                <th className="border-b border-r border-orange-300 px-1.5 py-1 w-20 text-center font-extrabold">
                  {targetYear} SUNDAY
                </th>
                {MONTHS_1_TO_12.map((m) => (
                  <th
                    key={m}
                    className="border-b border-r last:border-r-0 border-orange-300 px-0.5 py-1 text-center font-extrabold"
                  >
                    {m}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[0, 1, 2, 3, 4].map((rowIdx) => (
                <tr key={rowIdx}>
                  {rowIdx === 0 && (
                    <td
                      rowSpan={5}
                      className="border-r border-orange-300 bg-orange-100/70 text-center font-extrabold text-orange-950 align-middle px-1.5"
                    >
                      <div className="text-[11px]">{targetYear}</div>
                      <div className="text-[10px] tracking-wider">SUNDAY</div>
                    </td>
                  )}
                  {MONTHS_1_TO_12.map((m) => {
                    const sunDay = sundaysByMonth[m][rowIdx];
                    if (!sunDay) {
                      return (
                        <td
                          key={m}
                          className="border-b border-r last:border-r-0 border-orange-200 bg-gray-50 text-center text-gray-300"
                          style={{
                            backgroundImage:
                              'linear-gradient(to bottom right, transparent calc(50% - 0.5px), #d1d5db 50%, transparent calc(50% + 0.5px))',
                          }}
                        >
                          &nbsp;
                        </td>
                      );
                    }
                    const assignees = sundayAssigneeMap[m]?.[sunDay] || [];
                    const isUnassigned = assignees.length === 0;
                    const isDuplicate = assignees.length > 1;
                    return (
                      <td
                        key={m}
                        className={`border-b border-r last:border-r-0 border-orange-200 px-0.5 py-0.5 text-center ${
                          isDuplicate
                            ? 'bg-amber-100 text-amber-900 font-extrabold'
                            : isUnassigned
                              ? 'bg-red-100/80 text-red-700 font-extrabold'
                              : 'bg-emerald-50/50 text-gray-800'
                        }`}
                      >
                        <div className="text-[10px] font-bold leading-tight">{sunDay}</div>
                        <div
                          className={`text-[8px] leading-tight truncate max-w-[46px] mx-auto ${
                            isDuplicate
                              ? 'text-amber-800 font-bold'
                              : isUnassigned
                                ? 'text-red-600 font-bold'
                                : 'text-emerald-800'
                          }`}
                        >
                          {isUnassigned
                            ? '未割当'
                            : assignees.map((a) => getShortStaffName(a.name)).join('・')}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
          </div>
        </div>
      </div>
    </>
  );
}
