import { icon } from './icons.js';
import { addDays, formatDateStr, getMonthBounds, getTodayStr, getWeekdayLabel, parseDateStr } from './dateUtils.js';
import { escapeHtml } from './uiHelpers.js';

// =========================================================
// Chinese Statutory Holidays & Makeup Workdays (休 / 班)
// =========================================================
const REST_DAYS = new Set([
  // 2025
  '2025-01-01',
  '2025-01-28', '2025-01-29', '2025-01-30', '2025-01-31', '2025-02-01', '2025-02-02', '2025-02-03', '2025-02-04',
  '2025-04-04', '2025-04-05', '2025-04-06',
  '2025-05-01', '2025-05-02', '2025-05-03', '2025-05-04', '2025-05-05',
  '2025-05-31', '2025-06-01', '2025-06-02',
  '2025-10-01', '2025-10-02', '2025-10-03', '2025-10-04', '2025-10-05', '2025-10-06', '2025-10-07', '2025-10-08',
  // 2026 (国务院办公厅 2026 年放假安排)
  '2026-01-01', '2026-01-02', '2026-01-03',
  '2026-02-15', '2026-02-16', '2026-02-17', '2026-02-18', '2026-02-19', '2026-02-20', '2026-02-21', '2026-02-22', '2026-02-23',
  '2026-04-04', '2026-04-05', '2026-04-06',
  '2026-05-01', '2026-05-02', '2026-05-03', '2026-05-04', '2026-05-05',
  '2026-06-19', '2026-06-20', '2026-06-21',
  '2026-09-25', '2026-09-26', '2026-09-27',
  '2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04', '2026-10-05', '2026-10-06', '2026-10-07',
  // 2027 core statutory dates
  '2027-01-01', '2027-01-02', '2027-01-03',
  '2027-02-06', '2027-02-07', '2027-02-08', '2027-02-09', '2027-02-10', '2027-02-11', '2027-02-12',
  '2027-04-05',
  '2027-05-01', '2027-05-02', '2027-05-03',
  '2027-06-09',
  '2027-09-15',
  '2027-10-01', '2027-10-02', '2027-10-03', '2027-10-04', '2027-10-05', '2027-10-06', '2027-10-07',
]);

const WORK_DAYS = new Set([
  // 2025
  '2025-01-26', '2025-02-08', '2025-04-27', '2025-09-28', '2025-10-11',
  // 2026
  '2026-01-04', '2026-02-14', '2026-02-28', '2026-05-09', '2026-09-20', '2026-10-10',
]);

// =========================================================
// Solar & Lunar Festivals
// =========================================================
const SOLAR_FESTIVALS = {
  '01-01': { name: '元旦', primary: true },
  '02-14': { name: '情人节', primary: false },
  '03-08': { name: '妇女节', primary: false },
  '03-12': { name: '植树节', primary: false },
  '05-01': { name: '劳动节', primary: true },
  '05-04': { name: '青年节', primary: false },
  '06-01': { name: '儿童节', primary: false },
  '07-01': { name: '建党节', primary: false },
  '08-01': { name: '建军节', primary: false },
  '09-10': { name: '教师节', primary: false },
  '10-01': { name: '国庆节', primary: true },
  '10-24': { name: '程序员节', primary: false },
  '12-24': { name: '平安夜', primary: false },
  '12-25': { name: '圣诞节', primary: false },
};

const LUNAR_FESTIVALS = {
  '正月-1': { name: '春节', primary: true },
  '正月-15': { name: '元宵节', primary: true },
  '二月-2': { name: '龙抬头', primary: false },
  '五月-5': { name: '端午节', primary: true },
  '七月-7': { name: '七夕', primary: false },
  '八月-15': { name: '中秋节', primary: true },
  '九月-9': { name: '重阳节', primary: false },
  '腊月-8': { name: '腊八节', primary: false },
  '腊月-23': { name: '小年', primary: false },
};

const LUNAR_DAY_NAMES = [
  '', '初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
  '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
  '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十',
];

let lunarFormatter = null;
try {
  lunarFormatter = new Intl.DateTimeFormat('zh-CN-u-ca-chinese', {
    month: 'long',
    day: 'numeric',
  });
} catch {
  lunarFormatter = null;
}

