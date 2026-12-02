import { db } from '../../db';
import { logOperation } from '../../db';
import type { Personnel, AttendanceEvent, AttendanceRecord, WorkRecord, HourAdjustment, MonthlySettlement, FundAccount, FundTransaction, HourTransfer, Settings, OperationLog } from '../../types';

// 完整备份数据结构
export interface BackupData {
  version: string;
  backupTime: string;
  data: {
    personnel: Personnel[];
    attendanceEvents: AttendanceEvent[];
    attendanceRecords: AttendanceRecord[];
    workRecords: WorkRecord[];
    hourAdjustments: HourAdjustment[];
    monthlySettlements: MonthlySettlement[];
    fundAccounts: FundAccount[];
    fundTransactions: FundTransaction[];
    hourTransfers: HourTransfer[];
    settings: Settings[];
    operationLogs: OperationLog[];
  };
}

// 导出完整JSON备份
export async function exportBackup(): Promise<string> {
  const data: BackupData = {
    version: '1.0',
    backupTime: new Date().toISOString(),
    data: {
      personnel: await db.personnel.toArray(),
      attendanceEvents: await db.attendanceEvents.toArray(),
      attendanceRecords: await db.attendanceRecords.toArray(),
      workRecords: await db.workRecords.toArray(),
      hourAdjustments: await db.hourAdjustments.toArray(),
      monthlySettlements: await db.monthlySettlements.toArray(),
      fundAccounts: await db.fundAccounts.toArray(),
      fundTransactions: await db.fundTransactions.toArray(),
      hourTransfers: await db.hourTransfers.toArray(),
      settings: await db.settings.toArray(),
      operationLogs: await db.operationLogs.toArray(),
    },
  };
  return JSON.stringify(data, null, 2);
}

// 从JSON恢复数据
export async function importBackup(jsonStr: string): Promise<{ success: boolean; message: string; preview?: string }> {
  try {
    const data = JSON.parse(jsonStr) as BackupData;

    // 校验版本
    if (!data.version || typeof data.version !== 'string') {
      return { success: false, message: '文件格式不正确：缺少版本号' };
    }

    // 校验数据结构
    if (!data.data || typeof data.data !== 'object') {
      return { success: false, message: '文件格式不正确：缺少数据对象' };
    }

    // 校验必需业务表
    const requiredTables = ['personnel', 'attendanceEvents', 'attendanceRecords', 'workRecords', 'settings'];
    for (const table of requiredTables) {
      if (!Array.isArray((data.data as any)[table])) {
        return { success: false, message: `文件格式不正确：缺少必需表 ${table}` };
      }
    }

    // 校验人员记录字段
    for (const p of data.data.personnel) {
      if (!p.id || !p.name || !p.studentId) {
        return { success: false, message: '人员记录缺少必要字段(id/name/studentId)' };
      }
      if (typeof p.id !== 'string' || typeof p.name !== 'string' || typeof p.studentId !== 'string') {
        return { success: false, message: '人员记录字段类型不正确' };
      }
    }

    // 校验设置记录
    if (data.data.settings.length > 0) {
      const s = data.data.settings[0];
      if (!s.id || typeof s.hourlyRate !== 'number' || typeof s.standardHours !== 'number') {
        return { success: false, message: '设置记录字段不完整' };
      }
    }

    // 生成预览信息
    const preview = `人员 ${data.data.personnel.length} 条, 考勤活动 ${data.data.attendanceEvents?.length || 0} 条, 考勤记录 ${data.data.attendanceRecords?.length || 0} 条, 工作记录 ${data.data.workRecords?.length || 0} 条`;

    // 在事务中恢复所有数据
    await db.transaction(
      'rw',
      [db.personnel, db.attendanceEvents, db.attendanceRecords, db.workRecords,
       db.hourAdjustments, db.monthlySettlements, db.fundAccounts, db.fundTransactions,
       db.hourTransfers, db.settings, db.operationLogs],
      async () => {
        await db.personnel.clear();
        await db.attendanceEvents.clear();
        await db.attendanceRecords.clear();
        await db.workRecords.clear();
        await db.hourAdjustments.clear();
        await db.monthlySettlements.clear();
        await db.fundAccounts.clear();
        await db.fundTransactions.clear();
        await db.hourTransfers.clear();
        await db.settings.clear();
        await db.operationLogs.clear();

        // 写入备份数据
        for (const table of [
          db.personnel, db.attendanceEvents, db.attendanceRecords,
          db.workRecords, db.hourAdjustments, db.monthlySettlements,
          db.fundAccounts, db.fundTransactions, db.hourTransfers,
          db.settings, db.operationLogs,
        ]) {
          const key = table.name;
          const arr = (data.data as any)[key] || [];
          for (const item of arr) {
            await table.put(item);
          }
        }
      }
    );

    await logOperation('数据恢复', '系统', `从备份恢复: ${data.backupTime}`);
    return { success: true, message: `恢复成功，共恢复 ${data.data.personnel.length} 名人员`, preview };
  } catch (err) {
    return { success: false, message: `恢复失败: ${err instanceof Error ? err.message : String(err)}` };
  }
}

