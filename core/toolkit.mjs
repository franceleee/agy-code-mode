/**
 * agy-code-mode — Core Workspace Toolkit (Phase 1 & Phase 2 shared core)
 * Zero external dependencies. Node.js 20+ built-ins only.
 * Portable across Windows, macOS, and Linux (no hardcoded paths).
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const DEFAULT_IGNORES = new Set([
  '.git',
  'node_modules',
  'target',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '.venv',
  'venv',
  '__pycache__',
  '.cache',
  '.idea',
  '.vs',
  'coverage',
]);

/**
 * Convert a glob pattern (supporting **, *, ?, {a,b}) into a RegExp.
 */
export function globToRegExp(glob) {
  const normalized = glob.replace(/\\/g, '/').replace(/^\.\//, '');
  let re = '^';
  let i = 0;
  while (i < normalized.length) {
    const ch = normalized[i];
    if (ch === '*') {
      if (normalized[i + 1] === '*') {
        if (normalized[i + 2] === '/') {
          re += '(?:.*/)?';
          i += 3;
          continue;
        }
        re += '.*';
        i += 2;
        continue;
      }
      re += '[^/]*';
      i += 1;
    } else if (ch === '?') {
      re += '[^/]';
      i += 1;
    } else if (ch === '{') {
      const close = normalized.indexOf('}', i);
      if (close !== -1) {
        const parts = normalized
          .slice(i + 1, close)
          .split(',')
          .map((p) => p.replace(/[.+^$|()[\]\\]/g, '\\$&'));
        re += `(?:${parts.join('|')})`;
        i = close + 1;
      } else {
        re += '\\{';
        i += 1;
      }
    } else if (/[.+^$|()[\]\\]/.test(ch)) {
      re += `\\${ch}`;
      i += 1;
    } else {
      re += ch;
      i += 1;
    }
  }
  re += '$';
  return new RegExp(re);
}

/**
 * Resolve a relative or absolute path, ensuring it stays within cwd when sandboxed.
 */
function resolvePath(cwd, targetPath, confineToCwd = true) {
  const resolved = path.resolve(cwd, targetPath || '.');
  if (confineToCwd) {
    const root = path.resolve(cwd);
    const rel = path.relative(root, resolved);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error(`Path escapes workspace root (${root}): ${targetPath}`);
    }
  }
  return resolved;
}

/**
 * Tool catalog metadata — shared between Phase 1 CLI help and Phase 2 MCP search_tools/describe_tool.
 */
