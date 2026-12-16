/* MRT.js */
import './App.css';
import React, { useState, useEffect, useRef } from 'react';

import { Card, Text, Button, Grid, Flex, Box, IconButton } from '@radix-ui/themes';
import { Cross2Icon, ChevronUpIcon, ChevronDownIcon, Crosshair2Icon } from '@radix-ui/react-icons';
import { Star } from 'lucide-react';
import { fetchRealtimeData, fetchAirportSchedule, fetchFullDaySchedule, isAirportOnly } from './utils.js';
import MrtMap from './MrtMap.js';
import usePersistentState from './usePersistentState.js';
import { useMetroFavorites } from './metroFavorites.js';
import { LINES, LINE_BY_KEY, linesOfStation, haversine, fmtDistance } from './mrtRouting.js';
import STATION_POS from './mrtStationPos.json';
import { findStationRoute, isSlashStation } from './utils.js';

const metroLines = [
  { name: 'Red', label: 'R', color: 'red' },
  { name: 'Blue', label: 'BL', color: 'blue' },
  { name: 'Green', label: 'G', color: 'green' },
  { name: 'Orange', label: 'O', color: 'orange' },
  { name: 'Brown', label: 'BR', color: 'brown' },
  { name: 'Yellow', label: 'Y', color: 'yellow' },
  { name: 'Airport', label: 'A', color: 'purple' },
];

const formatCountdown = (timeStr) => {
  const [minutes, seconds] = String(timeStr).split(':').map(Number);
  if (isNaN(minutes) || isNaN(seconds)) return timeStr;
  const paddedSeconds = seconds.toString().padStart(2, '0');
  return minutes === 0 ? `${paddedSeconds}秒` : `${minutes}分 ${paddedSeconds}秒`;
};

export const LineChip = ({ code, size = 'sm' }) => (
  <span
    style={{
      background: LINES[code]?.hex || '#888',
      color: code === 'Y' ? '#000' : '#fff',
      borderRadius: 999,
      padding: size === 'sm' ? '0 6px' : '1px 8px',
      fontSize: size === 'sm' ? 10 : 12,
      fontWeight: 600,
      lineHeight: size === 'sm' ? '16px' : '18px',
      whiteSpace: 'nowrap',
    }}
  >
    {code}
  </span>
);

// ---------- 路線圖 ----------
// 中和新蘆線在設定檔裡是「主線 + 蘆洲支線」接在同一個陣列,拆開顯示
const splitLine = (code) => {
  const all = LINES[code].stations;
  if (code === 'O') {
    const i = all.indexOf('迴龍');
    if (i > 0) return { main: all.slice(0, i + 1), branch: all.slice(i + 1), branchFrom: '三重' };
  }
  return { main: all, branch: [] };
};

function StationCell({ name, info, first, last, selected, onSelect }) {
  const ref = useRef(null);
  useEffect(() => {
    if (selected && ref.current) ref.current.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }, [selected]);
  const others = linesOfStation(name).filter((c) => c !== info.code);
  return (
    <div
      ref={ref}
      onClick={() => onSelect(name)}
      style={{
        flex: '0 0 44px', display: 'flex', flexDirection: 'column', alignItems: 'center', cursor: 'pointer',
        borderRadius: 6, padding: '4px 0 6px', background: selected ? 'var(--accent-a4)' : 'transparent',
      }}
    >
      {/* 轉乘路線標籤:放在圓點上方(固定高度,讓所有站的圓點對齊) */}
      <Flex direction="column" gap="1" align="center" justify="end" style={{ minHeight: 38, marginBottom: 4 }}>
        {others.map((c) => <LineChip key={c} code={c} />)}
      </Flex>
      {/* 橫線 + 站點圓點 */}
      <div style={{ position: 'relative', width: '100%', height: 20 }}>
        <div style={{ position: 'absolute', top: 8, height: 4, background: info.hex, left: first ? '50%' : 0, right: last ? '50%' : 0 }} />
        <div
          style={{
            position: 'absolute', left: '50%', top: selected ? 3 : 4, transform: 'translateX(-50%)',
            width: selected ? 14 : 12, height: selected ? 14 : 12, borderRadius: '50%', boxSizing: 'border-box',
            background: selected ? info.hex : '#fff', border: `3px solid ${info.hex}`,
          }}
        />
      </div>
      {/* 站名(直書) */}
      <span
        style={{
          writingMode: 'vertical-rl', fontSize: 13, lineHeight: 1.15, marginTop: 4, minHeight: '6.5em',
          fontWeight: selected ? 700 : 400, letterSpacing: 1,
        }}
      >
        {name}
      </span>
    </div>
  );
}

