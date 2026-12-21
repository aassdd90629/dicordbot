const EventEmitter = require('node:events');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_MAX_ENTRIES = 50;

/**
 * 遮罩日誌文字中的敏感資訊（TOKEN、API_SECRET、Bearer token、GAS 部署 ID）。
 * @param {string} text
 * @returns {string}
 */
function redactSecrets(text) {
    if (typeof text !== 'string' || !text) return '';

    let output = text;

    const secrets = [process.env.TOKEN, process.env.API_SECRET]
        .filter(val => typeof val === 'string' && val.trim().length >= 4)
        .map(val => val.trim());

    for (const secret of secrets) {
        output = output.split(secret).join('[REDACTED]');
    }

    output = output.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{4,}/gi, '$1[REDACTED]');
    output = output.replace(
        /(\/macros\/s\/)([A-Za-z0-9_-]{4})[A-Za-z0-9_-]{6,}([A-Za-z0-9_-]{4})(\/exec)/g,
        '$1$2***$3$4',
    );

    return output;
}

/**
 * 遞迴清理並脫敏 meta 物件，避免循環參照或過長字串。
 * @param {unknown} value
 * @param {number} [depth]
 */
function sanitizeMetaValue(value, depth = 0) {
    if (value === null || value === undefined) return value;
    if (typeof value === 'string') {
        const redacted = redactSecrets(value);
        return redacted.length > 500 ? `${redacted.slice(0, 500)}…` : redacted;
    }
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    if (depth >= 3) return '[Object]';

    if (Array.isArray(value)) {
        return value.slice(0, 20).map(item => sanitizeMetaValue(item, depth + 1));
    }

    if (typeof value === 'object') {
        const result = {};
        for (const [k, v] of Object.entries(value)) {
            if (typeof v === 'string' && /token|secret|authorization|password/i.test(k)) {
                result[k] = '[REDACTED]';
            } else {
                result[k] = sanitizeMetaValue(v, depth + 1);
            }
        }
        return result;
    }

    return String(value);
}

/**
 * 從 Error 或普通物件整理出 meta 與 stack。
 * @param {unknown} input
 * @returns {{ meta?: Record<string, unknown>, stack?: string }}
 */
function extractMetaAndStack(input) {
    if (!input) return {};

    if (input instanceof Error) {
        const meta = {};
        if (input.code !== undefined) meta.code = input.code;
        if (input.status !== undefined) meta.status = input.status;
        if (input.cause?.code !== undefined) meta.causeCode = input.cause.code;
        return {
            meta: Object.keys(meta).length > 0 ? sanitizeMetaValue(meta) : undefined,
            stack: input.stack ? redactSecrets(input.stack) : undefined,
        };
    }

    if (typeof input === 'object') {
        const { error, stack, ...rest } = input;
        const meta = { ...rest };
        let resolvedStack = typeof stack === 'string' ? redactSecrets(stack) : undefined;

        if (error instanceof Error) {
            if (error.code !== undefined && meta.code === undefined) meta.code = error.code;
            if (error.status !== undefined && meta.status === undefined) meta.status = error.status;
            if (error.cause?.code !== undefined && meta.causeCode === undefined) {
                meta.causeCode = error.cause.code;
            }
            if (!resolvedStack && error.stack) {
                resolvedStack = redactSecrets(error.stack);
            }
        }

        const sanitized = sanitizeMetaValue(meta);
        return {
            meta: Object.keys(sanitized).length > 0 ? sanitized : undefined,
            stack: resolvedStack,
        };
    }

    return { meta: { detail: sanitizeMetaValue(String(input)) } };
}

function readJsonLines(filePath, maxEntries) {
    try {
        if (!fs.existsSync(filePath)) return [];
        const raw = fs.readFileSync(filePath, 'utf8');
        const lines = raw.split(/\r?\n/).filter(Boolean);
        const parsed = [];

        for (const line of lines) {
            try {
                const entry = JSON.parse(line);
                if (entry && typeof entry.message === 'string') {
                    parsed.push(entry);
                }
            } catch {
                // 略過損毀單行
            }
        }

        return parsed.slice(-maxEntries);
    } catch {
        return [];
    }
}

function writeJsonLines(filePath, entries) {
    try {
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        const content = entries.map(entry => JSON.stringify(entry)).join('\n');
        fs.writeFileSync(filePath, content ? `${content}\n` : '', 'utf8');
    } catch {
        // 磁碟寫入失敗不應導致主程式崩潰
    }
}

