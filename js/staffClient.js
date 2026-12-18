// Frontend API client for System Management (Members & Roles)
// Syncs with server.mjs local JSON endpoints (/api/...) and gracefully falls back to localStorage if API is unavailable.

const LS_KEY = 'dmp_task_analysis_staff_v1';

const FALLBACK_ROLES = [
  { name: '后端开发', includeInIdle: true },
  { name: '前端开发', includeInIdle: true },
  { name: '应用测试', includeInIdle: true },
  { name: '用户体验设计', includeInIdle: true },
  { name: '运维', includeInIdle: true },
  { name: '架构', includeInIdle: true },
  { name: '产品经理', includeInIdle: false },
  { name: '经理', includeInIdle: false },
];

const FALLBACK_MEMBERS = [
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
].map((m) => ({
  ...m,
  status: 'active',
  includeInIdle: null,
  resignedAt: null,
}));

function loadLocalFallback() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.roles) && Array.isArray(parsed.members)) {
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  const init = {
    roles: FALLBACK_ROLES.map((r) => ({ ...r })),
    members: FALLBACK_MEMBERS.map((m) => ({ ...m })),
  };
  saveLocalFallback(init);
  return init;
}

function saveLocalFallback(data) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify({ roles: data.roles, members: data.members }));
  } catch {
    // ignore
  }
}

async function requestJson(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    throw new Error(`服务返回异常 (${res.status})`);
  }
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `请求失败 (${res.status})`);
  }
  return data;
}

export async function fetchStaffDirectory() {
  try {
    const data = await requestJson('/api/system/staff');
    saveLocalFallback(data);
    return {
      storageMode: 'local-json',
      membersFile: data.membersFile || 'data/members.json',
      rolesFile: data.rolesFile || 'data/roles.json',
      roles: data.roles || [],
      members: data.members || [],
    };
  } catch {
    const fallback = loadLocalFallback();
    return {
      storageMode: 'browser-fallback',
      membersFile: '浏览器本地缓存 (未连接本地服务)',
      rolesFile: '浏览器本地缓存',
      roles: fallback.roles,
      members: fallback.members,
    };
  }
}

export async function apiCreateRole(payload) {
  const data = await requestJson('/api/roles', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  saveLocalFallback(data);
  return data;
}

export async function apiUpdateRole(payload) {
  const data = await requestJson('/api/roles', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  saveLocalFallback(data);
  return data;
}

export async function apiDeleteRole(name) {
  const data = await requestJson(`/api/roles/${encodeURIComponent(name)}`, {
    method: 'DELETE',
  });
  saveLocalFallback(data);
  return data;
}

export async function apiCreateMember(payload) {
  const data = await requestJson('/api/members', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  saveLocalFallback({ roles: loadLocalFallback().roles, members: data.members });
  return data;
}

export async function apiBatchCreateMembers(members) {
  const data = await requestJson('/api/members/batch', {
    method: 'POST',
    body: JSON.stringify({ members }),
  });
  saveLocalFallback({ roles: loadLocalFallback().roles, members: data.members });
  return data;
}

export async function apiUpdateMember(id, payload) {
  const data = await requestJson(`/api/members/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  saveLocalFallback({ roles: loadLocalFallback().roles, members: data.members });
  return data;
}

export async function apiDeleteMember(id) {
  const data = await requestJson(`/api/members/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  saveLocalFallback({ roles: loadLocalFallback().roles, members: data.members });
  return data;
}
