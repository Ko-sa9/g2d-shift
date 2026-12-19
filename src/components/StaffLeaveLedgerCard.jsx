import React from 'react';
import {
  formatLeaveDays,
  roundHalf,
  LEAVE_SCOPE_OPTIONS,
  FISCAL_MONTH_ORDER,
  formatPartContractLabel,
} from '../utils/leaveLedger';

/**
 * 紙台帳レイアウトの1名分個人台帳カード（年間休暇管理簿・A4印刷・職員情報モーダル右ペインで共通利用）
 * printVariant: false (画面) | 'single' (1名/頁) | 'triple' (3名/頁)
 */
export default function StaffLeaveLedgerCard({
  staff,
  summary,
  fiscalYear,
  printVariant = false,
  compact = false,
  highlightYear = null,
  highlightMonth = null,
  onJumpToDate,
}) {
  if (!staff || !summary) return null;
  const compactForPrint = Boolean(printVariant);
  const isTriplePrint = printVariant === 'triple';
  const isCompactScreen = !compactForPrint && compact;
  const st = summary.byStaff?.[staff.id];
  if (!st) return null;

  const { entry } = st;
  const allowanceBadges = [];
  if (entry.specialAllowances.einen !== null && entry.specialAllowances.einen > 0) allowanceBadges.push(`永年${formatLeaveDays(entry.specialAllowances.einen)}`);
  if (entry.specialAllowances.kango !== null && entry.specialAllowances.kango > 0) allowanceBadges.push(`子${formatLeaveDays(entry.specialAllowances.kango)}`);
  if (entry.specialAllowances.kekkon !== null && entry.specialAllowances.kekkon > 0) allowanceBadges.push(`結${formatLeaveDays(entry.specialAllowances.kekkon)}`);
  if (entry.specialAllowances.tokkyu !== null && entry.specialAllowances.tokkyu > 0) allowanceBadges.push(`特休${formatLeaveDays(entry.specialAllowances.tokkyu)}`);
  if (entry.specialAllowances.refresh !== null && entry.specialAllowances.refresh > 0) allowanceBadges.push(`リフレ${formatLeaveDays(entry.specialAllowances.refresh)}`);
  if (entry.specialAllowances.travel !== null && entry.specialAllowances.travel > 0) allowanceBadges.push(`旅行${formatLeaveDays(entry.specialAllowances.travel)}`);

  const isFulltimeSheet = entry.scope === 'fulltime';
  const partContractLbl = formatPartContractLabel(staff);
  const quotasByMonth = summary.monthlyOffQuotas || {};

  const maxMonthCells = Math.max(
    isFulltimeSheet ? 8 : 10,
    ...FISCAL_MONTH_ORDER.map((m) => (st.monthlyPaidCells[m] || []).length)
  );
  const dayColIndexes = Array.from({ length: maxMonthCells }, (_, i) => i);

  const maxDesignatedCols = isFulltimeSheet
    ? Math.max(
        4,
        ...FISCAL_MONTH_ORDER.map((m) =>
          Math.max(quotasByMonth[m]?.designatedQuota ?? 4, (st.monthlyDesignatedCells?.[m] || []).length)
        )
      )
    : 0;
  const designatedColIndexes = Array.from({ length: maxDesignatedCols }, (_, i) => i);

  const maxHolidayCols = isFulltimeSheet
    ? Math.max(
        4,
        ...FISCAL_MONTH_ORDER.map((m) => {
          const effHolQuota = roundHalf(
            (quotasByMonth[m]?.holidayQuota ?? 0) + (st.monthlySundayFurikyuEarned?.[m] || 0)
          );
          return Math.max(Math.ceil(effHolQuota), (st.monthlyHolidayOffCells?.[m] || []).length);
        })
      )
    : 0;
  const holidayColIndexes = Array.from({ length: maxHolidayCols }, (_, i) => i);

  const rowHeightClass = isTriplePrint
    ? 'h-[17px]'
    : compactForPrint
      ? 'h-[24px]'
      : isCompactScreen
        ? 'h-[31px]'
        : 'h-[36px]';
  const fontSizeClass = isTriplePrint
    ? 'text-[9px]'
    : compactForPrint
      ? 'text-[10px]'
      : isCompactScreen
        ? 'text-[11px]'
        : 'text-xs';

  const formatSpecialDate = (ev) =>
    `${ev.month}/${ev.day}${ev.days === 0.5 ? '(半)' : ''}`;
  const formatTokkyuDate = (ev) => {
    const halfSuffix = ev.days === 0.5 ? '半' : '';
    if (ev.specialType === 'kango') return `${ev.month}/${ev.day}(子${halfSuffix})`;
    if (ev.specialType === 'kekkon') return `${ev.month}/${ev.day}(結${halfSuffix})`;
    return `${ev.month}/${ev.day}(${ev.shiftLabel}${halfSuffix})`;
  };

  const combinedTokkyuList = st.combinedTokkyuEvents || [];
  const sekkyuList = st.specialEvents.sekkyu || [];
  const einenList = st.specialEvents.einen || [];
  const refreshList = st.specialEvents.refresh || [];
  const travelList = st.specialEvents.travel || [];

  const annualDesignatedTotal = roundHalf(
    FISCAL_MONTH_ORDER.reduce((sum, m) => sum + (st.monthlyDesignatedTotals?.[m] || 0), 0)
  );
  const annualHolidayTotal = roundHalf(
    FISCAL_MONTH_ORDER.reduce((sum, m) => sum + (st.monthlyHolidayOffTotals?.[m] || 0), 0)
  );
  const totalRowHeightClass = isTriplePrint
    ? 'h-[17px]'
    : compactForPrint
      ? 'h-[22px]'
      : isCompactScreen
        ? 'h-[28px]'
        : 'h-[32px]';

  const canJumpDate = !compactForPrint && Boolean(onJumpToDate);
  const triggerJump = (targetYear, targetMonth, targetDay) => {
    if (!canJumpDate) return;
    onJumpToDate({
      year: targetYear,
      month: targetMonth,
      day: targetDay,
      staffId: staff.id,
      staffName: staff.name,
      staff,
    });
  };

  const isHighlightedEvent = (ev) =>
    !compactForPrint && highlightYear === ev.year && highlightMonth === ev.month;

  return (
    <div
      className={`bg-white text-gray-900 select-none break-inside-avoid ${
        isTriplePrint
          ? 'border border-gray-800 p-1'
          : compactForPrint
            ? 'border-2 border-gray-800 p-1.5'
            : isCompactScreen
              ? 'border-2 border-gray-800 p-2 rounded-lg shadow-xs'
              : 'border-2 border-gray-800 p-2.5 rounded-lg shadow-sm'
      }`}
    >
      {/* 上部ヘッダー（紙台帳の氏名・特別枠見出し） */}
      <div
        className={`flex items-center justify-between gap-2 flex-wrap ${
          isTriplePrint
            ? 'pb-0.5 mb-0.5 border-b border-gray-800'
            : 'pb-1 mb-1 border-b-2 border-gray-800'
        }`}
      >
        <div className="flex items-baseline gap-1.5 flex-wrap">
          <span className={`${isTriplePrint ? 'text-[11px]' : compactForPrint ? 'text-xs' : isCompactScreen ? 'text-sm' : 'text-base'} font-extrabold tracking-wide`}>
            {staff.name}
          </span>
          <span className={`${isTriplePrint ? 'text-[8.5px]' : 'text-[10px]'} text-gray-600 font-bold`}>
            （{LEAVE_SCOPE_OPTIONS.find((o) => o.value === entry.scope)?.label || '正職員'}
            {partContractLbl ? `・${partContractLbl}` : ''}）
          </span>
          {allowanceBadges.length > 0 && (
            <span className={`${isTriplePrint ? 'text-[8.5px]' : compactForPrint ? 'text-[9.5px]' : 'text-[11px]'} font-bold text-gray-800`}>
              {allowanceBadges.map((b) => `(${b})`).join(' ')}
            </span>
          )}
        </div>
        <div className={`flex items-center gap-1.5 flex-wrap ${isTriplePrint ? 'text-[8px]' : compactForPrint ? 'text-[9px]' : 'text-[11px]'} font-bold`}>
          <span className="text-gray-600">{fiscalYear}年度</span>
          <span className={`${isTriplePrint ? 'px-1 py-0' : 'px-1.5 py-0.5'} rounded border border-emerald-400 bg-emerald-50 text-emerald-900`}>
            通常残 {formatLeaveDays(st.regularRem)}/{formatLeaveDays(st.regularTotal)}
          </span>
          {st.requiresFiveDays && (
            <span
              className={`${isTriplePrint ? 'px-1 py-0' : 'px-1.5 py-0.5'} rounded border ${
                st.fiveDayMet
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                  : 'border-amber-400 bg-amber-50 text-amber-800'
              }`}
            >
              {st.fiveDayMet ? '年5日達成' : `年5日 あと${formatLeaveDays(st.fiveDayRemaining)}日`}
            </span>
          )}
        </div>
      </div>

      {/* メイン表（左端内訳＋4〜3月×斜線0.5日対応マス＋月計） */}
      <table className={`w-full border-collapse table-fixed ${fontSizeClass}`}>
        <thead>
          <tr className="bg-gray-100">
            <th className={`border border-gray-700 ${isTriplePrint ? 'w-[52px] text-[8.5px] py-0' : isCompactScreen ? 'w-[56px] text-[9.5px] py-0.5' : 'w-[64px] text-[10px] py-0.5'} text-center font-bold`}>
              保有内訳
            </th>
            <th className={`border border-gray-700 ${isTriplePrint ? 'w-[20px] py-0' : isCompactScreen ? 'w-[24px] py-0.5' : 'w-[26px] py-0.5'} text-center font-bold`}>
              月
            </th>
            <th
              colSpan={maxMonthCells}
              className={`border border-gray-700 ${isTriplePrint ? 'py-0' : 'py-0.5'} text-center font-bold`}
            >
              年次有給休暇 取得日（半休0.5日＝斜線分割）
            </th>
            <th className={`border border-gray-700 ${isTriplePrint ? 'w-[28px] py-0' : isCompactScreen ? 'w-[32px] py-0.5' : 'w-[36px] py-0.5'} text-center font-bold bg-amber-100`}>
              計
            </th>
            {isFulltimeSheet && (
              <>
                <th
                  colSpan={maxDesignatedCols}
                  className={`border border-gray-700 ${isTriplePrint ? 'py-0' : 'py-0.5'} text-center font-bold bg-sky-50`}
                >
                  指定休
                </th>
                <th
                  colSpan={maxHolidayCols}
                  className={`border border-gray-700 ${isTriplePrint ? 'py-0' : 'py-0.5'} text-center font-bold bg-rose-50`}
                >
                  祝日・振休
                </th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {FISCAL_MONTH_ORDER.map((m, mIdx) => {
            const rowYear = m >= 4 ? fiscalYear : fiscalYear + 1;
            const isCurrentMonthRow =
              !compactForPrint && highlightYear === rowYear && highlightMonth === m;
            const cells = st.monthlyPaidCells[m] || [];
            const mTotal = st.monthlyPaidTotals[m] || 0;
            const desCells = st.monthlyDesignatedCells?.[m] || [];
            const desTotal = st.monthlyDesignatedTotals?.[m] || 0;
            const holCells = st.monthlyHolidayOffCells?.[m] || [];
            const holTotal = st.monthlyHolidayOffTotals?.[m] || 0;
            const hasSched = Boolean(st.monthHasScheduleData?.[m]);
            const desQuota = quotasByMonth[m]?.designatedQuota ?? 4;
            const sundayEarn = st.monthlySundayFurikyuEarned?.[m] || 0;
            const holQuota = roundHalf((quotasByMonth[m]?.holidayQuota ?? 0) + sundayEarn);

            const rowFrameMiddle = isCurrentMonthRow
              ? 'border-t-2 border-b-2 border-t-indigo-600 border-b-indigo-600'
              : '';
            const rowFrameLeft = isCurrentMonthRow
              ? 'border-t-2 border-b-2 border-l-2 border-t-indigo-600 border-b-indigo-600 border-l-indigo-600'
              : '';
            const rowFrameRight = isCurrentMonthRow
              ? 'border-t-2 border-b-2 border-r-2 border-t-indigo-600 border-b-indigo-600 border-r-indigo-600'
              : '';

            const renderOffSlotCell = ({
              key,
              cell,
              colIdx,
              quota,
              total,
              hasData,
              categoryTitle,
              extraNote = '',
              isRowLastCol = false,
            }) => {
              const slotFrameClass = isRowLastCol ? rowFrameRight : rowFrameMiddle;
              const isShort = hasData && total < quota;
              const isOver = hasData && total > quota;
              const summaryHint = hasData
                ? `${m}月 ${categoryTitle}: 取得 ${formatLeaveDays(total)}日 / 基準 ${formatLeaveDays(quota)}日${extraNote}${
                    isShort
                      ? `（あと${formatLeaveDays(quota - total)}日）`
                      : isOver
                        ? `（${formatLeaveDays(total - quota)}日超過）`
                        : ''
                  }`
                : `${m}月 ${categoryTitle}: 基準 ${formatLeaveDays(quota)}日${extraNote}（未作成）`;

              if (!cell) {
                if (colIdx >= Math.ceil(quota)) {
                  return (
                    <td
                      key={key}
                      title={summaryHint}
                      className={`border border-gray-400 p-0 bg-gray-50/40 align-middle ${slotFrameClass}`}
                    >
                      <div className={`w-full relative overflow-hidden ${rowHeightClass}`}>
                        <svg
                          className="absolute inset-0 w-full h-full pointer-events-none"
                          preserveAspectRatio="none"
                          viewBox="0 0 100 100"
                          aria-hidden="true"
                        >
                          <line x1="0" y1="0" x2="100" y2="100" stroke="#9ca3af" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                          <line x1="100" y1="0" x2="0" y2="100" stroke="#9ca3af" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                        </svg>
                      </div>
                    </td>
                  );
                }
                return (
                  <td
                    key={key}
                    title={summaryHint}
                    className={`border border-gray-400 ${isShort ? 'bg-amber-50/80' : 'bg-white'} ${slotFrameClass}`}
                  />
                );
              }

              const highlightBg = isOver ? 'bg-red-50/80' : isShort ? 'bg-amber-50/50' : 'bg-white';
              const highlightText = isOver ? 'text-red-700' : 'text-gray-900';

              if (cell.type === 'full') {
                return (
                  <td
                    key={key}
                    onClick={canJumpDate ? () => triggerJump(rowYear, m, cell.day) : undefined}
                    title={`${m}/${cell.day}（${cell.shiftLabel}） / ${summaryHint}`}
                    className={`border border-gray-500 text-center font-extrabold ${highlightBg} ${highlightText} ${slotFrameClass} ${
                      isTriplePrint ? 'text-[8.5px]' : compactForPrint ? 'text-[10px]' : isCompactScreen ? 'text-[11px]' : 'text-xs'
                    } ${canJumpDate ? 'cursor-pointer hover:bg-blue-100/80 hover:text-blue-800 transition' : ''}`}
                  >
                    {cell.day}
                  </td>
                );
              }

              // 0.5日半振休の斜線分割セル（右上→左下、1回目=左上 / 2回目=右下）
              return (
                <td
                  key={key}
                  title={`${
                    cell.bottomDay
                      ? `${m}/${cell.topDay}(${cell.topShiftLabel}:0.5) ・ ${m}/${cell.bottomDay}(${cell.bottomShiftLabel}:0.5)`
                      : `${m}/${cell.topDay}(${cell.topShiftLabel}:0.5)`
                  } / ${summaryHint}`}
                  className={`border border-gray-500 p-0 ${highlightBg} align-middle ${slotFrameClass}`}
                >
                  <div className={`w-full relative overflow-hidden ${rowHeightClass}`}>
                    <svg
                      className="absolute inset-0 w-full h-full pointer-events-none"
                      preserveAspectRatio="none"
                      viewBox="0 0 100 100"
                      aria-hidden="true"
                    >
                      <line x1="100" y1="0" x2="0" y2="100" stroke="#94a3b8" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                    </svg>
                    <span
                      onClick={canJumpDate ? () => triggerJump(rowYear, m, cell.topDay) : undefined}
                      title={`${m}/${cell.topDay}（${cell.topShiftLabel}:0.5）`}
                      className={`absolute font-extrabold leading-none ${isOver ? 'text-red-700' : 'text-amber-900'} ${
                        isTriplePrint
                          ? 'top-[0.5px] left-[1.5px] text-[7.5px]'
                          : compactForPrint
                            ? 'top-[1px] left-[2px] text-[9px]'
                            : isCompactScreen
                              ? 'top-[1.5px] left-[2.5px] text-[9.5px]'
                              : 'top-[2px] left-[3px] text-[10.5px]'
                      } ${canJumpDate ? 'cursor-pointer hover:underline hover:text-blue-700 z-10' : ''}`}
                    >
                      {cell.topDay}
                    </span>
                    {cell.bottomDay && (
                      <span
                        onClick={canJumpDate ? () => triggerJump(rowYear, m, cell.bottomDay) : undefined}
                        title={`${m}/${cell.bottomDay}（${cell.bottomShiftLabel}:0.5）`}
                        className={`absolute font-extrabold leading-none ${isOver ? 'text-red-700' : 'text-amber-900'} ${
                          isTriplePrint
                            ? 'bottom-[0.5px] right-[1.5px] text-[7.5px]'
                            : compactForPrint
                              ? 'bottom-[1px] right-[2px] text-[9px]'
                              : isCompactScreen
                                ? 'bottom-[1.5px] right-[2.5px] text-[9.5px]'
                                : 'bottom-[2px] right-[3px] text-[10.5px]'
                        } ${canJumpDate ? 'cursor-pointer hover:underline hover:text-blue-700 z-10' : ''}`}
                      >
                        {cell.bottomDay}
                      </span>
                    )}
                  </div>
                </td>
              );
            };

            return (
              <tr key={m} className={rowHeightClass}>
                {mIdx === 0 && (
                  <td
                    rowSpan={12}
                    className="border border-gray-700 align-middle text-center px-1 py-1 bg-slate-50/60"
                  >
                    <div className={`flex flex-col items-center justify-between h-full ${isTriplePrint ? 'gap-0.5 leading-none' : 'gap-1 leading-tight'}`}>
                      <div className="text-center">
                        <div className={`${isTriplePrint ? 'text-[7.5px]' : 'text-[9px]'} text-gray-500 font-bold`}>積立</div>
                        <div className="font-extrabold text-gray-800">{formatLeaveDays(entry.accumulated)}</div>
                      </div>
                      <div className={`${isTriplePrint ? 'text-[7px]' : 'text-[9px]'} text-gray-400`}>＋</div>
                      <div className="text-center">
                        <div className={`${isTriplePrint ? 'text-[7.5px]' : 'text-[9px]'} text-gray-500 font-bold`}>前年度</div>
                        <div className="font-extrabold text-gray-800">{formatLeaveDays(entry.carryOver)}</div>
                      </div>
                      <div className={`${isTriplePrint ? 'text-[7px]' : 'text-[9px]'} text-gray-400`}>＋</div>
                      <div className="text-center">
                        <div className={`${isTriplePrint ? 'text-[7.5px]' : 'text-[9px]'} text-gray-500 font-bold`}>今年度</div>
                        <div className="font-extrabold text-gray-800">{formatLeaveDays(entry.granted)}</div>
                      </div>
                      <div className={`${isTriplePrint ? 'pt-0.5' : 'mt-0.5 pt-1'} border-t border-gray-400 w-full flex flex-col items-center`}>
                        <span className={`inline-flex items-center justify-center rounded-full border-red-500 text-red-700 font-extrabold leading-none ${isTriplePrint ? 'px-1 py-[1px] border text-[8.5px]' : 'px-1.5 py-0.5 border-2 text-[10px]'}`}>
                          {formatLeaveDays(st.grandTotal)}
                        </span>
                        <span className={`${isTriplePrint ? 'text-[7px]' : 'text-[8.5px] mt-0.5'} text-gray-500`}>日</span>
                      </div>
                    </div>
                  </td>
                )}
                <td
                  onClick={canJumpDate ? () => triggerJump(rowYear, m, 1) : undefined}
                  title={isCurrentMonthRow ? `${rowYear}年${m}月（現在開いている月）` : canJumpDate ? `${rowYear}年${m}月のシフト表へ移動` : undefined}
                  className={`border border-gray-700 text-center font-bold transition ${
                    isCurrentMonthRow
                      ? 'bg-indigo-600 text-white'
                      : 'bg-gray-50 text-gray-900'
                  } ${rowFrameLeft} ${
                    canJumpDate
                      ? isCurrentMonthRow
                        ? 'cursor-pointer hover:bg-indigo-700'
                        : 'cursor-pointer hover:bg-blue-100 hover:text-blue-800'
                      : ''
                  }`}
                >
                  {m}
                </td>
                {dayColIndexes.map((colIdx) => {
                  const cell = cells[colIdx];
                  if (!cell) {
                    return <td key={colIdx} className={`border border-gray-400 bg-white ${rowFrameMiddle}`} />;
                  }
                  if (cell.type === 'full') {
                    return (
                      <td
                        key={colIdx}
                        onClick={canJumpDate ? () => triggerJump(rowYear, m, cell.day) : undefined}
                        title={`${m}/${cell.day}（${cell.shiftLabel}：1日）`}
                        className={`border border-gray-500 text-center font-extrabold text-gray-900 bg-white ${rowFrameMiddle} ${
                          isTriplePrint ? 'text-[9px]' : compactForPrint ? 'text-[10.5px]' : isCompactScreen ? 'text-xs' : 'text-xs sm:text-sm'
                        } ${canJumpDate ? 'cursor-pointer hover:bg-blue-100 hover:text-blue-800 transition' : ''}`}
                      >
                        {cell.day}
                      </td>
                    );
                  }
                  // 半休（0.5日）右上→左下の斜線分割セル（1回目=左上 / 2回目=右下）
                  return (
                    <td
                      key={colIdx}
                      title={
                        cell.bottomDay
                          ? `${m}/${cell.topDay}(${cell.topShiftLabel}:0.5日) ・ ${m}/${cell.bottomDay}(${cell.bottomShiftLabel}:0.5日)`
                          : `${m}/${cell.topDay}(${cell.topShiftLabel}:0.5日)`
                      }
                      className={`border border-gray-500 p-0 bg-white align-middle ${rowFrameMiddle}`}
                    >
                      <div className={`w-full relative overflow-hidden ${rowHeightClass}`}>
                        <svg
                          className="absolute inset-0 w-full h-full pointer-events-none"
                          preserveAspectRatio="none"
                          viewBox="0 0 100 100"
                          aria-hidden="true"
                        >
                          <line x1="100" y1="0" x2="0" y2="100" stroke="#94a3b8" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                        </svg>
                        <span
                          onClick={canJumpDate ? () => triggerJump(rowYear, m, cell.topDay) : undefined}
                          title={`${m}/${cell.topDay}（${cell.topShiftLabel}:0.5日）`}
                          className={`absolute font-extrabold leading-none text-blue-900 ${
                            isTriplePrint
                              ? 'top-[0.5px] left-[1.5px] text-[7.5px]'
                              : compactForPrint
                                ? 'top-[1px] left-[2px] text-[9.5px]'
                                : isCompactScreen
                                  ? 'top-[1.5px] left-[3px] text-[10px]'
                                  : 'top-[2px] left-[4px] text-[11px] sm:text-xs'
                          } ${canJumpDate ? 'cursor-pointer hover:underline hover:text-blue-600 z-10' : ''}`}
                        >
                          {cell.topDay}
                        </span>
                        {cell.bottomDay && (
                          <span
                            onClick={canJumpDate ? () => triggerJump(rowYear, m, cell.bottomDay) : undefined}
                            title={`${m}/${cell.bottomDay}（${cell.bottomShiftLabel}:0.5日）`}
                            className={`absolute font-extrabold leading-none text-blue-900 ${
                              isTriplePrint
                                ? 'bottom-[0.5px] right-[1.5px] text-[7.5px]'
                                : compactForPrint
                                  ? 'bottom-[1px] right-[2px] text-[9.5px]'
                                  : isCompactScreen
                                    ? 'bottom-[1.5px] right-[3px] text-[10px]'
                                    : 'bottom-[2px] right-[4px] text-[11px] sm:text-xs'
                            } ${canJumpDate ? 'cursor-pointer hover:underline hover:text-blue-600 z-10' : ''}`}
                          >
                            {cell.bottomDay}
                          </span>
                        )}
                      </div>
                    </td>
                  );
                })}
                <td
                  className={`border border-gray-700 text-center font-extrabold bg-amber-50 text-gray-900 ${
                    isFulltimeSheet ? rowFrameMiddle : rowFrameRight
                  }`}
                >
                  {mTotal > 0 ? formatLeaveDays(mTotal) : ''}
                </td>
                {isFulltimeSheet && (
                  <>
                    {designatedColIndexes.map((colIdx) =>
                      renderOffSlotCell({
                        key: `des_${colIdx}`,
                        cell: desCells[colIdx],
                        colIdx,
                        quota: desQuota,
                        total: desTotal,
                        hasData: hasSched,
                        categoryTitle: '指定休',
                        isRowLastCol: holidayColIndexes.length === 0 && colIdx === designatedColIndexes.length - 1,
                      })
                    )}
                    {holidayColIndexes.map((colIdx) =>
                      renderOffSlotCell({
                        key: `hol_${colIdx}`,
                        cell: holCells[colIdx],
                        colIdx,
                        quota: holQuota,
                        total: holTotal,
                        hasData: hasSched,
                        categoryTitle: '祝日・振休',
                        extraNote: sundayEarn > 0 ? `（うち日曜出勤振休+${formatLeaveDays(sundayEarn)}日）` : '',
                        isRowLastCol: colIdx === holidayColIndexes.length - 1,
                      })
                    )}
                  </>
                )}
              </tr>
            );
          })}
          {/* 年間合計行（月計の下に有給年間合計、正職員は指定休・祝日振休の年間合計も表示） */}
          <tr className={totalRowHeightClass}>
            <td
              colSpan={2 + maxMonthCells}
              className="border border-gray-700 bg-gray-100 text-right pr-2 font-extrabold text-gray-800"
            >
              年間合計
              {entry.initialUsedAdjustment > 0 && (
                <span className="ml-1 font-bold text-gray-500 text-[9px]">
                  （シフト計 / 期初調整+{formatLeaveDays(entry.initialUsedAdjustment)}＝計{formatLeaveDays(st.paidUsedTotal)}）
                </span>
              )}
            </td>
            <td
              className="border border-gray-700 text-center font-extrabold bg-amber-100 text-gray-900"
              title={
                entry.initialUsedAdjustment > 0
                  ? `シフト取得計 ${formatLeaveDays(st.paidUsedFromSchedules)}日（期初調整込み年度計 ${formatLeaveDays(st.paidUsedTotal)}日）`
                  : `年次有給休暇 年間取得計 ${formatLeaveDays(st.paidUsedFromSchedules)}日`
              }
            >
              {formatLeaveDays(st.paidUsedFromSchedules)}
            </td>
            {isFulltimeSheet && (
              <>
                <td
                  colSpan={maxDesignatedCols}
                  className="border border-gray-700 text-center font-extrabold bg-sky-50/80 text-sky-900"
                  title={`指定休 年間取得計 ${formatLeaveDays(annualDesignatedTotal)}日`}
                >
                  {annualDesignatedTotal > 0 ? `計 ${formatLeaveDays(annualDesignatedTotal)}日` : '0日'}
                </td>
                <td
                  colSpan={maxHolidayCols}
                  className="border border-gray-700 text-center font-extrabold bg-rose-50/80 text-rose-900"
                  title={`祝日・振休 年間取得計 ${formatLeaveDays(annualHolidayTotal)}日`}
                >
                  {annualHolidayTotal > 0 ? `計 ${formatLeaveDays(annualHolidayTotal)}日` : '0日'}
                </td>
              </>
            )}
          </tr>
        </tbody>
      </table>

      {/* 下段：その他特別休暇（特休・永年休・旅行 / 積休・リフレ） */}
      <div
        className={`${isTriplePrint ? 'mt-0.5 text-[8px]' : compactForPrint ? 'mt-1 text-[9px]' : 'mt-1 text-[10.5px]'} border border-gray-700 divide-y divide-gray-700`}
      >
        {/* 1段目：特休 / 永年休 / 旅行 */}
        <div className="grid grid-cols-12">
          <div className="col-span-6 flex items-stretch border-r border-gray-700">
            <div className={`${isTriplePrint ? 'w-[34px] py-0' : 'w-[46px] py-0.5'} shrink-0 bg-red-50/70 border-r border-gray-700 font-bold text-red-800 flex items-center justify-center px-1`}>
              特休
            </div>
            <div className={`flex-1 px-1 ${isTriplePrint ? 'py-0 min-h-[16px]' : 'py-0.5 min-h-[22px]'} flex items-center flex-wrap gap-1`}>
              {combinedTokkyuList.length > 0 ? (
                combinedTokkyuList.map((ev, idx) => (
                  <span
                    key={idx}
                    onClick={canJumpDate ? () => triggerJump(ev.year, ev.month, ev.day) : undefined}
                    className={`px-1 py-0.2 rounded border font-bold text-gray-800 ${
                      ev.specialType === 'kango'
                        ? 'bg-pink-50 border-pink-200'
                        : ev.specialType === 'kekkon'
                          ? 'bg-rose-50 border-rose-300'
                          : 'bg-gray-50 border-gray-300'
                    } ${isHighlightedEvent(ev) ? 'ring-1 ring-indigo-500' : ''} ${
                      canJumpDate ? 'cursor-pointer hover:ring-1 hover:ring-blue-400 transition' : ''
                    }`}
                    title={ev.shiftLabel}
                  >
                    {formatTokkyuDate(ev)}
                  </span>
                ))
              ) : (
                <span className="text-gray-300">-</span>
              )}
              <div className="ml-auto flex items-center gap-1.5 text-[9px] text-gray-500 font-bold">
                {entry.specialAllowances.kango !== null && entry.specialAllowances.kango > 0 && (
                  <span>子:{formatLeaveDays(st.specialCounts.kango)}/{formatLeaveDays(entry.specialAllowances.kango)}</span>
                )}
                {entry.specialAllowances.kekkon !== null && entry.specialAllowances.kekkon > 0 && (
                  <span>結:{formatLeaveDays(st.specialCounts.kekkon)}/{formatLeaveDays(entry.specialAllowances.kekkon)}</span>
                )}
                {entry.specialAllowances.tokkyu !== null && entry.specialAllowances.tokkyu > 0 && (
                  <span>他:{formatLeaveDays(st.specialCounts.tokkyu)}/{formatLeaveDays(entry.specialAllowances.tokkyu)}</span>
                )}
              </div>
            </div>
          </div>
          <div className="col-span-3 flex items-stretch border-r border-gray-700">
            <div className="w-[42px] shrink-0 bg-gray-100 border-r border-gray-700 font-bold text-gray-800 flex items-center justify-center px-1 py-0.5">
              永年休
            </div>
            <div className="flex-1 px-1 py-0.5 flex items-center flex-wrap gap-1">
              {einenList.length > 0 ? (
                einenList.map((ev, idx) => (
                  <span
                    key={idx}
                    onClick={canJumpDate ? () => triggerJump(ev.year, ev.month, ev.day) : undefined}
                    title={`${ev.month}/${ev.day}（${ev.shiftLabel}）`}
                    className={`px-1 rounded bg-indigo-50 border border-indigo-200 font-bold ${
                      isHighlightedEvent(ev) ? 'ring-1 ring-indigo-500' : ''
                    } ${canJumpDate ? 'cursor-pointer hover:ring-1 hover:ring-blue-400 transition' : ''}`}
                  >
                    {formatSpecialDate(ev)}
                  </span>
                ))
              ) : (
                <span className="text-gray-300">-</span>
              )}
              {entry.specialAllowances.einen !== null && entry.specialAllowances.einen > 0 && (
                <span className="ml-auto text-[9px] text-gray-500 font-bold">
                  {formatLeaveDays(st.specialCounts.einen)}/{formatLeaveDays(entry.specialAllowances.einen)}
                </span>
              )}
            </div>
          </div>
          <div className="col-span-3 flex items-stretch">
            <div className="w-[34px] shrink-0 bg-emerald-50 border-r border-gray-700 font-bold text-emerald-800 flex items-center justify-center px-1 py-0.5">
              旅行
            </div>
            <div className="flex-1 px-1 py-0.5 flex items-center flex-wrap gap-1">
              {travelList.length > 0 ? (
                travelList.map((ev, idx) => (
                  <span
                    key={idx}
                    onClick={canJumpDate ? () => triggerJump(ev.year, ev.month, ev.day) : undefined}
                    title={`${ev.month}/${ev.day}（${ev.shiftLabel}）`}
                    className={`px-1 rounded bg-emerald-50 border border-emerald-200 font-bold ${
                      isHighlightedEvent(ev) ? 'ring-1 ring-indigo-500' : ''
                    } ${canJumpDate ? 'cursor-pointer hover:ring-1 hover:ring-blue-400 transition' : ''}`}
                  >
                    {formatSpecialDate(ev)}
                  </span>
                ))
              ) : (
                <span className="text-gray-300">-</span>
              )}
              {entry.specialAllowances.travel !== null && entry.specialAllowances.travel > 0 && (
                <span className="ml-auto text-[9px] text-gray-500 font-bold">
                  {formatLeaveDays(st.specialCounts.travel)}/{formatLeaveDays(entry.specialAllowances.travel)}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* 2段目：積休 / リフレ */}
        <div className="grid grid-cols-12">
          <div className="col-span-8 flex items-stretch border-r border-gray-700">
            <div className={`${isTriplePrint ? 'w-[34px] py-0' : 'w-[46px] py-0.5'} shrink-0 bg-gray-100 border-r border-gray-700 font-bold text-gray-800 flex items-center justify-center px-1`}>
              積休
            </div>
            <div className={`flex-1 px-1 ${isTriplePrint ? 'py-0 min-h-[16px]' : 'py-0.5 min-h-[22px]'} flex items-center flex-wrap gap-1`}>
              {sekkyuList.length > 0 ? (
                sekkyuList.map((ev, idx) => (
                  <span
                    key={idx}
                    onClick={canJumpDate ? () => triggerJump(ev.year, ev.month, ev.day) : undefined}
                    title={`${ev.month}/${ev.day}（${ev.shiftLabel}）`}
                    className={`px-1 rounded bg-slate-100 border border-slate-300 font-bold ${
                      isHighlightedEvent(ev) ? 'ring-1 ring-indigo-500' : ''
                    } ${canJumpDate ? 'cursor-pointer hover:ring-1 hover:ring-blue-400 transition' : ''}`}
                  >
                    {formatSpecialDate(ev)}
                  </span>
                ))
              ) : (
                <span className="text-gray-300">-</span>
              )}
              <span className="ml-auto text-[9px] text-gray-500 font-bold">
                積立残 {formatLeaveDays(st.remAccumulated)}/{formatLeaveDays(entry.accumulated)}
              </span>
            </div>
          </div>
          <div className="col-span-4 flex items-stretch">
            <div className="w-[42px] shrink-0 bg-amber-50 border-r border-gray-700 font-bold text-red-700 flex items-center justify-center px-1 py-0.5">
              リフレ
            </div>
            <div className="flex-1 px-1 py-0.5 flex items-center flex-wrap gap-1">
              {refreshList.length > 0 ? (
                refreshList.map((ev, idx) => (
                  <span
                    key={idx}
                    onClick={canJumpDate ? () => triggerJump(ev.year, ev.month, ev.day) : undefined}
                    title={`${ev.month}/${ev.day}（${ev.shiftLabel}）`}
                    className={`px-1 rounded bg-amber-50 border border-amber-200 font-bold ${
                      isHighlightedEvent(ev) ? 'ring-1 ring-indigo-500' : ''
                    } ${canJumpDate ? 'cursor-pointer hover:ring-1 hover:ring-blue-400 transition' : ''}`}
                  >
                    {formatSpecialDate(ev)}
                  </span>
                ))
              ) : (
                <span className="text-gray-300">-</span>
              )}
              {entry.specialAllowances.refresh !== null && (
                <span className="ml-auto text-[9px] text-gray-500 font-bold">
                  {formatLeaveDays(st.specialCounts.refresh)}/{formatLeaveDays(entry.specialAllowances.refresh)}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* フッター集計サマリー */}
      <div
        className={`${isTriplePrint ? 'mt-0.5 text-[7.5px]' : compactForPrint ? 'mt-1 text-[8.5px]' : 'mt-1 text-[10.5px]'} flex flex-wrap items-center justify-between gap-2 text-gray-700`}
      >
        <div className="flex items-center gap-2.5 flex-wrap">
          <span>
            年度取得計: <strong>{formatLeaveDays(st.paidUsedTotal)}日</strong>
            {entry.initialUsedAdjustment > 0 && (
              <span className="text-gray-500">
                （シフト{formatLeaveDays(st.paidUsedFromSchedules)}＋期初調整{formatLeaveDays(entry.initialUsedAdjustment)}）
              </span>
            )}
          </span>
          <span>
            前年度残: <strong>{formatLeaveDays(st.remCarryOver)}/{formatLeaveDays(entry.carryOver)}</strong>
          </span>
          <span>
            今年度残: <strong>{formatLeaveDays(st.remGranted)}/{formatLeaveDays(entry.granted)}</strong>
          </span>
          <span>
            総残: <strong>{formatLeaveDays(st.grandRem)}/{formatLeaveDays(st.grandTotal)}</strong>
          </span>
        </div>
        {entry.note && <span className="text-gray-500 truncate max-w-[220px]">備考: {entry.note}</span>}
      </div>
    </div>
  );
}
