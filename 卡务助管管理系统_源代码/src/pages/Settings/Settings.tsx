import React, { useEffect, useState, useCallback } from 'react';
import {
  Card, Tabs, Form, InputNumber, Button, Space, Table, Tag,
  App, Upload, Statistic, Row, Col, Typography, Empty, Spin,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { UploadProps } from 'antd';
import {
  DownloadOutlined, UploadOutlined, DeleteOutlined,
  DatabaseOutlined, FileTextOutlined, SaveOutlined,
} from '@ant-design/icons';
import { db, getSettings, updateSettings, logOperation } from '../../db';
import {
  exportBackup, importBackup, clearAllData, getDBStats,
  isLegacyFormat, migrateLegacyBackup,
} from '../../services/backup';
import type { OperationLog } from '../../types';
import { fmtDateTime } from '../../utils';

const { Text } = Typography;

const Settings: React.FC = () => {
  const { message, modal } = App.useApp();

  // ===== 规则参数 =====
  const [settingsForm] = Form.useForm();
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);

  // ===== 备份与恢复 =====
  const [dbStats, setDbStats] = useState<{
    counts: Record<string, number>;
    lastBackup?: string;
  } | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [importLoading, setImportLoading] = useState(false);
  const [migrateLoading, setMigrateLoading] = useState(false);

  // ===== 操作日志 =====
  const [logs, setLogs] = useState<OperationLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logPagination, setLogPagination] = useState({
    current: 1,
    pageSize: 10,
    total: 0,
  });

  // ===== 加载设置 =====
  const loadSettings = useCallback(async () => {
    setSettingsLoading(true);
    try {
      const s = await getSettings();
      if (s) {
        settingsForm.setFieldsValue({
          hourlyRate: s.hourlyRate,
          standardHours: s.standardHours,
          standardSubsidy: s.standardSubsidy,
          meetingOfflineHours: s.meetingOfflineHours,
          absenceDeductionHours: s.absenceDeductionHours,
        });
      }
    } catch {
      message.error('加载设置失败');
    } finally {
      setSettingsLoading(false);
    }
  }, [settingsForm, message]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  // ===== 加载数据库统计 =====
  const loadDbStats = useCallback(async () => {
    setStatsLoading(true);
    try {
      const stats = await getDBStats();
      setDbStats(stats);
    } catch {
      // 统计信息加载失败时静默处理，不显示错误提示
    } finally {
      setStatsLoading(false);
    }
  }, [message]);

  useEffect(() => {
    loadDbStats();
  }, [loadDbStats]);

  // ===== 加载操作日志 =====
  const loadLogs = useCallback(async (page: number, pageSize: number) => {
    setLogsLoading(true);
    try {
      const allLogs = await db.operationLogs.toArray();
      const validLogs = allLogs.filter((l) => l && typeof l.timestamp === 'string');
      validLogs.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
      const total = validLogs.length;
      const start = (page - 1) * pageSize;
      const paged = validLogs.slice(start, start + pageSize);
      setLogs(paged);
      setLogPagination({ current: page, pageSize, total });
    } catch {
      message.error('加载日志失败');
    } finally {
      setLogsLoading(false);
    }
  }, [message]);

  useEffect(() => {
    loadLogs(1, 10);
  }, [loadLogs]);

  // ===== 保存设置 =====
  const handleSaveSettings = async () => {
    try {
      const values = await settingsForm.validateFields();
      setSettingsSaving(true);
      await updateSettings({
        hourlyRate: values.hourlyRate,
        standardHours: values.standardHours,
        standardSubsidy: values.standardSubsidy,
        meetingOfflineHours: values.meetingOfflineHours,
        absenceDeductionHours: values.absenceDeductionHours,
      });
      await logOperation('保存系统设置', '系统设置', JSON.stringify(values));
      message.success('设置已保存');
    } catch {
      message.error('保存失败');
    } finally {
      setSettingsSaving(false);
    }
  };

  // ===== 导出备份 =====
  const handleExportBackup = async () => {
    try {
      const jsonStr = await exportBackup();
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kawu-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      message.success('备份已导出');
    } catch {
      message.error('导出失败');
    }
  };

  // ===== 导入备份 =====
  const handleImportFile = async (file: File) => {
    // 恢复前提示先备份
    modal.confirm({
      title: '确认导入恢复？',
      content: '导入将覆盖当前所有数据。建议先导出当前数据备份。是否继续？',
      okText: '确认导入',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        setImportLoading(true);
        try {
          const text = await file.text();
          const result = await importBackup(text);
          if (result.success) {
            message.success(result.message);
            await loadSettings();
            await loadDbStats();
            await loadLogs(1, 10);
          } else {
            message.error(result.message);
          }
        } catch {
          message.error('导入失败');
        } finally {
          setImportLoading(false);
        }
      },
    });
    return false;
  };

  // ===== 清空全部数据 =====
  const handleClearAll = () => {
    modal.confirm({
      title: '确认清空全部数据？',
      content: '此操作将永久删除所有人员、考勤、工时、结算、资金流水等数据，且不可恢复。',
      okText: '确认清空',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await clearAllData();
          message.success('全部数据已清空');
          await loadSettings();
          await loadDbStats();
          await loadLogs(1, 10);
        } catch {
          message.error('清空失败');
        }
      },
    });
  };

  // ===== Upload 配置 =====
  const uploadProps: UploadProps = {
    accept: '.json',
    showUploadList: false,
    beforeUpload: (file) => {
      handleImportFile(file);
      return false;
    },
  };

  // ===== 旧版格式迁移 =====
  const handleMigrateFile = async (file: File) => {
    let text: string;
    try {
      text = await file.text();
    } catch {
      message.error('读取文件失败');
      return;
    }
    // 旧版格式检测：有 personnel 字段但无 version 字段
    if (!isLegacyFormat(text)) {
      message.warning('不是旧版格式文件，请使用"导入 JSON 恢复"');
      return;
    }
    // 迁移前提示先备份当前数据
    modal.confirm({
      title: '确认迁移旧版数据？',
      content: '迁移将覆盖当前所有数据。建议先导出当前数据备份。是否继续？',
      okText: '确认迁移',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        setMigrateLoading(true);
        try {
          // 旧格式转换为新格式（添加 version、data 嵌套等）
          const migrated = migrateLegacyBackup(text);
          const result = await importBackup(JSON.stringify(migrated));
          if (result.success) {
            message.success(result.message);
            await loadSettings();
            await loadDbStats();
            await loadLogs(1, 10);
          } else {
            message.error(result.message);
          }
        } catch {
          message.error('迁移失败');
        } finally {
          setMigrateLoading(false);
        }
      },
    });
    return false;
  };

  const migrateUploadProps: UploadProps = {
    accept: '.json',
    showUploadList: false,
    beforeUpload: (file) => {
      handleMigrateFile(file);
      return false;
    },
  };

  // ===== 操作日志列 =====
  const logColumns: ColumnsType<OperationLog> = [
    {
      title: '时间',
      dataIndex: 'timestamp',
      key: 'timestamp',
      width: 180,
      render: (v: string) => fmtDateTime(v),
    },
    {
      title: '模块',
      dataIndex: 'module',
      key: 'module',
      width: 120,
      render: (v: string) => <Tag color="blue">{v}</Tag>,
    },
    {
      title: '操作',
      dataIndex: 'action',
      key: 'action',
      width: 150,
    },
    {
      title: '详情',
      dataIndex: 'detail',
      key: 'detail',
      ellipsis: true,
    },
  ];

  // ===== 工时计算规则说明表 =====
  const ruleColumns: ColumnsType<{ key: string; rule: string; desc: string }> = [
    {
      title: '考勤状态',
      dataIndex: 'rule',
      key: 'rule',
      width: 120,
      render: (v: string, r: { key: string }) => (
        <Tag color={r.key === '线下' ? 'green' : r.key === '缺席' ? 'red' : 'default'}>{v}</Tag>
      ),
    },
    { title: '工时计算规则', dataIndex: 'desc', key: 'desc' },
  ];

  const ruleData = [
    { key: '线下', rule: '线下', desc: '计入 meetingOfflineHours 小时（例会线下参加）' },
    { key: '线上', rule: '线上', desc: '计入 0 小时（仅线上参加不计工时）' },
    { key: '请假', rule: '请假', desc: '计入 0 小时（请假不扣减不增加）' },
    { key: '缺席', rule: '缺席', desc: '扣减 absenceDeductionHours 小时（缺席扣减）' },
    { key: '值班', rule: '值班', desc: '按实际值班时长计入工时（分钟→小时）' },
    { key: '其他工作', rule: '其他工作', desc: '按工作记录实际时长计入工时（已确认且未关联考勤）' },
    { key: '人工调整', rule: '人工调整', desc: '管理员手动补录或扣减的工时（分钟）' },
  ];

  return (
    <div>
      <Tabs
        defaultActiveKey="rules"
        items={[
          // ===== Tab1: 规则参数配置 =====
          {
            key: 'rules',
            label: '规则参数配置',
            children: (
              <Card
                title="工时计算规则参数"
                extra={
                  <Button
                    type="primary"
                    icon={<SaveOutlined />}
                    loading={settingsSaving}
                    onClick={handleSaveSettings}
                  >
                    保存设置
                  </Button>
                }
              >
                <Form
                  form={settingsForm}
                  layout="vertical"
                  style={{ maxWidth: 600 }}
                >
                  <Row gutter={16}>
                    <Col span={12}>
                      <Form.Item
                        name="hourlyRate"
                        label="时薪（元/小时）"
                        rules={[{ required: true, message: '请输入时薪' }]}
                      >
                        <InputNumber style={{ width: '100%' }} precision={2} min={0} />
                      </Form.Item>
                    </Col>
                    <Col span={12}>
                      <Form.Item
                        name="standardHours"
                        label="月度标准工时（小时）"
                        rules={[{ required: true, message: '请输入标准工时' }]}
                      >
                        <InputNumber style={{ width: '100%' }} precision={1} min={0} />
                      </Form.Item>
                    </Col>
                  </Row>
                  <Row gutter={16}>
                    <Col span={12}>
                      <Form.Item
                        name="standardSubsidy"
                        label="月度标准补助（元）"
                        rules={[{ required: true, message: '请输入标准补助' }]}
                      >
                        <InputNumber style={{ width: '100%' }} precision={2} min={0} />
                      </Form.Item>
                    </Col>
                    <Col span={12}>
                      <Form.Item
                        name="meetingOfflineHours"
                        label="例会线下计入工时（小时）"
                        rules={[{ required: true, message: '请输入例会线下工时' }]}
                      >
                        <InputNumber style={{ width: '100%' }} precision={1} min={0} />
                      </Form.Item>
                    </Col>
                  </Row>
                  <Form.Item
                    name="absenceDeductionHours"
                    label="缺席扣减工时（小时）"
                    rules={[{ required: true, message: '请输入缺席扣减工时' }]}
                  >
                    <InputNumber style={{ width: '100%' }} precision={1} min={0} />
                  </Form.Item>
                </Form>

                {/* 工时计算规则说明表 */}
                <Card size="small" type="inner" title="工时计算规则说明" style={{ marginTop: 16 }}>
                  <Table
                    columns={ruleColumns}
                    dataSource={ruleData}
                    rowKey="key"
                    pagination={false}
                    size="small"
                  />
                </Card>
              </Card>
            ),
          },
          // ===== Tab2: 数据备份与恢复 =====
          {
            key: 'backup',
            label: '数据备份与恢复',
            children: (
              <div>
                <Card title="数据库统计" style={{ marginBottom: 16 }}>
                  {statsLoading ? (
                    <div style={{ textAlign: 'center', padding: 24 }}><Spin /></div>
                  ) : dbStats ? (
                    <Row gutter={[16, 16]}>
                      <Col xs={12} sm={8} lg={6}>
                        <Statistic title="人员" value={dbStats.counts.personnel ?? 0} prefix={<DatabaseOutlined />} />
                      </Col>
                      <Col xs={12} sm={8} lg={6}>
                        <Statistic title="考勤活动" value={dbStats.counts.attendanceEvents ?? 0} />
                      </Col>
                      <Col xs={12} sm={8} lg={6}>
                        <Statistic title="考勤记录" value={dbStats.counts.attendanceRecords ?? 0} />
                      </Col>
                      <Col xs={12} sm={8} lg={6}>
                        <Statistic title="工作记录" value={dbStats.counts.workRecords ?? 0} />
                      </Col>
                      <Col xs={12} sm={8} lg={6}>
                        <Statistic title="工时调整" value={dbStats.counts.hourAdjustments ?? 0} />
                      </Col>
                      <Col xs={12} sm={8} lg={6}>
                        <Statistic title="月度结算" value={dbStats.counts.monthlySettlements ?? 0} />
                      </Col>
                      <Col xs={12} sm={8} lg={6}>
                        <Statistic title="资金流水" value={dbStats.counts.fundTransactions ?? 0} />
                      </Col>
                      <Col xs={12} sm={8} lg={6}>
                        <Statistic title="工时调剂" value={dbStats.counts.hourTransfers ?? 0} />
                      </Col>
                      <Col xs={12} sm={8} lg={6}>
                        <Statistic title="操作日志" value={dbStats.counts.operationLogs ?? 0} />
                      </Col>
                      <Col xs={24}>
                        <Text type="secondary">
                          最近备份时间：{dbStats.lastBackup ? fmtDateTime(dbStats.lastBackup) : '暂无备份记录'}
                        </Text>
                      </Col>
                    </Row>
                  ) : (
                    <Empty description="暂无统计数据" />
                  )}
                </Card>

                <Card title="备份与恢复操作">
                  <Space direction="vertical" style={{ width: '100%' }} size="middle">
                    <div>
                      <Button
                        type="primary"
                        icon={<DownloadOutlined />}
                        onClick={handleExportBackup}
                      >
                        导出完整 JSON 备份
                      </Button>
                      <Text type="secondary" style={{ marginLeft: 12 }}>
                        导出全部数据为 JSON 文件，可用于恢复或迁移
                      </Text>
                    </div>

                    <div>
                      <Upload {...uploadProps}>
                        <Button icon={<UploadOutlined />} loading={importLoading}>
                          导入 JSON 恢复
                        </Button>
                      </Upload>
                      <Text type="secondary" style={{ marginLeft: 12 }}>
                        选择备份文件恢复数据（将覆盖当前数据）
                      </Text>
                    </div>

                    <div>
                      <Upload {...migrateUploadProps}>
                        <Button icon={<FileTextOutlined />} loading={migrateLoading}>
                          从旧版格式迁移
                        </Button>
                      </Upload>
                      <Text type="secondary" style={{ marginLeft: 12 }}>
                        旧版导出文件（顶层含 personnel 字段、无 version 字段）迁移为当前 v1.0 格式（将覆盖当前数据）
                      </Text>
                    </div>

                    <div>
                      <Button
                        danger
                        icon={<DeleteOutlined />}
                        onClick={handleClearAll}
                      >
                        清空全部数据
                      </Button>
                      <Text type="secondary" style={{ marginLeft: 12 }}>
                        永久删除所有数据，不可恢复
                      </Text>
                    </div>
                  </Space>
                </Card>
              </div>
            ),
          },
          // ===== Tab3: 操作日志 =====
          {
            key: 'logs',
            label: '操作日志',
            children: (
              <Card
                title="操作日志"
                extra={<FileTextOutlined />}
              >
                <Table
                  columns={logColumns}
                  dataSource={logs}
                  rowKey={(record) => record.id || record.timestamp}
                  loading={logsLoading}
                  size="small"
                  scroll={{ x: 600 }}
                  pagination={{
                    current: logPagination.current,
                    pageSize: logPagination.pageSize,
                    total: logPagination.total,
                    showSizeChanger: true,
                    showTotal: (total) => `共 ${total} 条`,
                    onChange: (page, pageSize) => loadLogs(page, pageSize),
                  }}
                  locale={{ emptyText: <Empty description="暂无操作日志" /> }}
                />
              </Card>
            ),
          },
        ]}
      />
    </div>
  );
};

export default Settings;