function LineDiagram({ lineKey, selectedStations, onSelect }) {
  const info = LINE_BY_KEY[lineKey];
  if (!info) return null;
  const { main, branch, branchFrom } = splitLine(info.code);
  const termini = [main[0], main[main.length - 1], ...(branch.length ? [branch[branch.length - 1]] : [])];

  const strip = (names) => (
    <div style={{ display: 'flex', overflowX: 'auto', paddingBottom: 4 }}>
      {names.map((n, i) => (
        <StationCell
          key={n} name={n} info={info} first={i === 0} last={i === names.length - 1}
          selected={selectedStations.includes(n)} onSelect={onSelect}
        />
      ))}
    </div>
  );

  return (
    <Card>
      <Flex justify="between" align="center" mb="1">
        <Text size="3" weight="bold">{info.name}</Text>
        <LineChip code={info.code} size="md" />
      </Flex>
      <Text size="1" color="gray" as="div" mb="2" style={{ textAlign: 'left' }}>
        終點站:{termini.join('、')}(左右滑動,點選站名查看列車)
      </Text>
      {strip(main)}
      {branch.length > 0 && (
        <>
          <Text size="1" color="gray" as="div" my="1" style={{ textAlign: 'left' }}>蘆洲支線(自 {branchFrom} 分岔)</Text>
          {strip(branch)}
        </>
      )}
    </Card>
  );
}

// ---------- 車站卡片(可移除,各自更新) ----------
// 一班列車的小方框:北捷顯示倒數,機場線顯示時刻表時間
export function TrainChip({ item }) {
  const arriving = item.CountDown === '列車進站';
  return (
    <div
      style={{
        border: `1px solid ${arriving ? 'var(--red-8)' : 'var(--gray-a6)'}`,
        background: arriving ? 'rgba(160, 0, 0, 0.1)' : 'var(--gray-a2)',
        borderRadius: 8, padding: '6px 8px', minWidth: 0, textAlign: 'left',
      }}
    >
      <Text size="1" color="gray" as="div" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
        往 {item.DestinationName.replace(/(站)?$/, '')}
      </Text>
      {item.Scheduled ? (
        <>
          <Text size="3" weight="bold" as="div" style={{ fontFamily: 'monospace' }}>{item.ClockTime}</Text>
          <Text size="1" color="gray" as="div">{item.Minutes <= 0 ? '即將發車' : `${item.Minutes} 分後`}</Text>
        </>
      ) : (
        <Text
          size="3"
          weight="bold"
          color={arriving ? 'red' : undefined}
          as="div"
          style={{ fontFamily: 'monospace', whiteSpace: 'nowrap' }}
        >
          {arriving ? item.CountDown : formatCountdown(item.CountDown)}
        </Text>
      )}
    </div>
  );
}

// 小方框橫向排列,放不下自動換行
export const ChipGrid = ({ children }) => (
  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))', gap: 8 }}>{children}</div>
);

