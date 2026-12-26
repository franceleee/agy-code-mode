#!/usr/bin/env node
/**
 * agy-code-mode Before vs. After Benchmark Suite
 *
 * Generates a realistic synthetic codebase (36 source modules + 3,500-line service log)
 * and compares:
 *   - BEFORE (Baseline): Sequential native tool-call loop (glob/grep + per-file reads / log chunks)
 *   - AFTER  (Code Mode): Single batched `cm` execution returning distilled JSON
 *
 * Metrics tracked:
 *   1. Tool Turns
 *   2. Fresh Tool-Output Tokens entering context (~chars / 4)
 *   3. Cumulative Replayed Context Tokens across all turns (captures quadratic context growth!)
 *   4. Execution wall-clock time (ms)
 *   5. Answer equivalence verification
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const FIXTURE_DIR = path.join(ROOT, 'benchmark', 'tmp-fixture');
const CM_BIN = path.join(ROOT, 'bin', 'cm.mjs');
const RESULTS_PATH = path.join(ROOT, 'benchmark', 'results.json');

// Realistic baseline prompt+tools+history overhead per turn in Antigravity (conservative estimate)
const BASE_PREFIX_TOKENS = 6000;
const estTokens = (chars) => Math.ceil(chars / 4);

/**
 * Compute cumulative input tokens replayed across N turns as tool outputs accumulate.
 */
function computeCumulativeTokens(turnOutputCharsList) {
  let runningContext = BASE_PREFIX_TOKENS;
  let totalReplayed = 0;
  for (const outChars of turnOutputCharsList) {
    totalReplayed += runningContext;
    runningContext += estTokens(outChars) + 250; // ~250 tokens for model thought/call overhead per turn
  }
  // Final synthesis turn reads the full accumulated context
  totalReplayed += runningContext;
  return totalReplayed;
}

