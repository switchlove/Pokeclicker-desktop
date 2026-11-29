const fs = require('fs');
const { test, expect } = require('@playwright/test');
const installer = require('../lib/installer');

test('the uninstaller removes the client', async () => {
    const info = await installer.uninstall();

    expect(fs.existsSync(info.exe)).toBe(false);
    if (process.platform === 'win32') {
        expect(fs.existsSync(info.shortcut)).toBe(false);
        expect(installer.windowsUninstallKeyExists()).toBe(false);
    }
    if (process.platform === 'linux') {
        expect(installer.debInstalled()).toBe(false);
        expect(fs.existsSync(info.desktopFile)).toBe(false);
    }
});
