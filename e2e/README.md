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

In CI, a failed test is retried once. A new run waits for the current one instead of cancelling it, because a cancelled job can leave the e2e client installed. If you cancel a run, the remaining test steps are skipped but the uninstall step still runs. If a job keeps going after a cancel, stop it on that machine:
- Stop the runner.
- Kill the leftover `run-all.js`, `playwright` and `PokeClicker ACSRQ E2E` processes.
- Run `npm run uninstall-client`, or on Linux `sudo apt-get remove -y pokeclicker-desktop-e2e`.
- Start the runner again.

## Self-hosted runner setup (once per machine)

Register each machine at **GitHub → switchlove/Pokeclicker-desktop → Settings → Actions → Runners → New self-hosted runner**, and keep the default labels (`self-hosted` plus `Windows` / `macOS` / `Linux`). Electron opens real windows, so the runner needs a screen to draw on: a logged-in desktop session on Windows and macOS, and a virtual display (Xvfb) on Linux. If a screen locks, sleeps or turns off mid-run, the windows can stop drawing and tests time out, so keep every machine awake and unlocked during runs.

**All machines:** git, and Node 24 (the workflow installs the version from `.nvmrc` itself). Make sure Discord isn't running, or close it before runs.

**Windows**
- Install Git for Windows in its default location (`C:\Program Files\Git`). The workflow runs its steps in Git Bash and puts it first on PATH. Otherwise Windows' own `bash.exe` (the WSL launcher) would be used, and it fails if no Linux distro is installed.
- Run the runner as your normal user, started at logon (Task Scheduler → "At log on" → `run.cmd`), not as a Windows service. Services run in session 0 with no desktop.
- No admin rights or UAC prompts are needed: the client is installed per-user (`/currentuser`) into `%TEMP%\pcd-e2e-install`.

**macOS**
- Install the runner as a launchd **agent** in your logged-in session (`./svc.sh install` as your user, not root), or just keep `./run.sh` running. A LaunchDaemon has no window server.
- `brew install gettext` (the workflow does this if it's missing).
- On the first run, accept any prompt that asks to let the runner/terminal control or open apps.
- The client is copied into `$TMPDIR/pcd-e2e-install`. The build is unsigned, so the quarantine flag is cleared after copying.
- **Lid closed:** a closed MacBook with no external display goes to sleep, and with no screen the client's windows don't draw. Plug in power and an HDMI "dummy plug" (headless display adapter, via a USB-C adapter if needed). The Mac then runs in clamshell mode with a screen to draw on and to share.
- **Stay awake and logged in:**
  - System Settings → Users & Groups → automatically log in as the runner user, so the launchd agent starts after a reboot (needs FileVault off).
  - Lock Screen → never start the screen saver, turn off the display or require a password.
  - Energy → prevent automatic sleeping on power adapter.

**Linux (Debian/Ubuntu)**
- Passwordless sudo for package installs, which the deb install and uninstall need:
  ```sh
  echo "$USER ALL=(root) NOPASSWD: /usr/bin/apt-get, /usr/bin/dpkg" | sudo tee /etc/sudoers.d/pcd-e2e
  ```
- The workflow always runs the client on X11, even in a Wayland session (it clears `WAYLAND_DISPLAY`). It draws on the runner's `DISPLAY`, or on a throwaway `xvfb-run` display if `DISPLAY` is unset. `sudo apt-get install -y xvfb` either way.
- **Lid closed:** recommended for a laptop, and it also makes runs watchable (see below).
  1. Stop the lid and idle from suspending the machine. Set these in `/etc/systemd/logind.conf`, then reboot:
     ```ini
     HandleLidSwitch=ignore
     HandleLidSwitchExternalPower=ignore
     HandleLidSwitchDocked=ignore
     ```
     Then mask the sleep targets:
     ```sh
     sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target
     ```
  2. With the lid shut, the desktop session has no screen, so give the runner its own always-on virtual display `:99` instead, plus a view-only VNC server for it. Replace `RUNNER_USER` with the runner's user:
     ```sh
     sudo apt-get install -y xvfb x11vnc openssh-server
     sudo tee /etc/systemd/system/pcd-xvfb.service <<'EOF'
     [Unit]
     Description=Virtual display :99 for the E2E runner
     [Service]
     User=RUNNER_USER
     ExecStart=/usr/bin/Xvfb :99 -screen 0 1920x1080x24 -nolisten tcp
     Restart=always
     [Install]
     WantedBy=multi-user.target
     EOF
     sudo tee /etc/systemd/system/pcd-vnc.service <<'EOF'
     [Unit]
     Description=View-only VNC of display :99 (localhost only, reach it over SSH)
     Requires=pcd-xvfb.service
     After=pcd-xvfb.service
     [Service]
     User=RUNNER_USER
     ExecStart=/usr/bin/x11vnc -display :99 -localhost -rfbport 5901 -viewonly -shared -forever -nopw
     Restart=always
     [Install]
     WantedBy=multi-user.target
     EOF
     sudo systemctl enable --now pcd-xvfb pcd-vnc
     ```
  3. Install the runner as a service (`sudo ./svc.sh install RUNNER_USER && sudo ./svc.sh start`). Add `DISPLAY=:99` to the runner's `.env`, then restart the runner (`sudo ./svc.sh stop && sudo ./svc.sh start`).

  Xvfb has no window manager, so windows have no title bars and open stacked in the top-left corner.
- The self-update test is opt-in (`PCD_E2E_LINUX_SELF_UPDATE=1` in the runner's `.env`), because electron-updater installs the deb through pkexec/sudo.

## Watching runs from Windows

- **Windows:** the tests run on that machine's own desktop, so you see them directly. Leave the session unlocked. If you use Remote Desktop to reach it, don't disconnect mid-run: disconnecting locks the session.
- **macOS:**
  1. Turn on System Settings → General → Sharing → Screen Sharing.
  2. Under its ⓘ, turn on "VNC viewers may control screen with password" and set a password.
  3. Connect from Windows with a VNC viewer (e.g. TigerVNC or RealVNC Viewer) to `<mac-ip>:5900`. You'll see the dummy-plug screen. Look but don't click during a run.
- **Linux:**
  1. Open a tunnel from a Windows terminal: `ssh -L 5901:localhost:5901 <user>@<ubuntu-ip>`.
  2. Point the VNC viewer at `localhost:5901`.
  3. You'll see display `:99`, view-only. It stays black until a test opens a window. To check the link, run `DISPLAY=:99 xsetroot -solid gray` on the Ubuntu machine; the viewer should turn gray.

## Known gaps

- **macOS self-update** is skipped: Squirrel.Mac only applies updates to signed apps, and the client isn't signed.
- **Linux self-update** only runs when opted in (see above).
- **macOS and Linux** have not had a full run yet; the dmg and deb install/uninstall paths are only verified once those runners are set up.
