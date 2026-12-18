/* eslint-disable max-len */
const {
    SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionsBitField, escapeMarkdown,
    ContainerBuilder, MessageFlags, SectionBuilder, SeparatorBuilder, TextDisplayBuilder, ThumbnailBuilder,
} = require('discord.js');
const { AudioPlayerStatus } = require('@discordjs/voice');
const { SpotifyPlugin } = require('@distube/spotify');
const activePlayers = require('../../handlers/activePlayers');
const { writeErrorLog } = require('../../utils/errorLogger');
const { createVoiceSessionGuard } = require('../../utils/voiceSessionGuard');
const {
    getLavalink, waitForLavalink, loadLavalinkTracks, createLavalinkPlayer,
} = require('../../utils/lavalink');
const {
    YOUTUBE_HOSTS, getYouTubeStartTime, validateSongStartTime, parseYouTubeRequest,
} = require('../../utils/youtubeTimestamp');
const {
    isSpotifyMetadataParseError, parseSpotifyReference, parseSpotifyEmbed, readSpotifyPublicMetadata,
} = require('../../utils/spotifyMetadata');

const SPOTIFY_SEARCH_LIMIT = 8;
const SPOTIFY_CANDIDATE_ATTEMPTS = 4;
const SPOTIFY_SOURCE_RECOVERY_ATTEMPTS = 2;
const DEFAULT_MUSIC_VOLUME = 100;
const MUSIC_VOLUME_STEP = 10;
const MAX_MUSIC_VOLUME = 150;
const MAX_MUSIC_QUEUE_SIZE = 1_000;
const MAX_MUSIC_HISTORY_SIZE = 100;
const HISTORY_EMOJI = Object.freeze({ id: '1582102425085415444', name: 'history' });
const MAX_YOUTUBE_MIX_SIZE = 50;
const MAX_VOICE_STATUS_LENGTH = 500;
function getQueueVoiceChannelId(queue) {
    return queue?.player?.voiceChannelId ?? queue?.voiceChannel?.id;
}

function rememberSong(queue, song) {
    if (!song) return;
    queue.history.push(song);
    if (queue.history.length > MAX_MUSIC_HISTORY_SIZE) {
        queue.history.splice(0, queue.history.length - MAX_MUSIC_HISTORY_SIZE);
    }
}

// ─── Fila por guild ───────────────────────────────────────────────
const guildQueues = new Map();
const playerMessages = new Map(); // guildId -> Message
const pendingPlayerMessages = new Map();
const playerMessageDeleteListeners = new Map(); // guildId -> { client, listener }
const pendingPlayRequests = new Map(); // guildId -> quantidade de /play em processamento
const pendingQueueCreations = new Map(); // guildId -> { voiceChannelId, promise }
const pendingQueueClosures = new Map();
let spotifyPlugin = null;
let spotifyPublicPlugin = null;

function beginPlayRequest(guildId) {
    pendingPlayRequests.set(guildId, (pendingPlayRequests.get(guildId) ?? 0) + 1);
}

function endPlayRequest(guildId) {
    const remaining = (pendingPlayRequests.get(guildId) ?? 1) - 1;
    if (remaining > 0) pendingPlayRequests.set(guildId, remaining);
    else pendingPlayRequests.delete(guildId);
}

function clearPlayerMessage(guildId, expectedMessageId) {
    const currentMessage = playerMessages.get(guildId);
    if (expectedMessageId && currentMessage?.id !== expectedMessageId) return false;

    playerMessages.delete(guildId);
    const registration = playerMessageDeleteListeners.get(guildId);
    if (registration) {
        registration.client.removeListener('messageDelete', registration.listener);
        playerMessageDeleteListeners.delete(guildId);
    }
    return Boolean(currentMessage || registration);
}

async function closePlayerMessage(guildId) {
    const message = playerMessages.get(guildId);
    if (!message) return;
    clearPlayerMessage(guildId, message.id);
    try {
        await message.delete();
    } catch (error) {
        if (error.code === 10008) return;
        console.error('Erro ao remover o menu de música:', error);
        const closedPanel = new ContainerBuilder()
            .setAccentColor(0x47375F)
            .addTextDisplayComponents(new TextDisplayBuilder().setContent('✦ **Salão das Canções** · Sessão encerrada.'));
        await message.edit({ components: [closedPanel] }).catch((editError) => {
            if (editError.code !== 10008) console.error('Erro ao desativar o menu de música:', editError);
        });
    }
}

function registerPlayerMessage(guildId, message, client) {
    clearPlayerMessage(guildId);
    playerMessages.set(guildId, message);

    const listener = (deletedMessage) => {
        if (deletedMessage.id === message.id) clearPlayerMessage(guildId, message.id);
    };
    playerMessageDeleteListeners.set(guildId, { client, listener });
    client.on('messageDelete', listener);
}

function formatDuration(seconds) {
    const wholeSeconds = Math.max(0, Math.floor(seconds));
    const minutes = Math.floor(wholeSeconds / 60);
    const remainingSeconds = wholeSeconds % 60;
    return `${minutes}:${String(remainingSeconds).padStart(2, '0')}`;
}

function getSongPlatform(songOrInfo = {}) {
    if (songOrInfo.platform) return songOrInfo.platform;
    const source = [
        songOrInfo.extractor,
        songOrInfo.extractor_key,
        songOrInfo.url,
        songOrInfo.webpage_url,
    ].filter(Boolean).join(' ').toLowerCase();
    if (source.includes('soundcloud')) return 'SoundCloud';
    if (source.includes('spotify')) return 'Spotify';
    return 'YouTube';
}

function detectMusicPlatform(query) {
    if (!/^https:\/\//i.test(query)) return 'YouTube';
    const hostname = new URL(query).hostname.toLowerCase();
    if (hostname.includes('spotify.com')) return 'Spotify';
    if (hostname.includes('soundcloud.com')) return 'SoundCloud';
    return 'YouTube';
}

const PLATFORM_EMOJIS = Object.freeze({
    YouTube: '<:YouTube:1547054428962689105>',
    Spotify: '<:Spotify:1547054692155269181>',
    SoundCloud: '<:Soundcloud:1547054864083714100>',
});

function getPlatformIcon(song) {
    return PLATFORM_EMOJIS[getSongPlatform(song)] ?? '🎵';
}

function getLoopMode(customMode, repeatMode = 0) {
    if (customMode) return customMode;
    return ['off', 'song', 'queue'][repeatMode] ?? 'off';
}

function validateQuery(query) {
    const trimmed = query.trim();
    const isUrl = /^https?:\/\//i.test(trimmed);
    if (!trimmed || (!isUrl && trimmed.length > 200)) {
        throw new Error('Use uma busca entre 1 e 200 caracteres.');
    }

    if (!isUrl) return trimmed;
    if (trimmed.length > 2048) throw new Error('Use um link de até 2048 caracteres.');

    let parsed;
    try {
        parsed = new URL(trimmed);
    } catch {
        throw new Error('URL inválida.');
    }

    const allowedHosts = [
        ...YOUTUBE_HOSTS,
        'spotify.com', 'open.spotify.com', 'soundcloud.com', 'www.soundcloud.com', 'on.soundcloud.com',
    ];
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port
        || !allowedHosts.includes(parsed.hostname.toLowerCase())) {
        throw new Error('Apenas links HTTPS do YouTube, Spotify e SoundCloud são aceitos.');
    }

    return parseYouTubeRequest(parsed.toString())?.url ?? parsed.toString();
}

function getQueryLogContext(query) {
    if (typeof query !== 'string') return undefined;
    try {
        const url = new URL(query);
        const video = url.searchParams.get('v');
        const playlist = url.searchParams.get('list');
        const startTime = url.searchParams.get('t');
        url.username = '';
        url.password = '';
        url.search = '';
        url.hash = '';
        if (video) url.searchParams.set('v', video);
        if (playlist) url.searchParams.set('list', playlist);
        if (startTime) url.searchParams.set('t', startTime);
        return url.toString();
    } catch {
        return query.slice(0, 200);
    }
}

function createVoiceChannelStatus(song) {
    const title = song?.title ?? song?.name ?? 'Música desconhecida';
    const duration = song?.formattedDuration
        ?? (Number.isFinite(song?.duration) ? formatDuration(song.duration) : null);
    return [
        `Tocando agora: ${title}`,
        duration,
    ].filter(Boolean).join(' • ').slice(0, MAX_VOICE_STATUS_LENGTH);
}

async function setVoiceChannelStatus(voiceChannel, status) {
    if (!voiceChannel?.client?.rest || !voiceChannel.id) return false;
    if (typeof voiceChannel.client.isReady === 'function' && !voiceChannel.client.isReady()) return false;
    const botMember = voiceChannel.guild?.members?.me;
    const permissions = botMember && voiceChannel.permissionsFor?.(botMember);
    // Algumas versões de discord.js não expõem a flag por nome.
    const voiceStatusPermission = 0x0001000000000000n;
    if (permissions && (!permissions.has(voiceStatusPermission)
        || (botMember.voice?.channelId !== voiceChannel.id && !permissions.has(PermissionsBitField.Flags.ManageChannels)))) {
        return false;
    }

    try {
        await voiceChannel.client.rest.put(`/channels/${voiceChannel.id}/voice-status`, {
            body: { status: status?.slice(0, MAX_VOICE_STATUS_LENGTH) ?? null },
        });
        return true;
    } catch (error) {
        if ([10003, 50013].includes(Number(error.code))) return false;
        console.error('Erro ao atualizar o status da call:', error);
        return false;
    }
}