async function generateSyntheticFixture() {
  await fs.rm(FIXTURE_DIR, { recursive: true, force: true });
  await fs.mkdir(path.join(FIXTURE_DIR, 'src', 'routes'), { recursive: true });
  await fs.mkdir(path.join(FIXTURE_DIR, 'src', 'services'), { recursive: true });
  await fs.mkdir(path.join(FIXTURE_DIR, 'logs'), { recursive: true });

  const domains = [
    'auth', 'users', 'billing', 'invoices', 'orders', 'inventory',
    'shipping', 'notifications', 'webhooks', 'analytics', 'reports', 'audit',
    'projects', 'tasks', 'comments', 'attachments', 'search', 'settings',
  ];

  // Create 18 route files + 18 service files = 36 source modules (~90 lines each)
  for (let i = 0; i < domains.length; i++) {
    const d = domains[i];
    const hasAuth = i % 5 !== 0; // 4 routes intentionally missing requireAuth (indices 0, 5, 10, 15)
    const hasDeprecated = i % 4 === 0; // 5 routes use LEGACY_TIMEOUT_MS
    const filler = Array.from(
      { length: 55 },
      (_, n) => `  // Business rule check #${n + 1} for ${d} domain validation and telemetry tagging`
    ).join('\n');

    const routeContent = [
      `import { ${d}Service } from '../services/${d}Service.js';`,
      hasAuth ? `import { requireAuth } from '../middleware/auth.js';` : `// Note: auth middleware pending migration`,
      ``,
      `export const ROUTE_PREFIX = '/api/v1/${d}';`,
      hasDeprecated ? `const TIMEOUT = process.env.LEGACY_TIMEOUT_MS || 5000; // TODO: migrate to REQUEST_TIMEOUT_MS` : `const TIMEOUT = process.env.REQUEST_TIMEOUT_MS || 5000;`,
      ``,
      `export async function handleList_${d}(req, res) {`,
      hasAuth ? `  await requireAuth(req);` : `  // public or unguarded handler`,
      filler,
      `  return ${d}Service.list({ limit: req.query?.limit ?? 50, timeout: TIMEOUT });`,
      `}`,
      ``,
      `export async function handleCreate_${d}(req, res) {`,
      hasAuth ? `  await requireAuth(req);` : `  // unguarded write endpoint`,
      `  return ${d}Service.create(req.body);`,
      `}`,
      ``,
    ].join('\n');

    const serviceContent = [
      `export class ${d[0].toUpperCase() + d.slice(1)}Service {`,
      `  static async list(opts) {`,
      hasDeprecated ? `    // TODO: remove LEGACY_TIMEOUT_MS fallback in ${d}Service` : `    // Standard query path`,
      filler,
      `    return { domain: '${d}', items: [], opts };`,
      `  }`,
      `  static async create(payload) {`,
      `    return { domain: '${d}', created: true, payload };`,
      `  }`,
      `}`,
      `export const ${d}Service = ${d[0].toUpperCase() + d.slice(1)}Service;`,
      ``,
    ].join('\n');

    await fs.writeFile(path.join(FIXTURE_DIR, 'src', 'routes', `${d}.js`), routeContent, 'utf8');
    await fs.writeFile(path.join(FIXTURE_DIR, 'src', 'services', `${d}Service.js`), serviceContent, 'utf8');
  }

  // Generate 3,500-line realistic application log with 5 recurring error signatures + noisy INFO traffic
  const errorTemplates = [
    { weight: 145, make: (k) => `2026-12-26T10:${String(k % 60).padStart(2, '0')}:11Z ERROR [db-pool] Connection timeout waiting for shard ${1000 + (k % 90)} req=${k.toString(16).padStart(8, '0')}-1111-2222-3333-444455556666` },
    { weight: 88,  make: (k) => `2026-12-26T10:${String(k % 60).padStart(2, '0')}:22Z ERROR [billing] Stripe webhook signature mismatch event_id=${20000 + k}` },
    { weight: 52,  make: (k) => `2026-12-26T10:${String(k % 60).padStart(2, '0')}:33Z ERROR [auth] Expired refresh token rejected user_id=${5000 + k}` },
    { weight: 27,  make: (k) => `2026-12-26T10:${String(k % 60).padStart(2, '0')}:44Z ERROR [search] Query parser failed on syntax token offset=${100 + (k % 50)}` },
    { weight: 11,  make: (k) => `2026-12-26T10:${String(k % 60).padStart(2, '0')}:55Z ERROR [shipping] Carrier API returned HTTP 503 retry_attempt=${k % 4}` },
  ];

  const logLines = [];
  for (let i = 0; i < 3177; i++) {
    logLines.push(`2026-12-26T09:${String(i % 60).padStart(2, '0')}:${String((i * 7) % 60).padStart(2, '0')}Z INFO [http] GET /api/v1/${domains[i % domains.length]} status=200 duration=${12 + (i % 80)}ms req_id=${100000 + i}`);
  }
  for (const tpl of errorTemplates) {
    for (let k = 0; k < tpl.weight; k++) {
      logLines.push(tpl.make(k));
    }
  }
  // Interleave deterministically
  logLines.sort((a, b) => ((a.length * 13 + a.charCodeAt(15)) % 97) - ((b.length * 13 + b.charCodeAt(15)) % 97));
  await fs.writeFile(path.join(FIXTURE_DIR, 'logs', 'server.log'), logLines.join('\n') + '\n', 'utf8');
}

function runCm(script) {
  const t0 = performance.now();
  const out = execFileSync(process.execPath, [CM_BIN, '--cwd', FIXTURE_DIR, '--no-log'], {
    input: script,
    encoding: 'utf8',
  });
  const ms = Math.round(performance.now() - t0);
  return { out: out.trim(), ms };
}

async function benchTask1_AuthAudit() {
  // Task: Find all route files in src/routes/*.js and identify which ones lack `requireAuth`, listing their exported handlers.
  const routeDir = path.join(FIXTURE_DIR, 'src', 'routes');
  const routeFiles = (await fs.readdir(routeDir)).sort();

  // BEFORE (Baseline): 1 turn to list route files + 18 turns (or batched reads returning all 18 full file contents into context)
  const baselineTurnChars = [routeFiles.join('\n').length];
  const expectedUnguarded = [];
  for (const f of routeFiles) {
    const content = await fs.readFile(path.join(routeDir, f), 'utf8');
    baselineTurnChars.push(content.length);
    if (!content.includes('requireAuth')) {
      expectedUnguarded.push(`src/routes/${f}`);
    }
  }

  // AFTER (Code Mode): 1 turn
  const cmRes = runCm(`
    const files = await cm.glob("src/routes/*.js");
    const contents = await cm.multiRead(files);
    const unguarded = Object.entries(contents)
      .filter(([, text]) => !text.includes("requireAuth"))
      .map(([file, text]) => ({
        file,
        handlers: [...text.matchAll(/export\\s+async\\s+function\\s+(\\w+)/g)].map(m => m[1]),
      }));
    return { totalRoutes: files.length, unguarded };
  `);
  const parsed = JSON.parse(cmRes.out);
  const actualUnguarded = parsed.unguarded.map((u) => u.file);
  if (JSON.stringify(actualUnguarded) !== JSON.stringify(expectedUnguarded)) {
    throw new Error(`Task 1 mismatch: ${JSON.stringify(actualUnguarded)} vs ${JSON.stringify(expectedUnguarded)}`);
  }

  return {
    name: 'Task 1: Multi-File Auth Middleware Audit (18 routes)',
    before: {
      turns: baselineTurnChars.length,
      freshOutputChars: baselineTurnChars.reduce((a, b) => a + b, 0),
      freshOutputTokens: estTokens(baselineTurnChars.reduce((a, b) => a + b, 0)),
      cumulativeContextTokens: computeCumulativeTokens(baselineTurnChars),
    },
    after: {
      turns: 1,
      freshOutputChars: cmRes.out.length,
      freshOutputTokens: estTokens(cmRes.out.length),
      cumulativeContextTokens: computeCumulativeTokens([cmRes.out.length]),
      execMs: cmRes.ms,
    },
    verifiedExactMatch: true,
  };
}

