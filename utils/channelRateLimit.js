const WINDOW_MS = 10 * 60 * 1000;
const MAX_RENAMES_PER_WINDOW = 2;

const renameHistory = new Map();

/**
 * 清理已過期的改名紀錄並回傳仍在視窗內的時間戳陣列。
 * @param {string} channelId
 * @param {number} now
 * @returns {number[]}
 */
function getActiveTimestamps(channelId, now = Date.now()) {
    const timestamps = renameHistory.get(channelId) || [];
    const active = timestamps.filter(ts => now - ts < WINDOW_MS);

    if (active.length > 0) {
        renameHistory.set(channelId, active);
    } else {
        renameHistory.delete(channelId);
    }

    return active;
}

/**
 * 檢查指定頻道是否仍可修改名稱（Discord 限制：每 10 分鐘最多 2 次）。
 * @param {string} channelId
 * @param {number} [now]
 * @returns {{ allowed: boolean, remaining: number, retryAfterMs: number }}
 */
function checkChannelRenameLimit(channelId, now = Date.now()) {
    const active = getActiveTimestamps(channelId, now);

    if (active.length < MAX_RENAMES_PER_WINDOW) {
        return {
            allowed: true,
            remaining: MAX_RENAMES_PER_WINDOW - active.length,
            retryAfterMs: 0,
        };
    }

    const oldest = active[0];
    const retryAfterMs = Math.max(0, WINDOW_MS - (now - oldest));

    return {
        allowed: false,
        remaining: 0,
        retryAfterMs,
    };
}

/**
 * 紀錄一次頻道改名成功時間。
 * @param {string} channelId
 * @param {number} [now]
 */
function recordChannelRename(channelId, now = Date.now()) {
    const active = getActiveTimestamps(channelId, now);
    active.push(now);
    renameHistory.set(channelId, active);
}

/**
 * 將毫秒轉為中文等待時間字串（例如：3 分 12 秒）。
 * @param {number} ms
 * @returns {string}
 */
function formatRetryAfter(ms) {
    const totalSeconds = Math.max(1, Math.ceil(ms / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;

    if (minutes === 0) {
        return `${seconds} 秒`;
    }
    if (seconds === 0) {
        return `${minutes} 分鐘`;
    }
    return `${minutes} 分 ${seconds} 秒`;
}

/**
 * 清除記憶體中的節流紀錄（測試用）。
 */
function clearRenameHistory() {
    renameHistory.clear();
}

module.exports = {
    WINDOW_MS,
    MAX_RENAMES_PER_WINDOW,
    checkChannelRenameLimit,
    recordChannelRename,
    formatRetryAfter,
    clearRenameHistory,
};
