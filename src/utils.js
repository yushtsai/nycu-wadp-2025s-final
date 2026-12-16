import axios from 'axios';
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

const loadAirportTimetable = async (name) => {
    if (airportTimetableCache[name]) return airportTimetableCache[name];
    const filter = encodeURIComponent(`StationName/Zh_tw eq '${name}'`);
    const list = await tdxGet(`https://tdx.transportdata.tw/api/basic/v2/Rail/Metro/StationTimeTable/TYMC?%24filter=${filter}&%24format=JSON`);
    airportTimetableCache[name] = Array.isArray(list) ? list : [];
    return airportTimetableCache[name];
};

// 回傳接下來的班次:[{ DestinationName, ClockTime, Minutes, Scheduled: true }],每個方向最多 perDest 班
export const fetchAirportSchedule = async (name, perDest = 2) => {
    const tables = await loadAirportTimetable(name);
    const today = dayKeys[new Date().getDay()];
    const now = new Date();
    const nowMin = minutesOf(`${now.getHours()}:${now.getMinutes()}`);
    const byDest = {};
    tables
        .filter((t) => !t.ServiceDay || t.ServiceDay[today] === undefined || t.ServiceDay[today] === true || t.ServiceDay[today] === 1)
        .forEach((t) => (t.Timetables || []).forEach((tt) => {
            const time = (tt.DepartureTime || tt.ArrivalTime || '').slice(0, 5);
            if (!time) return;
            const dest = tt.DestinationStationName?.Zh_tw || tt.DestinationStaionName?.Zh_tw || '';
            const diff = minutesOf(time) - nowMin;
            if (diff < 0) return;
            (byDest[dest] = byDest[dest] || []).push({ DestinationName: dest, ClockTime: time, Minutes: diff, Scheduled: true });
        }));
    return Object.values(byDest)
        .flatMap((arr) => arr.sort((a, b) => a.Minutes - b.Minutes).slice(0, perDest))
        .sort((a, b) => a.Minutes - b.Minutes);
};

const fetchAirportRealtime = async (name, setRealTimeData) => {
    try {
        setRealTimeData(await fetchAirportSchedule(name));
    } catch (error) {
        console.log('Error fetching airport timetable:', error);
        setRealTimeData([]);
    }
};

export const fetchRealtimeData = (value, setRealTimeData) => {
    if (!value) return;
    if (isAirportOnly(value)) { fetchAirportRealtime(value, setRealTimeData); return; }
    axios.get(`${api_url}/api/metro/${encodeURIComponent(value)}`)
        .then(response => {
            setRealTimeData(Array.isArray(response.data) ? response.data : []);
        })
        .catch(error => {
            console.log('Error fetching data:', error);
        });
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
let cachedAuth = null;
let cachedAuthAt = 0;

const getCachedAuth = async () => {
    // TDX token 有效期約 1 天,快取 30 分鐘即可
    if (cachedAuth && Date.now() - cachedAuthAt < 30 * 60 * 1000) return cachedAuth;
    cachedAuth = await getToken();
    cachedAuthAt = Date.now();
    return cachedAuth;
};

export const fetchBusDetail = async (busNumber, city = 'NewTaipei') => {
    const auth = await getCachedAuth();
    const name = encodeURIComponent(busNumber);
    const get = (path) =>
        axios.get(`${TDX_BUS}/${path}/City/${city}/${name}?%24format=JSON`, auth).then((r) => r.data);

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
const tdxGet = async (url) => {
    const auth = await getCachedAuth();
    const r = await axios.get(url, auth);
    return r.data;
};
const safeArr = (p) => p.then((d) => (Array.isArray(d) ? d : [])).catch(() => []);

export const fetchBusExtra = async (busNumber, city = 'NewTaipei') => {
    const name = encodeURIComponent(busNumber);
    const [schedule, news] = await Promise.all([
        safeArr(tdxGet(`${TDX_BUS}/Schedule/City/${city}/${name}?%24format=JSON`)),
        safeArr(tdxGet(`${TDX_BUS}/News/City/${city}?%24top=100&%24format=JSON`)),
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
        tdxGet(`${TDX_BUS}/Vehicle/City/${city}?%24filter=${encodeURIComponent(`PlateNumb eq '${plate}'`)}&%24format=JSON`)
    );
    return list[0] || null;
};

export const fetchRouteETA = async (busNumber, city = 'NewTaipei') => {
    const list = await safeArr(
        tdxGet(`${TDX_BUS}/EstimatedTimeOfArrival/City/${city}/${encodeURIComponent(busNumber)}?%24format=JSON`)
    );
    return list.filter((r) => r.RouteName?.Zh_tw === busNumber);
};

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
export const fetchMetroStationPositions = async () => {
    try {
        const cached = JSON.parse(localStorage.getItem('mrtStationPos'));
        if (cached && Object.keys(cached).length > 50) return cached;
    } catch (e) { /* ignore */ }
    const list = await safeArr(tdxGet('https://tdx.transportdata.tw/api/basic/v2/Rail/Metro/Station/TRTC?%24format=JSON'));
    const map = {};
    list.forEach((s) => {
        const n = normName(s.StationName?.Zh_tw);
        const p = s.StationPosition;
        if (n && p && !map[n]) map[n] = [p.PositionLat, p.PositionLon];
    });
    if (Object.keys(map).length > 50) localStorage.setItem('mrtStationPos', JSON.stringify(map));
    return map;
};
