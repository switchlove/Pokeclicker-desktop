// Driving the real game inside the client window (same flow as acsrq-shared/acsrq-helpers.js loadGame).
const game = require('./game');

async function enterSave(win) {
    await win.click('.save-container .trainer-card', { timeout: 60e3 });
    await win.waitForFunction(
        () => typeof App !== 'undefined' && App.game && App.game.party && App.game.party.caughtPokemon.length > 0,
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
