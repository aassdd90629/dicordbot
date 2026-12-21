const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const {
    checkChannelRenameLimit,
    recordChannelRename,
    formatRetryAfter,
} = require('../utils/channelRateLimit');
const { defaultLogger } = require('../utils/logger');
const { describeDiscordError, sendGasRequest } = require('../utils/discordErrors');

const MAX_CHANNEL_NAME_LENGTH = 100;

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
            defaultLogger.warn('cmd:settime', `頻道 #${channelName} 觸發本地 10 分鐘改名節流`, {
                channelId: channel.id,
                user: interaction.user.tag,
                retryAfterMs: rateLimit.retryAfterMs,
            });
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

            defaultLogger.info('cmd:settime', `頻道 #${channelName} 已更名為 #${newName}`, {
                channelId: channel.id,
                roleId: role.id,
                user: interaction.user.tag,
            });

            void sendGasRequest({
                user: interaction.user.tag,
                newName: baseName,
                message: trimmedMessage,
                channelId: channel.id,
            });
        } catch (error) {
            const diag = describeDiscordError(error);
            defaultLogger.error('cmd:settime', `修改頻道名稱失敗：${diag.friendlyMessage}`, {
                channelId: channel.id,
                oldName: channelName,
                newName,
                discordCode: diag.discordCode,
                httpStatus: diag.httpStatus,
                error,
            });

            const errorMessage =
                error?.status === 429
                    ? 'Discord 規定 10 分鐘內只能修改 2 次頻道名稱，請稍後再試。'
                    : `執行指令時發生錯誤：${diag.friendlyMessage}`;

            await interaction.deleteReply().catch(() => {});
            await interaction.followUp({
                content: errorMessage,
                flags: MessageFlags.Ephemeral,
            }).catch(followUpErr => {
                defaultLogger.error('cmd:settime', `錯誤回覆失敗：${followUpErr?.message || followUpErr}`, {
                    error: followUpErr,
                });
            });
        }
    },

    normalizeChannelName,
    resolveTargetRole,
};
