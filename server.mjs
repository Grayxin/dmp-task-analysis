import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { exec } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as memberStore from './lib/memberStore.mjs';
import * as importsStore from './lib/importsStore.mjs';
import * as dmpSyncRunner from './lib/dmpSyncRunner.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const START_PORT = Number(process.env.PORT) || 5173;
const AUTO_OPEN = process.argv.includes('--open');
const localWebLoginTokenFile = AUTO_OPEN || process.argv.includes('--local-web-login')
  ? dmpSyncRunner.enableLocalWebLogin()
  : null;

memberStore.ensureStore();
importsStore.ensureImportsDir();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

// SSE clients watching data/imports/
const sseClients = new Set();

function broadcastSseEvent(eventName, payload) {
  const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(frame);
    } catch {
      sseClients.delete(res);
    }
  }
}

function broadcastImportsChanged(payload) {
  broadcastSseEvent('imports-changed', payload);
}

importsStore.watchImportsDir((payload) => {
  broadcastImportsChanged(payload);
});

dmpSyncRunner.onSyncStatusChange((status) => {
  broadcastSseEvent('sync-status', status);
});

const heartbeatTimer = setInterval(() => {
  for (const res of sseClients) {
    try {
      res.write(': keepalive\n\n');
    } catch {
      sseClients.delete(res);
    }
  }
}, 25000);
heartbeatTimer.unref?.();

function openBrowser(url) {
  const platform = process.platform;
  const cmd =
    platform === 'win32'
      ? `start "" "${url}"`
      : platform === 'darwin'
        ? `open "${url}"`
        : `xdg-open "${url}"`;
  exec(cmd);
}

function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function readRawBody(req, maxBytes = 50 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('请求体超过大小限制'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  const buf = await readRawBody(req, maxBytes);
  const raw = buf.toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('无效的 JSON 请求数据');
  }
}

function streamImportFile(res, fileMeta) {
  const ext = path.extname(fileMeta.name).toLowerCase();
  const buf = fs.readFileSync(fileMeta.fullPath);
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': 'no-store',
    'Content-Length': buf.length,
    'X-Import-Filename': encodeURIComponent(fileMeta.name),
    'X-Import-Mtime': fileMeta.mtime,
    'X-Import-Size': String(fileMeta.size),
  });
  res.end(buf);
}

