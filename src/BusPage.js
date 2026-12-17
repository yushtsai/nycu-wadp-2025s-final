import usePersistentState from './usePersistentState';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Card, Text, Button, Grid, TextField, IconButton, Badge, Flex, Box } from '@radix-ui/themes';
import { MagnifyingGlassIcon, UpdateIcon } from '@radix-ui/react-icons';
import { Bus as BusIcon, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import './App.css';
import { fetchBusDetail, fetchBusRouteList } from './utils';
import {
  CITIES, cityName, timeText, etaInfo, useBusFavorites, useBusRouteFavs, FavoriteStar, FavoritesPanel,
  MapEmbed, VehicleBadges, InfoPanel,
} from './BusExtras';

const DEFAULT_BUS = '579';
const REFRESH_SEC = 20;

// ---------- helpers ----------
const COMPASS = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];
const azimuthToText = (az) =>
  az === undefined || az === null ? '—' : COMPASS[Math.round((((az % 360) + 360) % 360) / 45) % 8];

// ---------- sub components ----------
function BusChip({ bus, active, onClick }) {
  return (
    <Button
      size="1"
      variant={active ? 'solid' : 'soft'}
      color={active ? 'indigo' : 'gray'}
      onClick={onClick}
      style={{ flexShrink: 0 }}
    >
      <BusIcon size={14} />
      {bus.PlateNumb}
    </Button>
  );
}

function BusDetail({ bus, nearStop, city }) {
  const rows = [
    ['車牌', bus.PlateNumb],
    ['時速', bus.Speed !== undefined ? `${Math.round(bus.Speed)} km/h` : '—'],
    ['行駛方向', bus.Azimuth !== undefined ? `${azimuthToText(bus.Azimuth)}（${Math.round(bus.Azimuth)}°）` : '—'],
    ['目前位置', nearStop ? `${nearStop.StopName?.Zh_tw}${nearStop.A2EventType === 0 ? '（進站）' : nearStop.A2EventType === 1 ? '（離站）' : ''}` : '—'],
    ['GPS 更新', timeText(bus.GPSTime || bus.SrcUpdateTime)],
  ];
  if (bus.BusPosition) {
    rows.push(['座標', `${bus.BusPosition.PositionLat?.toFixed(5)}, ${bus.BusPosition.PositionLon?.toFixed(5)}`]);
  }
  return (
    <Card style={{ background: 'var(--indigo-a3)' }}>
      {rows.map(([k, v]) => (
        <Flex key={k} justify="between" py="1">
          <Text size="1" color="gray">{k}</Text>
          <Text size="1" weight="medium">{v}</Text>
        </Flex>
      ))}
      <Box mt="1"><VehicleBadges plate={bus.PlateNumb} city={city} /></Box>
      {bus.BusPosition && (
        <MapEmbed lat={bus.BusPosition.PositionLat} lon={bus.BusPosition.PositionLon} />
      )}
      {bus.BusPosition && (
        <Box mt="2">
          <a
            href={`https://www.google.com/maps?q=${bus.BusPosition.PositionLat},${bus.BusPosition.PositionLon}`}
            target="_blank"
            rel="noreferrer"
            style={{ fontSize: 12 }}
          >
            在地圖上查看
          </a>
        </Box>
      )}
    </Card>
  );
}

