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
  chargen: [],
  equipment: { slotGroups: [] },
  hookGuardrails: { maxDepth: 4, defaultOncePerTx: true },
  hooks: [],
  companionSync: { castDefaultRole: 'ally', timeTickOnWthMinutes: true, exposeWthWeatherAndDate: true },
  ui: {
    panelTitle: 'LitRPG-Naiscript',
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
};
