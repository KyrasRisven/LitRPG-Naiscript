export const DND55_MANIFEST = {
  schemaVersion: 1,
  id: 'dnd55_srd',
  name: 'D&D 5.5 (SRD 5.2.1)',
  version: '1.5.0',
  description: 'Default d20 baseline ruleset.',
  lorebookModeDefault: 'merge',
  attributes: [
    { key: 'STR', label: 'Strength', min: 1, max: 30, defaultValue: 10, modExpr: 'floor((val - 10) / 2)', benchmarks: [{ max: 7, prose: 'frail' }, { max: 13, prose: 'average' }, { max: 17, prose: 'powerfully built' }, { max: 30, prose: 'superhuman' }] },
    { key: 'DEX', label: 'Dexterity', min: 1, max: 30, defaultValue: 10, modExpr: 'floor((val - 10) / 2)' },
    { key: 'CON', label: 'Constitution', min: 1, max: 30, defaultValue: 10, modExpr: 'floor((val - 10) / 2)' },
    { key: 'INT', label: 'Intelligence', min: 1, max: 30, defaultValue: 10, modExpr: 'floor((val - 10) / 2)' },
    { key: 'WIS', label: 'Wisdom', min: 1, max: 30, defaultValue: 10, modExpr: 'floor((val - 10) / 2)' },
    { key: 'CHA', label: 'Charisma', min: 1, max: 30, defaultValue: 10, modExpr: 'floor((val - 10) / 2)' },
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
  roles: {
    pc: { key: 'pc', label: 'Player Character', defaultName: 'Adventurer', archetypeLabel: 'Class', hooks: [] },
  },
  ui: {
    profileFields: [
      { key: 'species', label: 'Species', includeInSummary: true },
      { key: 'background', label: 'Background', includeInSummary: true },
    ],
  },
  collections: {
    archetypes: { label: 'Class', count: 1, allowDuplicates: false, recalcStatsOnChange: true },
    traits: { label: 'Trait', defaultCount: 2 },
  },
  chargen: [],
  equipment: {
    capabilities: ['hands', 'legs', 'speech', 'vision', 'somatic', 'verbal', 'item_use', 'movement', 'rest_recovery', 'escape_self'],
    slotGroups: [],
  },
  hookGuardrails: { maxDepth: 4, defaultOncePerTx: true },
  hooks: [],
  companionSync: { castDefaultRole: 'ally', timeTickOnWthMinutes: true, exposeWthWeatherAndDate: true },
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
};

export const MAID_MANIFEST = {
  ...DND55_MANIFEST,
  id: 'maid_rpg',
  name: 'Maid RPG',
  attributes: [
    { key: 'Affection', label: 'Affection', min: 0, max: 6, defaultValue: 3, modExpr: 'val', zeroAutoFail: true },
    { key: 'Athletics', label: 'Athletics', min: 0, max: 6, defaultValue: 2, modExpr: 'val', zeroAutoFail: true },
    { key: 'Will', label: 'Will', min: 0, max: 6, defaultValue: 2, modExpr: 'val', zeroAutoFail: true },
  ],
  derivedStats: [{ key: 'spirit', label: 'Spirit', formulaExpr: 'attr.Will * 10' }],
  resources: [
    {
      key: 'stress', label: 'Stress', kind: 'pool', direction: 'accumulate', min: 0, maxExpr: 'derived.spirit', startExpr: '0',
      thresholds: [
        { id: 'tragedy', priority: 100, when: "res.stress > derived.spirit && tx.sourceTag == 'romantic_activity'", actions: [{ op: 'delta_resource', target: 'self', resource: 'favor', expr: '-(4d6)', sourceTag: 'tragedy' }] },
        { id: 'explosion', priority: 40, when: 'res.stress > derived.spirit', actions: [{ op: 'apply_condition', target: 'self', key: 'stress_explosion' }] },
      ],
    },
    { key: 'favor', label: 'Favor', kind: 'currency', direction: 'unbounded', min: null, maxExpr: null, startExpr: 'attr.Affection * 2', spendLockedDuringLoss: true },
  ],
  conditions: {
    stress_explosion: { key: 'stress_explosion', label: 'Stress Explosion', narrative: { exposeTo: 'an', proseCue: 'Overwhelmed and acting out dramatically.' } },
  },
  resolution: {
    defaultCheckId: 'combat',
    checks: {
      combat: {
        id: 'combat', label: 'Opposed Contest', mode: 'opposed', dieMin: 0, sideAggregation: 'sum', allowVoluntaryConcede: true,
        channels: { main: { diceExpr: '1d6' } },
        totalExpr: 'effectiveAttr <= 0 ? 0 : (max(0, ch.main.sum + dieMod) * effectiveAttr) + resultMod',
        tieOutcome: 'defender_wins',
      },
    },
  },
};

export const GURPS_MANIFEST = {
  ...DND55_MANIFEST,
  id: 'gurps_4e',
  name: 'GURPS 4e',
  attributes: [
    { key: 'ST', label: 'Strength', min: 1, max: 30, defaultValue: 10, modExpr: 'val' },
    { key: 'HT', label: 'Health', min: 1, max: 30, defaultValue: 10, modExpr: 'val' },
  ],
  derivedStats: [{ key: 'bl', label: 'Basic Lift', formulaExpr: '(attr.ST * attr.ST) / 5' }],
  resources: [
    { key: 'fp', label: 'FP', kind: 'pool', direction: 'deplete', min: 0, maxExpr: 'attr.HT', startExpr: 'max', overflowTo: { targetType: 'resource', key: 'hp' } },
    { key: 'hp', label: 'HP', kind: 'pool', direction: 'deplete', min: null, maxExpr: 'attr.ST', startExpr: 'max' },
  ],
  inventoryBudget: {
    mode: 'weight_tiers',
    tiers: [
      { key: 'none', label: 'No Encumbrance', maxLoadExpr: 'derived.bl' },
      { key: 'light', label: 'Light', maxLoadExpr: 'derived.bl * 2', statMults: { Sprint: 0.75 }, rollMods: { dodge: -1 } },
      { key: 'heavy', label: 'Heavy', maxLoadExpr: 'derived.bl * 6', statMults: { Sprint: 0.25 }, rollMods: { dodge: -3 } },
    ],
  },
  resolution: {
    defaultCheckId: 'skill_3d6',
    hitLocations: [
      { key: 'skull', label: 'Skull', hitMod: -7, dmgMult: 4 },
      { key: 'torso', label: 'Torso', hitMod: 0, dmgMult: 1 },
    ],
    checks: {
      skill_3d6: {
        id: 'skill_3d6', label: '3d6 Roll-Under', mode: 'target_number',
        channels: { main: { diceExpr: '3d6' } },
        totalExpr: 'ch.main.sum',
        outcomes: [
          { id: 'crit_ok', label: 'Critical Success', when: 'total <= 4 || (total == 5 && dc >= 15) || (total == 6 && dc >= 16)' },
          { id: 'crit_fail', label: 'Critical Failure', when: 'total == 18 || (total == 17 && dc <= 15)' },
          { id: 'ok', label: 'Success', when: 'total <= dc' },
          { id: 'fail', label: 'Failure', when: 'true' },
        ],
      },
      melee_attack: {
        id: 'melee_attack', label: 'Attack Sequence', mode: 'chained',
        steps: [
          { id: 'to_hit', label: 'Attack Roll', checkId: 'skill_3d6', onFail: 'stop' },
          { id: 'active_def', label: 'Active Defense', checkId: 'skill_3d6', onPass: 'stop' },
        ],
      },
    },
  },
};

export const COC7E_MANIFEST = {
  ...DND55_MANIFEST,
  id: 'coc_7e',
  name: 'Call of Cthulhu 7e',
  attributes: [{ key: 'POW', label: 'Power', min: 1, max: 100, defaultValue: 50, modExpr: 'val' }],
  derivedStats: [],
  resources: [
    { key: 'san', label: 'Sanity', kind: 'pool', direction: 'deplete', min: 0, maxExpr: '99', startExpr: 'attr.POW' },
    { key: 'luck', label: 'Luck', kind: 'pool', direction: 'deplete', min: 0, maxExpr: '99', startExpr: '50' },
  ],
  resolution: {
    defaultCheckId: 'skill_d100',
    checks: {
      skill_d100: {
        id: 'skill_d100', label: 'Percentile Check', mode: 'target_number',
        channels: { main: { diceExpr: 'd100b(bp)' } },
        rollModeSupport: ['bonus_penalty'],
        totalExpr: 'ch.main.sum',
        outcomes: [
          { id: 'crit', label: 'Critical', when: 'total == 1' },
          { id: 'extreme', label: 'Extreme', when: 'total <= floor(dc / 5)' },
          { id: 'hard', label: 'Hard', when: 'total <= floor(dc / 2)' },
          { id: 'regular', label: 'Regular', when: 'total <= dc' },
          { id: 'fumble', label: 'Fumble', when: 'total == 100 || (dc < 50 && total >= 96)' },
          { id: 'fail', label: 'Failure', when: 'true' },
        ],
        pushRoll: { allowedWhen: "outcome == 'fail'", onPushFail: [{ op: 'prime_cue', textExpr: "'PUSHED FAIL'" }] },
      },
    },
  },
};

export const MULTI_SYSTEM_MANIFEST = {
  ...DND55_MANIFEST,
  id: 'multi_system',
  name: 'Multi-System Matrix',
  attributes: [
    { key: 'Agility', label: 'Agility', valueType: 'die_step', steps: [4, 6, 8, 10, 12], min: 4, max: 12, defaultValue: 6, modExpr: 'val' },
    { key: 'Pool', label: 'Pool', min: 1, max: 10, defaultValue: 4, modExpr: 'val' },
  ],
  resources: [{ key: 'hunger', label: 'Hunger', kind: 'counter', direction: 'accumulate', min: 0, maxExpr: '5', startExpr: '2' }],
  tables: {
    power_table: { id: 'power_table', label: 'Power Table', kind: 'matrix_2d', rows: [10, 20], cols: [3, 6, 10], cells: [[1, 3, 7], [2, 5, 10]] },
  },
  resolution: {
    defaultCheckId: 'v5_check',
    checks: {
      v5_check: {
        id: 'v5_check', label: 'Hunger Pool', mode: 'target_number',
        channels: {
          normal: { diceExpr: '(max(0, attr.Pool - res.hunger))d10', tag: 'normal' },
          hunger: { diceExpr: '(min(attr.Pool, res.hunger))d10', tag: 'hunger' },
        },
        totalExpr: "ch.normal.count('r >= 6') + ch.hunger.count('r >= 6') + floor((ch.normal.count('r == 10') + ch.hunger.count('r == 10')) / 2) * 2",
        secondaryOutcomes: [
          { id: 'messy_crit', label: 'Messy Critical', when: "total >= dc && (ch.normal.count('r == 10') + ch.hunger.count('r == 10')) >= 2 && ch.hunger.count('r == 10') >= 1", actions: [{ op: 'prime_cue', textExpr: "'MESSY CRIT'" }] },
        ],
      },
      sw_chain: {
        id: 'sw_chain', label: 'Sword World Chain', mode: 'target_number',
        channels: { main: { diceExpr: '2d6!>=10' } },
        totalExpr: 'ch.main.sum',
      },
      genesys_multi: {
        id: 'genesys_multi', label: 'Genesys Symbols', mode: 'multi_axis',
        channels: {
          ability: { diceExpr: '2d2', faces: [{ success: 1, advantage: 0 }, { success: 0, advantage: 2 }] },
          difficulty: { diceExpr: '1d2', faces: [{ failure: 1, threat: 0 }, { failure: 0, threat: 1 }] },
        },
        axes: {
          netSuccess: 'ch.all.sym.success - ch.all.sym.failure',
          netAdvantage: 'ch.all.sym.advantage - ch.all.sym.threat',
        },
      },
    },
  },
};

export const ERO_TRAP_OVERLAY_MANIFEST = {
  schemaVersion: 1,
  extends: 'dnd55_srd',
  id: 'velvet_labyrinth',
  name: 'Velvet Labyrinth',
  version: '1.5.0',
  description: 'Ero-trap dungeon overlay extending D&D 5.5.',
  lorebookModeDefault: 'merge',
  modules: { deathSaves: false },
  equipment: {
    capabilities: ['hands', 'legs', 'speech', 'vision', 'somatic', 'verbal', 'item_use', 'movement', 'rest_recovery', 'escape_self'],
    slotGroups: [],
  },
  resources: [
    { key: 'stamina', label: 'Stamina', kind: 'pool', direction: 'deplete', min: 0, maxExpr: '100', startExpr: 'max' },
    {
      key: 'arousal', label: 'Arousal', kind: 'pool', direction: 'accumulate', min: 0, maxExpr: '100', startExpr: '0',
      stateBands: [
        { min: 40, max: 69, anCue: 'Flushed and distracted.', priority: 70 },
        { min: 70, max: 100, anCue: 'Trembling on the edge of overwhelm.', priority: 90 },
      ],
      onMaxCycle: {
        resetToExpr: '25',
        cycleCounterKey: 'climax_count',
        incomingMultPerCycle: 0.15,
        actions: [
          { op: 'delta_resource', target: 'self', resource: 'stamina', expr: '-20', sourceTag: 'climax' },
          { op: 'apply_condition', target: 'self', key: 'refractory_stun', durationExpr: '1', unit: 'turns' },
        ],
      },
    },
  ],
  conditions: {
    refractory_stun: { key: 'refractory_stun', label: 'Refractory Stun', blocksCapabilities: ['movement', 'item_use'], narrative: { exposeTo: 'an', proseCue: 'Legs trembling from refractory stun.', priority: 85 } },
    force_fear: { key: 'force_fear', label: 'Fear', opposes: ['force_fearless'], narrative: { exposeTo: 'an', proseCue: 'Gripped by unnatural terror.', priority: 80 } },
    force_fearless: { key: 'force_fearless', label: 'Fearless', opposes: ['force_fear'], narrative: { exposeTo: 'an', proseCue: 'Unshakable supernatural calm.', priority: 80 } },
    armor_shredded: { key: 'armor_shredded', label: 'Armor Shredded', statMods: { ac: -3 }, narrative: { exposeTo: 'an', proseCue: 'Outer garment torn and hanging in shreds.', priority: 75 } },
  },
  equipment: {
    slotGroups: [],
    layers: [
      { id: 'under', order: 1, occludesLower: false },
      { id: 'clothing', order: 2, occludesLower: true },
      { id: 'restraint_outer', order: 4, occludesLower: true },
    ],
    defaultWearModel: {
      kind: 'by_damage_type',
      max: 100,
      byDamageType: { acid: 100, slash: 100 },
      degradationBands: [
        { maxPct: 50, label: 'Tattered', statMods: { ac: -1 }, narrative: { exposeTo: 'an', proseCue: 'Clothing visibly frayed.' } },
        { maxPct: 0, label: 'Shredded', statMods: { ac: -3 }, applyCondition: 'armor_shredded' },
      ],
    },
  },
  restraints: {
    enforceOuterLayerOcclusion: true,
    restraints: {
      crystal_armbinder: {
        zones: ['arms', 'wrists'],
        layerId: 'restraint_outer',
        tightness: 3,
        maxTightness: 5,
        wear: 80,
        cutResistant: true,
        blocksCapabilities: ['hands', 'somatic', 'item_use'],
        narrative: { exposeTo: 'an', proseCue: 'Arms locked behind back in a crystal armbinder.', priority: 95 },
        lock: {
          lockType: 'crystal',
          keyTags: ['magic_key'],
          pickable: true,
          pickCheckId: 'check',
          pickDcExpr: '16',
          requiresCapabilities: ['hands'],
          requiresExpr: 'res.arousal < 25',
          unlockAtMinutes: 60,
          escapeRateMult: 0.7,
          narrative: { exposeTo: 'an', proseCue: 'Sealed by a shimmering crystal clasp.' },
        },
        escapeMethods: [
          { method: 'struggle', checkId: 'check', dcExpr: '14 + item.tightness', costResource: 'stamina', costExpr: '10', progressExpr: '20', onFail: [{ op: 'delta_resource', target: 'self', resource: 'arousal', expr: '8', sourceTag: 'struggle' }] },
          { method: 'ally_rescue', checkId: 'check', dcExpr: '12', requiresToolTag: 'binding_shears' },
        ],
      },
    },
  },
  relationships: {
    edgeTypes: [
      { key: 'strings', label: 'Strings', directed: true, allowMutual: true, allowMultipleSources: true, weighted: true, minValue: 0, defaultValue: 0, spendable: true, proseTemplate: '{{from}} holds {{value}} Strings over {{to}}.', hooks: [] },
      { key: 'keyholder', label: 'Keyholder', directed: true, allowMutual: false, allowMultipleSources: false, proseTemplate: '{{from}} holds the key to {{to}}.', hooks: [] },
    ],
  },
  decks: {
    oracle_tarot: {
      id: 'oracle_tarot', label: 'Oracle Tarot', autoReshuffleOnEmpty: true, supportsHand: true,
      cards: [
        { id: 'tower', label: 'XVI — The Tower', arcana: 'major', proseCue: 'Sudden upheaval shatters security.', reversedCue: 'A narrowly averted disaster.' },
        { id: 'star', label: 'XVII — The Star', arcana: 'major', proseCue: 'Quiet hope after ruin.' },
      ],
    },
  },
  safetyOverride: {
    command: '/safeword',
    lines: ['HARD_LINE_DEMO'],
    veils: ['SOFT_VEIL_DEMO'],
    fadeToBlackOnTrigger: true,
    actions: [
      { op: 'remove_restraint', target: 'self', zoneOrKey: '*', force: true },
      { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '-999', sourceTag: 'safeword' },
    ],
  },
  resolution: {
    defaultCheckId: 'check',
    checks: {},
    defeatConditions: [
      { id: 'captured', label: 'Captured & Bound', priority: 100, when: "res.stamina <= 0 && !hasCapability('hands')", actions: [{ op: 'prime_cue', textExpr: "'DEFEAT: Captured'" }] },
    ],
  },
  hooks: [
    { id: 'battlebabe_guard', trigger: 'onIntimacy', when: "hasTrait('battlebabe_guard')", actions: [{ op: 'cancel_partner_hook', scope: 'onIntimacy' }, { op: 'delta_edge', edgeType: 'strings', from: 'self', to: 'partner', expr: '1' }] },
  ],
  ui: {
    panelTitle: 'Velvet Labyrinth',
    quickActions: [
      { id: 'struggle', label: 'Struggle', command: '/struggle', targetKind: 'check', targetId: 'check', when: "!hasCapability('hands')" },
      { id: 'safeword', label: 'Safe Word', command: '/safeword', targetKind: 'safety', targetId: 'safetyOverride' },
    ],
    nodeBudget: { maxVisibleListRows: 12, maxLogEntries: 3 },
  },
  context: {
    boxPrefix: '[System:',
    genreCue: 'Perilous adult fantasy trap-labyrinth focusing on composure and clever escapes.',
    maxAnChars: 240,
    maxMemoryChars: 360,
    compactBodyAndRestraints: true,
    anLines: [
      { label: 'Stamina', expr: "res.stamina + '/' + res.stamina.max", priority: 100 },
      { label: 'Filler', expr: "'X'.repeat ? 'a' : 'verbose optional low priority status note'", priority: 5 },
    ],
    memoryLines: [{ label: 'GenreNote', expr: "'Active labyrinth delve.'", priority: 80 }],
  },
};

export const CRUNCH_SIM_MANIFEST = {
  ...DND55_MANIFEST,
  id: 'crunch_sim',
  name: 'Heavy Crunch Test',
  attributes: [
    { key: 'STR', label: 'Strength', min: 1, max: 900, defaultValue: 120, modExpr: 'trunc((val - 100) / 10)' },
    { key: 'HEC', label: 'Hand-Eye', min: 1, max: 900, defaultValue: 110, modExpr: 'trunc((val - 100) / 10)' },
    { key: 'AGI', label: 'Agility', min: 1, max: 900, defaultValue: 130, modExpr: 'trunc((val - 100) / 10)' },
  ],
  derivedStats: [
    { key: 'sprint', label: 'Sprint', formulaExpr: '10' },
    { key: 'attacksPerRound', label: 'APR', formulaExpr: '2' },
    { key: 'baseCa', label: 'Base CA', formulaExpr: '10' },
    { key: 'totalCa', label: 'Total CA', formulaExpr: '25' },
  ],
  resources: [
    { key: 'lp', label: 'LP', kind: 'pool', direction: 'deplete', min: 0, maxExpr: '40', startExpr: 'max' },
    {
      key: 'coins', label: 'Coins', kind: 'currency', direction: 'deplete', min: 0, maxExpr: null, startExpr: '0',
      denominations: [
        { key: 'cp', label: 'Copper', ratioToBase: 1, weightPerUnit: 1 / 240 },
        { key: 'sp', label: 'Silver', ratioToBase: 40, weightPerUnit: 1 / 240 },
        { key: 'gp', label: 'Gold', ratioToBase: 10000, weightPerUnit: 1 / 240 },
      ],
    },
  ],
  skills: {
    skills: {
      swordsmanship: {
        key: 'swordsmanship', label: 'Swordsmanship',
        relatedAttrs: [{ attr: 'STR' }, { attr: 'HEC' }, { attr: 'AGI' }],
        attrCombine: 'avg_trunc',
        learningCurve: { initialPenalty: -20, bypassAtChargenPoints: 5, decayPerUse: 1, maxUseDecaysPerDay: 2 },
        pointCurveExpr: 'val < 5 ? 0 : trunc((val - 5) / 2)',
      },
    },
  },
  anatomy: {
    biometrics: [
      { key: 'height_in', label: 'Height', rollOrFormulaExpr: '68', unit: 'in', min: 36, max: 96 },
      { key: 'weight_lb', label: 'Weight', rollOrFormulaExpr: "trunc(biometric('height_in') * 2.5)", unit: 'lb', min: 40, max: 400 },
      { key: 'vision', label: 'Vision', rollOrFormulaExpr: '30', min: 0, max: 100, optimalTarget: 50 },
    ],
    zones: {
      head: { key: 'head', label: 'Head', hpExpr: 'trunc(res.lp.max * 3 * 0.08)', vital: true, adjacentParts: ['neck'] },
      upper_arm_r: { key: 'upper_arm_r', label: 'Right Upper Arm', hpExpr: 'trunc(res.lp.max * 3 * 0.05)', capMainHpLossToLocation: true, distalChildren: ['lower_arm_r', 'hand_r'], carrySide: 'right', wearerFitAttrs: ['height_in', 'weight_lb'] },
    },
    garmentFitToleranceDefault: 0.9,
  },
  compositeUnits: {
    warfare_squad: { key: 'warfare_squad', label: 'Squad', memberCountExpr: '10', memberArchetypeKey: 'soldier', reducers: { lp: 'sum', ca: 'avg', drive: 'avg', sprint: 'min' }, roundScale: 'warfare' },
  },
  tables: {
    crafting_curve: {
      id: 'crafting_curve', label: 'Crafting Curve', kind: 'list_1d', columns: ['quality'],
      entries: [
        { range: '1-50', label: 'Rushed', values: { quality: 60 } },
        { range: '51-100', label: 'Normal', values: { quality: 100 } },
        { range: '101-200', label: 'Masterwork', values: { quality: 140 } },
      ],
    },
    mishaps_10k: {
      id: 'mishaps_10k', label: 'Mishaps 10k', kind: 'sharded_table', dice: '1d10000',
      totalEntries: 10000, shardPrefix: 'LitRPG Table: Mishaps [', shardSize: 500, shardFormat: 'compact_tsv',
      shardIndex: [
        { min: 1, max: 500, entryName: 'LitRPG Table: Mishaps [1-500]' },
        { min: 501, max: 1000, entryName: 'LitRPG Table: Mishaps [501-1000]' },
        { min: 1001, max: 1500, entryName: 'LitRPG Table: Mishaps [1001-1500]' },
      ],
      memoizeScope: 'actor',
      memoizeKeyExpr: "choice.spellKey + ':' + choice.chant",
    },
  },
  resolution: {
    defaultCheckId: 'melee_two_tier',
    roundScales: { combat: { label: 'Combat', secondsPerRound: 3 }, warfare: { label: 'Warfare', secondsPerRound: 1800 } },
    defaultRoundScale: 'combat',
    initiativeSource: { mode: 'roll', checkId: 'init_roll', passesPerRoundExpr: 'derived.attacksPerRound', passSpacingExpr: '3' },
    checks: {
      init_roll: { id: 'init_roll', label: 'Initiative', mode: 'target_number', channels: { main: { diceExpr: '1d10' } }, totalExpr: 'ch.main.sum' },
      melee_two_tier: {
        id: 'melee_two_tier', label: 'Two-Tier Attack', mode: 'target_number', channels: { main: { diceExpr: '1d100' } }, totalExpr: 'ch.main.sum',
        attackHitBands: {
          baseDefenseExpr: 'defender.derived.baseCa',
          totalDefenseExpr: 'defender.derived.totalCa',
          onArmorOnlyHit: [{ op: 'damage_item', target: 'defender', slotOrItem: 'chest', expr: '10', damageType: 'hacking' }],
        },
      },
      door_bash_physics: {
        id: 'door_bash_physics', label: 'Door Bash', mode: 'simulation',
        inputs: [{ key: 'doorThicknessCm', label: 'Thickness', kind: 'number', defaultExpr: '5' }],
        variables: [
          { key: 'newtons', expr: "biometric('weight_lb') * derived.sprint * 0.046" },
          { key: 'threshold', expr: 'choice.doorThicknessCm * 12' },
        ],
        outcomes: [
          { id: 'shatter', label: 'Shatters', when: 'sim.newtons >= sim.threshold * 1.5', outputs: { impact: 'sim.newtons' } },
          { id: 'open', label: 'Opens', when: 'sim.newtons >= sim.threshold', outputs: { impact: 'sim.newtons' } },
          { id: 'bounce', label: 'Bounces', when: 'true' },
        ],
      },
      blacksmith_crafting: {
        id: 'blacksmith_crafting', label: 'Smithing', mode: 'simulation',
        inputs: [
          { key: 'timePct', label: 'Time %', kind: 'number', defaultExpr: '120' },
          { key: 'toolQualityPct', label: 'Tool %', kind: 'number', defaultExpr: '100' },
        ],
        variables: [
          { key: 'effectiveTimePct', expr: 'trunc(choice.timePct * (choice.toolQualityPct / 100))' },
          { key: 'qualityPct', expr: "clamp(trunc(lookup1d('crafting_curve', sim.effectiveTimePct, 'quality')), 10, 200)" },
        ],
        outcomes: [
          { id: 'masterwork', label: 'Masterwork', when: 'sim.qualityPct >= 130', itemMutations: [{ prop: 'qualityPct', expr: 'sim.qualityPct' }, { prop: 'damageMult', expr: '1.2' }] },
          { id: 'standard', label: 'Standard', when: 'true', itemMutations: [{ prop: 'qualityPct', expr: 'sim.qualityPct' }] },
        ],
      },
    },
  },
  progression: {
    mode: 'xp_levels',
    perArchetypeProgression: true,
    maxLevelsPerSession: 1,
    archetypeXpTriggers: [
      { archetypeKey: 'sorcerer', when: "choice.tag == 'spell_kill'", xpExpr: '100' },
      { archetypeKey: 'assassin', when: "choice.tag == 'spell_kill'", xpExpr: '50' },
    ],
  },
};
