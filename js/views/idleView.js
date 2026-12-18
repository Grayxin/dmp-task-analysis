import { icon } from '../icons.js';
import { formatShortDate } from '../dateUtils.js';
import {
  escapeHtml,
  renderAvatar,
  renderMiniTaskButton,
  renderResignedBadge,
  renderRoleBadge,
} from '../uiHelpers.js';

export function renderIdleView(state, analysis) {
  const { people, idlePeople, releasingSoonPeople, busyPeople } = analysis;
  const { idleFilterMode, idleKeyword, refDate } = state;

  const q = idleKeyword.trim().toLowerCase();
  const filterList = (list) => {
    if (!q) return list;
    return list.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.role || '').toLowerCase().includes(q) ||
        p.products.some((pr) => pr.toLowerCase().includes(q)) ||
        p.projects.some((pj) => pj.toLowerCase().includes(q))
    );
  };

  const filteredIdle = filterList(idlePeople);
  const filteredSoon = filterList(releasingSoonPeople);
  const filteredBusy = filterList(busyPeople);

  const idleRate = people.length > 0 ? Math.round((idlePeople.length / people.length) * 100) : 0;
  const undatedInProgressCount = people.reduce((sum, p) => sum + p.activeUndatedTasks.length, 0);

  return `
    <!-- Compact KPI Summary Strip -->
    <div class="kpi-grid compact">
      <button type="button" class="glass-card kpi-card compact ${idleFilterMode === 'idle' ? 'glow-emerald' : ''}" data-action="set-idle-filter" data-filter="${idleFilterMode === 'idle' ? 'all' : 'idle'}">
        <div class="kpi-compact-top">
          <span class="kpi-label" style="color:#10b981;"><span class="status-dot dot-emerald"></span>当前空闲</span>
          <span class="kpi-sub tabular">${idleRate}%</span>
        </div>
        <div class="kpi-value-row">
          <span class="kpi-value tabular val-emerald">${idlePeople.length}</span>
          <span class="kpi-sub tabular">/ ${people.length} 人可调配</span>
        </div>
      </button>

      <button type="button" class="glass-card kpi-card compact ${idleFilterMode === 'releasing_soon' ? 'glow-amber' : ''}" data-action="set-idle-filter" data-filter="${idleFilterMode === 'releasing_soon' ? 'all' : 'releasing_soon'}">
        <div class="kpi-compact-top">
          <span class="kpi-label" style="color:#f59e0b;"><span class="status-dot dot-amber"></span>今明释放</span>
          <span class="kpi-sub">即将空出</span>
        </div>
        <div class="kpi-value-row">
          <span class="kpi-value tabular val-amber">${releasingSoonPeople.length}</span>
          <span class="kpi-sub">人可提前衔接</span>
        </div>
      </button>

      <button type="button" class="glass-card kpi-card compact ${idleFilterMode === 'busy' ? 'glow-indigo' : ''}" data-action="set-idle-filter" data-filter="${idleFilterMode === 'busy' ? 'all' : 'busy'}">
        <div class="kpi-compact-top">
          <span class="kpi-label" style="color:#818cf8;"><span class="status-dot dot-indigo"></span>忙碌在岗</span>
          <span class="kpi-sub">${escapeHtml(formatShortDate(refDate))}</span>
        </div>
        <div class="kpi-value-row">
          <span class="kpi-value tabular val-indigo">${busyPeople.length}</span>
          <span class="kpi-sub">人排期占用中</span>
        </div>
      </button>

      <div class="glass-card kpi-card compact static">
        <div class="kpi-compact-top">
          <span class="kpi-label" style="color:var(--text-secondary);">${icon('gantt', 13)} 有效排期</span>
          ${
            undatedInProgressCount > 0
              ? `<span class="badge badge-amber" style="font-size:10px;padding:1px 6px;">${undatedInProgressCount}项缺时间</span>`
              : `<span class="badge badge-emerald" style="font-size:10px;padding:1px 6px;">排期完整</span>`
          }
        </div>
        <div class="kpi-value-row">
          <span class="kpi-value tabular val-fuchsia">${analysis.scheduledTaskCount}</span>
          <span class="kpi-sub">条甘特任务</span>
        </div>
      </div>
    </div>

    <!-- Single Slim Filter & Search Row -->
    <div class="view-toolbar">
      <div class="segmented">
        ${[
          { id: 'all', label: `全部 (${people.length})` },
          { id: 'idle', label: `空闲 (${idlePeople.length})` },
          { id: 'releasing_soon', label: `即将释放 (${releasingSoonPeople.length})` },
          { id: 'busy', label: `忙碌 (${busyPeople.length})` },
        ]
          .map(
            (t) =>
              `<button type="button" class="seg-btn ${idleFilterMode === t.id ? 'active' : ''}" data-action="set-idle-filter" data-filter="${t.id}">${t.label}</button>`
          )
          .join('')}
      </div>

      <div class="search-box compact">
        <span class="search-ic">${icon('search', 14)}</span>
        <input id="idle-keyword-input" type="text" class="text-input compact" value="${escapeHtml(idleKeyword)}" placeholder="搜姓名、职位、产品或项目..." />
      </div>
    </div>

    <!-- Section 1: Idle Pool -->
    ${
      idleFilterMode === 'all' || idleFilterMode === 'idle'
        ? `<section class="section-block compact">
            <div class="section-head-slim">
              <span class="status-dot dot-emerald"></span>
              <h2 class="section-title-slim">立即可调配 · 空闲人员</h2>
              <span class="badge badge-emerald tabular">${filteredIdle.length} 人</span>
              <span class="section-hint-slim">${escapeHtml(refDate)} 无活跃排期占用</span>
            </div>

            ${
              filteredIdle.length === 0
                ? `<div class="glass-panel empty-inline">当前筛选条件下暂无空闲人员</div>`
                : `<div class="people-grid compact">
                    ${filteredIdle.map((p) => renderIdleCard(p)).join('')}
                  </div>`
            }
          </section>`
        : ''
    }

    <!-- Section 2: Releasing Soon -->
    ${
      (idleFilterMode === 'all' || idleFilterMode === 'releasing_soon') &&
      filteredSoon.length > 0
        ? `<section class="section-block compact">
            <div class="section-head-slim">
              <span class="status-dot dot-amber"></span>
              <h2 class="section-title-slim">即将释放 · 今明两天到期</h2>
              <span class="badge badge-amber tabular">${filteredSoon.length} 人</span>
            </div>
            <div class="people-grid compact">
              ${filteredSoon.map((p) => renderSoonCard(p)).join('')}
            </div>
          </section>`
        : ''
    }

    <!-- Section 3: Busy -->
    ${
      idleFilterMode === 'all' || idleFilterMode === 'busy'
        ? `<section class="section-block compact">
            <div class="section-head-slim">
              <span class="status-dot dot-indigo"></span>
              <h2 class="section-title-slim">当前忙碌 · 排期占用中</h2>
              <span class="badge badge-indigo tabular">${filteredBusy.length} 人</span>
            </div>

            ${
              filteredBusy.length === 0
                ? `<div class="glass-panel empty-inline">当前筛选条件下暂无忙碌人员</div>`
                : `<div class="people-grid compact">
                    ${filteredBusy.map((p) => renderBusyCard(p)).join('')}
                  </div>`
            }
          </section>`
        : ''
    }
  `;
}

