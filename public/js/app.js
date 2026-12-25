import { addDocument, askDocument } from "./api.js";
import { citedPages, renderAnswer } from "./answer.js";
import { SAMPLE_QUESTIONS, startDemo } from "./demo.js";
import { drawPage, openPdf, pageTexts } from "./pdf.js";
import { Reader } from "./reader.js";
import { listDocs, loadDoc, removeDoc, saveDoc } from "./store.js";

const $ = id => document.getElementById(id);
const SAMPLE_NAME = "How DocuQuery works.pdf";
const STARTERS = [
  "What is this document about?",
  "What are the most important numbers in it?",
  "What does it conclude?",
];

const reader = new Reader();
const wide = matchMedia("(min-width: 900px)");
const calm = matchMedia("(prefers-reduced-motion: reduce)");

let doc = null;       // { id, serverId, name, blob, pages, turns, openedAt, sample }
let busy = false;     // a question is being answered
let visit = 0;        // changes on every navigation, so stale work can stop

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/* ---------- Moving between the home page and a document ---------- */

function setView(view) {
  document.body.dataset.view = view;
  document.body.classList.remove("doc-open");
  $("home").hidden = view !== "home";
  $("reader").hidden = view !== "reader";
  $("barDoc").hidden = view !== "reader";
}

