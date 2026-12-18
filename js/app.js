import { parseFileBuffer } from './xlsxParser.js';
import { analyzeTasks, generateDailyReportText } from './analyzer.js';
import { addDays, diffDays, getTodayStr, parseDateStr } from './dateUtils.js';
import {
  renderDatePickerPopover,
  renderDatePickerPopoverInner,
  renderDatePickerTrigger,
} from './datePicker.js';
import { icon } from './icons.js';
import { openDmpWebLogin } from './dmpWebLogin.js';
import { escapeHtml, renderTaskModalContent } from './uiHelpers.js';
import { renderIdleView } from './views/idleView.js';
import { computeGanttWindow, renderGanttView } from './views/ganttView.js';
import { renderLookupView } from './views/lookupView.js';
import { renderSystemDialog, renderSystemView } from './views/systemView.js';
import {
  apiBatchCreateMembers,
  apiCreateMember,
  apiCreateRole,
  apiDeleteMember,
  apiDeleteRole,
  apiUpdateMember,
  apiUpdateRole,
  fetchStaffDirectory,
} from './staffClient.js';

const TODAY_STR = getTodayStr();

const state = {
  tasks: [],
  taskMap: new Map(),
  dataSourceLabel: '正在扫描 data/imports/ ...',
  parseError: null,
  activeTab: 'idle', // 'idle' | 'gantt' | 'lookup' | 'system'
  darkMode: true,
  copiedReport: false,
  rulesPopoverOpen: false,

  // Custom DatePicker state
  dpOpenId: null, // 'global-ref' | 'gantt-start' | 'gantt-end' | null
  dpViewYear: Number(TODAY_STR.slice(0, 4)),
  dpViewMonth: Number(TODAY_STR.slice(5, 7)),
  dpMode: 'days', // 'days' | 'months'
  dpAnimateOpen: false,

  // Auto-imports folder state (data/imports/)
  importsDir: 'data/imports',
  importFiles: [],
  activeImportFile: null,
  importLoading: true,
  importEmpty: false,
  followLatest: true,
  sseConnected: false,
  syncStatus: {
    running: false,
    stage: 'idle',
    message: '',
    lastError: null,
    lastFile: null,
  },

  // Staff directory (loaded from local JSON API)
  staffLoaded: false,
  staffStorageMode: 'local-json',
  staffMembers: [],
  staffRoles: [],

  // Global PM controls (default refDate = today)
  refDate: TODAY_STR,
  ignorePublicRoutine: true,
  hideResigned: true,
  countUndatedInProgressAsBusy: true,
  excludeNonIdleStat: true,
  productFilter: 'ALL',
  projectFilter: 'ALL',
  roleFilter: 'ALL',

  // Idle view state
  idleFilterMode: 'all',
  idleKeyword: '',

  // Gantt view state
  ganttPreset: '2w',
  ganttCustomStart: addDays(TODAY_STR, -5),
  ganttCustomEnd: addDays(TODAY_STR, 14),
  ganttDensity: 'normal',
  ganttSearch: '',
  ganttStatuses: { 进行中: true, 计划: true, 已完成: true },
  ganttOnlyWithTasks: true,
  ganttHighlightPerson: null,

  // Lookup view state
  lookupQuery: '',
  lookupDropdownOpen: false,
  selectedPersonName: null,
  selectedForecastDay: null,
  showPublicTasks: false,

  // System Management view state
  sysSubTab: 'members', // 'members' | 'roles'
  sysStatusFilter: 'all', // 'all' | 'active' | 'resigned'
  sysRoleFilter: 'ALL',
  sysSearch: '',
  sysNewMemberName: '',
  sysNewMemberRole: '',
  sysNewMemberStatus: 'active',
  sysNewMemberIdle: 'follow',
  sysNewRoleName: '',
  sysMemberError: '',
  sysRoleError: '',
  sysUnmatchedRoles: {},
  sysDialog: null,
};

let currentAnalysis = null;
let isComposing = false;
let toastTimer = null;
let importLoadSeq = 0;
let pendingImportFile = null;
let importPollTimer = null;
let syncRequestPending = false;

const appEl = document.getElementById('app');
const tooltipEl = document.getElementById('gantt-tooltip');
const modalEl = document.getElementById('task-modal');
const toastEl = document.getElementById('toast');

function showToast(message, tone = 'emerald') {
  const dotCls = tone === 'rose' ? 'dot-rose' : tone === 'amber' ? 'dot-amber' : 'dot-emerald';
  toastEl.innerHTML = `<span class="status-dot ${dotCls}"></span><span>${escapeHtml(message)}</span>`;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.add('hidden');
  }, 3600);
}

function formatMtimeShort(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

function isSameImportFile(a, b) {
  if (!a || !b) return false;
  return a.name === b.name && a.mtimeMs === b.mtimeMs && a.size === b.size;
}

function setTasksData(parsedTasks, label) {
  state.tasks = parsedTasks;
  state.taskMap = new Map(parsedTasks.map((t) => [t.id, t]));
  state.dataSourceLabel = label;
  state.parseError = null;
}

async function fetchImportList(signal) {
  const res = await fetch('/api/imports/list', { cache: 'no-store', signal });
  const data = await res.json();
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || '无法读取 data/imports/ 文件列表');
  }
  return data;
}

async function loadImportFile(targetMeta, options = {}) {
  const { resetToToday = true, notify = false, isAutoRefresh = false } = options;
  const seq = ++importLoadSeq;
  pendingImportFile = targetMeta;

  if (!targetMeta) {
    state.importLoading = false;
    state.importEmpty = true;
    state.activeImportFile = null;
    setTasksData([], '暂无导入文件');
    render();
    return;
  }

  state.importLoading = true;
  state.importEmpty = false;
  render();

  try {
    const res = await fetch(`/api/imports/file/${encodeURIComponent(targetMeta.name)}`, {
      cache: 'no-store',
    });
    if (!res.ok) {
      let errMsg = `读取文件失败 (${res.status})`;
      try {
        const errData = await res.json();
        if (errData?.error) errMsg = errData.error;
      } catch {
        // ignore
      }
      throw new Error(errMsg);
    }

    const buffer = await res.arrayBuffer();
    const { tasks } = await parseFileBuffer(buffer, targetMeta.name);
    if (seq !== importLoadSeq) return;

    if (!tasks || tasks.length === 0) {
      throw new Error(
        `文件「${targetMeta.name}」未识别到有效任务行，请确认表头包含「任务名称」「负责人」「状态」「预计开始时间」「预计结束时间」等列。`
      );
    }

    state.activeImportFile = targetMeta;
    state.importLoading = false;
    state.importEmpty = false;

    const mtimeLabel = formatMtimeShort(targetMeta.mtime);
    setTasksData(
      tasks,
      `${tasks.length} 条记录${mtimeLabel ? ` · ${mtimeLabel}` : ''}`
    );

    if (resetToToday) {
      const today = getTodayStr();
      state.refDate = today;
      state.ganttCustomStart = addDays(today, -5);
      state.ganttCustomEnd = addDays(today, 14);
    }

    state.productFilter = 'ALL';
    state.projectFilter = 'ALL';
    state.selectedForecastDay = null;
    render();

    if (notify) {
      const unmatchedCnt = (currentAnalysis?.unmatchedOwners || []).filter(
        (u) => !u.looksLikeResigned
      ).length;
      if (isAutoRefresh) {
        showToast(
          `检测到最新文件「${targetMeta.name}」，已自动完成分析（${tasks.length} 条记录）`,
          unmatchedCnt > 0 ? 'amber' : 'emerald'
        );
      } else if (unmatchedCnt > 0) {
        showToast(
          `已加载「${targetMeta.name}」（${tasks.length} 条）；有 ${unmatchedCnt} 位未在名单中`,
          'amber'
        );
      } else {
        showToast(`已加载「${targetMeta.name}」共 ${tasks.length} 条任务记录`);
      }
    }
  } catch (err) {
    if (seq !== importLoadSeq) return;
    state.importLoading = false;
    state.parseError = err instanceof Error ? err.message : '自动解析 Excel 失败';
    render();
  } finally {
    if (seq === importLoadSeq) pendingImportFile = null;
  }
}

