// 資料層：課表 / 設定的讀寫（localStorage）
const KEY_DATA = 'forge.data.v1';
const KEY_PREFS = 'forge.prefs.v1';

const uid = () => Math.random().toString(36).slice(2, 10);

/**
 * Workout {
 *   id, name,
 *   prepareSec        開始前準備秒數
 *   rounds            整份動作清單重複幾輪
 *   roundRestSec      每輪之間的休息秒數
 *   skipLastRest      最後一個動作後是否略過休息
 *   exercises: [{ id, name, desc, workSec, restSec }]
 * }
 */
function defaultData() {
  return {
    activeId: 'w_classic',
    workouts: [
      {
        id: 'w_classic',
        name: '經典 Tabata',
        prepareSec: 10,
        rounds: 8,
        roundRestSec: 0,
        skipLastRest: false,
        exercises: [
          { id: uid(), name: '全力衝刺', desc: '20 秒全力，維持動作品質', workSec: 20, restSec: 10 },
        ],
      },
      {
        id: 'w_hiit',
        name: '全身 HIIT 循環',
        prepareSec: 15,
        rounds: 3,
        roundRestSec: 60,
        skipLastRest: true,
        exercises: [
          { id: uid(), name: '波比跳', desc: '下蹲—撐地—跳起，核心收緊', workSec: 40, restSec: 20 },
          { id: uid(), name: '深蹲', desc: '膝蓋對齊腳尖，臀部向後坐', workSec: 40, restSec: 20 },
          { id: uid(), name: '登山者', desc: '肩膀在手腕正上方，收緊腹部', workSec: 40, restSec: 20 },
          { id: uid(), name: '棒式', desc: '身體成一直線，不要塌腰', workSec: 40, restSec: 20 },
        ],
      },
    ],
  };
}

// 後來才加進 App 的固定課表。手機上早就有資料，光寫在 defaultData 不會出現，
// 所以開 App 時補進清單最後面。補過的 id 記在 data.seeded，只補一次：
// 之後改名、改內容或刪掉都不會再動它，每日菜單（w_daily）也不會碰到它。
const HOME_ID = 'w_home10';
const FIXED = {
  [HOME_ID]: () => ({
    id: HOME_ID,
    name: '居家 10 分鐘',
    prepareSec: 15,
    rounds: 3,
    roundRestSec: 60,
    skipLastRest: true,
    exercises: [
      { id: uid(), name: '伏地挺身', desc: '身體成一直線，胸口貼近地面', workSec: 30, restSec: 15 },
      { id: uid(), name: '彈力帶左右拉開', desc: '手臂伸直，拉到帶子碰胸口，慢慢放回', workSec: 30, restSec: 15 },
      // 左右分成兩段、中間不休息，換腳時才會有提示音
      { id: uid(), name: '臀帶側開（左腳）', desc: '臀帶套膝上，扶牆，左腳往旁邊開', workSec: 15, restSec: 0 },
      { id: uid(), name: '臀帶側開（右腳）', desc: '換右腳開，左膝微彎，身體不歪', workSec: 15, restSec: 0 },
    ],
  }),
};

/** 把還沒補過的固定課表加到最後面；有補才回 true。不動其他課表、順序和使用中的那份 */
function addFixed(data) {
  const seeded = Array.isArray(data.seeded) ? data.seeded : [];
  const missing = Object.keys(FIXED).filter((id) => !seeded.includes(id));
  if (!missing.length) return false;
  missing.forEach((id) => {
    if (!data.workouts.some((w) => w.id === id)) data.workouts.push(FIXED[id]());
  });
  data.seeded = [...seeded, ...missing];
  return true;
}

function defaultPrefs() {
  return {
    sound: true,        // 嗶聲提示
    volume: 80,         // 嗶聲音量 0-100
    vibrate: true,      // 震動提示
    voice: false,       // 語音報動作名稱
    headsetKeys: false, // 耳機按鍵控制（會佔用系統播放器，預設關）
    keepAwake: true,    // 螢幕恆亮
    dailyMenu: true,    // 開 App 時自動載入當天的 menus/YYYY-MM-DD.json
    theme: 'dark',
  };
}

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback();
    return { ...fallback(), ...JSON.parse(raw) };
  } catch {
    return fallback();
  }
}