export const TOOL_CATALOG = [
  {
    name: 'glob',
    category: 'files',
    mutating: false,
    summary: 'Find files matching a glob pattern (ignores .git, node_modules, target, etc.).',
    signature: 'glob(pattern = "**/*", opts?: { maxFiles?: number, ignore?: string[] }): Promise<string[]>',
  },
  {
    name: 'fileTree',
    category: 'files',
    mutating: false,
    summary: 'Return a compact ASCII directory tree.',
    signature: 'fileTree(dir = ".", opts?: { maxDepth?: number, maxEntries?: number }): Promise<string>',
  },
  {
    name: 'readFile',
    category: 'files',
    mutating: false,
    summary: 'Read a file or exact 1-indexed line slice.',
    signature: 'readFile(filePath: string, opts?: { startLine?: number, endLine?: number, maxChars?: number }): Promise<string>',
  },
  {
    name: 'multiRead',
    category: 'files',
    mutating: false,
    summary: 'Read multiple files in parallel via Promise.all.',
    signature: 'multiRead(paths: string[], opts?: { startLine?: number, endLine?: number, maxCharsPerFile?: number }): Promise<Record<string, string>>',
  },
  {
    name: 'grep',
    category: 'search',
    mutating: false,
    summary: 'Search files in parallel using string or regex pattern.',
    signature: 'grep(pattern: string | RegExp, opts?: { glob?: string, ignoreCase?: boolean, maxMatches?: number, contextLines?: number }): Promise<Array<{ file: string, line: number, text: string, context?: string[] }>>',
  },
  {
    name: 'symbolScan',
    category: 'search',
    mutating: false,
    summary: 'Extract exported functions, classes, types, structs, and routes across files.',
    signature: 'symbolScan(globPattern = "**/*.{js,mjs,cjs,ts,tsx,py,rs,go}", opts?: { maxFiles?: number }): Promise<Array<{ file: string, symbols: Array<{ kind: string, name: string, line: number }> }>>',
  },
  {
    name: 'logFilter',
    category: 'logs',
    mutating: false,
    summary: 'Analyze a large log file off-context: filter, deduplicate error signatures, and rank top matches.',
    signature: 'logFilter(filePath: string, opts?: { pattern?: string | RegExp, level?: string, dedupe?: boolean, topN?: number, tail?: number }): Promise<{ totalLines: number, matchedLines: number, topSignatures?: Array<{ signature: string, count: number, sampleLine: number, sample: string }>, tailLines?: string[] }>',
  },
  {
    name: 'stat',
    category: 'files',
    mutating: false,
    summary: 'Get file size, line count, and last modified ISO timestamp.',
    signature: 'stat(filePath: string): Promise<{ path: string, bytes: number, lines: number, mtime: string }>',
  },
  {
    name: 'gitSummary',
    category: 'git',
    mutating: false,
    summary: 'Get concise git branch, short status, diff --stat, and recent commits in one call.',
    signature: 'gitSummary(opts?: { recentCommits?: number }): Promise<{ branch: string, status: string[], diffStat: string, recentCommits: string[] }>',
  },
  {
    name: 'editFile',
    category: 'write',
    mutating: true,
    summary: 'Exact string replace in a file (requires allowWrites: true / --allow-writes).',
    signature: 'editFile(filePath: string, target: string, replacement: string, opts?: { all?: boolean }): Promise<{ file: string, replacements: number }>',
  },
  {
    name: 'writeFile',
    category: 'write',
    mutating: true,
    summary: 'Create or overwrite a file (requires allowWrites: true / --allow-writes).',
    signature: 'writeFile(filePath: string, content: string, opts?: { append?: boolean }): Promise<{ file: string, bytes: number }>',
  },
];

