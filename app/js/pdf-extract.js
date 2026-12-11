// Extract positioned text from a PDF with pdf.js. The pdf.js module is passed in so this
// file works in the browser (vendored build) and in node tests (pdfjs-dist).

export const MAX_PAGES = 30;
export const MAX_BYTES = 15 * 1024 * 1024;

export class PdfError extends Error {
  constructor(code, message, extra = {}) { super(message); this.code = code; Object.assign(this, extra); }
}

/**
 * @param pdfjs   the pdf.js module
 * @param data    Uint8Array of the file
 * @param opts    { password, onProgress(pageDone, pageCount) }
 * @returns { pageCount, items: [{str,x,y,w,h,page}], charCount, emptyPages: number[] }
 */
export async function extractPdfItems(pdfjs, data, { password, onProgress } = {}) {
  let doc, task;
  try {
    task = pdfjs.getDocument({
      data, password,
      isEvalSupported: false, disableFontFace: true, useSystemFonts: false,
      stopAtErrors: false, verbosity: 0,
    });
    doc = await task.promise;
  } catch (e) {
    if (e && e.name === 'PasswordException') {
      throw new PdfError(e.code === 2 ? 'bad_password' : 'needs_password', 'This PDF is password-protected.');
    }
    throw new PdfError('unreadable', 'This file could not be opened as a PDF.');
  }
  const pageCount = doc.numPages;
  if (pageCount > MAX_PAGES) {
    await task.destroy();
    throw new PdfError('too_many_pages', `This PDF has ${pageCount} pages.`, { pageCount });
  }
  const items = [];
  let charCount = 0;
  const emptyPages = [];
  for (let p = 1; p <= pageCount; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    let pageChars = 0;
    for (const it of tc.items) {
      if (typeof it.str !== 'string') continue;
      const t = it.transform;
      // font size from the text matrix; rotated text is ignored (statements are upright)
      const h = Math.hypot(t[2], t[3]) || it.height || 8;
      if (Math.abs(t[1]) > 0.01 * Math.abs(t[0] || 1) && Math.abs(t[0]) < 0.01) continue;
      items.push({ str: it.str, x: t[4], y: t[5], w: it.width, h, page: p });
      pageChars += it.str.replace(/\s/g, '').length;
    }
    if (pageChars < 10) emptyPages.push(p);
    charCount += pageChars;
    page.cleanup();
    if (onProgress) onProgress(p, pageCount);
  }
  await task.destroy();
  return { pageCount, items, charCount, emptyPages };
}

/** No usable text layer: a scan or photo of a statement. */
export function looksScanned({ pageCount, charCount, emptyPages }) {
  return charCount < 40 || emptyPages.length === pageCount;
}