async function dismissReply(interaction) {
    await interaction.deleteReply().catch((error) => {
        console.error('Não foi possível remover a confirmação do comando:', error);
    });
}

function normalizeMatchText(value) {
    return String(value ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
}

function getMatchTokens(value) {
    const ignored = new Set(['official', 'audio', 'video', 'music', 'lyrics', 'remaster', 'hd']);
    return normalizeMatchText(value)
        .split(' ')
        .filter((token) => token.length > 1 && !ignored.has(token));
}

const SEARCH_VERSIONS = [
    'sped up', 'speed up', 'slowed', 'acelerado', 'desacelerado', 'nightcore', 'remix',
    'cover', 'karaoke', 'instrumental', 'ao vivo', 'live', 'reverb', '8d', '16d',
    'extended version', 'versao estendida', '1 hour', '1 hora',
];

function pickTrackForSearch(tracks, query) {
    const text = normalizeMatchText(query);
    if (!text) return tracks[0];
    const tokens = [...new Set(text.split(' '))];
    const queryIncludes = (phrase) => ` ${text} `.includes(` ${phrase} `);
    let best = tracks[0];
    let bestScore = -Infinity;
    for (const [index, track] of tracks.entries()) {
        const title = normalizeMatchText(track.info.title);
        const artist = normalizeMatchText(track.info.author).replace(/ (?:topic|vevo|official)$/, '');
        const candidateTokens = new Set(`${title} ${artist}`.split(' '));
        const matchedTokens = tokens.filter((token) => candidateTokens.has(token)).length;
        let score = 100 * (matchedTokens / tokens.length) - Math.min(index, 12) * 0.75;
        if (title === text) score += 25;
        else if (` ${title} `.includes(` ${text} `)) score += 6;
        if (matchedTokens === tokens.length) {
            const artistInQuery = artist.length > 1 && artist !== text && queryIncludes(artist);
            if (artistInQuery) score += 25;
            if (/\b(?:official audio|audio oficial)\b/.test(title)) score += 8;
            if (/\b(?:official music video|videoclipe oficial)\b/.test(title)) score += 6;
            if (title.startsWith(`${text} `)) score += 2;
        }
        if (SEARCH_VERSIONS.some((version) => ` ${title} `.includes(` ${version} `) && !queryIncludes(version))) score -= 18;
        if (track.info.isStream && !queryIncludes('live') && !queryIncludes('ao vivo')) score -= 18;
        if (score > bestScore) {
            best = track;
            bestScore = score;
        }
    }
    return best;
}

function scoreYouTubeCandidate(candidate, song) {
    const title = normalizeMatchText(song.title);
    const artist = normalizeMatchText(song.uploader);
    const candidateTitle = normalizeMatchText(candidate.title);
    const candidateArtist = normalizeMatchText(candidate.uploader ?? candidate.channel);
    const candidateText = `${candidateTitle} ${candidateArtist}`;
    let score = 0;

    if (title && candidateTitle.includes(title)) score += 30;
    if (artist && candidateText.includes(artist)) score += 24;
    const artistNames = String(song.uploader ?? '').split(/,|;|\s+&\s+|\s+(?:feat\.?|ft\.?)\s+/i)
        .map(normalizeMatchText).filter(Boolean);
    const channelArtist = candidateArtist.replace(/\b(?:topic|official|vevo)\b/g, '').replace(/\s+/g, ' ').trim();
    const isArtistChannel = artistNames.some((name) => name === channelArtist);
    if (isArtistChannel) {
        score += 40;
        if (/\btopic\b/.test(candidateArtist)) score += 12;
        if (candidate.channel_is_verified === true) score += 6;
        if (/\bofficial audio\b/.test(candidateTitle)) score += 10;
    }
    if (/\b(?:traducao|legendado|montage|amv|mmv)\b/.test(candidateTitle)) score -= 8;
    getMatchTokens(song.title).forEach((token) => {
        if (candidateTitle.includes(token)) score += 5;
    });
    getMatchTokens(song.uploader).forEach((token) => {
        if (candidateText.includes(token)) score += 4;
    });

    const expectedDuration = Number(song.duration);
    const candidateDuration = Number(candidate.duration);
    if (expectedDuration > 0 && candidateDuration > 0) {
        const difference = Math.abs(expectedDuration - candidateDuration);
        if (difference <= 3) score += 18;
        else if (difference <= 10) score += 10;
        else if (difference <= 30) score += 3;
        else if (difference >= 90) score -= 16;
    }

    const unwanted = ['cover', 'karaoke', 'instrumental', 'slowed', 'sped up', 'nightcore', 'remix', 'live'];
    unwanted.forEach((term) => {
        if (candidateTitle.includes(term) && !title.includes(term)) score -= 9;
    });
    return score;
}

function getSpotifySearchQueries(song) {
    const title = String(song.title ?? '').trim();
    const artist = String(song.uploader ?? '').trim();
    const clean = (text) => text.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
    // Uma busca com artista pode vir vazia mesmo quando o vídeo existe.
    return [...new Set([
        `${title} ${artist}`.trim(),
        clean(`${title} ${artist}`),
        clean(title),
    ].filter(Boolean))];
}

function isSpotifyCandidateMatch(candidate, song) {
    if (candidate.is_live || candidate.live_status === 'is_live') return false;
    const expectedTitle = normalizeMatchText(song.title);
    const candidateTitle = normalizeMatchText(candidate.title);
    const meaningfulTokens = getMatchTokens(song.title);
    const titleTokens = meaningfulTokens.length ? meaningfulTokens : expectedTitle.split(' ').filter(Boolean);
    if (!titleTokens.length) return false;
    const matched = titleTokens.filter((token) => candidateTitle.split(' ').includes(token)).length;
    if (matched / titleTokens.length < 0.6) return false;

    const versions = [
        'cover', 'karaoke', 'instrumental', 'slowed', 'sped up', 'speed up', 'nightcore', 'remix', 'live',
        '8d', '16d', 'bass boosted', 'bass boost', 'reverb', 'muffled', 'underwater', 'chipmunk',
    ];
    if (versions.some((version) => new RegExp(`\\b${version}\\b`).test(candidateTitle)
        && !new RegExp(`\\b${version}\\b`).test(expectedTitle))) return false;

    const duration = Number(song.duration);
    const candidateDuration = Number(candidate.duration);
    const hasDuration = duration > 0 && candidateDuration > 0;
    const difference = Math.abs(duration - candidateDuration);
    if (hasDuration && difference > Math.max(15, duration * 0.1)) return false;
    const artist = normalizeMatchText(song.uploader);
    const candidateText = `${candidateTitle} ${normalizeMatchText(candidate.uploader ?? candidate.channel)}`;
    const artistTokens = getMatchTokens(song.uploader);
    const artistMatches = artist && (candidateText.includes(artist)
        || (artistTokens.length > 0 && artistTokens.every((token) => candidateText.split(' ').includes(token))));
    // Sem confirmação do artista, exige título e duração bem próximos.
    return Boolean(artistMatches || (matched === titleTokens.length && hasDuration
        && difference <= Math.max(5, duration * 0.03)));
}

function getYouTubeCandidateUrl(candidate) {
    const url = candidate.webpage_url ?? candidate.original_url ?? candidate.url;
    if (/^https:\/\//i.test(url ?? '')) return url;
    const videoId = candidate.id ?? (/^[\w-]{11}$/.test(url ?? '') ? url : null);
    return videoId ? `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}` : null;
}

function getMediaSourceKey(source) {
    try {
        const parsed = new URL(source);
        const hostname = parsed.hostname.toLowerCase();
        if (hostname === 'youtu.be') {
            return `youtube:${parsed.pathname.split('/').filter(Boolean)[0] ?? source}`;
        }
        if (hostname.endsWith('youtube.com')) {
            return `youtube:${parsed.searchParams.get('v') ?? source}`;
        }
        return parsed.toString();
    } catch {
        return String(source ?? '');
    }
}

async function resolveSpotifyPlayback(song, { search, resolveCandidate }) {
    const queries = getSpotifySearchQueries(song);
    const failedSources = new Set(song.failedStreamSources ?? []);
    const attemptedSources = new Set();
    let lastError = null;
    for (const query of queries) {
        let candidates;
        try {
            candidates = await search(query, { limit: SPOTIFY_SEARCH_LIMIT }); // eslint-disable-line no-await-in-loop
        } catch (error) {
            if (error.code === 'LAVALINK_UNAVAILABLE') throw error;
            lastError = error;
            continue; // eslint-disable-line no-continue
        }
        const ranked = candidates
            .filter((candidate) => isSpotifyCandidateMatch(candidate, song))
            .map((candidate) => ({
                url: getYouTubeCandidateUrl(candidate),
                score: scoreYouTubeCandidate(candidate, song),
            }))
            .filter((item) => item.url && !failedSources.has(getMediaSourceKey(item.url))
                && !attemptedSources.has(getMediaSourceKey(item.url)))
            .sort((left, right) => right.score - left.score);
        for (const item of ranked) {
            if (attemptedSources.size >= SPOTIFY_CANDIDATE_ATTEMPTS) break;
            attemptedSources.add(getMediaSourceKey(item.url));
            try {
                const resolved = await resolveCandidate(item.url, { timeoutMs: 20_000 }); // eslint-disable-line no-await-in-loop
                if (!resolved?.encoded) {
                    throw Object.assign(new Error('A fonte não retornou áudio.'), { code: 'MEDIA_NO_AUDIO' });
                }
                return resolved;
            } catch (error) {
                if (error.code === 'LAVALINK_UNAVAILABLE') throw error;
                lastError = error;
            }
        }
        if (attemptedSources.size >= SPOTIFY_CANDIDATE_ATTEMPTS) break;
    }
    const error = new Error('Nenhuma fonte de áudio compatível foi encontrada para esta faixa do Spotify.', {
        cause: lastError ?? undefined,
    });
    error.code = 'SPOTIFY_NO_PLAYABLE_SOURCE';
    const reason = lastError ? `Última falha: ${lastError.message}` : 'Nenhum resultado correspondeu ao título, artista e duração.';
    error.details = `${queries.length} variações de busca; ${attemptedSources.size} fontes testadas. ${reason}`;
    throw error;
}

async function resolveSoundCloudUrl(query, fetcher = fetch) {
    const signal = AbortSignal.timeout(8_000);
    let current = new URL(query);
    for (let redirects = 0; redirects < 5; redirects += 1) {
        if (current.hostname !== 'on.soundcloud.com') return current.toString();
        const response = await fetcher(current.toString(), { redirect: 'manual', signal }); // eslint-disable-line no-await-in-loop
        await response.body?.cancel(); // eslint-disable-line no-await-in-loop
        if (!response.headers.get('location') || response.status < 300 || response.status >= 400) {
            throw new Error(`O link curto do SoundCloud respondeu com status ${response.status}.`);
        }
        const resolved = new URL(response.headers.get('location'), current);
        if (resolved.protocol !== 'https:' || resolved.username || resolved.password || resolved.port
            || !['soundcloud.com', 'www.soundcloud.com', 'on.soundcloud.com'].includes(resolved.hostname)) {
            throw new Error('O link curto não redirecionou para o SoundCloud.');
        }
        current = resolved;
    }
    throw new Error('O link curto do SoundCloud excedeu o limite de redirecionamentos.');
}

function songFromLavalink(track, platform, user, startTime = 0) {
    const { info, encoded } = track;
    const duration = info.isStream ? 0 : info.length / 1_000;
    if (startTime > 0 && !info.isSeekable) {
        throw Object.assign(new Error('Esta faixa não permite escolher o ponto de início.'), {
            code: 'MUSIC_INVALID_START_TIME',
        });
    }
    validateSongStartTime({ duration, startTime });
    return {
        encoded,
        title: info.title || 'Faixa desconhecida',
        url: info.uri,
        uploader: info.author || 'Desconhecido',
        thumbnail: info.artworkUrl,
        duration,
        seekable: info.isSeekable && !info.isStream,
        formattedDuration: info.isStream ? 'Ao vivo' : formatDuration(duration),
        platform,
        user,
        startTime,
    };
}

async function loadPlayableLavalinkTracks(client, query, platform) {
    const expectedSource = platform === 'SoundCloud' ? 'soundcloud' : 'youtube';
    const tracks = await loadLavalinkTracks(client, query);
    return tracks.filter((track) => track.encoded && track.info?.sourceName === expectedSource);
}

async function loadYouTubeVideo(client, url, videoId) {
    let failure;
    try {
        const tracks = await loadPlayableLavalinkTracks(client, url, 'YouTube');
        if (tracks.length) return tracks;
    } catch (error) {
        if (error.code !== 'LAVALINK_LOAD_FAILED') throw error;
        failure = error;
    }

    // A busca só pode recuperar o vídeo original, inclusive em links com tempo inicial.
    let title;
    try {
        const endpoint = new URL('https://www.youtube.com/oembed');
        endpoint.search = new URLSearchParams({ url, format: 'json' });
        const response = await fetch(endpoint, { redirect: 'error', signal: AbortSignal.timeout(3_000) });
        if (response.ok) ({ title } = await response.json());
        else await response.body?.cancel();
    } catch {
        // O ID ainda pode ser pesquisado sem os metadados.
    }
    const queries = new Set([title?.trim().slice(0, 220), videoId].filter(Boolean));
    for (const query of queries) {
        try {
            // eslint-disable-next-line no-await-in-loop
            const candidates = await loadPlayableLavalinkTracks(client, `ytsearch:${query}`, 'YouTube');
            const exact = candidates.find(({ info }) => info.identifier === videoId);
            if (exact) return [exact];
        } catch (error) {
            if (error.code !== 'LAVALINK_LOAD_FAILED') throw error;
            failure ??= error;
        }
    }
    if (failure) throw failure;
    return [];
}

async function searchLavalinkByName(client, query) {
    let searchError;
    try {
        const tracks = await loadPlayableLavalinkTracks(client, `ytsearch:${query}`, 'YouTube');
        if (tracks.length) return tracks;
    } catch (error) {
        if (error.code !== 'LAVALINK_LOAD_FAILED') throw error;
        searchError = error;
    }
    const tracks = await loadPlayableLavalinkTracks(client, `ytmsearch:${query}`, 'YouTube');
    if (!tracks.length && searchError) throw searchError;
    return tracks;
}

function resolveLavalinkSong(client, song) {
    if (song.encoded) return Promise.resolve(song);
    if (song.remoteResolution) return song.remoteResolution;
    const resolution = (async () => {
        if (song.platform === 'Spotify') {
            const candidatesByUrl = new Map();
            const resolved = await resolveSpotifyPlayback(song, {
                async search(query, { limit }) {
                    const tracks = await loadPlayableLavalinkTracks(client, `ytsearch:${query}`, 'YouTube');
                    return tracks.slice(0, limit).map(({ info, encoded }) => {
                        const url = `https://www.youtube.com/watch?v=${encodeURIComponent(info.identifier)}`;
                        candidatesByUrl.set(url, { encoded, url, seekable: info.isSeekable && !info.isStream });
                        return {
                            url,
                            title: info.title,
                            uploader: info.author,
                            duration: info.length / 1_000,
                            is_live: info.isStream,
                        };
                    });
                },
                resolveCandidate: (url) => candidatesByUrl.get(url),
            });
            song.encoded = resolved.encoded;
            song.streamQuery = resolved.url;
            song.seekable = resolved.seekable;
        } else {
            const query = validateQuery(song.streamQuery ?? song.url);
            const tracks = await loadPlayableLavalinkTracks(client, query, song.platform);
            if (!tracks.length) {
                throw Object.assign(new Error('O Lavalink não encontrou áudio para esta faixa.'), {
                    code: 'LAVALINK_LOAD_FAILED',
                });
            }
            song.encoded = tracks[0].encoded;
        }
        return song;
    })();
    song.remoteResolution = resolution;
    const cleanup = () => {
        if (song.remoteResolution === resolution) delete song.remoteResolution;
    };
    resolution.then(cleanup, cleanup);
    return resolution;
}

async function findSoundCloudMirror(client, identifier, user) {
    const url = new URL(identifier);
    if (!['soundcloud.com', 'www.soundcloud.com'].includes(url.hostname)
        || url.pathname.split('/').filter(Boolean).length !== 2) return null;
    url.search = '';
    url.hash = '';

    const metadataUrl = new URL('https://soundcloud.com/oembed');
    metadataUrl.search = new URLSearchParams({ format: 'json', url: url.href });
    let data;
    try {
        const response = await fetch(metadataUrl, { redirect: 'error', signal: AbortSignal.timeout(4_000) });
        if (!response.ok) {
            await response.body?.cancel();
            return null;
        }
        data = await response.json();
    } catch {
        return null;
    }
    const { title, author_name: author, html } = data ?? {};
    if (typeof title !== 'string' || typeof author !== 'string' || typeof html !== 'string'
        || !/url=https%3A%2F%2Fapi\.soundcloud\.com%2Ftracks%2F\d+(?:&|")/i.test(html)) return null;
    const credit = ` by ${author}`;
    const trackTitle = title.endsWith(credit) ? title.slice(0, -credit.length) : title;
    const artist = normalizeMatchText(author);
    const stripPromo = (value) => value.replace(/\(\s*(?:\d+[km]? subscriber special[!.]*l?|official audio|free download)\s*\)/gi, '').trim();
    const titleKey = (value) => {
        const clean = normalizeMatchText(stripPromo(value ?? ''));
        return clean.startsWith(`${artist} `) ? clean.slice(artist.length + 1) : clean;
    };
    const expected = titleKey(trackTitle);
    if (!artist || !expected) return null;

    const searchQuery = `${stripPromo(trackTitle)} ${author}`.slice(0, 220);
    const candidates = await loadPlayableLavalinkTracks(client, `ytsearch:${searchQuery}`, 'YouTube');
    const match = candidates.find(({ info }) => !info.isStream
        && normalizeMatchText(info.author).replace(/ (?:topic|vevo|official)$/, '') === artist
        && titleKey(info.title) === expected);
    if (!match) return null;
    return {
        ...songFromLavalink(match, 'SoundCloud', user),
        title: trackTitle,
        uploader: author,
        url: url.href,
        streamQuery: match.info.uri,
        playbackPlatform: 'YouTube',
    };
}

async function loadYouTubeMixSongs(client, youtube, user) {
    const playlistVideoId = youtube.playlistId.match(/^RD(?:MM)?([A-Za-z0-9_-]{11})$/u)?.[1];
    const videoId = /^[A-Za-z0-9_-]{11}$/u.test(youtube.videoId ?? '') ? youtube.videoId : playlistVideoId;
    const videoUrl = videoId ? `https://www.youtube.com/watch?v=${videoId}` : null;
    const original = videoUrl ? `${videoUrl}&list=${youtube.playlistId}` : youtube.url;
    const requests = [{ url: original, singleVideo: false }];
    if (videoUrl) {
        if (youtube.playlistId.startsWith('RDMM')) {
            requests.push({ url: `${videoUrl}&list=RD${videoId}`, singleVideo: false });
        }
        requests.push({ url: videoUrl, singleVideo: true });
    }

    let sourceError;
    for (const { url, singleVideo } of requests) {
        // As alternativas só são consultadas quando a tentativa anterior falha ou vem vazia.
        let tracks = [];
        try {
            tracks = await loadPlayableLavalinkTracks(client, url, 'YouTube'); // eslint-disable-line no-await-in-loop
        } catch (error) {
            if (error.code !== 'LAVALINK_LOAD_FAILED') throw error;
            sourceError = error;
        }
        if (tracks.length) {
            const songs = tracks.slice(0, singleVideo ? 1 : MAX_YOUTUBE_MIX_SIZE)
                .map((track) => songFromLavalink(track, 'YouTube', user));
            if (singleVideo) songs[0].youtubeMixFallback = true;
            return songs;
        }
    }

    throw Object.assign(new Error('O YouTube não retornou faixas para este Mix. Tente outro Mix ou um link de vídeo.', {
        cause: sourceError,
    }), { code: 'LAVALINK_NO_TRACKS' });
}

async function getLavalinkQueueSongs(client, query, platform, user) {
    const youtube = platform === 'YouTube' ? parseYouTubeRequest(query) : null;
    if (youtube?.type === 'mix') return loadYouTubeMixSongs(client, youtube, user);
    const search = !/^https:\/\//i.test(query);
    let identifier = query;
    if (youtube?.type === 'video') {
        // Envia ao player a posição em ms sem alterar a consulta do vídeo.
        identifier = `https://www.youtube.com/watch?v=${encodeURIComponent(youtube.videoId)}`;
    } else if (platform === 'SoundCloud') identifier = await resolveSoundCloudUrl(query);

    let tracks;
    let sourceError;
    try {
        if (youtube?.type === 'video') tracks = await loadYouTubeVideo(client, identifier, youtube.videoId);
        else if (search && platform === 'YouTube') tracks = await searchLavalinkByName(client, query);
        else tracks = await loadPlayableLavalinkTracks(client, identifier, platform);
    } catch (error) {
        if (platform !== 'SoundCloud' || error.code !== 'LAVALINK_LOAD_FAILED') throw error;
        tracks = [];
        sourceError = error;
    }
    if (tracks.length === 0) {
        if (platform === 'SoundCloud') {
            const mirror = await findSoundCloudMirror(client, identifier, user);
            if (mirror) return [mirror];
            throw Object.assign(new Error('O Lavalink não abriu o áudio do SoundCloud e não encontrou a mesma faixa no YouTube.', {
                cause: sourceError,
            }), { code: 'LAVALINK_NO_TRACKS' });
        }
        throw Object.assign(new Error('O Lavalink não encontrou faixas reproduzíveis para este pedido.'), { code: 'LAVALINK_NO_TRACKS' });
    }
    let selected = tracks;
    if (search) selected = [pickTrackForSearch(tracks, query)];
    else if (youtube?.type === 'video') selected = tracks.slice(0, 1);
    if (selected.length > MAX_MUSIC_QUEUE_SIZE) {
        throw Object.assign(new Error('A fila aceita no máximo 1.000 faixas.'), { code: 'MUSIC_QUEUE_FULL' });
    }
    const startTime = youtube?.startTime ?? getYouTubeStartTime(query);
    return selected.map((track) => songFromLavalink(track, platform, user, startTime));
}

function prefetchNextSong(queue) {
    if (queue?.player?.state?.status === AudioPlayerStatus.Buffering || queue?.nodeOffline) return null;
    const nextSong = queue?.songs?.[1];
    if (!nextSong || nextSong.encoded) return null;
    return resolveLavalinkSong(queue.voiceChannel.client, nextSong).catch(() => null);
}

function getAutoplayTitle(song) {
    const title = normalizeMatchText(song.title);
    const artist = normalizeMatchText(song.uploader).replace(/ (?:topic|vevo|official)$/, '');
    return artist && title.startsWith(`${artist} `) ? title.slice(artist.length + 1) : title;
}

async function findAutoplaySong(client, previous, history) {
    const recent = [...history, previous];
    const playedSources = new Set(recent.flatMap((song) => [getMediaSourceKey(song.url), getMediaSourceKey(song.streamQuery)]));
    const playedTitles = new Set(recent.map(getAutoplayTitle));
    const pick = (tracks) => tracks.filter(({ info }) => !info.isStream && info.length > 0)
        .map((track) => songFromLavalink(track, 'YouTube'))
        .find((song) => !playedSources.has(getMediaSourceKey(song.url)) && !playedTitles.has(getAutoplayTitle(song)));
    const seed = getMediaSourceKey(previous.streamQuery ?? previous.url).match(/^youtube:([\w-]{11})$/)?.[1];
    if (seed) {
        try {
            const tracks = await loadPlayableLavalinkTracks(client, `https://www.youtube.com/watch?v=${seed}&list=RD${seed}`, 'YouTube');
            const match = pick(tracks);
            if (match) return match;
        } catch (error) {
            if (error.code !== 'LAVALINK_LOAD_FAILED') throw error;
        }
    }
    if (!previous.uploader || previous.uploader === 'Desconhecido') return null;
    const artist = normalizeMatchText(previous.uploader).replace(/ (?:topic|vevo|official)$/, '');
    if (!artist) return null;
    const tracks = await searchLavalinkByName(client, String(previous.uploader).slice(0, 100));
    return pick(tracks.filter(({ info }) => normalizeMatchText(info.author).replace(/ (?:topic|vevo|official)$/, '') === artist
        || normalizeMatchText(info.title).startsWith(`${artist} `))) ?? null;
}

async function continueWithAutoplay(guildId, queue, previous) {
    const canAutoplay = () => guildQueues.get(guildId) === queue && queue.autoplay && !queue.songs.length
        && !queue.nodeOffline && queue.voiceChannel.members.some((member) => !member.user.bot);
    if (!previous || !canAutoplay()) return;

    let song;
    try {
        song = await findAutoplaySong(queue.voiceChannel.client, previous, queue.history);
    } catch (error) {
        console.error('Erro ao buscar a próxima faixa no Autoplay:', error);
    }
    if (song && canAutoplay()) queue.songs.push({ ...song, autoplay: true });
}

function createRows(guildId) {
    const queue = guildQueues.get(guildId);
    const isPaused = queue?.paused ?? false;
    const loopMode = getLoopMode(queue?.loop);
    const loopLabel = { off: 'Repetir', song: 'Repetir faixa', queue: 'Repetir fila' }[loopMode];
    const loopStyle = loopMode === 'off' ? ButtonStyle.Secondary : ButtonStyle.Success;
    const song = queue?.songs[0];
    const canSeek = song?.seekable !== false && song?.duration > 0
        && !queue?.nodeOffline && [AudioPlayerStatus.Playing, AudioPlayerStatus.Paused].includes(queue?.player?.state?.status);

    return [
        new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('music_prev').setEmoji({ id: '1577065636864073810' }).setLabel('Anterior')
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder().setCustomId('music_loop').setEmoji({ id: '1577065227382558833' }).setLabel(loopLabel)
                .setStyle(loopStyle),
            new ButtonBuilder().setCustomId('music_pause').setEmoji({ id: isPaused ? '1577065027947462666' : '1577064926210687018' })
                .setLabel(isPaused ? 'Continuar' : 'Pausar')
                .setStyle(isPaused ? ButtonStyle.Success : ButtonStyle.Primary),
            new ButtonBuilder().setCustomId('music_shuffle').setEmoji({ id: '1577065411344601120' }).setLabel('Embaralhar')
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder().setCustomId('music_skip').setEmoji({ id: '1577065538364899510' }).setLabel('Pular')
                .setStyle(ButtonStyle.Secondary),
        ),
        new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('music_seek_back').setEmoji({ id: '1577065298740379658' }).setLabel('−10s')
                .setStyle(ButtonStyle.Secondary)
                .setDisabled(!canSeek),
            new ButtonBuilder().setCustomId('music_queue').setEmoji({ id: '1577065152937984083' }).setLabel('Fila')
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder().setCustomId('music_history').setEmoji(HISTORY_EMOJI).setLabel('Historico')
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder().setCustomId('music_stop').setEmoji({ id: '1577066030705152254' }).setLabel('Encerrar')
                .setStyle(ButtonStyle.Danger),
            new ButtonBuilder().setCustomId('music_seek_forward').setEmoji({ id: '1577064831318757406' }).setLabel('+10s')
                .setStyle(ButtonStyle.Secondary)
                .setDisabled(!canSeek),
        ),
        new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('music_volume_down').setEmoji({ id: '1577066135919001610' }).setLabel('Vol −')
                .setStyle(ButtonStyle.Secondary)
                .setDisabled(queue?.volume === 0),
            new ButtonBuilder().setCustomId('music_autoplay').setEmoji({ id: '1577064594407428096' }).setLabel(`Autoplay: ${queue?.autoplay ? 'On' : 'Off'}`)
                .setStyle(queue?.autoplay ? ButtonStyle.Success : ButtonStyle.Secondary),
            new ButtonBuilder().setCustomId('music_volume_up').setEmoji({ id: '1577066231872229496' }).setLabel('Vol +')
                .setStyle(ButtonStyle.Secondary)
                .setDisabled((queue?.volume ?? DEFAULT_MUSIC_VOLUME) === MAX_MUSIC_VOLUME),
        ),
    ];
}

function createPlayerMessage(guildId) {
    const queue = guildQueues.get(guildId);
    const songs = queue?.songs ?? [];
    const [song] = songs;
    const panel = new ContainerBuilder()
        .setAccentColor(0x47375F)
        .addTextDisplayComponents(new TextDisplayBuilder().setContent('## ⚜ Salão das Canções'))
        .addSeparatorComponents(new SeparatorBuilder());
    const message = { flags: MessageFlags.IsComponentsV2, components: [panel], allowedMentions: { parse: [] } };

    if (!song) {
        const platforms = Object.entries(PLATFORM_EMOJIS).map(([name, icon]) => `${icon} **${name}**`).join('  ·  ');
        panel.addTextDisplayComponents(new TextDisplayBuilder().setContent([
            platforms,
            '',
            '**Como pedir uma música**',
            'Entre em um canal de voz e use `/play` com o nome da faixa ou um link.',
            '🎻 **Por nome** · `/play query:Turf War 3.0`',
            '🔗 **Por link** · `/play query:https://youtu.be/GrJmWLtVCVc`',
        ].join('\n')));
        if (queue) panel.addSeparatorComponents(new SeparatorBuilder()).addActionRowComponents(...createRows(guildId));
        return message;
    }

    const isPaused = queue.paused;
    const isPreparing = queue.player?.state?.status === AudioPlayerStatus.Buffering;
    let state = 'Tocando agora';
    let color = 0x71385E;
    if (queue.nodeOffline && queue.resumeWhenNodeReady) {
        state = 'Reconectando o áudio…';
        color = 0x7656A4;
    } else if (isPaused) {
        state = 'Em pausa';
        color = 0xC39A55;
    } else if (isPreparing) {
        state = 'Afinando o alaúde…';
        color = 0x7656A4;
    }
    const uploader = typeof song.uploader === 'string' ? song.uploader : song.uploader?.name;
    const loopMode = getLoopMode(queue.loop);
    const loopLabel = { off: 'Desligada', song: 'Faixa', queue: 'Fila' }[loopMode];
    const waiting = songs.length - 1;
    const platform = getSongPlatform(song);
    const duration = song.formattedDuration ?? '?:??';
    const title = escapeMarkdown((song.title ?? song.name ?? 'Balada desconhecida').replace(/\s+/g, ' ').slice(0, 125));
    const titleLink = /^https:\/\/[^\s<>\\]+$/i.test(song.url ?? '') ? `[${title.replace(/[[\]]/g, '\\$&')}](<${song.url}>)` : title;

    const details = new TextDisplayBuilder().setContent([
        `### ${titleLink}`,
        `✦ **${state}**`,
        uploader ? `🎻 **Artista** · ${escapeMarkdown(uploader.replace(/\s+/g, ' ').slice(0, 100))}` : null,
        `⌛ **Duração** · ${duration}`,
        song.user?.id ? `🛡️ **Pedido de** · <@${song.user.id}>` : null,
        song.autoplay ? '🔮 **Escolha do bardo** · Autoplay' : null,
        `${getPlatformIcon(song)} **Fonte** · ${platform}${song.playbackPlatform ? ` · Áudio via ${song.playbackPlatform}` : ''}`,
        song.startTime > 0 ? `⏱️ **Início em** · ${formatDuration(song.startTime)}` : null,
    ].filter((line) => line !== null).join('\n'));

    panel.setAccentColor(color);
    if (/^https:\/\/[^\s<>\\]+$/i.test(song.thumbnail ?? '')) {
        panel.addSectionComponents(new SectionBuilder()
            .addTextDisplayComponents(details)
            .setThumbnailAccessory(new ThumbnailBuilder().setURL(song.thumbnail).setDescription('Capa da faixa')));
    } else panel.addTextDisplayComponents(details);

    panel
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(
            `-# Volume ${queue.volume ?? DEFAULT_MUSIC_VOLUME}%  ·  Repetição ${loopLabel}  ·  Autoplay ${queue.autoplay ? 'On' : 'Off'}  ·  Fila ${waiting}`,
        ))
        .addActionRowComponents(...createRows(guildId));
    return message;
}