function renderIdleCard(p) {
  return `
    <article class="glass-card person-card clean is-idle">
      <div class="person-card-top">
        <div class="person-id">
          ${renderAvatar(p.name, 'idle', 'sm')}
          <div style="min-width:0;">
            <div class="person-name-row">
              <h3 class="person-name truncate">${escapeHtml(p.name)}</h3>
              ${renderRoleBadge(p.role, true)}
              ${renderResignedBadge(p)}
            </div>
            <div class="person-team truncate">${escapeHtml(p.products.slice(0, 2).join(' · ') || (p.noExcelRecord ? '表内暂无排期' : '暂无产品'))}</div>
          </div>
        </div>
        ${
          p.idleDays !== null && p.idleDays > 0
            ? `<span class="badge badge-emerald mono">已闲 ${p.idleDays}天</span>`
            : `<span class="badge badge-emerald">空闲</span>`
        }
      </div>

      <div class="reason-box compact">
        <div class="reason-main">${escapeHtml(p.statusReason)}</div>
        ${
          p.lastTaskName
            ? `<div class="reason-sub truncate">最近：${escapeHtml(p.lastTaskName)}</div>`
            : ''
        }
      </div>

      ${
        p.nextTaskStart || p.expiredActiveTasks.length > 0 || p.unscheduledPlannedTasks.length > 0 || p.activeUndatedTasks.length > 0
          ? `<div class="pills-row compact">
              ${p.nextTaskStart ? `<span class="badge badge-cyan">${icon('clock', 10)} 下期 ${escapeHtml(formatShortDate(p.nextTaskStart))}</span>` : ''}
              ${p.expiredActiveTasks.length > 0 ? `<span class="badge badge-amber">${p.expiredActiveTasks.length} 项超期未关</span>` : ''}
              ${p.unscheduledPlannedTasks.length > 0 ? `<span class="badge badge-violet">${p.unscheduledPlannedTasks.length} 项待排期</span>` : ''}
              ${p.activeUndatedTasks.length > 0 ? `<span class="badge badge-rose">${p.activeUndatedTasks.length} 项缺时间</span>` : ''}
            </div>`
          : ''
      }

      <div class="card-foot-links">
        <button type="button" class="foot-link-btn primary" data-action="inspect-person" data-person="${escapeHtml(p.name)}">
          查看档案 ${icon('arrowUpRight', 13)}
        </button>
        <button type="button" class="foot-link-btn" data-action="jump-gantt" data-person="${escapeHtml(p.name)}">
          ${icon('gantt', 13)} 甘特图
        </button>
      </div>
    </article>
  `;
}

