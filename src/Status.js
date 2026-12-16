import React, { useState, useEffect, useRef, useCallback } from 'react';
import axios from 'axios';
import { Card, Text, Button, Flex, Badge } from '@radix-ui/themes';
import { RefreshCw } from 'lucide-react';
import { tdxProbe, forceTdxToken } from './utils';

const API = process.env.REACT_APP_API_URL;
const USER_API = process.env.REACT_APP_USER_API_URL;
const TDX = 'https://tdx.transportdata.tw/api';

const trim = (u) => (u || '').replace(/\/+$/, '');

// 每個檢查:回傳 { ok, note }(丟出錯誤 = 失敗)
const CHECKS = [
  {
    id: 'metro', name: '捷運即時 API', desc: '你的後端 /api/metro',
    run: async () => {
      if (!API) throw new Error('未設定 REACT_APP_API_URL');
      const r = await axios.get(`${trim(API)}/api/metro/${encodeURIComponent('象山')}`, { timeout: 10000 });
      if (!Array.isArray(r.data)) throw new Error('回傳格式不是陣列');
      return { ok: true, note: `${r.data.length} 筆列車資料` };
    },
  },
  {
    id: 'user', name: '使用者 / 收藏 API', desc: '登入與收藏用的後端 /routes',
    run: async () => {
      if (!USER_API) throw new Error('未設定 REACT_APP_USER_API_URL');
      const r = await axios.get(`${trim(USER_API)}/routes`, { timeout: 10000 });
      if (!Array.isArray(r.data)) throw new Error('回傳格式不是陣列');
      return { ok: true, note: `${r.data.length} 條路線` };
    },
  },
  {
    id: 'tdxAuth', name: 'TDX 認證', desc: '取得存取憑證(token)',
    run: async () => {
      if (!process.env.REACT_APP_CLIENT_ID || !process.env.REACT_APP_CLIENT_SECRET) throw new Error('未設定 TDX 金鑰');
      const a = await forceTdxToken();
      if (!a) throw new Error('取不到 token');
      return { ok: true, note: '憑證有效' };
    },
  },
  {
    id: 'tdxBus', name: 'TDX 公車', desc: '附近站牌查詢',
    run: async () => {
      const d = await tdxProbe(`${TDX}/advanced/v2/Bus/Station/NearBy?%24spatialFilter=nearby(25.0478,121.5170,100)&%24top=1&%24format=JSON`);
      if (!Array.isArray(d)) throw new Error(d?.message || '回傳格式不是陣列');
      return { ok: true, note: `${d.length} 筆` };
    },
  },
  {
    id: 'tdxAirport', name: 'TDX 機場捷運時刻表', desc: '桃園捷運站別時刻表',
    run: async () => {
      const f = encodeURIComponent("StationName/Zh_tw eq '林口站'");
      const d = await tdxProbe(`${TDX}/basic/v2/Rail/Metro/StationTimeTable/TYMC?%24filter=${f}&%24top=1&%24format=JSON`);
      if (!Array.isArray(d)) throw new Error(d?.message || '回傳格式不是陣列');
      return { ok: true, note: `${d.length} 筆` };
    },
  },
];

const errText = (e) => {
  const st = e?.response?.status;
  if (st === 429) return 'HTTP 429:被限流(呼叫太頻繁)';
  if (st) return `HTTP ${st}${e.response?.data?.message ? `:${e.response.data.message}` : ''}`;
  if (e?.code === 'ECONNABORTED') return '逾時(10 秒內沒有回應)';
  if (e?.message === 'Network Error') return '連線失敗(網路或 CORS)';
  return e?.message || '失敗';
};

const ENV_VARS = [
  ['REACT_APP_API_URL', API], ['REACT_APP_USER_API_URL', USER_API],
  ['REACT_APP_CLIENT_ID', process.env.REACT_APP_CLIENT_ID], ['REACT_APP_CLIENT_SECRET', process.env.REACT_APP_CLIENT_SECRET],
];

