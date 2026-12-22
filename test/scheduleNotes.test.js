const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
    buildScheduleNoteKey,
    readScheduleNotes,
    updateScheduleNote,
} = require('../utils/scheduleNotes');

describe('utils/scheduleNotes', () => {
    it('buildScheduleNoteKey 依日期、時間代碼與班名組成穩定鍵值', () => {
        assert.equal(
            buildScheduleNoteKey({ date: '2026-12-22', code: '1222-2200', group: '炎魔' }),
            '2026-12-22|1222-2200|炎魔',
        );
        assert.equal(buildScheduleNoteKey({ code: '1222-2200', group: '' }), '');
    });

    it('updateScheduleNote 與 readScheduleNotes 可持久儲存、更新與清除空白備註', () => {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dcbot-notes-'));
        const filePath = path.join(tmpDir, 'schedule-notes.json');

        try {
            assert.deepEqual(readScheduleNotes(filePath), {});

            const key = buildScheduleNoteKey({
                date: '2026-12-22',
                code: '1222-2200',
                group: '炎魔',
            });

            const afterAdd = updateScheduleNote(filePath, key, '  缺一補師  ');
            assert.equal(afterAdd[key], '缺一補師');
            assert.equal(readScheduleNotes(filePath)[key], '缺一補師');

            const afterUpdate = updateScheduleNote(filePath, key, '已滿團');
            assert.equal(afterUpdate[key], '已滿團');

            const afterClear = updateScheduleNote(filePath, key, '   ');
            assert.deepEqual(afterClear, {});
            assert.deepEqual(readScheduleNotes(filePath), {});
        } finally {
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    });
});
