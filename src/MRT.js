/* MRT.js */
import './App.css';
import React, { useState, useEffect, useRef } from 'react';

import { Card, Text, Button, Grid, Flex, Box, IconButton, Dialog } from '@radix-ui/themes';
import { Cross2Icon, ChevronUpIcon, ChevronDownIcon, Crosshair2Icon } from '@radix-ui/react-icons';
import { Star } from 'lucide-react';
import { fetchRealtimeData, fetchAirportSchedule, fetchFullDaySchedule, isAirportOnly, AIRPORT_PREVIEW_MINUTES } from './utils.js';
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

export const LineChip = ({ code, size = 'sm', tight = false }) => (
  <span
    style={{
      background: LINES[code]?.hex || '#888',
      color: code === 'Y' ? '#000' : '#fff',
      borderRadius: 999,
      padding: tight ? '0 4px' : size === 'sm' ? '0 6px' : '1px 8px',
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
      <Flex gap="1" align="end" justify="center" wrap="wrap" style={{ minHeight: 18, marginBottom: 4, width: '100%' }}>
        {others.map((c) => <LineChip key={c} code={c} tight />)}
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
          writingMode: 'vertical-rl', fontSize: 13, lineHeight: 1.2, marginTop: 4,
          // 限制高度:超過 4 個字會換成第二直行,善用橫向空間、讓整體變矮
          height: '4.6em', textWrap: 'balance', letterSpacing: 1,
          fontWeight: selected ? 700 : 400,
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
// 機捷車種顏色:直達車(橘)/ 普通車(藍),以方框左側色條區分
const EXPRESS_COLOR = 'var(--orange-9)';
const NORMAL_COLOR = 'var(--blue-9)';
export const TypeLegend = () => (
  <Flex align="center" gap="2" style={{ flexWrap: 'nowrap', whiteSpace: 'nowrap' }}>
    <Flex align="center" gap="1"><span style={{ width: 4, height: 12, borderRadius: 2, background: EXPRESS_COLOR }} /><Text size="1" color="gray" style={{ lineHeight: '18px' }}>直達</Text></Flex>
    <Flex align="center" gap="1"><span style={{ width: 4, height: 12, borderRadius: 2, background: NORMAL_COLOR }} /><Text size="1" color="gray" style={{ lineHeight: '18px' }}>普通</Text></Flex>
  </Flex>
);

// 列左側的路線色條:只有一條細線(不放字),顏色對應站名旁的路線標籤(圖例)
const LineStrip = ({ code }) => (
  <div
    title={LINES[code]?.name}
    style={{ flex: '0 0 4px', width: 4, alignSelf: 'stretch', borderRadius: 2, background: LINES[code]?.hex || '#888' }}
  />
);
// 機場線區塊:左側色線從班次一路延伸到最下面的「查看整天時刻表」那一列
export const AirportBlock = ({ chips, extra }) => (
  <div style={{ display: 'flex', alignItems: 'stretch', gap: 6 }}>
    <LineStrip code="A" />
    <div style={{ flex: 1, minWidth: 0 }}>
      {chips}
      <Flex align="center" justify="between" gap="2" mt="1" style={{ minHeight: 18 }}>
        <TypeLegend />
        <div style={{ display: 'flex', alignItems: 'center' }} onClick={(e) => e.stopPropagation()}>{extra}</div>
      </Flex>
    </div>
  </div>
);

export function TrainChip({ item }) {
  const arriving = item.CountDown === '列車進站';
  return (
    <div
      style={{
        border: `1px solid ${arriving ? 'var(--red-8)' : 'var(--gray-a6)'}`,
        background: arriving ? 'rgba(160, 0, 0, 0.1)' : 'var(--gray-a2)',
        borderRadius: 8, padding: '6px 8px', minWidth: 0, textAlign: 'left',
        ...(item.Scheduled && item.Express !== undefined
          ? { borderLeft: `4px solid ${item.Express ? EXPRESS_COLOR : NORMAL_COLOR}` }
          : {}),
      }}
    >
      <Text size="1" color="gray" as="div" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
        往 {item.DestinationName.replace(/(站)?$/, '')}
      </Text>
      {item.Scheduled ? (
        <>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 4, whiteSpace: 'nowrap' }}>
            <Text size="3" weight="bold" style={{ fontFamily: 'monospace' }}>{item.ClockTime}</Text>
            <Text color="gray" style={{ fontSize: 10 }}>{item.Minutes <= 0 ? '即將發車' : `${item.Minutes}分後`}</Text>
          </div>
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

// 單行排列:一條路線最多一行,放不下時左右滑動(不換行)
export function ChipRow({ children }) {
  const ref = useRef(null);
  const drag = useRef(null);
  const moved = useRef(false);

  // 滑鼠拖曳(手機直接用觸控捲動);拖曳後不要觸發卡片的點擊
  const onPointerDown = (e) => {
    if (e.pointerType !== 'mouse') return;
    drag.current = { x: e.clientX, left: ref.current.scrollLeft };
    moved.current = false;
  };
  const onPointerMove = (e) => {
    if (!drag.current) return;
    const dx = e.clientX - drag.current.x;
    if (Math.abs(dx) > 4) moved.current = true;
    if (moved.current) ref.current.scrollLeft = drag.current.left - dx;
  };
  const end = () => { drag.current = null; };
  const onClickCapture = (e) => { if (moved.current) { e.stopPropagation(); moved.current = false; } };

  return (
    <div
      ref={ref}
      className="chip-row"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerLeave={end}
      onClickCapture={onClickCapture}
      style={{
        display: 'flex', gap: 8, overflowX: 'auto', flex: 1, minWidth: 0, touchAction: 'pan-x pan-y',
        // 延伸到卡片右側邊緣,讓還有班次時能看到「露出來」的一截
        marginRight: 'calc(var(--card-padding, 12px) * -1)', paddingRight: 'var(--card-padding, 12px)', paddingBottom: 2,
      }}
    >
      {React.Children.map(children, (c) => <div style={{ flex: '0 0 108px', minWidth: 0 }}>{c}</div>)}
    </div>
  );
}

const normStation = (x) => String(x || '').replace(/臺/g, '台').replace(/站$/, '').trim();
// 班次的終點站屬於本站所在的哪一條路線(找不到回傳 null)
export const lineOfDestination = (station, dest) => {
  const d = normStation(dest);
  return linesOfStation(station).find((c) => (LINES[c]?.stations || []).some((n) => normStation(n) === d)) || null;
};

// 依路線分行:每條路線一行,同一路線的各方向班次排在同一行
export function LineRows({ name, items, extra }) {
  const order = linesOfStation(name);
  const groups = {};
  items.forEach((it) => {
    const c = it.Scheduled && it.Express !== undefined ? 'A' : lineOfDestination(name, it.DestinationName) || '_';
    (groups[c] = groups[c] || []).push(it);
  });
  const keys = [...order.filter((c) => groups[c]), ...Object.keys(groups).filter((c) => !order.includes(c))];
  return (
    <Flex direction="column" gap="2">
      {keys.map((c) => {
        const row = <ChipRow>{groups[c].map((item, i) => <TrainChip key={i} item={item} />)}</ChipRow>;
        if (c === 'A') return <AirportBlock key={c} chips={row} extra={extra} />;
        return (
          <div key={c} style={{ display: 'flex', alignItems: 'stretch', gap: 6 }}>
            {keys.length > 1 && c !== '_' && <LineStrip code={c} />}
            {row}
          </div>
        );
      })}
    </Flex>
  );
}

// 整天時刻表(機場線):浮動視窗,依終點站分組,已過的班次變淡,下一班標示
export function FullDaySchedule({ name }) {
  const [open, setOpen] = useState(false);
  const [groups, setGroups] = useState(null);
  const [err, setErr] = useState(false);
  const [kind, setKind] = usePersistentState('airportKind', 'all'); // all | normal | express

  useEffect(() => {
    if (!open) return;
    setErr(false);
    fetchFullDaySchedule(name).then(setGroups).catch(() => setErr(true)); // 每次開啟重算「已過」的班次
  }, [open, name]);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger>
        <Button size="1" variant="ghost" color="gray" style={{ padding: 0, margin: 0, height: 18, minHeight: 0, fontSize: 12 }}>查看整天時刻表</Button>
      </Dialog.Trigger>
      <Dialog.Content style={{ maxWidth: 440, maxHeight: '80vh', overflowY: 'auto' }}>
        <Flex justify="between" align="center" mb="2">
          <Dialog.Title mb="0">{name} 機場線時刻表</Dialog.Title>
          <Dialog.Close>
            <IconButton size="1" variant="ghost" color="gray" aria-label="關閉"><Cross2Icon /></IconButton>
          </Dialog.Close>
        </Flex>
        <Flex gap="1" align="center" wrap="wrap">
          {[['all', '全部'], ['normal', '普通車'], ['express', '直達車']].map(([k, label]) => (
            <Button key={k} size="1" variant={kind === k ? 'solid' : 'soft'} color={kind === k ? 'indigo' : 'gray'} onClick={() => setKind(k)}>{label}</Button>
          ))}
          <span style={{ marginLeft: 'auto' }}><TypeLegend /></span>
        </Flex>
        {err && <Text size="1" color="gray" as="div" mt="2">時刻表載入失敗,請稍後再試</Text>}
        {!err && !groups && <Text size="1" color="gray" as="div" mt="2">載入中…</Text>}
        {groups && groups.length === 0 && <Text size="1" color="gray" as="div" mt="2">今日沒有班次資料</Text>}
        {groups && groups.map((raw) => {
          const g = { ...raw, times: raw.times.filter((t) => kind === 'all' || (kind === 'express') === !!t.express) };
          if (g.times.length === 0) return null;
          const nextIdx = g.times.findIndex((t) => !t.past);
          return (
            <div key={g.dest} style={{ marginTop: 12 }}>
              <Text size="2" weight="bold" as="div" style={{ textAlign: 'left' }}>往 {g.dest.replace(/(站)?$/, '')}({g.times.length} 班)</Text>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                {g.times.map((t, i) => (
                  <span
                    key={t.time + i}
                    style={{
                      fontFamily: 'monospace', fontSize: 12, padding: '2px 6px', borderRadius: 6,
                      border: `1px solid ${i === nextIdx ? 'var(--indigo-9)' : 'var(--gray-a5)'}`,
                      borderLeft: `4px solid ${t.express ? EXPRESS_COLOR : NORMAL_COLOR}`,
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
      </Dialog.Content>
    </Dialog.Root>
  );
}

// 與北捷共站的機場線站(台北車站、三重、新北產業園區):在同一張卡片內顯示機場線班次
export const hasSharedAirport = (name) => linesOfStation(name).includes('A') && !isAirportOnly(name);
export function SharedAirportSection({ name, fullDay = false }) {
  const [list, setList] = useState(null);
  useEffect(() => {
    const load = () => fetchAirportSchedule(name).then(setList).catch(() => setList([]));
    load();
    const t = setInterval(load, 30000); // 時刻表有快取,這裡只是本機重算
    return () => clearInterval(t);
  }, [name]);
  if (!list) return null;
  return (
    <div style={{ marginTop: 8 }}>
      <AirportBlock
        chips={list.length > 0 ? (
          <ChipRow>{list.map((item, i) => <TrainChip key={`a${i}`} item={item} />)}</ChipRow>
        ) : (
          <Text size="1" color="gray" as="div">{AIRPORT_PREVIEW_MINUTES} 分鐘內沒有機場線班次</Text>
        )}
        extra={fullDay ? <FullDaySchedule name={name} /> : null}
      />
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

  useEffect(() => {
    const load = () => fetchRealtimeData(name, setData);
    load();
    const timerId = setInterval(load, 10000); // 背景每 10 秒更新,不在卡片上顯示倒數
    return () => clearInterval(timerId);
  }, [name]); // eslint-disable-line react-hooks/exhaustive-deps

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

      {isSlashStation(name) && data && data.length > 0 && data[0].Scheduled && <Text size="1" color="gray" as="div" mb="1">此站暫無即時資料,顯示時刻表(接下來的班次)</Text>}
      {data === null && <Text color="gray">載入中…</Text>}
      {data && data.length === 0 && (
        <Text color="gray">{isAirportOnly(name) ? `${AIRPORT_PREVIEW_MINUTES} 分鐘內沒有班次(可查看整天時刻表)` : '目前無列車資料'}</Text>
      )}
      {data && data.length > 0 && (
        <LineRows name={name} items={data} extra={isAirportOnly(name) ? <FullDaySchedule name={name} /> : null} />
      )}

      {isAirportOnly(name) && !(data && data.length > 0) && (
        <AirportBlock chips={null} extra={<FullDaySchedule name={name} />} />
      )}

      {hasSharedAirport(name) && <SharedAirportSection name={name} fullDay />}
    </Card>
  );
}

// ---------- 頁面 ----------
const STORAGE_KEY = 'mrtStations';
const LOCATED_KEY = 'mrtLocated'; // 由「定位最近車站」加入的卡片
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
        // 重複定位時「抽換」定位出來的那張卡片,不要一直新增:
        // 先移除上一次定位加入的卡片,再把這次最近的站放到最前面。
        const prev = localStorage.getItem(LOCATED_KEY);
        const rest = picked.filter((n) => n !== prev);
        if (rest.includes(best.n)) {
          // 這站原本就是手動選的卡片:不標記為「定位卡片」,之後不會被換掉
          localStorage.removeItem(LOCATED_KEY);
          savePicked(rest);
        } else {
          localStorage.setItem(LOCATED_KEY, best.n);
          savePicked([best.n, ...rest]);
        }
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
    // 使用者自己動過這張卡片,就不再算「定位卡片」(之後定位不會把它換掉)
    if (name === localStorage.getItem(LOCATED_KEY)) localStorage.removeItem(LOCATED_KEY);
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
    <Grid columns="repeat(7, minmax(0, 1fr))" gap="2" width="98%" className="grid-80-center">
      {metroLines.map((line) => (
        <Box key={line.name} style={{ position: 'relative', width: 'auto', minWidth: 0, display: 'flex', justifyContent: 'center' }}>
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
          {(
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

        </Grid>
      </div>
    </div>
  );
}

export default MRT;
