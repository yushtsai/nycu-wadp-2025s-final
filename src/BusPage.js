import usePersistentState from './usePersistentState';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Card, Text, Button, Grid, TextField, IconButton, Badge, Flex, Box } from '@radix-ui/themes';
import { MagnifyingGlassIcon, UpdateIcon } from '@radix-ui/react-icons';
import { Bus as BusIcon, ChevronDown } from 'lucide-react';
import './App.css';
import { fetchBusDetail } from './utils';
import {
  CITIES, cityName, timeText, etaInfo, useBusFavorites, FavoriteStar, FavoritesPanel,
  MapEmbed, VehicleBadges, NearbyPanel, InfoPanel,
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

// ---------- page ----------
export function BusPage() {
  const [initOpen] = useState(() => {
    try { return JSON.parse(localStorage.getItem('busOpen')); } catch { return null; }
  });
  useEffect(() => { localStorage.removeItem('busOpen'); }, []);
  const [input, setInput] = useState(localStorage.getItem('busNumber') || DEFAULT_BUS);
  const [busNumber, setBusNumber] = useState(input);
  const [city, setCity] = useState(localStorage.getItem('busCity') || 'NewTaipei');
  const [tab, setTab] = usePersistentState('busTab', 'stops'); // 'stops' | 'info'
  const [showNearby, setShowNearby] = useState(false);
  const { favs, isFav, toggle } = useBusFavorites();
  const pendingStop = useRef(initOpen?.stopUID ?? null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [direction, setDirection] = usePersistentState('busDirection', 0);
  // 從首頁/收藏點進來時以指定方向為準
  useEffect(() => { if (initOpen?.direction !== undefined) setDirection(initOpen.direction); }, []); // eslint-disable-line react-hooks/exhaustive-deps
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
    setData(null);
    setSelectedPlate(null);
    setExpandedStop(pendingStop.current);
    load();
  }, [load]);

  useEffect(() => {
    const t = setInterval(() => {
      setCountdown((c) => {
        if (c <= 1) { load(); return REFRESH_SEC; }
        return c - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [load]);

  const search = () => {
    const n = input.trim();
    if (!n) return;
    runSearch(n);
  };

  const runSearch = (n, c = city) => {
    pendingStop.current = null;
    localStorage.setItem('busNumber', n);
    localStorage.setItem('busCity', c);
    setInput(n);
    setCity(c);
    setBusNumber(n);
    setTab('stops');
  };

  const pickRoute = (n, c) => runSearch(n, c || city);

  const openFav = (f) => {
    setDirection(f.direction);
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
        {/* 搜尋 */}
        <Grid columns="1" gap="2" className="grid-80-center">
          <Flex gap="2">
            <select
              value={city}
              onChange={(e) => runSearch(busNumber, e.target.value)}
              style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid var(--gray-7)', background: 'var(--gray-3)', color: 'var(--gray-12)', fontSize: 14 }}
              aria-label="城市"
            >
              {CITIES.map(([k, v]) => <option key={k} value={k} style={{ background: 'var(--gray-3)', color: 'var(--gray-12)' }}>{v}</option>)}
            </select>
            <Button variant="soft" color="gray" onClick={() => setShowNearby(!showNearby)} style={{ flexGrow: 1 }}>
              {showNearby ? '收起附近站牌' : '附近站牌'}
            </Button>
          </Flex>
          <TextField.Root>
            <TextField.Slot><MagnifyingGlassIcon height="16" width="16" /></TextField.Slot>
            <TextField.Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && search()}
              placeholder="輸入公車路線,例如 579"
            />
            <TextField.Slot pr="3">
              <IconButton size="2" variant="ghost" onClick={search}><MagnifyingGlassIcon /></IconButton>
            </TextField.Slot>
          </TextField.Root>
          {showNearby && <NearbyPanel onPickRoute={pickRoute} />}
        </Grid>

        {favs.length > 0 && (
          <Grid columns="1" className="grid-80-center">
            <FavoritesPanel favs={favs} tick={updatedAt} onOpen={openFav} onRemove={toggle} />
          </Grid>
        )}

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
                  <Text size="5" weight="bold">{busNumber}</Text>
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
      </Grid>
    </div>
  );
}

export default BusPage;
