// AI自動作成時の「週3回の3クール」回避（原則 週2回までのソフト制限＋自動ならしスワップ）ユーティリティ

export const SOFT_WEEKLY_COOL3_MAX = 2;

/**
 * 営業週配列（operatingWeeks: number[][]）から 日付 -> 週インデックス のマップを生成
 */
export const buildDayToWeekIndexMap = (operatingWeeks = []) => {
  const map = {};
  operatingWeeks.forEach((wDays, wIdx) => {
    (wDays || []).forEach((d) => {
      map[d] = wIdx;
    });
  });
  return map;
};

/**
 * 指定スタッフの特定週（月〜土）における3クール回数をカウント（第1週が月またぎ週の場合は前月末同週の3クール回数も合算）
 */
export const countStaffWeekCool3 = ({
  staffId,
  weekIndex,
  operatingWeeks = [],
  shiftsMap = {},
  cool3Set,
  prevMonthCarryOver = null,
}) => {
  if (weekIndex === undefined || weekIndex === null || weekIndex < 0 || !operatingWeeks[weekIndex]) {
    return 0;
  }
  const prevCnt =
    weekIndex === 0 && prevMonthCarryOver?.hasStraddlingWeek
      ? Number(prevMonthCarryOver?.byStaff?.[staffId]?.prevWeekCool3Count || 0)
      : 0;
  let curCnt = 0;
  const staffShifts = shiftsMap?.[staffId] || {};
  operatingWeeks[weekIndex].forEach((wd) => {
    const c = staffShifts[wd];
    if (c && cool3Set.has(c)) curCnt++;
  });
  return prevCnt + curCnt;
};

/**
 * 週2回以下（softWeeklyMax以下）を守ったまま、このスタッフにあと1回以上3クールを追加できる余地があるか判定
 * （祝日・有休が多い月で全稼働週が既に週2回または連続不可に達している場合、AI自動手直しが無理に週3回へ押し戻すのを防ぐ）
 */
export const hasRoomForCool3UnderWeeklyCap = ({
  staff,
  operatingWeeks = [],
  shiftsMap = {},
  cool3Codes = [],
  cool3Set,
  prevMonthCarryOver = null,
  isCellEditableFn,
  isWorkCodeFn,
  canTakeCool3OnDayFn,
  softWeeklyMax = SOFT_WEEKLY_COOL3_MAX,
}) => {
  if (!staff || staff.excludeFromAi || cool3Codes.length === 0) return false;
  for (let wIdx = 0; wIdx < operatingWeeks.length; wIdx++) {
    const wkCnt = countStaffWeekCool3({
      staffId: staff.id,
      weekIndex: wIdx,
      operatingWeeks,
      shiftsMap,
      cool3Set,
      prevMonthCarryOver,
    });
    if (wkCnt >= softWeeklyMax) continue;
    const wDays = operatingWeeks[wIdx] || [];
    for (const d of wDays) {
      if (!isCellEditableFn(staff, d)) continue;
      const curCode = shiftsMap?.[staff.id]?.[d];
      if (!curCode || !isWorkCodeFn(curCode) || cool3Set.has(curCode)) continue;
      if (cool3Codes.some((c3) => canTakeCool3OnDayFn(staff, d, c3))) {
        return true;
      }
    }
  }
  return false;
};

/**
 * 仕上げの「週3回ならしスワップ」＋「別週（週0〜1回）での月間下限リカバリー」パス
 * - 同一日に既に出勤しているスタッフ間の1対1シフト交換のみを行うため、
 *   各シフトの必要人数・Z1半日人数・週休・連勤数・個人希望・班固定は100%不変。
 * - 3クール内リーダー1名以上・木クリリーダー1名以上・施設別必須スキル下限もすべて保護する。
 */
