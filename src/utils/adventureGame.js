const { randomInt } = require('node:crypto');

const CLASSES = Object.freeze({
    warrior: {
        name: 'Guerreiro',
        hp: 40,
        attack: 5,
        skill: 'Golpe de Escudo',
        skillEmoji: '1583561736164745348',
        technique: { name: 'Provocar', cooldown: 2, emoji: '1583561739364999370' },
        icon: '<a:aventure_guerreiro:1583480671047917678>',
    },
    cleric: {
        name: 'Clérigo',
        hp: 36,
        attack: 4,
        skill: 'Luz Sagrada',
        skillEmoji: '1583561742531956756',
        technique: { name: 'Cura Restauradora', cooldown: 4, emoji: '1583561745237016688' },
        icon: '<a:aventure_clerigo:1583480672553664534>',
    },
    mage: {
        name: 'Mago',
        hp: 32,
        attack: 5,
        skill: 'Rajada Arcana',
        skillEmoji: '1583561747657134242',
        technique: { name: 'Explosão Arcana', cooldown: 3, emoji: '1583561750408728826' },
        icon: '<a:aventure_mago:1583480674348826926>',
    },
});

const DUNGEON_FLOORS = [
    {
        name: 'Portão em Ruínas',
        icon: '🗝️',
        color: 0x8b7354,
        atmosphere: 'As grades quebradas dão passagem aos vigias da entrada.',
        enemies: [
            { name: 'Batedor Goblin', icon: '<a:goblin:1412869170411999415>' },
            { name: 'Lobo da Névoa', icon: '<:aventure_lobo_nevoa:1583486076243153058>' },
            { name: 'Bandido da Lanterna', icon: '<:dungeon_bandido:1583560936055251054>' },
        ],
    },
    {
        name: 'Ossuário Submerso',
        icon: '🦴',
        color: 0x587b70,
        atmosphere: 'A água cobre as lápides e esconde o que se move no chão.',
        enemies: [
            { name: 'Sentinela Esquelética', icon: '<a:aventure_sentinela:1583486081641222324>' },
            { name: 'Aranha da Cripta', icon: '<a:aventure_aranha_cripta:1583486083323265125>' },
            { name: 'Limo da Cisterna', icon: '<:dungeon_limo:1583560938722693241>' },
        ],
    },
    {
        name: 'Forja Enterrada',
        icon: '⚒️',
        color: 0xab6342,
        atmosphere: 'As brasas ainda ardem sob as bigornas.',
        enemies: [
            { name: 'Orc da Garganta', icon: '<a:aventure_orc_garganta:1583486087907508225>' },
            { name: 'Gárgula de Pedra', icon: '<:aventure_gargula:1583486089677504533>' },
            { name: 'Salamandra da Forja', icon: '<:dungeon_salamandra:1583560941772083250>' },
        ],
    },
    {
        name: 'Capela Profanada',
        icon: '🕯️',
        color: 0x806298,
        atmosphere: 'Velas negras iluminam os bancos partidos da capela.',
        enemies: [
            { name: 'Cultista das Cinzas', icon: '<:aventure_cultista:1583486091309228143>' },
            { name: 'Cavaleiro Oco', icon: '<a:aventure_cavaleiro_oco:1583486093914017802>' },
            { name: 'Espectro do Altar', icon: '<:dungeon_espectro:1583560944280408266>' },
        ],
    },
    {
        name: 'Câmara do Trono',
        icon: '👑',
        color: 0xa84451,
        atmosphere: 'O chefe guarda a última saída da masmorra.',
        enemies: [
            { name: 'Hidra do Abismo', icon: '<:dungeon_hidra:1583559614228865215>' },
            { name: 'Rei Lich', icon: '<:dungeon_rei_lich:1583559617286373560>' },
            { name: 'Demônio de Marfim', icon: '<:dungeon_demonio:1583559620784562206>' },
            { name: 'Guardião da Cripta', icon: '<:aventure_guardiao_cripta:1583486095583215717>' },
            { name: 'Dragão de Obsidiana', icon: '<:aventure_dragao_obsidiana:1583486096858423479>' },
        ],
    },
];
const ENEMY_SPECIALS = {
    'Batedor Goblin': [{
        name: 'Areia nos Olhos', cooldown: 2, damage: -1, curse: 4,
    }],
    'Lobo da Névoa': [{
        name: 'Mordida Rasgante', cooldown: 2, damage: 3, expose: 3,
    }],
    'Sentinela Esquelética': [{
        name: 'Muralha de Ossos', cooldown: 3, damage: -2, shield: 7,
    }],
    'Aranha da Cripta': [{
        name: 'Peçonha da Cripta', cooldown: 2, damage: 1, poison: 3,
    }],
    'Orc da Garganta': [{ name: 'Machadada Brutal', cooldown: 3, damage: 5 }],
    'Gárgula de Pedra': [{
        name: 'Asas de Granito', cooldown: 3, damage: -1, scope: 'all', shield: 4,
    }],
    'Cultista das Cinzas': [{
        name: 'Maldição das Cinzas', cooldown: 3, damage: -2, scope: 'all', curse: 3,
    }],
    'Cavaleiro Oco': [{
        name: 'Corte Duplo', cooldown: 3, damage: 2, scope: 'pair',
    }],
    'Bandido da Lanterna': [{
        name: 'Óleo em Chamas', cooldown: 3, damage: 1, expose: 2,
    }],
    'Limo da Cisterna': [{
        name: 'Respingos Corrosivos', cooldown: 3, damage: -2, scope: 'pair', poison: 2,
    }],
    'Salamandra da Forja': [{
        name: 'Língua de Brasa', cooldown: 3, damage: 1, pierce: 2,
    }],
    'Espectro do Altar': [{
        name: 'Toque Sepulcral', cooldown: 3, damage: 0, curse: 3, expose: 2,
    }],
    'Hidra do Abismo': [
        {
            name: 'Névoa Venenosa', cooldown: 2, damage: -1, scope: 'all', poison: 3,
        },
        {
            name: 'Bote das Serpentes', cooldown: 2, damage: 2, scope: 'pair', expose: 2,
        },
    ],
    'Rei Lich': [
        {
            name: 'Réquiem dos Mortos', cooldown: 2, damage: -1, scope: 'all', curse: 4,
        },
        {
            name: 'Prisão Glacial', cooldown: 2, damage: 2, pierce: 2, shield: 6,
        },
    ],
    'Demônio de Marfim': [
        {
            name: 'Investida de Marfim', cooldown: 2, damage: 4, pierce: 3,
        },
        {
            name: 'Marca do Inferno', cooldown: 2, damage: 0, scope: 'all', expose: 3,
        },
    ],
    'Guardião da Cripta': [
        {
            name: 'Terremoto da Cripta', cooldown: 2, damage: 1, scope: 'all',
        },
        {
            name: 'Prisão de Pedra', cooldown: 2, damage: 3, shield: 8, expose: 4,
        },
    ],
    'Dragão de Obsidiana': [
        {
            name: 'Sopro de Obsidiana', cooldown: 2, damage: 2, scope: 'all',
        },
        {
            name: 'Cauda Serrilhada', cooldown: 2, damage: 3, scope: 'pair', pierce: 2,
        },
    ],
};

const BOONS = [
    { id: 'heal', name: 'Fogueira', description: 'Recupera 12 PV de cada herói de pé.' },
    { id: 'power', name: 'Lâmina Rúnica', description: '+2 de dano por ataque até o fim da partida.' },
    { id: 'armor', name: 'Pele de Carvalho', description: 'Reduz em 1 o dano recebido até o fim da partida.' },
    { id: 'heart', name: 'Coração de Pedra', description: '+5 PV máximos e atuais para cada herói de pé.' },
];
const REWARD = 350;
const REST_HEAL = 4;
const REVIVAL_COST = 120;
const REVIVAL_CHANCE = 20;
const REVIVAL_CONFIRMATION_MS = 30_000;
const COUNTER_DAMAGE = 6;
const OPENING_DAMAGE = 4;

