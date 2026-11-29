// Single-instance lock, the secondary ("alternate") window, and quitting.
const { test, expect } = require('@playwright/test');
const { launchClient, newUserDataDir } = require('../lib/launch');
const game = require('../lib/game');

const MAIN = 'PokéClicker ACSRQ';
const ALTERNATE = 'PokéClicker ACSRQ (alternate)';

let client;
test.beforeEach(async () => {
    const userDataDir = newUserDataDir();
    game.seedFakeGame(userDataDir, { version: '1.0.0', acsrqVersion: '1.0.0' });
    client = await launchClient({ userDataDir });
    await client.mainWindow();
});
test.afterEach(async () => client.close());

async function launchAgain() {
    const second = client.spawnSecondInstance();
    const exitCode = new Promise((r) => second.on('exit', r));
    const window = await client.app.waitForEvent('window', { timeout: 30e3 });
    return { window, exitCode };
}

const closeAlternate = () => client.app.evaluate(({ BrowserWindow }, title) => {
    BrowserWindow.getAllWindows().find((w) => w.getTitle() === title).close();
}, ALTERNATE);

test('a second launch opens an alternate window in the running client and exits', async () => {
    const { window, exitCode } = await launchAgain();

    await expect(window.locator('#marker')).toHaveText('1.0.0');
    await expect.poll(client.windowTitles).toEqual(expect.arrayContaining([MAIN, ALTERNATE]));
    expect(await exitCode).toBe(0);
});

test('closing the alternate window leaves the main one running, and it can be reopened', async () => {
    await launchAgain();
    await closeAlternate();
    await expect.poll(client.windowTitles).toEqual([MAIN]);
    await expect((await client.mainWindow()).locator('#marker')).toHaveText('1.0.0');

    const { window } = await launchAgain();
    await expect(window.locator('#marker')).toHaveText('1.0.0');
    await expect.poll(client.windowTitles).toEqual(expect.arrayContaining([MAIN, ALTERNATE]));
});

test('closing every window quits the client', async () => {
    const exited = new Promise((r) => client.app.process().on('exit', r));
    await client.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.close()));
    await exited;
});
