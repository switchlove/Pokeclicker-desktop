# Desktop client E2E tests

End-to-end tests that install the real client, drive it, and uninstall it on Windows, macOS and Linux. They run on your own machines as GitHub Actions self-hosted runners (`.github/workflows/e2e.yml`, started by hand: Actions → E2E → Run workflow), or locally.

The tests build and install a side-by-side **"PokeClicker ACSRQ E2E"** flavour of the client. It has its own appId, product name and deb package name, so a test run never upgrades, replaces or uninstalls a real PokeClicker ACSRQ install on the machine, and never touches its saves. Every test also uses a fresh, throwaway profile (`PCD_TEST_USER_DATA`). These profiles are deleted after each run.

## What is covered

| Spec | Covers |
|---|---|
| `install.setup.js` | Silent install, files on disk and installed version, Start-menu shortcut / uninstall key (Windows), `.app` bundle (macOS), `.desktop` + dpkg (Linux), first launch and version |
| `first-run.spec.js` | First launch downloads the real game zip, shows progress, extracts it, opens it; an HTTP error offers a retry and the retry still opens the game; window title stays locked; `DiscordRichPresence.clientVersion` is injected |
| `game-update.spec.js` | Hourly update check: newer game version, ACSRQ-only update, same/older version ignored, Update Now / Remind Me / disable, reload yes/no, retry after a failed connection or an HTTP error, `0.0.0` forced re-download |
| `instances.spec.js` | Single-instance lock: a second launch opens the alternate window and exits; closing and reopening the alternate window; closing every window quits |
| `persistence.spec.js` | Saves survive quitting/relaunching and a game update |
| `integration.spec.js` | Real game + ACSRQ inside the client with no main-process errors and no Discord; offline behaviour |
| `self-update.spec.js` | electron-updater installs the newer client build from `dist-e2e-next/` and relaunches it (Windows; Linux opt-in; skipped on macOS). It runs last and leaves the newer build installed, which the uninstall step then removes |
| `uninstall.teardown.js` | Silent uninstall removes the client, shortcuts and uninstall entries |
| bot suites | Every `pokeclicker/acsrq-testing` suite, run inside the installed client (`npm run bots`) |

The update flows talk to a local mock server (`lib/mock-server.js`) instead of GitHub, through the test hooks below.

## Test hooks and settings

These hooks live at the top of `src/main.js` and only work when their env vars are set. Without them the client behaves exactly as shipped. `lib/launch.js` sets them for every spec.

| Env var | Effect |
|---|---|
| `PCD_TEST_USER_DATA` | Profile folder to use in place of the normal user-data folder |
| `PCD_TEST_VERSION_URL` / `PCD_TEST_DOWNLOAD_URL` | Where the game's `package.json` and zip come from (http or https) |
| `PCD_TEST_DIALOG_ANSWERS` | JSON queue of button indexes, e.g. `[0,1]`. Dialogs answer from it and never block; once it's empty they pick the last button. Each dialog is logged to `global.__pcdDialogs` |
| `PCD_TEST_UPDATE_INTERVAL_MS` | Shortens the hourly game-update check, the Remind Me delay and the 10 s first check |
| `PCD_TEST_UPDATER_FEED` | electron-updater feed URL; `off` skips the client update check. Specs default to `off`, so they never reach the real GitHub releases |

Runner-side settings:

| Env var | Effect |
|---|---|
| `POKECLICKER_DIR` | pokeclicker checkout to use (default `../pokeclicker`) |
| `PCD_E2E_EXE` | Run the client specs and bot suites against this client binary instead of the installed e2e build |
| `PCD_E2E_LINUX_SELF_UPDATE` | Set to `1` to enable the self-update test on Linux |

`npm run bots` sets `ACSRQ_TARGET=electron` and `ACSRQ_ELECTRON_EXE` for the bot suites. `pokeclicker/acsrq-testing/acsrq-shared/test.js` then opens each test page as a window in the client. `ACSRQ_GAME_DOCS` (default `pokeclicker/docs`) and `ACSRQ_BASE_URL` choose which game build that page loads. Without `ACSRQ_TARGET`, the same suites run in Chromium against `http://localhost:3000` as usual.

## Running locally

