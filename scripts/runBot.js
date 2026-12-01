const { fork } = require('node:child_process');
const { createHash } = require('node:crypto');
const { createServer } = require('node:net');
const path = require('node:path');
const { realpathSync } = require('node:fs');

const root = realpathSync(path.resolve(__dirname, '..'));
const lockKey = process.platform === 'win32' ? root.toLowerCase() : root;
const port = 32_000 + (createHash('sha256').update(lockKey).digest().readUInt16BE() % 16_000);
const lock = createServer((socket) => socket.destroy());
const initialDelay = 3_000;
let delay = initialDelay;
let child;
let restartTimer;
let shutdownTimer;
let stopping = false;

function launch() {
    if (stopping) return;
    const startedAt = Date.now();
    child = fork(path.join(root, 'app.js'), [], { cwd: root, windowsHide: true });
    child.once('error', (error) => console.error(`Falha ao executar o Gideon (${error.code ?? 'erro de processo'}).`));
    child.once('close', (code) => {
        child = null;
        clearTimeout(shutdownTimer);
        if (stopping || code === 0) {
            lock.close();
            return;
        }
        if (Date.now() - startedAt >= 60_000) delay = initialDelay;
        console.error(`Gideon encerrou. Reiniciando em ${delay / 1_000}s.`);
        restartTimer = setTimeout(launch, delay);
        delay = Math.min(delay * 2, 60_000);
    });
}

function stop() {
    if (stopping) return;
    stopping = true;
    clearTimeout(restartTimer);
    if (!child) {
        lock.close();
        return;
    }
    shutdownTimer = setTimeout(() => child?.kill(), 20_000);
    if (child.connected) child.disconnect();
}

lock.once('error', (error) => {
    if (error.code === 'EADDRINUSE') {
        console.error('O Gideon já está iniciado ou a porta local de supervisão está ocupada.');
        return;
    }
    console.error(`Falha ao reservar a porta local de supervisão (${error.code}).`);
    process.exitCode = 1;
});
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
lock.listen({ host: '127.0.0.1', port, exclusive: true }, launch);