function getQingmingDay(year) {
  if (year < 2000 || year > 2099) return 5;
  const y = year % 100;
  return Math.floor(y * 0.2422 + 4.81) - Math.floor(y / 4);
}

function getDongzhiDay(year) {
  if (year < 2000 || year > 2099) return 22;
  const y = year % 100;
  return Math.floor(y * 0.2422 + 21.94) - Math.floor(y / 4);
}

function readLunarParts(dateObj) {
  if (!lunarFormatter) return { month: '', day: 0 };
  try {
    const parts = lunarFormatter.formatToParts(dateObj);
    let month = '';
    let day = 0;
    for (const p of parts) {
      if (p.type === 'month') month = p.value;
      else if (p.type === 'day') day = parseInt(p.value, 10) || 0;
    }
    return { month, day };
  } catch {
    return { month: '', day: 0 };
  }
}

const metaCache = new Map();

export function getDateMeta(dateStr) {
  if (!dateStr) return null;
  if (metaCache.has(dateStr)) return metaCache.get(dateStr);

  const d = parseDateStr(dateStr);
  if (!d) return null;

  const year = d.getFullYear();
  const monthNum = d.getMonth() + 1;
  const dayNum = d.getDate();
  const mmdd = dateStr.slice(5);
  const dow = d.getDay();
  const isWknd = dow === 0 || dow === 6;
  const weekdayShort = `周${getWeekdayLabel(dateStr)}`;

  const lunar = readLunarParts(d);
  const isLeap = lunar.month.startsWith('闰');
  const lunarKey = !isLeap && lunar.month && lunar.day ? `${lunar.month}-${lunar.day}` : '';

  // Detect 除夕 dynamically (day right before 正月初一)
  let isChuxi = false;
  if (!isLeap && lunar.month === '腊月' && lunar.day >= 29) {
    const tomorrow = new Date(year, monthNum - 1, dayNum + 1);
    const nextLunar = readLunarParts(tomorrow);
    if (nextLunar.month === '正月' && nextLunar.day === 1) {
      isChuxi = true;
    }
  }

  let festival = '';
  let isPrimaryFestival = false;

  if (isChuxi) {
    festival = '除夕';
    isPrimaryFestival = true;
  } else if (lunarKey && LUNAR_FESTIVALS[lunarKey]) {
    festival = LUNAR_FESTIVALS[lunarKey].name;
    isPrimaryFestival = LUNAR_FESTIVALS[lunarKey].primary;
  } else if (monthNum === 4 && dayNum === getQingmingDay(year)) {
    festival = '清明节';
    isPrimaryFestival = true;
  } else if (SOLAR_FESTIVALS[mmdd]) {
    festival = SOLAR_FESTIVALS[mmdd].name;
    isPrimaryFestival = SOLAR_FESTIVALS[mmdd].primary;
  } else if (monthNum === 12 && dayNum === getDongzhiDay(year)) {
    festival = '冬至';
    isPrimaryFestival = false;
  }

  const lunarDayLabel =
    lunar.day === 1
      ? lunar.month.replace(/^十一月$/, '冬月').replace(/^十二月$/, '腊月')
      : LUNAR_DAY_NAMES[lunar.day] || '';

  const holidayType = REST_DAYS.has(dateStr) ? 'rest' : WORK_DAYS.has(dateStr) ? 'work' : null;

  const meta = {
    dateStr,
    year,
    month: monthNum,
    day: dayNum,
    weekdayShort,
    isWeekend: isWknd,
    lunarMonth: lunar.month,
    lunarDayLabel,
    festival,
    isPrimaryFestival,
    holidayType,
  };

  metaCache.set(dateStr, meta);
  return meta;
}

export function getNextMondayStr(fromDateStr = getTodayStr()) {
  const d = parseDateStr(fromDateStr);
  if (!d) return getTodayStr();
  const dow = d.getDay(); // 0=Sun, 1=Mon, ...
  const diff = dow === 0 ? 1 : 8 - dow;
  return addDays(fromDateStr, diff);
}

export function getMonthEndStr(fromDateStr = getTodayStr()) {
  return getMonthBounds(fromDateStr).end;
}

