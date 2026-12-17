import axios from 'axios';
import STATION_POS from './mrtStationPos.json';
import * as stationConfigs from "./stationsConfig.js"

const api_url = process.env.REACT_APP_API_URL;
// 只在機場線的車站(不與北捷共站):後端只有北捷資料,改用 TDX 桃園機場捷運(TYMC)的固定時刻表
export const isAirportOnly = (name) =>
    stationConfigs.AirportLine.includes(name) &&
    ![stationConfigs.BlueLine, stationConfigs.RedLine, stationConfigs.GreenLine, stationConfigs.OrangeLine,
      stationConfigs.BrownLine, stationConfigs.YellowLine].some((l) => l.includes(name));

// 機場線有固定時刻表:抓一次車站時刻表並快取,之後只在本地算出「接下來的班次」
const airportTimetableCache = {};
const dayKeys = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const minutesOf = (hhmm) => {
    const [h, m] = String(hhmm).split(':').map(Number);
    const v = h * 60 + m;
    return v < 240 ? v + 1440 : v; // 凌晨 4 點前算作前一個營運日的延續
};

const loadAirportTimetable = async (name, op = 'TYMC') => {
    const key = op + name;
    if (airportTimetableCache[key]) return airportTimetableCache[key];
    // TDX 站名有的帶「站」(林口站)、有的不帶(台北車站),兩種都比對
    const filter = encodeURIComponent(`StationName/Zh_tw eq '${name}' or StationName/Zh_tw eq '${name}站'`);
    const list = await tdxGet(`https://tdx.transportdata.tw/api/basic/v2/Rail/Metro/StationTimeTable/${op}?%24filter=${filter}&%24format=JSON`, 600000);
    if (!Array.isArray(list)) throw new Error('timetable unavailable');
    airportTimetableCache[key] = list;
    return list;
};

// 回傳接下來的班次:[{ DestinationName, ClockTime, Minutes, Scheduled: true }],每個方向最多 perDest 班
export const AIRPORT_PREVIEW_MINUTES = 30; // 機捷卡片預覽只顯示 30 分鐘內的班次
export const fetchAirportSchedule = async (name, perDest = 2, op = 'TYMC') => {
    const tables = await loadAirportTimetable(name, op);
    const today = dayKeys[new Date().getDay()];
    const now = new Date();
    const nowMin = minutesOf(`${now.getHours()}:${now.getMinutes()}`);
    const byDest = {};
    tables
        .filter((t) => !t.ServiceDay || t.ServiceDay[today] === undefined || t.ServiceDay[today] === true || t.ServiceDay[today] === 1)
        .forEach((t) => (t.Timetables || []).forEach((tt) => {
            const time = (tt.DepartureTime || tt.ArrivalTime || '').slice(0, 5);
            if (!time) return;
            const dest = tt.DestinationStationName?.Zh_tw || tt.DestinationStaionName?.Zh_tw || t.DestinationStationName?.Zh_tw || '';
            const diff = minutesOf(time) - nowMin;
            if (diff < 0) return;
            if (op === 'TYMC' && diff > AIRPORT_PREVIEW_MINUTES) return;
            const express = tt.TrainType === 2; // TDX:1 普通車 / 2 直達車
            const k = dest + (express ? '|E' : '|N');
            (byDest[k] = byDest[k] || []).push({ DestinationName: dest, ClockTime: time, Minutes: diff, Scheduled: true, Express: op === 'TYMC' ? express : undefined });
        }));
    return Object.values(byDest)
        .flatMap((arr) => arr.sort((a, b) => a.Minutes - b.Minutes).slice(0, perDest))
        .sort((a, b) => a.Minutes - b.Minutes);
};

// 整天時刻表:依終點站分組,每班標出是否已過、距離現在幾分鐘
export const fetchFullDaySchedule = async (name, op = 'TYMC') => {
    const tables = await loadAirportTimetable(name, op);
    const today = dayKeys[new Date().getDay()];
    const now = new Date();
    const nowMin = minutesOf(`${now.getHours()}:${now.getMinutes()}`);
    const byDest = {};
    tables
        .filter((t) => !t.ServiceDay || t.ServiceDay[today] === undefined || t.ServiceDay[today] === true || t.ServiceDay[today] === 1)
        .forEach((t) => (t.Timetables || []).forEach((tt) => {
            const time = (tt.DepartureTime || tt.ArrivalTime || '').slice(0, 5);
            if (!time) return;
            const dest = tt.DestinationStationName?.Zh_tw || tt.DestinationStaionName?.Zh_tw || t.DestinationStationName?.Zh_tw || '';
            const m = minutesOf(time);
            (byDest[dest] = byDest[dest] || []).push({ time, minutes: m - nowMin, past: m < nowMin, express: tt.TrainType === 2 });
        }));
    return Object.entries(byDest).map(([dest, times]) => ({
        dest,
        times: times
            .sort((a, b) => minutesOf(a.time) - minutesOf(b.time))
            .filter((t, i, arr) => i === 0 || t.time !== arr[i - 1].time || t.express !== arr[i - 1].express),
    }));
};

