/* eslint no-use-before-define: ["error", { "functions": false }] */
const { EventEmitter } = require('node:events');
const { randomUUID } = require('node:crypto');
const { fork } = require('node:child_process');
const path = require('node:path');
const { Kazagumo } = require('kazagumo');
const { Connectors, Constants } = require('shoukaku');
const { AudioPlayerStatus } = require('@discordjs/voice');

const DEFAULT_PASSWORD = 'gideon-local';
const START_TIMEOUT_MS = 18_000;
const TRACK_DRAIN_TIMEOUT_MS = 7_000;
const EARLY_END_TOLERANCE_MS = 3_000;
const SEARCH_CACHE_TTL_MS = 45_000;
const MAX_CACHED_SEARCHES = 128;
const managers = new WeakMap();
const searchesByNode = new WeakMap();

function startManagedLavalink() {
    if (process.env.GIDEON_LAVALINK_AUTOSTART === 'false') return null;
    const { hostname, protocol, port } = new URL(process.env.LAVALINK_URL || 'http://127.0.0.1:2333');
    if (hostname !== '127.0.0.1' || protocol !== 'http:' || !port) return null;
    const root = path.resolve(__dirname, '..', '..');
    const env = { ...process.env };
    for (const name of ['TOKEN', 'MONGO_URI']) delete env[name];
    const child = fork(path.join(root, 'scripts', 'runLavalinkLocal.js'), ['--auto'], {
        cwd: root,
        env,
        windowsHide: true,
        detached: process.platform === 'win32',
        stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (message) => console.error(`[Lavalink] ${message.trim()}`));
    child.on('error', (error) => console.error('[Lavalink] Falha no gerenciador:', error));
    return child;
}

function stopManagedLavalink(service) {
    if (!service?.pid || service.exitCode !== null || service.signalCode !== null) return Promise.resolve();
    return new Promise((resolve) => {
        service.once('exit', resolve);
        if (service.connected) service.disconnect();
    });
}

function unavailable(cause) {
    return Object.assign(new Error(
        'O Lavalink está indisponível. Inicie o serviço de áudio e tente novamente.',
        { cause },
    ), { code: 'LAVALINK_UNAVAILABLE' });
}

function initLavalink(client, { onReady } = {}) {
    const address = new URL(process.env.LAVALINK_URL || 'http://127.0.0.1:2333');
    const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(address.hostname);
    if (!['http:', 'https:'].includes(address.protocol) || address.pathname !== '/'
        || address.username || address.password || address.search || address.hash) {
        throw new Error('LAVALINK_URL precisa conter apenas protocolo, host e porta.');
    }
    const password = process.env.LAVALINK_PASSWORD || DEFAULT_PASSWORD;
    if (!loopback && (address.protocol !== 'https:' || password === DEFAULT_PASSWORD)) {
        throw new Error('Um Lavalink remoto exige HTTPS e uma senha própria em LAVALINK_PASSWORD.');
    }
    const nodeOptions = {
        name: 'Gideon',
        url: address.host,
        auth: password,
        secure: address.protocol === 'https:',
    };
    const manager = new Kazagumo({ defaultSearchEngine: 'youtube' }, new Connectors.DiscordJS(client), [nodeOptions], {
        reconnectTries: 1, reconnectInterval: 1, voiceConnectionTimeout: 10, restTimeout: 12,
    });
    const entry = { manager, retry: null, reportedError: false };
    managers.set(client, entry);
    // A biblioteca remove o nó depois de esgotar as tentativas de conexão.
    manager.shoukaku.on('error', (name, error) => {
        if (managers.get(client) !== entry) return;
        if (!entry.reportedError) console.error(`[Lavalink] Falha no nó ${name}:`, error);
        entry.reportedError = true;
        if (entry.retry || manager.shoukaku.nodes.has(name)) return;
        entry.retry = setTimeout(() => {
            entry.retry = null;
            if (managers.get(client) === entry && !manager.shoukaku.nodes.has(name)) {
                manager.shoukaku.addNode(nodeOptions);
            }
        }, 8_000);
        entry.retry.unref?.();
    });
    manager.shoukaku.on('ready', () => {
        if (managers.get(client) !== entry) return;
        entry.reportedError = false;
        Promise.resolve().then(() => onReady?.()).catch((error) => console.error('Erro ao recuperar filas do Lavalink:', error));
    });
    manager.shoukaku.on('close', (name) => {
        for (const player of manager.players.values()) {
            if (player.shoukaku.node.name === name) player.shoukaku.emit('gideonNodeClosed');
        }
    });
    return manager;
}

function getLavalink(client) {
    const manager = managers.get(client)?.manager;
    const node = manager?.shoukaku.getIdealNode();
    if (!node || node.state !== Constants.State.CONNECTED || !node.sessionId) throw unavailable();
    return { manager, node };
}

async function waitForLavalink(client, timeoutMs = 12_000) {
    try {
        return getLavalink(client);
    } catch (error) {
        const shoukaku = managers.get(client)?.manager.shoukaku;
        if (!shoukaku || error.code !== 'LAVALINK_UNAVAILABLE') throw error;
        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                shoukaku.off('ready', ready);
                reject(error);
            }, timeoutMs);
            function ready() {
                clearTimeout(timer);
                resolve();
            }
            shoukaku.once('ready', ready);
        });
        return getLavalink(client);
    }
}