function renderSoonCard(p) {
  return `
    <article class="glass-card person-card clean is-soon">
      <div class="person-card-top">
        <div class="person-id">
          ${renderAvatar(p.name, 'releasing_soon', 'sm')}
          <div style="min-width:0;">
            <div class="person-name-row">
              <h3 class="person-name truncate">${escapeHtml(p.name)}</h3>
              ${renderRoleBadge(p.role, true)}
              ${renderResignedBadge(p)}
            </div>
            <div class="person-team truncate">${escapeHtml(p.products.slice(0, 2).join(' · ') || '暂无产品')}</div>
          </div>
        </div>
        <span class="badge badge-amber mono">${p.daysRemaining === 0 ? '今日释放' : '明日释放'}</span>
      </div>

      <div class="mini-task-list compact">
        ${p.activeDatedTasks.slice(0, 2).map(renderMiniTaskButton).join('')}
      </div>

      <div class="card-foot-links">
        <button type="button" class="foot-link-btn primary" data-action="inspect-person" data-person="${escapeHtml(p.name)}">
          完整排期 ${icon('arrowUpRight', 13)}
        </button>
        <button type="button" class="foot-link-btn" data-action="jump-gantt" data-person="${escapeHtml(p.name)}">
          ${icon('gantt', 13)} 甘特图
        </button>
      </div>
    </article>
  `;
}

function renderBusyCard(p) {
  const activeList = [...p.activeDatedTasks, ...p.activeUndatedTasks];
  const activeCount = activeList.length;
  const loadPct = Math.min(100, activeCount * 25);

  return `
    <article class="glass-card person-card clean is-busy">
      <div class="person-card-top">
        <div class="person-id">
          ${renderAvatar(p.name, 'busy', 'sm')}
          <div style="min-width:0;">
            <div class="person-name-row">
              <h3 class="person-name truncate">${escapeHtml(p.name)}</h3>
              ${renderRoleBadge(p.role, true)}
              ${renderResignedBadge(p)}
            </div>
            <div class="person-team truncate">${activeCount} 项并行 · ${p.daysRemaining !== null ? `距释放 ${p.daysRemaining} 天` : '排期时间不完整'}</div>
          </div>
        </div>
        ${
          p.busyUntil
            ? `<span class="badge badge-indigo mono">忙至 ${escapeHtml(p.busyUntil.slice(5))}</span>`
            : `<span class="badge badge-rose">未填时间</span>`
        }
      </div>

      <div class="workload-track" style="margin-top:8px;">
        <div class="workload-fill ${activeCount >= 4 ? 'heavy' : ''}" style="width:${loadPct}%;"></div>
      </div>

      <div class="mini-task-list compact">
        ${activeList.slice(0, 2).map(renderMiniTaskButton).join('')}
        ${
          activeCount > 2
            ? `<div class="more-tasks-hint">还有 ${activeCount - 2} 项并行任务</div>`
            : ''
        }
      </div>

      <div class="card-foot-links">
        <button type="button" class="foot-link-btn primary" data-action="inspect-person" data-person="${escapeHtml(p.name)}">
          查看详情 ${icon('arrowUpRight', 13)}
        </button>
        <button type="button" class="foot-link-btn" data-action="jump-gantt" data-person="${escapeHtml(p.name)}">
          ${icon('gantt', 13)} 甘特图
        </button>
      </div>
    </article>
  `;
}