export const smoothExcessWeeklyCool3 = ({
  ns,
  staffList = [],
  operatingWeeks = [],
  cool3Codes = [],
  cool3Set,
  shiftDefs = {},
  categoryDefs = {},
  prevMonthCarryOver = null,
  hasScope = false,
  isEditableFn,
  isWorkCodeFn,
  isHalfWorkCodeFn,
  isShiftAllowedFn,
  canTakeCool3OnDayFn,
  countLeadersOnCodeFn,
  isKikuriCategoryFn,
  getFacilitySkillTargetFn,
  staffSkillKeys = [],
  softWeeklyMax = SOFT_WEEKLY_COOL3_MAX,
}) => {
  let changedCount = 0;
  if (!ns || staffList.length === 0 || operatingWeeks.length === 0 || cool3Codes.length === 0) {
    return 0;
  }

  const dayToWeekIdx = buildDayToWeekIndexMap(operatingWeeks);

  const countMonthCool3 = (staffId) => {
    let cnt = 0;
    operatingWeeks.forEach((wDays) => {
      wDays.forEach((d) => {
        const c = ns[staffId]?.[d];
        if (c && cool3Set.has(c)) cnt++;
      });
    });
    return cnt;
  };

  const countWeekCool3 = (staffId, wIdx) =>
    countStaffWeekCool3({
      staffId,
      weekIndex: wIdx,
      operatingWeeks,
      shiftsMap: ns,
      cool3Set,
      prevMonthCarryOver,
    });

  const countSkillInFacOnDay = (catId, skillKey, d) => {
    let cnt = 0;
    staffList.forEach((st) => {
      const c = ns[st.id]?.[d];
      if (c && shiftDefs[c]?.category === catId && isWorkCodeFn(c) && st.skills?.[skillKey]) {
        cnt++;
      }
    });
    return cnt;
  };

  // c3Holder(現在c3Code) と normalWorker(現在normalCode) を当日dで1対1交換しても
  // 3クール内リーダー・木クリリーダー・各施設の必須スキル最低人数・Z1半日枠を一切崩さないか検証
  const canSafelySwapCool3WithNormal = (c3Holder, c3Code, normalWorker, normalCode, d) => {
    if (!c3Code || !cool3Set.has(c3Code)) return false;
    if (!normalCode || !isWorkCodeFn(normalCode) || cool3Set.has(normalCode)) return false;
    if (isHalfWorkCodeFn && isHalfWorkCodeFn(normalCode)) return false;
    if (!isShiftAllowedFn(c3Holder, normalCode)) return false;
    if (!canTakeCool3OnDayFn(normalWorker, d, c3Code)) return false;

    // 3クール枠内の唯一のリーダーを外す場合は、受け手もリーダー保持者であること
    if (c3Holder.skills?.isLeader && !normalWorker.skills?.isLeader && countLeadersOnCodeFn(c3Code, d) <= 1) {
      return false;
    }

    const facC3 = shiftDefs[c3Code]?.category;
    const facNorm = shiftDefs[normalCode]?.category;
    if (facC3 && facNorm && facC3 !== facNorm) {
      for (const skKey of staffSkillKeys) {
        const hasA = Boolean(c3Holder.skills?.[skKey]);
        const hasB = Boolean(normalWorker.skills?.[skKey]);
        if (hasA === hasB) continue;

        if (hasA && !hasB) {
          const reqA =
            skKey === 'isLeader'
              ? isKikuriCategoryFn(categoryDefs[facC3])
                ? Math.max(1, getFacilitySkillTargetFn(facC3, 'isLeader'))
                : getFacilitySkillTargetFn(facC3, 'isLeader')
              : getFacilitySkillTargetFn(facC3, skKey);
          if (reqA > 0 && countSkillInFacOnDay(facC3, skKey, d) - 1 < reqA) return false;
        } else if (hasB && !hasA) {
          const reqB =
            skKey === 'isLeader'
              ? isKikuriCategoryFn(categoryDefs[facNorm])
                ? Math.max(1, getFacilitySkillTargetFn(facNorm, 'isLeader'))
                : getFacilitySkillTargetFn(facNorm, 'isLeader')
              : getFacilitySkillTargetFn(facNorm, skKey);
          if (reqB > 0 && countSkillInFacOnDay(facNorm, skKey, d) - 1 < reqB) return false;
        }
      }
    }
    return true;
  };

  // ステップA: 週3回以上（> softWeeklyMax）になっているスタッフの3クールを、同日の週0〜1回スタッフへ分散スワップ
  for (let guard = 0; guard < 30; guard++) {
    let didSwap = false;

    for (const overStaff of staffList) {
      if (overStaff.excludeFromAi) continue;

      for (let wIdx = 0; wIdx < operatingWeeks.length; wIdx++) {
        const curWkCnt = countWeekCool3(overStaff.id, wIdx);
        if (curWkCnt <= softWeeklyMax) continue;

        const wDays = operatingWeeks[wIdx];
        const editableC3Days = wDays.filter(
          (d) => isEditableFn(overStaff, d) && ns[overStaff.id]?.[d] && cool3Set.has(ns[overStaff.id][d])
        );
        if (editableC3Days.length === 0) continue;

        let bestCandidate = null;
        for (const d of editableC3Days) {
          const curC3Code = ns[overStaff.id][d];
          const facC3 = shiftDefs[curC3Code]?.category;

          for (const partner of staffList) {
            if (partner.id === overStaff.id || partner.excludeFromAi) continue;
            if (!isEditableFn(partner, d)) continue;
            const pMax = partner.maxCool3 !== undefined && partner.maxCool3 !== null ? Number(partner.maxCool3) : 99;
            if (pMax <= 0) continue;
            const pMonthCnt = countMonthCool3(partner.id);
            if (pMonthCnt >= pMax) continue;
            const pWeekCnt = countWeekCool3(partner.id, wIdx);
            if (pWeekCnt >= softWeeklyMax) continue;

            const partnerCode = ns[partner.id]?.[d];
            if (!canSafelySwapCool3WithNormal(overStaff, curC3Code, partner, partnerCode, d)) continue;

            const sameFac = shiftDefs[partnerCode]?.category === facC3 ? 1 : 0;
            const pMin = Number(partner.minCool3 || 0);
            const pNeedsMin = pMonthCnt < pMin ? 1 : 0;
            const weekRoom = softWeeklyMax - pWeekCnt; // 2 (週0回) > 1 (週1回)
            const monthRem = Math.min(20, pMax - pMonthCnt);
            const score = sameFac * 1000 + pNeedsMin * 500 + weekRoom * 100 + monthRem;

            if (!bestCandidate || score > bestCandidate.score) {
              bestCandidate = { d, curC3Code, partner, partnerCode, score };
            }
          }
        }

        if (bestCandidate) {
          ns[overStaff.id][bestCandidate.d] = bestCandidate.partnerCode;
          ns[bestCandidate.partner.id][bestCandidate.d] = bestCandidate.curC3Code;
          changedCount++;
          didSwap = true;
          break;
        }
      }
      if (didSwap) break;
    }

    if (!didSwap) break;
  }

  // ステップB: ステップAの放出などで月間下限（minCool3）を下回っているスタッフについて、
  // 「週2回未満（0〜1回）の別週」に余地があれば、月間回数に余裕がある他スタッフから1対1で引き取る
  if (!hasScope) {
    for (let guard = 0; guard < 20; guard++) {
      let recovered = false;

      for (const receiver of staffList) {
        if (receiver.excludeFromAi) continue;
        const minReq = Number(receiver.minCool3 || 0);
        const maxLim = receiver.maxCool3 !== undefined && receiver.maxCool3 !== null ? Number(receiver.maxCool3) : 99;
        if (minReq <= 0) continue;
        const curMonthCnt = countMonthCool3(receiver.id);
        if (curMonthCnt >= minReq || curMonthCnt >= maxLim) continue;

        let bestRecovery = null;
        for (let wIdx = 0; wIdx < operatingWeeks.length; wIdx++) {
          const rWeekCnt = countWeekCool3(receiver.id, wIdx);
          if (rWeekCnt >= softWeeklyMax) continue;

          for (const d of operatingWeeks[wIdx]) {
            if (!isEditableFn(receiver, d)) continue;
            const rCurCode = ns[receiver.id]?.[d];
            if (!rCurCode || !isWorkCodeFn(rCurCode) || cool3Set.has(rCurCode)) continue;
            if (isHalfWorkCodeFn && isHalfWorkCodeFn(rCurCode)) continue;
            const rFac = shiftDefs[rCurCode]?.category;

            for (const donor of staffList) {
              if (donor.id === receiver.id || donor.excludeFromAi) continue;
              if (!isEditableFn(donor, d)) continue;
              const dC3Code = ns[donor.id]?.[d];
              if (!dC3Code || !cool3Set.has(dC3Code)) continue;
              const dMonthCnt = countMonthCool3(donor.id);
              const dMin = Number(donor.minCool3 || 0);
              if (dMonthCnt <= dMin) continue;
              if (!canSafelySwapCool3WithNormal(donor, dC3Code, receiver, rCurCode, d)) continue;

              const sameFac = shiftDefs[dC3Code]?.category === rFac ? 1 : 0;
              const dWeekIdx = dayToWeekIdx[d];
              const dWeekCnt = countWeekCool3(donor.id, dWeekIdx);
              const donorSurplus = dMonthCnt - dMin;
              // 受け手が週0回の週を優先、出し手が週2回以上または余剰が多い人を優先
              const score = sameFac * 1000 + (softWeeklyMax - rWeekCnt) * 100 + dWeekCnt * 20 + donorSurplus;
              if (!bestRecovery || score > bestRecovery.score) {
                bestRecovery = { d, donor, dC3Code, rCurCode, score };
              }
            }
          }
        }

        if (bestRecovery) {
          ns[receiver.id][bestRecovery.d] = bestRecovery.dC3Code;
          ns[bestRecovery.donor.id][bestRecovery.d] = bestRecovery.rCurCode;
          changedCount++;
          recovered = true;
          break;
        }
      }

      if (!recovered) break;
    }
  }

  return changedCount;
};
