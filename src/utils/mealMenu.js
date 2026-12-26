/**
 * 職員食事表 献立メニュー（君津：昼・夕 / 木更津：昼）のPDF解析プロンプト・JSON正規化・表示整形ユーティリティ
 * - 既存のシフト・食事注文データとは完全分離し、軽量なテキストJSONのみを扱う
 */

export const MEAL_MENU_FACILITY_META = {
  kimitsu: {
    id: 'kimitsu',
    label: '君津',
    fullLabel: '玄々堂君津病院',
    hasDinner: true,
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
    lunchTagClass: 'bg-blue-100 text-blue-800 border-blue-200',
    dinnerTagClass: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  },
  kisarazu: {
    id: 'kisarazu',
    label: '木更津',
    fullLabel: '木更津（木クリ）',
    hasDinner: false,
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    lunchTagClass: 'bg-amber-100 text-amber-800 border-amber-200',
    dinnerTagClass: 'bg-amber-100 text-amber-800 border-amber-200',
  },
};

export const MAX_MENU_PDF_BYTES = 15 * 1024 * 1024; // 15MB

const cleanText = (v) =>
  String(v ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u3000\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const normalizeItemsArray = (rawItems) => {
  if (Array.isArray(rawItems)) {
    return rawItems.map((x) => cleanText(x)).filter(Boolean);
  }
  if (typeof rawItems === 'string') {
    return rawItems
      .split(/\r?\n/)
      .map((x) => cleanText(x))
      .filter(Boolean);
  }
  return [];
};

const normalizeNutrition = (rawNut) => {
  if (!rawNut || typeof rawNut !== 'object') return {};
  const out = {};
  const energy = cleanText(rawNut.energy || rawNut.kcal || '');
  const protein = cleanText(rawNut.protein || '');
  const fat = cleanText(rawNut.fat || '');
  const salt = cleanText(rawNut.salt || '');
  if (energy) out.energy = energy;
  if (protein) out.protein = protein;
  if (fat) out.fat = fat;
  if (salt) out.salt = salt;
  return out;
};

const normalizeMealEntry = (rawEntry) => {
  if (!rawEntry || typeof rawEntry !== 'object') return null;
  const items = normalizeItemsArray(rawEntry.items);
  const nutrition = normalizeNutrition(rawEntry.nutrition);
  if (items.length === 0 && Object.keys(nutrition).length === 0) return null;
  return {
    items,
    ...(Object.keys(nutrition).length > 0 ? { nutrition } : {}),
  };
};

/**
 * 1施設分の献立データ（days: { "1": { lunch, dinner? } }）を正規化
 */
export const normalizeFacilityMenuData = (raw, facility = 'kimitsu') => {
  if (!raw || typeof raw !== 'object') return null;
  const allowDinner = facility === 'kimitsu';
  const rawDays = raw.days && typeof raw.days === 'object' ? raw.days : {};
  const days = {};

  Object.entries(rawDays).forEach(([k, val]) => {
    const dayNum = Number(k);
    if (!Number.isInteger(dayNum) || dayNum < 1 || dayNum > 31) return;
    if (!val || typeof val !== 'object') return;
    const lunch = normalizeMealEntry(val.lunch);
    const dinner = allowDinner ? normalizeMealEntry(val.dinner) : null;
    if (!lunch && !dinner) return;
    days[String(dayNum)] = {
      ...(lunch ? { lunch } : {}),
      ...(dinner ? { dinner } : {}),
    };
  });

  return {
    fileName: cleanText(raw.fileName || ''),
    uploadedAt: String(raw.uploadedAt || ''),
    days,
  };
};

/**
 * Gemini API へ送る PDF 献立抽出プロンプトを生成
 */
export const buildMealMenuPdfPrompt = ({ facility = 'kimitsu', targetYear, targetMonth }) => {
  const isKimitsu = facility === 'kimitsu';
  const layoutGuide = isKimitsu
    ? [
        'このPDFは「玄々堂君津病院 職員食 予定献立表」です。',
        '表は左右2段構成（左側が1日〜15日、右側が16日〜31日）で、各日に「昼食」と「夕食」の2食分のメニュー品目と栄養価（エネルギー、たんぱく質、脂質、食塩）が記載されています。',
        '各日について lunch（昼食）と dinner（夕食）を両方抽出してください。',
      ].join('\n')
    : [
        'このPDFは「木更津 職員予定献立表」です。',
        '表は月曜〜土曜のカレンダー形式（日曜なし）で、各日に「昼」のメニュー品目と栄養価（エネルギー、食塩）が記載されています。',
        '各日について lunch（昼食）を抽出してください（dinner は不要）。休診や記載のない日は days に含めないでください。',
      ].join('\n');

  const schemaExample = isKimitsu
    ? `{
  "year": ${targetYear || 2027},
  "month": ${targetMonth || 1},
  "days": {
    "1": {
      "lunch": {
        "items": ["刺身盛り", "伊達巻・蒲鉾", "筑前煮", "清汁", "上生菓子"],
        "nutrition": { "energy": "785kcal", "protein": "32g", "fat": "9.3g", "salt": "3.1g" }
      },
      "dinner": {
        "items": ["チキンロール", "焼エビ・さつま芋煮", "ホウレン草の白和え", "みそ汁", "デザート"],
        "nutrition": { "energy": "711kcal", "protein": "33g", "fat": "13g", "salt": "2.2g" }
      }
    }
  }
}`
    : `{
  "year": ${targetYear || 2027},
  "month": ${targetMonth || 1},
  "days": {
    "1": {
      "lunch": {
        "items": ["五穀ごはん", "カレイ西京焼き", "海老芋と梅人参の含め煮", "花麩の清汁", "干支饅頭（羊）"],
        "nutrition": { "energy": "887kcal", "salt": "2.9g" }
      }
    }
  }
}`;

  return [
    layoutGuide,
    '',
    '【抽出ルール】',
    '1. 必ず純粋なJSONのみを出力してください（説明文やマークダウンは不要）。',
    '2. PDFヘッダーに記載されている年(year)・月(month)を数値で出力してください（読み取れない場合は null）。',
    '3. days のキーは日付の数値文字列（"1"〜"31"）にしてください。',
    '4. items は記載順（1行目がメイン料理になるように）の配列にし、半角カタカナ（例: ｴﾋﾞ, ｶﾚｲ, ﾊﾞﾀｰ）は読みやすい全角カタカナに整えてください。',
    '5. nutrition は記載されている項目のみ "785kcal", "32g", "9.3g", "3.1g" のように単位付きで出力してください。',
    '',
    '【出力JSON形式の例】',
    schemaExample,
  ].join('\n');
};

/**
 * Gemini の応答テキストから献立JSONを安全に抽出・正規化
 */
export const parseMealMenuAiResponse = (rawText, facility = 'kimitsu') => {
  const text = String(rawText || '').trim();
  if (!text) {
    throw new Error('AIから応答が返りませんでした。');
  }
  if (text.startsWith('⚠️')) {
    throw new Error(text.replace(/^⚠️\s*/, ''));
  }

  // ```json ... ``` や前後の余分な文字を除去して最初の { ... } をパース
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : text;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace < 0 || lastBrace <= firstBrace) {
    throw new Error('PDFから献立JSONを読み取れませんでした。もう一度お試しください。');
  }

  let parsed;
  try {
    parsed = JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
  } catch {
    throw new Error('AIの読み取り結果の解析（JSON変換）に失敗しました。');
  }

  const normalized = normalizeFacilityMenuData(parsed, facility);
  const dayCount = Object.keys(normalized?.days || {}).length;
  if (dayCount === 0) {
    throw new Error('PDFから日付ごとの献立を1件も抽出できませんでした。正しい献立PDFか確認してください。');
  }

  const detectedYear = Number.isInteger(Number(parsed?.year)) && Number(parsed.year) >= 2000 ? Number(parsed.year) : null;
  const detectedMonth =
    Number.isInteger(Number(parsed?.month)) && Number(parsed.month) >= 1 && Number(parsed.month) <= 12
      ? Number(parsed.month)
      : null;

  return {
    detectedYear,
    detectedMonth,
    dayCount,
    days: normalized.days,
  };
};

