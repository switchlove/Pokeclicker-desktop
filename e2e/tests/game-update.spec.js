// The hourly game-update check (main.js checkForUpdates / shouldUpdateNowCheck / downloadUpdate),
// run against a seeded fake game and a mock server, with the interval shortened.
const { test, expect } = require('@playwright/test');
const { startMockServer } = require('../lib/mock-server');
const { launchClient, newUserDataDir, UNREACHABLE } = require('../lib/launch');
const game = require('../lib/game');

const INTERVAL = 1500;
const AVAILABLE = 'PokeClicker - Update available!';
const SUCCESS = 'PokeClicker - Update success!';
const FAILED = 'PokeClicker - Update failed!';
// Button indexes in main.js's dialogs
const UPDATE_NOW = 0, REMIND_ME = 1, DISABLE = 2;
const YES = 0, NO = 1;

let mock;
let client;
test.beforeAll(async () => { mock = await startMockServer(); });
test.afterAll(async () => mock.close());
test.beforeEach(() => {
    mock.state.requests = [];
    mock.state.zipStatus = 200;
});
test.afterEach(async () => client && client.close());

async function start({ installed, remote, answers, env }) {
    const userDataDir = newUserDataDir();
    game.seedFakeGame(userDataDir, installed);
    mock.state.packageJson = remote;
    mock.state.zip = game.fakeGameZip(remote);
    client = await launchClient({ userDataDir, mock, answers, intervalMs: INTERVAL, env });
    return client;
}

const v = (version, acsrqVersion = '1.0.0') => ({ version, acsrqVersion });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('a newer game version is offered, downloaded and reloaded', async () => {
    await start({ installed: v('1.0.0'), remote: v('1.1.0'), answers: [UPDATE_NOW, YES] });

    expect((await client.waitForDialog(AVAILABLE)).message).toContain('v1.1.0');
    await client.waitForDialog(SUCCESS);
    expect(game.readInstalledVersion(client.userDataDir).version).toBe('1.1.0');
    await expect((await client.mainWindow()).locator('#marker')).toHaveText('1.1.0');
});

test('choosing not to reload keeps the old page but installs the update', async () => {
    await start({ installed: v('1.0.0'), remote: v('1.1.0'), answers: [UPDATE_NOW, NO] });

    await client.waitForDialog(SUCCESS);
    expect(game.readInstalledVersion(client.userDataDir).version).toBe('1.1.0');
    await expect((await client.mainWindow()).locator('#marker')).toHaveText('1.0.0');
});

test('a newer ACSRQ version on the same game version is an update', async () => {
    await start({ installed: v('1.0.0', '1.0.0'), remote: v('1.0.0', '1.0.1'), answers: [UPDATE_NOW, YES] });

    expect((await client.waitForDialog(AVAILABLE)).message).toContain('(ACSRQ 1.0.1)');
    await client.waitForDialog(SUCCESS);
    expect(game.readInstalledVersion(client.userDataDir).acsrqVersion).toBe('1.0.1');
});

for (const [name, remote] of [
    ['the same version', v('1.0.0', '1.0.0')],
    ['an older game version, even with a newer ACSRQ version', v('0.9.0', '2.0.0')],
]) {
    test(`${name} is not offered`, async () => {
        await start({ installed: v('1.0.0', '1.0.0'), remote });

        await expect.poll(() => mock.count('/package.json'), { timeout: 15e3 }).toBeGreaterThanOrEqual(2);
        expect(await client.dialogs()).toEqual([]);
        expect(mock.count('/game.zip')).toBe(0);
    });
}

test('"Remind Me" asks again after the interval without downloading', async () => {
    await start({ installed: v('1.0.0'), remote: v('1.1.0'), answers: [REMIND_ME, DISABLE] });

    await client.waitForDialog(AVAILABLE);
    await expect.poll(async () => (await client.dialogs()).length, { timeout: INTERVAL * 6 }).toBe(2);
    expect((await client.dialogs()).map((d) => d.title)).toEqual([AVAILABLE, AVAILABLE]);
    expect(mock.count('/game.zip')).toBe(0);
});

test('"No (disable check)" stops checking for updates', async () => {
    await start({ installed: v('1.0.0'), remote: v('1.1.0'), answers: [DISABLE] });

    await client.waitForDialog(AVAILABLE);
    await sleep(INTERVAL * 4);
    expect((await client.dialogs()).length).toBe(1);
    expect(mock.count('/package.json')).toBe(1);
    expect(mock.count('/game.zip')).toBe(0);
});

test('a download that cannot connect offers a retry', async () => {
    await start({
        installed: v('1.0.0'),
        remote: v('1.1.0'),
        answers: [UPDATE_NOW, NO],
        env: { PCD_TEST_DOWNLOAD_URL: `${UNREACHABLE}/game.zip` },
    });

    await client.waitForDialog(FAILED);
    expect(game.readInstalledVersion(client.userDataDir).version).toBe('1.0.0');
});

test('a download that returns an HTTP error offers a retry', async () => {
    test.setTimeout(60e3);
    mock.state.zipStatus = 500;
    await start({ installed: v('1.0.0'), remote: v('1.1.0'), answers: [UPDATE_NOW, NO] });

    await client.waitForDialog(FAILED, 20e3);
});

test('an installed version of 0.0.0 forces a fresh download without asking', async () => {
    await start({ installed: v('0.0.0'), remote: v('1.0.0') });

    await expect.poll(() => game.readInstalledVersion(client.userDataDir).version, { timeout: 30e3 }).toBe('1.0.0');
    await expect((await client.mainWindow()).locator('#marker')).toHaveText('1.0.0');
    expect(mock.count('/game.zip')).toBe(1);
    expect(await client.dialogs()).toEqual([]);
});
