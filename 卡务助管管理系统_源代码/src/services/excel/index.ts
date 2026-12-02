import * as XLSX from 'xlsx';
import { db, getSettings } from '../../db';
import type { Personnel, AttendanceEvent, AttendanceRecord, WorkRecord, MonthlySettlement, FundTransaction } from '../../types';
import { genId, fmtDate, escapeFormula, yuanToCents, centsToYuan } from '../../utils';
import { POSITION_TYPES, PERSON_STATUS } from '../../constants';

// 通用：读取Excel文件，返回工作簿对象
export function readExcel(file: File): Promise<XLSX.WorkBook> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target!.result as ArrayBuffer);
        const wb = XLSX.read(data, { type: 'array' });
        resolve(wb);
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = reject;
    reader.readAsArrayBuffer(file);
  });
}

// 通用：工作表转JSON
function sheetToJson(sheet: XLSX.WorkSheet): any[][] {
  return XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' }) as any[][];
}

// ========== 人员名单导出 ==========
export async function exportPersonnel(): Promise<Blob> {
  const persons = await db.personnel.toArray();
  const data = [
    ['序号', '姓名', '学号', '学院', '联系方式', '岗位类型', '对接老师', '在岗状态', '入岗日期', '离岗日期', '备注'],
    ...persons.map((p, i) => [
      i + 1, escapeFormula(p.name), escapeFormula(p.studentId), escapeFormula(p.college),
      escapeFormula(p.phone), escapeFormula(p.positionType), escapeFormula(p.teacher),
      p.status, p.joinDate, p.leaveDate || '', escapeFormula(p.remark),
    ]),
  ];
  return createExcelBlob(data, '人员名单');
}

// ========== 人员名单导入 ==========
export interface ImportPreview {
  valid: Personnel[];
  errors: { row: number; message: string }[];
  duplicates: string[];
}

// 按表头识别列索引
export function detectColumns(header: string[]): {
  nameIdx: number; sidIdx: number; collegeIdx: number; phoneIdx: number;
  positionIdx: number; teacherIdx: number; statusIdx: number;
  joinDateIdx: number; leaveDateIdx: number; remarkIdx: number;
} {
  const idx = (keywords: string[]): number => {
    for (let i = 0; i < header.length; i++) {
      const h = String(header[i] ?? '').trim();
      if (keywords.some((k) => h.includes(k))) return i;
    }
    return -1;
  };
  return {
    nameIdx: idx(['姓名', 'name']),
    sidIdx: idx(['学号', 'studentId', 'student_id']),
    collegeIdx: idx(['学院', 'college']),
    phoneIdx: idx(['电话', '联系方式', '手机', 'phone']),
    positionIdx: idx(['岗位', '岗位类型', 'position']),
    teacherIdx: idx(['对接老师', '老师', 'teacher']),
    statusIdx: idx(['状态', '在岗状态', 'status']),
    joinDateIdx: idx(['入岗', '入职', 'joinDate', 'join_date']),
    leaveDateIdx: idx(['离岗', '离职', 'leaveDate', 'leave_date']),
    remarkIdx: idx(['备注', 'remark']),
  };
}

