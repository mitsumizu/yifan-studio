const SETTINGS_KEY = "translation-studio-settings-v1";
const DEFAULT_MODEL = "claude-opus-5-5";

const LANGUAGES = [
  { code: "ar", zh: "阿拉伯语", native: "العربية" },
  { code: "zh", zh: "中文", native: "中文" },
  { code: "en", zh: "英语", native: "English" },
  { code: "fr", zh: "法语", native: "Français" },
  { code: "ru", zh: "俄语", native: "Русский" },
  { code: "es", zh: "西班牙语", native: "Español" },
  { code: "de", zh: "德语", native: "Deutsch" },
  { code: "it", zh: "意大利语", native: "Italiano" },
  { code: "ja", zh: "日语", native: "日本語" },
  { code: "ko", zh: "朝鲜语（韩语）", native: "한국어" },
];

const DEFAULT_SETTINGS = {
  apiKey: "",
  baseUrl: "",
  protocol: "auto",
  model: DEFAULT_MODEL,
  customModel: "",
  effort: "high",
  useFallback: true,
  demo: false,
  theme: "auto",
};

const SAMPLE_TEXT = `On 12 March 2025, the European Medicines Agency published a revised guideline on informed consent for clinical trials involving vulnerable adults. The document states that consent must be obtained "prior to any study-specific procedure", and that an independent witness should be present where the participant's capacity to consent is uncertain.

Sponsors are responsible for ensuring that the information sheet is written in plain language and is available in the local language. Where a validated translation already exists, it may be used provided that it has been reviewed within the past two years.

The guidance is not legally binding. However, ethics committees are expected to take it into account when assessing applications. Questions about implementation should be directed to the relevant national competent authority.`;

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

const dom = {
  themeBtn: $("#themeBtn"),
  settingsBtn: $("#settingsBtn"),
  serviceStatus: $("#serviceStatus"),
  serviceLabel: $(".status-label", $("#serviceStatus")),
  sourceText: $("#sourceText"),
  charCount: $("#charCount"),
  sourceState: $("#sourceState"),
  dropzone: $("#dropzone"),
  fileInput: $("#fileInput"),
  fileCard: $("#fileCard"),
  fileName: $("#fileName"),
  fileMeta: $("#fileMeta"),
  removeFile: $("#removeFile"),
  loadExample: $("#loadExample"),
  clearSource: $("#clearSource"),
  sourceLang: $("#sourceLang"),
  targetLang: $("#targetLang"),
  swapLangs: $("#swapLangs"),
  languageWarning: $("#languageWarning"),
  domain: $("#domain"),
  audience: $("#audience"),
  style: $("#style"),
  glossary: $("#glossary"),
  requirements: $("#requirements"),
  actionSummary: $("#actionSummary"),
  runAll: $("#runAll"),
  stopAll: $("#stopAll"),
  demoChip: $("#demoChip"),
  exportAll: $("#exportAll"),
  apiSetup: $("#apiSetup"),
  setupBaseUrl: $("#setupBaseUrl"),
  setupApiKey: $("#setupApiKey"),
  setupModel: $("#setupModel"),
  setupProtocol: $("#setupProtocol"),
  setupSave: $("#setupSave"),
  setupDemo: $("#setupDemo"),
  setupAdvanced: $("#setupAdvanced"),
  setupSkip: $("#setupSkip"),
  setupResult: $("#setupResult"),
  standardsGrid: $("#standardsGrid"),
  footerVersion: $("#footerVersion"),
  settingsDialog: $("#settingsDialog"),
  settingsForm: $("#settingsForm"),
  closeSettings: $("#closeSettings"),
  cancelSettings: $("#cancelSettings"),
  saveSettings: $("#saveSettings"),
  apiKey: $("#apiKey"),
  baseUrl: $("#baseUrl"),
  protocol: $("#protocol"),
  model: $("#model"),
  customModel: $("#customModel"),
  customModelField: $("#customModelField"),
  effort: $("#effort"),
  useFallback: $("#useFallback"),
  demoMode: $("#demoMode"),
  themeSetting: $("#themeSetting"),
  toggleKey: $("#toggleKey"),
  testConnection: $("#testConnection"),
  testResult: $("#testResult"),
  serverKeyBadge: $("#serverKeyBadge"),
  toastStack: $("#toastStack"),
};

let settingsNeedModel = false;

const state = {
  settings: loadSettings(),
  status: null,
  standards: [],
  results: new Map(),
  controllers: new Map(),
  runningAll: false,
  stopAllRequested: false,
  sourceMeta: null,
  extracting: false,
  setupInitialized: false,
};

class AppError extends Error {
  constructor(message, { code = "", fatal = false } = {}) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.fatal = fatal;
  }
}

/* ------------------------------------------------------------------ */
/* Utilities                                                           */
/* ------------------------------------------------------------------ */

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeAttr(value) {
  return escapeHtml(value).replace(/`/g, "&#96;");
}

function formatNumber(value) {
  const number = Number(value || 0);
  return new Intl.NumberFormat("zh-CN").format(number);
}

function formatDate(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function fileSafeStamp(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
}

function languageName(code) {
  if (code === "auto") return "自动检测";
  return LANGUAGES.find((language) => language.code === code)?.zh || code;
}

function shortModelName(model) {
  if (!model) return "";
  if (model === "demo") return "演示";
  if (model.includes("opus-5-5")) return "Opus 5.5";
  if (model.includes("sonnet-5-5")) return "Sonnet 5.5";
  if (model.includes("haiku-5-5")) return "Haiku 5.5";
  return model;
}

function estimateCharacters(text) {
  return Array.from(text || "").length;
}

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    const settings = { ...DEFAULT_SETTINGS, ...parsed };
    if (!["auto", "anthropic", "openai"].includes(settings.protocol)) {
      settings.protocol = "auto";
    }
    // Older builds saved the literal string "custom" instead of the real model ID
    // when the settings dialog was opened. Drop it so we never request model "custom".
    if (settings.model === "custom") {
      const custom = String(settings.customModel || "").trim();
      if (!custom || custom === "custom") {
        settings.model = "custom";
        settings.customModel = "";
        settingsNeedModel = true;
      }
    }
    return settings;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function persistSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  } catch {
    showToast("无法保存设置：浏览器存储不可用。", "error");
  }
}

function resolveModel(settings) {
  if (settings.model === "__env__") {
    return state.status?.serverModel || DEFAULT_MODEL;
  }
  return settings.model === "custom"
    ? String(settings.customModel || "").trim()
    : settings.model;
}

function hasApiConfiguration() {
  return Boolean(
    state.settings.demo ||
      state.settings.apiKey ||
      state.status?.hasServerKey,
  );
}

function showToast(message, type = "info", duration = 4200) {
  const toast = document.createElement("div");
  toast.className = `toast toast--${type}`;
  toast.innerHTML = `<svg aria-hidden="true"><use href="#${type === "error" ? "i-alert" : type === "success" ? "i-check" : "i-info"}"></use></svg><span></span>`;
  $("span", toast).textContent = message;
  dom.toastStack.appendChild(toast);
  while (dom.toastStack.children.length > 4) {
    dom.toastStack.firstElementChild.remove();
  }
  setTimeout(() => {
    toast.classList.add("is-leaving");
    setTimeout(() => toast.remove(), 220);
  }, duration);
}

/* ------------------------------------------------------------------ */
/* Theme                                                               */
/* ------------------------------------------------------------------ */

const systemThemeQuery = window.matchMedia("(prefers-color-scheme: dark)");

function applyTheme(mode, { persist = false } = {}) {
  const chosen = ["auto", "light", "dark"].includes(mode) ? mode : "auto";
  const dark =
    chosen === "dark" || (chosen === "auto" && systemThemeQuery.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.documentElement.style.colorScheme = dark ? "dark" : "light";

  const icon = chosen === "auto" ? "i-auto" : chosen === "dark" ? "i-moon" : "i-sun";
  const label = chosen === "auto" ? "跟随系统" : chosen === "dark" ? "深色" : "浅色";
  const use = $("use", dom.themeBtn);
  use?.setAttribute("href", `#${icon}`);
  dom.themeBtn.title = `主题：${label}（点击切换）`;
  dom.themeBtn.setAttribute("aria-label", `主题：${label}，点击切换`);

  if (persist) {
    state.settings.theme = chosen;
    persistSettings();
    dom.themeSetting.value = chosen;
  }
}

function cycleTheme() {
  const order = ["auto", "light", "dark"];
  const next = order[(order.indexOf(state.settings.theme) + 1) % order.length];
  applyTheme(next, { persist: true });
  const label = next === "auto" ? "跟随系统" : next === "dark" ? "深色" : "浅色";
  showToast(`已切换为${label}主题。`);
}

systemThemeQuery.addEventListener?.("change", () => {
  if (state.settings.theme === "auto") applyTheme("auto");
});

/* ------------------------------------------------------------------ */
/* Markdown rendering                                                  */
/* ------------------------------------------------------------------ */

function inlineMarkdown(text) {
  let html = escapeHtml(text);
  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  html = html.replace(
    /(^|[\s(（])\*([^*\n]+)\*(?=$|[\s).,;!?，。；：)）])/g,
    "$1<em>$2</em>",
  );
  html = html.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>',
  );
  return html;
}

