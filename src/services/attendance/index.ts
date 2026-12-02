import { db, getSettings, logOperation } from '../../db';
import type { AttendanceEvent, AttendanceRecord, Personnel } from '../../types';
import { genId, fmtDate } from '../../utils';
import { getStatusMinutes } from '../../constants';

// 创建考勤活动
export async function createEvent(data: Omit<AttendanceEvent, 'id' | 'createdAt' | 'updatedAt'>): Promise<string> {
  const id = genId();
  await db.attendanceEvents.put({
    ...data,
    id,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  await logOperation('创建考勤活动', '考勤', `${data.name} (${data.date})`);
  return id;
}

// 更新考勤活动
export async function updateEvent(id: string, data: Partial<AttendanceEvent>): Promise<void> {
  const event = await db.attendanceEvents.get(id);
  if (!event) return;
  await db.attendanceEvents.put({
    ...event,
    ...data,
    id,
    updatedAt: new Date().toISOString(),
  });
}

// 删除考勤活动（同时删除关联记录）
export async function deleteEvent(id: string): Promise<void> {
  await db.attendanceEvents.delete(id);
  await db.attendanceRecords.where('eventId').equals(id).delete();
  await logOperation('删除考勤活动', '考勤', id);
}

// 批量登记考勤
// 对同一活动、同一人员只保留一条有效记录
export async function batchRegisterAttendance(
  eventId: string,
  registrations: { personId: string; status: string }[]
): Promise<void> {
  const settings = await getSettings();
  const meetingHours = settings?.meetingOfflineHours ?? 2;
  const absenceHours = settings?.absenceDeductionHours ?? 2;

  await db.transaction('rw', db.attendanceRecords, async () => {
    for (const reg of registrations) {
      // 查找是否已有记录
      const existing = await db.attendanceRecords
        .where('eventId')
        .equals(eventId)
        .and((r) => r.personId === reg.personId)
        .first();

      const { minutes, isDeduction } = getStatusMinutes(reg.status, meetingHours, absenceHours);

      const recordData: AttendanceRecord = {
        id: existing?.id ?? genId(),
        eventId,
        personId: reg.personId,
        status: reg.status as AttendanceRecord['status'],
        hours: minutes,
        isDeduction,
        remark: '',
        createdAt: existing?.createdAt ?? new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      // 保留既有人工调整（除非状态从非待登记变为已登记）
      if (existing && existing.customHours !== undefined && existing.adjustReason) {
        // 如果状态没变，保留人工调整
        if (existing.status === reg.status) {
          recordData.hours = existing.customHours!;
          recordData.isDeduction = existing.isDeduction;
          recordData.customHours = existing.customHours;
          recordData.adjustReason = existing.adjustReason;
          recordData.remark = existing.remark;
        }
      }

      await db.attendanceRecords.put(recordData);
    }
  });

  await logOperation('批量登记考勤', '考勤', `${eventId} (${registrations.length}人)`);
}

// 手动调整单次考勤工时
export async function adjustAttendanceHours(
  recordId: string,
  minutes: number,
  reason: string
): Promise<void> {
  const record = await db.attendanceRecords.get(recordId);
  if (!record) return;
  await db.attendanceRecords.put({
    ...record,
    hours: minutes,
    customHours: minutes,
    adjustReason: reason,
    isDeduction: minutes < 0,
    updatedAt: new Date().toISOString(),
  });
  await logOperation('调整考勤工时', '考勤', `${recordId}: ${minutes}分钟, 原因: ${reason}`);
}

// 获取活动列表
export async function getEvents(filter?: { type?: string; month?: string }): Promise<AttendanceEvent[]> {
  let events = await db.attendanceEvents.toArray();
  if (filter?.type) events = events.filter((e) => e.type === filter.type);
  if (filter?.month) events = events.filter((e) => e.date.startsWith(filter.month!));
  return events.sort((a, b) => b.date.localeCompare(a.date));
}

// 获取活动的考勤记录
export async function getEventRecords(eventId: string): Promise<{ record: AttendanceRecord; person: Personnel | undefined }[]> {
  const records = await db.attendanceRecords.where('eventId').equals(eventId).toArray();
  const result = await Promise.all(
    records.map(async (r) => ({
      record: r,
      person: await db.personnel.get(r.personId),
    }))
  );
  return result;
}
