// 耳機按鍵控制（AirPods 捏柄／線控）
//
// 系統只把播放鍵送給「正在放東西的那個 App」，網頁想收到就得先拿到音訊焦點，
// 所以這裡養了一個無聲的 <audio> 一直循環播放，再用 Media Session API 掛按鍵。
// 代價是它會佔走系統播放器——iOS 上打開這個功能，背景的音樂會被停掉。
// 因此預設關閉，設定頁也把這件事寫在開關底下。
//
// 按鍵對應（AirPods Pro/3/4 是捏柄，AirPods 1/2 只有一種輕點手勢，做不到三下）：
//   按 1 下 → play / pause  ·  按 2 下 → nexttrack  ·  按 3 下 → previoustrack

import { store } from './store.js';

export const canMediaKeys = 'mediaSession' in navigator;

/** 產生一段幾乎無聲的 WAV。全零會被部分 iOS 版本判定成沒在出聲而收回音訊焦點，
 *  所以塞最小振幅（1/32767，約 -90dB）的抖動，聽不見但騙得過系統。 */
function silentWavUrl(seconds = 5, rate = 8000) {
  const n = rate * seconds;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const tag = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  tag(0, 'RIFF');  v.setUint32(4, 36 + n * 2, true);  tag(8, 'WAVE');
  tag(12, 'fmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);   // PCM
  v.setUint16(22, 1, true);   // 單聲道
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  tag(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, i % 2 ? 1 : -1, true);
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}

export function initMediaKeys(engine) {
  if (!canMediaKeys) return { arm() {}, disarm() {}, handlers: {}, get armed() { return false; } };

  let audio = null;
  let armed = false;

  // play 和 pause 都做同一件事——切換。
  //
  // 無聲音訊為了守住音訊焦點是一直在播的，iOS 又不見得吃我們設的 playbackState，
  // 於是系統始終認為我們在播放，每按一下都送 pause：第一下暫停有效，第二下又是
  // pause、對著已經停住的計時器做暫停，看起來就是「繼續沒反應」。
  // 兩個都接成切換之後，系統送哪一個都對，一次按壓就是一次切換。
  const toggle = () => { keepAlive(); engine.toggle(); };

  const handlers = {
    play: toggle,
    pause: toggle,
    nexttrack: () => { keepAlive(); engine.next(); },
    previoustrack: () => { keepAlive(); engine.prev(); },
    stop: () => { keepAlive(); engine.reset(); },
  };

  // 系統處理 pause 時常常順手把我們的 <audio> 也停掉，一停就失去音訊焦點、
  // 之後的按鍵全都收不到。每次接到按鍵都確認它還在跑。
  function keepAlive() {
    if (armed && audio?.paused) audio.play().catch(() => {});
  }

  /** 必須在使用者手勢裡呼叫，否則 iOS 不給播 */
  function arm() {
    if (!store.prefs.headsetKeys || armed) return;
    if (!audio) {
      audio = new Audio(silentWavUrl());
      audio.loop = true;
      audio.preload = 'auto';
      // 被系統或別的 App 打斷時自己接回來
      audio.addEventListener('pause', () => keepAlive());
    }
    // 先掛按鍵再播：play() 的 promise 不一定會 settle（分頁在背景時 Chrome 會把
    // 媒體載入壓著不做），等它回來才 arm 的話功能會整個沒反應。只有明確被拒絕才收回。
    armed = true;
    Object.entries(handlers).forEach(([k, fn]) => {
      try { navigator.mediaSession.setActionHandler(k, fn); } catch { /* 這顆鍵不支援 */ }
    });
    sync();
    audio.play().catch(() => disarm());   // 沒拿到播放權，下次手勢再試
  }

  function disarm() {
    armed = false;
    audio?.pause();
    Object.keys(handlers).forEach((k) => {
      try { navigator.mediaSession.setActionHandler(k, null); } catch { /* noop */ }
    });
    navigator.mediaSession.playbackState = 'none';
  }

  /** 同步鎖定畫面／控制中心上顯示的資訊與播放狀態 */
  function sync() {
    if (!armed) return;
    navigator.mediaSession.playbackState = engine.running ? 'playing' : 'paused';
    const cur = engine.current();
    const seg = cur?.seg;
    const title = !seg ? 'FORGE 鍛'
      : engine.finished ? '完成'
      : seg.kind === 'work' ? seg.name
      : seg.nextName ? `${seg.name} → ${seg.nextName}`
      : seg.name;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title,
        artist: engine.workout?.name || '',
        album: 'FORGE 鍛',
        artwork: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      });
    } catch { /* 舊瀏覽器沒有 MediaMetadata */ }
  }

  // 只在換段落與播放狀態改變時更新，不跟著每幀的 tick 跑
  engine.addEventListener('state', sync);
  engine.addEventListener('segment', sync);
  engine.addEventListener('load', sync);

  return { arm, disarm, handlers, get armed() { return armed; } };
}
