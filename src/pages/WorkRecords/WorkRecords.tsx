import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  Table, Button, Space, Select, Modal, Form, DatePicker, TimePicker,
  Input, Switch, App, Popconfirm, Tag, Row, Col, Empty, Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  PlusOutlined, EditOutlined, DeleteOutlined, DownloadOutlined,
  MinusOutlined, DatabaseOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import * as XLSX from 'xlsx';
import { db } from '../../db';
import { genId, currentMonth, minutesToHours, calcDurationMinutes, escapeFormula } from '../../utils';
import { checkDuplicateTiming } from '../../services/hours';
import { downloadBlob } from '../../services/excel';
import type { WorkRecord, Personnel, AttendanceRecord, AttendanceEvent } from '../../types';

const { TextArea } = Input;
const { Text } = Typography;

const WorkRecords: React.FC = () => {
  const { message, modal } = App.useApp();

  // ===== 列表状态 =====
  const [records, setRecords] = useState<WorkRecord[]>([]);
  const [allPersonnel, setAllPersonnel] = useState<Personnel[]>([]);
  const [loading, setLoading] = useState(false);
  const [filterPersonId, setFilterPersonId] = useState<string>('');
  const [filterMonth, setFilterMonth] = useState<string>(currentMonth());
  const [filterWorkType, setFilterWorkType] = useState<string>('');

  // ===== 新增/编辑弹窗状态 =====
  const [modalVisible, setModalVisible] = useState(false);
  const [editingRecord, setEditingRecord] = useState<WorkRecord | null>(null);
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);
  const watchedStartTime = Form.useWatch('startTime', form);
  const watchedEndTime = Form.useWatch('endTime', form);

  // ===== 批量录入弹窗状态 =====
  const [batchModalVisible, setBatchModalVisible] = useState(false);
  const [batchForm] = Form.useForm();
  const [batchSubmitting, setBatchSubmitting] = useState(false);

  // ===== 关联考勤选择 =====
  const [attendanceOptions, setAttendanceOptions] = useState<{ label: string; value: string }[]>([]);
  const [linkModalVisible, setLinkModalVisible] = useState(false);
  const [linkOptions, setLinkOptions] = useState<{ label: string; value: string }[]>([]);
  const [pendingRecord, setPendingRecord] = useState<WorkRecord | null>(null);
  const [selectedLinkId, setSelectedLinkId] = useState<string>('');

  // ===== 批量录入关联考勤数据 =====
  const [allAttendanceRecords, setAllAttendanceRecords] = useState<AttendanceRecord[]>([]);
  const [allEvents, setAllEvents] = useState<AttendanceEvent[]>([]);

  // ===== 加载数据 =====
  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [recs, persons] = await Promise.all([
        db.workRecords.toArray(),
        db.personnel.toArray(),
      ]);
      setRecords(recs);
      setAllPersonnel(persons);
    } catch {
      message.error('加载工作记录失败');
    } finally {
      setLoading(false);
    }
  }, [message]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // ===== 关联考勤选择 =====
  const watchedPersonId = Form.useWatch('personId', form);
  const watchedDate = Form.useWatch('date', form);

  const loadAttendanceOptions = useCallback(async (personId: string, dateStr: string) => {
    if (!personId || !dateStr) {
      setAttendanceOptions([]);
      return;
    }
    try {
      const records = await db.attendanceRecords
        .where('personId')
        .equals(personId)
        .toArray();
      const events = await db.attendanceEvents.toArray();
      const sameDay = records.filter((r) => {
        const event = events.find((e) => e.id === r.eventId);
        return event && event.date === dateStr && !r.isDeduction;
      });
      setAttendanceOptions(
        sameDay.map((r) => {
          const event = events.find((e) => e.id === r.eventId);
          return {
            label: `${event?.name ?? '未知活动'} (${event?.type ?? ''})`,
            value: r.id,
          };
        })
      );
    } catch {
      setAttendanceOptions([]);
    }
  }, []);

  useEffect(() => {
    if (watchedPersonId && watchedDate) {
      loadAttendanceOptions(
        watchedPersonId,
        (watchedDate as dayjs.Dayjs).format('YYYY-MM-DD')
      );
    }
  }, [watchedPersonId, watchedDate, loadAttendanceOptions]);

  // ===== 人员映射 =====
  const personMap = useMemo(() => {
    return new Map(allPersonnel.map((p) => [p.id, p]));
  }, [allPersonnel]);

  // ===== 筛选后的记录 =====
  const filteredRecords = useMemo(() => {
    let result = records;
    if (filterPersonId) {
      result = result.filter((r) => r.personId === filterPersonId);
    }
    if (filterMonth) {
      result = result.filter((r) => r.date.startsWith(filterMonth));
    }
    if (filterWorkType) {
      result = result.filter((r) => r.workType.includes(filterWorkType));
    }
    return result.sort((a, b) => b.date.localeCompare(a.date));
  }, [records, filterPersonId, filterMonth, filterWorkType]);

  // ===== 自动计算时长 =====
  const autoDuration = (() => {
    if (watchedStartTime && watchedEndTime) {
      return calcDurationMinutes(
        (watchedStartTime as dayjs.Dayjs).format('HH:mm'),
        (watchedEndTime as dayjs.Dayjs).format('HH:mm')
      );
    }
    return 0;
  })();

  // ===== 新增 =====
  const handleAdd = () => {
    setEditingRecord(null);
    form.resetFields();
    form.setFieldsValue({
      date: dayjs(),
      countHours: true,
    });
    setModalVisible(true);
  };

  // ===== 编辑 =====
  const handleEdit = (record: WorkRecord) => {
    if (record.confirmed) {
      message.warning('已确认的工作记录不可编辑');
      return;
    }
    setEditingRecord(record);
    form.setFieldsValue({
      personId: record.personId,
      date: dayjs(record.date),
      workType: record.workType,
      content: record.content,
      startTime: record.startTime ? dayjs(record.startTime, 'HH:mm') : null,
      endTime: record.endTime ? dayjs(record.endTime, 'HH:mm') : null,
      countHours: record.countHours,
      linkedAttendanceId: record.linkedAttendanceId,
      remark: record.remark,
    });
    setModalVisible(true);
  };

  // ===== 删除 =====
  const handleDelete = async (record: WorkRecord) => {
    try {
      await db.workRecords.delete(record.id);
      message.success('工作记录已删除');
      loadData();
    } catch {
      message.error('删除失败');
    }
  };

  // ===== 确认 =====
  const handleConfirm = async (record: WorkRecord) => {
    try {
      await db.workRecords.put({
        ...record,
        confirmed: true,
        updatedAt: new Date().toISOString(),
      });
      message.success('工作记录已确认');
      loadData();
    } catch {
      message.error('确认失败');
    }
  };

  // ===== 关联考勤确认 =====
  const handleLinkConfirm = async () => {
    if (!pendingRecord || !selectedLinkId) {
      message.warning('请选择一条考勤记录');
      return;
    }
    try {
      await db.workRecords.put({
        ...pendingRecord,
        linkedAttendanceId: selectedLinkId,
        updatedAt: new Date().toISOString(),
      });
      message.success('已关联考勤记录，避免重复计时');
      setLinkModalVisible(false);
      setPendingRecord(null);
      setLinkOptions([]);
      setSelectedLinkId('');
      loadData();
    } catch {
      message.error('关联失败');
    }
  };

  // ===== 提交（新增/编辑） =====
  const handleFinish = async (values: Record<string, unknown>) => {
    setSubmitting(true);
    try {
      const personId = values.personId as string;
      const date = (values.date as dayjs.Dayjs).format('YYYY-MM-DD');
      const startTime = values.startTime
        ? (values.startTime as dayjs.Dayjs).format('HH:mm')
        : undefined;
      const endTime = values.endTime
        ? (values.endTime as dayjs.Dayjs).format('HH:mm')
        : undefined;
      const durationMinutes = calcDurationMinutes(startTime ?? '', endTime ?? '');
      const linkedAttendanceId = values.linkedAttendanceId as string | undefined;

      const data: WorkRecord = {
        id: editingRecord?.id ?? genId(),
        personId,
        date,
        workType: (values.workType as string) ?? '',
        content: values.content as string,
        startTime,
        endTime,
        durationMinutes,
        countHours: values.countHours as boolean,
        confirmed: editingRecord?.confirmed ?? false,
        linkedAttendanceId,
        remark: (values.remark as string) ?? '',
        createdAt: editingRecord?.createdAt ?? new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await db.workRecords.put(data);

      // 关闭编辑弹窗
      setModalVisible(false);
      setEditingRecord(null);
      form.resetFields();

      // 如果计入工时且未关联考勤，检测是否可能重复计时
      if (data.countHours && !data.linkedAttendanceId) {
        try {
          const dupCheck = await checkDuplicateTiming(data.id);
          if (dupCheck.hasDuplicate && dupCheck.linkedRecords.length > 0) {
            // 提示用户选择：关联考勤 或 仍然保存
            const shouldLink = await new Promise<boolean>((resolve) => {
              modal.confirm({
                title: '可能存在重复计时',
                content: (
                  <div>
                    <p>检测到该人员在同日已有考勤记录，可能存在重复计时：</p>
                    <ul style={{ marginTop: 8, paddingLeft: 20 }}>
                      {dupCheck.linkedRecords.map((r) => (
                        <li key={r.attendanceId}>
                          活动「{r.eventName}」({r.date})
                        </li>
                      ))}
                    </ul>
                    <p style={{ marginTop: 8, color: '#999' }}>
                      关联考勤记录后，该工作记录不再重复计算工时。是否关联？
                    </p>
                  </div>
                ),
                okText: '关联考勤记录',
                cancelText: '仍然保存',
                onOk: () => resolve(true),
                onCancel: () => resolve(false),
              });
            });

            if (shouldLink) {
              // 加载可选的考勤记录，打开关联选择弹窗
              const records = await db.attendanceRecords
                .where('personId')
                .equals(personId)
                .toArray();
              const events = await db.attendanceEvents.toArray();
              const sameDay = records.filter((r) => {
                const event = events.find((e) => e.id === r.eventId);
                return event && event.date === date && !r.isDeduction;
              });
              setLinkOptions(
                sameDay.map((r) => {
                  const event = events.find((e) => e.id === r.eventId);
                  return {
                    label: `${event?.name ?? '未知活动'} (${event?.type ?? ''})`,
                    value: r.id,
                  };
                })
              );
              setPendingRecord(data);
              setSelectedLinkId('');
              setLinkModalVisible(true);
              return;
            }
          }
        } catch {
          // 检测失败不影响保存
        }
      }

      message.success(editingRecord ? '工作记录已更新' : '工作记录已添加');
      loadData();
    } catch {
      message.error('保存失败');
    } finally {
      setSubmitting(false);
    }
  };

  // ===== 批量录入 =====
  const handleBatchAdd = async () => {
    batchForm.resetFields();
    batchForm.setFieldsValue({
      records: [
        {
          personId: undefined,
          date: dayjs(),
          workType: '',
          content: '',
          startTime: null,
          endTime: null,
          countHours: true,
          linkedAttendanceId: undefined,
        },
      ],
    });
    // 加载考勤数据用于关联选择
    try {
      const [records, events] = await Promise.all([
        db.attendanceRecords.toArray(),
        db.attendanceEvents.toArray(),
      ]);
      setAllAttendanceRecords(records);
      setAllEvents(events);
    } catch {
      // 加载失败不影响批量录入
    }
    setBatchModalVisible(true);
  };

  const handleBatchFinish = async (values: Record<string, unknown>) => {
    const recordsData = (values.records as Array<Record<string, unknown>>) ?? [];
    if (recordsData.length === 0) {
      message.warning('请至少添加一条记录');
      return;
    }

    setBatchSubmitting(true);
    try {
      const now = new Date().toISOString();
      const newRecords: WorkRecord[] = recordsData
        .filter((r) => r.personId && r.date && r.content)
        .map((r) => {
          const date = (r.date as dayjs.Dayjs).format('YYYY-MM-DD');
          const startTime = r.startTime
            ? (r.startTime as dayjs.Dayjs).format('HH:mm')
            : undefined;
          const endTime = r.endTime
            ? (r.endTime as dayjs.Dayjs).format('HH:mm')
            : undefined;
          return {
            id: genId(),
            personId: r.personId as string,
            date,
            workType: (r.workType as string) ?? '',
            content: r.content as string,
            startTime,
            endTime,
            durationMinutes: calcDurationMinutes(startTime ?? '', endTime ?? ''),
            countHours: r.countHours as boolean,
            linkedAttendanceId: r.linkedAttendanceId as string | undefined,
            confirmed: false,
            remark: '',
            createdAt: now,
            updatedAt: now,
          } as WorkRecord;
        });

      // 检测同一人同日是否已有未确认工作记录（重叠时段提示但不阻止）
      const existingWork = await db.workRecords.toArray();
      const warnings: string[] = [];
      for (const newRec of newRecords) {
        if (!newRec.countHours || newRec.linkedAttendanceId) continue;
        const sameDayExisting = existingWork.filter(
          (r) =>
            r.personId === newRec.personId &&
            r.date === newRec.date &&
            !r.confirmed &&
            r.countHours
        );
        for (const existing of sameDayExisting) {
          if (
            newRec.startTime &&
            newRec.endTime &&
            existing.startTime &&
            existing.endTime &&
            newRec.startTime < existing.endTime &&
            existing.startTime < newRec.endTime
          ) {
            const person = personMap.get(newRec.personId);
            warnings.push(
              `${person?.name ?? ''} 在 ${newRec.date} 的「${newRec.content}」与已有记录「${existing.content}」时段重叠`
            );
            break;
          }
        }
      }

      await db.transaction('rw', db.workRecords, async () => {
        for (const r of newRecords) {
          await db.workRecords.put(r);
        }
      });

      if (warnings.length > 0) {
        modal.warning({
          title: '检测到可能重复计时',
          content: (
            <div>
              <p>以下记录可能与已有工作记录存在时段重叠：</p>
              <ul style={{ marginTop: 8, paddingLeft: 20 }}>
                {warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
              <p style={{ marginTop: 8, color: '#999' }}>
                如需关联已计时的值班记录以避免重复计算工时，可在保存后编辑对应记录并关联考勤。
              </p>
            </div>
          ),
        });
      }

      message.success(`成功录入 ${newRecords.length} 条工作记录`);
      setBatchModalVisible(false);
      batchForm.resetFields();
      loadData();
    } catch {
      message.error('批量录入失败');
    } finally {
      setBatchSubmitting(false);
    }
  };

  // ===== 导出 =====
  const handleExport = async () => {
    try {
      const data: any[][] = [
        ['工作记录导出'],
        [
          '日期', '姓名', '学号', '工作类型', '工作内容',
          '时长(h)', '计入工时', '确认状态', '关联考勤', '备注',
        ],
        ...filteredRecords.map((r) => {
          const person = personMap.get(r.personId);
          return [
            r.date,
            escapeFormula(person?.name ?? ''),
            person?.studentId ?? '',
            escapeFormula(r.workType),
            escapeFormula(r.content),
            (r.durationMinutes / 60).toFixed(1),
            r.countHours ? '是' : '否',
            r.confirmed ? '已确认' : '待确认',
            r.linkedAttendanceId ? '已关联' : '',
            escapeFormula(r.remark),
          ];
        }),
      ];

      const ws = XLSX.utils.aoa_to_sheet(data);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, '工作记录');
      const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      const blob = new Blob([buf], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      downloadBlob(blob, `工作记录_${filterMonth}`);
      message.success('导出成功');
    } catch {
      message.error('导出失败');
    }
  };

  // ===== 批量录入：按行获取考勤关联选项 =====
  const getBatchAttendanceOptions = (
    personId: string | undefined,
    dateStr: string
  ): { label: string; value: string }[] => {
    if (!personId || !dateStr) return [];
    return allAttendanceRecords
      .filter((r) => {
        if (r.personId !== personId || r.isDeduction) return false;
        const event = allEvents.find((e) => e.id === r.eventId);
        return event && event.date === dateStr;
      })
      .map((r) => {
        const event = allEvents.find((e) => e.id === r.eventId);
        return {
          label: `${event?.name ?? '未知活动'} (${event?.type ?? ''})`,
          value: r.id,
        };
      });
  };

  // ===== 表格列定义 =====
  const columns: ColumnsType<WorkRecord> = [
    { title: '日期', dataIndex: 'date', key: 'date', width: 110 },
    {
      title: '姓名',
      key: 'name',
      width: 100,
      render: (_: unknown, record: WorkRecord) =>
        personMap.get(record.personId)?.name ?? '未知',
    },
    { title: '工作类型', dataIndex: 'workType', key: 'workType', width: 110 },
    { title: '工作内容', dataIndex: 'content', key: 'content', ellipsis: true },
    {
      title: '时长(h)',
      dataIndex: 'durationMinutes',
      key: 'durationMinutes',
      width: 90,
      render: (m: number) => (m / 60).toFixed(1),
    },
    {
      title: '计入工时',
      dataIndex: 'countHours',
      key: 'countHours',
      width: 90,
      render: (v: boolean) =>
        v ? <Tag color="green">是</Tag> : <Tag>否</Tag>,
    },
    {
      title: '确认状态',
      dataIndex: 'confirmed',
      key: 'confirmed',
      width: 90,
      render: (v: boolean) =>
        v ? <Tag color="blue">已确认</Tag> : <Tag color="orange">待确认</Tag>,
    },
    {
      title: '关联考勤',
      key: 'linkedAttendance',
      width: 90,
      render: (_: unknown, record: WorkRecord) =>
        record.linkedAttendanceId ? (
          <Tag color="cyan">已关联</Tag>
        ) : (
          <Text type="secondary">-</Text>
        ),
    },
    {
      title: '操作',
      key: 'action',
      width: 200,
      fixed: 'right' as const,
      render: (_: unknown, record: WorkRecord) => (
        <Space>
          {record.confirmed ? (
            <Text type="secondary">已确认</Text>
          ) : (
            <>
              <Button
                size="small"
                type="primary"
                onClick={() => handleConfirm(record)}
              >
                确认
              </Button>
              <Button
                size="small"
                icon={<EditOutlined />}
                onClick={() => handleEdit(record)}
              >
                编辑
              </Button>
              <Popconfirm
                title="确认删除"
                description="确定要删除这条工作记录吗？"
                onConfirm={() => handleDelete(record)}
                okText="确定"
                cancelText="取消"
              >
                <Button size="small" danger icon={<DeleteOutlined />}>
                  删除
                </Button>
              </Popconfirm>
            </>
          )}
        </Space>
      ),
    },
  ];

  // ===== 渲染 =====
  return (
    <div>
      {/* 工具栏 */}
      <Space style={{ marginBottom: 16 }} wrap>
        <Select
          placeholder="按人员筛选"
          allowClear
          style={{ width: 180 }}
          value={filterPersonId || undefined}
          onChange={(v) => setFilterPersonId(v ?? '')}
          options={allPersonnel.map((p) => ({
            label: `${p.name} (${p.studentId})`,
            value: p.id,
          }))}
          optionFilterProp="label"
        />
        <DatePicker
          picker="month"
          format="YYYY-MM"
          value={filterMonth ? dayjs(filterMonth) : null}
          onChange={(v) => setFilterMonth(v ? v.format('YYYY-MM') : currentMonth())}
          allowClear
        />
        <Input
          placeholder="按工作类型筛选"
          allowClear
          style={{ width: 160 }}
          value={filterWorkType}
          onChange={(e) => setFilterWorkType(e.target.value)}
        />
        <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>
          新增记录
        </Button>
        <Button icon={<DatabaseOutlined />} onClick={handleBatchAdd}>
          批量录入
        </Button>
        <Button icon={<DownloadOutlined />} onClick={handleExport}>
          导出
        </Button>
      </Space>

      {/* 工作记录表格 */}
      <Table
        columns={columns}
        dataSource={filteredRecords}
        rowKey="id"
        loading={loading}
        scroll={{ x: 1100 }}
        pagination={{
          pageSize: 10,
          showSizeChanger: true,
          showTotal: (total) => `共 ${total} 条`,
        }}
        locale={{ emptyText: <Empty description="暂无工作记录" /> }}
      />

      {/* 新增/编辑 Modal */}
      <Modal
        title={editingRecord ? '编辑工作记录' : '新增工作记录'}
        open={modalVisible}
        onCancel={() => {
          setModalVisible(false);
          setEditingRecord(null);
          form.resetFields();
        }}
        onOk={() => form.submit()}
        confirmLoading={submitting}
        okText="保存"
        cancelText="取消"
        width={640}
        destroyOnClose
      >
        <Form form={form} layout="vertical" onFinish={handleFinish}>
          <Row gutter={16}>
            <Col span={12}>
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
              <Form.Item name="workType" label="工作类型">
                <Input placeholder="请输入工作类型" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="工作时长(h)">
                <Text type="secondary">
                  {autoDuration > 0 ? `${minutesToHours(autoDuration).toFixed(1)} h` : '请选择起止时间'}
                </Text>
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
          <Form.Item
            name="content"
            label="工作内容"
            rules={[{ required: true, message: '请输入工作内容' }]}
          >
            <TextArea rows={3} placeholder="请输入工作内容" />
          </Form.Item>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="countHours" label="计入工时" valuePropName="checked">
                <Switch />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item
            name="linkedAttendanceId"
            label="关联考勤记录"
            tooltip="关联后该工作记录不再重复计算工时"
          >
            <Select
              placeholder="选择该人员当日考勤记录（防重复计时）"
              allowClear
              options={attendanceOptions}
              optionFilterProp="label"
            />
          </Form.Item>
          <Form.Item name="remark" label="备注">
            <TextArea rows={2} placeholder="请输入备注" />
          </Form.Item>
        </Form>
      </Modal>

      {/* 批量录入 Modal */}
      <Modal
        title="批量录入工作记录"
        open={batchModalVisible}
        onCancel={() => {
          setBatchModalVisible(false);
          batchForm.resetFields();
        }}
        onOk={() => batchForm.submit()}
        confirmLoading={batchSubmitting}
        okText="保存全部"
        cancelText="取消"
        width={900}
        destroyOnClose
      >
        <Form form={batchForm} layout="vertical" onFinish={handleBatchFinish}>
          <Form.List name="records">
            {(fields, { add, remove }) => (
              <>
                {fields.map(({ key, name, ...restField }) => (
                  <div
                    key={key}
                    style={{
                      marginBottom: 16,
                      padding: 16,
                      border: '1px solid #f0f0f0',
                      borderRadius: 8,
                    }}
                  >
                    <Row gutter={16} align="middle">
                      <Col span={6}>
                        <Form.Item
                          name={[name, 'personId']}
                          label="人员"
                          rules={[{ required: true, message: '必选' }]}
                        >
                          <Select
                            placeholder="选择人员"
                            options={allPersonnel.map((p) => ({
                              label: `${p.name} (${p.studentId})`,
                              value: p.id,
                            }))}
                            optionFilterProp="label"
                          />
                        </Form.Item>
                      </Col>
                      <Col span={6}>
                        <Form.Item
                          name={[name, 'date']}
                          label="日期"
                          rules={[{ required: true, message: '必选' }]}
                        >
                          <DatePicker style={{ width: '100%' }} />
                        </Form.Item>
                      </Col>
                      <Col span={6}>
                        <Form.Item name={[name, 'workType']} label="工作类型">
                          <Input placeholder="工作类型" />
                        </Form.Item>
                      </Col>
                      <Col span={6} style={{ textAlign: 'right' }}>
                        <Button
                          danger
                          icon={<MinusOutlined />}
                          onClick={() => remove(name)}
                        >
                          删除
                        </Button>
                      </Col>
                    </Row>
                    <Row gutter={16}>
                      <Col span={12}>
                        <Form.Item name={[name, 'startTime']} label="开始时间">
                          <TimePicker format="HH:mm" style={{ width: '100%' }} />
                        </Form.Item>
                      </Col>
                      <Col span={12}>
                        <Form.Item name={[name, 'endTime']} label="结束时间">
                          <TimePicker format="HH:mm" style={{ width: '100%' }} />
                        </Form.Item>
                      </Col>
                    </Row>
                    <Form.Item
                      name={[name, 'content']}
                      label="工作内容"
                      rules={[{ required: true, message: '必填' }]}
                    >
                      <TextArea rows={2} placeholder="工作内容" />
                    </Form.Item>
                    <Form.Item
                      name={[name, 'countHours']}
                      label="计入工时"
                      valuePropName="checked"
                    >
                      <Switch />
                    </Form.Item>
                    <Form.Item name={[name, 'linkedAttendanceId']} label="关联考勤">
                      <Select
                        placeholder="关联已计时值班（防重复）"
                        allowClear
                        options={getBatchAttendanceOptions(
                          batchForm.getFieldValue(['records', name, 'personId']) as string | undefined,
                          (batchForm.getFieldValue(['records', name, 'date']) as dayjs.Dayjs | undefined)?.format('YYYY-MM-DD') ?? ''
                        )}
                        optionFilterProp="label"
                      />
                    </Form.Item>
                  </div>
                ))}
                <Button
                  type="dashed"
                  block
                  icon={<PlusOutlined />}
                  onClick={() =>
                    add({
                      date: dayjs(),
                      countHours: true,
                    })
                  }
                >
                  添加一行
                </Button>
              </>
            )}
          </Form.List>
        </Form>
      </Modal>

      {/* 关联考勤记录 Modal */}
      <Modal
        title="选择关联的考勤记录"
        open={linkModalVisible}
        onCancel={() => {
          setLinkModalVisible(false);
          setPendingRecord(null);
          setLinkOptions([]);
          setSelectedLinkId('');
        }}
        onOk={handleLinkConfirm}
        okText="确认关联"
        cancelText="取消"
      >
        <Select
          placeholder="选择该人员当日考勤记录"
          style={{ width: '100%' }}
          value={selectedLinkId || undefined}
          onChange={(v) => setSelectedLinkId(v ?? '')}
          options={linkOptions}
          optionFilterProp="label"
        />
      </Modal>
    </div>
  );
};

export default WorkRecords;
