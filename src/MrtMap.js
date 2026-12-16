import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Text, Button, Flex, IconButton } from '@radix-ui/themes';
import { Plus, Minus } from 'lucide-react';
import { LINES, linesOfStation, loadGraphs, graphHasStation, timesFrom } from './mrtRouting';
import usePersistentState from './usePersistentState';
import { MAP_XY, MAP_PATHS, pathPoints } from './mrtMapData';

const PAD = 70;
const LABEL_PX = 64; // 站名文字最長約 7 字 x 9px
const MAX_ZOOM = 6;
const EDGE = 48; // 地圖四周預留的空白(px),邊緣的車站才拖得到畫面中央

// 版面範圍(靜態資料,算一次)
const BOUNDS = (() => {
  const pts = Object.values(MAP_XY);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs) - PAD, maxX = Math.max(...xs) + PAD;
  const minY = Math.min(...ys) - PAD, maxY = Math.max(...ys) + PAD;
  return { minX, minY, vw: maxX - minX, vh: maxY - minY };
})();

// 站名放哪一側:垂直/斜向的線放右邊,水平的線放上方
const LABEL_SIDE = (() => {
  const side = {};
  Object.values(MAP_PATHS).forEach((paths) => {
    paths.forEach((entries) => {
      entries.forEach((e, i) => {
        if (typeof e !== 'string' || side[e]) return;
        const prev = pathPoints([entries[i - 1] ?? e])[0] || MAP_XY[e];
        const next = pathPoints([entries[i + 1] ?? e])[0] || MAP_XY[e];
        const dx = Math.abs(next[0] - prev[0]);
        const dy = Math.abs(next[1] - prev[1]);
        side[e] = dy > dx * 0.6 ? 'right' : 'top';
      });
    });
  });
  return side;
})();

// 與其他站太靠近、站名改放左側的車站
const LABEL_LEFT = new Set(['新北產業園區']);

