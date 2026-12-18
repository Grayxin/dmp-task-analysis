import { addDays, diffDays } from './dateUtils.js';

export function isResignedPerson(name) {
  return /已离职/i.test(String(name || ''));
}

export function isInvalidStatus(status) {
  return status === '已失效' || status === '已取消' || status === '作废';
}

export function isCompletedStatus(status) {
  return status === '已完成' || status === '已关闭';
}

export function resolveMemberIncludeInIdle(member, roleMap) {
  if (!member || member.status === 'resigned') return false;
  if (member.includeInIdle === true) return true;
  if (member.includeInIdle === false) return false;
  if (member.role && roleMap && roleMap.has(member.role)) {
    return roleMap.get(member.role).includeInIdle !== false;
  }
  return true;
}

export function analyzeTasks(tasks, options) {
  const {
    refDate,
    ignorePublicRoutine,
    hideResigned,
    countUndatedInProgressAsBusy,
    excludeNonIdleStat = true,
    productFilter = 'ALL',
    projectFilter = 'ALL',
    roleFilter = 'ALL',
    staffMembers = null,
    staffRoles = null,
  } = options;

  const hasDirectory = Array.isArray(staffMembers);
  const memberByName = new Map();
  if (hasDirectory) {
    for (const m of staffMembers) {
      const key = String(m.name || '').trim();
      if (key) memberByName.set(key, m);
    }
  }

  const roleMap = new Map();
  if (Array.isArray(staffRoles)) {
    for (const r of staffRoles) {
      if (r && r.name) roleMap.set(r.name, r);
    }
  }

  // Collect global unmatched Excel owners & per-owner total task counts across the entire imported file
  const ownerTaskSummaryAll = new Map();
  for (const t of tasks) {
    const owner = String(t.owner || '').trim();
    if (!owner) continue;
    let rec = ownerTaskSummaryAll.get(owner);
    if (!rec) {
      rec = { name: owner, taskCount: 0, products: new Set(), projects: new Set() };
      ownerTaskSummaryAll.set(owner, rec);
    }
    rec.taskCount++;
    if (t.product) rec.products.add(t.product);
    if (t.project) rec.projects.add(t.project);
  }

  const unmatchedOwners = [];
  if (hasDirectory) {
    for (const rec of ownerTaskSummaryAll.values()) {
      if (!memberByName.has(rec.name)) {
        unmatchedOwners.push({
          name: rec.name,
          taskCount: rec.taskCount,
          products: Array.from(rec.products),
          projects: Array.from(rec.projects),
          looksLikeResigned: isResignedPerson(rec.name),
        });
      }
    }
    unmatchedOwners.sort((a, b) => {
      if (a.looksLikeResigned !== b.looksLikeResigned) {
        return a.looksLikeResigned ? 1 : -1;
      }
      if (b.taskCount !== a.taskCount) return b.taskCount - a.taskCount;
      return a.name.localeCompare(b.name, 'zh-CN');
    });
  }

  const productSet = new Set();
  const projectSet = new Set();

  for (const t of tasks) {
    if (t.product) productSet.add(t.product);
  }

  // Cascade available projects based on selected product
  for (const t of tasks) {
    if (productFilter && productFilter !== 'ALL' && t.product !== productFilter) continue;
    if (t.project) projectSet.add(t.project);
  }

  const filteredTasks = tasks.filter((t) => {
    if (productFilter && productFilter !== 'ALL' && t.product !== productFilter) return false;
    if (projectFilter && projectFilter !== 'ALL' && t.project !== projectFilter) return false;
    return true;
  });

  const byOwner = new Map();
  const unassignedTasks = [];

  let scheduledTaskCount = 0;
  let undatedTaskCount = 0;
  let publicRoutineCount = 0;

  for (const t of filteredTasks) {
    if (t.isPublicRoutine) publicRoutineCount++;
    if (t.hasScheduleRange) {
      scheduledTaskCount++;
    } else {
      undatedTaskCount++;
    }

    const owner = String(t.owner || '').trim();
    if (!owner) {
      if (!isInvalidStatus(t.status)) unassignedTasks.push(t);
      continue;
    }

    const list = byOwner.get(owner) || [];
    list.push(t);
    byOwner.set(owner, list);
  }

  // Include active roster members with 0 tasks when viewing ALL products & ALL projects
  const isGlobalScope =
    (!productFilter || productFilter === 'ALL') && (!projectFilter || projectFilter === 'ALL');
  if (hasDirectory && isGlobalScope) {
    for (const m of staffMembers) {
      const name = String(m.name || '').trim();
      if (!name || m.status === 'resigned') continue;
      if (!byOwner.has(name)) {
        byOwner.set(name, []);
      }
    }
  }

  const soonThreshold = addDays(refDate, 1);
  const people = [];
  let resignedOrUnmatchedCount = 0;
  let excludedByStatConfigCount = 0;

  const isExplicitRoleSelected = roleFilter && roleFilter !== 'ALL' && roleFilter !== '__UNSET__';

  for (const [owner, ownerTasks] of byOwner.entries()) {
    const member = hasDirectory ? memberByName.get(owner) || null : null;
    let matchStatus = 'active';
    let resigned = false;
    let role = '';
    let includeInIdle = true;

    if (hasDirectory) {
      if (!member) {
        matchStatus = 'unmatched';
        resigned = true;
        role = '';
        includeInIdle = false;
      } else if (member.status === 'resigned') {
        matchStatus = 'resigned';
        resigned = true;
        role = member.role || '';
        includeInIdle = false;
      } else {
        matchStatus = 'active';
        resigned = false;
        role = member.role || '';
        includeInIdle = resolveMemberIncludeInIdle(member, roleMap);
      }
    } else {
      resigned = isResignedPerson(owner);
      matchStatus = resigned ? 'resigned' : 'active';
    }

    if (resigned) {
      resignedOrUnmatchedCount++;
      if (hideResigned) continue;
    } else if (excludeNonIdleStat && !includeInIdle && !isExplicitRoleSelected) {
      excludedByStatConfigCount++;
      continue;
    }

    if (roleFilter === '__UNSET__' && role) continue;
    if (isExplicitRoleSelected && role !== roleFilter) continue;

    const noExcelRecord = ownerTasks.length === 0;
    const validTasks = ownerTasks.filter((t) => !isInvalidStatus(t.status));
    const teams = Array.from(new Set(validTasks.map((t) => t.team).filter(Boolean)));
    const products = Array.from(new Set(validTasks.map((t) => t.product).filter(Boolean)));
    const projects = Array.from(new Set(validTasks.map((t) => t.project).filter(Boolean)));

    const activeDatedTasks = [];
    const activeUndatedTasks = [];
    const upcomingTasks = [];
    const unscheduledPlannedTasks = [];
    const expiredActiveTasks = [];
    const completedTasks = [];
    const ignoredPublicTasks = [];

    for (const t of validTasks) {
      if (isCompletedStatus(t.status)) {
        completedTasks.push(t);
        continue;
      }
      if (ignorePublicRoutine && t.isPublicRoutine) {
        ignoredPublicTasks.push(t);
        continue;
      }

      if (t.endDate && t.endDate < refDate) {
        expiredActiveTasks.push(t);
      } else if (t.startDate && t.endDate) {
        if (t.startDate > refDate) {
          upcomingTasks.push(t);
        } else {
          activeDatedTasks.push(t);
        }
      } else if (t.status === '进行中') {
        activeUndatedTasks.push(t);
      } else {
        unscheduledPlannedTasks.push(t);
      }
    }

    activeDatedTasks.sort((a, b) => (a.endDate || '').localeCompare(b.endDate || ''));
    upcomingTasks.sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''));

    const currentTasksEnd = activeDatedTasks.at(-1)?.endDate || null;
    let busyUntil = currentTasksEnd;
    for (const t of upcomingTasks) {
      if (!busyUntil || t.endDate > busyUntil) {
        busyUntil = t.endDate;
      }
    }

    const nextTaskStart = upcomingTasks.length > 0 ? upcomingTasks[0].startDate : null;

    const pastCandidates = [...completedTasks, ...expiredActiveTasks].filter(
      (t) => t.endDate && !(ignorePublicRoutine && t.isPublicRoutine)
    );
    pastCandidates.sort((a, b) => (b.endDate || '').localeCompare(a.endDate || ''));
    const lastPastTask = pastCandidates[0] || null;
    const lastEndDate = lastPastTask ? lastPastTask.endDate : null;
    const lastTaskName = lastPastTask ? lastPastTask.name : null;

    const isOccupiedByDated = activeDatedTasks.length > 0;
    const isOccupiedByUndated =
      countUndatedInProgressAsBusy && activeUndatedTasks.length > 0;
    const scheduledCount = activeDatedTasks.length + upcomingTasks.length;
    const scheduleSummary = `已排期 ${scheduledCount} 项（当日 ${activeDatedTasks.length} 项，未来 ${upcomingTasks.length} 项）`;

    let availability;
    let statusReason;
    let idleDays = null;
    let daysRemaining = null;

    if (!isOccupiedByDated && !isOccupiedByUndated) {
      availability = 'idle';
      if (noExcelRecord) {
        statusReason = '在职人员 · 当前任务表中暂无分配记录';
      } else if (lastEndDate && lastEndDate < refDate) {
        idleDays = diffDays(lastEndDate, refDate);
        statusReason =
          expiredActiveTasks.length > 0
            ? `原排期已于 ${lastEndDate.slice(5)} 结束（已过 ${idleDays} 天）`
            : `上项任务已于 ${lastEndDate.slice(5)} 结束（已空闲 ${idleDays} 天）`;
      } else if (lastEndDate) {
        idleDays = 0;
        statusReason = '任务已完成，当前手头无排期占用';
      } else if (unscheduledPlannedTasks.length > 0) {
        statusReason = `当日无排期任务（另有 ${unscheduledPlannedTasks.length} 项待排期计划）`;
      } else {
        statusReason = '当前手上无活跃任务';
      }

      if (nextTaskStart) {
        const gap = diffDays(refDate, nextTaskStart);
        statusReason += ` · ${scheduleSummary}，${gap}天后有新排期`;
      }
    } else if (
      isOccupiedByDated &&
      !isOccupiedByUndated &&
      currentTasksEnd <= soonThreshold
    ) {
      availability = 'releasing_soon';
      daysRemaining = diffDays(refDate, currentTasksEnd);
      statusReason =
        daysRemaining === 0
          ? `当前任务今日（${currentTasksEnd.slice(5)}）到期释放`
          : `当前任务明日（${currentTasksEnd.slice(5)}）到期释放`;
      statusReason += ` · ${scheduleSummary}`;
      if (busyUntil > currentTasksEnd) {
        statusReason += ` · 后续排期最晚至 ${busyUntil.slice(5)}`;
      }
    } else {
      availability = 'busy';
      if (busyUntil) {
        daysRemaining = diffDays(refDate, busyUntil);
        statusReason = isOccupiedByDated
          ? `${scheduleSummary}，预计忙至 ${busyUntil.slice(5)}`
          : `${scheduleSummary}，后续排期最晚至 ${busyUntil.slice(5)}`;
        if (activeUndatedTasks.length > 0) {
          statusReason += `（另有 ${activeUndatedTasks.length} 项进行中任务的排期时间不完整）`;
        }
      } else {
        statusReason = `有 ${activeUndatedTasks.length} 项进行中任务的排期时间不完整`;
      }
    }

    people.push({
      name: owner,
      memberId: member ? member.id : null,
      role,
      matchStatus,
      isResigned: resigned,
      includeInIdle,
      noExcelRecord,
      teams,
      products,
      projects,
      availability,
      activeDatedTasks,
      activeUndatedTasks,
      upcomingTasks,
      unscheduledPlannedTasks,
      expiredActiveTasks,
      completedTasks,
      ignoredPublicTasks,
      allTasks: validTasks,
      busyUntil,
      currentTasksEnd,
      nextTaskStart,
      lastEndDate,
      lastTaskName,
      idleDays,
      daysRemaining,
      statusReason,
    });
  }

  const orderWeight = { idle: 0, releasing_soon: 1, busy: 2 };
  people.sort((a, b) => {
    if (a.isResigned !== b.isResigned) return a.isResigned ? 1 : -1;
    if (orderWeight[a.availability] !== orderWeight[b.availability]) {
      return orderWeight[a.availability] - orderWeight[b.availability];
    }
    if (a.availability === 'idle') {
      const aDays = a.idleDays !== null ? a.idleDays : 9999;
      const bDays = b.idleDays !== null ? b.idleDays : 9999;
      if (aDays !== bDays) return aDays - bDays;
    }
    if (a.availability === 'busy') {
      return b.activeDatedTasks.length - a.activeDatedTasks.length;
    }
    return a.name.localeCompare(b.name, 'zh-CN');
  });

  const allRoles = Array.isArray(staffRoles)
    ? staffRoles.map((r) => r.name)
    : Array.from(new Set(people.map((p) => p.role).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b, 'zh-CN')
      );

  return {
    people,
    idlePeople: people.filter((p) => p.availability === 'idle'),
    releasingSoonPeople: people.filter((p) => p.availability === 'releasing_soon'),
    busyPeople: people.filter((p) => p.availability === 'busy'),
    allProducts: Array.from(productSet).sort((a, b) => a.localeCompare(b, 'zh-CN')),
    allProjects: Array.from(projectSet).sort((a, b) => a.localeCompare(b, 'zh-CN')),
    allRoles,
    totalTasks: filteredTasks.length,
    scheduledTaskCount,
    undatedTaskCount,
    publicRoutineCount,
    unassignedTasks,
    unmatchedOwners,
    ownerTaskSummaryAll,
    resignedOrUnmatchedCount,
    excludedByStatConfigCount,
  };
}

