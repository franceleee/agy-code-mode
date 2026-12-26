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
import path from 'node:path';
import os from 'node:os';
import { createToolkit } from '../core/toolkit.mjs';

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

const LOG_PATH = path.join(os.homedir(), '.gemini', 'cache', 'agy-code-mode-runs.jsonl');

function formatDuration(sec) {
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s ? `${m}m ${s}s` : `${m}m`;
}

async function computeStats() {
  let raw = '';
  try {
    raw = await fs.readFile(LOG_PATH, 'utf8');
  } catch {
    return { runs: 0, note: `No runs logged yet (${LOG_PATH})` };
  }
  const rows = raw.split(/\r?\n/).filter(Boolean).map((l) => {
    try { return JSON.parse(l); } catch { return null; }
  }).filter(Boolean);
  const now = Date.now();
  const sum = (list, key) => list.reduce((s, r) => s + (Number(r[key]) || 0), 0);
  const window = (days) => rows.filter((r) => now - Date.parse(r.ts) <= days * 86_400_000);
  const summarize = (list) => {
    const secSaved = sum(list, 'estSecondsSaved');
    return {
      runs: list.length,
      filesRead: sum(list, 'filesRead'),
      rawCharsScanned: sum(list, 'scannedChars'),
      charsReturned: sum(list, 'outChars'),
      estTokensAvoided: sum(list, 'estTokensAvoided'),
      estTokensReturned: sum(list, 'estTokens'),
      estTurnsSaved: sum(list, 'estTurnsSaved'),
      estTimeSaved: formatDuration(secSaved),
      estSecondsSaved: secSaved,
    };
  };
  return {
    logPath: LOG_PATH,
    today: summarize(window(1)),
    last7Days: summarize(window(7)),
    allTime: summarize(rows),
    method: 'estTokensAvoided = (raw chars scanned - chars returned) / 4. estTurnsSaved estimates avoided sequential read/grep rounds; estSecondsSaved = estTurnsSaved * 5s (conservative).',
  };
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
        '  cm stats                             Estimated tokens saved (today / 7 days / all time)',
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

  const timer = setTimeout(() => {
    console.error(`cm timeout exceeded (${opts.timeoutMs}ms)`);
    process.exit(124);
  }, opts.timeoutMs);
  timer.unref();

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

    if (!opts.noLog && !['sub:stats', 'sub:help', 'sub:tools', 'sub:describe'].includes(mode)) {
      const scanned = toolkit.usage.bytesScanned;
      const filesRead = toolkit.usage.filesRead;
      const turnsFromFiles = Math.max(0, Math.ceil(filesRead / 4) - 1);
      const turnsFromChunks = Math.max(0, Math.ceil(scanned / 32000) - 1);
      const estTurnsSaved = Math.max(turnsFromFiles, turnsFromChunks);
      await logTelemetry({
        ts: new Date().toISOString(),
        mode,
        cwd: path.basename(toolkit.cwd),
        ms: Date.now() - started,
        filesRead,
        scannedChars: scanned,
        outChars: out.length,
        estTokens: Math.ceil(out.length / 4),
        estTokensAvoided: Math.max(0, Math.ceil((scanned - out.length) / 4)),
        estTurnsSaved,
        estSecondsSaved: estTurnsSaved * 5,
      });
    }
  } catch (err) {
    console.error(`cm error: ${err.message}`);
    process.exitCode = 1;
  } finally {
    clearTimeout(timer);
  }
}

main();
