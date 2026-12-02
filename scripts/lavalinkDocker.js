const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { setTimeout: delay } = require('node:timers/promises');
const path = require('node:path');

const exec = promisify(execFile);
const SERVICES = ['lavalink', 'yt-cipher'];

async function tryStartDocker({
    root, signal, waitForReady, platform = process.platform, run = exec,
}) {
    const context = platform === 'win32' ? 'desktop-linux' : 'default';
    const docker = (args, timeout = 6_000, cancellation = signal) => run('docker', args, {
        cwd: root, windowsHide: true, timeout, signal: cancellation ?? undefined,
    });
    const info = ['--context', context, 'info', '--format', '{{.OSType}}'];
    let engine;
    try {
        engine = await docker(info);
    } catch (error) {
        if (error.code === 'ENOENT' || platform !== 'win32' || signal.aborted) return null;
        const desktop = await docker(['desktop', 'start', '--detach'], 15_000).catch(() => null);
        if (!desktop) return null;
        const deadline = Date.now() + 45_000;
        while (!engine && !signal.aborted && Date.now() < deadline) {
            await delay(1_000); // eslint-disable-line no-await-in-loop
            if (signal.aborted) return null;
            engine = await docker(info).catch(() => null); // eslint-disable-line no-await-in-loop
        }
    }
    if (engine?.stdout.trim() !== 'linux' || signal.aborted) return null;

    const base = [
        '--context', context, 'compose', '--project-directory', root, '-f', path.join(root, 'compose.yaml'),
    ];
    const compose = (args, timeout, cancellation) => docker([...base, ...args], timeout, cancellation);
    const status = await compose(['ps', '--status', 'running', '--services']);
    if (signal.aborted) return null;
    const running = new Set(status.stdout.trim().split(/\r?\n/));
    if (running.has('lavalink')) {
        try {
            await waitForReady();
        } catch (error) {
            error.existingDockerService = true;
            throw error;
        }
        return { stop: null };
    }
    const owned = SERVICES.filter((service) => !running.has(service));
    const stop = async () => {
        if (owned.length) await compose(['stop', '--timeout', '8', ...owned], 22_000, null);
    };

    try {
        if (owned.length) await compose(['up', '-d', '--no-deps', ...owned], 180_000);
        if (!signal.aborted) await waitForReady();
        return { stop };
    } catch (error) {
        try {
            await stop();
        } catch (stopError) {
            console.error('Erro ao limpar a inicialização do Docker:', stopError.message);
        }
        throw error;
    }
}

module.exports = { tryStartDocker };