const DIFFICULTIES = [
    {
        name: 'Normal', health: 0, damage: 0, renown: 40, relicChance: 12,
    },
    {
        name: 'Média', health: 2, damage: 1, renown: 65, relicChance: 16,
    },
    {
        name: 'Difícil', health: 6, damage: 2, renown: 100, relicChance: 20,
    },
];

const ENEMY_TRAITS = [
    { name: 'Blindado', defense: 2 },
    { name: 'Feroz', damage: 1 },
    { name: 'Veloz', initiative: 3 },
    { name: 'Vulnerável', defense: -1 },
];

function lootItem(name, emoji, rarity, effect, amount, price, cleanses = false) {
    const effectText = {
        heal: `Até ${amount} PV para você ou um aliado.`,
        rune: `+${amount} de dano no próximo ataque.`,
        ward: `Absorve até ${amount} de dano no próximo golpe recebido.`,
    }[effect];
    const description = cleanses ? `${effectText} Remove peçonha e maldição.` : effectText;
    return {
        name, emoji, rarity, effect, amount, price, cleanses, description,
    };
}

const ADVENTURE_ITEMS = Object.freeze({
    potion: lootItem('Poção de Cura', '<:dungeon_potion:1583562468263862460>', 'Comum', 'heal', 14, 90),
    rune: lootItem('Runa de Impacto', '<:dungeon_rune:1583562471002874127>', 'Incomum', 'rune', 8, 85),
    ward: lootItem('Talismã de Proteção', '<:dungeon_ward:1583562473498214480>', 'Incomum', 'ward', 8, 100),
    goblin_wrap: lootItem('Atadura do Batedor', '<:dungeon_goblin_wrap:1583562476190965780>', 'Comum', 'heal', 9),
    wolf_fang: lootItem('Presa da Névoa', '<:dungeon_wolf_fang:1583562478627979406>', 'Comum', 'rune', 6),
    bone_plate: lootItem('Placa de Osso', '<:dungeon_bone_plate:1583562481278918697>', 'Incomum', 'ward', 10),
    spider_venom: lootItem('Frasco de Peçonha', '<:dungeon_spider_venom:1583562485355782335>', 'Incomum', 'rune', 9),
    orc_tonic: lootItem('Tônico da Garganta', '<:dungeon_orc_tonic:1583562487478091978>', 'Raro', 'heal', 18),
    gargoyle_shard: lootItem('Fragmento de Granito', '<:dungeon_gargoyle_shard:1583562490195873852>', 'Raro', 'ward', 12),
    cultist_ash: lootItem('Cinzas Consagradas', '<:dungeon_cultist_ash:1583562492842483764>', 'Épico', 'heal', 18, null, true),
    hollow_steel: lootItem('Aço do Cavaleiro Oco', '<:dungeon_hollow_steel:1583562496755634408>', 'Épico', 'rune', 12),
    lantern_oil: lootItem('Óleo da Lanterna', '<:dungeon_lantern_oil:1583562499352166511>', 'Comum', 'rune', 6),
    slime_gel: lootItem('Gel da Cisterna', '<:dungeon_slime_gel:1583562501528887379>', 'Incomum', 'heal', 10),
    forge_scale: lootItem('Escama da Forja', '<:dungeon_forge_scale:1583562504129347738>', 'Raro', 'ward', 12),
    altar_shroud: lootItem('Véu do Altar', '<:dungeon_altar_shroud:1583562506893271151>', 'Épico', 'ward', 15),
    hydra_fang: lootItem('Presa Abissal', '<:dungeon_hydra_fang:1583562509393199355>', 'Lendário', 'rune', 18),
    lich_crown: lootItem('Coroa Glacial', '<:dungeon_lich_crown:1583562511758790840>', 'Lendário', 'ward', 20),
    ivory_horn: lootItem('Chifre de Marfim', '<:dungeon_ivory_horn:1583562514220847235>', 'Lendário', 'heal', 24),
    guardian_aegis: lootItem('Égide da Cripta', '<:dungeon_guardian_aegis:1583562517026709554>', 'Lendário', 'ward', 20),
    obsidian_ember: lootItem('Brasa de Obsidiana', '<:dungeon_obsidian_ember:1583562519438434355>', 'Lendário', 'rune', 18),
});

const CAMP_GOODS = Object.freeze(Object.fromEntries(Object.entries(ADVENTURE_ITEMS).filter(([, item]) => item.price)));
const BOSS_RELICS = Object.freeze(Object.keys(ADVENTURE_ITEMS).filter((id) => ADVENTURE_ITEMS[id].rarity === 'Lendário'));
const ENEMY_LOOT = {
    'Batedor Goblin': 'goblin_wrap',
    'Lobo da Névoa': 'wolf_fang',
    'Sentinela Esquelética': 'bone_plate',
    'Aranha da Cripta': 'spider_venom',
    'Orc da Garganta': 'orc_tonic',
    'Gárgula de Pedra': 'gargoyle_shard',
    'Cultista das Cinzas': 'cultist_ash',
    'Cavaleiro Oco': 'hollow_steel',
    'Bandido da Lanterna': 'lantern_oil',
    'Limo da Cisterna': 'slime_gel',
    'Salamandra da Forja': 'forge_scale',
    'Espectro do Altar': 'altar_shroud',
    'Hidra do Abismo': 'hydra_fang',
    'Rei Lich': 'lich_crown',
    'Demônio de Marfim': 'ivory_horn',
    'Guardião da Cripta': 'guardian_aegis',
    'Dragão de Obsidiana': 'obsidian_ember',
};
const LOOT_EMBLEMS = Object.freeze({
    cultist_ash: '<:aventure_cultista:1583486091309228143> Purificador das Cinzas',
    hollow_steel: '<a:aventure_cavaleiro_oco:1583486093914017802> Vencedor do Cavaleiro Oco',
    hydra_fang: '<:dungeon_hidra:1583559614228865215> Flagelo da Hidra',
    lich_crown: '<:dungeon_rei_lich:1583559617286373560> Quebra-Coroas',
    ivory_horn: '<:dungeon_demonio:1583559620784562206> Exorcista de Marfim',
    guardian_aegis: '<:aventure_guardiao_cripta:1583486095583215717> Guardião da Égide',
    obsidian_ember: '<:aventure_dragao_obsidiana:1583486096858423479> Chama de Obsidiana',
});
const SALE_PRICES = Object.freeze({
    Comum: 20, Incomum: 40, Raro: 70, Épico: 120, Lendário: 220,
});
const ORDINARY_RARITIES = ['Comum', 'Incomum', 'Raro', 'Épico'];
const DROP_CHANCE = {
    Comum: 56, Incomum: 48, Raro: 34, Épico: 24,
};

