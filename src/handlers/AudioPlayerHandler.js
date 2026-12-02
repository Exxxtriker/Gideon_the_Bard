/* eslint-disable max-len */
const {
    joinVoiceChannel, createAudioPlayer, createAudioResource, AudioPlayerStatus, NoSubscriberBehavior, StreamType,
} = require('@discordjs/voice');
const { createHash } = require('node:crypto');
const path = require('path');
const fs = require('fs');
const { safelyDestroyVoiceConnection } = require('../utils/voiceConnection');
const { createVoiceSessionGuard } = require('../utils/voiceSessionGuard');
const { buildAudioCatalog, parseAudioName } = require('../utils/audioCatalog');
const { loadAudioMetadata } = require('../utils/audioMetadata');
const { SoundpadMixer } = require('../utils/soundpadMixer');

const LAYER_CATEGORIES = {
    background: new Set(['Trilhas Sonoras', 'Músicas']),
    effect: new Set(['SoundEffects']),
};
const SOUNDPAD_CATEGORIES = new Set([...LAYER_CATEGORIES.background, ...LAYER_CATEGORIES.effect]);

class AudioPlayerManager {
    constructor(guild, voiceChannel, audioFolder, supportedExtensions, client, onDestroy) {
        this.guild = guild;
        this.voiceChannel = voiceChannel;
        this.audioFolder = audioFolder;
        this.supportedExtensions = supportedExtensions;
        this.client = client; // Discord client para ouvir voiceStateUpdate
        this.onDestroy = onDestroy;
        this.destroyed = false;
        this.controlQueue = Promise.resolve();

        this.currentResource = null;
        this.mixer = null;
        this.backgroundAudioName = null;
        this.effectAudioName = null;
        this.volumes = { background: 0.7, effect: 1.0 };
        this.loopEnabled = false;

        this.updateMessage = null;
        this.sentMessage = null; // mensagem enviada para editar

        this.catalogPositions = {
            background: { category: undefined, page: 1 },
            effect: { category: undefined, page: 1 },
        };
        this.itemsPerPage = 25; // áudios por página

        // Lista de áudios
        this.reloadAudioList();

        // Só cria a sessão de voz depois que o catálogo foi carregado com sucesso.
        this.player = createAudioPlayer({
            behaviors: { noSubscriber: NoSubscriberBehavior.Pause },
        });
        try {
            this.connection = joinVoiceChannel({
                channelId: voiceChannel.id,
                guildId: guild.id,
                adapterCreator: guild.voiceAdapterCreator,
            });
            this.connection.subscribe(this.player);
        } catch (error) {
            safelyDestroyVoiceConnection(this.connection);
            throw error;
        }

        // Listener do player
        this.player.on(AudioPlayerStatus.Idle, () => {
            if (this.destroyed) return;
            if (this.mixer && !this.mixer.finished) return;
            this.currentResource = null;
            this.mixer = null;
            this.requestMessageUpdate();
            this.startIdleTimeout();
        });

        this.player.on('error', (error) => {
            console.error('Erro no player:', error);
            this.mixer?.destroy();
            this.mixer = null;
            this.currentResource = null;
            this.backgroundAudioName = null;
            this.effectAudioName = null;
            this.requestMessageUpdate();
            this.startIdleTimeout();
        });

        this.voiceGuard = createVoiceSessionGuard({
            client,
            voiceChannel,
            connection: this.connection,
            player: this.player,
            onLeave: () => this.destroy({ deleteMessage: true }),
            onChannelChanged: (channel) => {
                this.voiceChannel = channel;
                this.requestMessageUpdate();
            },
        });
    }

    // ----------------- Paginação e Reload -----------------
    getTotalPages(layer) {
        const { category } = this.catalogPositions[layer];
        return Math.ceil((this.audioCatalog.get(category)?.length || 0) / this.itemsPerPage) || 1;
    }

    getAudioPage(layer) {
        const { category, page } = this.catalogPositions[layer];
        const start = (page - 1) * this.itemsPerPage;
        return (this.audioCatalog.get(category) || []).slice(start, start + this.itemsPerPage);
    }

    moveAudioPage(layer, offset) {
        const position = this.catalogPositions[layer];
        position.page = Math.max(1, Math.min(position.page + offset, this.getTotalPages(layer)));
    }

