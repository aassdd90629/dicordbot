const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server/app');

async function startTestServer(client) {
    const app = createApp(client);
    const server = await new Promise(resolve => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const { port } = server.address();
    return {
        baseUrl: `http://127.0.0.1:${port}`,
        close: () => new Promise(resolve => server.close(resolve)),
    };
}

describe('Express server & GAS notify API', () => {
    const originalSecret = process.env.API_SECRET;
    const originalChannel = process.env.NOTIFY_CHANNEL_ID;
    const originalRole = process.env.NOTIFY_ROLE_ID;

    beforeEach(() => {
        process.env.API_SECRET = 'test-secret-123';
        process.env.NOTIFY_CHANNEL_ID = '111111111111111111';
        process.env.NOTIFY_ROLE_ID = '222222222222222222';
    });

    afterEach(() => {
        if (originalSecret === undefined) delete process.env.API_SECRET;
        else process.env.API_SECRET = originalSecret;
        if (originalChannel === undefined) delete process.env.NOTIFY_CHANNEL_ID;
        else process.env.NOTIFY_CHANNEL_ID = originalChannel;
        if (originalRole === undefined) delete process.env.NOTIFY_ROLE_ID;
        else process.env.NOTIFY_ROLE_ID = originalRole;
    });

    it('GET /health 在 Bot 未就緒時回傳 503，就緒時回傳 200', async () => {
        let ready = false;
        const mockClient = { isReady: () => ready };
        const { baseUrl, close } = await startTestServer(mockClient);

        try {
            const res1 = await fetch(`${baseUrl}/health`);
            assert.equal(res1.status, 503);
            const body1 = await res1.json();
            assert.equal(body1.botReady, false);

            ready = true;
            const res2 = await fetch(`${baseUrl}/health`);
            assert.equal(res2.status, 200);
            const body2 = await res2.json();
            assert.equal(body2.status, 'ok');
            assert.equal(body2.botReady, true);
        } finally {
            await close();
        }
    });

    it('POST /api/notify 拒絕缺少或錯誤的 API_SECRET', async () => {
        const mockClient = { isReady: () => true };
        const { baseUrl, close } = await startTestServer(mockClient);

        try {
            const res = await fetch(`${baseUrl}/api/notify`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-api-secret': 'wrong-secret',
                },
                body: JSON.stringify({ message: '測試通知' }),
            });
            assert.equal(res.status, 401);
        } finally {
            await close();
        }
    });

    it('POST /api/notify 驗證通過時發送通知至預設頻道與身分組（支援 body.secret）', async () => {
        const sentPayloads = [];
        const mockClient = {
            isReady: () => true,
            channels: {
                fetch: async id => ({
                    id,
                    isTextBased: () => true,
                    send: async payload => {
                        sentPayloads.push({ id, payload });
                        return { id: 'msg-001' };
                    },
                }),
            },
        };

        const { baseUrl, close } = await startTestServer(mockClient);

        try {
            const res = await fetch(`${baseUrl}/api/notify`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    secret: 'test-secret-123',
                    message: '炎魔將於 5 分鐘後重生！',
                }),
            });

            assert.equal(res.status, 200);
            const data = await res.json();
            assert.deepEqual(data, {
                ok: true,
                channelId: '111111111111111111',
                messageId: 'msg-001',
            });

            assert.equal(sentPayloads.length, 1);
            assert.equal(
                sentPayloads[0].payload.content,
                '<@&222222222222222222> 炎魔將於 5 分鐘後重生！',
            );
            assert.deepEqual(sentPayloads[0].payload.allowedMentions, {
                roles: ['222222222222222222'],
            });
        } finally {
            await close();
        }
    });

    it('POST /api/notify 支援覆蓋 channelId 與取消 roleId 標記', async () => {
        const sentPayloads = [];
        const mockClient = {
            isReady: () => true,
            channels: {
                fetch: async id => ({
                    id,
                    isTextBased: () => true,
                    send: async payload => {
                        sentPayloads.push({ id, payload });
                        return { id: 'msg-002' };
                    },
                }),
            },
        };

        const { baseUrl, close } = await startTestServer(mockClient);

        try {
            const res = await fetch(`${baseUrl}/api/notify`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: 'Bearer test-secret-123',
                },
                body: JSON.stringify({
                    message: '純文字公告',
                    channelId: '333333333333333333',
                    roleId: null,
                }),
            });

            assert.equal(res.status, 200);
            assert.equal(sentPayloads[0].id, '333333333333333333');
            assert.equal(sentPayloads[0].payload.content, '純文字公告');
            assert.deepEqual(sentPayloads[0].payload.allowedMentions, { parse: [] });
        } finally {
            await close();
        }
    });
});
