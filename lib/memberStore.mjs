import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.join(__dirname, '..', 'data');
export const MEMBERS_FILE = path.join(DATA_DIR, 'members.json');
export const ROLES_FILE = path.join(DATA_DIR, 'roles.json');

export const DEFAULT_ROLES = [
  { name: '后端开发', includeInIdle: true },
  { name: '前端开发', includeInIdle: true },
  { name: '应用测试', includeInIdle: true },
  { name: '用户体验设计', includeInIdle: true },
  { name: '运维', includeInIdle: true },
  { name: '架构', includeInIdle: true },
  { name: '产品经理', includeInIdle: false },
  { name: '经理', includeInIdle: false },
];

export const INITIAL_MEMBERS = [
  { id: 'mem-001', name: '周鑫', role: '后端开发' },
  { id: 'mem-002', name: '张进', role: '经理' },
  { id: 'mem-003', name: '曹家兴', role: '架构' },
  { id: 'mem-004', name: '詹惠英', role: '应用测试' },
  { id: 'mem-005', name: '赵刚', role: '应用测试' },
  { id: 'mem-006', name: '吕沛嵘', role: '后端开发' },
  { id: 'mem-007', name: '姚政航', role: '后端开发' },
  { id: 'mem-008', name: '丁攀文', role: '运维' },
  { id: 'mem-009', name: '吴家琪', role: '前端开发' },
  { id: 'mem-010', name: '郭翠萍', role: '应用测试' },
  { id: 'mem-011', name: '曾文苑', role: '前端开发' },
  { id: 'mem-012', name: '郭晓琴', role: '前端开发' },
  { id: 'mem-013', name: '王志明', role: '前端开发' },
  { id: 'mem-014', name: '刘建菊', role: '前端开发' },
  { id: 'mem-015', name: '詹皓文', role: '经理' },
  { id: 'mem-016', name: '古映威', role: '前端开发' },
  { id: 'mem-017', name: '戴升球', role: '前端开发' },
  { id: 'mem-018', name: '李刚', role: '后端开发' },
  { id: 'mem-019', name: '李静', role: '应用测试' },
  { id: 'mem-020', name: '欧子豪', role: '产品经理' },
  { id: 'mem-021', name: '陈滢', role: '产品经理' },
  { id: 'mem-022', name: '谭义', role: '后端开发' },
  { id: 'mem-023', name: '方立圆', role: '产品经理' },
  { id: 'mem-024', name: '李瑞文', role: '产品经理' },
  { id: 'mem-025', name: '罗永宝', role: '产品经理' },
  { id: 'mem-026', name: '许文捷', role: '后端开发' },
  { id: 'mem-027', name: '张云星', role: '经理' },
  { id: 'mem-028', name: '卞璐', role: '经理' },
  { id: 'mem-029', name: '李敏', role: '用户体验设计' },
  { id: 'mem-030', name: '傅文浩', role: '应用测试' },
  { id: 'mem-031', name: '王仲欢', role: '应用测试' },
  { id: 'mem-032', name: '陈香', role: '应用测试' },
];

function buildInitialMembers() {
  const now = new Date().toISOString();
  return INITIAL_MEMBERS.map((m) => ({
    id: m.id,
    name: m.name,
    role: m.role,
    status: 'active',
    includeInIdle: null,
    resignedAt: null,
    createdAt: now,
    updatedAt: now,
  }));
}

function normalizeRoleItem(item) {
  if (typeof item === 'string') {
    const name = item.trim();
    if (!name) return null;
    const def = DEFAULT_ROLES.find((d) => d.name === name);
    return { name, includeInIdle: def ? def.includeInIdle : true };
  }
  if (!item || typeof item !== 'object') return null;
  const name = String(item.name || '').trim();
  if (!name) return null;
  return {
    name,
    includeInIdle: item.includeInIdle !== false,
  };
}

function normalizeMemberItem(item) {
  if (!item || typeof item !== 'object') return null;
  const name = String(item.name || '').trim();
  if (!name) return null;
  const now = new Date().toISOString();
  const status = item.status === 'resigned' ? 'resigned' : 'active';
  let includeInIdle = null;
  if (item.includeInIdle === true) includeInIdle = true;
  else if (item.includeInIdle === false) includeInIdle = false;
  return {
    id: String(item.id || genId()),
    name,
    role: String(item.role || '').trim(),
    status,
    includeInIdle,
    resignedAt: status === 'resigned' ? item.resignedAt || now : null,
    createdAt: item.createdAt || now,
    updatedAt: item.updatedAt || now,
  };
}