    getCategories(layer) {
        const categories = [...this.audioCatalog.keys()];
        if (!layer) return categories;
        return categories.filter((category) => LAYER_CATEGORIES[layer]?.has(category));
    }

    getAudioCount() {
        return this.audioNames.length;
    }

    getPlaybackStatusLabel() {
        const labels = {
            [AudioPlayerStatus.Playing]: 'Tocando',
            [AudioPlayerStatus.Paused]: 'Pausado',
            [AudioPlayerStatus.AutoPaused]: 'Pausado automaticamente',
            [AudioPlayerStatus.Buffering]: 'Preparando o áudio',
            [AudioPlayerStatus.Idle]: 'Aguardando uma escolha',
        };
        return labels[this.player?.state?.status] || 'Aguardando uma escolha';
    }

    isPaused() {
        const { status } = this.player.state;
        return status === AudioPlayerStatus.Paused || status === AudioPlayerStatus.AutoPaused;
    }

    selectCategory(layer, category) {
        if (!LAYER_CATEGORIES[layer]?.has(category) || !this.audioCatalog.has(category)) return false;
        this.catalogPositions[layer] = { category, page: 1 };
        return true;
    }

    getDisplayName(audioName) {
        const entry = [...this.audioCatalog.values()]
            .flat()
            .find((audio) => audio.audioName === audioName);
        return entry?.displayName || parseAudioName(audioName).displayName;
    }

    getAudioMetadata(audioName) {
        if (!audioName) return null;
        return this.audioMetadata[audioName] || null;
    }

    reloadAudioList() {
        const previousAudioNames = new Set(this.audioNames || []);
        const files = fs.readdirSync(this.audioFolder, { withFileTypes: true })
            .filter((entry) => entry.isFile()
                && this.supportedExtensions.includes(path.extname(entry.name).toLowerCase()))
            .map((entry) => entry.name);
        const names = [...new Set(files.map((file) => path.basename(file, path.extname(file))))];
        const catalog = buildAudioCatalog(names);
        this.audioCatalog = new Map([...catalog].filter(([category]) => SOUNDPAD_CATEGORIES.has(category)));
        this.audioNames = [...this.audioCatalog.values()].flat().map((entry) => entry.audioName);
        this.audioMetadata = loadAudioMetadata(this.audioFolder);
        this.audioNamesById = new Map();
        for (const entries of this.audioCatalog.values()) {
            for (const entry of entries) {
                entry.id = createHash('sha256').update(entry.audioName).digest('base64url');
                this.audioNamesById.set(entry.id, entry);
            }
        }
        for (const [layer, position] of Object.entries(this.catalogPositions)) {
            const categories = this.getCategories(layer);
            if (categories.includes(position.category)) {
                position.page = Math.min(position.page, this.getTotalPages(layer));
            } else {
                [position.category] = categories;
                position.page = 1;
            }
        }
        this.lastReloadAt = Date.now();

        const currentAudioNames = new Set(this.audioNames);
        return {
            added: this.audioNames.filter((audioName) => !previousAudioNames.has(audioName)),
            removed: [...previousAudioNames].filter((audioName) => !currentAudioNames.has(audioName)),
            audioCount: this.getAudioCount(),
            categoryCount: this.getCategories().length,
        };
    }
    // -------------------------------------------------------

    setUpdateMessageFunction(fn) {
        this.updateMessage = fn;
    }

    enqueueControl(callback) {
        const operation = this.controlQueue.then(() => {
            if (this.destroyed) return false;
            return callback();
        });
        this.controlQueue = operation.catch(() => {});
        return operation;
    }

    requestMessageUpdate() {
        if (this.destroyed || typeof this.updateMessage !== 'function') return;
        Promise.resolve(this.updateMessage()).catch((error) => {
            if (error.code !== 10008) console.error('Erro ao atualizar painel do soundpad:', error);
        });
    }

    setSentMessage(message) {
        if (this.destroyed) {
            message.delete().catch((error) => {
                if (error.code !== 10008) console.error('Erro ao remover o menu de áudio:', error);
            });
            return;
        }
        this.sentMessage = message;
    }

    playAudio(audioId, layer) {
        const entry = this.audioNamesById.get(audioId);
        if (this.destroyed || !entry || !LAYER_CATEGORIES[layer]?.has(entry.category)) return false;
        const { audioName } = entry;
        const audioPath = this.getAudioPath(audioName);
        if (!audioPath) return false;

        this.playResource(audioPath, audioName, layer);
        return true;
    }