// 整天時刻表(機場線):依終點站分組,已過的班次變淡,下一班標示
function FullDaySchedule({ name }) {
  const [open, setOpen] = useState(false);
  const [groups, setGroups] = useState(null);
  const [err, setErr] = useState(false);

  useEffect(() => {
    if (!open || groups) return;
    fetchFullDaySchedule(name).then(setGroups).catch(() => setErr(true));
  }, [open, groups, name]);

  return (
    <div style={{ marginTop: 8 }}>
      <Button size="1" variant="ghost" color="gray" onClick={() => setOpen(!open)}>
        {open ? <ChevronUpIcon /> : <ChevronDownIcon />}
        {open ? '收起整天時刻表' : '查看整天時刻表'}
      </Button>
      {open && err && <Text size="1" color="gray" as="div" mt="1">時刻表載入失敗,請稍後再試</Text>}
      {open && !err && !groups && <Text size="1" color="gray" as="div" mt="1">載入中…</Text>}
      {open && groups && groups.length === 0 && <Text size="1" color="gray" as="div" mt="1">今日沒有班次資料</Text>}
      {open && groups && groups.map((g) => {
        const nextIdx = g.times.findIndex((t) => !t.past);
        return (
          <div key={g.dest} style={{ marginTop: 8 }}>
            <Text size="1" weight="bold" as="div" style={{ textAlign: 'left' }}>往 {g.dest.replace(/(站)?$/, '')}({g.times.length} 班)</Text>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
              {g.times.map((t, i) => (
                <span
                  key={t.time + i}
                  style={{
                    fontFamily: 'monospace', fontSize: 12, padding: '2px 6px', borderRadius: 6,
                    border: `1px solid ${i === nextIdx ? 'var(--indigo-9)' : 'var(--gray-a5)'}`,
                    background: i === nextIdx ? 'var(--indigo-a4)' : 'transparent',
                    opacity: t.past ? 0.4 : 1, fontWeight: i === nextIdx ? 700 : 400,
                  }}
                >
                  {t.time}
                </span>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function StationCard({ name, onRemove, isFav, onFav }) {
  // 上次的資料先顯示(同一工作階段),重新整理後不會空白
  const [data, setDataRaw] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem('mrtLive:' + name)); } catch (e) { return null; }
  });
  const setData = (d) => {
    setDataRaw(d);
    try { if (Array.isArray(d)) sessionStorage.setItem('mrtLive:' + name, JSON.stringify(d)); } catch (e) { /* ignore */ }
  };
  const [airport, setAirport] = useState(null); // 與北捷共站時,另外顯示機場線時刻表
  const sharedAirport = linesOfStation(name).includes('A') && !isAirportOnly(name);

  useEffect(() => {
    setAirport(null);
    const load = () => {
      fetchRealtimeData(name, setData);
      if (sharedAirport) fetchAirportSchedule(name).then(setAirport).catch(() => setAirport([]));
    };
    load();
    const timerId = setInterval(load, 10000); // 背景每 10 秒更新,不在卡片上顯示倒數
    return () => clearInterval(timerId);
  }, [name, sharedAirport]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Card>
      <Flex justify="between" align="center" mb="2" gap="2">
        <Flex align="center" gap="2" style={{ minWidth: 0 }}>
          <Text size="4" weight="bold">{name}</Text>
          <Flex gap="1">{linesOfStation(name).map((c) => <LineChip key={c} code={c} />)}</Flex>
        </Flex>
        <Flex align="center" gap="2">
          <IconButton size="1" variant="ghost" color={isFav ? 'amber' : 'gray'} onClick={() => onFav(name)} aria-label={isFav ? `取消收藏 ${name}` : `收藏 ${name}`}>
            <Star size={16} fill={isFav ? 'currentColor' : 'none'} />
          </IconButton>
          <IconButton size="1" variant="ghost" color="gray" onClick={() => onRemove(name)} aria-label={`移除 ${name}`}>
            <Cross2Icon />
          </IconButton>
        </Flex>
      </Flex>

      {isAirportOnly(name) && <Text size="1" color="gray" as="div" mb="1">機場線採固定時刻表(顯示接下來的班次)</Text>}
      {isSlashStation(name) && data && data.length > 0 && data[0].Scheduled && <Text size="1" color="gray" as="div" mb="1">此站暫無即時資料,顯示時刻表(接下來的班次)</Text>}
      {data === null && <Text color="gray">載入中…</Text>}
      {data && data.length === 0 && (
        <Text color="gray">{isAirportOnly(name) ? '今日已無班次' : '目前無列車資料'}</Text>
      )}
      {data && data.length > 0 && (
        <ChipGrid>{data.map((item, index) => <TrainChip key={index} item={item} />)}</ChipGrid>
      )}

      {isAirportOnly(name) && <FullDaySchedule name={name} />}

      {sharedAirport && airport && airport.length > 0 && (
        <>
          <Flex align="center" gap="1" mt="2" mb="1">
            <LineChip code="A" />
            <Text size="1" color="gray">機場線時刻表</Text>
          </Flex>
          <ChipGrid>{airport.map((item, index) => <TrainChip key={`a${index}`} item={item} />)}</ChipGrid>
          <FullDaySchedule name={name} />
        </>
      )}
    </Card>
  );
}

// ---------- 頁面 ----------
const STORAGE_KEY = 'mrtStations';
const loadStations = (fallback) => {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (Array.isArray(v)) return v;
  } catch (e) { /* ignore */ }
  return fallback ? [fallback] : [];
};

export function MRT({
  user,
  selectedRoute,
  selectedStation,
  handleStationChange,
  handleRouteChange,
}) {
  const [view, setView] = usePersistentState('mrtView', 'line'); // 'line' | 'map'
  const [showLine, setShowLine] = useState(() => localStorage.getItem('mrtShowLine') !== '0'); // 路線圖可收合
  const { isFav, toggle: toggleFav } = useMetroFavorites(user);
  const [picked, setPicked] = useState(() => loadStations(selectedStation)); // 已選取的車站(多選)

  // 定位:找最近的捷運站,加入卡片並切到該線
  const [locMsg, setLocMsg] = useState('');
  const locate = () => {
    if (!('geolocation' in navigator)) return setLocMsg('此瀏覽器不支援定位');
    setLocMsg('定位中…');
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const here = [p.coords.latitude, p.coords.longitude];
        localStorage.setItem('location', here.join(','));
        let best = null;
        Object.entries(STATION_POS).forEach(([n, pos]) => {
          const d = haversine(here, pos);
          if (!best || d < best.d) best = { n, d };
        });
        if (!best) return setLocMsg('找不到車站資料');
        const route = findStationRoute(best.n);
        if (route) handleRouteChange(route);
        handleStationChange(best.n);
        if (!picked.includes(best.n)) savePicked([...picked, best.n]);
        setLocMsg(`最近的車站:${best.n}(${fmtDistance(best.d)})`);
      },
      () => setLocMsg('無法取得定位,請確認瀏覽器已允許定位權限'),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const toggleLine = () => {
    localStorage.setItem('mrtShowLine', showLine ? '0' : '1');
    setShowLine(!showLine);
  };

  const savePicked = (next) => { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); setPicked(next); };

  // 點車站:未選取就加入,已選取就移除
  const toggleStation = (name) => {
    if (picked.includes(name)) {
      savePicked(picked.filter((n) => n !== name));
    } else {
      savePicked([...picked, name]);
      handleStationChange(name);
    }
  };

  // 從其他頁(例如 Home)指定車站跳進來時,確保它有卡片
  useEffect(() => {
    if (selectedStation && !picked.includes(selectedStation)) savePicked([...picked, selectedStation]);
  }, [selectedStation]); // eslint-disable-line react-hooks/exhaustive-deps

  const liveCard = (
    <Grid gap="3" className="grid-80-center">
      {picked.length === 0 && (
        <Card><Text size="2" color="gray">點選上方車站加入卡片,可同時選多個;卡片右上角的 ✕ 可移除。</Text></Card>
      )}
      {picked.map((name) => <StationCard key={name} name={name} onRemove={toggleStation} isFav={isFav(name)} onFav={toggleFav} />)}
    </Grid>
  );

  const lineButtons = (
    <Grid columns="7" gap="2" width="98%" className="grid-80-center">
      {metroLines.map((line) => (
        <Box key={line.name} style={{ position: 'relative', width: 'auto', display: 'flex', justifyContent: 'center' }}>
          <Button
            className="circle-line-button"
            color={line.color}
            variant={selectedRoute === line.name ? 'solid' : 'soft'}
            onClick={() => handleRouteChange(line.name)}
          >
            {line.label}
          </Button>
        </Box>
      ))}
    </Grid>
  );

  return (
    <div className="App">
      <div className="New">
        <Grid gap="2" className="grid-full">
          {/* 分頁:路線(含即時到站卡片) / 路網圖 */}
          <Grid columns="2" gap="2" className="grid-80-center">
            {[['line', '路線'], ['map', '路網圖']].map(([k, label]) => (
              <Button key={k} size="2" variant={view === k ? 'solid' : 'soft'} color={view === k ? 'indigo' : 'gray'} onClick={() => setView(k)}>
                {label}
              </Button>
            ))}
          </Grid>

          {view === 'line' && (
            <>
              <Flex justify="between" align="center" className="grid-80-center" gap="2">
                <Text size="1" color="gray" align="left">{locMsg || '定位後會自動加入最近的車站'}</Text>
                <Button size="1" variant="soft" color="gray" onClick={locate}><Crosshair2Icon /> 定位最近車站</Button>
              </Flex>
              {lineButtons}
              <Grid columns="1" gap="2" className="grid-80-center">
                <Button size="1" variant="ghost" color="gray" onClick={toggleLine} style={{ alignSelf: 'flex-end' }}>
                  {showLine ? <ChevronUpIcon /> : <ChevronDownIcon />}
                  {showLine ? '隱藏路線' : '顯示路線'}
                </Button>
                {showLine && (
                  <LineDiagram
                    lineKey={selectedRoute}
                    selectedStations={picked}
                    onSelect={toggleStation}
                  />
                )}
              </Grid>
              {liveCard}
            </>
          )}

          {view === 'map' && (
            <Grid columns="1" className="grid-80-center">
              <MrtMap />
            </Grid>
          )}

        </Grid>
      </div>
    </div>
  );
}

export default MRT;