async function ensurePlayerMessage(interaction) {
    const { guildId } = interaction;
    if (playerMessages.has(guildId)) return;
    if (pendingPlayerMessages.has(guildId)) {
        await pendingPlayerMessages.get(guildId);
        return;
    }
    const creation = (async () => {
        const sentMessage = await interaction.channel.send(createPlayerMessage(guildId));
        registerPlayerMessage(guildId, sentMessage, interaction.client);
    })();
    pendingPlayerMessages.set(guildId, creation);
    try {
        await creation;
    } finally {
        pendingPlayerMessages.delete(guildId);
    }
}

async function updateMessage(guildId) {
    const msg = playerMessages.get(guildId);
    if (!msg) return;
    if (typeof msg.client?.isReady === 'function' && !msg.client.isReady()) {
        clearPlayerMessage(guildId, msg.id);
        return;
    }
    try {
        await msg.edit(createPlayerMessage(guildId));
    } catch (err) {
        if (err.code === 10008) {
            clearPlayerMessage(guildId, msg.id);
            return;
        }
        console.error('Erro ao atualizar embed:', err);
    }
}

// ─── Toca a próxima música da fila ───────────────────────────────
async function playNext(guildId) {
    const queue = guildQueues.get(guildId);
    if (!queue) return;
    if (queue.songs.length === 0) {
        queue.voiceGuard?.syncState();
        await Promise.all([setVoiceChannelStatus(queue.voiceChannel, null), updateMessage(guildId)]);
        return;
    }

    const song = queue.songs[0];
    if (queue.nodeOffline) {
        queue.reconnecting = reconnectQueue(guildId, queue); // eslint-disable-line no-use-before-define
        try {
            await queue.reconnecting;
        } finally {
            queue.reconnecting = null;
        }
    }
    if (guildQueues.get(guildId) !== queue || queue.songs[0] !== song) return;
    queue.paused = false;
    await resolveLavalinkSong(queue.voiceChannel.client, song);
    if (guildQueues.get(guildId) !== queue || queue.songs[0] !== song) return;
    const savedPosition = [queue.nodeResume, queue.playbackResume].find((item) => item?.song === song)?.positionMs;
    const position = savedPosition ?? Math.round((song.startTime ?? 0) * 1_000);
    await queue.player.playEncoded(song.encoded, position, queue.volume);
    if (!queue.nodeOffline) {
        queue.nodeResume = null;
        queue.resumeWhenNodeReady = false;
    }
    if (guildQueues.get(guildId) === queue && queue.player.state.status === AudioPlayerStatus.Buffering) {
        await updateMessage(guildId);
    }
}

