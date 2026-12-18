import { fork, spawn } from 'node:child_process';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.join(__dirname, '..');
const EXPORT_SCRIPT = path.join(ROOT_DIR, 'scripts', 'dmp-export.cjs');
const KEEPALIVE_LOGIN_REQUIRED = 2;
const webLoginToken = process.env.DMP_WEB_LOGIN_TOKEN?.trim();
const hashToken = (value) => createHash('sha256').update(value).digest();
let webLoginTokenHash = webLoginToken?.length >= 24 ? hashToken(webLoginToken) : null;

let keepaliveRun = null;
let webLoginChild = null;
let webLoginStatus = { phase: 'idle', qr: null };

let syncState = {
  running: false,
  stage: 'idle', // 'idle' | 'launching' | 'loading_dmp' | 'login_required' | 'navigating' | 'selecting_scheme' | 'selecting_all' | 'downloading' | 'done' | 'error'
  message: '',
  startedAt: null,
  finishedAt: null,
  lastSuccessAt: null,
  lastFile: null,
  lastError: null,
  loginRequired: false,
};

const listeners = new Set();

export function onSyncStatusChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function broadcastStatus() {
  const snapshot = getSyncStatus();
  for (const fn of listeners) {
    try {
      fn(snapshot);
    } catch {
      // ignore
    }
  }
}

export function getSyncStatus() {
  return { ...syncState, webLoginEnabled: Boolean(webLoginTokenHash) };
}

function updateState(patch) {
  syncState = { ...syncState, ...patch };
  broadcastStatus();
}

export function enableLocalWebLogin() {
  if (webLoginToken || webLoginTokenHash) return null;
  const privateConfig = process.platform === 'win32'
    ? process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
    : process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  const directory = path.join(privateConfig, 'DmpTaskAnalysis');
  const tokenFile = path.join(directory, 'web-login-token');
  if (!fs.existsSync(tokenFile)) {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const temporary = `${tokenFile}.${randomBytes(8).toString('hex')}.tmp`;
    fs.writeFileSync(temporary, `${randomBytes(24).toString('base64url')}\n`, { flag: 'wx', mode: 0o600 });
    try {
      // Publish the complete file without replacing a token another instance just created.
      fs.linkSync(temporary, tokenFile);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    } finally {
      fs.unlinkSync(temporary);
    }
  }
  const token = fs.readFileSync(tokenFile, 'utf8').trim();
  if (token.length < 24 || /\s/.test(token)) {
    throw new Error('本机 DMP 维护口令无效，请检查文件：' + tokenFile);
  }
  webLoginTokenHash = hashToken(token);
  return tokenFile;
}

export function checkWebLoginAccess(authorization) {
  if (!webLoginTokenHash) return 404;
  if (!authorization?.startsWith('Bearer ')) return 401;
  return timingSafeEqual(webLoginTokenHash, hashToken(authorization.slice(7))) ? 200 : 401;
}

export function getWebLoginStatus() {
  return { ...webLoginStatus };
}

export function controlWebLogin(action) {
  if (action === 'start') {
    if (webLoginChild) return { code: 200 };
    if (keepaliveRun || syncState.running) {
      return { code: 409, error: 'DMP 正在导出或检查登录态，请稍后重试。' };
    }

    const env = { ...process.env };
    delete env.DMP_WEB_LOGIN_TOKEN;
    const child = fork(EXPORT_SCRIPT, ['--web-login'], {
      cwd: ROOT_DIR,
      env,
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      windowsHide: true,
    });
    webLoginChild = child;
    webLoginStatus = { phase: 'opening', qr: null };
    child.on('message', ({ phase, qr }) => {
      if (webLoginStatus.phase !== 'cancelling') webLoginStatus = { phase, qr };
    });
    child.on('error', () => {
      webLoginStatus = { phase: 'error', qr: null };
    });
    child.once('close', (code) => {
      webLoginChild = null;
      const phase = code === 0 ? 'done' : code === 3 ? 'timeout' : code === 4 ? 'cancelled' : 'error';
      webLoginStatus = { phase, qr: null };
      if (phase === 'done') {
        const cleared = syncState.stage === 'login_required' ? { stage: 'idle', message: '' } : {};
        updateState({ ...cleared, loginRequired: false });
      }
    });
    return { code: 202 };
  }

  if (!['accept_policy', 'refresh', 'cancel'].includes(action)) {
    return { code: 400, error: '未知的 DMP 登录操作。' };
  }
  const allowed = action === 'cancel' ||
    (action === 'accept_policy' && webLoginStatus.phase === 'policy') ||
    (action === 'refresh' && (webLoginStatus.phase === 'qr' || webLoginStatus.phase === 'expired'));
  if (!webLoginChild?.connected || !allowed || webLoginStatus.phase === 'cancelling') {
    return { code: 409, error: '当前没有可操作的扫码会话。' };
  }
  webLoginStatus = { phase: action === 'cancel' ? 'cancelling' : 'opening', qr: null };
  webLoginChild.send({ action }, () => {});
  return { code: 202 };
}

