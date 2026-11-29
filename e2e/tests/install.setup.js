const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const installer = require('../lib/installer');
const { launchClient } = require('../lib/launch');
const { pkg } = require('../lib/env');

test('the installer installs the client', async () => {
    const info = installer.install();

    expect(fs.existsSync(info.exe), info.exe).toBe(true);
    expect(fs.existsSync(path.join(info.resources, 'app.asar'))).toBe(true);
    expect(installer.installedClientVersion()).toBe(pkg.version);

    if (process.platform === 'win32') {
        expect(fs.existsSync(info.shortcut), info.shortcut).toBe(true);
        expect(installer.windowsUninstallKeyExists()).toBe(true);
    }
    if (process.platform === 'darwin') {
        expect(fs.existsSync(path.join(info.app, 'Contents', 'Info.plist'))).toBe(true);
    }
    if (process.platform === 'linux') {
        expect(installer.debInstalled()).toBe(true);
        expect(fs.existsSync(info.desktopFile), info.desktopFile).toBe(true);
    }
});

test('the installed client launches and reports its version', async () => {
    const client = await launchClient();
    try {
        expect(await client.app.evaluate(({ app }) => app.getVersion())).toBe(pkg.version);
        expect(await client.app.evaluate(({ app }) => app.isPackaged)).toBe(true);
        await client.mainWindow();
    } finally {
        await client.close();
    }
});
