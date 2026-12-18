# AGENTS.md

<!-- postman-cli:installation:start -->
Postman CLI is installed on this device, and can be used for API Engineering work.
<!-- postman-cli:installation:end -->

## 本地开发

- 在项目根目录运行 `npm install` 和 `npm start`。依赖 Playwright 的改动还需要 `npx playwright install chromium`。
- 项目使用原生浏览器 ES 模块和 Node.js HTTP 服务，前端直接加载源码。按现有边界修改，保留前端模块的 `.js`、服务端 ES 模块的 `.mjs` 和现有 CommonJS 脚本的 `.cjs`。
- 功能说明、启动方式和部署入口放在 [README.md](README.md)。更改命令、配置或界面流程时，同步更新相关说明。

## 维护要点

- `js/xlsxParser.js` 负责 Excel、CSV 与日期归一化。改动导入时，兼顾已有任务表、日期缺失和项目筛选。
- `js/analyzer.js` 是排期计算的入口。完整的开始和结束日期才构成排期，当日和未来的有效排期都计入「已排期」。人员基准日状态和未来负荷各有用途，修改时同时检查直查、空闲雷达、甘特图和排期日报的口径。
- `lib/dmpSyncRunner.mjs` 负责协调刷新导出、网页扫码和保活。三条路径复用同一个 Playwright 持久化配置，避免并行打开同一配置目录。扫码在浏览器安全上下文中使用固定维护口令。
- `server.mjs` 和 `js/app.js` 共同维护导入事件及同步状态。更改刷新链路时，检查 `/api/imports/events` 的 SSE 以及 `/api/imports/list` 和 `/api/sync/status` 的轮询路径。

## 验证与发布

- 仓库目前没有统一的测试命令。用 `node --check 文件路径` 检查改动的脚本，并从实际入口验证对应行为。排期逻辑可用最小的合成任务表覆盖当日、未来、日期不完整和跨年场景。
- 验证界面时用本地服务和样例数据。涉及真实导出或登录的验证，在具备 DMP 访问权限的环境中进行，二维码由账号持有人扫描确认。
- 维护口令、登录截图、浏览器配置、真实任务表和花名册留在授权的运行环境中。示例和测试使用脱敏或合成数据。
- 接到内网发布请求时，先核对运行容器的版本和本地差异。切换应用时复用已有的数据、浏览器配置挂载和服务器环境配置，保留可回滚的旧版本。切换后从团队入口验证本次改动和相关接口。
