import React, { useState, useEffect } from 'react';
import { QRCodeSVG } from 'qrcode.react';

const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;

const detect = () => {
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'ios';
};

const STEPS = {
  ios: [
    '用 Safari 開啟本網站(其他瀏覽器可能沒有此選項)',
    '點下方工具列的「分享」按鈕(方框加向上箭頭)',
    '往下滑,選「加入主畫面」',
    '按右上角「新增」,桌面就會出現圖示',
  ],
  android: [
    '用 Chrome 開啟本網站',
    '點右上角「⋮」選單',
    '選「安裝應用程式」或「加到主畫面」',
    '按「安裝」,桌面就會出現圖示',
  ],
};

export function InstallSteps() {
  const [tab, setTab] = useState(detect);
  const [deferred, setDeferred] = useState(null);
  useEffect(() => {
    const h = (e) => { e.preventDefault(); setDeferred(e); };
    window.addEventListener('beforeinstallprompt', h);
    return () => window.removeEventListener('beforeinstallprompt', h);
  }, []);
  return (
    <div className="install-steps">
      <div className="install-tabs">
        {[['ios', 'iPhone'], ['android', 'Android']].map(([k, l]) => (
          <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      <ol>{STEPS[tab].map((s) => <li key={s}>{s}</li>)}</ol>
      {deferred && (
        <button className="install-now" onClick={() => { deferred.prompt(); setDeferred(null); }}>
          直接安裝
        </button>
      )}
    </div>
  );
}

// 手機上:可關閉的提示列
export function InstallBanner() {
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(() => localStorage.getItem('installHidden') === '1');
  if (hidden || isStandalone()) return null;
  return (
    <div className="install-banner">
      <div className="install-banner-row">
        <span>📲 加入主畫面,像 App 一樣使用</span>
        <span>
          <button onClick={() => setOpen((o) => !o)}>{open ? '收起' : '步驟'}</button>
          <button onClick={() => { localStorage.setItem('installHidden', '1'); setHidden(true); }}>✕</button>
        </span>
      </div>
      {open && <InstallSteps />}
    </div>
  );
}

// 桌面版:手機外框旁的說明
export function DesktopSide() {
  return (
    <aside className="phone-side">
      <h3>加入手機主畫面</h3>
      <p>用手機掃描 QR code 開啟,再依步驟安裝:</p>
      <div style={{ background: '#fff', padding: 10, borderRadius: 10, display: 'inline-block', marginBottom: 12 }}>
        <QRCodeSVG value={window.location.origin} size={150} />
      </div>
      <InstallSteps />
    </aside>
  );
}
