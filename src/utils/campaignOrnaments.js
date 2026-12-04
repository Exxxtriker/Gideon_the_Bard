const { createCanvas, Path2D } = require('@napi-rs/canvas');

const pageBackgrounds = new Map();
const PAPER = {
    pergaminho: 'M44 42 Q147 52 222 40 T410 43 Q619 48 842 38 L858 64 Q845 283 860 487 T853 822 L856 1084 Q659 1095 494 1083 '
        + 'T193 1090 Q151 1082 118 1087 L109 1078 L101 1089 Q75 1086 48 1091 L37 1064 Q46 970 44 930 L54 920 L44 915 '
        + 'Q48 815 40 705 Q53 495 39 317 Q49 172 44 42 Z',
    procurado: 'M46 28 L130 35 L206 28 L314 33 L405 25 L493 32 L597 28 L691 37 L796 29 L856 35 L849 139 L859 219 L850 306 '
        + 'L856 418 L851 493 L838 506 L850 505 L847 564 L854 670 L848 815 L862 901 L852 1001 L859 1083 L785 1090 L657 1085 L562 1095 L423 1086 '
        + 'L328 1093 L228 1084 L163 1090 L148 1078 L151 1091 L126 1093 L39 1087 L43 973 L33 852 L43 740 L36 632 L42 525 L32 423 L41 287 L37 145 Z',
};

function fill(ctx, shape, color) {
    ctx.fillStyle = color;
    ctx.fill(new Path2D(shape));
}

function stroke(ctx, shape, color, width = 1) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke(new Path2D(shape));
}

