import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const IMPORTS_DIR = path.join(__dirname, '..', 'data', 'imports');

const ALLOWED_EXTS = new Set(['.xlsx', '.csv']);

export function ensureImportsDir() {
  if (!fs.existsSync(IMPORTS_DIR)) {
    fs.mkdirSync(IMPORTS_DIR, { recursive: true });
  }
}

export function isValidImportFilename(name) {
  if (!name || typeof name !== 'string') return false;
  if (name.startsWith('~$') || name.startsWith('.')) return false;
  const lower = name.toLowerCase();
  if (lower.endsWith('.tmp') || lower.endsWith('.part') || lower.endsWith('.crdownload')) {
    return false;
  }
  const ext = path.extname(lower);
  return ALLOWED_EXTS.has(ext);
}

export function listImportFiles() {
  ensureImportsDir();
  let entries = [];
  try {
    entries = fs.readdirSync(IMPORTS_DIR);
  } catch (err) {
    console.error('Failed to scan imports dir:', err);
    return [];
  }

  const files = [];
  for (const name of entries) {
    if (!isValidImportFilename(name)) continue;
    const fullPath = path.join(IMPORTS_DIR, name);
    try {
      const stat = fs.statSync(fullPath);
      if (!stat.isFile() || stat.size === 0) continue;
      files.push({
        name,
        size: stat.size,
        mtime: stat.mtime.toISOString(),
        mtimeMs: Math.floor(stat.mtimeMs),
      });
    } catch {
      // File may be mid-write or transiently locked; skip safely
    }
  }

  files.sort((a, b) => {
    if (b.mtimeMs !== a.mtimeMs) return b.mtimeMs - a.mtimeMs;
    return b.name.localeCompare(a.name, 'zh-CN');
  });

  return files;
}

export function resolveSafeImportFile(filename) {
  ensureImportsDir();
  if (!filename) return null;
  let decoded;
  try {
    decoded = decodeURIComponent(filename);
  } catch {
    return null;
  }
  const base = path.basename(decoded);
  if (!base || base !== decoded || !isValidImportFilename(base)) {
    return null;
  }
  const fullPath = path.join(IMPORTS_DIR, base);
  if (!fullPath.startsWith(IMPORTS_DIR)) return null;
  if (!fs.existsSync(fullPath)) return null;
  try {
    const stat = fs.statSync(fullPath);
    if (!stat.isFile()) return null;
    return { name: base, fullPath, size: stat.size, mtime: stat.mtime.toISOString(), mtimeMs: Math.floor(stat.mtimeMs) };
  } catch {
    return null;
  }
}

export function saveImportedFile(rawFilename, buffer) {
  ensureImportsDir();
  const safeBase = path
    .basename(String(rawFilename || '').trim())
    .replace(/[\\/:*?"<>|]/g, '_');

  if (!safeBase || !isValidImportFilename(safeBase)) {
    throw new Error('文件名无效，仅支持 .xlsx 或 .csv 文件');
  }
  if (!buffer || buffer.length === 0) {
    throw new Error('上传的文件内容为空');
  }

  const targetPath = path.join(IMPORTS_DIR, safeBase);
  const tmpPath = path.join(IMPORTS_DIR, `.${safeBase}.${Date.now()}.tmp`);
  fs.writeFileSync(tmpPath, buffer);
  fs.renameSync(tmpPath, targetPath);

  const stat = fs.statSync(targetPath);
  return {
    name: safeBase,
    size: stat.size,
    mtime: stat.mtime.toISOString(),
    mtimeMs: Math.floor(stat.mtimeMs),
  };
}

function buildSignature(files) {
  return files.map((f) => `${f.name}|${f.size}|${f.mtimeMs}`).join('\n');
}

export function watchImportsDir(onChange) {
  ensureImportsDir();
  let lastSig = buildSignature(listImportFiles());
  let debounceTimer = null;

  const checkForChanges = () => {
    const files = listImportFiles();
    const sig = buildSignature(files);
    if (sig !== lastSig) {
      lastSig = sig;
      onChange({
        files,
        latest: files[0] || null,
      });
    }
  };

  const scheduleCheck = () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(checkForChanges, 450);
  };

  let watcher = null;
  try {
    watcher = fs.watch(IMPORTS_DIR, { persistent: false }, () => {
      scheduleCheck();
    });
    watcher.on('error', (err) => {
      console.warn('Imports dir fs.watch warning:', err.message);
    });
  } catch (err) {
    console.warn('Imports dir fs.watch unavailable, relying on polling:', err.message);
  }

  // Fallback polling every 5s in case OS/FS misses a rename event
  const pollTimer = setInterval(checkForChanges, 5000);
  pollTimer.unref?.();

  return () => {
    clearTimeout(debounceTimer);
    clearInterval(pollTimer);
    if (watcher) {
      try {
        watcher.close();
      } catch {
        // ignore
      }
    }
  };
}
