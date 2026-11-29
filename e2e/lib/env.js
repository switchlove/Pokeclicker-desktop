// Paths and names shared by the e2e scripts and specs.
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const pkg = require(path.join(ROOT, 'package.json'));

module.exports = {
    ROOT,
    pkg,
    // The e2e build is a side-by-side flavour of the client (own appId, product and package name), so
    // installing and uninstalling it never touches a real PokeClicker ACSRQ install on the machine.
    E2E_APP_ID: 'pokeclicker.desktop.acsrq.e2e',
    E2E_PRODUCT: 'PokeClicker ACSRQ E2E',
    E2E_PACKAGE: 'pokeclicker-desktop-e2e',
    DIST: path.join(ROOT, 'dist-e2e'),
    NEXT_DIST: path.join(ROOT, 'dist-e2e-next'),
    CACHE: path.join(__dirname, '..', '.cache'),
    // pokeclicker checkout: its docs/ is the game the client downloads, acsrq-testing/ holds the bot suites
    POKECLICKER_DIR: path.resolve(process.env.POKECLICKER_DIR || path.join(ROOT, '..', 'pokeclicker')),
};