// =========================================================
// Trigger Button & Floating Calendar Popover Renderers
// =========================================================
export function renderDatePickerTrigger({ pickerId, value, isOpen, compact = false, ariaLabel = '选择日期' }) {
  const meta = getDateMeta(value);
  const wkCls = meta?.holidayType === 'work'
    ? 'is-work'
    : meta?.holidayType === 'rest' || meta?.isWeekend
      ? 'is-rest'
      : '';

  return `
    <button
      type="button"
      class="dp-trigger ${compact ? 'compact' : ''} ${isOpen ? 'open' : ''}"
      data-action="dp-toggle"
      data-picker="${escapeHtml(pickerId)}"
      aria-label="${escapeHtml(ariaLabel)}"
      aria-expanded="${isOpen ? 'true' : 'false'}"
    >
      <span class="dp-trigger-ic">${icon('calendar', compact ? 13 : 14)}</span>
      <span class="dp-trigger-date mono">${escapeHtml(value || '选择日期')}</span>
      ${
        meta
          ? `<span class="dp-trigger-wk ${wkCls}">${escapeHtml(meta.weekdayShort)}</span>`
          : ''
      }
      ${
        !compact && meta?.festival
          ? `<span class="dp-trigger-fest ${meta.isPrimaryFestival ? 'primary' : ''}">${escapeHtml(meta.festival)}</span>`
          : ''
      }
      ${
        meta?.holidayType === 'rest'
          ? `<span class="dp-tag-rest">休</span>`
          : meta?.holidayType === 'work'
            ? `<span class="dp-tag-work">班</span>`
            : ''
      }
      <span class="dp-trigger-caret">${icon(isOpen ? 'chevronUp' : 'chevronDown', 13)}</span>
    </button>
  `;
}

