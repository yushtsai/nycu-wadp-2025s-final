import React, { useState, useEffect, useCallback } from 'react';
import { Card, Text, Button, Flex, Box, Badge, IconButton } from '@radix-ui/themes';
import { Star, MapPin, Navigation, Bell, Clock } from 'lucide-react';
import { fetchRouteETA, fetchNearbyStations, fetchBusExtra, fetchBusVehicle } from './utils';

// ---------- shared helpers ----------
export const CITIES = [
  ['Taipei', '臺北市'], ['NewTaipei', '新北市'], ['Taoyuan', '桃園市'], ['Taichung', '臺中市'],
  ['Tainan', '臺南市'], ['Kaohsiung', '高雄市'], ['Keelung', '基隆市'], ['Hsinchu', '新竹市'],
  ['HsinchuCounty', '新竹縣'], ['MiaoliCounty', '苗栗縣'], ['ChanghuaCounty', '彰化縣'],
  ['YunlinCounty', '雲林縣'], ['Chiayi', '嘉義市'], ['ChiayiCounty', '嘉義縣'],
  ['PingtungCounty', '屏東縣'], ['YilanCounty', '宜蘭縣'], ['HualienCounty', '花蓮縣'],
  ['TaitungCounty', '臺東縣'], ['InterCity', '公路客運'],
];
const CITY_CODES = {
  TPE: 'Taipei', NWT: 'NewTaipei', TAO: 'Taoyuan', TXG: 'Taichung', TNN: 'Tainan', KHH: 'Kaohsiung',
  KEE: 'Keelung', HSZ: 'Hsinchu', HSQ: 'HsinchuCounty', MIA: 'MiaoliCounty', CHA: 'ChanghuaCounty',
  YUN: 'YunlinCounty', CYI: 'Chiayi', CYQ: 'ChiayiCounty', PIF: 'PingtungCounty', ILA: 'YilanCounty',
  HUA: 'HualienCounty', TTT: 'TaitungCounty',
};
// 附近站牌資料推算所屬城市;推不出來回傳 undefined
export const cityFromStation = (s) => CITY_CODES[s?.LocationCityCode] || undefined;
export const cityName = (id) => (CITIES.find(([k]) => k === id) || [id, id])[1];

export const timeText = (iso) => {
  if (!iso) return '—';
  const d = iso instanceof Date ? iso : new Date(iso);
  return isNaN(d) ? '—' : d.toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false });
};

// 回傳 { text, color, soon }
export const etaInfo = (e) => {
  if (!e) return { text: '—', color: 'gray' };
  switch (e.StopStatus) {
    case 1: return { text: e.NextBusTime ? `${timeText(e.NextBusTime)} 發車` : '尚未發車', color: 'gray' };
    case 2: return { text: '不停靠', color: 'gray' };
    case 3: return { text: '末班駛離', color: 'gray' };
    case 4: return { text: '今日未營運', color: 'gray' };
    default: break;
  }
  if (e.EstimateTime === undefined || e.EstimateTime === null) return { text: '無資料', color: 'gray' };
  if (e.EstimateTime <= 60) return { text: '進站中', color: 'red', soon: true };
  const m = Math.round(e.EstimateTime / 60);
  return { text: `${m} 分`, color: m <= 5 ? 'orange' : 'green', soon: m <= 5 };
};

// ---------- favorites (localStorage) ----------
const FAV_KEY = 'busFavorites';
export const favId = (f) => `${f.city}|${f.route}|${f.direction}|${f.stopUID}`;

export function useBusFavorites() {
  const [favs, setFavs] = useState(() => {
    try { return JSON.parse(localStorage.getItem(FAV_KEY)) || []; } catch { return []; }
  });
  const save = (next) => { localStorage.setItem(FAV_KEY, JSON.stringify(next)); setFavs(next); };
  const isFav = (f) => favs.some((x) => favId(x) === favId(f));
  const toggle = (f) => save(isFav(f) ? favs.filter((x) => favId(x) !== favId(f)) : [...favs, f]);
  return { favs, isFav, toggle };
}

// 最愛路線(整條路線,不分站牌)
const ROUTE_FAV_KEY = 'busRouteFavs';
export function useBusRouteFavs() {
  const [list, setList] = useState(() => {
    try { return JSON.parse(localStorage.getItem(ROUTE_FAV_KEY)) || []; } catch { return []; }
  });
  const same = (a, b) => a.city === b.city && a.route === b.route;
  const isFav = (r) => list.some((x) => same(x, r));
  const toggle = (r) => {
    const next = isFav(r) ? list.filter((x) => !same(x, r)) : [{ city: r.city, route: r.route, from: r.from || '', to: r.to || '' }, ...list];
    localStorage.setItem(ROUTE_FAV_KEY, JSON.stringify(next));
    setList(next);
  };
  return { routeFavs: list, isRouteFav: isFav, toggleRouteFav: toggle };
}

