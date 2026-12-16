import { useState, useEffect } from 'react';

// 跟 useState 一樣,但會存進 localStorage,重新整理後仍會保留
export default function usePersistentState(key, initial, storage = 'localStorage') {
  const [value, setValue] = useState(() => {
    try {
      const raw = window[storage].getItem(key);
      if (raw !== null) return JSON.parse(raw);
    } catch (e) { /* ignore */ }
    return typeof initial === 'function' ? initial() : initial;
  });
  useEffect(() => {
    try { window[storage].setItem(key, JSON.stringify(value)); } catch (e) { /* ignore */ }
  }, [key, value, storage]);
  return [value, setValue];
}
