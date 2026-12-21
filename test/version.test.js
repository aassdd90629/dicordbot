const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { bumpSemver, formatShortVersion } = require('../utils/version');

describe('utils/version', () => {
    it('bumpSemver 正確執行 minor / major / patch / none 升版', () => {
        assert.equal(bumpSemver('1.0.0', 'minor'), '1.1.0');
        assert.equal(bumpSemver('1.1.0', 'minor'), '1.2.0');
        assert.equal(bumpSemver('1.2.3', 'major'), '2.0.0');
        assert.equal(bumpSemver('1.2.0', 'patch'), '1.2.1');
        assert.equal(bumpSemver('1.2.0', 'none'), '1.2.0');
    });

    it('formatShortVersion 在 patch 為 0 時省略尾碼 .0', () => {
        assert.equal(formatShortVersion('1.0.0'), '1.0');
        assert.equal(formatShortVersion('1.1.0'), '1.1');
        assert.equal(formatShortVersion('2.0.0'), '2.0');
        assert.equal(formatShortVersion('1.2.3'), '1.2.3');
    });
});
