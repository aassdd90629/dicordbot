const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createLogger, redactSecrets } = require('../utils/logger');

describe('utils/logger', () => {
    const originalToken = process.env.TOKEN;
    const originalSecret = process.env.API_SECRET;

    afterEach(() => {
        if (originalToken === undefined) delete process.env.TOKEN;
        else process.env.TOKEN = originalToken;
        if (originalSecret === undefined) delete process.env.API_SECRET;
        else process.env.API_SECRET = originalSecret;
    });

    it('記憶體與 app.log / error.log 嚴格維持最多 50 筆上限，且重啟可自動回載', () => {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dcbot-log-'));
        try {
            const logger = createLogger({
                logDir: tmpDir,
                maxEntries: 50,
                enableFile: true,
                enableConsole: false,
            });

            for (let i = 1; i <= 70; i++) {
                logger.info('bot', `info-${i}`);
            }
            for (let i = 1; i <= 60; i++) {
                logger.error('http:notify', `err-${i}`, new Error(`boom-${i}`));
            }

            assert.equal(logger.getLogs().length, 50);
            assert.equal(logger.getErrorLogs().length, 50);
            assert.equal(logger.getLogs()[0].message, 'err-11');
            assert.equal(logger.getLogs()[49].message, 'err-60');
            assert.ok(logger.getErrorLogs()[49].stack.includes('boom-60'));

            // 模擬重開程式後自動從磁碟回載
            const reloaded = createLogger({
                logDir: tmpDir,
                maxEntries: 50,
                enableFile: true,
                enableConsole: false,
            });
            assert.equal(reloaded.getLogs().length, 50);
            assert.equal(reloaded.getErrorLogs().length, 50);
            assert.equal(reloaded.getLogs()[49].message, 'err-60');
        } finally {
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    });

    it('自動遮罩 TOKEN、API_SECRET、Bearer 與 GAS 部署 ID', () => {
        process.env.TOKEN = 'super-secret-discord-token';
        process.env.API_SECRET = 'my-api-secret-999';

        const input =
            'token=super-secret-discord-token secret=my-api-secret-999 ' +
            'Authorization: Bearer abcdef123456 ' +
            'https://script.google.com/macros/s/AKfycbz2q_Ch48Imh9O_2znFsMsh9jGv4IdhmbBjymOzK5p1VlnatFwaOLvlOzbHLm_6nXc1/exec';

        const out = redactSecrets(input);
        assert.ok(!out.includes('super-secret-discord-token'));
        assert.ok(!out.includes('my-api-secret-999'));
        assert.ok(!out.includes('abcdef123456'));
        assert.ok(out.includes('/macros/s/AKfy***nXc1/exec'));
    });
});
