const { createCanvas, Path2D } = require('@napi-rs/canvas');

const ARTWORK = {
    '⚔': {
        metal: [
            'M9 8 L18 11 L43 35 L47 31 L50 34 L44 40 L54 49 L56 49 L58 53 L54 57 L50 56 L50 53 L40 44 L34 50 L31 47 L35 43 L11 18 Z',
            'M55 8 L53 18 L29 43 L33 47 L30 50 L24 44 L14 53 L14 56 L10 57 L6 53 L8 49 L10 49 L20 40 L14 34 L17 31 L21 35 L46 11 Z',
        ],
        cuts: ['M13 12 L38 38 M51 12 L26 38 M43 46 L48 51 M21 46 L16 51'],
        gleam: ['M27 9 L32 2 L37 9 L32 13 Z'],
    },
    '🛡': {
        metal: ['M32 5 Q43 12 54 13 L51 34 Q48 47 32 58 Q16 47 13 34 L10 13 Q21 12 32 5 Z'],
        shade: ['M32 12 Q43 17 47 18 L44 34 Q41 44 32 50 Q23 44 20 34 L17 18 Q25 16 32 12 Z'],
        gleam: ['M32 18 L36 26 L44 29 L36 32 L32 43 L28 32 L20 29 L28 26 Z'],
        cuts: ['M11 30 L16 33 M53 30 L48 33'],
    },
    '🐉': {
        metal: [
            'M34 36 Q28 18 6 6 Q11 14 7 19 Q13 18 15 29 Q20 25 24 35 Q27 33 34 40 Z',
            [
                'M33 40 Q26 31 36 21 L42 17 L39 12 L46 14 L48 8 L51 17 L57 20 L61 23 L57 27 L51 26 L48 30 L52 32',
                'L47 33 L43 28 Q35 33 40 40 L49 40 L53 36 L56 37 L53 43 L42 45 Q48 56 39 60 L47 57 L50 58 L45 62',
                'L34 63 L33 59 Q39 55 34 49 Q25 57 16 54 Q7 51 9 42 L6 43 L9 35 L15 41 L12 40 Q11 47 17 48 Q26 50 33 40 Z',
            ].join(' '),
        ],
        patina: ['M9 11 Q25 22 33 37 Q26 30 24 33 Q20 25 16 27 Q13 19 10 19 Z', 'M36 44 Q37 51 35 55 L39 57 Q44 51 39 44 Z'],
        cuts: ['M11 12 Q17 20 16 26 M12 12 Q25 24 25 32 M39 21 L44 19 M48 23 L51 22 M55 24 L58 24'],
        gleam: ['M46 19 L50 20 L47 22 Z', 'M19 50 Q27 49 32 44 Q27 52 19 52 Z'],
    },
    '🧙': {
        metal: [
            'M10 44 Q19 41 21 35 L29 18 L39 7 L51 8 L42 15 L39 34 Q43 41 54 45 Q58 50 46 52 Q30 56 13 52 Q5 51 10 44 Z',
        ],
        shade: ['M21 35 Q30 39 40 33 L43 39 Q31 46 18 41 Z'],
        gleam: [
            'M31 35 L35 38 L32 42 L28 39 Z',
            'M15 13 L17 19 L23 21 L17 23 L15 29 L13 23 L7 21 L13 19 Z',
            'M53 23 L55 27 L59 29 L55 31 L53 35 L51 31 L47 29 L51 27 Z',
        ],
        cuts: ['M13 47 Q30 52 49 47 M26 30 L32 19'],
    },
    '🏹': {
        metal: [
            'M17 6 Q47 3 53 30 Q55 46 41 58 L37 55 Q49 43 47 30 Q42 12 18 11 L15 13 L12 10 Z',
            'M7 47 L16 37 L18 41 L44 22 L38 20 L54 13 L53 30 L49 25 L21 45 L22 49 Z',
        ],
        cuts: ['M11 45 L17 43 M30 35 L43 25'],
        gleam: ['M15 11 L40 54 L38 55 L13 12 Z'],
    },
    '👑': {
        metal: [
            'M9 20 L22 31 L32 13 L42 31 L55 20 L50 44 Q32 49 14 44 Z',
            'M14 47 Q32 52 50 47 L48 54 Q32 58 16 54 Z',
            'M32 4 L37 9 L32 14 L27 9 Z M8 12 L12 17 L8 22 L4 17 Z M56 12 L60 17 L56 22 L52 17 Z',
        ],
        shade: ['M32 25 L39 35 L32 43 L25 35 Z', 'M18 35 L22 39 L18 42 L15 39 Z M46 35 L49 39 L46 42 L42 39 Z'],
        gleam: ['M32 29 L36 35 L32 40 L28 35 Z'],
        cuts: ['M20 52 Q32 54 44 52'],
    },
    '🎲': {
        metal: ['M32 2 L58 17 L58 45 L32 61 L6 45 L6 17 Z'],
        patina: [
            'M32 10 L58 17 L53 45 Z',
            'M11 45 L32 53 L32 61 L6 45 Z',
            'M53 45 L58 45 L32 61 L32 53 Z',
            'M6 17 L11 45 L6 45 Z',
        ],
        gleam: ['M32 3 L32 10 L7 17 Z', 'M33 4 L56 17 L35 11 Z', 'M30 13 L12 44 L14 44 Z', 'M13 46 L50 46 L32 53 Z'],
        cuts: ['M32 2 V10 L6 17 L11 45 L32 10 L53 45 L11 45 L32 53 L53 45 L58 17 L32 10 M32 53 V61'],
        engraving: [
            'M22 32 Q23 27 27 27 Q32 27 32 31 Q32 34 28 36 L23 40 H32',
            'M44 33 Q44 27 40 27 Q36 27 36 34 Q36 40 40 40 Q44 40 44 33 Z',
        ],
    },
    '🪕': {
        metal: [
            'M31 33 L49 11 L47 9 L53 3 Q59 1 60 8 L56 15 L53 14 L36 37 Q38 47 28 55 Q17 64 8 54 Q-1 44 8 35 Q17 26 25 31 Z',
            'M50 8 L44 7 L43 10 L49 11 Z M56 11 L61 13 L62 10 L58 8 Z',
        ],
        shade: ['M12 44 A8 8 0 1 0 28 44 A8 8 0 1 0 12 44 Z'],
        gleam: ['M12 54 L13 51 L25 42 L27 44 L17 54 Z', 'M9 23 L11 16 L16 13 L16 16 L12 18 L11 25 Z'],
        cuts: ['M13 49 L55 7 M16 52 L57 9 M19 57 Q32 53 34 43'],
    },
};
const galleryCache = new Map();

