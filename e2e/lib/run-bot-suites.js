// Runs every ACSRQ bot suite (pokeclicker/acsrq-testing) inside the installed e2e client.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { POKECLICKER_DIR } = require('./env');
const { clientExe } = require('./installer');

const exe = clientExe();
if (!exe) {
    console.error('No installed e2e client. Run `npm run install-client` first (or set PCD_E2E_EXE).');
    process.exit(1);
}

const suitesDir = path.join(POKECLICKER_DIR, 'acsrq-testing');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

for (const suite of fs.readdirSync(suitesDir).filter((d) => /^acsrq-.*-test$/.test(d))) {
    const dir = path.join(suitesDir, suite);
    if (!fs.existsSync(path.join(dir, 'node_modules'))) {
        // npm.cmd needs a shell on Windows
        const { status } = spawnSync(npm, ['ci', '--no-audit', '--no-fund'], { cwd: dir, stdio: 'inherit', shell: process.platform === 'win32' });
        if (status !== 0) process.exit(status || 1);
    }
}

const { ELECTRON_RUN_AS_NODE, ...env } = process.env;
const { status } = spawnSync(process.execPath, [path.join(suitesDir, 'run-all.js'), ...process.argv.slice(2)], {
    cwd: suitesDir,
    stdio: 'inherit',
    env: { ...env, ACSRQ_TARGET: 'electron', ACSRQ_ELECTRON_EXE: exe },
});
process.exit(status === null ? 1 : status);