function renderMarkdown(markdown) {
  const lines = String(markdown || "").replace(/\r\n?/g, "\n").split("\n");
  let html = "";
  let index = 0;
  let listType = null;

  const closeList = () => {
    if (listType) {
      html += `</${listType}>`;
      listType = null;
    }
  };

  const isBlockStart = (line) =>
    /^```/.test(line) ||
    /^(#{1,4})\s+/.test(line) ||
    /^>\s?/.test(line) ||
    /^\s*[-*+]\s+/.test(line) ||
    /^\s*\d+[.)]\s+/.test(line) ||
    /^(-{3,}|\*{3,})$/.test(line.trim()) ||
    /^\|.*\|/.test(line);

  while (index < lines.length) {
    const line = lines[index];

    if (/^```/.test(line)) {
      closeList();
      const language = line.replace(/^```/, "").trim();
      const code = [];
      index += 1;
      while (index < lines.length && !/^```/.test(lines[index])) {
        code.push(lines[index]);
        index += 1;
      }
      index += 1;
      html += `<pre><code${language ? ` class="language-${escapeAttr(language)}"` : ""}>${escapeHtml(code.join("\n"))}</code></pre>`;
      continue;
    }

    if (!line.trim()) {
      closeList();
      index += 1;
      continue;
    }

    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      closeList();
      const level = heading[1].length;
      html += `<h${level}>${inlineMarkdown(heading[2])}</h${level}>`;
      index += 1;
      continue;
    }

    if (/^(-{3,}|\*{3,})$/.test(line.trim())) {
      closeList();
      html += "<hr />";
      index += 1;
      continue;
    }

    if (/^>\s?/.test(line)) {
      closeList();
      const quote = [];
      while (index < lines.length && /^>\s?/.test(lines[index])) {
        quote.push(lines[index].replace(/^>\s?/, ""));
        index += 1;
      }
      html += `<blockquote>${inlineMarkdown(quote.join("\n")).replace(/\n/g, "<br />")}</blockquote>`;
      continue;
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      if (listType !== "ul") {
        closeList();
        html += "<ul>";
        listType = "ul";
      }
      html += `<li>${inlineMarkdown(line.replace(/^\s*[-*+]\s+/, ""))}</li>`;
      index += 1;
      continue;
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      if (listType !== "ol") {
        closeList();
        html += "<ol>";
        listType = "ol";
      }
      html += `<li>${inlineMarkdown(line.replace(/^\s*\d+[.)]\s+/, ""))}</li>`;
      index += 1;
      continue;
    }

    if (
      /^\|.*\|/.test(line) &&
      index + 1 < lines.length &&
      /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[index + 1]) &&
      lines[index + 1].includes("-")
    ) {
      closeList();
      const splitRow = (row) =>
        row
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((cell) => cell.trim());
      const header = splitRow(line);
      index += 2;
      const rows = [];
      while (index < lines.length && /\|/.test(lines[index]) && lines[index].trim()) {
        rows.push(splitRow(lines[index]));
        index += 1;
      }
      html += "<table><thead><tr>";
      html += header.map((cell) => `<th>${inlineMarkdown(cell)}</th>`).join("");
      html += "</tr></thead><tbody>";
      html += rows
        .map(
          (row) =>
            `<tr>${row.map((cell) => `<td>${inlineMarkdown(cell)}</td>`).join("")}</tr>`,
        )
        .join("");
      html += "</tbody></table>";
      continue;
    }

    closeList();
    const paragraph = [line];
    index += 1;
    while (
      index < lines.length &&
      lines[index].trim() &&
      !isBlockStart(lines[index])
    ) {
      paragraph.push(lines[index]);
      index += 1;
    }
    html += `<p>${inlineMarkdown(paragraph.join("\n")).replace(/\n/g, "<br />")}</p>`;
  }

  closeList();
  return html || '<p class="muted">（无内容）</p>';
}

/* ------------------------------------------------------------------ */
/* Difference highlighting                                             */
/* ------------------------------------------------------------------ */

const SEVERITY_RANK = { minor: 1, major: 2, critical: 3 };
const SEVERITY_LABEL = { minor: "轻度", major: "重要", critical: "关键" };
const ALLOWED_TYPES = new Set([
  "省译",
  "增译",
  "误译",
  "歧义",
  "术语",
  "数字/名称",
  "语域",
  "文化适配",
  "格式",
  "其他",
]);

function normalizeForSearch(text) {
  let output = "";
  const map = [];
  const source = String(text || "");
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (/\s/.test(char)) {
      if (output && output[output.length - 1] !== " ") {
        output += " ";
        map.push(index);
      }
      continue;
    }
    output += char.toLowerCase();
    map.push(index);
  }
  return { text: output, map };
}

function cleanQuote(quote) {
  return String(quote || "")
    .trim()
    .replace(/^["“”'‘’「」『』]+/, "")
    .replace(/["“”'‘’「」『』]+$/, "")
    .replace(/^…+|…+$/g, "")
    .replace(/^\.{3,}|\.{3,}$/g, "")
    .trim();
}

function findQuoteRange(text, quote) {
  const content = String(text || "");
  let needle = cleanQuote(quote);
  if (!content || !needle) return null;
  if (needle.length > 500) needle = needle.slice(0, 500);

  let start = content.indexOf(needle);
  if (start >= 0) return { start, end: start + needle.length };

  const lowerStart = content.toLowerCase().indexOf(needle.toLowerCase());
  if (lowerStart >= 0) return { start: lowerStart, end: lowerStart + needle.length };

  const normalizedText = normalizeForSearch(content);
  const normalizedNeedle = normalizeForSearch(needle).text.trim();
  if (normalizedNeedle.length >= 2) {
    const normalizedStart = normalizedText.text.indexOf(normalizedNeedle);
    if (normalizedStart >= 0) {
      const originalStart = normalizedText.map[normalizedStart];
      const originalEndIndex =
        normalizedText.map[normalizedStart + normalizedNeedle.length - 1];
      if (originalStart !== undefined && originalEndIndex !== undefined) {
        return { start: originalStart, end: originalEndIndex + 1 };
      }
    }
  }

  const fragments = needle
    .split(/…+|\.{3,}/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 8)
    .sort((a, b) => b.length - a.length);
  for (const fragment of fragments) {
    const fragmentStart = content.indexOf(fragment);
    if (fragmentStart >= 0) {
      return { start: fragmentStart, end: fragmentStart + fragment.length };
    }
  }

  if (needle.length > 40) {
    const prefix = needle.slice(0, 40).trim();
    const prefixStart = content.indexOf(prefix);
    if (prefixStart >= 0) {
      return { start: prefixStart, end: prefixStart + prefix.length };
    }
  }

  return null;
}

function prepareAnnotations(result) {
  for (const annotation of result.parsed.annotations) {
    annotation.sourceRange = findQuoteRange(
      result.sourceSnapshot,
      annotation.sourceQuote,
    );
    annotation.targetRange = findQuoteRange(
      result.parsed.translation,
      annotation.targetQuote,
    );
  }
}

function mergeRanges(annotations, kind) {
  const ranges = [];
  for (const annotation of annotations) {
    const range = kind === "source" ? annotation.sourceRange : annotation.targetRange;
    if (!range || range.end <= range.start) continue;
    ranges.push({
      start: range.start,
      end: range.end,
      ids: [annotation.id],
      severity: annotation.severity,
      notes: [annotation.note],
      types: [annotation.type],
    });
  }
  ranges.sort((a, b) => a.start - b.start || a.end - b.end);

  const merged = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (!last || range.start >= last.end) {
      merged.push({ ...range, ids: [...range.ids], notes: [...range.notes], types: [...range.types] });
      continue;
    }
    last.end = Math.max(last.end, range.end);
    for (const id of range.ids) {
      if (!last.ids.includes(id)) last.ids.push(id);
    }
    for (const note of range.notes) {
      if (!last.notes.includes(note)) last.notes.push(note);
    }
    for (const type of range.types) {
      if (!last.types.includes(type)) last.types.push(type);
    }
    if (SEVERITY_RANK[range.severity] > SEVERITY_RANK[last.severity]) {
      last.severity = range.severity;
    }
  }
  return merged;
}

function annotationNumber(id, fallback) {
  const digits = String(id || "").replace(/\D/g, "");
  return digits || String(fallback + 1);
}

function renderAnnotatedText(text, annotations, kind) {
  const content = String(text || "");
  const ranges = mergeRanges(annotations, kind);
  if (!ranges.length) return escapeHtml(content);

  let html = "";
  let cursor = 0;
  ranges.forEach((range, index) => {
    html += escapeHtml(content.slice(cursor, range.start));
    const labels = range.ids
      .map((id) => annotationNumber(id, index))
      .join("·");
    const tooltip = range.notes.join(" ｜ ");
    const severityClass = SEVERITY_RANK[range.severity] ? range.severity : "minor";
    html += `<mark class="diff diff--${severityClass}" data-diff-ids="${escapeAttr(range.ids.join(","))}" data-label="${escapeAttr(labels)}" tabindex="0" title="${escapeAttr(tooltip)}">${escapeHtml(content.slice(range.start, range.end))}</mark>`;
    cursor = range.end;
  });
  html += escapeHtml(content.slice(cursor));
  return html;
}

/* ------------------------------------------------------------------ */
/* Model output parsing                                                */
/* ------------------------------------------------------------------ */

function findSectionHeading(raw, title) {
  const regex = new RegExp(`^##\\s*${title}\\s*$`, "m");
  const match = regex.exec(raw);
  if (!match) return null;
  return { start: match.index, end: match.index + match[0].length };
}

function unescapeJsonFragment(value) {
  return String(value || "")
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\r")
    .replace(/\\t/g, "\t")
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, "\\");
}

function tolerantParseAnnotations(content) {
  const blocks =
    content.match(/\{[\s\S]*?\}(?=\s*[,\]]|\s*$)/g) ||
    content.match(/\{[\s\S]*?\}/g) ||
    [];
  const items = [];
  for (const block of blocks) {
    const pick = (key, nextKeyPattern) => {
      const pattern = new RegExp(
        `"${key}"\\s*:\\s*"([\\s\\S]*?)"\\s*(?=,\\s*"${nextKeyPattern}"|\\s*\\})`,
      );
      const match = block.match(pattern);
      return match ? unescapeJsonFragment(match[1]) : "";
    };
    const id = pick("id", "type");
    const type = pick("type", "severity");
    const severity = pick("severity", "sourceQuote");
    const sourceQuote = pick("sourceQuote", "targetQuote");
    const targetQuote = pick("targetQuote", "note");
    const noteMatch = block.match(/"note"\s*:\s*"([\s\S]*)"\s*\}/);
    const note = noteMatch ? unescapeJsonFragment(noteMatch[1]) : "";
    if (id || sourceQuote || targetQuote) {
      items.push({ id, type, severity, sourceQuote, targetQuote, note });
    }
  }
  return items;
}