async function resolveLavalinkIdentifier(node, identifier) {
    if (!/^(?:yt|ytm)search:/i.test(identifier)) return node.rest.resolve(identifier);
    if (!searchesByNode.has(node)) searchesByNode.set(node, { results: new Map(), pending: new Map() });
    const { results, pending } = searchesByNode.get(node);
    const key = identifier.normalize('NFC').toLowerCase();
    const cached = results.get(key);
    if (cached) {
        results.delete(key);
        if (cached.expiresAt > Date.now()) {
            results.set(key, cached);
            return cached.result;
        }
    }
    if (pending.has(key)) return pending.get(key);

    const resolution = (async () => {
        const result = await node.rest.resolve(identifier);
        if (result?.loadType === 'track' || (result?.loadType === 'search' && result.data.length)) {
            results.set(key, { result, expiresAt: Date.now() + SEARCH_CACHE_TTL_MS });
            if (results.size > MAX_CACHED_SEARCHES) results.delete(results.keys().next().value);
        }
        return result;
    })();
    pending.set(key, resolution);
    try {
        return await resolution;
    } finally {
        pending.delete(key);
    }
}

async function loadLavalinkTracks(client, identifier) {
    const { node } = getLavalink(client);
    let result;
    try {
        result = await resolveLavalinkIdentifier(node, identifier);
    } catch (error) {
        throw unavailable(error);
    }
    if (!result) throw unavailable();
    if (result.loadType === 'track') return [result.data];
    if (result.loadType === 'search') return result.data;
    if (result.loadType === 'playlist') return result.data.tracks;
    if (result.loadType === 'error') {
        const message = result.data?.message || 'O Lavalink não conseguiu carregar a faixa.';
        throw Object.assign(new Error(message), { code: 'LAVALINK_LOAD_FAILED' });
    }
    return [];
}

function closeLavalink(client) {
    const entry = managers.get(client);
    if (!entry) return;
    managers.delete(client);
    clearTimeout(entry.retry);
    const { manager } = entry;
    manager.shoukaku.options.reconnectTries = 0;
    for (const name of manager.shoukaku.nodes.keys()) manager.shoukaku.removeNode(name, 'Gideon encerrado');
}

function resolveTrackFailure(playback, track, reason, failure) {
    const {
        position, length, isSeekable, isStream,
    } = track?.info ?? {};
    const reportedPosition = Number.isFinite(position) && position > 0 ? position : playback.position;
    if (!isSeekable || isStream || !(length > 0)) return failure;
    if (!failure && (!Number.isFinite(position) || position <= 0 || length - position < EARLY_END_TOLERANCE_MS)) return undefined;
    const error = failure ?? Object.assign(new Error('A fonte encerrou a faixa antes da duração esperada.'), {
        code: 'LAVALINK_TRACK_FAILED',
    });
    error.details = {
        ...error.details, reason, positionMs: reportedPosition, durationMs: length,
    };
    if (reportedPosition - playback.requestedPosition >= 1_000 && length - reportedPosition >= 1_500) {
        error.resumePositionMs = Math.max(playback.requestedPosition, reportedPosition - 500);
    }
    return error;
}