async function handleApiRequest(req, res, parsedUrl) {
  const pathname = parsedUrl.pathname;

  // ==========================================================
  // Auto-Imports Folder APIs (data/imports/)
  // ==========================================================
  if (req.method === 'GET' && pathname === '/api/imports/list') {
    const files = importsStore.listImportFiles();
    return sendJson(res, 200, {
      ok: true,
      importsDir: importsStore.IMPORTS_DIR,
      files,
      latest: files[0] || null,
    });
  }

  if (req.method === 'GET' && pathname === '/api/imports/latest') {
    const files = importsStore.listImportFiles();
    if (!files.length) {
      return sendJson(res, 404, {
        ok: false,
        empty: true,
        importsDir: importsStore.IMPORTS_DIR,
        error: 'data/imports/ 目录中暂无 Excel 或 CSV 文件',
      });
    }
    const meta = importsStore.resolveSafeImportFile(files[0].name);
    if (!meta) {
      return sendJson(res, 404, { ok: false, error: '文件读取失败，可能正在写入中' });
    }
    return streamImportFile(res, meta);
  }

  const importFileMatch = pathname.match(/^\/api\/imports\/file\/([^/]+)$/);
  if (req.method === 'GET' && importFileMatch) {
    const meta = importsStore.resolveSafeImportFile(importFileMatch[1]);
    if (!meta) {
      return sendJson(res, 404, { ok: false, error: '指定的导入文件不存在' });
    }
    return streamImportFile(res, meta);
  }

  if (req.method === 'GET' && pathname === '/api/imports/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    const files = importsStore.listImportFiles();
    res.write(
      `event: connected\ndata: ${JSON.stringify({
        files,
        latest: files[0] || null,
        syncStatus: dmpSyncRunner.getSyncStatus(),
      })}\n\n`
    );
    sseClients.add(res);
    req.on('close', () => {
      sseClients.delete(res);
    });
    return;
  }

  // ==========================================================
  // DMP Live Export Sync APIs
  // ==========================================================
  if (req.method === 'GET' && pathname === '/api/sync/status') {
    return sendJson(res, 200, {
      ok: true,
      status: dmpSyncRunner.getSyncStatus(),
    });
  }

  if (pathname === '/api/sync/login') {
    const access = dmpSyncRunner.checkWebLoginAccess(req.headers.authorization);
    if (access !== 200) {
      return sendJson(res, access, { ok: false, error: access === 401 ? '维护口令无效。' : '网页扫码尚未启用。' });
    }
    if (req.method === 'GET') {
      return sendJson(res, 200, { ok: true, login: dmpSyncRunner.getWebLoginStatus() });
    }
    if (req.method === 'POST') {
      try {
        const payload = await readJsonBody(req, 4096);
        const { code, error } = dmpSyncRunner.controlWebLogin(payload?.action);
        return sendJson(res, code, { ok: !error, error, login: dmpSyncRunner.getWebLoginStatus() });
      } catch {
        return sendJson(res, 400, { ok: false, error: '无效的 DMP 登录请求。' });
      }
    }
    res.setHeader('Allow', 'GET, POST');
    return sendJson(res, 405, { ok: false, error: '此接口只支持 GET 和 POST。' });
  }

  if (req.method === 'POST' && pathname === '/api/sync/dmp') {
    try {
      const payload = await readJsonBody(req);
      const result = dmpSyncRunner.triggerDmpSync({ loginMode: Boolean(payload?.loginMode) });
      if (result.error) {
        return sendJson(res, result.conflict ? 409 : 500, { ok: false, error: result.error, status: result.status });
      }
      return sendJson(res, result.alreadyRunning ? 200 : 202, {
        ok: true,
        started: result.started,
        alreadyRunning: result.alreadyRunning,
        status: result.status,
      });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message || '触发 DMP 导出失败' });
    }
  }

  // Automation HTTP Push Webhook: POST /api/imports/upload?filename=xxx.xlsx
  if (req.method === 'POST' && pathname === '/api/imports/upload') {
    try {
      const rawName =
        parsedUrl.searchParams.get('filename') ||
        (req.headers['x-filename'] ? decodeURIComponent(String(req.headers['x-filename'])) : '');
      const buf = await readRawBody(req, 50 * 1024 * 1024);
      const saved = importsStore.saveImportedFile(rawName, buf);
      const files = importsStore.listImportFiles();
      broadcastImportsChanged({ files, latest: files[0] || null });
      return sendJson(res, 201, { ok: true, saved, files, latest: files[0] || null });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message || '上传保存失败' });
    }
  }

  // ==========================================================
  // System Management: Staff & Roles APIs
  // ==========================================================
  if (req.method === 'GET' && (pathname === '/api/system/staff' || pathname === '/api/members')) {
    return sendJson(res, 200, {
      ok: true,
      storageMode: 'local-json',
      dataDir: memberStore.DATA_DIR,
      membersFile: memberStore.MEMBERS_FILE,
      rolesFile: memberStore.ROLES_FILE,
      roles: memberStore.readRoles(),
      members: memberStore.readMembers(),
    });
  }

  if (req.method === 'POST' && pathname === '/api/roles') {
    try {
      const payload = await readJsonBody(req);
      const roles = memberStore.addRole(payload);
      return sendJson(res, 201, { ok: true, roles, members: memberStore.readMembers() });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message || '新增职位失败' });
    }
  }

  if (req.method === 'PUT' && pathname === '/api/roles') {
    try {
      const payload = await readJsonBody(req);
      const result = memberStore.updateRole(payload);
      return sendJson(res, 200, { ok: true, roles: result.roles, members: result.members });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message || '更新职位失败' });
    }
  }

  const roleMatch = pathname.match(/^\/api\/roles\/([^/]+)$/);
  if (req.method === 'DELETE' && roleMatch) {
    let targetRole;
    try {
      targetRole = decodeURIComponent(roleMatch[1]);
    } catch {
      return sendJson(res, 400, { ok: false, error: '无效的职位名称' });
    }
    const result = memberStore.deleteRole(targetRole);
    if (!result) return sendJson(res, 404, { ok: false, error: '职位不存在' });
    return sendJson(res, 200, { ok: true, roles: result.roles, members: result.members });
  }

  if (req.method === 'POST' && pathname === '/api/members/batch') {
    try {
      const payload = await readJsonBody(req);
      const result = memberStore.batchCreateMembers(payload.members);
      return sendJson(res, 201, { ok: true, added: result.added, members: result.members });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message || '批量添加员工失败' });
    }
  }

  if (req.method === 'POST' && pathname === '/api/members') {
    try {
      const payload = await readJsonBody(req);
      const result = memberStore.createMember(payload);
      return sendJson(res, 201, { ok: true, member: result.member, members: result.members });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message || '新增员工失败' });
    }
  }

  const memberMatch = pathname.match(/^\/api\/members\/([^/]+)$/);
  if (memberMatch) {
    let targetId;
    try {
      targetId = decodeURIComponent(memberMatch[1]);
    } catch {
      return sendJson(res, 400, { ok: false, error: '无效的员工 ID' });
    }
    if (req.method === 'PUT') {
      try {
        const payload = await readJsonBody(req);
        const result = memberStore.updateMember(targetId, payload);
        if (!result) return sendJson(res, 404, { ok: false, error: '员工不存在' });
        return sendJson(res, 200, { ok: true, member: result.member, members: result.members });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message || '更新员工失败' });
      }
    }
    if (req.method === 'DELETE') {
      const result = memberStore.deleteMember(targetId);
      if (!result) return sendJson(res, 404, { ok: false, error: '员工不存在' });
      return sendJson(res, 200, { ok: true, members: result.members });
    }
  }

  return sendJson(res, 404, { ok: false, error: 'API 路径不存在' });
}

