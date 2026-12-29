# FORGE 鍛 — 間歇訓練計時器 PWA

> 把自己鍛成形。

可自訂動作的 HIIT / 間歇訓練計時器。純靜態網頁，沒有框架也沒有任何 npm 相依，
手機用瀏覽器打開後「加入主畫面」就變成一個全螢幕小 App，離線也能用。

## 快速開始

```bash
node serve.mjs          # 或 npm start
```

打開 http://localhost:5173 。終端機會一併印出區網網址，手機連同一個 Wi-Fi 就能開。

> Service Worker 與「安裝到主畫面」只在 **localhost 或 HTTPS** 生效。
> 用區網 IP（http://192.168.x.x）可以測畫面，但不會有離線快取跟安裝提示。
>
> 開發時網址加上 `?nosw`（例如 `http://localhost:5173/?nosw`）會停用 Service Worker，
> 改完檔案直接重整就看得到，不用手動清快取。

## 放到手機上

三種都行，選一個：

1. **GitHub Pages** — 把整個資料夾推上 repo，Settings → Pages 選 branch，網址就是 HTTPS，手機開了直接可以安裝。
2. **Netlify / Vercel / Cloudflare Pages** — 整個資料夾拖進去就好，不需要 build 指令。
3. **區網 + Chrome 遠端偵錯** — USB 接電腦，用 Chrome 的 port forwarding 把 localhost:5173 轉到手機。

安裝方式：
- **Android Chrome**：選單 →「安裝應用程式」，或設定頁的「立即安裝」按鈕。
- **iOS Safari**：分享 →「加入主畫面」（iOS 不支援自動安裝提示，只能手動加）。

## 功能

**計時頁**
- 大圓環倒數，環內顯示階段、剩餘秒數、當前動作名稱，環下顯示動作描述
- 上方顯示「第 n/N 輪 · 動作 i/M」，下方顯示總進度條、已過秒數 / 總秒數 / 剩餘秒數
- 顏色即狀態：準備＝琥珀、進行＝珊瑚紅、休息＝薄荷綠、輪間休息＝靛藍，整頁背景會跟著染色
- 最後 3 秒數字脈動 + 嗶聲 + 震動；換段有不同音效；結束有完成音
- 休息中會預告下一個動作與它的描述，讓人有時間就位
- 開始和暫停只有下方的大按鈕；點圓環不會暫停，免得碰到螢幕就停。手滑連點兩下只算一下
- 大按鈕左右是上一段 / 下一段。右上角是流程總覽，可點任一段直接跳過去，「從頭開始」（重設）也在裡面
- 開始和暫停時按鈕位置不動；計時中也不會因為 App 更新而重新載入
- 桌機快捷鍵：空白鍵暫停、← → 切換段落、R 重設

**課表頁（後台）**
- 多份課表，可新增 / 複製 / 刪除 / 切換
- 課表層級：名稱、準備秒數、重複輪數、輪間休息秒數、是否略過每輪最後的休息
- 動作層級：名稱、描述、執行秒數、休息秒數，可上移下移、複製、刪除
- 即時顯示「總長 / 實際運動時間 / 共幾段」，改完馬上反映到計時頁

**固定課表**
- 「居家 10 分鐘」：伏地挺身、彈力帶左右拉開、臀帶側開（左右各 15 秒），3 輪，約 8 分鐘
- 開 App 時補進課表清單最後面，只補一次；之後改過或刪掉都不會再加回來（「回復預設」會重新放一份）
- 跟「今日菜單」是不同的課表，每天更新菜單不會動到它

**每日菜單**
- 開 App 時自動讀 `menus/<今天>.json`，放進「今日菜單」課表並切過去；沒有檔就照舊
- 菜單可以由排程每天寫進 repo，格式與規則見 [`menus/README.md`](menus/README.md)
- `npm run menu:check` 檢查菜單格式與總長（平日上限 30 分鐘；週日 90 分鐘，主菜要在 75 分鐘內）

