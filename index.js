require('dotenv').config();

const { BotService } = require('./bot/service');

const service = new BotService();

let isShuttingDown = false;
async function shutdown(signal) {
    if (isShuttingDown) return;
    isShuttingDown = true;

    console.log(`收到 ${signal}，正在優雅關閉伺服器與 Discord 連線...`);

    const forceExitTimer = setTimeout(() => {
        console.error('關閉逾時，強制結束程序。');
        process.exit(1);
    }, 10_000);
    forceExitTimer.unref();

    await service.stop();
    process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

process.on('unhandledRejection', reason => {
    console.error('[process] Unhandled Rejection:', reason);
});

process.on('uncaughtException', error => {
    console.error('[process] Uncaught Exception:', error);
    void shutdown('uncaughtException');
});

service.start().catch(() => {
    process.exit(1);
});
