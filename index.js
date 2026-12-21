require('dotenv').config();

const {
    Client,
    Events,
    GatewayIntentBits,
    Collection,
    MessageFlags,
} = require('discord.js');
const { loadCommands } = require('./utils/loadCommands');
const { createApp } = require('./server/app');

const token = process.env.TOKEN;
if (!token) {
    console.error('錯誤：找不到機器人 Token（請在 .env 設定 TOKEN）！');
    process.exit(1);
}

const port = Number(process.env.PORT) || 3000;

const client = new Client({
    intents: [GatewayIntentBits.Guilds],
});

client.commands = new Collection();
for (const command of loadCommands()) {
    client.commands.set(command.data.name, command);
    console.log(`已載入指令：/${command.data.name}`);
}

client.on(Events.InteractionCreate, async interaction => {
    if (!interaction.isChatInputCommand()) return;

    const command = interaction.client.commands.get(interaction.commandName);
    if (!command) {
        console.error(`找不到名稱為 ${interaction.commandName} 的指令。`);
        return;
    }

    try {
        await command.execute(interaction);
    } catch (error) {
        console.error(`[interaction] 執行 /${interaction.commandName} 發生錯誤:`, error);

        const errorPayload = {
            content: '執行指令時發生錯誤！',
            flags: MessageFlags.Ephemeral,
        };

        try {
            if (interaction.replied || interaction.deferred) {
                await interaction.followUp(errorPayload);
            } else {
                await interaction.reply(errorPayload);
            }
        } catch (replyError) {
            console.error('[interaction] 無法回覆錯誤訊息:', replyError);
        }
    }
});

client.once(Events.ClientReady, readyClient => {
    console.log(`Discord Bot 已上線：${readyClient.user.tag}`);
});

client.on(Events.Error, error => {
    console.error('[discord] Client 錯誤:', error);
});

const app = createApp(client);
const server = app.listen(port, () => {
    console.log(`HTTP 伺服器監聽埠號：${port}`);
});

let isShuttingDown = false;
function shutdown(signal) {
    if (isShuttingDown) return;
    isShuttingDown = true;

    console.log(`收到 ${signal}，正在優雅關閉伺服器與 Discord 連線...`);

    const forceExitTimer = setTimeout(() => {
        console.error('關閉逾時，強制結束程序。');
        process.exit(1);
    }, 10_000);
    forceExitTimer.unref();

    server.close(() => {
        client.destroy();
        console.log('已完成關閉。');
        process.exit(0);
    });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('unhandledRejection', reason => {
    console.error('[process] Unhandled Rejection:', reason);
});

process.on('uncaughtException', error => {
    console.error('[process] Uncaught Exception:', error);
    shutdown('uncaughtException');
});

client.login(token).catch(error => {
    console.error('Discord Bot 登入失敗：', error);
    shutdown('loginFailed');
});
