import React from 'react';
import { Layout as AntLayout, Menu, theme, Typography } from 'antd';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  DashboardOutlined, TeamOutlined, CheckCircleOutlined,
  FileTextOutlined, ClockCircleOutlined, DollarOutlined,
  SettingOutlined,
} from '@ant-design/icons';

const { Header, Sider, Content } = AntLayout;
const { Title } = Typography;

const menuItems = [
  { key: '/dashboard', icon: <DashboardOutlined />, label: '工作台' },
  { key: '/personnel', icon: <TeamOutlined />, label: '人员管理' },
  { key: '/attendance', icon: <CheckCircleOutlined />, label: '考勤签到' },
  { key: '/work-records', icon: <FileTextOutlined />, label: '工作内容记录' },
  { key: '/hours', icon: <ClockCircleOutlined />, label: '工时统计' },
  { key: '/settlement', icon: <DollarOutlined />, label: '多退少补管理' },
  { key: '/settings', icon: <SettingOutlined />, label: '系统设置' },
];

const MainLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { token } = theme.useToken();

  return (
    <AntLayout style={{ minHeight: '100vh' }}>
      <Sider
        breakpoint="lg"
        collapsedWidth={0}
        style={{ background: token.colorBgContainer }}
      >
        <div style={{
          height: 56, display: 'flex', alignItems: 'center', justifyContent: 'center',
          borderBottom: `1px solid ${token.colorBorderSecondary}`,
        }}>
          <Title level={4} style={{ margin: 0, color: token.colorPrimary, fontSize: 16 }}>
            卡务助管管理系统
          </Title>
        </div>
        <Menu
          mode="inline"
          selectedKeys={[location.pathname]}
          items={menuItems}
          onClick={({ key }) => navigate(key)}
          style={{ borderRight: 0 }}
        />
      </Sider>
      <AntLayout>
        <Header style={{
          background: token.colorBgContainer,
          padding: '0 24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottom: `1px solid ${token.colorBorderSecondary}`,
        }}>
          <Title level={4} style={{ margin: 0 }}>
            {menuItems.find((m) => m.key === location.pathname)?.label ?? '工作台'}
          </Title>
        </Header>
        <Content style={{ padding: 24, overflow: 'auto', background: token.colorBgLayout }}>
          {children}
        </Content>
      </AntLayout>
    </AntLayout>
  );
};

export default MainLayout;