function parseAnnotationsSection(section) {
  if (!section || !section.trim()) {
    return { annotations: [], error: false };
  }
  let content = section.trim();
  const fence = content.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) content = fence[1].trim();
  const start = content.indexOf("[");
  const end = content.lastIndexOf("]");
  if (start < 0 || end <= start) {
    return { annotations: [], error: true };
  }
  let parsed;
  try {
    parsed = JSON.parse(content.slice(start, end + 1));
  } catch {
    parsed = tolerantParseAnnotations(content.slice(start, end + 1));
  }
  if (!Array.isArray(parsed)) return { annotations: [], error: true };

  const usedIds = new Set();
  const annotations = [];
  parsed.slice(0, 20).forEach((item, index) => {
    if (!item || typeof item !== "object") return;
    const sourceQuote = String(item.sourceQuote || "").trim().slice(0, 500);
    const targetQuote = String(item.targetQuote || "").trim().slice(0, 500);
    const note = String(item.note || "").trim().slice(0, 700);
    if (!sourceQuote && !targetQuote) return;

    let id = String(item.id || `d${index + 1}`).replace(/[^a-zA-Z0-9_-]/g, "");
    if (!id) id = `d${index + 1}`;
    while (usedIds.has(id)) id = `${id}_${index + 1}`;
    usedIds.add(id);

    const severity = ["critical", "major", "minor"].includes(item.severity)
      ? item.severity
      : "minor";
    const type = ALLOWED_TYPES.has(item.type) ? item.type : "其他";
    annotations.push({
      id,
      type,
      severity,
      sourceQuote,
      targetQuote,
      note: note || "模型未提供详细说明。",
    });
  });
  return { annotations, error: false };
}

function parseModelOutput(raw) {
  const headings = [
    { key: "translation", title: "译文" },
    { key: "notes", title: "标准符合性记录" },
    { key: "diffs", title: "差异标注" },
  ]
    .map((item) => ({ ...item, match: findSectionHeading(raw, item.title) }))
    .filter((item) => item.match)
    .sort((a, b) => a.match.start - b.match.start);

  let translation = "";
  let notes = "";
  let diffSection = "";

  if (!headings.length) {
    translation = raw.trim();
  } else if (headings[0].key !== "translation") {
    translation = raw.slice(0, headings[0].match.start).trim();
  }

  headings.forEach((heading, index) => {
    const next = headings[index + 1];
    const body = raw.slice(
      heading.match.end,
      next ? next.match.start : raw.length,
    ).trim();
    if (heading.key === "translation") translation = body;
    if (heading.key === "notes") notes = body;
    if (heading.key === "diffs") diffSection = body;
  });

  translation = translation
    .replace(/^```(?:markdown|md|text)?\s*\n?/i, "")
    .replace(/\n?```\s*$/i, "")
    .trim();

  const annotationResult = parseAnnotationsSection(diffSection);
  return {
    translation,
    notes,
    annotations: annotationResult.annotations,
    annotationError: annotationResult.error,
  };
}

/* ------------------------------------------------------------------ */
/* Language + source state                                             */
/* ------------------------------------------------------------------ */

function populateLanguages() {
  dom.sourceLang.innerHTML = [
    '<option value="auto">自动检测</option>',
    ...LANGUAGES.map(
      (language) =>
        `<option value="${language.code}">${escapeHtml(language.zh)} · ${escapeHtml(language.native)}</option>`,
    ),
  ].join("");
  dom.targetLang.innerHTML = LANGUAGES.map(
    (language) =>
      `<option value="${language.code}">${escapeHtml(language.zh)} · ${escapeHtml(language.native)}</option>`,
  ).join("");
  dom.sourceLang.value = "auto";
  dom.targetLang.value = "zh";
}

function updateLanguageWarning() {
  const same =
    dom.sourceLang.value !== "auto" &&
    dom.sourceLang.value === dom.targetLang.value;
  dom.languageWarning.hidden = !same;
  return same;
}

function updateSourceStats() {
  const text = dom.sourceText.value;
  const characters = estimateCharacters(text);
  dom.charCount.textContent = `${formatNumber(characters)} 字符`;
  if (state.extracting) {
    dom.sourceState.textContent = "正在提取…";
    return;
  }
  if (!text.trim()) {
    dom.sourceState.textContent = "等待输入";
    return;
  }
  const stale = Array.from(state.results.values()).some(
    (result) => result.status === "done" && result.sourceSnapshot !== text,
  );
  dom.sourceState.textContent = stale ? "原文已变更" : "已输入 · 可生成";
}

function updateStaleness() {
  const current = dom.sourceText.value;
  for (const [id, result] of state.results) {
    if (result.status !== "done") continue;
    const stale = result.sourceSnapshot !== current;
    if (stale !== result.stale) {
      result.stale = stale;
      const card = document.querySelector(`.standard-card[data-standard="${id}"]`);
      if (card) {
        const note = $('[data-role="stale"]', card);
        if (note) note.hidden = !stale;
      }
    }
  }
  updateSourceStats();
}

function updateGlobalUI() {
  const text = dom.sourceText.value;
  const hasText = Boolean(text.trim());
  const sameLanguage = updateLanguageWarning();
  const doneCount = Array.from(state.results.values()).filter(
    (result) => result.status === "done",
  ).length;

  let summary = "请先输入源文本";
  if (hasText) {
    summary = `${formatNumber(estimateCharacters(text))} 字符 · ${languageName(dom.sourceLang.value)} → ${languageName(dom.targetLang.value)} · 4 个标准`;
    if (sameLanguage) summary = "源语与目标语相同，请调整语言方向";
  }
  if (state.settings.demo && hasText) summary += " · 演示模式";
  dom.actionSummary.textContent = summary;

  dom.demoChip.hidden = !state.settings.demo;
  dom.stopAll.hidden = state.controllers.size === 0;
  dom.runAll.disabled =
    state.runningAll || state.controllers.size > 0 || !hasText;
  dom.exportAll.disabled = doneCount === 0;
  updateSourceStats();
  updateStatusPill();

  const anyRunning = state.controllers.size > 0;
  for (const standard of state.standards) {
    const card = document.querySelector(`.standard-card[data-standard="${standard.id}"]`);
    if (!card) continue;
    const runButton = $('[data-action="run"]', card);
    if (runButton) {
      runButton.disabled =
        state.runningAll ||
        (anyRunning && !state.controllers.has(standard.id)) ||
        !hasText;
    }
  }
  updateApiSetupVisibility();
}

function updateStatusPill() {
  if (!state.status) {
    dom.serviceStatus.dataset.state = "error";
    dom.serviceLabel.textContent = "本地服务未连接";
    dom.serviceStatus.title = "请重新启动桌面快捷方式";
  } else if (state.settings.demo) {
    dom.serviceStatus.dataset.state = "demo";
    dom.serviceLabel.textContent = "演示模式";
    dom.serviceStatus.title = "演示模式不会调用 API，也不会生成真实译文";
  } else if (state.settings.apiKey || state.status.hasServerKey) {
    dom.serviceStatus.dataset.state = "ready";
    dom.serviceLabel.textContent = "API 已配置";
    dom.serviceStatus.title = "点击打开设置";
  } else {
    dom.serviceStatus.dataset.state = "error";
    dom.serviceLabel.textContent = "待配置 API";
    dom.serviceStatus.title = "点击填写 API 密钥，或启用演示模式";
  }
  dom.serviceStatus.setAttribute(
    "aria-label",
    `${dom.serviceLabel.textContent}，点击打开设置`,
  );
}

function setSetupResult(stateName, message) {
  dom.setupResult.hidden = false;
  dom.setupResult.dataset.state = stateName;
  dom.setupResult.textContent = message;
}

function updateApiSetupVisibility() {
  if (!dom.apiSetup) return;
  const dismissed =
    sessionStorage.getItem("translation-studio-setup-dismissed") === "1";
  const shouldShow =
    Boolean(state.status) &&
    !state.settings.demo &&
    !state.settings.apiKey &&
    !state.status.hasServerKey &&
    !dismissed;

  dom.apiSetup.hidden = !shouldShow;
  if (!shouldShow || state.setupInitialized) return;

  let initialModel =
    state.settings.model === "custom"
      ? state.settings.customModel
      : state.settings.model;
  if (initialModel === "__env__") {
    initialModel = state.status.serverModel || DEFAULT_MODEL;
  }
  dom.setupBaseUrl.value = state.settings.baseUrl || "";
  dom.setupModel.value = initialModel || DEFAULT_MODEL;
  if (dom.setupProtocol) dom.setupProtocol.value = state.settings.protocol || "auto";
  state.setupInitialized = true;
}

/* ------------------------------------------------------------------ */
/* File handling                                                       */
/* ------------------------------------------------------------------ */

function humanFileSize(bytes) {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("无法读取文件"));
    reader.readAsDataURL(file);
  });
}

