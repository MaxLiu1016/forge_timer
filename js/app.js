// 進入點：路由、設定頁、課表切換、PWA 安裝
import { store, uid } from './store.js';
import { Engine, buildTimeline } from './engine.js';
import { initTimerUI, openSheet, closeSheets, fmt } from './ui-timer.js';
import { initEditorUI } from './ui-editor.js';
import { unlockAudio, applyVolume, sfx, canVibrate, canSpeak } from './feedback.js';
import { initSortable } from './drag-sort.js';
import { initMediaKeys, canMediaKeys } from './media-keys.js';
import { DAILY_ID, dateKey, fetchMenu, menuToWorkout, shortLabel } from './daily-menu.js';
import { loads } from './loads.js';
import { workouts, trackWorkouts } from './workouts.js';
import { sync } from './sync.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

// ---------- Toast ----------
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 1900);
}

// ---------- 是否為「已安裝的 App」 ----------
// iOS 對 display-mode 媒體查詢的支援不一致，從主畫面啟動時舊版會回報 browser，
// 只有 navigator.standalone 一定準，所以兩個都看。
function syncStandalone() {
  const on = matchMedia('(display-mode: standalone)').matches
    || matchMedia('(display-mode: fullscreen)').matches
    || navigator.standalone === true;
  document.documentElement.classList.toggle('is-standalone', on);
}
syncStandalone();
matchMedia('(display-mode: standalone)').addEventListener?.('change', syncStandalone);

// ---------- 主題 ----------
function applyTheme() {
  document.documentElement.dataset.theme = store.prefs.theme;
  document.querySelector('meta[name=theme-color]')
    .setAttribute('content', store.prefs.theme === 'light' ? '#f4f6fa' : '#0b0f14');
}
applyTheme();

// ---------- 引擎 ----------
const engine = new Engine();
engine.load(store.activeWorkout());
trackWorkouts(engine);

const timerUI = initTimerUI(engine, { onOpenWorkouts: openWorkoutSheet, toast });

// 耳機按鍵。拿音訊焦點一定要在使用者手勢裡，所以掛在第一次觸控上；
// 已經接手過就直接 return，重複觸發不花成本。
const mediaKeys = initMediaKeys(engine);
document.addEventListener('pointerdown', () => mediaKeys.arm(), true);
document.addEventListener('keydown', () => mediaKeys.arm(), true);

const editorUI = initEditorUI({
  toast,
  onWorkoutChanged() {
    engine.pause();
    engine.load(store.activeWorkout());
  },
});
editorUI.render();

// 方便在 DevTools 裡直接操作／除錯
window.__forge = { engine, store, media: mediaKeys, go: (v) => go(v) };

