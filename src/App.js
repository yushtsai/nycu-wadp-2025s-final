// App.js
import './App.css';
import React, { useState, useEffect, startTransition } from 'react';

// 外部 UI 與 icon 套件
import { Grid } from '@radix-ui/themes';
import { Home as HomeIcon, TrainFront, Star, Bus as BusIcon, Activity, Map as MapIcon } from 'lucide-react';

// 自訂元件
import { BrandHeader } from './Header';
import HomePage from './Home';
import MRT from './MRT';
import BusPage from './BusPage';
import LoginPage from './LoginPage';
import RegisterPage from './RegisterPage';
import FavoritePage from './FavoritePage';
import Status from './Status';
import MrtMap from './MrtMap';

import { InstallBanner, DesktopSide } from './InstallGuide';
import { findStationRoute } from './utils';

// 分頁:Home(收藏 + 附近) / MRT / Bus / Favorite
const MODES = ['Home', 'MRT', 'Map', 'Bus', 'Favorite', 'Status'];
const initialMode = () => {
  const m = localStorage.getItem('mode');
  return MODES.includes(m) ? m : 'Home';
};

function App() {
  const [mode, setMode] = useState(initialMode);
  const [user, setUser] = useState(null);
  const [page, setPage] = useState('main'); // 'main' | 'login' | 'register'

  // Lifted state
  const [selectedRoute, setSelectedRoute] = useState(localStorage.getItem('selectedRoute') || 'Blue');
  const [selectedStation, setSelectedStation] = useState(localStorage.getItem('selectedStation') || '忠孝新生');

  // 切換頁面用 transition:較重的頁面在背景渲染時,點擊仍能立即回應
  const goMode = (m) => {
    setPage('main'); // 在登入/註冊頁時,點導覽列也能離開
    startTransition(() => setMode(m));
  };

  const handleStationChange = (newValue) => {
    localStorage.setItem('selectedStation', newValue);
    setSelectedStation(newValue);
  };

  const handleRouteChange = (newValue) => {
    localStorage.setItem('selectedRoute', newValue);
    setSelectedRoute(newValue);
  };

  useEffect(() => {
    const savedUser = localStorage.getItem('user');
    if (savedUser) setUser(savedUser);
  }, []);

  const handleLoginSuccess = (username) => {
    setUser(username);
    setPage('main');
    setMode('Home');
  };

  const handleRegisterSuccess = (userInfo) => {
    setUser(userInfo.name);
    setPage('main');
    setMode('Home');
  };

  // Home 點卡片 -> 跳到 MRT / Bus 頁
  const openMrt = (station) => {
    const route = findStationRoute(station);
    if (route) handleRouteChange(route);
    handleStationChange(station);
    setMode('MRT');
  };

  const openBus = (route, city, open) => {
    localStorage.setItem('busNumber', route);
    if (city) localStorage.setItem('busCity', city);
    if (open) localStorage.setItem('busOpen', JSON.stringify(open));
    else localStorage.removeItem('busOpen');
    setMode('Bus');
  };

  const handleLogout = () => {
    localStorage.removeItem('user');
    localStorage.removeItem('userId');
    setUser(null);
    setPage('main');
  };
  

  return (
    <div className="phone-stage">
    <div className="phone-shell">
    <div className="App">
      <InstallBanner />
      <div className="AppWrapper h-screen flex flex-col">

        {/* 頁首 */}
        <header>
          <div className="header-inner">
            <BrandHeader 
              user={user} 
              onLoginClick={() => setPage('login')} 
              onLogout={handleLogout} 
            />
          </div>
        </header>

        {/* 主內容區 */}
        <main className="flex-grow mt-16 mb-16">
          <Grid gap="4" className="grid-full">
            {page === 'login' && (
              <LoginPage
                onLogin={handleLoginSuccess}
                goToRegister={() => setPage('register')}
                onCancel={() => setPage('main')}
              />
            )}
            {page === 'register' && (
              <RegisterPage
                onRegister={handleRegisterSuccess}
                goToLogin={() => setPage('login')}
                onCancel={() => setPage('main')}
              />
            )}
            {page === 'main' && (
              <>
                {mode === 'Home' && (
                  <HomePage user={user} onOpenMrt={openMrt} onOpenBus={openBus} />
                )}
                {mode === 'MRT' && (
                  <MRT
                    user={user}
                    selectedRoute={selectedRoute}
                    selectedStation={selectedStation}
                    handleStationChange={handleStationChange}
                    handleRouteChange={handleRouteChange}
                  />
                )}
                {mode === 'Map' && (
                  <div className="App">
                    <Grid columns="1" className="grid-80-center"><MrtMap /></Grid>
                  </div>
                )}
                {mode === 'Bus' && <BusPage />}
                {mode === 'Favorite' && <FavoritePage user={user} onOpenMrt={openMrt} onOpenBus={openBus} />}
                {mode === 'Status' && <Status />}
              </>
            )}
          </Grid>
        </main>

        {/* 底部選單 */}
        <footer className="tab-bar">
          <button
            className={`tab-button ${mode === 'Home' ? 'active' : ''}`}
            onClick={() => goMode('Home')}
          >
            <HomeIcon size={20} />
            Home
          </button>
          <button
            className={`tab-button ${mode === 'MRT' ? 'active' : ''}`}
            onClick={() => goMode('MRT')}
          >
            <TrainFront size={20} />
            MRT
          </button>
          <button
            className={`tab-button ${mode === 'Map' ? 'active' : ''}`}
            onClick={() => goMode('Map')}
          >
            <MapIcon size={20} />
            Map
          </button>
          <button
            className={`tab-button ${mode === 'Bus' ? 'active' : ''}`}
            onClick={() => goMode('Bus')}
          >
            <BusIcon size={20} />
            Bus
          </button>
          <button
            className={`tab-button ${mode === 'Favorite' ? 'active' : ''}`}
            onClick={() => goMode('Favorite')}
          >
            <Star size={20} />
            Favorite
          </button>
          <button
            className={`tab-button ${mode === 'Status' ? 'active' : ''}`}
            onClick={() => goMode('Status')}
          >
            <Activity size={20} />
            Info
          </button>
        </footer>

      </div>
    </div>
    </div>
    <DesktopSide />
    </div>
  );
}

export default App;