async function loadLatestFromImports(options = {}) {
  const { notify = false, isAutoRefresh = false } = options;
  try {
    const data = await fetchImportList();
    state.importsDir = data.importsDir || 'data/imports';
    state.importFiles = Array.isArray(data.files) ? data.files : [];
    state.followLatest = true;
    await loadImportFile(data.latest, { resetToToday: true, notify, isAutoRefresh });
  } catch (err) {
    state.importLoading = false;
    state.parseError = err instanceof Error ? err.message : '连接本地服务失败，请确认 server.mjs 正在运行';
    render();
  }
}

function applySyncStatus(next) {
  const prev = state.syncStatus;
  if (!next || JSON.stringify(next) === JSON.stringify(prev)) return;
  state.syncStatus = next;
  if (next.stage === 'login_required' && prev.stage !== 'login_required') {
    showToast(next.webLoginEnabled ? 'DMP 登录已过期，请维护人打开「DMP 登录」扫码。' : 'DMP 登录态已过期，请在服务所在电脑的浏览器窗口中扫码确认', 'amber');
  } else if (!next.running && prev.running && next.stage === 'error') {
    showToast(`DMP 导出失败：${next.lastError || next.message || '请查看后台日志'}`, 'rose');
  }
  render();
}

function applyImportChanges(payload) {
  const files = Array.isArray(payload.files) ? payload.files : [];
  const latest = payload.latest || files[0] || null;
  const changed = files.length !== state.importFiles.length ||
    files.some((file, index) => !isSameImportFile(file, state.importFiles[index]));
  if (changed) state.importFiles = files;

  if (!latest) {
    if (!state.importEmpty) {
      loadImportFile(null);
      showToast('data/imports/ 目录已清空，等待新文件写入', 'amber');
    }
    return;
  }

  if (!isSameImportFile(latest, state.activeImportFile) && !isSameImportFile(latest, pendingImportFile)) {
    if (state.followLatest || state.importEmpty || !state.activeImportFile) {
      loadImportFile(latest, { resetToToday: true, notify: true, isAutoRefresh: true });
      return;
    }
    if (changed) {
      showToast(`检测到新文件「${latest.name}」，点击左侧「刷新最新」即可切换`, 'amber');
    }
  }
  if (changed) render();
}

async function fetchSyncStatus(signal) {
  const res = await fetch('/api/sync/status', { cache: 'no-store', signal });
  const data = await res.json();
  if (!res.ok || !data?.ok) throw new Error('无法读取 DMP 同步状态');
  return data.status;
}

function scheduleImportPoll(delay = 0) {
  if (state.sseConnected || importPollTimer !== null) return;
  importPollTimer = setTimeout(async () => {
    try {
      if (state.sseConnected) return;
      const previousStatus = state.syncStatus;
      const previousFiles = state.importFiles;
      const signal = AbortSignal.timeout(8000);
      const [status, imports] = await Promise.allSettled([fetchSyncStatus(signal), fetchImportList(signal)]);
      if (state.sseConnected) return;
      if (status.status === 'fulfilled' && !syncRequestPending && state.syncStatus === previousStatus) {
        applySyncStatus(status.value);
      }
      if (imports.status === 'fulfilled' && state.importFiles === previousFiles) {
        applyImportChanges(imports.value);
      }
    } finally {
      importPollTimer = null;
      scheduleImportPoll(3000);
    }
  }, delay);
}

function connectImportEvents() {
  scheduleImportPoll(1200);
  // Cloudflare Quick Tunnel 不支持 SSE，由 HTTP 轮询接收同步进度和文件变化。
  if (typeof EventSource === 'undefined' || window.location.hostname.endsWith('.trycloudflare.com')) return;
  try {
    const es = new EventSource('/api/imports/events');

    es.addEventListener('connected', (evt) => {
      state.sseConnected = true;
      try {
        const payload = JSON.parse(evt.data || '{}');
        applySyncStatus(payload.syncStatus);
        if (Array.isArray(payload.files)) applyImportChanges(payload);
      } catch {
        // ignore
      }
      render();
    });

    es.addEventListener('sync-status', (evt) => {
      try {
        applySyncStatus(JSON.parse(evt.data || '{}'));
      } catch {
        // ignore
      }
    });

    es.addEventListener('imports-changed', (evt) => {
      try {
        applyImportChanges(JSON.parse(evt.data || '{}'));
      } catch {
        // ignore
      }
    });

    es.onerror = () => {
      if (state.sseConnected) {
        state.sseConnected = false;
        render();
      }
      scheduleImportPoll();
    };
  } catch {
    // ignore
  }
}

async function loadStaffDirectory(showNotification = false) {
  const data = await fetchStaffDirectory();
  state.staffLoaded = true;
  state.staffStorageMode = data.storageMode;
  state.staffRoles = data.roles;
  state.staffMembers = data.members;
  sanitizeRoleFilters();
  render();
  if (showNotification) {
    showToast(`已同步本地花名册：${data.members.length} 位员工，${data.roles.length} 个职位`);
  }
}

function sanitizeRoleFilters() {
  const validRoles = new Set(state.staffRoles.map((r) => r.name));
  if (state.roleFilter !== 'ALL' && state.roleFilter !== '__UNSET__' && !validRoles.has(state.roleFilter)) {
    state.roleFilter = 'ALL';
  }
  if (state.sysRoleFilter !== 'ALL' && state.sysRoleFilter !== '__UNSET__' && !validRoles.has(state.sysRoleFilter)) {
    state.sysRoleFilter = 'ALL';
  }
  if (state.sysNewMemberRole && !validRoles.has(state.sysNewMemberRole)) {
    state.sysNewMemberRole = '';
  }
}

function syncTheme() {
  document.documentElement.classList.toggle('dark', state.darkMode);
}

function computeAnalysis() {
  currentAnalysis = analyzeTasks(state.tasks, {
    refDate: state.refDate,
    ignorePublicRoutine: state.ignorePublicRoutine,
    hideResigned: state.hideResigned,
    countUndatedInProgressAsBusy: state.countUndatedInProgressAsBusy,
    excludeNonIdleStat: state.excludeNonIdleStat,
    productFilter: state.productFilter,
    projectFilter: state.projectFilter,
    roleFilter: state.roleFilter,
    staffMembers: state.staffLoaded ? state.staffMembers : null,
    staffRoles: state.staffLoaded ? state.staffRoles : null,
  });
  return currentAnalysis;
}

function buildFilterScopeDesc() {
  const parts = [];
  if (state.productFilter !== 'ALL') parts.push(state.productFilter);
  if (state.projectFilter !== 'ALL') parts.push(state.projectFilter);
  if (state.roleFilter === '__UNSET__') parts.push('未设置职位');
  else if (state.roleFilter !== 'ALL') parts.push(`职位:${state.roleFilter}`);
  return parts.join(' / ');
}

async function triggerDmpExport(loginMode = false) {
  if (syncRequestPending || state.syncStatus.running) {
    showToast('DMP 导出任务正在进行中，请稍候...', 'amber');
    return;
  }
  state.followLatest = true;
  syncRequestPending = true;
  state.syncStatus = {
    ...state.syncStatus,
    running: true,
    stage: 'launching',
    message: '正在启动 DMP 自动导出...',
    lastError: null,
  };
  const pendingStatus = state.syncStatus;
  render();

  try {
    const res = await fetch('/api/sync/dmp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ loginMode }),
    });
    const data = await res.json();
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error || `触发导出失败 (${res.status})`);
    }
    if (state.syncStatus === pendingStatus) applySyncStatus(data.status);
    showToast(
      data.alreadyRunning
        ? 'DMP 导出任务已在后台运行中...'
        : '已启动 DMP 自动导出，完成后将自动替换旧文件并刷新页面'
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : '触发 DMP 导出失败';
    if (state.syncStatus === pendingStatus) {
      state.syncStatus = {
        ...pendingStatus,
        running: false,
        stage: 'error',
        message: msg,
        lastError: msg,
      };
      render();
    }
    showToast(msg, 'rose');
  } finally {
    syncRequestPending = false;
  }
}