export function renderDatePickerPopoverInner({
  pickerId,
  value,
  viewYear,
  viewMonth,
  mode = 'days',
  showQuickJumps = true,
}) {
  const todayStr = getTodayStr();
  const selectedMeta = getDateMeta(value);

  // Build 42-day Monday-first matrix
  const firstOfMonth = new Date(viewYear, viewMonth - 1, 1);
  const firstDowMon = (firstOfMonth.getDay() + 6) % 7; // Mon=0 ... Sun=6
  const gridStart = new Date(viewYear, viewMonth - 1, 1 - firstDowMon);

  const cells = [];
  for (let i = 0; i < 42; i++) {
    const cur = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
    const str = formatDateStr(cur);
    const meta = getDateMeta(str);
    const inCurrentMonth = cur.getMonth() + 1 === viewMonth && cur.getFullYear() === viewYear;
    cells.push({
      str,
      meta,
      inCurrentMonth,
      isToday: str === todayStr,
      isSelected: str === value,
    });
  }

  const nextMonday = getNextMondayStr(todayStr);
  const tomorrow = addDays(todayStr, 1);
  const monthEnd = getMonthEndStr(value || todayStr);

  return `
      <!-- Popover Header -->
      <div class="dp-head">
        <div class="dp-nav-group">
          <button type="button" class="dp-nav-btn" data-action="dp-nav" data-picker="${escapeHtml(pickerId)}" data-delta-year="-1" title="上一年">«</button>
          <button type="button" class="dp-nav-btn" data-action="dp-nav" data-picker="${escapeHtml(pickerId)}" data-delta-month="-1" title="上一月">‹</button>
        </div>

        <button type="button" class="dp-ym-btn" data-action="dp-toggle-mode" data-picker="${escapeHtml(pickerId)}" title="点击快速切换月份">
          <span class="mono">${viewYear}</span> 年 <span class="mono">${viewMonth}</span> 月
          ${icon(mode === 'months' ? 'chevronUp' : 'chevronDown', 13)}
        </button>

        <div class="dp-nav-group">
          <button type="button" class="dp-nav-btn" data-action="dp-nav" data-picker="${escapeHtml(pickerId)}" data-delta-month="1" title="下一月">›</button>
          <button type="button" class="dp-nav-btn" data-action="dp-nav" data-picker="${escapeHtml(pickerId)}" data-delta-year="1" title="下一年">»</button>
        </div>
      </div>

      ${
        mode === 'months'
          ? `<div class="dp-months-grid">
              ${Array.from({ length: 12 }, (_, idx) => {
                const m = idx + 1;
                const isCur = viewYear === Number(todayStr.slice(0, 4)) && m === Number(todayStr.slice(5, 7));
                const isSel = selectedMeta && selectedMeta.year === viewYear && selectedMeta.month === m;
                const isViewing = m === viewMonth;
                return `<button type="button" class="dp-month-cell ${isSel ? 'selected' : isViewing ? 'viewing' : ''} ${isCur ? 'today' : ''}" data-action="dp-pick-month" data-picker="${escapeHtml(pickerId)}" data-month="${m}">
                  ${m} 月
                </button>`;
              }).join('')}
            </div>`
          : `<!-- Weekday Header (Mon-Sun) -->
            <div class="dp-weekdays">
              ${['一', '二', '三', '四', '五', '六', '日']
                .map((w, idx) => `<span class="dp-wd ${idx >= 5 ? 'wknd' : ''}">${w}</span>`)
                .join('')}
            </div>

            <!-- 6x7 Days Matrix -->
            <div class="dp-days-grid">
              ${cells
                .map(({ str, meta, inCurrentMonth, isToday, isSelected }) => {
                  const subText = meta.festival || meta.lunarDayLabel;
                  const subCls = meta.festival
                    ? meta.isPrimaryFestival
                      ? 'is-fest-primary'
                      : 'is-fest'
                    : 'is-lunar';
                  const cellCls = [
                    'dp-day-cell',
                    !inCurrentMonth ? 'outside' : '',
                    meta.isWeekend && meta.holidayType !== 'work' ? 'wknd' : '',
                    meta.holidayType === 'rest' ? 'has-rest' : '',
                    meta.holidayType === 'work' ? 'has-work' : '',
                    isToday ? 'today' : '',
                    isSelected ? 'selected' : '',
                  ]
                    .filter(Boolean)
                    .join(' ');

                  const titleParts = [str, meta.weekdayShort];
                  if (meta.festival) titleParts.push(meta.festival);
                  if (meta.lunarMonth && meta.lunarDayLabel) {
                    titleParts.push(`农历${meta.lunarMonth}${meta.lunarDayLabel}`);
                  }
                  if (meta.holidayType === 'rest') titleParts.push('法定节假日');
                  if (meta.holidayType === 'work') titleParts.push('调休上班');

                  return `<button type="button" class="${cellCls}" data-action="dp-select" data-picker="${escapeHtml(pickerId)}" data-date="${str}" title="${escapeHtml(titleParts.join(' · '))}">
                    ${
                      meta.holidayType === 'rest'
                        ? `<span class="dp-cell-badge rest">休</span>`
                        : meta.holidayType === 'work'
                          ? `<span class="dp-cell-badge work">班</span>`
                          : ''
                    }
                    <span class="dp-day-num mono">${meta.day}</span>
                    <span class="dp-day-sub ${subCls}">${escapeHtml(subText)}</span>
                  </button>`;
                })
                .join('')}
            </div>`
      }

      ${
        showQuickJumps
          ? `<div class="dp-foot">
              <div class="dp-quick-btns">
                <button type="button" class="dp-quick-btn" data-action="dp-select" data-picker="${escapeHtml(pickerId)}" data-date="${todayStr}">今天</button>
                <button type="button" class="dp-quick-btn" data-action="dp-select" data-picker="${escapeHtml(pickerId)}" data-date="${tomorrow}">明天</button>
                <button type="button" class="dp-quick-btn" data-action="dp-select" data-picker="${escapeHtml(pickerId)}" data-date="${nextMonday}">下周一</button>
                <button type="button" class="dp-quick-btn" data-action="dp-select" data-picker="${escapeHtml(pickerId)}" data-date="${monthEnd}">本月末</button>
              </div>
              <div class="dp-legend">
                <span><i class="dp-dot-rest"></i>休</span>
                <span><i class="dp-dot-work"></i>班</span>
              </div>
            </div>`
          : ''
      }
  `;
}

export function renderDatePickerPopover({
  pickerId,
  value,
  viewYear,
  viewMonth,
  mode = 'days',
  align = 'left',
  showQuickJumps = true,
  animate = false,
}) {
  return `
    <div class="dp-popover align-${align}${animate ? ' animate-in' : ''}" data-dp-popover="true" data-picker="${escapeHtml(pickerId)}">
      ${renderDatePickerPopoverInner({
        pickerId,
        value,
        viewYear,
        viewMonth,
        mode,
        showQuickJumps,
      })}
    </div>
  `;
}
