// 運動紀錄：主菜做完就自動記一筆，額外項目（加練）附在同一筆上，存 localStorage
//
// 「做完」的判斷：
//   - 主菜 = 所有不是 optional 的動作。計時走到最後一個主菜動作結束就算完成，
//     不用等加練或最後的休息跑完。
//   - 只有計時真的在跑的秒數才算有練，按「下一段」或從流程總覽跳過去的不算。
//     主菜的動作時間要實際跑到 DONE_RATIO 以上才記，所以漏掉熱身或一兩組沒關係，一路跳到底不會記。
//   - 加練以組計算，每組同樣要跑到 DONE_RATIO。
//
// 紀錄：{ 'YYYY-MM-DD': [ Entry, ... ] }，同一天同一份課表只有一筆，重跑不會重複
// Entry {
//   id, menuDate   哪一份課表（每日菜單的 id 都是 w_daily，靠 menuDate 分辨是哪天的）
//   name           課表名稱
//   min            主菜實際花的分鐘數（含組間休息，不含暫停）
//   pct            主菜動作時間實際跑了幾 %
//   addon          null = 這份課表沒有加練；否則 { sets: 做了幾組, of: 共幾組 }
// }
//
// 進度（還沒做完的部分）另外存一份，App 中途被系統關掉、或早上做一半下午補完都接得上。

import { dateKey } from './daily-menu.js';

const KEY_LOG = 'forge.workouts.v1';
const KEY_PROGRESS = 'forge.progress.v1';
export const DONE_RATIO = 0.7;
const MIDNIGHT_GRACE = 60 * 60 * 1000; // 練到跨過午夜：停不到一小時就還算前一天那次

function read(key) {
  try {
    const obj = JSON.parse(localStorage.getItem(key) || '{}');
    return obj && typeof obj === 'object' ? obj : {};
  } catch {
    return {};
  }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 空間滿了就只留在記憶體 */ }
}

let log = read(KEY_LOG);
const listeners = [];

export const workouts = {
  /** 新到舊的 [{ date, ...Entry }] */
  list() {
    return Object.keys(log).sort().reverse()
      .flatMap((date) => [...log[date]].reverse().map((e) => ({ date, ...e })));
  },

  /** 這週（週一到週日）做了幾次 */
  weekCount(now = new Date()) {
    const mon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
    const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
    const [from, to] = [dateKey(mon), dateKey(sun)];
    return this.list().filter((e) => e.date >= from && e.date <= to).length;
  },

  /** 要同步出去的內容；一筆都沒有就回 null，免得新手機把既有紀錄蓋成空的 */
  exportText() {
    if (!Object.keys(log).length) return null;
    return JSON.stringify({ app: 'forge_timer', kind: 'workouts', exportedAt: new Date().toISOString(), log }, null, 2);
  },

  /** fn({ isNew })：isNew = 剛記下一次新的運動，否則是補上加練 */
  onChange(fn) {
    listeners.push(fn);
  },
};

/** 掛在計時引擎上，邊練邊累計，該記的時候自己記 */
export function trackWorkouts(engine) {
  let plan = null;   // 目前課表拆出來的主菜／加練
  let prog = null;   // 目前課表今天的進度
  let sinceSave = 0;

  // credit：每個動作實際跑了幾秒，用動作的順序當索引（只改休息秒數不會讓進度作廢）
  const items = read(KEY_PROGRESS);
  const saveProgress = () => { sinceSave = 0; if (prog) write(KEY_PROGRESS, items); };

  function readPlan() {
    prog = null;
    const w = engine.workout;
    const works = engine.timeline.segments.filter((s) => s.kind === 'work');
    let main = works.filter((s) => !s.optional);
    if (!main.length) main = works;      // 整份都標成加練，就當成主菜
    if (!w || !main.length) { plan = null; return; }
    plan = {
      key: `${w.id}|${w.menuDate || ''}`,
      sig: works.map((s) => `${s.name}:${s.duration}:${main.includes(s) ? 1 : 0}`).join('|'),
      works,
      main,
      extra: works.filter((s) => !main.includes(s)),
      mainEnd: main[main.length - 1].end,
      mainWorkSec: main.reduce((a, s) => a + s.duration, 0),
    };
  }

  function currentProgress() {
    const now = Date.now();
    const today = dateKey();
    const usable = (p) => p && (p.date === today || now - p.at < MIDNIGHT_GRACE);
    if (!prog || !usable(prog)) {
      const old = items[plan.key];
      if (usable(old) && old.sig === plan.sig) prog = old;
      else {
        Object.keys(items).forEach((k) => { if (!usable(items[k])) delete items[k]; });
        prog = items[plan.key] = { date: today, sig: plan.sig, credit: plan.works.map(() => 0), sec: 0 };
      }
    }
    prog.at = now;
    return prog;
  }

  const creditOf = (seg) => prog.credit[plan.works.indexOf(seg)];

  function check() {
    if (!plan || !prog) return;
    const w = engine.workout;
    const day = log[prog.date] || [];
    let entry = day.find((e) => `${e.id}|${e.menuDate || ''}` === plan.key);
    let isNew = false;

    if (!entry) {
      if (engine.elapsed < plan.mainEnd) return;
      const ratio = plan.main.reduce((a, s) => a + creditOf(s), 0) / plan.mainWorkSec;
      if (ratio < DONE_RATIO) return;
      entry = {
        id: w.id,
        ...(w.menuDate ? { menuDate: w.menuDate } : {}),
        name: w.name,
        min: Math.max(1, Math.round(Math.min(prog.sec, plan.mainEnd) / 60)),
        pct: Math.min(100, Math.round(ratio * 100)),
        addon: null,
      };
      log[prog.date] = [...day, entry];
      isNew = true;
    }

    // 正在做的那組先不算，離開它才算一組
    const nowSeg = engine.finished ? null : engine.current()?.seg;
    const sets = plan.extra.filter((s) => s !== nowSeg && creditOf(s) >= s.duration * DONE_RATIO).length;
    const more = plan.extra.length && (!entry.addon || sets > entry.addon.sets);
    if (more) entry.addon = { sets, of: plan.extra.length };

    if (!isNew && !more) return;
    write(KEY_LOG, log);
    saveProgress();
    listeners.forEach((fn) => fn({ isNew }));
  }

  engine.addEventListener('load', readPlan);
  readPlan();

  engine.addEventListener('advance', (e) => {
    if (!plan) return;
    const { from, to } = e.detail;
    const p = currentProgress();
    plan.works.forEach((s, i) => {
      const sec = Math.min(to, s.end) - Math.max(from, s.start);
      if (sec > 0) p.credit[i] = Math.min(s.duration, p.credit[i] + sec);
    });
    p.sec += Math.max(0, Math.min(to, plan.mainEnd) - from);
    sinceSave += to - from;
    if (sinceSave >= 5) saveProgress();
    check();
  });
  // 按「下一段」跳過主菜最後幾秒、或暫停時
  engine.addEventListener('state', () => { check(); saveProgress(); });
}