/**
 * 栄養価オブジェクトを1行の見やすい文字列に整形
 */
export const formatNutritionLine = (nutrition) => {
  if (!nutrition || typeof nutrition !== 'object') return '';
  const parts = [];
  if (nutrition.energy) parts.push(`エネルギー ${nutrition.energy}`);
  if (nutrition.protein) parts.push(`たんぱく質 ${nutrition.protein}`);
  if (nutrition.fat) parts.push(`脂質 ${nutrition.fat}`);
  if (nutrition.salt) parts.push(`食塩 ${nutrition.salt}`);
  return parts.join(' / ');
};

/**
 * 指定日の君津（昼・夕）・木更津（昼）献立サマリーを取得
 */
export const getDayMenuSummary = (mealMenuDoc, day) => {
  const dKey = String(Number(day));
  const kimDay = mealMenuDoc?.kimitsu?.days?.[dKey] || null;
  const kisDay = mealMenuDoc?.kisarazu?.days?.[dKey] || null;

  const toSlotInfo = (entry) => {
    if (!entry || !Array.isArray(entry.items) || entry.items.length === 0) return null;
    return {
      mainDish: entry.items[0] || '',
      items: entry.items,
      nutrition: entry.nutrition || {},
      nutritionText: formatNutritionLine(entry.nutrition),
    };
  };

  const kimitsuLunch = toSlotInfo(kimDay?.lunch);
  const kimitsuDinner = toSlotInfo(kimDay?.dinner);
  const kisarazuLunch = toSlotInfo(kisDay?.lunch);

  return {
    hasAny: Boolean(kimitsuLunch || kimitsuDinner || kisarazuLunch),
    kimitsuLunch,
    kimitsuDinner,
    kisarazuLunch,
  };
};

