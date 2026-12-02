import React, { useEffect, useState, useCallback } from 'react';
import {
  Table, Button, Space, Select, Modal, Form, DatePicker, TimePicker,
  Input, App, Popconfirm, Tag, Card, Descriptions, Alert, Empty,
  Row, Col,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  PlusOutlined, EditOutlined, DeleteOutlined, DownloadOutlined,
  ArrowLeftOutlined, SaveOutlined, TeamOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { db, getSettings } from '../../db';
import { genId, currentMonth, minutesToHours } from '../../utils';
import { EVENT_TYPES, ATTENDANCE_STATUS, getStatusMinutes } from '../../constants';
import {
  createEvent, updateEvent, deleteEvent,
  batchRegisterAttendance, adjustAttendanceHours,
  getEvents, getEventRecords,
} from '../../services/attendance';
import { exportAttendance, downloadBlob } from '../../services/excel';
import type {
  AttendanceEvent, AttendanceRecord, Personnel, Settings,
} from '../../types';

const { TextArea } = Input;

interface DetailRow {
  key: string;
  person: Personnel;
  status: AttendanceRecord['status'];
  record?: AttendanceRecord;
}

const Attendance: React.FC = () => {
  const { message } = App.useApp();

  // ===== 列表视图状态 =====
  const [events, setEvents] = useState<AttendanceEvent[]>([]);
  const [allRecords, setAllRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [filterType, setFilterType] = useState<string>('');
  const [filterMonth, setFilterMonth] = useState<string>(currentMonth());

  // ===== 活动弹窗状态 =====
  const [eventModalVisible, setEventModalVisible] = useState(false);
  const [editingEvent, setEditingEvent] = useState<AttendanceEvent | null>(null);
  const [eventForm] = Form.useForm();
  const [eventSubmitting, setEventSubmitting] = useState(false);

  // ===== 人员 & 设置 =====
  const [personnel, setPersonnel] = useState<Personnel[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);

  // ===== 考勤登记视图状态 =====
  const [detailEvent, setDetailEvent] = useState<AttendanceEvent | null>(null);
  const [detailRows, setDetailRows] = useState<DetailRow[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [batchStatus, setBatchStatus] = useState<string>('');
  const [detailSaving, setDetailSaving] = useState(false);

  // ===== 工时调整弹窗状态 =====
  const [adjustModalVisible, setAdjustModalVisible] = useState(false);
  const [adjustingRecord, setAdjustingRecord] = useState<AttendanceRecord | null>(null);
  const [adjustForm] = Form.useForm();
  const [adjustSubmitting, setAdjustSubmitting] = useState(false);

  // ===== 加载人员和设置 =====
  const loadPersonnelAndSettings = useCallback(async () => {
    try {
      const [pers, settingsData] = await Promise.all([
        db.personnel.where('status').equals('在岗').toArray(),
        getSettings(),
      ]);
      setPersonnel(pers);
      setSettings(settingsData ?? null);
    } catch {
      // ignore
    }
  }, []);

  // ===== 加载活动列表 =====
  const loadEvents = useCallback(async () => {
    setLoading(true);
    try {
      const [evts, recs] = await Promise.all([
        getEvents({ type: filterType || undefined, month: filterMonth || undefined }),
        db.attendanceRecords.toArray(),
      ]);
      setEvents(evts);
      setAllRecords(recs);
    } catch {
      message.error('加载活动列表失败');
    } finally {
      setLoading(false);
    }
  }, [filterType, filterMonth, message]);

  useEffect(() => {
    loadPersonnelAndSettings();
  }, [loadPersonnelAndSettings]);

  useEffect(() => {
    if (!detailEvent) {
      loadEvents();
    }
  }, [loadEvents, detailEvent]);

  // ===== 活动弹窗操作 =====
  const handleCreateEvent = () => {
    setEditingEvent(null);
    eventForm.resetFields();
    eventForm.setFieldsValue({
      type: '例会',
      date: dayjs(),
    });
    setEventModalVisible(true);
  };

  const handleEditEvent = (event: AttendanceEvent) => {
    setEditingEvent(event);
    eventForm.setFieldsValue({
      name: event.name,
      type: event.type,
      date: dayjs(event.date),
      startTime: event.startTime ? dayjs(event.startTime, 'HH:mm') : null,
      endTime: event.endTime ? dayjs(event.endTime, 'HH:mm') : null,
      expectedPersonIds: event.expectedPersonIds,
      remark: event.remark,
    });
    setEventModalVisible(true);
  };

  const handleDeleteEvent = async (event: AttendanceEvent) => {
    try {
      await deleteEvent(event.id);
      message.success(`已删除活动「${event.name}」及关联考勤记录`);
      loadEvents();
    } catch {
      message.error('删除失败');
    }
  };

  const handleEventFinish = async (values: Record<string, unknown>) => {
    setEventSubmitting(true);
    try {
      const data = {
        name: values.name as string,
        type: values.type as AttendanceEvent['type'],
        date: (values.date as dayjs.Dayjs).format('YYYY-MM-DD'),
        startTime: values.startTime
          ? (values.startTime as dayjs.Dayjs).format('HH:mm')
          : undefined,
        endTime: values.endTime
          ? (values.endTime as dayjs.Dayjs).format('HH:mm')
          : undefined,
        expectedPersonIds: (values.expectedPersonIds as string[]) ?? [],
        remark: (values.remark as string) ?? '',
      };

      if (editingEvent) {
        await updateEvent(editingEvent.id, data);
        message.success('活动已更新');
      } else {
        await createEvent(data);
        message.success('活动已创建');
      }

      setEventModalVisible(false);
      setEditingEvent(null);
      eventForm.resetFields();
      loadEvents();
    } catch {
      message.error('保存失败');
    } finally {
      setEventSubmitting(false);
    }
  };

  // ===== 考勤登记视图操作 =====
  const enterDetail = async (event: AttendanceEvent) => {
    setDetailEvent(event);
    setDetailLoading(true);
    try {
      const records = await getEventRecords(event.id);
      const recordsMap = new Map(records.map((r) => [r.record.personId, r.record]));

      const rows: DetailRow[] = event.expectedPersonIds
        .map((personId) => {
          const person = personnel.find((p) => p.id === personId);
          if (!person) return null;
          const record = recordsMap.get(personId);
          return {
            key: personId,
            person,
            status: record?.status ?? '待登记',
            record,
          } as DetailRow;
        })
        .filter((r): r is DetailRow => r !== null);

      setDetailRows(rows);
    } catch {
      message.error('加载考勤记录失败');
    } finally {
      setDetailLoading(false);
    }
  };

  const exitDetail = () => {
    setDetailEvent(null);
    setDetailRows([]);
    setBatchStatus('');
  };

  const handleStatusChange = (personId: string, status: string) => {
    setDetailRows((prev) =>
      prev.map((row) =>
        row.key === personId
          ? { ...row, status: status as AttendanceRecord['status'] }
          : row
      )
    );
  };

  const handleBatchSetStatus = () => {
    if (!batchStatus) {
      message.warning('请先选择要批量设置的状态');
      return;
    }
    const pendingCount = detailRows.filter((r) => r.status === '待登记').length;
    if (pendingCount === 0) {
      message.info('没有待登记人员');
      return;
    }
    setDetailRows((prev) =>
      prev.map((row) =>
        row.status === '待登记'
          ? { ...row, status: batchStatus as AttendanceRecord['status'] }
          : row
      )
    );
    message.success(`已将 ${pendingCount} 名待登记人员设置为「${batchStatus}」`);
  };

  const reloadDetailRecords = useCallback(async (eventId: string) => {
    const records = await getEventRecords(eventId);
    const recordsMap = new Map(records.map((r) => [r.record.personId, r.record]));
    setDetailRows((prev) =>
      prev.map((row) => ({
        ...row,
        record: recordsMap.get(row.key),
      }))
    );
  }, []);

  const handleBatchRegister = async () => {
    if (!detailEvent) return;
    setDetailSaving(true);
    try {
      const registrations = detailRows.map((row) => ({
        personId: row.key,
        status: row.status,
      }));
      await batchRegisterAttendance(detailEvent.id, registrations);
      message.success('考勤登记已保存');
      await reloadDetailRecords(detailEvent.id);
    } catch {
      message.error('保存失败');
    } finally {
      setDetailSaving(false);
    }
  };

  const handleAdjustHours = (record: AttendanceRecord) => {
    setAdjustingRecord(record);
    adjustForm.setFieldsValue({
      minutes: record.customHours ?? record.hours,
      reason: record.adjustReason ?? '',
    });
    setAdjustModalVisible(true);
  };

  const handleAdjustFinish = async (values: Record<string, unknown>) => {
    if (!adjustingRecord) return;
    setAdjustSubmitting(true);
    try {
      await adjustAttendanceHours(
        adjustingRecord.id,
        values.minutes as number,
        values.reason as string
      );
      message.success('工时已调整');
      setAdjustModalVisible(false);
      setAdjustingRecord(null);
      adjustForm.resetFields();
      if (detailEvent) {
        await reloadDetailRecords(detailEvent.id);
      }
    } catch {
      message.error('调整失败');
    } finally {
      setAdjustSubmitting(false);
    }
  };

  // ===== 导出 =====
  const handleExport = async () => {
    try {
      const blob = await exportAttendance(filterMonth);
      downloadBlob(blob, `考勤签到表_${filterMonth}`);
      message.success('导出成功');
    } catch {
      message.error('导出失败');
    }
  };

  // ===== 辅助函数 =====
  const getRowHours = (row: DetailRow): number => {
    if (row.record && row.record.customHours !== undefined) {
      return row.record.customHours;
    }
    const meetingHours = settings?.meetingOfflineHours ?? 2;
    const absenceHours = settings?.absenceDeductionHours ?? 2;
    const { minutes } = getStatusMinutes(row.status, meetingHours, absenceHours);
    return minutes;
  };

  // ===== 活动列表列定义 =====
  const eventColumns: ColumnsType<AttendanceEvent> = [
    { title: '活动名称', dataIndex: 'name', key: 'name', ellipsis: true },
    {
      title: '类型',
      dataIndex: 'type',
      key: 'type',
      width: 80,
      render: (t: string) => <Tag>{t}</Tag>,
    },
    { title: '日期', dataIndex: 'date', key: 'date', width: 110 },
    {
      title: '时间',
      key: 'time',
      width: 130,
      render: (_: unknown, record: AttendanceEvent) =>
        record.startTime || record.endTime
          ? `${record.startTime ?? ''} - ${record.endTime ?? ''}`
          : '-',
    },
    {
      title: '应到人数',
      key: 'expected',
      width: 90,
      render: (_: unknown, record: AttendanceEvent) =>
        record.expectedPersonIds.length,
    },
    {
      title: '已登记人数',
      key: 'registered',
      width: 90,
      render: (_: unknown, record: AttendanceEvent) =>
        allRecords.filter(
          (r) => r.eventId === record.id && r.status !== '待登记'
        ).length,
    },
    { title: '备注', dataIndex: 'remark', key: 'remark', ellipsis: true },
    {
      title: '操作',
      key: 'action',
      width: 220,
      fixed: 'right' as const,
      render: (_: unknown, record: AttendanceEvent) => (
        <Space>
          <Button size="small" type="link" onClick={() => enterDetail(record)}>
            登记
          </Button>
          <Button
            size="small"
            icon={<EditOutlined />}
            onClick={() => handleEditEvent(record)}
          >
            编辑
          </Button>
          <Popconfirm
            title="确认删除"
            description={`删除活动「${record.name}」将同时删除关联的考勤记录，确定吗？`}
            onConfirm={() => handleDeleteEvent(record)}
            okText="确定"
            cancelText="取消"
          >
            <Button size="small" danger icon={<DeleteOutlined />}>
              删除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  // ===== 考勤登记表格列定义 =====
  const detailColumns: ColumnsType<DetailRow> = [
    { title: '姓名', key: 'name', width: 100, render: (_: unknown, r: DetailRow) => r.person.name },
    { title: '学号', key: 'studentId', width: 130, render: (_: unknown, r: DetailRow) => r.person.studentId },
    { title: '岗位', key: 'positionType', width: 110, render: (_: unknown, r: DetailRow) => r.person.positionType },
    {
      title: '考勤状态',
      dataIndex: 'status',
      key: 'status',
      width: 130,
      render: (status: string, record: DetailRow) => (
        <Select
          value={status}
          onChange={(v) => handleStatusChange(record.key, v)}
          style={{ width: '100%' }}
          options={ATTENDANCE_STATUS.map((s) => ({ label: s, value: s }))}
        />
      ),
    },
    {
      title: '工时(h)',
      key: 'hours',
      width: 100,
      render: (_: unknown, record: DetailRow) => {
        const hours = getRowHours(record);
        return (
          <Button
            type="link"
            size="small"
            style={{ padding: 0 }}
            disabled={!record.record}
            onClick={() => record.record && handleAdjustHours(record.record)}
          >
            {minutesToHours(hours).toFixed(1)}
          </Button>
        );
      },
    },
  ];

  // ===== 渲染：考勤登记视图 =====
  if (detailEvent) {
    return (
      <div>
        <Space style={{ marginBottom: 16 }}>
          <Button icon={<ArrowLeftOutlined />} onClick={exitDetail}>
            返回列表
          </Button>
        </Space>

        <Card style={{ marginBottom: 16 }}>
          <Descriptions column={3} size="small">
            <Descriptions.Item label="活动名称">
              {detailEvent.name}
            </Descriptions.Item>
            <Descriptions.Item label="类型">
              <Tag>{detailEvent.type}</Tag>
            </Descriptions.Item>
            <Descriptions.Item label="日期">
              {detailEvent.date}
            </Descriptions.Item>
            <Descriptions.Item label="时间">
              {detailEvent.startTime || detailEvent.endTime
                ? `${detailEvent.startTime ?? ''} - ${detailEvent.endTime ?? ''}`
                : '-'}
            </Descriptions.Item>
            <Descriptions.Item label="应到人数">
              {detailEvent.expectedPersonIds.length}
            </Descriptions.Item>
            <Descriptions.Item label="备注">
              {detailEvent.remark || '-'}
            </Descriptions.Item>
          </Descriptions>
        </Card>

        {settings && (
          <Alert
            style={{ marginBottom: 16 }}
            type="info"
            message="工时规则"
            description={`线下 +${settings.meetingOfflineHours}h、线上 0、请假 0、缺席 -${settings.absenceDeductionHours}h（点击工时数值可手动调整）`}
          />
        )}

        <Space style={{ marginBottom: 16 }} wrap>
          <Select
            placeholder="批量设置状态"
            style={{ width: 140 }}
            value={batchStatus || undefined}
            onChange={(v) => setBatchStatus(v ?? '')}
            options={ATTENDANCE_STATUS.filter((s) => s !== '待登记').map((s) => ({
              label: s,
              value: s,
            }))}
          />
          <Button icon={<TeamOutlined />} onClick={handleBatchSetStatus} disabled={!batchStatus}>
            批量设置到待登记
          </Button>
          <Button
            type="primary"
            icon={<SaveOutlined />}
            onClick={handleBatchRegister}
            loading={detailSaving}
          >
            批量登记
          </Button>
        </Space>

        <Table
          columns={detailColumns}
          dataSource={detailRows}
          rowKey="key"
          loading={detailLoading}
          pagination={false}
          size="small"
          locale={{ emptyText: <Empty description="没有在岗人员" /> }}
        />

        {/* 工时调整 Modal */}
        <Modal
          title="调整工时"
          open={adjustModalVisible}
          onCancel={() => {
            setAdjustModalVisible(false);
            setAdjustingRecord(null);
            adjustForm.resetFields();
          }}
          onOk={() => adjustForm.submit()}
          confirmLoading={adjustSubmitting}
          okText="保存"
          cancelText="取消"
          destroyOnClose
        >
          <Form form={adjustForm} layout="vertical" onFinish={handleAdjustFinish}>
            <Form.Item
              name="minutes"
              label="工时（分钟）"
              rules={[{ required: true, message: '请输入工分钟数' }]}
            >
              <Input type="number" placeholder="正数增加，负数扣减" />
            </Form.Item>
            <Form.Item
              name="reason"
              label="调整原因"
              rules={[{ required: true, message: '请输入调整原因' }]}
            >
              <TextArea rows={2} placeholder="请输入调整原因" />
            </Form.Item>
          </Form>
        </Modal>
      </div>
    );
  }

  // ===== 渲染：活动列表视图 =====
  return (
    <div>
      <Space style={{ marginBottom: 16 }} wrap>
        <Select
          placeholder="活动类型"
          allowClear
          style={{ width: 140 }}
          value={filterType || undefined}
          onChange={(v) => setFilterType(v ?? '')}
          options={EVENT_TYPES.map((t) => ({ label: t, value: t }))}
        />
        <DatePicker
          picker="month"
          format="YYYY-MM"
          value={filterMonth ? dayjs(filterMonth) : null}
          onChange={(v) => setFilterMonth(v ? v.format('YYYY-MM') : currentMonth())}
          allowClear
        />
        <Button type="primary" icon={<PlusOutlined />} onClick={handleCreateEvent}>
          创建活动
        </Button>
        <Button icon={<DownloadOutlined />} onClick={handleExport}>
          导出签到表
        </Button>
      </Space>

      <Table
        columns={eventColumns}
        dataSource={events}
        rowKey="id"
        loading={loading}
        scroll={{ x: 1100 }}
        pagination={{
          pageSize: 10,
          showSizeChanger: true,
          showTotal: (total) => `共 ${total} 条`,
        }}
      />

      {/* 创建/编辑活动 Modal */}
      <Modal
        title={editingEvent ? '编辑活动' : '创建活动'}
        open={eventModalVisible}
        onCancel={() => {
          setEventModalVisible(false);
          setEditingEvent(null);
          eventForm.resetFields();
        }}
        onOk={() => eventForm.submit()}
        confirmLoading={eventSubmitting}
        okText="保存"
        cancelText="取消"
        width={600}
        destroyOnClose
      >
        <Form form={eventForm} layout="vertical" onFinish={handleEventFinish}>
          <Form.Item
            name="name"
            label="活动名称"
            rules={[{ required: true, message: '请输入活动名称' }]}
          >
            <Input placeholder="请输入活动名称" />
          </Form.Item>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item
                name="type"
                label="类型"
                rules={[{ required: true, message: '请选择类型' }]}
              >
                <Select
                  placeholder="请选择类型"
                  options={EVENT_TYPES.map((t) => ({ label: t, value: t }))}
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="date"
                label="日期"
                rules={[{ required: true, message: '请选择日期' }]}
              >
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="startTime" label="开始时间">
                <TimePicker format="HH:mm" style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="endTime" label="结束时间">
                <TimePicker format="HH:mm" style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="expectedPersonIds" label="应到人员">
            <Select
              mode="multiple"
              placeholder="选择在岗人员"
              options={personnel.map((p) => ({
                label: `${p.name} (${p.studentId})`,
                value: p.id,
              }))}
              optionFilterProp="label"
            />
          </Form.Item>
          <Form.Item name="remark" label="备注">
            <TextArea rows={2} placeholder="请输入备注" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default Attendance;
