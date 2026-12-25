// The document pane: one page at a time, the page map, and marked passages.

import { drawPage, drawText, findPassage } from "./pdf.js";

const $ = id => document.getElementById(id);

export class Reader {
  constructor() {
    this.pdf = null;
    this.page = 1;
    this.token = 0; // guards against a slow page arriving after a newer one
    $("prev").addEventListener("click", () => this.show(this.page - 1));
    $("next").addEventListener("click", () => this.show(this.page + 1));
    $("docScroll").addEventListener("keydown", event => {
      const step = { ArrowLeft: -1, PageUp: -1, ArrowRight: 1, PageDown: 1 }[event.key];
      if (!step) return;
      event.preventDefault();
      this.show(this.page + step);
    });

    let width = 0;
    new ResizeObserver(([entry]) => {
      const now = Math.round(entry.contentRect.width);
      if (!this.pdf || !now || Math.abs(now - width) < 8) return;
      width = now;
      clearTimeout(this.resizing);
      this.resizing = setTimeout(() => this.show(this.page, this.claim, { still: true }), 120);
    }).observe($("docScroll"));
  }

  open(pdf) {
    this.pdf = pdf;
    this.claim = "";
    this.buildMap();
    this.show(1);
  }

  close() {
    this.token++;
    this.pdf?.loadingTask.destroy();
    this.pdf = null;
    $("sheet").replaceChildren();
    $("map").replaceChildren();
  }

  buildMap() {
    $("map").replaceChildren(...Array.from({ length: this.pdf.numPages }, (_, i) => {
      const tick = document.createElement("button");
      tick.type = "button";
      tick.setAttribute("aria-label", `Page ${i + 1}`);
      tick.dataset.page = i + 1;
      tick.style.setProperty("--at", (i / Math.max(1, this.pdf.numPages - 1)).toFixed(3));
      tick.addEventListener("click", () => this.show(i + 1));
      return tick;
    }));
    $("map").classList.toggle("dense", this.pdf.numPages > 60);
  }

  setScanning(on) {
    $("map").classList.toggle("scanning", on);
  }

  /** Lights the pages an answer cites. */
  setCited(pages) {
    for (const tick of $("map").children) {
      tick.classList.toggle("cited", pages.includes(Number(tick.dataset.page)));
    }
  }

  async show(number, claim = "", { still = false } = {}) {
    if (!this.pdf || number < 1 || number > this.pdf.numPages) return;
    const token = ++this.token;
    const direction = Math.sign(number - this.page);
    this.page = number;
    this.claim = claim;

    $("pageLabel").textContent = `${number} of ${this.pdf.numPages}`;
    $("prev").disabled = number === 1;
    $("next").disabled = number === this.pdf.numPages;
    $("docNote").textContent = "";
    for (const tick of $("map").children) {
      const here = Number(tick.dataset.page) === number;
      tick.classList.toggle("here", here);
      if (here) tick.setAttribute("aria-current", "page");
      else tick.removeAttribute("aria-current");
    }

    const scroll = $("docScroll");
    const style = getComputedStyle(scroll);
    const room = scroll.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    if (room <= 0) return; // the pane is hidden on narrow screens; it redraws when shown

    const { canvas, page, viewport } = await drawPage(this.pdf, number, Math.min(room, 900));
    if (token !== this.token) return;

    const sheet = $("sheet");
    sheet.style.width = `${viewport.width}px`;
    sheet.style.height = `${viewport.height}px`;
    sheet.replaceChildren(canvas);
    if (!still) {
      scroll.scrollTop = 0;
      sheet.style.setProperty("--from", `${direction * 46}px`);
      sheet.classList.remove("turning");
      void sheet.offsetWidth;
      sheet.classList.add("turning");
    }

    const [text, boxes] = await Promise.all([
      drawText(page, viewport),
      claim ? findPassage(page, viewport, claim) : [],
    ]);
    if (token !== this.token) return;
    boxes.forEach((box, n) => {
      const mark = document.createElement("i");
      mark.className = "mark";
      for (const side in box) mark.style[side] = `${box[side]}px`;
      mark.style.setProperty("--n", n);
      sheet.append(mark);
    });
    sheet.append(text);

    if (!claim) return;
    $("docNote").textContent = boxes.length ? "Closest passage marked" : "No single passage stands out here";
    if (boxes.length) {
      const top = sheet.offsetTop + boxes[0].top - scroll.clientHeight * 0.3;
      scroll.scrollTo({ top, behavior: still ? "auto" : "smooth" });
    }
  }
}
