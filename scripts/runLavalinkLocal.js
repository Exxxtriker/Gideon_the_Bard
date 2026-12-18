const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { parse } = require('dotenv');
const { installSoundy } = require('./installSoundy');
const { tryStartDocker } = require('./lavalinkDocker');

const root = path.resolve(__dirname, '..');
const runtime = path.join(root, '.runtime-tmp', 'lavalink');
const logs = path.join(root, 'logs');
const children = [];
const automatic = process.argv.includes('--auto');
const shutdown = new AbortController();
let dockerService;
let startup;
let stopping = false;

async function releaseDocker() {
    const service = dockerService;
    dockerService = null;
    try {
        await service?.stop?.();
    } catch (error) {
        console.error('Falha ao encerrar os serviços do Gideon no Docker:', error.message);
        process.exitCode = 1;
    }
}

function stop(code = 0) {
    if (stopping) return;
    stopping = true;
    process.exitCode = code;
    shutdown.abort();
    for (const { child } of children) {
        if (child.pid && child.exitCode === null && child.signalCode === null) child.kill();
    }
    Promise.all([startup, ...children.map(({ closed }) => closed)])
        .then(releaseDocker)
        .finally(() => process.channel?.unref());
}

function startProcess(file, args, env, label) {
    const log = fs.openSync(path.join(logs, `${label}.txt`), 'a');
    try {
        const child = spawn(file, args, {
            cwd: runtime, env, windowsHide: true, stdio: ['ignore', log, log],
        });
        const closed = new Promise((resolve) => { child.once('close', resolve); });
        children.push({ child, closed });
        child.on('error', (error) => {
            if (!stopping) console.error(`${label}: ${error.message}`);
            stop(1);
        });
        child.on('exit', (code) => {
            if (!stopping) console.error(`${label} encerrou com código ${code}. Consulte a pasta logs.`);
            stop(1);
        });
    } finally {
        fs.closeSync(log);
    }
}

async function main() {
    if (automatic && !process.connected) return;
    const envFile = path.join(root, '.env');
    const settings = fs.existsSync(envFile) ? parse(fs.readFileSync(envFile)) : {};
    const url = new URL(process.env.LAVALINK_URL || settings.LAVALINK_URL || 'http://127.0.0.1:2333');
    if (url.origin !== `http://127.0.0.1:${url.port}` || !url.port) {
        throw new Error('Para a execução portátil, use LAVALINK_URL=http://127.0.0.1:2333.');
    }
    const password = process.env.LAVALINK_PASSWORD || settings.LAVALINK_PASSWORD || 'gideon-local';
    const cipherPassword = randomUUID();
    const headers = { Authorization: password };
    const probe = () => fetch(new URL('/v4/info', url), {
        headers,
        signal: AbortSignal.any([shutdown.signal, AbortSignal.timeout(1_500)]),
    });
    const existing = await probe().catch(() => null);
    if (existing) {
        await existing.body?.cancel();
        if (!existing.ok) throw new Error('A porta do Lavalink já está em uso ou a senha está incorreta.');
        console.log('O Lavalink já está rodando.');
        process.channel?.unref();
        return;
    }
    if (stopping) return;

    await installSoundy(shutdown.signal);
    if (stopping) return;

    async function waitForReady() {
        const deadline = Date.now() + 40_000;
        while (!stopping && Date.now() < deadline) {
            const response = await probe().catch(() => null); // eslint-disable-line no-await-in-loop
            if (response?.ok) return response.json();
            await response?.body?.cancel(); // eslint-disable-line no-await-in-loop
            if (response?.status === 401) throw new Error('A senha do Lavalink não corresponde ao serviço iniciado.');
            await delay(500); // eslint-disable-line no-await-in-loop
        }
        if (!stopping) throw new Error('O Lavalink não iniciou a tempo.');
        return null;
    }

    if (automatic && url.port === '2333' && (process.env.GIDEON_LAVALINK_DOCKER || settings.GIDEON_LAVALINK_DOCKER) !== 'false') {
        try {
            dockerService = await tryStartDocker({ root, signal: shutdown.signal, waitForReady });
        } catch (error) {
            if (error.existingDockerService) throw error;
            if (!stopping) console.error('Falha ao iniciar o Lavalink no Docker:', error.message);
        }
        if (stopping) return;
        if (dockerService) {
            if (!dockerService.stop) process.channel?.unref();
            return;
        }
    }

    const java = path.join(runtime, 'java', 'bin', 'java.exe');
    const jar = path.join(runtime, 'Lavalink.jar');
    const cipher = path.join(runtime, 'yt-cipher.exe');
    if ((automatic && (process.env.GIDEON_LAVALINK_LOCAL || settings.GIDEON_LAVALINK_LOCAL) === 'false')
        || ![java, jar, cipher].every((file) => fs.existsSync(file))) {
        throw new Error('Nenhum serviço de áudio está disponível. Abra o Docker Desktop em modo Linux.');
    }

    fs.mkdirSync(logs, { recursive: true });
    fs.copyFileSync(path.join(root, 'lavalink', 'application.yml'), path.join(runtime, 'application.yml'));
    const {
        SPOTIFY_CLIENT_ID: spotifyClientId,
        SPOTIFY_CLIENT_SECRET: spotifyClientSecret,
        YOUTUBE_OAUTH_ENABLED: youtubeOauthEnabled,
        YOUTUBE_OAUTH_REFRESH_TOKEN: youtubeOauthRefreshToken,
        ...serviceEnv
    } = process.env;
    startProcess(cipher, [], {
        ...serviceEnv,
        API_TOKEN: cipherPassword,
        OVERRIDE_PLAYER_VARIANT: 'IAS',
        HOST: '127.0.0.1',
        PORT: '8001',
        MAX_THREADS: '2',
        XDG_CACHE_HOME: runtime,
    }, 'yt-cipher');
    startProcess(java, ['-Xms128m', '-Xmx768m', '-jar', jar], {
        ...serviceEnv,
        SERVER_ADDRESS: '127.0.0.1',
        SERVER_PORT: url.port,
        LAVALINK_SERVER_PASSWORD: password,
        SPOTIFY_CLIENT_ID: spotifyClientId || settings.SPOTIFY_CLIENT_ID || '',
        SPOTIFY_CLIENT_SECRET: spotifyClientSecret || settings.SPOTIFY_CLIENT_SECRET || '',
        YOUTUBE_CIPHER_URL: 'http://127.0.0.1:8001',
        YOUTUBE_CIPHER_PASSWORD: cipherPassword,
        YOUTUBE_OAUTH_ENABLED: youtubeOauthEnabled ?? settings.YOUTUBE_OAUTH_ENABLED ?? 'false',
        YOUTUBE_OAUTH_REFRESH_TOKEN: youtubeOauthRefreshToken ?? settings.YOUTUBE_OAUTH_REFRESH_TOKEN ?? '',
    }, 'lavalink');

    const info = await waitForReady();
    if (info) console.log(`Lavalink ${info.version.semver} pronto em ${url.origin}.`);
}

process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
if (process.connected) {
    process.once('disconnect', () => stop());
    if (!automatic) process.channel.unref();
}
startup = main().catch((error) => {
    if (!stopping) console.error(error.message);
    stop(1);
});
