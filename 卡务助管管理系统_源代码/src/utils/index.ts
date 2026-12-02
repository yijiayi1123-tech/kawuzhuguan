import dayjs from 'dayjs';

// 生成唯一ID
export function genId(): string {
  return crypto.randomUUID();
}

// 格式化日期 YYYY-MM-DD
export function fmtDate(d: string | Date | undefined): string {
  if (!d) return '';
  return dayjs(d).format('YYYY-MM-DD');
}

// 格式化日期时间
export function fmtDateTime(d: string | Date | undefined): string {
  if (!d) return '';
  return dayjs(d).format('YYYY-MM-DD HH:mm:ss');
}

// 获取当前月份 YYYY-MM
export function currentMonth(): string {
  return dayjs().format('YYYY-MM');
}

// 获取月份显示名（如 "2026年9月"）
export function monthLabel(ym: string): string {
  const [y, m] = ym.split('-');
  return `${y}年${parseInt(m)}月`;
}

// 分钟转小时（保留1位小数）
export function minutesToHours(min: number): number {
  return Math.round((min / 60) * 10) / 10;
}

// 小时转分钟
export function hoursToMinutes(hours: number): number {
  return Math.round(hours * 60);
}

// 分转元（保留2位小数）
export function centsToYuan(cents: number): number {
  return Math.round(cents) / 100;
}

// 元转分（整数）
export function yuanToCents(yuan: number): number {
  return Math.round(yuan * 100);
}

// 计算起止时间的工作时长（分钟）
export function calcDurationMinutes(start: string, end: string): number {
  if (!start || !end) return 0;
  const s = dayjs(`2000-01-01 ${start}`);
  const e = dayjs(`2000-01-01 ${end}`);
  let diff = e.diff(s, 'minute');
  if (diff < 0) diff += 24 * 60; // 跨天
  return diff;
}

// 防公式注入：转义Excel公式前缀
export function escapeFormula(val: string): string {
  if (typeof val !== 'string') return val;
  if (/^[=+\-@\t\r]/.test(val)) {
    return "'" + val;
  }
  return val;
}

// 防XSS：简单转义HTML
export function escapeHtml(val: string): string {
  if (typeof val !== 'string') return val;
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
