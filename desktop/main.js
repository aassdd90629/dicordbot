const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, shell, dialog } = require('electron');
const { BotService } = require('../bot/service');
const { parseEnvConfig, readEnvConfig, writeEnvConfig, applyEnvToProcess } = require('../utils/envStore');
const { defaultLogger } = require('../utils/logger');
const { sendGasRequest } = require('../utils/discordErrors');
const { fetchSchedule } = require('../utils/schedule');
const { readScheduleNotes, updateScheduleNote } = require('../utils/scheduleNotes');
const { createStatusIconPng } = require('./trayIcon');

const DEFAULT_PREFS = {
    autoStartBot: true,
    minimizeToTray: true,
    openAtLogin: false,
};

const STATUS_LABELS = {
    online: '已上線',
    starting: '啟動中',
    stopping: '停止中',
    error: '發生錯誤',
    stopped: '已停止',
};

let mainWindow = null;
let tray = null;
let botService = null;
let isQuitting = false;
let prefs = { ...DEFAULT_PREFS };

function getEnvPath() {
    if (!app.isPackaged) {
        return path.join(__dirname, '..', '.env');
    }

    const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
    if (portableDir) {
        const portableEnv = path.join(portableDir, '.env');
        if (fs.existsSync(portableEnv)) {
            return portableEnv;
        }
    }

    return path.join(app.getPath('userData'), '.env');
}

function getLogDir() {
    if (!app.isPackaged) {
        return path.join(__dirname, '..', 'logs');
    }

    const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
    if (portableDir) {
        const portableLogs = path.join(portableDir, 'logs');
        try {
            fs.mkdirSync(portableLogs, { recursive: true });
            return portableLogs;
        } catch {
            // 攜帶版目錄無寫入權限時退回 userData
        }
    }

    return path.join(app.getPath('userData'), 'logs');
}

function getPrefsPath() {
    return path.join(app.getPath('userData'), 'desktop-prefs.json');
}

function getScheduleNotesPath() {
    return path.join(app.getPath('userData'), 'schedule-notes.json');
}

function loadPrefs() {
    try {
        const prefsPath = getPrefsPath();
        if (fs.existsSync(prefsPath)) {
            const parsed = JSON.parse(fs.readFileSync(prefsPath, 'utf8'));
            prefs = { ...DEFAULT_PREFS, ...parsed };
        }
    } catch (error) {
        defaultLogger.warn('desktop', '讀取桌面偏好失敗，已改用預設值。', { error });
        prefs = { ...DEFAULT_PREFS };
    }
    return prefs;
}

function savePrefs(nextPrefs) {
    prefs = { ...DEFAULT_PREFS, ...prefs, ...nextPrefs };
    const prefsPath = getPrefsPath();
    fs.mkdirSync(path.dirname(prefsPath), { recursive: true });
    fs.writeFileSync(prefsPath, JSON.stringify(prefs, null, 2), 'utf8');

    try {
        app.setLoginItemSettings({
            openAtLogin: Boolean(prefs.openAtLogin),
            args: ['--hidden'],
        });
    } catch (error) {
        defaultLogger.warn('desktop', '設定開機自啟失敗。', { error });
    }

    return prefs;
}

function createTrayIcon(status) {
    const png = createStatusIconPng(status, 32);
    return nativeImage.createFromBuffer(png);
}

function showMainWindow() {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) {
        mainWindow.restore();
    }
    mainWindow.show();
    mainWindow.focus();
}

