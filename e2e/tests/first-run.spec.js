const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { startMockServer } = require('../lib/mock-server');
const { launchClient } = require('../lib/launch');
const game = require('../lib/game');

const TITLE = 'PokéClicker ACSRQ';

// The downloaded game, not the loading screen bundled in the app
const isInstalledGame = (userDataDir) => (url) => url.protocol === 'file:'
    && url.href.includes(path.basename(userDataDir))
    && url.href.endsWith('pokeclicker-new-wave/docs/index.html');

let mock;
let client;
test.beforeAll(async () => { mock = await startMockServer(); });
test.afterAll(async () => mock.close());
test.beforeEach(() => {
    mock.state.requests = [];
    mock.state.throttle = null;
    mock.state.zipStatus = 200;
    mock.state.zipFailures = Infinity;
});
test.afterEach(async () => client && client.close());

test('downloads, extracts and opens the real game on first launch', async () => {
    test.setTimeout(420e3);
    mock.state.zip = game.realGameZip(); // zips pokeclicker/docs on first use
    mock.state.packageJson = game.realGamePackageJson();

    client = await launchClient({ mock });
    const win = await client.mainWindow();
    await win.waitForURL(isInstalledGame(client.userDataDir), { timeout: 300e3 });
    await win.waitForSelector('#import-save', { state: 'attached', timeout: 60e3 });

    expect(mock.count('/game.zip')).toBe(1);
    expect(fs.existsSync(path.join(client.userDataDir, 'update.zip'))).toBe(false);
    expect(game.readInstalledVersion(client.userDataDir).version).toBe(mock.state.packageJson.version);
    expect(await client.windowTitles()).toEqual([TITLE]);
    expect(await client.dialogs()).toEqual([]);

    const clientVersion = await client.app.evaluate(({ app }) => app.getVersion());
    await expect.poll(() => win.evaluate(() => DiscordRichPresence.clientVersion)).toBe(clientVersion);
});

test('shows download progress on the loading screen, then opens the game', async () => {
    mock.state.zip = game.fakeGameZip({ version: '1.0.0', acsrqVersion: '1.0.0', paddingBytes: 4 * 1048576 });
    mock.state.throttle = { chunkBytes: 64 * 1024, delayMs: 50 }; // ~3s download

    client = await launchClient({ mock });
    const win = await client.mainWindow();
    await expect(win.locator('#status')).toContainText(/\d+\.\d\d mb/);
    await expect(win.locator('#marker')).toHaveText('1.0.0', { timeout: 60e3 });
    expect(fs.existsSync(path.join(client.userDataDir, 'update.zip'))).toBe(false);
    // The game page sets its own <title>; the window title stays locked
    expect(await client.windowTitles()).toEqual([TITLE]);
});

test('a first-run download that returns an HTTP error offers a retry, then opens the game', async () => {
    mock.state.zip = game.fakeGameZip({ version: '1.0.0', acsrqVersion: '1.0.0' });
    mock.state.zipStatus = 500;
    mock.state.zipFailures = 1;

    client = await launchClient({ mock, answers: [0] }); // Yes to "retry?"
    const dialog = await client.waitForDialog('PokeClicker - Update failed!', 20e3);
    expect(dialog.response).toBe(0);
    await expect((await client.mainWindow()).locator('#marker')).toHaveText('1.0.0', { timeout: 60e3 });
    expect(mock.count('/game.zip')).toBe(2);
    // The retry is still the initial download: no "reload now?" prompt
    expect((await client.dialogs()).map((d) => d.title)).toEqual(['PokeClicker - Update failed!']);
});
