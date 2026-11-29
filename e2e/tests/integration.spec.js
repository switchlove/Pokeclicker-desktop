// The real game and ACSRQ running inside the client, Discord RPC tolerance, and offline behaviour.
const { test, expect } = require('@playwright/test');
const { launchClient, newUserDataDir } = require('../lib/launch');
const { importSaveAndPlay } = require('../lib/play');
const game = require('../lib/game');

let client;
test.afterEach(async () => client && client.close());

test('the real game and ACSRQ run in the client without main-process errors', async () => {
    test.setTimeout(300e3);
    const userDataDir = newUserDataDir();
    game.seedRealGame(userDataDir);
    client = await launchClient({ userDataDir });
    const win = await client.mainWindow();
    await importSaveAndPlay(win);

    await expect(win.locator('#acsrqContainer')).toBeVisible();
    // main.js polls this every 15s for Discord Rich Presence
    expect(typeof await win.evaluate(() => DiscordRichPresence.getRichPresenceData())).toBe('object');

    // Give the Discord RPC login time to fail (no Discord on the runners) and the game time to tick
    await new Promise((r) => setTimeout(r, 5e3));
    expect(await client.app.evaluate(({ app }) => app.isReady())).toBe(true);
    expect(client.logs.join('')).not.toMatch(/A JavaScript error occurred|Uncaught Exception|UnhandledPromiseRejection/i);
});

test('with the update server unreachable the installed game still loads, and the failed check is silent', async () => {
    const userDataDir = newUserDataDir();
    game.seedFakeGame(userDataDir, { version: '1.0.0', acsrqVersion: '1.0.0' });
    client = await launchClient({ userDataDir, intervalMs: 1000 }); // no mock: update URLs are unreachable

    await expect((await client.mainWindow()).locator('#marker')).toHaveText('1.0.0');
    await expect.poll(() => client.logs.join(''), { timeout: 15e3 }).toContain('Couldn\'t check for updated version');
    expect(await client.dialogs()).toEqual([]);
});