// ---------- 分頁路由 ----------
function go(view) {
  $$('.view').forEach((v) => v.classList.toggle('is-active', v.id === `view-${view}`));
  $$('.tab').forEach((t) => t.classList.toggle('is-active', t.dataset.view === view));
  if (view === 'edit') editorUI.render();
  if (view === 'timer') timerUI.render();
  if (view === 'settings') { showVersion(); renderWorkoutHistory(); renderLoadHistory(); renderSyncForm(); }
  location.hash = view;
}
$$('.tab').forEach((t) => t.addEventListener('click', () => go(t.dataset.view)));
go(['timer', 'edit', 'settings'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'timer');

// ---------- 課表切換 ----------
function openWorkoutSheet() {
  const list = $('#workout-list');
  list.innerHTML = '';

  // 課表列自成一個容器，排序才不會把下面那顆「編輯課表」也算成清單的一員
  const rows = document.createElement('div');
  rows.className = 'sort-rows';
  list.appendChild(rows);

  store.data.workouts.forEach((w) => {
    const { total } = buildTimeline(w);
    const btn = document.createElement('button');
    btn.className = 'row-item' + (w.id === store.data.activeId ? ' is-active' : '');
    btn.innerHTML = `
      <div class="sort-grip" aria-label="拖曳調整順序">
        <svg viewBox="0 0 24 24" class="ico"><path d="M9 6h.01M9 12h.01M9 18h.01M15 6h.01M15 12h.01M15 18h.01"/></svg>
      </div>
      <div class="r-main">
        <div class="r-title"></div>
        <div class="r-sub">${fmt(total)} ｜ ${w.exercises.length} 動作 × ${w.rounds} 輪</div>
      </div>
      ${w.id === store.data.activeId ? '<span class="r-badge">使用中</span>' : ''}`;
    btn.querySelector('.r-title').textContent = w.name;
    btn.addEventListener('click', () => {
      store.setActive(w.id);
      engine.pause();
      engine.load(store.activeWorkout());
      editorUI.focusWorkout(w.id);
      closeSheets();
      toast(`已切換到「${w.name}」`);
    });
    rows.appendChild(btn);
  });

  initSortable({
    list: rows,
    scroller: list,
    handle: '.sort-grip',
    onDrop(from, to) {
      store.moveWorkout(from, to);
      openWorkoutSheet();   // 整份重畫，順序與「使用中」標記一次對齊
      editorUI.render();    // 編輯頁那顆下拉選單也照同一個順序排
    },
  });

  const edit = document.createElement('button');
  edit.className = 'btn btn-block';
  edit.style.marginTop = '4px';
  edit.textContent = '編輯課表 →';
  edit.addEventListener('click', () => { closeSheets(); go('edit'); });
  list.appendChild(edit);

  openSheet('#sheet-workouts');
}

// ---------- 每日菜單 ----------
// 開 App（或從背景切回來）時抓 menus/<今天>.json。抓到新的一天就放進固定 id 的「今日菜單」
// 課表並切過去；同一天只套用一次，所以當天手動改過、刪掉或切走都不會被蓋回來。
// 預覽某天的菜單：網址加 ?menu=2026-12-22（會無視「同一天只套用一次」）。
let syncingMenu = false;
// preview：手動預覽某天（設定頁「載入明天菜單」）。不記到 dailyMenuDate，
// 所以到了那天開 App 還是會重新抓最新版本。
async function syncDailyMenu({ previewKey } = {}) {
  if (syncingMenu) return;
  if (!previewKey && !store.prefs.dailyMenu) return;
  const forced = previewKey || new URLSearchParams(location.search).get('menu');
  const key = forced || dateKey();
  if (!forced && store.data.dailyMenuDate === key) return;

  syncingMenu = true;
  try {
    const menu = await fetchMenu(key);
    if (!menu) {
      if (previewKey) toast(`${key} 還沒有菜單`);
      return; // 這天沒有菜單（週末、請假），什麼都不做
    }

    if (!previewKey) store.data.dailyMenuDate = menu.date;
    store.upsertWorkout(menuToWorkout(menu, uid));

    // 正在計時就不要把課表抽掉，等使用者自己切
    if (engine.running) {
      editorUI.render();
      toast('今日菜單已更新，練完可以在課表清單切過去');
      return;
    }
    store.setActive(DAILY_ID);
    engine.load(store.activeWorkout());
    editorUI.focusWorkout(DAILY_ID);
    timerUI.render();
    toast(`已載入今日菜單${menu.title ? `：${menu.title}` : ''}`);
  } catch (err) {
    console.warn('[daily-menu]', key, err);
    if (previewKey) toast('菜單載入失敗，確認網路後再試一次');
  } finally {
    syncingMenu = false;
  }
}
// 「今日菜單」課表裝的那天的菜單檔如果後來被改過（例如加了負重欄位、換了動作），
// 開 App 時自動換成新版。檔案沒變就不動，當天手動改的內容會留著。
async function refreshDailySlot() {
  const w = store.data.workouts.find((x) => x.id === DAILY_ID);
  if (!w?.menuDate || engine.running || !store.prefs.dailyMenu) return;
  let menu;
  try { menu = await fetchMenu(w.menuDate); } catch { return; }
  if (!menu || w.menuSrc === JSON.stringify(menu)) return;
  store.upsertWorkout(menuToWorkout(menu, uid));
  if (store.data.activeId === DAILY_ID && !engine.running && engine.elapsed === 0) {
    engine.load(store.activeWorkout());
  }
  editorUI.render();
}

syncDailyMenu().finally(refreshDailySlot);
$('#btn-menu-tomorrow').addEventListener('click', () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  syncDailyMenu({ previewKey: dateKey(d) }).then(() => {
    if (store.data.activeId === DAILY_ID) go('timer');
  });
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') syncDailyMenu().finally(refreshDailySlot);
});

