import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  extractLorebookManifestVersion,
  normalizeLorebookForHash,
  parseVersionCliFlags,
  resolveNextVersion,
  sha256,
  syncSourceVersionFile,
} from './lib/versioning.mjs';

const THIS_FILE = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(THIS_FILE), '..');
const { explicitBump, noBump } = parseVersionCliFlags();
const REF_LOREBOOK = 'C:/Users/Kai/.gemini/antigravity/scratch/litrpg-system/dnd55_srd_default.lorebook';
const OUT_DIR = path.join(ROOT, 'lorebooks');
const OUT_FILE = path.join(OUT_DIR, 'dnd55_srd.lorebook');

const CATEGORY_ID = 'cat-dnd-srd-database';
const CATEGORY_NAME = 'D&D 5.5 SRD Database';

const MANIFEST_MARKER = '##<!-- LITRPG_LB_RULESET_MANIFEST -->';
const DATA_START = '<!-- LITRPG_DATA_START -->';
const DATA_END = '<!-- LITRPG_DATA_END -->';

const DND55_FULL_MANIFEST = {
  schemaVersion: 25,
  id: 'dnd55_srd',
  name: 'D&D 5.5 (SRD 5.2.1)',
  version: '1.5.41',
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
    defaultStartingPts: 2,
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
    invisible: { key: 'invisible', label: 'Invisible', appearance: { prose: 'shimmering invisibly out of plain sight', imageTags: 'invisible, translucent, fading', slot: 'visibility', priority: 90, showBeneath: true }, narrative: { exposeTo: 'an', proseCue: 'Invisible to ordinary sight.', priority: 85 } },
    paralyzed: { key: 'paralyzed', label: 'Paralyzed', blocksCapabilities: ['hands', 'legs', 'speech', 'somatic', 'verbal', 'movement', 'item_use'], narrative: { exposeTo: 'an', proseCue: 'Completely paralyzed and unable to move or speak.', priority: 95 } },
    petrified: { key: 'petrified', label: 'Petrified', blocksCapabilities: ['hands', 'legs', 'speech', 'vision', 'somatic', 'verbal', 'movement', 'item_use'], appearance: { prose: 'turned completely to cold gray stone', imageTags: 'petrification, stone statue, gray skin', slot: 'skin', priority: 95 }, narrative: { exposeTo: 'an', proseCue: 'Turned to solid stone.', priority: 95 } },
    poisoned: { key: 'poisoned', label: 'Poisoned', narrative: { exposeTo: 'an', proseCue: 'Sickened by poison; hands unsteady.', priority: 75 } },
    prone: { key: 'prone', label: 'Prone', appearance: { prose: 'sprawled prone on the ground', imageTags: 'lying, on ground, fallen', slot: 'pose', priority: 76 }, narrative: { exposeTo: 'an', proseCue: 'Knocked prone on the ground.', priority: 80 } },
    restrained: { key: 'restrained', label: 'Restrained', blocksCapabilities: ['movement', 'legs'], appearance: { prose: 'bound and restrained in place', imageTags: 'bound, restrained', slot: 'restraints_arms', priority: 82, parts: [{ slot: 'pose', priority: 82, imageTags: 'bound pose, struggling' }] }, narrative: { exposeTo: 'an', proseCue: 'Restrained in place and struggling for leverage.', priority: 85 } },
    stunned: { key: 'stunned', label: 'Stunned', blocksCapabilities: ['hands', 'legs', 'movement', 'item_use'], narrative: { exposeTo: 'an', proseCue: 'Stunned and reeling, unable to act.', priority: 90 } },
    unconscious: { key: 'unconscious', label: 'Unconscious', blocksCapabilities: ['hands', 'legs', 'speech', 'vision', 'somatic', 'verbal', 'movement', 'item_use'], appearance: { prose: 'lying unconscious', imageTags: 'unconscious, lying', slot: 'pose', priority: 90, parts: [{ slot: 'eyes_state', priority: 90, showBeneath: false, imageTags: 'closed eyes' }] }, narrative: { exposeTo: 'an', proseCue: 'Unconscious and completely defenseless.', priority: 98 } },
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
    defaultDc: 10,
    opposedProfBonusDerivedKey: 'pb',
    defaultRoundScale: 'combat',
    roundScales: {
      combat: { label: 'Combat (6s)', secondsPerRound: 6 },
      exploration: { label: 'Dungeon Turn (10m)', secondsPerRound: 600 },
      travel: { label: 'Travel (1h)', secondsPerRound: 3600 },
    },
    initiativeSource: { mode: 'roll', checkId: 'initiative', skipTurnWhen: "actor.role == 'npc' && res.hp <= 0" },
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
          { id: 'fumble', label: 'Critical Failure', when: 'ch.main.firstRoll == 1', isFailure: true, narrativeHint: 'Introduce a stinging setback.' },
          { id: 'pass', label: 'Success', when: 'total >= dc' },
          { id: 'fail', label: 'Failure', when: 'true', isFailure: true },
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
        moduleFlag: 'deathSaves',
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
  roles: {
    pc: {
      key: 'pc',
      label: 'Player Character',
      defaultName: 'Adventurer',
      defaultPlayerControlled: true,
      archetypeLabel: 'Class',
      resources: ['tempHp', 'hp', 'hitDice', 'coins'],
      derivedStats: ['pb', 'ac', 'critThreshold', 'initiative', 'spellSaveDc', 'spellAttack', 'passivePerception'],
      checks: ['check', 'attack', 'save', 'death_save', 'initiative'],
      description: 'Heroic adventurer controlled by the player.',
      appearance: { prose: 'a heroic fantasy adventurer', imageTags: 'fantasy, adventurer, detailed', slot: 'subject', priority: 20 },
      aiBehaviorHints: [
        'weighs risk and reward before committing to dangerous rooms',
        'leans into bold heroic moves when allies are watching',
        'seeks clues and leverage before resorting to blades',
        'protects the party flank and watches for ambushes',
      ],
      hooks: [],
    },
    ally: {
      key: 'ally',
      label: 'Companion / Ally',
      defaultName: 'Companion',
      archetypeLabel: 'Class',
      resources: ['tempHp', 'hp', 'hitDice', 'coins'],
      derivedStats: ['pb', 'ac', 'critThreshold', 'initiative', 'spellSaveDc', 'spellAttack', 'passivePerception'],
      checks: ['check', 'attack', 'save', 'death_save', 'initiative'],
      description: 'Allied party member or sidekick.',
      aiBehaviorHints: [
        'follows the leader plan unless an ally is in immediate danger',
        'prioritizes keeping the party alive over chasing glory',
        'calls out tactical openings and covers exposed flanks',
        'reacts loyally in dialogue while keeping their own distinct quirk',
      ],
      hooks: [],
    },
    npc: {
      key: 'npc',
      label: 'NPC / Monster',
      defaultName: 'Creature',
      allowClasses: false,
      resources: ['tempHp', 'hp'],
      derivedStats: ['pb', 'ac', 'critThreshold', 'initiative', 'passivePerception'],
      checks: ['check', 'attack', 'save', 'initiative'],
      description: 'Non-player character or creature without PC classes.',
      aiBehaviorHints: [
        'protects their own survival and territory before picking a fight to the death',
        'bargains or bluffs when outmatched rather than charging blindly',
        'targets the loudest or most visibly threatening intruder first',
        'remembers favors and insults from the party in future scenes',
      ],
      hooks: [],
    },
  },
  classes: {
    barbarian: {
      key: 'barbarian', label: 'Barbarian', allowedRoles: ['pc', 'ally'], primaryAttrs: ['STR'], hitDie: 12,
      savingThrows: ['STR', 'CON'],
      derivedStatOverrides: { ac: { formulaExpr: '10 + mod.DEX + mod.CON', min: 5 } },
      resourceOverrides: { hp: { maxExpr: '12 + mod.CON + (actor.level - 1) * (7 + mod.CON)', startExpr: 'max' } },
      startingItems: [{ key: 'greataxe', name: 'Greataxe', slot: 'main_hand', equipped: true }],
      features: [{ level: 1, key: 'rage', label: 'Rage' }, { level: 1, key: 'unarmored_defense_barb', label: 'Unarmored Defense' }, { level: 2, key: 'reckless_attack', label: 'Reckless Attack' }],
      appearance: { prose: 'clad in rugged fur battle attire', imageTags: 'barbarian, fur armor, rugged attire', slot: 'full_outfit', priority: 50, parts: [{ slot: 'held_main', priority: 50, imageTags: 'greataxe' }] },
      aiBehaviorHints: [
        'charges straight at the biggest threat even when allies urge caution',
        'solves locked doors and tense standoffs with intimidation or brute force',
        'laughs off pain during combat and refuses to yield the front line',
        'grows impatient with long plans and pushes the scene into action',
      ],
    },
    bard: {
      key: 'bard', label: 'Bard', allowedRoles: ['pc', 'ally'], primaryAttrs: ['CHA'], hitDie: 8,
      savingThrows: ['DEX', 'CHA'],
      resourceOverrides: { hp: { maxExpr: '8 + mod.CON + (actor.level - 1) * (5 + mod.CON)', startExpr: 'max' } },
      spellcasting: { ability: 'CHA', spellPool: ['Vicious Mockery', 'Healing Word', 'Charm Person'], startingSpellCount: 3 },
      features: [{ level: 1, key: 'bardic_inspiration', label: 'Bardic Inspiration' }, { level: 2, key: 'jack_of_all_trades', label: 'Jack of All Trades' }],
      appearance: { prose: 'dressed in a flamboyant bardic tunic', imageTags: 'bard, flamboyant tunic', slot: 'full_outfit', priority: 50, parts: [{ slot: 'held_off', priority: 50, imageTags: 'lute' }] },
      aiBehaviorHints: [
        'tries to talk, flatter, or bluff out of danger before drawing steel',
        'dramatically boosts allies with quips and stories at clutch moments',
        'turns every tavern, court, or ambush into a stage for showmanship',
        'collects rumors and secrets even when they distract from the mission',
      ],
    },
    cleric: {
      key: 'cleric', label: 'Cleric', allowedRoles: ['pc', 'ally'], primaryAttrs: ['WIS'], hitDie: 8,
      savingThrows: ['WIS', 'CHA'],
      resourceOverrides: { hp: { maxExpr: '8 + mod.CON + (actor.level - 1) * (5 + mod.CON)', startExpr: 'max' } },
      spellcasting: { ability: 'WIS', spellPool: ['Sacred Flame', 'Cure Wounds', 'Bless'], startingSpellCount: 3 },
      features: [{ level: 1, key: 'divine_order', label: 'Divine Order' }, { level: 2, key: 'channel_divinity', label: 'Channel Divinity' }],
      appearance: { prose: 'vested in sacred scale mail vestments', imageTags: 'cleric, sacred vestments, scale mail', slot: 'torso_armor', priority: 50, parts: [{ slot: 'neck', priority: 50, imageTags: 'holy symbol' }, { slot: 'held_off', priority: 50, imageTags: 'shield' }] },
      aiBehaviorHints: [
        'prioritizes healing and shielding wounded allies over chasing finishing blows',
        'invokes their deity omens and moral code when judging tough choices',
        'confronts undead and profane threats directly without hesitation',
        'offers stern mercy to repentant foes but stands firm against cruelty',
      ],
    },
    druid: {
      key: 'druid', label: 'Druid', allowedRoles: ['pc', 'ally'], primaryAttrs: ['WIS'], hitDie: 8,
      savingThrows: ['INT', 'WIS'],
      resourceOverrides: { hp: { maxExpr: '8 + mod.CON + (actor.level - 1) * (5 + mod.CON)', startExpr: 'max' } },
      spellcasting: { ability: 'WIS', spellPool: ['Produce Flame', 'Entangle', 'Healing Word'], startingSpellCount: 3 },
      features: [{ level: 1, key: 'primal_order', label: 'Primal Order' }, { level: 2, key: 'wild_shape', label: 'Wild Shape' }],
      appearance: { prose: 'draped in leaf-trimmed druidic robes', imageTags: 'druid, leaf-trimmed robes', slot: 'full_outfit', priority: 50, parts: [{ slot: 'held_main', priority: 50, imageTags: 'wooden staff' }] },
      aiBehaviorHints: [
        'shapes the terrain with vines, weather, or beast forms to control fights',
        'distrusts wasteful civilization and instinctively defends wild creatures',
        'scouts quietly in animal form before committing the party',
        'reacts sharply to fire, blight, or unnatural corruption',
      ],
    },
    fighter: {
      key: 'fighter', label: 'Fighter', allowedRoles: ['pc', 'ally'], primaryAttrs: ['STR'], hitDie: 10,
      savingThrows: ['STR', 'CON'],
      resourceOverrides: { hp: { maxExpr: '10 + mod.CON + (actor.level - 1) * (6 + mod.CON)', startExpr: 'max' } },
      startingItems: [
        { key: 'longsword', name: 'Longsword', slot: 'main_hand', equipped: true },
        { key: 'chain_mail', name: 'Chain Mail', slot: 'chest', layerId: 'armor', equipped: true },
      ],
      features: [{ level: 1, key: 'second_wind', label: 'Second Wind' }, { level: 2, key: 'action_surge', label: 'Action Surge' }],
      appearance: { prose: 'armored in practical martial chain mail', imageTags: 'fighter, chain mail, martial armor', slot: 'torso_armor', priority: 50, coversSlots: ['shoulders', 'arms'], parts: [{ slot: 'held_main', priority: 50, imageTags: 'longsword' }, { slot: 'held_off', priority: 50, imageTags: 'shield' }] },
      aiBehaviorHints: [
        'holds the chokepoint and trades blows methodically to protect squishier allies',
        'reads enemy formations quickly and commits decisive strikes at key moments',
        'treats weapons, armor, and rest discipline with practical veteran care',
        'challenges worthy martial foes directly instead of hiding behind tricks',
      ],
    },
    monk: {
      key: 'monk', label: 'Monk', allowedRoles: ['pc', 'ally'], primaryAttrs: ['DEX'], hitDie: 8,
      savingThrows: ['STR', 'DEX'],
      derivedStatOverrides: { ac: { formulaExpr: '10 + mod.DEX + mod.WIS', min: 5 } },
      resourceOverrides: { hp: { maxExpr: '8 + mod.CON + (actor.level - 1) * (5 + mod.CON)', startExpr: 'max' } },
      features: [{ level: 1, key: 'martial_arts', label: 'Martial Arts' }, { level: 1, key: 'unarmored_defense_monk', label: 'Unarmored Defense' }, { level: 2, key: 'monks_focus', label: "Monk's Focus" }],
      appearance: { prose: 'wearing a simple martial arts gi', imageTags: 'monk, martial arts gi', slot: 'full_outfit', priority: 50, parts: [{ slot: 'forearms', priority: 50, imageTags: 'hand wraps' }] },
      aiBehaviorHints: [
        'uses mobility to slip past front lines and disrupt casters or archers',
        'stays calm and understated under provocation, answering only when needed',
        'favors disabling, disarming, or nonlethal strikes before lethal force',
        'tests balance, footing, and environment for acrobatic openings',
      ],
    },
    paladin: {
      key: 'paladin', label: 'Paladin', allowedRoles: ['pc', 'ally'], primaryAttrs: ['STR'], hitDie: 10,
      savingThrows: ['WIS', 'CHA'],
      resourceOverrides: { hp: { maxExpr: '10 + mod.CON + (actor.level - 1) * (6 + mod.CON)', startExpr: 'max' } },
      startingItems: [
        { key: 'longsword', name: 'Longsword', slot: 'main_hand', equipped: true },
        { key: 'chain_mail', name: 'Chain Mail', slot: 'chest', layerId: 'armor', equipped: true },
      ],
      features: [{ level: 1, key: 'lay_on_hands', label: 'Lay on Hands' }, { level: 2, key: 'divine_smite', label: 'Divine Smite' }],
      appearance: { prose: 'armored in gleaming tabard-draped mail', imageTags: 'paladin, shining armor, tabard', slot: 'torso_armor', priority: 50, coversSlots: ['shoulders', 'arms'], parts: [{ slot: 'held_main', priority: 50, imageTags: 'longsword' }, { slot: 'held_off', priority: 50, imageTags: 'heater shield' }] },
      aiBehaviorHints: [
        'steps between innocent bystanders or weakened allies and incoming harm',
        'holds fast to their oath even when deceit or retreat would be safer',
        'saves their heaviest smite for fiends, undead, and unrepentant tyrants',
        'speaks plainly and demands accountability from corrupt authority',
      ],
    },
    ranger: {
      key: 'ranger', label: 'Ranger', allowedRoles: ['pc', 'ally'], primaryAttrs: ['DEX'], hitDie: 10,
      savingThrows: ['STR', 'DEX'],
      resourceOverrides: { hp: { maxExpr: '10 + mod.CON + (actor.level - 1) * (6 + mod.CON)', startExpr: 'max' } },
      features: [{ level: 1, key: 'favored_enemy', label: 'Favored Enemy' }, { level: 2, key: 'deft_explorer', label: 'Deft Explorer' }],
      appearance: { prose: 'wearing weathered ranger leather armor', imageTags: 'ranger, leather armor', slot: 'full_outfit', priority: 50, parts: [{ slot: 'outerwear', priority: 48, showBeneath: true, imageTags: 'forest cloak' }, { slot: 'back', priority: 50, imageTags: 'quiver' }, { slot: 'held_main', priority: 50, imageTags: 'longbow' }] },
      aiBehaviorHints: [
        'tracks spoor, checks sightlines, and avoids walking into obvious ambushes',
        'picks off high-value quarry from range or cover before closing in',
        'distrusts crowded cities and grows alert when the terrain shifts',
        'keeps rations, arrows, and escape routes ready for sudden retreats',
      ],
    },
    rogue: {
      key: 'rogue', label: 'Rogue', allowedRoles: ['pc', 'ally'], primaryAttrs: ['DEX'], hitDie: 8,
      savingThrows: ['DEX', 'INT'],
      resourceOverrides: { hp: { maxExpr: '8 + mod.CON + (actor.level - 1) * (5 + mod.CON)', startExpr: 'max' } },
      features: [{ level: 1, key: 'sneak_attack', label: 'Sneak Attack' }, { level: 2, key: 'cunning_action', label: 'Cunning Action' }],
      appearance: { prose: 'fitted in dark stealthy leather armor', imageTags: 'rogue, dark leather armor', slot: 'full_outfit', priority: 50, parts: [{ slot: 'waist', priority: 50, imageTags: 'utility belt, lockpicks' }, { slot: 'held_main', priority: 50, imageTags: 'dagger' }] },
      aiBehaviorHints: [
        'always checks for traps, hidden exits, and valuable loot before engaging',
        'avoids fair fights—strikes from ambush or flanks distracted foes',
        'uses misdirection, locks, and stealth to bypass guards entirely',
        'disengages quickly if cornered and refuses to play the martyr',
      ],
    },
    sorcerer: {
      key: 'sorcerer', label: 'Sorcerer', allowedRoles: ['pc', 'ally'], primaryAttrs: ['CHA'], hitDie: 6,
      savingThrows: ['CON', 'CHA'],
      resourceOverrides: { hp: { maxExpr: '6 + mod.CON + (actor.level - 1) * (4 + mod.CON)', startExpr: 'max' } },
      spellcasting: { ability: 'CHA', spellPool: ['Fire Bolt', 'Magic Missile', 'Shield'], startingSpellCount: 3 },
      features: [{ level: 1, key: 'innate_sorcery', label: 'Innate Sorcery' }, { level: 2, key: 'font_of_magic', label: 'Font of Magic' }],
      appearance: { prose: 'wearing ornate sorcerer robes', imageTags: 'sorcerer, ornate robes', slot: 'full_outfit', priority: 50, parts: [{ slot: 'aura', priority: 50, imageTags: 'arcane sparks' }] },
      aiBehaviorHints: [
        'reacts emotionally with big flashy spell bursts when cornered or insulted',
        'relies on instinct and raw charisma rather than careful textbook study',
        'pushes innate magic harder under pressure even at risk of collateral damage',
        'takes pride in standing out and hates being told to play it safe',
      ],
    },
    warlock: {
      key: 'warlock', label: 'Warlock', allowedRoles: ['pc', 'ally'], primaryAttrs: ['CHA'], hitDie: 8,
      savingThrows: ['WIS', 'CHA'],
      resourceOverrides: { hp: { maxExpr: '8 + mod.CON + (actor.level - 1) * (5 + mod.CON)', startExpr: 'max' } },
      spellcasting: { ability: 'CHA', spellPool: ['Eldritch Blast', 'Hex', 'Armor of Agathys'], startingSpellCount: 3 },
      features: [{ level: 1, key: 'eldritch_invocations', label: 'Eldritch Invocations' }, { level: 2, key: 'magical_cunning', label: 'Magical Cunning' }],
      appearance: { prose: 'draped in dark occult warlock robes', imageTags: 'warlock, dark occult robes', slot: 'full_outfit', priority: 50, parts: [{ slot: 'aura', priority: 50, imageTags: 'eldritch aura' }] },
      aiBehaviorHints: [
        'looks for bargains, loopholes, and hidden leverage in every conversation',
        'keeps a reliable eldritch blast ready while saving pact magic for turning points',
        'hears whispers of their patron agenda when deciding whom to spare or doom',
        'stays guarded about the true price of their power around devout allies',
      ],
    },
    wizard: {
      key: 'wizard', label: 'Wizard', allowedRoles: ['pc', 'ally'], primaryAttrs: ['INT'], hitDie: 6,
      savingThrows: ['INT', 'WIS'],
      resourceOverrides: { hp: { maxExpr: '6 + mod.CON + (actor.level - 1) * (4 + mod.CON)', startExpr: 'max' } },
      spellcasting: { ability: 'INT', spellPool: ['Fire Bolt', 'Mage Armor', 'Magic Missile'], startingSpellCount: 3 },
      startingItems: [{ key: 'quarterstaff', name: 'Quarterstaff', slot: 'main_hand', equipped: true }],
      features: [{ level: 1, key: 'arcane_recovery', label: 'Arcane Recovery' }, { level: 2, key: 'scholar', label: 'Scholar' }],
      appearance: { prose: 'draped in embroidered arcane wizard robes', imageTags: 'wizard, arcane robes, spellcaster', slot: 'full_outfit', priority: 50, parts: [{ slot: 'held_main', priority: 50, imageTags: 'magic staff' }] },
      aiBehaviorHints: [
        'stays behind the front line and analyzes weaknesses before casting',
        'treats strange runes, tomes, and magic items as irresistible puzzles',
        'prefers clever control spells over wasting power on brute force',
        'gets irritated when allies trigger traps before a proper ritual check',
      ],
    },
  },
  items: {
    potion_of_healing: {
      key: 'potion_of_healing', name: 'Potion of Healing', kind: 'consumable',
      summary: 'Drink to regain 2d4+2 HP.',
      activeActions: [{ id: 'drink', label: 'Drink (2d4+2 HP)', consumable: true, actions: [{ op: 'delta_resource', target: 'self', resource: 'hp', expr: '2d4 + 2', sourceTag: 'potion' }] }],
    },
    cloak_of_protection: {
      key: 'cloak_of_protection', name: 'Cloak of Protection', kind: 'equipment', slot: 'cloak',
      summary: '+1 bonus to AC.',
      statMods: { ac: 1 },
      appearance: { prose: 'wearing a shimmering enchanted cloak of protection', imageTags: 'magic cloak, hooded cloak, glowing runes', slot: 'outerwear', priority: 70, showBeneath: true },
    },
    gauntlets_of_ogre_power: {
      key: 'gauntlets_of_ogre_power', name: 'Gauntlets of Ogre Power', kind: 'equipment', slot: 'hands',
      summary: 'Your Strength score is 19 while you wear these gauntlets.',
      attributeOverrides: { STR: { min: 19 } },
      appearance: { prose: 'wearing heavy iron gauntlets of ogre power', imageTags: 'heavy gauntlets, iron gauntlets, armored hands', slot: 'hands', priority: 68 },
    },
    ring_of_evasion: {
      key: 'ring_of_evasion', name: 'Ring of Evasion', kind: 'equipment', slot: 'ring',
      summary: '3 charges to succeed on a failed Dexterity saving throw.',
      activeActions: [{ id: 'evade', label: 'Evade Save', charges: 3, actions: [{ op: 'prime_cue', textExpr: "'Ring of Evasion flashes, letting the wearer slip narrowly out of harm\\'s way!'" }] }],
      appearance: { prose: 'wearing a gleaming silver Ring of Evasion', imageTags: 'silver ring', slot: 'other', priority: 64 },
    },
    berserker_axe: {
      key: 'berserker_axe', name: 'Berserker Axe', kind: 'curse', slot: 'main_hand',
      cursed: true,
      summary: 'Cursed weapon; cannot be unequipped until curse is broken.',
      dieMod: 1,
      appearance: { prose: 'wielding a bloodstained cursed berserker greataxe', imageTags: 'battle axe, cursed weapon, crimson runes', slot: 'held_main', priority: 78 },
    },
    chain_mail: {
      key: 'chain_mail', name: 'Chain Mail', kind: 'equipment', slot: 'chest', layerId: 'armor',
      summary: 'Heavy interlocking chain mail armor.',
      appearance: { prose: 'clad in interlocking steel chain mail', imageTags: 'chainmail, steel armor', slot: 'torso_armor', priority: 72, coversSlots: ['shoulders', 'arms'] },
    },
    longsword: {
      key: 'longsword', name: 'Longsword', kind: 'equipment', slot: 'main_hand',
      summary: 'Versatile steel longsword.',
      appearance: { prose: 'wielding a steel longsword', imageTags: 'holding longsword, sword', slot: 'held_main', priority: 65 },
    },
    greataxe: {
      key: 'greataxe', name: 'Greataxe', kind: 'equipment', slot: 'main_hand',
      summary: 'Heavy two-handed greataxe.',
      appearance: { prose: 'wielding a heavy greataxe', imageTags: 'holding greataxe, battle axe', slot: 'held_main', priority: 65 },
    },
    dagger: {
      key: 'dagger', name: 'Dagger', kind: 'equipment', slot: 'main_hand',
      summary: 'Light steel dagger.',
      appearance: { prose: 'carrying a keen steel dagger', imageTags: 'holding dagger', slot: 'held_main', priority: 62 },
    },
    quarterstaff: {
      key: 'quarterstaff', name: 'Quarterstaff', kind: 'equipment', slot: 'main_hand',
      summary: 'Sturdy wooden quarterstaff.',
      appearance: { prose: 'holding a wooden quarterstaff', imageTags: 'holding staff', slot: 'held_main', priority: 64 },
    },
    explorers_pack: {
      key: 'explorers_pack', name: "Explorer's Pack", kind: 'equipment', slot: 'back',
      summary: 'Travel pack with bedroll and rations.',
      appearance: { prose: 'carrying a sturdy explorer backpack', imageTags: 'backpack, travel pack', slot: 'back', priority: 62 },
    },
    elixir_of_giant_strength: {
      key: 'elixir_of_giant_strength', name: 'Elixir of Hill Giant Strength', kind: 'consumable',
      summary: 'Sets STR to 21 for 60 minutes.',
      activeActions: [{ id: 'drink', label: 'Drink (60m STR 21)', consumable: true, actions: [{ op: 'add_timed_effect', target: 'self', id: 'giant_strength', label: 'Giant Strength (STR 21)', durationMinutes: 60, attributeOverrides: { STR: { set: 21 } } }] }],
    },
    bag_of_tricks: {
      key: 'bag_of_tricks', name: 'Bag of Tricks', kind: 'tool',
      summary: 'Summon a random beast companion (3 charges).',
      activeActions: [{ id: 'pull', label: 'Pull Random Beast', charges: 3, actions: [{ op: 'roll_table', tableId: 'dnd_bag_of_tricks_beasts', target: 'spawn_actor', role: 'ally' }] }],
    },
    wand_of_wonder: {
      key: 'wand_of_wonder', name: 'Wand of Wonder', kind: 'tool',
      summary: '7 charges to trigger a random magical effect.',
      activeActions: [{ id: 'cast', label: 'Cast Wonder', charges: 7, actions: [{ op: 'roll_table', tableId: 'dnd_wonder_effects', target: 'cue', prefix: 'WAND OF WONDER: ' }] }],
    },
    potion_of_resistance: {
      key: 'potion_of_resistance', name: 'Potion of Resistance', kind: 'consumable',
      summary: 'Gain resistance to a chosen damage type for 60 minutes.',
      activeActions: [{
        id: 'drink',
        label: 'Drink (Choose Type)',
        consumable: true,
        choices: [{ key: 'element', label: 'Damage Type', kind: 'options', options: ['Fire', 'Cold', 'Lightning', 'Acid', 'Poison', 'Necrotic'] }],
        actions: [{ op: 'add_timed_effect', target: 'self', id: 'potion_resistance', label: 'Resist {{choice.element}}', durationMinutes: 60, appearance: { prose: 'wreathed in a protective {{choice.element}} aura', imageTags: 'elemental aura, glowing aura, {{choice.element}}', slot: 'aura', priority: 84 } }],
      }],
    },
    elixir_of_random_prowess: {
      key: 'elixir_of_random_prowess', name: 'Elixir of Random Prowess', kind: 'consumable',
      summary: 'Gain +4 to a randomly chosen ability score for 60 minutes.',
      activeActions: [{
        id: 'drink',
        label: 'Drink (+4 Random Stat)',
        consumable: true,
        choices: [{ key: 'attr', label: 'Random Ability', kind: 'attribute', random: true }],
        actions: [{ op: 'add_timed_effect', target: 'self', id: 'random_prowess', label: 'Prowess (+4 {{choice.attr}})', durationMinutes: 60, statModChoice: { choiceKey: 'attr', delta: 4 } }],
      }],
    },
    tome_of_training: {
      key: 'tome_of_training', name: 'Tome of Training', kind: 'consumable',
      summary: 'Permanently gain +2 to a chosen ability score.',
      activeActions: [{
        id: 'read',
        label: 'Read (+2 Chosen Stat)',
        consumable: true,
        choices: [{ key: 'attr', label: 'Ability Score', kind: 'attribute' }],
        actions: [{ op: 'set_attr', target: 'self', attr: '$choice.attr', mode: 'add', expr: '2' }],
      }],
    },
    ring_of_spell_storing: {
      key: 'ring_of_spell_storing', name: 'Ring of Spell Storing', kind: 'equipment', slot: 'ring',
      summary: '3 charges; choose between Cure Wounds, Shield, or Misty Step.',
      appearance: { prose: 'wearing an arcane-etched Ring of Spell Storing', imageTags: 'glowing ring, arcane ring', slot: 'other', priority: 64 },
      activeActions: [{
        id: 'cast',
        label: 'Cast Stored Spell',
        charges: 3,
        choices: [{
          key: 'spell',
          label: 'Stored Spell',
          kind: 'options',
          options: [
            { value: 'cure_wounds', label: 'Cure Wounds (+1d8+3)', actions: [{ op: 'delta_resource', target: 'self', resource: 'hp', expr: '1d8 + 3', sourceTag: 'ring_spell' }] },
            { value: 'shield', label: 'Shield (+5 AC, 1m)', actions: [{ op: 'add_timed_effect', target: 'self', id: 'spell_shield', label: 'Shield (+5 AC)', durationMinutes: 1, statMods: { ac: 5 } }] },
            { value: 'misty_step', label: 'Misty Step (30 ft)', actions: [{ op: 'prime_cue', textExpr: "'Misty Step: teleport up to 30 ft to an unoccupied space!'" }] },
          ],
        }],
        actions: [],
      }],
    },
  },
  facilities: {
    desecrated_ground: {
      key: 'desecrated_ground', name: 'Desecrated Ground',
      summary: 'Unhallowed aura applies -1 penalty to d20 tests.',
      dieMod: -1,
    },
  },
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
        { range: '1', label: 'Dragonborn', appearance: { prose: 'a scaled draconic humanoid', imageTags: 'dragonborn, scales, reptilian', slot: 'species', priority: 92, parts: [{ slot: 'horns', priority: 92, imageTags: 'horns' }] } },
        { range: '2', label: 'Dwarf', appearance: { prose: 'a stout, sturdy dwarf', imageTags: 'dwarf, beard', slot: 'species', priority: 92, parts: [{ slot: 'size', priority: 92, imageTags: 'stout' }, { slot: 'build', priority: 92, imageTags: 'muscular' }] } },
        { range: '3', label: 'Elf', appearance: { prose: 'a graceful elf with pointed ears', imageTags: 'elf', slot: 'species', priority: 92, parts: [{ slot: 'ears', priority: 92, imageTags: 'pointy ears' }, { slot: 'build', priority: 92, imageTags: 'slender' }] } },
        { range: '4', label: 'Gnome', appearance: { prose: 'a diminutive, bright-eyed gnome', imageTags: 'gnome', slot: 'species', priority: 92, parts: [{ slot: 'size', priority: 92, imageTags: 'petite' }, { slot: 'ears', priority: 92, imageTags: 'pointy ears' }] } },
        { range: '5', label: 'Goliath', appearance: { prose: 'a towering stone-built goliath', imageTags: 'goliath', slot: 'species', priority: 92, parts: [{ slot: 'size', priority: 92, imageTags: 'giant, towering' }, { slot: 'build', priority: 92, imageTags: 'muscular' }] } },
        { range: '6', label: 'Halfling', appearance: { prose: 'a nimble, small-statured halfling', imageTags: 'halfling', slot: 'species', priority: 92, parts: [{ slot: 'size', priority: 92, imageTags: 'petite' }, { slot: 'build', priority: 92, imageTags: 'agile' }] } },
        { range: '7', label: 'Human', appearance: { prose: 'human', imageTags: 'human', slot: 'species', priority: 92 } },
        { range: '8', label: 'Orc', appearance: { prose: 'a broad-shouldered orc with prominent tusks', imageTags: 'orc, tusks', slot: 'species', priority: 92, parts: [{ slot: 'build', priority: 92, imageTags: 'muscular' }, { slot: 'skin', priority: 70, imageTags: 'green skin' }] } },
        { range: '9', label: 'Tiefling', appearance: { prose: 'a tiefling with sweeping horns and a slender tail', imageTags: 'tiefling', slot: 'species', priority: 92, parts: [{ slot: 'horns', priority: 92, imageTags: 'demon horns' }, { slot: 'tail', priority: 92, imageTags: 'demon tail' }, { slot: 'ears', priority: 92, imageTags: 'pointy ears' }] } },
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
    dnd_bag_of_tricks_beasts: {
      id: 'dnd_bag_of_tricks_beasts', label: 'Bag of Tricks Beasts', kind: 'list_1d', dice: '1d8',
      entries: [
        { range: '1', label: 'Weasel', values: { STR: 3, DEX: 16, hp: 1 } },
        { range: '2', label: 'Giant Rat', values: { STR: 7, DEX: 15, hp: 7 } },
        { range: '3', label: 'Badger', values: { STR: 4, DEX: 11, hp: 3 } },
        { range: '4', label: 'Boar', values: { STR: 13, DEX: 11, hp: 11 } },
        { range: '5', label: 'Panther', values: { STR: 14, DEX: 15, hp: 13 } },
        { range: '6', label: 'Giant Badger', values: { STR: 13, DEX: 10, hp: 13 } },
        { range: '7', label: 'Dire Wolf', values: { STR: 17, DEX: 15, hp: 37 } },
        { range: '8', label: 'Giant Elk', values: { STR: 19, DEX: 16, hp: 42 } },
      ],
    },
    dnd_wonder_effects: {
      id: 'dnd_wonder_effects', label: 'Wand of Wonder Effects', kind: 'list_1d', dice: '1d8',
      entries: [
        { range: '1', label: 'Target is Slowed for 1 minute.' },
        { range: '2', label: 'Target is Faerie Fire illuminated.' },
        { range: '3', label: 'A gust of wind blasts backward 60 ft.' },
        { range: '4', label: 'Confetti and butterflies burst out.' },
        { range: '5', label: 'Lightning Bolt arcs 120 ft (8d6).' },
        { range: '6', label: 'Heavy rain falls in a 60-ft radius.' },
        { range: '7', label: 'Target is Enlarged for 1 minute.' },
        { range: '8', label: 'Fireball erupts (8d6 fire).' },
      ],
    },
  },
  stage: {
    label: 'Location',
    defaultName: 'Dungeon Chamber',
    memoryTemplate:
      '{{stage.head}}: {{stage.fields.biome | Wilderness}} environment, featuring {{stage.fields.features | unremarkable surroundings}}.',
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
  storyStart: {
    enabled: true,
    autoRollStage: true,
    autoRollWeather: true,
    defaultLaunchMode: 'ai_scene',
    defaultScenarioId: 'dungeon_entrance',
    scenarios: [
      {
        id: 'dungeon_entrance',
        label: 'Dungeon Entrance',
        summary: 'Stand before the half-collapsed stone archway of the Sunken Threshold as cool air drifts from below.',
        stageName: 'Sunken Threshold',
        stageOverrides: { biome: 'Dungeon', lighting: 'Dim Light', terrain: 'Normal', dangerTier: 'Tier 1 (Local)', restSafety: 'Deadly Dungeon' },
        primedCue: '{{actor.name}} stands at the threshold of the Sunken Threshold, lantern-dim stone stairs descending into the dark.',
        openingPrompt: 'Describe the weathered stone threshold, damp air, and an immediate sign of recent passage or danger leading inside.',
      },
      {
        id: 'tavern_job',
        label: 'Tavern Patron',
        summary: 'A hooded patron inside The Lantern & Flagon beckons you over with a sealed contract and a warning.',
        stageName: 'The Lantern & Flagon',
        stageOverrides: { biome: 'Urban', lighting: 'Bright Light', terrain: 'Normal', dangerTier: 'Tier 1 (Local)', restSafety: 'Safe Haven' },
        primedCue: '{{actor.name}} sits in The Lantern & Flagon as a hooded stranger slides a wax-sealed contract across the table.',
        openingPrompt: 'Establish the lively tavern warmth, murmured rumors, and the stranger presenting an urgent job hook.',
      },
      {
        id: 'wilderness_ambush',
        label: 'Roadside Ambush',
        summary: 'A felled oak blocks the Old King\'s Road ahead, and shadowed figures shift among the roadside brush.',
        stageName: "Old King's Road",
        stageOverrides: { biome: 'Wilderness', lighting: 'Dim Light', terrain: 'Difficult Terrain', dangerTier: 'Tier 1 (Local)', restSafety: 'Hostile Wilds' },
        primedCue: '{{actor.name}} halts before a felled oak blocking the Old King\'s Road as tension builds in the brush.',
        openingPrompt: 'Set the uneasy hush along the forest road, broken twigs in the undergrowth, and the looming threat ahead.',
      },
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
  contentCreator: {
    enabled: true,
    aiDraftEnabled: true,
    aiDraftMaxTokens: 900,
    aiDraftTemperature: 0.4,
    types: [
      {
        id: 'weapon',
        label: 'Weapon',
        targetSection: 'items',
        description: 'Melee or ranged weapon with attack bonus or action.',
        defaults: { kind: 'equipment', slot: 'equipped_item', appearanceSlot: 'held_main' },
        aiPromptHint: 'Use uppercase attribute keys (STR, DEX, CON, INT, WIS, CHA). Apply attack bonuses via combat:{checkIds:["attack"], resultMod:N}. Use NovelAI V5 Danbooru tags in appearance.imageTags.',
        aiExample: {
          key: 'hb_frostbite_longsword',
          def: {
            key: 'hb_frostbite_longsword',
            name: 'Frostbite Longsword',
            kind: 'equipment',
            slot: 'equipped_item',
            summary: '+1 magic longsword rimed with eternal frost.',
            combat: { checkIds: ['attack'], resultMod: 1 },
            appearance: { slot: 'held_main', priority: 65, prose: 'wielding a frost-rimmed longsword', imageTags: 'ice sword, glowing blade, holding sword' },
            narrative: { exposeTo: 'an', proseCue: 'Frostbite Longsword: frost-rimed steel blade humming with bitter cold.', priority: 50 },
          },
        },
      },
      {
        id: 'magic_item',
        label: 'Armor / Magic Item',
        targetSection: 'items',
        description: 'Magic gear, armor, or wondrous item.',
        defaults: { kind: 'equipment', slot: 'equipped_item', appearanceSlot: 'torso_armor' },
        aiPromptHint: 'Use uppercase attribute keys (STR, DEX, CON, INT, WIS, CHA). Pick an appropriate appearance.slot (e.g. torso_armor, headwear, neck_accessory, outerwear, footwear, other).',
      },
      {
        id: 'feat',
        label: 'Feat / Power',
        targetSection: 'powers',
        description: 'Custom feat or class feature (uses Powers system).',
        defaults: { powerCategory: 'feat' },
        aiPromptHint: 'Use powerCategory="feat". Prefer passive statMods/combat bonuses or a once-per-rest activeActions entry with chargeReset="rest".',
        aiExample: {
          key: 'hb_arcane_reflexes',
          def: {
            key: 'hb_arcane_reflexes',
            name: 'Arcane Reflexes',
            powerCategory: 'feat',
            summary: '+1 DEX and heightened spell-dodging instincts.',
            statMods: { DEX: 1 },
            narrative: { exposeTo: 'an', proseCue: 'Arcane Reflexes: uncanny dodge instincts honed by arcane awareness.', priority: 50 },
          },
        },
      },
      {
        id: 'condition',
        label: 'Condition',
        targetSection: 'conditions',
        description: 'Custom status effect or debuff.',
        aiPromptHint: 'Use key/label (not name). Express penalties via negative statMods, dieMod, resultMod, blocksCapabilities, or sidelined.',
      },
      {
        id: 'facility',
        label: 'Bastion Facility',
        targetSection: 'facilities',
        description: 'Location or bastion facility.',
        defaults: { kind: 'facility', scope: 'stage' },
        aiPromptHint: 'Facilities use kind="facility", scope="stage", narrative.exposeTo="memory".',
      },
      {
        id: 'table_entry',
        label: 'Table Entry',
        targetSection: 'tableAdditions',
        description: 'Append a new entry to an existing SRD list table.',
        aiPromptHint: 'Select a valid list_1d tableId and return a concise entry label plus optional proseCue.',
      },
    ],
  },
  hookGuardrails: { maxDepth: 4, defaultOncePerTx: true },
  hooks: [],
  companionSync: { castDefaultRole: 'pc', timeTickOnWthMinutes: true, exposeWthWeatherAndDate: true },
  ui: {
    panelTitle: 'D&D 5.5 SRD',
    actorSwitcher: true,
    actorCreateRoles: ['pc', 'ally', 'npc'],
    rollBuilder: {
      showAttrPicker: true,
      showDcPicker: true,
      dcPresets: [5, 10, 12, 15, 18, 20],
    },
    profileFields: [
      { key: 'species', label: 'Species', includeInSummary: true },
      { key: 'background', label: 'Background', includeInSummary: true },
    ],
    sheet: {
      nameInput: {
        enabled: true,
        label: 'Name',
        placeholder: 'Enter character name...',
        buttonLabel: 'Rename',
        placement: 'header',
      },
      skills: {
        topCount: 3,
        sortByMod: true,
        allowExpandAll: true,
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
    statScaleNote: '3-20 D&D ability scale',
    maxAnChars: 1200,
    maxMemoryChars: 1800,
    compactBodyAndRestraints: true,
    anLines: [{ label: 'HP', expr: "res.hp + '/' + res.hp.max", priority: 100 }],
    inSceneSummaryLines: [
      {
        label: 'Status',
        when: 'resMax.hp > 0 && res.hp < resMax.hp',
        expr: "res.hp <= 0 ? 'downed/dying' : (res.hp <= resMax.hp / 2 ? 'bloodied (' + res.hp + '/' + res.hp.max + ' HP)' : 'injured (' + res.hp + '/' + res.hp.max + ' HP)')",
      },
    ],
    memoryLines: [
      { label: 'Armor Class', expr: 'derived.ac', priority: 85 },
      { label: 'Proficiency Bonus', expr: "'+' + derived.pb", priority: 80 },
      { label: 'Spell Save DC', expr: 'derived.spellSaveDc', priority: 70 },
    ],
  },
  observer: {
    trackedResources: ['hp', 'tempHp', 'hitDice'],
    maxExtraJsonFields: 6,
    trackConditions: ['prone', 'poisoned', 'restrained', 'frightened', 'unconscious'],
    extraJsonFields: {},
    promptRules: ['Only emit numeric deltas; never narrate system boxes.'],
    doIntentCategories: [
      { key: 'attack', description: 'Weapon or spell attack', routeToCheckId: 'attack' },
      { key: 'save', description: 'Saving throw against hazard', routeToCheckId: 'save' },
      { key: 'check', description: 'Ability or skill check', routeToCheckId: 'check' },
    ],
  },
  appearanceConfig: {
    flagLookupKeys: ['species', 'background'],
    imageTagsLabel: 'NAI V5',
  },
  aiPrompts: {
    storyteller: [
      {
        when: "!actor.playerControlled && (turns.active || cast.playerCount > 0 || actor.role != 'pc')",
        systemPrompt:
          'You are an impartial D&D 5.5 Dungeon Master portraying {{actor.name}} ({{actor.archetypes | Adventurer}}, Lv.{{actor.level}}) acting in-character in {{stage.name | this location}} ({{stage.fields.biome | Dungeon}}). Present stakes and consequences purely in vivid fantasy prose.',
        mode: 'replace',
        priority: 980,
      },
      {
        systemPrompt:
          'You are an impartial D&D 5.5 Dungeon Master guiding {{actor.name}} ({{actor.archetypes | Adventurer}}, Lv.{{actor.level}}) through {{stage.name | this location}} ({{stage.fields.biome | Dungeon}}). Present stakes and consequences purely in vivid fantasy prose.',
        mode: 'replace',
        priority: 980,
      },
    ],
    author_note: [
      {
        when: "!actor.playerControlled && (turns.active || cast.playerCount > 0 || actor.role != 'pc')",
        systemPrompt:
          'Write grounded third-person fantasy prose portraying {{actor.name}} acting in-character with {{stage.fields.lighting | Bright Light}} lighting and {{stage.fields.terrain | Normal}} footing; never write actions or dialogue for player-controlled characters.',
        mode: 'replace',
        priority: 930,
      },
      {
        systemPrompt:
          'Write grounded second-person fantasy prose with {{stage.fields.lighting | Bright Light}} lighting and {{stage.fields.terrain | Normal}} footing.',
        mode: 'replace',
        priority: 930,
      },
    ],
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
  aiTurnPlanner: {
    enabledByDefault: true,
    model: 'glm-4-6',
    temperature: 0.3,
    maxTokens: 180,
    actionLocks: [
      {
        id: 'downed_ally_death_save',
        when: "actor.role == 'ally' && res.hp <= 0",
        cueTemplate: 'AI Turn ({{actor.name}}): Downed at 0 HP — must roll a death saving throw.',
        forceActionId: 'ai_death_save',
      },
      {
        id: 'incapacitated',
        when: "cond.unconscious || cond.paralyzed || cond.stunned || (actor.role == 'npc' && res.hp <= 0)",
        cueTemplate: 'AI Turn ({{actor.name}}): Incapacitated or defeated — cannot act this turn.',
      },
    ],
    promptRules: [
      'Pick the action and target that best fit the current scene, threats, and character class.',
      'Keep intent to one concise concrete sentence without declaring success or failure.',
    ],
  },
  aiTurnActions: [
    {
      id: 'ai_ally_attack',
      label: 'Attack',
      description: 'Make a weapon or spell attack against an enemy.',
      kind: 'check',
      roles: ['ally'],
      when: 'res.hp > 0',
      weightExpr: '3',
      checkId: 'attack',
      attrMode: 'highest',
      targetRoles: ['npc'],
      targetFaction: 'enemy',
      targetWhen: 'res.hp > 0',
      dcExpr: 'defender ? defender.derived.ac : 12',
      onOutcomeActions: {
        crit: [{ op: 'delta_resource', target: 'target', resource: 'hp', expr: '-(2d8 + max(1, modVal))', sourceTag: 'attack_crit' }],
        hit: [{ op: 'delta_resource', target: 'target', resource: 'hp', expr: '-(1d8 + max(1, modVal))', sourceTag: 'attack_hit' }],
      },
    },
    {
      id: 'ai_npc_attack',
      label: 'Attack',
      description: 'Strike a party member or opposing combatant.',
      kind: 'check',
      roles: ['npc'],
      when: 'res.hp > 0',
      weightExpr: '3',
      checkId: 'attack',
      attrMode: 'highest',
      targetRoles: ['pc', 'ally'],
      targetFaction: 'enemy',
      targetWhen: 'res.hp > 0',
      dcExpr: 'defender ? defender.derived.ac : 12',
      onOutcomeActions: {
        crit: [{ op: 'delta_resource', target: 'target', resource: 'hp', expr: '-(2d6 + max(1, modVal))', sourceTag: 'attack_crit' }],
        hit: [{ op: 'delta_resource', target: 'target', resource: 'hp', expr: '-(1d6 + max(1, modVal))', sourceTag: 'attack_hit' }],
      },
    },
    {
      id: 'ai_death_save',
      label: 'Death Save',
      description: 'Roll a death saving throw while downed at 0 HP.',
      kind: 'check',
      roles: ['ally', 'pc'],
      when: 'res.hp <= 0',
      weightExpr: '10',
      checkId: 'death_save',
      dcExpr: '10',
      onOutcomeActions: {
        nat20: [{ op: 'delta_resource', target: 'self', resource: 'hp', expr: '1', sourceTag: 'death_save' }],
      },
    },
    {
      id: 'ai_drink_potion',
      label: 'Drink Healing Potion',
      description: 'Drink a Potion of Healing to recover 2d4+2 HP when bloodied.',
      kind: 'item',
      itemKey: 'potion_of_healing',
      when: 'resMax.hp > 0 && res.hp > 0 && res.hp <= resMax.hp / 2',
      weightExpr: '5',
    },
    {
      id: 'ai_parley_or_retreat',
      label: 'Parley / Retreat',
      description: 'Bargain, bluff, take cover, or retreat when bloodied.',
      kind: 'narrative',
      roles: ['npc'],
      when: 'resMax.hp > 0 && res.hp > 0 && res.hp <= resMax.hp / 2',
      weightExpr: '2',
      targetRoles: ['pc', 'ally'],
    },
    {
      id: 'ai_skill_check',
      label: 'Skill Check',
      description: 'Attempt an ability or skill check.',
      kind: 'check',
      roles: ['ally', 'npc'],
      when: 'res.hp > 0',
      weightExpr: '2',
      checkId: 'check',
      attrMode: 'highest',
      dcExpr: '12',
    },
    {
      id: 'ai_saving_throw',
      label: 'Saving Throw',
      description: 'Resist a hazard or spell.',
      kind: 'check',
      roles: ['ally', 'npc'],
      when: 'res.hp > 0',
      weightExpr: '1',
      checkId: 'save',
      attrMode: 'highest',
      dcExpr: '12',
    },
  ],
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

const prevLb = fs.existsSync(OUT_FILE) ? JSON.parse(fs.readFileSync(OUT_FILE, 'utf8')) : null;
const prevVer = prevLb ? extractLorebookManifestVersion(prevLb) : null;
const prevHash = prevLb ? sha256(normalizeLorebookForHash(prevLb)) : null;
const nextHash = sha256(normalizeLorebookForHash(outLorebook));

const verResult = resolveNextVersion({
  pkgVersion: DND55_FULL_MANIFEST.version,
  prevVersion: prevVer,
  prevHash,
  nextHash,
  explicitBump,
  noBump,
});

if (verResult.version !== DND55_FULL_MANIFEST.version) {
  DND55_FULL_MANIFEST.version = verResult.version;
  manifestEntry.text = [
    MANIFEST_MARKER,
    '# D&D 5.5 (SRD 5.2.1) Ruleset Manifest',
    DATA_START,
    JSON.stringify(DND55_FULL_MANIFEST, null, 2),
    DATA_END,
  ].join('\n');
  syncSourceVersionFile(
    THIS_FILE,
    /(id:\s*'dnd55_srd',[\s\S]*?version:\s*)'[^']+'/,
    `$1'${verResult.version}'`
  );
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const outText = JSON.stringify(outLorebook, null, 2);
fs.writeFileSync(OUT_FILE, outText, 'utf8');
if (verResult.bumped) {
  console.log(`D&D 5.5 SRD manifest version bumped: ${verResult.from} -> ${verResult.version}`);
}
console.log(
  `Built ${path.relative(ROOT, OUT_FILE)} v${DND55_FULL_MANIFEST.version} (${Buffer.byteLength(outText, 'utf8')} bytes, ${outLorebook.categories.length} category '${CATEGORY_NAME}', ${outLorebook.entries.length} entries)`
);
