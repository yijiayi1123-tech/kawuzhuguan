import React, { useEffect, useMemo, useState } from 'react';
import { Card, Row, Col, DatePicker, Table, Button, Space, Typography, Empty, Tag, Spin, Statistic } from 'antd';
import { useLiveQuery } from 'dexie-react-hooks';
import ReactECharts from 'echarts-for-react';
import { useNavigate } from 'react-router-dom';
import { db } from '../../db';
import { calcAllPersonsMonthHours } from '../../services/hours';
import type { HoursSummary } from '../../types';
import { currentMonth, monthLabel } from '../../utils';
import dayjs from 'dayjs';
import {
  TeamOutlined, CheckCircleOutlined, FileTextOutlined, PlusOutlined,
  ClockCircleOutlined, RiseOutlined, FallOutlined, DollarOutlined,
  WarningOutlined,
} from '@ant-design/icons';

const { Text } = Typography;

const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonth());
  const [summaries, setSummaries] = useState<HoursSummary[]>([]);
  const [loading, setLoading] = useState(false);

  // 响应式数据查询
  const personnel = useLiveQuery(() => db.personnel.toArray()) ?? [];
  const attendanceEvents = useLiveQuery(() => db.attendanceEvents.toArray()) ?? [];
  const workRecords = useLiveQuery(() => db.workRecords.toArray()) ?? [];
  const settlements = useLiveQuery(
    () => db.monthlySettlements.where('month').equals(selectedMonth).toArray(),
    [selectedMonth]
  ) ?? [];

  // 当月份变化时计算工时汇总
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    calcAllPersonsMonthHours(selectedMonth)
      .then((data) => {
        if (!cancelled) {
          setSummaries(data);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedMonth]);

  // ========== 统计指标 ==========
  const activeCount = useMemo(
    () => personnel.filter((p) => p.status === '在岗').length,
    [personnel]
  );
  const totalHours = useMemo(
    () => summaries.reduce((sum, s) => sum + s.totalHours, 0),
    [summaries]
  );
  const reachedCount = useMemo(
    () => summaries.filter((s) => s.completionRate >= 100).length,
    [summaries]
  );
  const notReachedCount = useMemo(
    () => summaries.filter((s) => s.completionRate < 100).length,
    [summaries]
  );
  const overHours = useMemo(
    () => summaries.reduce((sum, s) => sum + (s.diffHours > 0 ? s.diffHours : 0), 0),
    [summaries]
  );
  const underHours = useMemo(
    () => summaries.reduce((sum, s) => sum + (s.diffHours < 0 ? Math.abs(s.diffHours) : 0), 0),
    [summaries]
  );
  const pendingSettle = useMemo(() => {
    if (settlements.length > 0) {
      return settlements.filter((s) => s.settleStatus !== '已结算').length;
    }
    // 未创建结算记录时，有工时数据的人员均视为待结算
    return summaries.length;
  }, [settlements, summaries]);

  // ========== 最近活动列表 ==========
  const recentEvents = useMemo(
    () =>
      [...attendanceEvents]
        .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
        .slice(0, 5),
    [attendanceEvents]
  );

  const recentWorkRecords = useMemo(
    () =>
      [...workRecords]
        .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
        .slice(0, 5),
    [workRecords]
  );

  // ========== ECharts 图表配置 ==========
  const chartOption = useMemo(() => {
    const names = summaries.map((s) => s.personName);
    const rates = summaries.map((s) => ({
      value: s.completionRate,
      itemStyle: {
        color: s.completionRate >= 100 ? '#cf1322' : '#d4b106',
      },
    }));
    return {
      tooltip: {
        trigger: 'axis',
        formatter: (params: { name: string; value: number }[]) => {
          const p = params[0];
          return `${p.name}<br/>完成率: ${p.value}%`;
        },
      },
      xAxis: {
        type: 'category',
        data: names,
        axisLabel: { rotate: names.length > 5 ? 30 : 0 },
      },
      yAxis: {
        type: 'value',
        name: '完成率(%)',
        max: 150,
      },
      series: [
        {
          type: 'bar',
          data: rates,
          itemStyle: { color: '#2b6cb0' },
          markLine: {
            silent: true,
            data: [
              {
                yAxis: 100,
                name: '标准线',
                lineStyle: { color: '#ff4d4f', type: 'dashed' },
              },
            ],
          },
        },
      ],
      grid: { left: '3%', right: '4%', bottom: '3%', containLabel: true },
    };
  }, [summaries]);

  // ========== 表格列定义 ==========
  const eventColumns = [
    { title: '活动名称', dataIndex: 'name', key: 'name', ellipsis: true },
    {
      title: '类型',
      dataIndex: 'type',
      key: 'type',
      width: 80,
      render: (t: string) => <Tag>{t}</Tag>,
    },
    { title: '日期', dataIndex: 'date', key: 'date', width: 120 },
    { title: '备注', dataIndex: 'remark', key: 'remark', ellipsis: true },
  ];

  const workRecordColumns = [
    { title: '日期', dataIndex: 'date', key: 'date', width: 120 },
    { title: '姓名', dataIndex: 'personName', key: 'personName', width: 100 },
    { title: '工作内容', dataIndex: 'content', key: 'content', ellipsis: true },
  ];

  return (
    <div>
      {/* 顶部：月份选择 + 快捷操作 */}
      <Row justify="space-between" align="middle" style={{ marginBottom: 16 }}>
        <Col>
          <Space>
            <Text strong>统计月份：</Text>
            <DatePicker
              picker="month"
              value={dayjs(`${selectedMonth}-01`)}
              onChange={(date) => {
                if (date) setSelectedMonth(date.format('YYYY-MM'));
              }}
              allowClear={false}
            />
            <Text type="secondary">{monthLabel(selectedMonth)}</Text>
          </Space>
        </Col>
        <Col>
          <Space>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/personnel')}>
              新增人员
            </Button>
            <Button icon={<CheckCircleOutlined />} onClick={() => navigate('/attendance')}>
              登记考勤
            </Button>
            <Button icon={<FileTextOutlined />} onClick={() => navigate('/work-records')}>
              新增工作记录
            </Button>
          </Space>
        </Col>
      </Row>

      {/* 统计卡片 */}
      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        <Col xs={24} sm={12} lg={8} xl={6}>
          <Card>
            <Statistic
              title="当前在岗助管人数"
              value={activeCount}
              suffix="人"
              prefix={<TeamOutlined />}
            />
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={8} xl={6}>
          <Card>
            <Statistic
              title="本月累计有效工时"
              value={totalHours}
              precision={1}
              suffix="h"
              prefix={<ClockCircleOutlined />}
            />
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={8} xl={6}>
          <Card>
            <Statistic
              title="达到标准工时人数"
              value={reachedCount}
              suffix="人"
              prefix={<CheckCircleOutlined />}
              valueStyle={{ color: '#3f8600' }}
            />
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={8} xl={6}>
          <Card>
            <Statistic
              title="未达到标准工时人数"
              value={notReachedCount}
              suffix="人"
              prefix={<WarningOutlined />}
              valueStyle={{ color: '#cf1322' }}
            />
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={8} xl={6}>
          <Card>
            <Statistic
              title="本月超额工时总量"
              value={overHours}
              precision={1}
              suffix="h"
              prefix={<RiseOutlined />}
              valueStyle={{ color: '#3f8600' }}
            />
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={8} xl={6}>
          <Card>
            <Statistic
              title="本月不足工时总量"
              value={underHours}
              precision={1}
              suffix="h"
              prefix={<FallOutlined />}
              valueStyle={{ color: '#cf1322' }}
            />
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={8} xl={6}>
          <Card>
            <Statistic
              title="本月待结算人数"
              value={pendingSettle}
              suffix="人"
              prefix={<DollarOutlined />}
              valueStyle={{ color: '#d48806' }}
            />
          </Card>
        </Col>
      </Row>

      {/* 最近活动 */}
      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col xs={24} lg={12}>
          <Card title="最近考勤活动" size="small">
            <Table
              columns={eventColumns}
              dataSource={recentEvents}
              rowKey="id"
              pagination={false}
              size="small"
            />
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card title="最近工作记录" size="small">
            <Table
              columns={workRecordColumns}
              dataSource={recentWorkRecords}
              rowKey="id"
              pagination={false}
              size="small"
            />
          </Card>
        </Col>
      </Row>

      {/* 月度工时完成情况图表 */}
      <Card title="月度工时完成情况">
        {loading ? (
          <div style={{ textAlign: 'center', padding: 40 }}>
            <Spin size="large" />
          </div>
        ) : summaries.length > 0 ? (
          <ReactECharts option={chartOption} style={{ height: 400 }} />
        ) : (
          <Empty description="暂无工时数据" />
        )}
      </Card>
    </div>
  );
};

export default Dashboard;