function updateTray(statusSnapshot) {
    if (!tray) return;
    const state = statusSnapshot?.status || 'stopped';
    const label = STATUS_LABELS[state] || state;
    const tagSuffix = statusSnapshot?.botTag ? ` (${statusSnapshot.botTag})` : '';

    tray.setImage(createTrayIcon(state));
    tray.setToolTip(`DC Bot 控制台 — ${label}${tagSuffix}`);

    const isRunning = state === 'online' || state === 'starting';

    const menu = Menu.buildFromTemplate([
        {
            label: `狀態：${label}${tagSuffix}`,
            enabled: false,
        },
        { type: 'separator' },
        {
            label: '顯示主視窗',
            click: () => showMainWindow(),
        },
        { type: 'separator' },
        {
            label: '啟動機器人',
            enabled: !isRunning && state !== 'stopping',
            click: () => {
                botService.start().catch(() => {});
            },
        },
        {
            label: '停止機器人',
            enabled: isRunning,
            click: () => {
                botService.stop().catch(() => {});
            },
        },
        {
            label: '重新啟動',
            enabled: state !== 'stopping',
            click: () => {
                botService.restart().catch(() => {});
            },
        },
        {
            label: '註冊斜線指令',
            click: () => {
                botService.deploy().catch(() => {});
            },
        },
        { type: 'separator' },
        {
            label: '離開程式',
            click: () => {
                isQuitting = true;
                app.quit();
            },
        },
    ]);

    tray.setContextMenu(menu);
}

function sendToRenderer(channel, payload) {
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(channel, payload);
    }
}

function createWindow(startHidden) {
    mainWindow = new BrowserWindow({
        width: 1120,
        height: 760,
        minWidth: 920,
        minHeight: 620,
        show: !startHidden,
        title: 'Discord Bot 控制台',
        backgroundColor: '#0b0d14',
        icon: nativeImage.createFromBuffer(createStatusIconPng('online', 64)),
        autoHideMenuBar: true,
        titleBarStyle: 'hidden',
        titleBarOverlay: {
            color: '#0e111a',
            symbolColor: '#b9c2d6',
            height: 38,
        },
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
        },
    });

    mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

    mainWindow.webContents.on('render-process-gone', (_event, details) => {
        defaultLogger.error('desktop', `桌面渲染程序異常結束：${details.reason}`, {
            exitCode: details.exitCode,
        });
    });

    mainWindow.on('close', event => {
        if (!isQuitting && prefs.minimizeToTray) {
            event.preventDefault();
            mainWindow.hide();
        }
    });

    mainWindow.on('closed', () => {
        mainWindow = null;
    });
}

