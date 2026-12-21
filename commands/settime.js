const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const {
    checkChannelRenameLimit,
    recordChannelRename,
    formatRetryAfter,
} = require('../utils/channelRateLimit');

const MAX_CHANNEL_NAME_LENGTH = 100;
const GAS_TIMEOUT_MS = 10_000;

/**
 * 模擬 Discord 文字頻道名稱正規化（小寫、空白轉連字號），用於比對名稱是否實質相同。
 * @param {string} name
 * @returns {string}
 */
function normalizeChannelName(name) {
    return name.trim().toLowerCase().replace(/\s+/g, '-').replace(/-+/g, '-');
}

/**
 * 優先依頻道 "-" 前方的名稱精確比對身分組（不分大小寫、排除 @everyone），
 * 若找不到則退回使用者於 target_role 指定的身分組。
 * @param {import('discord.js').Guild} guild
 * @param {string} baseName
 * @param {import('discord.js').Role | import('discord.js').APIRole | null} fallbackRole
 */
function resolveTargetRole(guild, baseName, fallbackRole) {
    const normalizedBase = baseName.trim().toLowerCase();
    const matchedRole = guild.roles.cache.find(
        role => role.id !== guild.id && role.name.trim().toLowerCase() === normalizedBase,
    );

    return matchedRole || fallbackRole;
}

/**
 * 將紀錄非同步傳送至 Google Apps Script。
 * @param {{ user: string, newName: string, message: string, channelId: string }} payload
 */
async function sendToGas(payload) {
    const gasUrl = process.env.GAS_URL;
    if (!gasUrl) {
        console.warn('[settime] 未設定 GAS_URL，略過傳送至 Google Sheet。');
        return;
    }

    const body = { ...payload };
    if (process.env.API_SECRET) {
        body.secret = process.env.API_SECRET;
    }

    try {
        const response = await fetch(gasUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(GAS_TIMEOUT_MS),
        });

        if (!response.ok) {
            const detail = await response.text().catch(() => '');
            console.error(`[settime] 傳送到試算表失敗 (HTTP ${response.status}):`, detail.slice(0, 200));
        }
    } catch (error) {
        console.error('[settime] 傳送到試算表失敗:', error);
    }
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('settime')
        .setDescription('依照當前頻道去標記身分組並修改時間（每 10 分鐘最多修改 2 次）')
        .addStringOption(option =>
            option
                .setName('message')
                .setDescription('要發送的訊息或時間內容')
                .setRequired(true),
        )
        .addRoleOption(option =>
            option
                .setName('target_role')
                .setDescription('自動比對不到身分組時要標記的備用身分組')
                .setRequired(true),
        ),

    async execute(interaction) {
        if (!interaction.inGuild() || !interaction.guild || !interaction.channel) {
            return interaction.reply({
                content: '此指令只能在伺服器頻道中使用。',
                flags: MessageFlags.Ephemeral,
            });
        }

        const trimmedMessage = interaction.options.getString('message', true).trim();
        if (!trimmedMessage) {
            return interaction.reply({
                content: '訊息內容不可為空白。',
                flags: MessageFlags.Ephemeral,
            });
        }

        const channel = interaction.channel;
        const channelName = channel.name;
        const baseName = channelName.split('-')[0];
        const newName = `${baseName}-${trimmedMessage}`;

        if (newName.length > MAX_CHANNEL_NAME_LENGTH) {
            return interaction.reply({
                content: `新頻道名稱超過 Discord 上限（${MAX_CHANNEL_NAME_LENGTH} 字元），請縮短訊息內容。`,
                flags: MessageFlags.Ephemeral,
            });
        }

        if (
            channelName === newName ||
            normalizeChannelName(channelName) === normalizeChannelName(newName)
        ) {
            return interaction.reply({
                content: `${newName} 跟目前頻道名稱相同，不用修改。`,
                flags: MessageFlags.Ephemeral,
            });
        }

        const fallbackRole = interaction.options.getRole('target_role', true);
        const role = resolveTargetRole(interaction.guild, baseName, fallbackRole);
        if (!role) {
            return interaction.reply({
                content: `找不到與頻道 #${channelName} 對應的身分組。`,
                flags: MessageFlags.Ephemeral,
            });
        }

        const rateLimit = checkChannelRenameLimit(channel.id);
        if (!rateLimit.allowed) {
            return interaction.reply({
                content: `Discord 規定 10 分鐘內只能修改 2 次頻道名稱，請在 ${formatRetryAfter(rateLimit.retryAfterMs)} 後再試。`,
                flags: MessageFlags.Ephemeral,
            });
        }

        await interaction.deferReply();

        try {
            await channel.setName(newName);
            recordChannelRename(channel.id);

            await interaction.editReply({
                content: `<@&${role.id}> ${trimmedMessage}`,
                allowedMentions: { roles: [role.id] },
            });

            void sendToGas({
                user: interaction.user.tag,
                newName: baseName,
                message: trimmedMessage,
                channelId: channel.id,
            });
        } catch (error) {
            console.error('[settime] 執行失敗:', error);

            const errorMessage =
                error?.status === 429
                    ? 'Discord 規定 10 分鐘內只能修改 2 次頻道名稱，請稍後再試。'
                    : '執行指令時發生錯誤，請檢查機器人是否有「管理頻道」權限。';

            await interaction.deleteReply().catch(() => {});
            await interaction.followUp({
                content: errorMessage,
                flags: MessageFlags.Ephemeral,
            }).catch(followUpErr => console.error('[settime] 錯誤回覆失敗:', followUpErr));
        }
    },

    normalizeChannelName,
    resolveTargetRole,
};
