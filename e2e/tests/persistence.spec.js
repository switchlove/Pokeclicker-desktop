// Saves live in the client's localStorage (userData/Local Storage); they must survive restarts and game updates.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { startMockServer } = require('../lib/mock-server');
const { launchClient, newUserDataDir } = require('../lib/launch');
const { enterSave, importSaveAndPlay } = require('../lib/play');
const game = require('../lib/game');

test.setTimeout(420e3);

let client;
test.afterEach(async () => client && client.close());

// Imports the save fixture, writes a marker and saves; returns what to look for after a restart
async function playAndQuit(userDataDir) {
    client = await launchClient({ userDataDir });
    const win = await client.mainWindow();
    await importSaveAndPlay(win);
    const token = `e2e-${Date.now()}`;
    const caught = await win.evaluate((t) => {
        localStorage.setItem('pcd-e2e-marker', t);
        Save.store(player);
        return App.game.party.caughtPokemon.length;
    }, token);
    await client.close();
    return { token, caught };
}

test('saves survive quitting and relaunching the client', async () => {
    const userDataDir = newUserDataDir();
    game.seedRealGame(userDataDir);
    const { token, caught } = await playAndQuit(userDataDir);

    client = await launchClient({ userDataDir });
    const win = await client.mainWindow();
    await win.waitForSelector('.save-container .trainer-card', { timeout: 60e3 });
    expect(await win.evaluate(() => localStorage.getItem('pcd-e2e-marker'))).toBe(token);
    await enterSave(win);
    expect(await win.evaluate(() => App.game.party.caughtPokemon.length)).toBeGreaterThanOrEqual(caught);
});

test('saves survive a game update', async () => {
    const mock = await startMockServer();
    try {
        const userDataDir = newUserDataDir();
        game.seedRealGame(userDataDir);
        const { token } = await playAndQuit(userDataDir);

        // Pretend an old game is installed so the client offers the real build as an update
        const installedPackage = path.join(game.installedDocs(userDataDir), 'package.json');
        fs.writeFileSync(installedPackage, JSON.stringify({ version: '0.0.1', acsrqVersion: '0.0.1' }));
        mock.state.zip = game.realGameZip();
        mock.state.packageJson = game.realGamePackageJson();

        // Update Now, then "No" to the reload prompt so the test reloads at a known moment
        client = await launchClient({ userDataDir, mock, answers: [0, 1], intervalMs: 1500 });
        await client.waitForDialog('PokeClicker - Update success!', 300e3);
        expect(game.readInstalledVersion(userDataDir).version).toBe(mock.state.packageJson.version);

        const win = await client.mainWindow();
        await win.reload();
        await win.waitForSelector('.save-container .trainer-card', { timeout: 60e3 });
        expect(await win.evaluate(() => localStorage.getItem('pcd-e2e-marker'))).toBe(token);
        await enterSave(win);
    } finally {
        await mock.close();
    }
});
