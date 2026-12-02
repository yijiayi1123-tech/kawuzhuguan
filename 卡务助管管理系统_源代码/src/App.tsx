import React, { useEffect, useState } from 'react';
import { HashRouter, Routes, Route } from 'react-router-dom';
import { Spin } from 'antd';
import { initSettings } from './db';
import MainLayout from './layouts/MainLayout';
import Dashboard from './pages/Dashboard';
import Personnel from './pages/Personnel';
import Attendance from './pages/Attendance';
import WorkRecords from './pages/WorkRecords';
import Hours from './pages/Hours';
import Settlement from './pages/Settlement';
import Settings from './pages/Settings';

const App: React.FC = () => {
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    initSettings().finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
        <Spin size="large" tip="系统加载中..." />
      </div>
    );
  }

  return (
    <HashRouter>
      <MainLayout>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/personnel" element={<Personnel />} />
          <Route path="/attendance" element={<Attendance />} />
          <Route path="/work-records" element={<WorkRecords />} />
          <Route path="/hours" element={<Hours />} />
          <Route path="/settlement" element={<Settlement />} />
          <Route path="/settings" element={<Settings />} />
        </Routes>
      </MainLayout>
    </HashRouter>
  );
};

export default App;
