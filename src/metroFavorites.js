import { useState, useEffect, useRef } from 'react';

const API = process.env.REACT_APP_USER_API_URL;
const LOCAL_KEY = 'mrtLocalFavs';

const readLocal = () => {
  try {
    const v = JSON.parse(localStorage.getItem(LOCAL_KEY));
    return Array.isArray(v) ? v : [];
  } catch (e) { return []; }
};

let stationIdMap = null; // 站名 -> 後端站牌 id
const findId = async (name) => {
  if (!stationIdMap) {
    const routes = await fetch(`${API}/routes`).then((r) => r.json());
    const map = {};
    (Array.isArray(routes) ? routes : []).forEach((rt) =>
      (rt.stations || []).forEach((s) => { if (!(s.name in map)) map[s.name] = s.id; }));
    stationIdMap = map;
  }
  return stationIdMap[name];
};

const fetchRemote = async (userId) => {
  const d = await fetch(`${API}/users/${userId}/favorites`).then((r) => r.json());
  return Array.isArray(d) ? d : [];
};

/**
 * 捷運收藏:
 * - 未登入:存在 localStorage
 * - 已登入:透過後端 CRUD(GET/POST/DELETE);登入時會把本機收藏同步上去
 */
export function useMetroFavorites(user) {
  const userId = user ? localStorage.getItem('userId') : null;
  const [local, setLocal] = useState(readLocal);
  const [remote, setRemote] = useState([]); // [{ id, name }]
  const syncing = useRef(false);

  const saveLocal = (next) => { localStorage.setItem(LOCAL_KEY, JSON.stringify(next)); setLocal(next); };

  useEffect(() => {
    if (!userId || !API) { setRemote([]); return; }
    let alive = true;
    (async () => {
      try {
        let list = await fetchRemote(userId);
        // 把未登入時收藏的站同步進後端
        const pending = readLocal().filter((n) => !list.some((f) => f.name === n));
        const keep = []; // 後端不認得的站(例如機場線專屬站)留在本機
        if (pending.length && !syncing.current) {
          syncing.current = true;
          for (const n of pending) {
            const id = await findId(n);
            if (id !== undefined) await fetch(`${API}/users/${userId}/favorites/${id}`, { method: 'POST' });
            else keep.push(n);
          }
          syncing.current = false;
          list = await fetchRemote(userId);
        }
        const remain = readLocal().filter((n) => keep.includes(n));
        if (remain.length !== readLocal().length) saveLocal(remain);
        if (alive) setRemote(list);
      } catch (e) { syncing.current = false; }
    })();
    return () => { alive = false; };
  }, [userId]);

  // 已登入:後端收藏 + 後端不支援的站(存本機)
  const names = userId ? [...new Set([...remote.map((f) => f.name), ...local])] : local;
  const isFav = (name) => names.includes(name);

  const toggle = async (name) => {
    if (!userId) {
      saveLocal(local.includes(name) ? local.filter((n) => n !== name) : [...local, name]);
      return;
    }
    if (local.includes(name)) { saveLocal(local.filter((n) => n !== name)); return; }
    try {
      const existing = remote.find((f) => f.name === name);
      if (existing) {
        const res = await fetch(`${API}/users/${userId}/favorites/${existing.id}`, { method: 'DELETE' });
        if (!res.ok) throw new Error('delete failed');
        setRemote(remote.filter((f) => f.id !== existing.id));
      } else {
        const id = await findId(name);
        if (id === undefined) { saveLocal([...local, name]); return; } // 後端沒有這個站:改存本機
        const res = await fetch(`${API}/users/${userId}/favorites/${id}`, { method: 'POST' });
        if (!res.ok) throw new Error('add failed');
        setRemote([...remote, { id, name }]);
      }
    } catch (e) {
      alert('操作失敗,請稍後再試');
    }
  };

  return { names, isFav, toggle, loggedIn: !!userId };
}
