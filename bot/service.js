const EventEmitter = require('node:events');
const {
    Client,
    Events,
    GatewayIntentBits,
    Collection,
    MessageFlags,
} = require('discord.js');
const { loadCommands } = require('../utils/loadCommands');
const { createApp } = require('../server/app');
const { deployCommands } = require('../deploy-commands');
const { defaultLogger } = require('../utils/logger');

class BotService extends EventEmitter {
    constructor(options = {}) {
        super();
        this.commandsDir = options.commandsDir;
        this.logger = options.logger || defaultLogger;
        this.client = null;
        this.server = null;
        this.status = 'stopped';
        this.startedAt = null;
        this.lastError = null;
        this.port = Number(process.env.PORT) || 3000;
        this.loadedCommands = [];

        this.logger.on('log', entry => this.emit('log', entry));
        this.logger.on('logs-cleared', () => this.emit('logs-cleared'));
    }

    log(level, message, extra, source = 'bot') {
        return this.logger.log(level, source, message, extra);
    }

    getLogs() {
        return this.logger.getLogs();
    }

    clearLogs() {
        this.logger.clearLogs();
    }

    setStatus(status, errorMessage = null) {
        this.status = status;
        this.lastError = errorMessage;
        this.emit('status', this.getStatus());
    }

    getStatus() {
        const isReady = Boolean(this.client && this.client.isReady());
        return {
            status: this.status,
            botReady: isReady,
            botTag: isReady ? this.client.user.tag : null,
            guildsCount: isReady ? this.client.guilds.cache.size : 0,
            commandsCount: this.loadedCommands.length,
            commands: this.loadedCommands.map(cmd => ({
                name: cmd.data.name,
                description: cmd.data.description,
            })),
            port: this.port,
            startedAt: this.startedAt,
            lastError: this.lastError,
            gasConfigured: Boolean(process.env.GAS_URL),
            notifyConfigured: Boolean(process.env.API_SECRET && process.env.NOTIFY_CHANNEL_ID),
        };
    }

    async start() {
        if (this.status === 'starting' || this.status === 'online') {
            return this.getStatus();
        }

        const token = process.env.TOKEN?.trim();
        if (!token) {
            const msg = '找不到機器人 Token（請先在設定或 .env 填入 TOKEN）。';
            this.logger.error('bot', msg);
            this.setStatus('error', msg);
            throw new Error(msg);
        }

        this.port = Number(process.env.PORT) || 3000;
        this.setStatus('starting');
        this.logger.info('bot', '正在初始化 Discord Bot 與 HTTP 伺服器...');

        const client = new Client({
            intents: [GatewayIntentBits.Guilds],
        });

        client.commands = new Collection();
        const commands = loadCommands(this.commandsDir);
        this.loadedCommands = commands;

        for (const command of commands) {
            client.commands.set(command.data.name, command);
            this.logger.info('bot', `已載入指令：/${command.data.name}`);
        }

        client.on(Events.InteractionCreate, async interaction => {
            if (!interaction.isChatInputCommand()) return;

            const command = interaction.client.commands.get(interaction.commandName);
            if (!command) {
                this.logger.warn('bot', `找不到名稱為 ${interaction.commandName} 的指令。`);
                return;
            }

            this.logger.info('bot', `${interaction.user.tag} 執行指令 /${interaction.commandName}`);

            try {
                await command.execute(interaction);
            } catch (error) {
                this.logger.error(
                    `cmd:${interaction.commandName}`,
                    `執行 /${interaction.commandName} 發生未預期錯誤：${error?.message || error}`,
                    { user: interaction.user.tag, channelId: interaction.channelId, error },
                );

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
                    this.logger.error('bot', `無法回覆錯誤訊息：${replyError?.message || replyError}`, {
                        error: replyError,
                    });
                }
            }
        });

        client.once(Events.ClientReady, readyClient => {
            this.startedAt = Date.now();
            this.logger.info(
                'bot',
                `Discord Bot 已上線：${readyClient.user.tag}（共 ${readyClient.guilds.cache.size} 個伺服器）`,
            );
            this.setStatus('online');
        });

        client.on(Events.Error, error => {
            this.logger.error('bot', `Discord Client 錯誤：${error?.message || error}`, { error });
        });

        client.on(Events.ShardDisconnect, () => {
            if (this.status === 'online') {
                this.logger.warn('bot', 'Discord Gateway 連線中斷，等待重新連線...');
            }
        });

        this.client = client;

        try {
            const app = createApp(client);
            this.server = await new Promise((resolve, reject) => {
                const srv = app.listen(this.port, () => resolve(srv));
                srv.once('error', reject);
            });
            this.logger.info('http:server', `HTTP 伺服器監聽埠號：${this.port}`);

            await client.login(token);
            return this.getStatus();
        } catch (error) {
            const msg = error?.message || String(error);
            this.logger.error('bot', `啟動失敗：${msg}`, { error });
            await this.cleanupResources();
            this.setStatus('error', msg);
            throw error;
        }
    }

    async cleanupResources() {
        const srv = this.server;
        this.server = null;

        if (srv) {
            await new Promise(resolve => {
                srv.close(() => resolve());
            });
        }

        const cli = this.client;
        this.client = null;
        if (cli) {
            try {
                cli.destroy();
            } catch {
                // 忽略銷毀階段的次要錯誤
            }
        }

        this.startedAt = null;
    }

    async stop() {
        if (this.status === 'stopped' && !this.client && !this.server) {
            return this.getStatus();
        }

        this.setStatus('stopping');
        this.logger.info('bot', '正在停止 Discord Bot 與 HTTP 伺服器...');
        await this.cleanupResources();
        this.logger.info('bot', '機器人已停止。');
        this.setStatus('stopped');
        return this.getStatus();
    }

    async restart() {
        await this.stop();
        return this.start();
    }

    async deploy() {
        this.logger.info('bot', '開始向 Discord 註冊斜線指令...');
        try {
            const result = await deployCommands({
                commandsDir: this.commandsDir,
                logger: msg => this.logger.info('bot', msg),
            });
            this.logger.info(
                'bot',
                `斜線指令註冊完成（${result.commandCount} 個指令 / ${result.guildIds.length} 個伺服器）。`,
            );
            return result;
        } catch (error) {
            this.logger.error('bot', `註冊斜線指令失敗：${error?.message || error}`, { error });
            throw error;
        }
    }
}

module.exports = { BotService };
