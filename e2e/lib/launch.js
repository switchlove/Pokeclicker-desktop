// Launches the client under Playwright with the PCD_TEST_* hooks from src/main.js set.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { _electron, expect } = require('@playwright/test');
const { ROOT } = require('./env');
const { clientExe } = require('./installer');

const UNREACHABLE = 'http://127.0.0.1:9';

const newUserDataDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pcd-e2e-data-'));

// Installed build if there is one, otherwise the source tree run through the repo's electron
function command() {
    const exe = clientExe();
    if (exe) return { executablePath: exe, args: [] };
    const args = process.platform === 'linux' ? ['--no-sandbox', ROOT] : [ROOT];
    return { executablePath: require(require.resolve('electron', { paths: [ROOT] })), args };
}

function clientEnv({ userDataDir, mock, answers, intervalMs, env }) {
    // Set when the suite is started from inside VS Code or another Electron app; it would make the client run as plain Node
    const { ELECTRON_RUN_AS_NODE, ...inherited } = process.env;
    return {
        ...inherited,
        PCD_TEST_USER_DATA: userDataDir,
        PCD_TEST_VERSION_URL: `${mock ? mock.url : UNREACHABLE}/package.json`,
        PCD_TEST_DOWNLOAD_URL: `${mock ? mock.url : UNREACHABLE}/game.zip`,
        PCD_TEST_DIALOG_ANSWERS: JSON.stringify(answers),
        PCD_TEST_UPDATE_INTERVAL_MS: String(intervalMs),
        PCD_TEST_UPDATER_FEED: 'off',
        ...env,
    };
}

/**
 * @param {object} [o]
 * @param {string} [o.userDataDir] reuse a profile (e.g. to test persistence); a fresh one by default
 * @param {object} [o.mock] mock server from mock-server.js; unreachable URLs by default
 * @param {number[]} [o.answers] queued dialog answers (button indexes); empty queue = last button
 * @param {number} [o.intervalMs] update-check interval (the first check runs after min(10s, interval))
 * @param {object} [o.env] extra or overriding env vars
 */
async function launchClient({ userDataDir = newUserDataDir(), mock, answers = [], intervalMs = 36e5, env = {} } = {}) {
    const fullEnv = clientEnv({ userDataDir, mock, answers, intervalMs, env });
    const { executablePath, args } = command();
    const app = await _electron.launch({ executablePath, args, env: fullEnv, timeout: 60e3 });

    const proc = app.process();
    const logs = [];
    proc.stdout.on('data', (d) => logs.push(d.toString()));
    proc.stderr.on('data', (d) => logs.push(d.toString()));

    const client = {
        app,
        userDataDir,
        logs,
        mainWindow: () => app.firstWindow(),
        dialogs: () => app.evaluate(() => global.__pcdDialogs || []),
        answer: (...responses) => app.evaluate((_, r) => global.__pcdDialogAnswers.push(...r), responses),
        windowTitles: () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.getTitle())),
        async waitForDialog(title, timeout = 30e3) {
            await expect.poll(async () => (await client.dialogs()).map((d) => d.title), { timeout }).toContain(title);
            return (await client.dialogs()).find((d) => d.title === title);
        },
        // Runs the client binary a second time with the same profile, as a user double-clicking it would
        spawnSecondInstance: () => spawn(executablePath, args, { env: fullEnv, stdio: 'ignore' }),
        // Under Playwright the quit can linger until the client's next pending timer fires, and a modal error
        // box from a main-process crash can stall it entirely, so fall back to a kill
        async close() {
            if (proc.exitCode !== null) return;
            const timeout = new Promise((r) => setTimeout(() => r('timeout'), 5e3));
            if ((await Promise.race([app.close().catch(() => 'error'), timeout])) !== undefined) proc.kill();
        },
    };
    return client;
}

// Starts the client as a plain process, without Playwright attached; for flows where the client must quit
// and release its files promptly (a Playwright-launched client can linger after quitting)
function spawnClient({ userDataDir = newUserDataDir(), mock, answers = [], intervalMs = 36e5, env = {} } = {}) {
    const { executablePath, args } = command();
    return spawn(executablePath, args, { env: clientEnv({ userDataDir, mock, answers, intervalMs, env }), stdio: 'ignore' });
}

module.exports = { launchClient, spawnClient, newUserDataDir, UNREACHABLE };
