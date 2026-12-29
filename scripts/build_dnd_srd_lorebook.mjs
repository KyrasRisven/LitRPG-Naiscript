import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REF_LOREBOOK = 'C:/Users/Kai/.gemini/antigravity/scratch/litrpg-system/dnd55_srd_default.lorebook';
const OUT_DIR = path.join(ROOT, 'lorebooks');
const OUT_FILE = path.join(OUT_DIR, 'dnd55_srd.lorebook');

const CATEGORY_ID = 'cat-dnd-srd-database';
const CATEGORY_NAME = 'D&D 5.5 SRD Database';

const MANIFEST_MARKER = '##<!-- LITRPG_LB_RULESET_MANIFEST -->';
const DATA_START = '<!-- LITRPG_DATA_START -->';
const DATA_END = '<!-- LITRPG_DATA_END -->';

const DND55_FULL_MANIFEST = {
  schemaVersion: 1,
  id: 'dnd55_srd',
  name: 'D&D 5.5 (SRD 5.2.1)',
  version: '1.5.0',
  description: 'Complete D&D 5.5 / SRD 5.2.1 RulesetManifest v1.5 (CC-BY-4.0).',
  lorebookModeDefault: 'merge',
  attributes: [
    {
      key: 'STR', label: 'Strength', shortLabel: 'STR', min: 1, max: 30, defaultValue: 10,
      modExpr: 'floor((val - 10) / 2)',
      benchmarks: [
        { max: 7, prose: 'frail and easily overpowered' },
        { max: 13, prose: 'average adult strength' },
        { max: 17, prose: 'powerfully built' },
        { max: 20, prose: 'peak mortal strength' },
        { max: 30, prose: 'superhumanly strong' },
      ],
    },
    {
      key: 'DEX', label: 'Dexterity', shortLabel: 'DEX', min: 1, max: 30, defaultValue: 10,
      modExpr: 'floor((val - 10) / 2)',
      benchmarks: [
        { max: 7, prose: 'clumsy and slow to react' },
        { max: 13, prose: 'ordinary agility' },
        { max: 17, prose: 'lithe and quick-footed' },
        { max: 20, prose: 'catlike precision' },
        { max: 30, prose: 'uncanny reflexes' },
      ],
    },
    {
      key: 'CON', label: 'Constitution', shortLabel: 'CON', min: 1, max: 30, defaultValue: 10,
      modExpr: 'floor((val - 10) / 2)',
      benchmarks: [
        { max: 7, prose: 'sickly and fragile' },
        { max: 13, prose: 'healthy constitution' },
        { max: 17, prose: 'hardy and tireless' },
        { max: 20, prose: 'indomitable stamina' },
        { max: 30, prose: 'nearly unkillable' },
      ],
    },
    {
      key: 'INT', label: 'Intelligence', shortLabel: 'INT', min: 1, max: 30, defaultValue: 10,
      modExpr: 'floor((val - 10) / 2)',
      benchmarks: [
        { max: 7, prose: 'dim or poorly schooled' },
        { max: 13, prose: 'ordinary reasoning' },
        { max: 17, prose: 'sharp and learned' },
        { max: 20, prose: 'brilliant scholar' },
        { max: 30, prose: 'transcendent intellect' },
      ],
    },
    {
      key: 'WIS', label: 'Wisdom', shortLabel: 'WIS', min: 1, max: 30, defaultValue: 10,
      modExpr: 'floor((val - 10) / 2)',
      benchmarks: [
        { max: 7, prose: 'oblivious and impulsive' },
        { max: 13, prose: 'sensible and observant' },
        { max: 17, prose: 'keenly perceptive' },
        { max: 20, prose: 'deeply insightful' },
        { max: 30, prose: 'near-prescient intuition' },
      ],
    },
    {
      key: 'CHA', label: 'Charisma', shortLabel: 'CHA', min: 1, max: 30, defaultValue: 10,
      modExpr: 'floor((val - 10) / 2)',
      benchmarks: [
        { max: 7, prose: 'awkward or off-putting' },
        { max: 13, prose: 'unremarkable presence' },
        { max: 17, prose: 'persuasive and magnetic' },
        { max: 20, prose: 'commanding presence' },
        { max: 30, prose: 'mythic force of personality' },
      ],
    },
  ],
  skills: {
    defaultCheckId: 'check',
    skills: {
      acrobatics: { key: 'acrobatics', label: 'Acrobatics', relatedAttrs: [{ attr: 'DEX' }], attrCombine: 'sum' },
      animal_handling: { key: 'animal_handling', label: 'Animal Handling', relatedAttrs: [{ attr: 'WIS' }], attrCombine: 'sum' },
      arcana: { key: 'arcana', label: 'Arcana', relatedAttrs: [{ attr: 'INT' }], attrCombine: 'sum' },
      athletics: { key: 'athletics', label: 'Athletics', relatedAttrs: [{ attr: 'STR' }], attrCombine: 'sum' },
      deception: { key: 'deception', label: 'Deception', relatedAttrs: [{ attr: 'CHA' }], attrCombine: 'sum' },
      history: { key: 'history', label: 'History', relatedAttrs: [{ attr: 'INT' }], attrCombine: 'sum' },
      insight: { key: 'insight', label: 'Insight', relatedAttrs: [{ attr: 'WIS' }], attrCombine: 'sum' },
      intimidation: { key: 'intimidation', label: 'Intimidation', relatedAttrs: [{ attr: 'CHA' }], attrCombine: 'sum' },
      investigation: { key: 'investigation', label: 'Investigation', relatedAttrs: [{ attr: 'INT' }], attrCombine: 'sum' },
      medicine: { key: 'medicine', label: 'Medicine', relatedAttrs: [{ attr: 'WIS' }], attrCombine: 'sum' },
      nature: { key: 'nature', label: 'Nature', relatedAttrs: [{ attr: 'INT' }], attrCombine: 'sum' },
      perception: { key: 'perception', label: 'Perception', relatedAttrs: [{ attr: 'WIS' }], attrCombine: 'sum' },
      performance: { key: 'performance', label: 'Performance', relatedAttrs: [{ attr: 'CHA' }], attrCombine: 'sum' },
      persuasion: { key: 'persuasion', label: 'Persuasion', relatedAttrs: [{ attr: 'CHA' }], attrCombine: 'sum' },
      religion: { key: 'religion', label: 'Religion', relatedAttrs: [{ attr: 'INT' }], attrCombine: 'sum' },
      sleight_of_hand: { key: 'sleight_of_hand', label: 'Sleight of Hand', relatedAttrs: [{ attr: 'DEX' }], attrCombine: 'sum' },
      stealth: { key: 'stealth', label: 'Stealth', relatedAttrs: [{ attr: 'DEX' }], attrCombine: 'sum' },
      survival: { key: 'survival', label: 'Survival', relatedAttrs: [{ attr: 'WIS' }], attrCombine: 'sum' },
    },
  },
  conditions: {
    blinded: { key: 'blinded', label: 'Blinded', blocksCapabilities: ['vision'], narrative: { exposeTo: 'an', proseCue: 'Blinded; cannot see surroundings and swings wildly.', priority: 85 } },
    charmed: { key: 'charmed', label: 'Charmed', narrative: { exposeTo: 'an', proseCue: 'Charmed and reluctant to harm the charmer.', priority: 80 } },
    deafened: { key: 'deafened', label: 'Deafened', narrative: { exposeTo: 'an', proseCue: 'Deafened; unable to hear spoken cues or alarms.', priority: 70 } },
    exhaustion: { key: 'exhaustion', label: 'Exhaustion', narrative: { exposeTo: 'an', proseCue: 'Strained by exhaustion; every action feels heavy.', priority: 75 } },
    frightened: { key: 'frightened', label: 'Frightened', narrative: { exposeTo: 'an', proseCue: 'Shaken by fear while the threat stays in sight.', priority: 80 } },
    grappled: { key: 'grappled', label: 'Grappled', blocksCapabilities: ['movement'], narrative: { exposeTo: 'an', proseCue: 'Grappled tightly and unable to move freely.', priority: 85 } },
    incapacitated: { key: 'incapacitated', label: 'Incapacitated', blocksCapabilities: ['hands', 'somatic', 'item_use'], narrative: { exposeTo: 'an', proseCue: 'Incapacitated and unable to take actions.', priority: 90 } },
    invisible: { key: 'invisible', label: 'Invisible', narrative: { exposeTo: 'an', proseCue: 'Invisible to ordinary sight.', priority: 85 } },
    paralyzed: { key: 'paralyzed', label: 'Paralyzed', blocksCapabilities: ['hands', 'legs', 'speech', 'somatic', 'verbal', 'movement', 'item_use'], narrative: { exposeTo: 'an', proseCue: 'Completely paralyzed and unable to move or speak.', priority: 95 } },
    petrified: { key: 'petrified', label: 'Petrified', blocksCapabilities: ['hands', 'legs', 'speech', 'vision', 'somatic', 'verbal', 'movement', 'item_use'], narrative: { exposeTo: 'an', proseCue: 'Turned to solid stone.', priority: 95 } },
    poisoned: { key: 'poisoned', label: 'Poisoned', narrative: { exposeTo: 'an', proseCue: 'Sickened by poison; hands unsteady.', priority: 75 } },
    prone: { key: 'prone', label: 'Prone', narrative: { exposeTo: 'an', proseCue: 'Knocked prone on the ground.', priority: 80 } },
    restrained: { key: 'restrained', label: 'Restrained', blocksCapabilities: ['movement', 'legs'], narrative: { exposeTo: 'an', proseCue: 'Restrained in place and struggling for leverage.', priority: 85 } },
    stunned: { key: 'stunned', label: 'Stunned', blocksCapabilities: ['hands', 'legs', 'movement', 'item_use'], narrative: { exposeTo: 'an', proseCue: 'Stunned and reeling, unable to act.', priority: 90 } },
    unconscious: { key: 'unconscious', label: 'Unconscious', blocksCapabilities: ['hands', 'legs', 'speech', 'vision', 'somatic', 'verbal', 'movement', 'item_use'], narrative: { exposeTo: 'an', proseCue: 'Unconscious and completely defenseless.', priority: 98 } },
  },
  derivedStats: [
    { key: 'pb', label: 'Proficiency Bonus', formulaExpr: '2 + floor((actor.level - 1) / 4)' },
    { key: 'ac', label: 'AC', formulaExpr: '10 + mod.DEX', min: 5, overrideHookable: true },
    { key: 'critThreshold', label: 'Crit Threshold', formulaExpr: '20', min: 15, max: 20 },
    { key: 'initiative', label: 'Initiative', formulaExpr: 'mod.DEX' },
    { key: 'spellSaveDc', label: 'Spell Save DC', formulaExpr: '8 + derived.pb + max(mod.INT, mod.WIS, mod.CHA)' },
    { key: 'spellAttack', label: 'Spell Attack', formulaExpr: 'derived.pb + max(mod.INT, mod.WIS, mod.CHA)' },
    { key: 'passivePerception', label: 'Passive Perception', formulaExpr: '10 + mod.WIS' },
  ],
  resources: [
    { key: 'tempHp', label: 'Temp HP', kind: 'pool', direction: 'deplete', min: 0, maxExpr: '999', startExpr: '0', nonStacking: true },
    {
      key: 'hp', label: 'HP', kind: 'pool', direction: 'deplete', min: 0,
      maxExpr: '20 + mod.CON * actor.level', startExpr: 'max',
      absorptionChain: ['tempHp', 'hp'],
      stateBands: [
        { maxPct: 25, anCue: 'Bloodied and critically wounded; hanging on by a thread.', priority: 90 },
        { maxPct: 50, anCue: 'Battered and breathing hard from mounting wounds.', priority: 60 },
      ],
    },
    { key: 'hitDice', label: 'Hit Dice', kind: 'pool', direction: 'deplete', min: 0, maxExpr: 'actor.level', startExpr: 'max' },
    {
      key: 'coins', label: 'Coins', kind: 'currency', direction: 'deplete', min: 0, maxExpr: null, startExpr: '0',
      denominations: [
        { key: 'cp', label: 'cp', ratioToBase: 1, weightPerUnit: 0.02 },
        { key: 'sp', label: 'sp', ratioToBase: 10, weightPerUnit: 0.02 },
        { key: 'ep', label: 'ep', ratioToBase: 50, weightPerUnit: 0.02 },
        { key: 'gp', label: 'gp', ratioToBase: 100, weightPerUnit: 0.02 },
        { key: 'pp', label: 'pp', ratioToBase: 1000, weightPerUnit: 0.02 },
      ],
    },
  ],
  progression: {
    mode: 'xp_levels',
    levelLabel: 'Lv.',
    xpCurveExpr: 'actor.level * 300',
    perArchetypeProgression: true,
  },
  resolution: {
    defaultCheckId: 'check',
    defaultRoundScale: 'combat',
    roundScales: {
      combat: { label: 'Combat (6s)', secondsPerRound: 6 },
      exploration: { label: 'Dungeon Turn (10m)', secondsPerRound: 600 },
      travel: { label: 'Travel (1h)', secondsPerRound: 3600 },
    },
    initiativeSource: { mode: 'roll', checkId: 'initiative' },
    checks: {
      check: {
        id: 'check',
        label: 'd20 Test',
        mode: 'target_number',
        channels: { main: { diceExpr: '1d20' } },
        rollModeSupport: ['normal', 'advantage', 'disadvantage'],
        totalExpr: 'ch.main.sum + mod(effectiveAttr) + resultMod',
        outcomes: [
          { id: 'crit', label: 'Critical Success', when: 'ch.main.firstRoll >= derived.critThreshold', narrativeHint: 'Deliver a decisive triumph.' },
          { id: 'fumble', label: 'Critical Failure', when: 'ch.main.firstRoll == 1', narrativeHint: 'Introduce a stinging setback.' },
          { id: 'pass', label: 'Success', when: 'total >= dc' },
          { id: 'fail', label: 'Failure', when: 'true' },
        ],
      },
      attack: {
        id: 'attack',
        label: 'Attack Roll',
        mode: 'attack_vs_derived',
        channels: { main: { diceExpr: '1d20' } },
        rollModeSupport: ['normal', 'advantage', 'disadvantage'],
        totalExpr: 'ch.main.sum + mod(effectiveAttr) + derived.pb + resultMod',
        outcomes: [
          { id: 'crit', label: 'Critical Hit', when: 'ch.main.firstRoll >= derived.critThreshold', narrativeHint: 'Double damage dice — dramatic impact.' },
          { id: 'fumble', label: 'Critical Miss', when: 'ch.main.firstRoll == 1', narrativeHint: 'The strike glances wide.' },
          { id: 'hit', label: 'Hit', when: 'total >= dc' },
          { id: 'miss', label: 'Miss', when: 'true' },
        ],
      },
      save: {
        id: 'save',
        label: 'Saving Throw',
        mode: 'target_number',
        channels: { main: { diceExpr: '1d20' } },
        rollModeSupport: ['normal', 'advantage', 'disadvantage'],
        totalExpr: 'ch.main.sum + mod(effectiveAttr) + resultMod',
        outcomes: [
          { id: 'pass', label: 'Save Succeeded', when: 'total >= dc' },
          { id: 'fail', label: 'Save Failed', when: 'true' },
        ],
      },
      death_save: {
        id: 'death_save',
        label: 'Death Save',
        mode: 'target_number',
        channels: { main: { diceExpr: '1d20' } },
        totalExpr: 'ch.main.sum',
        outcomes: [
          { id: 'nat20', label: 'Regain 1 HP', when: 'ch.main.firstRoll == 20', narrativeHint: 'Gasp back to consciousness!' },
          { id: 'nat1', label: 'Two Failures', when: 'ch.main.firstRoll == 1' },
          { id: 'pass', label: 'Success', when: 'total >= 10' },
          { id: 'fail', label: 'Failure', when: 'true' },
        ],
      },
      initiative: {
        id: 'initiative',
        label: 'Initiative',
        mode: 'target_number',
        channels: { main: { diceExpr: '1d20' } },
        totalExpr: 'ch.main.sum + derived.initiative',
      },
    },
  },
  spendActions: [],
  roles: {},
  collections: {
    archetypes: { label: 'Class', count: 1, allowDuplicates: false, recalcStatsOnChange: true, trackIndependentLevel: true },
    traits: { label: 'Trait', defaultCount: 2 },
  },
  chargen: [
    { id: 'class', label: 'Choose Class', kind: 'pick_or_roll_archetypes', config: { tableId: 'dnd_classes', count: 1 } },
    { id: 'species', label: 'Choose Species', kind: 'roll_table', config: { tableId: 'dnd_species', count: 1, flagKey: 'species' } },
    {
      id: 'abilities',
      label: 'Ability Scores',
      kind: 'roll_attributes',
      config: {
        expr: '4d6kh3',
        standardArray: [15, 14, 13, 12, 10, 8],
        points: 27,
        costTable: { '8': 0, '9': 1, '10': 2, '11': 3, '12': 4, '13': 5, '14': 7, '15': 9 },
        methods: ['standard_array', 'roll_4d6kh3', 'point_buy'],
      },
    },
    { id: 'background', label: 'Choose Background', kind: 'roll_table', config: { tableId: 'dnd_backgrounds', count: 1, flagKey: 'background', applyAttrMods: true } },
    { id: 'skills', label: 'Pick Starting Skills', kind: 'pick_skills', config: { count: 2, initialPts: 2 } },
    {
      id: 'spells',
      label: 'Starter Spells',
      kind: 'pick_spells',
      config: {
        count: 3,
        archetypePools: {
          Bard: ['Vicious Mockery', 'Healing Word', 'Charm Person'],
          Cleric: ['Sacred Flame', 'Cure Wounds', 'Bless'],
          Druid: ['Produce Flame', 'Entangle', 'Healing Word'],
          Sorcerer: ['Fire Bolt', 'Magic Missile', 'Shield'],
          Warlock: ['Eldritch Blast', 'Hex', 'Armor of Agathys'],
          Wizard: ['Fire Bolt', 'Mage Armor', 'Magic Missile'],
        },
      },
    },
    {
      id: 'starting_gear',
      label: 'Grant Starting Gear',
      kind: 'grant_items',
      config: {
        items: [
          { key: 'dagger', name: 'Dagger', slot: 'main_hand', equipped: true },
          { key: 'explorers_pack', name: "Explorer's Pack", equipped: false },
        ],
        archetypeItems: {
          Barbarian: [{ key: 'greataxe', name: 'Greataxe', slot: 'main_hand', equipped: true }],
          Fighter: [
            { key: 'longsword', name: 'Longsword', slot: 'main_hand', equipped: true },
            { key: 'chain_mail', name: 'Chain Mail', slot: 'chest', layerId: 'armor', equipped: true },
          ],
          Paladin: [
            { key: 'longsword', name: 'Longsword', slot: 'main_hand', equipped: true },
            { key: 'chain_mail', name: 'Chain Mail', slot: 'chest', layerId: 'armor', equipped: true },
          ],
          Rogue: [
            { key: 'shortsword', name: 'Shortsword', slot: 'main_hand', equipped: true },
            { key: 'leather_armor', name: 'Leather Armor', slot: 'chest', layerId: 'armor', equipped: true },
          ],
          Wizard: [
            { key: 'quarterstaff', name: 'Quarterstaff', slot: 'main_hand', equipped: true },
            { key: 'spellbook', name: 'Spellbook', equipped: false },
          ],
        },
      },
    },
    { id: 'finalize', label: 'Finalize Sheet', kind: 'finalize', config: {} },
  ],
  tables: {
    dnd_classes: {
      id: 'dnd_classes',
      label: 'SRD 5.2.1 Classes',
      kind: 'list_1d',
      dice: '1d12',
      entries: [
        { range: '1', label: 'Barbarian', values: { primaryAttr: 'STR', hitDie: 12 } },
        { range: '2', label: 'Bard', values: { primaryAttr: 'CHA', hitDie: 8 } },
        { range: '3', label: 'Cleric', values: { primaryAttr: 'WIS', hitDie: 8 } },
        { range: '4', label: 'Druid', values: { primaryAttr: 'WIS', hitDie: 8 } },
        { range: '5', label: 'Fighter', values: { primaryAttr: 'STR', hitDie: 10 } },
        { range: '6', label: 'Monk', values: { primaryAttr: 'DEX', hitDie: 8 } },
        { range: '7', label: 'Paladin', values: { primaryAttr: 'STR', hitDie: 10 } },
        { range: '8', label: 'Ranger', values: { primaryAttr: 'DEX', hitDie: 10 } },
        { range: '9', label: 'Rogue', values: { primaryAttr: 'DEX', hitDie: 8 } },
        { range: '10', label: 'Sorcerer', values: { primaryAttr: 'CHA', hitDie: 6 } },
        { range: '11', label: 'Warlock', values: { primaryAttr: 'CHA', hitDie: 8 } },
        { range: '12', label: 'Wizard', values: { primaryAttr: 'INT', hitDie: 6 } },
      ],
    },
    dnd_species: {
      id: 'dnd_species',
      label: 'SRD 5.2.1 Species',
      kind: 'list_1d',
      dice: '1d9',
      entries: [
        { range: '1', label: 'Dragonborn' }, { range: '2', label: 'Dwarf' }, { range: '3', label: 'Elf' },
        { range: '4', label: 'Gnome' }, { range: '5', label: 'Goliath' }, { range: '6', label: 'Halfling' },
        { range: '7', label: 'Human' }, { range: '8', label: 'Orc' }, { range: '9', label: 'Tiefling' },
      ],
    },
    dnd_backgrounds: {
      id: 'dnd_backgrounds',
      label: 'SRD 5.2.1 Backgrounds',
      kind: 'list_1d',
      dice: '1d4',
      entries: [
        { range: '1', label: 'Acolyte', values: { WIS: 2, INT: 1, trait: 'Magic Initiate (Cleric)' } },
        { range: '2', label: 'Criminal', values: { DEX: 2, CON: 1, trait: 'Alert' } },
        { range: '3', label: 'Sage', values: { INT: 2, WIS: 1, trait: 'Magic Initiate (Wizard)' } },
        { range: '4', label: 'Soldier', values: { STR: 2, CON: 1, trait: 'Savage Attacker' } },
      ],
    },
    dnd_biomes: {
      id: 'dnd_biomes', label: 'Location Biomes', kind: 'list_1d', dice: '1d8',
      entries: [
        { range: '1', label: 'Dungeon' }, { range: '2', label: 'Wilderness' }, { range: '3', label: 'Urban' }, { range: '4', label: 'Cavern' },
        { range: '5', label: 'Underdark' }, { range: '6', label: 'Coastal' }, { range: '7', label: 'Mountain' }, { range: '8', label: 'Planar' },
      ],
    },
    dnd_lighting: {
      id: 'dnd_lighting', label: 'Lighting Conditions', kind: 'list_1d', dice: '1d3',
      entries: [{ range: '1', label: 'Bright Light' }, { range: '2', label: 'Dim Light' }, { range: '3', label: 'Darkness' }],
    },
    dnd_terrain: {
      id: 'dnd_terrain', label: 'Terrain Type', kind: 'list_1d', dice: '1d6',
      entries: [{ range: '1-3', label: 'Normal' }, { range: '4-5', label: 'Difficult Terrain' }, { range: '6', label: 'Hazardous Terrain' }],
    },
    dnd_location_features: {
      id: 'dnd_location_features', label: 'Location Features', kind: 'list_1d', dice: '1d8',
      entries: [
        { range: '1', label: 'Ancient Altar' }, { range: '2', label: 'Collapsed Archway' }, { range: '3', label: 'Flooded Floor' },
        { range: '4', label: 'Iron Portcullis' }, { range: '5', label: 'Faded Mural' }, { range: '6', label: 'Hidden Alcove' },
        { range: '7', label: 'Smoldering Brazier' }, { range: '8', label: 'Echoing Chasm' },
      ],
    },
    dnd_weather: {
      id: 'dnd_weather', label: 'Weather Conditions', kind: 'list_1d', dice: '1d6',
      entries: [
        { range: '1-2', label: 'Clear skies' }, { range: '3', label: 'Overcast and breezy' }, { range: '4', label: 'Steady rain' },
        { range: '5', label: 'Dense fog' }, { range: '6', label: 'Severe storm' },
      ],
    },
  },
  stage: {
    label: 'Location',
    defaultName: 'Dungeon Chamber',
    worldWeatherTableId: 'dnd_weather',
    fields: [
      { key: 'biome', label: 'Biome', kind: 'enum', options: ['Dungeon', 'Wilderness', 'Urban', 'Cavern', 'Underdark', 'Coastal', 'Mountain', 'Planar'], rollTableId: 'dnd_biomes', narrative: { exposeTo: 'memory', priority: 90 } },
      { key: 'lighting', label: 'Lighting', kind: 'enum', options: ['Bright Light', 'Dim Light', 'Darkness'], rollTableId: 'dnd_lighting', narrative: { exposeTo: 'an', priority: 85 } },
      { key: 'terrain', label: 'Terrain', kind: 'enum', options: ['Normal', 'Difficult Terrain', 'Hazardous Terrain'], rollTableId: 'dnd_terrain', narrative: { exposeTo: 'an', priority: 80 } },
      { key: 'dangerTier', label: 'Danger Tier', kind: 'enum', options: ['Tier 1 (Local)', 'Tier 2 (Realm)', 'Tier 3 (Masters)', 'Tier 4 (Planar)'], defaultValue: 'Tier 1 (Local)', narrative: { exposeTo: 'memory', priority: 70 } },
      { key: 'restSafety', label: 'Rest Safety', kind: 'enum', options: ['Safe Haven', 'Guarded Camp', 'Hostile Wilds', 'Deadly Dungeon'], defaultValue: 'Hostile Wilds', narrative: { exposeTo: 'memory', priority: 65 } },
      { key: 'features', label: 'Features', kind: 'list', rollTableId: 'dnd_location_features', rollCount: 2, narrative: { exposeTo: 'memory', priority: 75 } },
    ],
  },
  equipment: {
    slotGroups: [
      {
        id: 'combat',
        label: 'Combat Gear',
        slots: [
          { key: 'main_hand', label: 'Main Hand' },
          { key: 'off_hand', label: 'Off Hand' },
          { key: 'chest', label: 'Armor' },
          { key: 'head', label: 'Head' },
          { key: 'hands', label: 'Hands' },
          { key: 'feet', label: 'Feet' },
        ],
      },
    ],
    layers: [
      { id: 'clothing', order: 1, occludesLower: false },
      { id: 'armor', order: 2, occludesLower: true },
    ],
    defaultWearModel: {
      kind: 'scalar',
      max: 100,
      degradationBands: [
        { maxPct: 50, label: 'Worn', statMods: { ac: -1 } },
        { maxPct: 0, label: 'Broken', statMods: { ac: -2 } },
      ],
    },
  },
  inventoryBudget: {
    mode: 'weight_tiers',
    tiers: [
      { key: 'none', label: 'Unencumbered', maxLoadExpr: 'attr.STR * 5' },
      { key: 'encumbered', label: 'Encumbered (-10 ft)', maxLoadExpr: 'attr.STR * 10', narrative: { exposeTo: 'an', proseCue: 'Weighed down by heavy gear.' } },
      { key: 'heavily_encumbered', label: 'Heavily Encumbered (-20 ft)', maxLoadExpr: 'attr.STR * 15', narrative: { exposeTo: 'an', proseCue: 'Struggling under an extreme pack load.' } },
    ],
  },
  hookGuardrails: { maxDepth: 4, defaultOncePerTx: true },
  hooks: [],
  companionSync: { castDefaultRole: 'ally', timeTickOnWthMinutes: true, exposeWthWeatherAndDate: true },
  ui: {
    panelTitle: 'D&D 5.5 SRD',
    sheet: {
      nameInput: {
        enabled: true,
        label: 'Name',
        placeholder: 'Enter character name...',
        buttonLabel: 'Rename',
        placement: 'header',
      },
    },
    quickActions: [
      { id: 'roll', label: 'Check', command: '/roll', targetKind: 'check', targetId: 'check' },
      { id: 'attack', label: 'Attack', command: '/roll attack', targetKind: 'check', targetId: 'attack' },
      { id: 'save', label: 'Save', command: '/roll save', targetKind: 'check', targetId: 'save' },
      { id: 'undo', label: 'Undo', command: '/undo', targetKind: 'spend', targetId: 'undo' },
    ],
    nodeBudget: { maxVisibleListRows: 12, maxLogEntries: 3 },
  },
  context: {
    boxPrefix: '[System:',
    genreCue: 'Heroic fantasy dungeon delving following D&D 5.5 (SRD 5.2.1) conventions.',
    maxAnChars: 1200,
    maxMemoryChars: 1800,
    compactBodyAndRestraints: true,
    anLines: [{ label: 'HP', expr: "res.hp + '/' + res.hp.max", priority: 100 }],
    memoryLines: [
      { label: 'AC', expr: 'derived.ac', priority: 85 },
      { label: 'PB', expr: "'+' + derived.pb", priority: 80 },
      { label: 'Spell DC', expr: 'derived.spellSaveDc', priority: 70 },
    ],
  },
  observer: {
    trackedResources: ['hp', 'tempHp', 'hitDice'],
    maxExtraJsonFields: 6,
    extraJsonFields: {},
    promptRules: ['Only emit numeric deltas; never narrate system boxes.'],
    doIntentCategories: [
      { key: 'attack', description: 'Weapon or spell attack', routeToCheckId: 'attack' },
      { key: 'save', description: 'Saving throw against hazard', routeToCheckId: 'save' },
      { key: 'check', description: 'Ability or skill check', routeToCheckId: 'check' },
    ],
  },
  aiPrompts: {
    storyteller: {
      systemPrompt:
        'You are an impartial D&D 5.5 (SRD 5.2.1) Dungeon Master guiding {{actor.name}} ({{actor.archetypes | Adventurer}}, Lv.{{actor.level}}) through {{stage.name | the current location}} ({{stage.fields.biome | Dungeon}}). Present stakes and consequences vividly without rolling dice or printing [System: boxes.',
      mode: 'replace',
      priority: 980,
    },
    author_note: {
      systemPrompt:
        'Write grounded second-person fantasy prose honoring {{stage.fields.lighting | Bright Light}} and {{stage.fields.terrain | Normal}} conditions.',
      mode: 'replace',
      priority: 930,
    },
    observer: {
      systemPrompt:
        'D&D 5.5 Rules: Report numeric deltas only for hp, tempHp, and hitDice. Classify explicit attacks, saving throws, or ability checks under intent.',
      mode: 'append',
    },
    npc_dialogue: {
      systemPrompt:
        'Voice NPCs in {{stage.name | this location}} ({{stage.fields.dangerTier | Tier 1}}) with grounded fantasy diction fitting their motives and the party.',
      mode: 'replace',
    },
    event_narrator: {
      systemPrompt:
        'Integrate the complication ({{event | a sudden encounter}}) naturally into {{stage.name | the current location}} ({{stage.fields.biome | Dungeon}}).',
      mode: 'replace',
    },
  },
};

