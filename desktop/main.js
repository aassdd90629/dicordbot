const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, shell } = require('electron');
const { BotService } = require('../bot/service');
const { readEnvConfig, writeEnvConfig, applyEnvToProcess } = require('../utils/envStore');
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

    // 攜帶版 exe 若同資料夾已放有 .env，優先讀取同層 .env
    const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
    if (portableDir) {
        const portableEnv = path.join(portableDir, '.env');
        if (fs.existsSync(portableEnv)) {
            return portableEnv;
        }
    }

    return path.join(app.getPath('userData'), '.env');
}

function getPrefsPath() {
    return path.join(app.getPath('userData'), 'desktop-prefs.json');
}

function loadPrefs() {
    try {
        const prefsPath = getPrefsPath();
        if (fs.existsSync(prefsPath)) {
            const parsed = JSON.parse(fs.readFileSync(prefsPath, 'utf8'));
            prefs = { ...DEFAULT_PREFS, ...parsed };
        }
    } catch (error) {
        console.warn('[desktop] 讀取桌面偏好失敗，使用預設值:', error?.message || error);
        prefs = { ...DEFAULT_PREFS };
    }
    return prefs;
}

function savePrefs(nextPrefs) {
    prefs = { ...DEFAULT_PREFS, ...prefs, ...nextPrefs };
    const prefsPath = getPrefsPath();
    fs.mkdirSync(path.dirname(prefsPath), { recursive: true });
    fs.writeFileSync(prefsPath, JSON.stringify(prefs, null, 2), 'utf8');

    // 設定 Windows 登入自動啟動（打包後或開發模式下皆可嘗試設定）
    try {
        app.setLoginItemSettings({
            openAtLogin: Boolean(prefs.openAtLogin),
            args: ['--hidden'],
        });
    } catch (error) {
        console.warn('[desktop] 設定開機自啟失敗:', error?.message || error);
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
            return { ok: false, error: '請先啟動並等待機器人上線後再測試通知。' };
        }

        const secret = process.env.API_SECRET;
        if (!secret) {
            return { ok: false, error: '請先在「環境設定」填入 API_SECRET。' };
        }

        try {
            const response = await fetch(`http://127.0.0.1:${status.port}/api/notify`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-api-secret': secret,
                },
                body: JSON.stringify({
                    message: payload?.message,
                    channelId: payload?.channelId || undefined,
                    roleId: payload?.roleId === '' ? null : payload?.roleId,
                }),
                signal: AbortSignal.timeout(10_000),
            });

            const data = await response.json().catch(() => ({}));
            if (!response.ok) {
                return { ok: false, error: data.error || `HTTP ${response.status}` };
            }

            botService.log('info', `[notify] 測試通知已送出至頻道 ${data.channelId}`);
            return { ok: true, data };
        } catch (error) {
            return { ok: false, error: error?.message || String(error) };
        }
    });

    ipcMain.handle('config:get', () => {
        const envPath = getEnvPath();
        return {
            env: readEnvConfig(envPath),
            prefs: { ...prefs },
            envPath,
            isPackaged: app.isPackaged,
            appVersion: app.getVersion(),
        };
    });

    ipcMain.handle('config:save', (_event, payload) => {
        try {
            const envPath = getEnvPath();
            const savedEnv = writeEnvConfig(envPath, payload?.env || {});
            const savedPrefs = savePrefs(payload?.prefs || {});
            botService.log('info', `已儲存設定檔：${envPath}`);
            sendToRenderer('bot:status', botService.getStatus());
            return { ok: true, env: savedEnv, prefs: savedPrefs };
        } catch (error) {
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

// 確保同時間只執行一個桌面 App 實例（避免雙開兩隻機器人）
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
    app.quit();
} else {
    app.on('second-instance', () => {
        showMainWindow();
    });

    app.whenReady().then(async () => {
        loadPrefs();

        const envPath = getEnvPath();
        const envConfig = readEnvConfig(envPath);
        applyEnvToProcess(envConfig);

        botService = new BotService({
            commandsDir: path.join(__dirname, '..', 'commands'),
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
            botService.log('warn', '尚未設定 TOKEN，請前往「環境設定」填入 Discord Bot Token。');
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
