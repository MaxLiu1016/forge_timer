// 負重紀錄：每個動作每天記一筆公斤數，存在這台裝置的 localStorage
//
// 結構：{ 'YYYY-MM-DD': { '動作名稱': 12.5, ... }, ... }
// 同一天同一個動作只留最後一次填的數字（每日菜單會把同一個動作排好幾輪，記一筆就夠看進步）。

const KEY = 'forge.loads.v1';

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    const obj = raw ? JSON.parse(raw) : {};
    return obj && typeof obj === 'object' ? obj : {};
  } catch {
    return {};
  }
}

let data = read();
const listeners = [];
const save = () => {
  localStorage.setItem(KEY, JSON.stringify(data));
  listeners.forEach((fn) => fn());
};

/** 把輸入框的字串轉成公斤數；空白或不合理就回 null */
export function parseKg(v) {
  if (v === '' || v == null) return null;
  const n = Math.round(Number(v) * 10) / 10;
  return Number.isFinite(n) && n > 0 && n <= 500 ? n : null;
}

export const loads = {
  get(date, name) {
    return data[date]?.[name] ?? null;
  },

  set(date, name, kg) {
    if (kg == null) {
      if (data[date]) {
        delete data[date][name];
        if (!Object.keys(data[date]).length) delete data[date];
      }
    } else {
      (data[date] ||= {})[name] = kg;
    }
    save();
  },

  /** 這個動作最近一次記的公斤數 */
  last(name) {
    const dates = Object.keys(data).sort().reverse();
    for (const d of dates) if (data[d][name] != null) return data[d][name];
    return null;
  },

  /** [{ name, entries: [{ date, kg }] }]，每個動作的紀錄新到舊，動作依最近一次紀錄排序 */
  history() {
    const byName = new Map();
    Object.keys(data).sort().reverse().forEach((d) => {
      Object.entries(data[d]).forEach(([name, kg]) => {
        if (!byName.has(name)) byName.set(name, []);
        byName.get(name).push({ date: d, kg });
      });
    });
    return [...byName.entries()].map(([name, entries]) => ({ name, entries }));
  },

  exportText() {
    return JSON.stringify({ app: 'forge_timer', unit: 'kg', exportedAt: new Date().toISOString(), log: data }, null, 2);
  },

  /** 紀錄有變動時通知（自動同步用） */
  onChange(fn) {
    listeners.push(fn);
  },

  reload() {
    data = read();
  },
};
