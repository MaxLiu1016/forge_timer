// 測試用：在 Node 裡用 jsdom 把整個 App 跑起來，時鐘由測試自己撥
//
// App 本身維持零相依，所以 jsdom 不寫進 package.json：
//   npm i --no-save jsdom && npm test
// 每個測試檔在自己的程序裡跑，模組只會載入一次。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = resolve(process.env.FORGE_ROOT || fileURLToPath(new URL('..', import.meta.url)));
const { JSDOM } = createRequire(import.meta.url)(process.env.JSDOM_PATH || 'jsdom');

/** 兩個有負重的主菜 + 一組加練；準備 10 秒、動作 30 秒、休息 15 秒 */
export const WORKOUT = {
  id: 'w_test', name: '測試課表', prepareSec: 10, rounds: 1, roundRestSec: 0, skipLastRest: true,
  exercises: [
    { id: 'a', name: '硬舉', desc: '屁股往後推', workSec: 30, restSec: 15, weighted: true, kg: 12 },
    { id: 'b', name: '伏地挺身', desc: '身體一直線', workSec: 30, restSec: 15 },
    { id: 'c', name: '肩推（可略過）', desc: '', workSec: 30, restSec: 0, weighted: true, kg: 9, optional: true },
  ],
};

export async function boot({ workout = WORKOUT, prefs = {}, width = 393, height = 793 } = {}) {
  const dom = new JSDOM(readFileSync(`${ROOT}/index.html`, 'utf8'), { url: 'https://forge.test/', pretendToBeVisual: true });
  const { window } = dom;
  const app = { window, document: window.document, reloads: 0 };

  window.innerWidth = width;
  window.innerHeight = height;
  window.localStorage.setItem('forge.data.v1', JSON.stringify({ activeId: workout.id, workouts: [workout], seeded: ['w_home10'] }));
  window.localStorage.setItem('forge.prefs.v1', JSON.stringify({ dailyMenu: false, ...prefs }));

  // 新版 Service Worker 搶下控制權 = controllerchange
  app.sw = Object.assign(new EventTarget(), { controller: {}, register: async () => ({}), ready: new Promise(() => {}) });
  let clock = 1000;
  const globals = {
    window, document: window.document, localStorage: window.localStorage,
    navigator: { serviceWorker: app.sw, standalone: true },
    location: { hash: '', search: '', reload: () => { app.reloads += 1; } },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    caches: { keys: async () => ['forge-v0'], delete: async () => true },
    fetch: async () => new Response('', { status: 404 }),
    confirm: () => true,
    performance: { now: () => clock },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame() {},
  };
  for (const [k, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  }

  await import(pathToFileURL(`${ROOT}/js/app.js`).href);
  await new Promise((r) => setTimeout(r, 20));
  const { engine, store } = window.__forge;

  return Object.assign(app, {
    engine, store,
    $: (s) => window.document.querySelector(s),
    json: (key) => JSON.parse(window.localStorage.getItem(key) || 'null'),
    /** 真的在跑的時間：一次撥 0.2 秒，跟 App 的 setInterval 一樣 */
    run(sec) {
      for (let i = 0; i < Math.round(sec * 5); i++) { clock += 200; if (engine.running) engine._tick(); }
    },
    /** 手指點一下：點輸入框會把焦點給它，其他地方不會自己把焦點拿走（跟 iPhone 一樣） */
    tap(sel) {
      const target = typeof sel === 'string' ? window.document.querySelector(sel) : sel;
      if (target.tagName === 'INPUT') target.focus();
      target.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
    },
  });
}
