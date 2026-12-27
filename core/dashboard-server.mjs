/**
 * agy-code-mode — Local HTML Dashboard Server (`cm web`)
 * Zero external dependencies. Serves a rich, live dark-mode HTML dashboard on 127.0.0.1.
 */

import http from 'node:http';
import { execFile } from 'node:child_process';

const DASHBOARD_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Code Mode Savings Monitor</title>
<style>
  :root {
    --bg: #0b1120;
    --surface: #111827;
    --card: #162033;
    --border: #24324a;
    --text: #e2e8f0;
    --muted: #94a3b8;
    --accent: #38bdf8;
    --accent2: #818cf8;
    --good: #34d399;
    --warn: #fbbf24;
    --err: #f87171;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
    background: var(--bg);
    color: var(--text);
    line-height: 1.48;
    padding: 22px 24px 36px;
    max-width: 1340px;
    margin: 0 auto;
  }
  header {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
    gap: 14px; margin-bottom: 18px; padding-bottom: 14px; border-bottom: 1px solid var(--border);
  }
  .title-wrap { display: flex; align-items: center; gap: 12px; }
  .badge-live {
    display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600;
    color: var(--good); background: rgba(52, 211, 153, 0.12); border: 1px solid rgba(52, 211, 153, 0.35);
    padding: 4px 10px; border-radius: 999px;
  }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--good); animation: pulse 2s infinite; }
  @keyframes pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.35; } }
  h1 { font-size: 22px; font-weight: 700; letter-spacing: -0.02em; }
  .subtitle { color: var(--muted); font-size: 13px; margin-top: 2px; }
  .controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .tab, select, input[type="search"] {
    background: var(--surface); color: var(--text); border: 1px solid var(--border);
    padding: 7px 12px; border-radius: 8px; font-size: 13px;
  }
  .tab { color: var(--muted); font-weight: 600; cursor: pointer; transition: all 0.15s; }
  .tab:hover { color: var(--text); border-color: var(--accent); }
  .tab.active { background: rgba(56, 189, 248, 0.16); color: var(--accent); border-color: var(--accent); }
  .plain-box {
    background: rgba(56, 189, 248, 0.08); border: 1px solid rgba(56, 189, 248, 0.28);
    border-radius: 10px; padding: 13px 16px; margin-bottom: 18px; font-size: 13.5px; color: #dbeafe;
  }
  .kpi-grid {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(195px, 1fr));
    gap: 12px; margin-bottom: 18px;
  }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 16px 18px; }
  .kpi-label { font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); font-weight: 600; }
  .kpi-value { font-size: 26px; font-weight: 700; margin-top: 6px; color: #f8fafc; }
  .kpi-value.accent { color: var(--accent); }
  .kpi-value.good { color: var(--good); }
  .kpi-value.warn { color: var(--warn); }
  .kpi-sub { font-size: 12px; color: var(--muted); margin-top: 5px; }
  .two-col { display: grid; grid-template-columns: repeat(auto-fit, minmax(380px, 1fr)); gap: 16px; margin-bottom: 18px; }
  .section-title {
    font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em;
    color: var(--muted); margin-bottom: 12px; display: flex; justify-content: space-between; align-items: center; gap: 8px;
  }
  .chart-wrap {
    display: flex; align-items: flex-end; gap: 4px; height: 130px;
    padding: 8px 4px 0; border-bottom: 1px solid var(--border);
  }
  .chart-col { flex: 1; display: flex; flex-direction: column; align-items: center; height: 100%; justify-content: flex-end; min-width: 14px; }
  .chart-bar {
    width: 100%; max-width: 28px; min-height: 2px; border-radius: 4px 4px 0 0;
    background: linear-gradient(180deg, var(--accent), var(--accent2)); transition: height 0.25s;
  }
  .chart-bar.zero { background: rgba(148, 163, 184, 0.16); }
  .chart-labels { display: flex; gap: 4px; margin-top: 6px; }
  .chart-lbl { flex: 1; text-align: center; font-size: 10px; color: var(--muted); overflow: hidden; }
  .pc-row, .proj-row {
    display: flex; flex-direction: column; gap: 5px;
    padding: 9px 0; border-bottom: 1px solid rgba(36, 50, 74, 0.6);
  }
  .pc-row:last-child, .proj-row:last-child { border-bottom: none; }
  .row-top { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
  .row-name { font-weight: 600; font-size: 13.5px; }
  .row-meta { font-size: 12px; color: var(--muted); }
  .bar-track { height: 7px; background: var(--surface); border-radius: 999px; overflow: hidden; }
  .bar-fill { height: 100%; background: linear-gradient(90deg, var(--accent), var(--accent2)); border-radius: 999px; transition: width 0.3s; }
  .bar-fill.good { background: linear-gradient(90deg, #10b981, #34d399); }
  .pills { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 8px; }
  .pill { font-size: 12px; background: var(--surface); border: 1px solid var(--border); padding: 4px 10px; border-radius: 999px; color: var(--text); }
  .pill span { color: var(--accent); font-weight: 700; margin-left: 4px; }
  .table-controls { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; align-items: center; }
  .table-wrap { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  th {
    text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em;
    color: var(--muted); padding: 8px 9px; border-bottom: 1px solid var(--border); white-space: nowrap;
  }
  td { padding: 8px 9px; border-bottom: 1px solid rgba(36, 50, 74, 0.5); vertical-align: middle; }
  tr:last-child td { border-bottom: none; }
  .status-ok { color: var(--good); font-weight: 700; font-size: 11px; }
  .status-err { color: var(--err); font-weight: 700; font-size: 11px; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
  .method-box {
    margin-top: 18px; background: var(--surface); border: 1px solid var(--border);
    border-radius: 10px; padding: 12px 16px; font-size: 12px; color: var(--muted);
  }
  footer { margin-top: 14px; color: var(--muted); font-size: 12px; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
</style>
</head>
<body>
  <header>
    <div>
      <div class="title-wrap">
        <h1>Code Mode Savings Monitor</h1>
        <span class="badge-live"><span class="dot"></span>Live (5s)</span>
      </div>
      <div class="subtitle" id="subline">Loading synced multi-PC stats...</div>
    </div>
    <div class="controls">
      <button class="tab active" data-range="today">Today</button>
      <button class="tab" data-range="last7Days">Last 7 Days</button>
      <button class="tab" data-range="allTime">All Time</button>
      <button class="tab" id="refreshBtn">Refresh</button>
    </div>
  </header>

  <div class="plain-box" id="plainSummary">Loading plain-English summary...</div>

  <section class="kpi-grid">
    <div class="card">
      <div class="kpi-label">Tokens Kept Out of Chat</div>
      <div class="kpi-value accent" id="kpiTokens">—</div>
      <div class="kpi-sub" id="kpiTokensSub">—</div>
    </div>
    <div class="card">
      <div class="kpi-label">Antigravity Total Used (This PC)</div>
      <div class="kpi-value" id="kpiAgyTotal">—</div>
      <div class="kpi-sub" id="kpiAgySub">—</div>
    </div>
    <div class="card">
      <div class="kpi-label">Data Compression</div>
      <div class="kpi-value good" id="kpiCompress">—</div>
      <div class="kpi-sub" id="kpiCompressSub">—</div>
    </div>
    <div class="card">
      <div class="kpi-label">Runs &amp; Files</div>
      <div class="kpi-value" id="kpiRuns">—</div>
      <div class="kpi-sub" id="kpiRunsSub">—</div>
    </div>
    <div class="card">
      <div class="kpi-label">Est. Turns &amp; Time Saved</div>
      <div class="kpi-value" id="kpiTime">—</div>
      <div class="kpi-sub" id="kpiTimeSub">—</div>
    </div>
    <div class="card">
      <div class="kpi-label">Script Speed</div>
      <div class="kpi-value" id="kpiSpeed">—</div>
      <div class="kpi-sub" id="kpiSpeedSub">—</div>
    </div>
    <div class="card">
      <div class="kpi-label">Reliability</div>
      <div class="kpi-value good" id="kpiRel">—</div>
      <div class="kpi-sub" id="kpiRelSub">—</div>
    </div>
  </section>

  <section class="card" style="margin-bottom:18px;">
    <div class="section-title">
      <span id="chartTitle">Tokens Saved Over Time</span>
      <div class="controls">
        <button class="tab active" data-chart="hourly" style="padding:4px 10px;font-size:11.5px;">Last 24 Hours</button>
        <button class="tab" data-chart="daily" style="padding:4px 10px;font-size:11.5px;">Last 14 Days</button>
      </div>
    </div>
    <div class="chart-wrap" id="chartBars"></div>
    <div class="chart-labels" id="chartLabels"></div>
  </section>

  <section class="two-col">
    <div class="card">
      <div class="section-title"><span>By PC (All Time)</span><span id="pcCount" class="row-meta"></span></div>
      <div id="pcList"></div>
      <div class="section-title" style="margin-top:16px;"><span>Read vs. Write Split</span></div>
      <div id="rwSplit" class="row-meta"></div>
      <div class="section-title" style="margin-top:16px;"><span>Most-Used Actions</span></div>
      <div class="pills" id="opsList"></div>
    </div>
    <div class="card">
      <div class="section-title"><span>Top Projects (All Time)</span><span id="projCount" class="row-meta"></span></div>
      <div id="projList"></div>
    </div>
  </section>

  <section class="card" style="margin-bottom:18px;">
    <div class="section-title"><span>Top 5 Biggest Single-Run Saves</span><span class="row-meta">Highest compression wins</span></div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>Time</th><th>PC</th><th>Project</th><th>Files</th><th>Scanned → Returned</th><th>Tokens Saved</th><th>Speed</th><th>Actions</th></tr>
        </thead>
        <tbody id="biggestBody"></tbody>
      </table>
    </div>
  </section>

  <section class="card">
    <div class="section-title"><span>Recent Runs (Latest 50 Across All PCs)</span><span class="row-meta" id="recentMeta"></span></div>
    <div class="table-controls">
      <input type="search" id="searchInput" placeholder="Filter by project, action, PC..." style="min-width:240px;">
      <select id="hostFilter"><option value="">All PCs</option></select>
      <select id="statusFilter">
        <option value="">All Status</option>
        <option value="ok">OK only</option>
        <option value="err">Errors only</option>
      </select>
    </div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>Time</th><th>PC</th><th>Project</th><th>Status</th><th>Files</th><th>Scanned → Out</th><th>Comp %</th><th>Tokens Saved</th><th>Speed</th><th>Actions</th></tr>
        </thead>
        <tbody id="recentBody"></tbody>
      </table>
    </div>
  </section>

  <div class="method-box">
    <strong>How these numbers work (honest accounting):</strong>
    <span id="methodText"></span>
  </div>

  <footer>
    <span id="logDirFooter">Log folder: —</span>
    <span id="updatedFooter">Last updated: —</span>
  </footer>

<script>
  let currentRange = 'today';
  let currentChart = 'hourly';
  let lastData = null;

  const fmtNum = (n) => Number(n || 0).toLocaleString();
  const fmtBytes = (b) => {
    b = Number(b || 0);
    if (b < 1024) return b + ' B';
    if (b < 1048576) return (b / 1024).toFixed(1) + ' KB';
    return (b / 1048576).toFixed(2) + ' MB';
  };
  const fmtTime = (iso) => {
    if (!iso) return '—';
    const d = new Date(iso);
    return isNaN(d) ? '—' : d.toLocaleString(undefined, { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));

  function renderChart(s) {
    const series = currentChart === 'hourly' ? (s.hourly || []) : (s.daily || []);
    const maxTok = Math.max(1, ...series.map((x) => x.tokensSaved || 0));
    const maxRuns = Math.max(1, ...series.map((x) => x.runs || 0));
    document.getElementById('chartTitle').textContent = currentChart === 'hourly'
      ? 'Tokens Saved by Hour (Last 24 Hours)' : 'Tokens Saved by Day (Last 14 Days)';

    document.getElementById('chartBars').innerHTML = series.map((pt) => {
      const pct = pt.tokensSaved > 0 ? Math.max(6, Math.round((pt.tokensSaved / maxTok) * 100))
        : (pt.runs > 0 ? Math.max(4, Math.round((pt.runs / maxRuns) * 20)) : 2);
      const cls = pt.tokensSaved > 0 ? 'chart-bar' : 'chart-bar zero';
      const tip = pt.label + ': ' + pt.runs + ' runs, ~' + fmtNum(pt.tokensSaved) + ' tokens saved, ' + pt.filesRead + ' files read';
      return '<div class="chart-col" title="' + esc(tip) + '"><div class="' + cls + '" style="height:' + pct + '%"></div></div>';
    }).join('');

    document.getElementById('chartLabels').innerHTML = series.map((pt, idx) => {
      const show = currentChart === 'daily' || idx % 2 === 0;
      return '<div class="chart-lbl">' + (show ? esc(pt.label) : '') + '</div>';
    }).join('');
  }

  function renderRecent(s) {
    const q = (document.getElementById('searchInput').value || '').trim().toLowerCase();
    const hostF = document.getElementById('hostFilter').value;
    const statusF = document.getElementById('statusFilter').value;
    const all = s.recentRuns || [];
    const filtered = all.filter((r) => {
      if (hostF && r.host !== hostF) return false;
      if (statusF === 'ok' && !r.ok) return false;
      if (statusF === 'err' && r.ok) return false;
      if (q) {
        const hay = (r.host + ' ' + r.cwd + ' ' + Object.keys(r.ops || {}).join(' ') + ' ' + r.mode).toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    document.getElementById('recentMeta').textContent = 'Showing ' + filtered.length + ' of ' + all.length;
    document.getElementById('recentBody').innerHTML = filtered.map((r) => {
      const ops = Object.keys(r.ops || {}).slice(0, 4).join(', ') || r.mode;
      return '<tr>' +
        '<td class="mono">' + esc(fmtTime(r.ts)) + '</td>' +
        '<td>' + esc(r.host) + '</td>' +
        '<td class="mono">' + esc(r.cwd) + '</td>' +
        '<td><span class="' + (r.ok ? 'status-ok' : 'status-err') + '">' + (r.ok ? 'OK' : 'ERR') + '</span></td>' +
        '<td class="mono">' + (r.filesRead || 0) + 'r / ' + (r.filesChanged || 0) + 'w</td>' +
        '<td class="mono">' + fmtBytes(r.scannedChars) + ' → ' + fmtBytes(r.outChars) + '</td>' +
        '<td class="mono">' + (r.compressionPct || 0) + '%</td>' +
        '<td class="mono">~' + fmtNum(r.estTokensAvoided) + '</td>' +
        '<td class="mono">' + fmtNum(r.ms) + ' ms</td>' +
        '<td class="mono" style="color:var(--muted)">' + esc(ops) + '</td>' +
      '</tr>';
    }).join('') || '<tr><td colspan="10" class="row-meta">No matching runs</td></tr>';
  }

  function render() {
    if (!lastData) return;
    const s = lastData;
    document.getElementById('logDirFooter').textContent = 'Log folder: ' + (s.logDir || '—');
    document.getElementById('updatedFooter').textContent = 'Last updated: ' + new Date().toLocaleTimeString();
    document.getElementById('methodText').textContent = s.method || '';

    if (!s.allTime) {
      document.getElementById('subline').textContent = 'No runs logged yet.';
      document.getElementById('plainSummary').textContent = 'No Code Mode runs recorded yet. Once Gemini runs cm on any PC, live savings will appear here automatically.';
      return;
    }

    const d = s[currentRange] || s.allTime;
    const rangeLabel = currentRange === 'today' ? 'Today' : currentRange === 'last7Days' ? 'In the last 7 days' : 'All time';
    const okPct = d.runs ? Math.round((d.okRuns / d.runs) * 100) : 100;
    const books = (d.estTokensAvoided / 100000).toFixed(1);
    const codeLines = Math.round(d.estTokensAvoided / 10);

    const rawTok = d.estTokensTotal || (d.estTokensAvoided + d.estTokensReturned);
    const savedPctOfRaw = rawTok > 0 ? Math.round((d.estTokensAvoided / rawTok) * 100) : 0;
    const agy = s.antigravityUsage ? (s.antigravityUsage[currentRange] || s.antigravityUsage.allTime) : null;
    const agyExtra = agy && agy.freshTokens > 0
      ? ' For comparison, your total Antigravity usage on this PC was <strong>' + fmtNum(agy.freshTokens) + ' fresh tokens</strong> (' + fmtNum(agy.totalTokens) + ' incl. cache) across ' + fmtNum(agy.chats) + ' chats.'
      : '';

    document.getElementById('subline').textContent = 'Viewing ' + rangeLabel + ' across ' + Object.keys(s.byHost || {}).length + ' PC(s) · This PC: ' + (s.thisHost || '—');
    document.getElementById('plainSummary').innerHTML =
      '<strong>In plain English (' + esc(rangeLabel.toLowerCase()) + '):</strong> Out of <strong>~' + fmtNum(rawTok) + ' raw tokens</strong> Code Mode scanned, it kept <strong>~' + fmtNum(d.estTokensAvoided) + ' (' + savedPctOfRaw + '%)</strong> out of your chats — about <strong>' + books + ' full books</strong> (~' + fmtNum(codeLines) + ' lines of code) — and only sent ~' + fmtNum(d.estTokensReturned) + ' tokens back.' + agyExtra;

    document.getElementById('kpiTokens').textContent = '~' + fmtNum(d.estTokensAvoided);
    document.getElementById('kpiTokensSub').textContent = 'of ~' + fmtNum(rawTok) + ' raw (' + savedPctOfRaw + '% saved · ~' + fmtNum(d.estTokensReturned) + ' sent)';

    if (agy) {
      document.getElementById('kpiAgyTotal').textContent = fmtNum(agy.freshTokens);
      document.getElementById('kpiAgySub').textContent = 'fresh (in+out) · ' + fmtNum(agy.totalTokens) + ' incl. cache · ' + fmtNum(agy.chats) + ' chats';
    } else {
      document.getElementById('kpiAgyTotal').textContent = '—';
      document.getElementById('kpiAgySub').textContent = 'No local Antigravity transcripts found';
    }

    document.getElementById('kpiCompress').textContent = (d.compressionPct || 0) + '%';
    document.getElementById('kpiCompressSub').textContent = fmtBytes(d.rawCharsScanned) + ' scanned → ' + fmtBytes(d.charsReturned) + ' returned';

    document.getElementById('kpiRuns').textContent = fmtNum(d.runs) + ' runs';
    document.getElementById('kpiRunsSub').textContent = fmtNum(d.filesRead) + ' read · ' + fmtNum((d.filesEdited || 0) + (d.filesWritten || 0)) + ' edited/written';

    document.getElementById('kpiTime').textContent = '~' + (d.estTimeSaved || '0s');
    document.getElementById('kpiTimeSub').textContent = '~' + fmtNum(d.estTurnsSaved) + ' extra turns avoided';

    document.getElementById('kpiSpeed').textContent = fmtNum(d.medianMs) + ' ms';
    document.getElementById('kpiSpeedSub').textContent = 'avg ' + fmtNum(d.avgMs) + ' ms · p95 ' + fmtNum(d.p95Ms) + ' ms · max ' + fmtNum(d.slowestMs) + ' ms';

    const relEl = document.getElementById('kpiRel');
    relEl.textContent = okPct + '%';
    relEl.className = 'kpi-value ' + (okPct >= 85 ? 'good' : 'warn');
    document.getElementById('kpiRelSub').textContent = fmtNum(d.okRuns) + ' OK · ' + fmtNum(d.errRuns) + ' errors/retries';

    renderChart(s);

    // By PC + populate hostFilter
    const hosts = Object.entries(s.byHost || {});
    document.getElementById('pcCount').textContent = hosts.length + ' PCs';
    const hostSel = document.getElementById('hostFilter');
    const prevHost = hostSel.value;
    hostSel.innerHTML = '<option value="">All PCs</option>' + hosts.map(([n]) => '<option value="' + esc(n) + '">' + esc(n) + '</option>').join('');
    hostSel.value = prevHost;

    const maxHostTok = Math.max(1, ...hosts.map(([, v]) => v.estTokensAvoided || 0));
    document.getElementById('pcList').innerHTML = hosts.map(([name, v]) => {
      const pct = Math.max(3, Math.round(((v.estTokensAvoided || 0) / maxHostTok) * 100));
      const tag = name === s.thisHost ? ' (this PC)' : '';
      return '<div class="pc-row">' +
        '<div class="row-top"><span class="row-name">' + esc(name) + '<span class="row-meta">' + tag + '</span></span>' +
        '<span class="mono">~' + fmtNum(v.estTokensAvoided) + ' tok</span></div>' +
        '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%"></div></div>' +
        '<div class="row-meta">' + fmtNum(v.runs) + ' runs · ' + fmtNum(v.filesRead) + ' read · ~' + esc(v.estTimeSaved) + ' · last ' + esc(fmtTime(v.lastActive)) + '</div>' +
      '</div>';
    }).join('');

    // Read vs Write split
    const rwPct = d.runs ? Math.round((d.readOnlyRuns / d.runs) * 100) : 100;
    document.getElementById('rwSplit').innerHTML =
      '<div class="row-top" style="margin-bottom:5px;"><span>Read-only: ' + fmtNum(d.readOnlyRuns) + ' (' + rwPct + '%)</span><span>Write-enabled: ' + fmtNum(d.writeRuns) + ' (' + (100 - rwPct) + '%)</span></div>' +
      '<div class="bar-track"><div class="bar-fill good" style="width:' + rwPct + '%"></div></div>';

    // Top Actions
    document.getElementById('opsList').innerHTML = (s.topOps || []).map((o) =>
      '<span class="pill">' + esc(o.op) + '<span>' + fmtNum(o.count) + '</span></span>'
    ).join('') || '<span class="row-meta">No actions logged yet</span>';

    // Top Projects
    const projs = s.topProjects || [];
    document.getElementById('projCount').textContent = projs.length + ' shown';
    const maxProjTok = Math.max(1, ...projs.map((p) => p.estTokensAvoided || 0));
    document.getElementById('projList').innerHTML = projs.map((p) => {
      const pct = Math.max(3, Math.round(((p.estTokensAvoided || 0) / maxProjTok) * 100));
      return '<div class="proj-row">' +
        '<div class="row-top"><span class="row-name">' + esc(p.project) + '</span><span class="mono">~' + fmtNum(p.estTokensAvoided) + ' tok</span></div>' +
        '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%"></div></div>' +
        '<div class="row-meta">' + fmtNum(p.runs) + ' runs · ' + fmtNum(p.filesRead) + ' read · ' + fmtNum((p.filesEdited || 0) + (p.filesWritten || 0)) + ' edited · ' + (p.compressionPct || 0) + '% shrunk · avg ' + fmtNum(p.avgMs) + 'ms</div>' +
      '</div>';
    }).join('') || '<span class="row-meta">No projects yet</span>';

    // Top 5 Biggest Single-Run Saves
    document.getElementById('biggestBody').innerHTML = (s.biggestRuns || []).map((r) => {
      const ops = Object.keys(r.ops || {}).slice(0, 4).join(', ') || 'stdin';
      return '<tr>' +
        '<td class="mono">' + esc(fmtTime(r.ts)) + '</td>' +
        '<td>' + esc(r.host) + '</td>' +
        '<td class="mono">' + esc(r.cwd) + '</td>' +
        '<td class="mono">' + (r.filesRead || 0) + ' read</td>' +
        '<td class="mono">' + fmtBytes(r.scannedChars) + ' → ' + fmtBytes(r.outChars) + '</td>' +
        '<td class="mono" style="color:var(--accent);font-weight:700;">~' + fmtNum(r.estTokensAvoided) + '</td>' +
        '<td class="mono">' + fmtNum(r.ms) + ' ms</td>' +
        '<td class="mono" style="color:var(--muted)">' + esc(ops) + '</td>' +
      '</tr>';
    }).join('') || '<tr><td colspan="8" class="row-meta">No runs yet</td></tr>';

    renderRecent(s);
  }

  async function refresh() {
    try {
      const res = await fetch('/api/stats', { cache: 'no-store' });
      lastData = await res.json();
      render();
    } catch (e) {
      document.getElementById('subline').textContent = 'Waiting for local server...';
    }
  }

  document.querySelectorAll('.tab[data-range]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab[data-range]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      currentRange = btn.dataset.range;
      render();
    });
  });
  document.querySelectorAll('.tab[data-chart]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab[data-chart]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      currentChart = btn.dataset.chart;
      if (lastData) renderChart(lastData);
    });
  });
  document.getElementById('refreshBtn').addEventListener('click', refresh);
  document.getElementById('searchInput').addEventListener('input', () => lastData && renderRecent(lastData));
  document.getElementById('hostFilter').addEventListener('change', () => lastData && renderRecent(lastData));
  document.getElementById('statusFilter').addEventListener('change', () => lastData && renderRecent(lastData));

  refresh();
  setInterval(refresh, 5000);
</script>
</body>
</html>
`;

function openBrowser(url) {
  if (process.platform === 'win32') {
    execFile('cmd.exe', ['/c', 'start', '', url], { windowsHide: true }, () => {});
  } else if (process.platform === 'darwin') {
    execFile('open', [url], () => {});
  } else {
    execFile('xdg-open', [url], () => {});
  }
}

export async function isServerRunning(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/health', timeout: 800 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

export function createDashboardServer(getStats) {
  return http.createServer(async (req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    if (urlPath === '/health') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('ok');
      return;
    }
    if (urlPath === '/api/stats') {
      try {
        const data = await getStats(50);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(data));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }
    if (urlPath === '/' || urlPath === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(DASHBOARD_HTML);
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  });
}

export async function startDashboardServer(getStats, opts = {}) {
  const port = opts.port !== undefined ? Number(opts.port) : 4789;
  const open = opts.open !== false;
  const url = `http://127.0.0.1:${port}`;

  if (port !== 0 && (await isServerRunning(port))) {
    if (open) openBrowser(url);
    return { alreadyRunning: true, url, server: null };
  }

  const server = createDashboardServer(getStats);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  const actualPort = server.address().port;
  const actualUrl = `http://127.0.0.1:${actualPort}`;
  if (open) openBrowser(actualUrl);
  return { alreadyRunning: false, url: actualUrl, server };
}