const fetchAirportRealtime = async (name, setRealTimeData) => {
    try {
        setRealTimeData(await fetchAirportSchedule(name));
    } catch (error) {
        console.log('Error fetching airport timetable:', error);
        setRealTimeData([]);
    }
};

// 後端查不到的站(站名含「/」):改用 TDX 北捷時刻表,顯示接下來的班次
const BACKEND_ALIAS = { '台北101/世貿': '101' };
export const isSlashStation = (name) => String(name || '').includes('/');
const fetchTrtcTimetable = async (name, setRealTimeData) => {
    try {
        setRealTimeData(await fetchAirportSchedule(normName(name), 2, 'TRTC'));
    } catch (e) {
        console.log('Error fetching timetable:', e);
        setRealTimeData([]);
    }
};

export const fetchRealtimeData = async (value, setRealTimeData) => {
    if (!value) return;
    if (isAirportOnly(value)) { fetchAirportRealtime(value, setRealTimeData); return; }
    const get = async (name) => {
        const r = await axios.get(`${api_url}/api/metro/${encodeURIComponent(name)}`);
        return Array.isArray(r.data) ? r.data : [];
    };
    try {
        let data = [];
        try { data = await get(value); } catch (e) { /* 舊後端:站名含「/」會 404 */ }
        // 舊後端只認別名 101
        if (data.length === 0 && BACKEND_ALIAS[value]) {
            try { data = await get(BACKEND_ALIAS[value]); } catch (e) { /* ignore */ }
        }
        // 還是沒有:含「/」的站改用 TDX 時刻表
        if (data.length === 0 && isSlashStation(value)) { fetchTrtcTimetable(value, setRealTimeData); return; }
        setRealTimeData(data);
    } catch (error) {
        console.log('Error fetching data:', error);
    }
};



const getToken = async () => {
    const clientId = process.env.REACT_APP_CLIENT_ID;
    const clientSecret = process.env.REACT_APP_CLIENT_SECRET;

    const data = new URLSearchParams();
    data.append('grant_type', 'client_credentials');
    data.append('client_id', clientId);
    data.append('client_secret', clientSecret);
    
    // console.log("data:",clientId,clientId);
    try {
        const response = await axios.post(
            'https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token',
            data,
            {
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                },
            }
        );

        const token = response.data.access_token;
        return {
            headers: {
                'Authorization': `Bearer ${token}`,
                'Accept': 'application/json',
            },
        };
    } catch (error) {
        console.error('Error fetching token:', error);
        throw error;
    }
};



export const fetchBusData = async (busNumber, setRealTimeData) => {
    if (!busNumber) return;

    try {
        const tokenHeaders = await getToken();
        const response = await axios.get(
            `https://tdx.transportdata.tw/api/basic/v2/Bus/EstimatedTimeOfArrival/City/NewTaipei/${busNumber}?%24top=100&%24format=JSON`,
            tokenHeaders
        );
        setRealTimeData(response.data);
    } catch (error) {
        console.log('Error fetching data:', error);
    }
};

export const fetchBusInfo = (busNumber, setBusInfo) => {
    if (!busNumber) return;
    axios.get(`https://tdx.transportdata.tw/api/basic/v2/Bus/EstimatedTimeOfArrival/City/NewTaipei/${busNumber}?%24top=100&%24format=JSON`)
        .then(response => {
            setBusInfo(response.data[4].StopName.Zh_tw);
            
        })
        .catch(error => {
            console.log('Error fetching data:', error);
        });
};

export const findStationRoute = (stationName) => {
    if (stationConfigs.BlueLine.includes(stationName)) {
        return "Blue"
    }
    else if (stationConfigs.RedLine.includes(stationName)) {
        return "Red";
    }
    else if (stationConfigs.GreenLine.includes(stationName)) {
        return "Green";
    }
    else if (stationConfigs.OrangeLine.includes(stationName)) {
        return "Orange";
    }
    else if (stationConfigs.BrownLine.includes(stationName)) {
        return "Brown";
    } else if (stationConfigs.BrownLine.includes(stationName)) {
        return "Brown";
    }
    else if (stationConfigs.YellowLine.includes(stationName)) {
        return "Yellow";
    }
    else if (stationConfigs.AirportLine.includes(stationName)) {
        return "Airport";
    }
}