async function playNextAvailable(guildId, starter = playNext) {
    const queue = guildQueues.get(guildId);
    if (!queue) return false;

    const maximumAttempts = queue.songs.length;
    const tryNextSong = async (remainingAttempts) => {
        if (queue.songs.length === 0 || remainingAttempts <= 0) return false;
        const song = queue.songs[0];
        try {
            await starter(guildId);
            return true;
        } catch (error) {
            if (guildQueues.get(guildId) !== queue || queue.songs[0] !== song) throw error;
            const title = String(song?.title ?? song?.name ?? 'Faixa desconhecida').slice(0, 120);
            const playbackError = error instanceof Error ? error : new Error(String(error));
            playbackError.platform ??= getSongPlatform(song);
            playbackError.track ??= title;
            if (playbackError.code === 'LAVALINK_UNAVAILABLE') {
                queue.resumeWhenNodeReady = true;
                queue.paused = true;
                await Promise.all([updateMessage(guildId), setVoiceChannelStatus(queue.voiceChannel, null)]);
                throw playbackError;
            }
            if (prepareSpotifySourceRecovery(song, playbackError)) return tryNextSong(remainingAttempts); // eslint-disable-line no-use-before-define
            console.error(`Erro ao preparar "${title}"; avançando a fila:`, playbackError);
            const failedSong = queue.songs.shift();
            if (queue.playbackResume?.song === failedSong) queue.playbackResume = null;
            if (queue.prioritySong === failedSong) queue.prioritySong = null;
            rememberSong(queue, failedSong);
            return tryNextSong(remainingAttempts - 1);
        }
    };

    const started = await tryNextSong(maximumAttempts);
    if (!started) await starter(guildId);
    return started;
}

