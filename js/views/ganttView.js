import { icon } from '../icons.js';
import { isInvalidStatus, packTaskLanes } from '../analyzer.js';
import {
  addDays,
  diffDays,
  formatCompactDate,
  formatShortDate,
  getDateRangeArray,
  getMonthBounds,
  getWeekdayLabel,
  isWeekend,
} from '../dateUtils.js';
import { escapeHtml, renderAvatar, renderRoleBadge } from '../uiHelpers.js';
import { renderDatePickerPopover, renderDatePickerTrigger } from '../datePicker.js';

const DAY_WIDTH_MAP = {
  compact: 36,
  normal: 54,
  wide: 76,
};

export function computeGanttWindow(state) {
  const { ganttPreset, refDate, ganttCustomStart, ganttCustomEnd } = state;
  if (ganttPreset === '2w') {
    return { rangeStart: addDays(refDate, -5), rangeEnd: addDays(refDate, 14) };
  }
  if (ganttPreset === 'month') {
    const b = getMonthBounds(refDate);
    return { rangeStart: b.start, rangeEnd: b.end };
  }
  if (ganttPreset === '30d') {
    return { rangeStart: addDays(refDate, -10), rangeEnd: addDays(refDate, 20) };
  }
  const s = ganttCustomStart <= ganttCustomEnd ? ganttCustomStart : ganttCustomEnd;
  const e = ganttCustomStart <= ganttCustomEnd ? ganttCustomEnd : ganttCustomStart;
  return { rangeStart: s, rangeEnd: e };
}

