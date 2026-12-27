#!/usr/bin/env node
/**
 * agy-code-mode CLI (`cm`)
 * Executes batched async JS snippets with the workspace toolkit (`cm`) pre-injected,
 * keeping raw intermediate data out of the LLM context window.
 *
 * Usage:
 *   @' ...js... '@ | cm                     # PowerShell stdin (zero quoting issues)
 *   cm -e "return await cm.fileTree()"      # Inline expression
 *   cm -f script.mjs                        # Run script file
 *   cm tree [dir]                           # Quick subcommands
 *   cm grep <pattern> [glob]
 *   cm symbols [glob]
 *   cm git
 *   cm tools [query]
 *   cm describe <tool1,tool2>
 */

import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createToolkit } from '../core/toolkit.mjs';
import { startDashboardServer } from '../core/dashboard-server.mjs';

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

function parseArgs(argv) {
  const opts = {
    cwd: process.cwd(),
    allowWrites: false,
    maxOut: 8000,
    timeoutMs: 30000,
    evalCode: null,
    file: null,
    noLog: false,
    pretty: false,
    positional: [],
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--cwd' && argv[i + 1]) {
      opts.cwd = argv[++i];
    } else if (arg === '--allow-writes') {
      opts.allowWrites = true;
    } else if (arg === '--max-out' && argv[i + 1]) {
      opts.maxOut = Number(argv[++i]) || 8000;
    } else if (arg === '--timeout' && argv[i + 1]) {
      opts.timeoutMs = Number(argv[++i]) || 30000;
    } else if ((arg === '-e' || arg === '--eval') && argv[i + 1]) {
      opts.evalCode = argv[++i];
    } else if ((arg === '-f' || arg === '--file') && argv[i + 1]) {
      opts.file = argv[++i];
    } else if (arg === '--no-log') {
      opts.noLog = true;
    } else if (arg === '--pretty') {
      opts.pretty = true;
    } else {
      opts.positional.push(arg);
    }
  }
  return opts;
}

async function readStdin() {
  if (process.stdin.isTTY) return '';
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function formatOutput(value, maxOut, pretty) {
  let text;
  if (typeof value === 'string') {
    text = value;
  } else if (value === undefined) {
    text = '';
  } else {
    text = JSON.stringify(value, null, pretty ? 2 : 0);
  }
  if (text.length > maxOut) {
    const omitted = text.length - maxOut;
    return `${text.slice(0, maxOut)}\n...[cm truncated ${omitted} chars; refine filter or pass --max-out ${text.length}]`;
  }
  return text;
}

const HOST_TAG = os.hostname().replace(/[^A-Za-z0-9_-]/g, '_').toUpperCase();
const DEFAULT_CACHE_DIR = path.join(os.homedir(), '.gemini', 'cache');
const AGY_BRAIN_DIR = path.join(os.homedir(), '.gemini', 'antigravity', 'brain');
let agyUsageCache = { ts: 0, data: null };

function resolveLogDir() {
  if (process.env.AGY_CM_LOG_DIR) return process.env.AGY_CM_LOG_DIR;
  try {
    const cfgPath = path.join(DEFAULT_CACHE_DIR, 'agy-code-mode-config.json');
    const cfg = JSON.parse(fsSync.readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, ''));
    if (cfg && typeof cfg.logDir === 'string' && cfg.logDir.trim()) return cfg.logDir.trim();
  } catch {
    // No local config override; fall back to default cache dir
  }
  return DEFAULT_CACHE_DIR;
}

const LOG_DIR = resolveLogDir();
const LOG_PATH = path.join(LOG_DIR, `agy-code-mode-runs-${HOST_TAG}.jsonl`);