export function FavoriteStar({ active, onClick }) {
  return (
    <IconButton
      size="1"
      variant="ghost"
      color={active ? 'amber' : 'gray'}
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      aria-label="收藏"
    >
      <Star size={16} fill={active ? 'currentColor' : 'none'} />
    </IconButton>
  );
}

export function FavoritesPanel({ favs, tick, onOpen, onRemove }) {
  const [etas, setEtas] = useState({});

  useEffect(() => {
    const keys = [...new Set(favs.map((f) => `${f.city}|${f.route}`))];
    keys.forEach((k) => {
      const [city, route] = k.split('|');
      fetchRouteETA(route, city).then((list) => setEtas((p) => ({ ...p, [k]: list })));
    });
  }, [favs, tick]);

  if (favs.length === 0) return null;
  return (
    <Flex direction="column" gap="2">
      <Text size="1" color="gray" align="left">我的公車站牌</Text>
      {favs.map((f) => {
        const e = (etas[`${f.city}|${f.route}`] || []).find(
          (x) => x.StopUID === f.stopUID && x.Direction === f.direction
        );
        const info = etaInfo(e);
        return (
          <Card key={favId(f)} style={{ cursor: 'pointer' }} onClick={() => onOpen(f)}>
            <Flex justify="between" align="center" gap="2">
              <Flex direction="column" style={{ minWidth: 0 }}>
                <Text size="2" weight="bold">{f.stopName}</Text>
                <Text size="1" color="gray">{f.route} 往 {f.dirLabel} · {cityName(f.city)}</Text>
              </Flex>
              <Flex align="center" gap="2">
                <Badge color={info.color} variant={info.soon ? 'solid' : 'soft'}>{info.text}</Badge>
                <FavoriteStar active onClick={() => onRemove(f)} />
              </Flex>
            </Flex>
          </Card>
        );
      })}
    </Flex>
  );
}

// ---------- map (OpenStreetMap embed, no extra dependency) ----------
export function MapEmbed({ lat, lon, height = 180 }) {
  if (lat === undefined || lon === undefined) return null;
  const d = 0.001;
  const src = `https://www.openstreetmap.org/export/embed.html?bbox=${lon - d},${lat - d},${lon + d},${lat + d}&layer=mapnik&marker=${lat},${lon}`;
  return (
    <iframe
      title="map"
      src={src}
      loading="lazy"
      style={{ width: '100%', height, border: 0, borderRadius: 8, marginTop: 8 }}
    />
  );
}

// ---------- vehicle info (低地板 / 電動 / Wi-Fi ...) ----------
export function VehicleBadges({ plate, city }) {
  const [v, setV] = useState(undefined);
  useEffect(() => {
    let alive = true;
    setV(undefined);
    fetchBusVehicle(plate, city).then((r) => alive && setV(r)).catch(() => alive && setV(null));
    return () => { alive = false; };
  }, [plate, city]);

  if (v === undefined) return <Text size="1" color="gray">車輛資訊載入中…</Text>;
  if (!v) return <Text size="1" color="gray">查無車輛設備資料</Text>;
  const tags = [];
  if (v.IsLowFloor || v.VehicleType === 1) tags.push(['低地板', 'blue']);
  if (v.IsLowEntry || v.VehicleType === 2) tags.push(['低入口', 'blue']);
  if (v.HasLiftOrRamp) tags.push(['輪椅斜坡', 'blue']);
  if (v.IsElectric) tags.push(['電動巴士', 'green']);
  if (v.IsHybrid) tags.push(['油電混合', 'green']);
  if (v.HasWifi) tags.push(['Wi-Fi', 'violet']);
  if (tags.length === 0) tags.push(['一般車輛', 'gray']);
  return (
    <Flex gap="1" wrap="wrap">
      {tags.map(([t, c]) => <Badge key={t} color={c} size="1">{t}</Badge>)}
    </Flex>
  );
}

