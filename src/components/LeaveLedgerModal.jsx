import React, { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from 'react';
import {
  X,
  ChevronLeft,
  ChevronRight,
  Printer,
  Save,
  BookOpen,
  User,
  Users,
  FileText,
  Sparkles,
  AlertTriangle,
  Check,
  Loader2,
  Calendar,
  History,
  RotateCcw,
} from 'lucide-react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import {
  formatLeaveDays,
  roundHalf,
  getFiscalYearMonths,
  LEAVE_SCOPE_OPTIONS,
  REGULAR_GRANT_PRESETS,
  PARTTIME_TENURE_LABELS,
  PARTTIME_GRANT_PRESETS,
  resolveStaffLedgerEntry,
  computePrevYearCarryOverPreview,
  applyPrevYearCarryOverPreview,
  resolveMonthlyOffQuotas,
  computeFiscalYearLeaveSummary,
  resolveLeaveThemeByOffCategory,
  FISCAL_MONTH_ORDER,
  formatPartContractLabel,
} from '../utils/leaveLedger';
import { computePaperFitMetrics } from '../utils/printExport';
import { createSafeBackdropProps } from '../utils/modalBackdrop';
import StaffLeaveLedgerCard from './StaffLeaveLedgerCard';

export default function LeaveLedgerModal({
  isOpen,
  onClose,
  initialFiscalYear,
  initialTab = null,
  initialStaffId = '',
  highlightYear = null,
  highlightMonth = null,
  staffList = [],
  shiftDefs = {},
  categoryDefs = {},
  clinicClosedDays = [],
  helpers = {},
  currentFiscalYear,
  currentSchedulesById = {},
  currentLedgerDoc = null,
  db,
  appId,
  isEditable = false,
  onJumpToDate,
}) {
  const [fiscalYear, setFiscalYear] = useState(initialFiscalYear);
  const [activeTab, setActiveTab] = useState('list'); // 'list' | 'sheet'
  const [selectedStaffId, setSelectedStaffId] = useState('');
  const [onlyUnmetFiveDays, setOnlyUnmetFiveDays] = useState(false);
  const [showPresetGuide, setShowPresetGuide] = useState(false);
  const [showMonthlyQuotaPanel, setShowMonthlyQuotaPanel] = useState(false);
  const [presetPickerStaffId, setPresetPickerStaffId] = useState(null);
  const [presetAnchorRect, setPresetAnchorRect] = useState(null);
  const [presetPopoverPos, setPresetPopoverPos] = useState(null);
  const [specialEditStaffId, setSpecialEditStaffId] = useState(null);
  const modalContainerRef = useRef(null);
  const presetPopoverRef = useRef(null);
  const specialEditRowRef = useRef(null);

  const [fetchedLedgerDoc, setFetchedLedgerDoc] = useState(null);
  const [fetchedSchedulesById, setFetchedSchedulesById] = useState({});
  const [isLoadingFY, setIsLoadingFY] = useState(false);
  const [isCarryingPrevGrant, setIsCarryingPrevGrant] = useState(false);
  const [carryOverPreview, setCarryOverPreview] = useState(null);
  const [carryOverOptions, setCarryOverOptions] = useState({
    granted: true,
    carryOver: true,
    accumulated: true,
  });
  const [carryOverEdits, setCarryOverEdits] = useState({});

  const [draftEntries, setDraftEntries] = useState({});
  const [draftDesignatedQuotas, setDraftDesignatedQuotas] = useState({});
  const [draftHolidayQuotas, setDraftHolidayQuotas] = useState({});
  const [isDirty, setIsDirty] = useState(false);
  const [editVersion, setEditVersion] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [autoSaveStatus, setAutoSaveStatus] = useState('idle'); // 'idle' | 'pending' | 'saving' | 'saved' | 'error'
  const [printMode, setPrintMode] = useState('single'); // 'single' | 'all'
  const [printPageFits, setPrintPageFits] = useState({});
  const printRootRef = useRef(null);
  const autoSaveTimerRef = useRef(null);
  const latestSaveCtxRef = useRef({});
  const inFlightSaveRef = useRef(null);

  const markDirty = useCallback(() => {
    setIsDirty(true);
    setEditVersion((v) => v + 1);
  }, []);

  // モーダルを開いたときに年度・（明示指定がある場合のみ）タブ・選択職員を初期化
  useEffect(() => {
    if (!isOpen) return;
    setFiscalYear(initialFiscalYear);
    if (initialTab === 'list' || initialTab === 'sheet') {
      setActiveTab(initialTab);
    }
    if (initialStaffId) {
      setSelectedStaffId(initialStaffId);
    }
    setPresetPickerStaffId(null);
    setPresetAnchorRect(null);
    setPresetPopoverPos(null);
    setSpecialEditStaffId(null);
    setCarryOverPreview(null);
    setCarryOverEdits({});
    setIsDirty(false);
    setAutoSaveStatus('idle');
  }, [isOpen, initialFiscalYear, initialTab, initialStaffId]);

  // ▼プリセットポップオーバーをモーダル枠内に自動で収まる位置へ配置（下部なら上側へ反転）
  useLayoutEffect(() => {
    if (!presetPickerStaffId || !presetAnchorRect) {
      setPresetPopoverPos(null);
      return;
    }
    const updatePos = () => {
      const popEl = presetPopoverRef.current;
      const modalEl = modalContainerRef.current;
      if (!popEl || !modalEl) return;
      const modalRect = modalEl.getBoundingClientRect();
      const popRect = popEl.getBoundingClientRect();
      const margin = 12;
      const gap = 6;
      const minTop = modalRect.top + margin;
      const maxTop = Math.max(minTop, modalRect.bottom - margin - popRect.height);
      const spaceBelow = modalRect.bottom - margin - (presetAnchorRect.bottom + gap);
      const spaceAbove = presetAnchorRect.top - gap - minTop;

      let top;
      if (spaceBelow >= popRect.height) {
        top = presetAnchorRect.bottom + gap;
      } else if (spaceAbove >= popRect.height) {
        top = presetAnchorRect.top - gap - popRect.height;
      } else {
        top = Math.max(minTop, Math.min(maxTop, modalRect.bottom - margin - popRect.height));
      }

      const minLeft = modalRect.left + margin;
      const maxLeft = Math.max(minLeft, modalRect.right - margin - popRect.width);
      const left = Math.max(minLeft, Math.min(maxLeft, presetAnchorRect.left - 24));

      setPresetPopoverPos({
        top: Math.round(top),
        left: Math.round(left),
        maxWidth: Math.max(240, Math.round(modalRect.width - margin * 2)),
        maxHeight: Math.max(180, Math.round(modalRect.height - margin * 2)),
      });
    };
    updatePos();
    window.addEventListener('resize', updatePos);
    return () => window.removeEventListener('resize', updatePos);
  }, [presetPickerStaffId, presetAnchorRect]);

  // Escキーでプリセットポップオーバーを閉じる
  useEffect(() => {
    if (!presetPickerStaffId) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setPresetPickerStaffId(null);
        setPresetAnchorRect(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [presetPickerStaffId]);

  // 枠設定インライン行を開いたときモーダル内に自動でスクロール表示
  useEffect(() => {
    if (!specialEditStaffId) return;
    const rafId = requestAnimationFrame(() => {
      specialEditRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    return () => cancelAnimationFrame(rafId);
  }, [specialEditStaffId]);

  const isViewingCurrentFY = fiscalYear === currentFiscalYear;
  const leaveTheme = useMemo(() => resolveLeaveThemeByOffCategory(categoryDefs), [categoryDefs]);

  // 別年度を選んだ場合のみ Firestore からその年度の台帳マスタ＆12ヶ月スケジュールを取得
  useEffect(() => {
    if (!isOpen || !db || !appId) return;
    if (isViewingCurrentFY) {
      setIsLoadingFY(false);
      return;
    }

    let cancelled = false;
    setIsLoadingFY(true);
    const fyMonths = getFiscalYearMonths(fiscalYear);
    const ledgerRef = doc(db, 'artifacts', appId, 'public', 'data', 'leaveLedgers', `fy_${fiscalYear}`);

    Promise.all([
      getDoc(ledgerRef).catch(() => null),
      ...fyMonths.map(({ scheduleId }) =>
        getDoc(doc(db, 'artifacts', appId, 'public', 'data', 'schedules', scheduleId))
          .then((snap) => ({ scheduleId, data: snap.exists() ? snap.data() : null }))
          .catch(() => ({ scheduleId, data: null }))
      ),
    ])
      .then(([ledgerSnap, ...schedResults]) => {
        if (cancelled) return;
        setFetchedLedgerDoc(ledgerSnap && ledgerSnap.exists() ? ledgerSnap.data() : null);
        const nextMap = {};
        schedResults.forEach(({ scheduleId, data }) => {
          if (data) nextMap[scheduleId] = data;
        });
        setFetchedSchedulesById(nextMap);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingFY(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, db, appId, fiscalYear, isViewingCurrentFY]);

  const baseLedgerDoc = isViewingCurrentFY ? currentLedgerDoc : fetchedLedgerDoc;
  const activeSchedulesById = isViewingCurrentFY ? currentSchedulesById : fetchedSchedulesById;

  // 編集用ドラフトの初期化（年度切替 or Firestore同期時、未編集状態なら最新化）
  useEffect(() => {
    if (!isOpen) return;
    if (isDirty || isSaving) return;
    const nextDraft = {};
    staffList.forEach((s) => {
      nextDraft[s.id] = resolveStaffLedgerEntry(s, baseLedgerDoc);
    });
    setDraftEntries(nextDraft);

    const resolvedQuotas = resolveMonthlyOffQuotas(fiscalYear, baseLedgerDoc, clinicClosedDays, helpers);
    const nextDes = {};
    const nextHol = {};
    FISCAL_MONTH_ORDER.forEach((m) => {
      nextDes[m] = resolvedQuotas[m].designatedQuota;
      nextHol[m] = resolvedQuotas[m].isHolidayOverridden ? resolvedQuotas[m].holidayQuota : '';
    });
    setDraftDesignatedQuotas(nextDes);
    setDraftHolidayQuotas(nextHol);
  }, [isOpen, staffList, baseLedgerDoc, fiscalYear, isDirty, isSaving, clinicClosedDays, helpers]);

  // ドラフト反映後の仮想 ledgerDoc を用いてリアルタイム再計算
  const effectiveLedgerDoc = useMemo(
    () => ({
      ...(baseLedgerDoc || {}),
      fiscalYear,
      staffEntries: draftEntries,
      monthlyDesignatedOffQuotas: draftDesignatedQuotas,
      monthlyHolidayOffQuotas: draftHolidayQuotas,
    }),
    [baseLedgerDoc, fiscalYear, draftEntries, draftDesignatedQuotas, draftHolidayQuotas]
  );

  const summary = useMemo(
    () =>
      computeFiscalYearLeaveSummary({
        fiscalYear,
        staffList,
        schedulesById: activeSchedulesById,
        ledgerDoc: effectiveLedgerDoc,
        shiftDefs,
        categoryDefs,
        clinicClosedDays,
        helpers,
      }),
    [fiscalYear, staffList, activeSchedulesById, effectiveLedgerDoc, shiftDefs, categoryDefs, clinicClosedDays, helpers]
  );

  const managedStaffList = useMemo(
    () => staffList.filter((s) => summary.byStaff[s.id]?.entry?.scope !== 'excluded'),
    [staffList, summary]
  );

  // 個人台帳タブのデフォルト選択職員を保証（対象外職員を直接開いた場合も維持）
  useEffect(() => {
    if (!isOpen) return;
    const targetList = managedStaffList.length > 0 ? managedStaffList : staffList;
    if (targetList.length === 0) return;
    if (!selectedStaffId || !staffList.some((s) => s.id === selectedStaffId)) {
      setSelectedStaffId(targetList[0].id);
    }
  }, [isOpen, managedStaffList, staffList, selectedStaffId]);

  const unmetFiveDayCount = useMemo(
    () =>
      managedStaffList.filter((s) => {
        const st = summary.byStaff[s.id];
        return st && st.requiresFiveDays && !st.fiveDayMet;
      }).length,
    [managedStaffList, summary]
  );

  const filteredListStaff = useMemo(() => {
    if (!onlyUnmetFiveDays) return staffList;
    return staffList.filter((s) => {
      const st = summary.byStaff[s.id];
      return st && st.entry.scope !== 'excluded' && st.requiresFiveDays && !st.fiveDayMet;
    });
  }, [staffList, onlyUnmetFiveDays, summary]);

  const updateDraftEntry = (staffId, updater) => {
    setDraftEntries((prev) => {
      const current = prev[staffId] || resolveStaffLedgerEntry(staffList.find((s) => s.id === staffId), baseLedgerDoc);
      const nextVal = typeof updater === 'function' ? updater(current) : { ...current, ...updater };
      return { ...prev, [staffId]: nextVal };
    });
    markDirty();
  };

  useEffect(() => {
    latestSaveCtxRef.current = {
      fiscalYear,
      draftEntries,
      draftDesignatedQuotas,
      draftHolidayQuotas,
      baseLedgerDoc,
      isViewingCurrentFY,
      staffList,
      editVersion,
      isDirty,
    };
  }, [fiscalYear, draftEntries, draftDesignatedQuotas, draftHolidayQuotas, baseLedgerDoc, isViewingCurrentFY, staffList, editVersion, isDirty]);

  const persistLedgerDraft = useCallback(async () => {
    if (!isEditable || !db || !appId) return true;
    const snap = latestSaveCtxRef.current;
    if (!snap || !snap.isDirty) return true;
    const targetVersion = snap.editVersion;
    const targetFY = snap.fiscalYear;

    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }

    setIsSaving(true);
    setAutoSaveStatus('saving');
    const savePromise = (async () => {
      try {
        const normAllowance = (v) =>
          v === '' || v === null || v === undefined ? null : roundHalf(Math.max(0, Number(v) || 0));
        const normalizedEntries = {};
        (snap.staffList || []).forEach((s) => {
          const raw = snap.draftEntries[s.id] || resolveStaffLedgerEntry(s, snap.baseLedgerDoc);
          normalizedEntries[s.id] = {
            scope: raw.scope || 'fulltime',
            accumulated: roundHalf(Math.max(0, Number(raw.accumulated) || 0)),
            carryOver: roundHalf(Math.max(0, Number(raw.carryOver) || 0)),
            granted: roundHalf(Math.max(0, Number(raw.granted) || 0)),
            initialUsedAdjustment: roundHalf(Math.max(0, Number(raw.initialUsedAdjustment) || 0)),
            specialAllowances: {
              kango: normAllowance(raw.specialAllowances?.kango),
              kekkon: normAllowance(raw.specialAllowances?.kekkon),
              tokkyu: normAllowance(raw.specialAllowances?.tokkyu),
              einen: normAllowance(raw.specialAllowances?.einen),
              refresh: normAllowance(raw.specialAllowances?.refresh),
              travel: normAllowance(raw.specialAllowances?.travel),
            },
            note: String(raw.note || '').trim(),
          };
        });

        const normalizedDesignated = {};
        const normalizedHoliday = {};
        FISCAL_MONTH_ORDER.forEach((m) => {
          const rawD = snap.draftDesignatedQuotas[m];
          normalizedDesignated[m] =
            rawD !== '' && rawD !== null && rawD !== undefined && Number.isFinite(Number(rawD))
              ? Math.max(0, Math.min(10, Math.floor(Number(rawD))))
              : 4;
          const rawH = snap.draftHolidayQuotas[m];
          if (rawH !== '' && rawH !== null && rawH !== undefined && Number.isFinite(Number(rawH))) {
            normalizedHoliday[m] = Math.max(0, Math.min(10, Math.floor(Number(rawH))));
          }
        });

        const payload = {
          fiscalYear: targetFY,
          staffEntries: normalizedEntries,
          monthlyDesignatedOffQuotas: normalizedDesignated,
          monthlyHolidayOffQuotas: normalizedHoliday,
          confirmStamps: snap.baseLedgerDoc?.confirmStamps || {},
          updatedAt: new Date().toISOString(),
        };
        const ledgerRef = doc(db, 'artifacts', appId, 'public', 'data', 'leaveLedgers', `fy_${targetFY}`);
        await setDoc(ledgerRef, payload);
        if (!snap.isViewingCurrentFY && latestSaveCtxRef.current.fiscalYear === targetFY) {
          setFetchedLedgerDoc(payload);
        }
        if (
          latestSaveCtxRef.current.editVersion === targetVersion &&
          latestSaveCtxRef.current.fiscalYear === targetFY
        ) {
          setIsDirty(false);
          setAutoSaveStatus('saved');
        }
        return true;
      } catch (err) {
        console.error('Leave ledger auto-save error:', err);
        setAutoSaveStatus('error');
        return false;
      } finally {
        setIsSaving(false);
        inFlightSaveRef.current = null;
      }
    })();

    inFlightSaveRef.current = savePromise;
    return savePromise;
  }, [isEditable, db, appId]);

  // 編集停止から650ms後に自動保存
  useEffect(() => {
    if (!isOpen || !isEditable || !isDirty) return;
    setAutoSaveStatus((prev) => (prev === 'saving' ? prev : 'pending'));
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => {
      autoSaveTimerRef.current = null;
      persistLedgerDraft();
    }, 650);
    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
  }, [isOpen, isEditable, isDirty, editVersion, fiscalYear, persistLedgerDraft]);

  const flushBeforeLeave = useCallback(async () => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    if (inFlightSaveRef.current) {
      await inFlightSaveRef.current;
    }
    if (latestSaveCtxRef.current.isDirty && isEditable) {
      await persistLedgerDraft();
    }
  }, [isEditable, persistLedgerDraft]);

  const handleCloseModal = async () => {
    setPresetPickerStaffId(null);
    setPresetAnchorRect(null);
    await flushBeforeLeave();
    onClose();
  };

  const handleJumpToDate = async (targetYear, targetMonth, targetDay, staffObj) => {
    if (!onJumpToDate) return;
    setPresetPickerStaffId(null);
    setPresetAnchorRect(null);
    await flushBeforeLeave();
    onJumpToDate({
      year: targetYear,
      month: targetMonth,
      day: targetDay,
      staffId: staffObj?.id || '',
      staffName: staffObj?.name || '',
    });
  };

  const handleOpenCarryOverPreview = async () => {
    if (!isEditable || !db || !appId || isCarryingPrevGrant) return;
    const prevFY = fiscalYear - 1;
    setIsCarryingPrevGrant(true);
    try {
      let prevDoc = null;
      let prevSchedulesById = {};

      if (prevFY === currentFiscalYear) {
        prevDoc = currentLedgerDoc;
        prevSchedulesById = currentSchedulesById || {};
      } else {
        const prevFyMonths = getFiscalYearMonths(prevFY);
        const prevLedgerRef = doc(db, 'artifacts', appId, 'public', 'data', 'leaveLedgers', `fy_${prevFY}`);
        const [prevSnap, ...schedResults] = await Promise.all([
          getDoc(prevLedgerRef).catch(() => null),
          ...prevFyMonths.map(({ scheduleId }) =>
            getDoc(doc(db, 'artifacts', appId, 'public', 'data', 'schedules', scheduleId))
              .then((snap) => ({ scheduleId, data: snap.exists() ? snap.data() : null }))
              .catch(() => ({ scheduleId, data: null }))
          ),
        ]);
        prevDoc = prevSnap && prevSnap.exists() ? prevSnap.data() : null;
        schedResults.forEach(({ scheduleId, data }) => {
          if (data) prevSchedulesById[scheduleId] = data;
        });
      }

      if (!prevDoc || !prevDoc.staffEntries || Object.keys(prevDoc.staffEntries).length === 0) {
        window.alert(`${prevFY}年度の年休台帳データが見つかりません。先に${prevFY}年度の年間休暇管理簿を保存してください。`);
        return;
      }

      const preview = computePrevYearCarryOverPreview({
        prevFiscalYear: prevFY,
        staffList,
        draftEntries,
        baseLedgerDoc,
        prevLedgerDoc: prevDoc,
        prevSchedulesById,
        shiftDefs,
        categoryDefs,
        clinicClosedDays,
        helpers,
      });

      if (preview.eligibleCount === 0) {
        window.alert(`${prevFY}年度から引き継げる管理対象職員のデータが見つかりませんでした。`);
        return;
      }

      setCarryOverOptions({
        granted: true,
        carryOver: true,
        accumulated: true,
      });
      setCarryOverEdits({});
      setCarryOverPreview(preview);
    } catch (err) {
      console.error('Prev year carry-over preview error:', err);
      window.alert(`${prevFY}年度データの読み込みに失敗しました。通信状況を確認してください。`);
    } finally {
      setIsCarryingPrevGrant(false);
    }
  };

  const handleUpdateCarryOverEdit = (staffId, field, rawValue, autoVal) => {
    setCarryOverEdits((prev) => {
      const next = { ...prev };
      const curRow = { ...(next[staffId] || {}) };
      if (rawValue === '') {
        curRow[field] = '';
      } else {
        const num = Number(rawValue);
        if (!Number.isFinite(num)) return prev;
        if (roundHalf(Math.max(0, num)) === autoVal) {
          delete curRow[field];
        } else {
          curRow[field] = rawValue;
        }
      }
      if (Object.keys(curRow).length === 0) delete next[staffId];
      else next[staffId] = curRow;
      return next;
    });
  };

  const handleResetCarryOverEditField = (staffId, field) => {
    setCarryOverEdits((prev) => {
      if (!prev[staffId] || !(field in prev[staffId])) return prev;
      const next = { ...prev };
      const curRow = { ...next[staffId] };
      delete curRow[field];
      if (Object.keys(curRow).length === 0) delete next[staffId];
      else next[staffId] = curRow;
      return next;
    });
  };

  const handleApplyCarryOverPreview = () => {
    if (!carryOverPreview) return;
    const { granted, carryOver, accumulated } = carryOverOptions;
    if (!granted && !carryOver && !accumulated) return;
    // 空文字のままの入力欄は 0 として扱う
    const normalizedOverrides = {};
    Object.entries(carryOverEdits || {}).forEach(([staffId, fields]) => {
      if (!fields) return;
      const out = {};
      ['granted', 'carryOver', 'accumulated'].forEach((f) => {
        if (f in fields) {
          out[f] = fields[f] === '' ? 0 : Number(fields[f]);
        }
      });
      if (Object.keys(out).length > 0) normalizedOverrides[staffId] = out;
    });
    const { nextEntries } = applyPrevYearCarryOverPreview({
      preview: carryOverPreview,
      draftEntries,
      baseLedgerDoc,
      options: carryOverOptions,
      overrides: normalizedOverrides,
    });
    setDraftEntries(nextEntries);
    markDirty();
    setCarryOverPreview(null);
    setCarryOverEdits({});
  };

  const handleChangeFiscalYear = async (delta) => {
    await flushBeforeLeave();
    setIsDirty(false);
    setAutoSaveStatus('idle');
    setPresetPickerStaffId(null);
    setPresetAnchorRect(null);
    setSpecialEditStaffId(null);
    setCarryOverPreview(null);
    setCarryOverEdits({});
    setFiscalYear((prev) => prev + delta);
  };

  const handleTriggerPrint = (mode) => {
    setPrintMode(mode);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const rootEl = printRootRef.current;
        if (rootEl) {
          const prevStyle = rootEl.getAttribute('style') || '';
          rootEl.style.display = 'block';
          rootEl.style.position = 'fixed';
          rootEl.style.left = '-99999px';
          rootEl.style.top = '0';
          rootEl.style.visibility = 'hidden';
          const nextFits = {};
          const pageNodes = rootEl.querySelectorAll('[data-leave-print-inner]');
          pageNodes.forEach((node) => {
            const idxKey = node.getAttribute('data-leave-print-inner');
            const w = node.offsetWidth || 740;
            const h = node.offsetHeight || 1000;
            const metrics = computePaperFitMetrics({
              paperSize: 'A4',
              orientation: 'portrait',
              marginMm: 6,
              contentWidth: w,
              contentHeight: h,
              fitMode: 'auto',
              allowUpscale: true,
              minScale: 0.25,
              maxScale: 1.25,
            });
            nextFits[idxKey] = { width: w, height: h, scale: metrics.autoFitScale };
          });
          if (prevStyle) {
            rootEl.setAttribute('style', prevStyle);
          } else {
            rootEl.removeAttribute('style');
          }
          setPrintPageFits(nextFits);
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              window.print();
            });
          });
          return;
        }
        window.print();
      });
    });
  };

  if (!isOpen) return null;

  // 紙台帳レイアウトの1名分レンダラー（画面表示とA4印刷で共通利用）
  // printVariant: false (画面) | 'single' (1名/頁) | 'triple' (3名/頁)
  const renderStaffLedgerCard = (staff, printVariant = false) => (
    <StaffLeaveLedgerCard
      staff={staff}
      summary={summary}
      fiscalYear={fiscalYear}
      printVariant={printVariant}
      highlightYear={highlightYear}
      highlightMonth={highlightMonth}
      onJumpToDate={
        onJumpToDate
          ? ({ year: targetY, month: targetM, day: targetD, staff: staffObj }) =>
              handleJumpToDate(targetY, targetM, targetD, staffObj)
          : undefined
      }
    />
  );

  const selectedStaff =
    staffList.find((s) => s.id === selectedStaffId) || managedStaffList[0] || staffList[0] || null;
  const baseSheetOrder = managedStaffList.length > 0 ? managedStaffList : staffList;
  const sheetStaffOrder =
    selectedStaff && !baseSheetOrder.some((s) => s.id === selectedStaff.id)
      ? [selectedStaff, ...baseSheetOrder]
      : baseSheetOrder;
  const selectedSheetIdx = selectedStaff ? sheetStaffOrder.findIndex((s) => s.id === selectedStaff.id) : -1;

  // A4縦・3名/ページの印刷ページ配列（1名印刷時は1名/頁）
  const printPages = [];
  if (printMode === 'single' && selectedStaff) {
    printPages.push([selectedStaff]);
  } else {
    for (let i = 0; i < managedStaffList.length; i += 3) {
      printPages.push(managedStaffList.slice(i, i + 3));
    }
  }

  return (
    <>
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 5mm 6mm;
          }
          #leave-ledger-print-root {
            display: block !important;
          }
          #leave-ledger-print-root * {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .leave-print-page {
            page-break-after: always;
            break-after: page;
          }
          .leave-print-page:last-child {
            page-break-after: auto;
            break-after: auto;
          }
        }
      `}</style>

      {/* モーダル本体（印刷時は非表示） */}
      <div
        className="fixed inset-0 bg-black/50 flex items-center justify-center z-[115] p-2 sm:p-4 print:hidden"
        {...createSafeBackdropProps(handleCloseModal)}
      >
        <div
          ref={modalContainerRef}
          className="bg-white rounded-xl shadow-2xl w-full max-w-[1260px] max-h-[92vh] flex flex-col overflow-hidden relative"
          onClick={(e) => e.stopPropagation()}
        >
          {/* ヘッダー */}
          <div className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2 shrink-0 ${leaveTheme.modalHeader}`}>
            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="flex items-center gap-1.5">
                <BookOpen size={19} className={leaveTheme.iconText} />
                <h3 className="font-bold text-gray-800 text-sm sm:text-base">年間休暇管理簿</h3>
              </div>
              <div className={`inline-flex items-center bg-white border rounded-lg p-0.5 shadow-xs ${leaveTheme.yearBoxBorder}`}>
                <button
                  type="button"
                  onClick={() => handleChangeFiscalYear(-1)}
                  className={`p-1 rounded text-gray-600 ${leaveTheme.yearBtnHover}`}
                  title="前年度"
                >
                  <ChevronLeft size={16} />
                </button>
                <span className={`px-2 text-xs sm:text-sm font-extrabold whitespace-nowrap ${leaveTheme.yearText}`}>
                  {fiscalYear}年度（{fiscalYear}/4〜{fiscalYear + 1}/3）
                </span>
                <button
                  type="button"
                  onClick={() => handleChangeFiscalYear(1)}
                  className={`p-1 rounded text-gray-600 ${leaveTheme.yearBtnHover}`}
                  title="翌年度"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
              {isLoadingFY && (
                <span className={`inline-flex items-center gap-1 text-xs font-bold ${leaveTheme.loadingText}`}>
                  <Loader2 size={14} className="animate-spin" /> 読込中...
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className={`inline-flex rounded-lg border bg-white p-0.5 ${leaveTheme.tabWrapperBorder}`}>
                <button
                  type="button"
                  onClick={() => setActiveTab('list')}
                  className={`px-2.5 py-1 rounded-md text-xs font-bold flex items-center gap-1 transition ${
                    activeTab === 'list'
                      ? leaveTheme.tabActive
                      : `text-gray-600 ${leaveTheme.tabInactiveHover}`
                  }`}
                >
                  <Users size={13} />
                  <span>一覧・付与設定</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('sheet')}
                  className={`px-2.5 py-1 rounded-md text-xs font-bold flex items-center gap-1 transition ${
                    activeTab === 'sheet'
                      ? leaveTheme.tabActive
                      : `text-gray-600 ${leaveTheme.tabInactiveHover}`
                  }`}
                >
                  <FileText size={13} />
                  <span>個人台帳・印刷</span>
                </button>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                className={`p-1.5 text-gray-500 hover:text-gray-700 rounded transition ${leaveTheme.closeBtnHover}`}
              >
                <X size={18} />
              </button>
            </div>
          </div>

          {/* タブ1：一覧・付与設定 */}
          {activeTab === 'list' && (
            <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
              {/* ツールバー＆未保存通知 */}
              <div className="px-4 py-2.5 bg-gray-50 border-b flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 flex-wrap text-xs">
                  <span className="px-2 py-1 rounded bg-white border border-gray-200 font-bold text-gray-700">
                    管理対象: {managedStaffList.length}名
                  </span>
                  <button
                    type="button"
                    onClick={() => setOnlyUnmetFiveDays((v) => !v)}
                    className={`px-2 py-1 rounded border font-bold flex items-center gap-1 transition ${
                      onlyUnmetFiveDays
                        ? 'bg-amber-600 text-white border-amber-700'
                        : unmetFiveDayCount > 0
                          ? 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    }`}
                    title="年10日以上付与されている職員の年5日取得義務達成状況で絞り込み"
                  >
                    {unmetFiveDayCount > 0 ? <AlertTriangle size={13} /> : <Check size={13} />}
                    <span>
                      年5日未達: {unmetFiveDayCount}名{onlyUnmetFiveDays ? '（絞込中）' : ''}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPresetGuide((v) => !v)}
                    className={`px-2 py-1 rounded border font-bold flex items-center gap-1 transition ${
                      showPresetGuide
                        ? 'bg-indigo-600 text-white border-indigo-700'
                        : 'bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-50'
                    }`}
                  >
                    <Sparkles size={13} />
                    <span>就業規則 付与早見表</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowMonthlyQuotaPanel((v) => !v)}
                    className={`px-2 py-1 rounded border font-bold flex items-center gap-1 transition ${
                      showMonthlyQuotaPanel
                        ? 'bg-sky-600 text-white border-sky-700'
                        : 'bg-white text-sky-700 border-sky-200 hover:bg-sky-50'
                    }`}
                    title="年度（4月〜翌3月）各月の指定休数・祝日/振休枠を設定します"
                  >
                    <Calendar size={13} />
                    <span>月間指定休数設定</span>
                  </button>
                  {isEditable && (
                    <>
                      <button
                        type="button"
                        disabled={isCarryingPrevGrant || isLoadingFY}
                        onClick={handleOpenCarryOverPreview}
                        className="px-2 py-1 rounded border border-violet-300 bg-violet-50 hover:bg-violet-100 disabled:opacity-50 text-violet-800 font-bold flex items-center gap-1 transition"
                        title={`${fiscalYear - 1}年度の付与・12ヶ月実績を集計し、今年度付与・前年度繰越・積立をプレビュー確認のうえ反映します`}
                      >
                        {isCarryingPrevGrant ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <History size={13} />
                        )}
                        <span>{fiscalYear - 1}年度から引継</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDraftEntries((prev) => {
                            const next = { ...prev };
                            staffList.forEach((s) => {
                              const cur = next[s.id] || resolveStaffLedgerEntry(s, baseLedgerDoc);
                              if (cur.scope !== 'excluded') {
                                next[s.id] = {
                                  ...cur,
                                  specialAllowances: {
                                    ...(cur.specialAllowances || {}),
                                    travel: 1,
                                  },
                                };
                              }
                            });
                            return next;
                          });
                          markDirty();
                        }}
                        className="px-2 py-1 rounded border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-800 font-bold transition"
                        title="管理対象（正職員・パート）全員の旅行枠を1日に一括設定します（自動で保存されます）"
                      >
                        対象者へ旅行1日を一括設定
                      </button>
                    </>
                  )}
                </div>

                {isEditable && (
                  <div className="flex items-center gap-2 text-xs">
                    {(autoSaveStatus === 'saving' || autoSaveStatus === 'pending' || isSaving) && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-50 text-blue-700 border border-blue-200 font-bold">
                        <Loader2 size={13} className="animate-spin" />
                        <span>自動保存中...</span>
                      </span>
                    )}
                    {autoSaveStatus === 'saved' && !isDirty && !isSaving && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold">
                        <Check size={13} />
                        <span>自動保存済</span>
                      </span>
                    )}
                    {autoSaveStatus === 'error' && (
                      <div className="inline-flex items-center gap-1.5">
                        <span className="text-red-700 bg-red-50 px-2 py-1 rounded border border-red-200 font-bold">
                          保存に失敗しました
                        </span>
                        <button
                          type="button"
                          onClick={persistLedgerDraft}
                          className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-700 text-white font-bold flex items-center gap-1 transition"
                        >
                          <Save size={13} />
                          <span>再試行</span>
                        </button>
                      </div>
                    )}
                    {autoSaveStatus === 'idle' && !isDirty && !isSaving && (
                      <span className="text-[11px] text-gray-500 font-medium">
                        変更は自動で保存されます
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* 就業規則 付与日数早見表パネル */}
              {showPresetGuide && (
                <div className="px-4 py-3 bg-indigo-50/60 border-b border-indigo-200 text-xs space-y-2 shrink-0 overflow-x-auto">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-indigo-900">
                      就業規則 基準付与日数（各職員の「プリセット」ボタンからも直接入力できます）
                    </span>
                    <span className="text-[11px] text-indigo-700">
                      ※繰越は1年限り／積立は年最大7日・累計上限14日／リフレ最大3日（1〜3月入職者は対象外）
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-gray-700">正職員:</span>
                    {REGULAR_GRANT_PRESETS.map((p) => (
                      <span key={p.label} className="px-2 py-0.5 rounded bg-white border border-indigo-200 text-gray-800">
                        {p.label}: <strong>{p.days}日</strong>
                      </span>
                    ))}
                  </div>
                  <table className="w-full max-w-3xl border-collapse text-[11px] bg-white border border-indigo-200">
                    <thead>
                      <tr className="bg-indigo-100/70">
                        <th className="border border-indigo-200 px-2 py-1 text-left">パート勤務区分</th>
                        {PARTTIME_TENURE_LABELS.map((lbl) => (
                          <th key={lbl} className="border border-indigo-200 px-1.5 py-1 text-center w-12">
                            {lbl}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {PARTTIME_GRANT_PRESETS.map((row) => (
                        <tr key={row.id}>
                          <td className="border border-indigo-200 px-2 py-0.5 font-medium text-gray-700">{row.label}</td>
                          {row.days.map((d, idx) => (
                            <td key={idx} className="border border-indigo-200 px-1.5 py-0.5 text-center font-bold text-indigo-900">
                              {d}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* 年度 各月の指定休数・祝日/振休枠設定パネル */}
              {showMonthlyQuotaPanel && (
                <div className="px-4 py-3 bg-sky-50/70 border-b border-sky-200 text-xs space-y-2 shrink-0 overflow-x-auto">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-sky-900">
                      {fiscalYear}年度 各月の指定休数・祝日/振休枠設定（正職員の個人台帳に反映）
                    </span>
                    <span className="text-[11px] text-sky-700">
                      ※祝日・振休枠はカレンダー祝日＋外来休診日（日曜除く）から自動計算されます。空欄＝自動計算値を使用（数値入力で上書き可）。
                    </span>
                  </div>
                  <table className="w-full max-w-4xl border-collapse text-[11px] bg-white border border-sky-200">
                    <thead>
                      <tr className="bg-sky-100/70">
                        <th className="border border-sky-200 px-2 py-1 text-left w-[124px]">項目 / 月</th>
                        {FISCAL_MONTH_ORDER.map((m) => (
                          <th key={m} className="border border-sky-200 px-1 py-1 text-center w-14 font-bold text-sky-900">
                            {m}月
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td className="border border-sky-200 px-2 py-1 font-bold text-gray-700 bg-sky-50/40">
                          指定休数（日）
                        </td>
                        {FISCAL_MONTH_ORDER.map((m) => (
                          <td key={m} className="border border-sky-200 p-1 text-center">
                            <input
                              type="number"
                              min="0"
                              max="10"
                              step="1"
                              disabled={!isEditable}
                              value={draftDesignatedQuotas[m] ?? 4}
                              onChange={(e) => {
                                const val = e.target.value === '' ? '' : Math.max(0, Math.min(10, Math.floor(Number(e.target.value) || 0)));
                                setDraftDesignatedQuotas((prev) => ({ ...prev, [m]: val }));
                                markDirty();
                              }}
                              className="w-11 border border-gray-300 rounded px-1 py-0.5 text-center font-bold bg-white disabled:bg-gray-100"
                            />
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="border border-sky-200 px-2 py-1 font-bold text-gray-700 bg-rose-50/40">
                          祝日・振休枠
                        </td>
                        {FISCAL_MONTH_ORDER.map((m) => {
                          const autoVal = summary.monthlyOffQuotas?.[m]?.autoHolidayQuota ?? 0;
                          const curVal = draftHolidayQuotas[m];
                          const isOverridden = curVal !== '' && curVal !== null && curVal !== undefined;
                          return (
                            <td key={m} className="border border-sky-200 p-1 text-center">
                              <input
                                type="number"
                                min="0"
                                max="10"
                                step="1"
                                disabled={!isEditable}
                                placeholder={`${autoVal}`}
                                value={curVal ?? ''}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  setDraftHolidayQuotas((prev) => ({
                                    ...prev,
                                    [m]: raw === '' ? '' : Math.max(0, Math.min(10, Math.floor(Number(raw) || 0))),
                                  }));
                                  markDirty();
                                }}
                                title={
                                  isOverridden
                                    ? `手動上書き中（自動計算値: ${autoVal}日 / 空欄にすると自動に戻ります）`
                                    : `カレンダー祝日＋休診日の自動計算値: ${autoVal}日`
                                }
                                className={`w-11 border rounded px-1 py-0.5 text-center font-bold disabled:bg-gray-100 ${
                                  isOverridden
                                    ? 'border-rose-400 bg-rose-50 text-rose-800'
                                    : 'border-gray-300 bg-white text-gray-500'
                                }`}
                              />
                            </td>
                          );
                        })}
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}

              {/* 職員別 年度年休一覧テーブル */}
              <div className="flex-1 overflow-auto p-3">
                <table className="w-full border-separate border-spacing-0 text-xs bg-white border border-gray-200 rounded-lg">
                  <thead className="sticky top-0 z-20 bg-gray-100 text-gray-700">
                    <tr>
                      <th className="sticky left-0 z-30 bg-gray-100 border-b border-r px-2.5 py-2 text-left min-w-[116px] whitespace-nowrap">
                        職員名
                      </th>
                      <th className="border-b border-r px-1.5 py-2 text-center w-[76px] whitespace-nowrap">区分</th>
                      <th className="border-b border-r px-1.5 py-2 text-center w-[98px] whitespace-nowrap">今年度付与</th>
                      <th className="border-b border-r px-1.5 py-2 text-center min-w-[84px] whitespace-nowrap">前年度繰越</th>
                      <th className="border-b border-r px-1.5 py-2 text-center w-[64px] whitespace-nowrap" title="積立休暇（累計上限14日）">
                        積立
                      </th>
                      <th
                        className="border-b border-r px-1.5 py-2 text-center min-w-[72px] whitespace-nowrap"
                        title="年度途中からの導入時に、システム未入力月の年休消化日数を0.5日単位で補正します"
                      >
                        期初調整
                      </th>
                      <th className="border-b border-r px-1.5 py-2 text-center min-w-[72px] bg-blue-50/60 whitespace-nowrap">年度取得</th>
                      <th className="border-b border-r px-1.5 py-2 text-center min-w-[94px] bg-emerald-50/70 whitespace-nowrap">
                        通常残 / 可能
                      </th>
                      <th className="border-b border-r px-1.5 py-2 text-center min-w-[84px] whitespace-nowrap">年5日義務</th>
                      <th className="border-b border-r px-1.5 py-2 text-center min-w-[68px] whitespace-nowrap">積立残</th>
                      <th className="border-b px-2 py-2 text-center min-w-[260px] whitespace-nowrap">特休・子看・永年・リフレ等</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredListStaff.map((staff) => {
                      const st = summary.byStaff[staff.id];
                      if (!st) return null;
                      const { entry } = st;
                      const isExcluded = entry.scope === 'excluded';
                      const isPresetOpen = presetPickerStaffId === staff.id;
                      const isSpecialOpen = specialEditStaffId === staff.id;

                      return (
                        <React.Fragment key={staff.id}>
                          <tr className={`border-b hover:bg-gray-50/80 ${isExcluded ? 'bg-gray-50/60 text-gray-400' : ''}`}>
                            <td className="sticky left-0 z-10 bg-white border-b border-r px-2.5 py-1.5 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedStaffId(staff.id);
                                  setActiveTab('sheet');
                                }}
                                className="text-left group flex items-center gap-1.5"
                                title="クリックして個人台帳（紙レイアウト）を開く"
                              >
                                <span className={`font-bold text-gray-800 group-hover:underline ${leaveTheme.staffHoverText}`}>
                                  {staff.name}
                                </span>
                                <span className="text-[10px] text-gray-400">{staff.jobTitle}</span>
                                {(() => {
                                  const partLbl = formatPartContractLabel(staff);
                                  if (!partLbl) return null;
                                  return (
                                    <span
                                      className="px-1 py-[1px] rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[9px] font-bold leading-none"
                                      title={`パート契約出勤日数: ${partLbl}`}
                                    >
                                      {partLbl}
                                    </span>
                                  );
                                })()}
                              </button>
                            </td>

                            <td className="border-b border-r px-1.5 py-1 text-center">
                              <select
                                disabled={!isEditable}
                                value={entry.scope}
                                onChange={(e) => {
                                  const nextScope = e.target.value;
                                  updateDraftEntry(staff.id, (cur) => ({
                                    ...cur,
                                    scope: nextScope,
                                    ...(nextScope === 'excluded' ? { granted: 0, carryOver: 0, accumulated: 0 } : {}),
                                  }));
                                }}
                                className="border border-gray-300 rounded px-1 py-0.5 text-[11px] bg-white disabled:bg-gray-100"
                              >
                                {LEAVE_SCOPE_OPTIONS.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            </td>

                            <td className="border-b border-r px-1.5 py-1 text-center">
                              <div className="flex items-center justify-center gap-1">
                                <input
                                  type="number"
                                  step="0.5"
                                  min="0"
                                  max="40"
                                  disabled={!isEditable || isExcluded}
                                  value={entry.granted}
                                  onChange={(e) =>
                                    updateDraftEntry(staff.id, {
                                      granted: e.target.value === '' ? 0 : Number(e.target.value),
                                    })
                                  }
                                  className="w-14 border border-gray-300 rounded px-1 py-0.5 text-right text-xs font-bold disabled:bg-gray-100 disabled:text-gray-400"
                                />
                                {isEditable && !isExcluded && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      if (isPresetOpen) {
                                        setPresetPickerStaffId(null);
                                        setPresetAnchorRect(null);
                                      } else {
                                        setPresetAnchorRect(e.currentTarget.getBoundingClientRect());
                                        setPresetPickerStaffId(staff.id);
                                      }
                                    }}
                                    className={`px-1 py-0.5 rounded border text-[10px] font-bold transition ${
                                      isPresetOpen
                                        ? 'bg-indigo-600 text-white border-indigo-700'
                                        : 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100'
                                    }`}
                                    title="就業規則プリセットから今年度付与日数を選択"
                                  >
                                    ▼
                                  </button>
                                )}
                              </div>
                            </td>

                            <td className="border-b border-r px-1.5 py-1 text-center">
                              <input
                                type="number"
                                step="0.5"
                                min="0"
                                max="40"
                                disabled={!isEditable || isExcluded}
                                value={entry.carryOver}
                                onChange={(e) =>
                                  updateDraftEntry(staff.id, {
                                    carryOver: e.target.value === '' ? 0 : Number(e.target.value),
                                  })
                                }
                                className="w-14 border border-gray-300 rounded px-1 py-0.5 text-right text-xs font-bold disabled:bg-gray-100 disabled:text-gray-400"
                              />
                            </td>

                            <td className="border-b border-r px-1.5 py-1 text-center">
                              <input
                                type="number"
                                step="0.5"
                                min="0"
                                max="14"
                                disabled={!isEditable || isExcluded}
                                value={entry.accumulated}
                                onChange={(e) =>
                                  updateDraftEntry(staff.id, {
                                    accumulated: e.target.value === '' ? 0 : Number(e.target.value),
                                  })
                                }
                                className="w-14 border border-gray-300 rounded px-1 py-0.5 text-right text-xs font-bold disabled:bg-gray-100 disabled:text-gray-400"
                              />
                            </td>

                            <td className="border-b border-r px-1.5 py-1 text-center">
                              <input
                                type="number"
                                step="0.5"
                                min="0"
                                max="40"
                                disabled={!isEditable || isExcluded}
                                value={entry.initialUsedAdjustment}
                                onChange={(e) =>
                                  updateDraftEntry(staff.id, {
                                    initialUsedAdjustment: e.target.value === '' ? 0 : Number(e.target.value),
                                  })
                                }
                                className="w-14 border border-gray-300 rounded px-1 py-0.5 text-right text-xs disabled:bg-gray-100 disabled:text-gray-400"
                              />
                            </td>

                            <td className="border-b border-r px-2 py-1 text-center bg-blue-50/30 font-bold text-gray-800">
                              {isExcluded ? '-' : `${formatLeaveDays(st.paidUsedTotal)}日`}
                            </td>

                            <td
                              className="border-b border-r px-2 py-1 text-center bg-emerald-50/40"
                              title={isExcluded ? '対象外' : st.tooltip}
                            >
                              {isExcluded ? (
                                <span className="text-gray-400">-</span>
                              ) : (
                                <span
                                  className={`px-1.5 py-0.5 rounded font-extrabold border ${
                                    st.isRegularOver
                                      ? 'bg-red-100 text-red-700 border-red-300'
                                      : 'bg-white text-emerald-900 border-emerald-200'
                                  }`}
                                >
                                  {formatLeaveDays(st.regularRem)}/{formatLeaveDays(st.regularTotal)}
                                </span>
                              )}
                            </td>

                            <td className="border-b border-r px-1.5 py-1 text-center">
                              {isExcluded || !st.requiresFiveDays ? (
                                <span className="text-[10px] text-gray-400">対象外</span>
                              ) : st.fiveDayMet ? (
                                <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                  達成済
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-bold">
                                  あと{formatLeaveDays(st.fiveDayRemaining)}日
                                </span>
                              )}
                            </td>

                            <td className="border-b border-r px-2 py-1 text-center text-gray-700 font-bold">
                              {isExcluded ? (
                                '-'
                              ) : (
                                <span className={st.isAccumulatedOver ? 'text-red-600' : ''}>
                                  {formatLeaveDays(st.remAccumulated)}/{formatLeaveDays(entry.accumulated)}
                                </span>
                              )}
                            </td>

                            <td className="border-b px-2 py-1 whitespace-nowrap">
                              <div className="flex items-center justify-between gap-2 flex-nowrap">
                                <div className="flex items-center gap-1 flex-nowrap text-[10px]">
                                  {[
                                    { key: 'refresh', short: 'リ', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
                                    { key: 'kango', short: '子', cls: 'bg-pink-50 text-pink-800 border-pink-200' },
                                    { key: 'einen', short: '永', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
                                    { key: 'kekkon', short: '結', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
                                    { key: 'travel', short: '旅', cls: 'bg-teal-50 text-teal-700 border-teal-200' },
                                    { key: 'tokkyu', short: '他', cls: 'bg-gray-100 text-gray-700 border-gray-300' },
                                  ].map(({ key, short, cls }) => {
                                    const sp = st.specialStats?.[key];
                                    if (!sp || !sp.shouldShowBadge) return null;
                                    return (
                                      <span
                                        key={key}
                                        title={sp.tooltip}
                                        className={`px-1 py-0.2 rounded border font-bold whitespace-nowrap ${
                                          sp.isOver ? 'bg-red-100 text-red-700 border-red-300' : cls
                                        }`}
                                      >
                                        {sp.hasAllowance
                                          ? `${short}:${formatLeaveDays(sp.rem)}/${formatLeaveDays(sp.allowance)}`
                                          : `${short}:取${formatLeaveDays(sp.used)}`}
                                      </span>
                                    );
                                  })}
                                </div>
                                {isEditable && !isExcluded && (
                                  <button
                                    type="button"
                                    onClick={() => setSpecialEditStaffId(isSpecialOpen ? null : staff.id)}
                                    className="px-1.5 py-0.5 rounded border border-gray-300 bg-white hover:bg-gray-100 text-[10px] font-bold text-gray-600 shrink-0 whitespace-nowrap"
                                  >
                                    {isSpecialOpen ? '閉じる' : '枠設定'}
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>

                          {/* 特別休暇付与枠＆備考インライン編集行 */}
                          {isSpecialOpen && isEditable && (
                            <tr ref={specialEditRowRef} className="bg-emerald-50/50">
                              <td colSpan={11} className="border-b px-4 py-2.5 text-xs space-y-2">
                                <div className="flex flex-wrap items-center gap-3">
                                  <span className="font-bold text-emerald-900">
                                    {staff.name} 特別休暇 付与枠（空欄＝対象外／未設定）:
                                  </span>
                                  {[
                                    {
                                      key: 'kango',
                                      label: '子看',
                                      presets: [
                                        { lbl: '5', val: 5, title: '小3まで1人: 5日' },
                                        { lbl: '10', val: 10, title: '小3まで2人以上: 10日' },
                                      ],
                                    },
                                    {
                                      key: 'einen',
                                      label: '永年休',
                                      presets: [
                                        { lbl: '5', val: 5, title: '10周年: 5日' },
                                        { lbl: '7', val: 7, title: '20周年以降: 7日' },
                                      ],
                                    },
                                    {
                                      key: 'kekkon',
                                      label: '結婚',
                                      presets: [{ lbl: '6', val: 6, title: '結婚休暇: 6日' }],
                                    },
                                    {
                                      key: 'travel',
                                      label: '旅行',
                                      presets: [
                                        { lbl: '1', val: 1, title: '毎年標準: 1日' },
                                        { lbl: 'なし', val: null, title: '対象外（付与なし・空欄）' },
                                      ],
                                    },
                                    {
                                      key: 'refresh',
                                      label: 'リフレ',
                                      presets: [
                                        { lbl: '3', val: 3, title: '標準: 3日' },
                                        { lbl: 'なし', val: null, title: '対象外（1〜3月入職者など・付与なし）' },
                                      ],
                                    },
                                    {
                                      key: 'tokkyu',
                                      label: '他特休',
                                      presets: [],
                                    },
                                  ].map(({ key, label, presets }) => (
                                    <div key={key} className="flex items-center gap-1 bg-white px-2 py-1 rounded border border-emerald-200">
                                      <span className="text-gray-700 font-bold">{label}</span>
                                      <input
                                        type="number"
                                        step="0.5"
                                        min="0"
                                        max="30"
                                        placeholder="-"
                                        value={entry.specialAllowances?.[key] ?? ''}
                                        onChange={(e) => {
                                          const rawVal = e.target.value;
                                          updateDraftEntry(staff.id, (cur) => ({
                                            ...cur,
                                            specialAllowances: {
                                              ...(cur.specialAllowances || {}),
                                              [key]: rawVal === '' ? null : Number(rawVal),
                                            },
                                          }));
                                        }}
                                        className="w-12 border border-gray-300 rounded px-1 py-0.5 text-right bg-white font-bold"
                                      />
                                      {presets.map((p) => (
                                        <button
                                          key={p.lbl}
                                          type="button"
                                          title={p.title}
                                          onClick={() =>
                                            updateDraftEntry(staff.id, (cur) => ({
                                              ...cur,
                                              specialAllowances: {
                                                ...(cur.specialAllowances || {}),
                                                [key]: p.val,
                                              },
                                            }))
                                          }
                                          className="px-1 py-0.5 rounded bg-emerald-50 hover:bg-emerald-600 hover:text-white text-emerald-800 border border-emerald-200 text-[10px] font-bold transition"
                                        >
                                          {p.lbl}
                                        </button>
                                      ))}
                                    </div>
                                  ))}
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className="text-gray-700 font-bold shrink-0">備考</span>
                                  <input
                                    type="text"
                                    value={entry.note || ''}
                                    onChange={(e) => updateDraftEntry(staff.id, { note: e.target.value })}
                                    placeholder="例: 小3まで子2人(子看10日)、10周年永年5日、1月入職のためリフレ対象外"
                                    className="flex-1 max-w-xl border border-gray-300 rounded px-2 py-0.5 bg-white"
                                  />
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* タブ2：個人台帳・印刷 */}
          {activeTab === 'sheet' && (
            <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
              <div className="px-4 py-2.5 bg-gray-50 border-b flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    disabled={selectedSheetIdx <= 0}
                    onClick={() => {
                      if (selectedSheetIdx > 0) setSelectedStaffId(sheetStaffOrder[selectedSheetIdx - 1].id);
                    }}
                    className="p-1.5 rounded border border-gray-300 bg-white hover:bg-gray-100 disabled:opacity-35"
                    title="前の職員"
                  >
                    <ChevronLeft size={15} />
                  </button>
                  <select
                    value={selectedStaff?.id || ''}
                    onChange={(e) => setSelectedStaffId(e.target.value)}
                    className="border border-gray-300 rounded-lg px-2.5 py-1.5 text-xs sm:text-sm font-bold bg-white min-w-[160px]"
                  >
                    {sheetStaffOrder.map((s) => {
                      const st = summary.byStaff[s.id];
                      return (
                        <option key={s.id} value={s.id}>
                          {s.name}（残 {st ? formatLeaveDays(st.regularRem) : '-'}/{st ? formatLeaveDays(st.regularTotal) : '-'}）
                        </option>
                      );
                    })}
                  </select>
                  <button
                    type="button"
                    disabled={selectedSheetIdx < 0 || selectedSheetIdx >= sheetStaffOrder.length - 1}
                    onClick={() => {
                      if (selectedSheetIdx >= 0 && selectedSheetIdx < sheetStaffOrder.length - 1) {
                        setSelectedStaffId(sheetStaffOrder[selectedSheetIdx + 1].id);
                      }
                    }}
                    className="p-1.5 rounded border border-gray-300 bg-white hover:bg-gray-100 disabled:opacity-35"
                    title="次の職員"
                  >
                    <ChevronRight size={15} />
                  </button>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    disabled={!selectedStaff}
                    onClick={() => handleTriggerPrint('single')}
                    title="この1名をA4印刷（自動フィット）"
                    aria-label="この1名をA4印刷"
                    className="h-8 px-2.5 rounded-lg bg-white hover:bg-gray-100 disabled:opacity-45 text-gray-800 border border-gray-300 flex items-center justify-center gap-0.5 shadow-xs transition"
                  >
                    <Printer size={15} />
                    <User size={11} className="text-gray-500" />
                  </button>
                  <button
                    type="button"
                    disabled={managedStaffList.length === 0}
                    onClick={() => handleTriggerPrint('all')}
                    title="全員を一括印刷（A4縦・3名/頁・自動フィット）"
                    aria-label="全員を一括印刷（A4縦・3名/頁）"
                    className={`h-8 px-2.5 rounded-lg disabled:opacity-45 text-white flex items-center justify-center gap-0.5 shadow-sm transition ${leaveTheme.printAllBtn}`}
                  >
                    <Printer size={15} />
                    <Users size={11} className="opacity-90" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-auto p-4 bg-gray-100">
                {selectedStaff ? (
                  <div className="max-w-5xl mx-auto space-y-3">
                    {renderStaffLedgerCard(selectedStaff, false)}
                    <p className="text-[11px] text-gray-500 text-center">
                      ※日付（または月数字）をクリックすると、該当月のシフト表へ移動して確認できます（4月〜翌3月の入力とリアルタイム連動）。
                    </p>
                  </div>
                ) : (
                  <div className="p-8 text-center text-gray-500 text-sm">表示対象の職員がいません。</div>
                )}
              </div>
            </div>
          )}
          {/* 前年度からの引き継ぎプレビュー確認モーダル */}
          {carryOverPreview && isEditable && (() => {
            const eligibleRows = carryOverPreview.rows.filter((r) => r.status === 'eligible');
            const getEffectiveVal = (row, field, maxVal = 40) => {
              const edited = carryOverEdits?.[row.staff.id];
              if (edited && field in edited) {
                const raw = edited[field];
                if (raw === '' || raw === null || raw === undefined) return 0;
                const n = Number(raw);
                return Number.isFinite(n) ? roundHalf(Math.max(0, Math.min(maxVal, n))) : row.next[field];
              }
              return row.next[field];
            };
            const getInputDisplayVal = (row, field) => {
              const edited = carryOverEdits?.[row.staff.id];
              if (edited && field in edited) return edited[field];
              return row.next[field];
            };
            const isManuallyEdited = (row, field, maxVal = 40) => {
              const edited = carryOverEdits?.[row.staff.id];
              if (!edited || !(field in edited)) return false;
              return getEffectiveVal(row, field, maxVal) !== row.next[field];
            };
            const manualEditCount = eligibleRows.reduce(
              (acc, r) =>
                acc +
                (isManuallyEdited(r, 'granted', 40) ? 1 : 0) +
                (isManuallyEdited(r, 'carryOver', 40) ? 1 : 0) +
                (isManuallyEdited(r, 'accumulated', 14) ? 1 : 0),
              0
            );
            const grantedChangedCount = eligibleRows.filter(
              (r) => getEffectiveVal(r, 'granted', 40) !== r.current.granted
            ).length;
            const carryOverChangedCount = eligibleRows.filter(
              (r) => getEffectiveVal(r, 'carryOver', 40) !== r.current.carryOver
            ).length;
            const accumulatedChangedCount = eligibleRows.filter(
              (r) => getEffectiveVal(r, 'accumulated', 14) !== r.current.accumulated
            ).length;
            const selectedAny =
              carryOverOptions.granted || carryOverOptions.carryOver || carryOverOptions.accumulated;
            const selectedChangedStaffCount = eligibleRows.filter(
              (r) =>
                (carryOverOptions.granted && getEffectiveVal(r, 'granted', 40) !== r.current.granted) ||
                (carryOverOptions.carryOver && getEffectiveVal(r, 'carryOver', 40) !== r.current.carryOver) ||
                (carryOverOptions.accumulated && getEffectiveVal(r, 'accumulated', 14) !== r.current.accumulated)
            ).length;

            return (
              <div
                className="fixed inset-0 z-[135] bg-black/55 flex items-center justify-center p-2 sm:p-4"
                {...createSafeBackdropProps(() => {
                  setCarryOverPreview(null);
                  setCarryOverEdits({});
                })}
              >
                <div
                  className="bg-white rounded-xl shadow-2xl border border-violet-200 w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden"
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* ヘッダー */}
                  <div className="px-4 py-3 bg-violet-50 border-b border-violet-200 flex items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <History size={18} className="text-violet-700 shrink-0" />
                      <div className="min-w-0">
                        <h4 className="font-extrabold text-sm sm:text-base text-violet-950 truncate">
                          {carryOverPreview.prevFiscalYear}年度 → {fiscalYear}年度 引き継ぎプレビュー
                        </h4>
                        <p className="text-[11px] text-violet-800/80">
                          対象：正職員 {carryOverPreview.fulltimeCount}名・パート {carryOverPreview.parttimeCount}名（計 {carryOverPreview.eligibleCount}名）／ 反映後の数値は直接編集できます
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCarryOverPreview(null);
                        setCarryOverEdits({});
                      }}
                      className="p-1.5 rounded text-gray-500 hover:bg-violet-100 hover:text-gray-800 transition"
                      aria-label="閉じる"
                    >
                      <X size={18} />
                    </button>
                  </div>

                  {/* ルール案内＆未確定月アラート＆反映項目チェック */}
                  <div className="px-4 py-2.5 bg-gray-50 border-b space-y-2 shrink-0">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="text-gray-600">
                        計算ルール：繰越＝前年度の今年度付与残（0.5日単位）／ 積立＝前年度積立残＋時効繰越残（年最大7日・累計上限14日・0.5日端数そのまま・正職員/パート共通）
                      </span>
                      {carryOverPreview.finalizedMonthsCount < carryOverPreview.totalMonthsCount && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-300 font-bold">
                          <AlertTriangle size={12} />
                          <span>
                            {carryOverPreview.prevFiscalYear}年度の確定済シフト: {carryOverPreview.finalizedMonthsCount}/{carryOverPreview.totalMonthsCount}ヶ月（確定後に再実行可）
                          </span>
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                        <span className="font-bold text-gray-700">反映する項目：</span>
                        <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-violet-200 bg-white cursor-pointer select-none font-bold text-gray-800">
                          <input
                            type="checkbox"
                            className="w-3.5 h-3.5 accent-violet-600"
                            checked={carryOverOptions.granted}
                            onChange={(e) =>
                              setCarryOverOptions((prev) => ({ ...prev, granted: e.target.checked }))
                            }
                          />
                          <span>今年度付与</span>
                          <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-violet-100 text-violet-800">
                            変更 {grantedChangedCount}名
                          </span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-blue-200 bg-white cursor-pointer select-none font-bold text-gray-800">
                          <input
                            type="checkbox"
                            className="w-3.5 h-3.5 accent-blue-600"
                            checked={carryOverOptions.carryOver}
                            onChange={(e) =>
                              setCarryOverOptions((prev) => ({ ...prev, carryOver: e.target.checked }))
                            }
                          />
                          <span>前年度繰越</span>
                          <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-blue-100 text-blue-800">
                            変更 {carryOverChangedCount}名
                          </span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-emerald-200 bg-white cursor-pointer select-none font-bold text-gray-800">
                          <input
                            type="checkbox"
                            className="w-3.5 h-3.5 accent-emerald-600"
                            checked={carryOverOptions.accumulated}
                            onChange={(e) =>
                              setCarryOverOptions((prev) => ({ ...prev, accumulated: e.target.checked }))
                            }
                          />
                          <span>積立</span>
                          <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-emerald-100 text-emerald-800">
                            変更 {accumulatedChangedCount}名
                          </span>
                        </label>
                      </div>

                      {manualEditCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setCarryOverEdits({})}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-orange-300 bg-orange-50 hover:bg-orange-100 text-orange-800 text-[11px] font-bold transition"
                          title="手動で変更した数値をすべて自動計算値へ戻します"
                        >
                          <RotateCcw size={12} />
                          <span>手動修正({manualEditCount}件)を計算値に戻す</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 全員分の計算結果プレビューテーブル */}
                  <div className="flex-1 overflow-auto p-3 bg-white">
                    <table className="w-full border-separate border-spacing-0 text-xs border border-gray-200 rounded-lg">
                      <thead className="sticky top-0 z-10 bg-gray-100 text-gray-700">
                        <tr>
                          <th className="border-b border-r px-2.5 py-2 text-left whitespace-nowrap">職員名</th>
                          <th className="border-b border-r px-2 py-2 text-left whitespace-nowrap">
                            {carryOverPreview.prevFiscalYear}年度実績（取得 / 残）
                          </th>
                          <th
                            className={`border-b border-r px-2 py-2 text-center whitespace-nowrap ${
                              carryOverOptions.granted ? 'bg-violet-50/70 text-violet-900' : 'text-gray-400'
                            }`}
                          >
                            今年度付与
                          </th>
                          <th
                            className={`border-b border-r px-2 py-2 text-center whitespace-nowrap ${
                              carryOverOptions.carryOver ? 'bg-blue-50/70 text-blue-900' : 'text-gray-400'
                            }`}
                          >
                            前年度繰越
                          </th>
                          <th
                            className={`border-b px-2 py-2 text-center whitespace-nowrap ${
                              carryOverOptions.accumulated ? 'bg-emerald-50/70 text-emerald-900' : 'text-gray-400'
                            }`}
                          >
                            積立（上限14日）
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {carryOverPreview.rows.map((row) => {
                          if (row.status !== 'eligible') {
                            return (
                              <tr key={row.staff.id} className="bg-gray-50/60 text-gray-400">
                                <td className="border-b border-r px-2.5 py-1.5 whitespace-nowrap">
                                  <span className="font-bold">{row.staff.name}</span>
                                  <span className="ml-1.5 text-[10px]">
                                    ({LEAVE_SCOPE_OPTIONS.find((o) => o.value === row.scope)?.label || row.scope})
                                  </span>
                                </td>
                                <td colSpan={4} className="border-b px-2.5 py-1.5 text-[11px]">
                                  {row.reason}（変更なし）
                                </td>
                              </tr>
                            );
                          }

                          const effGranted = getEffectiveVal(row, 'granted', 40);
                          const effCarryOver = getEffectiveVal(row, 'carryOver', 40);
                          const effAccumulated = getEffectiveVal(row, 'accumulated', 14);
                          const grantedChanged = effGranted !== row.current.granted;
                          const carryOverChanged = effCarryOver !== row.current.carryOver;
                          const accumulatedChanged = effAccumulated !== row.current.accumulated;
                          const grantedManual = isManuallyEdited(row, 'granted', 40);
                          const carryOverManual = isManuallyEdited(row, 'carryOver', 40);
                          const accumulatedManual = isManuallyEdited(row, 'accumulated', 14);

                          return (
                            <tr key={row.staff.id} className="hover:bg-gray-50/80">
                              <td className="border-b border-r px-2.5 py-1.5 whitespace-nowrap">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-bold text-gray-800">{row.staff.name}</span>
                                  <span
                                    className={`px-1 py-[0.5px] rounded text-[9.5px] font-bold border ${
                                      row.scope === 'parttime'
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                        : 'bg-gray-100 text-gray-600 border-gray-200'
                                    }`}
                                  >
                                    {row.scope === 'parttime' ? 'パート' : '正職員'}
                                  </span>
                                </div>
                              </td>
                              <td className="border-b border-r px-2 py-1.5 text-[11px] text-gray-600 whitespace-nowrap">
                                <span>取得 {formatLeaveDays(row.prev.paidUsed)}</span>
                                <span className="mx-1 text-gray-300">|</span>
                                <span>
                                  付与残 <strong className="text-gray-800">{formatLeaveDays(row.prev.remGranted)}</strong>/{formatLeaveDays(row.prev.granted)}
                                </span>
                                <span className="mx-1 text-gray-300">|</span>
                                <span>
                                  繰越残 <strong className="text-gray-800">{formatLeaveDays(row.prev.remCarryOver)}</strong>/{formatLeaveDays(row.prev.carryOver)}
                                </span>
                                <span className="mx-1 text-gray-300">|</span>
                                <span>
                                  積立残 <strong className="text-gray-800">{formatLeaveDays(row.prev.remAccumulated)}</strong>/{formatLeaveDays(row.prev.accumulated)}
                                </span>
                              </td>

                              {/* 今年度付与（直接編集可） */}
                              <td
                                className={`border-b border-r px-2 py-1 text-center whitespace-nowrap ${
                                  !carryOverOptions.granted
                                    ? 'text-gray-300 bg-gray-50/40'
                                    : grantedManual
                                      ? 'bg-orange-50/70'
                                      : grantedChanged
                                        ? 'bg-violet-50/70'
                                        : ''
                                }`}
                              >
                                {carryOverOptions.granted ? (
                                  <div className="inline-flex items-center justify-center gap-1">
                                    <span className="text-[11px] text-gray-400">
                                      {formatLeaveDays(row.current.granted)}
                                    </span>
                                    <span className="text-violet-400 font-bold text-[11px]">→</span>
                                    <input
                                      type="number"
                                      step="0.5"
                                      min="0"
                                      max="40"
                                      value={getInputDisplayVal(row, 'granted')}
                                      onChange={(e) =>
                                        handleUpdateCarryOverEdit(row.staff.id, 'granted', e.target.value, row.next.granted)
                                      }
                                      className={`w-14 border rounded px-1 py-0.5 text-right text-xs font-bold focus:outline-none focus:ring-1 ${
                                        grantedManual
                                          ? 'border-orange-400 bg-orange-50 text-orange-900 focus:ring-orange-400'
                                          : grantedChanged
                                            ? 'border-violet-300 bg-white text-violet-900 focus:ring-violet-400'
                                            : 'border-gray-300 bg-white text-gray-700 focus:ring-violet-400'
                                      }`}
                                      title={
                                        grantedManual
                                          ? `手動修正済（自動計算値: ${formatLeaveDays(row.next.granted)}日）`
                                          : '数値を直接変更できます'
                                      }
                                    />
                                    {grantedManual && (
                                      <button
                                        type="button"
                                        onClick={() => handleResetCarryOverEditField(row.staff.id, 'granted')}
                                        className="p-0.5 rounded text-orange-600 hover:bg-orange-100"
                                        title={`計算値（${formatLeaveDays(row.next.granted)}日）に戻す`}
                                      >
                                        <RotateCcw size={12} />
                                      </button>
                                    )}
                                  </div>
                                ) : (
                                  <span>{formatLeaveDays(row.current.granted)}（対象外）</span>
                                )}
                              </td>

                              {/* 前年度繰越（直接編集可） */}
                              <td
                                className={`border-b border-r px-2 py-1 text-center whitespace-nowrap ${
                                  !carryOverOptions.carryOver
                                    ? 'text-gray-300 bg-gray-50/40'
                                    : carryOverManual
                                      ? 'bg-orange-50/70'
                                      : carryOverChanged
                                        ? 'bg-blue-50/70'
                                        : ''
                                }`}
                              >
                                {carryOverOptions.carryOver ? (
                                  <div className="inline-flex items-center justify-center gap-1">
                                    <span className="text-[11px] text-gray-400">
                                      {formatLeaveDays(row.current.carryOver)}
                                    </span>
                                    <span className="text-blue-400 font-bold text-[11px]">→</span>
                                    <input
                                      type="number"
                                      step="0.5"
                                      min="0"
                                      max="40"
                                      value={getInputDisplayVal(row, 'carryOver')}
                                      onChange={(e) =>
                                        handleUpdateCarryOverEdit(
                                          row.staff.id,
                                          'carryOver',
                                          e.target.value,
                                          row.next.carryOver
                                        )
                                      }
                                      className={`w-14 border rounded px-1 py-0.5 text-right text-xs font-bold focus:outline-none focus:ring-1 ${
                                        carryOverManual
                                          ? 'border-orange-400 bg-orange-50 text-orange-900 focus:ring-orange-400'
                                          : carryOverChanged
                                            ? 'border-blue-300 bg-white text-blue-900 focus:ring-blue-400'
                                            : 'border-gray-300 bg-white text-gray-700 focus:ring-blue-400'
                                      }`}
                                      title={
                                        carryOverManual
                                          ? `手動修正済（自動計算値: ${formatLeaveDays(row.next.carryOver)}日）`
                                          : '数値を直接変更できます'
                                      }
                                    />
                                    {carryOverManual && (
                                      <button
                                        type="button"
                                        onClick={() => handleResetCarryOverEditField(row.staff.id, 'carryOver')}
                                        className="p-0.5 rounded text-orange-600 hover:bg-orange-100"
                                        title={`計算値（${formatLeaveDays(row.next.carryOver)}日）に戻す`}
                                      >
                                        <RotateCcw size={12} />
                                      </button>
                                    )}
                                  </div>
                                ) : (
                                  <span>{formatLeaveDays(row.current.carryOver)}（対象外）</span>
                                )}
                              </td>

                              {/* 積立（直接編集可） */}
                              <td
                                className={`border-b px-2 py-1 text-center whitespace-nowrap ${
                                  !carryOverOptions.accumulated
                                    ? 'text-gray-300 bg-gray-50/40'
                                    : accumulatedManual
                                      ? 'bg-orange-50/70'
                                      : accumulatedChanged
                                        ? 'bg-emerald-50/70'
                                        : ''
                                }`}
                              >
                                {carryOverOptions.accumulated ? (
                                  <div className="inline-flex items-center gap-1 flex-wrap justify-center">
                                    <span className="text-[11px] text-gray-400">
                                      {formatLeaveDays(row.current.accumulated)}
                                    </span>
                                    <span className="text-emerald-400 font-bold text-[11px]">→</span>
                                    <input
                                      type="number"
                                      step="0.5"
                                      min="0"
                                      max="14"
                                      value={getInputDisplayVal(row, 'accumulated')}
                                      onChange={(e) =>
                                        handleUpdateCarryOverEdit(
                                          row.staff.id,
                                          'accumulated',
                                          e.target.value,
                                          row.next.accumulated
                                        )
                                      }
                                      className={`w-14 border rounded px-1 py-0.5 text-right text-xs font-bold focus:outline-none focus:ring-1 ${
                                        accumulatedManual
                                          ? 'border-orange-400 bg-orange-50 text-orange-900 focus:ring-orange-400'
                                          : accumulatedChanged
                                            ? 'border-emerald-300 bg-white text-emerald-900 focus:ring-emerald-400'
                                            : 'border-gray-300 bg-white text-gray-700 focus:ring-emerald-400'
                                      }`}
                                      title={
                                        accumulatedManual
                                          ? `手動修正済（自動計算値: ${formatLeaveDays(row.next.accumulated)}日）`
                                          : '数値を直接変更できます（上限14日）'
                                      }
                                    />
                                    {accumulatedManual ? (
                                      <button
                                        type="button"
                                        onClick={() => handleResetCarryOverEditField(row.staff.id, 'accumulated')}
                                        className="p-0.5 rounded text-orange-600 hover:bg-orange-100"
                                        title={`計算値（${formatLeaveDays(row.next.accumulated)}日）に戻す`}
                                      >
                                        <RotateCcw size={12} />
                                      </button>
                                    ) : (
                                      <>
                                        {row.next.addedAccumulated > 0 && (
                                          <span className="px-1 py-[0.5px] rounded bg-emerald-100 text-emerald-800 text-[9.5px] font-bold">
                                            +{formatLeaveDays(row.next.addedAccumulated)}
                                          </span>
                                        )}
                                        {row.next.lostDays > 0 && (
                                          <span
                                            className="px-1 py-[0.5px] rounded bg-gray-100 text-gray-500 text-[9.5px]"
                                            title={`時効繰越残 ${formatLeaveDays(row.prev.remCarryOver)}日のうち、年7日／累計14日上限により ${formatLeaveDays(row.next.lostDays)}日は失効`}
                                          >
                                            失効{formatLeaveDays(row.next.lostDays)}
                                          </span>
                                        )}
                                      </>
                                    )}
                                  </div>
                                ) : (
                                  <span>{formatLeaveDays(row.current.accumulated)}（対象外）</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* フッター */}
                  <div className="px-4 py-3 bg-gray-50 border-t flex flex-wrap items-center justify-between gap-2 shrink-0">
                    <div className="text-xs text-gray-600">
                      {!selectedAny ? (
                        <span className="text-rose-600 font-bold">反映する項目を1つ以上選択してください</span>
                      ) : selectedChangedStaffCount === 0 ? (
                        <span>選択中の項目に変更対象はありません（すべて現在の値と同じです）</span>
                      ) : (
                        <span>
                          選択項目で <strong className="text-violet-900">{selectedChangedStaffCount}名</strong> の値が更新されます
                          {manualEditCount > 0 && (
                            <span className="ml-1.5 text-orange-700 font-bold">
                              （うち手動修正 {manualEditCount}件を含む）
                            </span>
                          )}
                          （特別休暇・備考は変更されません）
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setCarryOverPreview(null);
                          setCarryOverEdits({});
                        }}
                        className="px-3.5 py-1.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-100 text-gray-700 text-xs font-bold transition"
                      >
                        キャンセル
                      </button>
                      <button
                        type="button"
                        disabled={!selectedAny}
                        onClick={handleApplyCarryOverPreview}
                        className="px-4 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 disabled:opacity-45 text-white text-xs font-bold shadow-xs flex items-center gap-1.5 transition"
                      >
                        <Check size={14} />
                        <span>選択項目を反映（自動保存）</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* ▼付与プリセット選択フローティングポップオーバー（モーダル枠内に自動で収まるよう上下左右調整） */}
          {presetPickerStaffId && isEditable && (() => {
            const targetPresetStaff = staffList.find((s) => s.id === presetPickerStaffId);
            const targetPresetEntry = summary.byStaff[presetPickerStaffId]?.entry;
            if (!targetPresetStaff || !targetPresetEntry) return null;
            return (
              <>
                <div
                  className="fixed inset-0 z-[125]"
                  onClick={() => {
                    setPresetPickerStaffId(null);
                    setPresetAnchorRect(null);
                  }}
                />
                <div
                  ref={presetPopoverRef}
                  style={
                    presetPopoverPos
                      ? {
                          top: `${presetPopoverPos.top}px`,
                          left: `${presetPopoverPos.left}px`,
                          maxWidth: `${presetPopoverPos.maxWidth}px`,
                          maxHeight: `${presetPopoverPos.maxHeight}px`,
                        }
                      : { top: '-9999px', left: '-9999px' }
                  }
                  className="fixed z-[130] bg-indigo-50 border-2 border-indigo-300 rounded-xl shadow-2xl p-3 text-xs space-y-2 overflow-auto"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between gap-4">
                    <span className="font-bold text-indigo-950">
                      {targetPresetStaff.name}さんの今年度付与日数をプリセットから選択
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setPresetPickerStaffId(null);
                        setPresetAnchorRect(null);
                      }}
                      className="p-0.5 rounded text-gray-500 hover:text-gray-800 hover:bg-indigo-100"
                      title="閉じる"
                    >
                      <X size={15} />
                    </button>
                  </div>
                  {targetPresetEntry.scope === 'fulltime' ? (
                    <div className="flex flex-wrap gap-2">
                      {REGULAR_GRANT_PRESETS.map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => {
                            updateDraftEntry(targetPresetStaff.id, { granted: p.days });
                            setPresetPickerStaffId(null);
                            setPresetAnchorRect(null);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-white hover:bg-indigo-600 hover:text-white border border-indigo-300 font-bold text-indigo-900 transition shadow-2xs"
                        >
                          {p.label}：{p.days}日
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="border-collapse text-[11px] bg-white border border-indigo-200">
                        <thead>
                          <tr className="bg-indigo-100/80">
                            <th className="border border-indigo-200 px-2 py-1 text-left whitespace-nowrap">パート区分</th>
                            {PARTTIME_TENURE_LABELS.map((lbl) => (
                              <th key={lbl} className="border border-indigo-200 px-2 py-1 text-center whitespace-nowrap">
                                {lbl}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {PARTTIME_GRANT_PRESETS.map((row) => (
                            <tr key={row.id}>
                              <td className="border border-indigo-200 px-2 py-1 font-medium text-gray-700 whitespace-nowrap">
                                {row.label}
                              </td>
                              {row.days.map((d, idx) => (
                                <td key={idx} className="border border-indigo-200 p-0.5 text-center">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      updateDraftEntry(targetPresetStaff.id, { granted: d });
                                      setPresetPickerStaffId(null);
                                      setPresetAnchorRect(null);
                                    }}
                                    className="w-full py-1 px-2 rounded hover:bg-indigo-600 hover:text-white font-bold text-indigo-900 transition"
                                  >
                                    {d}
                                  </button>
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </>
            );
          })()}
        </div>
      </div>

      {/* A4 印刷専用シート（通常表示時は hidden、印刷時のみページごとにA4縦自動フィットで展開） */}
      <div id="leave-ledger-print-root" ref={printRootRef} className="hidden bg-white">
        {printPages.map((group, pageIdx) => {
          const fit = printPageFits[String(pageIdx)] || { width: 740, height: 1020, scale: 1 };
          return (
            <div key={pageIdx} className="leave-print-page">
              <div
                style={{
                  width: `${Math.ceil(fit.width * fit.scale) + 2}px`,
                  height: `${Math.ceil(fit.height * fit.scale) + 2}px`,
                  overflow: 'hidden',
                }}
              >
                <div
                  data-leave-print-inner={String(pageIdx)}
                  className={printMode === 'all' ? 'space-y-1.5 bg-white' : 'space-y-4 bg-white'}
                  style={{
                    width: '740px',
                    transform: `scale(${fit.scale})`,
                    transformOrigin: 'top left',
                  }}
                >
                  <div className="flex items-center justify-between text-[9px] text-gray-600 border-b border-gray-300 pb-0.5">
                    <span className="font-bold">
                      {fiscalYear}年度 年間休暇管理簿（{fiscalYear}年4月〜{fiscalYear + 1}年3月）
                    </span>
                    <span>
                      {pageIdx + 1} / {printPages.length} ページ
                    </span>
                  </div>
                  {group.map((stf) => (
                    <div key={stf.id}>{renderStaffLedgerCard(stf, printMode === 'all' ? 'triple' : 'single')}</div>
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