function StopRow({ stop, eta, busesHere, liveByPlate, expanded, onToggle, highlightPlate, isFav, onFav }) {
  const info = etaInfo(eta);
  const hasBus = busesHere.length > 0;
  return (
    <Card
      onClick={onToggle}
      style={{
        cursor: 'pointer',
        background: info.soon ? 'var(--red-a2)' : undefined,
        outline: busesHere.some((b) => b.PlateNumb === highlightPlate) ? '2px solid var(--indigo-9)' : 'none',
      }}
    >
      <Flex align="center" gap="3">
        <Text size="1" color="gray" style={{ width: 22, textAlign: 'right' }}>{stop.StopSequence}</Text>
        <Flex direction="column" style={{ flexGrow: 1, minWidth: 0 }}>
          <Flex align="center" gap="2">
            <Text size="2" weight={hasBus ? 'bold' : 'regular'}>{stop.StopName?.Zh_tw}</Text>
            {hasBus && <BusIcon size={14} color="var(--indigo-9)" />}
          </Flex>
        </Flex>
        <Badge color={info.color} variant={info.soon ? 'solid' : 'soft'}>{info.text}</Badge>
        <FavoriteStar active={isFav} onClick={onFav} />
        <ChevronDown
          size={14}
          style={{ transition: 'transform .2s', transform: expanded ? 'rotate(180deg)' : 'none', opacity: 0.5 }}
        />
      </Flex>

      {expanded && (
        <Box mt="2" pl="5">
          <Flex justify="between"><Text size="1" color="gray">預估到站</Text><Text size="1">{info.text}</Text></Flex>
          <Flex justify="between">
            <Text size="1" color="gray">即將到站車輛</Text>
            <Text size="1">{eta?.PlateNumb && eta.PlateNumb !== '-1' ? eta.PlateNumb : '—'}</Text>
          </Flex>
          {eta?.PlateNumb && liveByPlate[eta.PlateNumb]?.Speed !== undefined && (
            <Flex justify="between">
              <Text size="1" color="gray">該車時速</Text>
              <Text size="1">{Math.round(liveByPlate[eta.PlateNumb].Speed)} km/h</Text>
            </Flex>
          )}
          {eta?.NextBusTime && (
            <Flex justify="between"><Text size="1" color="gray">下一班</Text><Text size="1">{timeText(eta.NextBusTime)}</Text></Flex>
          )}
          {busesHere.map((b) => (
            <Flex key={b.PlateNumb} justify="between">
              <Text size="1" color="gray">目前停在此站</Text>
              <Text size="1">{b.PlateNumb}</Text>
            </Flex>
          ))}
          {stop.StopPosition && (
            <MapEmbed lat={stop.StopPosition.PositionLat} lon={stop.StopPosition.PositionLon} height={150} />
          )}
        </Box>
      )}
    </Card>
  );
}