function dot(ctx, x, y, size, color) {
    ctx.beginPath();
    ctx.arc(x, y, size, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
}

function rectangle(ctx, x, y, width, height, radius) {
    const result = new Path2D();
    result.roundRect(x, y, width, height, radius);
    return result;
}

function drawTexture(ctx, width, height) {
    let seed = 2738691;
    const next = () => {
        seed = (seed * 16_807) % 2_147_483_647;
        return seed / 2_147_483_647;
    };
    for (let index = 0; index < 12_000; index += 1) {
        const x = next() * width;
        const y = next() * height;
        const chance = next();
        ctx.fillStyle = chance < 0.63 ? '#6843231c' : '#fffbdf52';
        if (chance < 0.04) ctx.fillStyle = '#6640243c';
        ctx.fillRect(x, y, 1 + (next() * (index % 9 ? 2.2 : 9)), 0.45 + next() * 1.45);
    }

    const stains = [
        [25, 155, 180], [864, 330, 145], [68, 835, 150], [829, 1003, 175],
        [276, 1095, 158], [704, 42, 128], [222, 615, 148], [701, 796, 120],
    ];
    for (const [x, y, radius] of stains) {
        const stain = ctx.createRadialGradient(x, y, 4, x, y, radius);
        stain.addColorStop(0, '#713b2380');
        stain.addColorStop(0.57, '#98633436');
        stain.addColorStop(1, '#98633400');
        ctx.fillStyle = stain;
        ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }

    for (let index = 0; index < 1_400; index += 1) {
        const x = next() * width;
        const y = next() * height;
        const nearEdge = Math.min(x, width - x, y, height - y) < 135;
        const size = 0.6 + next() * (nearEdge ? 4 : 1.8);
        dot(ctx, x, y, size, nearEdge ? '#69381931' : '#8d542318');
    }
}

function borderCorner(ctx, x, y, xDirection, yDirection, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(xDirection, yDirection);
    stroke(ctx, 'M2 114 V22 Q2 2 22 2 H150 M11 87 V25 Q11 11 27 11 H91', color, 1.4);
    stroke(ctx, 'M14 65 C21 48 45 51 50 34 C56 17 70 15 88 19 M16 69 C27 71 39 64 40 54', color, 1.1);
    fill(ctx, 'M19 44 C21 31 26 26 39 24 C37 37 32 43 19 44 Z M34 62 C49 60 57 51 60 42 C48 43 39 50 34 62 Z', color);
    fill(ctx, 'M54 27 C66 27 71 22 76 14 C64 14 58 19 54 27 Z M16 81 L21 86 L16 91 L11 86 Z', color);
    dot(ctx, 112, 2, 2.5, color);
    dot(ctx, 124, 2, 1.6, color);
    ctx.restore();
}

function foldEdges(ctx) {
    const top = ctx.createLinearGradient(0, 41, 0, 70);
    top.addColorStop(0, '#592b1d9e');
    top.addColorStop(0.44, '#c2935975');
    top.addColorStop(1, '#f8e4a800');
    ctx.fillStyle = top;
    ctx.fillRect(35, 37, 830, 30);
    const bottom = ctx.createLinearGradient(0, 1048, 0, 1092);
    bottom.addColorStop(0, '#e6b85e00');
    bottom.addColorStop(0.74, '#a16e485b');
    bottom.addColorStop(1, '#523020b0');
    ctx.fillStyle = bottom;
    ctx.fillRect(32, 1048, 835, 44);
}

function drawPaperWear(ctx, sheet) {
    ctx.save();
    ctx.strokeStyle = '#783d248c';
    ctx.shadowColor = '#7b4529b0';
    ctx.shadowBlur = 18;
    ctx.lineWidth = 9;
    ctx.stroke(sheet);
    ctx.restore();

    for (const y of [371, 788]) {
        const fold = ctx.createLinearGradient(0, y - 13, 0, y + 15);
        fold.addColorStop(0, '#75422300');
        fold.addColorStop(0.45, '#75422330');
        fold.addColorStop(0.52, '#6a361f43');
        fold.addColorStop(0.61, '#fff3ca65');
        fold.addColorStop(1, '#fff3ca00');
        ctx.fillStyle = fold;
        ctx.fillRect(0, y - 13, ctx.canvas.width, 28);
    }
}

function drawCover(ctx) {
    const cover = ctx.createLinearGradient(8, 0, 899, 0);
    cover.addColorStop(0, '#1c1728');
    cover.addColorStop(0.07, '#644a56');
    cover.addColorStop(0.5, '#372c48');
    cover.addColorStop(1, '#241e32');
    ctx.fillStyle = cover;
    ctx.fill(rectangle(ctx, 14, 10, 872, 1110, 31));
    ctx.strokeStyle = '#b08a63';
    ctx.lineWidth = 1.5;
    ctx.stroke(rectangle(ctx, 22, 18, 855, 1095, 27));
    for (let y = 38; y <= 1085; y += 12) {
        stroke(ctx, `M31 ${y} l5 5 M867 ${y} l-5 5`, '#d7b180a0', 1.3);
    }

    ctx.fillStyle = '#c8a874';
    ctx.fill(rectangle(ctx, 57, 54, 790, 1050, 20));
    ctx.fillStyle = '#a88254';
    ctx.fill(rectangle(ctx, 60, 56, 776, 1041, 18));
    stroke(ctx, 'M84 1094 Q336 1100 798 1094 M872 83 V1046', '#dab98a8c', 1.15);
    stroke(ctx, 'M78 1098 Q376 1105 809 1098 M876 94 V1042', '#d5ad7877', 0.75);
    for (const [x, y] of [[47, 42], [852, 42], [47, 1080], [852, 1080]]) {
        stroke(ctx, `M${x} ${y - 10} l7 10 -7 10 -7 -10 Z`, '#d6af79b0', 1.1);
        dot(ctx, x, y, 2, '#e6c288');
    }
}

function drawBookmark(ctx) {
    const cloth = ctx.createLinearGradient(715, 0, 776, 0);
    cloth.addColorStop(0, '#2b233d');
    cloth.addColorStop(0.44, '#70577d');
    cloth.addColorStop(1, '#372940');
    const shape = 'M714 33 H778 V151 L746 130 L714 151 Z';
    fill(ctx, 'M720 36 H784 V160 L748 138 L720 159 Z', '#482c2c48');
    fill(ctx, shape, cloth);
    stroke(ctx, 'M721 39 V137 L746 121 L771 137 V38', '#d9bd82a0', 1);
    fill(ctx, 'M746 65 L752 79 L766 85 L752 90 L746 104 L740 90 L727 85 L740 79 Z', '#e9cb88');
    dot(ctx, 746, 85, 4, '#855f70');
    stroke(ctx, 'M726 112 H766 M731 117 H761 M733 54 Q746 43 759 54', '#dab47ba6', 1);
    stroke(ctx, 'M726 41 V126 M766 41 V126', '#cca66b9e', 0.8);
}

function drawWantedTacks(ctx) {
    for (const [x, y] of [[92, 49], [807, 47]]) {
        dot(ctx, x + 2, y + 4, 9, '#4c2a23b0');
        dot(ctx, x, y, 7, '#936540');
        dot(ctx, x - 1.5, y - 1.8, 3.2, '#ddba7f');
        stroke(ctx, `M${x - 3} ${y + 2} l5 -5`, '#603a24', 1);
    }
}

function drawScrollEngraving(ctx) {
    const rule = '#8e4c3280';
    stroke(ctx, 'M76 166 V960 M824 166 V960 M223 76 H677 M223 1054 H677', rule, 0.9);
    stroke(ctx, 'M235 82 H665 M235 1048 H665', '#a6643e55', 0.8);
    for (const x of [76, 824]) {
        for (const y of [303, 562, 821]) {
            fill(ctx, `M${x} ${y - 6} l3 6 -3 6 -3 -6 Z`, rule);
        }
    }

    ctx.save();
    ctx.translate(450, 755);
    const watermark = '#99573224';
    stroke(ctx, 'M0 -68 A68 68 0 1 1 0 68 A68 68 0 1 1 0 -68 Z', watermark, 1.3);
    stroke(ctx, 'M0 -55 A55 55 0 1 1 0 55 A55 55 0 1 1 0 -55 Z', watermark, 0.9);
    stroke(
        ctx,
        'M0 -82 L12 -15 L57 -57 L16 -12 L82 0 L16 12 L57 57 L12 16 L0 82 L-12 16 L-57 57 L-16 12 L-82 0 L-16 -12 L-57 -57 L-12 -15 Z',
        watermark,
        1.2,
    );
    stroke(ctx, 'M0 -39 L8 -8 L39 0 L8 8 L0 39 L-8 8 L-39 0 L-8 -8 Z', watermark, 1.1);
    ctx.restore();

    stroke(ctx, 'M130 970 H642 M130 974 H253 M519 974 H642', '#89503668', 1);
}

function drawDiaryEngraving(ctx) {
    const rule = '#67476457';
    stroke(ctx, 'M83 174 V984 M90 174 V984 M816 174 V984', rule, 0.9);
    stroke(ctx, 'M84 87 Q84 72 99 71 H676 M799 71 Q816 71 816 89 V174', '#9a744f88', 1);
    stroke(ctx, 'M108 970 H792 M108 974 H752', rule, 0.9);
    stroke(ctx, 'M108 1038 H394 M506 1038 H792 M132 1043 H380 M520 1043 H768', '#86614c80', 0.9);
    stroke(ctx, 'M404 1038 Q421 1019 442 1037 Q420 1049 404 1038 Z M496 1038 Q479 1019 458 1037 Q480 1049 496 1038 Z', rule, 1.2);
    fill(ctx, 'M450 1030 L456 1038 L450 1046 L444 1038 Z', '#67476496');

    ctx.save();
    ctx.translate(711, 890);
    ctx.rotate(0.18);
    const watermark = '#62466a28';
    stroke(ctx, 'M-29 59 Q11 0 42 -69 Q-28 -54 -25 13 L-13 22 M-24 14 Q0 7 21 -11 Q37 -32 42 -69', watermark, 1.6);
    stroke(ctx, 'M-20 1 L-25 -20 M-9 -13 L-13 -35 M4 -35 L3 -49 M-10 -6 L19 -14 M4 -26 L29 -30 M17 -47 L36 -51', watermark, 1.1);
    ctx.restore();
}

function drawBackground(ctx, theme, kind, width, height) {
    if (kind === 'diario') drawCover(ctx);

    const paper = ctx.createRadialGradient(395, 465, 65, 455, 515, 696);
    paper.addColorStop(0, theme.paper);
    paper.addColorStop(0.67, theme.paper);
    paper.addColorStop(0.89, kind === 'diario' ? '#cab182' : '#ca9d65');
    paper.addColorStop(1, theme.edge);
    const sheet = kind === 'diario' ? rectangle(ctx, 62, 36, 772, 1053, 21) : new Path2D(PAPER[kind]);
    ctx.save();
    if (kind === 'diario') {
        ctx.shadowColor = '#0e0b11b3';
        ctx.shadowBlur = 21;
        ctx.shadowOffsetY = 8;
    }
    ctx.fillStyle = paper;
    ctx.fill(sheet);
    ctx.restore();

    ctx.save();
    ctx.clip(sheet);
    drawTexture(ctx, width, height);
    drawPaperWear(ctx, sheet);
    if (kind === 'pergaminho') foldEdges(ctx);
    ctx.restore();
    ctx.strokeStyle = '#72472c89';
    ctx.lineWidth = 1.4;
    ctx.stroke(sheet);

    const frame = kind === 'diario' ? [74, 59, 752, 1008] : [62, 63, 776, 1004];
    ctx.strokeStyle = kind === 'procurado' ? '#763d2b' : '#9e7243a0';
    ctx.lineWidth = kind === 'procurado' ? 2.5 : 1;
    ctx.stroke(rectangle(ctx, ...frame, kind === 'diario' ? 13 : 3));
    if (kind === 'diario') {
        drawDiaryEngraving(ctx);
        drawBookmark(ctx);
        for (let y = 176; y < 1050; y += 68) {
            stroke(ctx, `M60 ${y} q11 7 14 -5`, '#836248', 2.1);
            dot(ctx, 73, y - 3, 1.6, '#513b35');
        }
    } else if (kind === 'procurado') drawWantedTacks(ctx);
    else {
        drawScrollEngraving(ctx);
        borderCorner(ctx, 65, 66, 1, 1, '#8e4c32bc');
        borderCorner(ctx, 835, 66, -1, 1, '#8e4c32bc');
        borderCorner(ctx, 65, 1063, 1, -1, '#8e4c32bc');
        borderCorner(ctx, 835, 1063, -1, -1, '#8e4c32bc');
    }
}

function campaignBackground(theme, kind, width, height) {
    if (!pageBackgrounds.has(kind)) {
        const canvas = createCanvas(width, height);
        drawBackground(canvas.getContext('2d'), theme, kind, width, height);
        pageBackgrounds.set(kind, canvas);
    }
    return pageBackgrounds.get(kind);
}

function printDivider(ctx, y, color, kind) {
    if (kind === 'diario') {
        stroke(ctx, `M108 ${y} H422 M478 ${y} H792`, color, 1.2);
        stroke(ctx, `M108 ${y + 4} H408 M492 ${y + 4} H792`, '#a5805966');
        stroke(ctx, `M424 ${y} q13 -11 26 0 q13 11 26 0 M424 ${y} q13 11 26 0 q13 -11 26 0`, color, 1.3);
        dot(ctx, 450, y, 3.2, color);
        return;
    }
    ctx.save();
    ctx.translate(450, y);
    stroke(ctx, 'M-342 0 H-31 M31 0 H342', color, kind === 'procurado' ? 2 : 1.4);
    if (kind === 'procurado') stroke(ctx, 'M-342 5 H-42 M42 5 H342', color, 0.75);
    else stroke(ctx, 'M-335 5 H-67 Q-53 5 -43 9 M335 5 H67 Q53 5 43 9', color, 0.85);
    fill(ctx, 'M0 -8 L15 0 L0 8 L-15 0 Z M-24 -3 L-20 0 L-24 3 L-28 0 Z M24 -3 L28 0 L24 3 L20 0 Z', color);
    ctx.restore();
}

function drawWaxSeal(ctx, color) {
    ctx.save();
    ctx.translate(735, 1008);
    ctx.rotate(-0.16);
    const ribbon = ctx.createLinearGradient(-36, 0, 33, 32);
    ribbon.addColorStop(0, '#4c2635');
    ribbon.addColorStop(0.55, color);
    ribbon.addColorStop(1, '#51252f');
    fill(ctx, 'M-34 -9 H28 L24 65 L9 55 L-5 67 L-7 28 L-26 62 L-38 54 Z', ribbon);
    stroke(ctx, 'M23 17 L20 57 M-27 21 L-34 52', '#e6b37b91', 1);

    ctx.shadowColor = '#3f251977';
    ctx.shadowOffsetY = 5;
    ctx.shadowBlur = 6;
    const wax = ctx.createRadialGradient(-15, -21, 1, 6, 10, 52);
    wax.addColorStop(0, '#cc7356');
    wax.addColorStop(0.48, color);
    wax.addColorStop(1, '#4b212b');
    fill(ctx, 'M-43 -10 Q-46 -31 -22 -39 Q1 -48 24 -38 Q42 -34 43 -12 Q51 3 41 26 Q30 43 9 43 Q-13 47 -33 36 Q-47 25 -43 -10 Z', wax);
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    stroke(ctx, 'M0 -32 A32 32 0 1 1 0 32 A32 32 0 1 1 0 -32 Z', '#e2a471a5', 1.6);
    stroke(ctx, 'M0 -26 A26 26 0 1 1 0 26 A26 26 0 1 1 0 -26 Z', '#4f2a34', 1.8);
    fill(ctx, 'M0 -17 L5 -6 L17 0 L5 5 L0 17 L-5 5 L-17 0 L-5 -6 Z', '#f4c587');
    for (const [x, y] of [[-17, -16], [16, -16], [17, 16], [-16, 16]]) dot(ctx, x, y, 1.5, '#edbc8b');
    ctx.restore();
}

function drawPictureFrame(ctx, x, y, width, height, theme) {
    ctx.strokeStyle = '#523424';
    ctx.lineWidth = 5;
    ctx.strokeRect(x - 8, y - 8, width + 16, height + 16);
    ctx.strokeStyle = '#d5ad6a';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x - 4, y - 4, width + 8, height + 8);
    for (const [cx, cy] of [[x, y], [x + width, y], [x, y + height], [x + width, y + height]]) {
        ctx.save();
        ctx.translate(cx, cy);
        fill(ctx, 'M0 -10 L10 0 L0 10 L-10 0 Z', theme.accent);
        dot(ctx, 0, 0, 2, '#e8ca8b');
        ctx.restore();
    }
}

function rewardPlaque(ctx) {
    const metal = ctx.createLinearGradient(0, 543, 0, 660);
    metal.addColorStop(0, '#a77e45b8');
    metal.addColorStop(0.33, '#ecd198ed');
    metal.addColorStop(1, '#c98e56c4');
    const plaque = 'M119 574 L154 543 H746 L781 574 V629 L746 660 H154 L119 629 Z';
    fill(ctx, plaque, metal);
    stroke(ctx, plaque, '#85492f', 1.6);
    stroke(ctx, 'M139 578 L161 551 H739 L761 578 V625 L739 652 H161 L139 625 Z', '#7a4f36b8', 1);
    for (const x of [164, 736]) {
        dot(ctx, x + 1, 602, 4.3, '#6f4e31');
        dot(ctx, x, 600.5, 3, '#eacc87');
    }
}

module.exports = {
    campaignBackground,
    drawPictureFrame,
    drawWaxSeal,
    printDivider,
    rewardPlaque,
};
