const path = require('node:path');
const { GlobalFonts } = require('@napi-rs/canvas');

const fontDirectory = path.join(__dirname, '..', 'assets', 'fonts', 'alegreya');
GlobalFonts.registerFromPath(path.join(fontDirectory, 'Alegreya[wght].ttf'));
GlobalFonts.registerFromPath(path.join(fontDirectory, 'Alegreya-Italic[wght].ttf'));

const FONTS = {
    serif: '"Alegreya", "Georgia", serif',
    sans: '"Segoe UI", "Liberation Sans", sans-serif',
};

module.exports = { FONTS };
