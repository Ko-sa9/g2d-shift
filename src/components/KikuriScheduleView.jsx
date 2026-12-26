import React, { useMemo, useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import {
  Printer,
  Calendar as CalendarIcon,
  Plus,
  X,
  Check,
  Trash2,
  Sparkles,
  GripVertical,
  Bell,
  Keyboard,
} from 'lucide-react';
import { buildMondayFirstWeeks, getKikuriDayMembers } from '../utils/kikuriSchedule';
import { formatAdminShiftEditorTooltip } from '../utils/scheduleProtection';

const WEEKDAY_LABELS_MON_FIRST = ['月', '火', '水', '木', '金', '土', '日'];
const WORK_WEEKDAY_INDEXES = [0, 1, 2, 3, 4, 5]; // 月〜土の6列

/**
 * 印刷用木クリ勤務表シート（添付PDFレイアウト再現・月〜日の7列・A4縦1枚）
 */
export const KikuriPrintableSheet = ({
  year,
  month,
  weeks,
  membersByDay,
  kikuriEvents = {},
  isHolidayFn,
  isPrint = true,
  highlightStaffId = null,
  highlightBorderColor = '#0095ff',
}) => {
  const isSixWeeks = weeks.length >= 6;
  const printRowHeightClass = isSixWeeks ? 'h-[14px]' : 'h-[16.5px]';
  const printHeaderRowClass = isSixWeeks ? 'h-[16px]' : 'h-[18px]';
  const printEventRowClass = isSixWeeks ? 'h-[18px]' : 'h-[21px]';

  return (
    <div className="w-full bg-white text-black select-none">
      {/* タイトル行（添付PDFと同じ書式） */}
      <div className="flex items-baseline gap-3 mb-1.5 font-bold text-[12px] tracking-wide">
        <span>{year}年</span>
        <span>{month} 月</span>
        <span>臨床工学科勤務表</span>
      </div>

      {/* 週ブロック表（月〜日の7列） */}
      <table
        className={`w-full border-collapse table-fixed ${
          isPrint ? 'border-[1.8px] border-black text-[9.5px]' : 'border-2 border-gray-800 text-xs'
        }`}
      >
        <colgroup>
          <col className="w-[7.5%]" />
          {WEEKDAY_LABELS_MON_FIRST.map((_, idx) => (
            <React.Fragment key={idx}>
              <col className="w-[10.5%]" />
              <col className="w-[2.7%]" />
            </React.Fragment>
          ))}
        </colgroup>
        <tbody>
          {weeks.map((weekDays, wIdx) => {
            const maxMembersInWeek = Math.max(
              0,
              ...weekDays.map((d) => (d ? (membersByDay[d] || []).length : 0))
            );
            // 添付PDF準拠: 通常8名枠＋1行余白（計9行）。9名以上の日がある週のみ自動拡張
            const totalMemberRows = Math.max(9, maxMembersInWeek);
            const rowIndexes = Array.from({ length: totalMemberRows }, (_, i) => i);

            const isRedDay = (d, colIdx) => {
              if (colIdx === 6) return true; // 日曜
              if (!d) return false;
              return typeof isHolidayFn === 'function' ? Boolean(isHolidayFn(d)) : false;
            };

            return (
              <React.Fragment key={`week_${wIdx}`}>
                {/* 日付行 */}
                <tr className={wIdx > 0 ? 'border-t-[1.8px] border-black' : ''}>
                  <td className={`border border-gray-800 text-center font-medium ${printHeaderRowClass} text-[9px]`}>
                    {'日\u3000付'}
                  </td>
                  {weekDays.map((d, colIdx) => {
                    const red = isRedDay(d, colIdx);
                    return (
                      <td
                        key={`date_${wIdx}_${colIdx}`}
                        colSpan={2}
                        className={`border border-gray-800 text-center font-bold ${printHeaderRowClass} text-[10px] ${
                          red ? 'text-red-600' : 'text-gray-900'
                        }`}
                      >
                        {d ?? ''}
                      </td>
                    );
                  })}
                </tr>

                {/* 曜日行 */}
                <tr className="border-b-[1.5px] border-black">
                  <td className={`border border-gray-800 text-center font-medium ${printHeaderRowClass} text-[9px]`}>
                    {'曜\u3000日'}
                  </td>
                  {weekDays.map((d, colIdx) => {
                    const red = isRedDay(d, colIdx);
                    return (
                      <td
                        key={`dow_${wIdx}_${colIdx}`}
                        colSpan={2}
                        className={`border border-gray-800 text-center font-medium ${printHeaderRowClass} text-[9.5px] ${
                          red ? 'text-red-600' : 'text-gray-800'
                        }`}
                      >
                        {WEEKDAY_LABELS_MON_FIRST[colIdx]}
                      </td>
                    );
                  })}
                </tr>

                {/* メンバー行 */}
                {rowIndexes.map((rIdx) => (
                  <tr key={`row_${wIdx}_${rIdx}`}>
                    <td className={`border border-gray-800 ${printRowHeightClass}`} />
                    {weekDays.map((d, colIdx) => {
                      const member = d ? (membersByDay[d] || [])[rIdx] || null : null;
                      const isHighlightedMember = Boolean(
                        member &&
                          highlightStaffId &&
                          String(member.staff.id) === String(highlightStaffId)
                      );
                      const borderVal = `2px solid ${highlightBorderColor || '#0095ff'}`;
                      return (
                        <React.Fragment key={`m_${wIdx}_${rIdx}_${colIdx}`}>
                          <td
                            className={`border border-gray-800 px-1 truncate ${printRowHeightClass} text-[9.5px] leading-none`}
                            style={
                              isHighlightedMember
                                ? {
                                    borderTop: borderVal,
                                    borderBottom: borderVal,
                                    borderLeft: borderVal,
                                  }
                                : undefined
                            }
                          >
                            {member ? member.staff.name : ''}
                          </td>
                          <td
                            className={`border border-gray-800 text-center font-bold ${printRowHeightClass} text-[9.5px] leading-none px-0 text-gray-900`}
                            style={
                              isHighlightedMember
                                ? {
                                    borderTop: borderVal,
                                    borderBottom: borderVal,
                                    borderRight: borderVal,
                                  }
                                : undefined
                            }
                          >
                            {member ? member.taskLabel : ''}
                          </td>
                        </React.Fragment>
                      );
                    })}
                  </tr>
                ))}

                {/* 最下段: イベント行（赤字） */}
                <tr className="border-t border-black">
                  <td className={`border border-gray-800 ${printEventRowClass}`} />
                  {weekDays.map((d, colIdx) => {
                    const evList = d && Array.isArray(kikuriEvents?.[d]) ? kikuriEvents[d] : [];
                    return (
                      <td
                        key={`ev_${wIdx}_${colIdx}`}
                        colSpan={2}
                        className={`border border-gray-800 px-1 text-red-600 font-bold align-middle ${printEventRowClass} text-[9px] leading-tight`}
                      >
                        {evList.length > 0 ? <div className="truncate">{evList.join(' / ')}</div> : null}
                      </td>
                    );
                  })}
                </tr>
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

export default function KikuriScheduleView({
  year,
  month,
  staffList = [],
  shiftData = {},
  taskData = {},
  bellData = {},
  userInputs = {},
  shiftDefs = {},
  categoryDefs = {},
  kikuriEvents = {},
  eventPresets = ['院長ミーティング', 'CTR測定'],
  dailyStats = {},
  dailyFacilitySkillSummary = {},
  dailyFacilityTaskSummary = {},
  autoShiftHighlightMap = {},
  getTargetCountFn,
  isHolidayFn,
  getClosedRuleFn,
  isKikuriCategoryFn,
  canEdit = false,
  activePopup = null,
  onCellClick,
  onCloseActivePopup,
  onBatchUpdateEvents,
  onSaveEventPresets,
  onPrint,
}) {
  // フローティング・イベント選択ポップアップ（シフト選択と同じくセルの横に表示・画面端回避・ドラッグ移動可）
  const [eventPopup, setEventPopup] = useState(null); // { day, colIdx, cellRect }
  const eventPopupRef = useRef(null);
  const eventManualPosRef = useRef(null);
  const eventJustDraggedRef = useRef(false);
  const eventDragCleanupRef = useRef(null);

  const [customEventInput, setCustomEventInput] = useState('');
  const [newPresetInput, setNewPresetInput] = useState('');
  const [skipHolidaysOnBatch, setSkipHolidaysOnBatch] = useState(true);

  // 下部「イベント設定パネル」用ステート
  const [panelSelectedEvent, setPanelSelectedEvent] = useState(() => eventPresets[0] || '');
  const [panelCustomEvent, setPanelCustomEvent] = useState('');
  const [panelWeekdays, setPanelWeekdays] = useState([0]); // 0=月..5=土
  const [panelSkipHolidays, setPanelSkipHolidays] = useState(true);
  const [panelNewPreset, setPanelNewPreset] = useState('');

  // プリセット変更時に選択中候補が消えていたら先頭へ同期
  useEffect(() => {
    if (panelSelectedEvent && !eventPresets.includes(panelSelectedEvent)) {
      setPanelSelectedEvent(eventPresets[0] || '');
    } else if (!panelSelectedEvent && eventPresets.length > 0) {
      setPanelSelectedEvent(eventPresets[0]);
    }
  }, [eventPresets, panelSelectedEvent]);

  // 月切替時はイベントポップアップを閉じる
  useEffect(() => {
    setEventPopup(null);
    eventManualPosRef.current = null;
  }, [year, month]);

  // シフト/タスク選択ポップアップが開いたらイベントポップアップは閉じる
  useEffect(() => {
    if (activePopup) {
      setEventPopup(null);
    }
  }, [activePopup]);

  const weeks = useMemo(() => buildMondayFirstWeeks(year, month), [year, month]);

  // 木クリ施設カテゴリとそのシフトコード一覧
  const kikuriCategory = useMemo(() => {
    return Object.values(categoryDefs || {}).find((cat) =>
      typeof isKikuriCategoryFn === 'function'
        ? isKikuriCategoryFn(cat)
        : Boolean(cat && (cat.id === 'kikuri' || String(cat.label || '').includes('木クリ')))
    ) || null;
  }, [categoryDefs, isKikuriCategoryFn]);

  const kikuriShiftCodes = useMemo(() => {
    if (!kikuriCategory) return [];
    return Object.values(shiftDefs || {})
      .filter(
        (s) =>
          s &&
          s.category === kikuriCategory.id &&
          (s.type || 'shift') === 'shift'
      )
      .sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999))
      .map((s) => s.code);
  }, [shiftDefs, kikuriCategory]);

  const membersByDay = useMemo(() => {
    const map = {};
    const daysInMonth = new Date(year, month, 0).getDate();
    for (let d = 1; d <= daysInMonth; d++) {
      map[d] = getKikuriDayMembers({
        day: d,
        staffList,
        shiftData,
        taskData,
        shiftDefs,
        categoryDefs,
        isKikuriCategoryFn,
      });
    }
    return map;
  }, [year, month, staffList, shiftData, taskData, shiftDefs, categoryDefs, isKikuriCategoryFn]);

  // イベントポップアップの自動位置配置（セル右側に表示、右端に当たれば左へ移動、上下端でクランプ）
  useLayoutEffect(() => {
    if (!eventPopup || !eventPopupRef.current) return;
    const el = eventPopupRef.current;

    const positionPopover = () => {
      if (!eventPopupRef.current) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (vw < 768) {
        el.style.top = '';
        el.style.left = '';
        el.style.right = '';
        el.style.bottom = '';
        return;
      }
      const margin = 12;
      const gap = 8;
      const pRect = el.getBoundingClientRect();
      const pWidth = pRect.width || 336;
      const pHeight = pRect.height || 340;

      if (eventManualPosRef.current) {
        const clampedLeft = Math.max(margin, Math.min(eventManualPosRef.current.left, vw - pWidth - margin));
        const clampedTop = Math.max(margin, Math.min(eventManualPosRef.current.top, vh - pHeight - margin));
        eventManualPosRef.current = { left: clampedLeft, top: clampedTop };
        el.style.top = `${clampedTop}px`;
        el.style.left = `${clampedLeft}px`;
        el.style.right = 'auto';
        el.style.bottom = 'auto';
        return;
      }

      const cellRect = eventPopup.cellRect;
      if (!cellRect) return;

      let left = cellRect.right + gap;
      if (left + pWidth > vw - margin) {
        const leftSide = cellRect.left - pWidth - gap;
        if (leftSide >= margin) {
          left = leftSide;
        } else {
          left = Math.max(margin, vw - pWidth - margin);
        }
      }
      let top = cellRect.top;
      if (top + pHeight > vh - margin) {
        top = vh - pHeight - margin;
      }
      if (top < margin) top = margin;

      el.style.top = `${top}px`;
      el.style.left = `${left}px`;
      el.style.right = 'auto';
      el.style.bottom = 'auto';
    };

    positionPopover();
    window.addEventListener('resize', positionPopover);
    return () => window.removeEventListener('resize', positionPopover);
  }, [eventPopup, kikuriEvents, eventPresets]);

  // イベントポップアップのドラッグ移動
  const handleEventPopupDragStart = useCallback((e) => {
    if (window.innerWidth < 768) return;
    if (e.button !== undefined && e.button !== 0) return;
    const el = eventPopupRef.current;
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();

    const startRect = el.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const origLeft = startRect.left;
    const origTop = startRect.top;
    const pWidth = startRect.width;
    const pHeight = startRect.height;
    const margin = 8;
    let moved = false;

    const handleEl = e.currentTarget;
    if (handleEl.setPointerCapture && e.pointerId !== undefined) {
      try {
        handleEl.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }

    const onPointerMove = (moveEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      if (!moved && Math.hypot(dx, dy) > 3) moved = true;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const nextLeft = Math.max(margin, Math.min(origLeft + dx, vw - pWidth - margin));
      const nextTop = Math.max(margin, Math.min(origTop + dy, vh - pHeight - margin));
      eventManualPosRef.current = { left: nextLeft, top: nextTop };
      el.style.left = `${nextLeft}px`;
      el.style.top = `${nextTop}px`;
      el.style.right = 'auto';
      el.style.bottom = 'auto';
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      handleEl.removeEventListener('lostpointercapture', cleanup);
      eventDragCleanupRef.current = null;
      if (moved) {
        eventJustDraggedRef.current = true;
        setTimeout(() => {
          eventJustDraggedRef.current = false;
        }, 0);
      }
    };

    if (eventDragCleanupRef.current) eventDragCleanupRef.current();
    eventDragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
    handleEl.addEventListener('lostpointercapture', cleanup);
  }, []);

  useEffect(() => {
    return () => {
      if (eventDragCleanupRef.current) eventDragCleanupRef.current();
    };
  }, []);

  // Escキーでイベントポップアップを閉じる
  useEffect(() => {
    if (!eventPopup) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setEventPopup(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [eventPopup]);

  const activeDayEvents = eventPopup
    ? Array.isArray(kikuriEvents?.[eventPopup.day])
      ? kikuriEvents[eventPopup.day]
      : []
    : [];

  const handleToggleDayEvent = (day, eventName) => {
    const cur = Array.isArray(kikuriEvents?.[day]) ? kikuriEvents[day] : [];
    const next = cur.includes(eventName)
      ? cur.filter((x) => x !== eventName)
      : [...cur, eventName];
    onBatchUpdateEvents?.({ [day]: next });
  };

  const handleAddCustomEventToDay = () => {
    if (!eventPopup) return;
    const text = customEventInput.trim().slice(0, 30);
    if (!text) return;
    const cur = Array.isArray(kikuriEvents?.[eventPopup.day]) ? kikuriEvents[eventPopup.day] : [];
    if (!cur.includes(text)) {
      onBatchUpdateEvents?.({ [eventPopup.day]: [...cur, text] });
    }
    setCustomEventInput('');
  };

  const handleAddPreset = (rawText, clearFn) => {
    const text = String(rawText || '').trim().slice(0, 30);
    if (!text) return;
    if (!eventPresets.includes(text)) {
      onSaveEventPresets?.([...eventPresets, text]);
    }
    clearFn?.('');
  };

  const handleDeletePreset = (targetPreset) => {
    onSaveEventPresets?.(eventPresets.filter((p) => p !== targetPreset));
  };

  const applyEventToWeekdays = (eventName, weekdayIndexes, mode = 'add', skipHol = true) => {
    const trimmed = String(eventName || '').trim().slice(0, 30);
    if (!trimmed || !Array.isArray(weekdayIndexes) || weekdayIndexes.length === 0) return;
    const patchMap = {};
    weeks.forEach((weekDays) => {
      weekdayIndexes.forEach((colIdx) => {
        const d = weekDays[colIdx];
        if (!d) return;
        if (mode === 'add' && skipHol && colIdx !== 6 && isHolidayFn?.(d)) {
          return;
        }
        const cur = Array.isArray(kikuriEvents?.[d]) ? kikuriEvents[d] : [];
        if (mode === 'add') {
          if (!cur.includes(trimmed)) {
            patchMap[d] = [...cur, trimmed];
          }
        } else if (cur.includes(trimmed)) {
          patchMap[d] = cur.filter((x) => x !== trimmed);
        }
      });
    });
    if (Object.keys(patchMap).length > 0) {
      onBatchUpdateEvents?.(patchMap);
    }
  };

  // 今月の設定済みイベント一覧（日付順）
  const scheduledEventEntries = useMemo(() => {
    const list = [];
    const daysInMonth = new Date(year, month, 0).getDate();
    for (let d = 1; d <= daysInMonth; d++) {
      const evs = Array.isArray(kikuriEvents?.[d]) ? kikuriEvents[d] : [];
      if (evs.length > 0) {
        const dowSun = new Date(year, month - 1, d).getDay();
        const dowLabel = ['日', '月', '火', '水', '木', '金', '土'][dowSun];
        list.push({ day: d, dowLabel, events: evs });
      }
    }
    return list;
  }, [year, month, kikuriEvents]);

  const effectivePanelEventName = (panelCustomEvent || '').trim() || panelSelectedEvent;

  return (
    <div
      className="flex-1 overflow-auto bg-gray-100 p-2 sm:p-3"
      onClick={() => {
        if (eventJustDraggedRef.current) {
          eventJustDraggedRef.current = false;
          return;
        }
        setEventPopup(null);
      }}
    >
      <div className="max-w-[1560px] mx-auto space-y-3 pb-10">
        {/* 上部操作バー */}
        <div className="bg-white rounded-xl border border-amber-200 px-3 py-2 shadow-2xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 font-bold text-xs">
              <CalendarIcon size={14} />
              <span>木クリ 勤務表（{year}年{month}月）</span>
            </span>
            <span className="text-[11px] text-gray-500 flex items-center gap-1 flex-wrap">
              <span>シフト・タスク枠クリックで編集</span>
              <span className="hidden md:inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-medium">
                <Keyboard size={11} />
                <span>矢印移動・英数字+Enter・Tab(シフト⇄タスク)・Delクリア対応</span>
              </span>
            </span>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onPrint?.();
            }}
            title="木クリ勤務表を印刷・高画質画像保存（A4 / B4 / A3）"
            aria-label="木クリ勤務表を印刷・高画質画像保存"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-amber-600 hover:bg-amber-700 text-white shadow-xs transition shrink-0"
          >
            <Printer size={15} />
          </button>
        </div>

        {/* 1ヶ月分の週ブロック（各週 月〜土の6列ミニカード） */}
        <div className="overflow-x-auto pb-1">
          <div className="min-w-[1060px] space-y-3">
            {weeks.map((weekDays, wIdx) => {
              // 月〜土（0..5）の6日すべてが当月外の週は描画しない
              const hasAnyWorkDay = WORK_WEEKDAY_INDEXES.some((colIdx) => Boolean(weekDays[colIdx]));
              if (!hasAnyWorkDay) return null;

              const validWorkDays = WORK_WEEKDAY_INDEXES.map((idx) => weekDays[idx]).filter(Boolean);
              const weekRangeLabel =
                validWorkDays.length > 0
                  ? `${month}/${validWorkDays[0]}〜${month}/${validWorkDays[validWorkDays.length - 1]}`
                  : '';

              return (
                <section key={`kweek_${wIdx}`} className="space-y-1.5">
                  <div className="flex items-center gap-2 px-1">
                    <span className="px-2 py-0.5 rounded-full bg-amber-100/90 border border-amber-300 text-amber-900 font-extrabold text-[11px]">
                      第{wIdx + 1}週
                    </span>
                    <span className="text-[11px] font-bold text-gray-500">{weekRangeLabel}</span>
                  </div>

                  <div className="grid grid-cols-6 gap-2 items-stretch">
                    {WORK_WEEKDAY_INDEXES.map((colIdx) => {
                      const d = weekDays[colIdx];
                      const dowLabel = WEEKDAY_LABELS_MON_FIRST[colIdx];
                      if (!d) {
                        return (
                          <div
                            key={`empty_${wIdx}_${colIdx}`}
                            className="rounded-xl border border-dashed border-gray-200 bg-gray-50/50 min-h-[160px] flex items-center justify-center text-[11px] text-gray-300"
                          >
                            {dowLabel}
                          </div>
                        );
                      }

                      const isHol = Boolean(isHolidayFn?.(d));
                      const closedRule = getClosedRuleFn?.(d) || null;
                      const isSat = colIdx === 5;
                      const members = membersByDay[d] || [];
                      const kikuriCatId = kikuriCategory?.id;
                      const totalActual = members.length;
                      const totalTarget = kikuriShiftCodes.reduce(
                        (sum, code) => sum + (Number(getTargetCountFn?.(code, d)) || 0),
                        0
                      );
                      const isHeadcountShort = totalTarget > 0 && totalActual < totalTarget;
                      const skillCounts =
                        (kikuriCatId && dailyFacilitySkillSummary?.[d]?.skillCountsByCat?.[kikuriCatId]) || {};
                      const skillShortages =
                        (kikuriCatId && dailyFacilitySkillSummary?.[d]?.shortagesByCat?.[kikuriCatId]) || [];
                      const roleItems =
                        (kikuriCatId && dailyFacilityTaskSummary?.[d]?.itemsByCat?.[kikuriCatId]) || [];
                      const dayEvents = Array.isArray(kikuriEvents?.[d]) ? kikuriEvents[d] : [];
                      const isEventPopupActive = eventPopup?.day === d;

                      return (
                        <div
                          key={`day_${d}`}
                          className={`rounded-xl border overflow-hidden flex flex-col bg-white shadow-2xs ${
                            isHeadcountShort
                              ? 'border-red-300 ring-1 ring-red-200'
                              : skillShortages.length > 0
                                ? 'border-amber-300 ring-1 ring-amber-200'
                                : 'border-gray-200'
                          }`}
                        >
                          {/* カードヘッダー（木クリ色・日付・人数・シフト内訳・リ/ベ ※スコアなし） */}
                          <div
                            className={`px-2 py-1.5 border-b space-y-1 ${
                              isHol
                                ? 'bg-red-50/90 border-red-200 text-red-900'
                                : kikuriCategory?.color || 'bg-yellow-50 text-yellow-900'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <div className="flex items-center gap-1 min-w-0">
                                <span
                                  className={`font-extrabold text-xs whitespace-nowrap ${
                                    isHol ? 'text-red-600' : isSat ? 'text-blue-700' : 'text-gray-900'
                                  }`}
                                  title={closedRule ? closedRule.label || '外来休診日' : undefined}
                                >
                                  {month}/{d}({dowLabel})
                                </span>
                                {isHol && (
                                  <span className="px-1 py-[1px] rounded bg-red-100 text-red-700 border border-red-200 text-[9px] font-bold leading-none truncate">
                                    {closedRule?.label || '祝'}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <span
                                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold leading-none ${
                                    isHeadcountShort
                                      ? 'bg-red-600 text-white'
                                      : 'bg-white/90 text-gray-800 border border-black/10'
                                  }`}
                                >
                                  {totalTarget > 0 ? `${totalActual}/${totalTarget}名` : `${totalActual}名`}
                                </span>
                              </div>
                            </div>

                            {/* シフト内訳 + リ/ベ（スコアなし） */}
                            <div className="flex items-center justify-between gap-1 flex-wrap text-[9.5px] font-bold">
                              <div className="flex items-center gap-1 flex-wrap">
                                {kikuriShiftCodes.map((code) => {
                                  const sDef = shiftDefs?.[code];
                                  if (!sDef) return null;
                                  const cnt = dailyStats?.[d]?.[code] || 0;
                                  const tgt = Number(getTargetCountFn?.(code, d)) || 0;
                                  if (cnt === 0 && tgt === 0) return null;
                                  const isShort = tgt > 0 && cnt < tgt;
                                  return (
                                    <span
                                      key={code}
                                      className={`px-1 py-[1px] rounded border leading-tight ${
                                        isShort
                                          ? 'bg-red-100 text-red-700 border-red-300'
                                          : 'bg-white/90 text-gray-700 border-black/10'
                                      }`}
                                    >
                                      <span className={sDef.text}>{sDef.label}</span>:{cnt}/{tgt}
                                    </span>
                                  );
                                })}
                              </div>
                              <span
                                className="px-1 py-[1px] rounded bg-white/85 text-blue-700 border border-blue-200/70 leading-tight shrink-0"
                                title={`リーダー: ${skillCounts.isLeader || 0}名 / ベテラン: ${skillCounts.isVeteran || 0}名`}
                              >
                                リ:{skillCounts.isLeader || 0} ベ:{skillCounts.isVeteran || 0}
                              </span>
                            </div>
                          </div>

                          {/* 役割（タスク）チェック帯 */}
                          {(roleItems.length > 0 || skillShortages.length > 0) && (
                            <div className="px-1.5 py-1 bg-gray-50 border-b border-gray-100 flex flex-wrap items-center gap-1">
                              {roleItems.map((rt) => {
                                const isOver = Boolean(rt.isOver);
                                const isExactMet = rt.isMet && !isOver;
                                return (
                                  <span
                                    key={rt.code}
                                    title={`役割「${rt.label}」: ${rt.actual}/${rt.target}名（${
                                      isOver
                                        ? `${rt.actual - rt.target}名超過`
                                        : rt.isMet
                                          ? '必要数充足'
                                          : `あと${rt.target - rt.actual}名必要`
                                    }）`}
                                    className={`inline-flex items-center gap-0.5 px-1 py-[1px] rounded text-[9.5px] font-bold border leading-tight ${
                                      isOver
                                        ? 'bg-amber-100 text-amber-800 border-amber-300'
                                        : isExactMet
                                          ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                          : 'bg-red-100 text-red-700 border-red-300'
                                    }`}
                                  >
                                    <span>
                                      {rt.label}
                                      {isExactMet
                                        ? (rt.target > 1 ? `${rt.actual}/${rt.target}` : '')
                                        : `:${rt.actual}/${rt.target}`}
                                    </span>
                                    {isExactMet && <Check size={9} className="text-emerald-600 shrink-0" />}
                                  </span>
                                );
                              })}
                              {skillShortages.map((sh) => (
                                <span
                                  key={sh.skillKey}
                                  className="px-1 py-[1px] rounded text-[9px] font-bold bg-amber-100 text-amber-900 border border-amber-300 leading-tight"
                                >
                                  {sh.label}不足
                                </span>
                              ))}
                            </div>
                          )}

                          {/* メンバー一覧（3クール・休暇バッジなし、シフト順 I等→K→O） */}
                          <div className="p-1.5 space-y-1 flex-1">
                            {members.length === 0 ? (
                              <div className="text-[10px] text-gray-400 text-center py-4">出勤者なし</div>
                            ) : (
                              members.map((m) => {
                                const staff = m.staff;
                                const autoHighlight = autoShiftHighlightMap?.[`${staff.id}_${d}`] || null;
                                const hasBell = Boolean(bellData?.[staff.id]?.[d]);
                                const isShiftActive =
                                  activePopup?.day === d &&
                                  activePopup?.staffId === staff.id &&
                                  activePopup?.type === 'shift';
                                const isTaskActive =
                                  activePopup?.day === d &&
                                  activePopup?.staffId === staff.id &&
                                  activePopup?.type === 'task';

                                return (
                                  <div
                                    key={staff.id}
                                    className={`flex items-center justify-between gap-1 px-1.5 py-0.5 rounded-md border transition min-w-0 ${
                                      m.sortRank >= 1
                                        ? 'border-slate-200 bg-slate-50/70 hover:border-amber-300'
                                        : 'border-gray-200 bg-white hover:border-amber-300'
                                    }`}
                                  >
                                    <span
                                      className="text-[11px] font-bold text-gray-900 truncate min-w-0 flex-1"
                                      title={`${staff.name}（${staff.jobTitle || ''}）`}
                                    >
                                      {staff.name}
                                    </span>

                                    <div className="flex items-center gap-0.5 shrink-0">
                                      {/* シフト枠ボタン（クリックで既存シフトポップアップ） */}
                                      <button
                                        type="button"
                                        data-kbd-cell={canEdit ? 'kikuri' : undefined}
                                        data-staff-id={canEdit ? staff.id : undefined}
                                        data-day={canEdit ? d : undefined}
                                        data-cell-type={canEdit ? 'shift' : undefined}
                                        disabled={!canEdit}
                                        onClick={(e) => {
                                          if (!canEdit) return;
                                          e.stopPropagation();
                                          setEventPopup(null);
                                          onCellClick?.(e, staff.id, d, 'shift');
                                        }}
                                        title={[
                                          `シフト: ${m.shiftDef?.label || m.shiftCode}`,
                                          formatAdminShiftEditorTooltip(userInputs?.[staff.id]?.[d], Boolean(m.shiftCode)),
                                          canEdit ? 'クリックして変更' : '',
                                        ]
                                          .filter(Boolean)
                                          .join('\n')}
                                        className={`min-w-[26px] h-[22px] px-1 rounded border text-[10.5px] font-extrabold flex items-center justify-center transition ${
                                          isShiftActive
                                            ? 'ring-2 ring-blue-500 bg-blue-50 border-blue-400'
                                            : autoHighlight?.bgClass
                                              ? `${autoHighlight.bgClass} border-black/15`
                                              : 'bg-slate-50 border-gray-300'
                                        } ${canEdit ? 'hover:border-blue-400 cursor-pointer' : 'cursor-default'}`}
                                      >
                                        <span className={m.shiftDef?.text || 'text-gray-800'}>
                                          {m.shiftDef?.label || m.shiftCode}
                                        </span>
                                      </button>

                                      {/* タスク枠ボタン（クリックで既存タスクポップアップ・キーボード入力対応） */}
                                      <button
                                        type="button"
                                        data-kbd-cell={canEdit ? 'kikuri' : undefined}
                                        data-staff-id={canEdit ? staff.id : undefined}
                                        data-day={canEdit ? d : undefined}
                                        data-cell-type={canEdit ? 'task' : undefined}
                                        disabled={!canEdit}
                                        onClick={(e) => {
                                          if (!canEdit) return;
                                          e.stopPropagation();
                                          setEventPopup(null);
                                          onCellClick?.(e, staff.id, d, 'task');
                                        }}
                                        title={`タスク: ${m.taskLabel || '未設定'}${hasBell ? ' / 緊急待機番' : ''}（クリック・キーボード入力で変更）`}
                                        className={`min-w-[26px] h-[22px] px-1 rounded border text-[10.5px] font-extrabold flex items-center justify-center transition ${
                                          isTaskActive
                                            ? 'ring-2 ring-blue-500 bg-blue-50 border-blue-400'
                                            : hasBell
                                              ? 'bg-orange-200 border-orange-300 text-orange-950'
                                              : m.taskDef
                                                ? 'bg-white border-gray-300'
                                                : 'bg-gray-50 border-dashed border-gray-300 text-gray-300'
                                        } ${canEdit ? 'hover:border-blue-400 cursor-pointer' : 'cursor-default'}`}
                                      >
                                        {m.taskDef ? (
                                          <span className={m.taskDef.text || 'text-gray-800'}>{m.taskDef.label}</span>
                                        ) : hasBell ? (
                                          <Bell size={11} className="text-orange-700" />
                                        ) : (
                                          <span className="text-[9px] font-normal">-</span>
                                        )}
                                      </button>
                                    </div>
                                  </div>
                                );
                              })
                            )}
                          </div>

                          {/* カード最下段: イベント欄（赤字・クリックで横にフローティングポップアップ） */}
                          <button
                            type="button"
                            disabled={!canEdit}
                            onClick={(e) => {
                              if (!canEdit) return;
                              e.stopPropagation();
                              onCloseActivePopup?.();
                              const rect = e.currentTarget.getBoundingClientRect();
                              eventManualPosRef.current = null;
                              setCustomEventInput('');
                              setEventPopup({
                                day: d,
                                colIdx,
                                cellRect: {
                                  top: rect.top,
                                  bottom: rect.bottom,
                                  left: rect.left,
                                  right: rect.right,
                                  width: rect.width,
                                  height: rect.height,
                                },
                              });
                            }}
                            title={
                              canEdit
                                ? `${month}/${d}(${dowLabel}) のイベントを設定・変更`
                                : dayEvents.join(' / ') || undefined
                            }
                            className={`w-full text-left border-t px-2 py-1.5 min-h-[28px] transition flex items-center gap-1 ${
                              isEventPopupActive
                                ? 'bg-red-100/80 border-red-300 ring-2 ring-inset ring-red-400'
                                : dayEvents.length > 0
                                  ? 'bg-red-50/50 border-red-200/80 hover:bg-red-100/60'
                                  : 'bg-gray-50/50 border-gray-200 hover:bg-red-50/40'
                            } ${canEdit ? 'cursor-pointer' : 'cursor-default'}`}
                          >
                            {dayEvents.length > 0 ? (
                              <span className="text-[11px] font-extrabold text-red-600 truncate">
                                {dayEvents.join(' / ')}
                              </span>
                            ) : canEdit ? (
                              <span className="text-[10px] font-bold text-gray-400">＋ イベント</span>
                            ) : null}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        </div>

        {/* 下部常設：イベント設定パネル */}
        {canEdit && (
          <section
            className="bg-white rounded-xl border border-red-200 shadow-xs overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-2.5 bg-red-50/80 border-b border-red-200 flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <Sparkles size={16} className="text-red-600 shrink-0" />
                <h3 className="text-sm font-extrabold text-red-900">
                  木クリ イベント設定（{year}年{month}月）
                </h3>
              </div>
              <span className="text-[11px] text-red-700/80">
                定番イベントの登録・曜日一括設定ができます（各日カードの最下段クリックでも個別編集できます）
              </span>
            </div>

            <div className="p-4 grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* 左：定番イベント候補の管理 */}
              <div className="rounded-lg border border-gray-200 bg-gray-50/60 p-3 space-y-2.5">
                <div className="text-xs font-extrabold text-gray-700">1. 定番イベント候補の管理</div>
                <div className="flex flex-wrap gap-1.5 min-h-[30px]">
                  {eventPresets.length === 0 ? (
                    <span className="text-xs text-gray-400">定番候補がありません</span>
                  ) : (
                    eventPresets.map((preset) => (
                      <span
                        key={preset}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-red-200 text-xs font-bold text-red-700 shadow-2xs"
                      >
                        <span>{preset}</span>
                        <button
                          type="button"
                          onClick={() => handleDeletePreset(preset)}
                          className="text-gray-400 hover:text-red-600 p-0.5 rounded-full transition"
                          title={`「${preset}」を候補から削除`}
                        >
                          <X size={12} />
                        </button>
                      </span>
                    ))
                  )}
                </div>
                <div className="flex gap-1.5 pt-1">
                  <input
                    type="text"
                    maxLength={30}
                    value={panelNewPreset}
                    onChange={(e) => setPanelNewPreset(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleAddPreset(panelNewPreset, setPanelNewPreset)}
                    placeholder="新しい定番イベント名（例: 全体会議、採血日）"
                    className="flex-1 bg-white border border-gray-300 rounded-lg px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddPreset(panelNewPreset, setPanelNewPreset)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-900 text-white text-xs font-bold transition shrink-0"
                  >
                    <Plus size={13} />
                    <span>候補追加</span>
                  </button>
                </div>
              </div>

              {/* 右：曜日まとめて一括設定 */}
              <div className="rounded-lg border border-gray-200 bg-gray-50/60 p-3 space-y-2.5">
                <div className="text-xs font-extrabold text-gray-700">2. 曜日を指定して今月へ一括設定／解除</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    value={panelSelectedEvent}
                    onChange={(e) => {
                      setPanelSelectedEvent(e.target.value);
                      setPanelCustomEvent('');
                    }}
                    className="bg-white border border-gray-300 rounded-lg px-2.5 py-1.5 text-xs font-bold text-gray-700"
                  >
                    {eventPresets.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                    {eventPresets.length === 0 && <option value="">（候補なし）</option>}
                  </select>
                  <input
                    type="text"
                    maxLength={30}
                    value={panelCustomEvent}
                    onChange={(e) => setPanelCustomEvent(e.target.value)}
                    placeholder="または自由入力（優先）"
                    className="bg-white border border-gray-300 rounded-lg px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1">
                    {WORK_WEEKDAY_INDEXES.map((colIdx) => {
                      const active = panelWeekdays.includes(colIdx);
                      return (
                        <button
                          key={colIdx}
                          type="button"
                          onClick={() =>
                            setPanelWeekdays((prev) =>
                              prev.includes(colIdx) ? prev.filter((x) => x !== colIdx) : [...prev, colIdx].sort()
                            )
                          }
                          className={`w-7 h-7 rounded-md text-xs font-bold border transition ${
                            active
                              ? 'bg-red-600 text-white border-red-600 shadow-2xs'
                              : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-100'
                          }`}
                        >
                          {WEEKDAY_LABELS_MON_FIRST[colIdx]}
                        </button>
                      );
                    })}
                  </div>
                  <label className="inline-flex items-center gap-1 text-[11px] text-gray-600 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={panelSkipHolidays}
                      onChange={(e) => setPanelSkipHolidays(e.target.checked)}
                      className="rounded accent-red-600"
                    />
                    <span>祝日・休診日を除く</span>
                  </label>
                </div>
                <div className="flex items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    disabled={!effectivePanelEventName || panelWeekdays.length === 0}
                    onClick={() =>
                      applyEventToWeekdays(effectivePanelEventName, panelWeekdays, 'add', panelSkipHolidays)
                    }
                    className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-40 text-white text-xs font-bold transition"
                  >
                    選択曜日へ一括設定
                  </button>
                  <button
                    type="button"
                    disabled={!effectivePanelEventName || panelWeekdays.length === 0}
                    onClick={() =>
                      applyEventToWeekdays(effectivePanelEventName, panelWeekdays, 'remove', false)
                    }
                    className="px-3 py-1.5 rounded-lg bg-white hover:bg-gray-100 disabled:opacity-40 text-gray-700 border border-gray-300 text-xs font-bold transition"
                  >
                    選択曜日から一括解除
                  </button>
                </div>
              </div>

              {/* 下段全幅：今月の設定済みイベント一覧 */}
              <div className="lg:col-span-2 rounded-lg border border-gray-200 bg-white p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-gray-700">
                    今月の設定済みイベント一覧（{scheduledEventEntries.length}日）
                  </span>
                  {scheduledEventEntries.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!window.confirm(`${year}年${month}月のイベントをすべてクリアしますか？`)) return;
                        const clearMap = {};
                        scheduledEventEntries.forEach((entry) => {
                          clearMap[entry.day] = [];
                        });
                        onBatchUpdateEvents?.(clearMap);
                      }}
                      className="text-[11px] font-bold text-red-600 hover:underline"
                    >
                      今月のイベントをすべてクリア
                    </button>
                  )}
                </div>
                {scheduledEventEntries.length === 0 ? (
                  <p className="text-xs text-gray-400 py-1">まだイベントは設定されていません。</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {scheduledEventEntries.map((entry) =>
                      entry.events.map((ev) => (
                        <span
                          key={`${entry.day}_${ev}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-50 border border-red-200 text-[11px] font-bold text-red-700"
                        >
                          <span className="text-gray-600">
                            {month}/{entry.day}({entry.dowLabel})
                          </span>
                          <span>{ev}</span>
                          <button
                            type="button"
                            onClick={() => handleToggleDayEvent(entry.day, ev)}
                            className="text-red-400 hover:text-red-700"
                            title="この日のイベントを削除"
                          >
                            <X size={11} />
                          </button>
                        </span>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}
      </div>

      {/* フローティング・イベント選択ポップアップ（シフト選択と同じ仕様：横に表示・画面端回避・ドラッグ移動可） */}
      {eventPopup && (
        <div
          ref={eventPopupRef}
          onClick={(e) => e.stopPropagation()}
          className="z-[85] bg-white border p-3 fixed bottom-0 left-0 right-0 w-full max-h-[80vh] flex flex-col rounded-t-xl shadow-[0_-4px_10px_rgba(0,0,0,0.12)] md:w-[340px] md:max-h-[calc(100vh-24px)] md:rounded-xl md:bottom-auto md:left-auto md:right-auto md:shadow-2xl md:border-red-200"
        >
          <div
            onPointerDown={handleEventPopupDragStart}
            onDragStart={(e) => e.preventDefault()}
            className="flex justify-between items-center mb-2 pb-2 border-b border-red-100 shrink-0 md:cursor-grab md:active:cursor-grabbing md:touch-none select-none"
            title="ドラッグして移動"
          >
            <div className="flex items-center gap-1 text-xs font-extrabold text-red-900 truncate pr-2 min-w-0">
              <GripVertical size={14} className="hidden md:inline-block text-red-400 shrink-0" />
              <Sparkles size={13} className="text-red-600 shrink-0" />
              <span className="truncate">
                {month}月{eventPopup.day}日（{WEEKDAY_LABELS_MON_FIRST[eventPopup.colIdx]}）イベント
              </span>
            </div>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setEventPopup(null)}
              className="p-1 bg-gray-100 text-gray-600 rounded-md hover:bg-gray-200 transition shrink-0 cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>

          <div className="space-y-3 overflow-y-auto flex-1 min-h-0 pr-0.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-gray-600">クリックでON/OFF（複数可）</span>
              <label className="inline-flex items-center gap-1 text-[10px] text-gray-500 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={skipHolidaysOnBatch}
                  onChange={(e) => setSkipHolidaysOnBatch(e.target.checked)}
                  className="rounded accent-red-600"
                />
                <span>一括時は祝除く</span>
              </label>
            </div>

            <div className="space-y-1.5">
              {eventPresets.map((preset) => {
                const checked = activeDayEvents.includes(preset);
                const dowLabel = WEEKDAY_LABELS_MON_FIRST[eventPopup.colIdx];
                return (
                  <div
                    key={preset}
                    className={`flex items-center justify-between gap-1.5 p-1.5 rounded-lg border transition ${
                      checked ? 'bg-red-50 border-red-300' : 'bg-gray-50/70 border-gray-200'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleDayEvent(eventPopup.day, preset)}
                      className="flex items-center gap-1.5 flex-1 min-w-0 text-left"
                    >
                      <span
                        className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                          checked ? 'bg-red-600 border-red-600 text-white' : 'bg-white border-gray-300'
                        }`}
                      >
                        {checked && <Check size={11} strokeWidth={3} />}
                      </span>
                      <span className={`text-xs font-bold truncate ${checked ? 'text-red-700' : 'text-gray-700'}`}>
                        {preset}
                      </span>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => applyEventToWeekdays(preset, [eventPopup.colIdx], 'add', skipHolidaysOnBatch)}
                        className="px-1.5 py-0.5 rounded bg-white hover:bg-red-100 text-red-700 border border-red-200 text-[10px] font-bold transition"
                        title={`今月の毎週${dowLabel}曜に一括設定`}
                      >
                        毎週{dowLabel}
                      </button>
                      <button
                        type="button"
                        onClick={() => applyEventToWeekdays(preset, [eventPopup.colIdx], 'remove', false)}
                        className="px-1.5 py-0.5 rounded bg-white hover:bg-gray-200 text-gray-500 border border-gray-200 text-[10px] font-bold transition"
                        title={`今月の毎週${dowLabel}曜から一括解除`}
                      >
                        解除
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePreset(preset)}
                        className="p-0.5 text-gray-400 hover:text-red-600 rounded transition"
                        title="候補リストから削除"
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {activeDayEvents.some((ev) => !eventPresets.includes(ev)) && (
              <div className="flex flex-wrap gap-1 pt-1 border-t border-gray-100">
                {activeDayEvents
                  .filter((ev) => !eventPresets.includes(ev))
                  .map((ev) => (
                    <span
                      key={ev}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-50 border border-red-200 text-[11px] font-bold text-red-700"
                    >
                      <span>{ev}</span>
                      <button
                        type="button"
                        onClick={() => handleToggleDayEvent(eventPopup.day, ev)}
                        className="text-red-400 hover:text-red-700"
                      >
                        <X size={11} />
                      </button>
                    </span>
                  ))}
              </div>
            )}

            <div className="pt-2 border-t border-gray-100 space-y-1.5">
              <div className="flex gap-1">
                <input
                  type="text"
                  maxLength={30}
                  value={customEventInput}
                  onChange={(e) => setCustomEventInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleAddCustomEventToDay()}
                  placeholder="この日だけの自由入力"
                  className="flex-1 min-w-0 border border-gray-300 rounded px-2 py-1 text-xs"
                />
                <button
                  type="button"
                  onClick={handleAddCustomEventToDay}
                  className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold shrink-0"
                >
                  追加
                </button>
              </div>
              <div className="flex gap-1">
                <input
                  type="text"
                  maxLength={30}
                  value={newPresetInput}
                  onChange={(e) => setNewPresetInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleAddPreset(newPresetInput, setNewPresetInput)}
                  placeholder="定番候補に新規追加"
                  className="flex-1 min-w-0 border border-gray-300 rounded px-2 py-1 text-xs"
                />
                <button
                  type="button"
                  onClick={() => handleAddPreset(newPresetInput, setNewPresetInput)}
                  className="px-2.5 py-1 rounded bg-gray-800 hover:bg-gray-900 text-white text-[11px] font-bold shrink-0"
                >
                  候補登録
                </button>
              </div>
            </div>

            {activeDayEvents.length > 0 && (
              <div className="pt-1 border-t border-gray-100 flex justify-end">
                <button
                  type="button"
                  onClick={() => onBatchUpdateEvents?.({ [eventPopup.day]: [] })}
                  className="text-[11px] font-bold text-red-600 hover:underline"
                >
                  この日のイベントをクリア
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
