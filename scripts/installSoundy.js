const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');

const filename = 'soundy-plugin-2.0.0.jar';
const url = `https://github.com/lpaiu-cs/soundy-plugin/releases/download/v2.0.0/${filename}`;
const digest = 'a727e0e805ea039a93332d018362423b8a425de9cd18911bc2fca57c9fac326d';
const folder = path.resolve(__dirname, '../.runtime-tmp/lavalink/plugins');
const target = path.join(folder, filename);

function verified(data) {
    return createHash('sha256').update(data).digest('hex') === digest;
}

async function installSoundy(signal) {
    try {
        if (verified(await fs.readFile(target))) return;
    } catch (error) {
        if (error.code !== 'ENOENT') throw error;
    }
    const timeout = AbortSignal.timeout(20_000);
    const response = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    if (!response.ok) throw new Error(`Download do Soundy falhou (HTTP ${response.status}).`);
    const data = Buffer.from(await response.arrayBuffer());
    if (!verified(data)) throw new Error('SHA-256 do Soundy inválido.');
    await fs.mkdir(folder, { recursive: true });
    const temp = `${target}.${randomUUID()}.tmp`;
    try {
        await fs.writeFile(temp, data, { flag: 'wx' });
        await fs.rename(temp, target);
    } finally {
        await fs.rm(temp, { force: true });
    }
}

if (require.main === module) {
    installSoundy().catch((error) => {
        console.error(error.message);
        process.exitCode = 1;
    });
}

module.exports = { installSoundy };
