/**
 * Upload page (Project_Specification_TEMP.md §4.1) — the advisor's landing view of the Portfolio Analyzer.
 * Hero with the upload card, a short note on the two reports, "how it works", and supported statements. Holds no parsing logic — it hands the file to onAnalyze.
 *
 * Input:  { onAnalyze({ files: [{ file, password }] }) → Promise,
 *           onFileSelected(file) → Promise<"open" | "password" | "unreadable"> }
 * Flow: choose one or more statements of the same client (e.g. a CAMS + KFintech CAS and an NSDL / CDSL CAS) → a password
 * is asked at once for each protected file → Analyse. Several statements are combined into one portfolio (owner, v2.5).
 * Output: { element, showPasswordField(index), setStatus(text, tone), setBusy(bool) }
 */

import { h } from "../../../design-system/components/dom.js";
import { Icon } from "../../../design-system/components/icons.js";
import { accentAt } from "../../../design-system/tokens.js";

const TRUST = [
  ["lock", "Client data stays on this device"],
  ["shield", "Verified against the statement"],
  ["bolt", "Ready in seconds"],
];

const STEPS = [
  ["upload", "Upload the client's CAS", "Add the statement PDF your client shared with you."],
  ["search", "Every holding is read", "Each fund is captured exactly as printed and keyed by its ISIN."],
  ["shield", "Automatically verified", "Totals are matched against the statement, so you can rely on every number."],
  ["pie", "Review with your client", "Value, gains and allocation in one clear view, ready to discuss."],
];

const SOURCES = ["CAMS", "KFintech", "NSDL", "CDSL"];

/** The two reports the advisor can prepare (chosen after pressing Analyse). */
const REPORTS = [
  {
    variant: "one", cover: ["Portfolio", "Snapshot"], accent: "var(--navy)",
    title: "One-Pager Snapshot Report",
    text: "A one-page factsheet for a quick client conversation.",
    tags: ["1 page", "Holdings & allocation", "Returns & risk"],
  },
  {
    variant: "detail", cover: ["Portfolio Review", "& Recommendation"], accent: "var(--green)",
    title: "Detailed Recommendation Report",
    text: "A complete review with your Invest / Hold / Sell call and a recommended portfolio.",
    tags: ["Full review", "Invest · Hold · Sell", "Recommended portfolio"],
  },
];

/** Statements of one client combined in one run (e.g. CAMS + KFintech, NSDL, CDSL). */
const MAX_STATEMENTS = 5;

