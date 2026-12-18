export function parseDateStr(str) {
  if (!str) return null;
  const parts = String(str).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

export function formatDateStr(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayStr() {
  return formatDateStr(new Date());
}

export function formatShortDate(str) {
  if (!str) return '-';
  const parts = String(str).split('-');
  if (parts.length !== 3) return str;
  return `${Number(parts[1])}月${Number(parts[2])}日`;
}

export function formatCompactDate(str) {
  if (!str) return '-';
  const parts = String(str).split('-');
  if (parts.length !== 3) return str;
  return `${parts[1]}/${parts[2]}`;
}

export function addDays(dateStr, days) {
  const d = parseDateStr(dateStr);
  if (!d) return dateStr;
  d.setDate(d.getDate() + days);
  return formatDateStr(d);
}

export function diffDays(aStr, bStr) {
  const a = parseDateStr(aStr);
  const b = parseDateStr(bStr);
  if (!a || !b) return 0;
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

export function getDateRangeArray(startStr, endStr) {
  const result = [];
  const start = parseDateStr(startStr);
  const end = parseDateStr(endStr);
  if (!start || !end || start > end) return result;
  const cur = new Date(start);
  while (cur <= end) {
    result.push(formatDateStr(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return result;
}

export function getMonthBounds(dateStr) {
  const [y, m] = dateStr.split('-').map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  return {
    start: `${y}-${String(m).padStart(2, '0')}-01`,
    end: `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
  };
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

export function getWeekdayLabel(dateStr) {
  const d = parseDateStr(dateStr);
  if (!d) return '';
  return WEEKDAYS[d.getDay()];
}

export function isWeekend(dateStr) {
  const d = parseDateStr(dateStr);
  if (!d) return false;
  const day = d.getDay();
  return day === 0 || day === 6;
}