async function benchTask2_LogTriage() {
  // Task: Scan 3,500-line server.log, count ERROR lines, deduplicate & rank top 5 error signatures.
  const logRaw = await fs.readFile(path.join(FIXTURE_DIR, 'logs', 'server.log'), 'utf8');
  const lines = logRaw.split(/\r?\n/).filter(Boolean);

  // BEFORE (Baseline): read_file returns 800-line chunks -> 5 sequential read_file turns pulling whole log into context
  const chunkSize = 800;
  const baselineTurnChars = [];
  for (let i = 0; i < lines.length; i += chunkSize) {
    baselineTurnChars.push(lines.slice(i, i + chunkSize).join('\n').length);
  }

  // AFTER (Code Mode): 1 turn using cm.logFilter
  const cmRes = runCm(`
    return await cm.logFilter("logs/server.log", { level: "ERROR", topN: 5 });
  `);
  const parsed = JSON.parse(cmRes.out);
  if (parsed.matchedLines !== 323 || parsed.topSignatures[0].count !== 145) {
    throw new Error(`Task 2 mismatch: matched=${parsed.matchedLines}, top=${parsed.topSignatures[0]?.count}`);
  }

  return {
    name: 'Task 2: 3,500-Line Service Log Error Triage',
    before: {
      turns: baselineTurnChars.length,
      freshOutputChars: baselineTurnChars.reduce((a, b) => a + b, 0),
      freshOutputTokens: estTokens(baselineTurnChars.reduce((a, b) => a + b, 0)),
      cumulativeContextTokens: computeCumulativeTokens(baselineTurnChars),
    },
    after: {
      turns: 1,
      freshOutputChars: cmRes.out.length,
      freshOutputTokens: estTokens(cmRes.out.length),
      cumulativeContextTokens: computeCumulativeTokens([cmRes.out.length]),
      execMs: cmRes.ms,
    },
    verifiedExactMatch: true,
  };
}

async function benchTask3_DeprecatedConfigAudit() {
  // Task: Across all 36 modules, find every occurrence of LEGACY_TIMEOUT_MS, count per directory, and read surrounding lines.
  const dirs = ['src/routes', 'src/services'];
  const allFiles = [];
  for (const d of dirs) {
    const names = (await fs.readdir(path.join(FIXTURE_DIR, d))).sort();
    for (const n of names) allFiles.push(`${d}/${n}`);
  }

  // BEFORE (Baseline): 1 glob/grep turn + reading the 10 matching files to inspect context
  const matchingFiles = [];
  let grepOutChars = 0;
  for (const rel of allFiles) {
    const text = await fs.readFile(path.join(FIXTURE_DIR, rel), 'utf8');
    if (text.includes('LEGACY_TIMEOUT_MS')) {
      matchingFiles.push({ rel, len: text.length });
      grepOutChars += 95;
    }
  }
  const baselineTurnChars = [grepOutChars, ...matchingFiles.map((m) => m.len)];

  // AFTER (Code Mode): 1 turn
  const cmRes = runCm(`
    const hits = await cm.grep("LEGACY_TIMEOUT_MS", { glob: "src/**/*.js" });
    const byDir = {};
    for (const h of hits) {
      const dir = path.dirname(h.file);
      byDir[dir] = (byDir[dir] || 0) + 1;
    }
    return { totalHits: hits.length, byDir, files: hits.map(h => ({ file: h.file, line: h.line })) };
  `);
  const parsed = JSON.parse(cmRes.out);
  if (parsed.totalHits !== matchingFiles.length) {
    throw new Error(`Task 3 mismatch: ${parsed.totalHits} vs ${matchingFiles.length}`);
  }

  return {
    name: 'Task 3: Cross-Repo Deprecated Config Audit (36 modules)',
    before: {
      turns: baselineTurnChars.length,
      freshOutputChars: baselineTurnChars.reduce((a, b) => a + b, 0),
      freshOutputTokens: estTokens(baselineTurnChars.reduce((a, b) => a + b, 0)),
      cumulativeContextTokens: computeCumulativeTokens(baselineTurnChars),
    },
    after: {
      turns: 1,
      freshOutputChars: cmRes.out.length,
      freshOutputTokens: estTokens(cmRes.out.length),
      cumulativeContextTokens: computeCumulativeTokens([cmRes.out.length]),
      execMs: cmRes.ms,
    },
    verifiedExactMatch: true,
  };
}