export async function previewPersonnelImport(sheet: XLSX.WorkSheet): Promise<ImportPreview> {
  const rows = sheetToJson(sheet);
  const valid: Personnel[] = [];
  const errors: { row: number; message: string }[] = [];
  const existingIds = new Set((await db.personnel.toArray()).map((p) => p.studentId));

  // 按表头识别列
  let colMap: ReturnType<typeof detectColumns> | null = null;
  let dataStartRow = 1;
  if (rows[0]) {
    const header = rows[0].map((c) => String(c));
    // 如果第一行看起来像表头（包含"姓名"或"学号"等关键词）
    if (header.some((h) => ['姓名', '学号', '序号', '学院', '电话'].some((k) => h.includes(k)))) {
      colMap = detectColumns(header);
      dataStartRow = 1;
    }
  }

  // 如果没有识别到表头，使用默认列映射（按导出格式）
  if (!colMap) {
    colMap = {
      nameIdx: 0, sidIdx: 1, collegeIdx: 2, phoneIdx: 3,
      positionIdx: 4, teacherIdx: 5, statusIdx: 6,
      joinDateIdx: 7, leaveDateIdx: 8, remarkIdx: 9,
    };
    dataStartRow = 0;
  }

  const get = (row: any[], idx: number): string => {
    if (idx < 0 || idx >= row.length) return '';
    return String(row[idx] ?? '').trim();
  };

  // 跳过标题行，从dataStartRow+1开始（dataStartRow本身可能是标题行或数据行）
  for (let i = dataStartRow + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.every((c) => c === '' || c === null)) continue;

    const name = get(row, colMap.nameIdx);
    const studentId = get(row, colMap.sidIdx);

    if (!name || !studentId) {
      // 也检查是否是序号行（纯数字序号）
      const firstCell = String(row[0] ?? '').trim();
      if (/^\d+$/.test(firstCell) && colMap.nameIdx > 0) {
        // 序号列在0，姓名在1，跳过序号行
        errors.push({ row: i + 1, message: '无法识别数据行' });
        continue;
      }
      errors.push({ row: i + 1, message: '姓名或学号为空' });
      continue;
    }

    // 保留学号前导零
    if (studentId && studentId.length > 0 && studentId[0] === '0') {
      // 已经保留了字符串形式，无需额外处理
    }

    if (existingIds.has(studentId)) {
      errors.push({ row: i + 1, message: `学号 ${studentId} 已存在` });
      continue;
    }

    valid.push({
      id: genId(),
      name,
      studentId,
      college: get(row, colMap.collegeIdx),
      phone: get(row, colMap.phoneIdx),
      positionType: POSITION_TYPES.includes(get(row, colMap.positionIdx) as any)
        ? get(row, colMap.positionIdx)
        : get(row, colMap.positionIdx) || '线下值班',
      teacher: get(row, colMap.teacherIdx),
      status: (PERSON_STATUS.includes(get(row, colMap.statusIdx) as any)
        ? get(row, colMap.statusIdx)
        : '在岗') as Personnel['status'],
      joinDate: get(row, colMap.joinDateIdx) || fmtDate(new Date()),
      leaveDate: get(row, colMap.leaveDateIdx) || undefined,
      remark: get(row, colMap.remarkIdx),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    existingIds.add(studentId);
  }

  return { valid, errors, duplicates: [] };
}

// 确认导入人员
export async function confirmPersonnelImport(persons: Personnel[]): Promise<void> {
  await db.transaction('rw', db.personnel, async () => {
    for (const p of persons) {
      await db.personnel.put(p);
    }
  });
}

// ========== 工时统计表导出 ==========
export async function exportHoursSummary(month: string): Promise<Blob> {
  const { calcAllPersonsMonthHours } = await import('../hours');
  const summaries = await calcAllPersonsMonthHours(month);
  const settings = await getSettings();

  const data = [
    [`工时统计 ${month}`],
    ['序号', '姓名', '岗位类型', '值班工时', '例会工时', '其他工时', '扣减工时', '人工调整', '实际总工时', '标准工时', '完成率(%)', '差额工时', '备注'],
    ...summaries.map((s, i) => [
      i + 1, escapeFormula(s.personName), escapeFormula(s.positionType),
      (s.dutyMinutes / 60).toFixed(1), (s.meetingMinutes / 60).toFixed(1),
      (s.otherMinutes / 60).toFixed(1), (s.deductionMinutes / 60).toFixed(1),
      (s.adjustMinutes / 60).toFixed(1), s.totalHours.toFixed(1),
      s.standardHours, s.completionRate, s.diffHours.toFixed(1), '',
    ]),
  ];
  return createExcelBlob(data, `工时统计表_${month}`);
}

// ========== 历史工时导入 ==========
export interface HoursImportPreview {
  valid: { name: string; studentId: string; month: string; hours: number }[];
  errors: { row: number; message: string }[];
}

export async function previewHoursImport(sheet: XLSX.WorkSheet): Promise<HoursImportPreview> {
  const rows = sheetToJson(sheet);
  const valid: { name: string; studentId: string; month: string; hours: number }[] = [];
  const errors: { row: number; message: string }[] = [];

  // 按表头识别列索引，支持多种格式
  let nameIdx = -1, sidIdx = -1, hoursIdx = -1;
  if (rows[0]) {
    const header = rows[0].map((c) => String(c ?? '').trim());
    // 查找姓名列
    for (let i = 0; i < header.length; i++) {
      if (header[i].includes('姓名') || header[i].toLowerCase().includes('name')) { nameIdx = i; break; }
    }
    // 查找学号列
    for (let i = 0; i < header.length; i++) {
      if (header[i].includes('学号') || header[i].toLowerCase().includes('student')) { sidIdx = i; break; }
    }
    // 查找工时列（排除"社团工时"和"差额"）
    for (let i = 0; i < header.length; i++) {
      if (header[i].includes('工时') && !header[i].includes('社团') && !header[i].includes('差额')) { hoursIdx = i; break; }
    }
  }

  // 如果没识别到表头，使用默认值
  if (nameIdx === -1) nameIdx = 1;
  if (sidIdx === -1) sidIdx = 2;
  if (hoursIdx === -1) hoursIdx = 3;

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.every((c) => c === '' || c === null)) continue;

    // 跳过合计行
    const firstCell = String(row[0] ?? '').trim();
    if (firstCell.includes('合计') || firstCell.includes('社团开会') || firstCell.includes('垫付') || firstCell.includes('未结算')) continue;

    const name = String(row[nameIdx] ?? '').trim();
    // 保留学号前导零
    const rawSid = row[sidIdx];
    let studentId = '';
    if (typeof rawSid === 'number') {
      studentId = String(rawSid);
    } else {
      studentId = String(rawSid ?? '').trim();
    }

    const rawHours = row[hoursIdx];
    const hours = typeof rawHours === 'number' ? rawHours : parseFloat(String(rawHours ?? '0'));

    if (!name || !studentId) {
      errors.push({ row: i + 1, message: '姓名或学号为空' });
      continue;
    }
    if (isNaN(hours) || hours < 0) {
      errors.push({ row: i + 1, message: '工时不合法' });
      continue;
    }

    valid.push({ name, studentId, month: '', hours });
  }

  return { valid, errors };
}