const FLOOR_EVENTS = [
    [
        {
            title: 'O contrapeso do portão',
            icon: '🗝️',
            description: 'A escada de ronda contorna o portão. Sob a grade ficam o cofre do pedágio e a alavanca da passagem de serviço.',
            choices: [
                {
                    id: 'ronda',
                    label: 'Descer pela escada de ronda',
                    detail: 'Sem risco. Cada herói de pé recupera até 3 PV.',
                    success: { heal: 3 },
                },
                {
                    id: 'cofre',
                    label: 'Abrir o cofre do pedágio',
                    detail: '65% de ganhar 45 moedas por herói de pé. Falha: a grade cai e causa até 6 de dano a cada um.',
                    chance: 65,
                    success: { coins: 45 },
                    failure: { harm: 6 },
                },
                {
                    id: 'alavanca',
                    label: 'Forçar a passagem de serviço',
                    detail: '75% de reduzir em 4 os PV iniciais de cada inimigo do Ossuário. Falha: até 4 de dano por herói de pé.',
                    chance: 75,
                    success: { nextBattle: { health: -4 } },
                    failure: { harm: 4 },
                },
            ],
        },
        {
            title: 'A guarita dos desertores',
            icon: '🏮',
            description: 'A última patrulha deixou um lampião aceso. Um fio de cobre liga a porta ao sino de alarme.',
            choices: [
                {
                    id: 'rastro',
                    label: 'Seguir as pegadas dos vigias',
                    detail: 'Sem risco. Cada herói de pé encontra 12 moedas.',
                    success: { coins: 12 },
                },
                {
                    id: 'lampiao',
                    label: 'Drenar o lampião',
                    detail: '75% de obter Óleo da Lanterna. Falha: até 4 de dano por herói de pé.',
                    chance: 75,
                    success: { item: 'lantern_oil' },
                    failure: { harm: 4 },
                },
                {
                    id: 'sino',
                    label: 'Abafar o sino',
                    detail: '65% de reduzir em 1 o dano dos próximos inimigos. Falha: até 4 de dano por herói de pé.',
                    chance: 65,
                    success: { nextBattle: { force: -1 } },
                    failure: { harm: 4 },
                },
            ],
        },
        {
            title: 'A ponte dos corvos',
            icon: '🐦‍⬛',
            description: 'Corvos bicam a bolsa de um mensageiro. As tábuas rangem sobre um fosso de estacas.',
            choices: [
                {
                    id: 'muralha',
                    label: 'Contornar o fosso pela muralha',
                    detail: 'Sem risco. Cada herói de pé recupera até 3 PV.',
                    success: { heal: 3 },
                },
                {
                    id: 'bolsa',
                    label: 'Alcançar a bolsa',
                    detail: '60% de ganhar 50 moedas por herói de pé. Falha: até 6 de dano por herói de pé.',
                    chance: 60,
                    success: { coins: 50 },
                    failure: { harm: 6 },
                },
                {
                    id: 'cordas',
                    label: 'Descer pelas cordas da ponte',
                    detail: '70% de reduzir em 5 os PV iniciais de cada inimigo. Falha: até 5 de dano por herói de pé.',
                    chance: 70,
                    success: { nextBattle: { health: -5 } },
                    failure: { harm: 5 },
                },
            ],
        },
    ],
    [
        {
            title: 'As comportas do Ossuário',
            icon: '🌊',
            description: 'Uma marquise passa sobre a água. A cripta inundada esconde um frasco, e uma roda de pedra controla o escoamento.',
            choices: [
                {
                    id: 'marquise',
                    label: 'Seguir pela marquise',
                    detail: 'Sem risco. Cada herói de pé recupera até 4 PV.',
                    success: { heal: 4 },
                },
                {
                    id: 'mergulho',
                    label: 'Mergulhar na cripta inundada',
                    detail: '70% de encontrar Gel da Cisterna. Falha: ossos submersos causam até 5 de dano por herói de pé.',
                    chance: 70,
                    success: { item: 'slime_gel' },
                    failure: { harm: 5 },
                },
                {
                    id: 'comporta',
                    label: 'Abrir a comporta para a Forja',
                    detail: '65% de reduzir em 1 o dano dos inimigos da Forja. Falha: eles começam com 4 de escudo.',
                    chance: 65,
                    success: { nextBattle: { force: -1 } },
                    failure: { nextBattle: { shield: 4 } },
                },
            ],
        },
        {
            title: 'A barca dos mortos',
            icon: '🛶',
            description: 'Um barco sem remos bate contra o cais. Há moedas entre os dentes dos esqueletos e uma placa solta na proa.',
            choices: [
                {
                    id: 'cais',
                    label: 'Seguir pelas pedras do cais',
                    detail: 'Sem risco. Cada herói de pé recupera até 3 PV.',
                    success: { heal: 3 },
                },
                {
                    id: 'obolo',
                    label: 'Recolher os óbolos',
                    detail: '65% de ganhar 45 moedas por herói de pé. Falha: até 6 de dano por herói de pé.',
                    chance: 65,
                    success: { coins: 45 },
                    failure: { harm: 6 },
                },
                {
                    id: 'proa',
                    label: 'Soltar a placa de osso',
                    detail: '70% de obter Placa de Osso. Falha: até 5 de dano por herói de pé.',
                    chance: 70,
                    success: { item: 'bone_plate' },
                    failure: { harm: 5 },
                },
            ],
        },
        {
            title: 'O coro dos afogados',
            icon: '🐚',
            description: 'Uma cantiga sobe pelos canos do ossuário. Atrás de um crânio, um frasco pulsa no ritmo das vozes.',
            choices: [
                {
                    id: 'cera',
                    label: 'Tapar os ouvidos com cera',
                    detail: 'Sem risco. Cada herói de pé encontra 15 moedas.',
                    success: { coins: 15 },
                },
                {
                    id: 'frasco',
                    label: 'Resgatar o frasco de peçonha',
                    detail: '70% de obter Frasco de Peçonha. Falha: até 5 de dano por herói de pé.',
                    chance: 70,
                    success: { item: 'spider_venom' },
                    failure: { harm: 5 },
                },
                {
                    id: 'canos',
                    label: 'Inundar a Forja pelos canos',
                    detail: '65% de reduzir em 6 os PV iniciais de cada inimigo. Falha: os próximos inimigos recebem 4 de escudo.',
                    chance: 65,
                    success: { nextBattle: { health: -6 } },
                    failure: { nextBattle: { shield: 4 } },
                },
            ],
        },
    ],
    [
        {
            title: 'O canal de escória',
            icon: '⚒️',
            description: 'Há uma ponte de manutenção, um molde ainda quente e uma corrente que despeja escória na escadaria da Capela.',
            choices: [
                {
                    id: 'ponte',
                    label: 'Atravessar pela ponte de manutenção',
                    detail: 'Sem risco. Cada herói de pé recupera até 3 PV.',
                    success: { heal: 3 },
                },
                {
                    id: 'molde',
                    label: 'Retirar a escama do molde',
                    detail: '65% de obter uma Escama da Forja. Falha: o metal quente causa até 7 de dano por herói de pé.',
                    chance: 65,
                    success: { item: 'forge_scale' },
                    failure: { harm: 7 },
                },
                {
                    id: 'canal',
                    label: 'Desviar a escória pela escadaria',
                    detail: '60% de reduzir em 6 os PV iniciais de cada inimigo da Capela. Falha: eles causam +2 de dano.',
                    chance: 60,
                    success: { nextBattle: { health: -6 } },
                    failure: { nextBattle: { force: 2 } },
                },
            ],
        },
        {
            title: 'O martelo sem mestre',
            icon: '🔨',
            description: 'Um martelo golpeia a bigorna sozinho. A cada pancada, uma runa brilha e pepitas saltam para a grelha.',
            choices: [
                {
                    id: 'fole',
                    label: 'Descansar atrás do fole',
                    detail: 'Sem risco. Cada herói de pé recupera até 4 PV.',
                    success: { heal: 4 },
                },
                {
                    id: 'pepitas',
                    label: 'Recolher as pepitas',
                    detail: '60% de ganhar 60 moedas por herói de pé. Falha: até 7 de dano por herói de pé.',
                    chance: 60,
                    success: { coins: 60 },
                    failure: { harm: 7 },
                },
                {
                    id: 'bigorna',
                    label: 'Arrancar a runa da bigorna',
                    detail: '75% de obter Runa de Impacto. Falha: até 5 de dano por herói de pé.',
                    chance: 75,
                    success: { item: 'rune' },
                    failure: { harm: 5 },
                },
            ],
        },
        {
            title: 'O elevador das minas',
            icon: '⛓️',
            description: 'O elevador desce até a Capela. Uma caixa de tônicos balança sobre os trilhos, presa ao freio.',
            choices: [
                {
                    id: 'trilhos',
                    label: 'Seguir pelos trilhos',
                    detail: 'Sem risco. Cada herói de pé encontra 15 moedas.',
                    success: { coins: 15 },
                },
                {
                    id: 'caixa',
                    label: 'Recuperar o tônico',
                    detail: '65% de obter Tônico da Garganta. Falha: até 7 de dano por herói de pé.',
                    chance: 65,
                    success: { item: 'orc_tonic' },
                    failure: { harm: 7 },
                },
                {
                    id: 'freio',
                    label: 'Soltar o freio e surpreender os guardas',
                    detail: '65% de reduzir em 1 o dano dos próximos inimigos. Falha: os próximos inimigos recebem 4 de escudo.',
                    chance: 65,
                    success: { nextBattle: { force: -1 } },
                    failure: { nextBattle: { shield: 4 } },
                },
            ],
        },
    ],
    [
        {
            title: 'O altar sem luz',
            icon: '🕯️',
            description: 'A sacristia oferece abrigo. Um véu pende do altar, e os sinos estão ligados às travas da Câmara do Trono.',
            choices: [
                {
                    id: 'sacristia',
                    label: 'Descansar na sacristia',
                    detail: 'Sem risco. Cada herói de pé recupera até 5 PV.',
                    success: { heal: 5 },
                },
                {
                    id: 'veu',
                    label: 'Tomar o véu do altar',
                    detail: '60% de obter um Véu do Altar. Falha: o selo causa até 8 de dano por herói de pé.',
                    chance: 60,
                    success: { item: 'altar_shroud' },
                    failure: { harm: 8 },
                },
                {
                    id: 'sinos',
                    label: 'Cortar as cordas dos sinos',
                    detail: '65% de reduzir em 1 o dano dos inimigos da Câmara. Falha: eles começam com 5 de escudo.',
                    chance: 65,
                    success: { nextBattle: { force: -1 } },
                    failure: { nextBattle: { shield: 5 } },
                },
            ],
        },
        {
            title: 'O confessionário de cinzas',
            icon: '⚱️',
            description: 'Uma voz oferece um pacto através da grade. No nicho ao lado, um incensário derrama cinzas luminosas.',
            choices: [
                {
                    id: 'silencio',
                    label: 'Fazer um voto de silêncio',
                    detail: 'Sem risco. Cada herói de pé recupera até 4 PV.',
                    success: { heal: 4 },
                },
                {
                    id: 'incenso',
                    label: 'Recolher as cinzas consagradas',
                    detail: '60% de obter Cinzas Consagradas. Falha: até 7 de dano por herói de pé.',
                    chance: 60,
                    success: { item: 'cultist_ash' },
                    failure: { harm: 7 },
                },
                {
                    id: 'pacto',
                    label: 'Oferecer uma lembrança ao confessor',
                    detail: '65% de ganhar 65 moedas por herói de pé. Falha: os próximos inimigos causam +1 de dano.',
                    chance: 65,
                    success: { coins: 65 },
                    failure: { nextBattle: { force: 1 } },
                },
            ],
        },
        {
            title: 'O vitral do cavaleiro',
            icon: '🪟',
            description: 'No chão, o reflexo da espada aponta para uma passagem. A lâmina real está presa entre os cacos.',
            choices: [
                {
                    id: 'claustro',
                    label: 'Descer pelo claustro',
                    detail: 'Sem risco. Cada herói de pé encontra 18 moedas.',
                    success: { coins: 18 },
                },
                {
                    id: 'espada',
                    label: 'Extrair o aço da espada',
                    detail: '65% de obter Aço do Cavaleiro Oco. Falha: até 7 de dano por herói de pé.',
                    chance: 65,
                    success: { item: 'hollow_steel' },
                    failure: { harm: 7 },
                },
                {
                    id: 'reflexo',
                    label: 'Seguir a passagem do reflexo',
                    detail: '70% de reduzir em 5 os PV iniciais de cada inimigo. Falha: os próximos inimigos recebem 4 de escudo.',
                    chance: 70,
                    success: { nextBattle: { health: -5 } },
                    failure: { nextBattle: { shield: 4 } },
                },
            ],
        },
    ],
    [
        {
            title: 'O limiar da Câmara do Trono',
            icon: '👑',
            description: 'O chefe está atrás do trono. O corredor lateral serve de abrigo, e o tesouro e os pilares têm selos visíveis.',
            choices: [
                {
                    id: 'lateral',
                    label: 'Entrar pelo corredor lateral',
                    detail: 'Sem risco. Cada herói de pé recupera até 4 PV antes do chefe.',
                    success: { heal: 4 },
                },
                {
                    id: 'tesouro',
                    label: 'Romper o selo do tesouro',
                    detail: '60% de ganhar 55 moedas por herói de pé. Falha: até 8 de dano em cada um.',
                    chance: 60,
                    success: { coins: 55 },
                    failure: { harm: 8 },
                },
                {
                    id: 'pilares',
                    label: 'Derrubar os pilares sobre os guardas',
                    detail: '65% de reduzir em 7 os PV iniciais de cada inimigo da Câmara. Falha: eles causam +1 de dano.',
                    chance: 65,
                    success: { nextBattle: { health: -7 } },
                    failure: { nextBattle: { force: 1 } },
                },
            ],
        },
        {
            title: 'O banquete petrificado',
            icon: '🍷',
            description: 'Os convidados viraram pedra com as taças na mão. Uma travessa ainda solta vapor ao lado da taça do rei.',
            choices: [
                {
                    id: 'cozinha',
                    label: 'Entrar pelas cozinhas',
                    detail: 'Sem risco. Cada herói de pé recupera até 5 PV.',
                    success: { heal: 5 },
                },
                {
                    id: 'taca',
                    label: 'Recuperar a taça de ouro',
                    detail: '60% de ganhar 70 moedas por herói de pé. Falha: até 8 de dano por herói de pé.',
                    chance: 60,
                    success: { coins: 70 },
                    failure: { harm: 8 },
                },
                {
                    id: 'vapor',
                    label: 'Virar o caldo sobre a guarda',
                    detail: '65% de reduzir em 6 os PV iniciais de cada inimigo. Falha: os próximos inimigos causam +1 de dano.',
                    chance: 65,
                    success: { nextBattle: { health: -6 } },
                    failure: { nextBattle: { force: 1 } },
                },
            ],
        },
        {
            title: 'A coroa das correntes',
            icon: '👑',
            description: 'Uma coroa suspensa alimenta a barreira do trono. Correntes de prata descem até as duas galerias.',
            choices: [
                {
                    id: 'galeria',
                    label: 'Vasculhar a galeria vazia',
                    detail: 'Sem risco. Cada herói de pé encontra 20 moedas.',
                    success: { coins: 20 },
                },
                {
                    id: 'prata',
                    label: 'Cortar os elos de prata',
                    detail: '65% de ganhar 55 moedas por herói de pé. Falha: os próximos inimigos recebem 4 de escudo.',
                    chance: 65,
                    success: { coins: 55 },
                    failure: { nextBattle: { shield: 4 } },
                },
                {
                    id: 'coroa',
                    label: 'Quebrar o vínculo da coroa',
                    detail: '60% de reduzir em 1 o dano dos próximos inimigos. Falha: até 7 de dano por herói de pé.',
                    chance: 60,
                    success: { nextBattle: { force: -1 } },
                    failure: { harm: 7 },
                },
            ],
        },
    ],
];

