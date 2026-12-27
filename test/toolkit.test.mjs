import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { createToolkit } from '../core/toolkit.mjs';
import { startDashboardServer } from '../core/dashboard-server.mjs';

const CM_BIN = path.resolve(import.meta.dirname, '..', 'bin', 'cm.mjs');

async function makeTempProject() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-cm-test-'));
  await fs.mkdir(path.join(dir, 'src', 'routes'), { recursive: true });
  await fs.mkdir(path.join(dir, 'logs'), { recursive: true });
  await fs.mkdir(path.join(dir, 'node_modules', 'ignored-pkg'), { recursive: true });

  await fs.writeFile(
    path.join(dir, 'src', 'routes', 'users.js'),
    [
      '// Users route',
      'export async function getUser(req, res) {',
      '  // TODO: add rate limit',
      '  return { id: req.params.id };',
      '}',
      'export function deleteUser(req) {',
      '  return true;',
      '}',
    ].join('\n'),
    'utf8'
  );

  await fs.writeFile(
    path.join(dir, 'src', 'routes', 'billing.js'),
    [
      'export class BillingService {',
      '  charge(amount) { return amount * 1.1; }',
      '}',
      'export const BILLING_CURRENCY = "USD";',
    ].join('\n'),
    'utf8'
  );

  await fs.writeFile(path.join(dir, 'node_modules', 'ignored-pkg', 'index.js'), 'TODO: ignored\n', 'utf8');

  const logLines = [
    '2026-12-26T10:00:01Z INFO Server booted on port 8080',
    '2026-12-26T10:00:02Z ERROR Timeout connecting to db shard 4129 req=a1b2c3d4-e5f6-7890-abcd-ef1234567890',
    '2026-12-26T10:00:03Z ERROR Timeout connecting to db shard 9981 req=11111111-2222-3333-4444-555555555555',
    '2026-12-26T10:00:04Z WARN Slow query 450ms',
    '2026-12-26T10:00:05Z ERROR Invalid JWT signature for user 77123',
  ];
  await fs.writeFile(path.join(dir, 'logs', 'app.log'), logLines.join('\n') + '\n', 'utf8');

  return dir;
}