async function handleFile(file) {
  if (!file) return;
  const allowed = /\.(txt|md|markdown|csv|tsv|json|docx|pdf)$/i;
  if (!allowed.test(file.name)) {
    showToast("支持的格式：TXT、Markdown、CSV、DOCX、PDF。", "error");
    return;
  }
  if (file.size > 30 * 1024 * 1024) {
    showToast("文件超过 30 MB，请先拆分或压缩。", "error");
    return;
  }

  state.extracting = true;
  updateSourceStats();
  dom.fileCard.hidden = false;
  dom.fileName.textContent = file.name;
  dom.fileMeta.textContent = `${humanFileSize(file.size)} · 正在提取…`;

  try {
    const dataUrl = await readFileAsDataUrl(file);
    const base64 = dataUrl.split(",")[1] || "";
    const response = await fetch("/api/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileName: file.name, base64 }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new AppError(payload.error || "文件解析失败");
    }
    dom.sourceText.value = payload.text;
    state.sourceMeta = {
      name: file.name,
      size: file.size,
      pages: payload.pages,
      warnings: payload.warnings || [],
    };
    dom.fileMeta.textContent = [
      humanFileSize(file.size),
      payload.pages ? `${payload.pages} 页` : "",
      `${formatNumber(payload.characters)} 字符`,
    ]
      .filter(Boolean)
      .join(" · ");
    dom.sourceText.dispatchEvent(new Event("input", { bubbles: true }));
    showToast(`已提取 ${formatNumber(payload.characters)} 字符。`, "success");
    if (payload.warnings?.length) {
      showToast(`部分复杂版式可能未完整保留：${payload.warnings[0]}`, "info", 6000);
    }
  } catch (error) {
    dom.fileMeta.textContent = humanFileSize(file.size);
    showToast(error.message || "文件解析失败", "error", 6000);
  } finally {
    state.extracting = false;
    updateSourceStats();
    dom.fileInput.value = "";
  }
}

/* ------------------------------------------------------------------ */
/* Card rendering                                                      */
/* ------------------------------------------------------------------ */

function processStepsHtml(steps) {
  return steps
    .map((step) => `<span class="process-step">${escapeHtml(step)}</span>`)
    .join("");
}

function cardTemplate(standard) {
  return `<article class="standard-card" data-standard="${escapeAttr(standard.id)}" data-status="idle" data-ghost="${escapeAttr(standard.short)}" style="--accent:${escapeAttr(standard.accent)};--tint:${escapeAttr(standard.tint)}">
    <div class="card-accent"></div>
    <header class="card-header">
      <span class="standard-number">${String(standard.index).padStart(2, "0")}</span>
      <div class="standard-title">
        <div class="standard-kicker"><span class="kicker-dot"></span>${escapeHtml(standard.badge)} · ${escapeHtml(standard.region)}</div>
        <h3>${escapeHtml(standard.short)}${standard.version ? `<span>${escapeHtml(standard.version)}</span>` : ""}</h3>
        <p class="standard-subtitle">${escapeHtml(standard.zhName)}</p>
      </div>
      <span class="card-status">待生成</span>
    </header>
    <div class="process-line">${processStepsHtml(standard.steps)}</div>
    <div class="card-body">
      <div class="card-empty" data-role="empty">
        <span class="empty-line"></span>
        <strong>${escapeHtml(standard.summary)}</strong>
        <p>${escapeHtml(standard.note)}</p>
        <div class="empty-meta"><span>独立质量流程</span><span>原文 / 译文双向差异标注</span><span>Markdown 导出</span></div>
      </div>

      <div class="stream-panel" data-role="stream" hidden>
        <div class="stream-head">
          <span><span class="spinner"></span>正在按标准流程生成</span>
          <span data-role="streamMeta">接收中…</span>
        </div>
        <pre class="stream-output" data-role="streamOutput"></pre>
      </div>

      <div class="result-panel" data-role="result" hidden>
        <div class="result-tabs" role="tablist" aria-label="${escapeAttr(standard.short)} 结果视图">
          <button class="result-tab" type="button" role="tab" data-tab="translation" aria-selected="true">译文</button>
          <button class="result-tab" type="button" role="tab" data-tab="source" aria-selected="false">原文差异 <span class="tab-count" data-role="diffCount"></span></button>
          <button class="result-tab" type="button" role="tab" data-tab="notes" aria-selected="false">质量记录</button>
        </div>
        <div class="result-panels">
          <div class="tab-panel is-active" data-panel="translation" role="tabpanel">
            <div class="prose-scroll">
              <div class="stale-note" data-role="stale" hidden><svg aria-hidden="true"><use href="#i-alert"></use></svg><span>原文已变更，以下结果基于生成时的原文快照。</span></div>
              <div class="stale-note" data-role="warning" hidden><svg aria-hidden="true"><use href="#i-alert"></use></svg><span data-role="warningText"></span></div>
              <div class="prose" data-role="translation"></div>
              <div data-role="diffIndexHost"></div>
            </div>
          </div>
          <div class="tab-panel" data-panel="source" role="tabpanel">
            <div class="prose-scroll">
              <div class="source-tab-note"><svg aria-hidden="true"><use href="#i-diff"></use></svg><span>高亮处为本版翻译中需要留意的差异；数字与「译文」中的角标对应。</span></div>
              <div class="prose prose--source" data-role="sourceView"></div>
              <div data-role="sourceDiffNote"></div>
            </div>
          </div>
          <div class="tab-panel" data-panel="notes" role="tabpanel">
            <div class="prose-scroll"><div class="prose notes" data-role="notes"></div></div>
          </div>
        </div>
      </div>

      <div class="card-error" data-role="error" hidden>
        <strong><svg aria-hidden="true"><use href="#i-alert"></use></svg>生成未完成</strong>
        <p data-role="errorText"></p>
      </div>
    </div>
    <footer class="card-footer">
      <div class="card-meta" data-role="meta"><strong>等待生成</strong><span>${escapeHtml(standard.name)}</span></div>
      <div class="card-actions">
        <button class="button button--run" type="button" data-action="run"><svg aria-hidden="true"><use href="#i-play"></use></svg><span data-role="runLabel">生成译文</span></button>
        <button class="button button--ghost" type="button" data-action="stop" hidden><svg aria-hidden="true"><use href="#i-stop"></use></svg>停止</button>
        <button class="button button--quiet" type="button" data-action="copy" hidden><svg aria-hidden="true"><use href="#i-copy"></use></svg>复制</button>
        <button class="button button--quiet" type="button" data-action="download" hidden><svg aria-hidden="true"><use href="#i-download"></use></svg>导出</button>
      </div>
    </footer>
  </article>`;
}

function renderCards() {
  if (!state.standards.length) return;
  dom.standardsGrid.innerHTML = state.standards
    .map((standard) => cardTemplate(standard))
    .join("");
  state.results.clear();
  for (const standard of state.standards) {
    state.results.set(standard.id, {
      status: "idle",
      raw: "",
      parsed: { translation: "", notes: "", annotations: [], annotationError: false },
      error: "",
      usage: null,
      model: "",
      stopReason: "",
      warning: "",
      startedAt: 0,
      finishedAt: 0,
      sourceSnapshot: "",
      sourceLangSnapshot: "auto",
      targetLangSnapshot: "zh",
      fileNameSnapshot: "",
      stale: false,
      activeTab: "translation",
      demo: false,
      stamp: 0,
      renderedStamp: -1,
      diffOpen: true,
    });
  }
  updateGlobalUI();
}

function cardFor(id) {
  return document.querySelector(`.standard-card[data-standard="${id}"]`);
}

function updateCard(id) {
  const card = cardFor(id);
  const result = state.results.get(id);
  if (!card || !result) return;

  card.dataset.status = result.status;
  card.setAttribute("aria-busy", result.status === "running" ? "true" : "false");

  const statusText = {
    idle: "待生成",
    queued: "排队中",
    running: "生成中",
    done: "已完成",
    error: "需重试",
  }[result.status];
  $(".card-status", card).textContent = statusText;

  const empty = $('[data-role="empty"]', card);
  const stream = $('[data-role="stream"]', card);
  const resultPanel = $('[data-role="result"]', card);
  const errorPanel = $('[data-role="error"]', card);

  empty.hidden = !(result.status === "idle" || result.status === "queued");
  stream.hidden = result.status !== "running";
  resultPanel.hidden = result.status !== "done";
  errorPanel.hidden = result.status !== "error";

  if (result.status === "running") {
    const output = $('[data-role="streamOutput"]', card);
    output.textContent = result.raw;
    const nearBottom =
      output.scrollTop + output.clientHeight >= output.scrollHeight - 60;
    if (nearBottom) output.scrollTop = output.scrollHeight;
    const elapsed = result.startedAt
      ? Math.max(1, Math.round((Date.now() - result.startedAt) / 1000))
      : 0;
    $('[data-role="streamMeta"]', card).textContent = `${elapsed}s · 已接收 ${formatNumber(
      estimateCharacters(result.raw),
    )} 字符`;
  }

  if (result.status === "error") {
    $('[data-role="errorText"]', card).textContent =
      result.error || "发生未知错误，请重试。";
  }

  if (result.status === "done" && result.renderedStamp !== result.stamp) {
    renderResult(id);
  }

  const meta = $('[data-role="meta"]', card);
  const runLabel = $('[data-role="runLabel"]', card);
  const runButton = $('[data-action="run"]', card);
  const stopButton = $('[data-action="stop"]', card);
  const copyButton = $('[data-action="copy"]', card);
  const downloadButton = $('[data-action="download"]', card);

  runButton.hidden = result.status === "running";
  stopButton.hidden = result.status !== "running";
  copyButton.hidden = result.status !== "done";
  downloadButton.hidden = result.status !== "done";
  if (runLabel) {
    runLabel.textContent =
      result.status === "done" || result.status === "error" ? "重新生成" : "生成译文";
  }

  if (result.status === "running") {
    const elapsed = result.startedAt
      ? Math.max(1, Math.round((Date.now() - result.startedAt) / 1000))
      : 0;
    meta.innerHTML = `<strong>${formatNumber(estimateCharacters(result.raw))} 字符</strong><span>${elapsed}s · 流式接收中</span>`;
  } else if (result.status === "done") {
    const seconds =
      result.startedAt && result.finishedAt
        ? Math.max(1, Math.round((result.finishedAt - result.startedAt) / 1000))
        : 0;
    const bits = [];
    if (seconds) bits.push(`${seconds}s`);
    if (result.usage?.outputTokens) {
      bits.push(`${formatNumber(result.usage.outputTokens)} output tokens`);
    }
    if (result.model) bits.push(shortModelName(result.model));
    if (result.demo && result.model !== "demo") bits.push("演示输出");
    const languagePair = `${languageName(result.sourceLangSnapshot)} → ${languageName(result.targetLangSnapshot)}`;
    meta.innerHTML = `<strong>${escapeHtml(bits.join(" · ") || "已完成")}</strong><span>${escapeHtml(languagePair)}${result.stale ? " · 原文已变更" : ""}</span>`;
  } else if (result.status === "error") {
    meta.innerHTML = `<strong>未完成</strong><span>可调整后重试</span>`;
  } else if (result.status === "queued") {
    meta.innerHTML = `<strong>已加入队列</strong><span>等待前一项完成</span>`;
  } else {
    meta.innerHTML = `<strong>等待生成</strong><span>${escapeHtml(
      state.standards.find((standard) => standard.id === id)?.name || "",
    )}</span>`;
  }

  if (result.status === "done") {
    const stale = $('[data-role="stale"]', card);
    if (stale) stale.hidden = !result.stale;
    const warning = $('[data-role="warning"]', card);
    if (warning) warning.hidden = !result.warning;
    if (result.warning) {
      const text = $('[data-role="warningText"]', card);
      if (text) text.textContent = result.warning;
    }
  }

  updateGlobalUI();
}