function formatDuration(sec) {
  if (sec < 60) return `${sec}s`;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${m}m`;
  return s ? `${m}m ${s}s` : `${m}m`;
}

async function readAllLogRows() {
  const dirsToCheck = new Set([LOG_DIR, path.join(os.homedir(), '.gemini', 'cache')]);
  const rows = [];
  for (const dir of dirsToCheck) {
    let entries;
    try {
      entries = await fs.readdir(dir);
    } catch {
      continue;
    }
    const logFiles = entries.filter((f) => /^agy-code-mode-runs(?:-[^.]+)?\.jsonl$/i.test(f));
    for (const file of logFiles) {
      const m = file.match(/^agy-code-mode-runs-(.+)\.jsonl$/i);
      const inferredHost = m ? m[1] : HOST_TAG;
      try {
        const raw = await fs.readFile(path.join(dir, file), 'utf8');
        for (const line of raw.split(/\r?\n/)) {
          if (!line.trim()) continue;
          try {
            const obj = JSON.parse(line);
            if (!obj.host) obj.host = inferredHost;
            rows.push(obj);
          } catch {
            // skip malformed line
          }
        }
      } catch {
        // ignore unreadable file
      }
    }
  }
  // Deduplicate identical (ts, host, mode, outChars) in case local + shared overlap
  const seen = new Set();
  return rows.filter((r) => {
    const k = `${r.ts}|${r.host}|${r.mode}|${r.outChars}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatLocalTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

async function readAntigravityUsage() {
  const now = Date.now();
  if (agyUsageCache.data && now - agyUsageCache.ts < 30_000) return agyUsageCache.data;

  const mkBucket = () => ({ inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, freshTokens: 0, totalTokens: 0, turns: 0, chats: 0 });
  const today = mkBucket();
  const last7Days = mkBucket();
  const allTime = mkBucket();

  let dirs;
  try {
    dirs = await fs.readdir(AGY_BRAIN_DIR, { withFileTypes: true });
  } catch {
    return null;
  }

  const reIn = /"input_tokens"\s*:\s*(\d+)/;
  const reOut = /"output_tokens"\s*:\s*(\d+)/;
  const reCache = /"cache_read_tokens"\s*:\s*(\d+)/;
  const reTs = /"created_at"\s*:\s*"([^"]+)"/;

  const add = (b, inp, out, cache) => {
    b.inputTokens += inp;
    b.outputTokens += out;
    b.cacheReadTokens += cache;
    b.freshTokens += inp + out;
    b.totalTokens += inp + out + cache;
    b.turns += 1;
  };

  for (const d of dirs) {
    if (!d.isDirectory()) continue;
    const tpath = path.join(AGY_BRAIN_DIR, d.name, '.system_generated', 'logs', 'transcript.jsonl');
    let raw;
    try {
      raw = await fs.readFile(tpath, 'utf8');
    } catch {
      continue;
    }
    let chatToday = false, chat7d = false, chatAll = false;
    for (const line of raw.split(/\r?\n/)) {
      if (!line.includes('"input_tokens"')) continue;
      const mIn = line.match(reIn);
      if (!mIn) continue;
      const inp = Number(mIn[1]) || 0;
      const out = Number(line.match(reOut)?.[1]) || 0;
      const cache = Number(line.match(reCache)?.[1]) || 0;
      const mTs = line.match(reTs);
      const t = mTs ? Date.parse(mTs[1]) : NaN;
      const age = Number.isNaN(t) ? Infinity : now - t;

      add(allTime, inp, out, cache);
      chatAll = true;
      if (age <= 7 * 86_400_000) { add(last7Days, inp, out, cache); chat7d = true; }
      if (age <= 86_400_000) { add(today, inp, out, cache); chatToday = true; }
    }
    if (chatAll) allTime.chats += 1;
    if (chat7d) last7Days.chats += 1;
    if (chatToday) today.chats += 1;
  }

  const data = { host: HOST_TAG, today, last7Days, allTime };
  agyUsageCache = { ts: now, data };
  return data;
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