// 确认导入历史工时（创建工作记录）
export async function confirmHoursImport(
  items: { name: string; studentId: string; month: string; hours: number }[]
): Promise<{ imported: number; skipped: number }> {
  const persons = await db.personnel.toArray();
  const personMap = new Map(persons.map((p) => [p.studentId, p]));
  let imported = 0, skipped = 0;

  await db.transaction('rw', db.workRecords, async () => {
    for (const item of items) {
      const person = personMap.get(item.studentId);
      if (!person) { skipped++; continue; }

      // 防重复导入：检查是否已有相同人员+月份的工时记录
      const existing = await db.workRecords
        .where('personId')
        .equals(person.id)
        .toArray();
      const hasExisting = existing.some((wr) => {
        const month = wr.date.substring(0, 7);
        return month === item.month;
      });
      if (hasExisting) { skipped++; continue; }

      await db.workRecords.put({
        id: genId(),
        personId: person.id,
        date: `${item.month}-01`,
        workType: '历史导入',
        content: `历史工时导入: ${item.hours}小时`,
        durationMinutes: Math.round(item.hours * 60),
        countHours: true,
        confirmed: true,
        remark: 'Excel导入',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      imported++;
    }
  });

  return { imported, skipped };
}

// ========== 考勤签到表导出 ==========
export async function exportAttendance(month: string): Promise<Blob> {
  const events = await db.attendanceEvents
    .filter((e) => e.date.startsWith(month))
    .toArray();
  const records = await db.attendanceRecords.toArray();
  const persons = await db.personnel.toArray();

  const data: any[][] = [['考勤签到表', month], ['活动名称', '日期', '类型', '姓名', '学号', '学院', '考勤状态', '工时(h)', '备注']];

  for (const event of events) {
    const eventRecords = records.filter((r) => r.eventId === event.id);
    for (const r of eventRecords) {
      const person = persons.find((p) => p.id === r.personId);
      data.push([
        escapeFormula(event.name), event.date, event.type,
        escapeFormula(person?.name ?? ''), person?.studentId ?? '',
        person?.college ?? '', r.status, (r.hours / 60).toFixed(1), r.remark,
      ]);
    }
  }

  return createExcelBlob(data, `考勤签到表_${month}`);
}

// ========== 结算明细表导出 ==========
export async function exportSettlement(month: string): Promise<Blob> {
  const settlements = await db.monthlySettlements
    .where('month')
    .equals(month)
    .toArray();
  const persons = await db.personnel.toArray();
  const personMap = new Map(persons.map((p) => [p.id, p]));

  const data = [
    [`多退少补明细表 ${month}`],
    ['姓名', '岗位类型', '实际工时', '标准工时', '差额工时', '理论金额差额(元)', '核定补助(元)', '结算状态', '备注'],
    ...settlements.map((s) => {
      const p = personMap.get(s.personId);
      return [
        escapeFormula(p?.name ?? ''), p?.positionType ?? '',
        s.actualHours.toFixed(1), s.standardHours, s.diffHours.toFixed(1),
        centsToYuan(s.theoreticalAmount).toFixed(2),
        s.verifiedAmount ? centsToYuan(s.verifiedAmount).toFixed(2) : '待核定',
        s.settleStatus, s.settleNote,
      ];
    }),
  ];
  return createExcelBlob(data, `结算明细表_${month}`);
}

// ========== 资金收支流水表导出 ==========
export async function exportFundTransactions(month: string): Promise<Blob> {
  const txns = await db.fundTransactions
    .where('month')
    .equals(month)
    .toArray();

  const data = [
    [`月度资金收支台账 ${month}`],
    ['日期', '关联人员', '业务类型', '方向', '金额(元)', '状态', '备注'],
    ...txns.map((t) => [
      t.date, escapeFormula(t.personName ?? ''), t.type, t.direction,
      centsToYuan(t.amount).toFixed(2), t.status, t.remark,
    ]),
  ];
  return createExcelBlob(data, `资金收支台账_${month}`);
}

// 通用：创建Excel Blob
function createExcelBlob(data: any[][], filename: string): Promise<Blob> {
  const ws = XLSX.utils.aoa_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return Promise.resolve(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
}

// 下载Blob
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.xlsx') ? filename : filename + '.xlsx';
  a.click();
  URL.revokeObjectURL(url);
}
