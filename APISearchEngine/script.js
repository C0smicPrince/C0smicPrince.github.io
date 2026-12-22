// ============================================================
// SNIPPET_VAULT :: app logic
// ============================================================

const CATEGORY_LABELS = {
  process: "process",
  memory: "memory",
  threading: "threading",
  network: "network",
  fileio: "file i/o",
  crypto: "crypto",
  persistence: "persistence",
  evasion: "evasion / analysis",
};

const state = {
  query: "",
  category: "all",
  openIds: new Set(),
};

// ---------------- clock ----------------

function tickClock() {
  const el = document.getElementById("clock");
  if (!el) return;
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  el.textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
setInterval(tickClock, 1000);
tickClock();

// ---------------- boot sequence ----------------

const BOOT_LINES = [
  "initializing snippet_vault...",
  `loading ${SNIPPETS.length} entries from ./data.js`,
  "mounting index [ok]",
  "mounting search engine [ok]",
  "ready.",
];

function runBoot(done) {
  const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const el = document.getElementById("boot-text");
  const boot = document.getElementById("boot");

  if (prefersReduced) {
    boot.hidden = true;
    done();
    return;
  }

  let i = 0;
  function typeLine() {
    if (i >= BOOT_LINES.length) {
      setTimeout(() => {
        boot.hidden = true;
        done();
      }, 250);
      return;
    }
    el.textContent += (i > 0 ? "\n" : "") + "$ " + BOOT_LINES[i];
    i++;
    setTimeout(typeLine, 180);
  }
  typeLine();
}

// ---------------- data helpers ----------------

function categoryCounts() {
  const counts = {};
  for (const s of SNIPPETS) counts[s.category] = (counts[s.category] || 0) + 1;
  return counts;
}

function matchesQuery(snippet, q) {
  if (!q) return true;
  const hay = [snippet.title, snippet.def, snippet.category, ...(snippet.tags || [])]
    .join(" ")
    .toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((term) => hay.includes(term));
}

function getFiltered() {
  return SNIPPETS.filter(
    (s) =>
      (state.category === "all" || s.category === state.category) &&
      matchesQuery(s, state.query)
  );
}

// ---------------- rendering: sidebar ----------------

function renderCategories() {
  const counts = categoryCounts();
  const container = document.getElementById("category-list");
  const cats = ["all", ...Object.keys(CATEGORY_LABELS).filter((c) => counts[c])];

  container.innerHTML = "";
  cats.forEach((cat) => {
    const btn = document.createElement("button");
    btn.className = "category-item" + (state.category === cat ? " active" : "");
    btn.type = "button";

    const label = document.createElement("span");
    label.textContent = cat === "all" ? "all" : CATEGORY_LABELS[cat];

    const count = document.createElement("span");
    count.className = "count";
    count.textContent = cat === "all" ? SNIPPETS.length : counts[cat];

    btn.appendChild(label);
    btn.appendChild(count);
    btn.addEventListener("click", () => {
      state.category = cat;
      renderCategories();
      renderResults();
    });
    container.appendChild(btn);
  });
}

// ---------------- rendering: results ----------------

function escapeHtml(str) {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function fileExtFor(lang) {
  return { c: "c", cpp: "cpp", csharp: "cs", python: "py" }[lang] || "txt";
}

function buildCard(snippet) {
  const card = document.createElement("article");
  card.className = "card" + (state.openIds.has(snippet.id) ? " open" : "");
  card.dataset.id = snippet.id;

  const header = document.createElement("div");
  header.className = "card-header";
  header.setAttribute("role", "button");
  header.setAttribute("tabindex", "0");
  header.setAttribute("aria-expanded", state.openIds.has(snippet.id) ? "true" : "false");

  const left = document.createElement("div");
  left.className = "card-header-left";

  const title = document.createElement("span");
  title.className = "card-title";
  title.textContent = snippet.title;

  const tag = document.createElement("span");
  tag.className = "card-tag lang-" + snippet.lang;
  tag.textContent = snippet.lang;

  const path = document.createElement("span");
  path.className = "card-path";
  path.textContent = `./${snippet.category}/${snippet.id}.${fileExtFor(snippet.lang)}`;

  left.appendChild(title);
  left.appendChild(tag);
  left.appendChild(path);

  const chevron = document.createElement("span");
  chevron.className = "chevron";
  chevron.textContent = "›";
  chevron.setAttribute("aria-hidden", "true");

  header.appendChild(left);
  header.appendChild(chevron);

  const body = document.createElement("div");
  body.className = "card-body";

  const def = document.createElement("p");
  def.className = "card-def";
  def.textContent = snippet.def;

  const codeBlock = document.createElement("div");
  codeBlock.className = "code-block";

  const copyBtn = document.createElement("button");
  copyBtn.className = "copy-btn";
  copyBtn.type = "button";
  copyBtn.textContent = "copy";
  copyBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    navigator.clipboard.writeText(snippet.code).then(() => {
      copyBtn.textContent = "copied";
      copyBtn.classList.add("copied");
      setTimeout(() => {
        copyBtn.textContent = "copy";
        copyBtn.classList.remove("copied");
      }, 1200);
    });
  });

  const pre = document.createElement("pre");
  const codeEl = document.createElement("code");
  codeEl.className = "language-" + (snippet.lang === "csharp" ? "csharp" : snippet.lang === "python" ? "python" : "cpp");
  codeEl.textContent = snippet.code;
  pre.appendChild(codeEl);

  codeBlock.appendChild(copyBtn);
  codeBlock.appendChild(pre);

  const tagsRow = document.createElement("div");
  tagsRow.className = "card-tags-row";
  (snippet.tags || []).forEach((t) => {
    const chip = document.createElement("span");
    chip.className = "tag-chip";
    chip.textContent = t;
    tagsRow.appendChild(chip);
  });

  body.appendChild(def);
  body.appendChild(codeBlock);
  body.appendChild(tagsRow);

  function toggle() {
    const isOpen = card.classList.toggle("open");
    header.setAttribute("aria-expanded", isOpen ? "true" : "false");
    if (isOpen) {
      state.openIds.add(snippet.id);
      if (window.hljs) window.hljs.highlightElement(codeEl);
    } else {
      state.openIds.delete(snippet.id);
    }
  }

  header.addEventListener("click", toggle);
  header.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      toggle();
    }
  });

  card.appendChild(header);
  card.appendChild(body);

  if (state.openIds.has(snippet.id) && window.hljs) {
    window.hljs.highlightElement(codeEl);
  }

  return card;
}

