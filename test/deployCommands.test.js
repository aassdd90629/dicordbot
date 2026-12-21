const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { resolveGuildIds } = require('../deploy-commands');
const { loadCommands } = require('../utils/loadCommands');

describe('deploy-commands & loadCommands', () => {
    it('resolveGuildIds 優先解析逗號分隔的 GUILD_IDS', () => {
        const ids = resolveGuildIds({
            GUILD_IDS: ' 111 , 222 , , 333 ',
            bosssever: '999',
        });
        assert.deepEqual(ids, ['111', '222', '333']);
    });

    it('resolveGuildIds 未設定 GUILD_IDS 時相容舊版環境變數並去重', () => {
        const ids = resolveGuildIds({
            aassdd51263sever: '111',
            bosssever: '222',
            BOSS_SERVER_ID: '222',
        });
        assert.deepEqual(ids.sort(), ['111', '222']);
    });

    it('loadCommands 能正確載入 hello 與 settime 指令', () => {
        const names = loadCommands().map(cmd => cmd.data.name).sort();
        assert.deepEqual(names, ['hello', 'settime']);
    });
});
