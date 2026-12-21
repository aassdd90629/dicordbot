require('dotenv').config();

const { REST, Routes } = require('discord.js');
const { loadCommands } = require('./utils/loadCommands');

/**
 * 從環境變數解析要註冊指令的伺服器 ID 清單。
 * 優先讀取逗號分隔的 GUILD_IDS，若未設定則相容舊版單一伺服器變數名稱。
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string[]}
 */
function resolveGuildIds(env = process.env) {
    if (env.GUILD_IDS) {
        return env.GUILD_IDS
            .split(',')
            .map(id => id.trim())
            .filter(Boolean);
    }

    const legacyKeys = [
        'TEST_SERVER_ID',
        'BOSS_SERVER_ID',
        'aassdd51263sever',
        'bosssever',
    ];

    const ids = legacyKeys
        .map(key => env[key]?.trim())
        .filter(Boolean);

    return [...new Set(ids)];
}

async function deployCommands() {
    const token = process.env.TOKEN;
    const clientId = process.env.CLIENT_ID;
    const guildIds = resolveGuildIds(process.env);

    if (!token) {
        console.error('錯誤：找不到環境變數 TOKEN');
        process.exit(1);
    }

    if (!clientId) {
        console.error('錯誤：找不到環境變數 CLIENT_ID');
        process.exit(1);
    }

    if (guildIds.length === 0) {
        console.error('錯誤：未設定任何伺服器 ID（請在 .env 設定 GUILD_IDS）');
        process.exit(1);
    }

    const commands = loadCommands().map(command => command.data.toJSON());
    const rest = new REST({ version: '10' }).setToken(token);

    try {
        console.log(`正在向 ${guildIds.length} 個伺服器更新 ${commands.length} 個斜線指令...`);

        for (const guildId of guildIds) {
            await rest.put(
                Routes.applicationGuildCommands(clientId, guildId),
                { body: commands },
            );
            console.log(`已成功註冊指令至伺服器：${guildId}`);
        }

        console.log('所有伺服器指令註冊完成！');
    } catch (error) {
        console.error('註冊斜線指令失敗：', error);
        process.exit(1);
    }
}

if (require.main === module) {
    deployCommands();
}

module.exports = { resolveGuildIds, deployCommands };
