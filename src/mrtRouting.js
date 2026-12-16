import * as cfg from './stationsConfig.js';
import { normName, fetchMetroTravelTimes } from './utils.js';

export const LINES = {
  R:  { key: 'Red',    name: '淡水信義線', color: 'red',    hex: '#e3002c', stations: cfg.RedLine },
  BL: { key: 'Blue',   name: '板南線',     color: 'blue',   hex: '#0070bd', stations: cfg.BlueLine },
  G:  { key: 'Green',  name: '松山新店線', color: 'green',  hex: '#008659', stations: cfg.GreenLine },
  O:  { key: 'Orange', name: '中和新蘆線', color: 'orange', hex: '#f8b61c', stations: cfg.OrangeLine },
  BR: { key: 'Brown',  name: '文湖線',     color: 'brown',  hex: '#c48c31', stations: cfg.BrownLine },
  Y:  { key: 'Yellow', name: '環狀線',     color: 'yellow', hex: '#fedb00', stations: cfg.YellowLine },
  A:  { key: 'Airport', name: '機場線',    color: 'purple', hex: '#8246af', stations: cfg.AirportLine },
};
export const LINE_BY_KEY = Object.fromEntries(Object.entries(LINES).map(([code, l]) => [l.key, { code, ...l }]));

export const ALL_STATIONS = [...new Set(Object.values(LINES).flatMap((l) => l.stations))];

// 某站所屬的所有路線代碼
export const linesOfStation = (name) => Object.entries(LINES).filter(([, l]) => l.stations.includes(name)).map(([c]) => c);

const TRANSFER_SEC = 240; // 轉乘步行 + 候車的估計
const FALLBACK_SEC_PER_STOP = 130;
const AIRPORT_SEC_PER_STOP = 250; // 機場線(普通車)站距較長,平均約 4 分鐘

// graph: Map<nodeKey, Array<{to, w, line}>>;nodeKey = `${站名}@${路線代碼}`
const addEdge = (g, a, b, w, line) => {
  if (!g.has(a)) g.set(a, []);
  if (!g.has(b)) g.set(b, []);
  const upsert = (from, to) => {
    const arr = g.get(from);
    const ex = arr.find((e) => e.to === to);
    if (ex) ex.w = Math.min(ex.w, w);
    else arr.push({ to, w, line });
  };
  upsert(a, b);
  upsert(b, a);
};

const addTransfers = (g) => {
  const byName = new Map();
  [...g.keys()].forEach((k) => {
    const [name, line] = k.split('@');
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push([k, line]);
  });
  byName.forEach((nodes) => {
    for (let i = 0; i < nodes.length; i++)
      for (let j = i + 1; j < nodes.length; j++) {
        // 轉乘邊:line 標為 null
        g.get(nodes[i][0]).push({ to: nodes[j][0], w: TRANSFER_SEC, line: null });
        g.get(nodes[j][0]).push({ to: nodes[i][0], w: TRANSFER_SEC, line: null });
      }
  });
};

export const buildGraphFromTdx = (travelTimes) => {
  const g = new Map();
  travelTimes.forEach((route) => {
    (route.TravelTimes || []).forEach((t) => {
      const line = (String(t.FromStationID).match(/^[A-Za-z]+/) || [''])[0].toUpperCase();
      if (!LINES[line]) return;
      const a = `${normName(t.FromStationName?.Zh_tw)}@${line}`;
      const b = `${normName(t.ToStationName?.Zh_tw)}@${line}`;
      addEdge(g, a, b, (t.RunTime || 0) + (t.StopTime || 0), line);
    });
  });
  // 機場線不在北捷(TRTC)的站間時間資料裡,以估計值補上
  lineSegments('A').forEach(([a, b]) => addEdge(g, `${a}@A`, `${b}@A`, AIRPORT_SEC_PER_STOP, 'A'));
  addTransfers(g);
  return g;
};

// 路線上相鄰的站對。中和新蘆線在設定檔是「主線 + 蘆洲支線」串在同一陣列,支線要從三重接出去
export const lineSegments = (code) => {
  const st = LINES[code].stations;
  const pairs = [];
  for (let i = 1; i < st.length; i++) pairs.push([st[i - 1], st[i]]);
  if (code === 'O') {
    const i = st.indexOf('迴龍');
    if (i > 0 && st[i + 1] === '三重國小') {
      pairs.splice(i, 1, ['三重', '三重國小']);
    }
  }
  return pairs;
};

