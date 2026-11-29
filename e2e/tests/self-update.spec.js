// Client self-update through electron-updater, fed the version-bumped build from dist-e2e-next/.
// Runs last among the client specs (alphabetical), because it leaves the newer build installed.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { startMockServer } = require('../lib/mock-server');
const { spawnClient, newUserDataDir } = require('../lib/launch');
const installer = require('../lib/installer');
const game = require('../lib/game');
const { NEXT_DIST, E2E_PACKAGE } = require('../lib/env');

test.skip(!installer.installedInfo(), 'Needs the installed e2e build (npm run install-client)');
test.skip(process.platform === 'darwin', 'Squirrel.Mac only applies updates to signed apps and the client is unsigned; enable once signing is configured');
test.skip(process.platform === 'linux' && !process.env.PCD_E2E_LINUX_SELF_UPDATE, 'The deb updater installs through pkexec/sudo; opt in with PCD_E2E_LINUX_SELF_UPDATE=1 on a runner that allows it');

function nextVersion() {
    const feed = fs.existsSync(NEXT_DIST) && fs.readdirSync(NEXT_DIST).find((f) => /^(latest|beta|alpha).*\.yml$/.test(f));
    if (!feed) throw new Error(`No update feed in ${NEXT_DIST}. Run: node e2e/lib/build.js`);
    return fs.readFileSync(path.join(NEXT_DIST, feed), 'utf8').match(/^version: (.+)$/m)[1].trim();
}

// electron-updater's download cache for the e2e build (app-update.yml updaterCacheDirName)
const updaterCache = () => path.join(
    process.platform === 'win32' ? process.env.LOCALAPPDATA : path.join(os.homedir(), '.cache'),
    `${E2E_PACKAGE}-updater`,
);

test('downloads a newer client from the update feed, installs it and relaunches', async () => {
    test.setTimeout(600e3);
    const expected = nextVersion();
    fs.rmSync(updaterCache(), { recursive: true, force: true });
    const mock = await startMockServer({ feedDir: NEXT_DIST });
    try {
        const userDataDir = newUserDataDir();
        game.seedFakeGame(userDataDir, { version: '1.0.0', acsrqVersion: '1.0.0' });
        // Started without Playwright so it quits cleanly; the dialog hook answers "Restart App Now"
        const client = spawnClient({ userDataDir, answers: [0], env: { PCD_TEST_UPDATER_FEED: `${mock.url}/feed` } });
        const exitCode = await Promise.race([
            new Promise((r) => client.on('exit', r)),
            new Promise((r) => setTimeout(() => r('client never quit to install an update'), 240e3)),
        ]);

        expect(exitCode).toBe(0);
        expect(mock.state.requests.some((r) => r.endsWith('.yml'))).toBe(true);
        await expect.poll(() => installer.installedClientVersion(), { timeout: 300e3, intervals: [2e3] }).toBe(expected);
        // quitAndInstall(isSilent, forceRunAfter) relaunches the updated client
        await expect.poll(() => installer.clientRunning(), { timeout: 60e3, intervals: [2e3] }).toBe(true);
    } finally {
        installer.killClient();
        await mock.close();
    }
});
