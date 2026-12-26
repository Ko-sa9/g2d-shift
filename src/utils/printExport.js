// 印刷用紙プリセット（A4 / B4 / A3）と縦横自動フィット計算・高画質PNG出力ユーティリティ

export const PRINT_PAPER_PRESETS = {
  A4: { label: 'A4', shortMm: 210, longMm: 297 },
  B4: { label: 'B4 (JIS)', shortMm: 257, longMm: 364 },
  A3: { label: 'A3', shortMm: 297, longMm: 420 },
};

export const PRINT_MARGIN_MM = 6;
export const PRINT_PX_PER_MM = 96 / 25.4;

/**
 * 指定用紙サイズ・向き・余白とコンテンツ実寸から、1ページにずれなく収まるフィット倍率を算出する。
 * allowUpscale=true の場合は A4→B4/A3 など大きい用紙にも自動で拡大フィットする。
 */
export const computePaperFitMetrics = ({
  paperSize = 'A4',
  orientation = 'portrait',
  marginMm = PRINT_MARGIN_MM,
  contentWidth = 1,
  contentHeight = 1,
  fitMode = 'auto',
  manualScalePercent = 100,
  allowUpscale = true,
  minScale = 0.2,
  maxScale = 2.0,
} = {}) => {
  const preset = PRINT_PAPER_PRESETS[paperSize] || PRINT_PAPER_PRESETS.A4;
  const isLandscape = orientation === 'landscape';
  const widthMm = isLandscape ? preset.longMm : preset.shortMm;
  const heightMm = isLandscape ? preset.shortMm : preset.longMm;
  const safeMarginMm = Math.max(0, Number(marginMm) || 0);

  const widthPx = Math.round(widthMm * PRINT_PX_PER_MM);
  const heightPx = Math.round(heightMm * PRINT_PX_PER_MM);
  const printableWidthPx = Math.max(1, Math.floor((widthMm - safeMarginMm * 2) * PRINT_PX_PER_MM));
  const printableHeightPx = Math.max(1, Math.floor((heightMm - safeMarginMm * 2) * PRINT_PX_PER_MM));

  const safeW = Math.max(1, Number(contentWidth) || 1);
  const safeH = Math.max(1, Number(contentHeight) || 1);
  const fitScaleW = (printableWidthPx - 6) / safeW;
  const fitScaleH = (printableHeightPx - 6) / safeH;
  const rawFit = Math.min(fitScaleW, fitScaleH);
  const upperBound = allowUpscale ? maxScale : 1;
  const autoFitScale = Math.max(minScale, Math.min(upperBound, rawFit));

  const effectiveScale =
    fitMode === 'auto'
      ? autoFitScale
      : Math.max(minScale, Math.min(maxScale, (Number(manualScalePercent) || 100) / 100));

  return {
    paperSize: PRINT_PAPER_PRESETS[paperSize] ? paperSize : 'A4',
    orientation: isLandscape ? 'landscape' : 'portrait',
    label: preset.label,
    marginMm: safeMarginMm,
    widthMm,
    heightMm,
    widthPx,
    heightPx,
    printableWidthPx,
    printableHeightPx,
    autoFitScale,
    effectiveScale,
  };
};

/**
 * ページ内の全CSSルールを収集（@media print は画面スタイル再現のため除外）
 */
const collectDocumentCssText = () => {
  if (typeof document === 'undefined') return '';
  const chunks = [];
  for (const sheet of Array.from(document.styleSheets || [])) {
    try {
      const rules = sheet.cssRules;
      if (!rules) continue;
      for (const rule of Array.from(rules)) {
        // @media print ルールは PNG 画像化時は不要（画面表示用の色・レイアウトをそのまま使う）
        if (typeof CSSMediaRule !== 'undefined' && rule instanceof CSSMediaRule) {
          const mediaText = String(rule.media?.mediaText || '').toLowerCase();
          if (mediaText === 'print') continue;
        }
        chunks.push(rule.cssText);
      }
    } catch {
      // クロスオリジンCSSはスキップ
    }
  }
  return chunks.join('\n');
};

/**
 * SVG/XML 内で安全に使えるファイル名へ正規化
 */
export const sanitizeDownloadFilename = (name, defaultExt = '.png') => {
  const base = String(name || 'schedule')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .trim();
  const safeBase = base || 'schedule';
  if (defaultExt && !safeBase.toLowerCase().endsWith(defaultExt.toLowerCase())) {
    return `${safeBase}${defaultExt}`;
  }
  return safeBase;
};

/**
 * iPhone / iPad / Android などタッチ主体のモバイル端末かどうかを判定
 * （iPhone Safari等では <a download> がファイル画面になり写真保存が煩雑なため、画像直接表示＋長押し保存へ分岐する）
 */
export const isTouchMobileDevice = (nav = typeof navigator !== 'undefined' ? navigator : null) => {
  if (!nav) return false;
  const ua = String(nav.userAgent || '');
  if (/iPhone|iPad|iPod|Android/i.test(ua)) return true;
  // iPadOS デスクトップモード判定
  if (nav.platform === 'MacIntel' && Number(nav.maxTouchPoints) > 1) return true;
  return false;
};