function renderResults() {
  const filtered = getFiltered();
  const results = document.getElementById("results");
  const meta = document.getElementById("results-meta");
  const emptyState = document.getElementById("empty-state");
  const emptyQuery = document.getElementById("empty-query");

  document.getElementById("stat-shown").textContent = filtered.length;
  document.getElementById("stat-total").textContent = SNIPPETS.length;

  meta.innerHTML = "";
  const catLabel = state.category === "all" ? "all categories" : CATEGORY_LABELS[state.category];
  meta.innerHTML = `showing <span class="hl">${filtered.length}</span> / ${SNIPPETS.length} entries in <span class="hl">${catLabel}</span>`;

  results.innerHTML = "";

  if (filtered.length === 0) {
    emptyState.hidden = false;
    emptyQuery.textContent = state.query || "*";
    return;
  }
  emptyState.hidden = true;

  filtered.forEach((snippet) => results.appendChild(buildCard(snippet)));
}

// ---------------- search wiring ----------------

function initSearch() {
  const input = document.getElementById("search-input");
  input.addEventListener("input", (e) => {
    state.query = e.target.value;
    renderResults();
  });

  // "/" focuses search, like many terminal-ish tools
  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && document.activeElement !== input) {
      e.preventDefault();
      input.focus();
    }
  });
}

// ---------------- boot ----------------

function init() {
  renderCategories();
  renderResults();
  initSearch();
  document.getElementById("layout").hidden = false;
  document.getElementById("search-input").focus();
}

runBoot(init);