**負重紀錄**
- 有負重的動作（菜單裡 `weighted: true`），計時頁下方會出現一格公斤數，預填上次記的重量或菜單建議
- 每個動作每天記一筆，存在這台裝置；照預填重量做完沒改數字也會自動記
- 設定頁「負重紀錄」看每個動作的歷史（新到舊），「複製紀錄」可以整份複製出去
- 設定頁「自動同步給 Claude」：貼一次 GitHub fine-grained token（只給這個 repo 的 Contents 讀寫），
  之後紀錄會自動寫到 `training-log` 分支的 `logs/loads.json`（不在 main，不會觸發部署）。
  token 只存在手機的 localStorage，不會進 repo，也不在「匯出 JSON」裡。

**運動紀錄**
- 最後一個主菜動作結束就自動記一次運動，不用按；加練（菜單裡 `optional: true`）附在同一筆，記做了幾組
- 只算計時真的在跑的秒數：主菜的動作時間要跑到七成以上才記，用「下一段」或流程總覽跳過的不算
- 同一天同一份課表只記一筆，重跑或重開 App 不會重複；做到一半關掉，當天回來可以接著累計
- 日期用手機本地時間。設定頁「運動紀錄」看本週次數和最近十筆，任何課表（不只每日菜單）都會記
- 跟負重紀錄用同一組設定，自動寫到 `training-log` 分支的 `logs/workouts.json`，格式見 `js/workouts.js` 開頭

**設定頁**
- 嗶聲、震動、語音報動作、運動中螢幕恆亮（Wake Lock）、自動載入每日菜單、淺色主題
- 匯出 / 匯入 JSON（換手機用）、回復預設

## 檔案結構

```
index.html              版面骨架
css/styles.css          全部樣式（CSS 變數控制主題與階段色）
js/
  app.js                進入點：分頁路由、設定頁、課表切換、PWA 安裝
  store.js              資料層：課表與偏好設定，存 localStorage
  engine.js             計時引擎：課表 → segment 時間軸，用時間戳推算進度
  feedback.js           嗶聲（WebAudio 合成，免音檔）、震動、語音、Wake Lock
  media-keys.js         耳機按鍵控制（AirPods 捏柄／線控，Media Session API）
  ui-timer.js           計時頁渲染
  ui-editor.js          課表編輯頁
  daily-menu.js         每日菜單：讀取、檢查、轉成課表（Node 端也共用）
  loads.js              負重紀錄：每個動作每天一筆，存 localStorage
  workouts.js           運動紀錄：主菜做完記一筆、加練另計，存 localStorage
  sync.js               負重與運動紀錄自動同步到 GitHub（training-log 分支）
menus/                  每日菜單 JSON（YYYY-MM-DD.json），說明見 menus/README.md
sw.js                   Service Worker：預先快取 App shell
manifest.webmanifest    PWA 設定
tools/
  source.png            圖示原圖（2048×2048，不會被部署）
  icons-from-source.mjs 從原圖切出所有尺寸
  make-icons.mjs        備用：用程式畫一版圖示，不需要原圖
  png.mjs               迷你 PNG 編解碼器（只靠 node:zlib）
  validate-menu.mjs     檢查 menus/ 裡的菜單檔
serve.mjs               本機預覽用的靜態伺服器
tests/                  計時頁的測試（Node + jsdom，App 本身不用裝任何東西）
```

## 測試

```bash
npm i --no-save jsdom   # 只有測試用，不寫進 package.json
npm test
```

## 換圖示

把新的正方形高解析度圖（建議 1024 以上）存成 `tools/source.png`，然後：

```bash
npm run icons
```

會自動抹掉右下角的 AI 產生器浮水印、面積平均縮圖、依用途決定圓角或滿版，一次產出：

| 檔案 | 尺寸 | 用途 | 形式 |
|---|---|---|---|
| `icons/icon-192.png` | 192 | Android 主畫面 | 圓角＋透明 |
| `icons/icon-512.png` | 512 | 安裝對話框、啟動畫面 | 圓角＋透明 |
| `icons/icon-maskable-512.png` | 512 | Android 自適應圖示 | 滿版 |
| `icons/apple-touch-icon-180.png` | 180 | iOS 加入主畫面 | 滿版（iOS 不吃透明） |
| `icons/favicon-32.png` | 32 | 瀏覽器分頁 | 圓角＋透明 |

