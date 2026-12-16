import React, { useState, useEffect, useMemo } from 'react';
import { Card, Text, Button, Flex, Badge, Grid } from '@radix-ui/themes';
import { Crosshair2Icon } from '@radix-ui/react-icons';
import { Train, Bus as BusIcon, MapPin, Star } from 'lucide-react';
import {
  fetchRealtimeData, fetchMetroStationPositions, fetchNearbyStations, fetchRouteETA, normName,
} from './utils';
import { useBusFavorites, etaInfo, cityName, favId, cityFromStation } from './BusExtras';
import { haversine, fmtDistance, linesOfStation, LINES } from './mrtRouting';

const API_BASE_URL = process.env.REACT_APP_USER_API_URL;
const NEAR_METERS = 1000;
const REFRESH_MS = 15000;

const parseLoc = (s) => {
  const [lat, lon] = String(s || '').split(',').map(Number);
  return Number.isFinite(lat) && Number.isFinite(lon) ? [lat, lon] : null;
};

const Chip = ({ code }) => (
  <span style={{
    background: LINES[code]?.hex, color: code === 'Y' ? '#000' : '#fff', borderRadius: 999,
    padding: '0 6px', fontSize: 10, fontWeight: 600, lineHeight: '16px',
  }}>{code}</span>
);

const countdownText = (t) => {
  if (t === '列車進站') return t;
  const [m, s] = String(t).split(':').map(Number);
  if (isNaN(m) || isNaN(s)) return t;
  return m === 0 ? `${s}秒` : `${m}分${String(s).padStart(2, '0')}秒`;
};

function MrtCard({ name, dist, fav, live, onClick }) {
  return (
    <Card style={{ cursor: 'pointer' }} onClick={onClick}>
      <Flex justify="between" align="center" mb="1">
        <Flex align="center" gap="2">
          <Train size={16} />
          <Text size="3" weight="bold">{name}</Text>
          <Flex gap="1">{linesOfStation(name).map((c) => <Chip key={c} code={c} />)}</Flex>
        </Flex>
        <Flex align="center" gap="2">
          {fav && <Star size={14} fill="currentColor" color="var(--amber-9)" />}
          {dist !== undefined && <Badge color={dist <= NEAR_METERS ? 'green' : 'gray'} size="1">{fmtDistance(dist)}</Badge>}
        </Flex>
      </Flex>
      {live === undefined && <Text size="1" color="gray">載入中…</Text>}
      {live && live.length === 0 && <Text size="1" color="gray">目前無列車資料</Text>}
      {live?.slice(0, 4).map((it, i) => (
        <Flex key={i} justify="between" style={{ padding: '2px 4px' }}>
          <Text size="2">往 {it.DestinationName.replace(/(站)?$/, '')}</Text>
          <Text size="2" color={it.CountDown === '列車進站' ? 'red' : 'gray'} style={{ fontFamily: 'monospace' }}>
            {countdownText(it.CountDown)}
          </Text>
        </Flex>
      ))}
    </Card>
  );
}

function BusFavCard({ fav, dist, eta, onClick }) {
  const info = etaInfo(eta);
  return (
    <Card style={{ cursor: 'pointer' }} onClick={onClick}>
      <Flex justify="between" align="center" gap="2">
        <Flex direction="column" style={{ minWidth: 0, textAlign: 'left' }}>
          <Flex align="center" gap="2">
            <BusIcon size={16} />
            <Text size="3" weight="bold">{fav.stopName}</Text>
          </Flex>
          <Text size="1" color="gray">{fav.route} 往 {fav.dirLabel} · {cityName(fav.city)}</Text>
        </Flex>
        <Flex align="center" gap="2">
          {dist !== undefined && <Badge color={dist <= NEAR_METERS ? 'green' : 'gray'} size="1">{fmtDistance(dist)}</Badge>}
          <Badge color={info.color} variant={info.soon ? 'solid' : 'soft'}>{info.text}</Badge>
        </Flex>
      </Flex>
    </Card>
  );
}