function createAdventure(users) {
    return {
        leaderId: users[0].id,
        players: users.map(({ id, username }) => ({
            id,
            username,
            classId: null,
            hp: 0,
            maxHp: 0,
            skillUsed: false,
            turnsPlayed: 0,
            techniqueReadyAt: 0,
            guarding: false,
            rune: 0,
            ward: 0,
            inventory: {},
            drops: [],
            emblemDrops: [],
            lootCoins: 0,
        })),
        difficulty: DIFFICULTIES[users.length - 1],
        stage: -1,
        state: 'lobby',
        power: 0,
        armor: 0,
        log: '',
        guaranteedMerchantStage: randomInt(DUNGEON_FLOORS.length - 1),
        floorEvents: FLOOR_EVENTS.map((pool) => pool[randomInt(pool.length)]),
        shrineVisited: false,
        revivalResult: null,
        revivalBalanceNotice: null,
    };
}

function currentTurn(game) {
    return game.state === 'combat' ? game.initiative[game.turn] : null;
}

function techniqueCooldown(hero) {
    return Math.max(0, hero.techniqueReadyAt - hero.turnsPlayed);
}

function getEnemyTarget(game, enemy) {
    return game.players.find(({ id, hp }) => hp > 0 && id === enemy.tauntedBy)
        ?? game.players.find(({ id }) => id === enemy.targetId);
}

