const { defaultLogger } = require('./logger');

const DEFAULT_SCHEDULE_DAYS = 7;
const SCHEDULE_TIMEOUT_MS = 15_000;

const MISSING_DO_GET_HINT =
    '目標 GAS 部署尚未包含時間表讀取腳本（找不到 doGet），請確認已部署對應的 GAS-schedule.js / GAS-schedule_2.js 並建立新版本。';

/**
 * 將單一時間表 GAS 回傳的 items 正規化，只保留有時間代碼與團名／班名的排程項目。
 * @param {any} rawData
 * @param {{ sourceId?: string, sourceLabel?: string }} [sourceMeta]
 */
function normalizeSchedulePayload(rawData, sourceMeta = {}) {
    if (!rawData || typeof rawData !== 'object' || !Array.isArray(rawData.items)) {
        return {
            ok: false,
            error: MISSING_DO_GET_HINT,
        };
    }

    const spreadsheetName = String(rawData.spreadsheetName || '').trim();
    const sourceId = sourceMeta.sourceId || 'sheet1';
    const sourceLabel = sourceMeta.sourceLabel || spreadsheetName || '時間表';

    const items = rawData.items
        .map(item => {
            const code = String(item?.code || '').trim();
            const group = String(item?.group || '').trim();
            return {
                code,
                date: String(item?.date || '').trim(),
                label: String(item?.label || '').trim(),
                weekday: String(item?.weekday || '').trim(),
                time: String(item?.time || '').trim(),
                group,
                note: String(item?.note || '').trim(),
                sheetName: item?.sheetName ? String(item.sheetName).trim() : '',
                row: Number.isInteger(item?.row) ? item.row : null,
                sourceId,
                sourceLabel,
                spreadsheetName,
            };
        })
        .filter(item => item.code && item.group);

    return {
        ok: true,
        schedule: {
            spreadsheetName,
            fetchedAt: rawData.fetchedAt || new Date().toISOString(),
            days: Number.isInteger(rawData.days) ? rawData.days : DEFAULT_SCHEDULE_DAYS,
            items,
        },
    };
}

/**
 * 依日期與時間排序合併後的排程項目。
 * @param {Array<{ date?: string, time?: string, code?: string, sourceId?: string, row?: number | null }>} items
 */
function sortScheduleItems(items) {
    return [...items].sort((a, b) => {
        const dateA = a.date || a.code || '';
        const dateB = b.date || b.code || '';
        if (dateA !== dateB) return dateA.localeCompare(dateB);

        const timeA = a.time || a.code || '';
        const timeB = b.time || b.code || '';
        if (timeA !== timeB) return timeA.localeCompare(timeB);

        const srcA = a.sourceId || '';
        const srcB = b.sourceId || '';
        if (srcA !== srcB) return srcA.localeCompare(srcB);

        return (a.row || 0) - (b.row || 0);
    });
}

/**
 * 將抓回來的排程清單轉成簡潔純文字（每條一行，例如：1222-2200 炎魔）。
 * @param {{ items?: Array<{ code: string, group: string, note?: string }> } | null} schedule
 */
function formatScheduleAsText(schedule) {
    if (!schedule || !Array.isArray(schedule.items) || schedule.items.length === 0) {
        return '';
    }

    return schedule.items
        .map(item => (item.note ? `${item.code} ${item.group}（${item.note}）` : `${item.code} ${item.group}`))
        .join('\n');
}

/**
 * 抓取單一時間表 GAS 來源。
 * @param {{ sourceId: string, sourceLabel: string, rawUrl: string, days: number, apiSecret: string, timeoutMs: number, logger: import('./logger').AppLogger }} params
 */
