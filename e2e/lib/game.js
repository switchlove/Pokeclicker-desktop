// Game builds the mock server hands to the client, and helpers to seed an "already installed" game.
// Zips use the layout main.js extracts from: pokeclicker-new-wave/docs/...
const fs = require('fs');
const path = require('path');
const Zip = require('adm-zip');
const { CACHE, POKECLICKER_DIR } = require('./env');

const GAME_DIR = 'pokeclicker-new-wave/docs';

// Minimal stand-in for the game: just what main.js talks to (DiscordRichPresence, Notifier), plus a
// version marker the update specs can read. Its <title> proves the window title stays locked.
const fakeIndexHtml = (version) => `<!doctype html><html><head><meta charset="utf-8"><title>E2E fake game</title></head>
<body><div id="marker">${version}</div><script>
var DiscordRichPresence = { clientVersion: '', getRichPresenceData: () => ({ enabled: false }) };
var Notifier = { notify: () => {} };
</script></body></html>`;

// paddingBytes makes the download big enough for progress updates to be visible
function fakeGameZip({ version, acsrqVersion, paddingBytes = 0 }) {
    const zip = new Zip();
    zip.addFile('pokeclicker-new-wave/', Buffer.alloc(0));
    zip.addFile(`${GAME_DIR}/`, Buffer.alloc(0));
    zip.addFile(`${GAME_DIR}/index.html`, Buffer.from(fakeIndexHtml(version)));
    zip.addFile(`${GAME_DIR}/package.json`, Buffer.from(JSON.stringify({ version, acsrqVersion })));
    // Random bytes so zip compression can't shrink the padding away
    if (paddingBytes) zip.addFile(`${GAME_DIR}/padding.bin`, require('crypto').randomBytes(paddingBytes));
    return zip.toBuffer();
}

const realDocsDir = () => path.join(POKECLICKER_DIR, 'docs');
const realGamePackageJson = () => JSON.parse(fs.readFileSync(path.join(realDocsDir(), 'package.json'), 'utf8'));

// The real game (pokeclicker/docs) zipped once and cached; rebuilt when docs/package.json is newer
function realGameZip() {
    const docs = realDocsDir();
    if (!fs.existsSync(path.join(docs, 'index.html'))) {
        throw new Error(`No game build at ${docs}. Set POKECLICKER_DIR to a pokeclicker checkout with docs/.`);
    }
    const out = path.join(CACHE, 'game.zip');
    if (fs.existsSync(out) && fs.statSync(out).mtimeMs > fs.statSync(path.join(docs, 'package.json')).mtimeMs) return out;
    fs.mkdirSync(CACHE, { recursive: true });
    const zip = new Zip();
    zip.addFile('pokeclicker-new-wave/', Buffer.alloc(0));
    zip.addFile(`${GAME_DIR}/`, Buffer.alloc(0));
    zip.addLocalFolder(docs, GAME_DIR);
    zip.writeZip(out);
    return out;
}

const installedDocs = (userDataDir) => path.join(userDataDir, GAME_DIR);
const readInstalledVersion = (userDataDir) => JSON.parse(fs.readFileSync(path.join(installedDocs(userDataDir), 'package.json'), 'utf8'));

function seedFakeGame(userDataDir, { version, acsrqVersion }) {
    const dir = installedDocs(userDataDir);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), fakeIndexHtml(version));
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ version, acsrqVersion }));
}

function seedRealGame(userDataDir) {
    fs.cpSync(realDocsDir(), installedDocs(userDataDir), { recursive: true });
}

const saveFixture = () => path.join(POKECLICKER_DIR, 'acsrq-testing', 'acsrq-shared', 'save.txt');

module.exports = {
    fakeGameZip,
    realGameZip,
    realGamePackageJson,
    installedDocs,
    readInstalledVersion,
    seedFakeGame,
    seedRealGame,
    saveFixture,
};