export default function Home({ user, onOpenMrt, onOpenBus }) {
  const [loc, setLoc] = useState(() => parseLoc(localStorage.getItem('location')));
  const [locMsg, setLocMsg] = useState('');
  const [positions, setPositions] = useState({});
  const [metroFavs, setMetroFavs] = useState([]);
  const [metroLive, setMetroLive] = useState({});
  const [busEta, setBusEta] = useState({});
  const [nearbyBus, setNearbyBus] = useState([]);
  const [tick, setTick] = useState(0);
  const { favs: busFavs } = useBusFavorites();

  const locate = () => {
    if (!('geolocation' in navigator)) return setLocMsg('此瀏覽器不支援定位');
    setLocMsg('定位中…');
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const l = [p.coords.latitude, p.coords.longitude];
        localStorage.setItem('location', l.join(','));
        setLoc(l);
        setLocMsg('');
      },
      () => setLocMsg('無法取得定位,距離排序以上次位置為準'),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  useEffect(() => { locate(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { fetchMetroStationPositions().then(setPositions).catch(() => {}); }, []);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), REFRESH_MS);
    return () => clearInterval(t);
  }, []);

  // 捷運收藏(後端,需登入)
  useEffect(() => {
    const userId = localStorage.getItem('userId');
    if (!user || !userId || !API_BASE_URL) { setMetroFavs([]); return; }
    fetch(`${API_BASE_URL}/users/${userId}/favorites`)
      .then((r) => r.json())
      .then((d) => setMetroFavs(Array.isArray(d) ? d.map((x) => x.name) : []))
      .catch(() => setMetroFavs([]));
  }, [user]);

  const distTo = (pos) => (loc && pos ? haversine(loc, pos) : undefined);

  // 最近的 3 個捷運站
  const nearestMrt = useMemo(() => {
    if (!loc) return [];
    return Object.entries(positions)
      .map(([name, pos]) => ({ name, dist: haversine(loc, pos) }))
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 3);
  }, [loc, positions]);

  // 附近公車站牌
  const locKey = loc ? loc.map((x) => x.toFixed(3)).join(',') : '';
  useEffect(() => {
    if (!loc) return;
    fetchNearbyStations(loc[0], loc[1], 400).then((l) => setNearbyBus(l.slice(0, 4))).catch(() => {});
  }, [locKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // 即時資料:收藏 + 附近的捷運站
  const mrtNames = useMemo(
    () => [...new Set([...metroFavs, ...nearestMrt.map((n) => n.name)])],
    [metroFavs, nearestMrt]
  );
  useEffect(() => {
    mrtNames.forEach((n) => fetchRealtimeData(n, (d) => setMetroLive((p) => ({ ...p, [n]: d }))));
  }, [mrtNames, tick]);

  useEffect(() => {
    [...new Set(busFavs.map((f) => `${f.city}|${f.route}`))].forEach((k) => {
      const [city, route] = k.split('|');
      fetchRouteETA(route, city).then((l) => setBusEta((p) => ({ ...p, [k]: l }))).catch(() => {});
    });
  }, [busFavs, tick]);

  // 收藏:依距離排序(最近的在最前面,沒有座標的排最後)
  const favItems = useMemo(() => {
    const items = [
      ...metroFavs.map((name) => ({ kind: 'mrt', key: `m-${name}`, name, dist: distTo(positions[normName(name)]) })),
      ...busFavs.map((f) => ({
        kind: 'bus', key: `b-${favId(f)}`, fav: f,
        dist: distTo(f.lat !== undefined ? [f.lat, f.lon] : null),
      })),
    ];
    return items.sort((a, b) => (a.dist ?? Infinity) - (b.dist ?? Infinity));
  }, [metroFavs, busFavs, positions, loc]); // eslint-disable-line react-hooks/exhaustive-deps

  const nearFavs = favItems.filter((i) => i.dist !== undefined && i.dist <= NEAR_METERS);
  const otherFavs = favItems.filter((i) => !(i.dist !== undefined && i.dist <= NEAR_METERS));

  const renderFav = (it) =>
    it.kind === 'mrt' ? (
      <MrtCard key={it.key} name={it.name} dist={it.dist} fav live={metroLive[it.name]} onClick={() => onOpenMrt(it.name)} />
    ) : (
      <BusFavCard
        key={it.key}
        fav={it.fav}
        dist={it.dist}
        eta={(busEta[`${it.fav.city}|${it.fav.route}`] || []).find(
          (e) => e.StopUID === it.fav.stopUID && e.Direction === it.fav.direction
        )}
        onClick={() => onOpenBus(it.fav.route, it.fav.city, { direction: it.fav.direction, stopUID: it.fav.stopUID })}
      />
    );

  const Section = ({ title, icon, children }) => (
    <Flex direction="column" gap="2">
      <Flex align="center" gap="1">{icon}<Text size="2" weight="bold" color="gray">{title}</Text></Flex>
      {children}
    </Flex>
  );

  return (
    <div className="App">
      <Grid gap="4" className="grid-80-center" style={{ paddingBottom: '1rem' }}>
        <Flex justify="between" align="center">
          <Text size="1" color="gray">
            {loc ? '已依目前位置排序' : '尚未取得位置'}{locMsg && ` · ${locMsg}`}
          </Text>
          <Button size="1" variant="soft" color="gray" onClick={locate}><Crosshair2Icon /> 重新定位</Button>
        </Flex>

        <Section title={loc ? '附近的收藏' : '我的收藏'} icon={<Star size={14} />}>
          {favItems.length === 0 && (
            <Card>
              <Text size="2" color="gray">
                還沒有收藏。{user ? '' : '登入後可收藏捷運站;'}在 Bus 頁點站牌的星號可收藏公車站牌。
              </Text>
            </Card>
          )}
          {loc && favItems.length > 0 && nearFavs.length === 0 && (
            <Text size="1" color="gray" align="left">1 公里內沒有收藏的站牌</Text>
          )}
          {nearFavs.map(renderFav)}
          {otherFavs.length > 0 && nearFavs.length > 0 && (
            <Text size="1" color="gray" align="left" mt="1">其他收藏</Text>
          )}
          {otherFavs.map(renderFav)}
        </Section>

        {loc && (
          <Section title="附近捷運站" icon={<Train size={14} />}>
            {nearestMrt.length === 0 && <Text size="1" color="gray" align="left">載入車站位置…</Text>}
            {nearestMrt.map((n) => (
              <MrtCard
                key={n.name}
                name={n.name}
                dist={n.dist}
                fav={metroFavs.includes(n.name)}
                live={metroLive[n.name]}
                onClick={() => onOpenMrt(n.name)}
              />
            ))}
          </Section>
        )}

        {loc && nearbyBus.length > 0 && (
          <Section title="附近公車站牌" icon={<MapPin size={14} />}>
            {nearbyBus.map((s, i) => {
              const routes = [...new Set((s.Stops || []).map((st) => st.RouteName?.Zh_tw))].filter(Boolean);
              const pos = s.StationPosition;
              const d = pos ? haversine(loc, [pos.PositionLat, pos.PositionLon]) : undefined;
              return (
                <Card key={s.StationID || i}>
                  <Flex justify="between" align="center" mb="1">
                    <Text size="2" weight="bold">{s.StationName?.Zh_tw}</Text>
                    {d !== undefined && <Badge size="1" color="gray">{fmtDistance(d)}</Badge>}
                  </Flex>
                  <Flex gap="1" wrap="wrap">
                    {routes.slice(0, 12).map((r) => (
                      <Button key={r} size="1" variant="soft" onClick={() => onOpenBus(r, cityFromStation(s))}>{r}</Button>
                    ))}
                  </Flex>
                </Card>
              );
            })}
          </Section>
        )}
      </Grid>
    </div>
  );
}
