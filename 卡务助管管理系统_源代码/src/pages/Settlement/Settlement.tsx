import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  Tabs, Card, Row, Col, DatePicker, Button, Space, Table, Statistic,
  Modal, Form, Input, InputNumber, Select, Tag, App, Empty,
  Typography, Alert, Descriptions, Popconfirm,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  DownloadOutlined, LockOutlined, UnlockOutlined, PlusOutlined,
  DollarOutlined, ClockCircleOutlined, TeamOutlined,
} from '@ant-design/icons';
import ReactECharts from 'echarts-for-react';
import dayjs from 'dayjs';
import { db, getSettings, logOperation } from '../../db';
import {
  generateMonthlySettlement, getSettlements, updateSettlement,
  lockSettlement, unlockSettlement,
  addFundTransaction, getAccountBalance,
  getFundTransactions, setOpeningBalance,
  addHourTransfer, getHourTransfers,
} from '../../services/settlement';
import { exportSettlement, exportFundTransactions, downloadBlob } from '../../services/excel';
import { currentMonth, monthLabel, centsToYuan, yuanToCents } from '../../utils';
import { FUND_TYPES } from '../../constants';
import type {
  Personnel, MonthlySettlement, FundTransaction, HourTransfer,
} from '../../types';

const { Text } = Typography;
const { TextArea } = Input;

// ===== 结算明细行（合并人员 + 结算 + 资金流水聚合） =====
interface SettlementRow {
  key: string;
  settlement: MonthlySettlement;
  person: Personnel | undefined;
  standardSubsidy: number;        // 标准补助（元）
  theoreticalRefund: number;      // 理论应退（元，正值）
  theoreticalSupplement: number; // 理论应补（元，正值）
  actualRefunded: number;         // 实际已退（元，正值）
  actualSupplemented: number;    // 实际已补（元，正值）
  remainingAmount: number;       // 剩余待处理（元，正=应补 负=应退）
}

// ===== 资金流水行（关联人员名） =====
interface FundTxRow extends FundTransaction {
  key: string;
}

// ===== 工时调剂行（关联人员名） =====
interface TransferRow extends HourTransfer {
  key: string;
}

