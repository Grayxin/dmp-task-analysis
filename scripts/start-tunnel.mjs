import { execFileSync, fork, spawn } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { IMPORTS_DIR } from '../lib/importsStore.mjs';

const ROOT_DIR = fileURLToPath(new URL('../', import.meta.url));
const START_PORT = Number(process.env.PORT) || 5173;
const CLOUDFLARE_RETRY_DELAY = 60_000;
let server;
let tunnel;
let retryTimer;
let stopping = false;

function stop(exitCode) {
  if (stopping) return;
  stopping = true;
  process.exitCode = exitCode;
  clearTimeout(retryTimer);
  tunnel?.kill();
  server?.kill();
}

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

function fail(error) {
  if (stopping) return;
  console.error(`[错误] ${error.message}`);
  stop(1);
}

function localUrl(port) {
  return `http://127.0.0.1:${port}`;
}

async function isProjectRunning(port) {
  try {
    const response = await fetch(`${localUrl(port)}/api/imports/list`, {
      signal: AbortSignal.timeout(1200),
    });
    if (!response.ok) return false;
    const { importsDir } = await response.json();
    return importsDir === IMPORTS_DIR;
  } catch {
    return false;
  }
}

function tunnelEnvironment() {
  const env = { ...process.env };
  const explicitProxy = env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy;
  if (!explicitProxy && process.platform === 'win32' && env.CLOUDFLARED_NO_PROXY !== '1') {
    try {
      const settings = execFileSync('reg.exe', [
        'query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
      ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, timeout: 3000 });
      if (/^\s*ProxyEnable\s+REG_DWORD\s+0x1\s*$/im.test(settings)) {
        const proxyServer = settings.match(/^\s*ProxyServer\s+REG_SZ\s+([^\r\n]+)/im)?.[1].trim();
        const address = proxyServer?.includes('=')
          ? (proxyServer.match(/(?:^|;)\s*https=([^;\s]+)/i) || proxyServer.match(/(?:^|;)\s*http=([^;\s]+)/i))?.[1]
          : proxyServer;
        if (address) {
          const proxy = /^[a-z][a-z0-9+.-]*:\/\//i.test(address) ? address : `http://${address}`;
          env.HTTPS_PROXY = env.HTTP_PROXY = proxy;
          console.log('已为 cloudflared 应用 Windows 系统代理。');
        }
      }
    } catch {
      // 无法读取 Windows 代理设置时，沿用当前环境。
    }
  }
  env.NO_PROXY = [env.NO_PROXY || env.no_proxy, '127.0.0.1', 'localhost'].filter(Boolean).join(',');
  env.no_proxy = env.NO_PROXY;
  return env;
}

function readNgrokLog(line) {
  let entry;
  try {
    entry = JSON.parse(line);
  } catch {
    return;
  }
  if (entry?.msg === 'started tunnel' && entry.url?.startsWith('https://')) {
    return entry.url;
  }
  if (/^(?:warn|eror|error|crit)$/.test(entry?.lvl)) {
    const code = line.match(/\bERR_NGROK_\d+\b/)?.[0];
    console.error(`[ngrok] ${entry.msg}${code ? ` (${code})` : ''}`);
  }
}

function readCloudflareLog(line) {
  return line.match(/https:\/\/(?!api\.|www\.)[a-z0-9-]+\.trycloudflare\.com(?=$|[\s/|"'])/i)?.[0];
}

function launchTunnel(port, allowRetry = true) {
  const origin = localUrl(port);
  const useNgrok = process.argv[2] === 'ngrok';
  const provider = useNgrok ? 'ngrok' : 'Cloudflare Tunnel';
  const executable = useNgrok ? 'ngrok' : 'cloudflared';
  const args = useNgrok
    ? ['http', origin, '--inspect=false', '--log=stdout', '--log-format=json']
    : ['tunnel', '--url', origin, '--no-autoupdate'];
  const protocol = process.env.CLOUDFLARED_PROTOCOL || 'http2';
  if (!useNgrok && protocol !== 'auto') args.push('--protocol', protocol);

  console.log(`[2/2] 正在启动 ${provider} → ${origin}`);
  tunnel = spawn(executable, args, {
    cwd: ROOT_DIR,
    env: useNgrok ? process.env : tunnelEnvironment(),
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const readLog = useNgrok ? readNgrokLog : readCloudflareLog;
  const recentCloudflareLogs = [];
  let publicUrl;
  for (const stream of [tunnel.stdout, tunnel.stderr]) {
    createInterface({ input: stream, crlfDelay: Infinity }).on('line', (line) => {
      if (!useNgrok && !publicUrl && line.trim()) {
        recentCloudflareLogs.push(line);
        if (recentCloudflareLogs.length > 12) recentCloudflareLogs.shift();
      }
      const address = readLog(line);
      if (address && !publicUrl && !stopping) {
        publicUrl = `${address.replace(/\/$/, '')}/`;
        console.log(`\n${provider} 公网访问地址  ${publicUrl}`);
        console.log('按 Ctrl+C 可停止公网转发。\n');
      } else if (!useNgrok && publicUrl && !address && /\b(?:ERR|WRN|FTL)\b/.test(line)) {
        console.error(`[cloudflared] ${line}`);
      }
    });
  }

  tunnel.once('error', (error) => {
    fail(error.code === 'ENOENT' ? new Error(`请安装 ${executable} 并将它加入 PATH。`) : error);
  });
  tunnel.once('close', (code) => {
    tunnel = undefined;
    if (!stopping && !publicUrl) {
      const rateLimited = recentCloudflareLogs.some((line) => /\b429 Too Many Requests\b|\bstatus_code["=:\s]+429\b|\berror code:\s*1015\b|\bprovisioning failed with status 429\b/i.test(line));
      const missingId = recentCloudflareLogs.some((line) => /failed to parse quick Tunnel ID:\s*invalid UUID length:\s*0\b/i.test(line));
      if (allowRetry && (rateLimited || missingId)) {
        const reason = rateLimited ? 'Cloudflare 临时隧道申请被限流（HTTP 429 / 1015）' : 'Cloudflare 响应缺少临时隧道 ID';
        console.error(`[提示] ${reason}，${CLOUDFLARE_RETRY_DELAY / 1000} 秒后自动重试一次。`);
        retryTimer = setTimeout(() => launchTunnel(port, false), CLOUDFLARE_RETRY_DELAY);
        return;
      }
      for (const line of recentCloudflareLogs) console.error(`[cloudflared] ${line}`);
      console.error(`[错误] ${provider} 已退出，未取得公网访问地址。`);
      stop(code || 1);
      return;
    }
    stop(code ?? 1);
  });
}

async function main() {
  let port = START_PORT;
  const running = await isProjectRunning(port);
  if (stopping) return;
  if (running) {
    console.log(`[1/2] 复用 DMP 本地服务 ${localUrl(port)}`);
  } else {
    console.log('[1/2] 正在启动 DMP 本地服务...');
    server = fork(path.join(ROOT_DIR, 'server.mjs'), { cwd: ROOT_DIR });
    server.once('exit', (code) => fail(new Error(`DMP 本地服务已退出（退出码 ${code}）。`)));
    const [ready] = await once(server, 'message', { signal: AbortSignal.timeout(10000) });
    port = ready.port;
  }

  if (!stopping) launchTunnel(port);
}

main().catch((error) => {
  fail(error.name === 'AbortError' ? new Error('等待 DMP 本地服务启动超时。') : error);
});
