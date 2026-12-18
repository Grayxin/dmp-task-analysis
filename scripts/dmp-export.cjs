const { chromium, errors } = require('playwright');
const path = require('path');
const fs = require('fs');
const { runWebLogin } = require('./dmp-web-login.cjs');

const ROOT_DIR = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');

const CONFIG = {
  // 金蝶 DMP 入口地址
  url: process.env.DMP_URL || 'https://devops.kingdee.com:8000/?formId=pc_main_console',
  // 独立浏览器配置目录（存放云之家 SSO 登录态，避免与日常 Chrome 冲突）
  userDataDir: process.env.DMP_PROFILE_DIR || path.join(DATA_DIR, 'playwright-profile'),
  // 导出文件保存目录（直接落盘至自动监听目录 data/imports/）
  downloadDir: process.env.DMP_DOWNLOAD_DIR || path.join(DATA_DIR, 'imports'),
  // 异常截图保存路径
  errorScreenshotPath: path.join(DATA_DIR, 'export-error.png'),
  // 目标查询方案名称
  schemeName: process.env.DMP_SCHEME_NAME || '智慧记全部项目',
};

const isLoginMode = process.argv.includes('--login');
const isKeepaliveMode = process.argv.includes('--keepalive');
const isWebLoginMode = process.argv.includes('--web-login');
const isHeadlessOnly = process.argv.includes('--headless-only');
const keepOldFiles = process.argv.includes('--keep-old');
const webLoginControl = { action: null, cancelled: false, closeBrowser: null };

if (isWebLoginMode) {
  const cancel = () => {
    webLoginControl.cancelled = true;
    webLoginControl.closeBrowser?.();
  };
  process.on('message', (message) => {
    if (message?.action === 'cancel') cancel();
    else webLoginControl.action = message?.action;
  });
  process.once('disconnect', cancel);
}

function emitStage(stage, message) {
  console.log(`[DMP_STAGE] ${stage}|${message}`);
}

function formatLocalTimestamp(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const H = String(date.getHours()).padStart(2, '0');
  const M = String(date.getMinutes()).padStart(2, '0');
  const S = String(date.getSeconds()).padStart(2, '0');
  return `${y}-${m}-${d}_${H}-${M}-${S}`;
}

function clearOldImportFiles(downloadDir, excludeFilename) {
  let removed = 0;
  let entries = [];
  try {
    entries = fs.readdirSync(downloadDir);
  } catch {
    return removed;
  }

  for (const name of entries) {
    if (name === excludeFilename || name.startsWith('.')) continue;
    const lower = name.toLowerCase();
    if (!lower.endsWith('.xlsx') && !lower.endsWith('.csv')) continue;
    const fullPath = path.join(downloadDir, name);
    try {
      const stat = fs.statSync(fullPath);
      if (stat.isFile()) {
        fs.unlinkSync(fullPath);
        removed++;
      }
    } catch (err) {
      console.warn(`[清理提醒] 无法删除旧文件 ${name}（可能正被 Excel 打开）: ${err.message}`);
    }
  }
  return removed;
}

async function waitForLoginComplete(page, dmpReady) {
  try {
    await dmpReady.waitFor({ state: 'visible', timeout: 5 * 60 * 1000 });
  } catch (error) {
    if (page.isClosed()) {
      throw new Error('浏览器在确认 DMP 登录成功前已关闭，请重新点击刷新并完成扫码登录。');
    }
    if (error instanceof errors.TimeoutError) {
      throw new Error('5 分钟内未检测到登录完成，请重新点击刷新并在弹出窗口完成云之家扫码确认。');
    }
    throw error;
  }
}

function isSchemeSearchResponse(response) {
  const request = response.request();
  const url = new URL(response.url());
  if (
    url.origin !== new URL(CONFIG.url).origin ||
    url.pathname !== '/form/batchInvokeAction.do' ||
    request.method() !== 'POST'
  ) {
    return false;
  }
  try {
    return JSON.parse(request.postDataJSON().params).some(
      (action) => action.key === 'filtercontainerap' && action.methodName === 'schemeSearch'
    );
  } catch {
    return false;
  }
}