const ref = JSON.parse(fs.readFileSync(REF_LOREBOOK, 'utf8'));
const baseContextConfig = ref.entries[0]?.contextConfig || {
  prefix: '',
  suffix: '\n',
  tokenBudget: 1,
  reservedTokens: 0,
  budgetPriority: 400,
  trimDirection: 'trimBottom',
  insertionType: 'newline',
  maximumTrimType: 'sentence',
  insertionPosition: -1,
};

const manifestEntry = {
  id: 'entry-dnd55-ruleset-manifest',
  displayName: 'LitRPG: Ruleset Manifest',
  keys: [],
  secondaryKeys: [],
  comment: 'D&D 5.5 / SRD 5.2.1 RulesetManifest v1.5 (CC-BY-4.0). Loaded by LitRPG-Naiscript; kept disabled so JSON never enters story context.',
  text: [
    MANIFEST_MARKER,
    '# D&D 5.5 (SRD 5.2.1) Ruleset Manifest',
    DATA_START,
    JSON.stringify(DND55_FULL_MANIFEST, null, 2),
    DATA_END,
  ].join('\n'),
  caseSensitive: false,
  searchRange: 1000,
  enabled: false,
  forceActivation: false,
  nonStoryActivatable: false,
  keyRelative: false,
  category: CATEGORY_ID,
  loreBiasGroups: [],
  contextConfig: baseContextConfig,
};

const singleCategory = {
  ...(ref.categories[0] || {}),
  id: CATEGORY_ID,
  name: CATEGORY_NAME,
  enabled: true,
};

const normalizedEntries = ref.entries.map((e) => ({
  ...e,
  enabled: false,
  category: CATEGORY_ID,
}));

const outLorebook = {
  lorebookVersion: 5,
  settings: ref.settings || {},
  categories: [singleCategory],
  entries: [manifestEntry, ...normalizedEntries],
};

fs.mkdirSync(OUT_DIR, { recursive: true });
const outText = JSON.stringify(outLorebook, null, 2);
fs.writeFileSync(OUT_FILE, outText, 'utf8');
console.log(
  `Built ${path.relative(ROOT, OUT_FILE)} (${Buffer.byteLength(outText, 'utf8')} bytes, ${outLorebook.categories.length} category '${CATEGORY_NAME}', ${outLorebook.entries.length} entries)`
);