export function ensureStore() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(ROLES_FILE)) {
    fs.writeFileSync(ROLES_FILE, JSON.stringify(DEFAULT_ROLES, null, 2), 'utf8');
  }
  if (!fs.existsSync(MEMBERS_FILE)) {
    fs.writeFileSync(MEMBERS_FILE, JSON.stringify(buildInitialMembers(), null, 2), 'utf8');
  }
}

export function readRoles() {
  ensureStore();
  try {
    const raw = fs.readFileSync(ROLES_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_ROLES.map((r) => ({ ...r }));
    const seen = new Set();
    const list = [];
    for (const item of parsed) {
      const norm = normalizeRoleItem(item);
      if (norm && !seen.has(norm.name)) {
        seen.add(norm.name);
        list.push(norm);
      }
    }
    return list;
  } catch (err) {
    console.error('Failed to read roles.json:', err);
    return DEFAULT_ROLES.map((r) => ({ ...r }));
  }
}

export function writeRoles(roles) {
  ensureStore();
  const seen = new Set();
  const cleaned = [];
  for (const item of roles) {
    const norm = normalizeRoleItem(item);
    if (norm && !seen.has(norm.name)) {
      seen.add(norm.name);
      cleaned.push(norm);
    }
  }
  fs.writeFileSync(ROLES_FILE, JSON.stringify(cleaned, null, 2), 'utf8');
  return cleaned;
}

export function readMembers() {
  ensureStore();
  try {
    const raw = fs.readFileSync(MEMBERS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeMemberItem).filter(Boolean);
  } catch (err) {
    console.error('Failed to read members.json:', err);
    return [];
  }
}

export function writeMembers(list) {
  ensureStore();
  const cleaned = list.map(normalizeMemberItem).filter(Boolean);
  fs.writeFileSync(MEMBERS_FILE, JSON.stringify(cleaned, null, 2), 'utf8');
  return cleaned;
}

function genId() {
  return `mem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function validateRoleName(role) {
  const r = String(role || '').trim();
  if (!r) return '';
  const roles = readRoles();
  if (!roles.some((item) => item.name === r)) {
    throw new Error(`职位「${r}」不存在，请先在职位管理中添加或选择已有职位`);
  }
  return r;
}

function parseIncludeInIdle(val) {
  if (val === null || val === undefined || val === '' || val === 'follow') return null;
  if (val === true || val === 'true') return true;
  if (val === false || val === 'false') return false;
  return null;
}

// ============================================================
// Role CRUD
// ============================================================
export function addRole(payload) {
  const name = String(typeof payload === 'string' ? payload : payload?.name || '').trim();
  const includeInIdle =
    typeof payload === 'object' && payload !== null ? payload.includeInIdle !== false : true;

  if (!name) throw new Error('请输入职位名称');
  if (name.length > 30) throw new Error('职位名称不能超过 30 个字');

  const roles = readRoles();
  if (roles.some((r) => r.name === name)) {
    throw new Error(`职位「${name}」已存在`);
  }
  roles.push({ name, includeInIdle });
  return writeRoles(roles);
}

export function updateRole(payload) {
  const oldName = String(payload?.oldName || payload?.name || '').trim();
  if (!oldName) throw new Error('请指定要修改的职位名称');

  const roles = readRoles();
  const idx = roles.findIndex((r) => r.name === oldName);
  if (idx === -1) throw new Error(`职位「${oldName}」不存在`);

  const hasNewName = payload?.newName !== undefined;
  const newName = hasNewName ? String(payload.newName || '').trim() : oldName;
  if (!newName) throw new Error('新职位名称不能为空');
  if (newName.length > 30) throw new Error('职位名称不能超过 30 个字');

  if (newName !== oldName && roles.some((r) => r.name === newName)) {
    throw new Error(`职位「${newName}」已存在`);
  }

  const nextInclude =
    payload?.includeInIdle !== undefined ? Boolean(payload.includeInIdle) : roles[idx].includeInIdle;

  roles[idx] = { name: newName, includeInIdle: nextInclude };
  const nextRoles = writeRoles(roles);

  let members = readMembers();
  if (newName !== oldName) {
    const now = new Date().toISOString();
    let changed = false;
    for (const m of members) {
      if (m.role === oldName) {
        m.role = newName;
        m.updatedAt = now;
        changed = true;
      }
    }
    if (changed) members = writeMembers(members);
  }

  return { roles: nextRoles, members };
}

export function deleteRole(name) {
  const clean = String(name || '').trim();
  const roles = readRoles();
  if (!roles.some((r) => r.name === clean)) return null;

  const nextRoles = writeRoles(roles.filter((r) => r.name !== clean));

  let members = readMembers();
  const now = new Date().toISOString();
  let changed = false;
  for (const m of members) {
    if (m.role === clean) {
      m.role = '';
      m.updatedAt = now;
      changed = true;
    }
  }
  if (changed) members = writeMembers(members);

  return { roles: nextRoles, members };
}

// ============================================================
// Member CRUD
// ============================================================
export function createMember(payload) {
  const name = String(payload?.name || '').trim();
  if (!name) throw new Error('请输入员工姓名');
  if (name.length > 40) throw new Error('员工姓名不能超过 40 个字');

  const role = validateRoleName(payload?.role);
  const status = payload?.status === 'resigned' ? 'resigned' : 'active';
  const includeInIdle = parseIncludeInIdle(payload?.includeInIdle);

  const list = readMembers();
  if (list.some((m) => m.name === name)) {
    throw new Error(`员工「${name}」已存在，请勿重复添加`);
  }

  const now = new Date().toISOString();
  const created = {
    id: genId(),
    name,
    role,
    status,
    includeInIdle,
    resignedAt: status === 'resigned' ? now : null,
    createdAt: now,
    updatedAt: now,
  };
  list.push(created);
  const members = writeMembers(list);
  return { member: created, members };
}

export function batchCreateMembers(items) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('请提供要添加的员工列表');
  }
  const list = readMembers();
  const existingNames = new Set(list.map((m) => m.name));
  const roles = readRoles();
  const roleSet = new Set(roles.map((r) => r.name));
  const now = new Date().toISOString();
  const added = [];

  for (const raw of items) {
    const name = String(raw?.name || '').trim();
    if (!name || existingNames.has(name)) continue;
    const role = String(raw?.role || '').trim();
    const safeRole = role && roleSet.has(role) ? role : '';
    const status = raw?.status === 'resigned' ? 'resigned' : 'active';
    const created = {
      id: genId(),
      name,
      role: safeRole,
      status,
      includeInIdle: parseIncludeInIdle(raw?.includeInIdle),
      resignedAt: status === 'resigned' ? now : null,
      createdAt: now,
      updatedAt: now,
    };
    list.push(created);
    existingNames.add(name);
    added.push(created);
  }

  const members = added.length > 0 ? writeMembers(list) : list;
  return { added, members };
}

export function updateMember(id, payload) {
  const list = readMembers();
  const idx = list.findIndex((m) => m.id === id);
  if (idx === -1) return null;

  const existing = list[idx];
  const nextName = payload?.name !== undefined ? String(payload.name || '').trim() : existing.name;
  if (!nextName) throw new Error('员工姓名不能为空');
  if (nextName.length > 40) throw new Error('员工姓名不能超过 40 个字');
  if (list.some((m, i) => i !== idx && m.name === nextName)) {
    throw new Error(`员工「${nextName}」已存在`);
  }

  const nextRole = payload?.role !== undefined ? validateRoleName(payload.role) : existing.role;
  const nextStatus =
    payload?.status !== undefined
      ? payload.status === 'resigned'
        ? 'resigned'
        : 'active'
      : existing.status;

  const nextIncludeInIdle =
    payload?.includeInIdle !== undefined
      ? parseIncludeInIdle(payload.includeInIdle)
      : existing.includeInIdle;

  const now = new Date().toISOString();
  let nextResignedAt = existing.resignedAt;
  if (nextStatus === 'resigned' && existing.status !== 'resigned') {
    nextResignedAt = now;
  } else if (nextStatus === 'active') {
    nextResignedAt = null;
  }

  const updated = {
    ...existing,
    name: nextName,
    role: nextRole,
    status: nextStatus,
    includeInIdle: nextIncludeInIdle,
    resignedAt: nextResignedAt,
    updatedAt: now,
  };
  list[idx] = updated;
  const members = writeMembers(list);
  return { member: updated, members };
}

export function deleteMember(id) {
  const list = readMembers();
  const next = list.filter((m) => m.id !== id);
  if (next.length === list.length) return null;
  const members = writeMembers(next);
  return { members };
}