/* ------------------------------------------------------------------ */
/* Result rendering                                                    */
/* ------------------------------------------------------------------ */

function severityLabel(severity) {
  return SEVERITY_LABEL[severity] || "轻度";
}

function annotationListHtml(result) {
  if (result.parsed.annotationError) {
    return '<div class="no-diffs" style="background:var(--major-bg);color:var(--major)"><svg aria-hidden="true"><use href="#i-alert"></use></svg><span>模型返回的差异标注不是有效 JSON，已跳过高亮。完整原文与译文仍可查看。</span></div>';
  }
  if (!result.parsed.annotations.length) {
    return '<div class="no-diffs"><svg aria-hidden="true"><use href="#i-check"></use></svg><span>本版未发现需要标注的实质差异。常规语序、语法和跨语言改写不计为差异。</span></div>';
  }

  const entries = result.parsed.annotations
    .map((annotation, index) => {
      const number = annotationNumber(annotation.id, index);
      const sourceText = annotation.sourceQuote;
      const targetText = annotation.targetQuote;
      const sourceMissing = sourceText && !annotation.sourceRange;
      const targetMissing = targetText && !annotation.targetRange;
      return `<li class="diff-entry diff-entry--${annotation.severity}" data-diff-entry="${escapeAttr(annotation.id)}">
        <div class="diff-entry-head">
          <span class="severity-chip">${severityLabel(annotation.severity)}</span>
          <span class="type-chip">${escapeHtml(annotation.type)}</span>
          <span class="diff-id">d${escapeHtml(number)}</span>
        </div>
        <p class="diff-note">${escapeHtml(annotation.note)}</p>
        <div class="quote-pair">
          <div class="quote-cell">
            <span>原文</span>
            <blockquote class="${sourceMissing ? "is-missing" : ""}">${sourceText ? escapeHtml(sourceText) + (sourceMissing ? "（未在原文中精确定位）" : "") : "（无对应源句）"}</blockquote>
          </div>
          <div class="quote-cell">
            <span>译文</span>
            <blockquote class="${targetMissing ? "is-missing" : ""}">${targetText ? escapeHtml(targetText) + (targetMissing ? "（未在译文中精确定位）" : "") : "（无对应译文，可能为省译）"}</blockquote>
          </div>
        </div>
      </li>`;
    })
    .join("");

  return `<details class="diff-index" data-role="diffIndex" ${result.diffOpen ? "open" : ""}>
    <summary>
      <span>差异索引 <span class="tab-count">${result.parsed.annotations.length}</span></span>
      <svg aria-hidden="true"><use href="#i-chevron"></use></svg>
    </summary>
    <ol class="diff-list">${entries}</ol>
  </details>`;
}

function renderResult(id) {
  const card = cardFor(id);
  const result = state.results.get(id);
  if (!card || !result) return;

  const { translation, notes, annotations } = result.parsed;
  const translationEl = $('[data-role="translation"]', card);
  const sourceEl = $('[data-role="sourceView"]', card);
  const notesEl = $('[data-role="notes"]', card);
  const diffIndexHost = $('[data-role="diffIndexHost"]', card);
  const sourceDiffNote = $('[data-role="sourceDiffNote"]', card);
  const diffCount = $('[data-role="diffCount"]', card);

  translationEl.innerHTML = translation
    ? renderAnnotatedText(translation, annotations, "target")
    : '<p class="muted">模型未返回可解析的译文。</p>';
  sourceEl.innerHTML = result.sourceSnapshot
    ? renderAnnotatedText(result.sourceSnapshot, annotations, "source")
    : '<p class="muted">没有原文快照。</p>';
  notesEl.innerHTML = notes
    ? renderMarkdown(notes)
    : '<p class="muted">模型未返回单独的质量记录。完整输出请查看“译文”。</p>';
  diffIndexHost.innerHTML = annotationListHtml(result);
  diffCount.textContent = annotations.length ? String(annotations.length) : "";

  const locatedCount = annotations.filter(
    (annotation) => annotation.sourceRange || annotation.targetRange,
  ).length;
  sourceDiffNote.innerHTML = annotations.length
    ? `<div class="source-tab-note" style="margin-top:10px"><svg aria-hidden="true"><use href="#i-info"></use></svg><span>共 ${annotations.length} 处标注，${locatedCount} 处可在原文或译文中精确定位。点击高亮可查看说明。</span></div>`
    : "";

  const stale = $('[data-role="stale"]', card);
  if (stale) stale.hidden = !result.stale;
  const warning = $('[data-role="warning"]', card);
  if (warning) {
    warning.hidden = !result.warning;
    if (result.warning) {
      $('[data-role="warningText"]', card).textContent = result.warning;
    }
  }

  setActiveTab(id, result.activeTab, false);
  result.renderedStamp = result.stamp;
}

function setActiveTab(id, tab, remember = true) {
  const card = cardFor(id);
  const result = state.results.get(id);
  if (!card || !result) return;
  const valid = ["translation", "source", "notes"].includes(tab)
    ? tab
    : "translation";
  if (remember) result.activeTab = valid;
  for (const button of $$(".result-tab", card)) {
    button.setAttribute(
      "aria-selected",
      button.dataset.tab === valid ? "true" : "false",
    );
  }
  for (const panel of $$(".tab-panel", card)) {
    panel.classList.toggle("is-active", panel.dataset.panel === valid);
  }
}

/* ------------------------------------------------------------------ */
/* API calls                                                           */
/* ------------------------------------------------------------------ */

function apiHeaders() {
  const headers = { "Content-Type": "application/json" };
  if (state.settings.apiKey) {
    headers["x-anthropic-key"] = state.settings.apiKey;
  }
  if (state.settings.baseUrl) {
    headers["x-anthropic-base-url"] = state.settings.baseUrl;
  }
  if (state.settings.protocol && state.settings.protocol !== "auto") {
    headers["x-api-protocol"] = state.settings.protocol;
  }
  return headers;
}

function captureSnapshot() {
  return {
    text: dom.sourceText.value,
    sourceLang: dom.sourceLang.value,
    targetLang: dom.targetLang.value,
    fileName: state.sourceMeta?.name || "",
    brief: {
      domain: dom.domain.value,
      audience: dom.audience.value,
      style: dom.style.value,
      glossary: dom.glossary.value,
      requirements: dom.requirements.value,
    },
  };
}

function buildTaskPayload(standardId, snapshot) {
  return {
    standardId,
    text: snapshot.text,
    sourceLang: snapshot.sourceLang,
    targetLang: snapshot.targetLang,
    fileName: snapshot.fileName,
    domain: snapshot.brief?.domain || "",
    audience: snapshot.brief?.audience || "",
    style: snapshot.brief?.style || "",
    glossary: snapshot.brief?.glossary || "",
    requirements: snapshot.brief?.requirements || "",
    model: resolveModel(state.settings),
    effort: state.settings.effort,
    useFallback: state.settings.useFallback,
    protocol: state.settings.protocol || "auto",
    demo: state.settings.demo,
  };
}

async function readSSE(response, onEvent) {
  if (!response.body) throw new AppError("浏览器不支持流式响应。");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let stopped = false;

  while (!stopped) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary = buffer.indexOf("\n\n");
    while (boundary >= 0) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      const lines = block.split("\n");
      let event = "message";
      const dataLines = [];
      for (const line of lines) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
      }
      if (dataLines.length) {
        let data = null;
        try {
          data = JSON.parse(dataLines.join("\n"));
        } catch {
          data = null;
        }
        if (data) {
          const keepGoing = onEvent(event, data);
          if (keepGoing === false) {
            stopped = true;
            await reader.cancel();
            break;
          }
        }
      }
      boundary = buffer.indexOf("\n\n");
    }
  }
}