function getSpotifyPlugin() {
    if (!spotifyPlugin) {
        const spotifyClientId = process.env.SPOTIFY_CLIENT_ID;
        const spotifyClientSecret = process.env.SPOTIFY_CLIENT_SECRET;
        const spotifyOptions = spotifyClientId && spotifyClientSecret
            ? {
                api: {
                    clientId: spotifyClientId,
                    clientSecret: spotifyClientSecret,
                    topTracksCountry: 'BR',
                },
            }
            : {};

        spotifyPlugin = new SpotifyPlugin(spotifyOptions);
    }
    return spotifyPlugin;
}

function getSpotifyPublicPlugin() {
    if (!spotifyPublicPlugin) spotifyPublicPlugin = new SpotifyPlugin();
    return spotifyPublicPlugin;
}

async function resolveSpotify(query, options, primaryPlugin = getSpotifyPlugin(), publicPluginFactory = getSpotifyPublicPlugin, helpers = {}) {
    const canonicalUrl = parseSpotifyReference(query).url;
    let failure;
    try {
        return await primaryPlugin.resolve(canonicalUrl, options);
    } catch (error) {
        failure = error;
        if (error.errorCode === 'SPOTIFY_API_ERROR') {
            try {
                return await publicPluginFactory().resolve(canonicalUrl, options);
            } catch (publicError) {
                failure = publicError;
            }
        }
    }
    if (!isSpotifyMetadataParseError(failure)) throw failure;
    if (failure.html) {
        try {
            return parseSpotifyEmbed(failure.html, canonicalUrl);
        } catch {
            // Página incompleta: faz uma leitura independente com tempo e tentativas limitados.
        }
    }
    const readMetadata = helpers.readPublicMetadata ?? readSpotifyPublicMetadata;
    return readMetadata(canonicalUrl);
}

