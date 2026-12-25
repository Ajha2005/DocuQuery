// Turns a model's answer into page elements, with its page citations live.
// Everything is built with textContent, so nothing in an answer runs as HTML.

const CITATION = /[[【(]\s*(?:pages?|pp?\.)\s*\d[^\]】)]*[\]】)]/gi;
const INLINE = /\*\*(.+?)\*\*|`([^`]+)`|(?<![\w*])\*([^*\s][^*]*?)\*(?![\w*])/g;

export function citedPages(answer, pageCount) {
  const pages = new Set();
  for (const [citation] of answer.matchAll(CITATION)) {
    for (const page of pagesIn(citation, pageCount)) pages.add(page);
  }
  return [...pages];
}

function pagesIn(citation, pageCount) {
  const pages = new Set();
  for (const [, from, to] of citation.matchAll(/(\d+)(?:\s*[-–‑]\s*(\d+))?/g)) {
    const last = Math.min(Number(to || from), Number(from) + 20);
    for (let page = Number(from); page <= last; page++) {
      if (page >= 1 && page <= pageCount) pages.add(page);
    }
  }
  return [...pages];
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function addStyled(parent, text) {
  let at = 0;
  for (const match of text.matchAll(INLINE)) {
    parent.append(text.slice(at, match.index));
    const [whole, bold, code, italic] = match;
    parent.append(element(bold ? "strong" : code ? "code" : "em", "", bold || code || italic));
    at = match.index + whole.length;
  }
  parent.append(text.slice(at));
}

export function renderAnswer(answer, pageCount, onCite) {
  const root = element("div", "answer");
  const claims = new Map(); // page -> the first claim that cites it

  function inline(parent, text) {
    let at = 0;
    let claim = "";
    for (const match of text.matchAll(CITATION)) {
      const before = text.slice(at, match.index);
      if (before.trim()) claim = before;
      addStyled(parent, before.replace(/\s+$/, "\u00a0"));
      // The claim is the sentence just before the citation.
      const sentence = claim.trim().split(/(?<=[.!?])\s+(?=\S{3})/).at(-1);
      for (const page of pagesIn(match[0], pageCount)) {
        if (!claims.has(page)) claims.set(page, sentence);
        const chip = element("button", "cite", String(page));
        chip.type = "button";
        chip.setAttribute("aria-label", `Show page ${page}`);
        chip.addEventListener("click", () => onCite(page, sentence));
        parent.append(chip);
      }
      at = match.index + match[0].length;
    }
    addStyled(parent, text.slice(at));
  }

  const lines = answer.replace(/<br\s*\/?>/gi, " ").split("\n");
  let paragraph = null;
  let list = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const bullet = line.match(/^[-*•]\s+(.*)/);
    const numbered = line.match(/^(\d+)[.)]\s+(.*)/);
    const heading = line.match(/^#{1,6}\s+(.*)/);

    if (line.startsWith("|") && /^\|?[\s:|-]+\|?$/.test(lines[i + 1]?.trim() || "")) {
      const rows = [];
      for (; lines[i]?.trim().startsWith("|"); i++) rows.push(lines[i].trim());
      i--;
      root.append(table(rows, inline));
      paragraph = list = null;
    } else if (bullet || numbered) {
      const tag = bullet ? "UL" : "OL";
      if (list?.tagName !== tag) {
        list = element(tag);
        if (numbered) list.start = Number(numbered[1]);
        root.append(list);
      }
      const item = element("li");
      inline(item, bullet ? bullet[1] : numbered[2]);
      list.append(item);
      paragraph = null;
    } else if (heading) {
      const node = element("h3");
      inline(node, heading[1]);
      root.append(node);
      paragraph = list = null;
    } else if (!line) {
      paragraph = null;
    } else {
      list = null;
      if (paragraph) paragraph.append(" ");
      else root.append(paragraph = element("p"));
      inline(paragraph, line);
    }
  }
  return { root, claims };
}

function table(rows, inline) {
  const wrap = element("div", "table");
  const node = element("table");
  rows.forEach((row, index) => {
    if (index === 1) return; // the |---| line
    const tr = element("tr");
    for (const cell of row.replace(/^\||\|$/g, "").split("|")) {
      const td = element(index === 0 ? "th" : "td");
      inline(td, cell.trim());
      tr.append(td);
    }
    node.append(tr);
  });
  wrap.append(node);
  return wrap;
}
