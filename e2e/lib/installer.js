// Installs, locates and uninstalls the e2e build of the client on the current OS.
// The installed location is recorded in .cache/installed.json so later runs (client specs, bot suites,
// uninstall) can find it.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { ROOT, CACHE, DIST, E2E_PRODUCT, E2E_PACKAGE } = require('./env');

const STATE_FILE = path.join(CACHE, 'installed.json');
const INSTALL_DIR = path.join(os.tmpdir(), 'pcd-e2e-install');

function run(cmd, args, { allowFail = false } = {}) {
    const result = spawnSync(cmd, args, { encoding: 'utf8' });
    if (!allowFail && (result.error || result.status !== 0)) {
        throw new Error(`${cmd} ${args.join(' ')} failed (${result.status}): ${result.error || ''}${result.stderr || ''}${result.stdout || ''}`);
    }
    return result;
}

function findInstaller(dir = DIST) {
    const pattern = { win32: /-win-x64\.exe$/, darwin: /\.dmg$/, linux: /\.deb$/ }[process.platform];
    const file = fs.existsSync(dir) && fs.readdirSync(dir).find((f) => pattern.test(f));
    if (!file) throw new Error(`No installer matching ${pattern} in ${dir}. Run: node e2e/lib/build.js`);
    return path.join(dir, file);
}

async function waitUntil(check, timeoutMs, what) {
    const end = Date.now() + timeoutMs;
    while (!check()) {
        if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
        await new Promise((r) => setTimeout(r, 500));
    }
}

const windowsUninstallKeyExists = () => run('reg', [
    'query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall', '/s', '/f', E2E_PRODUCT, '/d',
], { allowFail: true }).status === 0;

function install() {
    const installer = findInstaller();
    let info;

    if (process.platform === 'win32') {
        // Per-user silent install into a scratch dir; /D= must be the last argument
        run(installer, ['/S', '/currentuser', `/D=${INSTALL_DIR}`]);
        info = {
            exe: path.join(INSTALL_DIR, `${E2E_PRODUCT}.exe`),
            resources: path.join(INSTALL_DIR, 'resources'),
            shortcut: path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', `${E2E_PRODUCT}.lnk`),
        };
    } else if (process.platform === 'darwin') {
        const mountPoint = fs.mkdtempSync(path.join(os.tmpdir(), 'pcd-e2e-dmg-'));
        const app = path.join(INSTALL_DIR, `${E2E_PRODUCT}.app`);
        fs.rmSync(app, { recursive: true, force: true });
        fs.mkdirSync(INSTALL_DIR, { recursive: true });
        run('hdiutil', ['attach', installer, '-nobrowse', '-noautoopen', '-mountpoint', mountPoint]);
        try {
            run('cp', ['-R', path.join(mountPoint, `${E2E_PRODUCT}.app`), INSTALL_DIR]);
        } finally {
            run('hdiutil', ['detach', mountPoint, '-force'], { allowFail: true });
        }
        // The build is unsigned; clear quarantine so Gatekeeper doesn't block the launch
        run('xattr', ['-cr', app]);
        info = {
            exe: path.join(app, 'Contents', 'MacOS', E2E_PRODUCT),
            resources: path.join(app, 'Contents', 'Resources'),
            app,
        };
    } else {
        // Needs passwordless sudo for apt-get/dpkg (see e2e/README.md)
        run('sudo', ['-n', 'apt-get', 'install', '-y', '--allow-downgrades', path.resolve(installer)]);
        const files = run('dpkg', ['-L', E2E_PACKAGE]).stdout.split('\n');
        const exe = files.find((f) => new RegExp(`^/opt/[^/]+/${E2E_PACKAGE}$`).test(f));
        info = {
            exe,
            resources: path.join(path.dirname(exe), 'resources'),
            desktopFile: `/usr/share/applications/${E2E_PACKAGE}.desktop`,
        };
    }

    fs.mkdirSync(CACHE, { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(info, null, 2));
    return info;
}

const installedInfo = () => (fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : null);

// PCD_E2E_EXE overrides; otherwise the installed e2e build; otherwise null (specs then run the source tree via electron)
function clientExe() {
    if (process.env.PCD_E2E_EXE) return process.env.PCD_E2E_EXE;
    const info = installedInfo();
    return info && fs.existsSync(info.exe) ? info.exe : null;
}

// Version baked into the installed app.asar, or null mid-install
function installedClientVersion() {
    const info = installedInfo();
    try {
        const asar = require(require.resolve('@electron/asar', { paths: [ROOT] }));
        const archive = path.join(info.resources, 'app.asar');
        asar.uncache(archive); // asar caches the header per path, which goes stale when an update replaces the file
        return JSON.parse(asar.extractFile(archive, 'package.json')).version;
    } catch (e) {
        return null;
    }
}

// Kills every running copy of the e2e client (its unique product name keeps a real client safe)
function killClient() {
    if (process.platform === 'win32') run('taskkill', ['/F', '/T', '/IM', `${E2E_PRODUCT}.exe`], { allowFail: true });
    else {
        const info = installedInfo();
        if (info) run('pkill', ['-f', info.exe], { allowFail: true });
    }
}

function clientRunning() {
    if (process.platform === 'win32') {
        return run('tasklist', ['/FI', `IMAGENAME eq ${E2E_PRODUCT}.exe`, '/NH'], { allowFail: true }).stdout.includes(E2E_PRODUCT);
    }
    const info = installedInfo();
    return !!info && run('pgrep', ['-f', info.exe], { allowFail: true }).status === 0;
}

async function uninstall() {
    const info = installedInfo();
    if (!info) throw new Error(`Nothing to uninstall: ${STATE_FILE} is missing`);
    killClient();

    if (process.platform === 'win32') {
        run(path.join(path.dirname(info.exe), `Uninstall ${E2E_PRODUCT}.exe`), ['/S']);
        // NSIS uninstallers re-launch themselves from %TEMP%, so the call above returns before removal finishes.
        // The exe goes first; the shortcut and uninstall key follow a moment later.
        await waitUntil(() => !fs.existsSync(info.exe) && !fs.existsSync(info.shortcut) && !windowsUninstallKeyExists(),
            60e3, 'the uninstaller to remove the client');
    } else if (process.platform === 'darwin') {
        fs.rmSync(info.app, { recursive: true, force: true });
    } else {
        run('sudo', ['-n', 'apt-get', 'purge', '-y', E2E_PACKAGE]);
    }

    fs.rmSync(STATE_FILE, { force: true });
    return info;
}

// `dpkg -s` also succeeds for a removed package whose config dpkg still remembers, so check the status itself
const debInstalled = () => run('dpkg-query', ['-W', '-f=${Status}', E2E_PACKAGE], { allowFail: true }).stdout.trim() === 'install ok installed';

module.exports = {
    install,
    uninstall,
    installedInfo,
    clientExe,
    installedClientVersion,
    killClient,
    clientRunning,
    windowsUninstallKeyExists,
    debInstalled,
    waitUntil,
};