export function getPersonDailyLoad(person, dates, ignorePublicRoutine) {
  const candidateTasks = person.allTasks.filter((t) => {
    if (isInvalidStatus(t.status) || isCompletedStatus(t.status)) return false;
    if (ignorePublicRoutine && t.isPublicRoutine) return false;
    return t.hasScheduleRange && t.startDate && t.endDate;
  });

  return dates.map((date) => {
    const dayTasks = candidateTasks.filter(
      (t) => t.startDate <= date && t.endDate >= date
    );
    return {
      date,
      tasks: dayTasks,
      isFree: dayTasks.length === 0,
    };
  });
}

export function packTaskLanes(tasks) {
  const sorted = [...tasks].sort((a, b) => {
    const startCmp = (a.startDate || '').localeCompare(b.startDate || '');
    if (startCmp !== 0) return startCmp;
    return (b.endDate || '').localeCompare(a.endDate || '');
  });

  const lanes = [];
  for (const task of sorted) {
    if (!task.startDate || !task.endDate) continue;
    let placed = false;
    for (const lane of lanes) {
      const last = lane[lane.length - 1];
      if (last.endDate && last.endDate < task.startDate) {
        lane.push(task);
        placed = true;
        break;
      }
    }
    if (!placed) {
      lanes.push([task]);
    }
  }
  return lanes;
}

