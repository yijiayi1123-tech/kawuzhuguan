import { db, getSettings } from '../../db';
import type { AttendanceRecord, WorkRecord, HourAdjustment, Personnel, HoursSummary, Settings } from '../../types';
import { minutesToHours } from '../../utils';

/**
 * 工时计算引擎 —— 统一计算模块
 * 实际总工时(分钟) = 有效值班工时 + 例会工时 + 其他有效工作工时 − 扣减工时 + 人工调整工时
 * 内部使用整数分钟存储，展示时转换为小时
 * 金额计算：totalMinutes × hourlyRate / 60，最后舍入到分
 */

// 核算期起止日期（可配置）
// 格式：{ '2026-09': { start: '2026-09-07', end: '2026-09-20' }, ... }
// 如果未配置，默认按自然月
const PERIODS: Record<string, { start: string; end: string }> = {
  '2026-09': { start: '2026-09-07', end: '2026-09-20' },
  '2026-10': { start: '2026-09-21', end: '2026-10-20' },
  '2026-11': { start: '2026-10-21', end: '2026-11-20' },
};

function getPeriodRange(month: string): { start: string; end: string } {
  return PERIODS[month] || { start: month + '-01', end: month + '-31' };
}

function dateInPeriod(date: string, month: string): boolean {
  const { start, end } = getPeriodRange(month);
  return date >= start && date <= end;
}

// 计算单个人员单月工时汇总
export async function calcPersonMonthHours(
  personId: string,
  month: string
): Promise<HoursSummary> {
  const settings = await getSettings();
  const standardHours = settings?.standardHours ?? 40;

  // 获取该人员该月的考勤记录
  const attendanceRecords = await db.attendanceRecords
    .where('personId')
    .equals(personId)
    .toArray();
  const events = await db.attendanceEvents.toArray();

  // 获取该人员该月的工作记录
  const workRecords = await db.workRecords
    .where('personId')
    .equals(personId)
    .toArray();

  // 获取人工调整
  const adjustments = await db.hourAdjustments
    .where('personId')
    .equals(personId)
    .toArray();

  // 获取人员信息
  const person = await db.personnel.get(personId);

  // 按核算期过滤考勤记录（不再使用自然月前缀）
  const monthRecords = attendanceRecords.filter((r) => {
    const event = events.find((e) => e.id === r.eventId);
    return event && dateInPeriod(event.date, month);
  });

  // 统计各类工时（分钟）
  let dutyMinutes = 0;    // 值班工时
  let meetingMinutes = 0;  // 例会工时
  let deductionMinutes = 0; // 扣减工时（正数表示扣减量）

  for (const record of monthRecords) {
    const event = events.find((e) => e.id === record.eventId);
    if (!event) continue;

    if (record.isDeduction) {
      // 扣减记录：累加绝对值
      deductionMinutes += Math.abs(record.hours);
    } else if (event.type === '值班') {
      // 值班工时
      dutyMinutes += record.hours;
    } else if (event.type === '例会') {
      // 例会工时
      meetingMinutes += record.hours;
    }
  }

  // 统计工作记录工时（排除已关联考勤的防重复计时）
  let otherMinutes = 0;
  for (const wr of workRecords) {
    if (!dateInPeriod(wr.date, month)) continue;
    if (!wr.countHours) continue;
    // 如果关联了考勤记录，说明已通过考勤计入，不重复计算
    if (wr.linkedAttendanceId) continue;
    otherMinutes += wr.durationMinutes;
  }

  // 统计人工调整（分钟）
  let adjustMinutes = 0;
  for (const adj of adjustments) {
    if (adj.month === month) {
      adjustMinutes += adj.minutes;
    }
  }

  // 实际总工时（分钟）
  const totalMinutes = dutyMinutes + meetingMinutes + otherMinutes - deductionMinutes + adjustMinutes;
  const totalHours = minutesToHours(totalMinutes);
  // 差额工时（小时，保留1位小数）
  const diffHours = Math.round((totalMinutes / 60 - standardHours) * 10) / 10;
  const completionRate = standardHours > 0 ? Math.round((totalMinutes / 60 / standardHours) * 100) : 0;
  // 理论金额差额（分）：差额分钟 × 时薪 / 60 × 100（转分），最后舍入到分
  const diffMinutes = totalMinutes - standardHours * 60;
  const theoreticalAmountCents = Math.round((diffMinutes * (settings?.hourlyRate ?? 12)) / 60 * 100);

  return {
    personId,
    personName: person?.name ?? '未知',
    positionType: person?.positionType ?? '',
    month,
    dutyMinutes,
    meetingMinutes,
    otherMinutes,
    deductionMinutes,
    adjustMinutes,
    totalMinutes,
    totalHours,
    standardHours,
    completionRate,
    diffHours,
    theoreticalAmountCents,
  };
}

// 批量计算所有人员单月工时
export async function calcAllPersonsMonthHours(month: string): Promise<HoursSummary[]> {
  const persons = await db.personnel.toArray();
  const activePersons = persons.filter((p) => p.status !== '离职');
  const results = await Promise.all(
    activePersons.map((p) => calcPersonMonthHours(p.id, month))
  );
  return results.sort((a, b) => b.totalMinutes - a.totalMinutes);
}

// 获取工时明细（展开查看原始记录）
export async function getHoursDetail(personId: string, month: string) {
  const events = await db.attendanceEvents.toArray();
  const records = await db.attendanceRecords
    .where('personId')
    .equals(personId)
    .toArray();
  const workRecords = await db.workRecords
    .where('personId')
    .equals(personId)
    .toArray();
  const adjustments = await db.hourAdjustments
    .where('personId')
    .equals(personId)
    .toArray();

  const monthRecords = records.filter((r) => {
    const event = events.find((e) => e.id === r.eventId);
    return event && dateInPeriod(event.date, month);
  });

  const monthWorkRecords = workRecords.filter((wr) => dateInPeriod(wr.date, month));
  const monthAdjustments = adjustments.filter((a) => a.month === month);

  const person = await db.personnel.get(personId);
  const personName = person?.name ?? '';

  return {
    attendance: monthRecords.map((r) => ({
      ...r,
      eventName: events.find((e) => e.id === r.eventId)?.name ?? '',
      eventType: events.find((e) => e.id === r.eventId)?.type ?? '',
      eventDate: events.find((e) => e.id === r.eventId)?.date ?? '',
      personName,
    })),
    workRecords: monthWorkRecords,
    adjustments: monthAdjustments,
  };
}

// 检测工作记录与考勤记录是否可能重复计时
export async function checkDuplicateTiming(workRecordId: string): Promise<{
  hasDuplicate: boolean;
  linkedRecords: { attendanceId: string; eventName: string; date: string }[];
}> {
  const wr = await db.workRecords.get(workRecordId);
  if (!wr) return { hasDuplicate: false, linkedRecords: [] };

  // 查找同日同人的考勤记录
  const records = await db.attendanceRecords
    .where('personId')
    .equals(wr.personId)
    .toArray();
  const events = await db.attendanceEvents.toArray();

  const duplicates = records.filter((r) => {
    const event = events.find((e) => e.id === r.eventId);
    return event && event.date === wr.date && !r.isDeduction;
  });

  return {
    hasDuplicate: duplicates.length > 0,
    linkedRecords: duplicates.map((r) => ({
      attendanceId: r.id,
      eventName: events.find((e) => e.id === r.eventId)?.name ?? '',
      date: events.find((e) => e.id === r.eventId)?.date ?? '',
    })),
  };
}
