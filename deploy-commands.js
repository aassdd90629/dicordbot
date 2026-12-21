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

/**
 * 註冊所有斜線指令至目標伺服器。
 * @param {{ env?: NodeJS.ProcessEnv, commandsDir?: string, logger?: (msg: string) => void }} [options]
 * @returns {Promise<{ commandCount: number, guildIds: string[] }>}
 */
async function deployCommands(options = {}) {
    const env = options.env || process.env;
    const logger = options.logger || console.log;

    const token = env.TOKEN?.trim();
    const clientId = env.CLIENT_ID?.trim();
    const guildIds = resolveGuildIds(env);

    if (!token) {
        throw new Error('找不到環境變數 TOKEN');
    }

    if (!clientId) {
        throw new Error('找不到環境變數 CLIENT_ID');
    }

    if (guildIds.length === 0) {
        throw new Error('未設定任何伺服器 ID（請在 .env 設定 GUILD_IDS）');
    }

    const commands = loadCommands(options.commandsDir).map(command => command.data.toJSON());
    const rest = new REST({ version: '10' }).setToken(token);

    logger(`正在向 ${guildIds.length} 個伺服器更新 ${commands.length} 個斜線指令...`);

    for (const guildId of guildIds) {
        await rest.put(
            Routes.applicationGuildCommands(clientId, guildId),
            { body: commands },
        );
        logger(`已成功註冊指令至伺服器：${guildId}`);
    }

    logger('所有伺服器指令註冊完成！');
    return { commandCount: commands.length, guildIds };
}

if (require.main === module) {
    deployCommands().catch(error => {
        console.error('註冊斜線指令失敗：', error?.message || error);
        process.exit(1);
    });
}

module.exports = { resolveGuildIds, deployCommands };
