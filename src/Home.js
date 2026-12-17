import React, { useState, useEffect, useMemo } from 'react';
import { Card, Text, Button, Flex, Badge, Grid, IconButton } from '@radix-ui/themes';
import { Crosshair2Icon } from '@radix-ui/react-icons';
import { Bus as BusIcon, MapPin, Star } from 'lucide-react';
import {
  fetchRealtimeData, isAirportOnly, fetchMetroStationPositions, fetchNearbyStations, fetchRouteETA, fetchStationETA, normName,
} from './utils';
import { useBusFavorites, etaInfo, cityName, favId, cityFromStation } from './BusExtras';
import { useMetroFavorites } from './metroFavorites';
import usePersistentState from './usePersistentState';
import { LineChip, LineRows, SharedAirportSection, hasSharedAirport, FullDaySchedule, AirportBlock } from './MRT';
import { haversine, fmtDistance, linesOfStation } from './mrtRouting';

const NEAR_METERS = 1000;
const REFRESH_MS = 15000;

const parseLoc = (s) => {
  const [lat, lon] = String(s || '').split(',').map(Number);
  return Number.isFinite(lat) && Number.isFinite(lon) ? [lat, lon] : null;
};

function MrtCard({ name, dist, fav, live, onClick }) {
  return (
    <Card style={{ cursor: 'pointer' }} onClick={onClick}>
      <Flex justify="between" align="center" mb="2" gap="2">
        <Flex align="center" gap="2" style={{ minWidth: 0 }}>
          <Text size="4" weight="bold">{name}</Text>
          <Flex gap="1">{linesOfStation(name).map((c) => <LineChip key={c} code={c} />)}</Flex>
        </Flex>
        <Flex align="center" gap="2">
          {dist !== undefined && <Badge color={dist <= NEAR_METERS ? 'green' : 'gray'} size="1">{fmtDistance(dist)}</Badge>}
          {fav && <Star size={16} fill="currentColor" color="var(--amber-9)" />}
        </Flex>
      </Flex>
      {live === undefined && <Text color="gray">載入中…</Text>}
      {live && live.length === 0 && <Text color="gray">{isAirportOnly(name) ? '30 分鐘內沒有班次' : '目前無列車資料'}</Text>}
      {live && live.length === 0 && isAirportOnly(name) && <AirportBlock chips={null} extra={<FullDaySchedule name={name} />} />}
      {live && live.length > 0 && (
        <LineRows name={name} items={live} extra={isAirportOnly(name) ? <FullDaySchedule name={name} /> : null} />
      )}
      {hasSharedAirport(name) && <SharedAirportSection name={name} fullDay />}
    </Card>
  );
}

// 站名相同(同縣市)的公車收藏合併成一張卡片,每條路線/方向一列
function BusFavCard({ stopName, favs, dist, etaOf, onOpen }) {
  return (
    <Card>
      <Flex justify="between" align="center" gap="2" mb="1">
        <Flex align="center" gap="2" style={{ minWidth: 0 }}>
          <BusIcon size={16} />
          <Text size="3" weight="bold">{stopName}</Text>
          <Badge size="1" color={favs[0].city === 'InterCity' ? 'orange' : 'gray'} variant="soft">{cityName(favs[0].city)}</Badge>
        </Flex>
        {dist !== undefined && <Badge color={dist <= NEAR_METERS ? 'green' : 'gray'} size="1">{fmtDistance(dist)}</Badge>}
      </Flex>
      {favs.map((f) => {
        const info = etaInfo(etaOf(f));
        return (
          <Flex key={favId(f)} justify="between" align="center" gap="2" style={{ padding: '4px 0', cursor: 'pointer' }} onClick={() => onOpen(f)}>
            <Text size="2" style={{ minWidth: 0, textAlign: 'left' }}>
              <Text weight="bold">{f.route}</Text> <Text size="1" color="gray">往 {f.dirLabel}{favs.some((x) => x.city !== f.city) ? ' · ' + cityName(f.city) : ''}</Text>
            </Text>
            <Badge color={info.color} variant={info.soon ? 'solid' : 'soft'}>{info.text}</Badge>
          </Flex>
        );
      })}
    </Card>
  );
}

