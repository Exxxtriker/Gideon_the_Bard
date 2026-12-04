const IMAGE_LIMIT = 4 * 1024 * 1024;
const PIXEL_LIMIT = 10_000_000;
const IMAGE_HOSTS = new Set(['cdn.discordapp.com', 'media.discordapp.net']);
const PNG_HEADER = Buffer.from('89504e470d0a1a0a', 'hex');
const JPEG_FRAME_TYPES = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

function documentImageSources(attachment) {
    if (!attachment || attachment.size > IMAGE_LIMIT) return [];

    return [...new Set([attachment.url, attachment.proxyURL])].flatMap((candidate) => {
        if (!URL.canParse(candidate)) return [];
        const url = new URL(candidate);
        const accepted = url.protocol === 'https:' && IMAGE_HOSTS.has(url.hostname)
            && !url.username && !url.password && !url.port
            && /^\/(?:ephemeral-)?attachments\/\d+\/\d+\/[^/]+$/u.test(url.pathname);
        return accepted ? [url] : [];
    });
}

function jpegDimensions(buffer) {
    let offset = 2;
    while (offset < buffer.length && buffer[offset] === 0xff) {
        while (buffer[offset] === 0xff) offset += 1;
        const marker = buffer[offset];
        offset += 1;
        if (marker === 0xda || marker === 0xd9 || offset + 2 > buffer.length) break;
        const length = buffer.readUInt16BE(offset);
        if (length < 2 || offset + length > buffer.length) break;
        if (JPEG_FRAME_TYPES.has(marker) && length >= 8) {
            return [buffer.readUInt16BE(offset + 5), buffer.readUInt16BE(offset + 3)];
        }
        offset += length;
    }
    return [];
}

/* eslint-disable no-bitwise -- O cabeçalho WebP comprime as dimensões em campos de 14 bits. */
function webpDimensions(buffer) {
    const chunk = buffer.toString('ascii', 12, 16);
    if (chunk === 'VP8X' && buffer.length >= 30) {
        return [buffer.readUIntLE(24, 3) + 1, buffer.readUIntLE(27, 3) + 1];
    }
    if (chunk === 'VP8L' && buffer.length >= 25 && buffer[20] === 0x2f) {
        const packed = buffer.readUInt32LE(21);
        return [(packed & 0x3fff) + 1, ((packed >>> 14) & 0x3fff) + 1];
    }
    if (chunk === 'VP8 ' && buffer.length >= 30 && buffer.readUIntBE(23, 3) === 0x9d012a) {
        return [buffer.readUInt16LE(26) & 0x3fff, buffer.readUInt16LE(28) & 0x3fff];
    }
    return [];
}

/* eslint-enable no-bitwise */

function imageDimensions(buffer) {
    if (buffer.length >= 24 && buffer.subarray(0, 8).equals(PNG_HEADER)
        && buffer.toString('ascii', 12, 16) === 'IHDR') {
        return [buffer.readUInt32BE(16), buffer.readUInt32BE(20)];
    }
    if (buffer[0] === 0xff && buffer[1] === 0xd8) return jpegDimensions(buffer);
    if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return webpDimensions(buffer);
    return [];
}

function pngWithoutProvenance(buffer) {
    if (!buffer.subarray(0, 8).equals(PNG_HEADER)) return buffer;

    const chunks = [PNG_HEADER];
    let offset = PNG_HEADER.length;
    let removed = false;
    while (offset + 12 <= buffer.length) {
        const length = buffer.readUInt32BE(offset);
        const end = offset + 12 + length;
        if (end > buffer.length) break;
        const type = buffer.toString('ascii', offset + 4, offset + 8);
        if (type === 'caBX') removed = true;
        else chunks.push(buffer.subarray(offset, end));
        if (type === 'IEND' && length === 0) return removed ? Buffer.concat(chunks) : buffer;
        offset = end;
    }
    throw new Error('Arquivo PNG incompleto.');
}

async function readImage(url) {
    const response = await fetch(url, { signal: AbortSignal.timeout(5_000), redirect: 'error' });
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > IMAGE_LIMIT) {
        await response.body?.cancel();
        throw new Error('Falha ao baixar o anexo.');
    }

    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
        size += chunk.length;
        if (size > IMAGE_LIMIT) throw new Error('A imagem excede o limite de 4 MB.');
        chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks, size);
    const [width, height] = imageDimensions(bytes);
    if (!width || !height || width * height > PIXEL_LIMIT) {
        throw new Error('Formato de imagem inválido ou dimensões acima do limite.');
    }
    const { loadImage } = require('@napi-rs/canvas');
    const withoutProvenance = pngWithoutProvenance(bytes);
    const image = await loadImage(bytes).catch((error) => {
        // O Canvas pode rejeitar PNGs com metadados de procedência C2PA.
        if (withoutProvenance === bytes) throw error;
        return loadImage(withoutProvenance);
    });
    if (!image.width || !image.height || image.width * image.height > PIXEL_LIMIT) throw new Error('Dimensões inválidas.');
    return image;
}

async function fetchDocumentImage(sources) {
    let failure;
    for (const source of sources) {
        try {
            return await readImage(source); // eslint-disable-line no-await-in-loop
        } catch (error) {
            failure = error;
        }
    }
    throw failure || new Error('Endereço de anexo inválido.');
}

module.exports = { documentImageSources, fetchDocumentImage };
