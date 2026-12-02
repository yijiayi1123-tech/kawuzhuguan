// 岗位类型选项
export const POSITION_TYPES = ['线上值班', '线下值班', '老师助管', '研究生助管', '候补'] as const;

// 在岗状态选项
export const PERSON_STATUS = ['在岗', '请假', '离职', '半离职'] as const;

// 考勤活动类型
export const EVENT_TYPES = ['例会', '值班', '其他'] as const;

// 考勤状态
export const ATTENDANCE_STATUS = ['线下', '线上', '请假', '缺席', '待登记'] as const;

// 结算状态
export const SETTLE_STATUS = ['待核算', '待处理', '部分完成', '已结算'] as const;

// 业务类型
export const FUND_TYPES = ['退款', '补款', '其他收入', '其他支出', '月初余额'] as const;

// 默认系统参数
export const DEFAULT_SETTINGS = {
  hourlyRate: 12,
  standardHours: 40,
  standardSubsidy: 480,
  meetingOfflineHours: 2,
  absenceDeductionHours: 2,
} as const;

// 考勤状态对应的工时计算规则（分钟）
// 线下：+meetingOfflineHours*60，线上：0，请假：0，缺席：-absenceDeductionHours*60
export function getStatusMinutes(
  status: string,
  meetingHours: number,
  absenceHours: number
): { minutes: number; isDeduction: boolean } {
  switch (status) {
    case '线下':
      return { minutes: Math.round(meetingHours * 60), isDeduction: false };
    case '线上':
      return { minutes: 0, isDeduction: false };
    case '请假':
      return { minutes: 0, isDeduction: false };
    case '缺席':
      return { minutes: -Math.round(absenceHours * 60), isDeduction: true };
    default:
      return { minutes: 0, isDeduction: false };
  }
}