async function route() {
  const id = location.hash.match(/^#\/d\/([\w-]+)$/)?.[1];
  if (id && doc?.id === id) return;
  const mine = ++visit;
  reader.close();
  doc = null;

  if (id) {
    const saved = await loadDoc(id);
    if (mine !== visit) return;
    if (saved) {
      try {
        const pdf = await openPdf(saved.blob);
        if (mine !== visit) return;
        saved.openedAt = Date.now();
        saveDoc(saved);
        enter(saved, pdf);
        if (!saved.serverId) prepare();
        return;
      } catch (error) {
        showProblem(error.message);
      }
    } else {
      showProblem("That document isn’t stored in this browser. Open the PDF again.");
    }
    history.replaceState(null, "", "#");
  }
  document.title = "DocuQuery: ask your PDF, see the page";
  setView("home");
  showRecent();
}

function enter(next, pdf) {
  doc = next;
  setView("reader");
  $("barName").textContent = doc.name;
  $("barPages").textContent = `${doc.pages} ${doc.pages === 1 ? "page" : "pages"}`;
  document.title = `${doc.name} | DocuQuery`;
  history.replaceState(history.state, "", `#/d/${doc.id}`);
  $("turns").replaceChildren();
  if (doc.turns.length) doc.turns.forEach(turn => addTurn(turn, { restored: true }));
  else if (doc.serverId) showStarters();
  $("turns").scrollTop = $("turns").scrollHeight;
  reader.open(pdf);
  reader.setCited(doc.turns.at(-1)?.cited || []);
  setReady(Boolean(doc.serverId));
}

/* ---------- Opening a PDF ---------- */

function showProblem(message) {
  $("homeProblem").textContent = message;
  $("homeProblem").hidden = !message;
}

async function openFile(blob, name, { sample = false, question = "" } = {}) {
  showProblem("");
  if (!/\.pdf$/i.test(name)) {
    showProblem("That isn’t a PDF. DocuQuery can only read PDF files.");
    setView("home");
    return;
  }
  const mine = ++visit;
  document.body.classList.add("opening");
  try {
    const pdf = await openPdf(blob);
    const texts = await pageTexts(pdf);
    if (mine !== visit) return;
    if (texts.join("").replace(/\s/g, "").length < 20) {
      throw new Error("This PDF has no text in it, so it’s probably a scan. Run it through text recognition (OCR) first.");
    }
    reader.close();
    history.pushState(null, "", "#");
    enter({
      id: crypto.randomUUID(), serverId: null, name, blob, pages: pdf.numPages,
      turns: [], openedAt: Date.now(), sample,
    }, pdf);
    await saveDoc(doc);
    if (await prepare(texts) && question) ask(question);
  } catch (error) {
    if (mine !== visit) return;
    setView("home");
    showProblem(error.message);
  } finally {
    document.body.classList.remove("opening");
  }
}

async function openSample(question) {
  const existing = (await listDocs()).find(d => d.sample && d.serverId);
  if (existing) {
    location.hash = `#/d/${existing.id}`;
    return;
  }
  document.body.classList.add("opening");
  try {
    const response = await fetch("/sample.pdf");
    if (!response.ok) throw new Error();
    await openFile(await response.blob(), SAMPLE_NAME, { sample: true, question });
  } catch {
    document.body.classList.remove("opening");
    showProblem("The sample didn’t load. Check your connection and try again.");
  }
}

/** Sends the document to the server so it can be searched. True when ready. */
async function prepare(texts) {
  const mine = visit;
  const target = doc;
  setReady(false);
  $("turns").querySelector(".notice")?.remove();
  const notice = make("div", "notice working");
  notice.append(make("p", "", `Reading ${target.pages === 1 ? "the page" : `all ${target.pages} pages`} so they can be searched`));
  $("turns").append(notice);
  reader.setScanning(true);
  try {
    if (!texts) {
      const pdf = await openPdf(target.blob);
      texts = await pageTexts(pdf);
      pdf.loadingTask.destroy();
    }
    const added = await addDocument(target.blob, target.name, texts);
    target.serverId = added.id;
    await saveDoc(target);
    if (mine !== visit) return false;
    notice.remove();
    if (!target.turns.length) showStarters();
    setReady(true);
    return true;
  } catch (error) {
    if (mine !== visit) return false;
    const retry = make("button", "", "Try again");
    retry.type = "button";
    retry.addEventListener("click", () => prepare(texts));
    notice.className = "notice failed";
    notice.replaceChildren(make("p", "", error.message), retry);
    return false;
  } finally {
    if (mine === visit) reader.setScanning(false);
  }
}

function setReady(ready) {
  $("send").disabled = !ready;
  $("question").disabled = !ready;
  if (ready && wide.matches) $("question").focus({ preventScroll: true });
}

function showStarters() {
  const box = make("div", "starters");
  box.append(make("h2", "", "What do you want to know?"));
  for (const question of doc.sample ? SAMPLE_QUESTIONS : STARTERS) {
    const button = make("button", "", question);
    button.type = "button";
    button.addEventListener("click", () => ask(question));
    box.append(button);
  }
  box.append(make("p", "", "Each question is answered on its own, so ask in full sentences. Questions about a detail work better than questions about the whole document."));
  $("turns").append(box);
}

/* ---------- Asking ---------- */

async function ask(question) {
  question = question.trim();
  if (!question || busy || !doc?.serverId) return;
  busy = true;
  const mine = visit;
  const target = doc;
  $("turns").querySelector(".starters")?.remove();
  $("question").value = "";
  fitQuestion();
  $("send").disabled = true;

  const block = make("article", "turn");
  const waiting = make("p", "waiting", "Searching the pages");
  block.append(make("h2", "asked", question), waiting);
  $("turns").append(block);
  block.scrollIntoView({ block: "start", behavior: calm.matches ? "auto" : "smooth" });
  reader.setCited([]);
  reader.setScanning(true);

  try {
    let result;
    try {
      result = await askDocument(target.serverId, question);
    } catch (error) {
      if (error.status !== 404) throw error;
      // The server no longer has this document, but this browser does.
      waiting.textContent = "Sending the document again";
      const pdf = await openPdf(target.blob);
      const texts = await pageTexts(pdf);
      pdf.loadingTask.destroy();
      target.serverId = (await addDocument(target.blob, target.name, texts)).id;
      result = await askDocument(target.serverId, question);
    }
    const searched = [...new Set(result.sources.map(s => s.page_number))].sort((a, b) => a - b);
    const turn = { question, answer: result.answer || "", searched, cited: citedPages(result.answer || "", target.pages) };
    target.turns.push(turn);
    await saveDoc(target);
    if (mine !== visit) return;
    addTurn(turn, { replace: block });
  } catch (error) {
    if (mine !== visit) return;
    const retry = make("button", "", "Ask again");
    retry.type = "button";
    retry.addEventListener("click", () => { block.remove(); ask(question); });
    const notice = make("div", "notice failed");
    notice.append(make("p", "", error.message), retry);
    waiting.replaceWith(notice);
  } finally {
    busy = false;
    if (mine === visit) {
      reader.setScanning(false);
      setReady(true);
    } else if (doc?.serverId) {
      setReady(true);
    }
  }
}

function addTurn(turn, { restored = false, replace } = {}) {
  const block = make("article", "turn");
  const show = (page, claim) => {
    reader.setCited(turn.cited);
    if (!wide.matches) document.body.classList.add("doc-open");
    reader.show(page, claim || `${turn.question} ${turn.answer}`);
  };
  const { root, claims } = renderAnswer(turn.answer, doc.pages, show);
  block.append(make("h2", "asked", turn.question), root);

  if (turn.cited.length) {
    const evidence = make("div", "evidence");
    turn.cited.forEach((page, n) => {
      const card = make("button", "slip");
      card.type = "button";
      card.style.setProperty("--n", n);
      card.setAttribute("aria-label", `Show page ${page}`);
      card.append(make("span", "slip-page"), make("span", "slip-label", `Page ${page}`));
      card.addEventListener("click", () => show(page, claims.get(page)));
      evidence.append(card);
      drawSlip(card, page, restored ? 0 : n);
    });
    block.append(evidence);
  }
  if (turn.searched.length) {
    const others = turn.searched.filter(page => !turn.cited.includes(page));
    if (others.length) {
      const list = others.join(", ");
      block.append(make("p", "searched", turn.cited.length
        ? `Also read ${others.length === 1 ? "page" : "pages"} ${list}`
        : `Read ${others.length === 1 ? "page" : "pages"} ${list}, but the answer cites none of them`));
    }
  }

  if (replace) replace.replaceWith(block);
  else $("turns").append(block);

  if (!restored) {
    block.classList.add("fresh");
    reader.setCited(turn.cited);
    if (wide.matches && turn.cited.length) reader.show(turn.cited[0], claims.get(turn.cited[0]));
  }
}

/** Draws a small copy of a cited page and deals it out from the document. */
async function drawSlip(card, page, order) {
  await new Promise(requestAnimationFrame); // wait until the card has a place
  if (!reader.pdf) return;
  try {
    const { canvas } = await drawPage(reader.pdf, page, 96);
    card.querySelector(".slip-page").append(canvas);
  } catch {
    return; // the document was closed; the card still works as a label
  }
  if (calm.matches || !wide.matches || !card.closest(".fresh")) return;
  const from = $("sheet").getBoundingClientRect();
  const to = card.getBoundingClientRect();
  card.animate([
    { transform: `translate(${from.left - to.left + from.width * 0.3}px, ${Math.max(from.top, 80) - to.top + 80}px) rotate(9deg) scale(2.4)`, opacity: 0 },
    { opacity: 1, offset: 0.25 },
    { transform: "none", opacity: 1 },
  ], { duration: 760, delay: order * 90, easing: "cubic-bezier(.2,.8,.2,1)", fill: "backwards" });
}

/* ---------- Documents opened before ---------- */

async function showRecent() {
  const docs = await listDocs();
  $("recent").hidden = !docs.length;
  $("recentList").replaceChildren(...docs.map(saved => {
    const item = make("li");
    const link = make("a", "", saved.name);
    link.href = `#/d/${saved.id}`;
    const count = saved.turns.length;
    const detail = make("span", "", count ? `${count} ${count === 1 ? "question" : "questions"}` : "No questions yet");
    const remove = make("button", "", "Remove");
    remove.type = "button";
    remove.title = "Removes it from this browser. Its text stays on the server.";
    remove.setAttribute("aria-label", `Remove ${saved.name} from this browser`);
    remove.addEventListener("click", async () => { await removeDoc(saved.id); showRecent(); });
    item.append(link, detail, remove);
    return item;
  }));
}

/* ---------- Events ---------- */

function fitQuestion() {
  const box = $("question");
  box.style.height = "auto";
  box.style.height = `${Math.min(box.scrollHeight, 160)}px`;
}

$("question").addEventListener("input", fitQuestion);
$("question").addEventListener("keydown", event => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    $("ask").requestSubmit();
  }
});
$("ask").addEventListener("submit", event => {
  event.preventDefault();
  ask($("question").value);
});

