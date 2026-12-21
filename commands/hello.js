const { SlashCommandBuilder } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('hello')
        .setDescription('打招呼指令'),
    async execute(interaction) {
        await interaction.reply('Hello World!');
    },
};
