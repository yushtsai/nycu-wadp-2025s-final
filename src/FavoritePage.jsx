import React, { useEffect, useState } from 'react';
import { Card, Text, Button, Flex, Badge, IconButton } from '@radix-ui/themes';
import { Cross2Icon } from '@radix-ui/react-icons';
import { Train, Bus as BusIcon } from 'lucide-react';
import { fetchRealtimeData, fetchRouteETA, isAirportOnly } from './utils';
import { useBusFavorites, etaInfo, cityName, favId } from './BusExtras';
import { useMetroFavorites } from './metroFavorites';
import { LineChip, LineRows, SharedAirportSection, hasSharedAirport, FullDaySchedule, AirportBlock } from './MRT';
import { linesOfStation } from './mrtRouting';
import usePersistentState from './usePersistentState';

const REFRESH_MS = 15000;

const RemoveButton = ({ label, onClick }) => (
  <IconButton
    size="1" variant="ghost" color="gray" aria-label={label}
    onClick={(e) => { e.stopPropagation(); onClick(); }}
  >
    <Cross2Icon />
  </IconButton>
);

function MrtFavCard({ name, live, onOpen, onRemove }) {
  return (
    <Card style={{ cursor: 'pointer' }} onClick={onOpen}>
      <Flex justify="between" align="center" mb="2" gap="2">
        <Flex align="center" gap="2" style={{ minWidth: 0 }}>
          <Text size="4" weight="bold">{name}</Text>
          <Flex gap="1">{linesOfStation(name).map((c) => <LineChip key={c} code={c} />)}</Flex>
        </Flex>
        <RemoveButton label={`取消收藏 ${name}`} onClick={onRemove} />
      </Flex>
      {live === undefined && <Text color="gray">載入中…</Text>}
      {live && live.length === 0 && <Text color="gray">{isAirportOnly(name) ? '30 分鐘內沒有班次' : '目前無列車資料'}</Text>}
      {live && live.length === 0 && isAirportOnly(name) && <AirportBlock chips={null} extra={<FullDaySchedule name={name} />} />}
      {live && live.length > 0 && <LineRows name={name} items={live} extra={isAirportOnly(name) ? <FullDaySchedule name={name} /> : null} />}
      {hasSharedAirport(name) && <SharedAirportSection name={name} fullDay />}
    </Card>
  );
}

function BusFavCard({ fav, eta, onOpen, onRemove }) {
  const info = etaInfo(eta);
  return (
    <Card style={{ cursor: 'pointer' }} onClick={onOpen}>
      <Flex justify="between" align="center" gap="2">
        <Flex direction="column" style={{ minWidth: 0, textAlign: 'left' }}>
          <Text size="3" weight="bold">{fav.stopName}</Text>
          <Text size="1" color="gray">{fav.route} 往 {fav.dirLabel} · {cityName(fav.city)}</Text>
        </Flex>
        <Flex align="center" gap="2">
          <Badge color={info.color} variant={info.soon ? 'solid' : 'soft'}>{info.text}</Badge>
          <RemoveButton label={`取消收藏 ${fav.stopName}`} onClick={onRemove} />
        </Flex>
      </Flex>
    </Card>
  );
}

const Header = ({ icon, title, count }) => (
  <Flex align="center" gap="1" mt="2">
    {icon}<Text size="2" weight="bold" color="gray">{title}({count})</Text>
  </Flex>
);

const FavoritePage = ({ user, onOpenMrt, onOpenBus }) => {
  const [filter, setFilter] = usePersistentState('favFilter', 'all'); // all | mrt | bus
  const { names: mrtFavs, toggle: toggleMrt } = useMetroFavorites(user);
  const { favs: busFavs, toggle: toggleBus } = useBusFavorites();
  const [live, setLive] = useState({});
  const [busEta, setBusEta] = useState({});
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), REFRESH_MS);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    mrtFavs.forEach((n) => fetchRealtimeData(n, (d) => setLive((p) => ({ ...p, [n]: d }))));
  }, [mrtFavs, tick]);

  useEffect(() => {
    [...new Set(busFavs.map((f) => `${f.city}|${f.route}`))].forEach((k) => {
      const [city, route] = k.split('|');
      fetchRouteETA(route, city).then((l) => setBusEta((p) => ({ ...p, [k]: l }))).catch(() => {});
    });
  }, [busFavs, tick]);

  const showMrt = filter !== 'bus';
  const showBus = filter !== 'mrt';
  const empty = (!showMrt || mrtFavs.length === 0) && (!showBus || busFavs.length === 0);

  return (
    <Flex direction="column" gap="3" p="4">
      <Flex justify="between" align="center">
        <Text size="5" weight="bold">常用站牌</Text>
        <Flex gap="1">
          {[['all', '全部'], ['mrt', '捷運'], ['bus', '公車']].map(([k, label]) => (
            <Button key={k} size="1" variant={filter === k ? 'solid' : 'soft'} color={filter === k ? 'indigo' : 'gray'} onClick={() => setFilter(k)}>
              {label}
            </Button>
          ))}
        </Flex>
      </Flex>

      {empty && (
        <Card>
          <Text size="2" color="gray">
            還沒有收藏。在 MRT 頁點車站卡片的星號收藏捷運站,在 Bus 頁點站牌的星號收藏公車站牌。
            {user ? '' : '登入後,捷運收藏會同步到你的帳號。'}
          </Text>
        </Card>
      )}

      {showMrt && mrtFavs.length > 0 && (
        <>
          <Header icon={<Train size={14} />} title="捷運" count={mrtFavs.length} />
          {mrtFavs.map((name) => (
            <MrtFavCard key={name} name={name} live={live[name]} onOpen={() => onOpenMrt?.(name)} onRemove={() => toggleMrt(name)} />
          ))}
        </>
      )}

      {showBus && busFavs.length > 0 && (
        <>
          <Header icon={<BusIcon size={14} />} title="公車" count={busFavs.length} />
          {busFavs.map((f) => (
            <BusFavCard
              key={favId(f)}
              fav={f}
              eta={(busEta[`${f.city}|${f.route}`] || []).find((e) => e.StopUID === f.stopUID && e.Direction === f.direction)}
              onOpen={() => onOpenBus?.(f.route, f.city, { direction: f.direction, stopUID: f.stopUID })}
              onRemove={() => toggleBus(f)}
            />
          ))}
        </>
      )}
    </Flex>
  );
};

export default FavoritePage;