export function createUploadScreen({ onAnalyze, onFileSelected }) {
  /** One entry per statement: { file, needsPassword, checking, unreadable, input, passwordField, note, label, row } */
  let entries = [];

  const fileInput = h("input", { type: "file", accept: "application/pdf,.pdf", multiple: true, class: "app-visually-hidden", id: "cas-file" });
  const fileList = h("div", { class: "app-file-list" });
  const status = h("div", { class: "app-status", role: "status", "aria-live": "polite" });
  const buttonLabel = h("span", {}, "Analyse portfolio");
  const analyzeButton = h("button", { class: "ds-btn ds-btn-primary app-analyze", type: "submit", disabled: true }, buttonLabel, Icon("arrowRight", { size: 18 }));
  const dropTitle = h("span", { class: "app-dropzone-title" }, "Drag & drop the client's CAS here");

  const dropzone = h("label", { class: "app-dropzone", for: "cas-file" },
    h("span", { class: "app-dropzone-icon" }, Icon("upload", { size: 26 })),
    dropTitle,
    h("span", { class: "app-dropzone-sub" }, "or ", h("span", { class: "app-link" }, "browse your files"), " · PDF only · one or more statements"),
    // The input lives inside the drop zone: focusing it must never scroll the page.
    fileInput
  );

  const ready = (e) => !e.checking && !e.unreadable && (!e.needsPassword || e.input.value.trim() !== "");
  function updateAnalyzeButton() {
    analyzeButton.disabled = !entries.length || !entries.every(ready);
    buttonLabel.textContent = entries.length > 1 ? `Analyse ${entries.length} statements together` : "Analyse portfolio";
    dropzone.classList.toggle("app-has-file", entries.length > 0);
    dropTitle.textContent = entries.length ? "Add another statement of the same client" : "Drag & drop the client's CAS here";
  }

  function renderList() {
    fileList.replaceChildren(...entries.map((e, i) => {
      e.label.textContent = entries.length > 1 ? `Statement ${i + 1}` : "Statement";
      return e.row;
    }));
    fileList.hidden = entries.length === 0;
    updateAnalyzeButton();
  }

  /** Adds the chosen PDFs (a file already in the list is not added twice) and checks each for a password at once. */
  async function addFiles(list) {
    const files = [...(list ?? [])];
    fileInput.value = "";
    if (!files.length) return;
    const isPdf = (f) => /\.pdf$/i.test(f.name) || f.type === "application/pdf";
    setStatus(files.every(isPdf) ? "" : "Only PDF files can be added. Please choose the client's CAS PDF.", "negative");
    for (const file of files.filter(isPdf)) {
      if (entries.some((e) => e.file.name === file.name && e.file.size === file.size)) continue;
      if (entries.length >= MAX_STATEMENTS) {
        setStatus(`Up to ${MAX_STATEMENTS} statements of one client can be combined. Remove one to add another.`, "negative");
        break;
      }
      const input = h("input", { type: "password", class: "ds-input", autocomplete: "off", placeholder: "Password set by the client, or the client's PAN" });
      const passwordField = h("div", { class: "app-password", hidden: true },
        h("label", { class: "ds-label" }, Icon("lock", { size: 14 }), " This statement is password-protected"), input);
      const note = h("span", { class: "app-file-note" });
      const label = h("span", { class: "app-file-label" });
      const remove = h("button", { class: "ds-btn app-clear", type: "button" }, "Remove");
      const entry = { file, needsPassword: false, checking: true, unreadable: false, input, passwordField, note, label };
      entry.row = h("div", { class: "app-file-entry" },
        h("div", { class: "app-file-row" },
          h("div", { class: "app-file-chip" }, Icon("file", { size: 18 }), h("span", { class: "app-file-text" }, label, h("span", { class: "app-file-name" }, file.name), note)),
          remove),
        passwordField);
      input.addEventListener("input", updateAnalyzeButton);
      remove.addEventListener("click", () => { entries = entries.filter((x) => x !== entry); setStatus(""); renderList(); });
      entries.push(entry);
      renderList();
      note.textContent = "Checking…";
      const access = onFileSelected ? await onFileSelected(file) : "open";
      entry.checking = false;
      note.textContent = "";
      if (access === "password") {
        entry.needsPassword = true;
        passwordField.hidden = false;
        input.focus();
        setStatus("A statement is password-protected. Enter its password, then press Analyse.", "info");
      } else if (access === "unreadable") {
        entry.unreadable = true;
        note.textContent = "Could not be opened — remove it and choose the original CAS PDF.";
        setStatus("A file could not be opened as a PDF. Please choose the original CAS PDF.", "negative");
      }
      updateAnalyzeButton();
    }
  }

  function showPasswordField(index = 0) {
    const entry = entries[index] ?? entries[0];
    if (!entry) return;
    entry.needsPassword = true;
    entry.passwordField.hidden = false;
    entry.input.focus();
  }

  function setStatus(text, tone = "info") {
    status.textContent = text;
    status.dataset.tone = tone;
  }

  function setBusy(busy) {
    for (const e of entries) e.row.querySelector(".app-clear").disabled = busy;
    analyzeButton.classList.toggle("is-busy", busy);
    if (busy) {
      analyzeButton.disabled = true;
      buttonLabel.textContent = entries.length > 1 ? "Reading the statements…" : "Reading the statement…";
    } else updateAnalyzeButton();
  }

  fileInput.addEventListener("change", () => addFiles(fileInput.files));
  for (const type of ["dragenter", "dragover"]) {
    dropzone.addEventListener(type, (event) => { event.preventDefault(); dropzone.classList.add("app-dragging"); });
  }
  for (const type of ["dragleave", "drop"]) {
    dropzone.addEventListener(type, (event) => { event.preventDefault(); dropzone.classList.remove("app-dragging"); });
  }
  dropzone.addEventListener("drop", (event) => addFiles(event.dataTransfer.files));
  renderList();

  const form = h("form", { class: "app-upload-card site-reveal", style: { "--i": 2 } },
    h("div", { class: "app-upload-card-head" },
      h("h2", {}, "Upload client's CAS"),
      h("p", {}, "CAMS, KFintech, NSDL or CDSL — the format is detected automatically. A client with more than one statement: add them all, and they are combined into one portfolio.")),
    dropzone,
    fileList,
    analyzeButton,
    status,
    h("p", { class: "app-privacy" }, Icon("lock", { size: 14 }), " The statement is read inside this browser and is never uploaded to any server. No AI, no paid services.")
  );
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (entries.length && !analyzeButton.disabled) onAnalyze({ files: entries.map((e) => ({ file: e.file, password: e.input.value })) });
  });

  const hero = h("section", { class: "site-band" },
    h("div", { class: "site-band-inner app-hero" },
      h("div", { class: "app-hero-copy" },
        h("div", { class: "ds-eyebrow site-reveal" }, "Advisor workspace"),
        h("h1", { class: "app-hero-title site-reveal", style: { "--i": 1 } },
          "Review any client's mutual fund portfolio ", h("span", { class: "site-gradient-text" }, "in seconds")),
        h("p", { class: "app-hero-lead site-reveal", style: { "--i": 2 } },
          "Upload a client's Consolidated Account Statement and get a verified, fund-by-fund view of their holdings, invested amount, gains and allocation, ready for your review meeting."),
        h("div", { class: "app-hero-chips site-reveal", style: { "--i": 3 } },
          TRUST.map(([icon, text]) => h("span", { class: "site-chip" }, Icon(icon, { size: 16 }), text)))
      ),
      form
    )
  );

  const steps = h("section", { class: "app-section" },
    h("div", { class: "app-section-head" },
      h("div", { class: "ds-eyebrow" }, "How it works"),
      h("h2", {}, "From client statement to portfolio review in four steps")),
    h("ol", { class: "app-steps" }, STEPS.map(([icon, title, text], i) =>
      h("li", { class: "app-step site-reveal", style: { "--accent": accentAt(i), "--i": i } },
        h("span", { class: "app-step-icon" }, Icon(icon, { size: 22 })),
        h("span", { class: "app-step-num" }, `Step ${i + 1}`),
        h("h3", {}, title),
        h("p", {}, text))))
  );

  const reports = h("section", { class: "app-section" },
    h("div", { class: "app-section-head" },
      h("div", { class: "ds-eyebrow" }, "Reports"),
      h("h2", {}, "Two reports to choose from after you analyse")),
    h("div", { class: "app-reports" }, REPORTS.map((report, i) =>
      h("article", { class: `app-report is-${report.variant} site-reveal`, style: { "--accent": report.accent, "--i": i } },
        h("div", { class: "home-report-art app-report-art ds-paper", "aria-hidden": "true" },
          h("span", { class: "band top" }), h("span", { class: "band bottom" }),
          h("div", { class: "home-report-art-text" }, h("strong", {}, report.cover[0]), h("strong", {}, report.cover[1]))),
        h("div", {},
          h("h3", {}, report.title),
          h("p", {}, report.text),
          h("div", { class: "app-report-tags" }, report.tags.map((tag) => h("span", {}, tag))))))));

  const sources = h("section", { class: "app-section app-sources-line" },
    h("span", { class: "app-sources-label" }, "Works with"),
    SOURCES.map((name, i) => h("span", { class: "app-source-chip", style: { "--accent": accentAt(i) } }, Icon("check", { size: 14, strokeWidth: 2.5 }), name)));

  const element = h("main", { class: "app-upload" }, hero, h("div", { class: "app-container" }, reports, steps, sources));

  return {
    element,
    showPasswordField(index) {
      showPasswordField(index);
      updateAnalyzeButton();
    },
    setStatus,
    setBusy,
  };
}