function renderEmptyImportsPanel() {
  const syncing = state.syncStatus.running;
  return `
    <div class="glass-panel imports-empty-panel">
      <div class="imports-empty-icon">${icon('folder', 28)}</div>
      <h2 class="imports-empty-title">暂无任务表数据</h2>
      <p class="imports-empty-desc">
        点击下方按钮即可自动打开金蝶 DMP 导出「智慧记全部项目」最新全量任务表并落盘至 <code>data/imports/</code>，也可直接将 <code>.xlsx</code> 放入该目录自动分析。
      </p>
      <div class="imports-path-box mono">
        <span class="status-dot ${state.sseConnected ? 'dot-emerald' : 'dot-amber'}"></span>
        <span>${escapeHtml(state.importsDir)}</span>
      </div>
      ${
        syncing
          ? `<div class="sidebar-sync-pill ${state.syncStatus.stage === 'login_required' ? 'is-warn' : ''}" style="max-width:440px;">
              <span class="status-dot ${state.syncStatus.stage === 'login_required' ? 'dot-amber' : 'dot-cyan'}"></span>
              <span>${escapeHtml(state.syncStatus.message || '正在从 DMP 导出...')}</span>
            </div>`
          : ''
      }
      <div class="imports-empty-actions">
        <button type="button" class="btn btn-primary" data-action="sync-dmp" ${syncing ? 'disabled' : ''}>
          <span class="${syncing ? 'is-spinning' : ''}">${icon('refreshCw', 14)}</span>
          ${syncing ? '正在从 DMP 导出...' : '一键从 DMP 导出最新数据'}
        </button>
        <button type="button" class="btn btn-ghost" data-action="refresh-latest">
          重新扫描目录
        </button>
        <button type="button" class="btn btn-ghost" data-action="switch-tab" data-tab="system">
          ${icon('settings', 14)} 维护人员花名册
        </button>
      </div>
    </div>
  `;
}

function getActivePageMeta(analysis) {
  if (state.activeTab === 'idle') {
    return { title: '人员空闲雷达', desc: `${state.refDate} · ${analysis.idlePeople.length} 人可调配` };
  }
  if (state.activeTab === 'gantt') {
    return { title: '人员日期甘特图', desc: `${analysis.scheduledTaskCount} 条有效时间排期` };
  }
  if (state.activeTab === 'lookup') {
    return { title: '指定人员直查', desc: `秒查当日空闲与未来 14 天排期` };
  }
  return { title: '系统管理 · 人员与职位', desc: `本地 JSON 实时同步 · 导入人员自动匹配` };
}