// ---------- 運動紀錄 ----------
function renderWorkoutHistory() {
  const list = workouts.list();
  $('#workout-count').textContent = `本週 ${workouts.weekCount()} 次`;
  const box = $('#workout-history');
  box.innerHTML = '';
  if (!list.length) {
    box.innerHTML = '<p class="muted small">還沒有紀錄。</p>';
    return;
  }
  list.slice(0, 10).forEach((e) => {
    const item = document.createElement('div');
    item.className = 'lh-item';
    item.innerHTML = '<div class="lh-name"></div><div class="lh-vals"></div>';
    // 每日菜單的名稱已經帶日期，拿掉「今日菜單 12/28（一） · 」免得重複
    const name = e.name.replace(/^今日菜單 \S+( · )?/, '') || '今日菜單';
    item.querySelector('.lh-name').textContent = `${shortLabel(e.date)} ${name}`;
    item.querySelector('.lh-vals').textContent =
      `${e.min} 分鐘` + (e.addon?.sets ? ` · 加練 ${e.addon.sets}/${e.addon.of} 組` : '');
    box.appendChild(item);
  });
}

// ---------- 負重紀錄 ----------
function renderLoadHistory() {
  const box = $('#load-history');
  box.innerHTML = '';
  const hist = loads.history();
  if (!hist.length) {
    box.innerHTML = '<p class="muted small">還沒有紀錄。</p>';
    return;
  }
  const md = (d) => d.slice(5).replace('-', '/').replace(/^0/, '').replace('/0', '/');
  hist.forEach(({ name, entries }) => {
    const item = document.createElement('div');
    item.className = 'lh-item';
    item.innerHTML = '<div class="lh-name"></div><div class="lh-vals"></div>';
    item.querySelector('.lh-name').textContent = name;
    item.querySelector('.lh-vals').textContent =
      entries.slice(0, 12).map((e) => `${md(e.date)} ${e.kg}kg`).join(' · ');
    box.appendChild(item);
  });
}

// ---------- 自動同步 ----------
sync.source('loads', () => loads.exportText());
sync.source('workouts', () => workouts.exportText());
loads.onChange(() => {
  sync.markDirty('loads');
  renderSyncStatus();
});
workouts.onChange(({ isNew }) => {
  sync.markDirty('workouts');
  renderSyncStatus();
  renderWorkoutHistory();
  if (isNew) toast('主菜完成，已記一次運動');
});

function renderSyncStatus() {
  const st = sync.settings;
  const el = $('#sync-status');
  if (!st.hasToken) el.textContent = '尚未設定，紀錄只存在這台手機。';
  else if (st.dirty) el.textContent = '有新紀錄還沒同步，有網路時會自動傳。';
  else if (st.lastSync) el.textContent = `已同步，最後一次 ${new Date(st.lastSync).toLocaleString('zh-TW', { hour12: false })}`;
  else el.textContent = '已設定，還沒有紀錄要同步。';
  $('#sync-token').placeholder = st.hasToken ? '已設定（要換才重新貼）' : '貼上 fine-grained token';
}
function renderSyncForm() {
  const st = sync.settings;
  $('#sync-repo').value = st.repo;
  $('#sync-branch').value = st.branch;
  $('#sync-token').value = '';
  renderSyncStatus();
}