test('toolkit: glob, fileTree, grep, multiRead, symbolScan, logFilter', async () => {
  const dir = await makeTempProject();
  try {
    const tk = createToolkit({ cwd: dir, allowWrites: false });

    const jsFiles = await tk.glob('**/*.js');
    assert.deepEqual(jsFiles, ['src/routes/billing.js', 'src/routes/users.js']);

    const tree = await tk.fileTree('.');
    assert.match(tree, /users\.js/);
    assert.doesNotMatch(tree, /ignored-pkg/);

    const hits = await tk.grep('TODO', { glob: '**/*.js' });
    assert.equal(hits.length, 1);
    assert.equal(hits[0].file, 'src/routes/users.js');
    assert.equal(hits[0].line, 3);

    const multi = await tk.multiRead(['src/routes/users.js', 'src/routes/billing.js'], { startLine: 1, endLine: 2 });
    assert.equal(Object.keys(multi).length, 2);
    assert.match(multi['src/routes/users.js'], /export async function getUser/);

    const syms = await tk.symbolScan('src/**/*.js');
    assert.equal(syms.length, 2);
    const names = syms.flatMap((s) => s.symbols.map((x) => x.name));
    assert.ok(names.includes('getUser'));
    assert.ok(names.includes('BillingService'));
    assert.ok(names.includes('BILLING_CURRENCY'));

    const logs = await tk.logFilter('logs/app.log', { level: 'ERROR', topN: 5 });
    assert.equal(logs.totalLines, 5);
    assert.equal(logs.matchedLines, 3);
    assert.equal(logs.topSignatures[0].count, 2);
    assert.match(logs.topSignatures[0].signature, /Timeout connecting to db shard/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('toolkit: write guardrail blocks writes by default and allows with allowWrites', async () => {
  const dir = await makeTempProject();
  try {
    const ro = createToolkit({ cwd: dir, allowWrites: false });
    await assert.rejects(() => ro.writeFile('new.txt', 'hello'), /WRITE_BLOCKED/);
    await assert.rejects(() => ro.editFile('src/routes/users.js', 'TODO', 'DONE'), /WRITE_BLOCKED/);

    const rw = createToolkit({ cwd: dir, allowWrites: true });
    await rw.writeFile('new.txt', 'hello');
    assert.equal(await rw.readFile('new.txt'), 'hello');

    const editRes = await rw.editFile('src/routes/users.js', 'TODO', 'DONE');
    assert.equal(editRes.replacements, 1);
    assert.match(await rw.readFile('src/routes/users.js'), /DONE/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('toolkit: usage tracks raw bytes scanned off-context', async () => {
  const dir = await makeTempProject();
  try {
    const tk = createToolkit({ cwd: dir });
    assert.equal(tk.usage.bytesScanned, 0);
    await tk.multiRead(['src/routes/users.js', 'src/routes/billing.js']);
    await tk.logFilter('logs/app.log', { level: 'ERROR' });
    assert.equal(tk.usage.filesRead, 3);
    assert.ok(tk.usage.bytesScanned > 300);

    // grep must NOT count full non-matching file bodies as bytesScanned or filesRead
    const tkGrep = createToolkit({ cwd: dir });
    await tkGrep.grep('TODO', { glob: '**/*.js' });
    assert.equal(tkGrep.usage.filesRead, 0);
    assert.ok(tkGrep.usage.bytesScanned < 120);

    // line-sliced readFile must only count the sliced lines, not the full file
    const tkSlice = createToolkit({ cwd: dir });
    const sliceText = await tkSlice.readFile('src/routes/users.js', { startLine: 1, endLine: 2 });
    assert.equal(tkSlice.usage.bytesScanned, sliceText.length);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('toolkit: path confinement blocks escaping workspace root', async () => {
  const dir = await makeTempProject();
  try {
    const tk = createToolkit({ cwd: dir });
    await assert.rejects(() => tk.readFile('../outside.txt'), /escapes workspace root/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('CLI: stdin execution, subcommands, and output truncation', async () => {
  const dir = await makeTempProject();
  try {
    const out = execFileSync(process.execPath, [CM_BIN, '--cwd', dir, '--no-log'], {
      input: 'const syms = await cm.symbolScan("src/**/*.js"); return syms.map(s => s.file);',
      encoding: 'utf8',
    });
    assert.deepEqual(JSON.parse(out.trim()), ['src/routes/billing.js', 'src/routes/users.js']);

    const toolsOut = execFileSync(process.execPath, [CM_BIN, 'tools', 'log', '--no-log'], { encoding: 'utf8' });
    const parsedTools = JSON.parse(toolsOut.trim());
    assert.equal(parsedTools.length, 1);
    assert.equal(parsedTools[0].name, 'logFilter');

    const truncOut = execFileSync(process.execPath, [CM_BIN, '--cwd', dir, '--max-out', '25', '--no-log'], {
      input: 'return "x".repeat(200);',
      encoding: 'utf8',
    });
    assert.match(truncOut, /\[cm truncated/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('dashboard server: serves HTML, /api/stats, and /health headlessly', async () => {
  const sampleStats = async () => ({
    logDir: '/tmp/test',
    thisHost: 'TEST-PC',
    allTime: { runs: 2, okRuns: 2, errRuns: 0, estTokensAvoided: 5000, estTimeSaved: '10s' },
    today: { runs: 2, okRuns: 2, errRuns: 0, estTokensAvoided: 5000, estTimeSaved: '10s' },
    last7Days: { runs: 2, okRuns: 2, errRuns: 0, estTokensAvoided: 5000, estTimeSaved: '10s' },
    byHost: {},
    topProjects: [],
    topOps: [],
    hourly: [],
    daily: [],
    biggestRuns: [],
    recentRuns: [],
  });
  const info = await startDashboardServer(sampleStats, { port: 0, open: false });
  try {
    const h = await fetch(`${info.url}/health`);
    assert.equal(h.status, 200);
    const html = await (await fetch(`${info.url}/`)).text();
    assert.match(html, /Code Mode Savings Monitor/);
    const json = await (await fetch(`${info.url}/api/stats`)).json();
    assert.equal(json.allTime.estTokensAvoided, 5000);
  } finally {
    info.server.close();
  }
});
