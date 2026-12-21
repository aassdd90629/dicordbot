const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const {
    WINDOW_MS,
    checkChannelRenameLimit,
    recordChannelRename,
    formatRetryAfter,
    clearRenameHistory,
} = require('../utils/channelRateLimit');

describe('channelRateLimit', () => {
    beforeEach(() => {
        clearRenameHistory();
    });

    it('允許 10 分鐘內最多 2 次改名，第 3 次攔截並回傳剩餘時間', () => {
        const channelId = '111111111111111111';
        const t0 = 1_000_000;

        assert.equal(checkChannelRenameLimit(channelId, t0).allowed, true);
        recordChannelRename(channelId, t0);

        const t1 = t0 + 60_000;
        assert.equal(checkChannelRenameLimit(channelId, t1).allowed, true);
        recordChannelRename(channelId, t1);

        const t2 = t0 + 120_000;
        const blocked = checkChannelRenameLimit(channelId, t2);
        assert.equal(blocked.allowed, false);
        assert.equal(blocked.remaining, 0);
        assert.equal(blocked.retryAfterMs, WINDOW_MS - 120_000);

        // 超過第一次紀錄 10 分鐘後恢復可改名
        const t3 = t0 + WINDOW_MS + 1;
        const recovered = checkChannelRenameLimit(channelId, t3);
        assert.equal(recovered.allowed, true);
        assert.equal(recovered.remaining, 1);
    });

    it('不同頻道的改名額度互相獨立', () => {
        const now = 5_000_000;
        recordChannelRename('ch-a', now);
        recordChannelRename('ch-a', now + 1000);

        assert.equal(checkChannelRenameLimit('ch-a', now + 2000).allowed, false);
        assert.equal(checkChannelRenameLimit('ch-b', now + 2000).allowed, true);
    });

    it('formatRetryAfter 正確格式化秒數與分鐘', () => {
        assert.equal(formatRetryAfter(45_000), '45 秒');
        assert.equal(formatRetryAfter(120_000), '2 分鐘');
        assert.equal(formatRetryAfter(192_000), '3 分 12 秒');
    });
});