function registerIpcHandlers() {
    ipcMain.handle('bot:getStatus', () => botService.getStatus());
    ipcMain.handle('bot:getLogs', () => botService.getLogs());
    ipcMain.handle('bot:clearLogs', () => {
        botService.clearLogs();
        return { ok: true };
    });

    ipcMain.handle('logs:openFolder', async () => {
        const logDir = defaultLogger.getLogDir();
        fs.mkdirSync(logDir, { recursive: true });
        const errMsg = await shell.openPath(logDir);
        if (errMsg) {
            defaultLogger.error('desktop', `無法開啟 Log 資料夾：${errMsg}`, { logDir });
            return { ok: false, error: errMsg };
        }
        return { ok: true, logDir };
    });

    ipcMain.handle('bot:start', async () => {
        try {
            const status = await botService.start();
            return { ok: true, status };
        } catch (error) {
            return { ok: false, error: error?.message || String(error) };
        }
    });

    ipcMain.handle('bot:stop', async () => {
        try {
            const status = await botService.stop();
            return { ok: true, status };
        } catch (error) {
            return { ok: false, error: error?.message || String(error) };
        }
    });

    ipcMain.handle('bot:restart', async () => {
        try {
            const status = await botService.restart();
            return { ok: true, status };
        } catch (error) {
            return { ok: false, error: error?.message || String(error) };
        }
    });

    ipcMain.handle('bot:deploy', async () => {
        try {
            const result = await botService.deploy();
            return { ok: true, result };
        } catch (error) {
            return { ok: false, error: error?.message || String(error) };
        }
    });

    ipcMain.handle('bot:testNotify', async (_event, payload) => {
        const status = botService.getStatus();
        if (!status.botReady) {
            const msg = '請先啟動並等待機器人上線後再測試通知。';
            defaultLogger.warn('desktop', `快速測試通知中止：${msg}`);
            return { ok: false, error: msg };
        }

        const secret = process.env.API_SECRET;
        if (!secret) {
            const msg = '請先在「環境設定」填入 API_SECRET。';
            defaultLogger.error('desktop', `快速測試通知失敗：${msg}`);
            return { ok: false, error: msg };
        }

        try {
            const isAsciiSecret = /^[\x20-\x7e]+$/.test(secret);
            const headers = { 'Content-Type': 'application/json' };
            const bodyPayload = {
                message: payload?.message,
                channelId: payload?.channelId || undefined,
                roleId: payload?.roleId === '' ? null : payload?.roleId,
            };

            if (isAsciiSecret) {
                headers['x-api-secret'] = secret;
            } else {
                // HTTP Header 不允許非 ASCII 字元（例如中文），自動改由 JSON body 傳遞並提醒更換
                bodyPayload.secret = secret;
                defaultLogger.warn(
                    'desktop',
                    '偵測到 API_SECRET 含有中文或非 ASCII 字元，已改由 JSON body 傳送；建議至「環境設定」改為純英數隨機密鑰。',
                );
            }

            const response = await fetch(`http://127.0.0.1:${status.port}/api/notify`, {
                method: 'POST',
                headers,
                body: JSON.stringify(bodyPayload),
                signal: AbortSignal.timeout(10_000),
            });

            const data = await response.json().catch(() => ({}));
            if (!response.ok) {
                const errMsg = data.error || `HTTP ${response.status}`;
                defaultLogger.error('desktop', `快速測試通知失敗：${errMsg}`, {
                    httpStatus: response.status,
                    reqId: data.reqId,
                    discordCode: data.discordCode,
                });
                return { ok: false, error: errMsg };
            }

            defaultLogger.info('desktop', `快速測試通知已成功送出至頻道 ${data.channelId}`, {
                reqId: data.reqId,
                messageId: data.messageId,
            });
            return { ok: true, data };
        } catch (error) {
            const errMsg = error?.message || String(error);
            defaultLogger.error('desktop', `快速測試通知連線失敗：${errMsg}`, { error });
            return { ok: false, error: errMsg };
        }
    });

    ipcMain.handle('bot:testGas', async () => {
        defaultLogger.info('desktop', '開始執行 GAS_URL 連線測試...');
        return sendGasRequest({
            user: 'DesktopConsole',
            newName: '連線測試',
            message: 'ping',
            test: true,
        });
    });

    ipcMain.handle('schedule:fetch', async () => {
        return fetchSchedule({ logger: defaultLogger });
    });

    ipcMain.handle('schedule:getNotes', () => {
        return readScheduleNotes(getScheduleNotesPath());
    });

    ipcMain.handle('schedule:saveNote', (_event, payload) => {
        try {
            const notes = updateScheduleNote(
                getScheduleNotesPath(),
                payload?.key,
                payload?.note,
            );
            return { ok: true, notes };
        } catch (error) {
            const msg = error?.message || String(error);
            defaultLogger.error('schedule', `儲存時間表備註失敗：${msg}`, { error });
            return { ok: false, error: msg };
        }
    });

    ipcMain.handle('config:get', () => {
        const envPath = getEnvPath();
        return {
            env: readEnvConfig(envPath),
            prefs: { ...prefs },
            envPath,
            logDir: defaultLogger.getLogDir(),
            isPackaged: app.isPackaged,
            appVersion: app.getVersion(),
        };
    });

    ipcMain.handle('config:importEnvFile', async () => {
        try {
            const result = await dialog.showOpenDialog(mainWindow, {
                title: '選擇要匯入的 .env 設定檔',
                properties: ['openFile'],
                filters: [
                    { name: '環境設定檔 (.env)', extensions: ['env', 'txt'] },
                    { name: '所有檔案', extensions: ['*'] },
                ],
            });

            if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
                return { ok: true, canceled: true };
            }

            const filePath = result.filePaths[0];
            const stat = fs.statSync(filePath);
            if (stat.size > 256 * 1024) {
                const msg = '選擇的檔案過大（上限 256 KB），請確認是否為文字格式的 .env 檔案。';
                defaultLogger.warn('desktop', `匯入 .env 失敗：${msg}`, { fileName: path.basename(filePath) });
                return { ok: false, error: msg };
            }

            const raw = fs.readFileSync(filePath, 'utf8');
            const { env, filledKeys } = parseEnvConfig(raw);
            const fileName = path.basename(filePath);

            defaultLogger.info('desktop', `已匯入 ${fileName}（自動解析 ${filledKeys.length} 個欄位）`, {
                fileName,
                filledKeys,
            });

            return { ok: true, canceled: false, env, filledKeys, fileName };
        } catch (error) {
            const msg = error?.message || String(error);
            defaultLogger.error('desktop', `匯入 .env 失敗：${msg}`, { error });
            return { ok: false, error: msg };
        }
    });

    ipcMain.handle('config:save', (_event, payload) => {
        try {
            const envPath = getEnvPath();
            const savedEnv = writeEnvConfig(envPath, payload?.env || {});
            const savedPrefs = savePrefs(payload?.prefs || {});
            defaultLogger.info('desktop', `已儲存設定檔：${envPath}`);
            sendToRenderer('bot:status', botService.getStatus());
            return { ok: true, env: savedEnv, prefs: savedPrefs };
        } catch (error) {
            defaultLogger.error('desktop', `儲存設定檔失敗：${error?.message || error}`, { error });
            return { ok: false, error: error?.message || String(error) };
        }
    });

    ipcMain.handle('shell:openExternal', async (_event, url) => {
        if (typeof url !== 'string') return { ok: false };
        if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(url) || url.startsWith('https://')) {
            await shell.openExternal(url);
            return { ok: true };
        }
        return { ok: false, error: '不允許開啟此網址協定' };
    });
}

