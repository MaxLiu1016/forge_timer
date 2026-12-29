// 計時頁的畫面渲染與互動
import { sfx, buzz, speak, unlockAudio, acquireWakeLock, releaseWakeLock, rebindWakeLock } from './feedback.js';
import { loads, parseKg } from './loads.js';
import { dateKey } from './daily-menu.js';

const $ = (s) => document.querySelector(s);
const CIRC = 2 * Math.PI * 88;

const PHASE_TEXT = {
  prepare: '準備',
  work: '進行中',
  rest: '休息',
  roundRest: '輪次休息',
};
const PHASE_VAR = {
  prepare: 'var(--prepare)',
  work: 'var(--work)',
  rest: 'var(--rest)',
  roundRest: 'var(--roundrest)',
};

export function fmt(sec) {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** 大字倒數：60 秒內只顯示秒數，超過才顯示 m:ss */
function bigTime(sec) {
  const s = Math.max(0, Math.ceil(sec - 0.001));
  if (s < 60) return String(s).padStart(2, '0');
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function initTimerUI(engine, { onOpenWorkouts, toast }) {
  const el = {
    body: document.body,
    name: $('#workout-name'),
    round: $('#round-pill'),
    ring: $('#ring-bar'),
    phase: $('#phase-label'),
    time: $('#seg-time'),
    exName: $('#ex-name'),
    exDesc: $('#ex-desc'),
    nextUp: $('#next-up'),
    nextText: $('#next-text'),
    tElapsed: $('#total-elapsed'),
    tAll: $('#total-all'),
    tLeft: $('#total-left'),
    tFill: $('#total-fill'),
    segCount: $('#seg-count'),
    stage: $('#stage'),
    playLabel: $('#play-label'),
    tlList: $('#timeline-list'),
    loadRow: $('#load-row'),
    loadLabel: $('#load-label'),
    loadInput: $('#load-input'),
  };

  el.ring.style.strokeDasharray = CIRC;

  // ---- 事件綁定 ----
  // 開始和暫停只有下面這顆大按鈕。手滑連點兩下只算一下，不然剛開始就又停住
  const DOUBLE_TAP_MS = 350;
  let lastPlayTap = -Infinity;
  $('#btn-play').addEventListener('click', () => {
    unlockAudio();
    const now = performance.now();
    if (now - lastPlayTap < DOUBLE_TAP_MS) return;
    lastPlayTap = now;
    engine.toggle();
  });
  // 重設會丟掉進度，所以收在流程總覽裡，不跟暫停鍵排在一起
  $('#btn-reset').addEventListener('click', () => {
    engine.reset();
    closeSheets();
    buzz(15);
  });
  $('#btn-prev').addEventListener('click', () => { unlockAudio(); engine.prev(); buzz(10); });
  $('#btn-next').addEventListener('click', () => { unlockAudio(); engine.next(); buzz(10); });
  $('#workout-switch').addEventListener('click', onOpenWorkouts);

  // 點圓環不會暫停。這塊佔了半個螢幕，以前一碰就停：擦到汗、拿手機、
  // 填完公斤數點旁邊收鍵盤都會中。只提示大按鈕在哪，免得習慣點圓環的人以為壞了。
  el.stage.addEventListener('click', () => {
    if (document.activeElement === el.loadInput) return;   // 這一下是要收鍵盤
    toast(`${engine.running ? '暫停' : '開始'}請按下面的大按鈕`);
  });
  // 填完公斤數，點其他任何地方就收鍵盤（iOS 點空白處不會自己收）
  $('#view-timer').addEventListener('click', (e) => {
    if (e.target !== el.loadInput && document.activeElement === el.loadInput) el.loadInput.blur();
  });

  // 空白鍵播放暫停、左右鍵切換段落（桌機投影用）
  document.addEventListener('keydown', (e) => {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (!$('#view-timer').classList.contains('is-active')) return;
    if (e.code === 'Space') { e.preventDefault(); unlockAudio(); engine.toggle(); }
    if (e.code === 'ArrowRight') engine.next();
    if (e.code === 'ArrowLeft') engine.prev();
    if (e.code === 'KeyR') engine.reset();
  });

  // ---- 流程總覽 ----
  $('#btn-list').addEventListener('click', () => {
    renderTimeline();
    openSheet('#sheet-timeline');
  });

  function renderTimeline() {
    const cur = engine.current();
    let lastRound = null;
    el.tlList.innerHTML = '';
    engine.timeline.segments.forEach((s, i) => {
      if (s.round !== lastRound && s.kind !== 'prepare') {
        lastRound = s.round;
        const h = document.createElement('div');
        h.className = 'tl-round';
        h.textContent = `第 ${s.round} 輪`;
        el.tlList.appendChild(h);
      }
      const row = document.createElement('div');
      row.className = 'tl-item' + (i === cur?.idx ? ' is-now' : i < (cur?.idx ?? 0) ? ' is-past' : '');
      row.style.setProperty('--dot', PHASE_VAR[s.kind]);
      row.innerHTML = `<span class="tl-name"></span><span class="tl-sec">${s.duration}s</span>`;
      row.querySelector('.tl-name').textContent = s.name;
      row.addEventListener('click', () => {
        engine.seek(s.start);
        closeSheets();
      });
      el.tlList.appendChild(row);
    });
  }

  // ---- 感官回饋 ----
  // 休息剩 10 秒就先喊「準備 ○○」，等動作開始才報名字太晚，人來不及就位
  const READY_LEAD = 10;
  const isRest = (k) => k === 'rest' || k === 'roundRest';
  let readyIdx = null;   // 已經預告過下一個動作的休息段 index（null = 還沒預告過）

  function speakReady(seg, idx) {
    if (readyIdx === idx || !seg.nextName) return;
    readyIdx = idx;
    speak(`準備 ${seg.nextName}`);
  }

  // ---- 負重紀錄 ----
  // 操的時候填這個動作的公斤數；休息時填剛做完的那個動作（剛做完的沒負重就換成下一個）。
  // 預填：今天記過的 → 上次記的 → 菜單建議 → 空白
  let loadSeg = null;   // 目前輸入框對應的 work segment

  function loadTargetOf(cur) {
    if (!cur || engine.finished) return null;
    const { seg, idx } = cur;
    if (seg.kind === 'work') return seg.weighted ? seg : null;
    // 休息時：剛做完的動作有負重就記它，不然先給下一個動作（順便提醒要拿多重）
    const isW = (x) => x && x.kind === 'work' && x.weighted;
    const prev = engine.timeline.segments[idx - 1];
    const next = engine.timeline.segments[idx + 1];
    return isW(prev) ? prev : isW(next) ? next : null;
  }

  function defaultKg(seg) {
    return loads.get(dateKey(), seg.name) ?? loads.last(seg.name) ?? seg.kg ?? null;
  }

  function renderLoad(cur) {
    const target = loadTargetOf(cur);
    el.loadRow.hidden = !target;
    if (!target) { loadSeg = null; return; }
    if (target !== loadSeg) {
      loadSeg = target;
      // 正在打字時不要把值蓋掉
      if (document.activeElement !== el.loadInput) el.loadInput.value = defaultKg(target) ?? '';
    }
    el.loadLabel.textContent = `${target.name} 負重`;
    el.loadLabel.classList.toggle('is-saved', loads.get(dateKey(), target.name) != null);
  }

  function saveLoadFromInput() {
    if (!loadSeg) return;
    loads.set(dateKey(), loadSeg.name, parseKg(el.loadInput.value));
    el.loadLabel.classList.toggle('is-saved', loads.get(dateKey(), loadSeg.name) != null);
  }
  el.loadInput.addEventListener('change', saveLoadFromInput);
  el.loadInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') el.loadInput.blur(); });

  // 照預填的重量做完、沒去改數字：計時自然走過那個動作時就幫忙記一筆
  function autoSaveFinished(prevSeg) {
    if (!engine.running || !prevSeg || prevSeg.kind !== 'work' || !prevSeg.weighted) return;
    const today = dateKey();
    if (loads.get(today, prevSeg.name) != null) return;
    const kg = prevSeg === loadSeg ? parseKg(el.loadInput.value) : defaultKg(prevSeg);
    if (kg != null) loads.set(today, prevSeg.name, kg);
  }

  engine.addEventListener('segment', (e) => {
    const { seg, idx } = e.detail;
    autoSaveFinished(engine.timeline.segments[idx - 1]);
    if (seg.kind === 'work') {
      sfx.goWork();
      buzz([0, 90, 60, 90]);
      // 休息時已經喊過「準備 ○○」的話就不再報一次名字，免得兩句黏在一起
      if (readyIdx !== idx - 1) speak(seg.name);
    } else if (isRest(seg.kind)) {
      sfx.goRest();
      buzz(140);
      readyIdx = null;   // 倒帶回同一段休息時要能再喊一次
      if (seg.duration === READY_LEAD && seg.nextName) {
        // 剛好 10 秒的休息：second 事件跟這裡是同一個 tick，兩句話會互相 cancel，
        // 所以併成一句在這裡講完。休息短於 10 秒則照舊，只喊「休息」。
        readyIdx = idx;
        speak(`休息，準備 ${seg.nextName}`);
      } else {
        speak('休息');
      }
    }
  });

  // 倒數從 5 秒就開始提示：5-4 先用低一點的短音預告，3-2-1 才是那三聲重的
  engine.addEventListener('second', (e) => {
    const { seg, idx, secondsLeft } = e.detail;
    if (secondsLeft === READY_LEAD && isRest(seg.kind)) speakReady(seg, idx);
    if (secondsLeft > 5 || secondsLeft < 1) return;
    if (secondsLeft <= 3) {
      sfx.countdown();
      buzz(35);
    } else {
      sfx.countdownSoft();
      buzz(18);
    }
  });

  engine.addEventListener('finish', () => {
    sfx.finish();
    buzz([0, 120, 80, 120, 80, 250]);
    speak('完成');
    releaseWakeLock();
  });

  engine.addEventListener('state', () => {
    el.body.classList.toggle('is-running', engine.running);
    if (engine.running) acquireWakeLock();
    else releaseWakeLock();
    render(engine.current());
  });

  engine.addEventListener('load', () => { readyIdx = null; render(engine.current()); });
  engine.addEventListener('tick', (e) => render(e.detail));

  rebindWakeLock(() => engine.running);

  // 回到前景時立刻補算一次（背景可能被節流）
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') render(engine.current());
  });

  // ---- 渲染 ----
  function render(cur) {
    const w = engine.workout;
    if (!w) return;
    el.name.textContent = w.name;
    el.playLabel.textContent = engine.running ? '暫停'
      : engine.elapsed > 0 && !engine.finished ? '繼續' : '開始';
    el.tAll.textContent = fmt(engine.total);

    if (!cur) return;
    const done = engine.finished;
    const { seg } = cur;
    const phase = done ? 'done' : seg.kind;

    el.body.dataset.phase = phase;
    el.body.classList.toggle('is-urgent', engine.running && cur.remaining <= 5.2 && cur.remaining > 0);

    el.phase.textContent = done ? '完成' : seg.optional ? '加練' : PHASE_TEXT[seg.kind];
    el.time.textContent = done ? '✓' : bigTime(cur.remaining);

    // 操的時候看動作名稱；休息／準備的時候先預告下一個動作，讓人有時間就位
    if (done) {
      el.exName.textContent = '辛苦了';
      el.exDesc.textContent = `總共 ${fmt(engine.total)}，完成 ${w.rounds} 輪`;
    } else if (seg.kind === 'work') {
      el.exName.textContent = seg.name;
      el.exDesc.textContent = seg.desc || '';
    } else {
      el.exName.textContent = seg.nextName ? `→ ${seg.nextName}` : '';
      el.exDesc.textContent = seg.nextDesc || seg.desc || '';
    }

    // 圓環：本段剩餘比例（順時針退掉）
    el.ring.style.strokeDashoffset = CIRC * (done ? 1 : cur.progress);

    // 「接下來」只在操的時候顯示；休息時環內已經在預告了，不用講兩次
    const nxt = engine.timeline.segments[cur.idx + 1];
    if (nxt && !done && seg.kind === 'work') {
      el.nextUp.hidden = false;
      el.nextText.textContent = `${nxt.name} · ${nxt.duration}s`;
    } else {
      el.nextUp.hidden = true;
    }

    // 輪次 / 動作序號
    const totalEx = w.exercises.length;
    if (done) {
      el.round.textContent = '已完成';
    } else if (seg.index > 0) {
      // 每日菜單是攤平成 1 輪的長清單，「第 1/1 輪」只是多佔位子
      el.round.textContent = w.rounds > 1
        ? `第 ${seg.round}/${w.rounds} 輪 · 動作 ${seg.index}/${totalEx}`
        : `動作 ${seg.index}/${totalEx}`;
    } else {
      el.round.textContent = `${w.rounds} 輪 · ${totalEx} 個動作`;
    }

    renderLoad(cur);

    // 總進度
    el.tElapsed.textContent = fmt(engine.elapsed);
    el.tLeft.textContent = fmt(engine.remainingTotal);
    el.tFill.style.width = `${(engine.elapsed / (engine.total || 1)) * 100}%`;
    el.segCount.textContent = `段落 ${Math.min(cur.idx + 1, engine.timeline.segments.length)}/${engine.timeline.segments.length}`;
  }

  return { render: () => render(engine.current()) };
}

// ---- 共用的 sheet 控制 ----
export function openSheet(sel) {
  document.querySelector(sel).hidden = false;
}
export function closeSheets() {
  document.querySelectorAll('.sheet').forEach((s) => (s.hidden = true));
}
document.addEventListener('click', (e) => {
  if (e.target.matches('[data-close]')) closeSheets();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeSheets();
});
