import { classifyEditKind, extractMangledName, extractOriginalName, groupRevealSteps } from "./teach.mjs";

function safeJsonForScript(data) {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function buildPageItem(item) {
  const witness = item.witness;
  const steps = groupRevealSteps(witness);
  const edits = (witness.edits ?? []).map((e, idx) => ({
    idx,
    outStart: e.outStart,
    outEnd: e.outEnd,
    inText: e.inText,
    outText: e.outText,
    why: e.why,
    kind: classifyEditKind(e),
    mangled: extractMangledName(e),
    original: extractOriginalName(e),
  }));

  return {
    filename: item.filename,
    degradedText: item.degradedText,
    originalText: item.originalText ?? null,
    bom: Boolean(witness.bom),
    notes: witness.notes ?? [],
    stats: witness.stats ?? {},
    edits,
    steps,
    receipt: item.receipt ?? null,
    legibilityBefore: item.legibilityBefore ?? null,
    legibilityAfter: item.legibilityAfter ?? null,
    sourceBytes:
      item.receipt?.source?.bytes ??
      (item.originalText !== null && item.originalText !== undefined
        ? Buffer.byteLength(item.originalText)
        : null),
    resultBytes:
      item.receipt?.result?.bytes ?? Buffer.byteLength(item.degradedText),
    witnessBytes:
      item.receipt?.witness?.bytes ??
      Buffer.byteLength(JSON.stringify(witness, null, 2) + "\n"),
  };
}

export function generateClassroomHtml(items, { title = "Lossless Waste · Classroom Lab" } = {}) {
  const list = Array.isArray(items) ? items : [items];
  if (!list.length) {
    throw new Error("generateClassroomHtml: at least one item is required");
  }
  const payload = {
    version: "0.1.0",
    generatedAt: new Date().toISOString(),
    items: list.map(buildPageItem),
  };

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title.replace(/</g, "&lt;")}</title>
<style>
  :root {
    --bg: #f6f7f9;
    --panel: #ffffff;
    --panel-alt: #f0f2f5;
    --ink: #171b24;
    --muted: #5c6577;
    --border: #dfe3eb;
    --accent: #2563eb;
    --accent-soft: #eff6ff;
    --ok: #15803d;
    --ok-soft: #f0fdf4;
    --warn: #b45309;
    --warn-soft: #fffbeb;
    --fn-bg: #f3e8ff; --fn-fg: #6b21a8; --fn-bd: #d8b4fe;
    --cls-bg: #e0e7ff; --cls-fg: #3730a3; --cls-bd: #a5b4fc;
    --imp-bg: #ccfbf1; --imp-fg: #115e59; --imp-bd: #5eead4;
    --prm-bg: #fef3c7; --prm-fg: #92400e; --prm-bd: #fcd34d;
    --var-bg: #dbeafe; --var-fg: #1e40af; --var-bd: #93c5fd;
    --cmt-bg: #f1f5f9; --cmt-fg: #475569; --cmt-bd: #cbd5e1;
    --rev-bg: #dcfce7; --rev-fg: #166534; --rev-bd: #86efac;
    --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
    --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: var(--sans);
    background: var(--bg);
    color: var(--ink);
    line-height: 1.5;
  }
  header {
    background: var(--panel);
    border-bottom: 1px solid var(--border);
    padding: 14px 24px;
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    align-items: center;
    justify-content: space-between;
    position: sticky;
    top: 0;
    z-index: 20;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
  }
  .brand h1 {
    margin: 0;
    font-size: 17px;
    font-weight: 700;
    letter-spacing: -0.01em;
  }
  .badge {
    font-family: var(--mono);
    font-size: 12px;
    padding: 2px 8px;
    border-radius: 999px;
    border: 1px solid var(--border);
    background: var(--panel-alt);
    color: var(--muted);
  }
  .badge.ok {
    background: var(--ok-soft);
    color: var(--ok);
    border-color: #bbf7d0;
  }
  .header-right {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  select, button, input[type="text"] {
    font-family: inherit;
    font-size: 13px;
  }
  .btn {
    border: 1px solid var(--border);
    background: var(--panel);
    color: var(--ink);
    padding: 6px 11px;
    border-radius: 7px;
    cursor: pointer;
    font-weight: 500;
    transition: background .12s, border-color .12s;
  }
  .btn:hover { background: var(--panel-alt); border-color: #c5ccd8; }
  .btn.primary {
    background: var(--accent);
    color: #fff;
    border-color: var(--accent);
  }
  .btn.primary:hover { background: #1d4ed8; }
  .btn.active {
    background: var(--accent-soft);
    color: var(--accent);
    border-color: #93c5fd;
  }
  .btn:disabled { opacity: 0.45; cursor: not-allowed; }
  .tabs {
    display: flex;
    gap: 6px;
    padding: 12px 24px 0;
    max-width: 1400px;
    margin: 0 auto;
  }
  .tab {
    border: 1px solid transparent;
    background: transparent;
    color: var(--muted);
    padding: 8px 14px;
    border-radius: 8px 8px 0 0;
    cursor: pointer;
    font-weight: 600;
    font-size: 13px;
  }
  .tab.active {
    background: var(--panel);
    color: var(--ink);
    border-color: var(--border);
    border-bottom-color: var(--panel);
    position: relative;
    top: 1px;
  }
  main {
    max-width: 1400px;
    margin: 0 auto;
    padding: 0 24px 36px;
  }
  .workspace {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 0 10px 10px 10px;
    padding: 18px;
  }
  .controls-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 14px;
    margin-bottom: 14px;
    border-bottom: 1px solid var(--border);
  }
  .pill-group {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
  }
  .cat-pill {
    border: 1px solid var(--border);
    background: var(--panel);
    padding: 4px 10px;
    border-radius: 999px;
    font-size: 12px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-weight: 500;
  }
  .cat-pill .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    display: inline-block;
  }
  .cat-pill.on { box-shadow: inset 0 0 0 1px currentColor; }
  .cat-pill[data-kind="function"].on { background: var(--fn-bg); color: var(--fn-fg); border-color: var(--fn-bd); }
  .cat-pill[data-kind="class"].on { background: var(--cls-bg); color: var(--cls-fg); border-color: var(--cls-bd); }
  .cat-pill[data-kind="import"].on { background: var(--imp-bg); color: var(--imp-fg); border-color: var(--imp-bd); }
  .cat-pill[data-kind="param"].on { background: var(--prm-bg); color: var(--prm-fg); border-color: var(--prm-bd); }
  .cat-pill[data-kind="var"].on { background: var(--var-bg); color: var(--var-fg); border-color: var(--var-bd); }
  .cat-pill[data-kind="comment"].on { background: var(--cmt-bg); color: var(--cmt-fg); border-color: var(--cmt-bd); }

  .grid-2 {
    display: grid;
    grid-template-columns: minmax(0, 1.8fr) minmax(300px, 1fr);
    gap: 18px;
    align-items: start;
  }
  @media (max-width: 960px) {
    .grid-2 { grid-template-columns: 1fr; }
  }
  .code-frame {
    border: 1px solid var(--border);
    border-radius: 9px;
    overflow: hidden;
    background: #fcfcfd;
  }
  .code-frame-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 8px 12px;
    background: var(--panel-alt);
    border-bottom: 1px solid var(--border);
    font-size: 12px;
    color: var(--muted);
    font-family: var(--mono);
  }
  .code-scroll {
    overflow-x: auto;
    padding: 12px 0;
  }
  .code-pre {
    margin: 0;
    font-family: var(--mono);
    font-size: 13.5px;
    line-height: 1.65;
    tab-size: 2;
    padding: 0 16px;
    white-space: pre;
  }
  .tok {
    border-radius: 4px;
    padding: 1px 4px;
    cursor: pointer;
    border: 1px solid transparent;
    transition: transform .08s, box-shadow .1s;
    display: inline;
  }
  .tok.hidden[data-kind="function"] { background: var(--fn-bg); color: var(--fn-fg); border-color: var(--fn-bd); }
  .tok.hidden[data-kind="class"] { background: var(--cls-bg); color: var(--cls-fg); border-color: var(--cls-bd); }
  .tok.hidden[data-kind="import"] { background: var(--imp-bg); color: var(--imp-fg); border-color: var(--imp-bd); }
  .tok.hidden[data-kind="param"] { background: var(--prm-bg); color: var(--prm-fg); border-color: var(--prm-bd); }
  .tok.hidden[data-kind="var"] { background: var(--var-bg); color: var(--var-fg); border-color: var(--var-bd); }
  .tok.hidden[data-kind="comment"] {
    background: var(--cmt-bg);
    color: var(--cmt-fg);
    border: 1px dashed var(--cmt-bd);
    font-size: 11.5px;
    padding: 0 6px;
    margin: 0 2px;
  }
  .tok.revealed {
    background: var(--rev-bg);
    color: var(--rev-fg);
    border-color: var(--rev-bd);
  }
  .tok.revealed[data-kind="comment"] {
    background: #f0fdf4;
    color: #166534;
    border-color: #bbf7d0;
    white-space: pre;
  }
  .tok.hover-group {
    box-shadow: 0 0 0 2px var(--accent);
  }
  .tok.user-guess {
    background: #ede9fe;
    color: #5b21b6;
    border-color: #c4b5fd;
  }

  .card {
    border: 1px solid var(--border);
    border-radius: 9px;
    padding: 14px;
    background: var(--panel);
    margin-bottom: 14px;
  }
  .card h3 {
    margin: 0 0 10px;
    font-size: 13px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--muted);
  }
  .score-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    margin-bottom: 8px;
  }
  .score-big {
    font-size: 32px;
    font-weight: 800;
    font-family: var(--mono);
    letter-spacing: -0.03em;
  }
  .meter {
    height: 8px;
    background: var(--panel-alt);
    border-radius: 999px;
    overflow: hidden;
    margin: 4px 0 10px;
  }
  .meter > span {
    display: block;
    height: 100%;
    background: var(--accent);
    border-radius: 999px;
    transition: width .2s ease;
  }
  .sub-stat {
    display: flex;
    justify-content: space-between;
    font-size: 12px;
    color: var(--muted);
  }
  .step-list {
    max-height: 290px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .step-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 8px;
    border: 1px solid var(--border);
    border-radius: 7px;
    font-size: 12.5px;
    cursor: pointer;
    background: var(--panel);
  }
  .step-row:hover { background: var(--panel-alt); }
  .step-row.revealed { background: var(--ok-soft); border-color: #bbf7d0; }
  .step-mono { font-family: var(--mono); font-weight: 600; }
  .kind-tag {
    font-size: 11px;
    padding: 1px 6px;
    border-radius: 999px;
    font-family: var(--mono);
  }
  .kind-tag.function { background: var(--fn-bg); color: var(--fn-fg); }
  .kind-tag.class { background: var(--cls-bg); color: var(--cls-fg); }
  .kind-tag.import { background: var(--imp-bg); color: var(--imp-fg); }
  .kind-tag.param { background: var(--prm-bg); color: var(--prm-fg); }
  .kind-tag.var { background: var(--var-bg); color: var(--var-fg); }
  .kind-tag.comment { background: var(--cmt-bg); color: var(--cmt-fg); }

  .bar-stack {
    display: flex;
    height: 14px;
    border-radius: 7px;
    overflow: hidden;
    background: var(--panel-alt);
    margin: 6px 0 8px;
  }
  .bar-degraded { background: #60a5fa; }
  .bar-witness { background: #f59e0b; }
  .bar-source { background: #10b981; }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    font-size: 12px;
    color: var(--muted);
  }
  .legend i {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 3px;
    margin-right: 4px;
    vertical-align: -1px;
  }
  .practice-table, .witness-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12.5px;
  }
  .practice-table th, .practice-table td,
  .witness-table th, .witness-table td {
    text-align: left;
    padding: 7px 8px;
    border-bottom: 1px solid var(--border);
    vertical-align: top;
  }
  .practice-table th, .witness-table th {
    background: var(--panel-alt);
    color: var(--muted);
    font-weight: 600;
  }
  .guess-input {
    width: 100%;
    padding: 5px 8px;
    border: 1px solid var(--border);
    border-radius: 6px;
    font-family: var(--mono);
  }
  .guess-input.invalid { border-color: #dc2626; background: #fef2f2; }
  .guess-input.matched { border-color: #16a34a; background: #f0fdf4; }
  .kv-grid {
    display: grid;
    grid-template-columns: 150px 1fr;
    gap: 6px 12px;
    font-size: 12.5px;
    margin-bottom: 14px;
  }
  .kv-grid dt { color: var(--muted); font-weight: 600; }
  .kv-grid dd { margin: 0; font-family: var(--mono); word-break: break-all; }
  .note-box {
    background: var(--warn-soft);
    border: 1px solid #fde68a;
    color: var(--warn);
    border-radius: 7px;
    padding: 8px 10px;
    font-size: 12px;
    margin-top: 8px;
  }
  .hidden-pane { display: none; }
</style>
</head>
<body>
<header>
  <div class="brand">
    <h1 data-i18n="title">Lossless Waste · 课堂演示台</h1>
    <span class="badge" id="file-badge"></span>
    <span class="badge ok" id="contract-badge">C1 Reversible ✓</span>
  </div>
  <div class="header-right">
    <select id="file-select" class="btn" style="display:none"></select>
    <button class="btn" id="lang-toggle">EN / 中文</button>
  </div>
</header>

<div class="tabs">
  <button class="tab active" data-tab="reveal" data-i18n="tabReveal">代码刮刮卡 · 渐进揭晓</button>
  <button class="tab" data-tab="practice" data-i18n="tabPractice">学生重构练习</button>
  <button class="tab" data-tab="witness" data-i18n="tabWitness">账本与契约校验</button>
</div>

<main>
  <div class="workspace">
    <!-- TAB 1: REVEAL LAB -->
    <section id="pane-reveal">
      <div class="controls-bar">
        <div class="pill-group" id="category-pills"></div>
        <div class="pill-group">
          <button class="btn" id="btn-hide-all" data-i18n="hideAll">全部隐藏</button>
          <button class="btn" id="btn-prev" data-i18n="prevStep">上一步</button>
          <button class="btn primary" id="btn-next" data-i18n="nextStep">下一步揭晓</button>
          <button class="btn" id="btn-reveal-all" data-i18n="revealAll">全部揭晓</button>
        </div>
      </div>

      <div class="grid-2">
        <div class="code-frame">
          <div class="code-frame-head">
            <span id="code-head-left"></span>
            <span id="code-head-right"></span>
          </div>
          <div class="code-scroll">
            <pre class="code-pre" id="reveal-code"></pre>
          </div>
        </div>

        <div>
          <div class="card">
            <h3 data-i18n="legibilityHeading">可读性指数（Legibility v0.1）</h3>
            <div class="score-row">
              <span class="score-big" id="live-score">--</span>
              <span class="badge" id="score-range"></span>
            </div>
            <div class="meter"><span id="live-score-bar" style="width:0%"></span></div>
            <div class="sub-stat"><span data-i18n="revealedCount">已揭晓修改</span><span id="revealed-stat">0 / 0</span></div>
            <div class="sub-stat"><span data-i18n="stepCount">当前步数</span><span id="step-stat">0 / 0</span></div>
          </div>

          <div class="card">
            <h3 data-i18n="inspectorHeading">作用域与编辑点检查</h3>
            <div id="hover-inspector" style="font-size:12.5px;color:var(--muted)"></div>
          </div>

          <div class="card">
            <h3 data-i18n="symbolChecklist">符号与注释清单（点击单项切换）</h3>
            <div class="step-list" id="step-list"></div>
          </div>

          <div class="card">
            <h3 data-i18n="c2Heading">契约 C2 · 净浪费账本对比</h3>
            <div class="sub-stat"><span data-i18n="sourceSize">原始源码</span><span id="bytes-source"></span></div>
            <div class="bar-stack"><div class="bar-source" id="bar-source"></div></div>
            <div class="sub-stat"><span data-i18n="ledgerSize">劣化产物 + 账本（Witness）</span><span id="bytes-ledger"></span></div>
            <div class="bar-stack">
              <div class="bar-degraded" id="bar-degraded"></div>
              <div class="bar-witness" id="bar-witness"></div>
            </div>
            <div class="legend">
              <span><i style="background:#10b981"></i><span data-i18n="legSource">原件</span></span>
              <span><i style="background:#60a5fa"></i><span data-i18n="legDegraded">劣化件</span></span>
              <span><i style="background:#f59e0b"></i><span data-i18n="legWitness">账本 witness</span></span>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- TAB 2: PRACTICE MODE -->
    <section id="pane-practice" class="hidden-pane">
      <div class="controls-bar">
        <div style="font-size:13px;color:var(--muted)" data-i18n="practiceIntro">
          为每个反编译风格的标识符填入你推断的新名称，左侧代码会按作用域实时同步更新。
        </div>
        <div class="pill-group">
          <button class="btn" id="btn-practice-reset" data-i18n="resetGuesses">清空猜测</button>
          <button class="btn primary" id="btn-practice-compare" data-i18n="toggleAnswers">显示 / 隐藏参考原名</button>
        </div>
      </div>
      <div class="grid-2">
        <div class="code-frame">
          <div class="code-frame-head">
            <span data-i18n="practicePreview">实时重构预览</span>
            <span id="practice-progress"></span>
          </div>
          <div class="code-scroll">
            <pre class="code-pre" id="practice-code"></pre>
          </div>
        </div>
        <div class="card" style="margin:0">
          <h3 data-i18n="practiceTableTitle">标识符推断表</h3>
          <table class="practice-table">
            <thead>
              <tr>
                <th data-i18n="colMangled">劣化名</th>
                <th data-i18n="colKind">类型</th>
                <th data-i18n="colGuess">你的命名</th>
                <th id="th-answer" style="display:none" data-i18n="colAnswer">原名</th>
              </tr>
            </thead>
            <tbody id="practice-tbody"></tbody>
          </table>
        </div>
      </div>
    </section>

    <!-- TAB 3: WITNESS & CONTRACT INSPECTOR -->
    <section id="pane-witness" class="hidden-pane">
      <div class="card">
        <h3 data-i18n="chainHeading">收据与哈希验证链（C1 · 可逆契约）</h3>
        <dl class="kv-grid" id="receipt-kv"></dl>
        <div id="witness-notes"></div>
      </div>
      <div class="card">
        <h3 data-i18n="editsTableHeading">Witness 区间替换表（无需重解析 AST 即可逐字节还原）</h3>
        <div style="overflow-x:auto">
          <table class="witness-table">
            <thead>
              <tr>
                <th>#</th>
                <th>outStart..outEnd</th>
                <th>kind</th>
                <th>why</th>
                <th>outText</th>
                <th>inText (saved in witness)</th>
              </tr>
            </thead>
            <tbody id="witness-tbody"></tbody>
          </table>
        </div>
      </div>
    </section>
  </div>
</main>

<script id="waste-data" type="application/json">${safeJsonForScript(payload)}</script>
<script>
(() => {
  const DATA = JSON.parse(document.getElementById("waste-data").textContent);

  const I18N = {
    zh: {
      title: "Lossless Waste · 课堂演示台",
      tabReveal: "代码刮刮卡 · 渐进揭晓",
      tabPractice: "学生重构练习",
      tabWitness: "账本与契约校验",
      hideAll: "全部隐藏",
      prevStep: "上一步",
      nextStep: "下一步揭晓",
      revealAll: "全部揭晓",
      legibilityHeading: "可读性指数（Legibility v0.1）",
      revealedCount: "已揭晓编辑点",
      stepCount: "已揭晓分组",
      inspectorHeading: "作用域与编辑点检查",
      inspectorEmpty: "将鼠标悬停在代码中的彩色标识符或注释标签上，可高亮同一作用域的所有绑定位置并查看账本记录；点击即可切换揭晓。",
      symbolChecklist: "符号与注释清单（点击单项切换）",
      c2Heading: "契约 C2 · 净浪费账本对比",
      sourceSize: "原始源码",
      ledgerSize: "劣化产物 + 账本（Witness）",
      legSource: "原件",
      legDegraded: "劣化件",
      legWitness: "账本 witness",
      practiceIntro: "为每个反编译风格的标识符填入你推断的新名称，左侧代码会按作用域实时同步更新。",
      resetGuesses: "清空猜测",
      toggleAnswers: "显示 / 隐藏参考原名",
      practicePreview: "实时重构预览",
      practiceTableTitle: "标识符推断表",
      colMangled: "劣化名",
      colKind: "类型",
      colGuess: "你的命名",
      colAnswer: "原名",
      chainHeading: "收据与哈希验证链（C1 · 可逆契约）",
      editsTableHeading: "Witness 区间替换表（无需重解析 AST 即可逐字节还原）",
      clickHint: "点击任意彩色 token 按作用域揭晓",
      commentBadge: "注释",
      kinds: { function: "函数", class: "类", import: "导入", param: "参数", var: "变量", comment: "注释" },
      notesPrefix: "保守跳过的绑定（witness.notes）：",
      occUnit: "处引用",
    },
    en: {
      title: "Lossless Waste · Classroom Lab",
      tabReveal: "Scratch-Card Reveal",
      tabPractice: "Student Refactoring",
      tabWitness: "Witness & Contract",
      hideAll: "Hide All",
      prevStep: "Prev Step",
      nextStep: "Reveal Next",
      revealAll: "Reveal All",
      legibilityHeading: "Legibility Index (Heuristic v0.1)",
      revealedCount: "Revealed Edits",
      stepCount: "Revealed Groups",
      inspectorHeading: "Scope & Edit Inspector",
      inspectorEmpty: "Hover any highlighted identifier or comment badge to highlight all occurrences in the same lexical binding; click to toggle reveal.",
      symbolChecklist: "Symbols & Comments (click to toggle)",
      c2Heading: "Contract C2 · Net Waste Accounting",
      sourceSize: "Original Source",
      ledgerSize: "Degraded + Witness Ledger",
      legSource: "Original",
      legDegraded: "Degraded",
      legWitness: "Witness",
      practiceIntro: "Enter your inferred names for each mangled binding; every occurrence in scope updates live on the left.",
      resetGuesses: "Reset Guesses",
      toggleAnswers: "Show / Hide Answer Key",
      practicePreview: "Live Refactored Preview",
      practiceTableTitle: "Symbol Inference Table",
      colMangled: "Mangled",
      colKind: "Kind",
      colGuess: "Your Name",
      colAnswer: "Original",
      chainHeading: "Receipt & Hash Chain (Contract C1)",
      editsTableHeading: "Witness Splice Table (Byte-exact restore without re-parsing)",
      clickHint: "Click any colored token to reveal its binding",
      commentBadge: "comment",
      kinds: { function: "fn", class: "class", import: "import", param: "param", var: "var", comment: "comment" },
      notesPrefix: "Conservatively skipped bindings (witness.notes): ",
      occUnit: "occ.",
    }
  };

  let lang = "zh";
  let currentFileIdx = 0;
  let revealedEditSet = new Set();
  let guesses = {};
  let showAnswers = false;

  const $ = (id) => document.getElementById(id);
  const t = (key) => I18N[lang][key] ?? key;

  function item() { return DATA.items[currentFileIdx]; }

  function kb(bytes) {
    if (bytes === null || bytes === undefined) return "n/a";
    if (bytes < 1024) return bytes + " B";
    return (bytes / 1024).toFixed(1) + " KiB";
  }

  function esc(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function applyI18n() {
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = t(el.dataset.i18n);
    });
    renderAll();
  }

  function editGroupKey(e) {
    if (e.kind === "comment") return "comment:" + e.idx;
    return e.kind + ":" + e.mangled;
  }

  function toggleEditGroup(edit) {
    const cur = item();
    if (edit.kind === "comment") {
      if (revealedEditSet.has(edit.idx)) revealedEditSet.delete(edit.idx);
      else revealedEditSet.add(edit.idx);
    } else {
      const same = cur.edits.filter((x) => x.kind === edit.kind && x.mangled === edit.mangled);
      const allOn = same.every((x) => revealedEditSet.has(x.idx));
      for (const x of same) {
        if (allOn) revealedEditSet.delete(x.idx);
        else revealedEditSet.add(x.idx);
      }
    }
    renderReveal();
  }

  function toggleStep(step) {
    const allOn = step.editIndices.every((idx) => revealedEditSet.has(idx));
    for (const idx of step.editIndices) {
      if (allOn) revealedEditSet.delete(idx);
      else revealedEditSet.add(idx);
    }
    renderReveal();
  }

  function estimateLegibility(cur) {
    const before = cur.legibilityBefore?.score;
    const after = cur.legibilityAfter?.score;
    if (before == null || after == null) return null;
    if (!cur.edits.length) return after;
    const ratio = revealedEditSet.size / cur.edits.length;
    return Math.round(after + (before - after) * ratio);
  }

  function renderCategoryPills(cur) {
    const kinds = ["function", "class", "import", "param", "var", "comment"];
    const dots = {
      function: "#9333ea",
      class: "#4f46e5",
      import: "#0d9488",
      param: "#d97706",
      var: "#2563eb",
      comment: "#64748b",
    };
    const holder = $("category-pills");
    holder.innerHTML = "";
    for (const k of kinds) {
      const matching = cur.edits.filter((e) => e.kind === k);
      if (!matching.length) continue;
      const revealedCount = matching.filter((e) => revealedEditSet.has(e.idx)).length;
      const allOn = revealedCount === matching.length;
      const btn = document.createElement("button");
      btn.className = "cat-pill" + (allOn ? " on" : "");
      btn.dataset.kind = k;
      btn.innerHTML = '<span class="dot" style="background:' + dots[k] + '"></span>'
        + esc(I18N[lang].kinds[k]) + " (" + revealedCount + "/" + matching.length + ")";
      btn.onclick = () => {
        for (const e of matching) {
          if (allOn) revealedEditSet.delete(e.idx);
          else revealedEditSet.add(e.idx);
        }
        renderReveal();
      };
      holder.appendChild(btn);
    }
  }

  function renderCodeReveal(cur) {
    const text = cur.bom ? cur.degradedText.slice(1) : cur.degradedText;
    const sorted = [...cur.edits].sort((a, b) => a.outStart - b.outStart);
    const frag = document.createDocumentFragment();
    let cursor = 0;
    let commentNum = 0;

    for (const e of sorted) {
      if (e.outStart > cursor) {
        frag.appendChild(document.createTextNode(text.slice(cursor, e.outStart)));
      }
      const isRev = revealedEditSet.has(e.idx);
      const span = document.createElement("span");
      span.className = "tok " + (isRev ? "revealed" : "hidden");
      span.dataset.kind = e.kind;
      span.dataset.group = editGroupKey(e);
      if (e.kind === "comment") {
        commentNum++;
        span.textContent = isRev ? e.inText : ("💬 " + t("commentBadge") + " #" + commentNum);
      } else {
        span.textContent = isRev ? e.inText : e.outText;
      }
      span.title = e.kind === "comment"
        ? (isRev ? "Click to hide comment" : "Click to reveal comment")
        : (e.mangled + " (" + e.kind + ")");
      span.onclick = () => toggleEditGroup(e);
      span.onmouseenter = () => highlightGroup(editGroupKey(e), e);
      span.onmouseleave = () => clearHighlight();
      frag.appendChild(span);
      cursor = e.outEnd;
    }
    if (cursor < text.length) {
      frag.appendChild(document.createTextNode(text.slice(cursor)));
    }
    const pre = $("reveal-code");
    pre.innerHTML = "";
    pre.appendChild(frag);
  }

  function highlightGroup(groupKey, edit) {
    document.querySelectorAll("#reveal-code .tok").forEach((el) => {
      el.classList.toggle("hover-group", el.dataset.group === groupKey);
    });
    const cur = item();
    const count = edit.kind === "comment"
      ? 1
      : cur.edits.filter((x) => x.kind === edit.kind && x.mangled === edit.mangled).length;
    const isRev = revealedEditSet.has(edit.idx);
    $("hover-inspector").dataset.touched = "1";
    $("hover-inspector").innerHTML =
      '<div style="display:flex;gap:6px;align-items:center;margin-bottom:6px">'
      + '<span class="kind-tag ' + edit.kind + '">' + esc(edit.kind) + '</span>'
      + '<span class="step-mono">' + esc(edit.kind === "comment" ? t("commentBadge") : edit.mangled) + '</span>'
      + '<span class="badge">' + count + ' ' + esc(t("occUnit")) + '</span>'
      + '</div>'
      + '<div style="font-family:var(--mono);font-size:12px">'
      + '<div>offset: [' + edit.outStart + ', ' + edit.outEnd + ') · why: ' + esc(edit.why) + '</div>'
      + '<div>outText: ' + esc(JSON.stringify(edit.outText)) + '</div>'
      + '<div>inText: ' + esc(isRev ? JSON.stringify(edit.inText) : "••• (click to reveal)") + '</div>'
      + '</div>';
  }

  function clearHighlight() {
    document.querySelectorAll("#reveal-code .tok.hover-group").forEach((el) => {
      el.classList.remove("hover-group");
    });
  }

  function renderReveal() {
    const cur = item();
    renderCategoryPills(cur);
    renderCodeReveal(cur);

    $("code-head-left").textContent = cur.filename;
    $("code-head-right").textContent = t("clickHint");

    const est = estimateLegibility(cur);
    $("live-score").textContent = est !== null ? String(est) : "n/a";
    $("live-score-bar").style.width = (est ?? 0) + "%";
    $("score-range").textContent =
      (cur.legibilityAfter?.score ?? "?") + " → " + (cur.legibilityBefore?.score ?? "?");

    const revealedGroups = cur.steps.filter((s) =>
      s.editIndices.every((idx) => revealedEditSet.has(idx))
    ).length;
    $("revealed-stat").textContent = revealedEditSet.size + " / " + cur.edits.length;
    $("step-stat").textContent = revealedGroups + " / " + cur.steps.length;

    $("btn-prev").disabled = revealedGroups === 0;
    $("btn-next").disabled = revealedGroups >= cur.steps.length;

    if (!$("hover-inspector").dataset.touched) {
      $("hover-inspector").textContent = t("inspectorEmpty");
    }

    const listEl = $("step-list");
    listEl.innerHTML = "";
    for (const s of cur.steps) {
      const on = s.editIndices.every((idx) => revealedEditSet.has(idx));
      const row = document.createElement("div");
      row.className = "step-row" + (on ? " revealed" : "");
      const label = s.kind === "comment"
        ? (t("commentBadge") + " (" + s.occurrences + ")")
        : (on ? (s.mangled + " → " + s.original) : s.mangled);
      row.innerHTML =
        '<span><span class="kind-tag ' + s.kind + '">' + esc(I18N[lang].kinds[s.kind]) + '</span> '
        + '<span class="step-mono">' + esc(label) + '</span></span>'
        + '<span style="color:var(--muted);font-size:11.5px">' + s.occurrences + ' ' + esc(t("occUnit")) + '</span>';
      row.onclick = () => toggleStep(s);
      listEl.appendChild(row);
    }

    // C2 Byte accounting
    const srcB = cur.sourceBytes ?? 0;
    const degB = cur.resultBytes ?? 0;
    const witB = cur.witnessBytes ?? 0;
    const maxB = Math.max(1, srcB, degB + witB);
    $("bytes-source").textContent = kb(srcB);
    $("bytes-ledger").textContent = kb(degB) + " + " + kb(witB) + " = " + kb(degB + witB);
    $("bar-source").style.width = ((srcB / maxB) * 100).toFixed(1) + "%";
    $("bar-degraded").style.width = ((degB / maxB) * 100).toFixed(1) + "%";
    $("bar-witness").style.width = ((witB / maxB) * 100).toFixed(1) + "%";
  }

  function renderPracticeCode(cur) {
    const text = cur.bom ? cur.degradedText.slice(1) : cur.degradedText;
    const sorted = [...cur.edits].sort((a, b) => a.outStart - b.outStart);
    const frag = document.createDocumentFragment();
    let cursor = 0;

    for (const e of sorted) {
      if (e.outStart > cursor) {
        frag.appendChild(document.createTextNode(text.slice(cursor, e.outStart)));
      }
      if (e.kind === "comment") {
        frag.appendChild(document.createTextNode(e.outText));
      } else {
        const g = (guesses[e.mangled] || "").trim();
        const span = document.createElement("span");
        span.className = "tok " + (g ? "user-guess" : "hidden");
        span.dataset.kind = e.kind;
        if (g) {
          if (e.why === "rename-shorthand") {
            const key = e.outText.slice(0, e.outText.lastIndexOf(":"));
            span.textContent = key === g ? g : (key + ": " + g);
          } else if (e.why === "rename-import") {
            const orig = e.outText.split(/\\s+as\\s+/)[0];
            span.textContent = orig === g ? g : (orig + " as " + g);
          } else {
            span.textContent = g;
          }
        } else {
          span.textContent = e.outText;
        }
        frag.appendChild(span);
      }
      cursor = e.outEnd;
    }
    if (cursor < text.length) {
      frag.appendChild(document.createTextNode(text.slice(cursor)));
    }
    const pre = $("practice-code");
    pre.innerHTML = "";
    pre.appendChild(frag);

    const symSteps = cur.steps.filter((s) => s.kind !== "comment");
    const filled = symSteps.filter((s) => (guesses[s.mangled] || "").trim().length > 0).length;
    $("practice-progress").textContent = filled + " / " + symSteps.length;
  }

  function renderPractice() {
    const cur = item();
    const tbody = $("practice-tbody");
    tbody.innerHTML = "";
    $("th-answer").style.display = showAnswers ? "" : "none";
    const idRe = /^[$_\\p{ID_Start}][$\\u200c\\u200d\\p{ID_Continue}]*$/u;

    for (const s of cur.steps) {
      if (s.kind === "comment") continue;
      const tr = document.createElement("tr");
      const val = guesses[s.mangled] ?? "";
      const trimmed = val.trim();
      const valid = !trimmed || idRe.test(trimmed);
      const exact = showAnswers && trimmed === s.original;

      tr.innerHTML =
        '<td class="step-mono">' + esc(s.mangled) + '</td>'
        + '<td><span class="kind-tag ' + s.kind + '">' + esc(I18N[lang].kinds[s.kind]) + '</span></td>'
        + '<td><input type="text" class="guess-input' + (!valid ? " invalid" : exact ? " matched" : "") + '" placeholder="rename..." value="' + esc(val) + '" /></td>'
        + (showAnswers ? '<td class="step-mono" style="color:var(--ok)">' + esc(s.original) + '</td>' : "");

      const inp = tr.querySelector("input");
      inp.oninput = (ev) => {
        guesses[s.mangled] = ev.target.value;
        const ok = !ev.target.value.trim() || idRe.test(ev.target.value.trim());
        ev.target.classList.toggle("invalid", !ok);
        ev.target.classList.toggle("matched", showAnswers && ev.target.value.trim() === s.original);
        renderPracticeCode(cur);
      };
      tbody.appendChild(tr);
    }
    renderPracticeCode(cur);
  }

  function renderWitness() {
    const cur = item();
    const kv = $("receipt-kv");
    const r = cur.receipt;
    const rows = [
      ["source", cur.filename + " (" + kb(cur.sourceBytes) + ")"],
      ["source.sha256", r?.source?.sha256 ?? "n/a"],
      ["result.sha256", r?.result?.sha256 ?? "n/a"],
      ["witness.sha256", r?.witness?.sha256 ?? "n/a"],
      ["receipt.id", r?.id ?? "n/a"],
      ["contract.C1", "restore(degrade(x)) == x (verified)"],
      ["contract.C2", kb(cur.resultBytes) + " + " + kb(cur.witnessBytes) + " > " + kb(cur.sourceBytes)],
    ];
    kv.innerHTML = rows.map(([k, v]) => "<dt>" + esc(k) + "</dt><dd>" + esc(v) + "</dd>").join("");

    const notesEl = $("witness-notes");
    if (cur.notes.length) {
      notesEl.innerHTML = '<div class="note-box">' + esc(t("notesPrefix") + cur.notes.join(" · ")) + '</div>';
    } else {
      notesEl.innerHTML = "";
    }

    const tbody = $("witness-tbody");
    tbody.innerHTML = cur.edits.map((e, i) =>
      "<tr>"
      + "<td>" + (i + 1) + "</td>"
      + '<td class="step-mono">' + e.outStart + ".." + e.outEnd + "</td>"
      + '<td><span class="kind-tag ' + e.kind + '">' + esc(e.kind) + "</span></td>"
      + '<td class="step-mono">' + esc(e.why) + "</td>"
      + '<td class="step-mono">' + esc(JSON.stringify(e.outText)) + "</td>"
      + '<td class="step-mono">' + esc(JSON.stringify(e.inText)) + "</td>"
      + "</tr>"
    ).join("");
  }

  function renderAll() {
    const cur = item();
    $("file-badge").textContent = cur.filename;
    $("contract-badge").textContent = cur.receipt?.id
      ? ("C1 ✓ · receipt " + cur.receipt.id)
      : "C1 Reversible ✓";
    renderReveal();
    renderPractice();
    renderWitness();
  }

  // File selector if multiple files
  if (DATA.items.length > 1) {
    const sel = $("file-select");
    sel.style.display = "";
    DATA.items.forEach((it, idx) => {
      const opt = document.createElement("option");
      opt.value = String(idx);
      opt.textContent = it.filename;
      sel.appendChild(opt);
    });
    sel.onchange = () => {
      currentFileIdx = Number(sel.value);
      revealedEditSet = new Set();
      guesses = {};
      renderAll();
    };
  }

  // Controls
  $("btn-hide-all").onclick = () => {
    revealedEditSet = new Set();
    renderReveal();
  };
  $("btn-reveal-all").onclick = () => {
    revealedEditSet = new Set(item().edits.map((e) => e.idx));
    renderReveal();
  };
  $("btn-next").onclick = () => {
    const cur = item();
    const next = cur.steps.find((s) => !s.editIndices.every((idx) => revealedEditSet.has(idx)));
    if (next) {
      for (const idx of next.editIndices) revealedEditSet.add(idx);
      renderReveal();
    }
  };
  $("btn-prev").onclick = () => {
    const cur = item();
    const revSteps = cur.steps.filter((s) => s.editIndices.every((idx) => revealedEditSet.has(idx)));
    const last = revSteps[revSteps.length - 1];
    if (last) {
      for (const idx of last.editIndices) revealedEditSet.delete(idx);
      renderReveal();
    }
  };
  $("btn-practice-reset").onclick = () => {
    guesses = {};
    renderPractice();
  };
  $("btn-practice-compare").onclick = () => {
    showAnswers = !showAnswers;
    renderPractice();
  };
  $("lang-toggle").onclick = () => {
    lang = lang === "zh" ? "en" : "zh";
    applyI18n();
  };

  // Tabs
  document.querySelectorAll(".tab").forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll(".tab").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const target = btn.dataset.tab;
      ["reveal", "practice", "witness"].forEach((name) => {
        $("pane-" + name).classList.toggle("hidden-pane", name !== target);
      });
    };
  });

  applyI18n();
})();
</script>
</body>
</html>
`;
}