function createSpotifyQueueSongs(resolved, user) {
    const tracks = Array.isArray(resolved.songs) ? resolved.songs : [resolved];
    if (tracks.length > MAX_MUSIC_QUEUE_SIZE) {
        throw new Error(`A playlist possui mais de ${MAX_MUSIC_QUEUE_SIZE} faixas.`);
    }

    return tracks.map((track) => {
        const title = track.name ?? track.title ?? 'Faixa desconhecida';
        const uploader = track.uploader?.name ?? track.uploader ?? 'Artista desconhecido';
        return {
            title,
            duration: track.duration ?? 0,
            formattedDuration: track.formattedDuration ?? formatDuration(track.duration ?? 0),
            thumbnail: track.thumbnail ?? null,
            url: track.url,
            uploader,
            user,
            platform: 'Spotify',
        };
    });
}

async function getSpotifyQueueSongs(client, query, member, user) {
    const { url } = parseSpotifyReference(query);
    let tracks = [];
    try {
        tracks = await loadLavalinkTracks(client, url);
    } catch (error) {
        if (error.code !== 'LAVALINK_LOAD_FAILED') throw error;
    }
    const spotifyTracks = tracks.filter((track) => track?.encoded && track.info?.sourceName === 'spotify');
    if (spotifyTracks.length > MAX_MUSIC_QUEUE_SIZE) {
        throw Object.assign(new Error('A fila aceita no máximo 1.000 faixas.'), { code: 'MUSIC_QUEUE_FULL' });
    }
    if (spotifyTracks.length) {
        return spotifyTracks.map((track) => songFromLavalink(track, 'Spotify', user));
    }
    return createSpotifyQueueSongs(await resolveSpotify(url, { member }), user);
}

function isMusicActive(guildId) {
    return pendingPlayRequests.has(guildId)
        || pendingQueueClosures.has(guildId)
        || guildQueues.has(guildId);
}

function prepareSpotifySourceRecovery(song, error) {
    if (getSongPlatform(song) !== 'Spotify' || error?.code !== 'LAVALINK_TRACK_FAILED') return false;
    const attempts = Number(song.streamRecoveryAttempts ?? 0);
    if (attempts >= SPOTIFY_SOURCE_RECOVERY_ATTEMPTS) return false;

    const failedSources = new Set(song.failedStreamSources ?? []);
    const failedSource = getMediaSourceKey(song.streamQuery);
    if (failedSource) failedSources.add(failedSource);
    song.failedStreamSources = [...failedSources];
    song.streamRecoveryAttempts = attempts + 1;
    delete song.encoded;
    return true;
}

async function stopCustomQueue(guildId) {
    if (pendingQueueClosures.has(guildId)) return pendingQueueClosures.get(guildId);
    const queue = guildQueues.get(guildId);
    if (!queue) return;

    queue.transitioning = true;
    queue.voiceGuard?.dispose();
    queue.songs = [];
    guildQueues.delete(guildId);
    const close = Promise.resolve().then(async () => {
        await queue.reconnecting?.catch(() => {});
        await Promise.all([
            queue.player.destroy(), closePlayerMessage(guildId), setVoiceChannelStatus(queue.voiceChannel, null),
        ]);
    });
    pendingQueueClosures.set(guildId, close);
    try {
        await close;
    } finally {
        pendingQueueClosures.delete(guildId);
    }
    return undefined;
}

function flushLavalinkIdle(queue) {
    if (queue.starting || queue.transitioning) return;
    const advance = queue.remoteIdle;
    queue.remoteIdle = null;
    if (advance) queueMicrotask(advance);
    else if (queue.recoverWhenIdle) queueMicrotask(queue.recoverWhenIdle);
}

async function toggleQueuePause(guildId, queue) {
    if (queue.starting || queue.transitioning) throw new Error('A fila já está sendo preparada.');
    if (queue.paused && (queue.nodeOffline || queue.player.state.status === AudioPlayerStatus.Idle) && queue.songs.length) {
        queue.starting = true;
        try {
            await playNextAvailable(guildId);
        } finally {
            queue.starting = false;
            flushLavalinkIdle(queue);
        }
        return;
    }
    queue.transitioning = true;
    try {
        if (await queue.player.setPaused(!queue.paused)) queue.paused = !queue.paused;
    } finally {
        queue.transitioning = false;
        flushLavalinkIdle(queue);
    }
}

async function recoverLavalinkQueue(guildId, queue) {
    queue.recoverWhenIdle = null;
    if (guildQueues.get(guildId) !== queue || !queue.resumeWhenNodeReady || !queue.songs.length) return;
    if (queue.starting || queue.transitioning) {
        queue.recoverWhenIdle = () => recoverLavalinkQueue(guildId, queue);
        return;
    }
    if (!queue.voiceChannel.members.some((member) => !member.user.bot)) return;
    try {
        await toggleQueuePause(guildId, queue);
    } catch (error) {
        error.guild ??= guildId;
        console.error('Erro ao retomar a fila após a reconexão do Lavalink:', error);
    }
}

async function recoverLavalinkQueues(client) {
    const queues = [...guildQueues.entries()].filter(([, queue]) => queue.voiceChannel.client === client && queue.resumeWhenNodeReady);
    const recover = async () => {
        const next = queues.shift();
        if (!next) return;
        await recoverLavalinkQueue(...next);
        await recover();
    };
    await Promise.all(Array.from({ length: Math.min(4, queues.length) }, recover));
}

async function adjustQueuePlayback(queue, { seekMs, volumeSteps }) {
    if (queue.starting || queue.transitioning) throw new Error('A fila está trocando de faixa. Tente em instantes.');
    queue.transitioning = true;
    try {
        if (seekMs) {
            const song = queue.songs[0];
            if (queue.nodeOffline || !song || song.seekable === false || !(song.duration > 0)
                || !await queue.player.seekBy(seekMs, Math.round(song.duration * 1_000))) {
                throw new Error('Não foi possível mover a reprodução nesta faixa.');
            }
            return;
        }
        const volume = Math.min(MAX_MUSIC_VOLUME, Math.max(0, queue.volume + MUSIC_VOLUME_STEP * volumeSteps));
        if (volume === queue.volume) return;
        if (!queue.nodeOffline && queue.player.state.status !== AudioPlayerStatus.Idle) await queue.player.setVolume(volume);
        queue.volume = volume;
    } finally {
        queue.transitioning = false;
        flushLavalinkIdle(queue);
    }
}