async function fetchSingleScheduleSource(params) {
    const { sourceId, sourceLabel, rawUrl, days, apiSecret, timeoutMs, logger } = params;

    let requestUrl;
    try {
        const parsed = new URL(rawUrl);
        parsed.searchParams.set('days', String(days));
        if (apiSecret) {
            parsed.searchParams.set('secret', apiSecret);
        }
        requestUrl = parsed.toString();
    } catch {
        const error = `${sourceLabel} 網址格式無效，請確認是否為完整的 https://... 網址。`;
        logger.error('schedule', error, { sourceId });
        return { ok: false, id: sourceId, label: sourceLabel, error };
    }

    const startTime = Date.now();
    try {
        const response = await fetch(requestUrl, {
            method: 'GET',
            signal: AbortSignal.timeout(timeoutMs),
        });

        const durationMs = Date.now() - startTime;
        const contentType = response.headers?.get?.('content-type') || '';
        const text = await response.text().catch(() => '');
        const preview = text.trim().slice(0, 240);

        if (!response.ok) {
            const error = `${sourceLabel} 回傳錯誤狀態（HTTP ${response.status}）`;
            logger.error('schedule', error, {
                sourceId,
                httpStatus: response.status,
                durationMs,
                contentType,
                responsePreview: preview,
            });
            return { ok: false, id: sourceId, label: sourceLabel, status: response.status, durationMs, error };
        }

        const looksLikeHtml =
            contentType.toLowerCase().includes('text/html') ||
            /^<!doctype\s+html|^<html/i.test(preview);

        if (looksLikeHtml) {
            const isMissingDoGet = /doGet|找不到指令碼函式|Script function not found/i.test(text);
            const error = isMissingDoGet
                ? `${sourceLabel}：${MISSING_DO_GET_HINT}`
                : `${sourceLabel} 回傳了 HTML 頁面而非 JSON（請檢查 Web App 部署權限是否設為「所有人」與是否使用最新部署網址）`;
            logger.error('schedule', error, {
                sourceId,
                httpStatus: response.status,
                durationMs,
                contentType,
                responsePreview: preview,
            });
            return { ok: false, id: sourceId, label: sourceLabel, status: response.status, durationMs, error };
        }

        let parsedJson = null;
        try {
            parsedJson = text ? JSON.parse(text) : null;
        } catch {
            const error = `${sourceLabel} 回傳的內容不是有效的 JSON 格式。`;
            logger.error('schedule', error, {
                sourceId,
                httpStatus: response.status,
                durationMs,
                responsePreview: preview,
            });
            return { ok: false, id: sourceId, label: sourceLabel, status: response.status, durationMs, error };
        }

        if (parsedJson && (parsedJson.success === false || parsedJson.ok === false)) {
            const detail = parsedJson.message || parsedJson.error || 'GAS 回報執行失敗';
            const error = `${sourceLabel}：${detail}`;
            logger.error('schedule', `抓取失敗：${error}`, {
                sourceId,
                httpStatus: response.status,
                durationMs,
                gasResponse: parsedJson,
            });
            return { ok: false, id: sourceId, label: sourceLabel, status: response.status, durationMs, error };
        }

        const normalized = normalizeSchedulePayload(parsedJson, { sourceId, sourceLabel });
        if (!normalized.ok) {
            const error = `${sourceLabel}：${normalized.error}`;
            logger.error('schedule', `時間表回傳格式不符：${error}`, { sourceId, durationMs });
            return { ok: false, id: sourceId, label: sourceLabel, durationMs, error };
        }

        const gasMessage = typeof parsedJson?.message === 'string' ? parsedJson.message : '';
        logger.info(
            'schedule',
            gasMessage
                ? `${sourceLabel} 抓取完成：${gasMessage}（耗時 ${durationMs}ms）`
                : `${sourceLabel} 抓取完成：共 ${normalized.schedule.items.length} 筆排程（耗時 ${durationMs}ms）`,
            {
                sourceId,
                durationMs,
                count: normalized.schedule.items.length,
            },
        );

        return {
            ok: true,
            id: sourceId,
            label: sourceLabel,
            status: response.status,
            durationMs,
            spreadsheetName: normalized.schedule.spreadsheetName,
            fetchedAt: normalized.schedule.fetchedAt,
            days: normalized.schedule.days,
            count: normalized.schedule.items.length,
            items: normalized.schedule.items,
        };
    } catch (error) {
        const durationMs = Date.now() - startTime;
        const isTimeout = error?.name === 'TimeoutError' || error?.name === 'AbortError';
        const msg = isTimeout
            ? `${sourceLabel} 連線逾時（超過 ${timeoutMs / 1000} 秒無回應）`
            : `${sourceLabel} 連線失敗：${error?.message || String(error)}`;

        logger.error('schedule', msg, { sourceId, durationMs, error });
        return { ok: false, id: sourceId, label: sourceLabel, durationMs, error: msg };
    }
}

