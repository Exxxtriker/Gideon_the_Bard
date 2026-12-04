const { createCanvas, Path2D } = require('@napi-rs/canvas');
const { FONTS } = require('./canvasFonts');
const {
    campaignBackground, drawPictureFrame, drawWaxSeal, printDivider, rewardPlaque,
} = require('./campaignOrnaments');

const WIDTH = 900;
const HEIGHT = 1130;
const CONTENT_WIDTH = 684;
const X = 108;
const LINE_HEIGHT = 34;
const MAX_PAGES = 6;

const THEMES = {
    pergaminho: {
        paper: '#f1dba4', edge: '#c48d4d', ink: '#392316', accent: '#793332', rule: '#9c673c', label: 'PERGAMINHO',
    },
    procurado: {
        paper: '#edd2a0', edge: '#bd8247', ink: '#312018', accent: '#75271f', rule: '#925536', label: 'PROCURADO',
    },
    diario: {
        paper: '#f1e4bc', edge: '#bca276', ink: '#28243b', accent: '#4c4166', rule: '#8f7857', label: 'DIÁRIO DE CAMPANHA',
    },
};

function write(ctx, text, x, y, {
    size = 30, weight = 400, italic = false, align = 'left', color, width,
} = {}) {
    ctx.font = [italic ? 'italic' : 'normal', weight, `${size}px`, FONTS.serif].join(' ');
    ctx.textAlign = align;
    ctx.fillStyle = color;
    if (width) ctx.fillText(text, x, y, width);
    else ctx.fillText(text, x, y);
}

function wrap(ctx, value, width, size = 28, weight = 400) {
    ctx.font = [weight, `${size}px`, FONTS.serif].join(' ');
    return value.split('\n').flatMap((paragraph) => {
        if (!paragraph.trim()) return [''];
        const lines = [];
        let current = '';
        for (const word of paragraph.trim().split(/\s+/u)) {
            const combined = current ? [current, word].join(' ') : word;
            if (ctx.measureText(combined).width <= width) current = combined;
            else {
                if (current) lines.push(current);
                current = word;
                if (ctx.measureText(word).width > width) {
                    current = '';
                    for (const character of word) {
                        if (current && ctx.measureText(current + character).width > width) {
                            lines.push(current);
                            current = '';
                        }
                        current += character;
                    }
                }
            }
        }
        if (current) lines.push(current);
        return lines;
    });
}

function imageCover(ctx, image, x, y, width, height) {
    const scale = Math.max(width / image.width, height / image.height);
    const w = image.width * scale;
    const h = image.height * scale;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, width, height);
    ctx.clip();
    ctx.drawImage(image, x + (width - w) / 2, y + (height - h) / 2, w, h);
    ctx.restore();
}

function drawIllustration(ctx, image, kind, theme) {
    const wanted = kind === 'procurado';
    const width = wanted ? 315 : 672;
    const height = wanted ? 264 : 206;
    const x = (WIDTH - width) / 2;
    const y = wanted ? 255 : 308;
    ctx.fillStyle = '#b98c57';
    ctx.fillRect(x, y, width, height);
    if (image) imageCover(ctx, image, x, y, width, height);
    else {
        ctx.save();
        ctx.translate(x + width / 2, y + height / 2);
        ctx.beginPath();
        ctx.rect(-width / 2, -height / 2, width, height);
        ctx.clip();
        ctx.strokeStyle = '#60422f55';
        for (let yOffset = -130; yOffset < 200; yOffset += 8) {
            ctx.beginPath();
            ctx.moveTo(-width / 2, yOffset);
            ctx.lineTo(width / 2, yOffset - 95);
            ctx.stroke();
        }
        ctx.fillStyle = '#6a4830';
        ctx.fill(new Path2D('M-102 91 Q-88 47 -42 28 Q-58 4 -54 -26 Q-47 -77 0 -85 Q46 -76 54 -26 Q58 5 42 28 Q88 47 102 91 Z'));
        ctx.fillStyle = '#b98c57';
        ctx.fill(new Path2D('M-27 -31 Q-24 -48 0 -52 Q21 -46 23 -31 Q0 -38 -27 -31 Z M-29 85 L-19 65 H19 L29 85 Z'));
        ctx.strokeStyle = '#c39d6b99';
        ctx.lineWidth = 1.5;
        ctx.stroke(new Path2D([
            'M-44 -17 Q-43 -55 -16 -70 M-42 -6 Q-38 22 -27 31 M-14 23 Q0 31 14 23',
            'M30 31 Q41 17 44 -10 M-81 73 Q-67 50 -42 40 L-24 56 M81 73 Q65 50 42 40 L24 56',
            'M-64 79 L-53 65 M-57 83 L-44 69 M57 83 L44 69 M64 79 L53 65',
        ].join(' ')));
        ctx.restore();
    }
    drawPictureFrame(ctx, x, y, width, height, theme);
}

