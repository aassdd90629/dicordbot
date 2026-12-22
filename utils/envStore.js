const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');

const MANAGED_ENV_KEYS = [
    'TOKEN',
    'CLIENT_ID',
    'GUILD_IDS',
    'GAS_URL',
    'SCHEDULE_GAS_URL',
    'SCHEDULE_GAS_URL_2',
    'API_SECRET',
    'NOTIFY_CHANNEL_ID',
    'NOTIFY_ROLE_ID',
    'PORT',
];

/**
 * 格式化單一 .env 值（含空白、# 或換行時以雙引號包覆）。
 * @param {string} value
 * @returns {string}
 */
function formatEnvValue(value) {
    const str = String(value ?? '').replace(/\r?\n/g, ' ').trim();
    if (!str) return '';
    if (/[\s#"']/.test(str)) {
        return `"${str.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
    }
    return str;
}

/**
 * 將更新後的鍵值寫回 .env 文字內容，保留原有註解與未受管理的鍵。
 * @param {string} existingContent
 * @param {Record<string, string>} updates
 * @returns {string}
 */
function serializeEnvContent(existingContent, updates) {
    const lineEnding = existingContent.includes('\r\n') ? '\r\n' : '\n';
    const lines = existingContent ? existingContent.split(/\r?\n/) : [];
    const remaining = new Map(Object.entries(updates));

    const updatedLines = lines.map(line => {
        const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/);
        if (!match) return line;

        const key = match[1];
        if (!remaining.has(key)) return line;

        const formatted = formatEnvValue(remaining.get(key));
        remaining.delete(key);
        return `${key}=${formatted}`;
    });

    for (const [key, value] of remaining.entries()) {
        const formatted = formatEnvValue(value);
        if (formatted !== '') {
            updatedLines.push(`${key}=${formatted}`);
        }
    }

    // 去除尾端多餘空行後固定補一個換行
    while (updatedLines.length > 0 && updatedLines[updatedLines.length - 1] === '') {
        updatedLines.pop();
    }

    return updatedLines.join(lineEnding) + lineEnding;
}

/**
 * 解析 .env 文字內容並回傳受管理的設定鍵值與有值的欄位清單。
 * @param {string} content
 * @returns {{ env: Record<string, string>, filledKeys: string[] }}
 */
function parseEnvConfig(content) {
    const parsed = content ? dotenv.parse(content) : {};

    const env = {};
    for (const key of MANAGED_ENV_KEYS) {
        env[key] = (parsed[key] ?? '').trim();
    }

    // 若尚未設定 GUILD_IDS，自動彙整舊版伺服器 ID 變數方便介面顯示
    if (!env.GUILD_IDS) {
        const legacyIds = ['TEST_SERVER_ID', 'BOSS_SERVER_ID', 'aassdd51263sever', 'bosssever']
            .map(key => parsed[key]?.trim())
            .filter(Boolean);
        if (legacyIds.length > 0) {
            env.GUILD_IDS = [...new Set(legacyIds)].join(',');
        }
    }

    const filledKeys = MANAGED_ENV_KEYS.filter(key => Boolean(env[key]));
    return { env, filledKeys };
}

/**
 * 讀取指定 .env 檔案並回傳受管理的設定值（若檔案不存在則回傳空字串）。
 * @param {string} envPath
 * @returns {Record<string, string>}
 */
function readEnvConfig(envPath) {
    const raw = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
    return parseEnvConfig(raw).env;
}

/**
 * 將更新寫入 .env 檔案並同步套用到 process.env。
 * @param {string} envPath
 * @param {Record<string, string>} updates
 */
function writeEnvConfig(envPath, updates) {
    const dir = path.dirname(envPath);
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }

    const existing = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
    const sanitized = {};

    for (const key of MANAGED_ENV_KEYS) {
        if (Object.prototype.hasOwnProperty.call(updates, key)) {
            sanitized[key] = String(updates[key] ?? '').trim();
        }
    }

    const nextContent = serializeEnvContent(existing, sanitized);
    fs.writeFileSync(envPath, nextContent, 'utf8');
    applyEnvToProcess(sanitized);

    return readEnvConfig(envPath);
}

/**
 * 將設定套用至當前程序的 process.env。
 * @param {Record<string, string>} values
 */
function applyEnvToProcess(values) {
    for (const [key, value] of Object.entries(values)) {
        const trimmed = String(value ?? '').trim();
        if (trimmed) {
            process.env[key] = trimmed;
        } else {
            delete process.env[key];
        }
    }
}

module.exports = {
    MANAGED_ENV_KEYS,
    formatEnvValue,
    serializeEnvContent,
    parseEnvConfig,
    readEnvConfig,
    writeEnvConfig,
    applyEnvToProcess,
};