async function computeStats(recentLimit = 5) {
  const rows = await readAllLogRows();
  if (rows.length === 0) {
    return { logDir: LOG_DIR, runs: 0, note: `No runs logged yet (${LOG_PATH})` };
  }
  const now = Date.now();
  const sum = (list, key) => list.reduce((s, r) => s + (Number(r[key]) || 0), 0);
  const window = (days) => rows.filter((r) => now - Date.parse(r.ts) <= days * 86_400_000);
  const summarize = (list) => {
    const secSaved = sum(list, 'estSecondsSaved');
    const scanned = sum(list, 'scannedChars');
    const returned = sum(list, 'outChars');
    const okRuns = list.filter((r) => r.ok !== false).length;
    const errRuns = list.length - okRuns;
    const writeRuns = list.filter((r) => r.allowWrites || (r.filesEdited || 0) + (r.filesWritten || 0) > 0).length;
    const msVals = list.map((r) => Number(r.ms) || 0).sort((a, b) => a - b);
    const avgMs = msVals.length ? Math.round(msVals.reduce((a, b) => a + b, 0) / msVals.length) : 0;
    const compressionPct = scanned > 0 ? Number(Math.max(0, (1 - returned / scanned) * 100).toFixed(1)) : 0;
    const latest = list.reduce((max, r) => (!max || (r.ts || '') > max ? r.ts : max), null);
    const estTokensAvoided = sum(list, 'estTokensAvoided');
    const estTokensReturned = sum(list, 'estTokens');
    return {
      runs: list.length,
      okRuns,
      errRuns,
      readOnlyRuns: list.length - writeRuns,
      writeRuns,
      filesRead: sum(list, 'filesRead'),
      filesEdited: sum(list, 'filesEdited'),
      filesWritten: sum(list, 'filesWritten'),
      rawCharsScanned: scanned,
      charsReturned: returned,
      compressionPct,
      estTokensTotal: estTokensAvoided + estTokensReturned,
      estTokensAvoided,
      estTokensReturned,
      estTurnsSaved: sum(list, 'estTurnsSaved'),
      estTimeSaved: formatDuration(secSaved),
      estSecondsSaved: secSaved,
      avgMs,
      medianMs: percentile(msVals, 50),
      p95Ms: percentile(msVals, 95),
      fastestMs: msVals[0] || 0,
      slowestMs: msVals[msVals.length - 1] || 0,
      lastActive: latest,
    };
  };

  const hosts = [...new Set(rows.map((r) => r.host || HOST_TAG))].sort();
  const byHost = Object.fromEntries(hosts.map((h) => [h, summarize(rows.filter((r) => (r.host || HOST_TAG) === h))]));

  // Top projects (up to 12) by tokens avoided, then runs
  const projMap = new Map();
  for (const r of rows) {
    const p = r.cwd || 'unknown';
    if (!projMap.has(p)) projMap.set(p, []);
    projMap.get(p).push(r);
  }
  const topProjects = Array.from(projMap.entries())
    .map(([project, list]) => ({ project, ...summarize(list) }))
    .sort((a, b) => b.estTokensAvoided - a.estTokensAvoided || b.runs - a.runs)
    .slice(0, 12);

  // Top toolkit operations across all runs
  const opCounts = {};
  for (const r of rows) {
    if (r.ops && typeof r.ops === 'object') {
      for (const [k, v] of Object.entries(r.ops)) {
        opCounts[k] = (opCounts[k] || 0) + (Number(v) || 0);
      }
    }
  }
  const topOps = Object.entries(opCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([op, count]) => ({ op, count }));

  // Hourly buckets (last 24h)
  const hourly = [];
  for (let h = 23; h >= 0; h--) {
    const start = now - (h + 1) * 3_600_000;
    const end = now - h * 3_600_000;
    const bucket = rows.filter((r) => { const t = Date.parse(r.ts); return t >= start && t < end; });
    const d = new Date(end);
    hourly.push({
      label: `${String(d.getHours()).padStart(2, '0')}:00`,
      runs: bucket.length,
      tokensSaved: sum(bucket, 'estTokensAvoided'),
      filesRead: sum(bucket, 'filesRead'),
    });
  }

  // Daily buckets (last 14 days)
  const daily = [];
  for (let day = 13; day >= 0; day--) {
    const d = new Date(now - day * 86_400_000);
    const key = d.toISOString().slice(0, 10);
    const bucket = rows.filter((r) => (r.ts || '').slice(0, 10) === key);
    daily.push({
      label: key.slice(5),
      runs: bucket.length,
      tokensSaved: sum(bucket, 'estTokensAvoided'),
      filesRead: sum(bucket, 'filesRead'),
    });
  }

  // Top 5 biggest single-run saves
  const biggestRuns = [...rows]
    .filter((r) => (r.estTokensAvoided || 0) > 0)
    .sort((a, b) => (b.estTokensAvoided || 0) - (a.estTokensAvoided || 0))
    .slice(0, 5)
    .map((r) => ({
      ts: r.ts,
      host: r.host || HOST_TAG,
      cwd: r.cwd || 'unknown',
      filesRead: r.filesRead || 0,
      scannedChars: r.scannedChars || 0,
      outChars: r.outChars || 0,
      estTokensAvoided: r.estTokensAvoided || 0,
      ms: r.ms || 0,
      ops: r.ops || {},
    }));

  // Most recent N runs
  const recentRuns = [...rows]
    .sort((a, b) => (b.ts || '').localeCompare(a.ts || ''))
    .slice(0, recentLimit)
    .map((r) => ({
      ts: r.ts,
      host: r.host || HOST_TAG,
      cwd: r.cwd || 'unknown',
      mode: r.mode || 'script',
      ok: r.ok !== false,
      ms: r.ms || 0,
      filesRead: r.filesRead || 0,
      filesChanged: (r.filesEdited || 0) + (r.filesWritten || 0),
      scannedChars: r.scannedChars || 0,
      outChars: r.outChars || 0,
      compressionPct: r.compressionPct || 0,
      estTokensAvoided: r.estTokensAvoided || 0,
      ops: r.ops || {},
    }));

  const antigravityUsage = await readAntigravityUsage();

  return {
    logDir: LOG_DIR,
    thisHost: HOST_TAG,
    today: summarize(window(1)),
    last7Days: summarize(window(7)),
    allTime: summarize(rows),
    antigravityUsage,
    byHost,
    topProjects,
    topOps,
    hourly,
    daily,
    biggestRuns,
    recentRuns,
    method: 'estTokensAvoided = (raw chars scanned - chars returned) / 4. grep() counts only matched lines; readFile() with startLine/endLine counts only the requested slice. estTurnsSaved estimates avoided sequential rounds; estSecondsSaved = estTurnsSaved * 5s.',
  };
}