export function startDmpKeepalive() {
  const minutes = Number(process.env.DMP_KEEPALIVE_MINUTES?.trim() || '10');
  const interval = minutes * 60_000;
  if (interval === 0) return;
  if (!Number.isFinite(interval) || interval < 1000 || interval > 2_147_483_647) {
    console.warn('[DMP] DMP_KEEPALIVE_MINUTES 配置无效，未启动会话保活。');
    return;
  }

  const timer = setInterval(() => {
    if (keepaliveRun || webLoginChild || syncState.running || syncState.loginRequired) return;
    const child = spawn(process.execPath, [EXPORT_SCRIPT, '--keepalive'], {
      cwd: ROOT_DIR,
      stdio: 'ignore',
      windowsHide: true,
    });
    keepaliveRun = new Promise((resolve) => {
      child.once('error', (error) => console.warn(`[DMP] 无法启动会话保活：${error.message}`));
      child.once('close', (code) => {
        keepaliveRun = null;
        if (code === KEEPALIVE_LOGIN_REQUIRED) {
          updateState({ loginRequired: true });
        } else if (code !== 0 && child.pid) {
          console.warn(`[DMP] 本次会话保活未完成（退出码 ${code}），下个周期重试。`);
        }
        resolve();
      });
    });
  }, interval);
  timer.unref();
}

export function triggerDmpSync(options = {}) {
  if (syncState.running) {
    return { started: false, alreadyRunning: true, status: getSyncStatus() };
  }
  if (webLoginChild) {
    return { conflict: true, error: '维护人正在进行 DMP 扫码登录，请在登录结束后刷新。', status: getSyncStatus() };
  }

  if (!fs.existsSync(EXPORT_SCRIPT)) {
    const err = '未找到导出脚本 scripts/dmp-export.cjs';
    updateState({ running: false, stage: 'error', message: err, lastError: err });
    return { started: false, alreadyRunning: false, error: err, status: getSyncStatus() };
  }

  const args = [EXPORT_SCRIPT];
  if (webLoginTokenHash) args.push('--headless-only');
  else if (options.loginMode) args.push('--login');

  const now = new Date().toISOString();
  updateState({
    running: true,
    stage: 'launching',
    message: keepaliveRun ? '等待本次 DMP 登录检查结束，随后开始导出...' : '正在启动 DMP 自动导出任务...',
    startedAt: now,
    finishedAt: null,
    lastError: null,
  });

  if (keepaliveRun) {
    keepaliveRun.then(() => startDmpExport(args));
  } else {
    startDmpExport(args);
  }
  return { started: true, alreadyRunning: false, status: getSyncStatus() };
}

function startDmpExport(args) {
  const child = spawn(process.execPath, args, {
    cwd: ROOT_DIR,
    env: { ...process.env },
    windowsHide: false,
  });

  let stdoutBuf = '';
  let stderrBuf = '';
  let capturedFilename = null;
  let capturedErrorMsg = null;

  const processLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    if (trimmed.startsWith('[DMP_STAGE] ')) {
      const body = trimmed.slice('[DMP_STAGE] '.length);
      const sepIdx = body.indexOf('|');
      const stage = sepIdx === -1 ? body : body.slice(0, sepIdx).trim();
      const msg = sepIdx === -1 ? '' : body.slice(sepIdx + 1).trim();

      if (stage === 'done') {
        capturedFilename = msg || null;
        updateState({
          stage: 'done',
          message: capturedFilename ? `已导出最新文件：${capturedFilename}` : '导出完成',
          lastFile: capturedFilename || syncState.lastFile,
        });
      } else if (stage === 'error') {
        capturedErrorMsg = msg || 'DMP 导出异常';
        updateState({
          stage: 'error',
          message: capturedErrorMsg,
          lastError: capturedErrorMsg,
        });
      } else {
        if (stage === 'login_required') {
          updateState({ stage, message: msg || stage, loginRequired: true });
          return;
        }
        updateState({
          stage,
          message: msg || stage,
          loginRequired: stage === 'selecting_scheme' ? false : syncState.loginRequired,
        });
      }
    }
  };

  child.stdout.on('data', (chunk) => {
    stdoutBuf += chunk.toString('utf8');
    const lines = stdoutBuf.split(/\r?\n/);
    stdoutBuf = lines.pop() || '';
    for (const l of lines) processLine(l);
  });

  child.stderr.on('data', (chunk) => {
    const text = chunk.toString('utf8');
    stderrBuf += text;
    if (stderrBuf.length > 4000) stderrBuf = stderrBuf.slice(-4000);
  });

  child.on('error', (err) => {
    const msg = `无法启动导出进程：${err.message}`;
    updateState({
      running: false,
      stage: 'error',
      message: msg,
      lastError: msg,
      finishedAt: new Date().toISOString(),
    });
  });

  child.on('close', (code) => {
    if (stdoutBuf.trim()) processLine(stdoutBuf);
    const finishedAt = new Date().toISOString();

    if (code === 0) {
      updateState({
        running: false,
        stage: 'done',
        message: capturedFilename ? `同步成功：${capturedFilename}` : '已成功从 DMP 导出最新数据',
        finishedAt,
        lastSuccessAt: finishedAt,
        lastFile: capturedFilename || syncState.lastFile,
        lastError: null,
        loginRequired: false,
      });
    } else if (code === KEEPALIVE_LOGIN_REQUIRED && syncState.stage === 'login_required') {
      updateState({ running: false, finishedAt });
    } else {
      const fallbackErr =
        capturedErrorMsg ||
        stderrBuf
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(-1)[0] ||
        `DMP 导出失败（退出码 ${code}）`;
      updateState({
        running: false,
        stage: 'error',
        message: fallbackErr,
        lastError: fallbackErr,
        finishedAt,
      });
    }
  });
}
