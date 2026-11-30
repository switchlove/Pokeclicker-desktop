// Driving the real game inside the client window (same flow as acsrq-shared/acsrq-helpers.js loadGame).
const game = require('./game');

async function enterSave(win) {
    await win.waitForSelector('.save-container .trainer-card', { timeout: 60e3 });
    // ACSRQ hooks Game.start on window 'load'; clicking before that starts the game without ACSRQ
    await win.waitForLoadState('load', { timeout: 60e3 });
    await win.click('.save-container .trainer-card');
    await win.waitForFunction(
        () => typeof App !== 'undefined' && App.game && App.game.party && App.game.party.caughtPokemon.length > 0
            && !!document.querySelector('#settingsModal a[href="#settings-acsrq"]'),
        undefined,
        { timeout: 60e3 },
    );
}

async function importSaveAndPlay(win) {
    await win.waitForSelector('#import-save', { state: 'attached', timeout: 60e3 });
    await win.setInputFiles('#import-save', game.saveFixture());
    await enterSave(win);
}

module.exports = { enterSave, importSaveAndPlay };
