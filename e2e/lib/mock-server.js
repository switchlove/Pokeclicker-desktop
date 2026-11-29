// Local stand-in for GitHub: the version check, the game zip and the electron-updater feed.
// Specs change `state` mid-test to steer what the client sees.
const fs = require('fs');
const http = require('http');
const path = require('path');

async function startMockServer({ feedDir } = {}) {
    const state = {
        packageJson: { version: '0.0.1' },
        zip: null, // Buffer or file path
        zipStatus: 200,
        zipFailures: Infinity, // with a non-200 zipStatus: how many requests fail before the zip is served
        throttle: null, // { chunkBytes, delayMs } to slow the zip download down
        requests: [],
    };

    const server = http.createServer(async (req, res) => {
        const url = decodeURIComponent(req.url.split('?')[0]);
        state.requests.push(url);

        if (url === '/package.json') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify(state.packageJson));
        }

        if (url === '/game.zip') {
            if ((state.zipStatus !== 200 && state.zipFailures-- > 0) || !state.zip) {
                res.writeHead(state.zip ? state.zipStatus : 404);
                return res.end('mock server error');
            }
            const body = Buffer.isBuffer(state.zip) ? state.zip : fs.readFileSync(state.zip);
            res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': body.length });
            if (!state.throttle) return res.end(body);
            const { chunkBytes, delayMs } = state.throttle;
            for (let i = 0; i < body.length && !res.destroyed; i += chunkBytes) {
                res.write(body.subarray(i, i + chunkBytes));
                await new Promise((r) => setTimeout(r, delayMs));
            }
            return res.end();
        }

        if (url.startsWith('/feed/') && feedDir) {
            const name = path.basename(url);
            // A prerelease client may ask for latest*.yml; serve the beta/alpha channel file built alongside it
            const candidates = [name, name.replace(/^latest/, 'beta'), name.replace(/^latest/, 'alpha')];
            const file = candidates.map((n) => path.join(feedDir, n)).find((f) => fs.existsSync(f));
            if (file) {
                res.writeHead(200, { 'Content-Length': fs.statSync(file).size });
                return fs.createReadStream(file).pipe(res);
            }
        }

        res.writeHead(404);
        res.end();
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${server.address().port}`;

    return {
        url,
        state,
        count: (p) => state.requests.filter((r) => r === p).length,
        close: () => new Promise((resolve) => {
            server.closeAllConnections();
            server.close(resolve);
        }),
    };
}

module.exports = { startMockServer };
