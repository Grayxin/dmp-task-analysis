import { icon } from './icons.js';

export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const AVATAR_GRADIENTS = [
  'linear-gradient(135deg, #6366f1, #8b5cf6, #9333ea)',
  'linear-gradient(135deg, #06b6d4, #0ea5e9, #2563eb)',
  'linear-gradient(135deg, #10b981, #14b8a6, #0891b2)',
  'linear-gradient(135deg, #d946ef, #ec4899, #e11d48)',
  'linear-gradient(135deg, #f59e0b, #f97316, #f43f5e)',
  'linear-gradient(135deg, #3b82f6, #6366f1, #7c3aed)',
  'linear-gradient(135deg, #14b8a6, #10b981, #16a34a)',
];

function hashName(name) {
  let h = 0;
  for (let i = 0; i < name.length; i++) {
    h = (h * 31 + name.charCodeAt(i)) >>> 0;
  }
  return h;
}

export function getInitials(name) {
  const clean = String(name || '').replace(/_已离职/g, '').trim();
  if (!clean) return '?';
  if (/[\u4e00-\u9fa5]/.test(clean)) return clean.slice(-2);
  return clean.slice(0, 2).toUpperCase();
}

export function renderAvatar(name, status, size = '') {
  const bg = AVATAR_GRADIENTS[hashName(name) % AVATAR_GRADIENTS.length];
  const dot = status ? `<span class="avatar-dot ${status}"></span>` : '';
  return `
    <span class="avatar-wrap">
      <span class="avatar-box ${size}" style="background:${bg}">${escapeHtml(getInitials(name))}</span>
      ${dot}
    </span>
  `;
}

export function getStatusBadgeClass(status) {
  if (status === '进行中') return 'badge-cyan';
  if (status === '计划') return 'badge-violet';
  if (status === '已完成') return 'badge-emerald';
  return 'badge-indigo';
}

export function getRoleBadgeClass(role) {
  const map = {
    后端开发: 'role-pill-indigo',
    前端开发: 'role-pill-cyan',
    应用测试: 'role-pill-emerald',
    产品经理: 'role-pill-violet',
    用户体验设计: 'role-pill-pink',
    经理: 'role-pill-amber',
    运维: 'role-pill-teal',
    架构: 'role-pill-blue',
  };
  return map[role] || 'role-pill-slate';
}

export function renderRoleBadge(role, compact = false) {
  if (!role) return '';
  const cls = getRoleBadgeClass(role);
  return `<span class="role-pill ${cls} ${compact ? 'compact' : ''}">${escapeHtml(role)}</span>`;
}

export function renderResignedBadge(person) {
  if (!person || !person.isResigned) return '';
  if (person.matchStatus === 'unmatched') {
    return `<span class="badge badge-rose" title="导入数据中未在人员库匹配到，按规则视同已离职">未在名单·离职</span>`;
  }
  return `<span class="badge badge-rose">已离职</span>`;
}

export function renderMiniTaskButton(task) {
  const dateText =
    task.startDate && task.endDate
      ? `${task.startDate.slice(5)} → ${task.endDate.slice(5)}`
      : task.endDate
        ? `截止 ${task.endDate.slice(5)}`
        : '未填写排期日期';
  const badgeCls = getStatusBadgeClass(task.status);

  return `
    <button type="button" class="mini-task-btn" data-action="open-task" data-task-id="${escapeHtml(task.id)}">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
        <span class="mini-task-title truncate">${escapeHtml(task.name)}</span>
        <span class="badge ${badgeCls}" style="font-size:10px;padding:1px 7px;">${escapeHtml(task.status)}</span>
      </div>
      <div class="mini-task-meta">
        <span class="mono">${escapeHtml(dateText)}</span>
        <span class="truncate" style="max-width:160px;">${escapeHtml(task.project || task.team || '-')}</span>
      </div>
    </button>
  `;
}