export default function Status() {
  const [results, setResults] = useState({}); // id -> { state: 'run'|'ok'|'fail', ms, note }
  const [running, setRunning] = useState(false);
  const [checkedAt, setCheckedAt] = useState(null);
  const [geo, setGeo] = useState('未知');
  const [online, setOnline] = useState(navigator.onLine);
  const alive = useRef(true);

  const runAll = useCallback(async () => {
    setRunning(true);
    setResults({});
    for (const c of CHECKS) {
      if (!alive.current) return;
      setResults((p) => ({ ...p, [c.id]: { state: 'run' } }));
      const t0 = performance.now();
      try {
        const r = await c.run();
        setResults((p) => ({ ...p, [c.id]: { state: 'ok', ms: Math.round(performance.now() - t0), note: r.note } }));
      } catch (e) {
        setResults((p) => ({ ...p, [c.id]: { state: 'fail', ms: Math.round(performance.now() - t0), note: errText(e) } }));
      }
      await new Promise((r) => setTimeout(r, 500)); // 錯開請求,避免自己觸發 TDX 限流
    }
    if (alive.current) { setRunning(false); setCheckedAt(new Date()); }
  }, []);

  useEffect(() => {
    alive.current = true;
    runAll();
    navigator.permissions?.query({ name: 'geolocation' })
      .then((p) => {
        const label = { granted: '已允許', denied: '已拒絕', prompt: '尚未詢問' };
        setGeo(label[p.state] || p.state);
        p.onchange = () => setGeo(label[p.state] || p.state);
      })
      .catch(() => setGeo('無法判斷'));
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { alive.current = false; window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, [runAll]);

  const sha = process.env.REACT_APP_VERCEL_GIT_COMMIT_SHA;
  const okCount = Object.values(results).filter((r) => r.state === 'ok').length;
  const failCount = Object.values(results).filter((r) => r.state === 'fail').length;

  const stateBadge = (r) => {
    if (!r || r.state === 'run') return <Badge color="gray">檢查中…</Badge>;
    return r.state === 'ok' ? <Badge color="green">正常</Badge> : <Badge color="red">異常</Badge>;
  };

  return (
    <div className="App">
      <Flex direction="column" gap="3" className="grid-80-center" style={{ paddingBottom: '1rem' }}>
        <Flex justify="between" align="center">
          <Flex direction="column" style={{ textAlign: 'left' }}>
            <Text size="4" weight="bold">API 狀態</Text>
            <Text size="1" color="gray">
              {running ? '檢查中…' : checkedAt ? `${checkedAt.toLocaleTimeString('zh-TW', { hour12: false })} 檢查完成 · ${okCount} 正常 / ${failCount} 異常` : ''}
            </Text>
          </Flex>
          <Button size="1" variant="soft" onClick={runAll} disabled={running}>
            <RefreshCw size={14} /> 重新檢查
          </Button>
        </Flex>

        <Flex direction="column" gap="1">
          {CHECKS.map((c) => {
            const r = results[c.id];
            return (
              <Card key={c.id} size="1" style={{ padding: '6px 10px' }} title={c.desc}>
                <Flex justify="between" align="center" gap="2">
                  <Flex align="baseline" gap="2" style={{ minWidth: 0 }}>
                    <Text size="2" weight="bold" style={{ whiteSpace: 'nowrap' }}>{c.name}</Text>
                    {r?.ms !== undefined && <Text size="1" color="gray">{r.ms}ms</Text>}
                  </Flex>
                  {stateBadge(r)}
                </Flex>
                {r?.note && (
                  <Text size="1" color={r.state === 'fail' ? 'red' : 'gray'} as="div" style={{ textAlign: 'left' }}>
                    {r.note}
                  </Text>
                )}
              </Card>
            );
          })}
        </Flex>

        <Card size="1" style={{ padding: '8px 10px' }}>
          <Text size="2" weight="bold" as="div" mb="1" style={{ textAlign: 'left' }}>環境與裝置</Text>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '3px 12px' }}>
            {ENV_VARS.map(([k, v]) => (
              <Flex key={k} justify="between" align="center" gap="1" style={{ minWidth: 0 }}>
                <Text size="1" style={{ fontFamily: 'monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{k.replace('REACT_APP_', '')}</Text>
                <Badge size="1" color={v ? 'green' : 'red'}>{v ? '已設定' : '未設定'}</Badge>
              </Flex>
            ))}
            <Flex justify="between" align="center" gap="1">
              <Text size="1">網路</Text>
              <Badge size="1" color={online ? 'green' : 'red'}>{online ? '連線中' : '離線'}</Badge>
            </Flex>
            <Flex justify="between" align="center" gap="1">
              <Text size="1">定位權限</Text>
              <Badge size="1" color={geo === '已允許' ? 'green' : geo === '已拒絕' ? 'red' : 'gray'}>{geo}</Badge>
            </Flex>
            {sha && (
              <Flex justify="between" align="center" gap="1">
                <Text size="1">版本</Text>
                <Text size="1" style={{ fontFamily: 'monospace' }}>{sha.slice(0, 7)}</Text>
              </Flex>
            )}
          </div>
        </Card>
        <Text size="1" color="gray" align="left">
          TDX 有呼叫頻率限制,被限流時顯示 HTTP 429,稍後再按「重新檢查」即可。這裡只顯示變數是否已設定,不會顯示內容。
        </Text>
      </Flex>
    </div>
  );
}
