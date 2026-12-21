const express = require('express');
const { verifyApiSecret } = require('./middleware/auth');
const { createNotifyRouter } = require('./routes/notify');
const { defaultLogger } = require('../utils/logger');

/**
 * 建立 Express 應用程式，包含存活端點、健康檢查與 GAS 反向通知 API。
 * @param {import('discord.js').Client} client
 */
function createApp(client) {
    const app = express();

    app.use(express.json({ limit: '100kb' }));

    // 保留原路徑供 cron-job 保活使用
    app.get('/', (req, res) => {
        res.send('機器人運作中！');
    });

    app.get('/health', (req, res) => {
        const botReady = Boolean(client && client.isReady());
        const statusCode = botReady ? 200 : 503;

        res.status(statusCode).json({
            status: botReady ? 'ok' : 'starting',
            botReady,
            uptimeSeconds: Math.floor(process.uptime()),
        });
    });

    app.use('/api/notify', verifyApiSecret, createNotifyRouter(client));

    // eslint-disable-next-line no-unused-vars
    app.use((err, req, res, next) => {
        if (err && err.type === 'entity.parse.failed') {
            defaultLogger.warn('http:server', '收到格式錯誤的 JSON 請求內容。', {
                path: req.originalUrl,
                httpStatus: 400,
            });
            return res.status(400).json({ ok: false, error: 'Invalid JSON payload' });
        }

        defaultLogger.error('http:server', `Express 未預期錯誤：${err?.message || err}`, {
            path: req.originalUrl,
            error: err,
        });
        return res.status(500).json({ ok: false, error: 'Internal server error' });
    });

    return app;
}

module.exports = { createApp };