function fillPaths(ctx, paths, color) {
    ctx.fillStyle = color;
    for (const path of paths) ctx.fill(new Path2D(path));
}

function drawProfileCrest(ctx, crest, x, y, size, accent) {
    const artwork = ARTWORK[Array.from(crest || '')[0]] || ARTWORK['⚔'];
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size / 100, size / 100);

    const frame = new Path2D('M50 1 L81 12 L97 34 L97 62 L79 84 L50 99 L21 84 L3 62 L3 34 L19 12 Z');
    const enamel = ctx.createRadialGradient(35, 29, 3, 50, 50, 52);
    enamel.addColorStop(0, accent);
    enamel.addColorStop(1, '#17131c');
    ctx.fillStyle = enamel;
    ctx.fill(frame);
    ctx.strokeStyle = '#bd944e';
    ctx.lineWidth = 2;
    ctx.stroke(frame);
    const inner = new Path2D('M50 7 L77 17 L90 36 L90 60 L75 80 L50 92 L25 80 L10 60 L10 36 L23 17 Z');
    ctx.strokeStyle = '#eed59a70';
    ctx.lineWidth = 1;
    ctx.stroke(inner);

    fillPaths(ctx, [
        'M50 8 L54 12 L50 16 L46 12 Z',
        'M50 85 L54 89 L50 93 L46 89 Z',
        'M11 46 L15 50 L11 54 L7 50 Z',
        'M89 46 L93 50 L89 54 L85 50 Z',
    ], '#ead094');

    if (artwork === ARTWORK['🎲']) {
        ctx.translate(50, 50);
        ctx.scale(1.08, 1.08);
        ctx.translate(-32, -31.5);
    } else {
        ctx.translate(23, 22);
        ctx.scale(0.84, 0.84);
    }
    const gold = ctx.createLinearGradient(13, 8, 45, 58);
    gold.addColorStop(0, '#fff0c4');
    gold.addColorStop(0.47, '#e3bf6c');
    gold.addColorStop(1, '#ae773d');
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#221622';
    ctx.lineWidth = 2.5;
    for (const path of artwork.metal) ctx.stroke(new Path2D(path));
    fillPaths(ctx, artwork.metal, gold);
    fillPaths(ctx, artwork.patina || [], '#a66d39');
    fillPaths(ctx, artwork.shade || [], '#382437');
    fillPaths(ctx, artwork.gleam || [], '#fff0c4');
    ctx.strokeStyle = '#523221';
    ctx.lineWidth = 1.45;
    for (const path of artwork.cuts || []) ctx.stroke(new Path2D(path));
    if (artwork.engraving) {
        ctx.strokeStyle = '#432c22';
        ctx.lineWidth = 2.55;
        for (const path of artwork.engraving) ctx.stroke(new Path2D(path));
    }
    ctx.restore();
}

function renderCrestGallery(options, accent) {
    if (galleryCache.has(accent)) return galleryCache.get(accent);
    const canvas = createCanvas(768, 364);
    const ctx = canvas.getContext('2d');
    const background = ctx.createLinearGradient(0, 0, 768, 364);
    background.addColorStop(0, '#28202d');
    background.addColorStop(1, '#17141e');
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, 768, 364);
    ctx.font = '600 26px Georgia, serif';
    ctx.textAlign = 'center';
    for (const [index, option] of options.entries()) {
        const x = 105 + (index % 4) * 186;
        const y = 25 + Math.floor(index / 4) * 174;
        drawProfileCrest(ctx, option.value, x - 56, y, 112, accent);
        ctx.fillStyle = '#fae7be';
        ctx.fillText(option.name, x, y + 145);
    }
    const buffer = canvas.toBuffer('image/png');
    galleryCache.set(accent, buffer);
    if (galleryCache.size > 12) galleryCache.delete(galleryCache.keys().next().value);
    return buffer;
}

module.exports = { drawProfileCrest, renderCrestGallery };
