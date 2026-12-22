const fs = require('node:fs');
const path = require('node:path');

const MAX_NOTE_LENGTH = 200;

/**
 * 依日期、時間代碼與班名建立穩定備註鍵值，避免工作表列號變動時遺失備註。
 * @param {{ date?: string, code?: string, group?: string }} item
 * @returns {string}
 */
function buildScheduleNoteKey(item) {
    const date = String(item?.date || '').trim();
    const code = String(item?.code || '').trim();
    const group = String(item?.group || '').trim();
    if (!code || !group) return '';
    return `${date || code}|${code}|${group}`;
}

/**
 * 讀取本機儲存的時間表備註對照表。
 * @param {string} filePath
 * @returns {Record<string, string>}
 */
function readScheduleNotes(filePath) {
    try {
        if (!fs.existsSync(filePath)) return {};
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            return {};
        }

        const notes = {};
        for (const [k, v] of Object.entries(parsed)) {
            if (typeof v === 'string' && v.trim()) {
                notes[k] = v.trim().slice(0, MAX_NOTE_LENGTH);
            }
        }
        return notes;
    } catch {
        return {};
    }
}

/**
 * 更新單筆時間表備註並寫回檔案；若備註為空白則移除該鍵。
 * @param {string} filePath
 * @param {string} key
 * @param {string} rawNote
 * @returns {Record<string, string>}
 */
function updateScheduleNote(filePath, key, rawNote) {
    const cleanKey = String(key || '').trim();
    const notes = readScheduleNotes(filePath);
    if (!cleanKey) {
        return notes;
    }

    const cleanNote = String(rawNote ?? '').trim().slice(0, MAX_NOTE_LENGTH);
    if (cleanNote) {
        notes[cleanKey] = cleanNote;
    } else {
        delete notes[cleanKey];
    }

    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(notes, null, 2), 'utf8');
    return notes;
}

module.exports = {
    MAX_NOTE_LENGTH,
    buildScheduleNoteKey,
    readScheduleNotes,
    updateScheduleNote,
};