// 放在元件外:若定義在 Home 裡面,每次更新都會被當成新元件,整個區塊會被卸載重建
function Section({ title, icon, hint, action, children }) {
  return (
    <Flex direction="column" gap="2">
      <Flex align="center" justify="between" gap="1">
        <Flex align="center" gap="1" style={{ minWidth: 0 }}>
          {icon}<Text size="2" weight="bold" color="gray">{title}</Text>
          {hint && <Text size="1" color="gray" style={{ opacity: 0.7, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>· {hint}</Text>}
        </Flex>
        {action}
      </Flex>
      {children}
    </Flex>
  );
}

export default function Home({ user, onOpenMrt, onOpenBus }) {
  const [loc, setLoc] = useState(() => parseLoc(localStorage.getItem('location')));
  const [locMsg, setLocMsg] = useState('');
  const [positions, setPositions] = useState({});
  const [metroLive, setMetroLive] = useState({});
  const [busEta, setBusEta] = useState({});
  const [nearbyBus, setNearbyBus] = useState([]);
  const [nearbyEta, setNearbyEta] = useState({});
  const [showBus, setShowBus] = usePersistentState('homeShowBus', false); // 按「顯示」才去抓附近站牌
  const [busLoaded, setBusLoaded] = useState(false);
  const [tick, setTick] = useState(0);
  const { favs: busFavs } = useBusFavorites();
  const { names: metroFavs } = useMetroFavorites(user);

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

  const distTo = (pos) => (loc && pos ? haversine(loc, pos) : undefined);

  // 附近公車站牌
  const locKey = loc ? loc.map((x) => x.toFixed(3)).join(',') : '';
  useEffect(() => {
    if (!loc || !showBus) return;
    setBusLoaded(false);
    fetchNearbyStations(loc[0], loc[1], 500).then((l) => {
      const seen = new Set();
      const list = l
        .map((st) => ({ ...st, dist: st.StationPosition ? haversine(loc, [st.StationPosition.PositionLat, st.StationPosition.PositionLon]) : Infinity }))
        .filter((st) => !seen.has(st.StationID + st.LocationCityCode) && seen.add(st.StationID + st.LocationCityCode))
        .sort((a, b) => a.dist - b.dist)
        .slice(0, 2);
      setNearbyBus(list);
    }).catch(() => {}).finally(() => setBusLoaded(true));
  }, [locKey, showBus]); // eslint-disable-line react-hooks/exhaustive-deps

  // 即時資料:收藏 + 附近的捷運站
  const mrtNames = useMemo(
    () => [...new Set(metroFavs)],
    [metroFavs]
  );
  useEffect(() => {
    mrtNames.forEach((n) => fetchRealtimeData(n, (d) => setMetroLive((p) => ({ ...p, [n]: d }))));
  }, [mrtNames, tick]);

  // 附近站牌的即時到站(依站牌查詢,每次更新)
  useEffect(() => {
    if (!showBus) return;
    nearbyBus.forEach((st) => {
      const key = st.StationID;
      fetchStationETA(st.StationID, cityFromStation(st) || 'Taipei')
        .then((l) => setNearbyEta((p) => ({ ...p, [key]: l })))
        .catch(() => {});
    });
  }, [nearbyBus, tick, showBus]);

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
      ...Object.values(busFavs.reduce((g, f) => {
        const k = `${f.city}|${f.stopName}`;
        (g[k] = g[k] || { kind: 'bus', key: `b-${k}`, stopName: f.stopName, favs: [] }).favs.push(f);
        return g;
      }, {})).map((grp) => {
        const ds = grp.favs.map((f) => distTo(f.lat !== undefined ? [f.lat, f.lon] : null)).filter((d) => d !== undefined);
        return { ...grp, dist: ds.length ? Math.min(...ds) : undefined };
      }),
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
        stopName={it.stopName}
        favs={it.favs}
        dist={it.dist}
        etaOf={(f) => (busEta[`${f.city}|${f.route}`] || []).find((e) => e.StopUID === f.stopUID && e.Direction === f.direction)}
        onOpen={(f) => onOpenBus(f.route, f.city, { direction: f.direction, stopUID: f.stopUID })}
      />
    );

  return (
    <div className="App">
      <Grid gap="3" className="grid-80-center" style={{ paddingBottom: '1rem' }}>
        <Section
          title={nearFavs.length > 0 ? '附近的收藏' : '收藏'}
          icon={<Star size={14} />}
          hint={locMsg || (loc ? '依位置排序' : '尚未取得位置')}
          action={<IconButton size="1" variant="ghost" color="gray" onClick={locate} aria-label="重新定位" title="重新定位"><Crosshair2Icon /></IconButton>}
        >
          {favItems.length === 0 && (
            <Card>
              <Text size="2" color="gray">
                還沒有收藏。在 MRT 頁點卡片的星號可收藏捷運站,在 Bus 頁點站牌的星號可收藏公車站牌。
              </Text>
            </Card>
          )}
          {nearFavs.map(renderFav)}
          {otherFavs.length > 0 && nearFavs.length > 0 && (
            <Text size="1" color="gray" align="left" mt="1">其他收藏</Text>
          )}
          {otherFavs.map(renderFav)}
        </Section>

        {loc && (
          <Section
            title="附近公車站牌"
            icon={<MapPin size={14} />}
            action={<Button size="1" variant="ghost" color="gray" onClick={() => setShowBus(!showBus)}>{showBus ? '隱藏' : '顯示'}</Button>}
          >
            {showBus && !busLoaded && <Text size="1" color="gray" align="left">載入附近站牌…</Text>}
            {showBus && busLoaded && nearbyBus.length === 0 && <Text size="1" color="gray" align="left">附近 500 公尺內沒有站牌(或暫時查詢失敗)</Text>}
            {showBus && nearbyBus.map((s, i) => {
              const city = cityFromStation(s) || 'Taipei';
              const eta = nearbyEta[s.StationID];
              // 每條路線只取最早的一班
              const byRoute = {};
              (eta || []).forEach((e) => {
                const r = e.RouteName?.Zh_tw;
                if (!r) return;
                const t = e.StopStatus === 0 && e.EstimateTime != null ? e.EstimateTime : Infinity;
                if (!byRoute[r] || t < byRoute[r].t) byRoute[r] = { t, e };
              });
              const rows = Object.entries(byRoute).sort((x, y) => x[1].t - y[1].t).slice(0, 8);
              const staticRoutes = [...new Set((s.Stops || []).map((st) => st.RouteName?.Zh_tw))].filter(Boolean);
              return (
                <Card key={s.StationID + i}>
                  <Flex justify="between" align="center" mb="2">
                    <Text size="2" weight="bold">{s.StationName?.Zh_tw}</Text>
                    {s.dist !== Infinity && <Badge size="1" color={s.dist <= NEAR_METERS ? 'green' : 'gray'}>{fmtDistance(s.dist)}</Badge>}
                  </Flex>
                  {eta === undefined && <Text size="1" color="gray">載入到站時間…</Text>}
                  {eta && rows.length === 0 && (
                    <Flex gap="1" wrap="wrap">
                      {staticRoutes.slice(0, 12).map((r) => (
                        <Button key={r} size="1" variant="soft" color="gray" onClick={() => onOpenBus(r, city)}>{r}</Button>
                      ))}
                    </Flex>
                  )}
                  {rows.map(([r, { e }]) => {
                    const info = etaInfo(e);
                    return (
                      <Flex key={r} justify="between" align="center" style={{ padding: '3px 0', cursor: 'pointer' }} onClick={() => onOpenBus(r, city)}>
                        <Text size="2">{r}</Text>
                        <Badge color={info.color} variant={info.soon ? 'solid' : 'soft'}>{info.text}</Badge>
                      </Flex>
                    );
                  })}
                </Card>
              );
            })}
          </Section>
        )}
      </Grid>
    </div>
  );
}