const server = http.createServer((req, res) => {
  const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const urlPath = parsedUrl.pathname;

  if (urlPath.startsWith('/api/')) {
    handleApiRequest(req, res, parsedUrl).catch((err) => {
      console.error('API error:', err);
      sendJson(res, 500, { ok: false, error: err.message || '服务器内部错误' });
    });
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }

  let safePath;
  try {
    safePath = path.normalize(decodeURIComponent(urlPath)).replace(/^(\.\.[/\\])+/, '');
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }

  if (safePath === '/' || safePath === '\\' || safePath === '') {
    safePath = 'index.html';
  } else if (safePath.startsWith('/') || safePath.startsWith('\\')) {
    safePath = safePath.slice(1);
  }

  const filePath = path.join(__dirname, safePath);
  if (!filePath.startsWith(__dirname)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  // Block direct exposure of server source, scripts, and browser profile
  if (
    filePath.startsWith(path.join(__dirname, 'lib')) ||
    filePath.startsWith(path.join(__dirname, 'scripts')) ||
    filePath.startsWith(path.join(__dirname, 'data', 'playwright-profile'))
  ) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(filePath).pipe(res);
  });
});

let currentPort = START_PORT;

server.once('listening', dmpSyncRunner.startDmpKeepalive);

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && currentPort < START_PORT + 20) {
    currentPort += 1;
    server.listen(currentPort, '127.0.0.1');
  } else {
    console.error('服务启动失败:', err.message);
    process.exit(1);
  }
});

server.on('listening', () => {
  // 隧道启动器通过 IPC 获取实际端口，包括端口被占用后的自动切换。
  process.send?.({ port: currentPort });
  const url = `http://localhost:${currentPort}`;
  console.log('======================================================');
  console.log('  DMP 智排 · 人力调度驾驶舱 已启动');
  console.log(`  访问地址:       ${url}`);
  if (localWebLoginTokenFile) console.log(`  DMP 固定维护口令文件：${localWebLoginTokenFile}`);
  console.log(`  Excel 自动目录: ${importsStore.IMPORTS_DIR}`);
  console.log(`  人员本地数据:   ${memberStore.MEMBERS_FILE}`);
  console.log(`  职位本地数据:   ${memberStore.ROLES_FILE}`);
  console.log('  将 .xlsx / .csv 放入 data/imports/ 即自动分析刷新');
  console.log('  按 Ctrl+C 或直接关闭此窗口即可停止服务');
  console.log('======================================================');
  if (AUTO_OPEN) {
    openBrowser(url);
  }
});

server.listen(currentPort, '127.0.0.1');