export default function MrtMap() {
  const [graphs, setGraphs] = useState(null);
  const [origin, setOrigin] = usePersistentState('mrtMapOrigin', null);
  const [zoom, setZoom] = usePersistentState('mrtMapZoom', 1);
  const [lineFilter, setLineFilter] = usePersistentState('mrtMapFilter', null); // 只強調某條線
  const box = useRef(null);
  const [cw, setCw] = useState(360); // 容器寬度(px),讓文字與圓點維持固定的螢幕尺寸

  useEffect(() => { loadGraphs().then(setGraphs); }, []);

  useEffect(() => {
    const upd = () => box.current && setCw(box.current.clientWidth || 360);
    upd();
    window.addEventListener('resize', upd);
    return () => window.removeEventListener('resize', upd);
  }, []);

  // 從起點到各站的時間(分鐘)
  const times = useMemo(() => {
    if (!origin || !graphs) return null;
    const useTdx = graphs.tdx && graphHasStation(graphs.tdx, origin);
    const t = timesFrom(useTdx ? graphs.tdx : graphs.fallback, origin);
    const out = {};
    t.forEach((sec, name) => { out[name] = Math.round(sec / 60); });
    return { min: out, estimated: !useTdx };
  }, [origin, graphs]);

  // 縮放時維持錨點(雙指中心 / 滑鼠位置 / 預設視野中心)不動
  const prevZoom = useRef(zoom);
  const zoomRef = useRef(zoom);
  const anchor = useRef(null); // {x, y}: 相對於容器左上角的 px
  useEffect(() => {
    zoomRef.current = zoom;
    const el = box.current;
    if (!el) return;
    const ratio = zoom / prevZoom.current;
    const ax = anchor.current ? anchor.current.x : el.clientWidth / 2;
    const ay = anchor.current ? anchor.current.y : el.clientHeight / 2;
    el.scrollLeft = (el.scrollLeft + ax - EDGE) * ratio + EDGE - ax;
    el.scrollTop = (el.scrollTop + ay - EDGE) * ratio + EDGE - ay;
    prevZoom.current = zoom;
    anchor.current = null;
  }, [zoom]);

  // 手勢:雙指縮放、Ctrl+滾輪縮放、滑鼠拖曳平移
  const dragged = useRef(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const clamp = (z) => Math.min(MAX_ZOOM, Math.max(1, +z.toFixed(2)));
    const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    let pinch = null;

    const onTouchStart = (e) => {
      if (e.touches.length === 2) pinch = { d: dist(e.touches), z: zoomRef.current };
    };
    const onTouchMove = (e) => {
      if (e.touches.length !== 2 || !pinch) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      anchor.current = {
        x: (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left,
        y: (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top,
      };
      setZoom(clamp(pinch.z * (dist(e.touches) / pinch.d)));
    };
    const onTouchEnd = (e) => { if (e.touches.length < 2) pinch = null; };
    const onWheel = (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      anchor.current = { x: e.clientX - r.left, y: e.clientY - r.top };
      setZoom(clamp(zoomRef.current * Math.exp(-e.deltaY * 0.01)));
    };

    let drag = null;
    const onDown = (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      drag = { x: e.clientX, y: e.clientY, sl: el.scrollLeft, st: el.scrollTop, moved: false };
    };
    const onMove = (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > 4) { drag.moved = true; dragged.current = true; el.style.cursor = 'grabbing'; }
      if (drag.moved) { el.scrollLeft = drag.sl - dx; el.scrollTop = drag.st - dy; }
    };
    const onUp = () => {
      if (drag?.moved) setTimeout(() => { dragged.current = false; }, 0);
      drag = null;
      el.style.cursor = '';
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd);
    el.addEventListener('touchcancel', onTouchEnd);
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const stationNames = useMemo(() => Object.keys(MAP_XY).filter((n) => linesOfStation(n).length > 0), []);

  const svgW = zoom * (cw - EDGE); // 地圖實際寬度(px);比容器小一點,加上四周空白後總寬略大於容器,縮放比例 1 也拖得動
  const unit = BOUNDS.vw / Math.max(svgW - 2 * LABEL_PX, 1); // 左右各留 LABEL_PX 給站名文字,避免被裁掉
  const vbX = BOUNDS.minX - LABEL_PX * unit;
  const vbW = svgW * unit; // 1 個螢幕 px 對應的 viewBox 單位
  const R = 6 * unit;
  const nameSize = 9 * unit;
  const numSize = 8 * unit;
  const dim = (codes) => lineFilter && !codes.includes(lineFilter);
  const maxMin = times ? Math.max(...Object.values(times.min)) : 0;

  return (
    <Flex direction="column" gap="1">
      {/* 路線篩選 + 縮放(精簡為一排) */}
      <Flex gap="1" align="center" style={{ flexWrap: 'nowrap' }}>
        {Object.entries(LINES).map(([code, l]) => (
          <Button
            key={code}
            size="1"
            variant={lineFilter === code ? 'solid' : 'soft'}
            style={{ height: 22, padding: '0 8px', minWidth: 0, ...(lineFilter === code ? { background: l.hex, color: code === 'Y' ? '#000' : '#fff' } : {}) }}
            color="gray"
            onClick={() => setLineFilter(lineFilter === code ? null : code)}
          >
            {code}
          </Button>
        ))}
        <Flex gap="1" ml="auto">
          <IconButton size="1" variant="soft" style={{ height: 22, width: 22 }} onClick={() => setZoom((z) => Math.max(1, +(z - 0.5).toFixed(1)))} aria-label="縮小"><Minus size={14} /></IconButton>
          <IconButton size="1" variant="soft" style={{ height: 22, width: 22 }} onClick={() => setZoom((z) => Math.min(MAX_ZOOM, +(z + 0.5).toFixed(1)))} aria-label="放大"><Plus size={14} /></IconButton>
        </Flex>
      </Flex>

      {/* 狀態列(單行) */}
      <Flex justify="between" align="center" gap="2" style={{ minHeight: 22 }}>
        {origin ? (
          <>
            <Text size="1" style={{ textAlign: 'left', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              <b>起點:{origin}</b>
              <span style={{ color: 'var(--gray-11)' }}> · 最遠約 {maxMin} 分{times?.estimated ? '(估算)' : ''}</span>
            </Text>
            <Button size="1" variant="soft" color="gray" style={{ height: 22 }} onClick={() => setOrigin(null)}>清除</Button>
          </>
        ) : (
          <Text size="1" color="gray" style={{ textAlign: 'left' }}>點選車站作為起點,其他站會顯示預估分鐘</Text>
        )}
      </Flex>

      {/* 路網圖 */}
      <div
        ref={box}
        style={{
          height: '68vh', overflow: 'auto', borderRadius: 8, border: '1px solid var(--gray-a5)',
          background: 'var(--gray-a2)', touchAction: 'pan-x pan-y', overscrollBehavior: 'contain', userSelect: 'none', padding: EDGE, boxSizing: 'border-box',
        }}
      >
        <svg
          viewBox={`${vbX} ${BOUNDS.minY} ${vbW} ${BOUNDS.vh}`}
          style={{ width: svgW, display: 'block' }}
        >
          {/* 路線 */}
          {Object.entries(MAP_PATHS).map(([code, paths]) =>
            paths.map((entries, i) => (
              <polyline
                key={`${code}-${i}`}
                points={pathPoints(entries).map((p) => p.join(',')).join(' ')}
                fill="none"
                stroke={LINES[code].hex}
                strokeWidth={4 * unit}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={lineFilter && lineFilter !== code ? 0.12 : times ? 0.55 : 0.95}
              />
            ))
          )}

          {/* 車站 */}
          {stationNames.map((name) => {
            const [x, y] = MAP_XY[name];
            const codes = linesOfStation(name);
            const isOrigin = name === origin;
            const min = times?.min[name];
            const ring = LINES[codes[0]].hex;
            const left = (codes.length === 1 && codes[0] === 'A') || LABEL_LEFT.has(name); // 機場線獨有站:站名放左側(線在最左邊)
            const right = !left && LABEL_SIDE[name] === 'right';
            return (
              <g key={name} onClick={() => { if (!dragged.current) setOrigin(name); }} style={{ cursor: 'pointer' }} opacity={dim(codes) ? 0.25 : 1}>
                <circle cx={x} cy={y} r={R + 4 * unit} fill="transparent" />
                {isOrigin && <circle cx={x} cy={y} r={R + 3 * unit} fill="none" stroke="#111" strokeWidth={2 * unit} />}
                <circle
                  cx={x} cy={y} r={R}
                  fill={isOrigin ? '#111' : times || codes.length === 1 ? '#fff' : '#222'}
                  stroke={codes.length > 1 && !times ? '#fff' : ring}
                  strokeWidth={(codes.length > 1 ? 1.5 : 2.5) * unit}
                />
                {times && min !== undefined && (
                  <text
                    x={x} y={y + numSize * 0.35} textAnchor="middle"
                    fontSize={min >= 100 ? numSize * 0.8 : numSize} fontWeight="700"
                    fill={isOrigin ? '#fff' : '#111'} style={{ pointerEvents: 'none' }}
                  >
                    {isOrigin ? '起' : min}
                  </text>
                )}
                <text
                  x={right ? x + R + 3 * unit : left ? x - R - 3 * unit : x}
                  y={right || left ? y + nameSize * 0.35 : y - R - 3 * unit}
                  textAnchor={right ? 'start' : left ? 'end' : 'middle'}
                  fontSize={nameSize} fontWeight={isOrigin ? 700 : 500}
                  fill="currentColor" stroke="var(--color-background)" strokeWidth={2.5 * unit} paintOrder="stroke"
                  style={{ pointerEvents: 'none' }}
                >
                  {name}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <Text size="1" color="gray" align="left">
        各站數字為預估分鐘(含轉乘、不含候車;無即時資料時以每站約 2 分鐘估算)。可雙指縮放、拖曳移動(電腦:Ctrl+滾輪縮放、按住拖曳)。示意圖,非實際比例(環狀線、機場線站位為示意排列)。站名一律顯示;整張縮在一個畫面時中心會較擠,放大即可分開。
      </Text>
    </Flex>
  );
}
