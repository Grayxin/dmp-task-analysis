# DMP 智排

DMP 智排把 DMP 任务表转换为团队人力排期看板。可以查看基准日的人员空闲情况、在甘特图中浏览任务时间段，也可以按姓名直查某个人当天及未来的安排。人员与职位在「系统管理」中维护。

## 本地启动

在项目根目录执行以下命令。本地开发可使用 Node.js 24。

```sh
npm install
npx playwright install chromium
npm start
```

打开 [http://localhost:5173/](http://localhost:5173/)。端口被占用时，服务会尝试下一个端口，以终端打印的地址为准。Windows 上也可以在安装依赖后双击 `start.bat`，脚本会启动服务并打开浏览器。

把 `.xlsx` 或 `.csv` 任务表放入 `data/imports/`，看板会读取最新文件。可以先用 `public/data/sample-tasks.csv` 试用。导入目录按文件修改时间选择最新文件，建议使用有代表性的测试数据。

## 从 DMP 刷新任务

1. 首次使用时，在 Windows 上用 `start.bat` 启动，然后点击左侧的「DMP 登录」。输入启动日志所指文件中的固定维护口令，用云之家扫码并在手机端确认。也可以在有桌面的环境中执行 `npm run login`，用弹出的 Chromium 窗口完成登录。
2. 点击左侧导入卡片上的刷新按钮。Playwright 优先复用保存在 `data/playwright-profile/` 的会话，在后台导出任务表。导出的文件默认写入 `data/imports/`，看板随后读取新文件。
3. 会话过期时，重新扫码后再点刷新。服务默认每 10 分钟检查并维持会话，DMP 要求重新认证时仍需人工扫码。需要独立在命令行执行一次导出时可用 `npm run export`。

网页扫码入口需要浏览器安全上下文和维护口令。手动运行 `node server.mjs --local-web-login` 也可以启用本机入口。固定口令保存在用户配置目录，重启后继续使用同一值。

### 排期统计

「已排期」合计覆盖基准日和将在未来开始的有效任务，每项都需要完整的开始及结束日期。已过期未关闭、已完成及日期不完整的任务另列。是否筛除公共例行任务取决于看板设置。人员当天是否忙碌以基准日的占用情况为准，忙碌人员的「忙至」日期会考虑后续排期的最晚结束日期。

## 团队内网部署

当前 Ubuntu 看板通过 [http://172.21.64.30:8081/](http://172.21.64.30:8081/) 提供服务。Nginx 容器 `dmp-team-gateway` 把内网请求转发到服务器本机的 `127.0.0.1:5173`，由 Docker 容器 `dmp-team-app` 运行 Node.js。服务器还需要能访问 DMP，刷新和导出由服务器发起。

团队入口使用内网 HTTP。需要补扫 DMP 时，维护人员可建立 SSH 本地端口转发。把下方的 `ubuntu-user` 改为有权限的服务器账号，保持 SSH 会话打开，再访问 [http://127.0.0.1:15173/](http://127.0.0.1:15173/)，点击「DMP 登录」。

```sh
ssh -N -L 127.0.0.1:15173:127.0.0.1:5173 ubuntu-user@172.21.64.30
```

更新服务时，从新版镜像启动应用容器，并沿用原有的数据和浏览器配置挂载以及服务器环境配置。发布后验证内网页面的任务统计、最新文件接口及 SSE。内网地址从客户端无法访问时，可分别检查到 `8081` 的连通性、网关容器状态，以及应用端口上的响应。

### 临时隧道

以下脚本在 Windows 上运行，会启动或复用本地服务，并在终端打印取得的公网地址。

| 脚本 | 前提与地址 |
| --- | --- |
| `start-tunnel.bat` | 将 `cloudflared` 加入 `PATH`。启动 Cloudflare Quick Tunnel 并输出 `*.trycloudflare.com` 地址。 |
| `start-ngrok.bat` | 安装并配置 `ngrok`，将其加入 `PATH`。启动后输出 ngrok 地址。 |

内网看板通过 SSE 接收导出进度和文件变更。Cloudflare Quick Tunnel 上的看板使用 HTTP 轮询，其他入口在 SSE 断开时也会回退到轮询。临时隧道会直接转发本机看板及其接口，分享前应确认入口的访问权限。

## 配置

通过运行环境传入配置。

| 环境变量 | 用途与默认值 |
| --- | --- |
| `PORT` | 起始监听端口，默认 `5173`，服务绑定 `127.0.0.1`。 |
| `DMP_URL` | DMP 工作台地址。未设置时使用项目配置的金蝶 DMP 地址。 |
| `DMP_SCHEME_NAME` | 导出时选择的 DMP 方案，默认「智慧记全部项目」。 |
| `DMP_PROFILE_DIR` | Playwright 持久化配置目录，默认 `data/playwright-profile/`。 |
| `DMP_DOWNLOAD_DIR` | 导出目录，默认 `data/imports/`。看板始终监控 `data/imports/`，自定义导出目录时需把文件送入该目录。 |
| `DMP_KEEPALIVE_MINUTES` | 会话检查间隔，默认 `10` 分钟，设为 `0` 关闭保活。 |
| `DMP_WEB_LOGIN_TOKEN` | 服务端固定维护口令，至少 24 字符。部署时通过环境配置传入。 |

## 代码入口

- `server.mjs` 提供静态页面、导入和同步接口以及 SSE。
- `js/app.js` 管理页面状态。页面组件在 `js/views/`，解析和排期计算集中在 `js/xlsxParser.js` 与 `js/analyzer.js`。
- `lib/` 管理导入目录、人员与职位 JSON，以及 DMP 导出、登录和保活子进程的状态。
- `scripts/` 包含 Playwright 导出、网页扫码和临时隧道启动逻辑。

运行数据包括 `data/imports/`、`data/members.json`、`data/roles.json` 和浏览器配置目录。发布代码时复用这些数据，维护口令、二维码、浏览器会话和真实任务表通过团队授权渠道保存。
