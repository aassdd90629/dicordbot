const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createStatusIconPng } = require('../desktop/trayIcon');

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

describe('desktop/trayIcon', () => {
    it('為所有機器人狀態產生合法 PNG 緩衝區', () => {
        for (const status of ['online', 'starting', 'stopping', 'error', 'stopped']) {
            const buf = createStatusIconPng(status, 32);
            assert.ok(Buffer.isBuffer(buf));
            assert.ok(buf.length > 64);
            assert.deepEqual(buf.subarray(0, 8), PNG_SIGNATURE);
            assert.equal(buf.subarray(12, 16).toString('ascii'), 'IHDR');
            assert.equal(buf.readUInt32BE(16), 32);
            assert.equal(buf.readUInt32BE(20), 32);
        }
    });
});
