const { defineConfig } = require('@playwright/test');

// Three projects, run as separate steps so the bot suites can use the installed client in between:
//   install   -> installs the e2e build from dist-e2e/
//   client    -> every client feature spec (uses the installed build, or the source tree if none is installed)
//   uninstall -> removes it again
module.exports = defineConfig({
    testDir: './tests',
    workers: 1,
    fullyParallel: false,
    retries: process.env.CI ? 1 : 0,
    timeout: 180e3,
    expect: { timeout: 15e3 },
    reporter: [
        ['list'],
        ['html', { open: 'never' }],
        ['junit', { outputFile: 'test-results/junit.xml' }],
    ],
    outputDir: 'test-results',
    globalTeardown: './lib/cleanup.js',
    projects: [
        { name: 'install', testMatch: /install\.setup\.js$/ },
        { name: 'client', testMatch: /\.spec\.js$/ },
        { name: 'uninstall', testMatch: /uninstall\.teardown\.js$/ },
    ],
});
