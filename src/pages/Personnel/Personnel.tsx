import React, { useEffect, useMemo, useState } from 'react';
import {
  Table, Button, Space, Input, Select, Modal, Form, DatePicker,
  Drawer, Tabs, Tag, App, Upload, Popconfirm, Descriptions, Empty, Typography,
  Row, Col,
} from 'antd';
import type { UploadProps } from 'antd';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  PlusOutlined, EditOutlined, EyeOutlined, StopOutlined,
  UploadOutlined, DownloadOutlined, SearchOutlined,
} from '@ant-design/icons';
import * as XLSX from 'xlsx';
import { db } from '../../db';
import { genId, fmtDate } from '../../utils';
import { POSITION_TYPES, PERSON_STATUS } from '../../constants';
import {
  exportPersonnel, previewPersonnelImport, confirmPersonnelImport, downloadBlob,
} from '../../services/excel';
import type { ImportPreview } from '../../services/excel';
import { calcPersonMonthHours } from '../../services/hours';
import type { Personnel as PersonnelType, AttendanceRecord, WorkRecord, HoursSummary } from '../../types';
import dayjs from 'dayjs';

const { Text } = Typography;

const statusColorMap: Record<string, string> = {
  在岗: 'green',
  请假: 'orange',
  离职: 'red',
  半离职: 'gold',
};

const positionTypeOptions = POSITION_TYPES.map((t) => ({ label: t, value: t }));
const statusOptions = PERSON_STATUS.map((s) => ({ label: s, value: s }));