class LavalinkPlayback extends EventEmitter {
    constructor(manager, player) {
        super();
        this.manager = manager;
        this.kazagumoPlayer = player;
        this.transport = player.shoukaku;
        this.state = { status: AudioPlayerStatus.Idle };
        this.current = null;
        this.destroyed = false;
        this.transport.on('start', (event) => this.handleStart(event));
        this.transport.on('end', (event) => this.handleEnd(event));
        this.transport.on('update', ({ state }) => {
            if (this.current && this.state.status !== AudioPlayerStatus.Buffering && Number.isFinite(state?.position)) {
                this.current.position = state.position;
                this.current.positionAt = performance.now();
            }
        });
        this.transport.on('exception', (event) => {
            if (!this.isCurrent(event) || this.current.stopping || this.current.failure) return;
            const message = event.exception?.message || event.exception?.cause || 'A transmissão do Lavalink falhou.';
            const playback = this.current;
            playback.failure = Object.assign(new Error(message), { code: 'LAVALINK_TRACK_FAILED' });
            playback.failureTrack = event.track;
            // O Lavalink ainda pode ter quadros de áudio prontos após uma falha na fonte.
            if (this.state.status === AudioPlayerStatus.Playing) this.waitForTrackDrain(playback);
            else this.stopAndFinish(playback);
        });
        this.transport.on('stuck', (event) => {
            if (!this.isCurrent(event) || this.current.stopping) return;
            const playback = this.current;
            playback.failure ??= Object.assign(new Error('O Lavalink parou de receber áudio da fonte.'), {
                code: 'LAVALINK_TRACK_FAILED',
                details: { thresholdMs: event.thresholdMs },
            });
            playback.failureTrack = event.track;
            this.stopAndFinish(playback);
        });
        this.transport.on('closed', () => this.emit('voiceClosed'));
        this.transport.on('gideonNodeClosed', () => this.markNodeOffline());
    }

    markNodeOffline() {
        const position = this.current?.position;
        this.clearCurrent();
        const previous = this.state;
        this.state = { status: AudioPlayerStatus.Idle };
        this.emit('stateChange', previous, this.state);
        this.emit('nodeClosed', position);
    }

    get voiceChannelId() {
        return this.manager.shoukaku.connections.get(this.kazagumoPlayer.guildId)?.channelId;
    }

    setStatus(status, failure) {
        const previous = this.state;
        if (previous.status === status) return;
        this.state = { status };
        this.emit('stateChange', previous, this.state);
        this.emit(status, failure);
    }

    isCurrent(event) {
        return Boolean(this.current && event.track?.userData?.gideonPlayback === this.current.id);
    }

    clearCurrent() {
        clearTimeout(this.current?.timer);
        this.current = null;
    }

    finish(playback, failure) {
        if (this.current !== playback) return;
        this.clearCurrent();
        this.setStatus(AudioPlayerStatus.Idle, failure);
    }

    waitForTrackDrain(playback) {
        clearTimeout(playback.timer);
        playback.timer = setTimeout(() => {
            if (this.current === playback && !playback.stopping) this.stopAndFinish(playback);
        }, TRACK_DRAIN_TIMEOUT_MS);
        playback.timer.unref?.();
    }

    stopAndFinish(playback) {
        clearTimeout(playback.timer);
        playback.stopping = true;
        this.transport.stopTrack().then(
            () => {
                const track = playback.endEvent?.track ?? playback.failureTrack;
                this.finish(playback, resolveTrackFailure(playback, track, 'interrupted', playback.failure));
            },
            () => {
                if (this.current === playback) this.markNodeOffline();
            },
        );
    }

    handleStart(event) {
        if (!this.isCurrent(event) || this.current.stopping) return;
        clearTimeout(this.current.timer);
        this.current.positionAt = performance.now();
        this.setStatus(AudioPlayerStatus.Playing);
    }

    handleEnd(event) {
        if (!this.isCurrent(event) || event.reason === 'replaced') return;
        const playback = this.current;
        if (playback.stopping) {
            playback.endEvent = event;
            return;
        }
        const failure = playback.failure ?? (event.reason === 'finished'
            ? undefined : Object.assign(new Error(`O Lavalink encerrou a faixa (${event.reason}).`), {
                code: 'LAVALINK_TRACK_FAILED',
            }));
        this.finish(playback, resolveTrackFailure(playback, event.track, event.reason, failure));
    }

