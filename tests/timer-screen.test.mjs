// 計時頁：碰到畫面不會暫停、暫停鍵照常可用、紀錄的規則沒有被動到
import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, WORKOUT } from './boot.mjs';

const app = await boot();
const { engine, $, tap, run } = app;
const begin = () => { engine.reset(); run(1); tap('#btn-play'); run(12); };   // 走到第一個動作（硬舉，有負重）
test.after(() => { engine.pause(); app.window.close(); });

test('計時中碰圓環、倒數、說明、接下來，都不會暫停，只提示按鈕在哪', () => {
  begin();
  for (const sel of ['#stage', '#seg-time', '#ex-name', '#ex-desc', '#next-up', '.totals', '#load-label']) {
    tap(sel);
    assert.equal(engine.running, true, sel);
  }
  assert.equal($('#toast').textContent, '暫停請按下面的大按鈕');
  assert.equal($('#toast').hidden, false);
});

test('暫停中碰圓環也不會自己開始', () => {
  begin();
  tap('#btn-play');
  run(1);
  tap('#stage');
  assert.equal(engine.running, false);
});

test('大按鈕：開始 → 暫停 → 繼續，秒數接得上，字跟著變', () => {
  engine.reset();
  run(1);
  assert.equal($('#play-label').textContent, '開始');
  tap('#btn-play');
  assert.equal($('#play-label').textContent, '暫停');
  run(12);
  tap('#btn-play');
  assert.equal(engine.running, false);
  assert.equal($('#play-label').textContent, '繼續');
  const at = engine.elapsed;
  run(30);
  assert.equal(engine.elapsed, at);
  tap('#btn-play');
  run(1);
  assert.ok(Math.abs(engine.elapsed - at - 1) < 0.01);
});

test('手滑連點兩下只算一下，隔一秒再按照樣暫停', () => {
  engine.reset();
  run(1);
  tap('#btn-play');
  run(0.2);
  tap('#btn-play');
  assert.equal(engine.running, true);
  run(1);
  tap('#btn-play');
  assert.equal(engine.running, false);
});

test('填完公斤數點旁邊：收鍵盤、數字有存、計時繼續、不跳提示', () => {
  begin();
  $('#toast').hidden = true;
  tap('#load-input');
  $('#load-input').value = '13';
  $('#load-input').dispatchEvent(new app.window.Event('change', { bubbles: true }));   // 真的瀏覽器在失焦時送出
  tap('#ex-desc');
  assert.notEqual(app.document.activeElement, $('#load-input'));
  assert.equal(engine.running, true);
  assert.equal($('#toast').hidden, true);
  assert.equal(Object.values(app.json('forge.loads.v1'))[0]['硬舉'], 13);
});

test('碰動作名稱不會跳出鍵盤，要點數字那格', () => {
  begin();
  tap('#load-label');
  assert.notEqual(app.document.activeElement, $('#load-input'));
});

test('重設不在主畫面，要打開流程總覽才按得到，按完會關掉總覽', () => {
  begin();
  assert.equal($('.controls').querySelector('#btn-reset'), null);
  assert.equal($('#sheet-timeline').hidden, true);
  tap('#btn-list');
  assert.equal($('#sheet-timeline').contains($('#btn-reset')), true);
  assert.equal(engine.running, true);
  tap('#btn-reset');
  assert.equal(engine.elapsed, 0);
  assert.equal(engine.running, false);
  assert.equal($('#sheet-timeline').hidden, true);
});

test('上一段、下一段照舊', () => {
  begin();
  tap('#btn-next');
  assert.equal(engine.current().seg.kind, 'rest');
  tap('#btn-prev');
  assert.equal(engine.current().seg.name, '硬舉');
  assert.equal(engine.running, true);
});

test('練到一半有新版：不重載，暫停也不重載，回到開頭才換', () => {
  begin();
  app.sw.dispatchEvent(new Event('controllerchange'));
  assert.equal(app.reloads, 0);
  run(1);
  tap('#btn-play');
  assert.equal(app.reloads, 0);
  tap('#btn-reset');
  assert.equal(app.reloads, 1);
});

test('整份做完：一筆運動、加練一組，中間亂碰螢幕也一樣', () => {
  app.window.localStorage.removeItem('forge.workouts.v1');
  engine.load(structuredClone({ ...WORKOUT, id: 'w_full' }));
  run(1);
  tap('#btn-play');
  while (engine.running) { run(3); tap('#stage'); }
  assert.equal(engine.finished, true);
  const [day] = Object.values(app.json('forge.workouts.v1'));
  assert.equal(day.length, 1);
  assert.deepEqual({ ...day[0], min: 0 }, {
    id: 'w_full', name: '測試課表', min: 0, pct: 100, addon: { sets: 1, of: 1 },
  });
  const [loads] = Object.values(app.json('forge.loads.v1'));
  assert.equal(loads['硬舉'], 13);
});
