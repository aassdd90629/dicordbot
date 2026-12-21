const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
    serializeEnvContent,
    parseEnvConfig,
    readEnvConfig,
    writeEnvConfig,
} = require('../utils/envStore');

describe('utils/envStore', () => {
    it('serializeEnvContent 保留原註解與其他變數，僅更新指定鍵並補上新鍵', () => {
        const original = [
            '# Discord 設定',
            'TOKEN=old_token',
            'CUSTOM_KEEP=keep_me',
            '',
        ].join('\n');

        const updated = serializeEnvContent(original, {
            TOKEN: 'new_token',
            GAS_URL: 'https://example.test/exec',
            API_SECRET: 'has space #1',
        });

        assert.match(updated, /# Discord 設定/);
        assert.match(updated, /TOKEN=new_token/);
        assert.match(updated, /CUSTOM_KEEP=keep_me/);
        assert.match(updated, /GAS_URL=https:\/\/example\.test\/exec/);
        assert.match(updated, /API_SECRET="has space #1"/);
    });

    it('readEnvConfig 與 writeEnvConfig 可正確讀寫並自動彙整舊版伺服器變數', () => {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dcbot-env-'));
        const envPath = path.join(tmpDir, '.env');

        try {
            fs.writeFileSync(
                envPath,
                'TOKEN=abc\naassdd51263sever=111\nbosssever=222\n',
                'utf8',
            );

            const read1 = readEnvConfig(envPath);
            assert.equal(read1.TOKEN, 'abc');
            assert.equal(read1.GUILD_IDS, '111,222');

            const saved = writeEnvConfig(envPath, {
                TOKEN: 'xyz',
                PORT: '4000',
            });
            assert.equal(saved.TOKEN, 'xyz');
            assert.equal(saved.PORT, '4000');
            assert.equal(process.env.PORT, '4000');
        } finally {
            delete process.env.PORT;
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    });

    it('parseEnvConfig 可解析匯入的 .env 文字並列出已填入欄位', () => {
        const raw = [
            '# imported',
            'TOKEN="tok_123"',
            'CLIENT_ID=999888777666555444',
            'PORT=8080',
            'bosssever=111222333444555666',
        ].join('\n');

        const { env, filledKeys } = parseEnvConfig(raw);
        assert.equal(env.TOKEN, 'tok_123');
        assert.equal(env.CLIENT_ID, '999888777666555444');
        assert.equal(env.GUILD_IDS, '111222333444555666');
        assert.equal(env.PORT, '8080');
        assert.deepEqual(filledKeys.sort(), ['CLIENT_ID', 'GUILD_IDS', 'PORT', 'TOKEN']);
    });
});