export function generateDailyReportText(result, refDate, filterDesc = '') {
  const lines = [];
  const scope = filterDesc ? ` | 范围：${filterDesc}` : '';
  lines.push(`【人员排期日报】基准日期：${refDate}${scope}`);
  lines.push(
    `总览：共 ${result.people.length} 人 | 空闲 ${result.idlePeople.length} 人 | 即将释放 ${result.releasingSoonPeople.length} 人 | 忙碌 ${result.busyPeople.length} 人`
  );
  lines.push('');

  const fmtName = (p) => (p.role ? `${p.name} [${p.role}]` : p.name);

  if (result.idlePeople.length > 0) {
    lines.push(`● 当前空闲可调配（${result.idlePeople.length}人）：`);
    result.idlePeople.forEach((p) => {
      const nextHint = p.nextTaskStart ? `（${p.nextTaskStart.slice(5)}有新排期）` : '';
      const lastHint = p.noExcelRecord
        ? '任务表暂无排期'
        : p.lastEndDate
          ? `上项结束:${p.lastEndDate.slice(5)}`
          : '近期无排期';
      lines.push(`  - ${fmtName(p)}：${lastHint}${nextHint}`);
    });
    lines.push('');
  }

  if (result.releasingSoonPeople.length > 0) {
    lines.push(`● 即将释放（今明两天到期，${result.releasingSoonPeople.length}人）：`);
    result.releasingSoonPeople.forEach((p) => {
      lines.push(
        `  - ${fmtName(p)}：预计 ${p.currentTasksEnd ? p.currentTasksEnd.slice(5) : ''} 结束（当前${p.activeDatedTasks.length}项）`
      );
    });
    lines.push('');
  }

  if (result.busyPeople.length > 0) {
    lines.push(`● 当前忙碌（${result.busyPeople.length}人）：`);
    result.busyPeople.forEach((p) => {
      const until = p.busyUntil ? `忙至 ${p.busyUntil.slice(5)}` : '进行中（排期时间不完整）';
      lines.push(
        `  - ${fmtName(p)}：${until}（${p.activeDatedTasks.length + p.activeUndatedTasks.length}项并行）`
      );
    });
  }

  return lines.join('\n');
}