process.on('uncaughtException', error => {
    defaultLogger.error('process', `桌面程序未捕獲例外：${error?.message || error}`, { error });
});

process.on('unhandledRejection', reason => {
    defaultLogger.error('process', `桌面程序未處理 Promise 拒絕：${reason?.message || reason}`, {
        error: reason instanceof Error ? reason : undefined,
    });
});

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
    app.quit();
} else {
    app.on('second-instance', () => {
        showMainWindow();
    });

    app.whenReady().then(async () => {
        defaultLogger.configure({
            logDir: getLogDir(),
            maxEntries: 50,
            enableFile: true,
        });

        loadPrefs();

        const envPath = getEnvPath();
        const envConfig = readEnvConfig(envPath);
        applyEnvToProcess(envConfig);

        botService = new BotService({
            commandsDir: path.join(__dirname, '..', 'commands'),
            logger: defaultLogger,
        });

        botService.on('status', status => {
            updateTray(status);
            sendToRenderer('bot:status', status);
        });

        botService.on('log', entry => {
            sendToRenderer('bot:log', entry);
        });

        botService.on('logs-cleared', () => {
            sendToRenderer('bot:logs-cleared');
        });

        const startHidden = process.argv.includes('--hidden');
        createWindow(startHidden);

        tray = new Tray(createTrayIcon('stopped'));
        tray.on('click', () => showMainWindow());
        tray.on('double-click', () => showMainWindow());
        updateTray(botService.getStatus());

        registerIpcHandlers();

        if (prefs.autoStartBot && process.env.TOKEN) {
            botService.start().catch(() => {});
        } else if (!process.env.TOKEN) {
            defaultLogger.warn('desktop', '尚未設定 TOKEN，請前往「環境設定」填入 Discord Bot Token。');
        }
    });

    app.on('before-quit', async event => {
        if (!botService || botService.getStatus().status === 'stopped') {
            return;
        }
        event.preventDefault();
        isQuitting = true;
        await botService.stop().catch(() => {});
        app.exit(0);
    });

    app.on('window-all-closed', () => {
        if (isQuitting) {
            app.quit();
        }
    });
}
