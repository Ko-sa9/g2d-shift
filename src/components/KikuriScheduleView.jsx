import React, { useMemo, useState, useEffect } from 'react';
import { Printer, Calendar as CalendarIcon, Plus, X, Check, Trash2, Sparkles } from 'lucide-react';
import { buildMondayFirstWeeks, getKikuriDayMembers } from '../utils/kikuriSchedule';

const WEEKDAY_LABELS_MON_FIRST = ['月', '火', '水', '木', '金', '土', '日'];

/**
 * 印刷用・画面用共通の木クリ勤務表シート（添付PDFレイアウト再現）
 */
export const KikuriPrintableSheet = ({
  year,
  month,
  weeks,
  membersByDay,
  kikuriEvents = {},
  isHolidayFn,
  isPrint = false,
  canEdit = false,
  onClickMemberTask,
  onClickEventCell,
}) => {
  const isSixWeeks = weeks.length >= 6;
  const printRowHeightClass = isSixWeeks ? 'h-[14px]' : 'h-[16.5px]';
  const printHeaderRowClass = isSixWeeks ? 'h-[16px]' : 'h-[18px]';
  const printEventRowClass = isSixWeeks ? 'h-[18px]' : 'h-[21px]';

  return (
    <div
      className={
        isPrint
          ? 'w-full bg-white text-black select-none'
          : 'w-full bg-white text-gray-900 rounded-xl border border-gray-300 shadow-sm p-3 sm:p-4'
      }
    >
      {/* タイトル行（添付PDFと同じ書式） */}
      <div
        className={
          isPrint
            ? 'flex items-baseline gap-3 mb-1.5 font-bold text-[12px] tracking-wide'
            : 'flex items-baseline gap-3 mb-3 font-bold text-sm sm:text-base text-gray-800'
        }
      >
        <span>{year}年</span>
        <span>{month} 月</span>
        <span>臨床工学科勤務表</span>
      </div>

      {/* 週ブロック表 */}
      <table
        className={`w-full border-collapse table-fixed ${
          isPrint ? 'border-[1.8px] border-black text-[9.5px]' : 'border-2 border-gray-800 text-xs'
        }`}
      >
        <colgroup>
          <col className={isPrint ? 'w-[7.5%]' : 'w-[58px]'} />
          {WEEKDAY_LABELS_MON_FIRST.map((_, idx) => (
            <React.Fragment key={idx}>
              <col className={isPrint ? 'w-[10.5%]' : 'w-[10.6%]'} />
              <col className={isPrint ? 'w-[2.7%]' : 'w-[2.6%]'} />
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
                <tr className={`${wIdx > 0 ? (isPrint ? 'border-t-[1.8px] border-black' : 'border-t-2 border-gray-800') : ''}`}>
                  <td
                    className={`border border-gray-800 text-center font-medium ${
                      isPrint ? `${printHeaderRowClass} text-[9px]` : 'h-7 text-[11px] bg-gray-50'
                    }`}
                  >
                    {'日\u3000付'}
                  </td>
                  {weekDays.map((d, colIdx) => {
                    const red = isRedDay(d, colIdx);
                    return (
                      <td
                        key={`date_${wIdx}_${colIdx}`}
                        colSpan={2}
                        className={`border border-gray-800 text-center font-bold ${
                          isPrint ? `${printHeaderRowClass} text-[10px]` : 'h-7 text-xs bg-gray-50'
                        } ${red ? 'text-red-600' : 'text-gray-900'}`}
                      >
                        {d ?? ''}
                      </td>
                    );
                  })}
                </tr>

                {/* 曜日行 */}
                <tr className={isPrint ? 'border-b-[1.5px] border-black' : 'border-b-2 border-gray-800'}>
                  <td
                    className={`border border-gray-800 text-center font-medium ${
                      isPrint ? `${printHeaderRowClass} text-[9px]` : 'h-6 text-[11px] bg-gray-50'
                    }`}
                  >
                    {'曜\u3000日'}
                  </td>
                  {weekDays.map((d, colIdx) => {
                    const red = isRedDay(d, colIdx);
                    return (
                      <td
                        key={`dow_${wIdx}_${colIdx}`}
                        colSpan={2}
                        className={`border border-gray-800 text-center font-medium ${
                          isPrint ? `${printHeaderRowClass} text-[9.5px]` : 'h-6 text-[11px] bg-gray-50'
                        } ${red ? 'text-red-600' : 'text-gray-800'}`}
                      >
                        {WEEKDAY_LABELS_MON_FIRST[colIdx]}
                      </td>
                    );
                  })}
                </tr>

                {/* メンバー行（通常9行: 8名＋空行1、必要に応じ自動拡張） */}
                {rowIndexes.map((rIdx) => (
                  <tr key={`row_${wIdx}_${rIdx}`}>
                    <td
                      className={`border border-gray-800 ${
                        isPrint ? printRowHeightClass : 'h-6'
                      }`}
                    />
                    {weekDays.map((d, colIdx) => {
                      const member = d ? (membersByDay[d] || [])[rIdx] || null : null;
                      const clickable = Boolean(!isPrint && canEdit && d && member && colIdx !== 6);
                      return (
                        <React.Fragment key={`m_${wIdx}_${rIdx}_${colIdx}`}>
                          <td
                            onClick={clickable ? () => onClickMemberTask?.(member, d) : undefined}
                            title={
                              clickable
                                ? `${member.staff.name}（シフト: ${member.shiftDef?.label || member.shiftCode} / タスク: ${member.taskLabel || '未設定'}）クリックしてタスク変更`
                                : undefined
                            }
                            className={`border border-gray-800 px-1 truncate ${
                              isPrint
                                ? `${printRowHeightClass} text-[9.5px] leading-none`
                                : `h-6 text-[11px] leading-tight ${clickable ? 'cursor-pointer hover:bg-amber-50/80 transition' : ''}`
                            } ${
                              member?.sortRank >= 1 && !isPrint ? 'bg-slate-50/70' : ''
                            }`}
                          >
                            {member ? member.staff.name : ''}
                          </td>
                          <td
                            onClick={clickable ? () => onClickMemberTask?.(member, d) : undefined}
                            title={
                              clickable
                                ? `クリックしてタスク（L/A/P/K/B等）を変更`
                                : undefined
                            }
                            className={`border border-gray-800 text-center font-bold ${
                              isPrint
                                ? `${printRowHeightClass} text-[9.5px] leading-none px-0`
                                : `h-6 text-[11px] leading-none px-0.5 ${clickable ? 'cursor-pointer hover:bg-amber-100/80 transition' : ''}`
                            } ${
                              member?.taskLabel && !isPrint
                                ? member.taskDef?.text || 'text-gray-800'
                                : 'text-gray-900'
                            }`}
                          >
                            {member ? member.taskLabel : ''}
                          </td>
                        </React.Fragment>
                      );
                    })}
                  </tr>
                ))}

                {/* 最下段: イベント行（赤字） */}
                <tr className={isPrint ? 'border-t border-black' : 'border-t border-gray-700'}>
                  <td
                    className={`border border-gray-800 ${
                      isPrint ? printEventRowClass : 'h-7 bg-red-50/20'
                    }`}
                  />
                  {weekDays.map((d, colIdx) => {
                    const evList = d && Array.isArray(kikuriEvents?.[d]) ? kikuriEvents[d] : [];
                    const canEditEvent = Boolean(!isPrint && canEdit && d);
                    return (
                      <td
                        key={`ev_${wIdx}_${colIdx}`}
                        colSpan={2}
                        onClick={canEditEvent ? () => onClickEventCell?.(d, colIdx) : undefined}
                        title={
                          canEditEvent
                            ? `${month}/${d}(${WEEKDAY_LABELS_MON_FIRST[colIdx]}) のイベントを設定・変更`
                            : undefined
                        }
                        className={`border border-gray-800 px-1 text-red-600 font-bold align-middle ${
                          isPrint
                            ? `${printEventRowClass} text-[9px] leading-tight`
                            : `h-7 text-[11px] leading-tight ${
                                canEditEvent ? 'cursor-pointer hover:bg-red-50/80 transition' : ''
                              }`
                        }`}
                      >
                        {evList.length > 0 ? (
                          <div className="truncate">{evList.join(' / ')}</div>
                        ) : canEditEvent ? (
                          <span className="text-[10px] font-normal text-gray-300 hover:text-red-400 select-none">
                            ＋
                          </span>
                        ) : null}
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
  shiftDefs = {},
  categoryDefs = {},
  kikuriEvents = {},
  eventPresets = ['院長ミーティング', 'CTR測定'],
  isHolidayFn,
  isKikuriCategoryFn,
  canEdit = false,
  allowedTaskOptions = [],
  canClearTaskFn,
  onUpdateTask,
  onBatchUpdateEvents,
  onSaveEventPresets,
  onPrint,
}) {
  const [taskModalTarget, setTaskModalTarget] = useState(null); // { member, day }
  const [eventModalTarget, setEventModalTarget] = useState(null); // { day, colIdx }
  const [customEventInput, setCustomEventInput] = useState('');
  const [newPresetInput, setNewPresetInput] = useState('');
  const [skipHolidaysOnBatch, setSkipHolidaysOnBatch] = useState(true);

  const weeks = useMemo(() => buildMondayFirstWeeks(year, month), [year, month]);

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

  // Escキーでモーダルを閉じる
  useEffect(() => {
    if (!taskModalTarget && !eventModalTarget) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setTaskModalTarget(null);
        setEventModalTarget(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [taskModalTarget, eventModalTarget]);

  const activeDayEvents = eventModalTarget
    ? Array.isArray(kikuriEvents?.[eventModalTarget.day])
      ? kikuriEvents[eventModalTarget.day]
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
    if (!eventModalTarget) return;
    const text = customEventInput.trim().slice(0, 30);
    if (!text) return;
    const cur = Array.isArray(kikuriEvents?.[eventModalTarget.day]) ? kikuriEvents[eventModalTarget.day] : [];
    if (!cur.includes(text)) {
      onBatchUpdateEvents?.({ [eventModalTarget.day]: [...cur, text] });
    }
    setCustomEventInput('');
  };

  const handleAddPreset = () => {
    const text = newPresetInput.trim().slice(0, 30);
    if (!text) return;
    if (!eventPresets.includes(text)) {
      onSaveEventPresets?.([...eventPresets, text]);
    }
    setNewPresetInput('');
  };

  const handleDeletePreset = (targetPreset) => {
    onSaveEventPresets?.(eventPresets.filter((p) => p !== targetPreset));
  };

  const handleApplyEventToWeekday = (eventName, mode = 'add') => {
    if (!eventModalTarget) return;
    const targetColIdx = eventModalTarget.colIdx; // 0=月..6=日
    const patchMap = {};
    weeks.forEach((weekDays) => {
      const d = weekDays[targetColIdx];
      if (!d) return;
      if (mode === 'add' && skipHolidaysOnBatch && targetColIdx !== 6 && isHolidayFn?.(d)) {
        return;
      }
      const cur = Array.isArray(kikuriEvents?.[d]) ? kikuriEvents[d] : [];
      if (mode === 'add') {
        if (!cur.includes(eventName)) {
          patchMap[d] = [...cur, eventName];
        }
      } else if (cur.includes(eventName)) {
        patchMap[d] = cur.filter((x) => x !== eventName);
      }
    });
    if (Object.keys(patchMap).length > 0) {
      onBatchUpdateEvents?.(patchMap);
    }
  };

  const taskClearPerm = taskModalTarget
    ? typeof canClearTaskFn === 'function'
      ? canClearTaskFn(taskModalTarget.member.staff.id, taskModalTarget.day)
      : { allowed: true }
    : { allowed: true };

  return (
    <div className="flex-1 overflow-auto bg-gray-100 p-2 sm:p-4">
      <div className="max-w-[1120px] mx-auto space-y-2.5">
        {/* 操作バー */}
        <div className="bg-white rounded-xl border border-amber-200 px-3 py-2 shadow-2xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 font-bold text-xs">
              <CalendarIcon size={14} />
              <span>木クリ 臨床工学科勤務表（{year}年{month}月）</span>
            </span>
            <span className="text-[11px] text-gray-500">
              ※シフト表の木クリ出勤者を自動集計（上段: I等 ／ 下段: K・O）。名前・タスク欄クリックでタスク編集、最下段クリックでイベント設定できます。
            </span>
          </div>
          <button
            type="button"
            onClick={() => onPrint?.()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-xs transition shrink-0"
          >
            <Printer size={14} />
            <span>A4縦印刷</span>
          </button>
        </div>

        {/* 週ブロック表本体（横幅が狭い端末では横スクロール可） */}
        <div className="overflow-x-auto pb-2">
          <div className="min-w-[820px]">
            <KikuriPrintableSheet
              year={year}
              month={month}
              weeks={weeks}
              membersByDay={membersByDay}
              kikuriEvents={kikuriEvents}
              isHolidayFn={isHolidayFn}
              isPrint={false}
              canEdit={canEdit}
              onClickMemberTask={(member, day) => setTaskModalTarget({ member, day })}
              onClickEventCell={(day, colIdx) => {
                setCustomEventInput('');
                setEventModalTarget({ day, colIdx });
              }}
            />
          </div>
        </div>
      </div>

      {/* タスク編集モーダル */}
      {taskModalTarget && (
        <div
          className="fixed inset-0 bg-black/40 z-[100] flex items-center justify-center p-4"
          onClick={() => setTaskModalTarget(null)}
        >
          <div
            className="bg-white rounded-xl shadow-2xl w-full max-w-sm overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-bold text-gray-800 truncate">
                  {month}月{taskModalTarget.day}日：{taskModalTarget.member.staff.name}
                </div>
                <div className="text-[11px] text-amber-800">
                  シフト: {taskModalTarget.member.shiftDef?.label || taskModalTarget.member.shiftCode} ／ タスク選択
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTaskModalTarget(null)}
                className="p-1 rounded hover:bg-amber-100 text-gray-500"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div className="grid grid-cols-4 gap-2 max-h-[45vh] overflow-y-auto">
                {taskClearPerm.allowed && (
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateTask?.(taskModalTarget.member.staff.id, taskModalTarget.day, null);
                      setTaskModalTarget(null);
                    }}
                    className="h-10 rounded border border-red-200 bg-red-50 hover:bg-red-100 text-red-600 text-xs font-bold transition"
                  >
                    クリア
                  </button>
                )}
                {allowedTaskOptions.map((opt) => {
                  const isCurrent = taskModalTarget.member.taskCode === opt.code;
                  return (
                    <button
                      key={opt.code}
                      type="button"
                      onClick={() => {
                        onUpdateTask?.(taskModalTarget.member.staff.id, taskModalTarget.day, opt.code);
                        setTaskModalTarget(null);
                      }}
                      className={`h-10 rounded border text-xs font-bold transition ${
                        isCurrent
                          ? 'bg-blue-50 border-blue-500 ring-2 ring-blue-300'
                          : 'bg-white border-gray-200 hover:bg-gray-50'
                      } ${opt.text || 'text-gray-800'}`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              {allowedTaskOptions.length === 0 && (
                <p className="text-xs text-gray-400 text-center py-2">
                  入力可能なタスクが設定されていません
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* イベント編集モーダル */}
      {eventModalTarget && (
        <div
          className="fixed inset-0 bg-black/40 z-[100] flex items-center justify-center p-4"
          onClick={() => setEventModalTarget(null)}
        >
          <div
            className="bg-white rounded-xl shadow-2xl w-full max-w-md overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 bg-red-50 border-b border-red-200 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-bold text-red-900 flex items-center gap-1.5">
                  <Sparkles size={15} className="text-red-600 shrink-0" />
                  <span>
                    {month}月{eventModalTarget.day}日（{WEEKDAY_LABELS_MON_FIRST[eventModalTarget.colIdx]}）のイベント設定
                  </span>
                </div>
                <div className="text-[11px] text-red-700/80">
                  クリックでON/OFF（複数選択可・即時保存）
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEventModalTarget(null)}
                className="p-1 rounded hover:bg-red-100 text-gray-500"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-4 space-y-4 max-h-[75vh] overflow-y-auto">
              {/* 1. 登録済み候補から選択＆曜日一括反映 */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-gray-700">イベント候補から選択</span>
                  <label className="inline-flex items-center gap-1 text-[11px] text-gray-600 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={skipHolidaysOnBatch}
                      onChange={(e) => setSkipHolidaysOnBatch(e.target.checked)}
                      className="rounded accent-red-600"
                    />
                    <span>一括時は祝日・休診日を除く</span>
                  </label>
                </div>

                <div className="space-y-1.5">
                  {eventPresets.map((preset) => {
                    const checked = activeDayEvents.includes(preset);
                    const dowLabel = WEEKDAY_LABELS_MON_FIRST[eventModalTarget.colIdx];
                    return (
                      <div
                        key={preset}
                        className={`flex items-center justify-between gap-2 p-2 rounded-lg border transition ${
                          checked ? 'bg-red-50 border-red-300' : 'bg-gray-50/70 border-gray-200'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleToggleDayEvent(eventModalTarget.day, preset)}
                          className="flex items-center gap-2 flex-1 min-w-0 text-left"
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
                            onClick={() => handleApplyEventToWeekday(preset, 'add')}
                            className="px-2 py-0.5 rounded bg-white hover:bg-red-100 text-red-700 border border-red-200 text-[10px] font-bold transition"
                            title={`今月の毎週${dowLabel}曜に「${preset}」を一括設定`}
                          >
                            毎週{dowLabel}に設定
                          </button>
                          <button
                            type="button"
                            onClick={() => handleApplyEventToWeekday(preset, 'remove')}
                            className="px-1.5 py-0.5 rounded bg-white hover:bg-gray-200 text-gray-500 border border-gray-200 text-[10px] font-bold transition"
                            title={`今月の毎週${dowLabel}曜から「${preset}」を一括解除`}
                          >
                            解除
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeletePreset(preset)}
                            className="p-1 text-gray-400 hover:text-red-600 rounded transition"
                            title="この候補をリストから削除"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {eventPresets.length === 0 && (
                    <p className="text-xs text-gray-400 text-center py-2">
                      候補がありません。下から追加してください。
                    </p>
                  )}
                </div>
              </div>

              {/* 2. この日に表示中のその他イベント（自由入力分など） */}
              {activeDayEvents.some((ev) => !eventPresets.includes(ev)) && (
                <div className="space-y-1.5 pt-2 border-t">
                  <div className="text-xs font-bold text-gray-700">この日だけの自由入力イベント</div>
                  <div className="flex flex-wrap gap-1.5">
                    {activeDayEvents
                      .filter((ev) => !eventPresets.includes(ev))
                      .map((ev) => (
                        <span
                          key={ev}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-red-50 border border-red-200 text-xs font-bold text-red-700"
                        >
                          <span>{ev}</span>
                          <button
                            type="button"
                            onClick={() => handleToggleDayEvent(eventModalTarget.day, ev)}
                            className="text-red-400 hover:text-red-700"
                          >
                            <X size={12} />
                          </button>
                        </span>
                      ))}
                  </div>
                </div>
              )}

              {/* 3. この日だけの自由テキスト追加 */}
              <div className="space-y-1.5 pt-2 border-t">
                <label className="block text-xs font-bold text-gray-700">この日だけのイベントを入力</label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    maxLength={30}
                    value={customEventInput}
                    onChange={(e) => setCustomEventInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleAddCustomEventToDay()}
                    placeholder="例: 勉強会、機器点検など"
                    className="flex-1 border border-gray-300 rounded-lg px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomEventToDay}
                    className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition shrink-0"
                  >
                    追加
                  </button>
                </div>
              </div>

              {/* 4. 定番候補リストへ新規追加 */}
              <div className="space-y-1.5 pt-2 border-t">
                <label className="block text-xs font-bold text-gray-700">定番イベント候補を新しく登録</label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    maxLength={30}
                    value={newPresetInput}
                    onChange={(e) => setNewPresetInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleAddPreset()}
                    placeholder="例: 全体会議、採血日など"
                    className="flex-1 border border-gray-300 rounded-lg px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleAddPreset}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-900 text-white text-xs font-bold transition shrink-0"
                  >
                    <Plus size={13} />
                    <span>候補登録</span>
                  </button>
                </div>
              </div>

              {/* クリア・閉じる */}
              <div className="flex items-center justify-between pt-2 border-t">
                {activeDayEvents.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => onBatchUpdateEvents?.({ [eventModalTarget.day]: [] })}
                    className="text-xs font-bold text-red-600 hover:underline"
                  >
                    この日のイベントをすべてクリア
                  </button>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  onClick={() => setEventModalTarget(null)}
                  className="px-4 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold transition"
                >
                  閉じる
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
