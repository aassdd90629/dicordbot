const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { describeDiscordError, sendGasRequest } = require('../utils/discordErrors');
const { createLogger } = require('../utils/logger');

describe('utils/discordErrors', () => {
    const originalFetch = global.fetch;

    afterEach(() => {
        global.fetch = originalFetch;
    });

    it('describeDiscordError 正確翻譯常見 Discord 錯誤碼', () => {
        const missingPerm = describeDiscordError({ code: 50013, status: 403, message: 'Missing Permissions' });
        assert.match(missingPerm.friendlyMessage, /權限不足/);
        assert.equal(missingPerm.discordCode, 50013);

        const unknownChannel = describeDiscordError({ code: 10003, status: 404, message: 'Unknown Channel' });
        assert.match(unknownChannel.friendlyMessage, /找不到指定頻道/);

        const rateLimited = describeDiscordError({ status: 429, message: 'Too Many Requests' });
        assert.match(rateLimited.friendlyMessage, /速率限制/);
    });

    it('sendGasRequest 偵測 GAS 回傳 HTML 登入頁的假成功並寫入錯誤日誌', async () => {
        const logger = createLogger({ enableFile: false, enableConsole: false });
        global.fetch = async () => ({
            ok: true,
            status: 200,
            headers: { get: () => 'text/html; charset=utf-8' },
            text: async () => '<!DOCTYPE html><html><title>Sign in</title></html>',
        });

        const res = await sendGasRequest(
            { message: 'ping' },
            { gasUrl: 'https://script.google.com/macros/s/TEST1234567890ABCD/exec', logger },
        );

        assert.equal(res.ok, false);
        assert.match(res.error, /HTML 頁面/);
        assert.equal(logger.getErrorLogs().length, 1);
        assert.equal(logger.getErrorLogs()[0].source, 'gas');
    });

    it('sendGasRequest 成功時回傳 ok: true 並記錄耗時', async () => {
        const logger = createLogger({ enableFile: false, enableConsole: false });
        global.fetch = async () => ({
            ok: true,
            status: 200,
            headers: { get: () => 'application/json' },
            text: async () => '{"ok":true}',
        });

        const res = await sendGasRequest(
            { message: 'ping' },
            { gasUrl: 'https://example.test/gas', apiSecret: 'sec-1234', logger },
        );

        assert.equal(res.ok, true);
        assert.equal(res.status, 200);
        assert.deepEqual(res.data, { ok: true });
        assert.equal(logger.getLogs().length, 1);
        assert.equal(logger.getLogs()[0].level, 'info');
    });

    it('sendGasRequest 偵測 GAS 回傳 HTTP 200 但 JSON success=false 的業務錯誤', async () => {
        const logger = createLogger({ enableFile: false, enableConsole: false });
        global.fetch = async () => ({
            ok: true,
            status: 200,
            headers: { get: () => 'application/json' },
            text: async () => JSON.stringify({ success: false, message: '找不到工作表 6/4' }),
        });

        const res = await sendGasRequest(
            { newName: '炎魔', message: '0604 2100' },
            { gasUrl: 'https://example.test/gas', logger },
        );

        assert.equal(res.ok, false);
        assert.equal(res.error, '找不到工作表 6/4');
        assert.equal(logger.getErrorLogs().length, 1);
        assert.match(logger.getErrorLogs()[0].message, /找不到工作表 6\/4/);
    });
});