function livingPlayers(game) {
    return game.players.filter((hero) => hero.hp > 0);
}

function assignEnemyTargets(game) {
    const targets = livingPlayers(game).sort((first, second) => second.hp - first.hp);
    const threat = new Map(targets.map((hero) => [hero.id, 0]));
    const enemies = game.enemies.filter((enemy) => enemy.hp > 0);
    for (const enemy of enemies) {
        if (threat.has(enemy.targetId)) threat.set(enemy.targetId, threat.get(enemy.targetId) + 1);
    }
    for (const enemy of enemies) {
        if (!threat.has(enemy.targetId)) {
            const target = targets.reduce((lowest, hero) => (threat.get(hero.id) < threat.get(lowest.id) ? hero : lowest));
            enemy.targetId = target.id;
            threat.set(target.id, threat.get(target.id) + 1);
        }
    }
}

function beginFloorCombat(game) {
    const route = game.nextBattle ?? {};
    game.nextBattle = null;
    const heroes = livingPlayers(game);
    const bossStage = game.stage === DUNGEON_FLOORS.length - 1;
    const candidates = [...DUNGEON_FLOORS[game.stage].enemies];
    const reinforcements = bossStage ? [...DUNGEON_FLOORS[game.stage - 1].enemies] : [];
    const baseHp = 29 + game.stage * 4 + game.difficulty.health;

    game.enemies = heroes.map((hero, index) => {
        const boss = bossStage && index === 0;
        const group = bossStage && !boss ? reinforcements : candidates;
        const [template] = group.splice(randomInt(group.length), 1);
        let maxHp = baseHp;
        if (boss) maxHp += 18 + 4 * (game.players.length - 1);
        else if (bossStage) maxHp = Math.round(baseHp * 0.72);
        const variance = Math.max(3, Math.round(maxHp * 0.18));
        maxHp = Math.max(1, maxHp + randomInt(-variance, variance + 1) + (route.health ?? 0));
        const trait = ENEMY_TRAITS[randomInt(ENEMY_TRAITS.length)];
        return {
            ...template,
            index,
            hp: maxHp,
            maxHp,
            targetId: hero.id,
            boss,
            enraged: false,
            opening: false,
            shield: route.shield ?? 0,
            routeForce: route.force ?? 0,
            actions: 0,
            specials: ENEMY_SPECIALS[template.name],
            lootId: ENEMY_LOOT[template.name],
            nextSpecial: 0,
            specialReadyAt: boss ? 2 : randomInt(2, 4),
            trait,
            weakened: false,
        };
    });

    for (const hero of heroes) {
        hero.skillUsed = false;
        hero.interruptUsed = false;
        hero.guarding = false;
        hero.counterGuard = false;
        hero.counterReady = false;
        hero.aiming = false;
        hero.cursed = 0;
        hero.exposed = 0;
        hero.poison = 0;
    }
    game.initiative = [
        ...heroes.map((actor) => ({ side: 'player', actor, roll: randomInt(1, 21) + 1 })),
        ...game.enemies.map((actor) => ({ side: 'enemy', actor, roll: randomInt(1, 21) + (actor.trait.initiative ?? 0) })),
    ].sort((first, second) => second.roll - first.roll);
    game.turn = 0;
    game.round = 1;
    game.selectedEnemy = null;
    game.selectedAlly = null;
    game.state = 'combat';
}

function beginStage(game) {
    game.stage += 1;
    if (game.stage === DUNGEON_FLOORS.length - 1) {
        game.travelEvent = { ...game.floorEvents[game.stage], votes: new Map(), beforeBoss: true };
        game.travelResult = null;
        game.state = 'event';
        return;
    }
    beginFloorCombat(game);
}

function chooseClass(game, userId, classId) {
    const hero = game.players.find(({ id }) => id === userId);
    if (game.state !== 'lobby' || !hero || !Object.hasOwn(CLASSES, classId)) return false;
    hero.classId = classId;
    hero.maxHp = CLASSES[classId].hp;
    hero.hp = hero.maxHp;
    if (game.players.every((player) => player.classId)) beginStage(game);
    return true;
}

function chooseBoon(game, userId, id) {
    if (game.state !== 'loot' || userId !== game.leaderId
        || !game.boons.some((boon) => boon.id === id)) return false;
    if (id === 'power') game.power += 2;
    if (id === 'armor') game.armor += 1;
    for (const hero of livingPlayers(game)) {
        if (id === 'heart') hero.maxHp += 5;
        const heal = { heal: 12, heart: 5 }[id] ?? 0;
        hero.hp = Math.min(hero.maxHp, hero.hp + heal);
    }
    game.log = `O líder escolheu **${game.boons.find((boon) => boon.id === id).name}**.`;
    beginStage(game);
    return true;
}

function addInventoryItem(hero, itemId) {
    hero.inventory[itemId] = (hero.inventory[itemId] ?? 0) + 1;
}

function getCampPurchase(game, userId, itemId) {
    if (game.state !== 'loot' || !game.merchant || !Object.hasOwn(CAMP_GOODS, itemId)) return null;
    const hero = game.players.find(({ id, hp }) => id === userId && hp > 0);
    if (!hero || game.merchant.purchases.has(userId)) return null;
    return { hero, item: CAMP_GOODS[itemId] };
}

function applyCampPurchase(game, userId, itemId) {
    const purchase = getCampPurchase(game, userId, itemId);
    if (!purchase) return false;
    const { hero, item } = purchase;
    addInventoryItem(hero, itemId);
    game.merchant.purchases.add(userId);
    game.log = `<@${userId}> comprou ${item.emoji} **${item.name}** e guardou o item na bolsa.`;
    return true;
}

function selectTarget(game, userId, type, id) {
    const turn = currentTurn(game);
    if (turn?.side !== 'player' || turn.actor.id !== userId) return false;
    if (type === 'enemy' && game.enemies.some((enemy) => String(enemy.index) === id && enemy.hp > 0)) {
        game.selectedEnemy = Number(id);
        return true;
    }
    if (type === 'ally' && livingPlayers(game).some((hero) => hero.id === id)) {
        game.selectedAlly = id;
        return true;
    }
    return false;
}

function getPotionTarget(game, hero) {
    return livingPlayers(game).find(({ id }) => id === game.selectedAlly) ?? hero;
}