export const requestLocationPermission = (handleStationChange, handleRouteChange, setlocation, location) => {
    if ("geolocation" in navigator) {
        navigator.geolocation.getCurrentPosition(
            (position) => {
                const currentLoc = `${position.coords.latitude},${position.coords.longitude}`;
                setlocation(currentLoc);
                localStorage.setItem('location', currentLoc);
                axios.get(`${api_url}/api/location/${encodeURIComponent(currentLoc)}`)
                    .then(response => {
                        handleStationChange(response.data);
                        handleRouteChange(findStationRoute(response.data));
                    })
                    .catch(error => {
                        console.log('Error fetching data:', error);
                    });
            },
            (error) => {
                console.error("Error obtaining location: ", error.message);
            },
            {
                enableHighAccuracy: true,
                timeout: 5000,
                maximumAge: 0
            }
        );
    } else {
        alert("Geolocation is not supported by this browser.");
    }
};

// ---- Bus detail (route info, stop order, ETA, live vehicles) ----
const TDX_BUS = 'https://tdx.transportdata.tw/api/basic/v2/Bus';
// 公路客運(InterCity)沒有縣市,網址是 /InterCity/ 而非 /City/{city}/
const cityPath = (city) => (city === 'InterCity' ? 'InterCity' : `City/${city}`);
let cachedAuth = null;
let cachedAuthAt = 0;

let authPromise = null;
const getCachedAuth = async () => {
    // TDX token 有效期約 1 天,快取 30 分鐘即可;同時多個請求共用同一次取得
    if (cachedAuth && Date.now() - cachedAuthAt < 30 * 60 * 1000) return cachedAuth;
    if (!authPromise) {
        authPromise = getToken()
            .then((a) => { cachedAuth = a; cachedAuthAt = Date.now(); return a; })
            .finally(() => { authPromise = null; });
    }
    return authPromise;
};

export const fetchBusDetail = async (busNumber, city = 'NewTaipei') => {
    const name = encodeURIComponent(busNumber);
    const get = (path) => tdxGet(`${TDX_BUS}/${path}/${cityPath(city)}/${name}?%24format=JSON`);

    const [route, stopOfRoute, eta, near, live] = await Promise.allSettled([
        get('Route'),
        get('StopOfRoute'),
        get('EstimatedTimeOfArrival'),
        get('RealTimeNearStop'),
        get('RealTimeByFrequency'),
    ]);
    const val = (r) => (r.status === 'fulfilled' && Array.isArray(r.value) ? r.value : []);
    return {
        route: val(route).find((r) => r.RouteName?.Zh_tw === busNumber) || val(route)[0] || null,
        stopOfRoute: val(stopOfRoute).filter((r) => r.RouteName?.Zh_tw === busNumber),
        eta: val(eta).filter((r) => r.RouteName?.Zh_tw === busNumber),
        near: val(near).filter((r) => r.RouteName?.Zh_tw === busNumber),
        live: val(live).filter((r) => r.RouteName?.Zh_tw === busNumber),
    };
};

// ---- Bus extras: schedule / news / vehicle / nearby / favorites ETA ----
// TDX 有呼叫頻率限制:請求排隊、間隔 250ms,被限流(429)時退避重試,並短暫快取相同網址
let tdxChain = Promise.resolve();
let tdxLast = 0;
const tdxCache = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tdxGet = (url, ttl = 8000) => {
    const hit = tdxCache.get(url);
    if (hit && Date.now() - hit.t < ttl) return hit.p;
    const p = new Promise((resolve, reject) => {
        tdxChain = tdxChain.then(async () => {
            for (let i = 0; i < 4; i++) {
                const wait = tdxLast + 250 - Date.now();
                if (wait > 0) await sleep(wait);
                tdxLast = Date.now();
                try {
                    const auth = await getCachedAuth();
                    const r = await axios.get(url, auth);
                    if (r.data && !Array.isArray(r.data) && /rate limit/i.test(String(r.data.message))) {
                        throw Object.assign(new Error("rate limit"), { response: { status: 429 } });
                    }
                    return resolve(r.data);
                } catch (e) {
                    if (e?.response?.status === 429 && i < 3) { await sleep(1500 * (i + 1)); continue; }
                    return reject(e);
                }
            }
        });
    });
    tdxCache.set(url, { t: Date.now(), p });
    p.catch(() => tdxCache.delete(url));
    return p;
};
const safeArr = (p) => p.then((d) => (Array.isArray(d) ? d : [])).catch(() => []);