function validateRun() {
  const text = dom.sourceText.value;
  if (!text.trim()) {
    showToast("请先输入或上传源文本。", "error");
    dom.sourceText.focus();
    return false;
  }
  if (
    dom.sourceLang.value !== "auto" &&
    dom.sourceLang.value === dom.targetLang.value
  ) {
    showToast("源语与目标语相同，请调整语言方向。", "error");
    return false;
  }
  const max = state.status?.maxTextChars || 120000;
  if (estimateCharacters(text) > max) {
    showToast(
      `文本超过 ${formatNumber(max)} 字符，请分段翻译，以免单次输出被截断。`,
      "error",
      6000,
    );
    return false;
  }
  if (!hasApiConfiguration()) {
    showToast("尚未配置翻译 API。请填写 API 密钥，或启用演示模式。", "error", 6000);
    openSettings();
    return false;
  }
  if (
    !state.settings.demo &&
    state.settings.model === "custom" &&
    !String(state.settings.customModel || "").trim()
  ) {
    showToast("请先在设置中填写自定义模型 ID。", "error", 6000);
    openSettings();
    return false;
  }
  return true;
}

function setResultRunning(result) {
  result.status = "running";
  result.raw = "";
  result.error = "";
  result.usage = null;
  result.model = "";
  result.stopReason = "";
  result.warning = "";
  result.demo = state.settings.demo;
  result.startedAt = Date.now();
  result.finishedAt = 0;
  result.stale = false;
  result.activeTab = "translation";
  result.parsed = {
    translation: "",
    notes: "",
    annotations: [],
    annotationError: false,
  };
  result.stamp += 1;
  result.renderedStamp = -1;
}

async function runStandard(
  id,
  { fromAll = false, snapshot: providedSnapshot = null, skipValidation = false } = {},
) {
  if (state.controllers.has(id)) return { ok: false, aborted: true };
  if (!skipValidation && !validateRun()) return { ok: false, invalid: true };

  const result = state.results.get(id);
  if (!result) return { ok: false };

  const snapshot = providedSnapshot || captureSnapshot();
  if (!snapshot.text.trim()) {
    showToast("源文本为空，无法生成。", "error");
    return { ok: false, invalid: true };
  }

  setResultRunning(result);
  result.sourceSnapshot = snapshot.text;
  result.sourceLangSnapshot = snapshot.sourceLang;
  result.targetLangSnapshot = snapshot.targetLang;
  result.fileNameSnapshot = snapshot.fileName;
  updateCard(id);

  const controller = new AbortController();
  state.controllers.set(id, controller);
  updateGlobalUI();

  let doneEvent = null;
  let streamError = null;

  try {
    const response = await fetch("/api/translate", {
      method: "POST",
      headers: apiHeaders(),
      body: JSON.stringify(buildTaskPayload(id, snapshot)),
      signal: controller.signal,
    });

    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new AppError(payload.error || `请求失败（${response.status}）`, {
        code: payload.code || "",
        fatal: ["AUTH", "NO_API_KEY", "PERMISSION"].includes(payload.code),
      });
    }

    await readSSE(response, (event, data) => {
      if (event === "meta") {
        result.model = data.model || "";
      } else if (event === "delta") {
        result.raw += data.text || "";
        const card = cardFor(id);
        if (card) {
          const output = $('[data-role="streamOutput"]', card);
          const nearBottom =
            output.scrollTop + output.clientHeight >= output.scrollHeight - 60;
          output.textContent = result.raw;
          if (nearBottom) output.scrollTop = output.scrollHeight;
          const elapsed = Math.max(
            1,
            Math.round((Date.now() - result.startedAt) / 1000),
          );
          $('[data-role="streamMeta"]', card).textContent = `${elapsed}s · 已接收 ${formatNumber(
            estimateCharacters(result.raw),
          )} 字符`;
        }
      } else if (event === "done") {
        doneEvent = data;
      } else if (event === "error") {
        streamError = new AppError(data.message || "生成失败", {
          code: data.code || "",
          fatal: ["AUTH", "NO_API_KEY", "PERMISSION"].includes(data.code),
        });
        return false;
      }
      return true;
    });

    if (streamError) throw streamError;
    if (!doneEvent) {
      throw new AppError("连接在完成前中断，请重试。");
    }

    result.usage = doneEvent.usage || null;
    result.model = doneEvent.model || result.model || "demo";
    result.stopReason = doneEvent.stopReason || "";
    result.warning = doneEvent.warning || "";
    result.demo = Boolean(doneEvent.demo);
    result.parsed = parseModelOutput(result.raw);
    prepareAnnotations(result);
    result.diffOpen = result.parsed.annotations.length <= 3;
    result.finishedAt = Date.now();
    result.stale = dom.sourceText.value !== result.sourceSnapshot;
    result.status = "done";
    result.stamp += 1;

    if (!result.parsed.translation) {
      throw new AppError("模型未返回可解析的译文，请重试或检查模型设置。");
    }
    if (result.warning) {
      showToast(result.warning, "error", 7000);
    }
    updateCard(id);
    return { ok: true };
  } catch (error) {
    const aborted =
      error.name === "AbortError" || controller.signal.aborted;
    result.status = "error";
    result.error = aborted
      ? "已停止生成。"
      : error.message || "生成失败，请重试。";
    result.finishedAt = Date.now();
    result.stale = dom.sourceText.value !== result.sourceSnapshot;
    result.stamp += 1;
    updateCard(id);

    if (!aborted) {
      const fatal = error instanceof AppError && error.fatal;
      showToast(result.error, "error", 6500);
      if (fatal) openSettings();
    }
    return {
      ok: false,
      aborted,
      fatal: error instanceof AppError ? error.fatal : false,
      code: error.code || "",
      fromAll,
    };
  } finally {
    state.controllers.delete(id);
    updateGlobalUI();
  }
}

async function runAllStandards() {
  if (state.runningAll || state.controllers.size) return;
  if (!validateRun()) return;

  const sharedSnapshot = captureSnapshot();
  state.runningAll = true;
  state.stopAllRequested = false;
  const ids = state.standards.map((standard) => standard.id);

  for (const id of ids) {
    const result = state.results.get(id);
    if (result) {
      result.status = "queued";
      result.error = "";
      result.raw = "";
      updateCard(id);
    }
  }
  updateGlobalUI();

  let failures = 0;
  let fatal = false;

  for (const id of ids) {
    if (state.stopAllRequested) break;
    const outcome = await runStandard(id, {
      fromAll: true,
      snapshot: sharedSnapshot,
      skipValidation: true,
    });
    if (!outcome.ok) {
      failures += 1;
      if (outcome.fatal) {
        fatal = true;
        break;
      }
    }
  }

  const wasStopped = state.stopAllRequested;
  state.runningAll = false;
  state.stopAllRequested = false;
  for (const [id, result] of state.results) {
    if (result.status === "queued") {
      result.status = "idle";
      updateCard(id);
    }
  }
  updateGlobalUI();

  if (wasStopped) {
    showToast("已停止批量生成，未完成的卡片可单独重试。", "info", 6000);
  } else if (fatal) {
    showToast("已因鉴权或权限问题停止后续生成。", "error", 6000);
  } else if (failures) {
    showToast(`四版生成结束，其中 ${failures} 个标准未完成。`, "error", 6000);
  } else {
    showToast("四版译文已生成。", "success");
  }
}

function stopStandard(id) {
  const controller = state.controllers.get(id);
  if (controller) {
    controller.abort();
    showToast("已停止该标准的生成。");
  }
}

function stopAll() {
  state.stopAllRequested = true;
  for (const controller of state.controllers.values()) controller.abort();
  showToast("已停止所有生成任务。");
}

/* ------------------------------------------------------------------ */
/* Copy + export                                                       */
/* ------------------------------------------------------------------ */

async function copyText(text, successMessage = "已复制到剪贴板。") {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      textarea.remove();
    }
    showToast(successMessage, "success");
  } catch {
    showToast("复制失败，请手动选择文本。", "error");
  }
}

function standardById(id) {
  return state.standards.find((standard) => standard.id === id);
}

function resultMarkdown(id, { includeHeader = true } = {}) {
  const standard = standardById(id);
  const result = state.results.get(id);
  if (!standard || !result || result.status !== "done") return "";

  const lines = [];
  if (includeHeader) {
    lines.push(`# ${standard.name} · 译文`);
    lines.push("");
    lines.push(`- 标准：${standard.name}（${standard.region}）`);
    lines.push(`- 源文件：${result.fileNameSnapshot || "未命名文本"}`);
    lines.push(
      `- 语言：${languageName(result.sourceLangSnapshot)} → ${languageName(result.targetLangSnapshot)}`,
    );
    lines.push(`- 生成时间：${formatDate(new Date(result.finishedAt || Date.now()))}`);
    if (result.model) lines.push(`- 模型：${result.model}`);
    if (result.demo) lines.push("- 模式：演示输出（非真实翻译）");
    if (result.stale) lines.push("- 注意：生成后原文已变更，以下结果基于生成时的原文快照。");
    lines.push("");
    lines.push("> 本结果按标准原则组织翻译与质量记录，不构成认证或第三方审校。");
    lines.push("");
  }

  lines.push("## 译文");
  lines.push("");
  lines.push(result.parsed.translation || "（无译文）");
  lines.push("");
  lines.push("## 差异标注");
  lines.push("");
  if (result.parsed.annotationError) {
    lines.push("> 模型返回的差异标注不是有效 JSON，未能解析。");
  } else if (!result.parsed.annotations.length) {
    lines.push("未发现需要标注的实质差异。");
  } else {
    result.parsed.annotations.forEach((annotation, index) => {
      lines.push(
        `### d${annotationNumber(annotation.id, index)} · ${severityLabel(annotation.severity)} · ${annotation.type}`,
      );
      lines.push("");
      lines.push(annotation.note);
      lines.push("");
      lines.push(`- 原文：${annotation.sourceQuote || "（无对应源句）"}`);
      lines.push(`- 译文：${annotation.targetQuote || "（无对应译文，可能为省译）"}`);
      lines.push("");
    });
  }

  lines.push("## 标准符合性记录");
  lines.push("");
  lines.push(result.parsed.notes || "（模型未返回单独的质量记录）");
  lines.push("");
  return `${lines.join("\n")}\n`;
}

