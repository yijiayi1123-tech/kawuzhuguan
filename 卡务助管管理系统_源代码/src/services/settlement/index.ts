import { db, getSettings, logOperation } from '../../db';
import type { MonthlySettlement, FundAccount, FundTransaction, HourTransfer, Personnel, Settings } from '../../types';
import { calcAllPersonsMonthHours } from '../hours';
import { centsToYuan, yuanToCents, genId } from '../../utils';

/**
 * 月度多退少补核算服务
 * 金额采用整数分存储，展示时转换为元
 * 理论金额差额 = (实际工时 - 标准工时) × 时薪
 * 实际应退/应补金额根据已确认到账金额和核定补助金额计算
 */

// 生成月度结算记录
export async function generateMonthlySettlement(month: string): Promise<MonthlySettlement[]> {
  const settings = await getSettings();
  const hourlyRate = settings?.hourlyRate ?? 12;
  const standardHours = settings?.standardHours ?? 40;

  // 检查是否已锁定
  const existing = await db.monthlySettlements.where('month').equals(month).toArray();
  const hasLocked = existing.some((s) => s.locked);
  if (hasLocked) {
    throw new Error(`${month} 已锁定结算，无法重新生成`);
  }

  const summaries = await calcAllPersonsMonthHours(month);

  // 保存当期设置快照
  const settingsSnapshot: Settings = {
    id: 'default',
    hourlyRate,
    standardHours,
    standardSubsidy: settings?.standardSubsidy ?? 480,
    meetingOfflineHours: settings?.meetingOfflineHours ?? 2,
    absenceDeductionHours: settings?.absenceDeductionHours ?? 2,
    updatedAt: new Date().toISOString(),
  };

  const settlements: MonthlySettlement[] = summaries.map((s) => {
    // 理论金额差额（分）：从差额分钟×时薪计算，最后舍入到分
    const theoreticalAmount = s.theoreticalAmountCents ?? Math.round(((s.totalMinutes - standardHours * 60) * hourlyRate) / 60 * 100);
    return {
      id: genId(),
      month,
      personId: s.personId,
      actualHours: s.totalHours,
      standardHours,
      diffHours: s.diffHours,
      theoreticalAmount,
      // 快照当期设置
      settingsSnapshot: { ...settingsSnapshot },
      settleStatus: '待核算',
      settled: false,
      settleNote: '',
      locked: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  });

  await db.transaction('rw', db.monthlySettlements, async () => {
    // 删除该月旧的未锁定结算记录（保留已锁定的）
    const oldSettlements = await db.monthlySettlements
      .where('month')
      .equals(month)
      .toArray();
    const toDelete = oldSettlements.filter((s) => !s.locked);
    for (const s of toDelete) {
      await db.monthlySettlements.delete(s.id);
    }
    // 写入新结算记录（保留未锁定记录的核定信息）
    for (const s of settlements) {
      const oldRecord = oldSettlements.find((o) => o.personId === s.personId && !o.locked);
      if (oldRecord) {
        // 保留核定信息
        s.settleStatus = oldRecord.settleStatus;
        s.settleNote = oldRecord.settleNote;
        s.verifiedAmount = oldRecord.verifiedAmount;
        s.actualRefunded = oldRecord.actualRefunded;
        s.actualPaid = oldRecord.actualPaid;
      }
      await db.monthlySettlements.put(s);
    }
  });

  await logOperation('生成月度结算', '结算', `${month} (${settlements.length}人)`);
  return settlements;
}

// 更新结算核定信息
export async function updateSettlement(
  id: string,
  data: Partial<MonthlySettlement>
): Promise<void> {
  const s = await db.monthlySettlements.get(id);
  if (!s || s.locked) return;
  await db.monthlySettlements.put({
    ...s,
    ...data,
    updatedAt: new Date().toISOString(),
  });
}

// 锁定月度结算
export async function lockSettlement(month: string): Promise<void> {
  const settlements = await db.monthlySettlements
    .where('month')
    .equals(month)
    .toArray();
  const now = new Date().toISOString();
  for (const s of settlements) {
    await db.monthlySettlements.put({
      ...s,
      locked: true,
      lockedAt: now,
      lockedBy: '管理员',
      updatedAt: now,
    });
  }
  await logOperation('锁定月度结算', '结算', month);
}

// 解锁月度结算（需填写原因）
export async function unlockSettlement(month: string, reason: string): Promise<void> {
  const settlements = await db.monthlySettlements
    .where('month')
    .equals(month)
    .toArray();
  const now = new Date().toISOString();
  for (const s of settlements) {
    await db.monthlySettlements.put({
      ...s,
      locked: false,
      lockedAt: undefined,
      lockedBy: undefined,
      settleNote: s.settleNote ? `${s.settleNote} | 解锁原因: ${reason}` : `解锁原因: ${reason}`,
      updatedAt: now,
    });
  }
  await logOperation('解锁月度结算', '结算', `${month}: ${reason}`);
}

// 获取月度结算列表
export async function getSettlements(month: string): Promise<MonthlySettlement[]> {
  return db.monthlySettlements.where('month').equals(month).toArray();
}

// ========== 月度账户及收支台账 ==========

// 获取或创建月度账户
export async function getOrCreateFundAccount(month: string): Promise<FundAccount> {
  const existing = await db.fundAccounts.where('month').equals(month).first();
  if (existing) return existing;

  const account: FundAccount = {
    id: genId(),
    month,
    openingBalance: 0, // 月初余额（分）
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  await db.fundAccounts.put(account);

  // 记录月初余额流水
  await db.fundTransactions.put({
    id: genId(),
    month,
    type: '月初余额',
    direction: '收入',
    amount: 0,
    date: month + '-01',
    status: '已确认',
    remark: '月初账户余额',
    createdAt: new Date().toISOString(),
  });

  return account;
}

// 登记资金流水
export async function addFundTransaction(data: Omit<FundTransaction, 'id' | 'createdAt'>): Promise<void> {
  const id = genId();
  await db.fundTransactions.put({
    ...data,
    id,
    createdAt: new Date().toISOString(),
  });
  await logOperation('登记资金流水', '结算', `${data.type}: ${centsToYuan(data.amount)}元`);
}

// 获取月度账户余额
export async function getAccountBalance(month: string): Promise<{
  openingBalance: number;
  totalIncome: number;
  totalExpense: number;
  balance: number;
}> {
  const account = await getOrCreateFundAccount(month);
  const transactions = await db.fundTransactions
    .where('month')
    .equals(month)
    .toArray();

  let totalIncome = 0;
  let totalExpense = 0;
  for (const t of transactions) {
    if (t.status !== '已确认') continue;
    if (t.type === '月初余额') continue;
    if (t.direction === '收入') totalIncome += t.amount;
    else totalExpense += t.amount;
  }

  const balance = account.openingBalance + totalIncome - totalExpense;
  return { openingBalance: account.openingBalance, totalIncome, totalExpense, balance };
}

// 获取资金流水列表
export async function getFundTransactions(month: string): Promise<FundTransaction[]> {
  return db.fundTransactions
    .where('month')
    .equals(month)
    .toArray()
    .then((txns) => txns.sort((a, b) => b.date.localeCompare(a.date)));
}

// 设置月初余额
export async function setOpeningBalance(month: string, amount: number): Promise<void> {
  const account = await getOrCreateFundAccount(month);
  await db.fundAccounts.put({
    ...account,
    openingBalance: amount,
    updatedAt: new Date().toISOString(),
  });
  // 更新月初余额流水
  const existingTx = await db.fundTransactions
    .where('month')
    .equals(month)
    .toArray();
  const openingTx = existingTx.find((t) => t.type === '月初余额');
  if (openingTx) {
    await db.fundTransactions.put({
      ...openingTx,
      amount,
      updatedAt: new Date().toISOString(),
    } as any);
  }
  await logOperation('设置月初余额', '结算', `${month}: ${centsToYuan(amount)}元`);
}

// ========== 工时池调剂 ==========

export async function addHourTransfer(data: Omit<HourTransfer, 'id' | 'createdAt'>): Promise<void> {
  const id = genId();
  await db.hourTransfers.put({
    ...data,
    id,
    createdAt: new Date().toISOString(),
  });
  await logOperation('工时调剂', '结算', `${data.fromPersonName} → ${data.toPersonName}: ${data.hours}h`);
}

export async function getHourTransfers(month: string): Promise<HourTransfer[]> {
  return db.hourTransfers
    .where('month')
    .equals(month)
    .toArray()
    .then((t) => t.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
}
