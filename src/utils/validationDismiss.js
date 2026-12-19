// 検算の確認済（除外）チェックのキー生成・互換判定・トグルパッチ計算ヘルパー
// ・旧形式（日単位: headcount::day / skill::day）と新形式（項目単位: headcount::day::code / skill::day::...）の両立を保証

export const buildHeadcountDayLegacyKey = (day) => `headcount::${day}`;

export const buildHeadcountItemKey = (day, code) => `headcount::${day}::${code}`;

export const buildSkillDayLegacyKey = (day) => `skill::${day}`;

export const buildSkillItemKey = (day, item) =>
  `skill::${day}::${item?.catId || ''}::${item?.skillKey || ''}::${item?.catLabel || ''}::${item?.skillLabel || ''}`;

export const isHeadcountItemDismissed = (dismissedMap, day, code) => {
  if (!dismissedMap || typeof dismissedMap !== 'object') return false;
  return Boolean(
    dismissedMap[buildHeadcountItemKey(day, code)] ||
    dismissedMap[buildHeadcountDayLegacyKey(day)]
  );
};

export const isSkillItemDismissed = (dismissedMap, day, item) => {
  if (!dismissedMap || typeof dismissedMap !== 'object' || !item) return false;
  return Boolean(
    dismissedMap[buildSkillItemKey(day, item)] ||
    dismissedMap[buildSkillDayLegacyKey(day)]
  );
};

/**
 * 個別項目の確認済トグル後のマップと Firestore 部分更新用差分（{ key, value: true | null }[]）を計算
 * 旧日単位キーが ON だった状態で個別1項目を OFF にした場合は、他項目を個別キーへ展開して保持する
 */
export const computeToggleDismissItem = (currentMap, { itemKey, legacyDayKey = '', siblingItemKeys = [] }) => {
  const prev = currentMap && typeof currentMap === 'object' ? currentMap : {};
  const next = { ...prev };
  const changes = [];
  const currentlyDismissed = Boolean(prev[itemKey] || (legacyDayKey && prev[legacyDayKey]));

  if (legacyDayKey && prev[legacyDayKey]) {
    delete next[legacyDayKey];
    changes.push({ key: legacyDayKey, value: null });
    siblingItemKeys.forEach((sibKey) => {
      if (sibKey && sibKey !== itemKey && !next[sibKey]) {
        next[sibKey] = true;
        changes.push({ key: sibKey, value: true });
      }
    });
    if (next[itemKey]) {
      delete next[itemKey];
      changes.push({ key: itemKey, value: null });
    }
    return { nextMap: next, changes };
  }

  if (currentlyDismissed) {
    delete next[itemKey];
    changes.push({ key: itemKey, value: null });
  } else {
    next[itemKey] = true;
    changes.push({ key: itemKey, value: true });
  }
  return { nextMap: next, changes };
};

/**
 * 日単位一括チェック（その日の全項目をまとめて ON / すべて確認済ならまとめて OFF）の差分を計算
 */
export const computeToggleDismissDayGroup = (currentMap, { legacyDayKey = '', itemKeys = [] }) => {
  const prev = currentMap && typeof currentMap === 'object' ? currentMap : {};
  const next = { ...prev };
  const changes = [];
  const validKeys = Array.from(new Set((itemKeys || []).filter(Boolean)));
  if (validKeys.length === 0) return { nextMap: next, changes };

  const allDismissed = validKeys.every((k) => Boolean(prev[k] || (legacyDayKey && prev[legacyDayKey])));

  if (legacyDayKey && prev[legacyDayKey]) {
    delete next[legacyDayKey];
    changes.push({ key: legacyDayKey, value: null });
  }

  if (allDismissed) {
    validKeys.forEach((k) => {
      if (next[k]) {
        delete next[k];
        changes.push({ key: k, value: null });
      }
    });
  } else {
    validKeys.forEach((k) => {
      if (!next[k]) {
        next[k] = true;
        changes.push({ key: k, value: true });
      }
    });
  }
  return { nextMap: next, changes };
};