function render(preserveFocusId = null) {
  let selStart = null;
  let selEnd = null;
  if (preserveFocusId) {
    const activeEl = document.getElementById(preserveFocusId);
    if (activeEl && activeEl === document.activeElement) {
      selStart = activeEl.selectionStart;
      selEnd = activeEl.selectionEnd;
    } else {
      preserveFocusId = null;
    }
  }

  const prevScrollEl = document.getElementById('gantt-scroll-container');
  const prevScrollLeft = prevScrollEl ? prevScrollEl.scrollLeft : null;
  const prevScrollTop = prevScrollEl ? prevScrollEl.scrollTop : null;

  const analysis = computeAnalysis();
  syncTheme();

  const activeStaffCount = state.staffMembers.filter((m) => m.status !== 'resigned').length;
  const likelyActiveUnmatchedCount = (analysis.unmatchedOwners || []).filter(
    (u) => !u.looksLikeResigned
  ).length;
  const isSystemTab = state.activeTab === 'system';
  const today = getTodayStr();
  const isViewingLatest =
    state.activeImportFile &&
    state.importFiles.length > 0 &&
    state.activeImportFile.name === state.importFiles[0].name;

  const pageMeta = getActivePageMeta(analysis);
  const activeRulesCount = [
    state.ignorePublicRoutine,
    state.hideResigned,
    state.excludeNonIdleStat,
    state.countUndatedInProgressAsBusy,
  ].filter(Boolean).length;

  let bodyHtml = '';
  if (isSystemTab) {
    bodyHtml = renderSystemView(state, analysis);
  } else if (state.importLoading && state.tasks.length === 0) {
    bodyHtml = `
      <div class="glass-panel imports-empty-panel">
        <div class="imports-empty-icon">${icon('refreshCw', 24)}</div>
        <h2 class="imports-empty-title">正在自动解析最新 Excel ...</h2>
        <p class="imports-empty-desc">正在从 <code class="mono">data/imports/</code> 加载排期数据</p>
      </div>
    `;
  } else if (state.importEmpty) {
    bodyHtml = renderEmptyImportsPanel();
  } else if (state.activeTab === 'idle') {
    bodyHtml = renderIdleView(state, analysis);
  } else if (state.activeTab === 'gantt') {
    bodyHtml = renderGanttView(state, analysis);
  } else {
    bodyHtml = renderLookupView(state, analysis);
  }

  appEl.innerHTML = `
    <div class="app-shell">
      <!-- Fixed Left Navigation Sidebar -->
      <aside class="app-sidebar" aria-label="主导航栏">
        <div class="sidebar-top">
          <div class="sidebar-brand">
            <div class="brand-mark sm">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M3 6h18M3 12h12M3 18h8" />
                <circle cx="19" cy="15" r="3" fill="rgba(165,243,252,0.35)" />
              </svg>
            </div>
            <div style="min-width:0;">
              <div class="sidebar-brand-title">DMP 智排</div>
              <div class="sidebar-brand-sub">人力调度驾驶舱</div>
            </div>
          </div>

          <nav class="sidebar-nav" aria-label="核心模块切换">
            <div class="sidebar-section-lbl">工作台</div>
            ${[
              {
                id: 'idle',
                title: '人员空闲雷达',
                ic: 'userCheck',
                pill: `${analysis.idlePeople.length}`,
                pillCls: 'pill-emerald',
                pillTitle: '当前空闲人数',
              },
              {
                id: 'gantt',
                title: '人员日期甘特图',
                ic: 'gantt',
                pill: `${analysis.scheduledTaskCount}`,
                pillCls: 'pill-muted',
                pillTitle: '有效时间排期数',
              },
              {
                id: 'lookup',
                title: '指定人员直查',
                ic: 'userSearch',
                pill: `${analysis.people.length}`,
                pillCls: 'pill-muted',
                pillTitle: '当前统计人数',
              },
            ]
              .map(
                (t) => `<button type="button" class="side-nav-item ${state.activeTab === t.id ? 'active' : ''}" data-action="switch-tab" data-tab="${t.id}">
                  <span class="side-nav-ic">${icon(t.ic, 17)}</span>
                  <span class="side-nav-label truncate">${t.title}</span>
                  <span class="side-nav-pill ${t.pillCls} tabular" title="${t.pillTitle}">${t.pill}</span>
                </button>`
              )
              .join('')}

            <div class="sidebar-section-lbl" style="margin-top:14px;">配置</div>
            <button type="button" class="side-nav-item ${state.activeTab === 'system' ? 'active' : ''}" data-action="switch-tab" data-tab="system">
              <span class="side-nav-ic">${icon('settings', 17)}</span>
              <span class="side-nav-label truncate">系统管理</span>
              ${
                likelyActiveUnmatchedCount > 0
                  ? `<span class="side-nav-pill pill-amber tabular" title="有 ${likelyActiveUnmatchedCount} 位导入人员未在花名册中">${likelyActiveUnmatchedCount} 未匹配</span>`
                  : `<span class="side-nav-pill pill-muted tabular">${activeStaffCount}</span>`
              }
            </button>
          </nav>
        </div>

        <!-- Sidebar Bottom: Auto-Data Status & Quick Actions -->
        <div class="sidebar-footer">
          <div class="sidebar-data-card ${state.syncStatus.running ? 'is-syncing' : ''}">
            <div class="sidebar-data-head">
              <span class="live-dot-wrap" title="自动监控 ${escapeHtml(state.importsDir)}">
                <span class="status-dot ${state.syncStatus.running ? 'dot-cyan' : state.sseConnected ? 'dot-emerald' : 'dot-amber'}"></span>
                <span>${state.syncStatus.running ? '正在同步 DMP' : 'data/imports/'}</span>
              </span>
              <button
                type="button"
                class="sidebar-mini-btn ${state.syncStatus.running ? 'syncing' : ''}"
                data-action="sync-dmp"
                ${state.syncStatus.running ? 'disabled' : ''}
                title="${state.syncStatus.running ? '正在从 DMP 导出最新任务表...' : '点击从 DMP 自动导出最新全量任务表并清理旧文件'}"
              >
                <span class="${state.syncStatus.running ? 'is-spinning' : ''}">${icon('refreshCw', 13)}</span>
              </button>
            </div>

            ${
              state.syncStatus.running
                ? `<div class="sidebar-sync-pill ${state.syncStatus.stage === 'login_required' ? 'is-warn' : ''}" title="${escapeHtml(state.syncStatus.message)}">
                    <span class="status-dot ${state.syncStatus.stage === 'login_required' ? 'dot-amber' : 'dot-cyan'}"></span>
                    <span class="sidebar-sync-msg">${escapeHtml(state.syncStatus.message || '正在导出...')}</span>
                  </div>`
                : state.syncStatus.loginRequired
                  ? `<div class="sidebar-sync-pill is-warn">
                      <span class="status-dot dot-amber"></span>
                      <span class="sidebar-sync-msg">${state.syncStatus.webLoginEnabled ? 'DMP 登录已过期，请维护人扫码' : 'DMP 登录已过期，点击刷新后扫码'}</span>
                    </div>`
                  : state.syncStatus.stage === 'error' && state.syncStatus.lastError
                    ? `<div class="sidebar-sync-pill is-error" title="${escapeHtml(state.syncStatus.lastError)}">
                        <span class="status-dot dot-rose"></span>
                        <span class="sidebar-sync-msg">${escapeHtml(state.syncStatus.lastError)}</span>
                      </div>`
                    : ''
            }

            <button type="button" class="btn btn-ghost dmp-login-entry" data-action="dmp-web-login">DMP 登录</button>

            <div class="sidebar-file-name truncate" title="${escapeHtml(state.activeImportFile?.name || '暂无文件')}">
              ${icon('fileSpreadsheet', 13)}
              <span class="truncate">${escapeHtml(state.activeImportFile?.name || '点击右上角按钮导出')}</span>
            </div>
            <div class="sidebar-file-meta">
              <span>${escapeHtml(state.dataSourceLabel)}</span>
              ${
                state.activeImportFile && !isViewingLatest
                  ? `<span class="badge badge-amber" style="font-size:10px;padding:0 6px;">历史</span>`
                  : ''
              }
            </div>

            ${
              state.importFiles.length > 1
                ? `<select id="sel-import-file" class="select-input sidebar-file-select" aria-label="切换历史快照">
                    ${state.importFiles
                      .map((f, idx) => {
                        const sel = state.activeImportFile?.name === f.name ? 'selected' : '';
                        const tag = idx === 0 ? '[最新] ' : '';
                        return `<option value="${escapeHtml(f.name)}" ${sel}>${tag}${escapeHtml(f.name)}</option>`;
                      })
                      .join('')}
                  </select>`
                : ''
            }
          </div>

          <div class="sidebar-actions">
            <button type="button" class="btn btn-emerald btn-sm" style="width:100%;" data-action="copy-report" ${state.importEmpty ? 'disabled' : ''}>
              ${state.copiedReport ? `${icon('check', 14)} 已复制日报` : `${icon('copy', 14)} 复制排期日报`}
            </button>
            <button type="button" class="btn btn-ghost btn-sm" style="width:100%;" data-action="toggle-theme" aria-label="切换明暗主题">
              ${state.darkMode ? `${icon('sun', 14)} 切换浅色主题` : `${icon('moon', 14)} 切换暗夜主题`}
            </button>
          </div>
        </div>
      </aside>

      <!-- Right Main Workspace -->
      <div class="workspace-main">
        <!-- Single Compact Top Utility Bar -->
        <header class="workspace-topbar">
          <div class="topbar-left">
            <h1 class="topbar-title">${escapeHtml(pageMeta.title)}</h1>
            <span class="topbar-divider"></span>
            ${
              isSystemTab
                ? `<span class="topbar-meta">${escapeHtml(pageMeta.desc)}</span>`
                : `<div class="topbar-date-group">
                    <div class="dp-anchor">
                      ${renderDatePickerTrigger({
                        pickerId: 'global-ref',
                        value: state.refDate,
                        isOpen: state.dpOpenId === 'global-ref',
                        ariaLabel: '选择基准日期',
                      })}
                      ${
                        state.dpOpenId === 'global-ref'
                          ? renderDatePickerPopover({
                              pickerId: 'global-ref',
                              value: state.refDate,
                              viewYear: state.dpViewYear,
                              viewMonth: state.dpViewMonth,
                              mode: state.dpMode,
                              align: 'left',
                              showQuickJumps: true,
                              animate: state.dpAnimateOpen,
                            })
                          : ''
                      }
                    </div>
                    <div class="date-stepper">
                      <button type="button" class="stepper-btn" data-action="shift-date" data-delta="-1" title="前一天">‹</button>
                      <button type="button" class="stepper-btn ${state.refDate === today ? 'active' : ''}" data-action="set-date-today">今天</button>
                      <button type="button" class="stepper-btn" data-action="shift-date" data-delta="1" title="后一天">›</button>
                    </div>
                  </div>`
            }
          </div>

          <div class="topbar-right">
            ${
              isSystemTab
                ? `<div class="segmented">
                    <button type="button" class="seg-btn ${state.sysSubTab === 'members' ? 'active' : ''}" data-action="sys-switch-subtab" data-subtab="members">
                      员工花名册 (${state.staffMembers.length})
                    </button>
                    <button type="button" class="seg-btn ${state.sysSubTab === 'roles' ? 'active' : ''}" data-action="sys-switch-subtab" data-subtab="roles">
                      职位管理 (${state.staffRoles.length})
                    </button>
                  </div>
                  <button type="button" class="btn btn-ghost btn-sm" data-action="sys-reload-staff">
                    ${icon('refreshCw', 13)} 刷新数据
                  </button>`
                : `<select id="sel-role" class="select-input compact" aria-label="按职位筛选">
                    <option value="ALL">全部职位</option>
                    ${analysis.allRoles
                      .map(
                        (role) =>
                          `<option value="${escapeHtml(role)}" ${state.roleFilter === role ? 'selected' : ''}>${escapeHtml(role)}</option>`
                      )
                      .join('')}
                    <option value="__UNSET__" ${state.roleFilter === '__UNSET__' ? 'selected' : ''}>未设置职位</option>
                  </select>

                  <select id="sel-product" class="select-input compact" aria-label="按产品筛选">
                    <option value="ALL">全部产品</option>
                    ${analysis.allProducts
                      .map(
                        (prod) =>
                          `<option value="${escapeHtml(prod)}" ${state.productFilter === prod ? 'selected' : ''}>${escapeHtml(prod)}</option>`
                      )
                      .join('')}
                  </select>

                  <select id="sel-project" class="select-input compact" aria-label="按所属项目筛选">
                    <option value="ALL">全部项目</option>
                    ${analysis.allProjects
                      .map(
                        (proj) =>
                          `<option value="${escapeHtml(proj)}" ${state.projectFilter === proj ? 'selected' : ''}>${escapeHtml(proj)}</option>`
                      )
                      .join('')}
                  </select>

                  <div class="rules-popover-anchor">
                    <button type="button" class="btn btn-ghost btn-sm ${state.rulesPopoverOpen ? 'active-ring' : ''}" data-action="toggle-rules-popover">
                      ${icon('sliders', 14)} 统计规则
                      <span class="rules-count-dot tabular">${activeRulesCount}</span>
                    </button>
                    ${
                      state.rulesPopoverOpen
                        ? `<div class="rules-popover" data-rules-popover="true">
                            <div class="rules-popover-head">
                              <span>智能排期判定规则</span>
                              <button type="button" class="link-btn" data-action="close-rules-popover">完成</button>
                            </div>
                            <label class="rules-pop-item">
                              <input id="chk-ignore-public" type="checkbox" ${state.ignorePublicRoutine ? 'checked' : ''} />
                              <div>
                                <div class="rules-pop-title">忽略常驻 / 公共任务 <span class="mono" style="opacity:0.7;">(${analysis.publicRoutineCount})</span></div>
                                <div class="rules-pop-desc">过滤全年跨度(≥90天)、晨会、年度技术预研与轮值池</div>
                              </div>
                            </label>
                            <label class="rules-pop-item">
                              <input id="chk-hide-resigned" type="checkbox" ${state.hideResigned ? 'checked' : ''} />
                              <div>
                                <div class="rules-pop-title">隐藏已离职 / 未匹配人员 <span class="mono" style="opacity:0.7;">(${analysis.resignedOrUnmatchedCount})</span></div>
                                <div class="rules-pop-desc">未在花名册匹配到或标记为离职的负责人</div>
                              </div>
                            </label>
                            <label class="rules-pop-item">
                              <input id="chk-exclude-non-idle" type="checkbox" ${state.excludeNonIdleStat ? 'checked' : ''} />
                              <div>
                                <div class="rules-pop-title">仅统计参与排期职位 <span class="mono" style="opacity:0.7;">(已排除 ${analysis.excludedByStatConfigCount} 人)</span></div>
                                <div class="rules-pop-desc">按系统管理配置排除经理/产品经理等非排期职位</div>
                              </div>
                            </label>
                            <label class="rules-pop-item">
                              <input id="chk-undated-busy" type="checkbox" ${state.countUndatedInProgressAsBusy ? 'checked' : ''} />
                              <div>
                                <div class="rules-pop-title">未填时间的「进行中」计为忙碌</div>
                                <div class="rules-pop-desc">防止漏填起止日期的进行中任务被误判为空闲</div>
                              </div>
                            </label>
                          </div>`
                        : ''
                    }
                  </div>`
            }
          </div>
        </header>

        <!-- Main Scrollable Content -->
        <main class="workspace-body">
          ${
            state.parseError
              ? `<div class="glass-panel" style="padding:12px 16px;border-color:rgba(244,63,94,0.45);background:rgba(244,63,94,0.12);display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:13px;">
                  <span>${escapeHtml(state.parseError)}</span>
                  <button type="button" class="link-btn" data-action="dismiss-error">关闭</button>
                </div>`
              : ''
          }
          ${bodyHtml}
        </main>
      </div>
    </div>
  `;

  if (preserveFocusId) {
    const newEl = document.getElementById(preserveFocusId);
    if (newEl) {
      newEl.focus();
      if (selStart !== null && typeof newEl.setSelectionRange === 'function') {
        newEl.setSelectionRange(selStart, selEnd);
      }
    }
  }

  if (prevScrollLeft !== null && state.activeTab === 'gantt') {
    const newScrollEl = document.getElementById('gantt-scroll-container');
    if (newScrollEl) {
      newScrollEl.scrollLeft = prevScrollLeft;
      newScrollEl.scrollTop = prevScrollTop;
    }
  }

  state.dpAnimateOpen = false;
}

