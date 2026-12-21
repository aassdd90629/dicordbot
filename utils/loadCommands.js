const fs = require('node:fs');
const path = require('node:path');
const { defaultLogger } = require('./logger');

/**
 * 載入 commands 目錄下所有有效的斜線指令模組。
 * @param {string} [commandsDir]
 * @returns {Array<{ data: import('discord.js').SlashCommandBuilder, execute: Function, filePath: string }>}
 */
function loadCommands(commandsDir = path.join(__dirname, '..', 'commands')) {
    const commandFiles = fs
        .readdirSync(commandsDir)
        .filter(file => file.endsWith('.js'))
        .sort();

    const commands = [];

    for (const file of commandFiles) {
        const filePath = path.join(commandsDir, file);
        const command = require(filePath);

        if ('data' in command && 'execute' in command) {
            commands.push({ ...command, filePath });
        } else {
            defaultLogger.warn('bot', `${filePath} 缺少必要的 "data" 或 "execute" 屬性，已略過。`);
        }
    }

    return commands;
}

module.exports = { loadCommands };