/**
 * 指定日のメニューをツールチップ用テキスト（PCホバー用）へ整形
 */
export const buildDayMenuTooltipText = (summary, month, day) => {
  if (!summary || !summary.hasAny) return '';
  const blocks = [`【${month}/${day} の献立（クリックで詳細）】`];
  if (summary.kimitsuLunch) {
    blocks.push(
      `■ 君津 昼食: ${summary.kimitsuLunch.items.join(' / ')}` +
        (summary.kimitsuLunch.nutritionText ? `\n  (${summary.kimitsuLunch.nutritionText})` : '')
    );
  }
  if (summary.kimitsuDinner) {
    blocks.push(
      `■ 君津 夕食: ${summary.kimitsuDinner.items.join(' / ')}` +
        (summary.kimitsuDinner.nutritionText ? `\n  (${summary.kimitsuDinner.nutritionText})` : '')
    );
  }
  if (summary.kisarazuLunch) {
    blocks.push(
      `■ 木更津 昼食: ${summary.kisarazuLunch.items.join(' / ')}` +
        (summary.kisarazuLunch.nutritionText ? `\n  (${summary.kisarazuLunch.nutritionText})` : '')
    );
  }
  return blocks.join('\n');
};

/**
 * ブラウザ上の File オブジェクトを Base64 文字列へ変換（上限サイズチェック付き）
 */
export const readPdfFileAsBase64 = (file) =>
  new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('PDFファイルが選択されていません。'));
      return;
    }
    if (file.size > MAX_MENU_PDF_BYTES) {
      reject(new Error('PDFファイルサイズが大きすぎます（15MB以下にしてください）。'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      if (commaIdx < 0) {
        reject(new Error('PDFの読み込みに失敗しました。'));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.onerror = () => reject(new Error('PDFファイルの読み込み中にエラーが発生しました。'));
    reader.readAsDataURL(file);
  });
