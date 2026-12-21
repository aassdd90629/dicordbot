const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { Collection, MessageFlags } = require('discord.js');
const settime = require('../commands/settime');
const { clearRenameHistory } = require('../utils/channelRateLimit');

function createMockInteraction({
    channelName = '炎魔-1200',
    message = '1430',
    roles = [],
    fallbackRole = { id: '999999999999999999', name: '備用身分組' },
    setNameImpl = async () => {},
} = {}) {
    const replies = [];
    const editReplies = [];
    const followUps = [];
    let deferred = false;
    let deletedReply = false;
    const renamedTo = [];

    const roleCollection = new Collection();
    roleCollection.set('guild-1', { id: 'guild-1', name: '@everyone' });
    for (const r of roles) {
        roleCollection.set(r.id, r);
    }

    const interaction = {
        inGuild: () => true,
        guild: {
            id: 'guild-1',
            roles: { cache: roleCollection },
        },
        channel: {
            id: '222222222222222222',
            name: channelName,
            setName: async name => {
                renamedTo.push(name);
                return setNameImpl(name);
            },
        },
        user: { tag: 'tester#0001' },
        options: {
            getString: () => message,
            getRole: () => fallbackRole,
        },
        reply: async payload => {
            replies.push(payload);
        },
        deferReply: async () => {
            deferred = true;
        },
        editReply: async payload => {
            editReplies.push(payload);
        },
        deleteReply: async () => {
            deletedReply = true;
        },
        followUp: async payload => {
            followUps.push(payload);
        },
    };

    return {
        interaction,
        getState: () => ({ replies, editReplies, followUps, deferred, deletedReply, renamedTo }),
    };
}

describe('commands/settime', () => {
    const originalFetch = global.fetch;
    const originalGasUrl = process.env.GAS_URL;
    const originalSecret = process.env.API_SECRET;

    beforeEach(() => {
        clearRenameHistory();
        delete process.env.GAS_URL;
        delete process.env.API_SECRET;
    });

    afterEach(() => {
        global.fetch = originalFetch;
        if (originalGasUrl === undefined) delete process.env.GAS_URL;
        else process.env.GAS_URL = originalGasUrl;
        if (originalSecret === undefined) delete process.env.API_SECRET;
        else process.env.API_SECRET = originalSecret;
    });

    it('優先標記頻道 "-" 前方同名的身分組，並送出 GAS 紀錄', async () => {
        process.env.GAS_URL = 'https://example.test/gas';
        process.env.API_SECRET = 'top-secret';

        const fetchCalls = [];
        global.fetch = async (url, init) => {
            fetchCalls.push({ url, init });
            return { ok: true, status: 200, text: async () => 'ok' };
        };

        const { interaction, getState } = createMockInteraction({
            channelName: '炎魔-1200',
            message: '1430',
            roles: [{ id: '123456789012345678', name: '炎魔' }],
            fallbackRole: { id: '999999999999999999', name: '備用身分組' },
        });

        await settime.execute(interaction);
        // 等待非同步 sendToGas 完成
        await new Promise(resolve => setTimeout(resolve, 10));

        const state = getState();
        assert.equal(state.deferred, true);
        assert.deepEqual(state.renamedTo, ['炎魔-1430']);
        assert.equal(state.editReplies.length, 1);
        assert.equal(state.editReplies[0].content, '<@&123456789012345678> 1430');
        assert.deepEqual(state.editReplies[0].allowedMentions, { roles: ['123456789012345678'] });

        assert.equal(fetchCalls.length, 1);
        assert.equal(fetchCalls[0].url, 'https://example.test/gas');
        assert.equal(fetchCalls[0].init.headers['Content-Type'], 'application/json');
        const body = JSON.parse(fetchCalls[0].init.body);
        assert.deepEqual(body, {
            user: 'tester#0001',
            newName: '炎魔',
            message: '1430',
            channelId: '222222222222222222',
            secret: 'top-secret',
        });
    });

    it('找不到頻道 "-" 前方同名身分組時，退回使用 target_role', async () => {
        const { interaction, getState } = createMockInteraction({
            channelName: '神秘王-1200',
            message: '1500',
            roles: [{ id: '123456789012345678', name: '其他王' }],
            fallbackRole: { id: '999999999999999999', name: '備用身分組' },
        });

        await settime.execute(interaction);

        const state = getState();
        assert.equal(state.editReplies[0].content, '<@&999999999999999999> 1500');
    });

    it('名稱相同時直接以 Ephemeral 回覆且不呼叫 setName', async () => {
        const { interaction, getState } = createMockInteraction({
            channelName: 'boss-1430',
            message: '1430',
        });

        await settime.execute(interaction);

        const state = getState();
        assert.equal(state.deferred, false);
        assert.equal(state.renamedTo.length, 0);
        assert.equal(state.replies.length, 1);
        assert.equal(state.replies[0].flags, MessageFlags.Ephemeral);
    });

    it('同頻道 10 分鐘內超過 2 次修改時提前攔截', async () => {
        const run1 = createMockInteraction({ channelName: '炎魔-1000', message: '1100' });
        const run2 = createMockInteraction({ channelName: '炎魔-1100', message: '1200' });
        const run3 = createMockInteraction({ channelName: '炎魔-1200', message: '1300' });

        await settime.execute(run1.interaction);
        await settime.execute(run2.interaction);
        await settime.execute(run3.interaction);

        const state3 = run3.getState();
        assert.equal(state3.deferred, false);
        assert.equal(state3.renamedTo.length, 0);
        assert.equal(state3.replies.length, 1);
        assert.equal(state3.replies[0].flags, MessageFlags.Ephemeral);
        assert.match(state3.replies[0].content, /10 分鐘內只能修改 2 次/);
    });

    it('setName 失敗時刪除公開等待回覆並送出 Ephemeral 錯誤訊息', async () => {
        const { interaction, getState } = createMockInteraction({
            channelName: '炎魔-1000',
            message: '1100',
            setNameImpl: async () => {
                const err = new Error('Missing Permissions');
                err.code = 50013;
                err.status = 403;
                throw err;
            },
        });

        await settime.execute(interaction);

        const state = getState();
        assert.equal(state.deferred, true);
        assert.equal(state.deletedReply, true);
        assert.equal(state.followUps.length, 1);
        assert.equal(state.followUps[0].flags, MessageFlags.Ephemeral);
        assert.match(state.followUps[0].content, /管理頻道/);
    });
});
