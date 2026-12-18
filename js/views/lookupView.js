import { icon } from '../icons.js';
import { getPersonDailyLoad } from '../analyzer.js';
import {
  addDays,
  formatShortDate,
  getDateRangeArray,
  getWeekdayLabel,
  isWeekend,
} from '../dateUtils.js';
import {
  escapeHtml,
  renderAvatar,
  renderMiniTaskButton,
  renderResignedBadge,
  renderRoleBadge,
} from '../uiHelpers.js';

export function renderLookupView(state, analysis) {
  const {
    refDate,
    ignorePublicRoutine,
    lookupQuery,
    lookupDropdownOpen,
    selectedPersonName,
    selectedForecastDay,
    showPublicTasks,
  } = state;

  const q = lookupQuery.trim().toLowerCase();
  const matched = !q
    ? analysis.people
    : analysis.people.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.role || '').toLowerCase().includes(q) ||
          p.products.some((pr) => pr.toLowerCase().includes(q)) ||
          p.projects.some((pj) => pj.toLowerCase().includes(q))
      );

  let selectedPerson = null;
  if (selectedPersonName) {
    selectedPerson = analysis.people.find((p) => p.name === selectedPersonName) || null;
  }
  if (!selectedPerson && q) {
    selectedPerson =
      analysis.people.find((p) => p.name.toLowerCase() === q) ||
      (matched.length > 0 ? matched[0] : null);
  }
  if (!selectedPerson) {
    selectedPerson = analysis.people[0] || null;
  }

  const forecastDates = getDateRangeArray(refDate, addDays(refDate, 13));
  const dailyLoad = selectedPerson
    ? getPersonDailyLoad(selectedPerson, forecastDates, ignorePublicRoutine)
    : [];
  const selectedDayInfo = selectedForecastDay
    ? dailyLoad.find((d) => d.date === selectedForecastDay) || null
    : null;

  return `
    <!-- Compact Search & Team Quick-Pick Bar -->
    <div class="glass-panel lookup-hero compact">
      <div class="lookup-input-wrap" style="margin-top:0;">
        <span class="search-ic">${icon('search', 17)}</span>
        <input id="lookup-search-input" type="text" class="lookup-input compact" value="${escapeHtml(lookupQuery)}" placeholder="输入姓名或职位秒查是否空闲（如：郭晓琴、周鑫、后端开发）..." autocomplete="off" />

        ${
          lookupDropdownOpen && matched.length > 0
            ? `<div class="autocomplete-list">
                ${matched
                  .slice(0, 12)
                  .map((p) => {
                    const bCls =
                      p.availability === 'idle'
                        ? 'badge-emerald'
                        : p.availability === 'releasing_soon'
                          ? 'badge-amber'
                          : 'badge-indigo';
                    const bText =
                      p.availability === 'idle'
                        ? '空闲'
                        : p.availability === 'releasing_soon'
                          ? '即将释放'
                          : '忙碌';
                    return `<button type="button" class="autocomplete-item" data-action="choose-person" data-person="${escapeHtml(p.name)}">
                      <div style="display:flex;align-items:center;gap:10px;min-width:0;">
                        ${renderAvatar(p.name, p.availability, 'sm')}
                        <div style="min-width:0;">
                          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                            <span style="font-size:13.5px;font-weight:700;">${escapeHtml(p.name)}</span>
                            ${renderRoleBadge(p.role, true)}
                            ${renderResignedBadge(p)}
                          </div>
                          <div class="truncate" style="font-size:11.5px;color:var(--text-muted);max-width:460px;">${escapeHtml(p.statusReason)}</div>
                        </div>
                      </div>
                      <span class="badge ${bCls}">${bText}</span>
                    </button>`;
                  })
                  .join('')}
              </div>`
            : ''
        }
      </div>

      <div class="quick-chips compact">
        ${analysis.people
          .map((p) => {
            const dotCls =
              p.availability === 'idle'
                ? 'dot-emerald'
                : p.availability === 'releasing_soon'
                  ? 'dot-amber'
                  : 'dot-indigo';
            const isSel = selectedPerson && selectedPerson.name === p.name;
            return `<button type="button" class="member-chip compact ${isSel ? 'selected' : ''}" data-action="choose-person" data-person="${escapeHtml(p.name)}" title="${escapeHtml(p.role || '未设置职位')}">
              <span class="status-dot ${dotCls}"></span>${escapeHtml(p.name)}
            </button>`;
          })
          .join('')}
      </div>
    </div>

    ${selectedPerson ? renderPersonDetail(selectedPerson, refDate, dailyLoad, selectedDayInfo, showPublicTasks) : ''}
  `;
}