export const fetchBusExtra = async (busNumber, city = 'NewTaipei') => {
    const name = encodeURIComponent(busNumber);
    const [schedule, news] = await Promise.all([
        safeArr(tdxGet(`${TDX_BUS}/Schedule/${cityPath(city)}/${name}?%24format=JSON`)),
        safeArr(tdxGet(`${TDX_BUS}/News/${cityPath(city)}?%24top=100&%24format=JSON`)),
    ]);
    const hit = (n) => {
        const text = `${n.Title || ''}${n.Description || ''}`;
        const byRoute = (n.RouteList || n.Routes || []).some?.((r) => (r.RouteName?.Zh_tw || r.RouteName) === busNumber);
        return byRoute || text.includes(busNumber);
    };
    return {
        schedule: schedule.filter((s) => s.RouteName?.Zh_tw === busNumber),
        news: news.filter(hit).slice(0, 5),
    };
};

export const fetchBusVehicle = async (plate, city = 'NewTaipei') => {
    const list = await safeArr(
        tdxGet(`${TDX_BUS}/Vehicle/${cityPath(city)}?%24filter=${encodeURIComponent(`PlateNumb eq '${plate}'`)}&%24format=JSON`)
    );
    return list[0] || null;
};

export const fetchRouteETA = async (busNumber, city = 'NewTaipei') => {
    const list = await safeArr(
        tdxGet(`${TDX_BUS}/EstimatedTimeOfArrival/${cityPath(city)}/${encodeURIComponent(busNumber)}?%24format=JSON`)
    );
    return list.filter((r) => r.RouteName?.Zh_tw === busNumber);
};

// 某站牌(StationID)上所有路線的預估到站
export const fetchStationETA = async (stationId, city = 'Taipei') =>
    safeArr(tdxGet(`https://tdx.transportdata.tw/api/advanced/v2/Bus/EstimatedTimeOfArrival/City/${city}/PassThrough/Station/${stationId}?%24format=JSON`));

export const fetchNearbyStations = async (lat, lon, radius = 500) => {
    const url = `https://tdx.transportdata.tw/api/advanced/v2/Bus/Station/NearBy?%24spatialFilter=nearby(${lat},${lon},${radius})&%24format=JSON`;
    return safeArr(tdxGet(url));
};

// ---- MRT: travel time graph & station positions (TRTC) ----
export const normName = (s) => (s || '').replace(/臺/g, '台').trim();

export const fetchMetroTravelTimes = async () => {
    const d = await tdxGet('https://tdx.transportdata.tw/api/basic/v2/Rail/Metro/S2STravelTime/TRTC?%24format=JSON');
    return Array.isArray(d) ? d : [];
};

// 站名 -> [lat, lon];站點位置固定,快取在 localStorage
// 站點位置固定不變,直接使用內建資料(避免首頁每次都呼叫 TDX 而被限流)
export const fetchMetroStationPositions = async () => STATION_POS;


// ---- API 狀態檢查用(直接送出請求,不走排隊/重試,才能如實呈現限流等狀況) ----
export const tdxProbe = async (url) => {
    const auth = await getCachedAuth();
    const r = await axios.get(url, { ...auth, timeout: 10000 });
    return r.data;
};
export const forceTdxToken = async () => {
    cachedAuth = null; // 強制重新取得 token
    return getCachedAuth();
};

// 某城市的全部公車路線(搜尋用):只取名稱與起訖站,存在 localStorage 一天
export const fetchBusRouteList = async (city) => {
    const key = `busRoutes:${city}`;
    try {
        const c = JSON.parse(localStorage.getItem(key));
        if (c && Date.now() - c.t < 24 * 3600 * 1000 && Array.isArray(c.list) && c.list.length) return c.list;
    } catch { /* ignore */ }
    const url = `${TDX_BUS}/Route/${cityPath(city)}?%24select=RouteName,DepartureStopNameZh,DestinationStopNameZh&%24format=JSON`;
    const res = await tdxGet(url, 600000);
    const seen = new Set();
    const list = (Array.isArray(res) ? res : [])
        .map((r) => ({ name: r.RouteName?.Zh_tw, from: r.DepartureStopNameZh || '', to: r.DestinationStopNameZh || '' }))
        .filter((r) => r.name && !seen.has(r.name) && seen.add(r.name));
    if (list.length) { try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), list })); } catch { /* quota */ } }
    return list;
};