async function main() {
  await generateSyntheticFixture();
  try {
    const tasks = [
      await benchTask1_AuthAudit(),
      await benchTask2_LogTriage(),
      await benchTask3_DeprecatedConfigAudit(),
    ];

    for (const t of tasks) {
      t.savings = {
        turnsSaved: t.before.turns - t.after.turns,
        freshOutputReductionPct: Number(((1 - t.after.freshOutputTokens / t.before.freshOutputTokens) * 100).toFixed(1)),
        cumulativeTokenReductionPct: Number(((1 - t.after.cumulativeContextTokens / t.before.cumulativeContextTokens) * 100).toFixed(1)),
      };
    }

    const totals = {
      beforeTurns: tasks.reduce((s, t) => s + t.before.turns, 0),
      afterTurns: tasks.reduce((s, t) => s + t.after.turns, 0),
      beforeFreshTokens: tasks.reduce((s, t) => s + t.before.freshOutputTokens, 0),
      afterFreshTokens: tasks.reduce((s, t) => s + t.after.freshOutputTokens, 0),
      beforeCumulativeTokens: tasks.reduce((s, t) => s + t.before.cumulativeContextTokens, 0),
      afterCumulativeTokens: tasks.reduce((s, t) => s + t.after.cumulativeContextTokens, 0),
    };
    totals.freshOutputReductionPct = Number(((1 - totals.afterFreshTokens / totals.beforeFreshTokens) * 100).toFixed(1));
    totals.cumulativeTokenReductionPct = Number(((1 - totals.afterCumulativeTokens / totals.beforeCumulativeTokens) * 100).toFixed(1));

    const report = {
      generatedAt: new Date().toISOString(),
      phase: 'Phase 1 (Zero-MCP Local Node Toolkit + Skill/Rule)',
      nodeVersion: process.version,
      basePrefixTokensAssumed: BASE_PREFIX_TOKENS,
      tasks,
      totals,
    };

    await fs.writeFile(RESULTS_PATH, JSON.stringify(report, null, 2) + '\n', 'utf8');

    console.log('\n=== agy-code-mode Benchmark (Before vs. After) ===\n');
    console.log('| Task | Turns (Before -> After) | Fresh Tool Tokens (Before -> After) | Cumulative Context Tokens (Before -> After) | Cumulative Reduction | Exec Time |');
    console.log('| :--- | :---: | :---: | :---: | :---: | :---: |');
    for (const t of tasks) {
      console.log(
        `| ${t.name} | ${t.before.turns} -> ${t.after.turns} | ${t.before.freshOutputTokens.toLocaleString()} -> ${t.after.freshOutputTokens.toLocaleString()} (-${t.savings.freshOutputReductionPct}%) | ${t.before.cumulativeContextTokens.toLocaleString()} -> ${t.after.cumulativeContextTokens.toLocaleString()} | **-${t.savings.cumulativeTokenReductionPct}%** | ${t.after.execMs}ms |`
      );
    }
    console.log(
      `| **TOTAL (3 tasks)** | **${totals.beforeTurns} -> ${totals.afterTurns}** | **${totals.beforeFreshTokens.toLocaleString()} -> ${totals.afterFreshTokens.toLocaleString()} (-${totals.freshOutputReductionPct}%)** | **${totals.beforeCumulativeTokens.toLocaleString()} -> ${totals.afterCumulativeTokens.toLocaleString()}** | **-${totals.cumulativeTokenReductionPct}%** | — |`
    );
    console.log(`\nSaved benchmark report to: ${RESULTS_PATH}`);
  } finally {
    await fs.rm(FIXTURE_DIR, { recursive: true, force: true });
  }
}

main();
