const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { randomUUID } = require('node:crypto');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');
const runtime = path.join(root, '.runtime-tmp', 'lavalink');
const envFile = path.join(root, '.env');

function saveToken(token) {
    let source = fs.readFileSync(envFile, 'utf8');
    const newline = source.includes('\r\n') ? '\r\n' : '\n';
    const settings = { YOUTUBE_OAUTH_ENABLED: 'true', YOUTUBE_OAUTH_REFRESH_TOKEN: token };
    Object.entries(settings).forEach(([key, value]) => {
        const line = `${key}=${value}`;
        const existing = new RegExp(`^[ \\t]*(?:export[ \\t]+)?${key}[ \\t]*=[^\\r\\n]*(?=\\r?$)`, 'gm');
        if (existing.test(source)) source = source.replace(existing, line);
        else source += `${source.endsWith('\n') ? '' : newline}${line}${newline}`;
    });
    fs.writeFileSync(envFile, source);
}

function authorize() {
    const java = path.join(runtime, 'java', 'bin', 'java.exe');
    const jar = path.join(runtime, 'Lavalink.jar');
    if (![java, jar, envFile].every((file) => fs.existsSync(file))) {
        throw new Error('Prepare o runtime portátil do Lavalink e o .env antes de vincular a conta.');
    }
    const env = Object.fromEntries(['SystemRoot', 'PATH', 'TEMP', 'TMP', 'USERPROFILE']
        .filter((key) => process.env[key]).map((key) => [key, process.env[key]]));
    const child = spawn(java, [
        '-Xms64m', '-Xmx384m', '-jar', jar,
        `--spring.config.additional-location=${pathToFileURL(path.join(root, 'lavalink', 'application.yml')).href}`,
        '--plugins.youtube.oauth.skipInitialization=false',
        '--logging.level.dev.lavalink.youtube.http.YoutubeOauth2Handler=INFO',
    ], {
        cwd: runtime,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
            ...env,
            SERVER_ADDRESS: '127.0.0.1',
            SERVER_PORT: '0',
            LAVALINK_SERVER_PASSWORD: randomUUID(),
            YOUTUBE_OAUTH_ENABLED: 'true',
        },
    });
    const output = [child.stdout, child.stderr].map((input) => createInterface({ input }));
    let finished = false;
    let timeout;
    const finish = (error) => {
        if (finished) return;
        finished = true;
        clearTimeout(timeout);
        output.forEach((stream) => stream.close());
        child.kill();
        if (error) {
            console.error(error);
            process.exitCode = 1;
        }
    };
    timeout = setTimeout(() => finish('O tempo para autorizar expirou. Execute o comando novamente.'), 240_000);
    child.once('error', () => finish('Não foi possível iniciar a autorização do Lavalink.'));
    child.once('exit', () => finish('O Lavalink encerrou antes de concluir a autorização.'));
    process.once('SIGINT', () => finish('Autorização cancelada.'));
    output.forEach((stream) => stream.on('line', (line) => {
        const device = line.match(/OAUTH INTEGRATION: .*go to (https:\/\/\S+) and enter code ([A-Z0-9-]+)/i);
        if (device && /^https:\/\/(?:www\.)?(?:google\.com\/device|youtube\.com\/activate)$/i.test(device[1])) {
            console.log(`Abra ${device[1]} e informe o código ${device[2]}.`);
        }
        const token = line.match(/OAUTH INTEGRATION: Token retrieved successfully.*\(([\w./~-]+)\)\s*$/)?.[1];
        if (token) {
            try {
                saveToken(token);
                console.log('Conta vinculada. O token foi salvo no .env.');
                finish();
            } catch {
                finish('Não foi possível gravar o token no .env.');
            }
        } else if (/OAuth integration has been canceled|Unhandled OAuth2 error/i.test(line)) {
            finish('O YouTube recusou ou encerrou a autorização.');
        }
    }));
}

try {
    authorize();
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
