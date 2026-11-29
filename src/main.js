'use strict';

/* eslint-disable no-console */

const { autoUpdater } = require('electron-updater');
const { app, BrowserWindow, dialog } = require('electron');
const { Client: DiscordRPCClient } = require('@xhayper/discord-rpc');
const http = require('http');
const https = require('https');
const fs = require('fs');
const Zip = require('adm-zip');
const electron = require('electron');
const clientVersion = app.getVersion();

// Test-only hooks for the e2e suite (e2e/README.md). Inert unless the PCD_TEST_* env vars are set.
const testEnv = process.env;
if (testEnv.PCD_TEST_USER_DATA) app.setPath('userData', testEnv.PCD_TEST_USER_DATA);
if (testEnv.PCD_TEST_DIALOG_ANSWERS) {
  // Answer dialogs from a queue instead of blocking; an empty queue picks the last button (No / Later / disable)
  global.__pcdDialogAnswers = JSON.parse(testEnv.PCD_TEST_DIALOG_ANSWERS);
  global.__pcdDialogs = [];
  dialog.showMessageBoxSync = (win, opts) => {
    const options = opts || win;
    const response = global.__pcdDialogAnswers.length ? global.__pcdDialogAnswers.shift() : (options.buttons || ['OK']).length - 1;
    global.__pcdDialogs.push({ title: options.title, message: options.message, response });
    return response;
  };
}
const UPDATE_CHECK_INTERVAL = Number(testEnv.PCD_TEST_UPDATE_INTERVAL_MS) || 36e5;
const httpGet = (url, cb) => (url.startsWith('http:') ? http : https).get(url, cb);

const dataDir =  (electron.app || electron.remote.app).getPath('userData');

const GAME_FOLDER = 'pokeclicker-new-wave';
const GAME_DOCS_INDEX = `${GAME_FOLDER}/docs/index.html`;
const GAME_PACKAGE_JSON = `${GAME_FOLDER}/docs/package.json`;
const DOWNLOAD_URL = testEnv.PCD_TEST_DOWNLOAD_URL || 'https://codeload.github.com/switchlove/pokeclicker/zip/new-wave';
const VERSION_CHECK_URL = testEnv.PCD_TEST_VERSION_URL || 'https://raw.githubusercontent.com/switchlove/pokeclicker/new-wave/package.json';

console.info('Data directory:', dataDir);

let checkForUpdatesInterval;
let newVersion = '0.0.0';
let currentVersion = '0.0.0';
// ACSRQ script version, so script-only updates can ship without a game version bump
let newAcsrqVersion = '0.0.0';
let currentAcsrqVersion = '0.0.0';
let windowClosed = false;

let mainWindow;

