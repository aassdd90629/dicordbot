const crypto = require('node:crypto');
const express = require('express');
const { defaultLogger } = require('../../utils/logger');
const { describeDiscordError } = require('../../utils/discordErrors');

const MAX_MESSAGE_LENGTH = 1900;
const SNOWFLAKE_REGEX = /^\d{17,20}$/;

/**
 * 支援兩種 payload 格式：
 * 1. 直接傳 { message }
 * 2. 相容試算表 onEdit 通知格式：{ sheetName, location, oldValue, newValue, editor, timestamp }
 * @param {Record<string, unknown>} body
 * @returns {string}
 */
function buildNotifyMessage(body) {
    if (typeof body?.message === 'string' && body.message.trim()) {
        return body.message.trim();
    }

    const { sheetName, location, oldValue, newValue, editor, timestamp } = body || {};
    const hasSheetPayload = [sheetName, location, oldValue, newValue, editor, timestamp].some(
        v => v !== undefined && v !== null && String(v).trim() !== '',
    );

    if (!hasSheetPayload) {
        return '';
    }

    const lines = [
        `📝 **${sheetName || '試算表'}** 已更新`,
        `> 📍 位置：${location || '未知'}`,
    ];
    if (oldValue) lines.push(`> ⬅️ 舊值：${oldValue}`);
    if (newValue) lines.push(`> ➡️ 新值：${newValue}`);
    if (editor) lines.push(`> 👤 編輯者：${editor}`);
    if (timestamp) lines.push(`> 🕐 時間：${timestamp}`);

    return lines.join('\n');
}

/**
 * 建立供 Google Apps Script 反向發送 Discord 通知的路由。
 * @param {import('discord.js').Client} client
 */
function createNotifyRouter(client) {
    const router = express.Router();

    router.post('/', async (req, res) => {
        const reqId = `n_${crypto.randomBytes(3).toString('hex')}`;
        const startTime = Date.now();

        if (!client || !client.isReady()) {
            const error = 'Discord 機器人尚未連線就緒';
            defaultLogger.warn('http:notify', error, { reqId, httpStatus: 503 });
            return res.status(503).json({ ok: false, reqId, error });
        }

        const { channelId, roleId } = req.body || {};
        const trimmedMessage = buildNotifyMessage(req.body);

        if (!trimmedMessage) {
            const error = 'message 必須是非空字串（或提供試算表更新欄位）';
            defaultLogger.warn('http:notify', `參數驗證失敗：${error}`, { reqId, httpStatus: 400 });
            return res.status(400).json({ ok: false, reqId, error });
        }
        if (trimmedMessage.length > MAX_MESSAGE_LENGTH) {
            const error = `訊息長度超過 ${MAX_MESSAGE_LENGTH} 字元上限`;
            defaultLogger.warn('http:notify', `參數驗證失敗：${error}`, { reqId, httpStatus: 400 });
            return res.status(400).json({ ok: false, reqId, error });
        }

        const targetChannelId = String(channelId ?? process.env.NOTIFY_CHANNEL_ID ?? '').trim();
        if (!targetChannelId) {
            const error = '未提供目標頻道 ID，且環境變數 NOTIFY_CHANNEL_ID 尚未設定';
            defaultLogger.warn('http:notify', error, { reqId, httpStatus: 400 });
            return res.status(400).json({ ok: false, reqId, error });
        }
        if (!SNOWFLAKE_REGEX.test(targetChannelId)) {
            const error = `無效的頻道 ID 格式（應為 17-20 位純數字）：${targetChannelId}`;
            defaultLogger.warn('http:notify', error, { reqId, channelId: targetChannelId, httpStatus: 400 });
            return res.status(400).json({ ok: false, reqId, error });
        }

        const rawRoleId = roleId === undefined ? process.env.NOTIFY_ROLE_ID : roleId;
        const targetRoleId = rawRoleId ? String(rawRoleId).trim() : '';
        if (targetRoleId && !SNOWFLAKE_REGEX.test(targetRoleId)) {
            const error = `無效的身分組 ID 格式（應為 17-20 位純數字）：${targetRoleId}`;
            defaultLogger.warn('http:notify', error, { reqId, roleId: targetRoleId, httpStatus: 400 });
            return res.status(400).json({ ok: false, reqId, error });
        }

        try {
            const channel = await client.channels.fetch(targetChannelId);
            if (!channel || !channel.isTextBased() || typeof channel.send !== 'function') {
                const error = `找不到目標頻道 ${targetChannelId}，或該頻道不支援發送文字訊息`;
                defaultLogger.warn('http:notify', error, { reqId, channelId: targetChannelId, httpStatus: 404 });
                return res.status(404).json({ ok: false, reqId, error });
            }

            const content = targetRoleId
                ? `<@&${targetRoleId}> ${trimmedMessage}`
                : trimmedMessage;

            const sentMessage = await channel.send({
                content,
                allowedMentions: targetRoleId ? { roles: [targetRoleId] } : { parse: [] },
            });

            const durationMs = Date.now() - startTime;
            defaultLogger.info('http:notify', `通知已發送至頻道 ${targetChannelId}（耗時 ${durationMs}ms）`, {
                reqId,
                channelId: targetChannelId,
                roleId: targetRoleId || null,
                messageId: sentMessage.id,
                durationMs,
            });

            return res.status(200).json({
                ok: true,
                reqId,
                channelId: targetChannelId,
                messageId: sentMessage.id,
            });
        } catch (error) {
            const diag = describeDiscordError(error);
            const durationMs = Date.now() - startTime;

            defaultLogger.error('http:notify', `發送 Discord 通知失敗：${diag.friendlyMessage}`, {
                reqId,
                channelId: targetChannelId,
                roleId: targetRoleId || null,
                discordCode: diag.discordCode,
                httpStatus: diag.httpStatus,
                durationMs,
                error,
            });

            return res.status(502).json({
                ok: false,
                reqId,
                error: diag.friendlyMessage,
                discordCode: diag.discordCode,
            });
        }
    });

    return router;
}

module.exports = { createNotifyRouter };
