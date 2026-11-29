// Local one-shot: install -> client specs -> bot suites -> uninstall (always). Exits non-zero if any step failed.
// Expects dist-e2e/ to be built already (npm run build).
const { spawnSync } = require('child_process');
const path = require('path');

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const step = (script) => {
    console.log(`\n=== npm run ${script} ===`);
    return spawnSync(npm, ['run', script], { cwd: path.join(__dirname, '..'), stdio: 'inherit', shell: process.platform === 'win32' }).status === 0;
};

let ok = step('install-client');
if (ok) {
    ok = step('test') && ok;
    ok = step('bots') && ok;
}
ok = step('uninstall-client') && ok;
process.exit(ok ? 0 : 1);