function canUseItem(game, hero, itemId) {
    if (!Object.hasOwn(ADVENTURE_ITEMS, itemId) || !hero.inventory[itemId]) return false;
    const item = ADVENTURE_ITEMS[itemId];
    if (item.effect === 'heal') {
        const target = getPotionTarget(game, hero);
        return target.hp < target.maxHp || Boolean(item.cleanses && (target.poison || target.cursed));
    }
    return !hero[item.effect];
}

function useItem(game, hero, itemId) {
    hero.inventory[itemId] -= 1;
    const usedDrop = hero.drops.findIndex(({ id }) => id === itemId);
    if (usedDrop >= 0) hero.drops.splice(usedDrop, 1);
    const item = ADVENTURE_ITEMS[itemId];
    if (item.effect === 'heal') {
        const target = getPotionTarget(game, hero);
        const restored = Math.min(item.amount, target.maxHp - target.hp);
        target.hp += restored;
        if (item.cleanses) {
            target.poison = 0;
            target.cursed = 0;
        }
        const cleanse = item.cleanses ? ' e purificou a peçonha e a maldição' : '';
        return `usou ${item.emoji} **${item.name}**, recuperou **${restored} PV**${cleanse} de <@${target.id}>.`;
    }
    hero[item.effect] = item.amount;
    return `usou ${item.emoji} **${item.name}**.`;
}

function getPlayerTarget(game, hero) {
    return game.enemies.find((enemy) => enemy.hp > 0 && enemy.index === game.selectedEnemy)
        ?? game.enemies.find((enemy) => enemy.hp > 0 && enemy.targetId === hero.id)
        ?? game.enemies.find((enemy) => enemy.hp > 0);
}

function getAllyTarget(game, hero) {
    const allies = livingPlayers(game);
    return allies.find(({ id }) => id === game.selectedAlly)
        ?? allies.reduce((lowest, ally) => (ally.hp / ally.maxHp < lowest.hp / lowest.maxHp ? ally : lowest), hero);
}

function attackBoost(hero) {
    let bonus = 0;
    let critical = randomInt(1, 21) === 20;
    if (hero.aiming) {
        critical = randomInt(1, 21) >= 16 || critical;
        hero.aiming = false;
        bonus += 4;
    }
    if (hero.rune) {
        bonus += hero.rune;
        hero.rune = 0;
    }
    if (hero.counterReady) {
        hero.counterReady = false;
        bonus += COUNTER_DAMAGE;
    }
    const curse = hero.cursed ?? 0;
    hero.cursed = 0;
    return { bonus: bonus + (critical ? 5 : 0) - curse, critical };
}

function collectDrop(game, hero, id) {
    const item = ADVENTURE_ITEMS[id];
    const bossLoot = BOSS_RELICS.includes(id);
    const chance = bossLoot ? game.difficulty.relicChance : DROP_CHANCE[item.rarity];
    if (randomInt(100) >= chance) return;

    let { rarity } = item;
    if (!bossLoot) {
        const roll = randomInt(100);
        const tier = ORDINARY_RARITIES.indexOf(rarity) + Number(roll >= 85) - Number(roll < 25);
        rarity = ORDINARY_RARITIES[Math.max(0, Math.min(ORDINARY_RARITIES.length - 1, tier))];
    }
    const emblem = LOOT_EMBLEMS[id];
    const becomesEmblem = bossLoot || (emblem && rarity === 'Épico' && randomInt(100) < 25);
    if (becomesEmblem) hero.emblemDrops.push({ emblem, rarity });
    else {
        addInventoryItem(hero, id);
        hero.drops.push({ id, rarity });
    }
    const pending = becomesEmblem ? ' · emblema reservado para a vitória' : '';
    game.turnLoot.push(`${item.emoji} **${item.name}** (${rarity})${pending}`);
}

function sellEncounterDrops(game) {
    const sales = [];
    for (const hero of game.players) {
        let coins = 0;
        for (const drop of hero.drops) {
            hero.inventory[drop.id] -= 1;
            coins += SALE_PRICES[drop.rarity];
        }
        hero.drops = [];
        hero.lootCoins += coins;
        if (coins) sales.push({ id: hero.id, coins });
    }
    game.lastSales = sales;
}

function damageEnemy(game, hero, enemy, damage) {
    const opening = enemy.opening ? OPENING_DAMAGE : 0;
    enemy.opening = false;
    const defended = Math.max(1, damage + opening - (enemy.trait.defense ?? 0));
    const absorbed = Math.min(enemy.shield ?? 0, defended);
    enemy.shield = (enemy.shield ?? 0) - absorbed;
    const inflicted = Math.min(enemy.hp, defended - absorbed);
    enemy.hp -= inflicted;
    if (enemy.hp === 0) collectDrop(game, hero, enemy.lootId);
    else if (enemy.boss && !enemy.enraged && enemy.hp <= enemy.maxHp / 2) {
        enemy.enraged = true;
        enemy.specialReadyAt = Math.min(enemy.specialReadyAt, enemy.actions + 1);
    }
    return inflicted;
}

function strike(game, hero, action) {
    const enemy = getPlayerTarget(game, hero);
    const job = CLASSES[hero.classId];
    let damage = job.attack + game.power + randomInt(1, 9);
    const { bonus, critical } = attackBoost(hero);
    let detail = '';
    if (action === 'skill') {
        hero.skillUsed = true;
        if (hero.classId === 'warrior') {
            hero.guarding = true;
            damage += 4;
        } else if (hero.classId === 'mage') damage += 9;
        else {
            const ally = getAllyTarget(game, hero);
            const healed = Math.min(11, ally.maxHp - ally.hp);
            ally.hp += healed;
            detail = ` e curou <@${ally.id}> em **${healed} PV**`;
        }
    }
    const inflicted = damageEnemy(game, hero, enemy, damage + bonus);
    return `causou **${inflicted} de dano**${critical ? ' crítico' : ''} em **${enemy.name}**${detail}.`;
}

function useTechnique(game, hero) {
    const { technique } = CLASSES[hero.classId];
    hero.techniqueReadyAt = hero.turnsPlayed + technique.cooldown + 1;
    if (hero.classId === 'warrior') {
        const enemy = getPlayerTarget(game, hero);
        enemy.tauntedBy = hero.id;
        hero.guarding = true;
        return `provocou **${enemy.name}** e se preparou para receber seu próximo golpe.`;
    }
    if (hero.classId === 'cleric') {
        const ally = getAllyTarget(game, hero);
        const healed = Math.min(17, ally.maxHp - ally.hp);
        ally.hp += healed;
        return `restaurou **${healed} PV** de <@${ally.id}>.`;
    }

    const primary = getPlayerTarget(game, hero);
    const enemies = game.enemies.filter((enemy) => enemy.hp > 0);
    const base = (enemies.length === 1 ? 9 : 6) + randomInt(1, 7) + Math.floor(game.power / 2);
    const { bonus } = attackBoost(hero);
    const hits = enemies.map((enemy) => {
        const damage = damageEnemy(game, hero, enemy, base + (enemy === primary ? bonus : 0));
        return `${enemy.name}: **${damage}**`;
    });
    return `lançou **${technique.name}**. ${hits.join(' · ')} de dano.`;
}

function finishEnemySpecial(enemy) {
    enemy.lastSpecialCooldown = enemy.pendingSpecial.cooldown;
    enemy.specialReadyAt = enemy.actions + enemy.lastSpecialCooldown + 1;
    enemy.pendingSpecial = null;
}

