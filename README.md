# DC 機器人（含 Windows 桌面控制台 App）

本專案為 Discord 社群管理王／活動時間專用機器人，整合 **Google Apps Script（GAS）** 與 **Google Sheet**，並提供 **Electron Windows 桌面常駐控制台**，讓你不需開著 IDE 即可一鍵管理機器人、即時監控日誌與調整設定。

## 專案架構

```text
├── bot/
│   └── service.js          # 可重用的 BotService 核心（狀態管理、日誌緩衝、啟動／停止／重啟）
├── commands/
│   ├── hello.js            # /hello 健康檢查指令
│   └── settime.js          # /settime 修改頻道時間 + 標記身分組 + 同步 GAS
├── server/
│   ├── app.js              # Express 應用（/ 保活、/health 健康檢查、/api/notify 路由）
│   ├── middleware/auth.js  # API_SECRET 定時雜湊驗證
│   └── routes/notify.js    # GAS 反向推播 Discord 通知端點
├── desktop/
│   ├── main.js             # Electron 主程序（單實例鎖、系統匣 Tray、開機自啟、IPC）
│   ├── preload.js          # contextBridge 安全 IPC 橋接層
│   ├── trayIcon.js         # 動態狀態 PNG 圖示產生器
│   └── renderer/           # 桌面管理介面（總覽／時間表／即時日誌／環境設定）
├── utils/
│   ├── channelRateLimit.js # 每頻道 10 分鐘最多 2 次改名本地節流器
│   ├── envStore.js         # 保留註解的 .env 讀寫模組
│   ├── loadCommands.js     # 共用斜線指令載入器
│   └── schedule.js         # Google Sheet 未來 7 天時間表抓取與格式化模組
├── index.js                # 純 CLI／雲端部署入口
└── deploy-commands.js      # 斜線指令註冊腳本
```

## 主要功能

### Discord 斜線指令
- `/hello`：回覆 `Hello World!`，確認機器人正常運作中。
- `/settime <message> <target_role>`：
  - 修改當前頻道名稱為 `<頻道原名 "-" 前段>-<message>`。
  - 優先自動比對頻道第一個 `"-"` 前方文字的同名身分組並標記；若找不到則改標記 `target_role`。
  - 內建每頻道 10 分鐘最多 2 次的本地節流保護，避免觸發 Discord 改名限速與 3 秒互動逾時。
  - 成功改名後非同步 POST 至 `GAS_URL`（含 `API_SECRET`）。

### Windows 桌面控制台（Electron）
- **系統匣常駐**：關閉視窗預設縮小至右下角系統匣，依機器人狀態動態變換圖示顏色（綠＝上線、黃＝啟動中、紅＝錯誤、灰＝停止）。
- **總覽面板**：一鍵啟動／停止／重啟機器人、註冊斜線指令、即時運作計時器、連線伺服器數與 GAS 整合狀態，並支援直接發送 `/api/notify` 測試通知。
- **時間表**：點擊「抓取時間表」按鈕後，並行透過兩個獨立讀取腳本（[GAS-schedule.js](notes/GAS-schedule.js) 與 [GAS-schedule_2.js](notes/GAS-schedule_2.js)）抓取兩份不同格式試算表的未來 7 天排程，無排程自動略過，合併排序後條列顯示，並支援來源篩選、每筆小備註輸入框與一鍵複製清單。
- **即時日誌**：依 `INFO` / `WARN` / `ERROR` 篩選、關鍵字搜尋、自動捲動與一鍵複製。
- **環境設定介面**：直接在視窗內編輯並儲存 `.env`（Token 與 Secret 預設遮罩），並可勾選 **Windows 登入時自動於背景啟動**。

## 開發與使用方式

### 1. 安裝相依套件
```bash
npm install
```

### 2. 設定環境變數
複製 `.env.example` 為 `.env` 並填入實際值（或直接啟動桌面 App 於「環境設定」頁填寫）：
```bash
cp .env.example .env
```

| 變數名稱 | 說明 |
| --- | --- |
| `TOKEN` | Discord Bot Token |
| `CLIENT_ID` | Discord Application (Client) ID |
| `GUILD_IDS` | 要註冊斜線指令的伺服器 ID，多個請以逗號分隔（相容舊版 `TEST_SERVER_ID` / `BOSS_SERVER_ID` / `aassdd51263sever` / `bosssever`） |
| `GAS_URL` | Google Apps Script Web App 部署網址（`/settime` 寫入試算表用，`notes/GAS-code.js`） |
| `SCHEDULE_GAS_URL` | 時間表 1 讀取 GAS 網址（分日工作表版 `notes/GAS-schedule.js`：B 班名 / F 時間） |
| `SCHEDULE_GAS_URL_2` | 時間表 2 讀取 GAS 網址（第 2 工作表版 `notes/GAS-schedule_2.js`：B 團名 / D 時間 / E 日期 / F 備註） |
| `API_SECRET` | Express 與 GAS 共用的驗證密鑰 |
| `NOTIFY_CHANNEL_ID` | GAS 反向通知的預設 Discord 頻道 ID |
| `NOTIFY_ROLE_ID` | GAS 反向通知的預設標記身分組 ID |
| `PORT` | HTTP 伺服器監聽埠號（預設 `3000`） |

> 機器人需要伺服器的「管理頻道（Manage Channels）」權限才能執行 `/settime` 改名。

### 3. 常用指令
```bash
npm run desktop         # 啟動 Electron 桌面控制台（開發模式）
npm run build:win       # 自動升版（1.0 → 1.1 → 1.2）並打包 Windows 攜帶版 .exe（輸出於 dist/）
npm run build:win:major # 升大版（1.x → 2.0）並打包
npm run build:win:same  # 維持目前版本號重新打包
npm run deploy          # 註冊斜線指令至指定伺服器
npm start          # 純命令列模式啟動（適合伺服器／雲端／pm2）
npm run dev        # 純命令列開發模式（檔案變更自動重啟）
npm run lint       # 執行 ESLint 檢查
npm test           # 執行單元測試
```

## HTTP 端點與 GAS 反向通知 API

- `GET /`：保活端點，回傳 `機器人運作中！`。
- `GET /health`：回傳 JSON 健康狀態（Discord Bot 就緒回傳 `200`，尚未就緒回傳 `503`）。
- `POST /api/notify`：由 GAS 呼叫以發送 Discord 通知。
  - **驗證方式**（擇一）：`x-api-secret` Header、`Authorization: Bearer <API_SECRET>` 或 JSON Body 的 `secret` 欄位。
  - **Body 參數**：`message`（必填，最多 1900 字元）、`channelId`（選填，預設 `NOTIFY_CHANNEL_ID`）、`roleId`（選填，預設 `NOTIFY_ROLE_ID`；傳 `null` 或 `""` 不標記）。

### GAS 呼叫範例
```javascript
function sendDiscordNotify(message, channelId, roleId) {
  const url = 'https://your-bot-domain/api/notify';
  const payload = {
    message: message,
    ...(channelId ? { channelId: channelId } : {}),
    ...(roleId !== undefined ? { roleId: roleId } : {}),
  };

  UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    headers: {
      'x-api-secret': PropertiesService.getScriptProperties().getProperty('API_SECRET'),
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });
}
```