    async playEncoded(encoded, position, volume) {
        this.clearCurrent();
        const playback = { id: randomUUID(), position, requestedPosition: position };
        this.current = playback;
        this.setStatus(AudioPlayerStatus.Buffering);
        this.waitForTrackStart(playback);
        try {
            await this.transport.playTrack({
                track: { encoded, userData: { gideonPlayback: playback.id } },
                position,
                paused: false,
                volume,
            });
        } catch (error) {
            if (this.current === playback) {
                this.clearCurrent();
                // O chamador trata esta falha diretamente, sem um segundo avanço da fila.
                const previous = this.state;
                this.state = { status: AudioPlayerStatus.Idle };
                this.emit('stateChange', previous, this.state);
            }
            if ([400, 422].includes(Number(error?.status))) {
                throw Object.assign(new Error('O Lavalink recusou os dados desta faixa.', { cause: error }), {
                    code: 'LAVALINK_TRACK_FAILED',
                });
            }
            throw unavailable(error);
        }
    }

    waitForTrackStart(playback) {
        playback.timer = setTimeout(() => {
            if (this.current !== playback || playback.stopping) return;
            playback.failure = Object.assign(new Error('O Lavalink não iniciou a faixa a tempo.'), {
                code: 'LAVALINK_TRACK_FAILED',
            });
            this.stopAndFinish(playback);
        }, START_TIMEOUT_MS);
        playback.timer.unref?.();
    }

    async setPaused(paused) {
        const playback = this.current;
        if (!playback || playback.stopping || this.state.status === AudioPlayerStatus.Buffering) return false;
        await this.transport.setPaused(paused);
        if (this.current !== playback) return false;
        playback.position = this.position;
        playback.positionAt = performance.now();
        this.setStatus(paused ? AudioPlayerStatus.Paused : AudioPlayerStatus.Playing);
        return true;
    }

    get position() {
        if (!this.current) return 0;
        const { position, positionAt } = this.current;
        return this.state.status === AudioPlayerStatus.Playing ? position + performance.now() - positionAt : position;
    }

    async seekBy(offset, duration) {
        const playback = this.current;
        if (!playback || playback.stopping || this.state.status === AudioPlayerStatus.Buffering) return false;
        const position = Math.max(0, Math.min(duration - 1, Math.round(this.position + offset)));
        await this.transport.seekTo(position);
        if (this.current !== playback) return false;
        playback.position = position;
        playback.requestedPosition = position;
        playback.positionAt = performance.now();
        return true;
    }

    async setVolume(volume) {
        await this.transport.setGlobalVolume(volume);
    }

    async stop() {
        if (!this.current) return;
        const playback = this.current;
        playback.stopping = true;
        clearTimeout(playback.timer);
        try {
            await this.transport.stopTrack();
        } catch (error) {
            if (this.current === playback) {
                playback.stopping = false;
                if (playback.endEvent) this.handleEnd(playback.endEvent);
                else if (this.state.status === AudioPlayerStatus.Buffering) this.waitForTrackStart(playback);
                else if (playback.failure) this.waitForTrackDrain(playback);
            }
            throw unavailable(error);
        }
        if (this.current !== playback) return;
        this.clearCurrent();
        const previous = this.state;
        this.state = { status: AudioPlayerStatus.Idle };
        this.emit('stateChange', previous, this.state);
    }

    async destroy() {
        if (this.destroyed) return;
        this.destroyed = true;
        this.clearCurrent();
        const { guildId } = this.kazagumoPlayer;
        try {
            await this.manager.shoukaku.leaveVoiceChannel(guildId);
        } finally {
            this.manager.players.delete(guildId);
            this.transport.removeAllListeners();
        }
    }
}

async function createLavalinkPlayer(client, guild, voiceChannel) {
    const { manager, node } = getLavalink(client);
    const player = await manager.createPlayer({
        guildId: guild.id,
        voiceId: voiceChannel.id,
        shardId: guild.shardId,
        nodeName: node.name,
        deaf: true,
    });
    return new LavalinkPlayback(manager, player);
}

module.exports = {
    initLavalink,
    closeLavalink,
    startManagedLavalink,
    stopManagedLavalink,
    getLavalink,
    waitForLavalink,
    loadLavalinkTracks,
    createLavalinkPlayer,
    LavalinkPlayback,
};