/**
 * 同時抓取兩個時間表 GAS 來源（SCHEDULE_GAS_URL 與 SCHEDULE_GAS_URL_2）並合併排序。
 * 若只填其中一個就只抓該來源；若兩者皆填則並行抓取並合併結果。
 * @param {{ days?: number, scheduleGasUrl?: string, scheduleGasUrl2?: string, apiSecret?: string, timeoutMs?: number, logger?: import('./logger').AppLogger }} [options]
 */
async function fetchSchedule(options = {}) {
    const logger = options.logger || defaultLogger;
    const days = options.days ?? DEFAULT_SCHEDULE_DAYS;
    const timeoutMs = options.timeoutMs ?? SCHEDULE_TIMEOUT_MS;
    const apiSecret = (options.apiSecret ?? process.env.API_SECRET ?? '').trim();

    const url1 = (options.scheduleGasUrl ?? process.env.SCHEDULE_GAS_URL ?? '').trim();
    const url2 = (options.scheduleGasUrl2 ?? process.env.SCHEDULE_GAS_URL_2 ?? '').trim();

    const targets = [];
    if (url1) {
        targets.push({ sourceId: 'sheet1', sourceLabel: '表 1（分日工作表）', rawUrl: url1 });
    }
    if (url2) {
        targets.push({ sourceId: 'sheet2', sourceLabel: '表 2（第 2 工作表）', rawUrl: url2 });
    }

    if (targets.length === 0) {
        const error = '尚未設定時間表 GAS 網址，請先至「環境設定」填入 SCHEDULE_GAS_URL 或 SCHEDULE_GAS_URL_2。';
        logger.warn('schedule', error);
        return { ok: false, error };
    }

    logger.info('schedule', `開始抓取未來 ${days} 天時間表（共 ${targets.length} 個來源）...`);
    const startTime = Date.now();

    const results = await Promise.all(
        targets.map(target =>
            fetchSingleScheduleSource({
                ...target,
                days,
                apiSecret,
                timeoutMs,
                logger,
            }),
        ),
    );

    const totalDurationMs = Date.now() - startTime;
    const succeeded = results.filter(r => r.ok);
    const failed = results.filter(r => !r.ok);

    if (succeeded.length === 0) {
        const combinedError = failed.map(f => f.error).join('；');
        return {
            ok: false,
            durationMs: totalDurationMs,
            error: combinedError,
            sources: results.map(r => ({
                id: r.id,
                label: r.label,
                ok: false,
                error: r.error,
                durationMs: r.durationMs,
            })),
        };
    }

    const mergedItems = sortScheduleItems(succeeded.flatMap(r => r.items));
    const sources = results.map(r => ({
        id: r.id,
        label: r.label,
        ok: r.ok,
        spreadsheetName: r.spreadsheetName || '',
        count: r.ok ? r.count : 0,
        durationMs: r.durationMs,
        ...(r.ok ? {} : { error: r.error }),
    }));
    const warnings = failed.map(f => ({
        id: f.id,
        label: f.label,
        error: f.error,
    }));

    const spreadsheetNames = succeeded
        .map(r => r.spreadsheetName)
        .filter(Boolean);

    logger.info(
        'schedule',
        `時間表合併完成：成功 ${succeeded.length}/${results.length} 個來源，共 ${mergedItems.length} 筆排程（耗時 ${totalDurationMs}ms）`,
        {
            durationMs: totalDurationMs,
            totalCount: mergedItems.length,
            succeededSources: succeeded.length,
            failedSources: failed.length,
        },
    );

    return {
        ok: true,
        durationMs: totalDurationMs,
        schedule: {
            spreadsheetName: spreadsheetNames.join(' ＋ '),
            fetchedAt: new Date().toISOString(),
            days,
            sources,
            warnings,
            items: mergedItems,
        },
    };
}

module.exports = {
    DEFAULT_SCHEDULE_DAYS,
    SCHEDULE_TIMEOUT_MS,
    MISSING_DO_GET_HINT,
    normalizeSchedulePayload,
    sortScheduleItems,
    formatScheduleAsText,
    fetchSchedule,
};
