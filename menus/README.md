# 每日菜單 `menus/`

App 每次開啟（或從背景切回來）會抓 `menus/<今天的日期>.json`。抓到就放進一份叫「今日菜單」的課表並自動切過去；
沒有這個檔（週末、請假）就什麼都不做，維持原本的課表。

- 日期用**手機本地時間**算，檔名格式 `YYYY-MM-DD.json`，例如 `2026-12-22.json`。
- 同一天只會套用一次：當天手動改了、刪了或切到別份課表，都不會被蓋回來。隔天的新菜單會覆蓋同一份「今日菜單」，不會越堆越多。
- 正在計時的時候不會把課表抽掉，只會跳提示。
- 設定頁的「自動載入每日菜單」可以關掉整個功能。
- 預覽某天的菜單：網址加 `?menu=2026-12-22`。

## 檔案格式

```json
{
  "date": "2026-12-22",
  "title": "下肢力量 + 起跳",
  "workout": {
    "prepareSec": 15,
    "rounds": 4,
    "roundRestSec": 60,
    "skipLastRest": true,
    "exercises": [
      { "name": "雙腳全力起跳", "desc": "每 5 秒跳一次，落地屈膝停穩", "workSec": 30, "restSec": 60 }
    ]
  }
}
```

| 欄位 | 說明 | 範圍 |
|---|---|---|
| `date` | 必須和檔名一樣 | `YYYY-MM-DD` |
| `title` | 顯示在課表名稱後面 | 最多 40 字 |
| `workout.prepareSec` | 開始前準備秒數 | 0–120 |
| `workout.rounds` | 整份動作清單重複幾輪（循環訓練） | 1–10 |
| `workout.roundRestSec` | 每輪之間的休息 | 0–300 |
| `workout.skipLastRest` | 每輪最後一個動作後略過休息（改由輪間休息接手） | true / false |
| `exercises[].name` | 動作名稱 | 必填，最多 30 字 |
| `exercises[].desc` | 動作要點，休息時會預告 | 最多 120 字 |
| `exercises[].workSec` | 執行秒數 | 5–600 |
| `exercises[].restSec` | 動作後休息秒數 | 0–300 |

`exercises` 最多 24 個。想加熱身或收操（例如飛輪 3 分鐘、跑步機快走），或想做「同一個動作連做 4 組」，
就把整份流程依序展開寫在 `exercises` 裡、`rounds` 設 1：熱身放最前面、循環照輪次列出來、收操放最後。

**整份課表（含準備與所有休息）不能超過 30 分鐘。**

## 寫入流程（給排程用）

1. 寫好 `menus/YYYY-MM-DD.json`（可以一次寫好一整週）。
2. 跑 `npm run menu:check`，全部打勾才繼續；它會檢查格式、檔名和日期是否一致、總長有沒有超過 30 分鐘。
3. commit 並推到部署用的 branch。GitHub Pages / Railway 重新部署後，手機打開 App 就會拿到。

這個 repo 是公開的，菜單內容任何人都看得到，不要寫個人健康資訊。