function patchOpenDatePickerInPlace() {
  if (!state.dpOpenId) return false;
  const popEl = appEl.querySelector('[data-dp-popover="true"]');
  if (!popEl) return false;
  popEl.classList.remove('animate-in');
  const currentVal =
    state.dpOpenId === 'gantt-start'
      ? state.ganttCustomStart
      : state.dpOpenId === 'gantt-end'
        ? state.ganttCustomEnd
        : state.refDate;
  popEl.innerHTML = renderDatePickerPopoverInner({
    pickerId: state.dpOpenId,
    value: currentVal,
    viewYear: state.dpViewYear,
    viewMonth: state.dpViewMonth,
    mode: state.dpMode,
    showQuickJumps: state.dpOpenId === 'global-ref',
  });
  return true;
}

function scrollGanttToRefDate() {
  const scrollEl = document.getElementById('gantt-scroll-container');
  if (!scrollEl) return;
  const { rangeStart } = computeGanttWindow(state);
  const idx = diffDays(rangeStart, state.refDate);
  const dayWidth = state.ganttDensity === 'compact' ? 36 : state.ganttDensity === 'wide' ? 76 : 54;
  if (idx >= 0) {
    const targetX = Math.max(0, idx * dayWidth - scrollEl.clientWidth / 3);
    scrollEl.scrollTo({ left: targetX, behavior: 'smooth' });
  }
}

function openTaskModal(taskId) {
  const task = state.taskMap.get(taskId);
  if (!task) return;
  state.sysDialog = null;
  hideTooltip();
  modalEl.innerHTML = renderTaskModalContent(task);
  modalEl.classList.remove('hidden');
}

function openSystemDialog(dialog) {
  state.sysDialog = dialog;
  hideTooltip();
  modalEl.innerHTML = renderSystemDialog(dialog);
  modalEl.classList.remove('hidden');
  const inp = document.getElementById('sys-dialog-input');
  if (inp) {
    inp.focus();
    inp.select();
  }
}

function closeModal() {
  state.sysDialog = null;
  modalEl.classList.add('hidden');
  modalEl.innerHTML = '';
}

