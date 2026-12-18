import { icon } from '../icons.js';
import { resolveMemberIncludeInIdle } from '../analyzer.js';
import { escapeHtml, getRoleBadgeClass, renderAvatar } from '../uiHelpers.js';

export function renderSystemView(state, analysis) {
  const {
    staffMembers,
    staffRoles,
    sysSubTab,
    sysStatusFilter,
    sysRoleFilter,
    sysSearch,
    sysNewMemberName,
    sysNewMemberRole,
    sysNewMemberStatus,
    sysNewMemberIdle,
    sysNewRoleName,
    sysMemberError,
    sysRoleError,
    sysUnmatchedRoles,
  } = state;

  const roleMap = new Map(staffRoles.map((r) => [r.name, r]));
  const activeMembers = staffMembers.filter((m) => m.status !== 'resigned');
  const resignedMembers = staffMembers.filter((m) => m.status === 'resigned');
  const idleStatRoleCount = staffRoles.filter((r) => r.includeInIdle !== false).length;

  const unmatchedOwners = analysis.unmatchedOwners || [];
  const likelyActiveUnmatched = unmatchedOwners.filter((u) => !u.looksLikeResigned);
  const ownerTaskMap = analysis.ownerTaskSummaryAll || new Map();

  const kw = (sysSearch || '').trim().toLowerCase();
  const statusScoped = staffMembers.filter((m) => {
    if (sysStatusFilter === 'active' && m.status === 'resigned') return false;
    if (sysStatusFilter === 'resigned' && m.status !== 'resigned') return false;
    return true;
  });

  const filteredMembers = statusScoped.filter((m) => {
    if (sysRoleFilter === '__UNSET__' && m.role) return false;
    if (sysRoleFilter !== 'ALL' && sysRoleFilter !== '__UNSET__' && m.role !== sysRoleFilter) {
      return false;
    }
    if (kw) {
      const hay = `${m.name} ${m.role || ''} ${m.status === 'resigned' ? '离职' : '在职'}`.toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });

  filteredMembers.sort((a, b) => {
    const aRes = a.status === 'resigned' ? 1 : 0;
    const bRes = b.status === 'resigned' ? 1 : 0;
    if (aRes !== bRes) return aRes - bRes;
    return a.name.localeCompare(b.name, 'zh-CN');
  });

  const unsetRoleCount = statusScoped.filter((m) => !m.role).length;

  return `
    <!-- Slim 4-Card KPI Summary Strip -->
    <div class="kpi-grid compact">
      <button type="button" class="glass-card kpi-card compact ${sysSubTab === 'members' && sysStatusFilter === 'active' ? 'glow-emerald' : ''}" data-action="sys-set-status-filter" data-status="${sysStatusFilter === 'active' ? 'all' : 'active'}">
        <div class="kpi-compact-top">
          <span class="kpi-label" style="color:#10b981;"><span class="status-dot dot-emerald"></span>在职员工</span>
          <span class="kpi-sub">总计 ${staffMembers.length} 人</span>
        </div>
        <div class="kpi-value-row">
          <span class="kpi-value tabular val-emerald">${activeMembers.length}</span>
          <span class="kpi-sub">人匹配导入数据</span>
        </div>
      </button>

      <button type="button" class="glass-card kpi-card compact ${sysSubTab === 'members' && sysStatusFilter === 'resigned' ? 'glow-rose' : ''}" data-action="sys-set-status-filter" data-status="${sysStatusFilter === 'resigned' ? 'all' : 'resigned'}">
        <div class="kpi-compact-top">
          <span class="kpi-label" style="color:#fb7185;"><span class="status-dot dot-rose"></span>已离职</span>
          <span class="kpi-sub">可随时恢复</span>
        </div>
        <div class="kpi-value-row">
          <span class="kpi-value tabular val-rose">${resignedMembers.length}</span>
          <span class="kpi-sub">人已归档</span>
        </div>
      </button>

      <button type="button" class="glass-card kpi-card compact ${sysSubTab === 'roles' ? 'glow-indigo' : ''}" data-action="sys-switch-subtab" data-subtab="roles">
        <div class="kpi-compact-top">
          <span class="kpi-label" style="color:#818cf8;">${icon('briefcase', 13)} 职位体系</span>
          <span class="kpi-sub">点击管理</span>
        </div>
        <div class="kpi-value-row">
          <span class="kpi-value tabular val-indigo">${staffRoles.length}</span>
          <span class="kpi-sub">${idleStatRoleCount} 个参与空闲统计</span>
        </div>
      </button>

      <div class="glass-card kpi-card compact static ${unmatchedOwners.length > 0 ? 'glow-amber' : ''}">
        <div class="kpi-compact-top">
          <span class="kpi-label" style="color:#f59e0b;">${icon('alertTriangle', 13)} 未匹配人员</span>
          <span class="kpi-sub">自动视同离职</span>
        </div>
        <div class="kpi-value-row">
          <span class="kpi-value tabular val-amber">${unmatchedOwners.length}</span>
          <span class="kpi-sub">${unmatchedOwners.length > 0 ? `${likelyActiveUnmatched.length} 人疑似漏录` : '全员已匹配'}</span>
        </div>
      </div>
    </div>

    ${
      sysSubTab === 'roles'
        ? renderRolesSubTab({
            staffRoles,
            activeMembers,
            resignedMembers,
            sysNewRoleName,
            sysRoleError,
          })
        : renderMembersSubTab({
            staffMembers,
            staffRoles,
            roleMap,
            activeMembers,
            resignedMembers,
            statusScoped,
            filteredMembers,
            unsetRoleCount,
            unmatchedOwners,
            likelyActiveUnmatched,
            ownerTaskMap,
            sysStatusFilter,
            sysRoleFilter,
            sysSearch,
            sysNewMemberName,
            sysNewMemberRole,
            sysNewMemberStatus,
            sysNewMemberIdle,
            sysMemberError,
            sysUnmatchedRoles,
          })
    }
  `;
}

function renderMembersSubTab(ctx) {
  const {
    staffMembers,
    staffRoles,
    roleMap,
    activeMembers,
    resignedMembers,
    statusScoped,
    filteredMembers,
    unsetRoleCount,
    unmatchedOwners,
    likelyActiveUnmatched,
    ownerTaskMap,
    sysStatusFilter,
    sysRoleFilter,
    sysSearch,
    sysNewMemberName,
    sysNewMemberRole,
    sysNewMemberStatus,
    sysNewMemberIdle,
    sysMemberError,
    sysUnmatchedRoles,
  } = ctx;

  return `
    <!-- Unmatched Excel Personnel Quick-Action Strip -->
    ${
      unmatchedOwners.length > 0
        ? `<section class="glass-panel sys-panel compact sys-unmatched-panel">
            <div class="sys-panel-head">
              <div>
                <h2 class="sys-panel-title" style="font-size:14.5px;">
                  <span style="color:#f59e0b;">${icon('alertTriangle', 15)}</span>
                  当前任务表未匹配人员（${unmatchedOwners.length} 人 · 已自动视同离职）
                </h2>
              </div>
              ${
                likelyActiveUnmatched.length > 1
                  ? `<button type="button" class="btn btn-emerald btn-xs" data-action="sys-batch-add-likely">
                      ${icon('userPlus', 13)} 一键补录 ${likelyActiveUnmatched.length} 位疑似在职人员
                    </button>`
                  : ''
              }
            </div>

            <div class="sys-unmatched-grid">
              ${unmatchedOwners
                .map((u) => {
                  const pickedRole = sysUnmatchedRoles[u.name] || '';
                  return `
                    <div class="sys-unmatched-item ${u.looksLikeResigned ? 'is-resigned-hint' : ''}">
                      <div class="sys-unmatched-info">
                        <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
                          <strong class="sys-unmatched-name">${escapeHtml(u.name)}</strong>
                          ${
                            u.looksLikeResigned
                              ? `<span class="badge badge-rose">离职账号</span>`
                              : `<span class="badge badge-amber">未在名单</span>`
                          }
                          <span class="mono" style="font-size:11px;color:var(--text-muted);">${u.taskCount}项</span>
                        </div>
                      </div>

                      <div class="sys-unmatched-actions">
                        <select class="select-input sys-mini-select" data-unmatched-role-select="true" data-name="${escapeHtml(u.name)}" aria-label="选择职位">
                          <option value="">选职位</option>
                          ${staffRoles
                            .map(
                              (r) =>
                                `<option value="${escapeHtml(r.name)}" ${pickedRole === r.name ? 'selected' : ''}>${escapeHtml(r.name)}</option>`
                            )
                            .join('')}
                        </select>
                        <button type="button" class="btn btn-emerald btn-xs" data-action="sys-quick-add-unmatched" data-name="${escapeHtml(u.name)}" data-status="active">
                          补录在职
                        </button>
                        <button type="button" class="btn btn-ghost btn-xs" data-action="sys-quick-add-unmatched" data-name="${escapeHtml(u.name)}" data-status="resigned">
                          归档离职
                        </button>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          </section>`
        : ''
    }

    <!-- Main Roster Panel (Compact Inline Add + Filters + Full Table) -->
    <section class="glass-panel sys-panel compact">
      <form id="sys-add-member-form" class="sys-inline-add-bar">
        <div class="sys-inline-add-title">${icon('userPlus', 15)} 新增员工</div>
        <input id="sys-new-member-name" type="text" class="text-input compact" style="flex:1.4;min-width:150px;" value="${escapeHtml(sysNewMemberName)}" placeholder="输入姓名（需与 DMP 负责人一致）" autocomplete="off" />
        <select id="sys-new-member-role" class="select-input compact" style="flex:1;min-width:120px;" aria-label="职位">
          <option value="">暂不设职位</option>
          ${staffRoles
            .map(
              (r) =>
                `<option value="${escapeHtml(r.name)}" ${sysNewMemberRole === r.name ? 'selected' : ''}>${escapeHtml(r.name)}</option>`
            )
            .join('')}
        </select>
        <select id="sys-new-member-status" class="select-input compact" style="width:100px;" aria-label="在职状态">
          <option value="active" ${sysNewMemberStatus !== 'resigned' ? 'selected' : ''}>在职</option>
          <option value="resigned" ${sysNewMemberStatus === 'resigned' ? 'selected' : ''}>已离职</option>
        </select>
        <select id="sys-new-member-idle" class="select-input compact" style="width:136px;" aria-label="空闲统计策略">
          <option value="follow" ${sysNewMemberIdle === 'follow' ? 'selected' : ''}>统计:跟随职位</option>
          <option value="true" ${sysNewMemberIdle === 'true' ? 'selected' : ''}>统计:强制参与</option>
          <option value="false" ${sysNewMemberIdle === 'false' ? 'selected' : ''}>统计:强制排除</option>
        </select>
        <button type="submit" class="btn btn-primary btn-sm" style="white-space:nowrap;">
          ${icon('plus', 14)} 添加
        </button>
      </form>

      ${
        sysMemberError
          ? `<div class="sys-error-box">${icon('alertTriangle', 14)} <span>${escapeHtml(sysMemberError)}</span></div>`
          : ''
      }

      <div class="sys-roster-toolbar">
        <div class="segmented">
          ${[
            { id: 'all', label: `全部 (${staffMembers.length})` },
            { id: 'active', label: `在职 (${activeMembers.length})` },
            { id: 'resigned', label: `已离职 (${resignedMembers.length})` },
          ]
            .map(
              (t) =>
                `<button type="button" class="seg-btn ${sysStatusFilter === t.id ? 'active' : ''}" data-action="sys-set-status-filter" data-status="${t.id}">${t.label}</button>`
            )
            .join('')}
        </div>

        <div class="search-box compact" style="min-width:220px;">
          <span class="search-ic">${icon('search', 13)}</span>
          <input id="sys-member-search" type="text" class="text-input compact" value="${escapeHtml(sysSearch)}" placeholder="搜姓名或职位..." autocomplete="off" />
        </div>
      </div>

      <div class="sys-role-filter-row">
        ${[
          { key: 'ALL', label: `全部职位` },
          ...staffRoles.map((r) => ({
            key: r.name,
            label: `${r.name} ${statusScoped.filter((m) => m.role === r.name).length}`,
          })),
          ...(unsetRoleCount > 0 || sysRoleFilter === '__UNSET__'
            ? [{ key: '__UNSET__', label: `未设置 ${unsetRoleCount}` }]
            : []),
        ]
          .map(
            (item) =>
              `<button type="button" class="sys-filter-chip ${sysRoleFilter === item.key ? 'active' : ''}" data-action="sys-set-role-filter" data-role="${escapeHtml(item.key)}">${escapeHtml(item.label)}</button>`
          )
          .join('')}
      </div>

      <div class="sys-table-wrap">
        <table class="sys-table">
          <thead>
            <tr>
              <th style="width:44px;">#</th>
              <th>员工</th>
              <th style="width:175px;">职位（即时保存）</th>
              <th style="width:175px;">空闲统计策略</th>
              <th style="width:118px;">状态</th>
              <th style="width:196px;text-align:right;">操作</th>
            </tr>
          </thead>
          <tbody>
            ${
              filteredMembers.length === 0
                ? `<tr><td colspan="6" class="sys-empty-cell">当前筛选条件下暂无员工记录</td></tr>`
                : filteredMembers
                    .map((m, idx) => {
                      const isResigned = m.status === 'resigned';
                      const taskRec = ownerTaskMap.get(m.name);
                      const effectiveIdle = resolveMemberIncludeInIdle(m, roleMap);
                      const roleDefaultIdle =
                        m.role && roleMap.has(m.role)
                          ? roleMap.get(m.role).includeInIdle !== false
                          : true;
                      const idleSelectVal =
                        m.includeInIdle === true
                          ? 'true'
                          : m.includeInIdle === false
                            ? 'false'
                            : 'follow';
                      const resignedDateStr = m.resignedAt ? String(m.resignedAt).slice(0, 10) : '';

                      return `
                        <tr class="${isResigned ? 'is-resigned-row' : ''}">
                          <td class="mono" style="color:var(--text-muted);font-size:12px;">${idx + 1}</td>
                          <td>
                            <div class="sys-member-cell">
                              ${renderAvatar(m.name, isResigned ? '' : effectiveIdle ? 'idle' : '', 'sm')}
                              <span class="sys-member-name">${escapeHtml(m.name)}</span>
                              ${
                                taskRec
                                  ? `<span class="sys-task-hint has-tasks mono">${taskRec.taskCount}项</span>`
                                  : `<span class="sys-task-hint">无任务</span>`
                              }
                            </div>
                          </td>
                          <td>
                            <select class="select-input sys-inline-select ${!m.role ? 'unset' : ''}" data-inline-role="true" data-member-id="${escapeHtml(m.id)}" aria-label="修改职位">
                              <option value="">未设置职位</option>
                              ${staffRoles
                                .map(
                                  (r) =>
                                    `<option value="${escapeHtml(r.name)}" ${m.role === r.name ? 'selected' : ''}>${escapeHtml(r.name)}</option>`
                                )
                                .join('')}
                            </select>
                          </td>
                          <td>
                            ${
                              isResigned
                                ? `<span style="font-size:12px;color:var(--text-muted);">离职不统计</span>`
                                : `<select class="select-input sys-inline-select ${effectiveIdle ? 'stat-on' : 'stat-off'}" data-inline-idle="true" data-member-id="${escapeHtml(m.id)}" aria-label="空闲统计策略">
                                    <option value="follow" ${idleSelectVal === 'follow' ? 'selected' : ''}>跟随职位 (${roleDefaultIdle ? '参与' : '排除'})</option>
                                    <option value="true" ${idleSelectVal === 'true' ? 'selected' : ''}>强制参与统计</option>
                                    <option value="false" ${idleSelectVal === 'false' ? 'selected' : ''}>强制排除统计</option>
                                  </select>`
                            }
                          </td>
                          <td>
                            ${
                              isResigned
                                ? `<div>
                                    <span class="badge badge-rose"><span class="status-dot dot-rose"></span>已离职</span>
                                    ${resignedDateStr ? `<div class="mono" style="font-size:10px;color:var(--text-muted);margin-top:2px;">${escapeHtml(resignedDateStr)}</div>` : ''}
                                  </div>`
                                : `<span class="badge badge-emerald"><span class="status-dot dot-emerald"></span>在职</span>`
                            }
                          </td>
                          <td style="text-align:right;">
                            <div class="sys-row-actions">
                              <button type="button" class="btn btn-ghost btn-xs" data-action="sys-open-edit-member" data-member-id="${escapeHtml(m.id)}">
                                改名
                              </button>
                              ${
                                isResigned
                                  ? `<button type="button" class="btn btn-emerald btn-xs" data-action="sys-toggle-member-status" data-member-id="${escapeHtml(m.id)}" data-next-status="active">
                                      恢复在职
                                    </button>`
                                  : `<button type="button" class="btn btn-amber btn-xs" data-action="sys-toggle-member-status" data-member-id="${escapeHtml(m.id)}" data-next-status="resigned">
                                      设为离职
                                    </button>`
                              }
                              <button type="button" class="btn btn-danger-ghost btn-xs" data-action="sys-open-delete-member" data-member-id="${escapeHtml(m.id)}">
                                删除
                              </button>
                            </div>
                          </td>
                        </tr>
                      `;
                    })
                    .join('')
            }
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function renderRolesSubTab({ staffRoles, activeMembers, resignedMembers, sysNewRoleName, sysRoleError }) {
  return `
    <section class="glass-panel sys-panel compact">
      <div class="sys-panel-head">
        <div>
          <h2 class="sys-panel-title">
            <span style="color:#a78bfa;">${icon('briefcase', 16)}</span>
            职位体系管理
          </h2>
          <p class="sys-panel-desc">
            修改职位名称自动同步更新名下员工；可单独控制每个职位是否默认参与「人员空闲雷达」统计
          </p>
        </div>

        <form id="sys-add-role-form" class="sys-add-role-form">
          <input id="sys-new-role-input" type="text" class="text-input compact" value="${escapeHtml(sysNewRoleName)}" placeholder="输入新职位（如：客户端开发）" autocomplete="off" />
          <button type="submit" class="btn btn-primary btn-sm">
            ${icon('plus', 14)} 新增职位
          </button>
        </form>
      </div>

      ${
        sysRoleError
          ? `<div class="sys-error-box">${icon('alertTriangle', 14)} <span>${escapeHtml(sysRoleError)}</span></div>`
          : ''
      }

      <div class="sys-role-grid">
        ${
          staffRoles.length === 0
            ? `<div style="grid-column:1/-1;text-align:center;padding:24px;color:var(--text-muted);font-size:13px;">暂无职位，请在上方新增</div>`
            : staffRoles
                .map((r) => {
                  const activeCnt = activeMembers.filter((m) => m.role === r.name).length;
                  const resignedCnt = resignedMembers.filter((m) => m.role === r.name).length;
                  const included = r.includeInIdle !== false;
                  const pillCls = getRoleBadgeClass(r.name);
                  return `
                    <div class="sys-role-card">
                      <div class="sys-role-card-top">
                        <div style="display:flex;align-items:center;gap:8px;min-width:0;">
                          <span class="role-pill ${pillCls}">${escapeHtml(r.name)}</span>
                          <span class="sys-role-cnt tabular">${activeCnt}人${resignedCnt > 0 ? ` (+${resignedCnt}离职)` : ''}</span>
                        </div>
                        <div class="sys-role-ops">
                          <button type="button" class="sys-icon-btn" data-action="sys-open-rename-role" data-role="${escapeHtml(r.name)}" title="重命名职位">
                            ${icon('edit', 13)}
                          </button>
                          <button type="button" class="sys-icon-btn danger" data-action="sys-open-delete-role" data-role="${escapeHtml(r.name)}" title="删除职位">
                            ${icon('trash', 13)}
                          </button>
                        </div>
                      </div>

                      <div class="sys-role-card-foot">
                        <span style="font-size:11.5px;color:var(--text-muted);">空闲统计</span>
                        <button type="button" class="sys-toggle-pill ${included ? 'on' : 'off'}" data-action="sys-toggle-role-idle" data-role="${escapeHtml(r.name)}" data-next-include="${included ? 'false' : 'true'}">
                          <span class="sys-toggle-dot"></span>
                          <span>${included ? '参与统计' : '排除统计'}</span>
                        </button>
                      </div>
                    </div>
                  `;
                })
                .join('')
        }
      </div>
    </section>
  `;
}

export function renderSystemDialog(dialog) {
  if (!dialog) return '';

  if (dialog.type === 'rename-role') {
    return `
      <div class="modal-card" style="max-width:460px;">
        <div class="kpi-glow" style="background:#6366f1;top:-60px;right:-60px;width:180px;height:180px;"></div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;position:relative;">
          <h3 style="margin:0;font-size:17px;font-weight:800;">重命名职位</h3>
          <button type="button" class="btn btn-ghost btn-sm" data-action="close-modal" style="padding:8px;min-width:36px;min-height:36px;">${icon('x', 16)}</button>
        </div>
        <p style="margin:8px 0 16px;font-size:12.5px;color:var(--text-muted);">修改后，当前所有「${escapeHtml(dialog.oldName)}」成员的职位会自动同步更新。</p>
        <form id="sys-dialog-form">
          <input id="sys-dialog-input" type="text" class="text-input" style="width:100%;padding:10px 13px;font-size:14px;" value="${escapeHtml(dialog.value || dialog.oldName)}" placeholder="请输入新职位名称" autocomplete="off" />
          ${dialog.error ? `<div class="sys-error-box" style="margin-top:10px;">${escapeHtml(dialog.error)}</div>` : ''}
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:18px;">
            <button type="button" class="btn btn-ghost" data-action="close-modal">取消</button>
            <button type="submit" class="btn btn-primary">确认保存</button>
          </div>
        </form>
      </div>
    `;
  }

  if (dialog.type === 'edit-member') {
    return `
      <div class="modal-card" style="max-width:460px;">
        <div class="kpi-glow" style="background:#06b6d4;top:-60px;right:-60px;width:180px;height:180px;"></div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;position:relative;">
          <h3 style="margin:0;font-size:17px;font-weight:800;">修改员工姓名</h3>
          <button type="button" class="btn btn-ghost btn-sm" data-action="close-modal" style="padding:8px;min-width:36px;min-height:36px;">${icon('x', 16)}</button>
        </div>
        <p style="margin:8px 0 16px;font-size:12.5px;color:var(--text-muted);">请确保与 DMP 导出的 Excel「负责人」姓名一致，以便自动匹配排期。</p>
        <form id="sys-dialog-form">
          <input id="sys-dialog-input" type="text" class="text-input" style="width:100%;padding:10px 13px;font-size:14px;" value="${escapeHtml(dialog.value || dialog.oldName)}" placeholder="请输入员工姓名" autocomplete="off" />
          ${dialog.error ? `<div class="sys-error-box" style="margin-top:10px;">${escapeHtml(dialog.error)}</div>` : ''}
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:18px;">
            <button type="button" class="btn btn-ghost" data-action="close-modal">取消</button>
            <button type="submit" class="btn btn-primary">确认修改</button>
          </div>
        </form>
      </div>
    `;
  }

  if (dialog.type === 'delete-role') {
    return `
      <div class="modal-card" style="max-width:460px;">
        <div class="kpi-glow" style="background:#f43f5e;top:-60px;right:-60px;width:180px;height:180px;"></div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;position:relative;">
          <h3 style="margin:0;font-size:17px;font-weight:800;">确认删除职位</h3>
          <button type="button" class="btn btn-ghost btn-sm" data-action="close-modal" style="padding:8px;min-width:36px;min-height:36px;">${icon('x', 16)}</button>
        </div>
        <p style="margin:12px 0 0;font-size:13.5px;line-height:1.6;color:var(--text-secondary);">
          ${
            dialog.usedCount > 0
              ? `当前有 <strong style="color:#fb7185;">${dialog.usedCount}</strong> 位员工的职位为「<strong>${escapeHtml(dialog.roleName)}</strong>」，删除后这些员工的职位将重置为「未设置职位」，确定继续吗？`
              : `确定要删除职位「<strong>${escapeHtml(dialog.roleName)}</strong>」吗？`
          }
        </p>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:20px;">
          <button type="button" class="btn btn-ghost" data-action="close-modal">取消</button>
          <button type="button" class="btn btn-danger" data-action="sys-confirm-delete-role" data-role="${escapeHtml(dialog.roleName)}">确认删除</button>
        </div>
      </div>
    `;
  }

  if (dialog.type === 'delete-member') {
    return `
      <div class="modal-card" style="max-width:460px;">
        <div class="kpi-glow" style="background:#f43f5e;top:-60px;right:-60px;width:180px;height:180px;"></div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;position:relative;">
          <h3 style="margin:0;font-size:17px;font-weight:800;">确认删除员工</h3>
          <button type="button" class="btn btn-ghost btn-sm" data-action="close-modal" style="padding:8px;min-width:36px;min-height:36px;">${icon('x', 16)}</button>
        </div>
        <p style="margin:12px 0 0;font-size:13.5px;line-height:1.6;color:var(--text-secondary);">
          确定要从花名册中永久删除「<strong>${escapeHtml(dialog.memberName)}</strong>」吗？<br/>
          <span style="font-size:12px;color:var(--text-muted);">删除后，如果导入的 Excel 中仍包含该人任务，系统会因匹配不到名单而将其视同离职。如需保留记录，建议使用「设为离职」。</span>
        </p>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:20px;">
          <button type="button" class="btn btn-ghost" data-action="close-modal">取消</button>
          <button type="button" class="btn btn-danger" data-action="sys-confirm-delete-member" data-member-id="${escapeHtml(dialog.memberId)}">确认永久删除</button>
        </div>
      </div>
    `;
  }

  return '';
}