async function toggleQueueAutoplay(guildId, queue) {
    queue.autoplay = !queue.autoplay;
    if (!queue.autoplay || queue.starting || queue.transitioning || queue.songs.length || !queue.history.length) return;
    queue.transitioning = true;
    try {
        await continueWithAutoplay(guildId, queue, queue.history.at(-1));
        if (guildQueues.get(guildId) === queue && queue.songs.length) await playNextAvailable(guildId);
    } finally {
        queue.transitioning = false;
        flushLavalinkIdle(queue);
    }
}

async function advanceCustomQueue(guildId, direction = 'next') {
    const queue = guildQueues.get(guildId);
    if (!queue || queue.transitioning || queue.starting) return false;
    if (direction === 'previous' && queue.history.length === 0) return false;
    if (direction === 'previous' && queue.songs.length >= MAX_MUSIC_QUEUE_SIZE) {
        throw new Error('A fila está cheia. Remova uma faixa antes de voltar à anterior.');
    }

    queue.transitioning = true;
    try {
        await queue.player.stop();
        if (guildQueues.get(guildId) !== queue) return false;
        queue.playbackResume = null;
        queue.prioritySong = null;
        if (direction === 'previous') {
            const previous = queue.history.pop();
            queue.songs.unshift(previous);
        } else {
            const current = queue.songs.shift();
            rememberSong(queue, current);
            await continueWithAutoplay(guildId, queue, current);
        }
        await playNextAvailable(guildId);
        return true;
    } finally {
        queue.transitioning = false;
        flushLavalinkIdle(queue);
    }
}

async function prioritizeQueuedSong(guildId, song, helpers = {}) {
    const queue = guildQueues.get(guildId);
    if (!queue || !queue.songs.includes(song)) {
        throw Object.assign(new Error('Essa faixa não está mais nesta fila. Atualize a seleção.'), { code: 'MUSIC_QUEUE_CHANGED' });
    }
    if (queue.transitioning || queue.starting) {
        throw Object.assign(new Error('A fila está trocando de música. Aguarde um instante e tente novamente.'), { code: 'MUSIC_QUEUE_BUSY' });
    }
    const index = queue.songs.indexOf(song);
    if (index === 0) {
        throw Object.assign(new Error('Essa faixa já está tocando.'), { code: 'MUSIC_TRACK_CURRENT' });
    }

    queue.transitioning = true;
    queue.starting = true;
    try {
        await queue.player.stop();
        if (guildQueues.get(guildId) !== queue) return false;
        queue.playbackResume = null;
        queue.songs.splice(index, 1);
        rememberSong(queue, queue.songs.shift());
        queue.songs.unshift(song);
        queue.prioritySong = song;
        const start = helpers.playNext ?? playNextAvailable;
        await start(guildId);
        return guildQueues.get(guildId) === queue && queue.songs[0] === song;
    } finally {
        queue.transitioning = false;
        queue.starting = false;
        flushLavalinkIdle(queue);
    }
}

function attachMusicVoiceGuard(guild, voiceChannel, player, queue) {
    return createVoiceSessionGuard({
        client: guild.client,
        player,
        voiceChannel,
        onLeave: () => {
            if (guildQueues.get(guild.id) === queue) return stopCustomQueue(guild.id);
            return undefined;
        },
        onChannelChanged: (channel, previous) => {
            if (guildQueues.get(guild.id) !== queue || queue.player !== player) return;
            queue.voiceChannel = channel;
            setVoiceChannelStatus(previous, null);
            if (player.state.status === AudioPlayerStatus.Playing && queue.songs[0]) {
                setVoiceChannelStatus(channel, createVoiceChannelStatus(queue.songs[0]));
            }
        },
    });
}

function bindQueuePlayer(guild, voiceChannel, player, existingQueue) {
    const queue = existingQueue ?? {
        songs: [],
        volume: DEFAULT_MUSIC_VOLUME,
        loop: 'off',
        autoplay: false,
        paused: false,
        history: [],
        playedHistory: [],
        prioritySong: null,
        transitioning: false,
    };
    Object.assign(queue, {
        player, voiceChannel, nodeOffline: false,
    });

    guildQueues.set(guild.id, queue);
    player.on(AudioPlayerStatus.Playing, () => {
        if (guildQueues.get(guild.id) !== queue || queue.player !== player) return;
        const song = queue.songs[0];
        if (song && queue.lastPlayedSong !== song) {
            queue.lastPlayedSong = song;
            queue.playedHistory.push({ ...song });
            if (queue.playedHistory.length > MAX_MUSIC_HISTORY_SIZE) queue.playedHistory.shift();
        }
        prefetchNextSong(queue);
        if (!queue.paused && queue.songs[0]) {
            Promise.all([
                setVoiceChannelStatus(queue.voiceChannel, createVoiceChannelStatus(queue.songs[0])),
                updateMessage(guild.id),
            ]).catch((error) => console.error('Erro ao anunciar a faixa do Lavalink:', error));
        }
    });
    player.on('error', (error) => console.error('Erro no player de música:', error));
    queue.voiceGuard = attachMusicVoiceGuard(guild, voiceChannel, player, queue);

    player.on('voiceClosed', () => {
        if (guildQueues.get(guild.id) !== queue || queue.player !== player) return;
        stopCustomQueue(guild.id).catch((error) => console.error('Erro ao limpar a conexão do Lavalink:', error));
    });

    player.on('nodeClosed', (positionMs) => {
        if (guildQueues.get(guild.id) !== queue || queue.player !== player) return;
        queue.resumeWhenNodeReady ||= !queue.paused;
        const song = queue.songs[0];
        if (song?.seekable && Number.isFinite(positionMs) && positionMs > 0) {
            queue.nodeResume = { song, positionMs: Math.max(0, positionMs - 500) };
        }
        queue.nodeOffline = true;
        player.emit(AudioPlayerStatus.Idle);
    });

    player.on(AudioPlayerStatus.Idle, function advance(remoteFailure) {
        const handleIdle = async () => {
            const q = guildQueues.get(guild.id);
            if (q !== queue || q.player !== player) return;
            if (q.transitioning || q.starting) {
                q.remoteIdle = () => advance(remoteFailure);
                return;
            }

            q.transitioning = true;
            try {
                const failedSong = q.songs[0];
                if (q.nodeOffline) {
                    q.paused = Boolean(failedSong);
                    await Promise.all([updateMessage(guild.id), setVoiceChannelStatus(q.voiceChannel, null)]);
                    return;
                }
                const playbackFailed = Boolean(remoteFailure);
                if (remoteFailure) {
                    remoteFailure.platform ??= getSongPlatform(failedSong);
                    remoteFailure.track ??= failedSong?.title;
                    remoteFailure.guild ??= guild.id;
                }
                if (failedSong && Number.isFinite(remoteFailure?.resumePositionMs) && q.playbackResume?.song !== failedSong) {
                    q.playbackResume = { song: failedSong, positionMs: remoteFailure.resumePositionMs };
                    writeErrorLog('RECOVERED_ERROR', [
                        `Tentando retomar a faixa em ${formatDuration(remoteFailure.resumePositionMs / 1_000)}:`,
                        remoteFailure,
                    ]);
                    await playNextAvailable(guild.id);
                    return;
                }
                if (prepareSpotifySourceRecovery(failedSong, remoteFailure)) {
                    writeErrorLog('RECOVERED_ERROR', [
                        `[Spotify] Fonte recusada; buscando alternativa (${failedSong.streamRecoveryAttempts}/${SPOTIFY_SOURCE_RECOVERY_ATTEMPTS}):`,
                        remoteFailure,
                    ]);
                    await playNextAvailable(guild.id);
                    return;
                }
                if (remoteFailure) console.error(`[${remoteFailure.platform}] Falha ao reproduzir a faixa:`, remoteFailure);
                q.playbackResume = null;
                const wasPrioritySong = q.prioritySong === failedSong;
                q.prioritySong = null;
                if (!playbackFailed && q.loop === 'queue' && q.songs.length > 0) {
                    q.songs.push(q.songs.shift());
                } else if (wasPrioritySong || playbackFailed || q.loop !== 'song') {
                    const finished = q.songs.shift();
                    rememberSong(q, finished);
                }
                if (!playbackFailed) await continueWithAutoplay(guild.id, q, failedSong);
                await playNextAvailable(guild.id);
            } finally {
                q.transitioning = false;
                flushLavalinkIdle(q);
            }
        };

        handleIdle().catch((error) => console.error('Erro ao avançar a fila de música:', error));
    });

    return queue;
}

async function reconnectQueue(guildId, queue) {
    const { voiceChannel } = queue;
    const { guild, client } = voiceChannel;
    getLavalink(client);
    queue.voiceGuard?.dispose();
    let player;
    try {
        await queue.player.destroy();
        if (guildQueues.get(guildId) !== queue) return;
        player = await createLavalinkPlayer(client, guild, voiceChannel);
    } catch (error) {
        if (guildQueues.get(guildId) === queue) {
            queue.voiceGuard = attachMusicVoiceGuard(guild, voiceChannel, queue.player, queue);
        }
        throw Object.assign(new Error('Não consegui reconectar ao Lavalink. Tente Continuar novamente.', { cause: error }), {
            code: 'LAVALINK_UNAVAILABLE',
        });
    }
    if (guildQueues.get(guildId) !== queue) {
        await player.destroy();
        return;
    }
    bindQueuePlayer(guild, voiceChannel, player, queue);
}