原圖要注意兩件事：**正方形**，而且**主體留在中間 80% 以內**（Android 會把圖示切成圓形，邊緣會被吃掉）。
浮水印位置不同的話改 `icons-from-source.mjs` 最上面的 `WATERMARK`，設成 `null` 就不處理。

換完記得把 `sw.js` 的 `VERSION` 加一，否則裝過的人會一直看到舊圖。

## 幾個實作上的重點

- **計時不會走鐘**：`elapsed` 一律用 `performance.now()` 跟起算點相減算出來，
  不是把 `setInterval` 的間隔加起來。手機切到背景被節流、或 rAF 停掉，回到前景時秒數依然正確。
- **時間軸是攤平的**：課表先展開成一維的 segment 陣列（含每段的起訖秒數），
  所以「跳下一段」「點總覽跳到任一段」「算總長」全都只是改 `elapsed` 的數字，沒有狀態機要維護。
- **音效是合成的**：沒有任何 mp3，用 WebAudio 的 oscillator 直接發聲，整個 App 才幾十 KB。
  iOS 規定要有使用者手勢才能發聲，所以第一次按播放時會先 `unlockAudio()`。
- **階段色只作用在計時頁**：`#view-timer { --accent: var(--phase, ...) }`，
  後台編輯時介面顏色不會跟著計時器亂跳。
- **耳機按鍵要先騙到音訊焦點**：系統只把播放鍵送給「正在放東西的那個 App」，
  所以 `media-keys.js` 會循環播一段程式產生的無聲 WAV（振幅 1/32767，聽不見），
  再用 Media Session API 掛 play / pause / nexttrack / previoustrack。
  代價是它會佔走系統播放器，iOS 上開了這個功能背景音樂會被停掉，因此預設關閉。
  另外全零的音訊會被部分 iOS 版本判定成沒在出聲而收回焦點，要塞最小振幅的抖動。

## iOS 主畫面 App 的兩個坑（踩過了，別再踩）

**1. 不要用 `apple-mobile-web-app-status-bar-style="black-translucent"`**

用了之後 iOS 會把 webview 的**高度**扣掉狀態列（59px），**位置卻仍從 y=0 起算**，
結果螢幕最下緣露出一條約 59px 的空白，怎麼改 CSS 都補不起來（因為那塊在視窗外面）。

當時的診斷數字：`win 393x793` 但 `screen 393x852`，差值 59 正好是 `env(safe-area-inset-top)`。
App 內部其實完全正常 —— 分頁列確實貼齊視窗底部，只是視窗本身比螢幕矮。

用 `content="default"` 就好，狀態列底色會吃 `theme-color`。

**2. `@media (display-mode: standalone)` 在 iOS 不可靠**

從主畫面啟動時 iOS 不保證讓這條媒體查詢成立，要另外看 `navigator.standalone`。
`js/app.js` 兩個都檢查，命中就在 `<html>` 掛 `is-standalone` class，CSS 兩條路都寫。

安裝後改用 `position: fixed; inset: 0` 貼死視窗四邊，比任何視窗單位都可靠；
瀏覽器分頁維持 `100dvh`，因為手機瀏覽器的網址列會收合，那裡反而需要 dvh。

## 改版後使用者看到舊版？

Service Worker 是「快取優先、背景更新」。改完內容部署後，把 `sw.js` 最上面的
`VERSION` 加一，舊快取會在下次啟動時整批換掉。

要確認手機上到底裝到哪一版，看「設定 → 關於」的版本號。那個數字是直接讀
Cache Storage 的名字（`forge-vNN`）得來的，不是另外寫死的字串，所以不會有
「顯示已更新但其實還是舊的」這種事。

`js/app.js` 另外監聽 `controllerchange`：新版 SW 搶下控制權時會自動重載一次頁面，
所以使用者不用「關掉再開兩次」才吃得到新版。練到一半不會重載，要等回到開頭才換。（只在已經有 controller 時才掛監聽，
避免第一次安裝時多重載一輪。）

## 之後可以加的東西

- 動作圖片 / 短影片示範（存 IndexedDB，離線也看得到）
- 課表分享：把 JSON 壓進網址的 hash，傳連結給朋友就能匯入
- Apple Watch / 藍牙心率顯示
- 背景音樂淡出：換段時把音樂音量壓低再放提示音