const Personnel: React.FC = () => {
  const { message } = App.useApp();

  // ========== 状态 ==========
  const [searchKeyword, setSearchKeyword] = useState('');
  const [filterPosition, setFilterPosition] = useState<string>('');
  const [filterStatus, setFilterStatus] = useState<string>('');

  const [modalVisible, setModalVisible] = useState(false);
  const [editingPerson, setEditingPerson] = useState<PersonnelType | null>(null);
  const [form] = Form.useForm();

  const [detailVisible, setDetailVisible] = useState(false);
  const [detailPerson, setDetailPerson] = useState<PersonnelType | null>(null);
  const [detailHours, setDetailHours] = useState<HoursSummary[]>([]);
  const [detailAttendance, setDetailAttendance] = useState<
    (AttendanceRecord & { eventName: string; eventDate: string; eventType: string })[]
  >([]);
  const [detailWorkRecords, setDetailWorkRecords] = useState<WorkRecord[]>([]);

  const [importModalVisible, setImportModalVisible] = useState(false);
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null);

  // ========== 响应式数据 ==========
  const personnelList = useLiveQuery(() => db.personnel.toArray()) ?? [];

  // ========== 过滤 ==========
  const filteredData = useMemo(() => {
    let result = personnelList;
    if (searchKeyword) {
      const kw = searchKeyword.toLowerCase();
      result = result.filter(
        (p) =>
          p.name.toLowerCase().includes(kw) ||
          p.studentId.toLowerCase().includes(kw)
      );
    }
    if (filterPosition) {
      result = result.filter((p) => p.positionType === filterPosition);
    }
    if (filterStatus) {
      result = result.filter((p) => p.status === filterStatus);
    }
    return result;
  }, [personnelList, searchKeyword, filterPosition, filterStatus]);

  // ========== 表格列定义 ==========
  const columns = [
    { title: '姓名', dataIndex: 'name', key: 'name', width: 100 },
    { title: '学号', dataIndex: 'studentId', key: 'studentId', width: 130 },
    { title: '学院', dataIndex: 'college', key: 'college', ellipsis: true },
    { title: '联系方式', dataIndex: 'phone', key: 'phone', width: 130 },
    { title: '岗位类型', dataIndex: 'positionType', key: 'positionType', width: 110 },
    { title: '对接老师', dataIndex: 'teacher', key: 'teacher', width: 100 },
    {
      title: '在岗状态',
      dataIndex: 'status',
      key: 'status',
      width: 90,
      render: (status: PersonnelType['status']) => (
        <Tag color={statusColorMap[status]}>{status}</Tag>
      ),
    },
    { title: '入岗日期', dataIndex: 'joinDate', key: 'joinDate', width: 120 },
    { title: '备注', dataIndex: 'remark', key: 'remark', ellipsis: true },
    {
      title: '操作',
      key: 'action',
      width: 200,
      fixed: 'right' as const,
      render: (_: unknown, record: PersonnelType) => (
        <Space>
          <Button
            size="small"
            icon={<EyeOutlined />}
            onClick={() => handleViewDetail(record)}
          >
            查看
          </Button>
          <Button
            size="small"
            icon={<EditOutlined />}
            onClick={() => handleEdit(record)}
          >
            编辑
          </Button>
          {record.status !== '离职' && (
            <Popconfirm
              title="确认停用"
              description={`确定要停用 ${record.name} 吗？状态将改为"离职"。`}
              onConfirm={() => handleStop(record)}
              okText="确定"
              cancelText="取消"
            >
              <Button size="small" danger icon={<StopOutlined />}>
                停用
              </Button>
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ];

  // ========== 详情抽屉列定义 ==========
  const hoursColumns = [
    { title: '月份', dataIndex: 'month', key: 'month', width: 100 },
    {
      title: '实际工时(h)',
      dataIndex: 'totalHours',
      key: 'totalHours',
      width: 100,
      render: (v: number) => v.toFixed(1),
    },
    { title: '标准工时(h)', dataIndex: 'standardHours', key: 'standardHours', width: 100 },
    {
      title: '完成率',
      dataIndex: 'completionRate',
      key: 'completionRate',
      width: 80,
      render: (v: number) => `${v}%`,
    },
    {
      title: '差额(h)',
      dataIndex: 'diffHours',
      key: 'diffHours',
      width: 80,
      render: (v: number) => v.toFixed(1),
    },
  ];

  const attendanceColumns = [
    { title: '活动名称', dataIndex: 'eventName', key: 'eventName', ellipsis: true },
    { title: '日期', dataIndex: 'eventDate', key: 'eventDate', width: 110 },
    { title: '类型', dataIndex: 'eventType', key: 'eventType', width: 80 },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 80,
      render: (s: string) => <Tag>{s}</Tag>,
    },
    {
      title: '工时(h)',
      dataIndex: 'hours',
      key: 'hours',
      width: 80,
      render: (h: number) => (h / 60).toFixed(1),
    },
  ];

  const workColumns = [
    { title: '日期', dataIndex: 'date', key: 'date', width: 110 },
    { title: '工作类型', dataIndex: 'workType', key: 'workType', width: 100 },
    { title: '工作内容', dataIndex: 'content', key: 'content', ellipsis: true },
    {
      title: '时长(h)',
      dataIndex: 'durationMinutes',
      key: 'durationMinutes',
      width: 80,
      render: (m: number) => (m / 60).toFixed(1),
    },
    {
      title: '确认',
      dataIndex: 'confirmed',
      key: 'confirmed',
      width: 70,
      render: (c: boolean) =>
        c ? <Tag color="green">已确认</Tag> : <Tag>待确认</Tag>,
    },
  ];

  // ========== 导入预览表格列 ==========
  const importColumns = [
    { title: '姓名', dataIndex: 'name', key: 'name' },
    { title: '学号', dataIndex: 'studentId', key: 'studentId' },
    { title: '学院', dataIndex: 'college', key: 'college' },
    { title: '岗位类型', dataIndex: 'positionType', key: 'positionType' },
    { title: '状态', dataIndex: 'status', key: 'status' },
  ];

  // ========== 操作函数 ==========
  const handleAdd = () => {
    setEditingPerson(null);
    setModalVisible(true);
  };

  const handleEdit = (person: PersonnelType) => {
    setEditingPerson(person);
    setModalVisible(true);
  };

  const handleViewDetail = (person: PersonnelType) => {
    setDetailPerson(person);
    setDetailVisible(true);
  };

  const handleStop = async (person: PersonnelType) => {
    try {
      await db.personnel.put({
        ...person,
        status: '离职',
        leaveDate: fmtDate(new Date()),
        updatedAt: new Date().toISOString(),
      });
      message.success(`已停用 ${person.name}`);
    } catch {
      message.error('操作失败');
    }
  };

  const handleExport = async () => {
    try {
      const blob = await exportPersonnel();
      downloadBlob(blob, '人员名单');
      message.success('导出成功');
    } catch {
      message.error('导出失败');
    }
  };

  // ========== 表单提交 ==========
  const onFinish = async (values: Record<string, unknown>) => {
    try {
      const now = new Date().toISOString();
      const joinDate = values.joinDate
        ? (values.joinDate as dayjs.Dayjs).format('YYYY-MM-DD')
        : fmtDate(new Date());
      const leaveDate = values.leaveDate
        ? (values.leaveDate as dayjs.Dayjs).format('YYYY-MM-DD')
        : undefined;

      const studentId = String(values.studentId ?? '').trim();
      const name = String(values.name ?? '').trim();

      // 学号唯一约束校验
      if (studentId) {
        const existing = await db.personnel
          .where('studentId')
          .equals(studentId)
          .toArray();
        const conflict = existing.find(
          (p) => p.id !== editingPerson?.id && p.studentId === studentId
        );
        if (conflict) {
          message.error(`学号 ${studentId} 已被 ${conflict.name} 使用，请检查`);
          return;
        }
      }

      const data: PersonnelType = {
        id: editingPerson?.id ?? genId(),
        name,
        studentId,
        college: (values.college as string) ?? '',
        phone: (values.phone as string) ?? '',
        positionType: values.positionType as string,
        teacher: (values.teacher as string) ?? '',
        status: values.status as PersonnelType['status'],
        joinDate,
        leaveDate,
        remark: (values.remark as string) ?? '',
        createdAt: editingPerson?.createdAt ?? now,
        updatedAt: now,
      };

      await db.personnel.put(data);
      message.success(editingPerson ? '人员信息已更新' : '人员已添加');
      setModalVisible(false);
      setEditingPerson(null);
      form.resetFields();
    } catch {
      message.error('保存失败');
    }
  };

  const handleCancel = () => {
    setModalVisible(false);
    setEditingPerson(null);
    form.resetFields();
  };

  // ========== 批量导入 ==========
  const handleImportFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const data = new Uint8Array(e.target!.result as ArrayBuffer);
        const wb = XLSX.read(data, { type: 'array' });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        if (!sheet) {
          message.error('未找到工作表');
          return;
        }
        const preview = await previewPersonnelImport(sheet);
        setImportPreview(preview);
        setImportModalVisible(true);
      } catch {
        message.error('文件解析失败');
      }
    };
    reader.onerror = () => message.error('文件读取失败');
    reader.readAsArrayBuffer(file);
  };

  const uploadProps: UploadProps = {
    accept: '.xlsx,.xls',
    showUploadList: false,
    beforeUpload: (file) => {
      handleImportFile(file);
      return false;
    },
  };

  const handleConfirmImport = async () => {
    if (!importPreview || importPreview.valid.length === 0) {
      message.warning('没有可导入的数据');
      return;
    }
    try {
      await confirmPersonnelImport(importPreview.valid);
      message.success(`成功导入 ${importPreview.valid.length} 名人员`);
      setImportModalVisible(false);
      setImportPreview(null);
    } catch {
      message.error('导入失败');
    }
  };

  // ========== Modal 打开时设置表单值 ==========
  useEffect(() => {
    if (modalVisible) {
      if (editingPerson) {
        form.setFieldsValue({
          name: editingPerson.name,
          studentId: editingPerson.studentId,
          college: editingPerson.college,
          phone: editingPerson.phone,
          positionType: editingPerson.positionType,
          teacher: editingPerson.teacher,
          status: editingPerson.status,
          joinDate: editingPerson.joinDate ? dayjs(editingPerson.joinDate) : null,
          leaveDate: editingPerson.leaveDate ? dayjs(editingPerson.leaveDate) : null,
          remark: editingPerson.remark,
        });
      } else {
        form.resetFields();
        form.setFieldsValue({
          positionType: '线下值班',
          status: '在岗',
          joinDate: dayjs(),
        });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modalVisible, editingPerson]);

  // ========== 详情抽屉数据加载 ==========
  useEffect(() => {
    if (!detailPerson) return;
    const personId = detailPerson.id;
    const loadDetail = async () => {
      // 近3个月工时
      const months: string[] = [];
      const now = dayjs();
      for (let i = 2; i >= 0; i--) {
        months.push(now.subtract(i, 'month').format('YYYY-MM'));
      }
      const hoursResults = await Promise.all(
        months.map((m) => calcPersonMonthHours(personId, m))
      );
      setDetailHours(hoursResults);

      // 考勤记录
      const records = await db.attendanceRecords
        .where('personId')
        .equals(personId)
        .toArray();
      const events = await db.attendanceEvents.toArray();
      const attendanceWithEvents = records.map((r) => ({
        ...r,
        eventName: events.find((e) => e.id === r.eventId)?.name ?? '',
        eventDate: events.find((e) => e.id === r.eventId)?.date ?? '',
        eventType: events.find((e) => e.id === r.eventId)?.type ?? '',
      }));
      setDetailAttendance(attendanceWithEvents);

      // 工作记录
      const workRecords = await db.workRecords
        .where('personId')
        .equals(personId)
        .toArray();
      setDetailWorkRecords(workRecords);
    };
    loadDetail();
  }, [detailPerson]);

  // ========== 渲染 ==========
  return (
    <div>
      {/* 工具栏 */}
      <Space style={{ marginBottom: 16 }} wrap>
        <Input
          placeholder="搜索姓名/学号"
          prefix={<SearchOutlined />}
          allowClear
          style={{ width: 220 }}
          value={searchKeyword}
          onChange={(e) => setSearchKeyword(e.target.value)}
        />
        <Select
          placeholder="岗位类型"
          allowClear
          style={{ width: 140 }}
          value={filterPosition || undefined}
          onChange={(v) => setFilterPosition(v ?? '')}
          options={positionTypeOptions}
        />
        <Select
          placeholder="在岗状态"
          allowClear
          style={{ width: 120 }}
          value={filterStatus || undefined}
          onChange={(v) => setFilterStatus(v ?? '')}
          options={statusOptions}
        />
        <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>
          新增人员
        </Button>
        <Upload {...uploadProps}>
          <Button icon={<UploadOutlined />}>批量导入</Button>
        </Upload>
        <Button icon={<DownloadOutlined />} onClick={handleExport}>
          导出名单
        </Button>
      </Space>

      {/* 人员表格 */}
      <Table
        columns={columns}
        dataSource={filteredData}
        rowKey="id"
        scroll={{ x: 1300 }}
        pagination={{
          pageSize: 10,
          showSizeChanger: true,
          showTotal: (total) => `共 ${total} 条`,
        }}
      />

      {/* 新增/编辑 Modal */}
      <Modal
        title={editingPerson ? '编辑人员' : '新增人员'}
        open={modalVisible}
        onCancel={handleCancel}
        onOk={() => form.submit()}
        okText="保存"
        cancelText="取消"
        width={600}
        destroyOnClose
      >
        <Form form={form} layout="vertical" onFinish={onFinish}>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item
                name="name"
                label="姓名"
                rules={[{ required: true, message: '请输入姓名' }]}
              >
                <Input placeholder="请输入姓名" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="studentId"
                label="学号"
                rules={[{ required: true, message: '请输入学号' }]}
              >
                <Input placeholder="请输入学号" />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="college" label="学院">
                <Input placeholder="请输入学院" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="phone" label="联系方式">
                <Input placeholder="请输入联系方式" />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item
                name="positionType"
                label="岗位类型"
                rules={[{ required: true, message: '请选择岗位类型' }]}
              >
                <Select placeholder="请选择岗位类型" options={positionTypeOptions} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="teacher" label="对接老师">
                <Input placeholder="请输入对接老师" />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item
                name="status"
                label="在岗状态"
                rules={[{ required: true, message: '请选择在岗状态' }]}
              >
                <Select placeholder="请选择在岗状态" options={statusOptions} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="joinDate" label="入岗日期">
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="leaveDate" label="离岗日期">
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="remark" label="备注">
            <Input.TextArea rows={2} placeholder="请输入备注" />
          </Form.Item>
        </Form>
      </Modal>

      {/* 详情 Drawer */}
      <Drawer
        title={detailPerson ? `${detailPerson.name} - 人员详情` : '人员详情'}
        open={detailVisible}
        onClose={() => {
          setDetailVisible(false);
          setDetailPerson(null);
          setDetailHours([]);
          setDetailAttendance([]);
          setDetailWorkRecords([]);
        }}
        width={760}
      >
        {detailPerson && (
          <Tabs
            items={[
              {
                key: 'info',
                label: '基本信息',
                children: (
                  <Descriptions column={2} bordered size="small">
                    <Descriptions.Item label="姓名">
                      {detailPerson.name}
                    </Descriptions.Item>
                    <Descriptions.Item label="学号">
                      {detailPerson.studentId}
                    </Descriptions.Item>
                    <Descriptions.Item label="学院">
                      {detailPerson.college || '-'}
                    </Descriptions.Item>
                    <Descriptions.Item label="联系方式">
                      {detailPerson.phone || '-'}
                    </Descriptions.Item>
                    <Descriptions.Item label="岗位类型">
                      {detailPerson.positionType}
                    </Descriptions.Item>
                    <Descriptions.Item label="对接老师">
                      {detailPerson.teacher || '-'}
                    </Descriptions.Item>
                    <Descriptions.Item label="在岗状态">
                      <Tag color={statusColorMap[detailPerson.status]}>
                        {detailPerson.status}
                      </Tag>
                    </Descriptions.Item>
                    <Descriptions.Item label="入岗日期">
                      {detailPerson.joinDate}
                    </Descriptions.Item>
                    <Descriptions.Item label="离岗日期">
                      {detailPerson.leaveDate || '-'}
                    </Descriptions.Item>
                    <Descriptions.Item label="备注" span={2}>
                      {detailPerson.remark || '-'}
                    </Descriptions.Item>
                  </Descriptions>
                ),
              },
              {
                key: 'hours',
                label: '近3月工时',
                children:
                  detailHours.length > 0 ? (
                    <Table
                      columns={hoursColumns}
                      dataSource={detailHours}
                      rowKey="month"
                      pagination={false}
                      size="small"
                    />
                  ) : (
                    <Empty description="暂无工时数据" />
                  ),
              },
              {
                key: 'attendance',
                label: '考勤记录',
                children:
                  detailAttendance.length > 0 ? (
                    <Table
                      columns={attendanceColumns}
                      dataSource={detailAttendance}
                      rowKey="id"
                      pagination={{ pageSize: 10 }}
                      size="small"
                    />
                  ) : (
                    <Empty description="暂无考勤记录" />
                  ),
              },
              {
                key: 'work',
                label: '工作记录',
                children:
                  detailWorkRecords.length > 0 ? (
                    <Table
                      columns={workColumns}
                      dataSource={detailWorkRecords}
                      rowKey="id"
                      pagination={{ pageSize: 10 }}
                      size="small"
                    />
                  ) : (
                    <Empty description="暂无工作记录" />
                  ),
              },
            ]}
          />
        )}
      </Drawer>

      {/* 导入预览 Modal */}
      <Modal
        title="导入预览"
        open={importModalVisible}
        onCancel={() => {
          setImportModalVisible(false);
          setImportPreview(null);
        }}
        onOk={handleConfirmImport}
        okText="确认导入"
        cancelText="取消"
        okButtonProps={{ disabled: !importPreview?.valid.length }}
        width={700}
      >
        {importPreview && (
          <div>
            <Space style={{ marginBottom: 16 }}>
              <Tag color="green">有效 {importPreview.valid.length} 条</Tag>
              {importPreview.errors.length > 0 && (
                <Tag color="red">错误 {importPreview.errors.length} 条</Tag>
              )}
            </Space>
            <Table
              columns={importColumns}
              dataSource={importPreview.valid}
              rowKey="id"
              pagination={false}
              size="small"
              scroll={{ y: 300 }}
            />
            {importPreview.errors.length > 0 && (
              <div style={{ marginTop: 16 }}>
                <Text type="danger" strong>错误详情：</Text>
                <ul style={{ marginTop: 8, paddingLeft: 20 }}>
                  {importPreview.errors.map((e, i) => (
                    <li key={i}>
                      <Text type="danger">第{e.row}行: {e.message}</Text>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};

export default Personnel;
