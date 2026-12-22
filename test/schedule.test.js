const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const {
    MISSING_DO_GET_HINT,
    normalizeSchedulePayload,
    formatScheduleAsText,
    fetchSchedule,
} = require('../utils/schedule');
const { createLogger } = require('../utils/logger');

describe('utils/schedule', () => {
    const originalFetch = global.fetch;

    afterEach(() => {
        global.fetch = originalFetch;
    });

    it('normalizeSchedulePayload 只保留有代碼與班名的項目並過濾空白', () => {
        const res = normalizeSchedulePayload(
            {
                spreadsheetName: '王團排程表',
                fetchedAt: '2026-12-22T06:00:00.000Z',
                days: 7,
                items: [
                    {
                        code: '1222-2200',
                        date: '2026-12-22',
                        label: '12/22',
                        weekday: '二',
                        time: '22:00',
                        group: '炎魔',
                        note: '缺一補師',
                        sheetName: '12/22',
                        row: 5,
                    },
                    {
                        code: '1222-2300',
                        group: '   ',
                    },
                    {
                        code: '',
                        group: '龍王',
                    },
                ],
            },
            { sourceId: 'sheet2', sourceLabel: '表 2（第 2 工作表）' },
        );

        assert.equal(res.ok, true);
        assert.equal(res.schedule.spreadsheetName, '王團排程表');
        assert.equal(res.schedule.items.length, 1);
        assert.deepEqual(res.schedule.items[0], {
            code: '1222-2200',
            date: '2026-12-22',
            label: '12/22',
            weekday: '二',
            time: '22:00',
            group: '炎魔',
            note: '缺一補師',
            sheetName: '12/22',
            row: 5,
            sourceId: 'sheet2',
            sourceLabel: '表 2（第 2 工作表）',
            spreadsheetName: '王團排程表',
        });
    });

    it('normalizeSchedulePayload 遇到缺少 items 陣列時回傳部署提示', () => {
        const res = normalizeSchedulePayload({ success: true, message: 'ok' });
        assert.equal(res.ok, false);
        assert.equal(res.error, MISSING_DO_GET_HINT);
    });

    it('formatScheduleAsText 產出每條一行的精簡清單（含選填備註）', () => {
        const text = formatScheduleAsText({
            items: [
                { code: '1222-2200', group: '炎魔', note: '缺一補師' },
                { code: '1224-2100', group: '龍王', note: '' },
            ],
        });

        assert.equal(text, '1222-2200 炎魔（缺一補師）\n1224-2100 龍王');
        assert.equal(formatScheduleAsText({ items: [] }), '');
    });

    it('fetchSchedule 並行抓取表 1 與表 2 並依日期與時間合併排序', async () => {
        const logger = createLogger({ enableFile: false, enableConsole: false });
        const calledUrls = [];

        global.fetch = async (url, init) => {
            calledUrls.push({ url: String(url), method: init.method });
            if (String(url).startsWith('https://example.test/sheet1')) {
                return {
                    ok: true,
                    status: 200,
                    headers: { get: () => 'application/json' },
                    text: async () =>
                        JSON.stringify({
                            success: true,
                            spreadsheetName: '分日試算表',
                            days: 7,
                            items: [
                                {
                                    code: '1222-2340',
                                    date: '2026-12-22',
                                    label: '12/22',
                                    weekday: '二',
                                    time: '23:40',
                                    group: '蛋蛋敵對者',
                                    sheetName: '12/22(二)',
                                    row: 13,
                                },
                            ],
                        }),
                };
            }

            return {
                ok: true,
                status: 200,
                headers: { get: () => 'application/json' },
                text: async () =>
                    JSON.stringify({
                        success: true,
                        spreadsheetName: '總表試算表',
                        days: 7,
                        items: [
                            {
                                code: '1222-2100',
                                date: '2026-12-22',
                                label: '12/22',
                                weekday: '二',
                                time: '21:00',
                                group: '炎魔',
                                note: '準時集合',
                                sheetName: '第2分頁',
                                row: 4,
                            },
                        ],
                    }),
            };
        };

        const res = await fetchSchedule({
            scheduleGasUrl: 'https://example.test/sheet1',
            scheduleGasUrl2: 'https://example.test/sheet2',
            apiSecret: 'my-secret',
            logger,
        });

        assert.equal(calledUrls.length, 2);
        assert.equal(calledUrls[0].method, 'GET');
        assert.equal(calledUrls[1].method, 'GET');
        assert.equal(res.ok, true);
        assert.equal(res.schedule.warnings.length, 0);
        assert.equal(res.schedule.sources.length, 2);
        assert.equal(res.schedule.items.length, 2);
        // 21:00 (表 2) 應排在 23:40 (表 1) 之前
        assert.equal(res.schedule.items[0].code, '1222-2100');
        assert.equal(res.schedule.items[0].sourceId, 'sheet2');
        assert.equal(res.schedule.items[0].note, '準時集合');
        assert.equal(res.schedule.items[1].code, '1222-2340');
        assert.equal(res.schedule.items[1].sourceId, 'sheet1');
    });

    it('fetchSchedule 在單一來源失敗時仍保留另一來源結果並附上 warnings', async () => {
        const logger = createLogger({ enableFile: false, enableConsole: false });

        global.fetch = async url => {
            if (String(url).startsWith('https://example.test/sheet1')) {
                return {
                    ok: true,
                    status: 200,
                    headers: { get: () => 'application/json' },
                    text: async () =>
                        JSON.stringify({
                            success: true,
                            spreadsheetName: '分日試算表',
                            days: 7,
                            items: [
                                {
                                    code: '1222-2200',
                                    date: '2026-12-22',
                                    time: '22:00',
                                    group: '炎魔',
                                    row: 5,
                                },
                            ],
                        }),
                };
            }

            return {
                ok: true,
                status: 200,
                headers: { get: () => 'text/html; charset=utf-8' },
                text: async () => '<!DOCTYPE html><html><body>Script function not found: doGet</body></html>',
            };
        };

        const res = await fetchSchedule({
            scheduleGasUrl: 'https://example.test/sheet1',
            scheduleGasUrl2: 'https://example.test/sheet2',
            logger,
        });

        assert.equal(res.ok, true);
        assert.equal(res.schedule.items.length, 1);
        assert.equal(res.schedule.items[0].sourceId, 'sheet1');
        assert.equal(res.schedule.warnings.length, 1);
        assert.equal(res.schedule.warnings[0].id, 'sheet2');
        assert.match(res.schedule.warnings[0].error, /找不到 doGet/);
    });

    it('fetchSchedule 在兩個網址都未填寫時回傳明確錯誤', async () => {
        const logger = createLogger({ enableFile: false, enableConsole: false });
        const res = await fetchSchedule({
            scheduleGasUrl: '',
            scheduleGasUrl2: '',
            logger,
        });

        assert.equal(res.ok, false);
        assert.match(res.error, /SCHEDULE_GAS_URL/);
    });
});