async function createQueue(guild, voiceChannel) {
    const player = await createLavalinkPlayer(guild.client, guild, voiceChannel);
    return bindQueuePlayer(guild, voiceChannel, player);
}

async function ensureQueue(guild, voiceChannel) {
    if (!voiceChannel.members.some((member) => !member.user.bot)) {
        throw new Error('Não há usuários no canal de voz para iniciar a reprodução.');
    }
    const closing = pendingQueueClosures.get(guild.id);
    if (closing) await closing;
    const existing = guildQueues.get(guild.id);
    if (existing) {
        if (getQueueVoiceChannelId(existing) !== voiceChannel.id) {
            throw new Error('Entre no mesmo canal de voz do bot para adicionar músicas.');
        }
        return existing;
    }

    const pending = pendingQueueCreations.get(guild.id);
    if (pending) {
        if (pending.voiceChannelId !== voiceChannel.id) {
            throw new Error('Entre no mesmo canal de voz do bot para adicionar músicas.');
        }
        return pending.promise;
    }

    const promise = createQueue(guild, voiceChannel);
    pendingQueueCreations.set(guild.id, { voiceChannelId: voiceChannel.id, promise });
    try {
        return await promise;
    } finally {
        const current = pendingQueueCreations.get(guild.id);
        if (current?.promise === promise) pendingQueueCreations.delete(guild.id);
    }
}

async function enqueueSongs(guild, voiceChannel, songs, helpers = {}) {
    if (songs.length > MAX_MUSIC_QUEUE_SIZE) {
        throw Object.assign(new Error(`A fila aceita no máximo ${MAX_MUSIC_QUEUE_SIZE} faixas.`), { code: 'MUSIC_QUEUE_FULL' });
    }
    const ensure = helpers.ensureQueue ?? ensureQueue;
    const start = helpers.playNext ?? playNextAvailable;
    const prefetch = helpers.prefetchNextSong ?? prefetchNextSong;
    const refresh = helpers.updateMessage ?? updateMessage;
    const queue = helpers.expectedQueue ?? await ensure(guild, voiceChannel);
    if (helpers.expectedQueue && guildQueues.get(guild.id) !== queue) {
        throw Object.assign(new Error('Esta sessão foi encerrada.'), { code: 'MUSIC_QUEUE_CHANGED' });
    }
    if (queue.songs.length + songs.length > MAX_MUSIC_QUEUE_SIZE) {
        throw Object.assign(new Error(`A fila aceita no máximo ${MAX_MUSIC_QUEUE_SIZE} faixas. Há ${Math.max(0, MAX_MUSIC_QUEUE_SIZE - queue.songs.length)} vaga(s) disponível(is).`), { code: 'MUSIC_QUEUE_FULL' });
    }
    queue.songs.push(...songs);

    if (queue.player.state.status === AudioPlayerStatus.Idle && (!queue.paused || queue.resumeWhenNodeReady)
        && !queue.starting && !queue.transitioning) {
        queue.starting = true;
        try {
            const playing = await start(guild.id);
            if (playing === false) throw new Error('O Lavalink não conseguiu tocar as faixas solicitadas.');
        } finally {
            queue.starting = false;
            flushLavalinkIdle(queue);
        }
    } else {
        prefetch(queue);
        await refresh(guild.id);
    }
    return queue;
}

// ─── Exports ─────────────────────────────────────────────────────
module.exports = {
    data: new SlashCommandBuilder()
        .setName('play')
        .setDescription('Toca músicas e playlists do YouTube, Spotify e SoundCloud pelo Lavalink.')
        .addStringOption((option) => option.setName('query')
            .setDescription('Nome da música ou link do YouTube, Spotify ou SoundCloud')
            .setRequired(true))
        .setDMPermission(false),

    async execute(interaction) {
        const { guildId } = interaction;
        let requestQuery;
        let requestedPlatform;
        beginPlayRequest(guildId);

        try {
            await interaction.deferReply({ flags: 64 });

            if (activePlayers.has(guildId)) {
                return interaction.editReply(
                    '⚠️ O painel de áudios está ativo. Encerre-o antes de usar `/play`.',
                );
            }

            const voiceChannel = interaction.member.voice.channel;
            if (!voiceChannel) return interaction.editReply('❌ Você precisa estar em um canal de voz!');
            const botPermissions = voiceChannel.permissionsFor(interaction.guild.members.me);
            if (!botPermissions?.has([PermissionsBitField.Flags.Connect, PermissionsBitField.Flags.Speak])) {
                return interaction.editReply('❌ Preciso das permissões Conectar e Falar nesse canal.');
            }

            const query = validateQuery(interaction.options.getString('query'));
            const platform = detectMusicPlatform(query);
            requestQuery = query;
            requestedPlatform = platform;
            const customQueue = guildQueues.get(interaction.guild.id);
            const activeVoiceChannelId = getQueueVoiceChannelId(customQueue);
            if (activeVoiceChannelId && activeVoiceChannelId !== voiceChannel.id) {
                return interaction.editReply('❌ Entre no mesmo canal de voz do bot para adicionar músicas.');
            }

            await waitForLavalink(interaction.client);
            let songs;
            if (platform === 'Spotify') {
                songs = await getSpotifyQueueSongs(interaction.client, query, interaction.member, interaction.user);
            } else songs = await getLavalinkQueueSongs(interaction.client, query, platform, interaction.user);
            if (songs.length === 0) throw new Error('Não há faixas nessa lista.');

            await ensurePlayerMessage(interaction);

            await enqueueSongs(interaction.guild, voiceChannel, songs);
            if (songs[0].youtubeMixFallback) {
                await interaction.editReply('⚠️ O Mix não abriu. Adicionei apenas o vídeo do link.');
            } else await dismissReply(interaction);
        } catch (error) {
            if (!guildQueues.has(guildId) && pendingPlayRequests.get(guildId) === 1) {
                await closePlayerMessage(guildId);
            }
            if ([10008, 10062, 40060].includes(Number(error?.code))) return;
            if (error && typeof error === 'object') {
                error.query = getQueryLogContext(requestQuery);
                error.requestedPlatform = requestedPlatform;
                error.guild ??= guildId;
            }
            const ageRestricted = error?.code === 'YOUTUBE_AGE_AUTH_REQUIRED';
            const unavailable = error?.code === 'YOUTUBE_UNAVAILABLE';
            if (ageRestricted || unavailable) console.error('[YouTube]', error);
            else console.error(error);

            let response = '❌ Não foi possível carregar essa música. Confira a busca ou o link.';
            if (ageRestricted) {
                response = '❌ Este vídeo exige confirmação de idade. O bot reproduz o YouTube sem login; escolha uma versão pública.';
            } else if (unavailable) {
                response = '❌ Esse vídeo do YouTube está indisponível ou foi removido.';
            } else if (error?.code === 'MUSIC_QUEUE_FULL') {
                response = `❌ ${error.message}`;
            } else if ([
                'SPOTIFY_METADATA_UNAVAILABLE', 'SPOTIFY_INVALID_URL', 'MUSIC_INVALID_START_TIME',
                'LAVALINK_UNAVAILABLE', 'LAVALINK_NO_TRACKS', 'LAVALINK_LOAD_FAILED',
            ].includes(error?.code)) {
                response = `❌ ${error.message}`;
            }
            if (interaction.deferred || interaction.replied) await interaction.editReply(response);
            else await interaction.reply({ content: response, flags: 64 });
        } finally {
            endPlayRequest(guildId);
        }
    },

    // Exporta para o interaction handler
    guildQueues,
    playerMessages,
    clearPlayerMessage,
    closePlayerMessage,
    registerPlayerMessage,
    createPlayerMessage,
    createRows,
    updateMessage,
    playNext,
    playNextAvailable,
    enqueueSongs,
    rememberSong,
    advanceCustomQueue,
    prioritizeQueuedSong,
    isMusicActive,
    stopCustomQueue,
    formatDuration,
    validateQuery,
    normalizeMatchText,
    scoreYouTubeCandidate,
    getSpotifySearchQueries,
    isSpotifyCandidateMatch,
    getYouTubeCandidateUrl,
    getMediaSourceKey,
    resolveSpotifyPlayback,
    createVoiceChannelStatus,
    setVoiceChannelStatus,
    createSpotifyQueueSongs,
    prepareSpotifySourceRecovery,
    getLavalinkQueueSongs,
    resolveSoundCloudUrl,
    getSongPlatform,
    detectMusicPlatform,
    getPlatformIcon,
    getQueueVoiceChannelId,
    toggleQueuePause,
    recoverLavalinkQueues,
    toggleQueueAutoplay,
    adjustQueuePlayback,
    PLATFORM_EMOJIS,
    HISTORY_EMOJI,
    prefetchNextSong,
    resolveSpotify,
};