class AppLogger extends EventEmitter {
    constructor(options = {}) {
        super();
        const isTestRun =
            Boolean(process.env.NODE_TEST_CONTEXT) ||
            process.execArgv.some(arg => arg.startsWith('--test')) ||
            process.env.NODE_ENV === 'test';
        this.maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
        this.enableConsole = options.enableConsole ?? !isTestRun;
        this.enableFile = options.enableFile ?? !isTestRun;
        this.logDir = options.logDir || path.join(__dirname, '..', 'logs');
        this.entries = [];
        this.errorEntries = [];
        this.seq = 0;

        if (this.enableFile) {
            this.loadFromDisk();
        }
    }

    getLogDir() {
        return this.logDir;
    }

    getAppLogPath() {
        return path.join(this.logDir, 'app.log');
    }

    getErrorLogPath() {
        return path.join(this.logDir, 'error.log');
    }

    configure(options = {}) {
        if (options.maxEntries !== undefined) this.maxEntries = options.maxEntries;
        if (options.enableConsole !== undefined) this.enableConsole = options.enableConsole;
        if (options.enableFile !== undefined) this.enableFile = options.enableFile;
        if (options.logDir) this.logDir = options.logDir;

        if (this.enableFile) {
            this.loadFromDisk();
        }
    }

    loadFromDisk() {
        const loadedApp = readJsonLines(this.getAppLogPath(), this.maxEntries);
        const loadedErr = readJsonLines(this.getErrorLogPath(), this.maxEntries);

        if (loadedApp.length > 0 && this.entries.length === 0) {
            this.entries = loadedApp;
        }
        if (loadedErr.length > 0 && this.errorEntries.length === 0) {
            this.errorEntries = loadedErr;
        }

        const maxId = [...this.entries, ...this.errorEntries].reduce(
            (acc, item) => Math.max(acc, Number(item.id) || 0),
            this.seq,
        );
        this.seq = maxId;
    }

    log(level, source, message, extra) {
        const normalizedLevel = ['info', 'warn', 'error'].includes(level) ? level : 'info';
        const { meta, stack } = extractMetaAndStack(extra);

        const entry = {
            id: ++this.seq,
            timestamp: new Date().toISOString(),
            level: normalizedLevel,
            source: String(source || 'app'),
            message: redactSecrets(String(message ?? '')),
            ...(meta ? { meta } : {}),
            ...(stack ? { stack } : {}),
        };

        this.entries.push(entry);
        if (this.entries.length > this.maxEntries) {
            this.entries.splice(0, this.entries.length - this.maxEntries);
        }

        const isErrorOrWarn = normalizedLevel === 'error' || normalizedLevel === 'warn';
        if (isErrorOrWarn) {
            this.errorEntries.push(entry);
            if (this.errorEntries.length > this.maxEntries) {
                this.errorEntries.splice(0, this.errorEntries.length - this.maxEntries);
            }
        }

        if (this.enableFile) {
            writeJsonLines(this.getAppLogPath(), this.entries);
            if (isErrorOrWarn) {
                writeJsonLines(this.getErrorLogPath(), this.errorEntries);
            }
        }

        if (this.enableConsole) {
            const prefix = `[${entry.source}] ${entry.message}`;
            if (normalizedLevel === 'error') {
                console.error(prefix, meta || '');
            } else if (normalizedLevel === 'warn') {
                console.warn(prefix, meta || '');
            } else {
                console.log(prefix);
            }
        }

        this.emit('log', entry);
        return entry;
    }

    info(source, message, extra) {
        return this.log('info', source, message, extra);
    }

    warn(source, message, extra) {
        return this.log('warn', source, message, extra);
    }

    error(source, message, extra) {
        return this.log('error', source, message, extra);
    }

    getLogs() {
        return [...this.entries];
    }

    getErrorLogs() {
        return [...this.errorEntries];
    }

    clearLogs() {
        this.entries = [];
        this.errorEntries = [];
        if (this.enableFile) {
            writeJsonLines(this.getAppLogPath(), []);
            writeJsonLines(this.getErrorLogPath(), []);
        }
        this.emit('logs-cleared');
    }
}

function createLogger(options) {
    return new AppLogger(options);
}

const defaultLogger = new AppLogger();

module.exports = {
    DEFAULT_MAX_ENTRIES,
    AppLogger,
    createLogger,
    defaultLogger,
    redactSecrets,
};