/**
 * 生成済みPNG Blobをブラウザからファイルダウンロードする
 */
export const downloadPngBlob = (blob, filename = 'schedule.png') => {
  if (!blob || typeof document === 'undefined' || typeof URL === 'undefined') return;
  const downloadUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = sanitizeDownloadFilename(filename, '.png');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
  }
};

/**
 * DOM要素を高解像度PNGデータ（Blob / dataUrl）へレンダリングする。
 * 外部ライブラリ非依存で SVG <foreignObject> + Canvas により Tailwind スタイル・SVGアイコン・罫線を鮮明に再現する。
 */
export const renderElementToPngData = async ({
  element,
  filename = 'schedule.png',
  scale = 3,
  backgroundColor = '#ffffff',
  paddingPx = 16,
  maxCanvasDimension = 12000,
  maxCanvasArea = null,
} = {}) => {
  if (!element) {
    throw new Error('画像化する対象要素が見つかりませんでした。');
  }
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    throw new Error('ブラウザ環境でのみ画像出力が可能です。');
  }

  if (document.fonts && document.fonts.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore font ready errors
    }
  }

  const contentW = Math.max(1, Math.ceil(element.offsetWidth || element.scrollWidth || 1));
  const contentH = Math.max(1, Math.ceil(element.offsetHeight || element.scrollHeight || 1));
  const pad = Math.max(0, Math.round(Number(paddingPx) || 0));
  const totalW = contentW + pad * 2;
  const totalH = contentH + pad * 2;

  const isMobile = isTouchMobileDevice();
  const effectiveMaxDim = isMobile ? Math.min(maxCanvasDimension, 4096) : maxCanvasDimension;
  const effectiveMaxArea =
    maxCanvasArea != null ? maxCanvasArea : isMobile ? 16000000 : 100000000;

  const requestedScale = Math.max(1, Number(scale) || 3);
  const scaleByDim = effectiveMaxDim / Math.max(totalW, totalH);
  const scaleByArea = Math.sqrt(effectiveMaxArea / Math.max(1, totalW * totalH));
  const clampedScale = Math.min(requestedScale, scaleByDim, scaleByArea);
  const effectiveScale = Math.max(1, clampedScale);

  const cloned = element.cloneNode(true);
  cloned.style.transform = 'none';
  cloned.style.transformOrigin = 'top left';
  cloned.style.margin = '0';
  cloned.style.width = `${contentW}px`;
  cloned.style.height = `${contentH}px`;

  const bodyStyle = window.getComputedStyle(document.body);
  const fontFamily =
    bodyStyle.fontFamily ||
    '-apple-system, BlinkMacSystemFont, "Hiragino Kaku Gothic ProN", "Yu Gothic", Meiryo, sans-serif';

  const wrapper = document.createElement('div');
  wrapper.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
  wrapper.style.boxSizing = 'border-box';
  wrapper.style.width = `${totalW}px`;
  wrapper.style.height = `${totalH}px`;
  wrapper.style.padding = `${pad}px`;
  wrapper.style.backgroundColor = backgroundColor;
  wrapper.style.fontFamily = fontFamily;
  wrapper.style.color = '#111827';
  wrapper.style.overflow = 'hidden';
  wrapper.appendChild(cloned);

  const cssText = collectDocumentCssText();
  const serializedHtml = new XMLSerializer().serializeToString(wrapper);

  // XML内で問題を起こす制御文字を念のため除去
  const cleanCss = cssText.replace(/\]\]>/g, ']]&gt;');
  const svgMarkup = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}">`,
    `<defs><style type="text/css"><![CDATA[${cleanCss}\n* { -webkit-print-color-adjust: exact; print-color-adjust: exact; }]]></style></defs>`,
    `<rect width="100%" height="100%" fill="${backgroundColor}" />`,
    `<foreignObject x="0" y="0" width="${totalW}" height="${totalH}">${serializedHtml}</foreignObject>`,
    `</svg>`,
  ].join('');

  const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;

  const img = await new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = 'sync';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('高画質画像のレンダリングに失敗しました。'));
    image.src = svgDataUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(totalW * effectiveScale);
  canvas.height = Math.round(totalH * effectiveScale);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas コンテキストの初期化に失敗しました。');
  }

  ctx.fillStyle = backgroundColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.scale(effectiveScale, effectiveScale);
  ctx.drawImage(img, 0, 0, totalW, totalH);

  const safeFilename = sanitizeDownloadFilename(filename, '.png');
  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('PNGデータの生成に失敗しました。'));
    }, 'image/png');
  });

  return {
    blob,
    dataUrl,
    filename: safeFilename,
    width: canvas.width,
    height: canvas.height,
    scale: effectiveScale,
  };
};

/**
 * DOM要素を高解像度PNG（デフォルト3倍解像度・約300dpi相当）として書き出しダウンロードする。
 */
export const exportElementToPng = async (options = {}) => {
  const rendered = await renderElementToPngData(options);
  if (!options.skipDownload) {
    downloadPngBlob(rendered.blob, rendered.filename);
  }
  return rendered;
};
