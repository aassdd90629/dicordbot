const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { bumpSemver, formatShortVersion } = require('../utils/version');

const ROOT_DIR = path.join(__dirname, '..');
const PKG_PATH = path.join(ROOT_DIR, 'package.json');
const LOCK_PATH = path.join(ROOT_DIR, 'package-lock.json');

function readJson(filePath) {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function writeJson(filePath, data) {
    fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

function resolveBumpType(argv) {
    const arg = argv.find(item => item.startsWith('--bump='));
    if (!arg) return 'minor';
    return arg.slice('--bump='.length).trim() || 'minor';
}

function updatePackageVersion(nextVersion) {
    const pkg = readJson(PKG_PATH);
    pkg.version = nextVersion;
    writeJson(PKG_PATH, pkg);

    if (fs.existsSync(LOCK_PATH)) {
        const lock = readJson(LOCK_PATH);
        lock.version = nextVersion;
        if (lock.packages && lock.packages['']) {
            lock.packages[''].version = nextVersion;
        }
        writeJson(LOCK_PATH, lock);
    }
}

function main() {
    const bumpType = resolveBumpType(process.argv.slice(2));
    const pkg = readJson(PKG_PATH);
    const prevVersion = pkg.version;
    const nextVersion = bumpSemver(prevVersion, bumpType);

    if (nextVersion !== prevVersion) {
        updatePackageVersion(nextVersion);
        console.log(`版本已自動更新：${prevVersion} -> ${nextVersion}`);
    } else {
        console.log(`維持目前版本：${nextVersion}`);
    }

    const shortVersion = formatShortVersion(nextVersion);
    const artifactName = `DiscordBotConsole ${shortVersion}.exe`;
    console.log(`開始打包 Windows 攜帶版：dist\\${artifactName}`);

    const builderCli = path.join(ROOT_DIR, 'node_modules', 'electron-builder', 'cli.js');

    const result = spawnSync(
        process.execPath,
        [builderCli, '--win', 'portable', `-c.portable.artifactName=${artifactName}`],
        {
            cwd: ROOT_DIR,
            stdio: 'inherit',
        },
    );

    if (result.status !== 0) {
        process.exit(result.status ?? 1);
    }
}

main();