    createMixer() {
        const mixer = new SoundpadMixer({
            onLayerEnd: (layer) => {
                if (this.destroyed || this.mixer !== mixer) return;
                const name = layer === 'background' ? this.backgroundAudioName : this.effectAudioName;
                if (layer === 'background' && this.loopEnabled && name && this.audioNames.includes(name)) {
                    const audioPath = this.getAudioPath(name);
                    if (audioPath) {
                        try {
                            mixer.setLayer('background', audioPath);
                            return;
                        } catch (error) {
                            this.loopEnabled = false;
                            console.error('Erro ao reiniciar trilha do soundpad:', error);
                        }
                    }
                }
                if (layer === 'background') this.backgroundAudioName = null;
                else this.effectAudioName = null;
                this.requestMessageUpdate();
            },
            onError: (layer, error) => {
                if (layer === 'background') this.loopEnabled = false;
                console.error(`Erro na camada ${layer} do soundpad:`, error);
            },
        });
        mixer.volumes = { ...this.volumes };
        mixer.on('error', (error) => console.error('Erro no mixer do soundpad:', error));
        this.mixer = mixer;
        this.currentResource = createAudioResource(mixer, { inputType: StreamType.Raw });
        return mixer;
    }

    getAudioPath(audioName) {
        return this.supportedExtensions
            .map((ext) => path.join(this.audioFolder, audioName + ext))
            .find((filePath) => fs.existsSync(filePath));
    }

    playResource(audioPath, audioName, layer) {
        if (this.destroyed) return;
        const firstLayer = !this.mixer || this.mixer.finished;
        const mixer = firstLayer ? this.createMixer() : this.mixer;
        try {
            mixer.setLayer(layer, audioPath);
        } catch (error) {
            if (firstLayer) {
                mixer.destroy();
                this.mixer = null;
                this.currentResource = null;
            }
            throw error;
        }
        if (layer === 'background') this.backgroundAudioName = audioName;
        else this.effectAudioName = audioName;
        if (firstLayer) this.player.play(this.currentResource);
        else if (this.player.state.status === AudioPlayerStatus.Paused) this.unpause();
    }

    pause() {
        if (this.destroyed) return false;
        this.mixer?.setPaused(true);
        return this.player.pause();
    }

    unpause() {
        if (this.destroyed) return false;
        this.mixer?.setPaused(false);
        return this.player.unpause();
    }

    stopLayer(layer) {
        if (this.destroyed || !this.mixer) return false;
        this.mixer.removeLayer(layer);
        if (layer === 'background') this.backgroundAudioName = null;
        else this.effectAudioName = null;
        this.startIdleTimeout();
        return true;
    }

    stop() {
        if (this.destroyed) return false;
        this.mixer?.destroy();
        this.mixer = null;
        this.currentResource = null;
        this.backgroundAudioName = null;
        this.effectAudioName = null;
        const stopped = this.player.stop(true);
        this.startIdleTimeout();
        return stopped;
    }

    setVolume(layer, volume) {
        if (this.destroyed) return this.volumes[layer];
        this.volumes[layer] = Math.min(2, Math.max(0, volume));
        if (this.mixer) this.mixer.volumes[layer] = this.volumes[layer];
        return this.volumes[layer];
    }

    toggleLoop() {
        if (this.destroyed) return false;
        this.loopEnabled = !this.loopEnabled;
        return this.loopEnabled;
    }

    destroy({ deleteMessage = false } = {}) {
        if (this.destroyed) return;
        this.destroyed = true;
        this.loopEnabled = false;
        this.voiceGuard?.dispose();
        this.mixer?.destroy();
        this.mixer = null;
        this.player.stop(true);
        this.currentResource = null;
        this.backgroundAudioName = null;
        this.effectAudioName = null;
        safelyDestroyVoiceConnection(this.connection);
        if (deleteMessage && this.sentMessage && !this.sentMessage.deleted) {
            this.sentMessage.delete().catch((error) => {
                if (error.code !== 10008) console.error('Erro ao apagar painel do soundpad:', error);
            });
        }
        this.updateMessage = null;
        this.onDestroy?.();
        this.onDestroy = null;
    }

    startIdleTimeout() {
        this.voiceGuard?.syncState();
    }

    clearIdleTimeout() {
        this.voiceGuard?.clearIdleTimeout();
    }
}

module.exports = AudioPlayerManager;
