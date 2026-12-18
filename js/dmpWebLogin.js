const statusMessages = {
  opening: '正在从 DMP 获取登录二维码…',
  policy: '金蝶首次登录需要确认《金蝶中国隐私政策》更新说明。',
  qr: '请用云之家扫码，并在手机上确认登录。',
  expired: '二维码已过期，请刷新二维码后再扫码。',
  cancelling: '正在结束本次登录…',
  cancelled: '已结束本次登录。',
  timeout: '扫码等待超时，请重新获取二维码。',
  done: 'DMP 登录成功，可以关闭此窗口并刷新任务。',
  error: '无法完成 DMP 登录，请重新获取二维码。',
};

export async function openDmpWebLogin() {
  if (document.getElementById('dmp-web-login')) return;
  const dialog = document.createElement('dialog');
  dialog.id = 'dmp-web-login';
  dialog.className = 'dmp-login-dialog';
  dialog.setAttribute('aria-labelledby', 'dmp-login-heading');
  dialog.innerHTML = `
    <h2 id="dmp-login-heading">DMP 登录</h2>
    <form class="dmp-login-form">
      <label for="dmp-login-token">维护口令</label>
      <input id="dmp-login-token" class="text-input" type="password" required autocomplete="off">
      <button type="submit" class="btn btn-primary">获取二维码</button>
    </form>
    <p class="dmp-login-status" role="status" aria-live="polite"></p>
    <img class="dmp-login-qr hidden" width="224" height="224" alt="云之家登录二维码">
    <div class="dmp-login-actions">
      <a class="hidden" data-policy href="https://passport.kingdee.com/" target="_blank" rel="noopener">查看金蝶登录站</a>
      <button type="button" class="btn btn-primary hidden" data-login-action="accept_policy">同意并继续</button>
      <button type="button" class="btn btn-ghost hidden" data-login-action="refresh">刷新二维码</button>
      <button type="button" class="btn btn-ghost hidden" data-login-action="cancel">取消登录</button>
      <button type="button" class="btn btn-ghost" data-close>关闭</button>
    </div>`;

  const form = dialog.querySelector('form');
  const input = form.querySelector('input');
  const status = dialog.querySelector('.dmp-login-status');
  const image = dialog.querySelector('img');
  const policyLink = dialog.querySelector('[data-policy]');
  const policyButton = dialog.querySelector('[data-login-action="accept_policy"]');
  const refreshButton = dialog.querySelector('[data-login-action="refresh"]');
  const cancelButton = dialog.querySelector('[data-login-action="cancel"]');
  const buttons = [form.querySelector('button'), policyButton, refreshButton, cancelButton];
  let token = '';
  let timer;
  let pending = false;
  let active = false;

  function display(login) {
    const phase = login?.phase;
    active = ['opening', 'policy', 'qr', 'expired', 'cancelling'].includes(phase);
    form.classList.toggle('hidden', active || phase === 'done');
    const message = statusMessages[phase] || '';
    if (status.textContent !== message) status.textContent = message;

    const src = phase === 'qr' && login.qr ? `data:image/png;base64,${login.qr}` : null;
    image.classList.toggle('hidden', !src);
    if (src) {
      if (image.getAttribute('src') !== src) image.src = src;
    } else {
      image.removeAttribute('src');
    }

    policyLink.classList.toggle('hidden', phase !== 'policy');
    policyButton.classList.toggle('hidden', phase !== 'policy');
    refreshButton.classList.toggle('hidden', phase !== 'expired' && phase !== 'qr');
    cancelButton.classList.toggle('hidden', !active || phase === 'cancelling');
  }

  async function request(action) {
    if (pending || !token) return;
    clearTimeout(timer);
    pending = true;
    for (const button of buttons) button.disabled = true;
    try {
      const headers = { Authorization: `Bearer ${token}` };
      if (action) headers['Content-Type'] = 'application/json';
      const response = await fetch('/api/sync/login', {
        method: action ? 'POST' : 'GET',
        headers,
        body: action ? JSON.stringify({ action }) : undefined,
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
      });
      const data = await response.json();
      if (!response.ok || !data.ok) {
        if (response.status === 401 || response.status === 404) {
          token = '';
          display(null);
        }
        throw new Error(data.error || '无法检查 DMP 登录状态。');
      }
      display(data.login);
      if (data.login.phase === 'done') token = '';
    } catch (error) {
      if (!action && active) {
        image.classList.add('hidden');
        image.removeAttribute('src');
      }
      status.textContent = error.message;
    } finally {
      pending = false;
      for (const button of buttons) button.disabled = false;
      if (dialog.open && active && token) timer = setTimeout(() => request(), 1250);
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    token = input.value.trim();
    input.value = '';
    request('start');
  });
  dialog.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (button?.matches('[data-close]')) dialog.close();
    if (button?.dataset.loginAction) request(button.dataset.loginAction);
  });
  dialog.addEventListener('close', () => {
    clearTimeout(timer);
    token = '';
    dialog.remove();
  }, { once: true });

  document.body.append(dialog);
  form.classList.add('hidden');
  dialog.showModal();
  if (!window.isSecureContext) {
    status.textContent = '请通过团队 HTTPS 入口或 SSH 转发后的本机地址打开扫码入口。';
    return;
  }
  status.textContent = '正在检查网页扫码是否启用…';
  try {
    const response = await fetch('/api/sync/login', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (!dialog.open) return;
    if (response.status === 401) {
      status.textContent = '';
      form.classList.remove('hidden');
      input.focus();
    } else if (response.status === 404) {
      status.textContent = '网页扫码尚未启用。请用 start.bat 启动本地服务，或请维护人配置 DMP_WEB_LOGIN_TOKEN。';
    } else {
      status.textContent = '暂时无法检查网页扫码状态，请稍后重试。';
    }
  } catch {
    status.textContent = '暂时无法检查网页扫码状态，请稍后重试。';
  }
}
