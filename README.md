# DC 機器人

本機器人是為了 Discord 社群管理王／活動時間所用，整合 Google Apps Script（GAS）與 Google Sheet，支援從 Discord 寫入時間紀錄以及由 GAS 反向推播通知到指定頻道。

## 使用技術

- **discord.js v14**：Discord Bot 核心與斜線指令（Slash Commands）
- **Google Apps Script（GAS）**：串接 Google Sheet 紀錄與排程通知
- **Express v5**：提供保活端點、健康檢查（`/health`）與 GAS 反向通知 API（`POST /api/notify`）

## 指令功能

- `/hello`
  - 回覆 `Hello World!`，確認機器人正常運作中。
- `/settime <message> <target_role>`
  - 修改當前頻道名稱為 `<頻道原名 "-" 前段>-<message>`。
  - 優先自動比對頻道第一個 `"-"` 前方文字對應的同名身分組並標記；若找不到對應身分組，則改標記 `target_role` 指定的備用身分組。
  - 內建每頻道 10 分鐘最多 2 次的本地節流保護，避免觸發 Discord 改名限速。
  - 成功改名後非同步將紀錄 POST 至 `GAS_URL`（若設定 `API_SECRET` 會一併附上驗證密鑰）。

## 本地開發與部署

### 1. 安裝相依套件
```bash
npm install
```

### 2. 設定環境變數
複製 `.env.example` 為 `.env` 並填入實際值：
```bash
cp .env.example .env
```

必要與常用環境變數：
| 變數名稱 | 說明 |
| --- | --- |
| `TOKEN` | Discord Bot Token |
| `CLIENT_ID` | Discord Application (Client) ID |
| `GUILD_IDS` | 要註冊斜線指令的伺服器 ID，多個請以逗號分隔（未設定時仍相容舊版 `TEST_SERVER_ID` / `BOSS_SERVER_ID` / `aassdd51263sever` / `bosssever`） |
| `GAS_URL` | Google Apps Script Web App 部署網址 |
| `API_SECRET` | Express 與 GAS 共用的驗證密鑰 |
| `NOTIFY_CHANNEL_ID` | GAS 反向通知的預設 Discord 頻道 ID |
| `NOTIFY_ROLE_ID` | GAS 反向通知的預設標記身分組 ID |
| `PORT` | HTTP 伺服器監聽埠號（預設 `3000`） |

> 機器人需要伺服器的「管理頻道（Manage Channels）」權限才能執行 `/settime` 改名。

### 3. 註冊斜線指令與啟動
```bash
npm run deploy   # 註冊斜線指令至指定伺服器
npm start        # 正式啟動
npm run dev      # 開發模式（檔案變更自動重啟）
npm run lint     # 執行 ESLint 檢查
npm test         # 執行單元測試
```

## HTTP 端點與 GAS 反向通知 API

- `GET /`：供 cron-job 保活使用，回傳 `機器人運作中！`。
- `GET /health`：回傳 JSON 健康狀態（Discord Bot 就緒回傳 `200`，尚未就緒回傳 `503`）。
- `POST /api/notify`：由 GAS 呼叫以發送 Discord 通知。
  - **驗證方式**（擇一）：
    - Header `x-api-secret: <API_SECRET>`
    - Header `Authorization: Bearer <API_SECRET>`
    - JSON Body 內的 `secret` 欄位
  - **Body 參數**：
    - `message`（必填）：通知文字（最多 1900 字元）
    - `channelId`（選填）：目標頻道 ID，未傳時使用 `NOTIFY_CHANNEL_ID`
    - `roleId`（選填）：要標記的身分組 ID，未傳時使用 `NOTIFY_ROLE_ID`；傳 `null` 或 `""` 則不標記身分組

### GAS 呼叫範例
```javascript
function sendDiscordNotify(message, channelId, roleId) {
  const url = 'https://your-bot-domain/api/notify';
  const payload = {
    message: message,
    // channelId 與 roleId 可省略，省略時使用伺服器預設值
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

## 部署工具

- **Hosting Dashboard**：部署機器人至雲端平台。
- **cron-job**：定時造訪 `/` 或 `/health`，防止雲端免費方案閒置休眠。
