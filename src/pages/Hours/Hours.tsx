import React, { useEffect, useState, useCallback } from 'react';
import {
  Table, Button, Space, Select, Modal, Form, DatePicker,
  Input, App, Upload, Tag, Card, Empty, Radio,
  Alert, Typography, Spin,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { UploadProps } from 'antd';
import {
  DownloadOutlined, UploadOutlined,
  BarChartOutlined,
} from '@ant-design/icons';
import ReactECharts from 'echarts-for-react';
import dayjs from 'dayjs';
import { db, logOperation } from '../../db';
import {
  calcAllPersonsMonthHours, getHoursDetail,
} from '../../services/hours';
import {
  exportHoursSummary, downloadBlob,
  previewHoursImport, confirmHoursImport,
  readExcel,
} from '../../services/excel';
import {
  currentMonth, monthLabel, minutesToHours, genId,
} from '../../utils';
import type {
  Personnel, HoursSummary, HourAdjustment,
  AttendanceRecord, WorkRecord,
} from '../../types';

const { TextArea } = Input;
const { Text } = Typography;

type ViewMode = 'month' | 'day' | 'week' | 'semester';

interface AttendanceDetailRow extends AttendanceRecord {
  eventName: string;
  eventType: string;
  eventDate: string;
}

interface DetailData {
  attendance: AttendanceDetailRow[];
  workRecords: WorkRecord[];
  adjustments: HourAdjustment[];
}

// 计算单个人员在指定日期范围内的工时汇总（用于按日/按周视图）
async function calcPersonRangeHours(
  personId: string,
  startDate: string,
  endDate: string,
  targetMonth: string,
  standardHours: number
): Promise<HoursSummary> {
  const events = await db.attendanceEvents.toArray();
  const attendanceRecords = await db.attendanceRecords
    .where('personId')
    .equals(personId)
    .toArray();
  const workRecords = await db.workRecords
    .where('personId')
    .equals(personId)
    .toArray();
  const person = await db.personnel.get(personId);

  let dutyMinutes = 0;
  let meetingMinutes = 0;
  let otherMinutes = 0;
  let deductionMinutes = 0;

  for (const record of attendanceRecords) {
    const event = events.find((e) => e.id === record.eventId);
    if (!event) continue;
    if (event.date < startDate || event.date > endDate) continue;
    if (record.isDeduction) {
      deductionMinutes += Math.abs(record.hours);
    } else if (event.type === '值班') {
      dutyMinutes += record.hours;
    } else if (event.type === '例会') {
      meetingMinutes += record.hours;
    }
  }

  for (const wr of workRecords) {
    if (wr.date < startDate || wr.date > endDate) continue;
    if (!wr.countHours) continue;
    if (wr.linkedAttendanceId) continue;
    otherMinutes += wr.durationMinutes;
  }

  // 按日/按周视图不拆分月度人工调整，调整工时记为 0（明细展开仍可查看）
  const adjustMinutes = 0;

  const totalMinutes =
    dutyMinutes + meetingMinutes + otherMinutes - deductionMinutes + adjustMinutes;
  const totalHours = minutesToHours(totalMinutes);
  const diffHours = Math.round((totalMinutes / 60 - standardHours) * 10) / 10;
  const completionRate =
    standardHours > 0 ? Math.round((totalMinutes / 60 / standardHours) * 100) : 0;

  return {
    personId,
    personName: person?.name ?? '未知',
    positionType: person?.positionType ?? '',
    month: targetMonth,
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
  };
}

const Hours: React.FC = () => {
  const { message } = App.useApp();

  // ===== 基础状态 =====
  const [month, setMonth] = useState<string>(currentMonth());
  const [viewMode, setViewMode] = useState<ViewMode>('month');
  const [filterDate, setFilterDate] = useState<string>('');
  const [summaries, setSummaries] = useState<HoursSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [allPersonnel, setAllPersonnel] = useState<Personnel[]>([]);

  // ===== 展开详情 =====
  const [expandedRowKeys, setExpandedRowKeys] = useState<string[]>([]);
  const [detailCache, setDetailCache] = useState<Record<string, DetailData>>({});
  const [detailLoading, setDetailLoading] = useState<Record<string, boolean>>({});

  // ===== 人工调整弹窗 =====
  const [adjustModalVisible, setAdjustModalVisible] = useState(false);
  const [adjustForm] = Form.useForm();
  const [adjustSubmitting, setAdjustSubmitting] = useState(false);
  const [adjustPersonId, setAdjustPersonId] = useState<string>('');

  // ===== 导入弹窗 =====
  const [importModalVisible, setImportModalVisible] = useState(false);
  const [importPreview, setImportPreview] = useState<{
    valid: { name: string; studentId: string; month: string; hours: number }[];
    errors: { row: number; message: string }[];
  } | null>(null);
  const [importMonth, setImportMonth] = useState<string>(currentMonth());
  const [importSubmitting, setImportSubmitting] = useState(false);

  // ===== 加载工时汇总 =====
  const loadSummaries = useCallback(async (targetMonth: string, mode: ViewMode) => {
    setLoading(true);
    try {
      if (mode === 'semester') {
        // 学期视图：聚合多月份工时
        const [yearStr, mStr] = targetMonth.split('-');
        const year = parseInt(yearStr, 10);
        const monthNum = parseInt(mStr, 10);
        // 秋季学期 9月-次年1月，春季学期 2月-7月
        let startYM: string;
        let endYM: string;
        if (monthNum >= 9 || monthNum <= 1) {
          startYM = `${year}-09`;
          endYM = `${year}-12`;
          if (monthNum <= 1) {
            endYM = `${year + 1}-01`;
          }
        } else {
          startYM = `${year}-02`;
          endYM = `${year}-07`;
        }

        const months: string[] = [];
        let cur = dayjs(startYM + '-01');
        const end = dayjs(endYM + '-01');
        while (cur.isBefore(end) || cur.isSame(end, 'month')) {
          months.push(cur.format('YYYY-MM'));
          cur = cur.add(1, 'month');
        }

        const allResults = await Promise.all(
          months.map((m) => calcAllPersonsMonthHours(m))
        );

        // 按人员聚合
        const personMap = new Map<string, HoursSummary>();
        for (const monthData of allResults) {
          for (const s of monthData) {
            const existing = personMap.get(s.personId);
            if (existing) {
              const totalMin = existing.totalMinutes + s.totalMinutes;
              const totalHrs = minutesToHours(totalMin);
              personMap.set(s.personId, {
                ...existing,
                dutyMinutes: existing.dutyMinutes + s.dutyMinutes,
                meetingMinutes: existing.meetingMinutes + s.meetingMinutes,
                otherMinutes: existing.otherMinutes + s.otherMinutes,
                deductionMinutes: existing.deductionMinutes + s.deductionMinutes,
                adjustMinutes: existing.adjustMinutes + s.adjustMinutes,
                totalMinutes: totalMin,
                totalHours: totalHrs,
                diffHours: Math.round((totalHrs - existing.standardHours) * 10) / 10,
                completionRate:
                  existing.standardHours > 0
                    ? Math.round((totalHrs / existing.standardHours) * 100)
                    : 0,
                month: targetMonth,
              });
            } else {
              personMap.set(s.personId, { ...s, month: targetMonth });
            }
          }
        }

        const aggregated = Array.from(personMap.values()).sort(
          (a, b) => b.totalMinutes - a.totalMinutes
        );
        setSummaries(aggregated);
        setAllPersonnel(await db.personnel.toArray());
      } else if ((mode === 'day' || mode === 'week') && filterDate) {
        // 按日/按周视图：按 filterDate 过滤，汇总只显示该日/该周工时
        const target = dayjs(filterDate);
        let startDate: string;
        let endDate: string;
        let standardHours: number;

        if (mode === 'day') {
          startDate = filterDate;
          endDate = filterDate;
          // 标准工时 = 40 / 当月工作日数（仅统计周一至周五）
          const [yearStr, mStr] = targetMonth.split('-');
          const year = parseInt(yearStr, 10);
          const monthNum = parseInt(mStr, 10);
          const daysInMonth = dayjs(
            `${year}-${String(monthNum).padStart(2, '0')}-01`
          ).daysInMonth();
          let workingDays = 0;
          for (let d = 1; d <= daysInMonth; d++) {
            const dow = dayjs(
              `${year}-${String(monthNum).padStart(2, '0')}-${String(d).padStart(2, '0')}`
            ).day();
            if (dow !== 0 && dow !== 6) workingDays++;
          }
          standardHours = workingDays > 0 ? 40 / workingDays : 0;
        } else {
          // 按周：标准工时 = 40 / 4.33（一月约 4.33 周）
          const weekStart = target.startOf('week');
          const weekEnd = target.endOf('week');
          startDate = weekStart.format('YYYY-MM-DD');
          endDate = weekEnd.format('YYYY-MM-DD');
          standardHours = 40 / 4.33;
        }

        const persons = await db.personnel.toArray();
        const activePersons = persons.filter((p) => p.status !== '离职');

        const results = await Promise.all(
          activePersons.map((p) =>
            calcPersonRangeHours(p.id, startDate, endDate, targetMonth, standardHours)
          )
        );

        setSummaries(results.sort((a, b) => b.totalMinutes - a.totalMinutes));
        setAllPersonnel(persons);
      } else {
        // 按月（或按日/按周未选日期时回退到整月）：加载月度汇总
        const [data, persons] = await Promise.all([
          calcAllPersonsMonthHours(targetMonth),
          db.personnel.toArray(),
        ]);
        setSummaries(data);
        setAllPersonnel(persons);
      }
    } catch {
      message.error('加载工时汇总失败');
    } finally {
      setLoading(false);
    }
  }, [message, filterDate]);

  useEffect(() => {
    loadSummaries(month, viewMode);
  }, [month, viewMode, loadSummaries]);

  // ===== 加载展开详情 =====
  const loadDetail = useCallback(
    async (personId: string, targetMonth: string) => {
      if (detailCache[personId]) return;
      setDetailLoading((prev) => ({ ...prev, [personId]: true }));
      try {
        const data = await getHoursDetail(personId, targetMonth);
        setDetailCache((prev) => ({ ...prev, [personId]: data as DetailData }));
      } catch {
        message.error('加载工时明细失败');
      } finally {
        setDetailLoading((prev) => ({ ...prev, [personId]: false }));
      }
    },
    [detailCache, message]
  );

  // ===== 展开/收起 =====
  const handleToggleExpand = (personId: string) => {
    setExpandedRowKeys((prev) =>
      prev.includes(personId)
        ? prev.filter((k) => k !== personId)
        : [...prev, personId]
    );
  };

  // ===== 按视图过滤明细 =====
  const filterDetail = (
    detail: DetailData,
    mode: ViewMode,
    date: string
  ): DetailData => {
    if (mode === 'month' || mode === 'semester' || !date) return detail;

    const target = dayjs(date);

    if (mode === 'day') {
      return {
        attendance: detail.attendance.filter(
          (r) => dayjs(r.eventDate).isSame(target, 'day')
        ),
        workRecords: detail.workRecords.filter(
          (r) => dayjs(r.date).isSame(target, 'day')
        ),
        adjustments: detail.adjustments,
      };
    }

    if (mode === 'week') {
      const weekStart = target.startOf('week');
      const weekEnd = target.endOf('week');
      return {
        attendance: detail.attendance.filter((r) => {
          const d = dayjs(r.eventDate);
          return (d.isAfter(weekStart) || d.isSame(weekStart, 'day')) &&
            (d.isBefore(weekEnd) || d.isSame(weekEnd, 'day'));
        }),
        workRecords: detail.workRecords.filter((r) => {
          const d = dayjs(r.date);
          return (d.isAfter(weekStart) || d.isSame(weekStart, 'day')) &&
            (d.isBefore(weekEnd) || d.isSame(weekEnd, 'day'));
        }),
        adjustments: detail.adjustments,
      };
    }

    return detail;
  };

  // ===== 导出 =====
  const handleExport = async () => {
    try {
      const blob = await exportHoursSummary(month);
      downloadBlob(blob, `工时统计表_${month}`);
      message.success('导出成功');
    } catch {
      message.error('导出失败');
    }
  };

  // ===== 导入历史工时 =====
  const handleImportFile = async (file: File) => {
    try {
      const wb = await readExcel(file);
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      if (!firstSheet) {
        message.error('未找到有效工作表');
        return;
      }
      const preview = await previewHoursImport(firstSheet);
      setImportPreview(preview);
      setImportMonth(month);
      setImportModalVisible(true);
    } catch {
      message.error('文件读取失败');
    }
  };

  const handleConfirmImport = async () => {
    if (!importPreview) return;
    if (!importMonth) {
      message.warning('请选择导入月份');
      return;
    }
    if (importPreview.valid.length === 0) {
      message.warning('没有可导入的数据');
      return;
    }
    setImportSubmitting(true);
    try {
      const items = importPreview.valid.map((item) => ({
        ...item,
        month: importMonth,
      }));
      const result = await confirmHoursImport(items);
      message.success(
        `导入完成：成功 ${result.imported} 条，跳过 ${result.skipped} 条`
      );
      setImportModalVisible(false);
      setImportPreview(null);
      setDetailCache({});
      loadSummaries(month, viewMode);
    } catch {
      message.error('导入失败');
    } finally {
      setImportSubmitting(false);
    }
  };

  // ===== 人工调整 =====
  const handleOpenAdjust = (personId: string) => {
    setAdjustPersonId(personId);
    adjustForm.resetFields();
    adjustForm.setFieldsValue({ personId });
    setAdjustModalVisible(true);
  };

  const handleAdjustSubmit = async (values: Record<string, unknown>) => {
    setAdjustSubmitting(true);
    try {
      const personId = (values.personId as string) || adjustPersonId;
      const minutes = Number(values.minutes);
      const reason = (values.reason as string) ?? '';

      if (isNaN(minutes) || minutes === 0) {
        message.error('调整分钟数不能为0');
        return;
      }
      if (!reason.trim()) {
        message.error('调整原因不能为空');
        return;
      }

      const adjustment: HourAdjustment = {
        id: genId(),
        personId,
        month,
        minutes: Math.round(minutes),
        reason: reason.trim(),
        createdAt: new Date().toISOString(),
      };

      await db.hourAdjustments.put(adjustment);
      await logOperation(
        '人工调整工时',
        '工时统计',
        `${personId} ${month} ${minutes}分钟，原因: ${reason.trim()}`
      );

      message.success('人工调整已保存');
      setAdjustModalVisible(false);
      adjustForm.resetFields();
      setAdjustPersonId('');
      setDetailCache({});
      loadSummaries(month, viewMode);
    } catch {
      message.error('保存失败');
    } finally {
      setAdjustSubmitting(false);
    }
  };

  // ===== 图表配置 =====
  const chartOption = React.useMemo(() => {
    const names = summaries.map((s) => s.personName);
    const rates = summaries.map((s) => ({
      value: s.completionRate,
      itemStyle: {
        color: s.completionRate >= 100 ? '#ff4d4f' : '#faad14',
      },
    }));

    const maxRate = Math.max(150, ...rates.map((r) => r.value));

    return {
      tooltip: {
        trigger: 'axis',
        formatter: (params: unknown[]) => {
          const p = params[0] as { dataIndex: number };
          const s = summaries[p.dataIndex];
          return `${s.personName}<br/>完成率: ${s.completionRate}%<br/>实际工时: ${s.totalHours}h / 标准: ${s.standardHours}h`;
        },
      },
      grid: { left: '3%', right: '4%', bottom: '12%', containLabel: true },
      xAxis: {
        type: 'category',
        data: names,
        axisLabel: {
          rotate: names.length > 5 ? 30 : 0,
          interval: 0,
        },
      },
      yAxis: {
        type: 'value',
        name: '完成率(%)',
        max: maxRate,
      },
      series: [
        {
          type: 'bar',
          data: rates,
          barMaxWidth: 40,
          markLine: {
            data: [{ yAxis: 100, name: '标准线' }],
            lineStyle: { color: '#52c41a', type: 'solid' as const },
            label: { formatter: '100%', position: 'insideEndTop' },
          },
        },
      ],
    };
  }, [summaries]);

  // ===== 表格列定义 =====
  const columns: ColumnsType<HoursSummary> = [
    {
      title: '姓名',
      dataIndex: 'personName',
      key: 'personName',
      width: 100,
      fixed: 'left' as const,
    },
    {
      title: '岗位类型',
      dataIndex: 'positionType',
      key: 'positionType',
      width: 110,
    },
    {
      title: '值班工时(h)',
      key: 'dutyHours',
      width: 110,
      render: (_: unknown, r: HoursSummary) =>
        minutesToHours(r.dutyMinutes).toFixed(1),
    },
    {
      title: '例会工时(h)',
      key: 'meetingHours',
      width: 110,
      render: (_: unknown, r: HoursSummary) =>
        minutesToHours(r.meetingMinutes).toFixed(1),
    },
    {
      title: '其他工时(h)',
      key: 'otherHours',
      width: 100,
      render: (_: unknown, r: HoursSummary) =>
        minutesToHours(r.otherMinutes).toFixed(1),
    },
    {
      title: '扣减工时(h)',
      key: 'deductionHours',
      width: 100,
      render: (_: unknown, r: HoursSummary) =>
        minutesToHours(r.deductionMinutes).toFixed(1),
    },
    {
      title: '人工调整(h)',
      key: 'adjustHours',
      width: 110,
      render: (_: unknown, r: HoursSummary) => (
        <Button
          type="link"
          size="small"
          style={{ padding: 0 }}
          onClick={(e) => {
            e.stopPropagation();
            handleOpenAdjust(r.personId);
          }}
        >
          {minutesToHours(r.adjustMinutes).toFixed(1)}
        </Button>
      ),
    },
    {
      title: '实际总工时(h)',
      key: 'totalHours',
      width: 130,
      render: (_: unknown, r: HoursSummary) => (
        <Button
          type="link"
          style={{ padding: 0 }}
          onClick={() => handleToggleExpand(r.personId)}
        >
          {r.totalHours.toFixed(1)}
        </Button>
      ),
    },
    {
      title: '标准工时',
      dataIndex: 'standardHours',
      key: 'standardHours',
      width: 90,
      render: (v: number) => v.toFixed(1),
    },
    {
      title: '完成率(%)',
      dataIndex: 'completionRate',
      key: 'completionRate',
      width: 90,
      render: (v: number) => (
        <Tag color={v >= 100 ? 'red' : 'orange'}>{v}%</Tag>
      ),
    },
    {
      title: '差额工时(h)',
      dataIndex: 'diffHours',
      key: 'diffHours',
      width: 100,
      render: (v: number) => (
        <Text type={v >= 0 ? 'success' : 'danger'}>
          {v >= 0 ? '+' : ''}
          {v.toFixed(1)}
        </Text>
      ),
    },
  ];

  // ===== 展开行渲染 =====
  const renderExpandedDetail = (record: HoursSummary) => {
    const personId = record.personId;
    const detail = detailCache[personId];
    const isLoading = detailLoading[personId];

    if (isLoading) {
      return (
        <div style={{ textAlign: 'center', padding: 24 }}>
          <Spin tip="加载工时明细..." />
        </div>
      );
    }

    if (!detail) {
      return (
        <div style={{ textAlign: 'center', padding: 16 }}>
          <Text type="secondary">点击加载明细</Text>
        </div>
      );
    }

    const filtered = filterDetail(detail, viewMode, filterDate);

    // 考勤记录表
    const attendanceColumns: ColumnsType<AttendanceDetailRow> = [
      { title: '活动名称', dataIndex: 'eventName', key: 'eventName', ellipsis: true },
      { title: '日期', dataIndex: 'eventDate', key: 'eventDate', width: 110 },
      {
        title: '类型',
        dataIndex: 'eventType',
        key: 'eventType',
        width: 80,
        render: (t: string) => <Tag>{t}</Tag>,
      },
      {
        title: '状态',
        dataIndex: 'status',
        key: 'status',
        width: 80,
        render: (s: string) => <Tag color={s === '缺席' ? 'red' : 'blue'}>{s}</Tag>,
      },
      {
        title: '工时(h)',
        key: 'hours',
        width: 80,
        render: (_: unknown, r: AttendanceDetailRow) =>
          (r.hours / 60).toFixed(1),
      },
      { title: '备注', dataIndex: 'remark', key: 'remark', ellipsis: true },
    ];

    // 工作记录表
    const workColumns: ColumnsType<WorkRecord> = [
      { title: '日期', dataIndex: 'date', key: 'date', width: 110 },
      { title: '工作类型', dataIndex: 'workType', key: 'workType', width: 100 },
      { title: '工作内容', dataIndex: 'content', key: 'content', ellipsis: true },
      {
        title: '时长(h)',
        key: 'duration',
        width: 80,
        render: (_: unknown, r: WorkRecord) =>
          minutesToHours(r.durationMinutes).toFixed(1),
      },
      {
        title: '计入工时',
        dataIndex: 'countHours',
        key: 'countHours',
        width: 80,
        render: (v: boolean) =>
          v ? <Tag color="green">是</Tag> : <Tag>否</Tag>,
      },
      {
        title: '确认状态',
        dataIndex: 'confirmed',
        key: 'confirmed',
        width: 80,
        render: (v: boolean) =>
          v ? <Tag color="blue">已确认</Tag> : <Tag color="orange">待确认</Tag>,
      },
    ];

    // 人工调整表
    const adjustColumns: ColumnsType<HourAdjustment> = [
      { title: '月份', dataIndex: 'month', key: 'month', width: 90 },
      {
        title: '调整(h)',
        key: 'minutes',
        width: 90,
        render: (_: unknown, r: HourAdjustment) => {
          const hrs = minutesToHours(r.minutes);
          return (
            <Text type={r.minutes >= 0 ? 'success' : 'danger'}>
              {r.minutes >= 0 ? '+' : ''}
              {hrs.toFixed(1)}
            </Text>
          );
        },
      },
      { title: '原因', dataIndex: 'reason', key: 'reason', ellipsis: true },
      {
        title: '创建时间',
        dataIndex: 'createdAt',
        key: 'createdAt',
        width: 160,
        render: (v: string) => dayjs(v).format('YYYY-MM-DD HH:mm'),
      },
    ];

    return (
      <div style={{ padding: '8px 24px' }}>
        {/* 考勤记录 */}
        <div style={{ marginBottom: 16 }}>
          <Text strong>考勤记录（{filtered.attendance.length} 条）</Text>
          <Table
            columns={attendanceColumns}
            dataSource={filtered.attendance}
            rowKey="id"
            size="small"
            pagination={false}
            style={{ marginTop: 8 }}
            locale={{ emptyText: <Empty description="无考勤记录" /> }}
          />
        </div>

        {/* 工作记录 */}
        <div style={{ marginBottom: 16 }}>
          <Text strong>工作记录（{filtered.workRecords.length} 条）</Text>
          <Table
            columns={workColumns}
            dataSource={filtered.workRecords}
            rowKey="id"
            size="small"
            pagination={false}
            style={{ marginTop: 8 }}
            locale={{ emptyText: <Empty description="无工作记录" /> }}
          />
        </div>

        {/* 人工调整 */}
        <div>
          <Text strong>人工调整（{filtered.adjustments.length} 条）</Text>
          <Table
            columns={adjustColumns}
            dataSource={filtered.adjustments}
            rowKey="id"
            size="small"
            pagination={false}
            style={{ marginTop: 8 }}
            locale={{ emptyText: <Empty description="无调整记录" /> }}
          />
        </div>
      </div>
    );
  };

  // ===== 导入 Upload 配置 =====
  const uploadProps: UploadProps = {
    accept: '.xlsx,.xls',
    showUploadList: false,
    beforeUpload: (file) => {
      handleImportFile(file);
      return false;
    },
  };

  // ===== 视图模式标签 =====
  const viewModeLabel: Record<ViewMode, string> = {
    month: '按月',
    day: '按日',
    week: '按周',
    semester: '按学期',
  };

  // ===== 渲染 =====
  return (
    <div>
      {/* 工具栏 */}
      <Space style={{ marginBottom: 16 }} wrap>
        <DatePicker
          picker="month"
          format="YYYY-MM"
          value={dayjs(month)}
          onChange={(v) => setMonth(v ? v.format('YYYY-MM') : currentMonth())}
          allowClear={false}
        />
        <Radio.Group
          value={viewMode}
          onChange={(e) => setViewMode(e.target.value as ViewMode)}
          optionType="button"
          buttonStyle="solid"
        >
          <Radio.Button value="month">按月</Radio.Button>
          <Radio.Button value="day">按日</Radio.Button>
          <Radio.Button value="week">按周</Radio.Button>
          <Radio.Button value="semester">按学期</Radio.Button>
        </Radio.Group>
        {(viewMode === 'day' || viewMode === 'week') && (
          <DatePicker
            format="YYYY-MM-DD"
            value={filterDate ? dayjs(filterDate) : null}
            onChange={(v) => setFilterDate(v ? v.format('YYYY-MM-DD') : '')}
            placeholder={viewMode === 'day' ? '选择日期' : '选择日期(所在周)'}
            allowClear
          />
        )}
        <Button icon={<DownloadOutlined />} onClick={handleExport}>
          导出统计表
        </Button>
        <Upload {...uploadProps}>
          <Button icon={<UploadOutlined />}>导入历史工时</Button>
        </Upload>
      </Space>

      {/* 视图提示 */}
      {(viewMode === 'day' || viewMode === 'week') && filterDate && (
        <Alert
          style={{ marginBottom: 16 }}
          type="info"
          message={`当前视图：${viewModeLabel[viewMode]}，筛选日期：${filterDate}（展开明细按此日期过滤）`}
          showIcon
        />
      )}
      {viewMode === 'semester' && (
        <Alert
          style={{ marginBottom: 16 }}
          type="info"
          message={`当前视图：按学期，展示 ${monthLabel(month)} 所在学期的汇总工时`}
          showIcon
        />
      )}

      {/* 工时汇总表格 */}
      <Table
        columns={columns}
        dataSource={summaries}
        rowKey="personId"
        loading={loading}
        scroll={{ x: 1200 }}
        expandable={{
          expandedRowRender: renderExpandedDetail,
          rowExpandable: () => true,
          expandedRowKeys,
          onExpand: (expanded, record) => {
            if (expanded) {
              setExpandedRowKeys((prev) => [...prev, record.personId]);
              loadDetail(record.personId, month);
            } else {
              setExpandedRowKeys((prev) =>
                prev.filter((k) => k !== record.personId)
              );
            }
          },
        }}
        pagination={{
          pageSize: 10,
          showSizeChanger: true,
          showTotal: (total) => `共 ${total} 人`,
        }}
        locale={{ emptyText: <Empty description="暂无工时数据" /> }}
        size="middle"
      />

      {/* 工时完成率图表 */}
      <Card
        style={{ marginTop: 16 }}
        title={
          <Space>
            <BarChartOutlined />
            <span>工时完成率可视化</span>
          </Space>
        }
        extra={
          <Space size="small">
            <Tag color="red">超额 (≥100%)</Tag>
            <Tag color="orange">不足 (&lt;100%)</Tag>
            <Tag color="green">标准线 (100%)</Tag>
          </Space>
        }
      >
        {summaries.length > 0 ? (
          <ReactECharts
            option={chartOption}
            style={{ height: 350 }}
            opts={{ renderer: 'svg' }}
          />
        ) : (
          <Empty description="暂无数据" style={{ padding: 40 }} />
        )}
      </Card>

      {/* 人工调整 Modal */}
      <Modal
        title="人工补录工时"
        open={adjustModalVisible}
        onCancel={() => {
          setAdjustModalVisible(false);
          adjustForm.resetFields();
          setAdjustPersonId('');
        }}
        onOk={() => adjustForm.submit()}
        confirmLoading={adjustSubmitting}
        okText="保存"
        cancelText="取消"
        destroyOnClose
      >
        <Form form={adjustForm} layout="vertical" onFinish={handleAdjustSubmit}>
          <Form.Item
            name="personId"
            label="人员"
            rules={[{ required: true, message: '请选择人员' }]}
          >
            <Select
              placeholder="请选择人员"
              options={allPersonnel.map((p) => ({
                label: `${p.name} (${p.studentId})`,
                value: p.id,
              }))}
              optionFilterProp="label"
            />
          </Form.Item>
          <Form.Item
            name="minutes"
            label="调整分钟数"
            rules={[{ required: true, message: '请输入调整分钟数' }]}
            extra="正数=补录工时，负数=扣减工时"
          >
            <Input type="number" placeholder="如 60 表示补录1小时，-30 表示扣减0.5小时" />
          </Form.Item>
          <Form.Item
            name="reason"
            label="调整原因"
            rules={[{ required: true, message: '请输入调整原因' }]}
          >
            <TextArea rows={3} placeholder="请输入调整原因（必填）" />
          </Form.Item>
          <Alert
            type="info"
            message={`将保存到 ${monthLabel(month)} 的工时调整记录，保存后工时自动重新计算`}
            showIcon
          />
        </Form>
      </Modal>

      {/* 导入预览 Modal */}
      <Modal
        title="导入历史工时 - 预览"
        open={importModalVisible}
        onCancel={() => {
          setImportModalVisible(false);
          setImportPreview(null);
        }}
        onOk={handleConfirmImport}
        confirmLoading={importSubmitting}
        okText="确认导入"
        cancelText="取消"
        width={800}
        destroyOnClose
      >
        {importPreview && (
          <div>
            <Form layout="inline" style={{ marginBottom: 16 }}>
              <Form.Item label="导入月份">
                <DatePicker
                  picker="month"
                  format="YYYY-MM"
                  value={dayjs(importMonth)}
                  onChange={(v) =>
                    setImportMonth(v ? v.format('YYYY-MM') : '')
                  }
                  allowClear={false}
                />
              </Form.Item>
              <Form.Item>
                <Text type="secondary">
                  有效数据 {importPreview.valid.length} 条，错误{' '}
                  {importPreview.errors.length} 条
                </Text>
              </Form.Item>
            </Form>

            {/* 有效数据预览表 */}
            <Table
              columns={[
                { title: '姓名', dataIndex: 'name', key: 'name', width: 100 },
                {
                  title: '学号',
                  dataIndex: 'studentId',
                  key: 'studentId',
                  width: 140,
                },
                {
                  title: '工时(h)',
                  dataIndex: 'hours',
                  key: 'hours',
                  width: 80,
                  render: (v: number) => v.toFixed(1),
                },
              ]}
              dataSource={importPreview.valid}
              rowKey={(r, i) => `${r.studentId}-${i}`}
              size="small"
              pagination={{ pageSize: 5 }}
              style={{ marginBottom: 16 }}
              locale={{ emptyText: <Empty description="无有效数据" /> }}
            />

            {/* 错误信息 */}
            {importPreview.errors.length > 0 && (
              <Card size="small" title="错误信息" style={{ marginTop: 8 }}>
                {importPreview.errors.map((err, i) => (
                  <div key={i}>
                    <Text type="danger">
                      第 {err.row} 行：{err.message}
                    </Text>
                  </div>
                ))}
              </Card>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};

export default Hours;
