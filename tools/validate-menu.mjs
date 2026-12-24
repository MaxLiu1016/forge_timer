// 檢查 menus/ 裡的每日菜單檔：格式正確、檔名和 date 一致、長度不超過當天的上限（平日 30 分鐘，週日 90 分鐘）。
// 用法：node tools/validate-menu.mjs [檔案...]   （不給參數就檢查 menus/*.json 全部）
// 排程寫完菜單、commit 之前先跑這個，有錯就不要推。
import { readFile, readdir } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeMenu, limitsFor } from '../js/daily-menu.js';
import { buildTimeline, isOptional } from '../js/engine.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(ROOT, 'menus');

let files = process.argv.slice(2);
if (!files.length) {
  files = (await readdir(DIR))
    .filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))
    .map((f) => join(DIR, f));
}

const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
let bad = 0;
for (const file of files) {
  const key = basename(file, '.json');
  try {
    const menu = normalizeMenu(JSON.parse(await readFile(file, 'utf8')), { expectDate: key });
    const { total, segments } = buildTimeline(menu.workout);
    const { totalSec, mainSec } = limitsFor(menu.date);
    if (total > totalSec) throw new Error(`總長 ${mmss(total)}，超過 ${mmss(totalSec)}`);
    const w = menu.workout;
    const opt = w.exercises.map(isOptional);
    if (opt.includes(true)) {
      if (!opt.includes(false)) throw new Error('全部都是加練，至少要有一個主菜動作');
      if (w.rounds > 1) throw new Error('有加練時 rounds 要是 1，把流程展開寫');
      if (opt.lastIndexOf(false) > opt.indexOf(true)) throw new Error('加練（optional）要放在所有主菜之後');
    }
    // 主菜長度算到最後一個主菜動作結束，跟 App 記「完成一次運動」的時間點一樣
    const mainEnd = segments.findLast((s) => s.kind === 'work' && !s.optional).end;
    if (mainEnd > mainSec) {
      throw new Error(`主菜到 ${mmss(mainEnd)} 才結束，超過 ${mmss(mainSec)}；後面的動作要標成加練（optional）`);
    }
    console.log(`✓ ${key}  ${mmss(total)}${opt.includes(true) ? `（主菜 ${mmss(mainEnd)}）` : ''}  ${w.exercises.length} 動作 × ${w.rounds} 輪  ${menu.title}`);
  } catch (err) {
    bad++;
    console.error(`✗ ${key}  ${err.message}`);
  }
}
if (!files.length) console.log('menus/ 裡沒有菜單檔');
process.exit(bad ? 1 : 0);