async function exportTaskList(page) {
  const schemeDropdown = page
    .locator('#filtercontainerap .kd-cq-querypanel-header-schemeselect')
    .filter({ visible: true });
  const pagingToolbar = page
    .locator('.kd-cq-toolbar')
    .filter({ has: page.locator('.kd-pagination-total'), visible: true });
  const pageCount = pagingToolbar.locator('.kd-pagination-total');

  emitStage('selecting_scheme', `正在确认查询方案「${CONFIG.schemeName}」...`);
  if ((await schemeDropdown.innerText()).trim() !== CONFIG.schemeName) {
    await schemeDropdown.click();
    const [response] = await Promise.all([
      page.waitForResponse(isSchemeSearchResponse, { timeout: 30000 }),
      page.getByText(CONFIG.schemeName, { exact: true }).filter({ visible: true }).click(),
    ]);
    if (!response.ok()) {
      throw new Error(`DMP 切换方案失败，HTTP ${response.status()}。`);
    }
    const updates = await response.json();
    const listUpdates = updates.filter((action) => action.a === 'u').flatMap((action) => action.p);
    const count = listUpdates.find((update) => update.k === 'billlistap')?.data?.datacount;
    if (!Number.isSafeInteger(count) || count < 0) {
      throw new Error('DMP 未返回任务列表总数，已停止导出。');
    }
    if (count === 0) {
      throw new Error(`方案「${CONFIG.schemeName}」没有可导出的任务。`);
    }
    const formattedCount = count.toLocaleString('en-US').replaceAll(',', '[,，]?');
    const totalText = new RegExp(`^共\\s*${formattedCount}\\s*条$`);
    await pagingToolbar.getByText(totalText).filter({ visible: true }).waitFor({ state: 'visible' });
  }

  await schemeDropdown.filter({ hasText: CONFIG.schemeName }).waitFor({ state: 'visible' });
  const pages = (await pageCount.innerText()).trim();
  emitStage('selecting_all', `已定位方案「${CONFIG.schemeName}」（${pages}），正在全选...`);

  if (/^共\s*1\s*页$/.test(pages)) {
    await page.locator('th.selection-cell input[type="checkbox"]').filter({ visible: true }).check();
  } else {
    const selectAll = pagingToolbar.getByText('选择全部', { exact: true }).filter({ visible: true });
    const cancelSelection = pagingToolbar
      .getByText('取消选择', { exact: true })
      .filter({ visible: true });
    if (!(await cancelSelection.isVisible())) {
      await selectAll.click();
      await cancelSelection.waitFor({ state: 'visible' });
    }
  }

  emitStage('downloading', '已跨页全选，正在从 DMP 导出 Excel...');
  await page.locator('#baritemap').filter({ visible: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 60000 }),
    page.getByText('导出数据（按列表）', { exact: true }).filter({ visible: true }).click(),
  ]);

  const timestamp = formatLocalTimestamp(new Date());
  const suggested = (download.suggestedFilename() || '任务列表.xlsx').replace(/[\\/:*?"<>|]/g, '_');
  const finalName = `任务列表_${timestamp}_${suggested}`;
  const tmpName = `.downloading_${Date.now()}.tmp`;
  const tmpPath = path.join(CONFIG.downloadDir, tmpName);
  const finalPath = path.join(CONFIG.downloadDir, finalName);

  await download.saveAs(tmpPath);

  // 下载确认完成后，再清理旧 Excel 并原子重命名，确保导出失败时不丢失历史文件
  if (!keepOldFiles) {
    const removed = clearOldImportFiles(CONFIG.downloadDir, tmpName);
    if (removed > 0) {
      console.log(`已清理 ${removed} 份旧导入文件。`);
    }
  }

  fs.renameSync(tmpPath, finalPath);
  emitStage('done', finalName);
  console.log(`导出成功！文件已保存至: ${finalPath}`);
  return finalPath;
}

async function runInBrowser({ headless, checkOnly = false, webLogin = false }) {
  emitStage(
    'launching',
    headless ? '正在启动后台浏览器连接 DMP...' : '正在打开可见浏览器窗口，准备登录 DMP...'
  );

  const context = await chromium.launchPersistentContext(CONFIG.userDataDir, {
    channel: 'chromium',
    headless,
    // 恢复上次会话的 Cookie，并避免 Playwright 额外打开一个空白标签页。
    args: ['--restore-last-session'],
    ignoreDefaultArgs: ['about:blank'],
    acceptDownloads: !checkOnly && !webLogin,
    timeout: checkOnly ? 10000 : 30000,
    viewport: { width: 1920, height: 1080 },
  });

  const page = context.pages()[0] || (await context.newPage());
  page.setDefaultTimeout(checkOnly ? 10000 : 30000);

  try {
    if (webLogin) {
      webLoginControl.closeBrowser = () => context.close().catch(() => {});
      if (webLoginControl.cancelled) return 'cancelled';
    }
    emitStage('loading_dmp', '正在打开金蝶 DMP 工作台...');
    const response = await page.goto(CONFIG.url, { waitUntil: 'domcontentloaded' });
    if (webLogin && response && !response.ok()) throw new Error(`DMP 登录页响应 HTTP ${response.status()}。`);

    const dmpMenu = page
      .getByText(/^研发管理\s*[（(]\s*DMP\s*[）)]$/i)
      .filter({ visible: true })
      .first();
    const taskListTab = page.getByText('任务列表', { exact: true }).filter({ visible: true }).first();
    const dmpReady = dmpMenu.or(taskListTab).first();

    if (webLogin) return await runWebLogin(page, dmpReady, CONFIG.url, webLoginControl);

    const loginPrompt = page
      .getByText(/云之家登录|返回账号登录|请使用云之家扫描二维码登录|《金蝶中国隐私政策》更新说明/)
      .filter({ visible: true })
      .first();

    await dmpReady.or(loginPrompt).first().waitFor({ state: 'visible' });
    if ((await loginPrompt.isVisible()) && !(await dmpReady.isVisible())) {
      if (headless) {
        return 'login-required';
      }
      emitStage('login_required', '登录态已过期，请在弹出的浏览器窗口中扫码并在手机确认...');
      await waitForLoginComplete(page, dmpReady);
      emitStage('navigating', '扫码登录成功，正在进入任务列表...');
    }

    await dmpReady.waitFor({ state: 'visible' });
    if (checkOnly) return 'success';

    if (!(await taskListTab.isVisible())) {
      emitStage('navigating', '已进入 DMP，正在打开「任务管理」...');
      await dmpMenu.click();
      const taskMenu = page
        .locator('.kd-cq-treemenu-first-level-item')
        .getByText('任务管理', { exact: true })
        .filter({ visible: true });
      const taskSubmenu = page
        .locator('.kd-cq-treemenu-second-level-item')
        .getByText('任务管理', { exact: true })
        .filter({ visible: true });
      await taskMenu.click();
      await taskSubmenu.click();
    }

    await exportTaskList(page);
    return 'success';
  } catch (err) {
    if (webLogin && webLoginControl.cancelled) return 'cancelled';
    process.exitCode = 1;
    const msg = err instanceof Error ? err.message : String(err);
    emitStage('error', msg);
    console.error('执行出错:', err);
    if (!checkOnly && !webLogin && !page.isClosed()) {
      await page.screenshot({ path: CONFIG.errorScreenshotPath, fullPage: true }).catch(() => {});
      console.log(`已保存错误现场截图至: ${CONFIG.errorScreenshotPath}`);
    }
    return 'error';
  } finally {
    if (webLogin) webLoginControl.closeBrowser = null;
    await context.close().catch(() => {});
  }
}

async function run() {
  fs.mkdirSync(CONFIG.userDataDir, { recursive: true });
  if (isWebLoginMode) {
    if (!process.connected) throw new Error('网页扫码须由本地服务启动。');
    const result = await runInBrowser({ headless: true, webLogin: true });
    if (result === 'timeout') process.exitCode = 3;
    if (result === 'cancelled') process.exitCode = 4;
    return;
  }
  if (isKeepaliveMode) {
    const result = await runInBrowser({ headless: true, checkOnly: true });
    if (result === 'login-required') {
      emitStage('login_required', 'DMP 登录已过期，请手动刷新任务并扫码。');
      process.exitCode = 2;
    }
    return;
  }

  fs.mkdirSync(CONFIG.downloadDir, { recursive: true });
  const result = await runInBrowser({ headless: !isLoginMode });
  if (result === 'login-required') {
    if (isHeadlessOnly) {
      emitStage('login_required', 'DMP 登录已过期，请维护人在看板打开「DMP 登录」扫码。');
      process.exitCode = 2;
      return;
    }
    emitStage('login_required', '后台登录态过期，正在弹出浏览器窗口供扫码登录...');
    await runInBrowser({ headless: false });
  }
}

if (require.main === module) {
  run()
    .catch((err) => {
      emitStage('error', err instanceof Error ? err.message : String(err));
      console.error('启动失败:', err);
      process.exitCode = 1;
    })
    .finally(() => {
      if (isWebLoginMode && process.connected) process.disconnect();
    });
}

module.exports = { exportTaskList, clearOldImportFiles };