$('#btn-sync-save').addEventListener('click', async () => {
  const btn = $('#btn-sync-save');
  btn.disabled = true;
  toast('測試中…');
  const err = await sync.configure({
    token: $('#sync-token').value,
    repo: $('#sync-repo').value,
    branch: $('#sync-branch').value,
  });
  btn.disabled = false;
  renderSyncForm();
  toast(err ? `沒成功：${err}` : '設定好了，之後的紀錄會自動同步');
});
$('#btn-sync-now').addEventListener('click', async () => {
  if (!sync.configured) { toast('先貼上 token 並按「儲存並測試」'); return; }
  try {
    await sync.flush(true);
    toast('已同步');
  } catch (err) {
    toast(`同步失敗：${err.message}`);
  }
  renderSyncStatus();
});
$('#btn-sync-clear').addEventListener('click', () => {
  if (!confirm('移除這台手機上的 token？之後紀錄只存在手機，不再自動同步。')) return;
  sync.clear();
  renderSyncForm();
  toast('已移除 token');
});

// 開 App 時把上次沒傳成功的補傳；切換前景背景、網路恢復時也趁機傳
const flushPending = () => sync.flush().catch(() => {}).finally(renderSyncStatus);
flushPending();
document.addEventListener('visibilitychange', flushPending);
window.addEventListener('online', flushPending);

