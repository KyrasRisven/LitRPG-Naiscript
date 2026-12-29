import type { RulesetManifest } from '../core/types.ts';

/** Built-in default D&D 5.5 (SRD 5.2.1) RulesetManifest v1.5 fallback. */
export const DEFAULT_DND55_MANIFEST: RulesetManifest = {
  schemaVersion: 1,
  id: 'dnd55_srd',
  name: 'D&D 5.5 (SRD 5.2.1)',
  version: '1.5.0',
  description: 'Built-in default d20 ruleset manifest.',
  lorebookModeDefault: 'merge',
  attributes: [
    { key: 'STR', label: 'Strength', shortLabel: 'STR', min: 1, max: 30, defaultValue: 10, modExpr: 'floor((val - 10) / 2)', benchmarks: [{ max: 7, prose: 'frail' }, { max: 13, prose: 'average' }, { max: 17, prose: 'powerfully built' }, { max: 30, prose: 'superhuman' }] },
    { key: 'DEX', label: 'Dexterity', shortLabel: 'DEX', min: 1, max: 30, defaultValue: 10, modExpr: 'floor((val - 10) / 2)', benchmarks: [{ max: 7, prose: 'clumsy' }, { max: 13, prose: 'average' }, { max: 17, prose: 'lithe and quick' }, { max: 30, prose: 'uncanny reflexes' }] },
    { key: 'CON', label: 'Constitution', shortLabel: 'CON', min: 1, max: 30, defaultValue: 10, modExpr: 'floor((val - 10) / 2)', benchmarks: [{ max: 7, prose: 'sickly' }, { max: 13, prose: 'healthy' }, { max: 17, prose: 'tireless' }, { max: 30, prose: 'unyielding' }] },
    { key: 'INT', label: 'Intelligence', shortLabel: 'INT', min: 1, max: 30, defaultValue: 10, modExpr: 'floor((val - 10) / 2)' },
    { key: 'WIS', label: 'Wisdom', shortLabel: 'WIS', min: 1, max: 30, defaultValue: 10, modExpr: 'floor((val - 10) / 2)' },
    { key: 'CHA', label: 'Charisma', shortLabel: 'CHA', min: 1, max: 30, defaultValue: 10, modExpr: 'floor((val - 10) / 2)' },
  ],
  derivedStats: [
    { key: 'pb', label: 'PB', formulaExpr: '2 + floor((actor.level - 1) / 4)' },
    { key: 'ac', label: 'AC', formulaExpr: '10 + mod.DEX', min: 5, overrideHookable: true },
    { key: 'critThreshold', label: 'Crit', formulaExpr: '20', min: 15, max: 20 },
  ],
  resources: [
    { key: 'tempHp', label: 'Temp HP', kind: 'pool', direction: 'deplete', min: 0, maxExpr: '999', startExpr: '0', nonStacking: true },
    { key: 'hp', label: 'HP', kind: 'pool', direction: 'deplete', min: 0, maxExpr: '20 + mod.CON * actor.level', startExpr: 'max', absorptionChain: ['tempHp', 'hp'] },
  ],
  resolution: {
    defaultCheckId: 'check',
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
    },
  },
  spendActions: [],
  roles: {},
  collections: {
    archetypes: { label: 'Class', count: 1, allowDuplicates: false, recalcStatsOnChange: true },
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
          Fighter: [{ key: 'longsword', name: 'Longsword', slot: 'main_hand', equipped: true }],
          Wizard: [{ key: 'quarterstaff', name: 'Quarterstaff', slot: 'main_hand', equipped: true }],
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
  equipment: { slotGroups: [] },
  hookGuardrails: { maxDepth: 4, defaultOncePerTx: true },
  hooks: [],
  companionSync: { castDefaultRole: 'ally', timeTickOnWthMinutes: true, exposeWthWeatherAndDate: true },
  ui: {
    panelTitle: 'LitRPG-Naiscript',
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
      { id: 'roll', label: 'Roll', command: '/roll', targetKind: 'check', targetId: 'check' },
      { id: 'undo', label: 'Undo', command: '/undo', targetKind: 'spend', targetId: 'undo' },
    ],
    nodeBudget: { maxVisibleListRows: 12, maxLogEntries: 3 },
  },
  context: {
    boxPrefix: '[System:',
    genreCue: 'Classic high-fantasy dungeon delving.',
    maxAnChars: 1200,
    maxMemoryChars: 1800,
    compactBodyAndRestraints: true,
    anLines: [{ label: 'HP', expr: "res.hp + '/' + res.hp.max", priority: 100 }],
    memoryLines: [{ label: 'AC', expr: 'derived.ac', priority: 80 }],
  },
  observer: {
    trackedResources: ['hp'],
    maxExtraJsonFields: 6,
    extraJsonFields: {},
    promptRules: ['Only emit numeric deltas.'],
    doIntentCategories: [{ key: 'attack', description: 'Physical attack', routeToCheckId: 'check' }],
  },
  aiPrompts: {
    storyteller: {
      systemPrompt:
        'You are an impartial D&D 5.5 (SRD 5.2.1) Dungeon Master guiding {{actor.name}} ({{actor.archetypes | Adventurer}}, Lv.{{actor.level}}) through {{stage.name | the current location}} ({{stage.fields.biome | Dungeon}}). Present stakes and consequences vividly without printing [System: boxes.',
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
        'D&D 5.5 Rules: Report numeric deltas only for tracked resources.',
      mode: 'append',
    },
  },
};
