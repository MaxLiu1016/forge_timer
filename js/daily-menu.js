// 每日菜單：從 menus/YYYY-MM-DD.json 讀當天的課表，放進一份固定的「今日菜單」課表
//
// 菜單檔由外部（例如每天排程的 Claude）寫進 repo 的 menus/ 資料夾，部署後 App 開啟時抓取。
// 這個模組不碰 DOM，也不碰 localStorage，所以 Node 端的 tools/validate-menu.mjs 可以共用同一套檢查。

export const DAILY_ID = 'w_daily';

// 每份菜單的上限，看日期是星期幾：
//   平日是午休 30 分鐘；週日上健身房，整份 90 分鐘，其中主菜要在 75 分鐘內做完，之後的都是加練。
// 時間都含準備和休息。步驟數在 normalizeMenu 檢查，時間由 tools/validate-menu.mjs 檢查。
const LIMITS = { totalSec: 30 * 60, mainSec: 30 * 60, steps: 30 };
const SUNDAY_LIMITS = { totalSec: 90 * 60, mainSec: 75 * 60, steps: 60 };

const WEEKDAY = ['日', '一', '二', '三', '四', '五', '六'];

/** 裝置本地日期 → 'YYYY-MM-DD'（用本地時間，不用 toISOString，免得台灣早上 8 點前算成前一天） */
export function dateKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const weekdayOf = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).getDay();
};

/** 'YYYY-MM-DD' → '12/22（一）' */
export function shortLabel(key) {
  const [, m, d] = key.split('-').map(Number);
  return `${m}/${d}（${WEEKDAY[weekdayOf(key)]}）`;
}

/** 'YYYY-MM-DD' → 那天菜單的上限 { totalSec, mainSec, steps } */
export const limitsFor = (key) => (weekdayOf(key) === 0 ? SUNDAY_LIMITS : LIMITS);

const int = (v, min, max, name) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new Error(`${name} 必須是 ${min}–${max} 的整數（收到 ${JSON.stringify(v)}）`);
  }
  return n;
};
const str = (v, name, { required = false, max = 200 } = {}) => {
  if (v == null || v === '') {
    if (required) throw new Error(`${name} 不能是空的`);
    return '';
  }
  if (typeof v !== 'string') throw new Error(`${name} 必須是字串`);
  return v.trim().slice(0, max);
};

/**
 * 檢查並正規化菜單檔，不合格就 throw（訊息寫明哪個欄位錯）。
 *
 * MenuFile {
 *   date: 'YYYY-MM-DD'
 *   title: string              例如「下肢爆發 + 膝蓋保養」
 *   workout: {
 *     prepareSec, rounds, roundRestSec, skipLastRest,
 *     exercises: [{ name, desc, workSec, restSec, weighted?, kg?, optional? }]
 *   }
 * }
 */
export function normalizeMenu(raw, { expectDate } = {}) {
  if (!raw || typeof raw !== 'object') throw new Error('菜單檔不是 JSON 物件');
  const date = str(raw.date, 'date', { required: true });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`date 格式要是 YYYY-MM-DD（收到 ${date}）`);
  if (expectDate && date !== expectDate) throw new Error(`date 是 ${date}，但檔名是 ${expectDate}`);

  const w = raw.workout;
  if (!w || typeof w !== 'object') throw new Error('缺少 workout');
  if (!Array.isArray(w.exercises) || !w.exercises.length) throw new Error('workout.exercises 至少要一個動作');
  const { steps } = limitsFor(date);
  if (w.exercises.length > steps) {
    throw new Error(`workout.exercises 最多 ${steps} 個動作（收到 ${w.exercises.length} 個）`);
  }

  return {
    date,
    title: str(raw.title, 'title', { max: 40 }),
    workout: {
      prepareSec: int(w.prepareSec ?? 10, 0, 120, 'workout.prepareSec'),
      rounds: int(w.rounds ?? 1, 1, 10, 'workout.rounds'),
      roundRestSec: int(w.roundRestSec ?? 0, 0, 300, 'workout.roundRestSec'),
      skipLastRest: !!w.skipLastRest,
      exercises: w.exercises.map((e, i) => ({
        name: str(e?.name, `exercises[${i}].name`, { required: true, max: 30 }),
        desc: str(e?.desc, `exercises[${i}].desc`, { max: 120 }),
        workSec: int(e?.workSec, 5, 600, `exercises[${i}].workSec`),
        restSec: int(e?.restSec ?? 0, 0, 300, `exercises[${i}].restSec`),
        ...weightFields(e, i),
        ...(e?.optional === true ? { optional: true } : {}),   // 加練
      })),
    },
  };
}

// 有負重的動作：weighted: true，kg 是建議重量（可省略，例如捲腹機自己調）
function weightFields(e, i) {
  if (e?.kg != null && !e.weighted) throw new Error(`exercises[${i}] 有 kg 就要加 weighted: true`);
  if (!e?.weighted) return {};
  if (e.kg == null) return { weighted: true };
  const kg = Number(e.kg);
  if (!Number.isFinite(kg) || kg <= 0 || kg > 200) throw new Error(`exercises[${i}].kg 必須是 0–200 的數字`);
  return { weighted: true, kg };
}

/** 把菜單轉成 App 的 Workout（id 固定，每天覆蓋同一份，不會越堆越多） */
export function menuToWorkout(menu, uid) {
  const label = shortLabel(menu.date);
  return {
    id: DAILY_ID,
    name: menu.title ? `今日菜單 ${label} · ${menu.title}` : `今日菜單 ${label}`,
    menuDate: menu.date,
    menuSrc: JSON.stringify(menu),   // 記下套用時的菜單內容，之後檔案有改就知道要更新
    ...menu.workout,
    exercises: menu.workout.exercises.map((e) => ({ id: uid(), ...e })),
  };
}

/**
 * 抓某天的菜單。回傳 null 代表那天沒有菜單（404，例如週末），其他錯誤會 throw。
 * no-store：菜單是每天推上去的，不能被 HTTP 快取吃到舊的；離線備援交給 sw.js。
 */
export async function fetchMenu(key) {
  const res = await fetch(`menus/${key}.json`, { cache: 'no-store' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return normalizeMenu(await res.json(), { expectDate: key });
}