Expects a pokeclicker checkout next to this repo (`../pokeclicker`, or set `POKECLICKER_DIR`). Its `docs/` is the game build, and `acsrq-testing/` holds the bot suites and the save fixture.

```sh
npm ci && npm ci --prefix e2e
node e2e/lib/build.js          # dist-e2e/ + dist-e2e-next/ (add --no-next to skip the self-update build)
cd e2e
npm run all                    # install -> client specs -> bot suites -> uninstall
```

`npm run all` doesn't build anything, so rebuild after changing `src/`. With `--no-next`, the self-update test uses whatever is left in `dist-e2e-next/` from an earlier build. That build may not include your latest changes, and the test fails if the folder is missing.

Or run the steps one at a time: `npm run install-client`, `npm test`, `npm run bots`, `npm run uninstall-client`. If a run is interrupted, run `npm run uninstall-client` to remove the e2e client. Extra arguments after `npm run bots --` (e.g. `--headed`) are passed on to each bot suite.

If nothing is installed, `npm test` runs the specs against the source tree with the repo's own Electron, which is handy while you're writing specs. `self-update` is skipped in that case.

Reports: `npm run report` (client specs, plus `test-results/junit.xml`), and `playwright-report/` inside each bot suite.

## CI workflow

Each run starts one job per OS (`fail-fast: false`). Each job does the following:
1. Checks out this repo and `switchlove/pokeclicker@new-wave`. The job uses the pushed `new-wave` branch, so changes to its `docs/` or `acsrq-testing/` must be pushed before they're tested.
2. Builds `dist-e2e/` and `dist-e2e-next/`.
3. Runs install, then the client specs. The bot suites run only if install succeeded.
4. Always uninstalls.
5. Uploads every Playwright report as the `e2e-windows` / `e2e-macos` / `e2e-linux` artifact.

In CI, a failed test is retried once. A new run waits for the current one instead of cancelling it, because a cancelled job can leave the e2e client installed. If you cancel one by hand, run `npm run uninstall-client` on that machine.

## Self-hosted runner setup (once per machine)

Register each machine at **GitHub → switchlove/Pokeclicker-desktop → Settings → Actions → Runners → New self-hosted runner**, and keep the default labels (`self-hosted` plus `Windows` / `macOS` / `Linux`). Electron opens real windows, so the runner must run inside a logged-in desktop session (except on Linux with Xvfb).

**All machines:** git, and Node 24 (the workflow installs the version from `.nvmrc` itself). Make sure Discord isn't running, or close it before runs.

**Windows**
- Run the runner as your normal user, started at logon (Task Scheduler → "At log on" → `run.cmd`), not as a Windows service. Services run in session 0 with no desktop.
- No admin rights or UAC prompts are needed: the client is installed per-user (`/currentuser`) into `%TEMP%\pcd-e2e-install`.

**macOS**
- Install the runner as a launchd **agent** in your logged-in session (`./svc.sh install` as your user, not root), or just keep `./run.sh` running. A LaunchDaemon has no window server.
- `brew install gettext` (the workflow does this if it's missing).
- On the first run, accept any prompt that asks to let the runner/terminal control or open apps.
- The client is copied into `$TMPDIR/pcd-e2e-install`. The build is unsigned, so the quarantine flag is cleared after copying.

**Linux (Debian/Ubuntu)**
- Passwordless sudo for package installs, which the deb install and uninstall need:
  ```sh
  echo "$USER ALL=(root) NOPASSWD: /usr/bin/apt-get, /usr/bin/dpkg" | sudo tee /etc/sudoers.d/pcd-e2e
  ```
- If the runner has no desktop session (e.g. it runs as a systemd service): `sudo apt-get install -y xvfb`. The workflow uses `xvfb-run` automatically when `DISPLAY` is unset.
- The self-update test is opt-in (`PCD_E2E_LINUX_SELF_UPDATE=1` in the runner's `.env`), because electron-updater installs the deb through pkexec/sudo.

## Known gaps

- **macOS self-update** is skipped: Squirrel.Mac only applies updates to signed apps, and the client isn't signed.
- **Linux self-update** only runs when opted in (see above).
- **macOS and Linux** have not had a full run yet; the dmg and deb install/uninstall paths are only verified once those runners are set up.