async function renderDashboard() {
  const s = await computeStats();
  const bar = '======================================================================';
  if (!s.allTime) {
    return [bar, '  CODE MODE SAVINGS MONITOR', bar, '  No runs logged yet. Use Gemini on a task first!', bar].join('\n');
  }
  const fmtRow = (label, d) =>
    `  ${label.padEnd(13)} ${String(d.runs).padStart(4)} runs | ${String(d.filesRead).padStart(4)} read, ${String(d.filesEdited + d.filesWritten).padStart(3)} edited | ~${d.estTokensAvoided.toLocaleString().padStart(9)} tok | ~${d.estTimeSaved}`;
  const a = s.allTime;
  const okPct = a.runs ? Math.round((a.okRuns / a.runs) * 100) : 100;
  const lines = [
    bar,
    '  CODE MODE SAVINGS MONITOR — ALL PCs COMBINED',
    bar,
    fmtRow('Today:', s.today),
    fmtRow('Last 7 days:', s.last7Days),
    fmtRow('All time:', a),
    '',
    `  Data shrunk:  ${formatBytes(a.rawCharsScanned)} scanned -> ${formatBytes(a.charsReturned)} returned (${a.compressionPct}% compressed)`,
    `  Efficiency:   ~${a.estTurnsSaved} turns saved | avg ${a.avgMs}ms/run | ${okPct}% success`,
    '',
    '  BY PC (All Time):',
  ];
  for (const [host, d] of Object.entries(s.byHost)) {
    const tag = host === s.thisHost ? `${host} (this PC)` : host;
    lines.push(`    - ${tag.padEnd(24)} ${String(d.runs).padStart(4)} runs | ~${d.estTokensAvoided.toLocaleString().padStart(8)} tok | ~${d.estTimeSaved.padEnd(6)} | last: ${formatLocalTime(d.lastActive)}`);
  }
  if (s.topProjects.length > 0) {
    lines.push('', '  TOP PROJECTS:');
    for (const p of s.topProjects) {
      lines.push(`    - ${p.project.slice(0, 24).padEnd(24)} ${String(p.runs).padStart(4)} runs | ${String(p.filesRead).padStart(4)} read | ~${p.estTokensAvoided.toLocaleString().padStart(8)} tok saved`);
    }
  }
  if (s.topOps.length > 0) {
    lines.push('', '  TOP ACTIONS:  ' + s.topOps.map((o) => `${o.op}(${o.count})`).join('  '));
  }
  if (s.recentRuns.length > 0) {
    lines.push('', '  LAST 5 RUNS:');
    for (const r of s.recentRuns) {
      const status = r.ok ? 'OK ' : 'ERR';
      const opList = Object.keys(r.ops).slice(0, 3).join(',') || r.mode;
      lines.push(`    ${formatLocalTime(r.ts).padEnd(15)} ${r.host.slice(0, 14).padEnd(14)} ${r.cwd.slice(0, 16).padEnd(16)} [${status}] ${String(r.filesRead).padStart(2)}r/${r.filesChanged}w  ~${r.estTokensAvoided.toLocaleString().padStart(6)} tok  ${r.ms}ms (${opList})`);
    }
  }
  lines.push('', `  Log folder: ${s.logDir}`, bar);
  return lines.join('\n');
}