function performAction(game, hero, action, itemId) {
    switch (action) {
    case 'item':
        return useItem(game, hero, itemId);
    case 'technique':
        return useTechnique(game, hero);
    case 'guard':
        hero.guarding = true;
        hero.counterGuard = true;
        return 'assumiu postura defensiva e preparou um contra-ataque.';
    case 'aim':
        hero.aiming = true;
        return 'mirou. O próximo ataque terá mais dano e chance de crítico.';
    case 'protect': {
        const ally = getAllyTarget(game, hero);
        ally.guarding = true;
        ally.counterGuard = true;
        return `protegeu <@${ally.id}> e abriu espaço para um contra-ataque.`;
    }
    case 'interrupt': {
        const enemy = getPlayerTarget(game, hero);
        hero.interruptUsed = true;
        const interrupted = enemy.pendingSpecial;
        if (interrupted) finishEnemySpecial(enemy);
        enemy.weakened = true;
        enemy.opening = true;
        return interrupted ? `interrompeu **${interrupted.name}** de **${enemy.name}**.` : `enfraqueceu o próximo golpe de **${enemy.name}**.`;
    }
    default:
        return strike(game, hero, action);
    }
}

function applyTravelOutcome(game, outcome) {
    const heroes = livingPlayers(game);
    for (const hero of heroes) {
        if (outcome.heal) hero.hp = Math.min(hero.maxHp, hero.hp + outcome.heal);
        if (outcome.harm) hero.hp = Math.max(1, hero.hp - outcome.harm);
        hero.lootCoins += outcome.coins ?? 0;
    }
    const effects = [];
    if (outcome.heal) effects.push(`Até **${outcome.heal} PV recuperados** por herói de pé.`);
    if (outcome.harm) effects.push(`Até **${outcome.harm} de dano** por herói de pé. A armadilha não derruba ninguém.`);
    if (outcome.coins) effects.push(`**${outcome.coins} moedas** por herói de pé, reservadas para a vitória.`);
    if (outcome.item) {
        const recipient = heroes.find(({ id }) => id === game.leaderId) ?? heroes[0];
        addInventoryItem(recipient, outcome.item);
        const item = ADVENTURE_ITEMS[outcome.item];
        effects.push(`<@${recipient.id}> guardou ${item.emoji} **${item.name}** na bolsa.`);
    }
    if (outcome.nextBattle) {
        const { health = 0, shield = 0, force = 0 } = outcome.nextBattle;
        const prior = game.nextBattle ?? {};
        game.nextBattle = {
            health: (prior.health ?? 0) + health,
            shield: (prior.shield ?? 0) + shield,
            force: (prior.force ?? 0) + force,
        };
        if (health) effects.push(`Os próximos inimigos começam com **${Math.abs(health)} PV a menos**.`);
        if (shield) effects.push(`Os próximos inimigos começam com **${shield} de escudo**.`);
        if (force) effects.push(`Os próximos inimigos causam **${Math.abs(force)} de dano a ${force < 0 ? 'menos' : 'mais'}**.`);
    }
    return effects.length ? effects.join(' ') : 'O grupo atravessou em segurança.';
}

function getTravelChoice(game) {
    if (game.state !== 'event' || !game.travelEvent.votes.size) return null;
    const { votes, choices } = game.travelEvent;
    const tally = new Map(choices.map(({ id }) => [id, 0]));
    for (const choice of votes.values()) tally.set(choice, tally.get(choice) + 1);
    const most = Math.max(...tally.values());
    const tied = choices.filter(({ id }) => tally.get(id) === most);
    const leaderVote = votes.get(game.leaderId);
    return tied.find(({ id }) => id === leaderVote) ?? tied[0];
}

function resolveTravelEvent(game, choice) {
    const succeeded = choice.chance === undefined || randomInt(100) < choice.chance;
    const result = applyTravelOutcome(game, succeeded ? choice.success : choice.failure);
    const verdict = succeeded ? '✅' : '⚠️';
    game.travelResult = `${verdict} **${choice.label}** · ${result}`;
    if (game.travelEvent.beforeBoss) {
        game.log = game.travelResult;
        beginFloorCombat(game);
    } else {
        game.state = 'loot';
    }
}

function voteTravelEvent(game, userId, option) {
    if (game.state !== 'event' || !livingPlayers(game).some(({ id }) => id === userId)
        || !game.travelEvent.choices.some(({ id }) => id === option)) return false;
    const event = game.travelEvent;
    const previousTarget = event.revival ? getTravelChoice(game)?.targetId : null;
    event.votes.set(userId, option);
    if (event.revival) {
        const targetId = getTravelChoice(game)?.targetId;
        if (targetId) event.approvalDeadline ??= Date.now() + REVIVAL_CONFIRMATION_MS;
        if (targetId !== previousTarget) {
            event.approvals.clear();
            event.approvalRound += 1;
        }
    } else if (event.votes.size === livingPlayers(game).length) {
        resolveTravelEvent(game, getTravelChoice(game));
    }
    return true;
}

function finishRevival(game, lines) {
    game.revivalResult = lines.join('\n');
    game.travelResult = game.revivalResult;
    game.state = 'loot';
    return true;
}

function declineRevival(game, userId) {
    if (game.state !== 'event' || !game.travelEvent.revival || userId !== game.leaderId) return false;
    return finishRevival(game, [
        `<@${userId}> escolheu seguir sem realizar o ritual.`,
        '**Ninguém gastou moedas.**',
    ]);
}

function confirmTravelEvent(game, userId) {
    const choice = getTravelChoice(game);
    if (game.leaderId !== userId || !choice || choice.targetId) return false;
    if (game.travelEvent.revival) return declineRevival(game, userId);
    resolveTravelEvent(game, choice);
    return true;
}

function refuseRevivalShare(game, userId) {
    if (game.state !== 'event' || !game.travelEvent.revival || !getTravelChoice(game)?.targetId
        || !livingPlayers(game).some(({ id }) => id === userId)) return false;
    return finishRevival(game, [
        '**Ritual cancelado.**',
        `<@${userId}> recusou sua cota.`,
        '**Ninguém gastou moedas.**',
    ]);
}

function expireRevival(game) {
    const deadline = game.travelEvent?.approvalDeadline;
    if (game.state !== 'event' || !deadline || Date.now() < deadline) return false;
    const pending = livingPlayers(game).filter(({ id }) => !game.travelEvent.approvals.has(id));
    const names = pending.map(({ id }) => `<@${id}>`).join(', ');
    return finishRevival(game, [
        '**O tempo do ritual acabou.**',
        names ? `**Ficou sem aceitar** · ${names}` : null,
        '**Ninguém gastou moedas.**',
    ].filter(Boolean));
}

function getApprovedRevivalTarget(game) {
    const event = game.travelEvent;
    if (game.state !== 'event' || !event?.revival || !livingPlayers(game).every(({ id }) => event.approvals.has(id))) return null;
    return getTravelChoice(game)?.targetId ?? null;
}

function completeRevival(game, targetId, { payerIds, share }) {
    if (getApprovedRevivalTarget(game) !== targetId) return false;
    const target = game.players.find(({ id, hp }) => id === targetId && hp === 0);
    if (!target) return false;

    target.hp = Math.ceil(target.maxHp / 2);
    return finishRevival(game, [
        `✨ <@${target.id}> voltou ao grupo com **${target.hp}/${target.maxHp} PV**.`,
        `**Contribuições para o ritual** · ${payerIds.length * share} moedas no total`,
        ...payerIds.map((id) => `<@${id}> · **${share} moedas**`),
    ]);
}

function getRevivalShare(game) {
    return REVIVAL_COST / livingPlayers(game).length;
}

function drawTravelEvent(game) {
    const fallen = game.players.filter(({ hp }) => hp === 0);
    if (!game.shrineVisited && fallen.length > 0 && randomInt(100) < REVIVAL_CHANCE) {
        game.shrineVisited = true;
        return {
            title: 'Santuário do Retorno',
            icon: '🕯️',
            description: `**Evento raro.** O grupo pode reviver um aliado por **${REVIVAL_COST} moedas**.`,
            revival: true,
            approvals: new Set(),
            approvalRound: 0,
            choices: [
                {
                    id: 'leave', label: 'Seguir sem reviver', detail: 'Custo zero.', success: {},
                },
                ...fallen.map((hero) => ({
                    id: `revive_${hero.id}`,
                    targetId: hero.id,
                    label: `Reviver ${hero.username}`,
                    detail: `<@${hero.id}> retorna com metade dos PV máximos.`,
                })),
            ],
        };
    }
    return game.floorEvents[game.stage];
}

