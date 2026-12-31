import { MANIFEST_SCHEMA_VERSION } from '../core/limits.ts';
import type { RulesetManifest } from '../core/types.ts';

/**
 * Neutral empty-shell manifest used when no ruleset lorebook is loaded.
 * Contains zero ruleset-specific stats, classes, items, tables, or prompts.
 */
export const EMPTY_SHELL_MANIFEST: RulesetManifest = {
  schemaVersion: MANIFEST_SCHEMA_VERSION,
  id: 'unloaded',
  name: 'No Ruleset Loaded',
  version: '1.0.0',
  description:
    'Import a Ruleset Manifest .lorebook file (e.g., D&D 5.5 SRD, Maid RPG, Tri-State Core, or Velvet Labyrinth) and click Reload LB in the System tab.',
  lorebookModeDefault: 'merge',
  attributes: [],
  derivedStats: [],
  resources: [],
  resolution: {
    defaultCheckId: 'roll',
    defaultDc: 10,
    checks: {
      roll: {
        id: 'roll',
        label: 'Basic Roll',
        mode: 'target_number',
        channels: { main: { diceExpr: '1d20' } },
        totalExpr: 'ch.main.sum',
      },
    },
  },
  spendActions: [],
  roles: {},
  collections: {
    archetypes: { label: 'Archetype', count: 0, allowDuplicates: false, recalcStatsOnChange: false },
    traits: { label: 'Trait', defaultCount: 0 },
  },
  chargen: [],
  equipment: { slotGroups: [] },
  hookGuardrails: { maxDepth: 4, defaultOncePerTx: true },
  hooks: [],
  companionSync: { castDefaultRole: '', timeTickOnWthMinutes: false, exposeWthWeatherAndDate: false },
  ui: {
    panelTitle: 'TTRPG Interpreter',
    actorSwitcher: false,
    actorCreateRoles: [],
    tabs: [
      { id: 'system', label: 'System' },
      { id: 'play', label: 'Play' },
    ],
    statusBadges: [
      {
        id: 'no_manifest_loaded',
        when: 'true',
        labelExpr: "'No ruleset lorebook loaded — import a .lorebook file and open the System tab to load it.'",
        tone: 'info',
      },
    ],
    bottomBar: {
      enabled: true,
      summaryExprs: ["'No ruleset loaded — import a .lorebook & open System tab'"],
      maxQuickActions: 0,
    },
    nodeBudget: { maxVisibleListRows: 8, maxLogEntries: 3 },
  },
  context: {
    boxPrefix: '[System:',
    maxAnChars: 400,
    maxMemoryChars: 400,
    anLines: [],
    memoryLines: [],
  },
  observer: {
    trackedResources: [],
    extraJsonFields: {},
    promptRules: [],
    doIntentCategories: [],
  },
};