async function logTelemetry(entry) {
  try {
    await fs.mkdir(path.dirname(LOG_PATH), { recursive: true });
    const logPath = LOG_PATH;
    await fs.appendFile(logPath, JSON.stringify(entry) + '\n', 'utf8');
  } catch {
    // Telemetry is best-effort only
  }
}

async function runSubcommand(cmd, rest, toolkit) {
  switch (cmd) {
    case 'tree':
      return toolkit.fileTree(rest[0] || '.', { maxDepth: Number(rest[1]) || 4 });
    case 'grep':
      if (!rest[0]) throw new Error('Usage: cm grep <pattern> [glob]');
      return toolkit.grep(rest[0], { glob: rest[1] || '**/*' });
    case 'symbols':
      return toolkit.symbolScan(rest[0] || '**/*.{js,mjs,cjs,ts,tsx,jsx,py,rs,go}');
    case 'git':
      return toolkit.gitSummary();
    case 'tools':
      return toolkit.searchTools(rest[0] || '');
    case 'describe':
      return toolkit.describeTools((rest[0] || '').split(',').filter(Boolean));
    case 'stats':
      return computeStats();
    case 'dashboard':
      return renderDashboard();
    case 'web': {
      const portArg = rest.find((a) => /^\d+$/.test(a));
      const noOpen = rest.includes('--no-open');
      const info = await startDashboardServer((limit) => computeStats(limit), {
        port: portArg ? Number(portArg) : 4789,
        open: !noOpen,
      });
      if (info.alreadyRunning) {
        return `Code Mode Dashboard already running at ${info.url} (opened in browser).`;
      }
      process.stdout.write(`Code Mode Dashboard running at ${info.url} (Ctrl+C to stop)\n`);
      // Keep process alive until terminated
      await new Promise(() => {});
      return '';
    }
    case 'help':
    case '--help':
    case '-h':
      return [
        'agy-code-mode (cm) — Batch workspace operations in 1 turn to minimize context tokens.',
        '',
        'Modes:',
        '  @\' ...js... \'@ | cm                 Run async JS from stdin (PowerShell-safe)',
        '  cm -e "return await cm.gitSummary()" Run inline async JS',
        '  cm -f script.mjs                     Run async JS file',
        '  cm tree [dir] [depth]                Compact directory tree',
        '  cm grep <pattern> [glob]             Parallel regex/text search',
        '  cm symbols [glob]                    Scan exports/functions/classes',
        '  cm git                               Branch, status, diff --stat, recent commits',
        '  cm tools [query]                     List available toolkit helpers',
        '  cm describe <tool1,tool2>            Show full signatures for specific helpers',
        '  cm stats                             Estimated tokens & time saved (JSON)',
        '  cm dashboard                         Plain-English savings scoreboard (all PCs)',
        '  cm web [port=4789] [--no-open]       Launch live dark-mode HTML dashboard in browser',
        '',
        'Flags: --cwd <dir>  --max-out <chars=8000>  --timeout <ms=30000>  --allow-writes  --pretty',
      ].join('\n');
    default:
      return null;
  }
}

