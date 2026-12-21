/**
 * 解析 SemVer 字串（major.minor.patch）。
 * @param {string} version
 * @returns {{ major: number, minor: number, patch: number }}
 */
function parseSemver(version) {
    const match = String(version || '').trim().match(/^(\d+)\.(\d+)\.(\d+)/);
    if (!match) {
        throw new Error(`無效的版本格式：${version}`);
    }
    return {
        major: Number(match[1]),
        minor: Number(match[2]),
        patch: Number(match[3]),
    };
}

/**
 * 依指定層級遞增 SemVer 版本號。
 * @param {string} version
 * @param {'major' | 'minor' | 'patch' | 'none'} [type]
 * @returns {string}
 */
function bumpSemver(version, type = 'minor') {
    const { major, minor, patch } = parseSemver(version);

    if (type === 'none') return `${major}.${minor}.${patch}`;
    if (type === 'major') return `${major + 1}.0.0`;
    if (type === 'minor') return `${major}.${minor + 1}.0`;
    if (type === 'patch') return `${major}.${minor}.${patch + 1}`;

    throw new Error(`不支援的升版類型：${type}`);
}

/**
 * 轉成精簡顯示版號（patch 為 0 時顯示為 1.1、1.2，否則顯示完整三段）。
 * @param {string} version
 * @returns {string}
 */
function formatShortVersion(version) {
    const { major, minor, patch } = parseSemver(version);
    return patch === 0 ? `${major}.${minor}` : `${major}.${minor}.${patch}`;
}

module.exports = { parseSemver, bumpSemver, formatShortVersion };