// 固定在分頁列上方的數字鍵盤(0-9 + 常見路線前綴字)
const PREFIXES = ['紅', '藍', '綠', '棕', '橘', '黃', '小', '市民', 'F'];
function Keypad({ onKey, onBack, onClear, mode, onMode, children }) {
  const key = (label, fn, extra = {}) => (
    <Button key={label} type="button" size="3" variant="soft" color="gray" onClick={fn}
      style={{ height: 40, fontSize: 18, fontWeight: 600, margin: 0, ...extra }}>{label}</Button>
  );
  return (
    <div
      style={{
        position: 'fixed', left: 0, right: 0, bottom: 'calc(4rem + var(--safe-bottom))', zIndex: 20,
        background: 'var(--color-background, #111)', borderTop: '1px solid var(--gray-a5)', padding: '8px 10px 6px',
      }}
    >
      {children && <div style={{ marginBottom: 6 }}>{children}</div>}
      <div style={{ display: 'flex', gap: 6, marginBottom: mode === 'num' ? 6 : 0 }}>
        {[['num', '數字鍵盤'], ['text', '一般鍵盤'], ['hidden', '隱藏']].map(([m, label]) => (
          <Button key={m} type="button" size="1" variant={mode === m ? 'solid' : 'soft'} color={mode === m ? 'indigo' : 'gray'}
            onClick={() => onMode(m)} style={{ flex: 1, margin: 0 }}>{label}</Button>
        ))}
      </div>
      {mode === 'num' && (<>
      <div style={{ display: 'flex', gap: 6, overflowX: 'auto', marginBottom: 6 }} className="chip-row">
        {PREFIXES.map((p) => (
          <Button key={p} type="button" size="1" variant="outline" color="gray" onClick={() => onKey(p)} style={{ flexShrink: 0, margin: 0 }}>{p}</Button>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((n) => key(n, () => onKey(n)))}
        {key('清除', onClear, { fontSize: 14 })}
        {key('0', () => onKey('0'))}
        {key('⌫', onBack)}
      </div>
      </>)}
    </div>
  );
}

// 各縣市大約中心點,用來依使用者位置排序
const CITY_CENTER = {
  Taipei: [25.04, 121.56], NewTaipei: [25.01, 121.46], Taoyuan: [24.99, 121.30], Taichung: [24.15, 120.67],
  Tainan: [23.0, 120.21], Kaohsiung: [22.63, 120.30], Keelung: [25.13, 121.74], Hsinchu: [24.80, 120.97],
  HsinchuCounty: [24.84, 121.01], MiaoliCounty: [24.56, 120.82], ChanghuaCounty: [24.08, 120.54],
  YunlinCounty: [23.71, 120.43], Chiayi: [23.48, 120.45], ChiayiCounty: [23.46, 120.30],
  PingtungCounty: [22.67, 120.49], YilanCounty: [24.75, 121.76], HualienCounty: [23.99, 121.60],
  TaitungCounty: [22.76, 121.14],
};
const dist2 = (loc, c) => (loc.lat - c[0]) ** 2 + ((loc.lon - c[1]) * 0.92) ** 2;

// ---------- page ----------
export function BusPage() {
  const [initOpen] = useState(() => {
    try { return JSON.parse(localStorage.getItem('busOpen')); } catch { return null; }
  });
  useEffect(() => { localStorage.removeItem('busOpen'); }, []);
  const [kbMode, setKbMode] = usePersistentState('busKb', 'num'); // num 數字鍵盤 | text 一般鍵盤 | hidden 隱藏
  const [page, setPage] = usePersistentState('busView', 'list'); // 'list' 搜尋/列表 | 'detail' 路線子頁面
  const [input, setInput] = useState(''); // 搜尋框
  const [busNumber, setBusNumber] = useState(localStorage.getItem('busNumber') || DEFAULT_BUS);
  const [recent, setRecent] = useState(() => { try { return JSON.parse(localStorage.getItem('busRecent')) || []; } catch { return []; } });
  const [routesByCity, setRoutesByCity] = useState({});
  const [loc, setLoc] = useState(() => { try { return JSON.parse(localStorage.getItem('busLoc')); } catch { return null; } });
  const [regions, setRegions] = usePersistentState('busRegions', null); // null = 依位置自動
  const [routesState, setRoutesState] = useState('idle');
  const [city, setCity] = useState(localStorage.getItem('busCity') || 'NewTaipei');
  const [tab, setTab] = usePersistentState('busTab', 'stops'); // 'stops' | 'info'
  const { favs, isFav, toggle } = useBusFavorites();
  const { routeFavs, isRouteFav, toggleRouteFav } = useBusRouteFavs();
  const pendingStop = useRef(initOpen?.stopUID ?? null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [direction, setDirection] = usePersistentState('busDirection', 0);
  // 從首頁/收藏點進來時以指定方向為準
  useEffect(() => { if (initOpen) setPage('detail'); if (initOpen?.direction !== undefined) setDirection(initOpen.direction); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [expandedStop, setExpandedStop] = useState(null);
  const [selectedPlate, setSelectedPlate] = useState(null);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [countdown, setCountdown] = useState(REFRESH_SEC);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await fetchBusDetail(busNumber, city);
      if (d.eta.length === 0 && d.stopOfRoute.length === 0) {
        setError(`找不到路線「${busNumber}」(查詢城市:${cityName(city)}),或 TDX 憑證有誤`);
        setData(null);
      } else {
        setError('');
        setData(d);
        setUpdatedAt(new Date());
      }
    } catch (e) {
      setError('資料載入失敗,請檢查網路或 TDX 憑證');
    } finally {
      setLoading(false);
      setCountdown(REFRESH_SEC);
    }
  }, [busNumber, city]);

  useEffect(() => {
    if (page !== 'detail') return;
    setData(null);
    setSelectedPlate(null);
    setExpandedStop(pendingStop.current);
    load();
  }, [load, page]);

  useEffect(() => {
    if (page !== 'detail') return undefined;
    const t = setInterval(() => {
      setCountdown((c) => {
        if (c <= 1) { load(); return REFRESH_SEC; }
        return c - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [load, page]);

  // 取得目前位置(只用來排序/預設地區)
  useEffect(() => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((p) => {
      const l = { lat: p.coords.latitude, lon: p.coords.longitude };
      localStorage.setItem('busLoc', JSON.stringify(l));
      setLoc(l);
    }, () => {}, { timeout: 8000, maximumAge: 600000 });
  }, []);

  // 公路客運放最前面,其餘地區依離使用者由近到遠排序
  const cityOrder = useMemo(() => {
    const ids = CITIES.map(([k]) => k).filter((k) => k !== 'InterCity');
    if (loc) ids.sort((a, b) => dist2(loc, CITY_CENTER[a]) - dist2(loc, CITY_CENTER[b]));
    return ['InterCity', ...ids];
  }, [loc]);
  const activeRegions = regions || ['InterCity', ...cityOrder.slice(1, 3)];
  const regionKey = activeRegions.join(',');
  const toggleRegion = (id) => {
    const cur = activeRegions;
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    setRegions(next);
  };
  const allSelected = activeRegions.length === cityOrder.length;
  const toggleAll = () => setRegions(allSelected ? [] : [...cityOrder]);

  // 列表頁:載入選取地區的路線清單供搜尋
  useEffect(() => {
    if (page !== 'list') return undefined;
    let off = false;
    setRoutesState('loading');
    Promise.allSettled(activeRegions.map((c) => fetchBusRouteList(c).then((l) => [c, l])))
      .then((rs) => {
        if (off) return;
        const ok = rs.filter((r) => r.status === 'fulfilled').map((r) => r.value);
        setRoutesByCity((p) => ({ ...p, ...Object.fromEntries(ok) }));
        setRoutesState(ok.length === 0 ? 'error' : ok.some(([, l]) => l.length) ? 'ok' : 'empty');
      });
    return () => { off = true; };
  }, [regionKey, page]); // eslint-disable-line react-hooks/exhaustive-deps

  const matches = useMemo(() => {
    const q = input.trim().toLowerCase();
    if (!q) return [];
    const rank = (n) => { const l = n.toLowerCase(); return l === q ? 0 : l.startsWith(q) ? 1 : 2; };
    const idx = (c) => cityOrder.indexOf(c);
    return activeRegions
      .flatMap((c) => (routesByCity[c] || []).map((r) => ({ ...r, city: c })))
      .filter((r) => r.name.toLowerCase().includes(q) || r.from.includes(q) || r.to.includes(q))
      .sort((a, b) => rank(a.name) - rank(b.name) || idx(a.city) - idx(b.city) || a.name.length - b.name.length || a.name.localeCompare(b.name, 'zh-Hant', { numeric: true }))
      .slice(0, 80);
  }, [routesByCity, input, regionKey, cityOrder]); // eslint-disable-line react-hooks/exhaustive-deps

  const search = () => {
    const n = input.trim();
    if (!n) return;
    runSearch(matches[0]?.name || n, matches[0]?.city);
  };

  const runSearch = (n, c = city) => {
    pendingStop.current = null;
    localStorage.setItem('busNumber', n);
    localStorage.setItem('busCity', c);
    setInput(n);
    setCity(c);
    setBusNumber(n);
    setTab('stops');
    setPage('detail');
    const r = [{ route: n, city: c }, ...recent.filter((x) => !(x.route === n && x.city === c))].slice(0, 8);
    setRecent(r);
    localStorage.setItem('busRecent', JSON.stringify(r));
  };


  const openFav = (f) => {
    setDirection(f.direction);
    setPage('detail');
    if (f.route === busNumber && f.city === city) {
      setExpandedStop(f.stopUID);
    } else {
      runSearch(f.route, f.city);
      pendingStop.current = f.stopUID; // runSearch 會清掉,所以放在後面
    }
  };

  // 起訖站(Direction 0 = 往終點, 1 = 返回起點)
  const dest = {
    0: data?.route?.DestinationStopNameZh || '終點',
    1: data?.route?.DepartureStopNameZh || '起點',
  };

  const view = useMemo(() => {
    if (!data) return null;
    const live = data.live.filter((b) => b.Direction === direction);
    const liveByPlate = Object.fromEntries(data.live.map((b) => [b.PlateNumb, b]));

    // 站序:優先 StopOfRoute,取該方向站數最多的子路線;沒有就用 ETA 補
    const candidates = data.stopOfRoute.filter((r) => r.Direction === direction);
    const main = candidates.sort((a, b) => b.Stops.length - a.Stops.length)[0];
    let stops = main
      ? [...main.Stops]
      : data.eta
          .filter((e) => e.Direction === direction)
          .map((e) => ({ StopUID: e.StopUID, StopName: e.StopName, StopSequence: e.StopSequence }));
    stops.sort((a, b) => a.StopSequence - b.StopSequence);

    const etaByStop = {};
    data.eta.filter((e) => e.Direction === direction).forEach((e) => {
      if (!etaByStop[e.StopUID]) etaByStop[e.StopUID] = e;
    });
    const nearByStop = {};
    const nearByPlate = {};
    data.near.filter((n) => n.Direction === direction).forEach((n) => {
      (nearByStop[n.StopUID] = nearByStop[n.StopUID] || []).push(n);
      nearByPlate[n.PlateNumb] = n;
    });
    return { stops, etaByStop, nearByStop, nearByPlate, live, liveByPlate };
  }, [data, direction]);

  const favOf = (s) => ({
    city, route: busNumber, direction, dirLabel: dest[direction],
    stopUID: s.StopUID, stopName: s.StopName?.Zh_tw,
    lat: s.StopPosition?.PositionLat, lon: s.StopPosition?.PositionLon,
  });

  const selectedBus = view?.live.find((b) => b.PlateNumb === selectedPlate);

  return (
    <div className="App h-screen flex justify-center items-center">
      <Grid gap="3" style={{ width: '100%' }}>
        {page === 'list' && (<>
        {/* 搜尋 */}
        <Grid columns="1" gap="2" className="grid-80-center">
          <div>
            <Text size="1" color="gray" as="div" mb="1" align="left">地區(可複選,{loc ? '依目前位置由近到遠' : '未取得定位'})</Text>
            <div className="chip-row" style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 2 }}>
              <Button type="button" size="1" variant={allSelected ? 'solid' : 'soft'} color={allSelected ? 'indigo' : 'gray'}
                onClick={toggleAll} style={{ flexShrink: 0, margin: 0 }}>{allSelected ? '取消全選' : '全選'}</Button>
              {cityOrder.map((id) => (
                <Button key={id} type="button" size="1" variant={activeRegions.includes(id) ? 'solid' : 'soft'} color={activeRegions.includes(id) ? 'indigo' : 'gray'}
                  onClick={() => toggleRegion(id)} style={{ flexShrink: 0, margin: 0 }}>{cityName(id)}</Button>
              ))}
            </div>
          </div>
        </Grid>

        {input.trim() ? (
          <Grid columns="1" gap="2" className="grid-80-center">
            {activeRegions.length === 0 && <Text size="1" color="gray">請至少選一個地區</Text>}
            {routesState === 'loading' && <Text size="1" color="gray">載入路線清單中…</Text>}
            {routesState === 'error' && <Text size="1" color="red">路線清單載入失敗,可直接按 Enter 以輸入的路線號碼查詢</Text>}
            {(routesState === 'ok' || routesState === 'empty') && matches.length === 0 && (
              <Text size="1" color="gray">找不到符合的路線,可按 Enter 直接查詢「{input.trim()}」</Text>
            )}
            {matches.map((r) => (
              <Card key={r.city + r.name} onClick={() => runSearch(r.name, r.city)} style={{ cursor: 'pointer' }}>
                <Flex align="center" gap="3">
                  <BusIcon size={16} color="var(--indigo-9)" />
                  <Flex direction="column" style={{ flexGrow: 1, minWidth: 0 }}>
                    <Text size="3" weight="bold">{r.name} <Text size="1" color="gray">{cityName(r.city)}</Text></Text>
                    {(r.from || r.to) && <Text size="1" color="gray" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.from} ⇄ {r.to}</Text>}
                  </Flex>
                  <FavoriteStar active={isRouteFav({ city: r.city, route: r.name })} onClick={() => toggleRouteFav({ city: r.city, route: r.name, from: r.from, to: r.to })} />
                  <ChevronRight size={16} style={{ opacity: 0.5 }} />
                </Flex>
              </Card>
            ))}
          </Grid>
        ) : (<>
          {routeFavs.length > 0 && (
            <Grid columns="1" gap="2" className="grid-80-center">
              <Text size="1" color="gray" align="left">我的最愛路線</Text>
              {routeFavs.map((r) => (
                <Card key={r.city + r.route} onClick={() => runSearch(r.route, r.city)} style={{ cursor: 'pointer' }}>
                  <Flex align="center" gap="3">
                    <BusIcon size={16} color="var(--indigo-9)" />
                    <Flex direction="column" style={{ flexGrow: 1, minWidth: 0 }}>
                      <Text size="3" weight="bold">{r.route} <Text size="1" color="gray">{cityName(r.city)}</Text></Text>
                      {(r.from || r.to) && <Text size="1" color="gray" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.from} ⇄ {r.to}</Text>}
                    </Flex>
                    <FavoriteStar active onClick={() => toggleRouteFav(r)} />
                    <ChevronRight size={16} style={{ opacity: 0.5 }} />
                  </Flex>
                </Card>
              ))}
            </Grid>
          )}

          {recent.length > 0 && (
            <Grid columns="1" gap="2" className="grid-80-center">
              <Flex align="center" justify="between">
                <Text size="1" color="gray">最近查詢</Text>
                <Button size="1" variant="ghost" color="gray" onClick={() => { setRecent([]); localStorage.removeItem('busRecent'); }}>清除</Button>
              </Flex>
              <Flex gap="2" wrap="wrap">
                {recent.map((x) => (
                  <Button key={x.city + x.route} size="2" variant="soft" color="gray" onClick={() => runSearch(x.route, x.city)}>
                    {x.route}<Text size="1" color="gray">{cityName(x.city)}</Text>
                  </Button>
                ))}
              </Flex>
            </Grid>
          )}
        {favs.length > 0 && (
          <Grid columns="1" className="grid-80-center">
            <FavoritesPanel favs={favs} tick={updatedAt} onOpen={openFav} onRemove={toggle} />
          </Grid>
        )}

        </>)}
        <div style={{ height: kbMode === 'num' ? 340 : 110 }} />
        <Keypad onKey={(k) => setInput((v) => v + k)} onBack={() => setInput((v) => v.slice(0, -1))} onClear={() => setInput('')} mode={kbMode} onMode={setKbMode}>
          <TextField.Root>
            <TextField.Slot><MagnifyingGlassIcon height="16" width="16" /></TextField.Slot>
            <TextField.Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && search()}
              inputMode={kbMode === 'text' ? 'text' : 'none'} // 數字鍵盤/隱藏時不跳出手機內建鍵盤
              placeholder="搜尋路線或站名,例如 579、紅30、板橋"
            />
          </TextField.Root>
        </Keypad>
        </>)}

        {page === 'detail' && (<>
        <Grid columns="1" className="grid-80-center">
          <Flex align="center">
            <Button size="2" variant="ghost" color="gray" onClick={() => { setPage('list'); setError(''); }} style={{ margin: 0 }}>
              <ChevronLeft size={16} />返回搜尋
            </Button>
          </Flex>
        </Grid>

        {error && (
          <Grid columns="1" className="grid-80-center">
            <Card style={{ background: 'var(--red-a3)' }}><Text size="2" color="red">{error}</Text></Card>
          </Grid>
        )}

        {!error && !data && loading && (
          <Grid columns="1" className="grid-80-center"><Text color="gray">載入中…</Text></Grid>
        )}

        {view && (
          <>
            {/* 路線資訊 */}
            <Grid columns="1" className="grid-80-center">
              <Card>
                <Flex justify="between" align="center">
                  <Flex align="center" gap="2">
                    <Text size="5" weight="bold">{busNumber}</Text>
                    <FavoriteStar active={isRouteFav({ city, route: busNumber })} onClick={() => toggleRouteFav({ city, route: busNumber, from: dest[1], to: dest[0] })} />
                  </Flex>
                  <Flex align="center" gap="2">
                    <Badge color="gray" size="1">
                      {loading ? '更新中…' : `${countdown}s 後更新`}
                    </Badge>
                    <IconButton size="1" variant="soft" onClick={load}><UpdateIcon /></IconButton>
                  </Flex>
                </Flex>
                <Text size="1" color="gray" as="div" mt="1">
                  {dest[1]} ⇄ {dest[0]}
                  {updatedAt && ` · 更新於 ${timeText(updatedAt)}`}
                </Text>
              </Card>
            </Grid>

            {/* 方向切換 */}
            <Grid columns="2" gap="2" className="grid-80-center">
              {[0, 1].map((d) => (
                <Button
                  key={d}
                  variant={direction === d ? 'solid' : 'soft'}
                  color={direction === d ? 'indigo' : 'gray'}
                  onClick={() => { setDirection(d); setExpandedStop(null); setSelectedPlate(null); }}
                >
                  往 {dest[d]}
                </Button>
              ))}
            </Grid>

            {/* 分頁 */}
            <Grid columns="2" gap="2" className="grid-80-center">
              <Button size="1" variant={tab === 'stops' ? 'surface' : 'ghost'} onClick={() => setTab('stops')}>站牌 / 車輛</Button>
              <Button size="1" variant={tab === 'info' ? 'surface' : 'ghost'} onClick={() => setTab('info')}>班表 / 公告</Button>
            </Grid>

            {tab === 'info' && (
              <Grid columns="1" className="grid-80-center">
                <InfoPanel route={busNumber} city={city} direction={direction} dirLabel={dest[direction]} />
              </Grid>
            )}

            {tab === 'stops' && (<>
            {/* 行駛中車輛 */}
            <Grid columns="1" gap="2" className="grid-80-center">
              <Text size="1" color="gray" align="left">
                行駛中車輛 {view.live.length} 輛(點選車牌看時速與位置)
              </Text>
              {view.live.length > 0 ? (
                <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
                  {view.live.map((b) => (
                    <BusChip
                      key={b.PlateNumb}
                      bus={b}
                      active={selectedPlate === b.PlateNumb}
                      onClick={() => setSelectedPlate(selectedPlate === b.PlateNumb ? null : b.PlateNumb)}
                    />
                  ))}
                </div>
              ) : (
                <Text size="1" color="gray" align="left">目前此方向沒有即時車輛資料</Text>
              )}
              {selectedBus && <BusDetail bus={selectedBus} nearStop={view.nearByPlate[selectedBus.PlateNumb]} city={city} />}
            </Grid>

            {/* 站牌列表 */}
            <Grid columns="1" gap="2" className="grid-80-center">
              {view.stops.length === 0 && <Text size="1" color="gray">此方向無站牌資料</Text>}
              {view.stops.map((s) => (
                <StopRow
                  key={`${s.StopUID}-${s.StopSequence}`}
                  stop={s}
                  eta={view.etaByStop[s.StopUID]}
                  busesHere={view.nearByStop[s.StopUID] || []}
                  liveByPlate={view.liveByPlate}
                  expanded={expandedStop === s.StopUID}
                  onToggle={() => setExpandedStop(expandedStop === s.StopUID ? null : s.StopUID)}
                  isFav={isFav(favOf(s))}
                  onFav={() => toggle(favOf(s))}
                  highlightPlate={selectedPlate}
                />
              ))}
            </Grid>
            </>)}
          </>
        )}
        </>)}
      </Grid>
    </div>
  );
}

export default BusPage;