function triggerDownload(filename, content) {
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function exportResult(id) {
  const standard = standardById(id);
  const result = state.results.get(id);
  if (!standard || !result || result.status !== "done") return;
  const filename = `译范_${standard.short.replace(/[\\/:*?"<>|\s]+/g, "-")}_${result.targetLangSnapshot}_${fileSafeStamp()}.md`;
  triggerDownload(filename, resultMarkdown(id));
  showToast("已导出 Markdown 文件。", "success");
}

function exportAll() {
  const done = state.standards.filter(
    (standard) => state.results.get(standard.id)?.status === "done",
  );
  if (!done.length) return;
  const lines = [
    "# 译范 · 四标准译文合集",
    "",
    `- 导出时间：${formatDate()}`,
    `- 语言：${languageName(done[0] ? state.results.get(done[0].id).sourceLangSnapshot : "auto")} → ${languageName(done[0] ? state.results.get(done[0].id).targetLangSnapshot : "")}`,
    `- 标准数：${done.length} / 4`,
    "",
    "> 各版本的差异标注、质量记录与处理理由见对应章节。本合集不构成认证或第三方审校。",
    "",
    "---",
    "",
  ];
  done.forEach((standard, index) => {
    lines.push(resultMarkdown(standard.id, { includeHeader: true }));
    if (index < done.length - 1) {
      lines.push("---");
      lines.push("");
    }
  });
  triggerDownload(`译范_四标准译文_${fileSafeStamp()}.md`, lines.join("\n"));
  showToast(`已导出 ${done.length} 版译文。`, "success");
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

function ensureEnvModelOption() {
  const value = "__env__";
  let option = dom.model.querySelector(`option[value="${value}"]`);
  if (state.status?.hasServerKey && state.status.serverModel) {
    if (!option) {
      option = document.createElement("option");
      option.value = value;
      const customOption = dom.model.querySelector('option[value="custom"]');
      dom.model.insertBefore(option, customOption);
    }
    option.textContent = `本机环境 · ${state.status.serverModel}`;
  } else if (option) {
    option.remove();
  }
}

function fillSettingsForm() {
  ensureEnvModelOption();
  dom.apiKey.value = state.settings.apiKey || "";
  dom.baseUrl.value = state.settings.baseUrl || "";
  if (dom.protocol) dom.protocol.value = state.settings.protocol || "auto";
  dom.effort.value = state.settings.effort || "high";
  dom.useFallback.checked = state.settings.useFallback !== false;
  dom.demoMode.checked = Boolean(state.settings.demo);
  dom.themeSetting.value = state.settings.theme || "auto";
  const known = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"];
  if (settingsNeedModel && !String(state.settings.customModel || "").trim()) {
    dom.model.value = "custom";
    dom.customModel.value = "";
  } else if (state.settings.model === "__env__") {
    if (state.status?.serverModel) {
      dom.model.value = "__env__";
      dom.customModel.value = "";
    } else {
      dom.model.value = DEFAULT_MODEL;
      dom.customModel.value = "";
    }
  } else if (known.includes(state.settings.model)) {
    dom.model.value = state.settings.model;
    dom.customModel.value = "";
  } else {
    dom.model.value = "custom";
    dom.customModel.value = state.settings.customModel || "";
  }
  dom.customModelField.hidden = dom.model.value !== "custom";
  dom.apiKey.type = "password";
  dom.toggleKey.textContent = "显示";
  dom.serverKeyBadge.hidden = !state.status?.hasServerKey;
  dom.apiKey.placeholder = state.status?.hasServerKey
    ? "已使用环境变量密钥，可留空"
    : "sk-ant-…";
  dom.testResult.hidden = true;
  dom.testResult.textContent = "";
}

function collectSettingsForm() {
  const model = dom.model.value;
  const customModel = dom.customModel.value.trim();
  if (model === "custom" && !customModel) {
    throw new AppError("请填写自定义模型 ID。");
  }
  if (customModel.toLowerCase() === "custom") {
    throw new AppError("请填写实际的模型 ID（例如 deepseek-chat），不要填 custom。");
  }
  if (model === "__env__" && !state.status?.serverModel) {
    throw new AppError("未检测到本机环境模型，请选择其他模型。");
  }
  return {
    apiKey: dom.apiKey.value.trim(),
    baseUrl: dom.baseUrl.value.trim(),
    protocol: dom.protocol ? dom.protocol.value || "auto" : "auto",
    model,
    customModel,
    effort: dom.effort.value,
    useFallback: dom.useFallback.checked,
    demo: dom.demoMode.checked,
    theme: dom.themeSetting.value,
  };
}

function openSettings() {
  if (!dom.settingsDialog.open) {
    fillSettingsForm();
    dom.settingsDialog.showModal();
    setTimeout(() => {
      if (settingsNeedModel && dom.model.value === "custom") {
        dom.customModel.focus();
      } else if (!state.settings.apiKey && !state.status?.hasServerKey) {
        dom.apiKey.focus();
      }
    }, 60);
  }
}

function closeSettings() {
  if (dom.settingsDialog.open) dom.settingsDialog.close();
}

async function verifyApiCredentials({ apiKey, baseUrl, model, protocol }) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);
  try {
    const response = await fetch("/api/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        apiKey,
        baseURL: baseUrl,
        model,
        protocol: protocol || "auto",
      }),
      signal: controller.signal,
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new AppError(payload.error || "连接测试失败");
    }
    return payload;
  } catch (error) {
    if (error.name === "AbortError") {
      throw new AppError("连接测试超时，请检查网络或 Base URL。");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function testConnection() {
  let values;
  try {
    values = collectSettingsForm();
  } catch (error) {
    setTestResult("error", error.message);
    return;
  }
  if (values.demo) {
    setTestResult("ok", "演示模式已启用：无需连接 API，生成时只展示界面样例。");
    return;
  }
  if (!values.apiKey && !state.status?.hasServerKey) {
    setTestResult("error", "请填写 API 密钥，或启用演示模式。");
    return;
  }

  dom.testConnection.disabled = true;
  setTestResult("", "正在验证密钥与模型…");
  const model =
    values.model === "__env__"
      ? state.status?.serverModel
      : values.model === "custom"
        ? values.customModel
        : values.model;
  try {
    const payload = await verifyApiCredentials({
      apiKey: values.apiKey,
      baseUrl: values.baseUrl,
      model,
      protocol: values.protocol,
    });
    setTestResult("ok", `${payload.message || "连接成功"}（${payload.model}）`);
  } catch (error) {
    setTestResult("error", error.message || "连接测试失败");
  } finally {
    dom.testConnection.disabled = false;
  }
}

function setTestResult(stateName, message) {
  dom.testResult.hidden = false;
  dom.testResult.dataset.state = stateName;
  dom.testResult.textContent = message;
}

const KNOWN_MODELS = [
  "claude-opus-5-5",
  "claude-sonnet-5-5",
  "claude-haiku-5-5",
];

function applyManualSettings({ apiKey, baseUrl, model, protocol }) {
  const isKnown = KNOWN_MODELS.includes(model);
  state.settings = {
    ...state.settings,
    apiKey,
    baseUrl,
    protocol: protocol || "auto",
    model: isKnown ? model : "custom",
    customModel: isKnown ? "" : model,
    demo: false,
  };
  settingsNeedModel = false;
  persistSettings();
  ensureEnvModelOption();
  applyTheme(state.settings.theme);
  updateStatusPill();
  updateGlobalUI();
}

async function saveApiSetup() {
  const baseUrl = dom.setupBaseUrl.value.trim();
  const apiKey = dom.setupApiKey.value.trim();
  const model = dom.setupModel.value.trim() || DEFAULT_MODEL;
  const protocol = dom.setupProtocol?.value || "auto";

  if (!apiKey && !state.status?.hasServerKey) {
    setSetupResult("error", "请填写 API 密钥，或选择“先用演示模式”。");
    dom.setupApiKey.focus();
    return;
  }
  if (!/^[a-zA-Z0-9._:/@()[\]-]{2,160}$/.test(model)) {
    setSetupResult("error", "模型 ID 格式不正确。");
    dom.setupModel.focus();
    return;
  }
  if (model.toLowerCase() === "custom") {
    setSetupResult("error", "请填写实际的模型 ID（例如 deepseek-chat），不要填 custom。");
    dom.setupModel.focus();
    return;
  }

  dom.setupSave.disabled = true;
  setSetupResult("", "正在验证 API 连接，请稍候…");
  try {
    const payload = await verifyApiCredentials({ apiKey, baseUrl, model, protocol });
    applyManualSettings({ apiKey, baseUrl, model, protocol });
    setSetupResult(
      "ok",
      `${payload.message || "连接成功"}（${payload.model}）。配置已保存。`,
    );
    dom.apiSetup.hidden = true;
    showToast("API 已保存并通过连接测试。", "success");
  } catch (error) {
    setSetupResult("error", error.message || "连接测试失败，请检查配置。");
  } finally {
    dom.setupSave.disabled = false;
  }
}

function useDemoFromSetup() {
  state.settings = { ...state.settings, demo: true };
  persistSettings();
  applyTheme(state.settings.theme);
  updateStatusPill();
  updateGlobalUI();
  showToast("已进入演示模式，不会调用 API。", "info");
}

function skipApiSetup() {
  sessionStorage.setItem("translation-studio-setup-dismissed", "1");
  dom.apiSetup.hidden = true;
  showToast("已暂时跳过。可随时点击右上角状态或“设置”手动配置。", "info", 6000);
}

/* ------------------------------------------------------------------ */
/* Status loading                                                      */
/* ------------------------------------------------------------------ */

async function loadStatus() {
  try {
    const response = await fetch("/api/status", { cache: "no-store" });
    if (!response.ok) throw new Error("本地服务返回错误");
    const data = await response.json();
    state.status = data;
    state.standards = (data.standards || []).sort(
      (a, b) => a.index - b.index,
    );
    const hadSavedSettings = Boolean(localStorage.getItem(SETTINGS_KEY));
    if (
      !hadSavedSettings &&
      data.hasServerKey &&
      data.serverModel &&
      !state.settings.apiKey
    ) {
      state.settings.model = "__env__";
      state.settings.customModel = "";
      showToast(`已临时使用本机环境模型：${data.serverModel}`, "info", 6000);
    }
    ensureEnvModelOption();
    dom.footerVersion.textContent = `v${data.version || "1.0.0"}`;
    renderCards();
    updateStatusPill();
    updateGlobalUI();
  } catch {
    state.status = null;
    dom.standardsGrid.innerHTML = `<div class="grid-loading" style="flex-direction:column;text-align:center;padding:24px"><strong>无法连接本地服务</strong><span style="max-width:520px">请关闭当前窗口，重新双击桌面上的“译范”快捷方式。若问题持续，请检查 F 盘目录中的启动脚本。</span></div>`;
    updateStatusPill();
  }
}

/* ------------------------------------------------------------------ */
/* Event wiring                                                        */
/* ------------------------------------------------------------------ */

function bindEvents() {
  dom.themeBtn.addEventListener("click", cycleTheme);
  dom.settingsBtn.addEventListener("click", openSettings);
  dom.serviceStatus.addEventListener("click", openSettings);
  dom.serviceStatus.setAttribute("role", "button");
  dom.serviceStatus.setAttribute("tabindex", "0");
  dom.serviceStatus.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openSettings();
    }
  });

  dom.sourceText.addEventListener("input", () => {
    updateStaleness();
    updateGlobalUI();
  });

  dom.dropzone.addEventListener("click", () => dom.fileInput.click());
  dom.dropzone.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      dom.fileInput.click();
    }
  });
  dom.fileInput.addEventListener("change", () => {
    const file = dom.fileInput.files?.[0];
    if (file) handleFile(file);
  });
  for (const eventName of ["dragenter", "dragover"]) {
    dom.dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dom.dropzone.classList.add("is-dragging");
    });
  }
  for (const eventName of ["dragleave", "drop"]) {
    dom.dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dom.dropzone.classList.remove("is-dragging");
    });
  }
  dom.dropzone.addEventListener("drop", (event) => {
    const file = event.dataTransfer?.files?.[0];
    if (file) handleFile(file);
  });

  dom.removeFile.addEventListener("click", () => {
    state.sourceMeta = null;
    dom.fileCard.hidden = true;
    dom.fileName.textContent = "";
    dom.fileMeta.textContent = "";
  });

  dom.loadExample.addEventListener("click", () => {
    dom.sourceText.value = SAMPLE_TEXT;
    dom.sourceLang.value = "en";
    dom.targetLang.value = "zh";
    state.sourceMeta = null;
    dom.fileCard.hidden = true;
    dom.sourceText.dispatchEvent(new Event("input", { bubbles: true }));
    showToast("已载入示例文本（英文 → 中文）。", "success");
  });

  dom.clearSource.addEventListener("click", () => {
    if (!dom.sourceText.value && !state.sourceMeta) return;
    if (state.results.size && dom.sourceText.value.trim()) {
      const ok = window.confirm("清空源文后，已有结果仍会保留但会标记为“原文已变更”。确定清空吗？");
      if (!ok) return;
    }
    dom.sourceText.value = "";
    state.sourceMeta = null;
    dom.fileCard.hidden = true;
    dom.fileName.textContent = "";
    dom.fileMeta.textContent = "";
    dom.sourceText.dispatchEvent(new Event("input", { bubbles: true }));
  });

  dom.swapLangs.addEventListener("click", () => {
    const source = dom.sourceLang.value;
    const target = dom.targetLang.value;
    if (source === "auto") {
      dom.sourceLang.value = target;
      dom.targetLang.value = target === "en" ? "zh" : "en";
    } else {
      dom.sourceLang.value = target;
      dom.targetLang.value = source;
    }
    updateGlobalUI();
  });
  dom.sourceLang.addEventListener("change", updateGlobalUI);
  dom.targetLang.addEventListener("change", updateGlobalUI);

  dom.runAll.addEventListener("click", runAllStandards);
  dom.stopAll.addEventListener("click", stopAll);
  dom.exportAll.addEventListener("click", exportAll);

  dom.setupSave.addEventListener("click", saveApiSetup);
  dom.setupDemo.addEventListener("click", useDemoFromSetup);
  dom.setupAdvanced.addEventListener("click", openSettings);
  dom.setupSkip.addEventListener("click", skipApiSetup);
  dom.setupApiKey.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      saveApiSetup();
    }
  });
  dom.setupModel.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      saveApiSetup();
    }
  });

  dom.standardsGrid.addEventListener("click", async (event) => {
    const card = event.target.closest(".standard-card");
    if (!card) return;
    const id = card.dataset.standard;

    const tab = event.target.closest(".result-tab");
    if (tab) {
      setActiveTab(id, tab.dataset.tab);
      return;
    }

    const action = event.target.closest("[data-action]");
    if (action) {
      const actionName = action.dataset.action;
      if (actionName === "run") {
        await runStandard(id);
      } else if (actionName === "stop") {
        stopStandard(id);
      } else if (actionName === "copy") {
        const result = state.results.get(id);
        if (result?.parsed.translation) {
          await copyText(result.parsed.translation, "译文已复制。");
        }
      } else if (actionName === "download") {
        exportResult(id);
      }
      return;
    }

    const mark = event.target.closest("mark.diff");
    if (mark) {
      const ids = String(mark.dataset.diffIds || "")
        .split(",")
        .filter(Boolean);
      const result = state.results.get(id);
      const annotations = result?.parsed.annotations || [];
      const selected = annotations.filter((annotation) =>
        ids.includes(annotation.id),
      );
      if (selected.length) {
        showToast(
          selected
            .map(
              (annotation) =>
                `${severityLabel(annotation.severity)} · ${annotation.type}：${annotation.note}`,
            )
            .join(" ｜ "),
          "info",
          7500,
        );
        const entry = document.querySelector(
          `.standard-card[data-standard="${id}"] [data-diff-entry="${selected[0].id}"]`,
        );
        const details = entry?.closest("details");
        if (details) details.open = true;
        if (entry) {
          entry.scrollIntoView({ behavior: "smooth", block: "nearest" });
          entry.classList.remove("is-flashing");
          void entry.offsetWidth;
          entry.classList.add("is-flashing");
        }
      }
      return;
    }

    if (event.target.closest(".diff-index summary")) {
      const result = state.results.get(id);
      if (result) result.diffOpen = !result.diffOpen;
    }
  });

  dom.standardsGrid.addEventListener("keydown", (event) => {
    if (
      (event.key === "Enter" || event.key === " ") &&
      event.target.matches("mark.diff")
    ) {
      event.preventDefault();
      event.target.click();
    }
  });

  dom.settingsForm.addEventListener("submit", (event) => {
    event.preventDefault();
    let values;
    try {
      values = collectSettingsForm();
    } catch (error) {
      showToast(error.message, "error");
      return;
    }
    state.settings = values;
    settingsNeedModel = false;
    persistSettings();
    applyTheme(state.settings.theme);
    updateStatusPill();
    updateGlobalUI();
    closeSettings();
    showToast("设置已保存。", "success");
  });

  dom.closeSettings.addEventListener("click", closeSettings);
  dom.cancelSettings.addEventListener("click", closeSettings);
  dom.settingsDialog.addEventListener("close", () => {
    applyTheme(state.settings.theme);
    dom.testResult.hidden = true;
  });
  dom.settingsDialog.addEventListener("click", (event) => {
    if (event.target === dom.settingsDialog) closeSettings();
  });

  dom.toggleKey.addEventListener("click", () => {
    const hidden = dom.apiKey.type === "password";
    dom.apiKey.type = hidden ? "text" : "password";
    dom.toggleKey.textContent = hidden ? "隐藏" : "显示";
  });

  dom.model.addEventListener("change", () => {
    dom.customModelField.hidden = dom.model.value !== "custom";
    if (dom.model.value === "custom") dom.customModel.focus();
  });

  dom.themeSetting.addEventListener("change", () => {
    applyTheme(dom.themeSetting.value);
  });

  dom.testConnection.addEventListener("click", testConnection);

  window.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      if (!state.runningAll) runAllStandards();
    }
  });
}

/* ------------------------------------------------------------------ */
/* Init                                                                */
/* ------------------------------------------------------------------ */

function init() {
  populateLanguages();
  bindEvents();
  applyTheme(state.settings.theme);
  if (settingsNeedModel) persistSettings();
  updateGlobalUI();
  loadStatus();
  if (settingsNeedModel && (state.settings.apiKey || state.settings.baseUrl)) {
    setTimeout(() => {
      showToast(
        "检测到旧版本丢失了自定义模型 ID（被保存成了 custom）。请点“设置”重新填写模型 ID，再生成译文。",
        "error",
        9000,
      );
      openSettings();
    }, 700);
  }
}

init();