function drawReward(ctx, value, theme) {
    rewardPlaque(ctx);
    const center = WIDTH / 2;
    const availableWidth = 540;
    const options = {
        align: 'center', color: theme.ink, weight: 700, width: availableWidth,
    };
    const reward = value.replace(/\s+/gu, ' ').trim();
    const compact = wrap(ctx, reward, availableWidth, 48, 700).length === 1;
    const lines = compact ? [reward] : wrap(ctx, reward, availableWidth, 30, 700);

    ctx.save();
    ctx.textBaseline = 'middle';
    write(ctx, 'RECOMPENSA', center, 569, { ...options, size: 24, color: theme.accent });
    if (lines.length === 2) {
        write(ctx, lines[0], center, 596, { ...options, size: 30 });
        write(ctx, lines[1], center, 623, { ...options, size: 30 });
    } else {
        write(ctx, reward, center, 606, { ...options, size: compact ? 48 : 33 });
    }
    ctx.restore();
}

function drawWanted(ctx, data, theme, page, pages) {
    const centerText = { align: 'center', color: theme.ink, width: 690 };
    write(ctx, theme.label, WIDTH / 2, 143, {
        ...centerText, size: 87, weight: 800, color: theme.accent,
    });
    write(ctx, data.name, WIDTH / 2, 209, { ...centerText, size: 58, weight: 700 });
    if (page === 0) {
        drawIllustration(ctx, data.image, data.kind, theme);
        if (data.extra) drawReward(ctx, data.extra, theme);
        printDivider(ctx, data.extra ? 679 : 552, theme.rule, data.kind);
    }
    const headingY = data.extra ? 716 : 594;
    write(ctx, 'MOTIVO DA PROCURA', X, page === 0 ? headingY : 302, {
        size: 22, weight: 700, color: theme.accent,
    });
    if (pages > 1) write(ctx, [page + 1, pages].join('/'), WIDTH - X, 1056, { size: 20, align: 'right', color: theme.rule });
}

function drawLetter(ctx, data, theme, page, pages) {
    const diary = data.kind === 'diario';
    write(ctx, theme.label, diary ? X : X + 28, 120, { size: 26, weight: 700, color: theme.accent });
    const title = data.title || (diary ? 'Memórias de aventura' : `À atenção de ${data.name}`);
    write(ctx, title, X, 205, {
        size: 65, weight: 700, color: theme.ink, width: CONTENT_WIDTH,
    });
    let person = diary ? `Por ${data.name}` : '';
    if (!diary && data.title) person = `Para ${data.name}`;
    if (person) {
        write(ctx, person, X, 253, {
            size: 29, italic: true, color: theme.accent, width: CONTENT_WIDTH,
        });
    }
    printDivider(ctx, 276, theme.rule, data.kind);
    if (data.image && page === 0) drawIllustration(ctx, data.image, data.kind, theme);

    const last = page === pages - 1;
    if (last && !diary) drawWaxSeal(ctx, theme.accent);
    if (last && data.extra) {
        write(ctx, data.extra, diary ? X : X + 22, 1001, {
            size: 30, italic: true, color: theme.accent, width: 560,
        });
    }
    if (pages > 1) write(ctx, [page + 1, pages].join('/'), WIDTH - X, 1064, { size: 20, align: 'right', color: theme.rule });
}

function layout(data) {
    if (data.kind === 'procurado') return data.extra ? [753, 353] : [643, 353];
    return data.image ? [568, 331] : [331, 331];
}

async function renderCampaignDocument(data) {
    const theme = THEMES[data.kind];
    if (!theme) throw new Error('Formato de documento desconhecido.');
    const lines = wrap(createCanvas(1, 1).getContext('2d'), data.text, CONTENT_WIDTH);
    const [firstY, nextY] = layout(data);
    const lastY = data.kind === 'procurado' ? 1025 : 959;
    const pageCapacity = (position) => Math.floor((lastY - position) / LINE_HEIGHT) + 1;
    const pages = [lines.splice(0, pageCapacity(firstY))];
    while (lines.length && pages.length < MAX_PAGES) pages.push(lines.splice(0, pageCapacity(nextY)));
    if (lines.length) throw Object.assign(new Error('Documento longo demais.'), { code: 'DOCUMENT_PAGES_LIMIT' });

    return Promise.all(pages.map((pageLines, page) => {
        const canvas = createCanvas(WIDTH, HEIGHT);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(campaignBackground(theme, data.kind, WIDTH, HEIGHT), 0, 0);
        if (data.kind === 'procurado') drawWanted(ctx, data, theme, page, pages.length);
        else drawLetter(ctx, data, theme, page, pages.length);
        const start = page === 0 ? firstY : nextY;
        if (data.kind === 'diario') {
            ctx.strokeStyle = '#8f785730';
            ctx.lineWidth = 0.8;
            for (let y = start + 8; y < 975; y += LINE_HEIGHT) {
                ctx.beginPath();
                ctx.moveTo(X, y);
                ctx.lineTo(WIDTH - X, y);
                ctx.stroke();
            }
        }
        pageLines.forEach((line, index) => {
            write(ctx, line, X, start + index * LINE_HEIGHT, { size: 28, color: theme.ink });
        });
        return canvas.encode('png');
    }));
}

module.exports = { renderCampaignDocument };
