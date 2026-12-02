import Dexie, { type Table } from 'dexie';
import type {
  Personnel, AttendanceEvent, AttendanceRecord, WorkRecord,
  HourAdjustment, MonthlySettlement, FundAccount, FundTransaction,
  HourTransfer, Settings, OperationLog,
} from '../types';

// 数据库版本号，后续升级时递增
export class KawuDB extends Dexie {
  personnel!: Table<Personnel, string>;
  attendanceEvents!: Table<AttendanceEvent, string>;
  attendanceRecords!: Table<AttendanceRecord, string>;
  workRecords!: Table<WorkRecord, string>;
  hourAdjustments!: Table<HourAdjustment, string>;
  monthlySettlements!: Table<MonthlySettlement, string>;
  fundAccounts!: Table<FundAccount, string>;
  fundTransactions!: Table<FundTransaction, string>;
  hourTransfers!: Table<HourTransfer, string>;
  settings!: Table<Settings, string>;
  operationLogs!: Table<OperationLog, string>;

  constructor() {
    super('KawuAssistantDB');
    // v1: 初始建表
    this.version(1).stores({
      personnel: 'id, name, studentId, college, positionType, status',
      attendanceEvents: 'id, date, type',
      attendanceRecords: 'id, eventId, personId, status',
      workRecords: 'id, personId, date, workType',
      hourAdjustments: 'id, personId, month',
      monthlySettlements: 'id, month, personId, locked',
      fundAccounts: 'id, month',
      fundTransactions: 'id, month, personId, type, status',
      hourTransfers: 'id, month, fromPersonId, toPersonId',
      settings: 'id',
      operationLogs: 'id, module, timestamp',
    });
  }
}

export const db = new KawuDB();

// 初始化默认设置
export async function initSettings(): Promise<void> {
  const existing = await db.settings.toArray();
  if (existing.length === 0) {
    await db.settings.put({
      id: 'default',
      hourlyRate: 12,
      standardHours: 40,
      standardSubsidy: 480,
      meetingOfflineHours: 2,
      absenceDeductionHours: 2,
      updatedAt: new Date().toISOString(),
    });
  }
}

// 获取当前设置
export async function getSettings(): Promise<Settings | undefined> {
  return db.settings.get('default');
}

// 更新设置
export async function updateSettings(data: Partial<Settings>): Promise<void> {
  const current = await getSettings();
  if (!current) return;
  await db.settings.put({
    ...current,
    ...data,
    id: 'default',
    updatedAt: new Date().toISOString(),
  });
}

// 记录操作日志
export async function logOperation(action: string, module: string, detail: string): Promise<void> {
  await db.operationLogs.add({
    id: crypto.randomUUID(),
    action,
    module,
    detail,
    timestamp: new Date().toISOString(),
  });
}