export function renderGanttView(state, analysis) {
  const {
    refDate,
    ignorePublicRoutine,
    ganttPreset,
    ganttCustomStart,
    ganttCustomEnd,
    ganttDensity,
    ganttSearch,
    ganttStatuses,
    ganttOnlyWithTasks,
    ganttHighlightPerson,
  } = state;

  const { rangeStart, rangeEnd } = computeGanttWindow(state);
  const dates = getDateRangeArray(rangeStart, rangeEnd);
  const dayWidth = DAY_WIDTH_MAP[ganttDensity] || 54;
  const timelineWidth = dates.length * dayWidth;

  const monthGroups = [];
  for (const d of dates) {
    const ym = d.slice(0, 7);
    const [y, m] = ym.split('-');
    const last = monthGroups[monthGroups.length - 1];
    if (last && last.ym === ym) {
      last.count++;
    } else {
      monthGroups.push({ ym, label: `${y}年${Number(m)}月`, count: 1 });
    }
  }

  const refDateIdx = diffDays(rangeStart, refDate);
  const hasRefLine = refDateIdx >= 0 && refDateIdx < dates.length;

  const q = ganttSearch.trim().toLowerCase();
  const rows = [];
  let visibleTaskCount = 0;
  let excludedUndatedCount = 0;

  for (const person of analysis.people) {
    const personMatch =
      !q ||
      person.name.toLowerCase().includes(q) ||
      (person.role || '').toLowerCase().includes(q);
    const candidates = [];

    for (const t of person.allTasks) {
      if (isInvalidStatus(t.status)) continue;
      if (ignorePublicRoutine && t.isPublicRoutine) continue;
      if (!t.hasScheduleRange || !t.startDate || !t.endDate) {
        excludedUndatedCount++;
        continue;
      }
      const allowed = ganttStatuses[t.status] !== undefined ? ganttStatuses[t.status] : true;
      if (!allowed) continue;
      if (t.endDate < rangeStart || t.startDate > rangeEnd) continue;

      if (
        !personMatch &&
        !t.name.toLowerCase().includes(q) &&
        !(t.project || '').toLowerCase().includes(q)
      ) {
        continue;
      }
      candidates.push(t);
    }

    if (q && !personMatch && candidates.length === 0) continue;
    if (ganttOnlyWithTasks && candidates.length === 0) continue;

    const lanes = packTaskLanes(candidates);
    visibleTaskCount += candidates.length;
    rows.push({
      person,
      lanes: lanes.length > 0 ? lanes : [[]],
      taskCount: candidates.length,
    });
  }

  rows.sort((a, b) => {
    if (b.taskCount !== a.taskCount) return b.taskCount - a.taskCount;
    return a.person.name.localeCompare(b.person.name, 'zh-CN');
  });

  const LANE_HEIGHT = 34;
  const ROW_PAD_Y = 9;

  const getBarClass = (t) => {
    if (t.status === '进行中') return 'status-progress';
    if (t.status === '计划') return 'status-planned';
    if (t.status === '已完成') return 'status-done';
    return 'status-progress';
  };

  return `
    <!-- Single Slim Gantt Toolbar -->
    <div class="gantt-toolbar-slim">
      <div class="gantt-slim-left">
        <div class="segmented">
          ${[
            { id: '2w', label: '两周' },
            { id: 'month', label: '本月' },
            { id: '30d', label: '30天' },
            { id: 'custom', label: '自定义' },
          ]
            .map(
              (item) =>
                `<button type="button" class="seg-btn ${ganttPreset === item.id ? 'active' : ''}" data-action="set-gantt-preset" data-preset="${item.id}">${item.label}</button>`
            )
            .join('')}
        </div>

        ${
          ganttPreset === 'custom'
            ? `<div style="display:flex;align-items:center;gap:5px;font-size:12px;">
                <div class="dp-anchor">
                  ${renderDatePickerTrigger({
                    pickerId: 'gantt-start',
                    value: ganttCustomStart,
                    isOpen: state.dpOpenId === 'gantt-start',
                    compact: true,
                    ariaLabel: '自定义开始日期',
                  })}
                  ${
                    state.dpOpenId === 'gantt-start'
                      ? renderDatePickerPopover({
                          pickerId: 'gantt-start',
                          value: ganttCustomStart,
                          viewYear: state.dpViewYear,
                          viewMonth: state.dpViewMonth,
                          mode: state.dpMode,
                          align: 'left',
                          showQuickJumps: false,
                          animate: state.dpAnimateOpen,
                        })
                      : ''
                  }
                </div>
                <span style="color:var(--text-muted);">至</span>
                <div class="dp-anchor">
                  ${renderDatePickerTrigger({
                    pickerId: 'gantt-end',
                    value: ganttCustomEnd,
                    isOpen: state.dpOpenId === 'gantt-end',
                    compact: true,
                    ariaLabel: '自定义结束日期',
                  })}
                  ${
                    state.dpOpenId === 'gantt-end'
                      ? renderDatePickerPopover({
                          pickerId: 'gantt-end',
                          value: ganttCustomEnd,
                          viewYear: state.dpViewYear,
                          viewMonth: state.dpViewMonth,
                          mode: state.dpMode,
                          align: 'left',
                          showQuickJumps: false,
                          animate: state.dpAnimateOpen,
                        })
                      : ''
                  }
                </div>
              </div>`
            : ''
        }

        <button type="button" class="btn btn-ghost btn-sm" data-action="scroll-gantt-ref" ${!hasRefLine ? 'disabled' : ''} title="快速滚到基准日期">
          ${icon('crosshair', 13)} 基准日
        </button>

        <div class="gantt-status-pills">
          ${[
            { key: '进行中', cls: 'badge-cyan', dot: '#22d3ee' },
            { key: '计划', cls: 'badge-violet', dot: '#c084fc' },
            { key: '已完成', cls: 'badge-emerald', dot: '#34d399' },
          ]
            .map((s) => {
              const on = ganttStatuses[s.key];
              return `<button type="button" class="badge ${on ? s.cls : ''}" data-action="toggle-gantt-status" data-status="${s.key}" style="cursor:pointer;padding:3px 9px;${on ? '' : 'opacity:0.4;border-color:var(--divider);background:transparent;'}">
                <span class="status-dot" style="background:${s.dot};"></span>${s.key}
              </button>`;
            })
            .join('')}

          <button type="button" class="badge ${ganttOnlyWithTasks ? 'badge-indigo' : ''}" data-action="toggle-gantt-only" style="cursor:pointer;padding:3px 9px;${ganttOnlyWithTasks ? '' : 'border-color:var(--divider);background:transparent;color:var(--text-muted);'}">
            ${icon('eye', 11)} 仅有排期
          </button>
        </div>
      </div>

      <div class="gantt-slim-right">
        <span class="gantt-stat-hint tabular" title="未填起止时间的 ${excludedUndatedCount} 项任务已自动剔除">
          ${rows.length}人 · ${visibleTaskCount}项
        </span>

        <div class="search-box compact">
          <span class="search-ic">${icon('search', 13)}</span>
          <input id="gantt-search-input" type="text" class="text-input compact" value="${escapeHtml(ganttSearch)}" placeholder="搜姓名、任务、项目..." />
        </div>

        <div class="segmented">
          <button type="button" class="seg-btn ${ganttDensity === 'compact' ? 'active' : ''}" data-action="set-gantt-density" data-density="compact" title="紧凑">${icon('zoomOut', 13)}</button>
          <button type="button" class="seg-btn ${ganttDensity === 'normal' ? 'active' : ''}" data-action="set-gantt-density" data-density="normal">中</button>
          <button type="button" class="seg-btn ${ganttDensity === 'wide' ? 'active' : ''}" data-action="set-gantt-density" data-density="wide" title="宽松">${icon('zoomIn', 13)}</button>
        </div>
      </div>
    </div>

    <!-- Main Full-Height Gantt Canvas -->
    <div class="glass-panel gantt-shell expanded">
      ${
        rows.length === 0
          ? `<div style="padding:56px 24px;text-align:center;">
              <div style="font-size:15px;font-weight:700;">当前时间窗口或筛选条件下暂无带排期的任务</div>
              <p style="font-size:12.5px;color:var(--text-muted);margin-top:6px;">可尝试切换时间范围（如「本月」「30天」）、清空搜索词或取消勾选「仅有排期」</p>
            </div>`
          : `<div id="gantt-scroll-container" class="gantt-scroll expanded">
              <div style="min-width:${215 + timelineWidth}px;">
                <div class="gantt-header">
                  <div class="gantt-corner">
                    <div style="font-size:11.5px;font-weight:800;letter-spacing:0.04em;color:var(--text-muted);">人员 / 状态</div>
                    <div style="font-size:11px;color:var(--text-muted);margin-top:2px;">${escapeHtml(formatShortDate(rangeStart))} ~ ${escapeHtml(formatShortDate(rangeEnd))}</div>
                  </div>
                  <div style="width:${timelineWidth}px;flex-shrink:0;">
                    <div class="gantt-months">
                      ${monthGroups
                        .map(
                          (g) =>
                            `<div class="gantt-month-cell" style="width:${g.count * dayWidth}px;">${escapeHtml(g.label)}</div>`
                        )
                        .join('')}
                    </div>
                    <div class="gantt-days">
                      ${dates
                        .map((d) => {
                          const isRef = d === refDate;
                          const wk = isWeekend(d);
                          return `<div class="gantt-day-cell ${isRef ? 'is-ref' : wk ? 'weekend' : ''}" style="width:${dayWidth}px;">
                            <div class="gantt-day-num mono">${Number(d.slice(8, 10))}</div>
                            <div class="gantt-day-wk">${isRef ? '基准' : getWeekdayLabel(d)}</div>
                          </div>`;
                        })
                        .join('')}
                    </div>
                  </div>
                </div>

                <div class="gantt-body">
                  ${
                    hasRefLine
                      ? `<div class="gantt-ref-line" style="left:${215 + refDateIdx * dayWidth + dayWidth / 2}px;"></div>`
                      : ''
                  }

                  ${rows
                    .map(({ person, lanes, taskCount }) => {
                      const rowHeight = Math.max(54, lanes.length * LANE_HEIGHT + ROW_PAD_Y * 2);
                      const isHl = ganttHighlightPerson === person.name;
                      const stText =
                        person.availability === 'idle'
                          ? '<span style="color:#10b981;font-weight:700;">空闲</span>'
                          : person.availability === 'releasing_soon'
                            ? '<span style="color:#f59e0b;font-weight:700;">即将释放</span>'
                            : '<span style="color:#818cf8;font-weight:600;">忙碌</span>';

                      const barsHtml = lanes
                        .map((lane, laneIdx) =>
                          lane
                            .map((task) => {
                              const rawStart = diffDays(rangeStart, task.startDate);
                              const rawEnd = diffDays(rangeStart, task.endDate);
                              const cStart = Math.max(0, rawStart);
                              const cEnd = Math.min(dates.length - 1, rawEnd);
                              const span = cEnd - cStart + 1;
                              if (span <= 0) return '';

                              const leftPx = cStart * dayWidth + 3;
                              const widthPx = Math.max(dayWidth - 6, span * dayWidth - 6);
                              const topPx = ROW_PAD_Y + laneIdx * LANE_HEIGHT + 3;
                              const clipL = rawStart < 0 ? 'clipped-left' : '';
                              const clipR = rawEnd >= dates.length ? 'clipped-right' : '';

                              return `<button type="button" class="gantt-bar ${getBarClass(task)} ${clipL} ${clipR}" data-action="open-task" data-gantt-bar="true" data-task-id="${escapeHtml(task.id)}" style="left:${leftPx}px;width:${widthPx}px;top:${topPx}px;height:${LANE_HEIGHT - 6}px;">
                                <span class="gantt-bar-label">${escapeHtml(task.name)}</span>
                                ${
                                  widthPx >= 132
                                    ? `<span class="gantt-bar-dates mono">${formatCompactDate(task.startDate)}-${formatCompactDate(task.endDate)}</span>`
                                    : ''
                                }
                              </button>`;
                            })
                            .join('')
                        )
                        .join('');

                      return `
                        <div class="gantt-row ${isHl ? 'highlighted' : ''}" style="height:${rowHeight}px;">
                          <div class="gantt-person-cell">
                            <button type="button" class="gantt-person-btn" data-action="inspect-person" data-person="${escapeHtml(person.name)}">
                              ${renderAvatar(person.name, person.availability, 'sm')}
                              <div style="min-width:0;">
                                <div class="gantt-person-name-row">
                                  <span class="gantt-person-name truncate">${escapeHtml(person.name)}</span>
                                  ${renderRoleBadge(person.role, true)}
                                </div>
                                <div class="gantt-person-meta">
                                  ${person.isResigned ? '<span style="color:#fb7185;font-weight:700;">已离职</span> · ' : ''}${stText} · <span class="tabular">${taskCount}项</span>
                                </div>
                              </div>
                            </button>
                          </div>

                          <div class="gantt-timeline-cell" style="width:${timelineWidth}px;height:${rowHeight}px;">
                            <div class="gantt-grid-cols">
                              ${dates
                                .map((d) => {
                                  const cls = d === refDate ? 'is-ref' : isWeekend(d) ? 'weekend' : '';
                                  return `<div class="gantt-grid-col ${cls}" style="width:${dayWidth}px;"></div>`;
                                })
                                .join('')}
                            </div>
                            ${
                              taskCount === 0
                                ? `<div style="position:absolute;inset:0;display:flex;align-items:center;padding-left:16px;font-size:12px;font-style:italic;color:var(--text-muted);pointer-events:none;">该时间窗口内无排期任务</div>`
                                : ''
                            }
                            ${barsHtml}
                          </div>
                        </div>
                      `;
                    })
                    .join('')}
                </div>
              </div>
            </div>`
      }
    </div>
  `;
}