export function createToolkit(options = {}) {
  const cwd = path.resolve(options.cwd || process.cwd());
  const allowWrites = Boolean(options.allowWrites);
  const confineToCwd = options.confineToCwd !== false;
  const maxFileBytes = options.maxFileBytes || 1_048_576; // 1 MB default per text file read
  // Tracks raw data scanned & operations run off-context (for Code Mode savings monitor)
  const usage = { bytesScanned: 0, filesRead: 0, filesEdited: 0, filesWritten: 0, ops: {} };
  const bump = (op) => { usage.ops[op] = (usage.ops[op] || 0) + 1; };

  function assertWritable(opName) {
    if (!allowWrites) {
      throw new Error(`WRITE_BLOCKED: '${opName}' is disabled in read-only mode. Re-run with --allow-writes after explicit user approval.`);
    }
  }

  async function walkFiles(baseDir, ignoreSet, maxFiles) {
    const out = [];
    async function visit(currentAbs, relPrefix) {
      if (out.length >= maxFiles) return;
      let entries;
      try {
        entries = await fs.readdir(currentAbs, { withFileTypes: true });
      } catch {
        return;
      }
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of entries) {
        if (out.length >= maxFiles) return;
        if (ignoreSet.has(entry.name)) continue;
        const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
        const abs = path.join(currentAbs, entry.name);
        if (entry.isDirectory()) {
          await visit(abs, rel);
        } else if (entry.isFile()) {
          out.push(rel);
        }
      }
    }
    await visit(baseDir, '');
    return out;
  }

  async function glob(pattern = '**/*', opts = {}) {
    bump('glob');
    const maxFiles = opts.maxFiles || 5000;
    const ignoreSet = new Set(DEFAULT_IGNORES);
    if (Array.isArray(opts.ignore)) {
      for (const item of opts.ignore) ignoreSet.add(item);
    }
    const re = globToRegExp(pattern);
    const all = await walkFiles(cwd, ignoreSet, maxFiles);
    return all.filter((rel) => re.test(rel));
  }

  async function fileTree(relDir = '.', opts = {}) {
    bump('fileTree');
    const maxDepth = opts.maxDepth ?? 4;
    const maxEntries = opts.maxEntries ?? 200;
    const ignoreSet = new Set(DEFAULT_IGNORES);
    if (Array.isArray(opts.ignore)) {
      for (const item of opts.ignore) ignoreSet.add(item);
    }
    const rootAbs = resolvePath(cwd, relDir, confineToCwd);
    const lines = [path.basename(rootAbs) + '/'];
    let count = 0;
    let truncated = false;

    async function walk(absDir, depth, prefix) {
      if (depth > maxDepth || truncated) return;
      let entries;
      try {
        entries = await fs.readdir(absDir, { withFileTypes: true });
      } catch {
        return;
      }
      entries = entries
        .filter((e) => !ignoreSet.has(e.name))
        .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));

      for (let i = 0; i < entries.length; i++) {
        if (count >= maxEntries) {
          truncated = true;
          return;
        }
        const entry = entries[i];
        const isLast = i === entries.length - 1;
        const connector = isLast ? '└── ' : '├── ';
        const suffix = entry.isDirectory() ? '/' : '';
        lines.push(`${prefix}${connector}${entry.name}${suffix}`);
        count += 1;
        if (entry.isDirectory() && depth < maxDepth) {
          await walk(path.join(absDir, entry.name), depth + 1, prefix + (isLast ? '    ' : '│   '));
        }
      }
    }

    await walk(rootAbs, 1, '');
    if (truncated) lines.push(`... (truncated at ${maxEntries} entries)`);
    return lines.join('\n');
  }

  async function readFile(filePath, opts = {}) {
    bump('readFile');
    const abs = resolvePath(cwd, filePath, confineToCwd);
    const st = await fs.stat(abs);
    if (st.size > (opts.maxBytes || maxFileBytes) && !opts.startLine && !opts.endLine) {
      throw new Error(`File too large (${st.size} bytes): pass startLine/endLine or larger maxBytes for ${filePath}`);
    }
    const raw = await fs.readFile(abs, 'utf8');
    let result = raw;
    if (opts.startLine || opts.endLine) {
      const lines = raw.split(/\r?\n/);
      const start = Math.max(1, opts.startLine || 1);
      const end = Math.min(lines.length, opts.endLine || lines.length);
      result = lines.slice(start - 1, end).join('\n');
    }
    // Count only the text actually requested (slice if startLine/endLine given, else full file)
    usage.bytesScanned += result.length;
    usage.filesRead += 1;
    if (opts.maxChars && result.length > opts.maxChars) {
      result = result.slice(0, opts.maxChars) + `\n... [truncated ${result.length - opts.maxChars} chars]`;
    }
    return result;
  }

  async function multiRead(paths, opts = {}) {
    bump('multiRead');
    const entries = await Promise.all(
      paths.map(async (p) => {
        try {
          const text = await readFile(p, {
            startLine: opts.startLine,
            endLine: opts.endLine,
            maxChars: opts.maxCharsPerFile,
          });
          return [p, text];
        } catch (err) {
          return [p, `ERROR: ${err.message}`];
        }
      })
    );
    return Object.fromEntries(entries);
  }

  async function grep(pattern, opts = {}) {
    bump('grep');
    const globPattern = opts.glob || '**/*';
    const maxMatches = opts.maxMatches ?? 100;
    const contextLines = opts.contextLines ?? 0;
    const regex =
      pattern instanceof RegExp
        ? new RegExp(pattern.source, pattern.flags.replace('g', ''))
        : new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), opts.ignoreCase ? 'i' : '');

    const files = await glob(globPattern, { maxFiles: opts.maxFiles || 3000, ignore: opts.ignore });
    const matches = [];

    const concurrency = 16;
    let idx = 0;

    async function worker() {
      while (idx < files.length && matches.length < maxMatches) {
        const rel = files[idx++];
        const abs = path.join(cwd, rel);
        try {
          const st = await fs.stat(abs);
          if (st.size > maxFileBytes) continue;
          const buf = await fs.readFile(abs);
          if (buf.includes(0)) continue; // skip binary files
          const lines = buf.toString('utf8').split(/\r?\n/);
          for (let i = 0; i < lines.length; i++) {
            if (regex.test(lines[i])) {
              usage.bytesScanned += lines[i].length + rel.length + 12; // only the matched line a normal grep would dump
              const hit = { file: rel, line: i + 1, text: lines[i].trim() };
              if (contextLines > 0) {
                const s = Math.max(0, i - contextLines);
                const e = Math.min(lines.length, i + contextLines + 1);
                hit.context = lines.slice(s, e);
              }
              matches.push(hit);
              if (matches.length >= maxMatches) break;
            }
          }
        } catch {
          // ignore unreadable files
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(concurrency, files.length || 1) }, worker));
    matches.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
    return matches.slice(0, maxMatches);
  }

  async function symbolScan(globPattern = '**/*.{js,mjs,cjs,ts,tsx,jsx,py,rs,go}', opts = {}) {
    bump('symbolScan');
    const files = await glob(globPattern, { maxFiles: opts.maxFiles || 500, ignore: opts.ignore });
    const patterns = [
      { kind: 'export_fn', re: /^\s*export\s+(?:default\s+)?(?:async\s+)?function\s+([A-Za-z0-9_$]+)/ },
      { kind: 'export_class', re: /^\s*export\s+(?:default\s+)?class\s+([A-Za-z0-9_$]+)/ },
      { kind: 'export_const', re: /^\s*export\s+(?:const|let|var)\s+([A-Za-z0-9_$]+)/ },
      { kind: 'export_type', re: /^\s*export\s+(?:interface|type|enum)\s+([A-Za-z0-9_$]+)/ },
      { kind: 'fn', re: /^\s*(?:async\s+)?function\s+([A-Za-z0-9_$]+)/ },
      { kind: 'py_def', re: /^\s*(?:async\s+)?def\s+([A-Za-z0-9_]+)\s*\(/ },
      { kind: 'py_class', re: /^\s*class\s+([A-Za-z0-9_]+)/ },
      { kind: 'rs_fn', re: /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z0-9_]+)/ },
      { kind: 'rs_struct', re: /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:struct|enum|trait)\s+([A-Za-z0-9_]+)/ },
      { kind: 'go_func', re: /^\s*func\s+(?:\([^)]+\)\s+)?([A-Za-z0-9_]+)\s*\(/ },
    ];

    const results = await Promise.all(
      files.map(async (rel) => {
        try {
          const text = await readFile(rel, { maxBytes: maxFileBytes });
          const lines = text.split(/\r?\n/);
          const symbols = [];
          for (let i = 0; i < lines.length; i++) {
            for (const { kind, re } of patterns) {
              const m = lines[i].match(re);
              if (m) {
                symbols.push({ kind, name: m[1], line: i + 1 });
                break;
              }
            }
          }
          return symbols.length > 0 ? { file: rel, symbols } : null;
        } catch {
          return null;
        }
      })
    );

    return results.filter(Boolean);
  }

  async function logFilter(filePath, opts = {}) {
    bump('logFilter');
    const abs = resolvePath(cwd, filePath, confineToCwd);
    const raw = await fs.readFile(abs, 'utf8');
    usage.bytesScanned += raw.length;
    usage.filesRead += 1;
    const lines = raw.split(/\r?\n/).filter((l) => l.length > 0);
    const levelRe = opts.level ? new RegExp(`\\b${opts.level}\\b`, 'i') : null;
    const patRe = opts.pattern
      ? opts.pattern instanceof RegExp
        ? opts.pattern
        : new RegExp(opts.pattern, 'i')
      : null;

    const matched = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (levelRe && !levelRe.test(line)) continue;
      if (patRe && !patRe.test(line)) continue;
      matched.push({ line: i + 1, text: line });
    }

    const out = {
      totalLines: lines.length,
      matchedLines: matched.length,
    };

    if (opts.dedupe !== false) {
      const counts = new Map();
      for (const m of matched) {
        // Normalize timestamps, hex IDs, UUIDs, and numbers to group recurring error signatures
        const sig = m.text
          .replace(/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?/g, '<TS>')
          .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<UUID>')
          .replace(/\b0x[0-9a-f]+\b/gi, '<HEX>')
          .replace(/\b\d{2,}\b/g, '<N>')
          .trim();
        const prev = counts.get(sig);
        if (prev) {
          prev.count += 1;
        } else {
          counts.set(sig, { signature: sig, count: 1, sampleLine: m.line, sample: m.text.slice(0, 220) });
        }
      }
      const topN = opts.topN ?? 10;
      out.topSignatures = Array.from(counts.values())
        .sort((a, b) => b.count - a.count)
        .slice(0, topN);
    }

    if (opts.tail) {
      out.tailLines = matched.slice(-opts.tail).map((m) => `L${m.line}: ${m.text}`);
    }

    return out;
  }

  async function stat(filePath) {
    bump('stat');
    const abs = resolvePath(cwd, filePath, confineToCwd);
    const st = await fs.stat(abs);
    let lines = 0;
    if (st.isFile() && st.size <= maxFileBytes * 5) {
      const text = await fs.readFile(abs, 'utf8');
      lines = text.length === 0 ? 0 : text.split(/\r?\n/).length;
    }
    return {
      path: path.relative(cwd, abs).replace(/\\/g, '/'),
      bytes: st.size,
      lines,
      mtime: st.mtime.toISOString(),
    };
  }

  async function gitSummary(opts = {}) {
    bump('gitSummary');
    const recentCommits = opts.recentCommits ?? 5;
    async function runGit(args) {
      const { stdout } = await execFileAsync('git', args, { cwd, windowsHide: true, timeout: 10000 });
      return stdout.trim();
    }
    const [branch, statusRaw, diffStat, logRaw] = await Promise.all([
      runGit(['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => 'not-a-git-repo'),
      runGit(['status', '--short']).catch(() => ''),
      runGit(['diff', '--stat']).catch(() => ''),
      runGit(['log', `-${recentCommits}`, '--oneline']).catch(() => ''),
    ]);
    return {
      branch,
      status: statusRaw ? statusRaw.split(/\r?\n/) : [],
      diffStat,
      recentCommits: logRaw ? logRaw.split(/\r?\n/) : [],
    };
  }

  async function editFile(filePath, target, replacement, opts = {}) {
    assertWritable('editFile');
    const abs = resolvePath(cwd, filePath, confineToCwd);
    const original = await fs.readFile(abs, 'utf8');
    if (!original.includes(target)) {
      throw new Error(`Target text not found in ${filePath}`);
    }
    let updated;
    let replacements;
    if (opts.all) {
      const parts = original.split(target);
      replacements = parts.length - 1;
      updated = parts.join(replacement);
    } else {
      replacements = 1;
      updated = original.replace(target, replacement);
    }
    await fs.writeFile(abs, updated, 'utf8');
    bump('editFile');
    usage.filesEdited += 1;
    return { file: filePath, replacements };
  }

  async function writeFile(filePath, content, opts = {}) {
    assertWritable('writeFile');
    const abs = resolvePath(cwd, filePath, confineToCwd);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    if (opts.append) {
      await fs.appendFile(abs, content, 'utf8');
    } else {
      await fs.writeFile(abs, content, 'utf8');
    }
    bump('writeFile');
    usage.filesWritten += 1;
    return { file: filePath, bytes: Buffer.byteLength(content, 'utf8') };
  }

  function searchTools(query = '') {
    const q = query.trim().toLowerCase();
    return TOOL_CATALOG.filter(
      (t) =>
        !q ||
        t.name.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.summary.toLowerCase().includes(q)
    ).map(({ name, category, mutating, summary }) => ({ name, category, mutating, summary }));
  }

  function describeTools(names) {
    const list = Array.isArray(names) ? names : [names];
    const set = new Set(list.map((n) => n.toLowerCase()));
    return TOOL_CATALOG.filter((t) => set.has(t.name.toLowerCase()));
  }

  return {
    cwd,
    allowWrites,
    usage,
    glob,
    fileTree,
    readFile,
    multiRead,
    grep,
    symbolScan,
    logFilter,
    stat,
    gitSummary,
    editFile,
    writeFile,
    searchTools,
    describeTools,
  };
}
