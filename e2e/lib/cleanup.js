// Playwright globalTeardown: removes the per-test client profiles (launch.js newUserDataDir) from the temp dir,
// so long-lived self-hosted runners don't fill up.
const fs = require('fs');
const os = require('os');
const path = require('path');

module.exports = () => {
    for (const name of fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('pcd-e2e-data-'))) {
        fs.rmSync(path.join(os.tmpdir(), name), { recursive: true, force: true, maxRetries: 3 });
    }
};
