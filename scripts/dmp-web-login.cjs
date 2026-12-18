const { setTimeout: delay } = require('node:timers/promises');

const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;
const PASSPORT_ORIGIN = 'https://passport.kingdee.com';
const YUNZHIJIA_ORIGIN = 'https://www.yunzhijia.com';

async function captureQr(frame, hint) {
  if (new URL(frame.url()).origin === YUNZHIJIA_ORIGIN) {
    const qr = frame.locator('img.qrcode').filter({ visible: true }).first();
    if (await qr.isVisible()) return qr.screenshot({ type: 'png', timeout: 2500 });
  }
  const handle = await hint.evaluateHandle((label) => {
    const bounds = label.getBoundingClientRect();
    const center = bounds.left + bounds.width / 2;
    const candidates = [...document.querySelectorAll('img.qrcode, canvas, img, svg, table')];
    return candidates.find((element) => {
      const rect = element.getBoundingClientRect();
      return rect.width >= 96 && rect.width <= 360 && Math.abs(rect.width - rect.height) <= 12 &&
        rect.bottom <= bounds.top + 4 && rect.bottom >= bounds.top - 60 &&
        Math.abs(rect.left + rect.width / 2 - center) <= 40 &&
        getComputedStyle(element).visibility === 'visible';
    }) || null;
  });

  try {
    return await handle.asElement()?.screenshot({ type: 'png', timeout: 2500 }) || null;
  } finally {
    await handle.dispose();
  }
}

function getQrFrame(page, dmpOrigin) {
  const originOf = (frame) => URL.canParse(frame.url()) ? new URL(frame.url()).origin : null;
  const frames = page.frames();
  return frames.find((frame) => originOf(frame) === YUNZHIJIA_ORIGIN) ||
    frames.find((frame) => frame.parentFrame() && originOf(frame) === dmpOrigin) ||
    page.mainFrame();
}

async function runWebLogin(page, dmpReady, dmpUrl, control) {
  const dmpOrigin = new URL(dmpUrl).origin;
  const policy = page.getByText(/《金蝶中国隐私政策》更新说明/).filter({ visible: true }).first();
  const provider = page.getByText('云之家登录', { exact: true }).filter({ visible: true }).first();
  const deadline = Date.now() + LOGIN_TIMEOUT_MS;
  let openedProvider = false;
  let lastPhase = '';
  let lastQr = null;

  const publish = (phase, qr = null) => {
    if (!process.connected || (phase === lastPhase && qr === lastQr)) return;
    lastPhase = phase;
    lastQr = qr;
    process.send({ phase, qr });
  };
  while (!control.cancelled && process.connected && Date.now() < deadline) {
    const currentUrl = new URL(page.url());
    if (currentUrl.origin === dmpOrigin && (await dmpReady.isVisible())) return 'success';

    const trustedLogin = currentUrl.origin === dmpOrigin || currentUrl.origin === PASSPORT_ORIGIN;
    if (!trustedLogin) {
      await delay(750);
      continue;
    }

    const qrFrame = getQrFrame(page, dmpOrigin);
    const scanHint = qrFrame.getByText(/请使用云之家扫描二维码登录/).filter({ visible: true }).first();
    const expired = qrFrame.getByText(/二维码(?:已过期|失效)|刷新二维码/).filter({ visible: true }).first();
    if (await policy.isVisible()) {
      publish('policy');
      if (control.action === 'accept_policy') {
        control.action = null;
        await page.getByText('同意', { exact: true }).filter({ visible: true }).first().click();
      }
    } else if (control.action === 'refresh') {
      control.action = null;
      openedProvider = false;
      publish('opening');
      await page.goto(dmpUrl, { waitUntil: 'domcontentloaded' });
    } else if (await expired.isVisible().catch(() => false)) {
      publish('expired');
    } else if (await scanHint.isVisible().catch(() => false)) {
      const qr = await captureQr(qrFrame, scanHint).catch(() => null);
      if (qr) publish('qr', qr.toString('base64'));
    } else if (!openedProvider && (await provider.isVisible())) {
      await provider.click();
      openedProvider = true;
    }
    await delay(750);
  }
  return control.cancelled || !process.connected ? 'cancelled' : 'timeout';
}

module.exports = { runWebLogin };