function advanceTurn(game) {
    if (!livingPlayers(game).length) {
        game.state = 'defeat';
        return;
    }
    if (!game.enemies.some(({ hp }) => hp > 0)) {
        sellEncounterDrops(game);
        if (game.stage === DUNGEON_FLOORS.length - 1) game.state = 'victory';
        else {
            game.state = 'event';
            const event = drawTravelEvent(game);
            game.travelEvent = { ...event, votes: new Map() };
            game.travelResult = null;
            for (const survivor of livingPlayers(game)) survivor.hp = Math.min(survivor.maxHp, survivor.hp + REST_HEAL);
            const excludedBoon = randomInt(BOONS.length);
            game.boons = BOONS.filter((_, index) => index !== excludedBoon);
            const merchantPresent = game.stage === game.guaranteedMerchantStage || randomInt(100) < 30;
            game.merchant = merchantPresent ? { purchases: new Set() } : null;
        }
        return;
    }

    game.selectedEnemy = null;
    game.selectedAlly = null;
    do {
        game.turn = (game.turn + 1) % game.initiative.length;
        if (game.turn === 0) game.round += 1;
    } while (game.initiative[game.turn].actor.hp <= 0);
}

function playTurn(game, userId, action, itemId) {
    const turn = currentTurn(game);
    const allowed = ['attack', 'guard', 'skill', 'flee', 'aim', 'protect', 'interrupt', 'technique', 'item'];
    if (turn?.side !== 'player' || turn.actor.id !== userId || !allowed.includes(action)) return false;
    const hero = turn.actor;
    if (action === 'item' && !canUseItem(game, hero, itemId)) return false;
    if (action === 'skill' && hero.skillUsed) return false;
    if (action === 'technique' && techniqueCooldown(hero)) return false;
    if (action === 'technique' && hero.classId === 'cleric') {
        const ally = getAllyTarget(game, hero);
        if (ally.hp === ally.maxHp) return false;
    }
    if (action === 'interrupt' && hero.interruptUsed) return false;
    if (action === 'aim' && hero.aiming) return false;
    if (action === 'protect' && getAllyTarget(game, hero) === hero) return false;
    if (action === 'flee') {
        game.state = 'fled';
        return true;
    }
    game.turnLoot = [];
    game.log = `<@${hero.id}> ${performAction(game, hero, action, itemId)}`;
    if (game.turnLoot.length) game.lastLoot = `<@${hero.id}> recolheu ${game.turnLoot.join(' · ')}.`;
    if (hero.poison) {
        const poisonDamage = Math.min(hero.poison, hero.hp);
        hero.hp -= poisonDamage;
        hero.poison = 0;
        game.log += `\n☠️ A peçonha causou **${poisonDamage} de dano** em <@${hero.id}>.`;
        if (!hero.hp && livingPlayers(game).length && game.enemies.some(({ hp }) => hp > 0)) assignEnemyTargets(game);
    }
    hero.turnsPlayed += 1;
    advanceTurn(game);
    return true;
}

function specialCooldown(enemy) {
    return Math.max(0, enemy.specialReadyAt - enemy.actions - 1);
}

function specialTargets(game, enemy, special) {
    const target = getEnemyTarget(game, enemy);
    const allies = livingPlayers(game);
    if (special?.scope === 'all') return allies;
    if (special?.scope === 'pair') {
        const second = allies.find((hero) => hero !== target);
        if (second) return [target, second];
    }
    return [target];
}

function receiveEnemyHit(game, enemy, target, force, special) {
    const provoked = enemy.tauntedBy === target.id;
    const guard = target.guarding ? Math.max(0, 4 - (special?.pierce ?? 0)) : 0;
    const guardedDamage = Math.max(1, force + target.exposed - game.armor - guard - (provoked ? 2 : 0));
    const damage = Math.min(target.hp, Math.max(0, guardedDamage - target.ward));
    const readyCounter = target.counterGuard && guard > 0;
    if (readyCounter) target.counterReady = true;
    target.guarding = false;
    target.counterGuard = false;
    target.ward = 0;
    target.exposed = 0;
    target.hp -= damage;
    if (target.hp > 0 && special) {
        target.cursed = Math.max(target.cursed, special.curse ?? 0);
        target.exposed = special.expose ?? 0;
        target.poison = Math.max(target.poison, special.poison ?? 0);
    }
    const counter = readyCounter && target.hp > 0 ? ' · contra-ataque pronto' : '';
    return `<@${target.id}> (**${damage}**)${counter}`;
}

function roundPressure(game) {
    return Math.min(3, Math.max(0, Math.floor((game.round - 4) / 2)));
}

function playEnemyTurn(game) {
    const turn = currentTurn(game);
    if (turn?.side !== 'enemy') return false;
    const enemy = turn.actor;
    enemy.actions += 1;
    const special = enemy.pendingSpecial;
    if (!special && !enemy.weakened && enemy.actions >= enemy.specialReadyAt) {
        enemy.pendingSpecial = enemy.specials[enemy.nextSpecial];
        enemy.nextSpecial = (enemy.nextSpecial + 1) % enemy.specials.length;
        const targets = specialTargets(game, enemy, enemy.pendingSpecial).map(({ id }) => `<@${id}>`);
        game.log = `⚠️ **${enemy.name}** começou a preparar **${enemy.pendingSpecial.name}** contra ${targets.join(', ')}.`;
    } else {
        const targets = specialTargets(game, enemy, special);
        const baseDamage = 3 + Math.ceil(game.stage / 2) + game.difficulty.damage + randomInt(1, 4);
        const force = baseDamage + roundPressure(game) + (enemy.trait.damage ?? 0)
            + (special?.damage ?? 0) + enemy.routeForce + (enemy.enraged ? 2 : 0) - (enemy.weakened ? 4 : 0);
        const hits = targets.map((target) => receiveEnemyHit(game, enemy, target, force, special));
        enemy.tauntedBy = null;
        enemy.weakened = false;
        if (special) {
            if (special.shield) enemy.shield = Math.max(enemy.shield ?? 0, special.shield);
            finishEnemySpecial(enemy);
        }
        const attack = special ? `usou **${special.name}**` : 'atacou';
        game.log = `**${enemy.name}** ${attack} · ${hits.join(', ')} de dano.`;
        if (targets.some(({ hp }) => hp === 0) && livingPlayers(game).length) assignEnemyTargets(game);
    }
    advanceTurn(game);
    return true;
}

module.exports = {
    ADVENTURE_ITEMS,
    LOOT_EMBLEMS,
    BOSS_RELICS,
    CAMP_GOODS,
    CLASSES,
    DUNGEON_FLOORS,
    REWARD,
    REST_HEAL,
    REVIVAL_COST,
    SALE_PRICES,
    applyCampPurchase,
    canUseItem,
    chooseBoon,
    chooseClass,
    completeRevival,
    confirmTravelEvent,
    createAdventure,
    currentTurn,
    declineRevival,
    expireRevival,
    getCampPurchase,
    getAllyTarget,
    getApprovedRevivalTarget,
    getEnemyTarget,
    getPlayerTarget,
    getRevivalShare,
    getTravelChoice,
    playEnemyTurn,
    playTurn,
    refuseRevivalShare,
    roundPressure,
    selectTarget,
    specialCooldown,
    techniqueCooldown,
    voteTravelEvent,
};