export const buildFallbackGraph = () => {
  const g = new Map();
  Object.keys(LINES).forEach((code) => {
    lineSegments(code).forEach(([a, b]) => addEdge(g, `${a}@${code}`, `${b}@${code}`, code === 'A' ? AIRPORT_SEC_PER_STOP : FALLBACK_SEC_PER_STOP, code));
  });
  addTransfers(g);
  return g;
};

// 單一起點到所有車站的最短時間(秒),回傳 Map<站名, 秒>
export const timesFrom = (g, from) => {
  const dist = new Map();
  const open = [];
  [...g.keys()].filter((k) => k.startsWith(`${from}@`)).forEach((k) => { dist.set(k, 0); open.push(k); });
  const done = new Set();
  while (open.length) {
    open.sort((a, b) => dist.get(a) - dist.get(b));
    const u = open.shift();
    if (done.has(u)) continue;
    done.add(u);
    (g.get(u) || []).forEach((e) => {
      const nd = dist.get(u) + e.w;
      if (nd < (dist.has(e.to) ? dist.get(e.to) : Infinity)) { dist.set(e.to, nd); open.push(e.to); }
    });
  }
  const byStation = new Map();
  dist.forEach((d, k) => {
    const name = k.split('@')[0];
    if (!byStation.has(name) || byStation.get(name) > d) byStation.set(name, d);
  });
  return byStation;
};

let graphCache = null; // { tdx: Graph|null, fallback: Graph }
export const loadGraphs = async () => {
  if (graphCache) return graphCache;
  let tdx = null;
  try {
    const tt = await fetchMetroTravelTimes();
    if (tt.length) tdx = buildGraphFromTdx(tt);
  } catch (e) { console.log('Error fetching MRT travel times:', e); }
  graphCache = { tdx, fallback: buildFallbackGraph() };
  return graphCache;
};

export const graphHasStation = (g, name) => [...g.keys()].some((k) => k.startsWith(`${name}@`));

// Dijkstra(圖很小,用陣列當 priority queue 即可)
export const shortestPath = (g, from, to) => {
  const starts = [...g.keys()].filter((k) => k.startsWith(`${from}@`));
  const dist = new Map();
  const prev = new Map();
  const open = [];
  starts.forEach((s) => { dist.set(s, 0); open.push(s); });
  const done = new Set();
  let best = null;
  while (open.length) {
    open.sort((a, b) => dist.get(a) - dist.get(b));
    const u = open.shift();
    if (done.has(u)) continue;
    done.add(u);
    if (u.startsWith(`${to}@`)) { best = u; break; }
    (g.get(u) || []).forEach((e) => {
      const nd = dist.get(u) + e.w;
      if (nd < (dist.has(e.to) ? dist.get(e.to) : Infinity)) {
        dist.set(e.to, nd);
        prev.set(e.to, { from: u, edge: e });
        open.push(e.to);
      }
    });
  }
  if (!best) return null;

  // 還原路徑 -> 搭乘段 / 轉乘段
  const nodes = [best];
  const edges = [];
  for (let c = best; prev.has(c); c = prev.get(c).from) {
    nodes.unshift(prev.get(c).from);
    edges.unshift(prev.get(c).edge);
  }
  const steps = [];
  const [n0, l0] = nodes[0].split('@');
  let ride = { type: 'ride', line: l0, stations: [n0], sec: 0 };
  for (let i = 1; i < nodes.length; i++) {
    const e = edges[i - 1];
    const [name, line] = nodes[i].split('@');
    if (e.line === null) {
      steps.push(ride);
      steps.push({ type: 'transfer', station: name, from: ride.line, to: line, sec: e.w });
      ride = { type: 'ride', line, stations: [name], sec: 0 };
    } else {
      ride.stations.push(name);
      ride.sec += e.w;
    }
  }
  steps.push(ride);
  return { totalSec: dist.get(best), steps };
};

export const fmtDuration = (sec) => `${Math.max(1, Math.round(sec / 60))} 分鐘`;

export const haversine = ([lat1, lon1], [lat2, lon2]) => {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
};
export const fmtDistance = (m) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);
