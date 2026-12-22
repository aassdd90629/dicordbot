const { defaultLogger } = require('./logger');

const DEFAULT_GAS_TIMEOUT_MS = 10_000;

const DISCORD_ERROR_MESSAGES = {
    10003: '找不到指定頻道（請確認頻道 ID 是否正確，或機器人是否已加入該伺服器）',
    10004: '找不到指定伺服器（Unknown Guild）',
    10011: '找不到指定身分組（Unknown Role）',
    50001: '機器人無權限存取該頻道（Missing Access，請確認私密頻道已授權機器人檢視）',
    50013: '機器人權限不足（Missing Permissions，請檢查「檢視頻道／發送訊息／管理頻道」權限）',
    50035: '送出的欄位或訊息格式不符合 Discord 規範（Invalid Form Body）',
};

/**
 * 將 Discord API 錯誤解析成易讀中文原因與結構化中繼資料。
 * @param {any} error
 * @returns {{ friendlyMessage: string, discordCode: number | string | null, httpStatus: number | null, rawMessage: string }}
 */
function describeDiscordError(error) {
    const discordCode = error?.code ?? null;
    const httpStatus = error?.status ?? null;
    const rawMessage = error?.message || String(error);

    if (httpStatus === 429) {
        return {
            friendlyMessage: '觸發 Discord 速率限制（HTTP 429），請稍後再試',
            discordCode,
            httpStatus,
            rawMessage,
        };
    }

    if (discordCode !== null && DISCORD_ERROR_MESSAGES[discordCode]) {
        return {
            friendlyMessage: `${DISCORD_ERROR_MESSAGES[discordCode]} (code ${discordCode})`,
            discordCode,
            httpStatus,
            rawMessage,
        };
    }

    return {
        friendlyMessage: rawMessage || 'Discord API 呼叫失敗',
        discordCode,
        httpStatus,
        rawMessage,
    };
}

/**
 * 發送 POST 請求至 Google Apps Script Web App，並記錄詳細狀態與診斷 HTML 假成功。
 * @param {Record<string, unknown>} payload
 * @param {{ gasUrl?: string, apiSecret?: string, timeoutMs?: number, logger?: import('./logger').AppLogger }} [options]
 */
async function sendGasRequest(payload, options = {}) {
    const logger = options.logger || defaultLogger;
    const gasUrl = (options.gasUrl ?? process.env.GAS_URL ?? '').trim();
    const apiSecret = (options.apiSecret ?? process.env.API_SECRET ?? '').trim();
    const timeoutMs = options.timeoutMs ?? DEFAULT_GAS_TIMEOUT_MS;

    if (!gasUrl) {
        const msg = '未設定 GAS_URL，無法連線至 Google Apps Script。';
        logger.warn('gas', msg);
        return { ok: false, error: msg };
    }

    const body = { ...payload };
    if (apiSecret) {
        body.secret = apiSecret;
    }

    const startTime = Date.now();
    try {
        const response = await fetch(gasUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(timeoutMs),
        });

        const durationMs = Date.now() - startTime;
        const contentType = response.headers?.get?.('content-type') || '';
        const text = await response.text().catch(() => '');
        const preview = text.trim().slice(0, 200);

        if (!response.ok) {
            const msg = `GAS 回傳錯誤狀態（HTTP ${response.status}）`;
            logger.error('gas', msg, {
                httpStatus: response.status,
                durationMs,
                contentType,
                responsePreview: preview,
            });
            return { ok: false, status: response.status, durationMs, error: msg, bodyPreview: preview };
        }

        // GAS 若未設為「所有人可存取」，Google 會重導到登入頁並回傳 200 HTML
        const looksLikeHtml =
            contentType.toLowerCase().includes('text/html') ||
            /^<!doctype\s+html|^<html/i.test(preview);

        if (looksLikeHtml) {
            const msg = 'GAS 回傳了 HTML 頁面而非回應資料（請檢查 Web App 部署權限是否設為「所有人」與是否使用最新部署網址）';
            logger.error('gas', msg, {
                httpStatus: response.status,
                durationMs,
                contentType,
                responsePreview: preview,
            });
            return { ok: false, status: response.status, durationMs, error: msg, bodyPreview: preview };
        }

        // GAS 的 catch 或邏輯錯誤通常回傳 HTTP 200 + { success: false, message: "..." }
        let parsedJson = null;
        try {
            parsedJson = text ? JSON.parse(text) : null;
        } catch {
            // 非 JSON 純文字回應仍視為成功
        }

        if (parsedJson && (parsedJson.success === false || parsedJson.ok === false)) {
            const gasErr = parsedJson.message || parsedJson.error || 'GAS 回報執行失敗';
            logger.error('gas', `GAS 處理失敗：${gasErr}`, {
                httpStatus: response.status,
                durationMs,
                gasResponse: parsedJson,
            });
            return {
                ok: false,
                status: response.status,
                durationMs,
                error: gasErr,
                data: parsedJson,
                bodyPreview: preview,
            };
        }

        const gasMessage = parsedJson?.message || '';
        logger.info(
            'gas',
            gasMessage
                ? `GAS 執行成功：${gasMessage}（耗時 ${durationMs}ms）`
                : `GAS 請求成功（HTTP ${response.status}，耗時 ${durationMs}ms）`,
            {
                httpStatus: response.status,
                durationMs,
            },
        );

        return {
            ok: true,
            status: response.status,
            durationMs,
            contentType,
            gasMessage,
            data: parsedJson,
            bodyPreview: preview,
        };
    } catch (error) {
        const durationMs = Date.now() - startTime;
        const isTimeout = error?.name === 'TimeoutError' || error?.name === 'AbortError';
        const msg = isTimeout
            ? `GAS 連線逾時（超過 ${timeoutMs / 1000} 秒無回應）`
            : `GAS 連線失敗：${error?.message || String(error)}`;

        logger.error('gas', msg, {
            durationMs,
            error,
        });

        return { ok: false, durationMs, error: msg };
    }
}

module.exports = {
    DEFAULT_GAS_TIMEOUT_MS,
    DISCORD_ERROR_MESSAGES,
    describeDiscordError,
    sendGasRequest,
};