function showTooltipForTask(task, clientX, clientY) {
  tooltipEl.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
      <span class="mono" style="font-size:11px;font-weight:700;color:#818cf8;">${escapeHtml(task.taskCode || '任务')}</span>
      <span class="badge badge-indigo" style="font-size:10px;">${escapeHtml(task.status)}</span>
    </div>
    <div style="font-size:12.5px;font-weight:700;line-height:1.45;">${escapeHtml(task.name)}</div>
    <div style="margin-top:10px;padding-top:9px;border-top:1px solid var(--divider);display:flex;flex-direction:column;gap:5px;font-size:11.5px;color:var(--text-secondary);">
      <div style="display:flex;justify-content:space-between;gap:10px;">
        <span style="color:var(--text-muted);">负责人</span>
        <strong style="color:var(--text-primary);">${escapeHtml(task.owner)}</strong>
      </div>
      <div style="display:flex;justify-content:space-between;gap:10px;">
        <span style="color:var(--text-muted);">排期时间</span>
        <strong class="mono" style="color:#22d3ee;">${escapeHtml(task.startDate)} → ${escapeHtml(task.endDate)} (${task.durationDays}天)</strong>
      </div>
      ${
        task.project
          ? `<div style="display:flex;justify-content:space-between;gap:10px;">
              <span style="color:var(--text-muted);flex-shrink:0;">所属项目</span>
              <span class="truncate">${escapeHtml(task.project)}</span>
            </div>`
          : ''
      }
      ${
        task.plannedDays !== null
          ? `<div style="display:flex;justify-content:space-between;gap:10px;">
              <span style="color:var(--text-muted);">计划人天</span>
              <span class="mono">${task.plannedDays} 天</span>
            </div>`
          : ''
      }
    </div>
    <div style="margin-top:8px;font-size:10.5px;color:#818cf8;">点击任务条查看完整详情</div>
  `;
  tooltipEl.classList.remove('hidden');
  positionTooltip(clientX, clientY);
}

function positionTooltip(x, y) {
  const left = Math.min(window.innerWidth - 336, x + 16);
  const top = Math.min(window.innerHeight - 210, y + 16);
  tooltipEl.style.left = `${Math.max(12, left)}px`;
  tooltipEl.style.top = `${Math.max(12, top)}px`;
}

function hideTooltip() {
  tooltipEl.classList.add('hidden');
}

/* =========================================================
   Event Delegation: Click
   ========================================================= */
appEl.addEventListener('click', async (e) => {
  // Close rules popover or date picker if clicking outside
  let closedFloating = false;
  if (
    state.rulesPopoverOpen &&
    !e.target.closest('[data-rules-popover="true"]') &&
    !e.target.closest('[data-action="toggle-rules-popover"]')
  ) {
    state.rulesPopoverOpen = false;
    closedFloating = true;
  }
  if (
    state.dpOpenId &&
    !e.target.closest('[data-dp-popover="true"]') &&
    !e.target.closest('[data-action="dp-toggle"]')
  ) {
    state.dpOpenId = null;
    state.dpMode = 'days';
    closedFloating = true;
  }
  if (closedFloating) {
    render();
  }

  const btn = e.target.closest('[data-action]');
  if (!btn) return;

  const action = btn.dataset.action;

  // ---- Custom DatePicker Actions ----
  if (action === 'dp-toggle') {
    const pickerId = btn.dataset.picker;
    if (state.dpOpenId === pickerId) {
      state.dpOpenId = null;
      state.dpMode = 'days';
      state.dpAnimateOpen = false;
    } else {
      const currentVal =
        pickerId === 'gantt-start'
          ? state.ganttCustomStart
          : pickerId === 'gantt-end'
            ? state.ganttCustomEnd
            : state.refDate;
      const d = parseDateStr(currentVal) || new Date();
      state.dpOpenId = pickerId;
      state.dpViewYear = d.getFullYear();
      state.dpViewMonth = d.getMonth() + 1;
      state.dpMode = 'days';
      state.dpAnimateOpen = true;
      state.rulesPopoverOpen = false;
    }
    render();
    return;
  }

  if (action === 'dp-nav') {
    const dYear = Number(btn.dataset.deltaYear || 0);
    const dMonth = Number(btn.dataset.deltaMonth || 0);
    const nextDate = new Date(state.dpViewYear + dYear, state.dpViewMonth - 1 + dMonth, 1);
    state.dpViewYear = nextDate.getFullYear();
    state.dpViewMonth = nextDate.getMonth() + 1;
    if (!patchOpenDatePickerInPlace()) render();
    return;
  }

  if (action === 'dp-toggle-mode') {
    state.dpMode = state.dpMode === 'months' ? 'days' : 'months';
    if (!patchOpenDatePickerInPlace()) render();
    return;
  }

  if (action === 'dp-pick-month') {
    state.dpViewMonth = Number(btn.dataset.month || state.dpViewMonth);
    state.dpMode = 'days';
    if (!patchOpenDatePickerInPlace()) render();
    return;
  }

  if (action === 'dp-select') {
    const pickerId = btn.dataset.picker;
    const picked = btn.dataset.date;
    if (picked) {
      if (pickerId === 'gantt-start') {
        state.ganttCustomStart = picked;
      } else if (pickerId === 'gantt-end') {
        state.ganttCustomEnd = picked;
      } else {
        state.refDate = picked;
        state.selectedForecastDay = null;
      }
    }
    state.dpOpenId = null;
    state.dpMode = 'days';
    render();
    return;
  }

  if (action === 'toggle-rules-popover') {
    state.rulesPopoverOpen = !state.rulesPopoverOpen;
    if (state.rulesPopoverOpen) state.dpOpenId = null;
    render();
    return;
  }

  if (action === 'close-rules-popover') {
    state.rulesPopoverOpen = false;
    render();
    return;
  }

  if (action === 'sync-dmp') {
    await triggerDmpExport(false);
    return;
  }

  if (action === 'dmp-web-login') {
    await openDmpWebLogin();
    return;
  }

  if (action === 'refresh-latest') {
    await loadLatestFromImports({ notify: true, isAutoRefresh: false });
    return;
  }

  if (action === 'dismiss-error') {
    state.parseError = null;
    render();
    return;
  }

  if (action === 'toggle-theme') {
    state.darkMode = !state.darkMode;
    render();
    return;
  }

  if (action === 'copy-report') {
    if (state.importEmpty) return;
    const text = generateDailyReportText(currentAnalysis, state.refDate, buildFilterScopeDesc());
    try {
      await navigator.clipboard.writeText(text);
      state.copiedReport = true;
      render();
      showToast('已复制人员排期日报文案，可直接粘贴到钉钉 / 云之家 / 企微');
      setTimeout(() => {
        state.copiedReport = false;
        render();
      }, 2200);
    } catch {
      showToast('浏览器未授权剪贴板访问，请检查站点权限', 'amber');
    }
    return;
  }

  if (action === 'switch-tab') {
    state.activeTab = btn.dataset.tab;
    state.rulesPopoverOpen = false;
    state.dpOpenId = null;
    hideTooltip();
    render();
    return;
  }

  if (action === 'sys-switch-subtab') {
    state.sysSubTab = btn.dataset.subtab === 'roles' ? 'roles' : 'members';
    render();
    return;
  }

  if (action === 'shift-date') {
    const delta = Number(btn.dataset.delta || 0);
    state.refDate = addDays(state.refDate, delta);
    state.selectedForecastDay = null;
    render();
    return;
  }

  if (action === 'set-date-today') {
    state.refDate = getTodayStr();
    state.selectedForecastDay = null;
    render();
    return;
  }

  if (action === 'set-idle-filter') {
    state.idleFilterMode = btn.dataset.filter;
    render();
    return;
  }

  if (action === 'inspect-person') {
    const name = btn.dataset.person;
    state.selectedPersonName = name;
    state.lookupQuery = name;
    state.lookupDropdownOpen = false;
    state.selectedForecastDay = null;
    state.activeTab = 'lookup';
    hideTooltip();
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }

  if (action === 'jump-gantt') {
    const name = btn.dataset.person;
    state.ganttHighlightPerson = name;
    state.ganttSearch = name;
    state.ganttOnlyWithTasks = false;
    state.activeTab = 'gantt';
    hideTooltip();
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }

  if (action === 'open-task') {
    openTaskModal(btn.dataset.taskId);
    return;
  }

  if (action === 'set-gantt-preset') {
    state.ganttPreset = btn.dataset.preset;
    render();
    return;
  }

  if (action === 'set-gantt-density') {
    state.ganttDensity = btn.dataset.density;
    render();
    return;
  }

  if (action === 'scroll-gantt-ref') {
    scrollGanttToRefDate();
    return;
  }

  if (action === 'toggle-gantt-status') {
    const key = btn.dataset.status;
    state.ganttStatuses[key] = !state.ganttStatuses[key];
    render();
    return;
  }

  if (action === 'toggle-gantt-only') {
    state.ganttOnlyWithTasks = !state.ganttOnlyWithTasks;
    render();
    return;
  }

  if (action === 'choose-person') {
    const name = btn.dataset.person;
    state.selectedPersonName = name;
    state.lookupQuery = name;
    state.lookupDropdownOpen = false;
    state.selectedForecastDay = null;
    render();
    return;
  }

  if (action === 'select-forecast-day') {
    const d = btn.dataset.date;
    state.selectedForecastDay = state.selectedForecastDay === d ? null : d;
    render();
    return;
  }

  if (action === 'toggle-public-accordion') {
    state.showPublicTasks = !state.showPublicTasks;
    render();
    return;
  }

  // ---- System Management Actions ----
  if (action === 'sys-reload-staff') {
    await loadStaffDirectory(true);
    return;
  }

  if (action === 'sys-set-status-filter') {
    state.sysStatusFilter = btn.dataset.status;
    state.sysSubTab = 'members';
    render();
    return;
  }

  if (action === 'sys-set-role-filter') {
    state.sysRoleFilter = btn.dataset.role;
    render();
    return;
  }

  if (action === 'sys-toggle-role-idle') {
    const roleName = btn.dataset.role;
    const nextInclude = btn.dataset.nextInclude === 'true';
    try {
      const data = await apiUpdateRole({ oldName: roleName, includeInIdle: nextInclude });
      state.staffRoles = data.roles;
      state.staffMembers = data.members;
      state.sysRoleError = '';
      render();
      showToast(`已将「${roleName}」设为${nextInclude ? '参与空闲统计' : '排除空闲统计'}`);
    } catch (err) {
      state.sysRoleError = err.message;
      render();
    }
    return;
  }

  if (action === 'sys-open-rename-role') {
    const roleName = btn.dataset.role;
    openSystemDialog({ type: 'rename-role', oldName: roleName, value: roleName, error: '' });
    return;
  }

  if (action === 'sys-open-delete-role') {
    const roleName = btn.dataset.role;
    const usedCount = state.staffMembers.filter((m) => m.role === roleName).length;
    openSystemDialog({ type: 'delete-role', roleName, usedCount });
    return;
  }

  if (action === 'sys-open-edit-member') {
    const memberId = btn.dataset.memberId;
    const m = state.staffMembers.find((item) => item.id === memberId);
    if (!m) return;
    openSystemDialog({ type: 'edit-member', memberId, oldName: m.name, value: m.name, error: '' });
    return;
  }

  if (action === 'sys-open-delete-member') {
    const memberId = btn.dataset.memberId;
    const m = state.staffMembers.find((item) => item.id === memberId);
    if (!m) return;
    openSystemDialog({ type: 'delete-member', memberId, memberName: m.name });
    return;
  }

  if (action === 'sys-toggle-member-status') {
    const memberId = btn.dataset.memberId;
    const nextStatus = btn.dataset.nextStatus;
    try {
      const data = await apiUpdateMember(memberId, { status: nextStatus });
      state.staffMembers = data.members;
      render();
      showToast(
        nextStatus === 'resigned'
          ? `已将「${data.member.name}」设为离职`
          : `已将「${data.member.name}」恢复为在职`,
        nextStatus === 'resigned' ? 'amber' : 'emerald'
      );
    } catch (err) {
      showToast(`操作失败：${err.message}`, 'rose');
    }
    return;
  }

  if (action === 'sys-quick-add-unmatched') {
    const name = btn.dataset.name;
    const status = btn.dataset.status || 'active';
    const role = state.sysUnmatchedRoles[name] || '';
    try {
      const data = await apiCreateMember({ name, role, status });
      state.staffMembers = data.members;
      delete state.sysUnmatchedRoles[name];
      render();
      showToast(
        status === 'resigned'
          ? `已将「${name}」归档为离职员工`
          : `已将「${name}」补录为在职员工`
      );
    } catch (err) {
      showToast(`操作失败：${err.message}`, 'rose');
    }
    return;
  }

  if (action === 'sys-batch-add-likely') {
    const likely = (currentAnalysis?.unmatchedOwners || []).filter((u) => !u.looksLikeResigned);
    if (!likely.length) return;
    try {
      const items = likely.map((u) => ({
        name: u.name,
        role: state.sysUnmatchedRoles[u.name] || '',
        status: 'active',
      }));
      const data = await apiBatchCreateMembers(items);
      state.staffMembers = data.members;
      for (const u of likely) delete state.sysUnmatchedRoles[u.name];
      render();
      showToast(`已批量补录 ${data.added.length} 位在职员工`);
    } catch (err) {
      showToast(`批量补录失败：${err.message}`, 'rose');
    }
    return;
  }
});

/* =========================================================
   Event Delegation: Form Submit (System Management)
   ========================================================= */
appEl.addEventListener('submit', async (e) => {
  if (e.target.id === 'sys-add-member-form') {
    e.preventDefault();
    const name = (state.sysNewMemberName || '').trim();
    if (!name) {
      state.sysMemberError = '请输入员工姓名';
      render('sys-new-member-name');
      return;
    }
    try {
      const data = await apiCreateMember({
        name,
        role: state.sysNewMemberRole,
        status: state.sysNewMemberStatus,
        includeInIdle: state.sysNewMemberIdle,
      });
      state.staffMembers = data.members;
      state.sysNewMemberName = '';
      state.sysNewMemberStatus = 'active';
      state.sysNewMemberIdle = 'follow';
      state.sysMemberError = '';
      render('sys-new-member-name');
      showToast(`已新增员工「${data.member.name}」`);
    } catch (err) {
      state.sysMemberError = err.message;
      render('sys-new-member-name');
    }
    return;
  }

  if (e.target.id === 'sys-add-role-form') {
    e.preventDefault();
    const name = (state.sysNewRoleName || '').trim();
    if (!name) {
      state.sysRoleError = '请输入要新增的职位名称';
      render('sys-new-role-input');
      return;
    }
    try {
      const data = await apiCreateRole({ name, includeInIdle: true });
      state.staffRoles = data.roles;
      state.sysNewRoleName = '';
      state.sysRoleError = '';
      render('sys-new-role-input');
      showToast(`已新增职位「${name}」`);
    } catch (err) {
      state.sysRoleError = err.message;
      render('sys-new-role-input');
    }
  }
});

/* =========================================================
   Event Delegation: Change
   ========================================================= */
appEl.addEventListener('change', async (e) => {
  const el = e.target;
  if (el.id === 'sel-import-file') {
    const picked = state.importFiles.find((f) => f.name === el.value);
    if (picked) {
      state.followLatest = state.importFiles[0]?.name === picked.name;
      await loadImportFile(picked, { resetToToday: false, notify: true });
    }
  } else if (el.id === 'global-ref-date' || el.id === 'lookup-date-input') {
    if (el.value) {
      state.refDate = el.value;
      state.selectedForecastDay = null;
      render();
    }
  } else if (el.id === 'chk-ignore-public') {
    state.ignorePublicRoutine = el.checked;
    render();
  } else if (el.id === 'chk-hide-resigned') {
    state.hideResigned = el.checked;
    render();
  } else if (el.id === 'chk-exclude-non-idle') {
    state.excludeNonIdleStat = el.checked;
    render();
  } else if (el.id === 'chk-undated-busy') {
    state.countUndatedInProgressAsBusy = el.checked;
    render();
  } else if (el.id === 'sel-role') {
    state.roleFilter = el.value;
    render();
  } else if (el.id === 'sel-product') {
    state.productFilter = el.value;
    state.projectFilter = 'ALL';
    render();
  } else if (el.id === 'sel-project') {
    state.projectFilter = el.value;
    render();
  } else if (el.id === 'gantt-custom-start' && el.value) {
    state.ganttCustomStart = el.value;
    render();
  } else if (el.id === 'gantt-custom-end' && el.value) {
    state.ganttCustomEnd = el.value;
    render();
  } else if (el.id === 'sys-new-member-role') {
    state.sysNewMemberRole = el.value;
  } else if (el.id === 'sys-new-member-status') {
    state.sysNewMemberStatus = el.value;
  } else if (el.id === 'sys-new-member-idle') {
    state.sysNewMemberIdle = el.value;
  } else if (el.dataset.unmatchedRoleSelect === 'true') {
    state.sysUnmatchedRoles[el.dataset.name] = el.value;
  } else if (el.dataset.inlineRole === 'true') {
    const memberId = el.dataset.memberId;
    try {
      const data = await apiUpdateMember(memberId, { role: el.value });
      state.staffMembers = data.members;
      render();
      showToast(`已更新「${data.member.name}」的职位为：${el.value || '未设置'}`);
    } catch (err) {
      showToast(`更新职位失败：${err.message}`, 'rose');
      await loadStaffDirectory(false);
    }
  } else if (el.dataset.inlineIdle === 'true') {
    const memberId = el.dataset.memberId;
    try {
      const data = await apiUpdateMember(memberId, { includeInIdle: el.value });
      state.staffMembers = data.members;
      render();
      const desc =
        el.value === 'true' ? '强制参与统计' : el.value === 'false' ? '强制排除统计' : '跟随职位配置';
      showToast(`已更新「${data.member.name}」空闲统计策略：${desc}`);
    } catch (err) {
      showToast(`更新失败：${err.message}`, 'rose');
      await loadStaffDirectory(false);
    }
  }
});

// IME-safe search & form inputs
appEl.addEventListener('compositionstart', () => {
  isComposing = true;
});

appEl.addEventListener('compositionend', (e) => {
  isComposing = false;
  handleTextInput(e.target);
});

appEl.addEventListener('input', (e) => {
  if (isComposing) return;
  handleTextInput(e.target);
});

function handleTextInput(el) {
  if (el.id === 'idle-keyword-input') {
    state.idleKeyword = el.value;
    render('idle-keyword-input');
  } else if (el.id === 'gantt-search-input') {
    state.ganttSearch = el.value;
    if (!el.value) state.ganttHighlightPerson = null;
    render('gantt-search-input');
  } else if (el.id === 'lookup-search-input') {
    state.lookupQuery = el.value;
    state.lookupDropdownOpen = true;
    const exact = currentAnalysis.people.find((p) => p.name === el.value.trim());
    if (exact) {
      state.selectedPersonName = exact.name;
    }
    render('lookup-search-input');
  } else if (el.id === 'sys-member-search') {
    state.sysSearch = el.value;
    render('sys-member-search');
  } else if (el.id === 'sys-new-member-name') {
    state.sysNewMemberName = el.value;
    if (state.sysMemberError) {
      state.sysMemberError = '';
      render('sys-new-member-name');
    }
  } else if (el.id === 'sys-new-role-input') {
    state.sysNewRoleName = el.value;
    if (state.sysRoleError) {
      state.sysRoleError = '';
      render('sys-new-role-input');
    }
  }
}

appEl.addEventListener('focusin', (e) => {
  if (e.target.id === 'lookup-search-input' && !state.lookupDropdownOpen) {
    state.lookupDropdownOpen = true;
    render('lookup-search-input');
  }
});

appEl.addEventListener('focusout', (e) => {
  if (e.target.id === 'lookup-search-input') {
    setTimeout(() => {
      if (state.lookupDropdownOpen && document.activeElement?.id !== 'lookup-search-input') {
        state.lookupDropdownOpen = false;
        render();
      }
    }, 180);
  }
});

appEl.addEventListener('keydown', (e) => {
  if (e.target.id === 'lookup-search-input' && e.key === 'Enter') {
    const q = state.lookupQuery.trim().toLowerCase();
    const hit = currentAnalysis.people.find(
      (p) => p.name.toLowerCase().includes(q) || (p.role || '').toLowerCase().includes(q)
    );
    if (hit) {
      state.selectedPersonName = hit.name;
      state.lookupQuery = hit.name;
      state.lookupDropdownOpen = false;
      state.selectedForecastDay = null;
      render();
    }
  }
});

// Gantt bar floating tooltip
appEl.addEventListener('mouseover', (e) => {
  const bar = e.target.closest('[data-gantt-bar="true"]');
  if (!bar) return;
  const task = state.taskMap.get(bar.dataset.taskId);
  if (task) showTooltipForTask(task, e.clientX, e.clientY);
});

appEl.addEventListener('mousemove', (e) => {
  if (tooltipEl.classList.contains('hidden')) return;
  const bar = e.target.closest('[data-gantt-bar="true"]');
  if (!bar) {
    hideTooltip();
    return;
  }
  positionTooltip(e.clientX, e.clientY);
});

appEl.addEventListener('mouseout', (e) => {
  const bar = e.target.closest('[data-gantt-bar="true"]');
  if (bar && !bar.contains(e.relatedTarget)) {
    hideTooltip();
  }
});

// Modal interactions
modalEl.addEventListener('click', async (e) => {
  if (e.target === modalEl || e.target.closest('[data-action="close-modal"]')) {
    closeModal();
    return;
  }

  const inspectBtn = e.target.closest('[data-action="inspect-person-from-modal"]');
  if (inspectBtn) {
    const name = inspectBtn.dataset.person;
    closeModal();
    state.selectedPersonName = name;
    state.lookupQuery = name;
    state.lookupDropdownOpen = false;
    state.activeTab = 'lookup';
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }

  const delRoleBtn = e.target.closest('[data-action="sys-confirm-delete-role"]');
  if (delRoleBtn) {
    const roleName = delRoleBtn.dataset.role;
    try {
      const data = await apiDeleteRole(roleName);
      state.staffRoles = data.roles;
      state.staffMembers = data.members;
      sanitizeRoleFilters();
      closeModal();
      render();
      showToast(`已删除职位「${roleName}」`, 'amber');
    } catch (err) {
      closeModal();
      showToast(`删除职位失败：${err.message}`, 'rose');
    }
    return;
  }

  const delMemberBtn = e.target.closest('[data-action="sys-confirm-delete-member"]');
  if (delMemberBtn) {
    const memberId = delMemberBtn.dataset.memberId;
    const targetName = state.sysDialog?.memberName || '';
    try {
      const data = await apiDeleteMember(memberId);
      state.staffMembers = data.members;
      closeModal();
      render();
      showToast(`已永久删除员工「${targetName}」`, 'amber');
    } catch (err) {
      closeModal();
      showToast(`删除员工失败：${err.message}`, 'rose');
    }
  }
});

modalEl.addEventListener('submit', async (e) => {
  if (e.target.id !== 'sys-dialog-form' || !state.sysDialog) return;
  e.preventDefault();
  const inp = document.getElementById('sys-dialog-input');
  const nextVal = (inp?.value || '').trim();

  if (state.sysDialog.type === 'rename-role') {
    const oldName = state.sysDialog.oldName;
    if (!nextVal) {
      openSystemDialog({ ...state.sysDialog, value: '', error: '请输入新职位名称' });
      return;
    }
    if (nextVal === oldName) {
      closeModal();
      return;
    }
    try {
      const data = await apiUpdateRole({ oldName, newName: nextVal });
      state.staffRoles = data.roles;
      state.staffMembers = data.members;
      if (state.roleFilter === oldName) state.roleFilter = nextVal;
      if (state.sysRoleFilter === oldName) state.sysRoleFilter = nextVal;
      closeModal();
      render();
      showToast(`已将职位「${oldName}」重命名为「${nextVal}」`);
    } catch (err) {
      openSystemDialog({ ...state.sysDialog, value: nextVal, error: err.message });
    }
    return;
  }

  if (state.sysDialog.type === 'edit-member') {
    const { memberId, oldName } = state.sysDialog;
    if (!nextVal) {
      openSystemDialog({ ...state.sysDialog, value: '', error: '员工姓名不能为空' });
      return;
    }
    if (nextVal === oldName) {
      closeModal();
      return;
    }
    try {
      const data = await apiUpdateMember(memberId, { name: nextVal });
      state.staffMembers = data.members;
      closeModal();
      render();
      showToast(`已将员工姓名修改为「${nextVal}」`);
    } catch (err) {
      openSystemDialog({ ...state.sysDialog, value: nextVal, error: err.message });
    }
  }
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!modalEl.classList.contains('hidden')) {
      closeModal();
    } else if (state.dpOpenId) {
      state.dpOpenId = null;
      state.dpMode = 'days';
      render();
    } else if (state.rulesPopoverOpen) {
      state.rulesPopoverOpen = false;
      render();
    }
  }
});

async function boot() {
  render();
  await Promise.all([
    loadStaffDirectory(false),
    loadLatestFromImports({ notify: false }),
  ]);
  connectImportEvents();
}

boot();