async function main() {
  const started = Date.now();
  const opts = parseArgs(process.argv.slice(2));
  const toolkit = createToolkit({ cwd: opts.cwd, allowWrites: opts.allowWrites });

  const timer = opts.positional[0] === 'web' ? null : setTimeout(() => {
    console.error(`cm timeout exceeded (${opts.timeoutMs}ms)`);
    process.exit(124);
  }, opts.timeoutMs);
  if (timer) timer.unref();

  let mode = 'script';
  let result;
  const capturedLogs = [];

  try {
    if (opts.positional.length > 0 && !opts.evalCode && !opts.file) {
      const [sub, ...rest] = opts.positional;
      const subResult = await runSubcommand(sub, rest, toolkit);
      if (subResult !== null) {
        mode = `sub:${sub}`;
        result = subResult;
      } else {
        throw new Error(`Unknown subcommand '${sub}'. Run 'cm help' for usage.`);
      }
    } else {
      let code = opts.evalCode;
      if (!code && opts.file) {
        mode = 'file';
        code = await fs.readFile(path.resolve(opts.cwd, opts.file), 'utf8');
      } else if (!code) {
        mode = 'stdin';
        code = await readStdin();
      } else {
        mode = 'eval';
      }

      if (!code || !code.trim()) {
        throw new Error('No code provided. Pipe JS to stdin, use -e "code", or run "cm help".');
      }

      const customConsole = {
        log: (...args) => capturedLogs.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')),
        warn: (...args) => capturedLogs.push('WARN: ' + args.join(' ')),
        error: (...args) => capturedLogs.push('ERR: ' + args.join(' ')),
      };

      const fn = new AsyncFunction('cm', 'path', 'console', code);
      const returned = await fn(toolkit, path, customConsole);

      if (returned !== undefined && capturedLogs.length > 0) {
        result = { logs: capturedLogs, result: returned };
      } else if (returned !== undefined) {
        result = returned;
      } else {
        result = capturedLogs.join('\n');
      }
    }

    const out = formatOutput(result, opts.maxOut, opts.pretty);
    if (out) process.stdout.write(out + '\n');

    if (!opts.noLog && !['sub:stats', 'sub:dashboard', 'sub:help', 'sub:tools', 'sub:describe'].includes(mode)) {
      const scanned = toolkit.usage.bytesScanned;
      const filesRead = toolkit.usage.filesRead;
      const turnsFromFiles = Math.max(0, Math.ceil(filesRead / 4) - 1);
      const turnsFromChunks = Math.max(0, Math.ceil(scanned / 32000) - 1);
      const estTurnsSaved = Math.max(turnsFromFiles, turnsFromChunks);
      const compressionPct = scanned > 0 ? Number(Math.max(0, (1 - out.length / scanned) * 100).toFixed(1)) : 0;
      await logTelemetry({
        ts: new Date().toISOString(),
        host: HOST_TAG,
        mode,
        cwd: path.basename(toolkit.cwd),
        ok: true,
        allowWrites: opts.allowWrites,
        ms: Date.now() - started,
        filesRead,
        filesEdited: toolkit.usage.filesEdited,
        filesWritten: toolkit.usage.filesWritten,
        scannedChars: scanned,
        outChars: out.length,
        compressionPct,
        estTokens: Math.ceil(out.length / 4),
        estTokensAvoided: Math.max(0, Math.ceil((scanned - out.length) / 4)),
        estTurnsSaved,
        estSecondsSaved: estTurnsSaved * 5,
        ops: toolkit.usage.ops,
      });
    }
  } catch (err) {
    if (!opts.noLog && !['sub:stats', 'sub:dashboard', 'sub:help', 'sub:tools', 'sub:describe'].includes(mode)) {
      await logTelemetry({
        ts: new Date().toISOString(),
        host: HOST_TAG,
        mode,
        cwd: path.basename(toolkit.cwd),
        ok: false,
        allowWrites: opts.allowWrites,
        ms: Date.now() - started,
        filesRead: toolkit.usage.filesRead,
        filesEdited: toolkit.usage.filesEdited,
        filesWritten: toolkit.usage.filesWritten,
        scannedChars: toolkit.usage.bytesScanned,
        outChars: 0,
        estTokens: 0,
        estTokensAvoided: 0,
        estTurnsSaved: 0,
        estSecondsSaved: 0,
        ops: toolkit.usage.ops,
      });
    }
    console.error(`cm error: ${err.message}`);
    process.exitCode = 1;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

main();