// ---------- nearby stops ----------
export function NearbyPanel({ onPickRoute }) {
  const [state, setState] = useState({ loading: false, stations: null, error: '' });

  const locate = () => {
    if (!('geolocation' in navigator)) return setState({ loading: false, stations: null, error: '此瀏覽器不支援定位' });
    setState({ loading: true, stations: null, error: '' });
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const list = await fetchNearbyStations(pos.coords.latitude, pos.coords.longitude, 500);
        setState({
          loading: false,
          stations: list.slice(0, 8),
          error: list.length ? '' : '500 公尺內沒有找到站牌',
        });
      },
      () => setState({ loading: false, stations: null, error: '無法取得定位,請允許定位權限' }),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  return (
    <Flex direction="column" gap="2">
      <Button variant="soft" color="gray" onClick={locate} disabled={state.loading}>
        <Navigation size={14} /> {state.loading ? '定位中…' : '搜尋附近站牌'}
      </Button>
      {state.error && <Text size="1" color="red">{state.error}</Text>}
      {state.stations?.map((s, i) => {
        const routes = [...new Map((s.Stops || []).map((st) => [st.RouteName?.Zh_tw, st])).keys()].filter(Boolean);
        return (
          <Card key={`${s.StationID || i}`}>
            <Flex align="center" gap="1" mb="1">
              <MapPin size={14} />
              <Text size="2" weight="bold">{s.StationName?.Zh_tw}</Text>
            </Flex>
            <Flex gap="1" wrap="wrap">
              {routes.slice(0, 12).map((r) => (
                <Button key={r} size="1" variant="soft" onClick={() => onPickRoute(r, cityFromStation(s))}>{r}</Button>
              ))}
            </Flex>
          </Card>
        );
      })}
    </Flex>
  );
}

// ---------- schedule + announcements ----------
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function summarizeSchedule(schedule, direction) {
  const today = WEEKDAYS[new Date().getDay()];
  const lines = [];
  schedule.filter((s) => s.Direction === direction).forEach((s) => {
    (s.Timetables || [])
      .filter((t) => !t.ServiceDay || t.ServiceDay[today] === 1 || t.ServiceDay[today] === undefined)
      .forEach((t) => {
        const times = (t.StopTimes || []).slice(0, 1).map((st) => st.DepartureTime || st.ArrivalTime).filter(Boolean);
        if (times.length) lines.push({ sort: times[0], text: times[0].slice(0, 5) });
      });
    (s.Frequencys || [])
      .filter((f) => !f.ServiceDay || f.ServiceDay[today] === 1 || f.ServiceDay[today] === undefined)
      .forEach((f) => {
        lines.push({
          sort: f.StartTime,
          freq: `${f.StartTime?.slice(0, 5)}–${f.EndTime?.slice(0, 5)} 每 ${f.MinHeadwayMins}~${f.MaxHeadwayMins} 分一班`,
        });
      });
  });
  const trips = lines.filter((l) => l.text).sort((a, b) => (a.sort > b.sort ? 1 : -1));
  const freqs = lines.filter((l) => l.freq).sort((a, b) => (a.sort > b.sort ? 1 : -1));
  return { trips, freqs };
}

export function InfoPanel({ route, city, direction, dirLabel }) {
  const [extra, setExtra] = useState(null);

  const load = useCallback(() => {
    setExtra(null);
    fetchBusExtra(route, city).then(setExtra).catch(() => setExtra({ schedule: [], news: [] }));
  }, [route, city]);
  useEffect(() => { load(); }, [load]);

  if (!extra) return <Text size="1" color="gray">載入班表與公告…</Text>;
  const { trips, freqs } = summarizeSchedule(extra.schedule, direction);

  return (
    <Flex direction="column" gap="3">
      <Card>
        <Flex align="center" gap="1" mb="2"><Clock size={14} /><Text size="2" weight="bold">今日班次(往 {dirLabel})</Text></Flex>
        {trips.length > 0 && (
          <>
            <Flex justify="between"><Text size="1" color="gray">首班車</Text><Text size="1">{trips[0].text}</Text></Flex>
            <Flex justify="between"><Text size="1" color="gray">末班車</Text><Text size="1">{trips[trips.length - 1].text}</Text></Flex>
            <Flex justify="between"><Text size="1" color="gray">班次數</Text><Text size="1">{trips.length} 班</Text></Flex>
            <Text size="1" color="gray" as="div" mt="1">
              {trips.map((t) => t.text).join('  ')}
            </Text>
          </>
        )}
        {freqs.map((f, i) => <Text key={i} size="1" as="div">{f.freq}</Text>)}
        {trips.length === 0 && freqs.length === 0 && <Text size="1" color="gray">此路線沒有提供班表資料</Text>}
      </Card>

      <Card>
        <Flex align="center" gap="1" mb="2"><Bell size={14} /><Text size="2" weight="bold">路線公告</Text></Flex>
        {extra.news.length === 0 && <Text size="1" color="gray">目前沒有相關公告</Text>}
        {extra.news.map((n, i) => (
          <Box key={i} mb="2">
            <Text size="1" weight="medium" as="div">
              {n.NewsURL || n.Url ? <a href={n.NewsURL || n.Url} target="_blank" rel="noreferrer">{n.Title}</a> : n.Title}
            </Text>
            <Text size="1" color="gray">{(n.PublishTime || n.UpdateTime || '').slice(0, 10)}</Text>
          </Box>
        ))}
      </Card>
    </Flex>
  );
}
