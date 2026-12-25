// Opening PDFs, drawing pages, and finding a passage on a page.

import * as pdfjs from "/vendor/pdfjs/pdf.min.mjs";

const VENDOR = "/vendor/pdfjs/";
pdfjs.GlobalWorkerOptions.workerSrc = `${VENDOR}pdf.worker.min.mjs`;

export async function openPdf(blob) {
  const data = new Uint8Array(await blob.arrayBuffer());
  try {
    return await pdfjs.getDocument({
      data,
      cMapUrl: `${VENDOR}cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${VENDOR}standard_fonts/`,
      wasmUrl: `${VENDOR}wasm/`,
    }).promise;
  } catch (error) {
    if (error.name === "PasswordException") {
      throw new Error("This PDF is locked with a password. Save an unlocked copy and open that.");
    }
    throw new Error("This file couldn’t be opened as a PDF. It may be damaged.");
  }
}

export async function pageTexts(pdf) {
  const texts = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const { items } = await (await pdf.getPage(n)).getTextContent();
    texts.push(items.map(i => i.str + (i.hasEOL ? "\n" : "")).join(""));
  }
  return texts;
}

/** Draws a page to fit `width` CSS pixels. Returns the canvas and viewport. */
export async function drawPage(pdf, number, width) {
  const page = await pdf.getPage(number);
  const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
  const ratio = Math.min(window.devicePixelRatio || 1, 2.5);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width * ratio);
  canvas.height = Math.round(viewport.height * ratio);
  const task = page.render({ canvas, viewport, transform: [ratio, 0, 0, ratio, 0, 0] });
  await task.promise;
  return { canvas, page, viewport };
}

/** An invisible layer of real text over the drawing, so it can be selected. */
export async function drawText(page, viewport) {
  const container = document.createElement("div");
  container.className = "textLayer";
  container.style.setProperty("--total-scale-factor", viewport.scale);
  await new pdfjs.TextLayer({
    textContentSource: page.streamTextContent(),
    container,
    viewport,
  }).render();
  return container;
}

const COMMON = new Set(("a an and are as at be been but by can could did do does for from had has have how if in into is it "
  + "its may more most no not of on one only or other our so such than that the their them then there these they this to "
  + "was we were what when where which who why will with would you your page document").split(" "));

function terms(text) {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  return words
    .filter(w => w.length > 1 && !COMMON.has(w))
    .map(w => (w.length > 4 ? w.replace(/(ings?|ed|es|s|ly)$/, "") : w));
}

/**
 * Finds the sentence on a page that best matches a claim, and where it sits.
 * Matching is by shared words, weighted towards words that are rare on the
 * page. Returns boxes in viewport pixels, or [] when nothing matches well.
 */
export async function findPassage(page, viewport, claim) {
  const { items } = await page.getTextContent();
  let text = "";
  const spans = [];
  let height = 0;
  for (const item of items) {
    // A change of type size ends a sentence: headings rarely have a full stop.
    if (item.str.trim()) {
      if (height && Math.abs(item.height - height) > height * 0.12 && text.endsWith(" ")) text += "\n";
      height = item.height;
    }
    if (item.str) spans.push({ item, start: text.length, end: text.length + item.str.length });
    text += item.str + (item.hasEOL ? " " : "");
  }

  const sentences = [];
  const pattern = /[^.!?\n]+(?:[.!?](?!\s|$)[^.!?\n]*)*[.!?]*\s*/g;
  for (const match of text.matchAll(pattern)) {
    sentences.push({ start: match.index, end: match.index + match[0].trimEnd().length, terms: new Set(terms(match[0])) });
  }

  const wanted = new Set(terms(claim));
  if (!wanted.size || !sentences.length) return [];
  const rarity = new Map([...wanted].map(term => {
    const count = sentences.filter(s => s.terms.has(term)).length;
    return [term, count ? Math.log(1 + sentences.length / count) : 0];
  }));

  let best = null;
  let bestScore = 0;
  for (const sentence of sentences) {
    const shared = [...sentence.terms].filter(t => wanted.has(t));
    if (shared.length < Math.min(2, wanted.size)) continue;
    const score = shared.reduce((sum, t) => sum + rarity.get(t), 0) / Math.sqrt(sentence.terms.size + 3);
    if (score > bestScore) [best, bestScore] = [sentence, score];
  }
  if (!best) return [];

  // PDF text has no exact character positions, so estimate within each run.
  const boxes = [];
  for (const { item, start, end } of spans) {
    const from = Math.max(start, best.start);
    const to = Math.min(end, best.end);
    if (from >= to || !item.str.slice(from - start, to - start).trim()) continue;
    const [a, b, , , x, y] = item.transform;
    if (Math.abs(b) > Math.abs(a)) continue; // vertical text
    const perChar = item.width / item.str.length;
    const height = item.height || Math.abs(a);
    const [x0, y0] = viewport.convertToViewportPoint(x + perChar * (from - start), y - height * 0.24);
    const [x1, y1] = viewport.convertToViewportPoint(x + perChar * (to - start), y + height * 0.92);
    const box = { left: Math.min(x0, x1), top: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) };
    const last = boxes.at(-1);
    if (last && Math.abs(last.top - box.top) < box.height * 0.4 && box.left >= last.left) {
      last.width = Math.max(last.width, box.left + box.width - last.left);
    } else {
      boxes.push(box);
    }
  }
  return boxes;
}