$('#btn-copy-loads').addEventListener('click', async () => {
  const text = loads.exportText();
  try {
    await navigator.clipboard.writeText(text);
    toast('已複製，可以直接貼給 Claude');
  } catch {
    // 複製被擋（舊版瀏覽器或沒權限）就改成下載檔案
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = `forge-loads-${dateKey()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast('已下載紀錄檔');
  }
});

// ---------- 設定 ----------
const prefMap = {
  '#p-sound': 'sound',
  '#p-vibrate': 'vibrate',
  '#p-voice': 'voice',
  '#p-headset': 'headsetKeys',
  '#p-wake': 'keepAwake',
  '#p-daily': 'dailyMenu',
};
Object.entries(prefMap).forEach(([sel, key]) => {
  const box = $(sel);
  box.checked = !!store.prefs[key];
  box.addEventListener('change', () => {
    store.prefs[key] = box.checked;
    store.savePrefs();
    if (key === 'sound' && box.checked) unlockAudio();
    // 這裡本身就是使用者手勢，順手把音訊焦點接過來，不用等下一次觸控
    if (key === 'headsetKeys') box.checked ? mediaKeys.arm() : mediaKeys.disarm();
    if (key === 'dailyMenu' && box.checked) syncDailyMenu();
  });
});

// 音量滑桿
const vol = $('#p-volume');
const volVal = $('#p-volume-val');
const syncVol = () => {
  vol.value = store.prefs.volume ?? 80;
  volVal.textContent = `${vol.value}%`;
};
syncVol();
vol.addEventListener('input', () => {
  store.prefs.volume = parseInt(vol.value, 10);
  volVal.textContent = `${vol.value}%`;
  applyVolume();
});
vol.addEventListener('change', () => store.savePrefs());
$('#btn-test-sound').addEventListener('click', () => {
  unlockAudio();
  applyVolume();
  sfx.goWork();
});

// 震動與語音是平台功能，不是每台裝置都有（iOS 就完全沒有震動 API）。
// 不支援的時候把開關關掉並寫明原因，免得使用者一直以為是 App 壞了。
function markUnsupported(sel, note) {
  const box = $(sel);
  const label = box.closest('.field-switch');
  box.disabled = true;
  box.checked = false;
  label.classList.add('is-unsupported');
  const span = label.querySelector('span');
  if (!span.querySelector('.unsupported-note')) {
    const n = document.createElement('small');
    n.className = 'unsupported-note';
    n.textContent = note;
    span.appendChild(n);
  }
}
if (!canVibrate) markUnsupported('#p-vibrate', '這台裝置或瀏覽器沒有震動 API（iOS 全系列都沒有）');
if (!canSpeak) markUnsupported('#p-voice', '這個瀏覽器不支援語音合成');
if (!canMediaKeys) markUnsupported('#p-headset', '這個瀏覽器沒有 Media Session API');

// 關於卡片顯示目前實際裝在這台裝置上的版本，一眼就知道更新生效了沒。
// 直接讀 Cache Storage 的名字（由 sw.js 的 VERSION 決定），比在 HTML 裡另外
// 寫死一組版本號可靠——那種寫法遲早會忘記跟著 sw.js 一起改。
let versionRetried = false;
async function showVersion() {
  const el = $('#app-version');
  try {
    const num = (k) => parseInt(k.replace(/\D+/g, ''), 10) || 0;
    const hit = (await caches.keys())
      .filter((k) => k.startsWith('forge-'))
      .sort((a, b) => num(a) - num(b))
      .pop();
    if (hit) {
      el.textContent = hit.slice('forge-'.length);
      return;
    }
    // 第一次造訪時 Service Worker 還在裝，快取要等一下才會出現；只重試一次，免得空轉
    el.textContent = '開發模式（未安裝）';
    if (!versionRetried && 'serviceWorker' in navigator) {
      versionRetried = true;
      navigator.serviceWorker.ready.then(() => setTimeout(showVersion, 300));
    }
  } catch {
    el.textContent = '—';
  }
}
showVersion();

const light = $('#p-light');
light.checked = store.prefs.theme === 'light';
light.addEventListener('change', () => {
  store.prefs.theme = light.checked ? 'light' : 'dark';
  store.savePrefs();
  applyTheme();
});

// 匯出 / 匯入 / 重設
$('#btn-export').addEventListener('click', () => {
  const blob = new Blob([store.exportJSON()], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'forge-workouts.json';
  a.click();
  URL.revokeObjectURL(a.href);
  toast('已匯出');
});

$('#btn-import').addEventListener('click', () => $('#file-import').click());
$('#file-import').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    store.importJSON(await file.text());
    engine.pause();
    engine.load(store.activeWorkout());
    editorUI.focusWorkout(store.data.activeId);
    applyTheme();
    syncPrefBoxes();
    toast('匯入成功');
  } catch (err) {
    toast('匯入失敗：' + err.message);
  }
  e.target.value = '';
});

$('#btn-reset-all').addEventListener('click', () => {
  if (!confirm('回復預設會清掉所有自訂課表，確定嗎？')) return;
  store.resetAll();
  engine.pause();
  engine.load(store.activeWorkout());
  editorUI.focusWorkout(store.data.activeId);
  applyTheme();
  syncPrefBoxes();
  toast('已回復預設');
});

function syncPrefBoxes() {
  Object.entries(prefMap).forEach(([sel, key]) => ($(sel).checked = !!store.prefs[key]));
  light.checked = store.prefs.theme === 'light';
}

// ---------- PWA ----------
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  $('#install-card').hidden = false;
});
$('#btn-install').addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  $('#install-card').hidden = true;
});
window.addEventListener('appinstalled', () => {
  $('#install-card').hidden = true;
  toast('安裝完成');
});

// 開發時在網址加上 ?nosw 可以停用快取，改完直接 F5 就看得到
if ('serviceWorker' in navigator && !location.search.includes('nosw')) {
  // 已經有 controller 才掛這個監聽：代表這次不是第一次安裝，
  // 而是有新版 SW 搶下控制權（sw.js 裡有 skipWaiting + claim）。
  // 重載一次讓畫面吃到新的 CSS/JS，使用者才不用「關掉再開兩次」。
  // 練到一半不能重載，進度會整個不見：等回到開頭、還沒按開始的時候再換；
  // 一直沒等到也沒關係，下次開 App 就是新版。
  if (navigator.serviceWorker.controller) {
    let waiting = false;
    let reloading = false;
    const reloadIfIdle = () => {
      if (!waiting || reloading || engine.running || engine.elapsed > 0) return;
      reloading = true;
      location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      waiting = true;
      reloadIfIdle();
    });
    engine.addEventListener('state', reloadIfIdle);
  }
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
} else if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister()));
  caches?.keys().then((ks) => ks.forEach((k) => caches.delete(k)));
}