const Settlement: React.FC = () => {
  const { message } = App.useApp();

  // ===== 全局设置 =====
  const [settingsData, setSettingsData] = useState<{ hourlyRate: number; standardHours: number; standardSubsidy: number; meetingOfflineHours: number; absenceDeductionHours: number } | null>(null);

  // ===== Tab1: 月度核算总览 =====
  const [tab1Month, setTab1Month] = useState<string>(currentMonth());
  const [settlements, setSettlements] = useState<MonthlySettlement[]>([]);
  const [tab1FundTxns, setTab1FundTxns] = useState<FundTransaction[]>([]);
  const [allPersonnel, setAllPersonnel] = useState<Personnel[]>([]);
  const [tx1Loading, setTx1Loading] = useState(false);
  const [genLoading, setGenLoading] = useState(false);
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [editForm] = Form.useForm();
  const [editingSettlement, setEditingSettlement] = useState<MonthlySettlement | null>(null);
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [unlockModalVisible, setUnlockModalVisible] = useState(false);
  const [unlockForm] = Form.useForm();
  const [unlockSubmitting, setUnlockSubmitting] = useState(false);

  // ===== Tab2: 月度账户及收支台账 =====
  const [tab2Month, setTab2Month] = useState<string>(currentMonth());
  const [accountBalance, setAccountBalance] = useState<{
    openingBalance: number; totalIncome: number; totalExpense: number; balance: number;
  } | null>(null);
  const [fundTxns, setFundTxns] = useState<FundTransaction[]>([]);
  const [tx2Loading, setTx2Loading] = useState(false);
  const [openingModalVisible, setOpeningModalVisible] = useState(false);
  const [openingForm] = Form.useForm();
  const [openingSubmitting, setOpeningSubmitting] = useState(false);
  const [addTxnModalVisible, setAddTxnModalVisible] = useState(false);
  const [txnForm] = Form.useForm();
  const [txnSubmitting, setTxnSubmitting] = useState(false);

  // ===== Tab3: 工时池调剂 =====
  const [tab3Month, setTab3Month] = useState<string>(currentMonth());
  const [transfers, setTransfers] = useState<HourTransfer[]>([]);
  const [tx3Loading, setTx3Loading] = useState(false);
  const [transferModalVisible, setTransferModalVisible] = useState(false);
  const [transferForm] = Form.useForm();
  const [transferSubmitting, setTransferSubmitting] = useState(false);

  // ===== 加载设置 =====
  useEffect(() => {
    getSettings().then((s) => {
      if (s) setSettingsData({
        hourlyRate: s.hourlyRate,
        standardHours: s.standardHours,
        standardSubsidy: s.standardSubsidy,
        meetingOfflineHours: s.meetingOfflineHours,
        absenceDeductionHours: s.absenceDeductionHours,
      });
    });
  }, []);

  // ===== Tab1: 加载结算数据 =====
  const loadSettlements = useCallback(async (month: string) => {
    setTx1Loading(true);
    try {
      const [s, p, t] = await Promise.all([
        getSettlements(month),
        db.personnel.toArray(),
        getFundTransactions(month),
      ]);
      setSettlements(s);
      setAllPersonnel(p);
      setTab1FundTxns(t);
    } catch {
      message.error('加载结算数据失败');
    } finally {
      setTx1Loading(false);
    }
  }, [message]);

  useEffect(() => {
    loadSettlements(tab1Month);
  }, [tab1Month, loadSettlements]);

  // ===== Tab2: 加载账户及流水 =====
  const loadFundData = useCallback(async (month: string) => {
    setTx2Loading(true);
    try {
      const [bal, txns] = await Promise.all([
        getAccountBalance(month),
        getFundTransactions(month),
      ]);
      setAccountBalance(bal);
      setFundTxns(txns);
    } catch {
      message.error('加载资金数据失败');
    } finally {
      setTx2Loading(false);
    }
  }, [message]);

  useEffect(() => {
    loadFundData(tab2Month);
  }, [tab2Month, loadFundData]);

  // ===== Tab3: 加载调剂记录 =====
  const loadTransfers = useCallback(async (month: string) => {
    setTx3Loading(true);
    try {
      const t = await getHourTransfers(month);
      setTransfers(t);
    } catch {
      message.error('加载调剂记录失败');
    } finally {
      setTx3Loading(false);
    }
  }, [message]);

  useEffect(() => {
    loadTransfers(tab3Month);
  }, [tab3Month, loadTransfers]);

  // ===== 结算明细行计算 =====
  const settlementRows: SettlementRow[] = useMemo(() => {
    const personMap = new Map(allPersonnel.map((p) => [p.id, p]));
    // 聚合已确认的资金流水（按人员）
    const refundMap = new Map<string, number>(); // personId -> 已退（分）
    const supplementMap = new Map<string, number>(); // personId -> 已补（分）
    for (const t of tab1FundTxns) {
      if (t.status !== '已确认') continue;
      if (!t.personId) continue;
      if (t.type === '退款' && t.direction === '支出') {
        refundMap.set(t.personId, (refundMap.get(t.personId) ?? 0) + t.amount);
      } else if (t.type === '补款' && t.direction === '收入') {
        supplementMap.set(t.personId, (supplementMap.get(t.personId) ?? 0) + t.amount);
      }
    }

    return settlements.map((s) => {
      const person = personMap.get(s.personId);
      const theoreticalRefund = s.theoreticalAmount < 0 ? Math.abs(s.theoreticalAmount) : 0;
      const theoreticalSupplement = s.theoreticalAmount > 0 ? s.theoreticalAmount : 0;
      const actualRefunded = s.actualRefunded != null ? s.actualRefunded : (refundMap.get(s.personId) ?? 0);
      const actualSupplemented = s.actualPaid != null ? s.actualPaid : (supplementMap.get(s.personId) ?? 0);
      // 剩余 = 理论净额(分) - 实际净额(分)
      const remainingCents = s.theoreticalAmount - (actualSupplemented - actualRefunded);
      return {
        key: s.id,
        settlement: s,
        person,
        standardSubsidy: settingsData?.standardSubsidy ?? 0,
        theoreticalRefund,
        theoreticalSupplement,
        actualRefunded,
        actualSupplemented,
        remainingAmount: remainingCents,
      };
    });
  }, [settlements, allPersonnel, tab1FundTxns, settingsData]);

  // ===== Tab1 统计指标 =====
  const tab1Stats = useMemo(() => {
    const count = settlementRows.length;
    const stdHoursTotal = settlementRows.reduce((sum, r) => sum + r.settlement.standardHours, 0);
    const actualHoursTotal = settlementRows.reduce((sum, r) => sum + r.settlement.actualHours, 0);
    const overHoursTotal = settlementRows
      .reduce((sum, r) => sum + (r.settlement.diffHours > 0 ? r.settlement.diffHours : 0), 0);
    const underHoursTotal = settlementRows
      .reduce((sum, r) => sum + (r.settlement.diffHours < 0 ? Math.abs(r.settlement.diffHours) : 0), 0);
    const theoreticalSupplementTotal = settlementRows
      .reduce((sum, r) => sum + r.theoreticalSupplement, 0);
    const theoreticalRefundTotal = settlementRows
      .reduce((sum, r) => sum + r.theoreticalRefund, 0);
    const registeredTotal = settlementRows
      .reduce((sum, r) => sum + r.actualRefunded + r.actualSupplemented, 0);
    const pendingTotal = settlementRows
      .reduce((sum, r) => sum + Math.abs(r.remainingAmount), 0);
    return {
      count, stdHoursTotal, actualHoursTotal, overHoursTotal, underHoursTotal,
      theoreticalSupplementTotal, theoreticalRefundTotal, registeredTotal, pendingTotal,
    };
  }, [settlementRows]);

  // ===== Tab1: 判断是否锁定 =====
  const isLocked = useMemo(() => {
    if (settlements.length === 0) return false;
    return settlements.every((s) => s.locked);
  }, [settlements]);

  // ===== Tab1: 生成结算 =====
  const handleGenerate = async () => {
    setGenLoading(true);
    try {
      await generateMonthlySettlement(tab1Month);
      message.success(`${monthLabel(tab1Month)} 结算已生成`);
      await loadSettlements(tab1Month);
    } catch {
      message.error('生成结算失败');
    } finally {
      setGenLoading(false);
    }
  };

  // ===== Tab1: 编辑核定补助 =====
  const handleOpenEdit = (record: SettlementRow) => {
    setEditingSettlement(record.settlement);
    editForm.setFieldsValue({
      verifiedAmount: record.settlement.verifiedAmount != null
        ? centsToYuan(record.settlement.verifiedAmount)
        : undefined,
      actualRefunded: record.actualRefunded > 0 ? centsToYuan(record.actualRefunded) : undefined,
      actualPaid: record.actualSupplemented > 0 ? centsToYuan(record.actualSupplemented) : undefined,
      settleNote: record.settlement.settleNote,
    });
    setEditModalVisible(true);
  };

  const handleEditSubmit = async () => {
    if (!editingSettlement) return;
    try {
      const values = await editForm.validateFields();
      const verifiedCents = values.verifiedAmount != null ? yuanToCents(values.verifiedAmount) : undefined;
      const actualRefundedCents = values.actualRefunded != null ? yuanToCents(values.actualRefunded) : undefined;
      const actualPaidCents = values.actualPaid != null ? yuanToCents(values.actualPaid) : undefined;
      await updateSettlement(editingSettlement.id, {
        verifiedAmount: verifiedCents,
        actualRefunded: actualRefundedCents,
        actualPaid: actualPaidCents,
        settleNote: values.settleNote ?? '',
      });
      await logOperation('核定补助', '结算', `${editingSettlement.personId} ${tab1Month}`);
      message.success('核定补助已更新');
      setEditModalVisible(false);
      editForm.resetFields();
      setEditingSettlement(null);
      await loadSettlements(tab1Month);
    } catch {
      message.error('更新失败');
    } finally {
      setEditSubmitting(false);
    }
  };

  // ===== Tab1: 锁定 =====
  const handleLock = async () => {
    try {
      await lockSettlement(tab1Month);
      message.success(`${monthLabel(tab1Month)} 结算已锁定`);
      await loadSettlements(tab1Month);
    } catch {
      message.error('锁定失败');
    }
  };

  // ===== Tab1: 解锁 =====
  const handleOpenUnlock = () => {
    unlockForm.resetFields();
    setUnlockModalVisible(true);
  };

  const handleUnlockSubmit = async () => {
    try {
      const values = await unlockForm.validateFields();
      await unlockSettlement(tab1Month, values.reason);
      message.success('结算已解锁');
      setUnlockModalVisible(false);
      unlockForm.resetFields();
      await loadSettlements(tab1Month);
    } catch {
      message.error('解锁失败');
    } finally {
      setUnlockSubmitting(false);
    }
  };

  // ===== Tab1: 导出结算明细 =====
  const handleExportSettlement = async () => {
    try {
      const blob = await exportSettlement(tab1Month);
      downloadBlob(blob, `结算明细表_${tab1Month}`);
      message.success('导出成功');
    } catch {
      message.error('导出失败');
    }
  };

  // ===== Tab1: 结算明细表列 =====
  const settlementColumns: ColumnsType<SettlementRow> = [
    {
      title: '姓名',
      key: 'name',
      width: 90,
      fixed: 'left',
      render: (_: unknown, r: SettlementRow) => r.person?.name ?? '未知',
    },
    {
      title: '岗位类型',
      key: 'positionType',
      width: 100,
      render: (_: unknown, r: SettlementRow) => r.person?.positionType ?? '-',
    },
    {
      title: '标准工时',
      key: 'standardHours',
      width: 90,
      align: 'right',
      render: (_: unknown, r: SettlementRow) => r.settlement.standardHours.toFixed(1),
    },
    {
      title: '实际工时',
      key: 'actualHours',
      width: 90,
      align: 'right',
      render: (_: unknown, r: SettlementRow) => r.settlement.actualHours.toFixed(1),
    },
    {
      title: '工时差额',
      key: 'diffHours',
      width: 90,
      align: 'right',
      render: (_: unknown, r: SettlementRow) => (
        <Text type={r.settlement.diffHours >= 0 ? 'success' : 'danger'}>
          {r.settlement.diffHours >= 0 ? '+' : ''}{r.settlement.diffHours.toFixed(1)}
        </Text>
      ),
    },
    {
      title: '标准补助',
      key: 'standardSubsidy',
      width: 90,
      align: 'right',
      render: (_: unknown, r: SettlementRow) => r.standardSubsidy.toFixed(2),
    },
    {
      title: '理论金额差额',
      key: 'theoreticalAmount',
      width: 110,
      align: 'right',
      render: (_: unknown, r: SettlementRow) => {
        const yuan = centsToYuan(r.settlement.theoreticalAmount);
        return (
          <Text type={r.settlement.theoreticalAmount >= 0 ? 'success' : 'danger'}>
            {r.settlement.theoreticalAmount >= 0 ? '+' : ''}{yuan.toFixed(2)}
          </Text>
        );
      },
    },
    {
      title: '核定补助金额',
      key: 'verifiedAmount',
      width: 110,
      align: 'right',
      render: (_: unknown, r: SettlementRow) => {
        if (r.settlement.verifiedAmount == null) {
          return <Tag color="orange">待核定</Tag>;
        }
        return (
          <Button
            type="link"
            size="small"
            style={{ padding: 0 }}
            disabled={r.settlement.locked}
            onClick={() => handleOpenEdit(r)}
          >
            {centsToYuan(r.settlement.verifiedAmount).toFixed(2)}
          </Button>
        );
      },
    },
    {
      title: '应退金额',
      key: 'theoreticalRefund',
      width: 100,
      align: 'right',
      render: (_: unknown, r: SettlementRow) => (
        <Text type={r.theoreticalRefund > 0 ? 'danger' : undefined}>
          {r.theoreticalRefund > 0 ? centsToYuan(r.theoreticalRefund).toFixed(2) : '-'}
        </Text>
      ),
    },
    {
      title: '应补金额',
      key: 'theoreticalSupplement',
      width: 100,
      align: 'right',
      render: (_: unknown, r: SettlementRow) => (
        <Text type={r.theoreticalSupplement > 0 ? 'success' : undefined}>
          {r.theoreticalSupplement > 0 ? centsToYuan(r.theoreticalSupplement).toFixed(2) : '-'}
        </Text>
      ),
    },
    {
      title: '实际已退',
      key: 'actualRefunded',
      width: 90,
      align: 'right',
      render: (_: unknown, r: SettlementRow) => (
        r.actualRefunded > 0 ? centsToYuan(r.actualRefunded).toFixed(2) : '-'
      ),
    },
    {
      title: '实际已补',
      key: 'actualSupplemented',
      width: 90,
      align: 'right',
      render: (_: unknown, r: SettlementRow) => (
        r.actualSupplemented > 0 ? centsToYuan(r.actualSupplemented).toFixed(2) : '-'
      ),
    },
    {
      title: '剩余待处理',
      key: 'remainingAmount',
      width: 100,
      align: 'right',
      render: (_: unknown, r: SettlementRow) => {
        const yuan = centsToYuan(r.remainingAmount);
        if (Math.abs(yuan) < 0.005) return <Tag color="green">已结清</Tag>;
        return (
          <Text type={r.remainingAmount > 0 ? 'success' : 'danger'}>
            {r.remainingAmount > 0 ? '+' : ''}{yuan.toFixed(2)}
          </Text>
        );
      },
    },
    {
      title: '结算状态',
      key: 'settleStatus',
      width: 90,
      render: (_: unknown, r: SettlementRow) => {
        const colorMap: Record<string, string> = {
          '待核算': 'default', '待处理': 'orange', '部分完成': 'blue', '已结算': 'green',
        };
        return <Tag color={colorMap[r.settlement.settleStatus] ?? 'default'}>{r.settlement.settleStatus}</Tag>;
      },
    },
    {
      title: '备注',
      key: 'settleNote',
      width: 150,
      ellipsis: true,
      render: (_: unknown, r: SettlementRow) => r.settlement.settleNote || '-',
    },
  ];

  // ===== Tab1: 图表配置 =====
  const chartOption = useMemo(() => {
    const names = settlementRows.map((r) => r.person?.name ?? '未知');
    const data = settlementRows.map((r) => {
      const yuan = centsToYuan(r.settlement.theoreticalAmount);
      return {
        value: yuan,
        itemStyle: { color: yuan >= 0 ? '#52c41a' : '#ff4d4f' },
      };
    });
    return {
      tooltip: {
        trigger: 'axis',
        formatter: (params: { name: string; value: number }[]) => {
          const p = params[0];
          return `${p.name}<br/>理论金额差额: ${p.value >= 0 ? '+' : ''}${p.value.toFixed(2)}元`;
        },
      },
      grid: { left: '3%', right: '4%', bottom: '3%', containLabel: true },
      xAxis: {
        type: 'category',
        data: names,
        axisLabel: { rotate: names.length > 5 ? 30 : 0 },
      },
      yAxis: { type: 'value', name: '金额(元)' },
      series: [{
        type: 'bar',
        data,
        barMaxWidth: 40,
        markLine: {
          silent: true,
          data: [{ yAxis: 0 }],
          lineStyle: { color: '#999', type: 'solid' },
        },
      }],
    };
  }, [settlementRows]);

  // ===== Tab2: 资金流水列 =====
  const fundTxColumns: ColumnsType<FundTxRow> = [
    { title: '日期', dataIndex: 'date', key: 'date', width: 110 },
    { title: '关联人员', dataIndex: 'personName', key: 'personName', width: 100, render: (v: string) => v || '-' },
    { title: '业务类型', dataIndex: 'type', key: 'type', width: 100, render: (t: string) => <Tag>{t}</Tag> },
    { title: '方向', dataIndex: 'direction', key: 'direction', width: 80, render: (d: string) => <Tag color={d === '收入' ? 'green' : 'red'}>{d}</Tag> },
    {
      title: '金额(元)', dataIndex: 'amount', key: 'amount', width: 110, align: 'right',
      render: (v: number) => centsToYuan(v).toFixed(2),
    },
    {
      title: '状态', dataIndex: 'status', key: 'status', width: 90,
      render: (s: string) => <Tag color={s === '已确认' ? 'green' : 'orange'}>{s}</Tag>,
    },
    { title: '备注', dataIndex: 'remark', key: 'remark', ellipsis: true },
  ];

  // ===== Tab2: 导出收支台账 =====
  const handleExportFund = async () => {
    try {
      const blob = await exportFundTransactions(tab2Month);
      downloadBlob(blob, `资金收支台账_${tab2Month}`);
      message.success('导出成功');
    } catch {
      message.error('导出失败');
    }
  };

  // ===== Tab2: 设置月初余额 =====
  const handleOpenOpening = () => {
    openingForm.setFieldsValue({
      amount: accountBalance ? centsToYuan(accountBalance.openingBalance) : 0,
    });
    setOpeningModalVisible(true);
  };

  const handleOpeningSubmit = async () => {
    try {
      const values = await openingForm.validateFields();
      const cents = yuanToCents(values.amount);
      await setOpeningBalance(tab2Month, cents);
      message.success('月初余额已更新');
      setOpeningModalVisible(false);
      openingForm.resetFields();
      await loadFundData(tab2Month);
    } catch {
      message.error('设置失败');
    } finally {
      setOpeningSubmitting(false);
    }
  };

  // ===== Tab2: 登记流水 =====
  const handleOpenAddTxn = () => {
    txnForm.resetFields();
    txnForm.setFieldsValue({
      date: dayjs(),
      direction: '收入',
      type: FUND_TYPES[0],
    });
    setAddTxnModalVisible(true);
  };

  const handleAddTxnSubmit = async () => {
    try {
      const values = await txnForm.validateFields();
      const person = allPersonnel.find((p) => p.id === values.personId);
      await addFundTransaction({
        month: tab2Month,
        personId: values.personId || undefined,
        personName: person?.name,
        type: values.type as FundTransaction['type'],
        direction: values.direction as FundTransaction['direction'],
        amount: yuanToCents(values.amount),
        date: values.date.format('YYYY-MM-DD'),
        status: '已确认',
        remark: values.remark || '',
      });
      message.success('流水已登记');
      setAddTxnModalVisible(false);
      txnForm.resetFields();
      await loadFundData(tab2Month);
    } catch {
      message.error('登记失败');
    } finally {
      setTxnSubmitting(false);
    }
  };

  // ===== Tab3: 调剂列 =====
  const transferColumns: ColumnsType<TransferRow> = [
    { title: '来源人员', dataIndex: 'fromPersonName', key: 'fromPersonName', width: 100 },
    { title: '目标人员', dataIndex: 'toPersonName', key: 'toPersonName', width: 100 },
    {
      title: '调剂工时', dataIndex: 'hours', key: 'hours', width: 100, align: 'right',
      render: (v: number) => <Text type="success">+{v.toFixed(1)}h</Text>,
    },
    {
      title: '参考金额', dataIndex: 'refAmount', key: 'refAmount', width: 110, align: 'right',
      render: (v: number) => centsToYuan(v).toFixed(2),
    },
    { title: '原因', dataIndex: 'reason', key: 'reason', ellipsis: true },
    {
      title: '创建时间', dataIndex: 'createdAt', key: 'createdAt', width: 160,
      render: (v: string) => dayjs(v).format('YYYY-MM-DD HH:mm'),
    },
  ];

  // ===== Tab3: 超额/不足人员列表 =====
  const overHoursPersons = useMemo(() => {
    return settlementRows
      .filter((r) => r.settlement.diffHours > 0)
      .sort((a, b) => b.settlement.diffHours - a.settlement.diffHours);
  }, [settlementRows]);

  const underHoursPersons = useMemo(() => {
    return settlementRows
      .filter((r) => r.settlement.diffHours < 0)
      .sort((a, b) => a.settlement.diffHours - b.settlement.diffHours);
  }, [settlementRows]);

  // ===== Tab3: 新增调剂 =====
  const handleOpenTransfer = () => {
    transferForm.resetFields();
    setTransferModalVisible(true);
  };

  const handleTransferSubmit = async () => {
    try {
      const values = await transferForm.validateFields();
      const fromPerson = allPersonnel.find((p) => p.id === values.fromPersonId);
      const toPerson = allPersonnel.find((p) => p.id === values.toPersonId);
      const refAmount = yuanToCents(values.hours * (settingsData?.hourlyRate ?? 0));
      await addHourTransfer({
        month: tab3Month,
        fromPersonId: values.fromPersonId,
        fromPersonName: fromPerson?.name ?? '',
        toPersonId: values.toPersonId,
        toPersonName: toPerson?.name ?? '',
        hours: values.hours,
        refAmount,
        reason: values.reason,
      });
      message.success('调剂记录已添加');
      setTransferModalVisible(false);
      transferForm.resetFields();
      await loadTransfers(tab3Month);
    } catch {
      message.error('添加失败');
    } finally {
      setTransferSubmitting(false);
    }
  };

  // ===== 渲染 Tab1 =====
  const renderTab1 = () => (
    <div>
      {/* 工具栏 */}
      <Space style={{ marginBottom: 16 }} wrap>
        <DatePicker
          picker="month"
          format="YYYY-MM"
          value={dayjs(`${tab1Month}-01`)}
          onChange={(v) => setTab1Month(v ? v.format('YYYY-MM') : currentMonth())}
          allowClear={false}
        />
        <Text type="secondary">{monthLabel(tab1Month)}</Text>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          loading={genLoading}
          onClick={handleGenerate}
        >
          生成结算
        </Button>
        <Button icon={<DownloadOutlined />} onClick={handleExportSettlement}>
          导出明细
        </Button>
        {isLocked ? (
          <Button icon={<UnlockOutlined />} onClick={handleOpenUnlock}>
            解锁结算
          </Button>
        ) : (
          <Popconfirm
            title="确认锁定该月结算？"
            description="锁定后将保存结算快照，后续默认规则修改不影响已锁定月份。"
            onConfirm={handleLock}
            okText="确认锁定"
            cancelText="取消"
          >
            <Button icon={<LockOutlined />}>锁定结算</Button>
          </Popconfirm>
        )}
      </Space>

      {isLocked && (
        <Alert
          style={{ marginBottom: 16 }}
          type="warning"
          message={`${monthLabel(tab1Month)} 结算已锁定`}
          description="锁定后结算快照已保存，后续默认规则修改不影响该月数据。如需修改请先解锁。"
          showIcon
        />
      )}

      {/* 统计卡片 */}
      <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
        <Col xs={12} sm={8} lg={6} xl={3}>
          <Card size="small">
            <Statistic title="参与核算人数" value={tab1Stats.count} suffix="人" prefix={<TeamOutlined />} />
          </Card>
        </Col>
        <Col xs={12} sm={8} lg={6} xl={3}>
          <Card size="small">
            <Statistic title="标准工时总量" value={tab1Stats.stdHoursTotal} precision={1} suffix="h" prefix={<ClockCircleOutlined />} />
          </Card>
        </Col>
        <Col xs={12} sm={8} lg={6} xl={3}>
          <Card size="small">
            <Statistic title="实际工时总量" value={tab1Stats.actualHoursTotal} precision={1} suffix="h" />
          </Card>
        </Col>
        <Col xs={12} sm={8} lg={6} xl={3}>
          <Card size="small">
            <Statistic title="超额工时总量" value={tab1Stats.overHoursTotal} precision={1} suffix="h" valueStyle={{ color: '#3f8600' }} />
          </Card>
        </Col>
        <Col xs={12} sm={8} lg={6} xl={3}>
          <Card size="small">
            <Statistic title="不足工时总量" value={tab1Stats.underHoursTotal} precision={1} suffix="h" valueStyle={{ color: '#cf1322' }} />
          </Card>
        </Col>
        <Col xs={12} sm={8} lg={6} xl={3}>
          <Card size="small">
            <Statistic title="理论应补金额" value={centsToYuan(tab1Stats.theoreticalSupplementTotal)} precision={2} prefix={<DollarOutlined />} valueStyle={{ color: '#3f8600' }} />
          </Card>
        </Col>
        <Col xs={12} sm={8} lg={6} xl={3}>
          <Card size="small">
            <Statistic title="理论应退金额" value={centsToYuan(tab1Stats.theoreticalRefundTotal)} precision={2} valueStyle={{ color: '#cf1322' }} />
          </Card>
        </Col>
        <Col xs={12} sm={8} lg={6} xl={3}>
          <Card size="small">
            <Statistic title="已登记补退金额" value={centsToYuan(tab1Stats.registeredTotal)} precision={2} />
          </Card>
        </Col>
        <Col xs={12} sm={8} lg={6} xl={3}>
          <Card size="small">
            <Statistic title="尚未处理金额" value={centsToYuan(tab1Stats.pendingTotal)} precision={2} valueStyle={{ color: '#d48806' }} />
          </Card>
        </Col>
      </Row>

      {/* 结算明细表 */}
      <Card
        size="small"
        title="个人结算明细"
        extra={<Text type="secondary">核定补助/实际已退/实际已补可点击编辑（锁定后不可修改）</Text>}
      >
        <Table
          columns={settlementColumns}
          dataSource={settlementRows}
          rowKey="key"
          loading={tx1Loading}
          scroll={{ x: 1800 }}
          size="small"
          pagination={{ pageSize: 10, showSizeChanger: true, showTotal: (t) => `共 ${t} 人` }}
          locale={{ emptyText: <Empty description="暂无结算数据，请先生成结算" /> }}
        />
      </Card>

      {/* 图表 */}
      {settlementRows.length > 0 && (
        <Card size="small" style={{ marginTop: 16 }} title="理论金额差额分布">
          <ReactECharts option={chartOption} style={{ height: 320 }} opts={{ renderer: 'svg' }} />
        </Card>
      )}

      {/* 编辑核定补助 Modal */}
      <Modal
        title="编辑结算核定"
        open={editModalVisible}
        onCancel={() => { setEditModalVisible(false); editForm.resetFields(); setEditingSettlement(null); }}
        onOk={handleEditSubmit}
        confirmLoading={editSubmitting}
        okText="保存"
        cancelText="取消"
        destroyOnClose
      >
        {editingSettlement && (
          <div>
            <Descriptions size="small" column={2} style={{ marginBottom: 16 }}>
              <Descriptions.Item label="人员">{editingSettlement.personId}</Descriptions.Item>
              <Descriptions.Item label="理论金额差额">
                {centsToYuan(editingSettlement.theoreticalAmount).toFixed(2)} 元
              </Descriptions.Item>
            </Descriptions>
            <Form form={editForm} layout="vertical">
              <Form.Item
                name="verifiedAmount"
                label="核定补助金额（元）"
                rules={[{ required: true, message: '请输入核定补助金额' }]}
                extra="留空或输入0表示不核定；理论金额差额 = (实际工时 - 标准工时) × 时薪"
              >
                <InputNumber style={{ width: '100%' }} precision={2} placeholder="请输入核定补助金额" />
              </Form.Item>
              <Form.Item
                name="actualRefunded"
                label="实际已退金额（元）"
                extra="从已确认的退款流水汇总，留空表示未退"
              >
                <InputNumber style={{ width: '100%' }} precision={2} min={0} placeholder="实际已退金额" />
              </Form.Item>
              <Form.Item
                name="actualPaid"
                label="实际已补金额（元）"
                extra="从已确认的补款流水汇总，留空表示未补"
              >
                <InputNumber style={{ width: '100%' }} precision={2} min={0} placeholder="实际已补金额" />
              </Form.Item>
              <Form.Item name="settleNote" label="备注">
                <TextArea rows={2} placeholder="核定说明" />
              </Form.Item>
            </Form>
          </div>
        )}
      </Modal>

      {/* 解锁 Modal */}
      <Modal
        title="解锁结算"
        open={unlockModalVisible}
        onCancel={() => { setUnlockModalVisible(false); unlockForm.resetFields(); }}
        onOk={handleUnlockSubmit}
        confirmLoading={unlockSubmitting}
        okText="确认解锁"
        cancelText="取消"
        destroyOnClose
      >
        <Alert
          type="warning"
          message="解锁后该月结算将恢复可编辑状态"
          style={{ marginBottom: 16 }}
          showIcon
        />
        <Form form={unlockForm} layout="vertical">
          <Form.Item
            name="reason"
            label="解锁原因"
            rules={[{ required: true, message: '请填写解锁原因' }]}
          >
            <TextArea rows={3} placeholder="请输入解锁原因（必填）" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );

  // ===== 渲染 Tab2 =====
  const renderTab2 = () => (
    <div>
      {/* 工具栏 */}
      <Space style={{ marginBottom: 16 }} wrap>
        <DatePicker
          picker="month"
          format="YYYY-MM"
          value={dayjs(`${tab2Month}-01`)}
          onChange={(v) => setTab2Month(v ? v.format('YYYY-MM') : currentMonth())}
          allowClear={false}
        />
        <Text type="secondary">{monthLabel(tab2Month)}</Text>
        <Button icon={<DollarOutlined />} onClick={handleOpenOpening}>设置月初余额</Button>
        <Button type="primary" icon={<PlusOutlined />} onClick={handleOpenAddTxn}>登记流水</Button>
        <Button icon={<DownloadOutlined />} onClick={handleExportFund}>导出台账</Button>
      </Space>

      {/* 账户余额卡片 */}
      <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
        <Col xs={12} sm={6}>
          <Card size="small">
            <Statistic
              title="月初余额"
              value={accountBalance ? centsToYuan(accountBalance.openingBalance) : 0}
              precision={2}
              prefix={<DollarOutlined />}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card size="small">
            <Statistic
              title="本月收入合计"
              value={accountBalance ? centsToYuan(accountBalance.totalIncome) : 0}
              precision={2}
              valueStyle={{ color: '#3f8600' }}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card size="small">
            <Statistic
              title="本月支出合计"
              value={accountBalance ? centsToYuan(accountBalance.totalExpense) : 0}
              precision={2}
              valueStyle={{ color: '#cf1322' }}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card size="small">
            <Statistic
              title="当前账户余额"
              value={accountBalance ? centsToYuan(accountBalance.balance) : 0}
              precision={2}
              valueStyle={{ color: '#1890ff' }}
            />
          </Card>
        </Col>
      </Row>

      {/* 资金流水表 */}
      <Card size="small" title="资金流水台账">
        <Table
          columns={fundTxColumns}
          dataSource={fundTxns.map((t) => ({ ...t, key: t.id }))}
          rowKey="key"
          loading={tx2Loading}
          size="small"
          scroll={{ x: 800 }}
          pagination={{ pageSize: 10, showSizeChanger: true, showTotal: (t) => `共 ${t} 条` }}
          locale={{ emptyText: <Empty description="暂无资金流水" /> }}
        />
      </Card>

      {/* 设置月初余额 Modal */}
      <Modal
        title="设置月初余额"
        open={openingModalVisible}
        onCancel={() => { setOpeningModalVisible(false); openingForm.resetFields(); }}
        onOk={handleOpeningSubmit}
        confirmLoading={openingSubmitting}
        okText="保存"
        cancelText="取消"
        destroyOnClose
      >
        <Form form={openingForm} layout="vertical">
          <Form.Item
            name="amount"
            label="月初余额（元）"
            rules={[{ required: true, message: '请输入金额' }]}
          >
            <InputNumber style={{ width: '100%' }} precision={2} min={0} />
          </Form.Item>
          <Alert type="info" message="设置后月初余额流水记录将同步更新" showIcon />
        </Form>
      </Modal>

      {/* 登记流水 Modal */}
      <Modal
        title="登记资金流水"
        open={addTxnModalVisible}
        onCancel={() => { setAddTxnModalVisible(false); txnForm.resetFields(); }}
        onOk={handleAddTxnSubmit}
        confirmLoading={txnSubmitting}
        okText="登记"
        cancelText="取消"
        destroyOnClose
        width={560}
      >
        <Form form={txnForm} layout="vertical">
          <Form.Item name="type" label="业务类型" rules={[{ required: true, message: '请选择类型' }]}>
            <Select options={FUND_TYPES.map((t) => ({ label: t, value: t }))} />
          </Form.Item>
          <Form.Item name="direction" label="方向" rules={[{ required: true, message: '请选择方向' }]}>
            <Select
              options={[
                { label: '收入', value: '收入' },
                { label: '支出', value: '支出' },
              ]}
            />
          </Form.Item>
          <Form.Item name="amount" label="金额（元）" rules={[{ required: true, message: '请输入金额' }]}>
            <InputNumber style={{ width: '100%' }} precision={2} min={0} />
          </Form.Item>
          <Form.Item name="personId" label="关联人员">
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="选择关联人员（可选）"
              options={allPersonnel.map((p) => ({ label: p.name, value: p.id }))}
            />
          </Form.Item>
          <Form.Item name="date" label="日期" rules={[{ required: true, message: '请选择日期' }]}>
            <DatePicker style={{ width: '100%' }} format="YYYY-MM-DD" />
          </Form.Item>
          <Form.Item name="remark" label="备注">
            <TextArea rows={2} placeholder="备注" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );

  // ===== 渲染 Tab3 =====
  const renderTab3 = () => (
    <div>
      {/* 工具栏 */}
      <Space style={{ marginBottom: 16 }} wrap>
        <DatePicker
          picker="month"
          format="YYYY-MM"
          value={dayjs(`${tab3Month}-01`)}
          onChange={(v) => setTab3Month(v ? v.format('YYYY-MM') : currentMonth())}
          allowClear={false}
        />
        <Text type="secondary">{monthLabel(tab3Month)}</Text>
        <Button type="primary" icon={<PlusOutlined />} onClick={handleOpenTransfer}>新增调剂</Button>
      </Space>

      {/* 超额 / 不足人员列表 */}
      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col xs={24} lg={12}>
          <Card size="small" title={`超额工时人员（${overHoursPersons.length} 人）`}>
            <Table
              size="small"
              rowKey="key"
              pagination={false}
              dataSource={overHoursPersons}
              locale={{ emptyText: <Empty description="暂无超额人员" /> }}
              columns={[
                { title: '姓名', key: 'name', width: 100, render: (_: unknown, r: SettlementRow) => r.person?.name ?? '-' },
                { title: '超额工时', key: 'diff', width: 100, align: 'right', render: (_: unknown, r: SettlementRow) => <Text type="success">+{r.settlement.diffHours.toFixed(1)}h</Text> },
                { title: '理论应补', key: 'supp', width: 100, align: 'right', render: (_: unknown, r: SettlementRow) => r.theoreticalSupplement > 0 ? centsToYuan(r.theoreticalSupplement).toFixed(2) : '-' },
              ]}
            />
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card size="small" title={`工时不足人员（${underHoursPersons.length} 人）`}>
            <Table
              size="small"
              rowKey="key"
              pagination={false}
              dataSource={underHoursPersons}
              locale={{ emptyText: <Empty description="暂无不足人员" /> }}
              columns={[
                { title: '姓名', key: 'name', width: 100, render: (_: unknown, r: SettlementRow) => r.person?.name ?? '-' },
                { title: '不足工时', key: 'diff', width: 100, align: 'right', render: (_: unknown, r: SettlementRow) => <Text type="danger">{r.settlement.diffHours.toFixed(1)}h</Text> },
                { title: '理论应退', key: 'ref', width: 100, align: 'right', render: (_: unknown, r: SettlementRow) => r.theoreticalRefund > 0 ? centsToYuan(r.theoreticalRefund).toFixed(2) : '-' },
              ]}
            />
          </Card>
        </Col>
      </Row>

      {/* 调剂记录表 */}
      <Card size="small" title="工时池调剂记录">
        <Table
          columns={transferColumns}
          dataSource={transfers.map((t) => ({ ...t, key: t.id }))}
          rowKey="key"
          loading={tx3Loading}
          size="small"
          scroll={{ x: 600 }}
          pagination={{ pageSize: 10, showSizeChanger: true, showTotal: (t) => `共 ${t} 条` }}
          locale={{ emptyText: <Empty description="暂无调剂记录" /> }}
        />
      </Card>

      {/* 新增调剂 Modal */}
      <Modal
        title="新增工时调剂"
        open={transferModalVisible}
        onCancel={() => { setTransferModalVisible(false); transferForm.resetFields(); }}
        onOk={handleTransferSubmit}
        confirmLoading={transferSubmitting}
        okText="保存"
        cancelText="取消"
        destroyOnClose
      >
        <Form form={transferForm} layout="vertical">
          <Form.Item name="fromPersonId" label="来源人员（超额方）" rules={[{ required: true, message: '请选择来源人员' }]}>
            <Select
              showSearch
              optionFilterProp="label"
              placeholder="选择来源人员"
              options={overHoursPersons.map((r) => ({ label: `${r.person?.name ?? ''} (超额${r.settlement.diffHours.toFixed(1)}h)`, value: r.settlement.personId }))}
            />
          </Form.Item>
          <Form.Item name="toPersonId" label="目标人员（不足方）" rules={[{ required: true, message: '请选择目标人员' }]}>
            <Select
              showSearch
              optionFilterProp="label"
              placeholder="选择目标人员"
              options={underHoursPersons.map((r) => ({ label: `${r.person?.name ?? ''} (不足${r.settlement.diffHours.toFixed(1)}h)`, value: r.settlement.personId }))}
            />
          </Form.Item>
          <Form.Item name="hours" label="调剂工时（小时）" rules={[{ required: true, message: '请输入调剂工时' }]}>
            <InputNumber style={{ width: '100%' }} precision={1} min={0} max={40} />
          </Form.Item>
          <Form.Item name="reason" label="原因" rules={[{ required: true, message: '请输入原因' }]}>
            <TextArea rows={3} placeholder="调剂原因（必填）" />
          </Form.Item>
          {settingsData && (
            <Alert
              type="info"
              message={`参考金额 = 调剂工时 × 时薪(${settingsData.hourlyRate}元/h)，保存时自动计算`}
              showIcon
            />
          )}
        </Form>
      </Modal>
    </div>
  );

  return (
    <div>
      <Tabs
        defaultActiveKey="overview"
        items={[
          {
            key: 'overview',
            label: '月度核算总览',
            children: renderTab1(),
          },
          {
            key: 'fund',
            label: '月度账户及收支台账',
            children: renderTab2(),
          },
          {
            key: 'transfer',
            label: '工时池调剂',
            children: renderTab3(),
          },
        ]}
      />
    </div>
  );
};

export default Settlement;