$("file").addEventListener("change", event => {
  const [file] = event.target.files;
  event.target.value = "";
  if (file) openFile(file, file.name);
});

let dragDepth = 0;
const hasFiles = event => event.dataTransfer?.types.includes("Files");
const setDragging = on => document.body.classList.toggle("dragging", on);
addEventListener("dragenter", event => { if (hasFiles(event)) { dragDepth++; setDragging(true); } });
addEventListener("dragleave", event => { if (hasFiles(event) && --dragDepth <= 0) { dragDepth = 0; setDragging(false); } });
addEventListener("dragover", event => { if (hasFiles(event)) event.preventDefault(); });
addEventListener("drop", event => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  dragDepth = 0;
  setDragging(false);
  const [file] = event.dataTransfer.files;
  if (file) openFile(file, file.name);
});

$("showDoc").addEventListener("click", () => document.body.classList.add("doc-open"));
$("hideDoc").addEventListener("click", () => document.body.classList.remove("doc-open"));
addEventListener("hashchange", route);
addEventListener("popstate", route);

const demo = startDemo({
  stack: $("stack"),
  label: $("demoQ"),
  isVisible: () => document.body.dataset.view === "home",
});
$("demoAsk").addEventListener("click", () => openSample(demo.currentQuestion()));

route();
