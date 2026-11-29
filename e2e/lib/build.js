// Builds the e2e flavour of the client for this OS into dist-e2e/, plus a version-bumped copy into
// dist-e2e-next/ that the self-update spec serves as the electron-updater feed.
// Usage: node e2e/lib/build.js [--no-next]
const { spawnSync } = require('child_process');
const { ROOT, pkg, E2E_APP_ID, E2E_PRODUCT, E2E_PACKAGE, DIST, NEXT_DIST } = require('./env');

const target = { win32: ['--win', '--x64'], darwin: ['--mac'], linux: ['--linux'] }[process.platform];

// A prerelease gets an extra identifier (1.2.1-beta.1 -> 1.2.1-beta.1.1, same channel); a stable version gets a patch bump
function nextVersion(version) {
    const [, major, minor, patch, pre] = version.match(/^(\d+)\.(\d+)\.(\d+)(-.+)?$/);
    return pre ? `${version}.1` : `${major}.${minor}.${Number(patch) + 1}`;
}

function build(outputDir, extra = []) {
    const args = [
        require.resolve('electron-builder/cli.js', { paths: [ROOT] }),
        ...target,
        '--publish', 'never',
        `-c.appId=${E2E_APP_ID}`,
        `-c.productName=${E2E_PRODUCT}`,
        `-c.extraMetadata.name=${E2E_PACKAGE}`,
        `-c.directories.output=${outputDir}`,
        ...extra,
    ];
    console.log(`> electron-builder ${args.slice(1).join(' ')}`);
    const { status } = spawnSync(process.execPath, args, {
        cwd: ROOT,
        stdio: 'inherit',
        env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' },
    });
    if (status !== 0) process.exit(status || 1);
}

build(DIST);
if (!process.argv.includes('--no-next')) build(NEXT_DIST, [`-c.extraMetadata.version=${nextVersion(pkg.version)}`]);