function createWindow() {
  // Set the Application for Desktop notifications (windows only)
  try {
    app.setAppUserModelId('PokéClicker ACSRQ');
  } catch (e) {}

  mainWindow = new BrowserWindow({
    icon: __dirname + '/icon.png',
    minWidth: 300,
    minHeight: 200,
    webPreferences: {
      webSecurity: false,
      backgroundThrottling: false,
    },
  });

  mainWindow.webContents.on('did-finish-load', () => {
    mainWindow.webContents.executeJavaScript(
      `(() => { DiscordRichPresence.clientVersion = ${JSON.stringify(clientVersion)} })()`
    ).catch(e=>{});
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.setTitle('PokéClicker ACSRQ');

  // Check if we've already downloaded the data, otherwise load our loading screen
  if (fs.existsSync(`${dataDir}/${GAME_DOCS_INDEX}`)) {
    mainWindow.loadURL(`file://${dataDir}/${GAME_DOCS_INDEX}`);
  } else {
    mainWindow.loadURL(`file://${__dirname}/${GAME_DOCS_INDEX}`);
  }

  mainWindow.on('close', (event) => {
    windowClosed = true
  })
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  mainWindow.on('page-title-updated', function(e) {
    e.preventDefault()
  });
}

function createSecondaryWindow() {
  let newWindow = new BrowserWindow({
    icon: __dirname + '/icon.png',
    minWidth: 300,
    minHeight: 200,
    webPreferences: {
      webSecurity: false,
      backgroundThrottling: false,
    },
  });

  newWindow.setMenuBarVisibility(false);
  newWindow.setTitle('PokéClicker ACSRQ (alternate)');

  // Check if we've already downloaded the data, otherwise load our loading screen
  if (fs.existsSync(`${dataDir}/${GAME_DOCS_INDEX}`)) {
    newWindow.loadURL(`file://${dataDir}/${GAME_DOCS_INDEX}`);
  } else {
    newWindow.loadURL(`file://${__dirname}/${GAME_DOCS_INDEX}`);
  }

  newWindow.on('close', (event) => {
    newWindow = true
  })
  newWindow.on('closed', () => {
    newWindow = null;
  });
  newWindow.on('page-title-updated', function(e) {
    e.preventDefault()
  });
  return newWindow;
}

app.on('ready', createWindow);

app.on('window-all-closed', () => {
  app.quit();
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  }
});

/*
DISCORD STUFF
*/
    
const isMainInstance = app.requestSingleInstanceLock()
    
if (!isMainInstance) {
  app.quit()
} else {
  app.on('second-instance', (event, commandLine, workingDirectory) => {
    // Someone tried to run a second instance, we should focus our window.
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }

    createSecondaryWindow();
  })

  // Set this to your Client ID.
  const clientId = '733927271726841887';

  const rpc = new DiscordRPCClient({ clientId });

  async function setActivity() {
    if (!rpc || !mainWindow) {
      return;
    }

    let discordData = {};

    try {
      discordData = await mainWindow.webContents.executeJavaScript(`typeof DiscordRichPresence !== 'undefined' ? DiscordRichPresence.getRichPresenceData() : {}`);
    } catch (e) {
      console.warn('Something went wrong, could not gather discord RP data');
    }

    if (!discordData.enabled) {
      return rpc.user?.clearActivity();
    }

    // You'll need to have image assets uploaded to
    // https://discord.com/developers/applications/<application_id>/rich-presence/assets
    const activity = {
      instance: true,
    };
    activity.details = discordData.line1?.length > 1 ? discordData.line1.substr(0, 128) : '--';
    activity.state = discordData.line2?.length > 1 ? discordData.line2.substr(0, 128) : '--';
    if (discordData.startTimestamp) activity.startTimestamp = discordData.startTimestamp;
    if (discordData.largeImageKey) activity.largeImageKey = discordData.largeImageKey;
    if (discordData.largeImageKey && discordData.largeImageText) activity.largeImageText = discordData.largeImageText.substr(0, 128);
    if (discordData.smallImageKey) activity.smallImageKey = discordData.smallImageKey;
    if (discordData.smallImageKey && discordData.smallImageText) activity.smallImageText = discordData.smallImageText.substr(0, 128);

    rpc.user?.setActivity(activity);
  }

  rpc.on('ready', () => {
    setActivity();

    // activity can only be set every 15 seconds
    setInterval(() => {
      setActivity();
    }, 15e3);
  });

  rpc.login().catch(console.error);

  /*
  UPDATE STUFF
  */
  const VERSION_REGEX = /^\d+\.\d+\.\d+[\w.-]*$/;

  const compareVersions = (a, b) => a.localeCompare(b, undefined, { numeric: true });

  // A newer game version wins; on the same game version, a newer ACSRQ version is an update
  const isNewerVersion = (version, acsrqVersion) => {
    const game = compareVersions(version, currentVersion);
    return game === 1 || (game === 0 && compareVersions(acsrqVersion, currentAcsrqVersion) === 1);
  }

  const versionLabel = () => `v${newVersion}` + (newAcsrqVersion !== '0.0.0' ? ` (ACSRQ ${newAcsrqVersion})` : '');

  // Throws if the game hasn't been downloaded yet
  const readInstalledVersions = () => {
    const installed = JSON.parse(fs.readFileSync(`${dataDir}/${GAME_PACKAGE_JSON}`).toString());
    currentVersion = installed.version;
    currentAcsrqVersion = installed.acsrqVersion || '0.0.0';
  }

  const downloadUpdate = async (initial = false) => {
    const zipFilePath = `${dataDir}/update.zip`;
    const file = fs.createWriteStream(zipFilePath);
    httpGet(DOWNLOAD_URL, async res => {
      if (res.statusCode !== 200) {
        res.resume();
        file.close();
        return downloadUpdateFailed(initial);
      }
      let cur = 0;
      let progressPending = false;
      try {
        if (!initial) await mainWindow.webContents.executeJavaScript(`Notifier.notify({ title: '[UPDATER] ${versionLabel()}', message: 'Downloading Files...<br/><span id="update-message-progress">Please Wait...</span>', timeout: 1e6 })`);
      }catch(e){}

      res.on('data', async chunk => {
          cur += chunk.length;
          if (progressPending) return;
          progressPending = true;
          try {
            if (initial) await mainWindow.webContents.executeJavaScript(`setStatus("Downloading Files...<br/>${(cur / 1048576).toFixed(2)} mb")`);
            else await mainWindow.webContents.executeJavaScript(`document.getElementById('update-message-progress').innerText = "${(cur / 1048576).toFixed(2)} mb"`);
          }catch(e){} finally {
            progressPending = false;
          }
      });

      res.pipe(file).on('finish', async () => {
        try {
          if (initial) await mainWindow.webContents.executeJavaScript('setStatus("Files Downloaded!<br/>Extracting Files...")');
          else await mainWindow.webContents.executeJavaScript(`Notifier.notify({ title: '[UPDATER] ${versionLabel()}', message: 'Files Downloaded!<br/>Extracting Files...', timeout: 2e4 })`);
        }catch(e){}

        const zip = new Zip(zipFilePath);

        const extracted = zip.extractEntryTo(`${GAME_FOLDER}/docs/`, `${dataDir}`, true, true);

        fs.unlinkSync(zipFilePath);

        if (!extracted) {
          return downloadUpdateFailed(initial);
        }

        try {
          readInstalledVersions();
        } catch (e) {
          return downloadUpdateFailed(initial);
        }
        startUpdateCheckInterval();

        // If this is the initial download, don't ask the user about refreshing the page
        if (initial) {
          mainWindow.loadURL(`file://${dataDir}/${GAME_DOCS_INDEX}`);
          return;
        }

        const userResponse = dialog.showMessageBoxSync(mainWindow, {
          title: 'PokeClicker - Update success!',
          message: `Successfully updated,\nwould you like to reload the page now?`,
          icon: `${__dirname}/icon.png`,
          buttons: ['Yes', 'No'],
          noLink: true,
        });

        if (userResponse == 0){
          mainWindow.loadURL(`file://${dataDir}/${GAME_DOCS_INDEX}`);
        }
      });
    }).on('error', (e) => {
      return downloadUpdateFailed(initial);
    });
  }

  const downloadUpdateFailed = (initial = false) => {
    // If client exe updating, return
    if (windowClosed || !mainWindow) return;

    const userResponse = dialog.showMessageBoxSync(mainWindow, {
      type: 'error',
      title: 'PokeClicker - Update failed!',
      message: `Failed to download or extract the update,\nWould you like to retry?`,
      icon: `${__dirname}/icon.png`,
      buttons: ['Yes', 'No'],
      noLink: true,
    });

    if (userResponse == 0) {
      downloadUpdate(initial);
    }
  }

  const checkForUpdates = () => {
    const request = httpGet(VERSION_CHECK_URL, res => {
      let body = '';

      res.on('data', d => {
        body += d;
      });

      res.on('end', () => {
        let data = {version:'0.0.0'};
        try {
          data = JSON.parse(body);
          if (!VERSION_REGEX.test(data.version)) return;
          newVersion = data.version;
          newAcsrqVersion = VERSION_REGEX.test(data.acsrqVersion) ? data.acsrqVersion : '0.0.0';
          const newVersionAvailable = isNewerVersion(newVersion, newAcsrqVersion);

          if (newVersionAvailable) {
            // Stop checking for updates
            clearInterval(checkForUpdatesInterval);
            // Check if user want's to update now
            shouldUpdateNowCheck();
          }
        }catch(e) {}
      });
    
    }).on('error', (e) => {
      // TODO: Update download failed
      console.warn('Couldn\'t check for updated version, might be offline..');
    });
  }

  const shouldUpdateNowCheck = () => {
    const userResponse = dialog.showMessageBoxSync(mainWindow, {
      title: 'PokeClicker - Update available!',
      message: `There is a new update available (${versionLabel()}),\nWould you like to download it now?\n\n`,
      icon: `${__dirname}/icon.png`,
      buttons: ['Update Now', 'Remind Me', 'No (disable check)'],
      noLink: true,
    });
    
    switch (userResponse) {
      case 0:
        downloadUpdate();
        break;
      case 1:
        // Check again in 1 hour
        setTimeout(shouldUpdateNowCheck, UPDATE_CHECK_INTERVAL)
        break;
      case 2:
        console.info('Update check disabled, stop checking for updates');
        break;
    }
  }

  const startUpdateCheckInterval = (run_now = false) => {
    // Check for updates every hour
    clearInterval(checkForUpdatesInterval);
    checkForUpdatesInterval = setInterval(checkForUpdates, UPDATE_CHECK_INTERVAL)
    if (run_now) checkForUpdates();
  }


  try {
    // If we can get our current version, start checking for updates once the game starts
    readInstalledVersions();
    if (currentVersion == '0.0.0') throw Error('Must re-download updated version');
    setTimeout(() => {
      startUpdateCheckInterval(true);
    }, Math.min(1e4, UPDATE_CHECK_INTERVAL))
  } catch (e) {
    // Game not downloaded yet
    downloadUpdate(true);
    console.log('downloading...');
  }

  try {
    autoUpdater.on('update-downloaded', () => {
      const userResponse = dialog.showMessageBoxSync(mainWindow, {
        title: 'PokeClicker - Client Update Available!',
        message: `There is a new client update available,\nWould you like to install it now?\n\n`,
        icon: `${__dirname}/icon.png`,
        buttons: ['Restart App Now', 'Later'],
        noLink: true,
      });
      
      switch (userResponse) {
        case 0:
          windowClosed = true;
          autoUpdater.quitAndInstall(true, true);
          break;
      }
    });
    // 'off' keeps e2e runs from hitting the real GitHub releases feed
    if (testEnv.PCD_TEST_UPDATER_FEED) autoUpdater.setFeedURL({ provider: 'generic', url: testEnv.PCD_TEST_UPDATER_FEED });
    if (testEnv.PCD_TEST_UPDATER_FEED !== 'off') autoUpdater.checkForUpdatesAndNotify()
  } catch (e) {}
}