export function renderTaskModalContent(task) {
  const badgeCls = getStatusBadgeClass(task.status);
  return `
    <div class="modal-card" data-modal-content="true">
      <div class="kpi-glow" style="background:#6366f1;top:-60px;right:-60px;width:200px;height:200px;"></div>
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:14px;position:relative;">
        <div>
          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:7px;margin-bottom:8px;">
            <span class="badge badge-indigo mono">${icon('hash', 12)} ${escapeHtml(task.taskCode || '序号 ' + task.seq)}</span>
            <span class="badge ${badgeCls}">${escapeHtml(task.status)}</span>
            ${
              task.isPublicRoutine
                ? `<span class="badge badge-amber">${icon('sparkles', 12)} 常驻/公共 · ${escapeHtml(task.publicReason || '')}</span>`
                : ''
            }
          </div>
          <h3 style="margin:0;font-size:18px;font-weight:800;line-height:1.4;">${escapeHtml(task.name)}</h3>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" data-action="close-modal" aria-label="关闭弹窗" style="padding:8px;min-width:36px;min-height:36px;position:relative;z-index:10;flex-shrink:0;">
          ${icon('x', 18)}
        </button>
      </div>

      <div class="modal-grid">
        <div class="modal-field">
          <div class="modal-field-lbl">${icon('user', 13)} 负责人</div>
          <div class="modal-field-val" style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <span>${escapeHtml(task.owner || '未分配')}</span>
            ${
              task.owner
                ? `<button type="button" class="link-btn" data-action="inspect-person-from-modal" data-person="${escapeHtml(task.owner)}">查询此人 →</button>`
                : ''
            }
          </div>
        </div>

        <div class="modal-field">
          <div class="modal-field-lbl">${icon('calendar', 13)} 预计排期时间</div>
          <div class="modal-field-val mono">
            ${escapeHtml(task.startDate || '未填开始')} → ${escapeHtml(task.endDate || '未填结束')}
            ${task.durationDays !== null ? `<span class="badge badge-cyan" style="margin-left:6px;">${task.durationDays}天</span>` : ''}
          </div>
        </div>

        <div class="modal-field">
          <div class="modal-field-lbl">${icon('folder', 13)} 所属项目 / 产品</div>
          <div class="modal-field-val">${escapeHtml(task.project || '-')}${task.product ? ` · ${escapeHtml(task.product)}` : ''}</div>
        </div>

        <div class="modal-field">
          <div class="modal-field-lbl">${icon('layers', 13)} 任务类型 / 计划人天</div>
          <div class="modal-field-val">
            ${escapeHtml(task.type || '-')}
            ${task.plannedDays !== null ? `<span class="badge badge-emerald mono" style="margin-left:6px;">${task.plannedDays} 人天</span>` : ''}
          </div>
        </div>

        ${
          task.participants
            ? `<div class="modal-field">
                <div class="modal-field-lbl">${icon('users', 13)} 参与人</div>
                <div class="modal-field-val">${escapeHtml(task.participants)}</div>
              </div>`
            : ''
        }

        <div class="modal-field">
          <div class="modal-field-lbl">${icon('clock', 13)} 项目组 / 创建时间</div>
          <div class="modal-field-val" style="font-size:12.5px;">
            ${escapeHtml(task.team || '-')}
            ${task.createdAt ? `<div class="mono" style="font-size:11px;color:var(--text-muted);margin-top:2px;">${escapeHtml(task.createdAt)}</div>` : ''}
          </div>
        </div>
      </div>

      ${
        task.remark
          ? `<div style="margin-top:14px;padding:13px 15px;border-radius:14px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.28);font-size:13px;">
              <div style="font-size:11.5px;font-weight:700;color:#f59e0b;margin-bottom:4px;">备注说明</div>
              <div>${escapeHtml(task.remark)}</div>
            </div>`
          : ''
      }
    </div>
  `;
}