function renderPersonDetail(p, refDate, dailyLoad, selectedDayInfo, showPublicTasks) {
  const glowClass =
    p.availability === 'idle'
      ? 'glow-emerald'
      : p.availability === 'releasing_soon'
        ? 'glow-amber'
        : 'glow-indigo';

  const verdictPill =
    p.availability === 'idle'
      ? `<span class="verdict-pill idle">${icon('checkCircle', 16)} 当前空闲 · 可安排新任务</span>`
      : p.availability === 'releasing_soon'
        ? `<span class="verdict-pill releasing_soon">${icon('calendarClock', 16)} 即将释放 · ${p.daysRemaining === 0 ? '今日' : '明日'}空闲</span>`
        : `<span class="verdict-pill busy">${icon('flame', 16)} 当前忙碌${p.busyUntil ? ` · 忙至 ${escapeHtml(formatShortDate(p.busyUntil))}` : ' · 含缺时间进行中'}</span>`;

  return `
    <!-- Executive Verdict & 14-Day Forecast Card -->
    <div class="glass-panel verdict-card compact ${glowClass}">
      <div class="verdict-top">
        <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;">
          ${renderAvatar(p.name, p.availability, '')}
          <div>
            <div style="display:flex;align-items:center;gap:9px;flex-wrap:wrap;">
              <h3 style="margin:0;font-size:22px;font-weight:800;letter-spacing:-0.02em;">${escapeHtml(p.name)}</h3>
              ${renderRoleBadge(p.role)}
              ${renderResignedBadge(p)}
              ${verdictPill}
            </div>
            <p style="margin:5px 0 0;font-size:13px;color:var(--text-secondary);">
              <strong class="mono">${escapeHtml(refDate)}</strong> 判定：${escapeHtml(p.statusReason)}
            </p>
          </div>
        </div>

        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <div class="stat-mini-grid compact">
            <div class="stat-mini-box">
              <div class="stat-mini-num mono" style="color:#22d3ee;">${p.activeDatedTasks.length}</div>
              <div class="stat-mini-lbl">当日排期</div>
            </div>
            <div class="stat-mini-box">
              <div class="stat-mini-num mono" style="color:#a78bfa;">${p.upcomingTasks.length}</div>
              <div class="stat-mini-lbl">未来排期</div>
            </div>
            <div class="stat-mini-box">
              <div class="stat-mini-num mono" style="color:#fbbf24;">${p.activeUndatedTasks.length + p.unscheduledPlannedTasks.length}</div>
              <div class="stat-mini-lbl">时间未填全</div>
            </div>
          </div>

          <button type="button" class="btn btn-ghost btn-sm" data-action="jump-gantt" data-person="${escapeHtml(p.name)}">
            ${icon('gantt', 14)} 甘特图
          </button>
        </div>
      </div>

      <!-- 14-Day Availability Forecast -->
      <div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--divider);position:relative;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <span style="font-size:12px;font-weight:700;color:var(--text-secondary);display:inline-flex;align-items:center;gap:6px;">
            ${icon('calendar', 13)} 未来 14 天每日空闲预测（点击查看当日任务）
          </span>
          <div style="display:flex;align-items:center;gap:12px;font-size:11px;color:var(--text-muted);">
            <span style="display:inline-flex;align-items:center;gap:4px;"><span class="status-dot dot-emerald"></span>空闲</span>
            <span style="display:inline-flex;align-items:center;gap:4px;"><span class="status-dot dot-indigo"></span>有排期</span>
            <span style="display:inline-flex;align-items:center;gap:4px;"><span class="status-dot" style="background:#f43f5e;"></span>高负荷(3+)</span>
          </div>
        </div>

        <div class="forecast-grid">
          ${dailyLoad
            .map((day) => {
              const wk = isWeekend(day.date);
              const isSel = selectedDayInfo && selectedDayInfo.date === day.date;
              const cls = day.isFree
                ? wk
                  ? 'weekend-free'
                  : 'free'
                : day.tasks.length >= 3
                  ? 'heavy'
                  : 'busy';
              return `<button type="button" class="forecast-cell ${cls} ${isSel ? 'selected' : ''}" data-action="select-forecast-day" data-date="${day.date}">
                <div style="font-size:10px;opacity:0.8;">${day.date === refDate ? '基准' : '周' + getWeekdayLabel(day.date)}</div>
                <div class="mono" style="font-size:12px;font-weight:800;margin-top:2px;">${day.date.slice(5)}</div>
                <div style="font-size:10.5px;font-weight:700;margin-top:2px;">${day.isFree ? (wk ? '周末' : '空闲') : day.tasks.length + '项'}</div>
              </button>`;
            })
            .join('')}
        </div>

        ${
          selectedDayInfo
            ? `<div style="margin-top:12px;padding:12px 14px;border-radius:14px;background:var(--surface-soft);border:1px solid rgba(6,182,212,0.32);">
                <div style="font-size:12px;font-weight:700;color:#22d3ee;margin-bottom:8px;">
                  ${escapeHtml(selectedDayInfo.date)}（周${getWeekdayLabel(selectedDayInfo.date)}）：
                  ${selectedDayInfo.isFree ? '当天无排期任务（空闲）' : `共 ${selectedDayInfo.tasks.length} 项任务`}
                </div>
                ${
                  selectedDayInfo.tasks.length > 0
                    ? `<div class="lookup-cols" style="gap:8px;">${selectedDayInfo.tasks.map(renderMiniTaskButton).join('')}</div>`
                    : ''
                }
              </div>`
            : ''
        }
      </div>
    </div>

    <!-- Detailed Task Columns -->
    <div class="lookup-cols">
      <div class="glass-panel lookup-col-card">
        <h4 style="margin:0;font-size:14px;font-weight:800;display:flex;align-items:center;gap:7px;">
          <span style="color:#22d3ee;">${icon('flame', 15)}</span>
          当前覆盖基准日任务 (${p.activeDatedTasks.length})
        </h4>
        ${
          p.activeDatedTasks.length === 0
            ? `<div style="padding:14px;border-radius:12px;background:rgba(16,185,129,0.1);border:1px solid rgba(16,185,129,0.22);font-size:12.5px;color:#10b981;">
                在 ${escapeHtml(refDate)} 当日没有任何排期任务占用时间。
              </div>`
            : `<div class="mini-task-list" style="margin-top:0;">${p.activeDatedTasks.map(renderMiniTaskButton).join('')}</div>`
        }

        ${
          p.activeUndatedTasks.length > 0
            ? `<div style="padding-top:10px;border-top:1px solid var(--divider);">
                <div style="font-size:12px;font-weight:700;color:#fb7185;margin-bottom:8px;display:flex;align-items:center;gap:6px;">
                  ${icon('alertTriangle', 13)} 进行中且排期时间不完整 (${p.activeUndatedTasks.length})
                </div>
                <div class="mini-task-list" style="margin-top:0;">${p.activeUndatedTasks.map(renderMiniTaskButton).join('')}</div>
              </div>`
            : ''
        }

        ${
          p.expiredActiveTasks.length > 0
            ? `<div style="padding-top:10px;border-top:1px solid var(--divider);">
                <div style="font-size:12px;font-weight:700;color:#fbbf24;margin-bottom:8px;display:flex;align-items:center;gap:6px;">
                  ${icon('clock', 13)} 已过期未关闭 (${p.expiredActiveTasks.length})
                </div>
                <div class="mini-task-list" style="margin-top:0;">${p.expiredActiveTasks.map(renderMiniTaskButton).join('')}</div>
              </div>`
            : ''
        }
      </div>

      <div class="glass-panel lookup-col-card">
        <h4 style="margin:0;font-size:14px;font-weight:800;display:flex;align-items:center;gap:7px;">
          <span style="color:#a78bfa;">${icon('calendarClock', 15)}</span>
          未来排期 & 待排期 (${p.upcomingTasks.length + p.unscheduledPlannedTasks.length})
        </h4>

        ${
          p.upcomingTasks.length > 0
            ? `<div>
                <div style="font-size:12px;font-weight:700;color:#a78bfa;margin-bottom:8px;">即将开始</div>
                <div class="mini-task-list" style="margin-top:0;">${p.upcomingTasks.map(renderMiniTaskButton).join('')}</div>
              </div>`
            : ''
        }

        ${
          p.unscheduledPlannedTasks.length > 0
            ? `<div>
                <div style="font-size:12px;font-weight:700;color:var(--text-muted);margin-bottom:8px;">待排期计划</div>
                <div class="mini-task-list" style="margin-top:0;">${p.unscheduledPlannedTasks.slice(0, 6).map(renderMiniTaskButton).join('')}</div>
              </div>`
            : ''
        }

        ${
          p.upcomingTasks.length === 0 && p.unscheduledPlannedTasks.length === 0
            ? `<div style="padding:14px;border-radius:12px;background:var(--surface-soft);font-size:12.5px;color:var(--text-muted);">
                暂无后续待办或未来排期任务。
              </div>`
            : ''
        }

        ${
          p.completedTasks.length > 0
            ? `<div style="padding-top:10px;border-top:1px solid var(--divider);">
                <div style="font-size:12px;font-weight:700;color:#10b981;margin-bottom:8px;">近期已完成（最近 4 项）</div>
                <div class="mini-task-list" style="margin-top:0;">${p.completedTasks.slice(0, 4).map(renderMiniTaskButton).join('')}</div>
              </div>`
            : ''
        }
      </div>
    </div>

    ${
      p.ignoredPublicTasks.length > 0
        ? `<div class="glass-panel" style="overflow:hidden;">
            <button type="button" data-action="toggle-public-accordion" style="width:100%;padding:12px 18px;display:flex;align-items:center;justify-content:space-between;background:none;border:none;cursor:pointer;font-size:12px;font-weight:600;color:var(--text-secondary);">
              <span style="display:inline-flex;align-items:center;gap:8px;">
                <span style="color:#f59e0b;">${icon('sparkles', 14)}</span>
                已自动忽略的常驻/公共任务（${p.ignoredPublicTasks.length} 项）
              </span>
              ${showPublicTasks ? icon('chevronUp', 15) : icon('chevronDown', 15)}
            </button>
            ${
              showPublicTasks
                ? `<div style="padding:12px 18px 16px;border-top:1px solid var(--divider);" class="lookup-cols">
                    ${p.ignoredPublicTasks.map(renderMiniTaskButton).join('')}
                  </div>`
                : ''
            }
          </div>`
        : ''
    }
  `;
}
