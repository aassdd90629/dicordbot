const express = require('express');

const MAX_MESSAGE_LENGTH = 1900;
const SNOWFLAKE_REGEX = /^\d{17,20}$/;

/**
 * 建立供 Google Apps Script 反向發送 Discord 通知的路由。
 * @param {import('discord.js').Client} client
 */
function createNotifyRouter(client) {
    const router = express.Router();

    router.post('/', async (req, res) => {
        if (!client || !client.isReady()) {
            return res.status(503).json({ ok: false, error: 'Discord bot is not ready' });
        }

        const { message, channelId, roleId } = req.body || {};

        if (typeof message !== 'string' || !message.trim()) {
            return res.status(400).json({ ok: false, error: 'message must be a non-empty string' });
        }

        const trimmedMessage = message.trim();
        if (trimmedMessage.length > MAX_MESSAGE_LENGTH) {
            return res.status(400).json({
                ok: false,
                error: `message exceeds ${MAX_MESSAGE_LENGTH} characters`,
            });
        }

        const targetChannelId = String(channelId ?? process.env.NOTIFY_CHANNEL_ID ?? '').trim();
        if (!targetChannelId) {
            return res.status(400).json({
                ok: false,
                error: 'Missing target channelId (and NOTIFY_CHANNEL_ID is not set)',
            });
        }
        if (!SNOWFLAKE_REGEX.test(targetChannelId)) {
            return res.status(400).json({ ok: false, error: 'Invalid channelId format' });
        }

        const rawRoleId = roleId === undefined ? process.env.NOTIFY_ROLE_ID : roleId;
        const targetRoleId = rawRoleId ? String(rawRoleId).trim() : '';
        if (targetRoleId && !SNOWFLAKE_REGEX.test(targetRoleId)) {
            return res.status(400).json({ ok: false, error: 'Invalid roleId format' });
        }

        try {
            const channel = await client.channels.fetch(targetChannelId);
            if (!channel || !channel.isTextBased() || typeof channel.send !== 'function') {
                return res.status(404).json({
                    ok: false,
                    error: 'Target channel not found or is not text-based',
                });
            }

            const content = targetRoleId
                ? `<@&${targetRoleId}> ${trimmedMessage}`
                : trimmedMessage;

            const sentMessage = await channel.send({
                content,
                allowedMentions: targetRoleId ? { roles: [targetRoleId] } : { parse: [] },
            });

            return res.status(200).json({
                ok: true,
                channelId: targetChannelId,
                messageId: sentMessage.id,
            });
        } catch (error) {
            console.error('[notify] 發送 Discord 通知失敗:', error);
            return res.status(502).json({
                ok: false,
                error: 'Failed to send Discord notification',
            });
        }
    });

    return router;
}

module.exports = { createNotifyRouter };
