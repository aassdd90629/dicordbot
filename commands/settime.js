const { SlashCommandBuilder } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('settime')
        .setDescription('依照當前頻道名稱前綴標記身分組並修改頻道名稱。機器人每10分鐘只能改2次該頻道，切勿重複修改。')
        .addStringOption(option =>
            option.setName('message')
                .setDescription('要發送的訊息內容')
                .setRequired(true)
        ),
    async execute(interaction) {
        const messageText = interaction.options.getString('message');

        // 驗證訊息格式是否為 MMDD-HHMM (例如 0604-2100)
        const timePattern = /^\d{4}-\d{4}$/;
        if (!timePattern.test(messageText)) {
            return await interaction.reply({ content: '訊息格式錯誤！請使用 MMDD-HHMM 格式（例如：`0604-2100`）。', ephemeral: true });
        }

        const channel = interaction.channel;
        if (!channel || !channel.isTextBased()) {
            return await interaction.reply({ content: '此指令只能在文字頻道中使用。', ephemeral: true });
        }

        const channelName = channel.name || '';
        const baseName = channelName.split('-')[0] || channelName;
        const lowerBaseName = baseName.toLowerCase();
        const role = interaction.guild?.roles.cache.find(r => r.name.toLowerCase() === lowerBaseName);

        if (!baseName) {
            return await interaction.reply({ content: '無法從頻道名稱取得身分組名稱，請確認頻道名稱格式為 `XXX-...`。', ephemeral: true });
        }

        if (!role) {
            return await interaction.reply({ content: `找不到名稱為 \`${baseName}\` 的身分組，請確認伺服器中已存在該身分組。`, ephemeral: true });
        }

        const newName = `${baseName}-${messageText}`;
        if (channel.name === newName) {
            return await interaction.reply({ content: `${newName} 跟頻道名稱相同，無需修改。`, ephemeral: true });
        }

        const GAS_URL = 'https://script.google.com/macros/s/AKfycbzgYrWPZ8HWabSagbPKf6SyOFKoLfLx12bRoFporuYnTVtAZX9m7aiZX-mH2VwiV_x-/exec';
        

        try {
            await channel.setName(newName);

            await interaction.reply({
                content: `<@&${role.id}> ${messageText}`,
                allowedMentions: { roles: [role.id] }
            });

            const [dateText, timeText] = messageText.split('-');

            fetch(GAS_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    user: interaction.user.tag,
                    group: baseName,
                    date: dateText,
                    time: timeText
                })
            }).catch(err => console.error('傳送到試算表失敗:', err));
        } catch (error) {
            console.error(error);
            if (error.status === 429) {
                return await interaction.reply({
                    content: 'Discord 規定10分鐘內只能修改2次頻道名稱。請等一下再試。',
                    ephemeral: true
                });
            }

            await interaction.reply({
                content: '執行指令時發生錯誤，請檢查機器人是否有「管理頻道」權限。',
                ephemeral: true
            });
        }
    }
};