// 清空全部数据
export async function clearAllData(): Promise<void> {
  await db.transaction(
    'rw',
    [db.personnel, db.attendanceEvents, db.attendanceRecords, db.workRecords,
     db.hourAdjustments, db.monthlySettlements, db.fundAccounts, db.fundTransactions,
     db.hourTransfers, db.settings, db.operationLogs],
    async () => {
      await Promise.all([
        db.personnel.clear(), db.attendanceEvents.clear(), db.attendanceRecords.clear(),
        db.workRecords.clear(), db.hourAdjustments.clear(), db.monthlySettlements.clear(),
        db.fundAccounts.clear(), db.fundTransactions.clear(), db.hourTransfers.clear(),
        db.settings.clear(), db.operationLogs.clear(),
      ]);
    }
  );
  // 重新初始化默认设置
  const { initSettings } = await import('../../db');
  await initSettings();
  await logOperation('清空全部数据', '系统', '所有数据已清空');
}

// 获取数据库统计信息
export async function getDBStats(): Promise<{
  counts: Record<string, number>;
  lastBackup?: string;
}> {
  // 安全计数：单表查询失败时返回 0，避免整块统计加载失败
  const safeCount = async (table: any): Promise<number> => {
    try {
      return await table.count();
    } catch {
      return 0;
    }
  };

  const tables: Record<string, any> = {
    personnel: db.personnel,
    attendanceEvents: db.attendanceEvents,
    attendanceRecords: db.attendanceRecords,
    workRecords: db.workRecords,
    hourAdjustments: db.hourAdjustments,
    monthlySettlements: db.monthlySettlements,
    fundAccounts: db.fundAccounts,
    fundTransactions: db.fundTransactions,
    hourTransfers: db.hourTransfers,
    operationLogs: db.operationLogs,
  };

  const counts: Record<string, number> = {};
  await Promise.all(
    Object.entries(tables).map(async ([key, table]) => {
      counts[key] = await safeCount(table);
    })
  );

  // 尝试读取最近备份时间（遍历过滤，避免索引依赖；查询失败时静默忽略）
  let lastBackup: string | undefined;
  try {
    const allLogs = await db.operationLogs.toArray();
    const backupLogs = allLogs
      .filter((l) => l.action === '数据恢复' || l.action === '导出备份')
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    lastBackup = backupLogs[0]?.timestamp;
  } catch {
    // 日志表不可用时不影响统计展示
  }

  return { counts, lastBackup };
}

// 检测是否为旧版格式（顶层有 personnel 数组但无 version 字段）
export function isLegacyFormat(jsonStr: string): boolean {
  try {
    const data = JSON.parse(jsonStr);
    return !data.version && Array.isArray(data.personnel);
  } catch {
    return false;
  }
}

// 迁移旧版格式为 v1.0 格式（字段平铺在顶层 → 嵌套到 data 中）
export function migrateLegacyBackup(jsonStr: string): BackupData {
  const data = JSON.parse(jsonStr);
  const tableKeys = [
    'personnel', 'attendanceEvents', 'attendanceRecords', 'workRecords',
    'hourAdjustments', 'monthlySettlements', 'fundAccounts', 'fundTransactions',
    'hourTransfers', 'settings', 'operationLogs',
  ];
  const migrated: BackupData['data'] = {
    personnel: [],
    attendanceEvents: [],
    attendanceRecords: [],
    workRecords: [],
    hourAdjustments: [],
    monthlySettlements: [],
    fundAccounts: [],
    fundTransactions: [],
    hourTransfers: [],
    settings: [],
    operationLogs: [],
  };
  for (const key of tableKeys) {
    if (Array.isArray(data[key])) {
      (migrated as any)[key] = data[key];
    }
  }
  return {
    version: '1.0',
    backupTime: typeof data.backupTime === 'string' ? data.backupTime : new Date().toISOString(),
    data: migrated,
  };
}