export const store = {
  data: read(KEY_DATA, defaultData),
  prefs: read(KEY_PREFS, defaultPrefs),

  saveData() {
    localStorage.setItem(KEY_DATA, JSON.stringify(this.data));
  },
  savePrefs() {
    localStorage.setItem(KEY_PREFS, JSON.stringify(this.prefs));
  },

  activeWorkout() {
    return this.data.workouts.find((w) => w.id === this.data.activeId) || this.data.workouts[0];
  },
  setActive(id) {
    this.data.activeId = id;
    this.saveData();
  },
  addWorkout() {
    const w = {
      id: 'w_' + uid(),
      name: '新課表',
      prepareSec: 10,
      rounds: 1,
      roundRestSec: 30,
      skipLastRest: true,
      exercises: [{ id: uid(), name: '動作 1', desc: '', workSec: 30, restSec: 15 }],
    };
    this.data.workouts.push(w);
    this.data.activeId = w.id;
    this.saveData();
    return w;
  },
  duplicateWorkout(id) {
    const src = this.data.workouts.find((w) => w.id === id);
    if (!src) return null;
    const copy = structuredClone(src);
    copy.id = 'w_' + uid();
    copy.name = src.name + ' 複本';
    copy.exercises.forEach((e) => (e.id = uid()));
    this.data.workouts.push(copy);
    this.data.activeId = copy.id;
    this.saveData();
    return copy;
  },
  removeWorkout(id) {
    if (this.data.workouts.length <= 1) return false;
    this.data.workouts = this.data.workouts.filter((w) => w.id !== id);
    if (this.data.activeId === id) this.data.activeId = this.data.workouts[0].id;
    this.saveData();
    return true;
  },
  // 依 id 取代既有課表（保留原本位置），沒有就放到最前面
  upsertWorkout(w) {
    const i = this.data.workouts.findIndex((x) => x.id === w.id);
    if (i >= 0) this.data.workouts[i] = w;
    else this.data.workouts.unshift(w);
    this.saveData();
  },
  moveWorkout(from, to) {
    const list = this.data.workouts;
    if (from === to || to < 0 || to >= list.length || from < 0 || from >= list.length) return;
    const [item] = list.splice(from, 1);
    list.splice(to, 0, item);
    this.saveData();
  },
  addExercise(workout) {
    const last = workout.exercises[workout.exercises.length - 1];
    workout.exercises.push({
      id: uid(),
      name: `動作 ${workout.exercises.length + 1}`,
      desc: '',
      workSec: last ? last.workSec : 30,
      restSec: last ? last.restSec : 15,
    });
    this.saveData();
  },
  removeExercise(workout, exId) {
    if (workout.exercises.length <= 1) return false;
    workout.exercises = workout.exercises.filter((e) => e.id !== exId);
    this.saveData();
    return true;
  },
  moveExercise(workout, from, to) {
    if (to < 0 || to >= workout.exercises.length) return;
    const [item] = workout.exercises.splice(from, 1);
    workout.exercises.splice(to, 0, item);
    this.saveData();
  },

  exportJSON() {
    return JSON.stringify({ data: this.data, prefs: this.prefs }, null, 2);
  },
  importJSON(text) {
    const parsed = JSON.parse(text);
    if (!parsed?.data?.workouts?.length) throw new Error('格式不符：找不到 workouts');
    const data = { ...defaultData(), ...parsed.data };
    // 舊的匯出檔還沒有固定課表：照這台手機現在的樣子，有就留著，刪掉了就不加回來
    if (!data.seeded) {
      data.seeded = this.data.seeded;
      const kept = this.data.workouts.filter((w) => FIXED[w.id] && !data.workouts.some((x) => x.id === w.id));
      data.workouts = [...data.workouts, ...kept];
    }
    this.data = data;
    if (parsed.prefs) this.prefs = { ...defaultPrefs(), ...parsed.prefs };
    this.saveData();
    this.savePrefs();
  },
  resetAll() {
    this.data = defaultData();
    addFixed(this.data);
    this.prefs = defaultPrefs();
    this.saveData();
    this.savePrefs();
  },
};

if (addFixed(store.data)) {
  try { store.saveData(); } catch { /* 存不進去就先留在記憶體，下次開 App 再補 */ }
}

export { uid };
