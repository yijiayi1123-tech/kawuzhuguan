// ========== 人员档案 ==========
export interface Personnel {
  id: string;
  name: string;
  studentId: string;
  college: string;
  phone: string;
  positionType: string; // 线上值班/线下值班/老师助管/研究生助管/候补
  teacher: string;       // 对接老师
  status: '在岗' | '请假' | '离职' | '半离职';
  joinDate: string;     // 入岗日期 YYYY-MM-DD
  leaveDate?: string;   // 离岗日期
  remark: string;
  createdAt: string;
  updatedAt: string;
}

// ========== 考勤活动 ==========
export interface AttendanceEvent {
  id: string;
  name: string;         // 活动名称
  type: '例会' | '值班' | '其他';
  date: string;         // YYYY-MM-DD
  startTime?: string;   // HH:mm
  endTime?: string;
  expectedPersonIds: string[]; // 应到人员ID列表
  remark: string;
  createdAt: string;
  updatedAt: string;
}

// ========== 个人考勤记录 ==========
export interface AttendanceRecord {
  id: string;
  eventId: string;       // 关联活动ID
  personId: string;      // 关联人员ID
  status: '线下' | '线上' | '请假' | '缺席' | '待登记';
  hours: number;         // 计入工时（正=增加，负=扣减），单位：分钟
  isDeduction: boolean;  // 是否为扣减
  customHours?: number;  // 管理员手动调整的分钟数
  adjustReason?: string; // 调整原因
  remark: string;
  createdAt: string;
  updatedAt: string;
}

// ========== 工作内容记录 ==========
export interface WorkRecord {
  id: string;
  personId: string;
  date: string;          // YYYY-MM-DD
  workType: string;      // 工作类型
  content: string;       // 工作内容
  startTime?: string;    // HH:mm
  endTime?: string;      // HH:mm
  durationMinutes: number; // 实际工作时长（分钟）
  countHours: boolean;   // 是否计入工时
  confirmed: boolean;    // 确认状态
  linkedAttendanceId?: string; // 关联的考勤记录ID（防重复计时）
  remark: string;
  createdAt: string;
  updatedAt: string;
}

// ========== 人工工时调整 ==========
export interface HourAdjustment {
  id: string;
  personId: string;
  month: string;         // YYYY-MM
  minutes: number;       // 调整分钟数（正=补录，负=扣减）
  reason: string;        // 调整原因（必填）
  createdAt: string;
}

// ========== 月度结算快照 ==========
export interface MonthlySettlement {
  id: string;
  month: string;         // YYYY-MM
  personId: string;
  actualHours: number;   // 实际总工时（小时）
  standardHours: number; // 标准工时
  diffHours: number;     // 工时差额
  theoreticalAmount: number; // 理论金额差额（元×100=分）
  settingsSnapshot?: Settings; // 当期设置快照
  verifiedAmount?: number;   // 核定补助金额（分）
  actualRefunded?: number;    // 实际已退金额（分）
  actualPaid?: number;       // 实际已补金额（分）
  settled: boolean;      // 是否已结算
  settleStatus: '待核算' | '待处理' | '部分完成' | '已结算';
  settleNote: string;
  locked: boolean;       // 是否锁定
  lockedAt?: string;
  lockedBy?: string;
  createdAt: string;
  updatedAt: string;
}

// ========== 月度账户 ==========
export interface FundAccount {
  id: string;
  month: string;         // YYYY-MM
  openingBalance: number; // 月初余额（分）
  createdAt: string;
  updatedAt: string;
}

// ========== 资金收支流水 ==========
export interface FundTransaction {
  id: string;
  month: string;         // YYYY-MM
  personId?: string;     // 关联人员
  personName?: string;
  type: '退款' | '补款' | '其他收入' | '其他支出' | '月初余额';
  direction: '收入' | '支出';
  amount: number;        // 金额（分）
  date: string;          // 发生日期
  status: '已确认' | '待确认';
  remark: string;
  createdAt: string;
}

// ========== 工时调剂记录 ==========
export interface HourTransfer {
  id: string;
  month: string;
  fromPersonId: string;  // 调剂来源
  fromPersonName: string;
  toPersonId: string;    // 调剂对象
  toPersonName: string;
  hours: number;         // 调剂工时（小时）
  refAmount: number;    // 对应参考金额（分）
  reason: string;
  createdAt: string;
}

// ========== 系统配置 ==========
export interface Settings {
  id: string;
  hourlyRate: number;       // 时薪（元/小时）
  standardHours: number;    // 月度标准工时（小时）
  standardSubsidy: number;  // 月度标准补助（元）
  meetingOfflineHours: number; // 例会线下计入工时（小时）
  absenceDeductionHours: number; // 缺席扣减工时（小时）
  updatedAt: string;
}

// ========== 操作日志 ==========
export interface OperationLog {
  id: string;
  action: string;       // 操作描述
  module: string;       // 模块名
  detail: string;       // 详细信息
  timestamp: string;
}

// ========== 工时统计结果 ==========
export interface HoursSummary {
  personId: string;
  personName: string;
  positionType: string;
  month: string;
  dutyMinutes: number;     // 值班工时（分钟）
  meetingMinutes: number;  // 例会工时（分钟）
  otherMinutes: number;    // 其他工作工时（分钟）
  deductionMinutes: number;// 扣减工时（分钟）
  adjustMinutes: number;   // 人工调整（分钟）
  totalMinutes: number;    // 实际总工时（分钟）
  totalHours: number;      // 实际总工时（小时）
  standardHours: number;   // 标准工时
  completionRate: number;  // 完成率
  diffHours: number;       // 工时差额（小时）
  theoreticalAmountCents?: number; // 理论金额差额（分）
}
