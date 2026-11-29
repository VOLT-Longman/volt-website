// 의존성 없는 정적 서버 — Playwright 스모크 테스트 및 로컬 미리보기용.
// API(functions/)는 제공하지 않으므로 테스트에서 page.route로 모킹한다.
const http = require('http');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
// Preview hosts pass --port; Playwright keeps the existing default.
const portFlag = process.argv.indexOf('--port');
const port = Number((portFlag >= 0 ? process.argv[portFlag + 1] : process.env.PORT) || 8787);

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.xml': 'application/xml; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.glb': 'model/gltf-binary',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
};

const server = http.createServer(async (req, res) => {
    let urlPath;
    try {
        urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
        if (urlPath.includes('\0')) throw new Error('Invalid path');
    } catch {
        res.writeHead(400);
        res.end('Bad Request');
        return;
    }
    let filePath = path.normalize(path.join(root, urlPath));
    const relative = path.relative(root, filePath);
    // Never serve dotfiles or dot-directories (.git, .env, .claude, ...).
    const dotfile = relative.split(path.sep).some((segment) => segment.startsWith('.'));
    if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative) || dotfile) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
    }
    try {
        const stat = await fs.promises.stat(filePath);
        if (stat.isDirectory()) filePath = path.join(filePath, 'index.html');
        const content = await fs.promises.readFile(filePath);
        const type = MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
        res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
        res.end(content);
    } catch {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
    }
});

server.on('error', (error) => {
    console.error(`VOLT dev server error: ${error.message}`);
    process.exitCode = 1;
});

// Playwright webServer는 종료 시 시그널을 보낸다. keep-alive 소켓이 남으면 close()가 대기하면서
// Windows 로컬 실행이 끝나지 않는다. 소켓을 함께 닫고, 이벤트 루프가 비면 자연 종료한다.
// 유예 타이머는 unref이므로 정상 드레인을 지연시키지 않고, 남은 핸들이 있을 때만 강제 종료한다.
let closing = false;
function shutdown() {
    if (closing) return;
    closing = true;
    server.close((error) => {
        if (error) {
            console.error(`VOLT dev server close failed: ${error.message}`);
            process.exitCode = 1;
        }
    });
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    setTimeout(() => process.exit(process.exitCode ?? 0), 2000).unref();
}

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, shutdown);

// Loopback only: this serves the whole working tree and must not be reachable from the LAN.
const host = process.env.VOLT_DEV_HOST || '127.0.0.1';
server.listen(port, host, () => {
    console.log(`VOLT dev server: http://${host}:${server.address().port}`);
});
