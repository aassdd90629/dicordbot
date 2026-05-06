// 建立一個HTPP伺服器
require('dotenv').config();
const express = require('express');
const app = express();
const port = process.env.PORT || 3000;

app.use(express.json());
app.get('/', (req, res) => res.send('機器人運作中！'));
app.get('/health', (req, res) => res.json({ status: 'ok', uptime: process.uptime() }));

// 引用 discord.js 所需的 
const { Client, Events, GatewayIntentBits, Collection } = require('discord.js');
// 機器人的 token
const fs = require('node:fs');  
const path = require('node:path');
// const client = new Client({intents: [GatewayIntentBits.Guilds]});
const client = new Client({
    intents:[
        // 權限 設8
        GatewayIntentBits.Guilds,
        // // 伺服器訊息
        // GatewayIntentBits.GuildMessages,
        // // 訊息內容
        // GatewayIntentBits.MessageContent,
        // // 使用者有誰
        // GatewayIntentBits.GuildMembers,
    ],
});

client.commands  = new Collection();

const commandsPath = path.join(__dirname, 'commands');
const commandFiles = fs.readdirSync(commandsPath).filter(file => file.endsWith('.js'));

for(let i = 0; i < commandFiles.length; i++){
    const file = commandFiles[i];
    const filePath = path.join(commandsPath, file);
    const command = require(filePath);

    if('data' in command && 'execute' in command){
        client.commands.set(command.data.name, command);
        console.log(`已載入${command.data.name}`);
    }
}

client.on(Events.InteractionCreate, async interaction => {
    if (!interaction.isChatInputCommand()) return;

    // 從 Collection 中根據名稱抓取對應的指令物件
    const command = interaction.client.commands.get(interaction.commandName);

    if (!command) {
        console.error(`找不到名稱為 ${interaction.commandName} 的指令。`);
        return;
    }

    try {
        // 執行該指令檔案中的 execute 函數
        await command.execute(interaction);
    } catch (error) {
        console.error(error);
        if (interaction.replied || interaction.deferred) {
            await interaction.followUp({ content: '執行指令時發生錯誤！', ephemeral: true });
        } else {
            await interaction.reply({ content: '執行指令時發生錯誤！', ephemeral: true });
        }
    }
});


// ctrl + F12 進入 Events 有甚麼事件 once 是回報一次
client.on(Events.ClientReady, c => {
    console.log(`Ready ${c.user.tag}`);
});

// token login

// 優先順序：環境變數 (Render) > 本地 config.json (測試)
const token = process.env.TOKEN || (function() {
    try {
        return require('./config.json').DiscordBotToken;
    } catch (e) {
        return null;
    }
})();

if (token == null) {
    console.log('沒有');
    console.error("❌ 錯誤：找不到 Token。請檢查 Render 環境變數或 config.json");
    process.exit(1);
}else{
    console.log(token.length)
    console.log('--- 啟動程序 ---');

    // 監控所有 WebSocket 除錯資訊
    client.on('debug', info => {
        if(info.includes('heartbeat')) return; // 過濾掉心跳包避免洗版
        console.log(`[Discord Debug] ${info}`);
    });

    client.login(token).then(() => {
        console.log('Login Promise 已完成解析');
    });
}

// === 接收 Google Apps Script 通知的 API ===
app.post('/api/notify', async (req, res) => {
    // 驗證 API 密鑰
    const secret = req.headers['x-api-secret'] || req.body.secret;
    if (!process.env.API_SECRET || secret !== process.env.API_SECRET) {
        return res.status(401).json({ error: '未授權' });
    }

    // 檢查機器人是否已上線
    if (!client.isReady()) {
        return res.status(503).json({ error: '機器人尚未就緒' });
    }

    const { sheetName, location, oldValue, newValue, editor, timestamp, channelId, roleId } = req.body;

    // 頻道 ID：優先用 payload 傳入的，否則用環境變數預設值
    const targetChannelId = channelId || process.env.NOTIFY_CHANNEL_ID;
    // 身分組 ID：優先用 payload 傳入的，否則用環境變數預設值
    const targetRoleId = roleId || process.env.NOTIFY_ROLE_ID;

    if (!targetChannelId) {
        return res.status(400).json({ error: '缺少 channelId，請在 payload 或環境變數 NOTIFY_CHANNEL_ID 中設定' });
    }

    try {
        const channel = await client.channels.fetch(targetChannelId);
        if (!channel) {
            return res.status(404).json({ error: '找不到頻道' });
        }

        // 組合通知訊息
        let message = '';
        if (targetRoleId) {
            message += `<@&${targetRoleId}> `;
        }
        message += `📝 **${sheetName || '試算表'}** 已更新\n`;
        message += `> 📍 位置：${location || '未知'}\n`;
        if (oldValue) message += `> ⬅️ 舊值：${oldValue}\n`;
        if (newValue) message += `> ➡️ 新值：${newValue}\n`;
        if (editor) message += `> 👤 編輯者：${editor}\n`;
        if (timestamp) message += `> 🕐 時間：${timestamp}`;

        await channel.send({
            content: message,
            allowedMentions: { roles: targetRoleId ? [targetRoleId] : [] }
        });

        console.log(`[GAS 通知] 已發送到頻道 ${targetChannelId}`);
        res.json({ success: true });
    } catch (error) {
        console.error('[GAS 通知] 發送失敗:', error);
        res.status(500).json({ error: '發送失敗', detail: error.message });
    }
});

// 啟動 HTTP 伺服器
app.listen(port, () => console.log(`監聽埠號： ${port}`));
