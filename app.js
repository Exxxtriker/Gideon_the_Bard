/* eslint-disable import/order -- o logger precisa iniciar antes dos outros módulos da aplicação. */
const {
    installErrorLogger,
    registerRuntimeErrorSources,
    reportCriticalError,
    writeErrorLog,
} = require('./src/utils/errorLogger');
const { enableErrorOnlyConsole } = require('./src/utils/errorOnlyConsole');

if (process.stdout.isTTY && process.env.TERM !== 'dumb') console.clear();
enableErrorOnlyConsole();
installErrorLogger();

const dns = require('node:dns');
const { Client, GatewayIntentBits } = require('discord.js');
const mongoose = require('mongoose');
const { token } = require('./config');
const { stopActivityRotation } = require('./src/events/botOn');
const { configureDnsResolver, PUBLIC_DNS_SERVERS } = require('./src/utils/dnsResolver');
const { loginWithRetry } = require('./src/utils/discordLogin');
const { guildQueues, stopCustomQueue, recoverLavalinkQueues } = require('./src/commands/music/play');
const {
    closeLavalink, initLavalink, startManagedLavalink, stopManagedLavalink,
} = require('./src/utils/lavalink');
const activePlayers = require('./src/handlers/activePlayers');
const { trackVoiceXp } = require('./src/utils/voiceXp');
const { migrateGlobalProfiles } = require('./src/utils/globalProfileMigration');
/* eslint-enable import/order */

const MONGO_OPTIONS = { serverSelectionTimeoutMS: 10_000 };
const startupAbortController = new AbortController();
let shuttingDown = false;
let audioService;
let audioRestartTimer;
let audioRestartDelay = 5_000;

configureDnsResolver();

// Criação do client
const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildVoiceStates,
    ],
});

const stopVoiceXp = trackVoiceXp(client);
const loadEvents = require('./src/handlers/eventsHandler');
const loadCommands = require('./src/handlers/commandsHandler');

const audioInteractionHandler = require('./src/handlers/audioInteractionHandler');

client.on('interactionCreate', (interaction) => {
    audioInteractionHandler(interaction).catch((error) => console.error('Erro no player de áudio:', error));
});

registerRuntimeErrorSources({
    client,
});

const musicInteractionHandler = require('./src/handlers/musicInteractionHandler');

client.on('interactionCreate', (interaction) => {
    musicInteractionHandler(interaction).catch((error) => console.error('Erro no player de música:', error));
});

const carouselInteractionHandler = require('./src/handlers/carouselInteractionHandler');

client.on('interactionCreate', (interaction) => {
    carouselInteractionHandler.handleCarouselInteraction(interaction)
        .catch((error) => console.error('Erro no carrossel:', error));
});

async function connectMongo() {
    try {
        await mongoose.connect(process.env.MONGO_URI, MONGO_OPTIONS);
    } catch (error) {
        const isSrvDnsRefusal = error.code === 'ECONNREFUSED' && error.syscall === 'querySrv';
        const fallbackEnabled = process.env.CUSTOM_DNS !== 'false';
        if (!isSrvDnsRefusal || !fallbackEnabled) throw error;

        writeErrorLog('RECOVERED_ERROR', [
            'Falha inicial de DNS ao conectar ao MongoDB; tentando DNS público:',
            error,
        ]);
        await mongoose.disconnect().catch((disconnectError) => {
            console.error('Erro ao preparar a nova tentativa do MongoDB:', disconnectError);
        });
        dns.setServers(PUBLIC_DNS_SERVERS);
        await mongoose.connect(process.env.MONGO_URI, MONGO_OPTIONS);
    }
}

async function shutdown() {
    if (shuttingDown) return;
    shuttingDown = true;
    startupAbortController.abort();
    clearTimeout(audioRestartTimer);
    stopActivityRotation(client);
    const adventuresStopped = client.commands?.get('dungeon')?.stopAdventures();
    const voiceXpStopped = stopVoiceXp();
    for (const manager of activePlayers.values()) {
        try {
            manager.destroy?.({ deleteMessage: true });
        } catch (error) {
            console.error('Erro ao encerrar soundpad:', error);
        }
    }
    let queueShutdownTimer;
    const gracePeriod = new Promise((resolve) => {
        queueShutdownTimer = setTimeout(() => resolve(null), 8_000);
    });
    const results = await Promise.race([
        Promise.allSettled([adventuresStopped, ...[...guildQueues.keys()].map(stopCustomQueue)]), gracePeriod,
    ]);
    clearTimeout(queueShutdownTimer);
    if (!results) console.error('O encerramento das partidas e filas de música excedeu o tempo de espera.');
    results?.forEach((result) => {
        if (result.status === 'rejected') console.error('Erro ao encerrar partida ou fila de música:', result.reason);
    });
    try {
        closeLavalink(client);
    } catch (error) {
        console.error('Erro ao encerrar a conexão com o Lavalink:', error);
    }
    const audioServiceStopped = stopManagedLavalink(audioService);
    try {
        await client.destroy();
    } catch (error) {
        console.error('Erro ao encerrar o cliente Discord:', error);
    }
    await Promise.all([voiceXpStopped, audioServiceStopped]);
    await mongoose.disconnect().catch((error) => console.error('Erro ao desconectar MongoDB:', error));
}

function startAudioService() {
    if (shuttingDown) return;
    const service = startManagedLavalink();
    audioService = service;
    if (!service) return;
    const startedAt = Date.now();
    service.once('close', (code) => {
        if (shuttingDown || audioService !== service || code === 0) return;
        if (Date.now() - startedAt >= 60_000) audioRestartDelay = 5_000;
        audioRestartTimer = setTimeout(() => {
            try {
                startAudioService();
            } catch (error) {
                console.error('Erro ao iniciar novamente o serviço de áudio:', error);
            }
        }, audioRestartDelay);
        audioRestartTimer.unref();
        audioRestartDelay = Math.min(audioRestartDelay * 2, 60_000);
    });
}

async function start() {
    try {
        if (!process.env.MONGO_URI) throw new Error('Variável de ambiente ausente: MONGO_URI');
        await loadCommands(client);
        await loadEvents(client);
        if (shuttingDown) return;
        initLavalink(client, { onReady: () => recoverLavalinkQueues(client) });
        startAudioService();
        await connectMongo();
        if (shuttingDown) {
            await mongoose.disconnect();
            return;
        }
        registerRuntimeErrorSources({ databaseConnection: mongoose.connection });
        await migrateGlobalProfiles(mongoose.connection);
        if (shuttingDown) return;
        await loginWithRetry(client, token, {
            signal: startupAbortController.signal,
            onRetry: (error, retry) => writeErrorLog('RECOVERED_ERROR', [
                `Falha temporária ao conectar ao Discord. Tentativa ${retry.attempt}; nova tentativa em ${retry.delay / 1_000}s.`,
                error,
            ]),
        });
    } catch (error) {
        if (shuttingDown) return;
        reportCriticalError('Falha ao iniciar o bot:', error);
        process.exitCode = 1;
        await shutdown();
    }
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
if (process.connected) process.once('disconnect', shutdown);

start();
