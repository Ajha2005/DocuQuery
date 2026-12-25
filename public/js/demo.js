// The home page example: real questions about the sample PDF, each lifting the
// page that answers it out of the stack and marking the passage.

const PAGES = 6;
const HOLD = 5200;
const DEMO = [
  { question: "Why do the passages overlap?", page: 3, marks: [[0.5373, 0.2842, 0.3513, 0.0231], [0.1036, 0.3112, 0.735, 0.0231]] },
  { question: "Can it read scanned documents?", page: 2, marks: [[0.1932, 0.4092, 0.6883, 0.0231]] },
  { question: "What happens if nothing relevant is found?", page: 5, marks: [[0.1036, 0.3112, 0.7829, 0.0231]] },
  { question: "How does it find the right page?", page: 4, marks: [[0.3726, 0.2401, 0.4927, 0.0231], [0.1036, 0.2671, 0.5325, 0.0231]] },
];

export const SAMPLE_QUESTIONS = DEMO.map(d => d.question);

export function startDemo({ stack, label, isVisible }) {
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const sheets = Array.from({ length: PAGES }, (_, i) => {
    const sheet = document.createElement("div");
    sheet.className = "sheet3d";
    const image = new Image();
    image.src = `/img/sample-${i + 1}.webp`;
    image.alt = "";
    sheet.append(image);
    stack.append(sheet);
    return sheet;
  });

  let current = -1;
  function show(index) {
    current = index;
    const { question, page, marks } = DEMO[index];
    label.textContent = question;
    label.classList.remove("in");
    void label.offsetWidth; // restart the entrance
    label.classList.add("in");

    let depth = 1;
    sheets.forEach((sheet, i) => {
      sheet.querySelectorAll(".mark").forEach(mark => mark.remove());
      const chosen = i === page - 1;
      sheet.classList.toggle("chosen", chosen);
      sheet.style.setProperty("--depth", chosen ? 0 : depth++);
      if (!chosen) return;
      marks.forEach(([left, top, width, height], n) => {
        const mark = document.createElement("i");
        mark.className = "mark";
        mark.style.cssText = `left:${left * 100}%;top:${top * 100}%;width:${width * 100}%;height:${height * 100}%;--n:${n}`;
        sheet.append(mark);
      });
    });
  }

  show(0);
  setInterval(() => {
    if (!still.matches && !document.hidden && isVisible()) show((current + 1) % DEMO.length);
  }, HOLD);

  addEventListener("pointermove", event => {
    if (still.matches || !isVisible() || event.pointerType === "touch") return;
    stack.style.setProperty("--mx", (event.clientX / innerWidth - 0.5).toFixed(3));
    stack.style.setProperty("--my", (event.clientY / innerHeight - 0.5).toFixed(3));
  }, { passive: true });

  return { currentQuestion: () => DEMO[current].question };
}
