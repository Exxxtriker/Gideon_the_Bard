const { createCanvas, loadImage } = require('@napi-rs/canvas');
const { FONTS } = require('./canvasFonts');
const { drawProfileCrest } = require('./profileCrests');

const WIDTH = 960;
const HEIGHT = 600;
const GOLD = '#e9c988';
const IVORY = '#fff3d9';
const MUTED = '#cec0a9';
const avatars = new Map();

function getAvatar(user) {
    const url = user.displayAvatarURL?.({ size: 128, extension: 'png', forceStatic: true });
    if (!/^https:\/\/cdn\.discordapp\.com\//i.test(url || '')) return null;
    const current = avatars.get(url);
    if (current && current.expiresAt > Date.now()) return current.image;
    const image = fetch(url, { signal: AbortSignal.timeout(900), redirect: 'error' })
        .then(async (response) => {
            if (!response.ok) return null;
            return loadImage(Buffer.from(await response.arrayBuffer()));
        })
        .catch(() => null);
    avatars.delete(url);
    avatars.set(url, { image, expiresAt: Date.now() + 300_000 });
    if (avatars.size > 100) avatars.delete(avatars.keys().next().value);
    image.then((result) => {
        if (!result && avatars.get(url)?.image === image) avatars.delete(url);
    });
    return image;
}

function label(ctx, text, x, y, {
    size = 25, family = 'sans', weight = 400, italic = false, color = IVORY, width = 800,
} = {}) {
    ctx.font = [italic ? 'italic' : 'normal', weight, `${size}px`, FONTS[family]].join(' ');
    ctx.fillStyle = color;
    let visible = String(text);
    if (ctx.measureText(visible).width > width) {
        const symbols = Array.from(visible);
        while (symbols.length && ctx.measureText(`${symbols.join('')}…`).width > width) symbols.pop();
        visible = `${symbols.join('')}…`;
    }
    ctx.fillText(visible, x, y);
}

function line(ctx, x1, y1, x2, y2, color) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = color;
    ctx.stroke();
}

function diamond(ctx, x, y, radius, color) {
    ctx.beginPath();
    ctx.moveTo(x, y - radius);
    ctx.lineTo(x + radius, y);
    ctx.lineTo(x, y + radius);
    ctx.lineTo(x - radius, y);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
}

function rounded(ctx, x, y, width, height, radius, color) {
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, radius);
    ctx.fillStyle = color;
    ctx.fill();
}

function drawBackground(ctx, accent) {
    const gradient = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
    gradient.addColorStop(0, '#1f1624');
    gradient.addColorStop(1, '#101019');
    rounded(ctx, 0, 0, WIDTH, HEIGHT, 28, gradient);

    const glow = ctx.createRadialGradient(150, 130, 10, 150, 130, 560);
    glow.addColorStop(0, `${accent}90`);
    glow.addColorStop(1, `${accent}00`);
    rounded(ctx, 0, 0, WIDTH, HEIGHT, 28, glow);
    ctx.strokeStyle = '#a7844e';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(13, 13, WIDTH - 26, HEIGHT - 26, 19);
    ctx.stroke();
    ctx.strokeStyle = '#d9b97743';
    ctx.beginPath();
    ctx.roundRect(22, 22, WIDTH - 44, HEIGHT - 44, 12);
    ctx.stroke();
    for (const [x, y] of [[37, 37], [923, 37], [37, 563], [923, 563]]) diamond(ctx, x, y, 6, GOLD);
    ctx.lineWidth = 1;
}

function drawAvatar(ctx, avatar, name, accent) {
    const x = 118;
    const y = 134;
    ctx.beginPath();
    ctx.arc(x, y, 59, 0, Math.PI * 2);
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, 52, 0, Math.PI * 2);
    ctx.clip();
    if (avatar) ctx.drawImage(avatar, x - 52, y - 52, 104, 104);
    else {
        ctx.fillStyle = accent;
        ctx.fillRect(x - 52, y - 52, 104, 104);
        ctx.textAlign = 'center';
        label(ctx, Array.from(name)[0]?.toUpperCase() || 'G', x, y + 15, { size: 45, family: 'serif', weight: 700 });
    }
    ctx.restore();
}

async function renderProfileCard(user, data) {
    const avatar = await getAvatar(user);
    const canvas = createCanvas(WIDTH, HEIGHT);
    const ctx = canvas.getContext('2d');
    const {
        name, title, motto, level, progress, renown, money, accent, crest, emblem, milestone, achievements,
    } = data;
    drawBackground(ctx, accent);
    drawAvatar(ctx, avatar, name, accent);

    label(ctx, 'GIDEON  /  REGISTRO DOS AVENTUREIROS', 200, 90, { size: 21, color: GOLD, weight: 700 });
    label(ctx, name, 197, 147, {
        size: 63, family: 'serif', weight: 700, width: 535,
    });
    label(ctx, title, 201, 184, {
        size: 30, family: 'serif', weight: 500, color: GOLD, width: 531,
    });
    drawProfileCrest(ctx, crest, 752, 57, 148, accent);
    label(ctx, `“${motto}”`, 64, 239, {
        size: 27, family: 'serif', italic: true, color: MUTED, width: 824,
    });
    line(ctx, 64, 265, 896, 265, '#a7844e75');

    label(ctx, `NÍVEL ${level}`, 64, 305, { size: 26, weight: 700 });
    ctx.textAlign = 'right';
    label(ctx, progress.text, 896, 305, { size: 23, color: MUTED, width: 500 });
    ctx.textAlign = 'left';
    rounded(ctx, 64, 322, 832, 16, 8, '#f0c78924');
    if (progress.ratio > 0) {
        const fill = ctx.createLinearGradient(64, 322, 896, 322);
        fill.addColorStop(0, accent);
        fill.addColorStop(1, '#f4cb73');
        rounded(ctx, 64, 322, Math.max(3, 832 * progress.ratio), 16, 8, fill);
    }
    label(ctx, milestone, 64, 379, { size: 23, color: GOLD, width: 832 });

    rounded(ctx, 64, 405, 832, 78, 12, '#f3d69a0f');
    diamond(ctx, 95, 445, 9, GOLD);
    label(ctx, 'EMBLEMA EM DESTAQUE', 120, 435, { size: 16, color: MUTED, weight: 700 });
    label(ctx, emblem, 120, 466, {
        size: 34, family: 'serif', weight: 700, width: 558,
    });
    line(ctx, 704, 419, 704, 469, '#d9b97743');
    ctx.textAlign = 'center';
    label(ctx, 'CONQUISTAS', 800, 435, { size: 16, color: MUTED, weight: 700 });
    label(ctx, achievements, 800, 466, {
        size: 34, family: 'serif', weight: 700, color: GOLD, width: 168,
    });
    ctx.textAlign = 'left';
    line(ctx, 480, 508, 480, 555, '#d9b97743');
    label(ctx, 'TESOURO', 65, 530, { size: 17, color: MUTED, weight: 700 });
    label(ctx, `${money} moedas`, 65, 561, {
        size: 32, family: 'serif', weight: 700, width: 384,
    });
    label(ctx, 'RENOME', 516, 530, { size: 17, color: MUTED, weight: 700 });
    label(ctx, `${renown} pontos`, 516, 561, {
        size: 32, family: 'serif', weight: 700, width: 380,
    });
    return canvas.encode('png');
}

module.exports = { renderProfileCard };
