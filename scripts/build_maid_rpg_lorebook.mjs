import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildMaidItemsAndFacilitiesFromTsv } from './lib/maid_items_catalog.mjs';
import { buildMaidCostumesCatalog } from './lib/maid_costumes_catalog.mjs';
import { buildMaidExtraTables } from './lib/maid_events_catalog.mjs';
import { buildMaidMansionFacilitiesCatalog } from './lib/maid_mansion_facilities_catalog.mjs';
import { buildButlerPowerTables, buildMaidPowersCatalog } from './lib/maid_powers_catalog.mjs';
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
const REF_LOREBOOK = path.join(ROOT, 'lorebooks', 'dnd55_srd.lorebook');
const OUT_DIR = path.join(ROOT, 'lorebooks');
const OUT_FILE = path.join(OUT_DIR, 'maid_rpg.lorebook');

const CATEGORY_ID = 'cat-maid-rpg-database';
const CATEGORY_NAME = 'Maid RPG Database';

const MANIFEST_MARKER = '##<!-- LITRPG_LB_RULESET_MANIFEST -->';
const DATA_START = '<!-- LITRPG_DATA_START -->';
const DATA_END = '<!-- LITRPG_DATA_END -->';

const BASIC_MAID_UNIFORM = [
  {
    key: 'uniform_headdress', name: 'Headdress', slot: 'headdress', layerId: 'uniform', equipped: true, damaged: false, wear: 100, maxWear: 100,
    appearance: { prose: 'wearing a frilled white maid headdress', imageTags: 'maid headdress, white headband, frills', slot: 'headwear', priority: 65, showBeneath: true },
    damagedAppearance: { prose: 'with a torn, crooked maid headdress', imageTags: 'damaged maid headdress, disheveled', slot: 'headwear', priority: 65, showBeneath: true },
  },
  {
    key: 'uniform_apron', name: 'Apron', slot: 'apron', layerId: 'uniform', equipped: true, damaged: false, wear: 100, maxWear: 100,
    appearance: { prose: 'wearing a crisp white frilled apron', imageTags: 'white apron, maid apron, frills', slot: 'apron', priority: 65 },
    damagedAppearance: { prose: 'wearing a torn, rumpled white apron', imageTags: 'torn clothes, torn apron, messy', slot: 'apron', priority: 65 },
  },
  {
    key: 'uniform_blouse', name: 'Blouse', slot: 'blouse', layerId: 'uniform', equipped: true, damaged: false, wear: 100, maxWear: 100,
    appearance: { prose: 'in a collared maid blouse', imageTags: 'maid, {{outfit_color_prefix}}maid dress, white shirt, collared shirt, puffy sleeves', slot: 'top', priority: 65 },
    damagedAppearance: { prose: 'in a torn, undone maid blouse', imageTags: 'torn clothes, torn {{outfit_color_prefix}}maid dress, torn shirt, disheveled', slot: 'top', priority: 65 },
  },
  {
    key: 'uniform_skirt', name: 'Skirt', slot: 'skirt', layerId: 'uniform', equipped: true, damaged: false, wear: 100, maxWear: 100,
    appearance: { prose: 'with a pleated maid skirt', imageTags: '{{outfit_color_prefix}}pleated skirt, frilled skirt', slot: 'bottom', priority: 65 },
    damagedAppearance: { prose: 'with a shredded, tattered maid skirt', imageTags: 'torn {{outfit_color_prefix}}skirt, torn clothes', slot: 'bottom', priority: 65, showBeneath: true },
  },
  {
    key: 'uniform_underwear', name: 'Underwear', slot: 'underwear', layerId: 'underwear', equipped: true, damaged: false, wear: 100, maxWear: 100,
    appearance: {
      prose: 'wearing neat undergarments',
      throughProse: 'with neat undergarments faintly visible through her sheer outfit',
      imageTags: 'panties, underwear',
      throughImageTags: 'panties visible through clothes',
      slot: 'underwear_bottom',
      priority: 20,
      parts: [{ slot: 'underwear_top', priority: 20, imageTags: 'bra', throughImageTags: 'bra visible through clothes' }],
    },
    damagedAppearance: {
      prose: 'with damaged undergarments',
      throughProse: 'with damaged undergarments faintly visible through her sheer outfit',
      imageTags: 'torn panties, torn clothes',
      throughImageTags: 'torn panties visible through clothes',
      slot: 'underwear_bottom',
      priority: 20,
      parts: [{ slot: 'underwear_top', priority: 20, imageTags: 'torn bra', throughImageTags: 'torn bra visible through clothes' }],
    },
  },
  {
    key: 'uniform_stockings', name: 'Stockings', slot: 'stockings', layerId: 'uniform', equipped: true, damaged: false, wear: 100, maxWear: 100,
    appearance: { prose: 'in thigh-high stockings', imageTags: 'thighhighs, white thighhighs', slot: 'legwear', priority: 64 },
    damagedAppearance: { prose: 'in torn, laddered stockings', imageTags: 'torn thighhighs', slot: 'legwear', priority: 64 },
  },
  {
    key: 'costume_change_kit', name: 'Costume Change Kit', qty: 1, equipped: false,
  },
];

const BASIC_BUTLER_SUIT = [
  {
    key: 'butler_suit', name: 'Tailored Suit', slot: 'primary_costume', layerId: 'costume', equipped: true, damaged: false, wear: 100, maxWear: 100,
    appearance: {
      prose: 'wearing a sharp tailored butler suit and bow tie',
      imageTags: 'butler, black suit, white shirt',
      slot: 'full_outfit',
      priority: 75,
      occludesSlots: ['outfit_color', 'outfit_color_2'],
      parts: [
        { slot: 'neck', priority: 65, imageTags: 'bow tie' },
        { slot: 'hands', priority: 65, imageTags: 'gloves' },
      ],
    },
    damagedAppearance: {
      prose: 'wearing a rumpled, torn butler suit',
      imageTags: 'butler, torn suit, disheveled',
      slot: 'full_outfit',
      priority: 75,
      occludesSlots: ['outfit_color', 'outfit_color_2'],
    },
  },
];

const MAID_RPG_MANIFEST = {
  schemaVersion: 22,
  id: 'maid_rpg',
  name: 'Maid: The Role-Playing Game',
  version: '1.5.60',
  description:
    'Complete in-tabletop Maid RPG RulesetManifest v1.5 (Core + Optional rules). Off-the-board/IRL activities (GM-swapping, physical table stunts, real-time wall-clock stopwatches) are excluded or converted to in-game minutes.',
  lorebookModeDefault: 'overwrite',
  attributes: [
    {
      key: 'Athletics',
      label: 'Athletics',
      shortLabel: 'ATH',
      min: 0,
      max: 6,
      defaultValue: 2,
      modExpr: 'val',
      zeroAutoFail: true,
      benchmarks: [
        { max: 0, prose: 'physically helpless and easily overpowered' },
        { max: 1, prose: 'clumsy and fragile' },
        { max: 2, prose: 'capable and spry' },
        { max: 3, prose: 'athletic specialist' },
        { max: 4, prose: 'remarkable physical prowess' },
        { max: 6, prose: 'anime-prodigy strength and agility' },
      ],
    },
    {
      key: 'Affection',
      label: 'Affection',
      shortLabel: 'AFF',
      min: 0,
      max: 6,
      defaultValue: 2,
      modExpr: 'val',
      zeroAutoFail: true,
      benchmarks: [
        { max: 0, prose: 'emotionally cold and inept at warmth' },
        { max: 1, prose: 'awkward at bonding' },
        { max: 2, prose: 'warm and attentive' },
        { max: 3, prose: 'endearing and devoted' },
        { max: 4, prose: 'deeply magnetic and charming' },
        { max: 6, prose: 'irresistibly captivating heart-stealer' },
      ],
    },
    {
      key: 'Skill',
      label: 'Skill',
      shortLabel: 'SKL',
      min: 0,
      max: 6,
      defaultValue: 2,
      modExpr: 'val',
      zeroAutoFail: true,
      benchmarks: [
        { max: 0, prose: 'comically disastrous at chores' },
        { max: 1, prose: 'clumsy amateur' },
        { max: 2, prose: 'competent maid' },
        { max: 3, prose: 'skilled specialist' },
        { max: 4, prose: 'remarkable domestic perfection' },
        { max: 6, prose: 'anime-prodigy super-maid' },
      ],
    },
    {
      key: 'Cunning',
      label: 'Cunning',
      shortLabel: 'CUN',
      min: 0,
      max: 6,
      defaultValue: 2,
      modExpr: 'val',
      zeroAutoFail: true,
      benchmarks: [
        { max: 0, prose: 'hopelessly naive and easily fooled' },
        { max: 1, prose: 'poor at bluffing' },
        { max: 2, prose: 'reasonably clever' },
        { max: 3, prose: 'sly and resourceful' },
        { max: 4, prose: 'masterful schemer' },
        { max: 6, prose: 'diabolical mastermind' },
      ],
    },
    {
      key: 'Luck',
      label: 'Luck',
      shortLabel: 'LCK',
      min: 0,
      max: 6,
      defaultValue: 2,
      modExpr: 'val',
      zeroAutoFail: true,
      benchmarks: [
        { max: 0, prose: 'cursed with comical bad fortune' },
        { max: 1, prose: 'accident-prone' },
        { max: 2, prose: 'ordinary fortune' },
        { max: 3, prose: 'lucky breaks come often' },
        { max: 4, prose: 'charmed existence' },
        { max: 6, prose: 'miraculously favored by fate' },
      ],
    },
    {
      key: 'Will',
      label: 'Will',
      shortLabel: 'WIL',
      min: 0,
      max: 6,
      defaultValue: 2,
      modExpr: 'val',
      zeroAutoFail: true,
      benchmarks: [
        { max: 0, prose: 'fragile morale, easily overwhelmed' },
        { max: 1, prose: 'easily rattled' },
        { max: 2, prose: 'steady disposition' },
        { max: 3, prose: 'resolute and earnest' },
        { max: 4, prose: 'iron-willed' },
        { max: 6, prose: 'unbreakable anime-protagonist resolve' },
      ],
    },
  ],
  derivedStats: [
    { key: 'spirit', label: 'Spirit', formulaExpr: 'attr.Will * 10', min: 0, overrideHookable: true },
    { key: 'startingFavor', label: 'Starting Favor', formulaExpr: 'attr.Affection * 2', min: 0 },
  ],
  resources: [
    {
      key: 'stress',
      label: 'Stress',
      isDamagePool: true,
      onReachMin: [
        { op: 'remove_condition', target: 'self', key: 'stress_explosion' },
        { op: 'remove_condition', target: 'self', key: 'fainted' },
        { op: 'remove_condition', target: 'self', key: 'head_maid_overworked' },
      ],
      kind: 'pool',
      direction: 'accumulate',
      min: 0,
      maxExpr: 'derived.spirit',
      startExpr: '0',
      decayPerMinuteExpr: '1',
      decayPerTurnExpr: '1',
      decayBlockedWhen: "actor.role == 'butler' || actor.flags.costumeChanged || (actor.role != 'master' && world.vars.masterInExplosion)",
      thresholds: [
        {
          id: 'tragedy',
          priority: 100,
          when: "res.stress > derived.spirit && tx.sourceTag == 'romantic_activity' && actor.role != 'butler' && actor.role != 'npc'",
          actions: [
            { op: 'delta_resource', target: 'self', resource: 'favor', expr: '-4d6', sourceTag: 'tragedy_loss' },
            { op: 'apply_condition', target: 'self', key: 'tragedy' },
            {
              op: 'prime_cue',
              textExpr: "'TRAGEDY! Stress from romantic activity exceeded Spirit. Lose 4d6 Favor and roll Affection or Will (DC 8, no Favor allowed) or suffer a Tragedy event.'",
            },
          ],
        },
        {
          id: 'npc_defeated',
          priority: 95,
          when: "res.stress > derived.spirit && actor.role == 'npc'",
          actions: [
            {
              op: 'prime_cue',
              textExpr: "'NPC exceeded Spirit and is defeated, incapacitated, or flees the scene!'",
            },
          ],
        },
        {
          id: 'butler_composure',
          priority: 60,
          when: "res.stress > derived.spirit && actor.role == 'butler'",
          actions: [
            {
              op: 'prime_cue',
              textExpr: "'Butler composure breached! Butlers do not have Stress Explosions and must spend Favor immediately to reduce Stress below Spirit.'",
            },
          ],
        },
        {
          id: 'costume_fainting',
          priority: 50,
          when: "res.stress > derived.spirit && tx.sourceTag != 'romantic_activity' && actor.flags.costumeChanged && actor.role != 'butler' && actor.role != 'npc'",
          actions: [
            { op: 'apply_condition', target: 'self', key: 'fainted' },
            {
              op: 'prime_cue',
              textExpr: "'FAINTED! While wearing a costume, Stress Explosion becomes Fainting until Stress reaches 0.'",
            },
          ],
        },
        {
          id: 'explosion',
          priority: 40,
          when: "res.stress > derived.spirit && tx.sourceTag != 'romantic_activity' && !actor.flags.costumeChanged && actor.role != 'butler' && actor.role != 'npc'",
          actions: [
            { op: 'apply_condition', target: 'self', key: 'stress_explosion' },
            {
              op: 'prime_cue',
              textExpr: "'STRESS EXPLOSION! Stress exceeded Spirit. Act out the character Stress Explosion until Stress reaches 0 (1 recovered per in-game minute).'",
            },
          ],
        },
      ],
      stateBands: [
        { min: 1, maxPct: 50, anCue: 'Slightly flustered but keeping up maidly composure.', priority: 30 },
        { min: 1, maxPct: 99, anCue: 'Visibly frazzled and nearing a Stress Explosion.', priority: 70 },
        { min: 1, maxPct: 999, anCue: 'Overwhelmed past Spirit limit — Stress Explosion raging!', priority: 95 },
      ],
    },
    {
      key: 'favor',
      label: 'Favor',
      kind: 'currency',
      direction: 'unbounded',
      min: null,
      maxExpr: null,
      startExpr: 'attr.Affection * 2',
      spendLockedDuringLoss: true,
      thresholds: [
        {
          id: 'head_maid_demotion',
          priority: 90,
          when: "res.favor <= 0 && actor.role == 'head_maid'",
          actions: [
            { op: 'change_role', target: 'self', role: 'maid' },
            {
              op: 'prime_cue',
              textExpr: "'Head Maid reached 0 Favor and is automatically demoted to a regular Maid.'",
            },
          ],
        },
        {
          id: 'dismissal_risk',
          priority: 80,
          when: "res.favor < 0 && actor.role != 'master' && actor.role != 'npc'",
          actions: [
            {
              op: 'prime_cue',
              textExpr: "'Favor dropped below 0! Dismissal is triggered unless an attribute is lowered to regain Favor (Apprentices cannot lower attributes).'",
            },
          ],
        },
      ],
    },
    {
      key: 'powerSources',
      label: 'Power Sources',
      kind: 'counter',
      direction: 'deplete',
      min: 0,
      maxExpr: '3',
      startExpr: "actor.role == 'master' ? 2 : 0",
      thresholds: [
        {
          id: 'master_deposed',
          priority: 100,
          when: "actor.role == 'master' && res.powerSources <= 0",
          actions: [
            { op: 'change_role', target: 'self', role: 'npc' },
            {
              op: 'prime_cue',
              textExpr: "'Master has exhausted all Power Sources and loses Master status (now NPC / may become a Maid).'",
            },
          ],
        },
      ],
    },
  ],
  conditions: {
    stress_explosion: {
      key: 'stress_explosion',
      label: 'Stress Explosion',
      appearance: {
        prose: 'visibly frantic and unhinged in a Stress Explosion',
        imageTags: 'flustered, sweatdrop',
        slot: 'expression',
        priority: 84,
        parts: [
          { slot: 'eyes_state', priority: 84, showBeneath: true, imageTags: 'crazy eyes' },
          { slot: 'hair_style', priority: 84, imageTags: 'messy hair' },
        ],
      },
      narrative: { exposeTo: 'an', proseCue: 'In the throes of a Stress Explosion; can only act according to their explosion type until Stress drops to 0.', priority: 95 },
    },
    tragedy: {
      key: 'tragedy',
      label: 'Tragedy',
      narrative: { exposeTo: 'an', proseCue: 'Heartbroken and overwhelmed by romantic tragedy, teetering on a dramatic breakdown.', priority: 100 },
    },
    trauma: {
      key: 'trauma',
      label: 'Trauma',
      narrative: { exposeTo: 'memory', proseCue: 'Carries a deep past trauma that colors reactions in serious scenes.', priority: 60 },
    },
    seduced: {
      key: 'seduced',
      label: 'Seduced',
      appearance: {
        prose: 'blushing deeply with smitten eyes',
        imageTags: 'heavy blush, shy',
        slot: 'expression',
        priority: 80,
        parts: [
          { slot: 'eyes_state', priority: 80, showBeneath: true, imageTags: 'heart-shaped pupils' },
        ],
      },
      narrative: { exposeTo: 'an', proseCue: 'Smitten and romantically compromised; automatically loses combat against their seducer.', priority: 80 },
    },
    fainted: {
      key: 'fainted',
      label: 'Fainted',
      blocksCapabilities: ['hands', 'legs', 'speech', 'movement', 'item_use'],
      appearance: {
        prose: 'collapsed unconscious on the floor',
        imageTags: 'unconscious, lying',
        slot: 'pose',
        priority: 90,
        parts: [
          { slot: 'eyes_state', priority: 90, showBeneath: false, imageTags: 'closed eyes' },
          { slot: 'expression', priority: 90, clear: true },
          { slot: 'held_main', priority: 90, clear: true },
          { slot: 'held_off', priority: 90, clear: true },
        ],
      },
      narrative: { exposeTo: 'an', proseCue: 'Unconscious from fainting; slumped and unable to act until revived.', priority: 95 },
    },
    costume_changed: {
      key: 'costume_changed',
      label: 'Costume Changed',
      appearance: { prose: 'dressed in an alternate costume', imageTags: 'alternate costume', slot: 'full_outfit', priority: 55, when: '!actor.flags.activeCostume' },
      narrative: { exposeTo: 'an', proseCue: 'Wearing an unusual non-maid costume instead of the standard mansion uniform.', priority: 65 },
    },
    uniform_damaged: {
      key: 'uniform_damaged',
      label: 'Uniform Damaged',
      narrative: { exposeTo: 'an', proseCue: 'Maid uniform is damaged, missing pieces, or disheveled.', priority: 55 },
    },
    restrained_costume: {
      key: 'restrained_costume',
      label: 'Restrained',
      blocksCapabilities: ['movement', 'hands'],
      narrative: { exposeTo: 'an', proseCue: 'Bound in restraints and struggling for leverage.', priority: 85 },
    },
    head_maid_overworked: {
      key: 'head_maid_overworked',
      label: 'Head Maid Overworked',
      statMods: { Athletics: -1, Affection: -1, Skill: -1, Cunning: -1, Luck: -1, Will: -1 },
      narrative: { exposeTo: 'an', proseCue: 'Strained from suppressing a meltdown through sheer Head Maid discipline.', priority: 75 },
    },
    poisoned_touch: {
      key: 'poisoned_touch',
      label: 'Poisoned',
      narrative: { exposeTo: 'an', proseCue: 'Suffering from lingering poison that steadily worsens until properly treated.', priority: 70 },
    },
  },
  progression: {
    mode: 'metacurrency',
    raiseAttribute: { resource: 'favor', costExpr: 'nextLevel * 10' },
  },
  resolution: {
    defaultCheckId: 'action',
    defaultDc: 6,
    initiativeSource: {
      mode: 'role_order',
      roleOrder: ['maid', 'apprentice_maid', 'head_maid', 'butler', 'apprentice_butler', 'npc', 'master'],
      advanceMinutesOnRound: 1,
    },
    checks: {
      action: {
        id: 'action',
        label: 'Action Check',
        mode: 'target_number',
        channels: { main: { diceExpr: '1d6' } },
        dieMin: 0,
        totalExpr: 'effectiveAttr <= 0 ? 0 : max(0, ch.main.sum + dieMod) * effectiveAttr + resultMod',
        outcomes: [
          { id: 'auto_fail', label: 'Auto-Fail (Attribute 0)', when: 'effectiveAttr <= 0', isFailure: true, narrativeHint: 'Attribute is 0; cannot succeed without help or another approach.' },
          { id: 'pro_feat', label: 'Masterful Success', when: 'total >= 10 && total >= dc', narrativeHint: 'A dazzling, pro-level maid feat!' },
          { id: 'pass', label: 'Success', when: 'total >= dc' },
          { id: 'fail', label: 'Failure', when: 'true', isFailure: true },
        ],
      },
      combat: {
        id: 'combat',
        label: 'Combat (Opposed)',
        mode: 'opposed',
        channels: { main: { diceExpr: '1d6' } },
        dieMin: 0,
        sideAggregation: 'sum',
        allowVoluntaryConcede: true,
        attackerCanSpend: true,
        defenderCanSpend: true,
        tieOutcome: 'stalemate',
        modifiers: [
          {
            id: 'head_maid_vs_maid',
            when: "actor.role == 'head_maid' && defender && (defender.role == 'maid' || defender.role == 'apprentice_maid')",
            dieMod: 1,
          },
          {
            id: 'seducer_auto_win',
            when: "defender && hasEdge('seduced_by', 'target', 'self')",
            autoOutcome: {
              id: 'win',
              label: 'Auto-Win (Target Seduced)',
              narrativeHint: 'The seduced opponent cannot resist and automatically loses combat.',
            },
          },
          {
            id: 'seduced_auto_lose',
            when: "defender && hasEdge('seduced_by', 'self', 'target')",
            autoOutcome: {
              id: 'lose',
              label: 'Auto-Lose (Seduced by Opponent)',
              narrativeHint: 'Smitten with the opponent and automatically loses combat.',
            },
          },
          {
            id: 'butler_auto_lose',
            when: "actor.role == 'butler' && !actor.flags.orderedToFight && defender && !defender.flags.costumeChanged && (defender.role == 'master' || defender.role == 'maid' || defender.role == 'head_maid' || defender.role == 'apprentice_maid')",
            autoOutcome: {
              id: 'lose',
              label: 'Auto-Lose (Butler Code)',
              narrativeHint: 'Butlers automatically lose combat against the Master or maids unless ordered by the Master.',
            },
          },
        ],
        totalExpr: 'effectiveAttr <= 0 ? 0 : max(0, ch.main.sum + dieMod) * effectiveAttr + resultMod',
        outcomes: [
          { id: 'auto_fail', label: 'Auto-Fail (Attribute 0)', when: 'effectiveAttr <= 0', isFailure: true, narrativeHint: 'Takes full Attack Power as Stress if defeated.' },
          { id: 'win', label: 'Win', when: 'total > dc', narrativeHint: 'Winner deals floor(winnerTotal / loserAttr) Stress (full total if loserAttr == 0).' },
          { id: 'tie', label: 'Stalemate', when: 'total == dc', narrativeHint: 'Deadlocked; neither side takes Stress.' },
          { id: 'lose', label: 'Lose', when: 'true', isFailure: true, resultSummaryExpr: "'Take ' + (effectiveAttr <= 0 ? dc : floor(dc / effectiveAttr)) + ' Stress'" },
        ],
      },
      seduction: {
        id: 'seduction',
        label: 'Seduction (Opposed)',
        mode: 'opposed',
        channels: { main: { diceExpr: '1d6' } },
        dieMin: 0,
        allowedAttrs: ['Affection', 'Cunning'],
        attackerCanSpend: false,
        defenderCanSpend: true,
        allowVoluntaryConcede: false,
        tieOutcome: 'defender_wins',
        modifiers: [
          {
            id: 'head_maid_vs_maid_seduce',
            when: "actor.role == 'head_maid' && defender && (defender.role == 'maid' || defender.role == 'apprentice_maid')",
            dieMod: 1,
          },
          {
            id: 'cumulative_seduce_pen',
            when: "defender && edgeValue('seduction_fails', 'self', 'target') > 0",
            dieModExpr: "-edgeValue('seduction_fails', 'self', 'target')",
          },
          {
            id: 'master_fav_type_adv',
            when: "defender && defender.role == 'master' && defender.flags.favoriteMaidType && hasArchetype(actor, defender.flags.favoriteMaidType)",
            rollMode: 'advantage',
          },
          {
            id: 'butler_seduce_master_cost',
            when: "actor.role == 'butler' && defender && defender.role == 'master'",
            onStartActions: [{ op: 'delta_resource', target: 'self', resource: 'favor', expr: '-4d6', sourceTag: 'butler_seduction_master' }],
          },
          {
            id: 'butler_seduce_maid_cost',
            when: "actor.role == 'butler' && defender && (defender.role == 'maid' || defender.role == 'head_maid' || defender.role == 'apprentice_maid')",
            onStartActions: [{ op: 'delta_resource', target: 'self', resource: 'favor', expr: '-2d6', sourceTag: 'butler_seduction_maid' }],
          },
          {
            id: 'failed_master_seduction_pen',
            when: "defender && defender.role == 'master' && actor.role != 'master' && actor.role != 'npc'",
            onFailActions: [{ op: 'delta_resource', target: 'self', resource: 'favor', expr: '-2d6', sourceTag: 'failed_master_seduction' }],
          },
        ],
        totalExpr: 'effectiveAttr <= 0 ? 0 : max(0, ch.main.sum + dieMod) * effectiveAttr + resultMod',
        outcomes: [
          { id: 'auto_fail', label: 'Auto-Fail (Attribute 0)', when: 'effectiveAttr <= 0', isFailure: true },
          {
            id: 'seduced',
            label: 'Seduced!',
            when: 'total > dc',
            narrativeHint: 'Target is smitten and automatically loses combat to the seducer.',
            actions: [
              { op: 'apply_condition', target: 'target', key: 'seduced' },
              { op: 'delta_edge', edgeType: 'seduced_by', from: 'target', to: 'self', expr: '1' },
            ],
          },
          {
            id: 'rejected',
            label: 'Rejected',
            when: 'true',
            isFailure: true,
            narrativeHint: 'Seducer takes Stress (plus 2d6 Favor loss if targeting the Master); next attempt suffers -1.',
            actions: [
              { op: 'delta_edge', edgeType: 'seduction_fails', from: 'self', to: 'target', expr: '1' },
              { op: 'delta_resource', target: 'self', resource: 'stress', expr: 'effectiveAttr <= 0 ? dc : floor(dc / effectiveAttr)', sourceTag: 'seduction_fail' },
            ],
          },
        ],
      },
      tragedy_resist: {
        id: 'tragedy_resist',
        label: 'Tragedy Resist (DC 8)',
        mode: 'target_number',
        channels: { main: { diceExpr: '1d6' } },
        dieMin: 0,
        attackerCanSpend: false,
        allowedAttrs: ['Affection', 'Will'],
        totalExpr: 'effectiveAttr <= 0 ? 0 : max(0, ch.main.sum + dieMod) * effectiveAttr',
        outcomes: [
          { id: 'avoided', label: 'Normal Stress Explosion', when: 'total >= 8', narrativeHint: 'Holds back the worst heartbreak; suffers a regular Stress Explosion.' },
          {
            id: 'tragedy',
            label: 'Tragedy Event!',
            when: 'true',
            isFailure: true,
            narrativeHint: 'Roll 1d6 on the Tragedy Table!',
            actions: [{ op: 'roll_table', tableId: 'tragedy_table', prefix: 'TRAGEDY: ' }],
          },
        ],
      },
      comforting: {
        id: 'comforting',
        label: 'Comforting',
        mode: 'target_number',
        channels: { main: { diceExpr: '1d6' } },
        dieMin: 0,
        allowedAttrs: ['Affection', 'Skill', 'Will'],
        totalExpr: 'effectiveAttr <= 0 ? 0 : max(0, ch.main.sum + dieMod) * effectiveAttr + resultMod',
        outcomes: [
          {
            id: 'deep_comfort',
            label: 'Heartfelt Comfort (-2d6 to -3d6 Stress)',
            when: 'total >= 10',
            actions: [{ op: 'delta_resource', target: 'target', resource: 'stress', expr: '-2d6', sourceTag: 'comfort' }],
          },
          {
            id: 'comfort',
            label: 'Comforting (-1d6 Stress)',
            when: 'total >= 6',
            actions: [{ op: 'delta_resource', target: 'target', resource: 'stress', expr: '-1d6', sourceTag: 'comfort' }],
          },
          { id: 'awkward', label: 'Awkward Attempt', when: 'true', isFailure: true },
        ],
      },
    },
    defeatConditions: [
      {
        id: 'npc_defeated',
        label: 'NPC Defeated',
        priority: 90,
        when: "actor.role == 'npc' && res.stress > derived.spirit",
        actions: [{ op: 'prime_cue', textExpr: "'Overwhelmed past endurance, the NPC flees or collapses in defeat.'" }],
      },
      {
        id: 'apprentice_dismissed',
        label: 'Apprentice Dismissed',
        priority: 85,
        when: "(actor.role == 'apprentice_maid' || actor.role == 'apprentice_butler') && res.favor < 0",
        actions: [{ op: 'prime_cue', textExpr: "'Out of good graces, the apprentice is abruptly dismissed from the mansion.'" }],
      },
    ],
  },
  spendActions: [
    {
      id: 'remove_stress',
      label: 'Remove Stress (1 Favor = -1 Stress)',
      timing: 'anytime',
      resource: 'favor',
      costExpr: '1',
      actions: [{ op: 'delta_resource', target: 'self', resource: 'stress', expr: '-1', sourceTag: 'favor_spend' }],
    },
    {
      id: 'boost_roll',
      label: 'Roll Bonus (1d6 Favor = +1 die or attr)',
      timing: 'pre_roll',
      resource: 'favor',
      costExpr: '1d6',
      choices: [{ key: 'mode', label: 'Boost Type', kind: 'enum', options: ['die', 'attr'] }],
      actions: [
        { op: 'arm_check_mod', target: 'self', dieModExpr: "choice.mode == 'attr' ? 0 : 1", attrModExpr: "choice.mode == 'attr' ? 1 : 0" },
        { op: 'prime_cue', textExpr: "'Draws on goodwill to push harder on the coming effort.'" },
      ],
    },
    {
      id: 'raise_attribute',
      label: 'Raise Attribute (New Level x 10 Favor)',
      timing: 'anytime',
      resource: 'favor',
      costExpr: 'nextLevel * 10',
      choices: [{ key: 'attr', label: 'Attribute', kind: 'attribute' }],
      actions: [
        { op: 'set_attr', target: 'self', attr: '$choice.attr', mode: 'add', expr: '1' },
        { op: 'prime_cue', textExpr: "'Permanently sharpens ' + chosenAttr + ' through sheer dedication!'" },
      ],
    },
    {
      id: 'trigger_random_event',
      label: 'Random Event (1d6 Favor)',
      timing: 'anytime',
      resource: 'favor',
      costExpr: '1d6',
      requiresExpr: "actor.role != 'head_maid' && actor.role != 'butler'",
      actions: [
        {
          op: 'roll_table',
          stageFieldTableMap: {
            field: 'world',
            map: {
              Fantasy: 'random_events_fantasy',
              'Early Modern': 'random_events_early_modern',
              Contemporary: 'random_events_contemporary',
              Space: 'random_events_space',
              Cyber: 'random_events_cyber',
              'Post-Apocalyptic': 'random_events_post_apocalyptic',
              'Wild Kingdom': 'random_events_wild_kingdom',
              'Old West': 'random_events_old_west',
              'Old Edo': 'random_events_old_edo',
            },
            defaultTableId: 'random_events_modern',
          },
          prefix: 'RANDOM EVENT: ',
        },
      ],
    },
    {
      id: 'trigger_normal_event',
      label: 'Normal Event (1d6 Favor)',
      timing: 'anytime',
      resource: 'favor',
      costExpr: '1d6',
      actions: [
        {
          op: 'roll_table',
          stageFieldTableMap: {
            field: 'mood',
            map: {
              Romance: 'normal_events_romance',
              Action: 'normal_events_action',
              Hard: 'normal_events_hard',
              Dark: 'normal_events_dark',
              Horror: 'normal_events_horror',
              Light: 'normal_events_light',
            },
            defaultTableId: 'normal_events_light',
          },
          prefix: 'NORMAL EVENT: ',
        },
      ],
    },
    {
      id: 'costume_change',
      label: 'Costume Change (10 Favor default)',
      timing: 'anytime',
      resource: 'favor',
      costExpr: '10',
      requiresExpr: "actor.role == 'maid' || actor.role == 'head_maid'",
      actions: [
        { op: 'set_flag', target: 'self', key: 'costumeChanged', value: true },
        { op: 'apply_condition', target: 'self', key: 'costume_changed' },
        { op: 'prime_cue', textExpr: "'Changes into a bold new costume, shedding the usual uniform routine for now.'" },
      ],
    },
    {
      id: 'sacrifice_attribute_for_favor',
      label: 'Lower Attribute for Favor',
      timing: 'anytime',
      resource: 'favor',
      costExpr: '0',
      requiresExpr: "actor.role != 'master' && actor.role != 'apprentice_maid' && actor.role != 'apprentice_butler'",
      choices: [{ key: 'attr', label: 'Attribute', kind: 'attribute' }],
      payoutResource: 'favor',
      payoutExpr: "actor.role == 'butler' ? prevLevel * 5 : prevLevel * 10",
      actions: [
        { op: 'set_attr', target: 'self', attr: '$choice.attr', mode: 'add', expr: '-1' },
        { op: 'set_flag', target: 'self', key: 'loweredAttrAtZero', value: true },
        {
          op: 'prime_cue',
          textExpr: "'Trades away a bit of ' + chosenAttr + ' edge to curry extra favor with the Master.'",
        },
      ],
    },
    {
      id: 'head_maid_suppress_explosion',
      label: 'Suppress Explosion (-1 All Attrs)',
      timing: 'anytime',
      resource: 'favor',
      costExpr: '0',
      requiresExpr: "actor.role == 'head_maid' && res.stress > derived.spirit",
      actions: [
        { op: 'remove_condition', target: 'self', key: 'stress_explosion' },
        { op: 'apply_condition', target: 'self', key: 'head_maid_overworked' },
        { op: 'prime_cue', textExpr: "'The Head Maid forces down a meltdown through sheer poise, though the strain wears on her.'" },
      ],
    },
    {
      id: 'romantic_activity_good',
      label: 'Romantic Activity (Good)',
      timing: 'anytime',
      resource: 'favor',
      costExpr: '0',
      requiresExpr: "actor.role != 'npc'",
      actions: [
        { op: 'roll_table', tableId: 'romantic_activities_good', prefix: 'ROMANCE (+): ', stressExprFromValues: true, sourceTag: 'romantic_activity' },
      ],
    },
    {
      id: 'romantic_activity_bad',
      label: 'Romantic Activity (Bad)',
      timing: 'anytime',
      resource: 'favor',
      costExpr: '0',
      requiresExpr: "actor.role != 'npc'",
      actions: [
        { op: 'roll_table', tableId: 'romantic_activities_bad', prefix: 'ROMANCE (-): ', stressExprFromValues: true, sourceTag: 'romantic_activity' },
      ],
    },
    {
      id: 'session_order',
      label: 'Session Order (1 Power Source)',
      timing: 'anytime',
      resource: 'powerSources',
      costExpr: '1',
      requiresExpr: "actor.role == 'master'",
      actions: [{ op: 'prime_cue', textExpr: "'The Master issues an absolute decree that no servant can refuse!'" }],
    },
  ],
  roles: {
    maid: {
      key: 'maid',
      label: 'Maid',
      defaultName: 'Maid',
      defaultPlayerControlled: true,
      archetypeLabel: 'Maid Type',
      classCount: 2,
      allowedClasses: ['lolita', 'sexy', 'pure', 'cool', 'boyish', 'heroine'],
      resources: ['stress', 'favor'],
      derivedStats: ['spirit', 'startingFavor'],
      slotGroups: ['uniform', 'costume_and_gear'],
      checks: ['action', 'combat', 'seduction', 'tragedy_resist', 'comforting'],
      profileFields: [
        { key: 'age', label: 'Age' },
        { key: 'colors', label: 'Colors', itemLabels: ['Eyes', 'Hair', 'Primary 1', 'Primary 2'] },
        { key: 'roots', label: 'Roots', memoryPrefix: 'serves due to ' },
        { key: 'stressExplosion', label: 'Explosion', memoryPrefix: 'under extreme stress, snaps into ' },
        { key: 'powers', label: 'Powers', includeInSummary: true },
        { key: 'weapons', label: 'Weapons', memoryPrefix: 'favors ', memorySuffix: ' in a fight' },
      ],
      statRollExpr: 'floor(2d6 / 3)',
      defaultInventory: BASIC_MAID_UNIFORM,
      canSpendActions: ['remove_stress', 'boost_roll', 'raise_attribute', 'trigger_random_event', 'trigger_normal_event', 'costume_change', 'sacrifice_attribute_for_favor', 'romantic_activity_good', 'romantic_activity_bad'],
      narrative: { exposeTo: 'memory', proseCue: 'Serves the Master and mansion; subject to Maid Uniform penalties and Stress Explosions.', priority: 50 },
      appearance: { prose: 'a young female anime mansion maid', imageTags: '1girl', slot: 'subject', priority: 20, parts: [{ slot: 'style', priority: 10, imageTags: 'anime style' }] },
      aiBehaviorHints: [
        "always tries to fight other maids even if it means not winning the Master's favor",
        'competes obsessively to serve tea first and turns small chores into melodramatic duels',
        'immediately blames rival maids whenever something breaks or gets spilled',
        'eagerly flatters the Master while quietly scheming to undermine the Head Maid',
        'dives headfirst into danger to protect the mansion, ignoring collateral damage',
      ],
      hooks: [],
    },
    head_maid: {
      key: 'head_maid',
      label: 'Head Maid',
      defaultName: 'Head Maid',
      uniqueInStage: true,
      archetypeLabel: 'Maid Type',
      classCount: 2,
      allowedClasses: ['lolita', 'sexy', 'pure', 'cool', 'boyish', 'heroine'],
      resources: ['stress', 'favor'],
      derivedStats: ['spirit', 'startingFavor'],
      slotGroups: ['uniform', 'costume_and_gear'],
      checks: ['action', 'combat', 'seduction', 'tragedy_resist', 'comforting'],
      profileFields: [
        { key: 'age', label: 'Age' },
        { key: 'colors', label: 'Colors', itemLabels: ['Eyes', 'Hair', 'Primary 1', 'Primary 2'] },
        { key: 'roots', label: 'Roots', memoryPrefix: 'serves due to ' },
        { key: 'stressExplosion', label: 'Explosion', memoryPrefix: 'under extreme stress, snaps into ' },
        { key: 'powers', label: 'Powers', includeInSummary: true },
        { key: 'weapons', label: 'Weapons', memoryPrefix: 'favors ', memorySuffix: ' in a fight' },
      ],
      statRollExpr: 'floor(2d6 / 3)',
      defaultInventory: BASIC_MAID_UNIFORM,
      canSpendActions: ['remove_stress', 'boost_roll', 'raise_attribute', 'trigger_normal_event', 'costume_change', 'sacrifice_attribute_for_favor', 'head_maid_suppress_explosion', 'romantic_activity_good', 'romantic_activity_bad'],
      narrative: { exposeTo: 'memory', proseCue: 'Unique Head Maid: +1 die vs other maids in combat/seduction, gains half of ordered maids Favor gains (and loses half their penalties), cannot trigger Random Events, demoted at 0 Favor.', priority: 70 },
      appearance: { prose: 'a poised, commanding female head maid', imageTags: '1girl, mature female', slot: 'subject', priority: 20, parts: [{ slot: 'style', priority: 10, imageTags: 'anime style' }, { slot: 'expression', priority: 20, imageTags: 'stern' }] },
      aiBehaviorHints: [
        'delegates risky chores to junior maids while strictly enforcing uniform standards',
        'silently keeps score of every maid mistake to justify demotions and extra drills',
        'intervenes swiftly to restore mansion order whenever rivalries threaten the Master',
        'acts composed and authoritative, masking intense jealousy when another maid impresses the Master',
      ],
      hooks: [
        {
          id: 'head_maid_resist_explosion',
          trigger: 'onResourceDelta',
          priority: 50,
          when: "actor.role == 'head_maid' && tx.resource == 'stress' && res.stress + tx.delta > derived.spirit",
          actions: [{ op: 'prime_cue', textExpr: "'The Head Maid may suppress Stress Explosion through grim determination and authority.'" }],
        },
      ],
    },
    butler: {
      key: 'butler',
      label: 'Butler',
      defaultName: 'Butler',
      uniqueInStage: true,
      archetypeLabel: 'Butler Type',
      classCount: 2,
      allowedClasses: ['shadow', 'elite', 'monster', 'partner', 'gothic', 'veteran'],
      resources: ['stress', 'favor'],
      derivedStats: ['spirit', 'startingFavor'],
      slotGroups: ['costume_and_gear'],
      checks: ['action', 'combat', 'seduction', 'comforting'],
      profileFields: [
        { key: 'age', label: 'Age' },
        { key: 'colors', label: 'Colors', itemLabels: ['Eyes', 'Hair', 'Primary 1', 'Primary 2'] },
        { key: 'roots', label: 'Roots', memoryPrefix: 'serves due to ' },
        { key: 'powers', label: 'Powers', includeInSummary: true },
        { key: 'weapons', label: 'Weapons', memoryPrefix: 'favors ', memorySuffix: ' in a fight' },
      ],
      statRollExpr: { Athletics: 'floor(2d6 / 2)', Affection: 'floor(2d6 / 2)', Skill: 'floor(2d6 / 2)', Cunning: 'floor(2d6 / 2)', Luck: 'floor(2d6 / 3)', Will: '2d6' },
      defaultInventory: BASIC_BUTLER_SUIT,
      canSpendActions: ['remove_stress', 'boost_roll', 'raise_attribute', 'trigger_normal_event', 'sacrifice_attribute_for_favor'],
      narrative: { exposeTo: 'memory', proseCue: 'Unique Butler: wears a suit (no uniform penalties), no Stress Explosions or timed Stress decay, cannot trigger Random Events, automatically loses combat vs Master/maids unless ordered, lowers attributes for 5x new level Favor.', priority: 70 },
      appearance: { prose: 'a refined male mansion butler', imageTags: '1boy, butler, handsome', slot: 'subject', priority: 20, parts: [{ slot: 'style', priority: 10, imageTags: 'anime style' }, { slot: 'expression', priority: 20, imageTags: 'composed' }] },
      aiBehaviorHints: [
        'handles crises with effortless, deadpan professionalism and lets the maids bicker',
        'quietly cleans up after slapstick disasters before the Master notices',
        'refuses to fight the maids unless directly ordered, preferring sharp dry sarcasm',
        'steers conversations politely toward duty while nudging the most competent maid forward',
      ],
      hooks: [],
    },
    master: {
      key: 'master',
      label: 'Master',
      defaultName: 'Master',
      uniqueInStage: true,
      archetypeLabel: 'Master Type',
      classCount: 1,
      allowedClasses: ['small_child', 'legitimate_child', 'layman', 'natural_born', 'aristocrat', 'recluse'],
      resources: ['stress', 'powerSources'],
      derivedStats: ['spirit'],
      slotGroups: [],
      checks: ['action', 'combat', 'seduction', 'tragedy_resist', 'comforting'],
      profileFields: [
        { key: 'age', label: 'Age' },
        { key: 'colors', label: 'Colors', itemLabels: ['Eyes', 'Hair', 'Primary 1', 'Primary 2'] },
        { key: 'favoriteMaidType', label: 'Favorite Maid Type', includeInSummary: true },
        { key: 'stressExplosion', label: 'Explosion', memoryPrefix: 'under extreme stress, snaps into ' },
        { key: 'powers', label: 'Power Sources', includeInSummary: true },
      ],
      statRollExpr: { Athletics: 'floor(2d6 / 4)', Affection: 'floor(2d6 / 4)', Skill: 'floor(2d6 / 4)', Cunning: 'floor(2d6 / 4)', Luck: 'floor(2d6 / 4)', Will: '2' },
      resourceOverrides: { powerSources: { startExpr: '2' } },
      canSpendActions: ['session_order', 'romantic_activity_good', 'romantic_activity_bad'],
      narrative: { exposeTo: 'memory', proseCue: 'Absolute authority in the mansion. No Favor or uniform penalties. Uses Power Sources for Session Orders. While Master is in a Stress Explosion, maids cannot remove Stress by time.', priority: 80 },
      appearance: { prose: 'the eccentric Master of the mansion', imageTags: 'aristocrat', slot: 'subject', priority: 20, parts: [{ slot: 'style', priority: 10, imageTags: 'anime style' }, { slot: 'expression', priority: 20, imageTags: 'smirk' }] },
      aiBehaviorHints: [
        'issues whimsical, dramatic demands just to see how the maids scramble to obey',
        'pits rival maids against each other for amusement and rewards the boldest stunt',
        'feigns indifference to hard work until someone pulls off an absurdly grand gesture',
        'dramatically pouts or threatens household changes whenever their routine is interrupted',
      ],
      hooks: [
        {
          id: 'master_explosion_on',
          trigger: 'onResourceDelta',
          priority: 55,
          when: "actor.role == 'master' && tx.resource == 'stress' && res.stress + tx.delta > derived.spirit",
          actions: [{ op: 'set_world_var', key: 'masterInExplosion', expr: 'true' }],
        },
        {
          id: 'master_explosion_off_delta',
          trigger: 'onResourceDelta',
          priority: 55,
          when: "actor.role == 'master' && tx.resource == 'stress' && res.stress + tx.delta <= 0",
          actions: [{ op: 'set_world_var', key: 'masterInExplosion', expr: 'false' }],
        },
        {
          id: 'master_explosion_off_cond',
          trigger: 'onConditionRemoved',
          priority: 55,
          when: "actor.role == 'master' && condition == 'stress_explosion'",
          actions: [{ op: 'set_world_var', key: 'masterInExplosion', expr: 'false' }],
        },
      ],
    },
    apprentice_maid: {
      key: 'apprentice_maid',
      label: 'Apprentice Maid',
      defaultName: 'Apprentice Maid',
      archetypeLabel: 'Maid Type',
      classCount: 1,
      allowedClasses: ['lolita', 'pure', 'heroine'],
      resources: ['stress', 'favor'],
      derivedStats: ['spirit', 'startingFavor'],
      slotGroups: ['uniform', 'costume_and_gear'],
      checks: ['action', 'combat', 'seduction', 'tragedy_resist', 'comforting'],
      profileFields: [
        { key: 'age', label: 'Age' },
        { key: 'colors', label: 'Colors', itemLabels: ['Eyes', 'Hair', 'Primary 1', 'Primary 2'] },
        { key: 'roots', label: 'Roots', memoryPrefix: 'serves due to ' },
        { key: 'stressExplosion', label: 'Explosion', memoryPrefix: 'under extreme stress, snaps into ' },
        { key: 'complexes', label: 'Complexes' },
        { key: 'weapons', label: 'Weapons', memoryPrefix: 'favors ', memorySuffix: ' in a fight' },
      ],
      statRollExpr: 'max(0, floor(2d6 / 3) - 1)',
      defaultInventory: BASIC_MAID_UNIFORM,
      canSpendActions: ['remove_stress', 'boost_roll', 'raise_attribute', 'trigger_random_event', 'trigger_normal_event', 'romantic_activity_good', 'romantic_activity_bad'],
      narrative: { exposeTo: 'memory', proseCue: 'Apprentice Maid: 1 Maid Type (Lolita/Pure/Heroine), no Maid Powers, 1 Physical + 1 Mental Complex, immediately dismissed at Favor < 0, maids cannot spend Favor in combat against them.', priority: 55 },
      appearance: { prose: 'a young female apprentice maid', imageTags: '1girl, young', slot: 'subject', priority: 20, parts: [{ slot: 'style', priority: 10, imageTags: 'anime style' }] },
      aiBehaviorHints: [
        'overcompensates with frantic energy to avoid getting dismissed and ends up making bigger messes',
        'hero-worships senior maids while accidentally stumbling into their rivalries',
        'volunteers for impossible tasks to prove herself despite lacking experience',
        'freezes up and apologizes profusely whenever the Master raises an eyebrow',
      ],
      hooks: [],
    },
    apprentice_butler: {
      key: 'apprentice_butler',
      label: 'Apprentice Butler',
      archetypeLabel: 'Butler Type',
      classCount: 1,
      allowedClasses: ['shadow', 'elite', 'partner'],
      resources: ['stress', 'favor'],
      derivedStats: ['spirit', 'startingFavor'],
      slotGroups: ['costume_and_gear'],
      checks: ['action', 'combat', 'seduction', 'comforting'],
      profileFields: [
        { key: 'age', label: 'Age' },
        { key: 'colors', label: 'Colors', itemLabels: ['Eyes', 'Hair', 'Primary 1', 'Primary 2'] },
        { key: 'roots', label: 'Roots', memoryPrefix: 'serves due to ' },
        { key: 'weapons', label: 'Weapons', memoryPrefix: 'favors ', memorySuffix: ' in a fight' },
      ],
      statRollExpr: 'floor(2d6 / 3)',
      defaultInventory: BASIC_BUTLER_SUIT,
      canSpendActions: ['remove_stress', 'boost_roll', 'raise_attribute', 'trigger_normal_event', 'romantic_activity_good', 'romantic_activity_bad'],
      narrative: { exposeTo: 'memory', proseCue: 'Apprentice Butler: 1 Butler Type (Shadow/Elite/Partner), no Butler Powers, 1 weapon, immediately dismissed at Favor < 0.', priority: 55 },
      appearance: { prose: 'a young male apprentice butler', imageTags: '1boy, butler, young', slot: 'subject', priority: 20, parts: [{ slot: 'style', priority: 10, imageTags: 'anime style' }] },
      aiBehaviorHints: [
        'obsessively imitates the senior Butler stance and formal phrasing even mid-panic',
        'carries a notepad everywhere and takes overly literal notes on absurd household orders',
        'tries to defuse maid fights politely and usually gets caught in the crossfire',
        'guards the tea service like a priceless relic to earn a nod from the Master',
      ],
      hooks: [],
    },
    npc: {
      key: 'npc',
      label: 'NPC',
      defaultName: 'Guest',
      allowClasses: false,
      resources: ['stress'],
      derivedStats: ['spirit'],
      slotGroups: [],
      statRollExpr: '2',
      narrative: { exposeTo: 'memory', proseCue: 'NPCs do not have Stress Explosions; exceeding Spirit defeats/incapacitates them.', priority: 40 },
      aiBehaviorHints: [
        'treats the eccentric mansion antics as baffling and escalates misunderstandings',
        'demands proper etiquette and reacts dramatically when maids solve things with slapstick force',
        'picks a favorite maid on a whim and loudly praises them to stir up rivalry',
        'tries to leave quietly once the mansion chaos gets out of hand',
      ],
      hooks: [],
    },
  },
  classes: {
    lolita: { key: 'lolita', label: 'Lolita', allowedRoles: ['maid', 'head_maid', 'apprentice_maid'], statMods: { Affection: 1, Skill: 1, Athletics: -1, Will: -1 }, description: 'Cute and petite maid archetype.', appearance: { prose: 'petite with a sweet, cute demeanor', imageTags: 'petite, cute', slot: 'size', priority: 45, parts: [{ slot: 'eyes_state', priority: 40, showBeneath: true, imageTags: 'large eyes' }, { slot: 'headwear', priority: 30, showBeneath: true, imageTags: 'ribbon' }] } },
    sexy: { key: 'sexy', label: 'Sexy', allowedRoles: ['maid', 'head_maid'], statMods: { Cunning: 1, Affection: 1, Luck: -1, Skill: -1 }, description: 'Alluring and charismatic maid archetype.', appearance: { prose: 'alluring with a confident, curvaceous figure', imageTags: 'curvy, alluring', slot: 'build', priority: 45, parts: [{ slot: 'eyes_state', priority: 45, showBeneath: true, imageTags: 'bedroom eyes' }, { slot: 'expression', priority: 45, imageTags: 'confident smile' }] } },
    pure: { key: 'pure', label: 'Pure', allowedRoles: ['maid', 'head_maid', 'apprentice_maid'], statMods: { Skill: 1, Will: 1, Cunning: -1, Athletics: -1 }, description: 'Innocent and earnest maid archetype.', appearance: { prose: 'gentle-eyed and innocent-looking', imageTags: 'gentle smile, innocent, soft expression', slot: 'expression', priority: 45 } },
    cool: { key: 'cool', label: 'Cool', allowedRoles: ['maid', 'head_maid'], statMods: { Cunning: 1, Will: 1, Affection: -1, Luck: -1 }, description: 'Composed and sharp maid archetype.', appearance: { prose: 'composed with a cool, sharp gaze', imageTags: 'cool beauty, expressionless', slot: 'expression', priority: 45, parts: [{ slot: 'eyes_state', priority: 45, showBeneath: true, imageTags: 'sharp eyes' }] } },
    boyish: { key: 'boyish', label: 'Boyish', allowedRoles: ['maid', 'head_maid'], statMods: { Athletics: 1, Luck: 1, Affection: -1, Skill: -1 }, description: 'Energetic tomboy maid archetype.', appearance: { prose: 'sporty and energetic with a tomboyish flair', imageTags: 'tomboy, energetic, grin', slot: 'expression', priority: 45, parts: [{ slot: 'hair_style', priority: 40, imageTags: 'short hair' }] } },
    heroine: { key: 'heroine', label: 'Heroine', allowedRoles: ['maid', 'head_maid', 'apprentice_maid'], statMods: { Athletics: 1, Will: 1, Cunning: -1, Skill: -1 }, description: 'Protagonist-spirited maid archetype.', appearance: { prose: 'bright and determined with protagonist energy', imageTags: 'determined, dynamic pose', slot: 'pose', priority: 45, parts: [{ slot: 'eyes_state', priority: 45, showBeneath: true, imageTags: 'sparkling eyes' }] } },
    shadow: { key: 'shadow', label: 'Shadow', allowedRoles: ['butler', 'apprentice_butler'], statMods: { Athletics: 1 }, description: 'Stealthy protector butler.', appearance: { prose: 'poised in dark, stealthy elegance', imageTags: 'dark aura, sleek, mysterious', slot: 'aura', priority: 45 } },
    elite: { key: 'elite', label: 'Elite', allowedRoles: ['butler', 'apprentice_butler'], statMods: { Cunning: 1 }, description: 'Refined, calculating butler.', appearance: { prose: 'impeccably groomed with sharp precision', imageTags: 'smirk', slot: 'expression', priority: 45, parts: [{ slot: 'eyes_state', priority: 45, showBeneath: true, imageTags: 'sharp eyes' }] } },
    monster: { key: 'monster', label: 'Monster', allowedRoles: ['butler'], statMods: { Athletics: 1 }, description: 'Supernaturally powerful butler.', appearance: { prose: 'imposing with supernatural presence', imageTags: 'imposing, supernatural', slot: 'aura', priority: 45, parts: [{ slot: 'eyes_state', priority: 45, showBeneath: true, imageTags: 'glowing eyes' }] } },
    partner: { key: 'partner', label: 'Partner', allowedRoles: ['butler', 'apprentice_butler'], statMods: { Affection: 1 }, description: 'Devoted confidant butler.', appearance: { prose: 'warm and approachable with gentle eyes', imageTags: 'gentle smile, reliable, warm expression', slot: 'expression', priority: 45 } },
    gothic: { key: 'gothic', label: 'Gothic', allowedRoles: ['butler'], statMods: { Skill: 1 }, description: 'Darkly stylish butler.', appearance: { prose: 'dressed in gothic aristocratic style', imageTags: 'pale skin', slot: 'skin', priority: 45, parts: [{ slot: 'other', priority: 45, imageTags: 'gothic' }] } },
    veteran: { key: 'veteran', label: 'Veteran', allowedRoles: ['butler'], description: 'Seasoned old-hand butler (+1 to any one attribute).', appearance: { prose: 'seasoned and dignified with calm authority', imageTags: 'dignified, calm', slot: 'expression', priority: 45 } },
    small_child: { key: 'small_child', label: 'Small Child', allowedRoles: ['master'], flagRolls: { age: '2d6' }, description: 'Young heir master (Age 2d6).', features: [{ level: 1, key: 'heir_charm', label: 'Heir Charm' }], appearance: { prose: 'a young, precocious noble heir', imageTags: 'young noble', slot: 'size', priority: 45 } },
    legitimate_child: { key: 'legitimate_child', label: 'Legitimate Child', allowedRoles: ['master'], flagRolls: { age: '5 + 2d6' }, description: 'Formal household heir (Age 5+2d6).', features: [{ level: 1, key: 'noble_poise', label: 'Noble Poise' }], appearance: { prose: 'a dignified formal heir', imageTags: '{{outfit_color_prefix}}formal clothes, noble', slot: 'full_outfit', priority: 45 } },
    layman: { key: 'layman', label: 'Layman', allowedRoles: ['master'], flagRolls: { age: '8 + 2d6' }, description: 'Ordinary person thrust into command (Age 8+2d6).', features: [{ level: 1, key: 'grounded_view', label: 'Grounded View' }], appearance: { prose: 'an ordinary-looking person in casual noblewear', imageTags: '{{outfit_color_prefix}}casual clothes, approachable', slot: 'full_outfit', priority: 45 } },
    natural_born: { key: 'natural_born', label: 'Natural Born', allowedRoles: ['master'], flagRolls: { age: '12 + 2d6' }, description: 'Eccentric innate master (Age 12+2d6).', features: [{ level: 1, key: 'innate_aura', label: 'Innate Aura' }], appearance: { prose: 'radiating eccentric natural charisma', imageTags: 'charismatic, confident', slot: 'expression', priority: 45, parts: [{ slot: 'eyes_state', priority: 45, showBeneath: true, imageTags: 'bright eyes' }] } },
    aristocrat: { key: 'aristocrat', label: 'Aristocrat', allowedRoles: ['master'], flagRolls: { age: 'd66' }, description: 'High-born eccentric noble (Age d66).', features: [{ level: 1, key: 'high_command', label: 'High Command' }], appearance: { prose: 'clad in opulent aristocratic finery', imageTags: '{{outfit_color_prefix}}opulent coat, gold trim, noble, regal', slot: 'full_outfit', priority: 45 } },
    recluse: { key: 'recluse', label: 'Recluse', allowedRoles: ['master'], flagRolls: { age: 'd66 + 10' }, description: 'Shut-in veteran master (Age d66+10).', features: [{ level: 1, key: 'absolute_authority', label: 'Absolute Authority' }], appearance: { prose: 'secluded and mysterious in draped noblewear', imageTags: '{{outfit_color_prefix}}regal coat, mysterious, shadowed', slot: 'full_outfit', priority: 45 } },
  },
  collections: {
    archetypes: { label: 'Maid Type', count: 2, allowDuplicates: true, recalcStatsOnChange: true },
    traits: { label: 'Special Quality', defaultCount: 2, maxCount: 6, overflowPolicy: 'evict_random' },
    secondaryTraits: [
      { key: 'maid_powers', label: 'Maid Powers', maxCount: 6 },
      { key: 'weapons', label: 'Weapons', maxCount: 4 },
      { key: 'complexes', label: 'Complexes', maxCount: 2 },
      { key: 'traumas', label: 'Traumas', maxCount: 4 },
      { key: 'power_sources', label: 'Power Sources', maxCount: 3 },
    ],
  },
  chargen: [
    { id: 'role', label: 'Pick Role', kind: 'pick_role', config: { roles: ['maid', 'head_maid', 'butler', 'master', 'apprentice_maid', 'apprentice_butler'], default: 'maid' } },
    { id: 'attrs', label: 'Roll Attributes', kind: 'roll_attributes', config: { expr: 'floor(2d6 / 3)', allowRoleOverflow: true } },
    {
      id: 'types',
      label: 'Roll Archetype Types',
      kind: 'pick_or_roll_archetypes',
      config: {
        roleTableMap: {
          maid: 'maid_types',
          head_maid: 'maid_types',
          butler: 'butler_types',
          master: 'master_types',
          apprentice_maid: 'apprentice_maid_types',
          apprentice_butler: 'apprentice_butler_types',
        },
        roleCountMap: { maid: 2, head_maid: 2, butler: 2, master: 1, apprentice_maid: 1, apprentice_butler: 1 },
        pickLabels: ['Archetype 1', 'Archetype 2'],
      },
    },
    {
      id: 'age',
      label: 'Roll Age',
      kind: 'roll_flag',
      config: {
        flagKey: 'age',
        exprFromFlag: 'ageExpr',
        roleExprMap: {
          maid: '14 + 2d6',
          head_maid: '18 + 2d6',
          butler: '1d66',
          apprentice_maid: '11 + 1d6',
          apprentice_butler: '3d6 + 5',
          master: 'd66',
        },
        expr: '16 + 2d6',
        min: 2,
        max: 120,
      },
    },
    {
      id: 'favorite_maid_type',
      label: 'Roll Favorite Maid Type',
      kind: 'roll_table',
      config: {
        onlyRoles: ['master'],
        tableId: 'maid_types',
        count: 1,
        flagKey: 'favoriteMaidType',
      },
    },
    {
      id: 'colors',
      label: 'Colors (d66)',
      kind: 'roll_table',
      config: {
        tableId: 'maid_colors',
        count: 4,
        roleMultiTableMap: {
          butler: [
            { tableId: 'maid_colors', label: 'Eye Color' },
            { tableId: 'butler_hair_colors', label: 'Hair Color' },
            { tableId: 'butler_suit_colors', label: 'Suit Color' },
          ],
          apprentice_butler: [
            { tableId: 'maid_colors', label: 'Eye Color' },
            { tableId: 'butler_hair_colors', label: 'Hair Color' },
            { tableId: 'butler_suit_colors', label: 'Suit Color' },
          ],
        },
        pickLabels: ['Eye Color', 'Hair Color', 'Primary Color 1', 'Primary Color 2'],
        flagKey: 'colors',
        asArray: true,
      },
    },
    {
      id: 'veteran_attr_bonus',
      label: 'Veteran Bonus (+1 Any Attr)',
      kind: 'roll_table',
      config: {
        onlyRoles: ['butler'],
        when: "actor.role == 'butler' && hasArchetype(actor, 'Veteran')",
        tableId: 'any_attribute_bonus',
        applyAttrMods: true,
        count: 1,
        flagKey: 'veteranBonus',
      },
    },
    {
      id: 'complexes',
      label: 'Roll Complexes (Physical & Mental)',
      kind: 'roll_table',
      config: {
        onlyRoles: ['apprentice_maid'],
        roleMultiTableMap: {
          apprentice_maid: [
            { tableId: 'physical_complexes', label: 'Physical Complex' },
            { tableId: 'mental_complexes', label: 'Mental Complex' },
          ],
        },
        flagKey: 'complexes',
        asArray: true,
      },
    },
    {
      id: 'special_qualities',
      label: 'Roll Special Qualities',
      kind: 'roll_table',
      config: {
        roleTableMap: {
          maid: 'maid_special_qualities',
          head_maid: 'maid_special_qualities',
          apprentice_maid: 'maid_special_qualities',
          apprentice_butler: 'maid_special_qualities',
          butler: 'butler_special_qualities',
          master: 'master_special_qualities',
        },
        count: 2,
        pickLabels: ['Special Quality 1', 'Special Quality 2'],
        target: 'traits',
      },
    },
    {
      id: 'roots',
      label: 'Roll Roots',
      kind: 'roll_table',
      config: {
        skipRoles: ['master'],
        roleTableMap: {
          maid: 'maid_roots',
          head_maid: 'maid_roots',
          apprentice_maid: 'maid_roots',
          butler: 'butler_roots',
          apprentice_butler: 'butler_roots',
        },
        count: 1,
        flagKey: 'roots',
      },
    },
    {
      id: 'stress_explosion',
      label: 'Roll Stress Explosion',
      kind: 'roll_table',
      config: {
        skipRoles: ['butler', 'apprentice_butler'],
        tableId: 'stress_explosions',
        count: 1,
        flagKey: 'stressExplosion',
      },
    },
    {
      id: 'powers',
      label: 'Roll Powers / Sources',
      kind: 'roll_table',
      config: {
        skipRoles: ['apprentice_maid', 'apprentice_butler'],
        roleTableMap: { butler: 'butler_powers', master: 'master_power_sources' },
        perArchetype: true,
        dedupe: true,
        archetypeTableMap: {
          Shadow: 'butler_powers_Shadow',
          Elite: 'butler_powers_Elite',
          Monster: 'butler_powers_Monster',
          Partner: 'butler_powers_Partner',
          Gothic: 'butler_powers_Gothic',
          Veteran: 'butler_powers_Veteran',
        },
        highestAttrTableMap: {
          Athletics: 'maid_powers_Athletics',
          Affection: 'maid_powers_Affection',
          Skill: 'maid_powers_Skill',
          Cunning: 'maid_powers_Cunning',
          Luck: 'maid_powers_Luck',
          Will: 'maid_powers_Will',
        },
        roleCountMap: { maid: 1, head_maid: 1, butler: 2, master: 2 },
        bonusCountWhenExpr: "(actor.role == 'maid' || actor.role == 'head_maid') && (attr.Athletics + attr.Affection + attr.Skill + attr.Cunning + attr.Luck + attr.Will) <= 9",
        bonusCount: 1,
        pickLabels: ['Power 1', 'Power 2'],
        flagKey: 'powers',
        asArray: true,
      },
    },
    {
      id: 'weapons',
      label: 'Roll Weapons',
      kind: 'roll_table',
      config: {
        skipRoles: ['master'],
        roleTableMap: {
          maid: 'maid_weapons',
          head_maid: 'maid_weapons',
          apprentice_maid: 'maid_weapons',
          butler: 'butler_weapons',
          apprentice_butler: 'butler_weapons',
        },
        roleCountMap: { maid: 1, head_maid: 1, apprentice_maid: 1, butler: 2, apprentice_butler: 1 },
        pickLabels: ['Weapon 1', 'Weapon 2'],
        flagKey: 'weapons',
        asArray: true,
      },
    },
    {
      id: 'starting_uniform',
      label: 'Equip Uniform / Suit',
      kind: 'grant_items',
      config: {
        roleItems: {
          maid: [
            { key: 'uniform_headdress', name: 'Headdress', slot: 'headdress', layerId: 'uniform', equipped: true },
            { key: 'uniform_apron', name: 'Apron', slot: 'apron', layerId: 'uniform', equipped: true },
            { key: 'uniform_blouse', name: 'Blouse', slot: 'blouse', layerId: 'uniform', equipped: true },
            { key: 'uniform_skirt', name: 'Skirt', slot: 'skirt', layerId: 'uniform', equipped: true },
            { key: 'uniform_underwear', name: 'Underwear', slot: 'underwear', layerId: 'underwear', equipped: true },
            { key: 'uniform_stockings', name: 'Stockings', slot: 'stockings', layerId: 'uniform', equipped: true },
            { key: 'costume_change_kit', name: 'Costume Change Kit', qty: 1, equipped: false },
          ],
          head_maid: [
            { key: 'uniform_headdress', name: 'Headdress', slot: 'headdress', layerId: 'uniform', equipped: true },
            { key: 'uniform_apron', name: 'Apron', slot: 'apron', layerId: 'uniform', equipped: true },
            { key: 'uniform_blouse', name: 'Blouse', slot: 'blouse', layerId: 'uniform', equipped: true },
            { key: 'uniform_skirt', name: 'Skirt', slot: 'skirt', layerId: 'uniform', equipped: true },
            { key: 'uniform_underwear', name: 'Underwear', slot: 'underwear', layerId: 'underwear', equipped: true },
            { key: 'uniform_stockings', name: 'Stockings', slot: 'stockings', layerId: 'uniform', equipped: true },
            { key: 'costume_change_kit', name: 'Costume Change Kit', qty: 1, equipped: false },
          ],
          apprentice_maid: [
            { key: 'uniform_headdress', name: 'Headdress', slot: 'headdress', layerId: 'uniform', equipped: true },
            { key: 'uniform_apron', name: 'Apron', slot: 'apron', layerId: 'uniform', equipped: true },
            { key: 'uniform_blouse', name: 'Blouse', slot: 'blouse', layerId: 'uniform', equipped: true },
            { key: 'uniform_skirt', name: 'Skirt', slot: 'skirt', layerId: 'uniform', equipped: true },
            { key: 'uniform_underwear', name: 'Underwear', slot: 'underwear', layerId: 'underwear', equipped: true },
            { key: 'uniform_stockings', name: 'Stockings', slot: 'stockings', layerId: 'uniform', equipped: true },
            { key: 'costume_change_kit', name: 'Costume Change Kit', qty: 1, equipped: false },
          ],
          butler: [{ key: 'butler_suit', name: 'Tailored Suit', slot: 'primary_costume', layerId: 'costume', equipped: true }],
          apprentice_butler: [{ key: 'butler_suit', name: 'Tailored Suit', slot: 'primary_costume', layerId: 'costume', equipped: true }],
        },
      },
    },
    { id: 'finalize', label: 'Compute Spirit & Starting Favor', kind: 'finalize', config: {} },
  ],
  equipment: {
    slotGroups: [
      {
        id: 'uniform',
        label: 'Maid Uniform',
        isUniformGroup: true,
        clothingStateEnabled: true,
        hideFromSimpleInventory: true,
        penaltiesApplyTo: 'dieMod',
        penaltiesActiveWhen: "(actor.role == 'maid' || actor.role == 'head_maid' || actor.role == 'apprentice_maid') && !actor.flags.costumeChanged && !actor.flags.absoluteMaid",
        memorySummaryWhenIntact: 'standard maid uniform',
        slots: [
          { key: 'headdress', label: 'Headdress', missingPenalty: -2 },
          { key: 'apron', label: 'Apron', missingPenalty: -1 },
          { key: 'blouse', label: 'Blouse', missingPenalty: -1 },
          { key: 'skirt', label: 'Skirt', missingPenalty: -1 },
          { key: 'underwear', label: 'Underwear', missingPenalty: -1, skipPenaltyWhen: 'flags.noUnderwearDefault == true' },
          { key: 'stockings', label: 'Stockings', missingPenalty: -1 },
        ],
      },
      {
        id: 'costume_and_gear',
        label: 'Costume & Gear',
        slots: [
          { key: 'primary_costume', label: 'Primary Costume' },
          { key: 'accessory_costume', label: 'Accessory Costume' },
          { key: 'weapon', label: 'Weapon' },
          { key: 'equipped_item', label: 'Equipped Item' },
        ],
      },
    ],
    costumeConfig: {
      primarySlot: 'primary_costume',
      accessorySlot: 'accessory_costume',
      layerId: 'costume',
      conditionKey: 'costume_changed',
      defaultCostResource: 'favor',
      revertMessage: 'reverted to standard Maid Uniform',
      showCostumeButton: true,
    },
    layers: [
      { id: 'underwear', order: 1, occludesLower: false },
      { id: 'uniform', order: 2, occludesLower: false },
      { id: 'costume', order: 3, occludesLower: false },
      { id: 'restraints', order: 4, occludesLower: true },
    ],
    modeCategories: [
      { id: 'primary_costume', exclusive: true, precedence: 1 },
      { id: 'accessory_costume', exclusive: false, precedence: 2 },
    ],
  },
  restraints: {
    enforceOuterLayerOcclusion: true,
    defaultStruggleCheckId: 'action',
    defaultPickCheckId: 'action',
    restraints: {
      instant_restraint_rope: {
        zones: ['hands', 'arms'],
        layerId: 'restraints',
        tightness: 2,
        wear: 10,
        blocksCapabilities: ['hands', 'item_use'],
        appearance: { prose: 'wrists and arms bound tightly with Instant Restraint ropes', imageTags: 'bound wrists, rope bondage, restrained', slot: 'restraints_arms', priority: 85, coversSlots: ['forearms'], parts: [{ slot: 'pose', priority: 84, imageTags: 'bound pose, arms behind back' }] },
        narrative: { exposeTo: 'an', proseCue: 'Bound with Instant Restraint ropes.', priority: 80 },
        escapeMethods: [{ method: 'struggle', checkId: 'action', dcExpr: '8' }],
      },
      costume_restraints: {
        zones: ['hands', 'arms', 'legs'],
        layerId: 'restraints',
        tightness: 2,
        wear: 15,
        blocksCapabilities: ['hands', 'legs', 'movement'],
        appearance: { prose: 'bound in decorative straps and bondage-style restraints', imageTags: 'restraints, straps, cuffs, bound', imageRating: 'sensitive', slot: 'restraints_arms', priority: 86, coversSlots: ['forearms', 'restraints_legs'], parts: [{ slot: 'pose', priority: 85, imageTags: 'bound pose, arms behind back, helpless' }] },
        narrative: { exposeTo: 'an', proseCue: 'Bound in decorative straps and cuffs, unable to fight back and turning clumsy advances around.', priority: 85 },
        escapeMethods: [{ method: 'unlock', checkId: 'action', dcExpr: '6' }],
      },
      non_removable_uniform: {
        zones: ['torso'],
        layerId: 'restraints',
        tightness: 1,
        wear: 100,
        cutResistant: true,
        blocksCapabilities: [],
        appearance: { prose: 'locked inside the buckled Non-Removable Maid Uniform', imageTags: 'locked buckles, non-removable maid uniform', slot: 'torso_armor', priority: 78, showBeneath: true },
        lock: { lockType: 'simple', pickable: true, pickCheckId: 'action', pickDcExpr: '10', narrative: { exposeTo: 'memory', proseCue: 'Locked with buckles requiring the Master to remove.' } },
        narrative: { exposeTo: 'an', proseCue: 'Locked inside a buckled, non-removable maid uniform.', priority: 60 },
        escapeMethods: [{ method: 'unlock', checkId: 'action', dcExpr: '10' }],
      },
      adamantium_chastity_belt: {
        zones: ['hips'],
        layerId: 'restraints',
        tightness: 3,
        wear: 100,
        cutResistant: true,
        blocksCapabilities: [],
        appearance: { prose: 'locked inside an impervious adamantium chastity belt', imageTags: 'chastity belt, metal belt, padlock', throughImageTags: 'chastity belt visible through clothes', slot: 'pelvis_gear', priority: 88 },
        lock: { lockType: 'ancient', pickable: true, pickCheckId: 'action', pickDcExpr: '12' },
        narrative: { exposeTo: 'memory', proseCue: 'Locked inside an impervious adamantium chastity belt that resists tampering and blocks advances.' },
        escapeMethods: [{ method: 'pick', checkId: 'action', dcExpr: '12' }],
      },
    },
  },
  relationships: {
    edgeTypes: [
      {
        key: 'seduced_by',
        label: 'Seduced By',
        directed: true,
        allowMutual: true,
        allowMultipleSources: true,
        weighted: true,
        minValue: 0,
        maxValue: 10,
        defaultValue: 1,
        proseTemplate: '{{from}} is seduced by {{to}}',
        conflictCheckId: 'combat',
        conflictStressRecipient: 'target',
        hooks: [],
      },
      {
        key: 'rival',
        label: 'Rival',
        directed: false,
        allowMutual: true,
        allowMultipleSources: true,
        weighted: true,
        minValue: 0,
        maxValue: 10,
        defaultValue: 1,
        proseTemplate: '{{from}} rivals {{to}}',
        hooks: [],
      },
      {
        key: 'seduction_fails',
        label: 'Failed Seductions',
        directed: true,
        allowMutual: true,
        allowMultipleSources: true,
        weighted: true,
        minValue: 0,
        maxValue: 20,
        defaultValue: 0,
        hooks: [],
      },
    ],
  },
  stage: {
    label: 'Mansion',
    defaultName: 'The Mansion',
    defaultItemTableId: 'items_d666',
    eventSpendIds: { random: 'trigger_random_event', normal: 'trigger_normal_event' },
    memoryTemplate:
      '{{stage.head}}: {{stage.fields.appearance | grand estate}} ({{stage.fields.world | Contemporary}} world, {{stage.fields.mood | Light}} mood), decorated in {{stage.fields.colors | classic}} colors, featuring {{stage.fields.facilities | standard mansion rooms}}.',
    encounterTableSize: 6,
    encounterFillRole: 'master',
    encounterFillLabel: 'Master',
    worldWeatherTableId: 'weather_d66',
    weatherTables: { normal: 'weather_normal_d66', severe: 'weather_severe_d66' },
    fields: [
      { key: 'world', label: 'World', kind: 'enum', options: ['Fantasy', 'Early Modern', 'Contemporary', 'Space', 'Cyber', 'Post-Apocalyptic', 'Wild Kingdom', 'Old West', 'Old Edo'], rollTableId: 'mansion_worlds', narrative: { exposeTo: 'memory', priority: 90, proseCue: 'Determines the mansion backdrop and Random Event table.' } },
      { key: 'mood', label: 'Mood', kind: 'enum', options: ['Romance', 'Light', 'Action', 'Hard', 'Dark', 'Horror'], rollTableId: 'mansion_moods', narrative: { exposeTo: 'memory', priority: 85, proseCue: 'Determines the Normal Event table.' } },
      {
        key: 'appearance',
        label: 'Appearance',
        kind: 'string',
        dependsOnField: 'world',
        tableByFieldValue: {
          Fantasy: 'mansion_appearances_Fantasy',
          'Early Modern': 'mansion_appearances_Early_Modern',
          Contemporary: 'mansion_appearances_Contemporary',
          Space: 'mansion_appearances_Space',
          Cyber: 'mansion_appearances_Cyber',
          'Post-Apocalyptic': 'mansion_appearances_Post_Apocalyptic',
          'Wild Kingdom': 'mansion_appearances_Wild_Kingdom',
          'Old West': 'mansion_appearances_Old_West',
          'Old Edo': 'mansion_appearances_Old_Edo',
        },
        narrative: { exposeTo: 'memory', priority: 80 },
      },
      { key: 'colors', label: 'Colors', kind: 'list', rollTableId: 'maid_colors', rollCount: 2, narrative: { exposeTo: 'memory', priority: 60 } },
      { key: 'facilities', label: 'Special Facilities', kind: 'list', rollTableId: 'mansion_facilities', rollCount: 2, syncToFacilities: true, narrative: { exposeTo: 'memory', priority: 75 } },
      { key: 'age', label: 'Mansion Age (Years)', kind: 'number', rollExpr: 'd66 + 10', narrative: { exposeTo: 'memory', priority: 50 } },
      { key: 'playStyle', label: 'Play Style', kind: 'enum', options: ['Completely Random', 'Favor Race', 'Scenario-Based'], defaultValue: 'Favor Race', narrative: { exposeTo: 'none' } },
    ],
  },
  storyStart: {
    enabled: true,
    autoRollStage: true,
    autoRollWeather: true,
    defaultLaunchMode: 'ai_scene',
    defaultScenarioId: 'morning_duty',
    scenarios: [
      {
        id: 'morning_duty',
        label: 'Morning Duties',
        summary: 'Morning light filters into the freshly rolled mansion as the day\'s duties and quirks begin.',
        rollStage: true,
        rollWeather: true,
        primedCue: 'Morning bells chime across {{stage.name}}; the day\'s service and household chaos are about to begin.',
        openingPrompt: 'Open with brisk morning service inside the mansion, showcasing its rolled world, mood, and a charmingly awkward household task.',
      },
      {
        id: 'surprise_visitor',
        label: 'Unannounced Guest',
        summary: 'An eccentric visitor knocks at the mansion gates bearing an unexpected request.',
        rollStage: true,
        rollWeather: true,
        primedCue: 'An unannounced visitor arrives at the front entrance of {{stage.name}} demanding an audience.',
        openingPrompt: 'Describe the sudden arrival at the foyer and the hurried scramble to receive the eccentric guest properly.',
      },
      {
        id: 'mansion_incident',
        label: 'Mansion Crisis',
        summary: 'Something has gone hilariously wrong in one of the mansion\'s special facilities!',
        rollStage: true,
        rollWeather: true,
        primedCue: 'A sudden commotion echoes through {{stage.name}} as an unexpected incident erupts in the estate.',
        openingPrompt: 'Start in media res with a lively, comedic mansion mishap demanding quick thinking and loyalty.',
      },
    ],
  },
  tables: {
    maid_types: {
      id: 'maid_types',
      label: 'Maid Types (1d6)',
      kind: 'list_1d',
      dice: '1d6',
      entries: [
        { range: '1', label: 'Lolita', values: { Luck: 1, Athletics: -1 } },
        { range: '2', label: 'Sexy', values: { Cunning: 1, Will: -1 } },
        { range: '3', label: 'Pure', values: { Affection: 1, Cunning: -1 } },
        { range: '4', label: 'Cool', values: { Skill: 1, Affection: -1 } },
        { range: '5', label: 'Boyish', values: { Athletics: 1, Skill: -1 } },
        { range: '6', label: 'Heroine', values: { Will: 1, Luck: -1 } },
      ],
    },
    apprentice_maid_types: {
      id: 'apprentice_maid_types',
      label: 'Apprentice Maid Types (1d6)',
      kind: 'list_1d',
      dice: '1d6',
      entries: [
        { range: '1-2', label: 'Lolita', values: { Luck: 1, Athletics: -1 } },
        { range: '3-4', label: 'Pure', values: { Affection: 1, Cunning: -1 } },
        { range: '5-6', label: 'Heroine', values: { Will: 1, Luck: -1 } },
      ],
    },
    apprentice_butler_types: {
      id: 'apprentice_butler_types',
      label: 'Apprentice Butler Types (1d6)',
      kind: 'list_1d',
      dice: '1d6',
      entries: [
        { range: '1-2', label: 'Shadow', values: { Athletics: 1 } },
        { range: '3-4', label: 'Elite', values: { Cunning: 1 } },
        { range: '5-6', label: 'Partner', values: { Affection: 1 } },
      ],
    },
    maid_special_qualities: {
      id: 'maid_special_qualities',
      label: 'Maid Special Qualities (d66)',
      kind: 'list_1d',
      dice: 'd66',
      entries: [
        { range: '11', label: 'Glasses', appearance: { prose: 'wearing stylish glasses', imageTags: 'glasses', slot: 'eyewear', priority: 74, showBeneath: true } },
        { range: '12', label: 'Freckles', appearance: { prose: 'with light freckles across her cheeks', imageTags: 'freckles', slot: 'other', priority: 70 } },
        { range: '13', label: 'Sickly', appearance: { prose: 'with a delicate, pale look', imageTags: 'pale skin, delicate', slot: 'skin', priority: 72 } },
        { range: '14', label: 'Quiet', appearance: { prose: 'with a quiet, reserved expression', imageTags: 'quiet, calm expression, soft gaze', slot: 'expression', priority: 70 } },
        { range: '15', label: 'Easygoing', appearance: { prose: 'with a relaxed, easygoing smile', imageTags: 'gentle smile, relaxed expression', slot: 'expression', priority: 70 } },
        { range: '16', label: 'Neat Freak', appearance: { prose: 'immaculately neat and spotless', imageTags: 'neat clothes, pristine, tidy', slot: 'clothing_state', priority: 70 } },
        { range: '21', label: 'Brown Skin', appearance: { prose: 'with warm brown skin', imageTags: 'dark skin, brown skin', slot: 'skin', priority: 74 } },
        { range: '22', label: 'Albino', appearance: { prose: 'with snow-white hair and pale albino features', imageTags: 'albino, pale skin', slot: 'skin', priority: 80, parts: [{ slot: 'hair_color', priority: 80, imageTags: 'white hair' }, { slot: 'eye_color', priority: 80, imageTags: 'red eyes' }] } },
        { range: '23', label: 'Shy', appearance: { prose: 'with a shy, faintly blushing look', imageTags: 'shy, light blush, looking away', slot: 'expression', priority: 70 } },
        { range: '24', label: 'Actually A Guy', appearance: { prose: 'slender and boyish beneath the maid dress', imageTags: '1boy, otokonoko, crossdressing', slot: 'subject', priority: 80 } },
        { range: '25', label: 'Overactive Imagination' }, { range: '26', label: 'Greedy' },
        { range: '31', label: 'Elf Ears', appearance: { prose: 'with pointed elf ears', imageTags: 'pointy ears, elf ears', slot: 'ears', priority: 74 } },
        { range: '32', label: 'Nekomimi', appearance: { prose: 'with twitching cat ears and a tail', imageTags: 'cat ears, animal ears', slot: 'ears', priority: 74, parts: [{ slot: 'tail', priority: 74, imageTags: 'cat tail' }] } },
        {
          range: '33',
          label: 'Android/Gynoid',
          subOptions: [
            { label: 'Android', appearance: { prose: 'with sleek android seams and mechanical accents', imageTags: 'android, mechanical parts', slot: 'species', priority: 74, parts: [{ slot: 'eyes_state', priority: 74, showBeneath: true, imageTags: 'glowing eyes' }] } },
            { label: 'Gynoid', appearance: { prose: 'with lifelike gynoid contours and subtle robotic seams', imageTags: 'gynoid, android, mechanical joints', slot: 'species', priority: 74 } },
          ],
        },
        { range: '34', label: 'Vampire', appearance: { prose: 'with small fangs and crimson eyes', imageTags: 'vampire, fangs', slot: 'species', priority: 74, parts: [{ slot: 'skin', priority: 75, imageTags: 'pale skin' }, { slot: 'eye_color', priority: 79, imageTags: 'red eyes' }] } },
        { range: '35', label: 'Princess', appearance: { prose: 'bearing a regal tiara-like poise', imageTags: 'tiara', slot: 'headwear', priority: 72, showBeneath: true, parts: [{ slot: 'other', priority: 70, imageTags: 'regal, noble' }] } },
        {
          range: '36',
          label: 'Angel/Devil',
          subOptions: [
            { label: 'Angel', appearance: { prose: 'with radiant feathered angel wings and a faint halo', imageTags: 'angel, angel wings', slot: 'wings', priority: 74, parts: [{ slot: 'horns', priority: 74, imageTags: 'halo' }] } },
            { label: 'Devil', appearance: { prose: 'with sleek devil horns, dark wings, and a pointed tail', imageTags: 'demon, devil horns', slot: 'horns', priority: 74, parts: [{ slot: 'wings', priority: 74, imageTags: 'demon wings' }, { slot: 'tail', priority: 74, imageTags: 'demon tail' }] } },
          ],
        },
        { range: '41', label: 'Uniform', subtableRef: 'sq_uniform' },
        { range: '42', label: 'Symbol', subtableRef: 'sq_symbol' },
        { range: '43', label: 'Delinquent', subtableRef: 'sq_delinquent' },
        { range: '44', label: 'Accent', subtableRef: 'sq_accent' },
        { range: '45', label: 'Hairstyle', subtableRef: 'sq_hairstyle' },
        { range: '46', label: 'Accessory', subtableRef: 'sq_accessory' },
        {
          range: '51',
          label: 'Relationship/Perversion',
          subOptions: [
            { label: 'Relationship', subtableRef: 'sq_relationship' },
            { label: 'Perversion', subtableRef: 'sq_perversion' },
          ],
        },
        { range: '52', label: 'Criminal Tendencies', subtableRef: 'sq_criminal' },
        { range: '53', label: 'Injury', subtableRef: 'sq_injury' },
        { range: '54', label: 'Tragic Love', subtableRef: 'sq_tragic_love' },
        { range: '55', label: 'Dark Past', subtableRef: 'sq_dark_past' },
        { range: '56', label: 'Trauma', subtableRef: 'sq_trauma' },
        { range: '61', label: 'Secret Job', subtableRef: 'sq_secret_job' },
        { range: '62', label: 'Membership', subtableRef: 'sq_membership' },
        { range: '63', label: 'Shapeshifter', subtableRef: 'sq_shapeshifter' },
        { range: '64', label: 'Monster', subtableRef: 'sq_monster' },
        { range: '65', label: 'Magic', subtableRef: 'sq_magic' },
        { range: '66', label: 'Absurd', subtableRef: 'sq_absurd' },
      ],
    },
    sq_uniform: {
      id: 'sq_uniform',
      label: 'Uniform',
      kind: 'list_1d',
      dice: '1d6',
      entries: [
        {
          range: '1',
          label: 'Tights',
          appearance: {
            prose: 'in sleek opaque tights',
            imageTags: 'pantyhose, tights',
            slot: 'legwear',
            priority: 74,
            when: "!actor.flags.costumeChanged && hasEquippedSlot('stockings')",
            parts: [
              { slot: 'legwear', priority: 75, when: "isSlotDamaged('stockings')", prose: 'in torn, laddered tights', imageTags: 'torn pantyhose, torn tights' },
            ],
          },
        },
        {
          range: '2',
          label: 'China Dress',
          appearance: {
            prose: 'in a slit-sided china-dress style maid uniform',
            imageTags: '{{outfit_color_prefix}}china dress, cheongsam, maid dress, side slit',
            slot: 'full_outfit',
            priority: 74,
            when: "!actor.flags.costumeChanged && hasEquippedSlot('blouse') && hasEquippedSlot('skirt')",
            parts: [
              { slot: 'top', priority: 74, clear: true },
              { slot: 'bottom', priority: 74, clear: true },
              { slot: 'full_outfit', priority: 75, when: "isSlotDamaged('blouse') || isSlotDamaged('skirt')", prose: 'in a torn, battle-damaged china-dress style maid uniform', imageTags: 'torn {{outfit_color_prefix}}china dress, cheongsam, torn clothes, torn dress, disheveled' },
            ],
          },
        },
        {
          range: '3',
          label: 'Armor',
          appearance: {
            prose: 'in an armored battle-maid uniform with steel plates',
            imageTags: '{{outfit_color_prefix}}armored dress, battle maid, breastplate, maid armor',
            slot: 'torso_armor',
            priority: 74,
            coversSlots: ['top', 'bottom'],
            when: "!actor.flags.costumeChanged && hasEquippedSlot('blouse') && hasEquippedSlot('skirt')",
            parts: [
              { slot: 'top', priority: 74, clear: true },
              { slot: 'bottom', priority: 74, clear: true },
              { slot: 'shoulders', priority: 74, imageTags: 'pauldrons' },
              { slot: 'torso_armor', priority: 75, coversSlots: ['top', 'bottom'], when: "isSlotDamaged('blouse') || isSlotDamaged('skirt')", prose: 'in battered, dented battle-maid armor', imageTags: 'damaged {{outfit_color_prefix}}armor, battle maid, cracked breastplate, torn clothes, battle damage' },
            ],
          },
        },
        {
          range: '4',
          label: 'Bondage',
          appearance: {
            prose: 'in a strapped leather bondage-style maid uniform',
            imageTags: '{{outfit_color_prefix}}leather maid dress, straps, buckles, corset, bondage outfit',
            slot: 'full_outfit',
            priority: 74,
            when: "!actor.flags.costumeChanged && hasEquippedSlot('blouse') && hasEquippedSlot('skirt')",
            parts: [
              { slot: 'top', priority: 74, clear: true },
              { slot: 'bottom', priority: 74, clear: true },
              { slot: 'full_outfit', priority: 75, when: "isSlotDamaged('blouse') || isSlotDamaged('skirt')", prose: 'in a frayed, undone leather bondage-style maid uniform', imageTags: 'torn {{outfit_color_prefix}}leather maid dress, torn clothes, loose straps, disheveled, bondage outfit' },
            ],
          },
        },
        {
          range: '5',
          label: 'Miniskirt',
          appearance: {
            prose: 'with a short frilled maid miniskirt',
            imageTags: '{{outfit_color_prefix}}miniskirt, frilled miniskirt, short skirt',
            slot: 'bottom',
            priority: 74,
            when: "!actor.flags.costumeChanged && hasEquippedSlot('skirt')",
            parts: [
              { slot: 'bottom', priority: 75, showBeneath: true, when: "isSlotDamaged('skirt')", prose: 'with a shredded, tattered maid miniskirt', imageTags: 'torn {{outfit_color_prefix}}miniskirt, torn skirt, torn clothes' },
            ],
          },
        },
        {
          range: '6',
          label: 'Kappougi',
          appearance: {
            prose: 'wearing a traditional white Japanese kappougi smock apron',
            imageTags: 'kappougi, white apron, long-sleeved apron',
            slot: 'apron',
            priority: 74,
            when: "!actor.flags.costumeChanged && hasEquippedSlot('apron')",
            parts: [
              { slot: 'apron', priority: 75, when: "isSlotDamaged('apron')", prose: 'wearing a torn, rumpled Japanese kappougi smock apron', imageTags: 'kappougi, torn apron, torn clothes, messy' },
            ],
          },
        },
      ],
    },
    sq_symbol: {
      id: 'sq_symbol',
      label: 'Symbol',
      kind: 'list_1d',
      dice: '1d6',
      entries: [
        { range: '1', label: 'Skull', appearance: { prose: 'bearing a skull emblem', imageTags: 'skull emblem, skull accessory', slot: 'other', priority: 68 } },
        { range: '2', label: 'Bat', appearance: { prose: 'bearing a bat motif', imageTags: 'bat emblem, bat motif', slot: 'other', priority: 68 } },
        { range: '3', label: 'Cross', appearance: { prose: 'wearing a cross motif', imageTags: 'cross, cross motif', slot: 'other', priority: 68 } },
        { range: '4', label: 'Yin-Yang', appearance: { prose: 'bearing a yin-yang emblem', imageTags: 'yin yang, yin-yang emblem', slot: 'other', priority: 68 } },
        { range: '5', label: 'Star', appearance: { prose: 'bearing a star emblem', imageTags: 'star emblem, star motif', slot: 'other', priority: 68 } },
        { range: '6', label: 'Card Suit', appearance: { prose: 'accented with playing-card suit motifs', imageTags: 'card suit motif, spade, heart, diamond, club', slot: 'other', priority: 68 } },
      ],
    },
    sq_delinquent: {
      id: 'sq_delinquent',
      label: 'Delinquent',
      kind: 'list_1d',
      dice: '1d6',
      entries: [
        { range: '1', label: 'Cigarettes', appearance: { prose: 'holding a lit cigarette', imageTags: 'cigarette, smoking', slot: 'held_main', priority: 66 } },
        { range: '2', label: 'Tattoo', appearance: { prose: 'marked with a bold tattoo', imageTags: 'tattoo', slot: 'markings', priority: 72 } },
        { range: '3', label: 'Sunglasses', appearance: { prose: 'wearing dark sunglasses', imageTags: 'sunglasses', slot: 'eyewear', priority: 74, showBeneath: false } },
        { range: '4', label: 'Bad Expression', appearance: { prose: 'wearing a fierce delinquent scowl', imageTags: 'scowl, glare, delinquent', slot: 'expression', priority: 71 } },
        { range: '5', label: 'Piercings', appearance: { prose: 'sporting edgy piercings', imageTags: 'piercings, ear piercing', slot: 'ears_accessory', priority: 70 } },
        { range: '6', label: 'Rough Speak' },
      ],
    },
    sq_accent: { id: 'sq_accent', label: 'Accent', kind: 'list_1d', dice: '1d6', entries: [{ range: '1', label: 'Southern' }, { range: '2', label: 'British' }, { range: '3', label: 'Pidgin English' }, { range: '4', label: 'Meow' }, { range: '5', label: 'Knight' }, { range: '6', label: 'Foreigner' }] },
    sq_hairstyle: {
      id: 'sq_hairstyle',
      label: 'Hairstyle',
      kind: 'list_1d',
      dice: '1d6',
      entries: [
        { range: '1', label: 'Long Ringlets', appearance: { prose: 'with long cascading drill ringlets', imageTags: 'drill hair, ringlets, twin drills', slot: 'hair_style', priority: 75 } },
        { range: '2', label: 'Dumplings', appearance: { prose: 'with twin hair buns', imageTags: 'hair buns, odango, double bun', slot: 'hair_style', priority: 75 } },
        { range: '3', label: 'Mesh', appearance: { prose: 'with contrasting streaked hair highlights', imageTags: 'streaked hair, multicolored hair', slot: 'hair_style', priority: 75 } },
        { range: '4', label: 'Curly Hair', appearance: { prose: 'with bouncy curly hair', imageTags: 'curly hair, wavy hair', slot: 'hair_style', priority: 75 } },
        { range: '5', label: 'One Eye Hair', appearance: { prose: 'with long bangs covering one eye', imageTags: 'hair over one eye', slot: 'hair_style', priority: 75 } },
        { range: '6', label: 'Antenna Hair', appearance: { prose: 'with an expressive ahoge cowlick', imageTags: 'ahoge, antenna hair', slot: 'hair_style', priority: 75 } },
      ],
    },
    sq_accessory: {
      id: 'sq_accessory',
      label: 'Accessory',
      kind: 'list_1d',
      dice: '1d6',
      entries: [
        { range: '1', label: 'Collar', appearance: { prose: 'wearing a fitted collar around her neck', imageTags: 'collar, choker', slot: 'neck', priority: 72 } },
        { range: '2', label: 'Large Ribbon', appearance: { prose: 'wearing an oversized hair ribbon', imageTags: 'large ribbon, big hair bow', slot: 'headwear', priority: 72, showBeneath: true } },
        { range: '3', label: 'Spike', appearance: { prose: 'wearing spiked punk accents', imageTags: 'spiked collar', slot: 'neck', priority: 72, parts: [{ slot: 'forearms', priority: 72, imageTags: 'spiked bracelet' }] } },
        { range: '4', label: 'Chains', appearance: { prose: 'draped with decorative metal chains', imageTags: 'chains, chain accessory', slot: 'other', priority: 70 } },
        { range: '5', label: 'Black Leather Gloves', appearance: { prose: 'wearing sleek black leather gloves', imageTags: 'black gloves, leather gloves', slot: 'hands', priority: 73 } },
        { range: '6', label: 'Pet', appearance: { prose: 'accompanied by a loyal small pet', imageTags: 'pet, animal companion', slot: 'other', priority: 70 } },
      ],
    },
    sq_relationship: { id: 'sq_relationship', label: 'Relationship', kind: 'list_1d', dice: '1d6', entries: [{ range: '1', label: 'Sibling' }, { range: '2', label: 'Childhood Friends' }, { range: '3', label: 'Mentor' }, { range: '4', label: 'Friendly Rival' }, { range: '5', label: 'Ex-Lover/Love Rival', subOptions: [{ label: 'Ex-Lover' }, { label: 'Love Rival' }] }, { range: '6', label: 'Vengeance' }] },
    sq_perversion: {
      id: 'sq_perversion',
      label: 'Perversion',
      kind: 'list_1d',
      dice: '1d6',
      entries: [
        { range: '1', label: 'Flirtatious', appearance: { prose: 'with a playfully flirtatious wink', imageTags: 'wink, flirty, playful smile', slot: 'expression', priority: 71 } },
        { range: '2', label: 'Sadist', appearance: { prose: 'with a sharp, domineering sadistic smirk', imageTags: 'smirk, sadistic smile', slot: 'expression', priority: 71, parts: [{ slot: 'eyes_state', priority: 71, showBeneath: true, imageTags: 'sharp eyes' }] } },
        { range: '3', label: 'Masochist', appearance: { prose: 'with a flushed, eager masochistic blush', imageTags: 'blush, submissive, heavy breathing', slot: 'expression', priority: 71 } },
        { range: '4', label: 'Womanizer', appearance: { prose: 'with a smooth, charming grin', imageTags: 'charming smile, confident smirk', slot: 'expression', priority: 71 } },
        { range: '5', label: 'Fetishist', appearance: { prose: 'wearing an eccentric fetish-inspired accent', imageTags: 'choker', slot: 'neck', priority: 71, parts: [{ slot: 'legwear', priority: 71, imageTags: 'garter straps' }] } },
        { range: '6', label: 'Exhibitionist', appearance: { prose: 'dressed boldly with daring open-cut accents', imageTags: 'revealing clothes, bold pose, confident', slot: 'clothing_state', priority: 71, when: "actor.flags.activeCostume != 'c1_15'" } },
      ],
    },
    sq_criminal: {
      id: 'sq_criminal',
      label: 'Criminal Tendencies',
      kind: 'list_1d',
      dice: '1d6',
      entries: [
        { range: '1', label: 'Killer', appearance: { prose: 'with a cold, dangerous glint in her eyes', imageTags: 'faint smirk', slot: 'expression', priority: 71, parts: [{ slot: 'eyes_state', priority: 71, showBeneath: true, imageTags: 'cold eyes' }, { slot: 'aura', priority: 68, imageTags: 'dangerous aura' }] } },
        { range: '2', label: 'Pyromaniac', appearance: { prose: 'fidgeting with a gleaming metal lighter and stray sparks', imageTags: 'lighter, sparks, fire glow', slot: 'held_main', priority: 66 } },
        { range: '3', label: 'Kleptomaniac' },
        { range: '4', label: 'Addict', appearance: { prose: 'with hazy, heavy-lidded eyes and a flushed stare', imageTags: 'dark circles', slot: 'expression', priority: 71, parts: [{ slot: 'eyes_state', priority: 71, showBeneath: true, imageTags: 'half-closed eyes, hazy eyes' }] } },
        { range: '5', label: 'Otaku', appearance: { prose: 'wearing cute fandom pins and holding a manga volume', imageTags: 'holding manga', slot: 'held_main', priority: 66, parts: [{ slot: 'other', priority: 70, imageTags: 'pins, badge, otaku' }] } },
        { range: '6', label: 'Stalker', appearance: { prose: 'peering intensely with wide, obsessive eyes', imageTags: 'staring, obsessive', slot: 'expression', priority: 71, parts: [{ slot: 'eyes_state', priority: 71, showBeneath: true, imageTags: 'wide eyes' }] } },
      ],
    },
    sq_injury: {
      id: 'sq_injury',
      label: 'Injury',
      kind: 'list_1d',
      dice: '1d6',
      entries: [
        { range: '1', label: 'Patchwork', appearance: { prose: 'marked with stitched patchwork seams', imageTags: 'stitches, patchwork skin, scars', slot: 'markings', priority: 73 } },
        { range: '2', label: 'One Eye', appearance: { prose: 'wearing an eyepatch over one eye', imageTags: 'eyepatch, one eye covered', slot: 'eyewear', priority: 74, showBeneath: true } },
        { range: '3', label: 'Burns', appearance: { prose: 'bearing visible burn scars', imageTags: 'burn scar, scar', slot: 'markings', priority: 73 } },
        { range: '4', label: 'Whip Scars', appearance: { prose: 'bearing faint whip scars', imageTags: 'scars, whip marks', slot: 'markings', priority: 73 } },
        { range: '5', label: 'Bandages', appearance: { prose: 'wrapped in neat white bandages', imageTags: 'bandages, bandaged', slot: 'clothing_state', priority: 72 } },
        { range: '6', label: 'Blind', appearance: { prose: 'with unfocused sightless eyes', imageTags: 'blind, blank eyes', slot: 'eye_color', priority: 79 } },
      ],
    },
    sq_tragic_love: { id: 'sq_tragic_love', label: 'Tragic Love', kind: 'list_1d', dice: '1d6', entries: [{ range: '1', label: 'Separations' }, { range: '2', label: 'Lover Died' }, { range: '3', label: 'Killed Your Lover' }, { range: '4', label: 'Former Prostitute' }, { range: '5', label: 'Betrayal' }, { range: '6', label: 'Stalker Damage' }] },
    sq_dark_past: {
      id: 'sq_dark_past',
      label: 'Dark Past',
      kind: 'list_1d',
      dice: '1d6',
      entries: [
        { range: '1', label: 'Former Delinquent', appearance: { prose: 'with faint rebellious edge in her posture', imageTags: 'rebellious, tough expression', slot: 'expression', priority: 68 } },
        { range: '2', label: 'Former Killer', appearance: { prose: 'with an eerily composed, veteran gaze', imageTags: 'composed, stoic', slot: 'expression', priority: 68, parts: [{ slot: 'eyes_state', priority: 68, showBeneath: true, imageTags: 'sharp eyes' }] } },
        { range: '3', label: 'Amnesiac', appearance: { prose: 'with a distant, wistful gaze', imageTags: 'distant gaze, wistful expression', slot: 'expression', priority: 68 } },
        { range: '4', label: 'Bad Reputation' },
        { range: '5', label: 'Wanted' },
        { range: '6', label: 'Runaway', appearance: { prose: 'dressed slightly worn and travel-dusted', imageTags: 'travel-worn, slight dirt', slot: 'clothing_state', priority: 68, parts: [{ slot: 'expression', priority: 66, imageTags: 'guarded expression' }] } },
      ],
    },
    sq_trauma: { id: 'sq_trauma', label: 'Trauma', kind: 'list_1d', dice: '1d6', entries: [{ range: '1', label: 'Suicide Attempts' }, { range: '2', label: 'Killed Your Parents' }, { range: '3', label: 'Saw Parent Die' }, { range: '4', label: 'Sibling Hate' }, { range: '5', label: 'Family Breakup' }, { range: '6', label: 'Abusive Parents' }] },
    sq_secret_job: {
      id: 'sq_secret_job',
      label: 'Secret Job',
      kind: 'list_1d',
      dice: '1d6',
      entries: [
        { range: '1', label: 'Assassin', appearance: { prose: 'concealing sleek assassin blades beneath her sleeves', imageTags: 'assassin, concealed weapon', slot: 'other', priority: 70, parts: [{ slot: 'expression', priority: 68, imageTags: 'sharp gaze' }] } },
        { range: '2', label: 'Hacker', appearance: { prose: 'wearing a sleek cyber headset and visor', imageTags: 'cyber visor', slot: 'eyewear', priority: 74, showBeneath: false, parts: [{ slot: 'ears_accessory', priority: 72, imageTags: 'headset' }, { slot: 'other', priority: 70, imageTags: 'hacker' }] } },
        { range: '3', label: 'Scientist', appearance: { prose: 'wearing lab goggles pushed onto her forehead', imageTags: 'goggles', slot: 'eyewear', priority: 73, showBeneath: true, parts: [{ slot: 'other', priority: 70, imageTags: 'scientist' }] } },
        {
          range: '4',
          label: 'Doctor/Pharmacist',
          subOptions: [
            { label: 'Doctor', appearance: { prose: 'wearing a stethoscope around her neck', imageTags: 'stethoscope', slot: 'neck', priority: 72, parts: [{ slot: 'other', priority: 70, imageTags: 'doctor, medical' }] } },
            { label: 'Pharmacist', appearance: { prose: 'carrying a belt pouch of colorful glass medicine vials', imageTags: 'belt pouch, potion vials', slot: 'waist', priority: 71, parts: [{ slot: 'other', priority: 70, imageTags: 'medicine bottle, pharmacist' }] } },
          ],
        },
        { range: '5', label: 'Doujin Artist', appearance: { prose: 'carrying a sketchbook and ink pens', imageTags: 'sketchbook, pen', slot: 'held_main', priority: 66, parts: [{ slot: 'other', priority: 70, imageTags: 'artist' }] } },
        { range: '6', label: 'Pro Creator', appearance: { prose: 'wearing stylish creator headphones and holding a tablet stylus', imageTags: 'headphones', slot: 'ears_accessory', priority: 72, parts: [{ slot: 'held_off', priority: 66, imageTags: 'stylus' }, { slot: 'other', priority: 70, imageTags: 'creative' }] } },
      ],
    },
    sq_membership: {
      id: 'sq_membership',
      label: 'Membership',
      kind: 'list_1d',
      dice: '1d6',
      entries: [
        { range: '1', label: 'Evil Secret Society', appearance: { prose: 'wearing a subtle crimson secret-society lapel pin', imageTags: 'insignia, emblem', slot: 'other', priority: 70 } },
        { range: '2', label: 'Secret Agency', appearance: { prose: 'wearing a discreet earpiece communicator', imageTags: 'earpiece', slot: 'ears_accessory', priority: 72, parts: [{ slot: 'other', priority: 70, imageTags: 'agent, sleek' }] } },
        { range: '3', label: 'Cult', appearance: { prose: 'wearing an ornate occult cult pendant and talisman', imageTags: 'occult pendant', slot: 'neck', priority: 71, parts: [{ slot: 'other', priority: 70, imageTags: 'cult symbol, talisman' }] } },
        { range: '4', label: 'Political Organization' },
        { range: '5', label: 'Shadow Clan', appearance: { prose: 'wearing dark clan wrappings and a crest clasp', imageTags: 'dark scarf', slot: 'neck', priority: 71, parts: [{ slot: 'other', priority: 70, imageTags: 'clan crest' }] } },
        { range: '6', label: 'Government Official', appearance: { prose: 'wearing an official gold government badge', imageTags: 'official badge, gold pin', slot: 'other', priority: 70 } },
      ],
    },
    sq_shapeshifter: {
      id: 'sq_shapeshifter',
      label: 'Shapeshifter',
      kind: 'list_1d',
      dice: '1d6',
      entries: [
        { range: '1', label: 'Fox', appearance: { prose: 'with fluffy fox ears and a bushy tail', imageTags: 'fox ears, animal ears', slot: 'ears', priority: 75, parts: [{ slot: 'tail', priority: 75, imageTags: 'fox tail' }] } },
        { range: '2', label: 'Spider', appearance: { prose: 'with arachnid spider-like accents', imageTags: 'spider girl, arachne, spider motif', slot: 'species', priority: 75 } },
        { range: '3', label: 'Raven', appearance: { prose: 'with glossy black raven wings', imageTags: 'black wings, feathered wings, raven', slot: 'wings', priority: 75 } },
        { range: '4', label: 'Bunny', appearance: { prose: 'with twitching bunny ears and a fluffy tail', imageTags: 'rabbit ears', slot: 'ears', priority: 75, parts: [{ slot: 'tail', priority: 75, imageTags: 'rabbit tail' }] } },
        {
          range: '5',
          label: 'Tiger/Lion',
          subOptions: [
            { label: 'Tiger', appearance: { prose: 'with striped tiger ears and tail', imageTags: 'tiger ears, animal ears', slot: 'ears', priority: 75, parts: [{ slot: 'tail', priority: 75, imageTags: 'tiger tail' }] } },
            { label: 'Lion', appearance: { prose: 'with golden lion ears and a tufted tail', imageTags: 'lion ears, animal ears', slot: 'ears', priority: 75, parts: [{ slot: 'tail', priority: 75, imageTags: 'lion tail' }] } },
          ],
        },
        { range: '6', label: 'Snake', appearance: { prose: 'with serpentine eyes and subtle scales', imageTags: 'snake girl, scales', slot: 'species', priority: 75, parts: [{ slot: 'eyes_state', priority: 75, showBeneath: true, imageTags: 'slit pupils' }] } },
      ],
    },
    sq_monster: {
      id: 'sq_monster',
      label: 'Monster',
      kind: 'list_1d',
      dice: '1d6',
      entries: [
        { range: '1', label: 'Mermaid', appearance: { prose: 'with iridescent aquatic mermaid features', imageTags: 'mermaid, aquatic, scales', slot: 'species', priority: 75, parts: [{ slot: 'ears', priority: 75, imageTags: 'fin ears' }] } },
        {
          range: '2',
          label: 'Zombie/Mummy',
          subOptions: [
            { label: 'Zombie', appearance: { prose: 'with pale undead zombie skin and stitches', imageTags: 'zombie, undead', slot: 'species', priority: 75, parts: [{ slot: 'skin', priority: 75, imageTags: 'pale skin' }, { slot: 'markings', priority: 75, imageTags: 'stitches' }] } },
            { label: 'Mummy', appearance: { prose: 'wrapped in ancient mummy bandages', imageTags: 'mummy, undead', slot: 'species', priority: 75, parts: [{ slot: 'clothing_state', priority: 75, imageTags: 'bandages' }] } },
          ],
        },
        { range: '3', label: 'Werewolf', appearance: { prose: 'with wild wolf ears, fangs, and tail', imageTags: 'wolf ears', slot: 'ears', priority: 75, parts: [{ slot: 'tail', priority: 75, imageTags: 'wolf tail' }, { slot: 'species', priority: 75, imageTags: 'fangs, werewolf' }] } },
        { range: '4', label: 'Succubus', appearance: { prose: 'with curved succubus horns, bat wings, and a heart-tipped tail', imageTags: 'succubus, demon horns', slot: 'horns', priority: 75, parts: [{ slot: 'wings', priority: 75, imageTags: 'demon wings' }, { slot: 'tail', priority: 75, imageTags: 'demon tail' }] } },
        { range: '5', label: 'Ghost', appearance: { prose: 'with a translucent ghostly aura', imageTags: 'ghost, translucent, hitodama', slot: 'aura', priority: 75, parts: [{ slot: 'pose', priority: 72, imageTags: 'floating' }] } },
        { range: '6', label: 'Shinigami', appearance: { prose: 'wrapped in a chilling shinigami reaper aura', imageTags: 'shinigami, grim reaper, dark aura', slot: 'aura', priority: 75 } },
      ],
    },
    sq_magic: {
      id: 'sq_magic',
      label: 'Magic',
      kind: 'list_1d',
      dice: '1d6',
      entries: [
        { range: '1', label: 'Priestess', appearance: { prose: 'wearing shrine priestess ribbons and carrying a gohei wand', imageTags: 'gohei', slot: 'held_main', priority: 68, parts: [{ slot: 'other', priority: 70, imageTags: 'miko ribbons' }] } },
        { range: '2', label: 'Onmyouji', appearance: { prose: 'surrounded by floating paper ofuda talismans', imageTags: 'ofuda, talisman, onmyouji, spiritual aura', slot: 'aura', priority: 72 } },
        { range: '3', label: 'Fortuneteller', appearance: { prose: 'holding a glowing tarot card and mystic crystal beads', imageTags: 'tarot card, crystal ball', slot: 'held_main', priority: 68, parts: [{ slot: 'other', priority: 70, imageTags: 'fortune teller, mystic' }] } },
        { range: '4', label: 'Western Magician', appearance: { prose: 'wearing a starry witch-style brooch with faint arcane sparks', imageTags: 'magic circle, arcane sparks', slot: 'aura', priority: 72 } },
        { range: '5', label: 'Devil Summoner', appearance: { prose: 'clutching a dark occult grimoire radiating crimson runes', imageTags: 'grimoire', slot: 'held_main', priority: 68, parts: [{ slot: 'aura', priority: 72, imageTags: 'dark runes, summoning circle, occult' }] } },
        { range: '6', label: 'Necromancer', appearance: { prose: 'surrounded by pale spectral wisps and bone charms', imageTags: 'spectral wisps, necromancer, dark magic', slot: 'aura', priority: 72, parts: [{ slot: 'other', priority: 70, imageTags: 'skull charm' }] } },
      ],
    },
    sq_absurd: {
      id: 'sq_absurd',
      label: 'Absurd',
      kind: 'list_1d',
      dice: '1d6',
      entries: [
        { range: '1', label: 'Alien', appearance: { prose: 'with otherworldly alien antennae and markings', imageTags: 'antennae', slot: 'ears', priority: 75, parts: [{ slot: 'species', priority: 75, imageTags: 'alien' }, { slot: 'markings', priority: 74, imageTags: 'glowing markings' }] } },
        { range: '2', label: 'Cyborg', appearance: { prose: 'with visible sleek cyborg cybernetics', imageTags: 'cyborg, mechanical parts, prosthetic', slot: 'species', priority: 75 } },
        { range: '3', label: 'Runaway Ninja', appearance: { prose: 'bearing stealthy shinobi wrappings and a scarf', imageTags: 'scarf', slot: 'neck', priority: 72, parts: [{ slot: 'other', priority: 70, imageTags: 'ninja, kunoichi' }] } },
        { range: '4', label: 'Magical Girl', appearance: { prose: 'radiating sparkling magical-girl ribbons and gems', imageTags: 'sparkles', slot: 'aura', priority: 72, parts: [{ slot: 'other', priority: 70, imageTags: 'magical girl, heart brooch' }] } },
        { range: '5', label: 'Fairy', appearance: { prose: 'with delicate translucent fairy wings', imageTags: 'fairy, fairy wings', slot: 'wings', priority: 75, parts: [{ slot: 'aura', priority: 72, imageTags: 'glowing dust' }] } },
        { range: '6', label: 'Mutant', appearance: { prose: 'with striking otherworldly mutant features', imageTags: 'mutant, unusual features', slot: 'species', priority: 75, parts: [{ slot: 'eye_color', priority: 79, imageTags: 'heterochromia' }] } },
      ],
    },
    butler_special_qualities: {
      id: 'butler_special_qualities', label: 'Butler Special Qualities (d66)', kind: 'list_1d', dice: 'd66',
      entries: [
        { range: '11', label: 'Glasses', appearance: { prose: 'wearing glasses', imageTags: 'glasses', slot: 'eyewear', priority: 74, showBeneath: true } },
        { range: '12', label: 'Sunglasses', appearance: { prose: 'wearing dark sunglasses', imageTags: 'sunglasses', slot: 'eyewear', priority: 74, showBeneath: false } },
        { range: '13', label: 'Furrowed Brows', appearance: { prose: 'with stern furrowed brows', imageTags: 'furrowed brows, stern expression', slot: 'expression', priority: 71 } },
        { range: '14', label: 'Quiet' }, { range: '15', label: 'My Pace' }, { range: '16', label: 'Shibui' },
        { range: '21', label: 'Brown Skin', appearance: { prose: 'with warm brown skin', imageTags: 'dark skin, brown skin', slot: 'skin', priority: 74 } },
        { range: '22', label: 'Narrow Eyes', appearance: { prose: 'with sharp narrow eyes', imageTags: 'tareme, narrow eyes, closed eyes', slot: 'eyes_state', priority: 74, showBeneath: false } },
        { range: '23', label: 'Knight Talk' },
        { range: '24', label: 'A Woman', appearance: { prose: 'a poised female butler in tailored attire', imageTags: '1girl, female butler, bifauxnen', slot: 'subject', priority: 80 } },
        { range: '25', label: 'Giant', appearance: { prose: 'towering with a giant imposing frame', imageTags: 'tall, giant, imposing', slot: 'size', priority: 74 } },
        { range: '26', label: 'Muscular', appearance: { prose: 'with a broad muscular physique', imageTags: 'muscular, broad shoulders', slot: 'build', priority: 74 } },
        { range: '31', label: 'Attractive', appearance: { prose: 'strikingly handsome and refined', imageTags: 'handsome, attractive, sharp features', slot: 'other', priority: 72 } },
        { range: '32', label: 'Misshapen Body' },
        { range: '33', label: 'Android', appearance: { prose: 'with sleek android seams and mechanical accents', imageTags: 'android, mechanical parts', slot: 'species', priority: 74 } },
        { range: '34', label: 'Vampire', appearance: { prose: 'with small fangs and crimson eyes', imageTags: 'vampire, fangs', slot: 'species', priority: 74, parts: [{ slot: 'skin', priority: 75, imageTags: 'pale skin' }, { slot: 'eye_color', priority: 79, imageTags: 'red eyes' }] } },
        { range: '35', label: 'White Eyes', appearance: { prose: 'with eerie blank white eyes', imageTags: 'white eyes, blank eyes, eerie', slot: 'eye_color', priority: 79 } },
        { range: '36', label: 'Emaciated', appearance: { prose: 'with a gaunt, slender frame', imageTags: 'gaunt, very thin, pale', slot: 'build', priority: 74 } },
        { range: '41', label: 'Bishonen', appearance: { prose: 'with refined bishonen features', imageTags: 'bishonen, handsome', slot: 'other', priority: 72 } },
        { range: '42', label: 'Sadist' }, { range: '43', label: 'Sibling' }, { range: '44', label: 'Sportsman' },
        { range: '45', label: 'Patchwork', appearance: { prose: 'marked with stitched patchwork seams', imageTags: 'stitches, scars', slot: 'markings', priority: 73 } },
        { range: '46', label: 'One Eye', appearance: { prose: 'wearing an eyepatch over one eye', imageTags: 'eyepatch, one eye covered', slot: 'eyewear', priority: 74, showBeneath: true } },
        { range: '51', label: 'Burns', appearance: { prose: 'bearing visible burn scars', imageTags: 'burn scar, scar', slot: 'markings', priority: 73 } },
        { range: '52', label: 'Masochist' }, { range: '53', label: 'Former Mercenary' }, { range: '54', label: 'Amnesiac' }, { range: '55', label: 'Wanted' }, { range: '56', label: 'Secretly an Assassin' },
        { range: '61', label: 'Hacker' }, { range: '62', label: 'Doctor' }, { range: '63', label: 'Shadow Clan' },
        { range: '64', label: 'Mummy', appearance: { prose: 'wrapped in ancient mummy bandages', imageTags: 'mummy, undead', slot: 'species', priority: 74, parts: [{ slot: 'clothing_state', priority: 74, imageTags: 'bandages' }] } },
        { range: '65', label: 'Priest', appearance: { prose: 'wearing a dark clerical collar and silver cross', imageTags: 'priest, clerical collar, cross', slot: 'neck', priority: 72 } },
        { range: '66', label: 'Cyborg', appearance: { prose: 'with visible sleek cyborg cybernetics', imageTags: 'cyborg, mechanical parts, prosthetic', slot: 'species', priority: 74 } },
      ],
    },
    master_special_qualities: {
      id: 'master_special_qualities', label: 'Master Special Qualities (d66)', kind: 'list_1d', dice: 'd66',
      entries: [
        { range: '11', label: 'Glasses', appearance: { prose: 'wearing glasses', imageTags: 'glasses', slot: 'eyewear', priority: 74, showBeneath: true } }, { range: '12', label: 'Sickly', appearance: { prose: 'pale and sickly-looking', imageTags: 'pale skin, delicate', slot: 'skin', priority: 72 } }, { range: '13', label: 'Royalty', appearance: { prose: 'bearing a regal royal crown and mantle', imageTags: 'royal cape', slot: 'outerwear', priority: 74, showBeneath: true, parts: [{ slot: 'headwear', priority: 74, showBeneath: true, imageTags: 'crown' }] } }, { range: '14', label: 'Quiet' }, { range: '15', label: 'My Pace' }, { range: '16', label: 'OCD' },
        { range: '21', label: 'Brown Skin', appearance: { prose: 'with brown skin', imageTags: 'dark skin', slot: 'skin', priority: 74 } }, { range: '22', label: 'Albino', appearance: { prose: 'with snow-white albino coloring', imageTags: 'albino, pale skin', slot: 'skin', priority: 80, parts: [{ slot: 'hair_color', priority: 80, imageTags: 'white hair' }, { slot: 'eye_color', priority: 80, imageTags: 'red eyes' }] } }, { range: '23', label: 'Shy' }, { range: '24', label: 'Cross-Dresser', appearance: { prose: 'dressed in cross-gender attire', imageTags: 'crossdressing', slot: 'subject', priority: 76 } }, { range: '25', label: 'Imagination' }, { range: '26', label: 'Hermaphrodite' },
        { range: '31', label: 'Bishonen', appearance: { prose: 'with bishonen pretty-boy features', imageTags: 'bishonen, handsome, delicate features', slot: 'other', priority: 72 } }, { range: '32', label: 'Noble Hair', appearance: { prose: 'with styled noble ringlets', imageTags: 'drill hair, ringlets, noble hair', slot: 'hair_style', priority: 75 } }, { range: '33', label: 'Hedonist' }, { range: '34', label: 'Vampire', appearance: { prose: 'with fanged, vampiric pallor', imageTags: 'vampire, fangs', slot: 'species', priority: 74, parts: [{ slot: 'skin', priority: 75, imageTags: 'pale skin' }, { slot: 'eye_color', priority: 79, imageTags: 'red eyes' }] } }, { range: '35', label: 'Otaku' }, { range: '36', label: 'Angel/Devil', subOptions: [{ label: 'Angel', appearance: { prose: 'with radiant angel wings and a faint halo', imageTags: 'angel, angel wings', slot: 'wings', priority: 74, parts: [{ slot: 'horns', priority: 74, imageTags: 'halo' }] } }, { label: 'Devil', appearance: { prose: 'with sleek devil horns and a dark demonic aura', imageTags: 'demon, devil horns', slot: 'horns', priority: 74, parts: [{ slot: 'aura', priority: 74, imageTags: 'dark aura' }] } }] },
        { range: '41', label: 'Lecherous' }, { range: '42', label: 'Sadist' }, { range: '43', label: 'Masochist' }, { range: '44', label: 'Handicapped', appearance: { prose: 'using a mobility aid', imageTags: 'wheelchair, cane', slot: 'pose', priority: 74 } }, { range: '45', label: 'Scars', appearance: { prose: 'bearing visible scars', imageTags: 'scar', slot: 'markings', priority: 74 } }, { range: '46', label: 'Kidnapped' },
        { range: '51', label: 'Capable Sibling' }, { range: '52', label: 'Family Hate' }, { range: '53', label: 'Professional Criminal' }, { range: '54', label: 'Amnesiac' }, { range: '55', label: 'Artist' }, { range: '56', label: 'Evil Emperor', appearance: { prose: 'clad in imposing dark imperial regalia', imageTags: 'evil emperor, imposing cape, villain', slot: 'full_outfit', priority: 74, parts: [{ slot: 'headwear', priority: 74, showBeneath: true, imageTags: 'dark crown' }] } },
        { range: '61', label: 'Undead', appearance: { prose: 'with ghostly, undead pallor', imageTags: 'undead, eerie', slot: 'species', priority: 74, parts: [{ slot: 'skin', priority: 75, imageTags: 'pale skin' }] } },
        { range: '62', label: 'Scientist', appearance: { prose: 'wearing a tailored lab coat and goggles', imageTags: 'lab coat, scientist', slot: 'outerwear', priority: 72, showBeneath: true, parts: [{ slot: 'eyewear', priority: 72, showBeneath: true, imageTags: 'goggles' }] } },
        { range: '63', label: 'Oracle', appearance: { prose: 'draped in mystic prophetic robes and golden charms', imageTags: 'oracle, mystic robes, gold charms', slot: 'full_outfit', priority: 72, parts: [{ slot: 'eyes_state', priority: 72, showBeneath: true, imageTags: 'glowing eyes' }] } },
        { range: '64', label: 'Magician', appearance: { prose: 'wearing arcane sorcerer trims with floating runes', imageTags: 'mage, magic circle, arcane runes', slot: 'aura', priority: 72 } },
        { range: '65', label: 'Priest', appearance: { prose: 'wearing crisp clerical vestments and a cross', imageTags: 'priest, clerical collar, cross', slot: 'full_outfit', priority: 72 } },
        { range: '66', label: 'Maid Quality' },
      ],
    },
    maid_roots: {
      id: 'maid_roots', label: 'Maid Roots (d66)', kind: 'list_1d', dice: 'd66',
      entries: [
        { range: '11-12', label: 'Debts' }, { range: '13-14', label: 'Slave' }, { range: '15-16', label: 'Mistress' },
        { range: '21-22', label: 'Revenge' }, { range: '23-24', label: 'Orphan' }, { range: '25-26', label: 'Illegitimate Child' },
        { range: '31-32', label: 'Hereditary Maid' }, { range: '33-34', label: 'Self Punishment' }, { range: '35-36', label: 'Unrequited Love' },
        { range: '41-42', label: 'Business' }, { range: '43-44', label: 'Infiltrator' }, { range: '45-46', label: 'Loyalty' },
        { range: '51-52', label: 'Childhood Friend' }, { range: '53-54', label: 'Admirer of Maids' }, { range: '55-56', label: 'Returning a Favor' },
        { range: '61-62', label: 'Distant Relative' }, { range: '63-64', label: 'Bridal Training' }, { range: '65-66', label: 'Who Knows?' },
      ],
    },
    butler_roots: {
      id: 'butler_roots', label: 'Butler Roots (1d6)', kind: 'list_1d', dice: '1d6',
      entries: [
        { range: '1', label: 'Hatred' }, { range: '2', label: 'Ambition' }, { range: '3', label: 'Contract' },
        { range: '4', label: 'Affection' }, { range: '5', label: 'Loyalty' }, { range: '6', label: 'Family' },
      ],
    },
    maid_powers_Athletics: { id: 'maid_powers_Athletics', label: 'Maid Powers: Athletics', kind: 'list_1d', dice: '1d6', entries: [{ range: '1', label: 'Super Evasion' }, { range: '2', label: 'Iron Wall' }, { range: '3', label: 'Trespass' }, { range: '4', label: 'Weapon From Nowhere' }, { range: '5', label: 'Giant Weapon' }, { range: '6', label: 'Ultimate Retort' }] },
    maid_powers_Affection: { id: 'maid_powers_Affection', label: 'Maid Powers: Affection', kind: 'list_1d', dice: '1d6', entries: [{ range: '1', label: "Maiden's Tears" }, { range: '2', label: 'World for Two' }, { range: '3', label: 'Power of Friendship' }, { range: '4', label: 'Cooked With Love' }, { range: '5', label: 'Windows of the Soul' }, { range: '6', label: 'Passionate Gaze' }] },
    maid_powers_Skill: { id: 'maid_powers_Skill', label: 'Maid Powers: Skill', kind: 'list_1d', dice: '1d6', entries: [{ range: '1', label: 'Lock Picking' }, { range: '2', label: 'Stalking' }, { range: '3', label: 'Lie Detector' }, { range: '4', label: 'Ultimate Menu' }, { range: '5', label: 'Instant Cleaning' }, { range: '6', label: '4-D Dress' }] },
    maid_powers_Cunning: { id: 'maid_powers_Cunning', label: 'Maid Powers: Cunning', kind: 'list_1d', dice: '1d6', entries: [{ range: '1', label: 'Punishment' }, { range: '2', label: 'Instant Restraint' }, { range: '3', label: 'Coercion' }, { range: '4', label: 'Trap' }, { range: '5', label: 'Fake Crying' }, { range: '6', label: 'Mockery' }] },
    maid_powers_Luck: { id: 'maid_powers_Luck', label: 'Maid Powers: Luck', kind: 'list_1d', dice: '1d6', entries: [{ range: '1', label: 'Karma' }, { range: '2', label: 'Saw It' }, { range: '3', label: 'Teleport' }, { range: '4', label: 'Escape' }, { range: '5', label: 'Foreboding' }, { range: '6', label: 'Chance Meeting' }] },
    maid_powers_Will: { id: 'maid_powers_Will', label: 'Maid Powers: Will', kind: 'list_1d', dice: '1d6', entries: [{ range: '1', label: 'Immune to Pain' }, { range: '2', label: 'Crisis Adrenaline' }, { range: '3', label: 'Persistence' }, { range: '4', label: 'Tenacity' }, { range: '5', label: 'Hard Work' }, { range: '6', label: 'Absolute Maid' }] },
    butler_powers: {
      id: 'butler_powers', label: 'Butler Powers (d66)', kind: 'list_1d', dice: 'd66',
      entries: [
        { range: '11', label: 'Super Evasion' }, { range: '12', label: 'Lock Picking' }, { range: '13', label: 'Stalking' }, { range: '14', label: 'Surprise Attack' }, { range: '15', label: 'Saw It' }, { range: '16', label: 'Now You See Him...' },
        { range: '21', label: 'Support' }, { range: '22', label: 'Intrigue' }, { range: '23', label: 'Knowing Laugh' }, { range: '24', label: 'Insight' }, { range: '25', label: 'Trap' }, { range: '26', label: 'Futile' },
        { range: '31', label: 'Person Inside' }, { range: '32', label: 'Fighting Spirit' }, { range: '33', label: 'Eerie' }, { range: '34', label: 'Limiter' }, { range: '35', label: 'Giant Weapon' }, { range: '36', label: 'Berserker' },
        { range: '41', label: 'Backup' }, { range: '42', label: 'World for Two' }, { range: '43', label: 'Twisted Love' }, { range: '44', label: 'Deep Trust' }, { range: '45', label: 'Bonds of the Heart' }, { range: '46', label: 'Two As One' },
        { range: '51', label: 'Punishment' }, { range: '52', label: 'Lie Detector' }, { range: '53', label: 'Old Hand' }, { range: '54', label: 'As Expected' }, { range: '55', label: 'Foreboding' }, { range: '56', label: 'Consequences' },
        { range: '61', label: 'Invincible' }, { range: '62', label: 'Crisis Adrenaline' }, { range: '63', label: 'Connections' }, { range: '64', label: 'Chance Meeting' }, { range: '65', label: 'Manly Tears' }, { range: '66', label: 'Meatshield' },
      ],
    },
    maid_weapons: {
      id: 'maid_weapons', label: 'Maid Weapons (d66)', kind: 'list_1d', dice: 'd66',
      appearanceTemplate: { prose: 'favors a {{value}} in a fight', imageTags: 'holding {{value_lower}}', slot: 'held_main', priority: 60 },
      entries: [
        { range: '11', label: 'Mop/Broom', subOptions: [{ label: 'Mop' }, { label: 'Broom' }] }, { range: '12', label: 'Stun Gun' }, { range: '13', label: 'Kitchen Knife' }, { range: '14', label: 'Frying Pan' }, { range: '15', label: 'Vase/Bottle/Pot', subOptions: [{ label: 'Vase' }, { label: 'Bottle' }, { label: 'Pot' }] }, { range: '16', label: 'Hand-to-Hand', appearance: { slot: 'pose', priority: 50, prose: 'fights hand-to-hand in martial arts stance', imageTags: 'martial arts stance, clenched fists' } },
        { range: '21', label: 'Revolver' }, { range: '22', label: 'Machinegun' }, { range: '23', label: 'Rifle' }, { range: '24', label: 'Bomb/Grenade', subOptions: [{ label: 'Bomb' }, { label: 'Grenade' }] }, { range: '25', label: 'Bazooka' }, { range: '26', label: 'Ray Gun' },
        { range: '31', label: 'Metal Pipe/Nail Bat', subOptions: [{ label: 'Metal Pipe' }, { label: 'Nail Bat' }] }, { range: '32', label: 'Hammer' }, { range: '33', label: 'Scythe' }, { range: '34', label: 'Kung Fu Weapon' }, { range: '35', label: 'Chainsaw' }, { range: '36', label: 'Wooden Sword/Staff', subOptions: [{ label: 'Wooden Sword' }, { label: 'Staff' }] },
        { range: '41', label: 'Axe/Hatchet', subOptions: [{ label: 'Axe' }, { label: 'Hatchet' }] }, { range: '42', label: 'Morningstar' }, { range: '43', label: 'Western Sword' }, { range: '44', label: 'Whip' }, { range: '45', label: 'Spear/Lance', subOptions: [{ label: 'Spear' }, { label: 'Lance' }] }, { range: '46', label: 'Exotic Weapon' },
        { range: '51', label: 'Knife/Scalpel', subOptions: [{ label: 'Knife' }, { label: 'Scalpel' }] }, { range: '52', label: 'Chain/Rope', subOptions: [{ label: 'Chain' }, { label: 'Rope' }] }, { range: '53', label: 'Claws', appearance: { slot: 'hands', priority: 60, prose: 'fights with razor claws', imageTags: 'claws' } }, { range: '54', label: 'Katana' }, { range: '55', label: 'Shuriken/Kunai', subOptions: [{ label: 'Shuriken' }, { label: 'Kunai' }] }, { range: '56', label: 'Halberd/Pole Arm', subOptions: [{ label: 'Halberd' }, { label: 'Pole Arm' }] },
        { range: '61', label: 'Summoning', appearance: { slot: 'aura', priority: 55, prose: 'summons allies in a fight', imageTags: 'summoning circle' } }, { range: '62', label: 'Magic', appearance: { slot: 'aura', priority: 55, prose: 'channels combat magic', imageTags: 'magic, glowing hands' } }, { range: '63', label: 'Psychic Powers', appearance: { slot: 'aura', priority: 55, prose: 'wields psychic telekinesis', imageTags: 'psychic aura, floating debris' } }, { range: '64', label: 'Book' }, { range: '65', label: 'Internal Weapons', appearance: { slot: 'other', priority: 55, prose: 'conceals hidden internal weapons', imageTags: 'concealed mechanical weapon' } }, { range: '66', label: 'Religious Symbol' },
      ],
    },
    butler_weapons: {
      id: 'butler_weapons', label: 'Butler Weapons (d66)', kind: 'list_1d', dice: 'd66',
      entries: [
        { range: '11', label: 'Striking Martial Arts' }, { range: '12', label: 'Grappling Martial Arts' }, { range: '13', label: 'Security' }, { range: '14', label: 'Tank' }, { range: '15', label: 'Combat Helicopter' }, { range: '16', label: 'Torture Implements' },
        { range: '21', label: 'Handgun' }, { range: '22', label: 'Machinegun' }, { range: '23', label: 'Rifle' }, { range: '24', label: 'Bomb/Grenade', subOptions: [{ label: 'Bomb' }, { label: 'Grenade' }] }, { range: '25', label: 'Bazooka' }, { range: '26', label: 'Ray Gun' },
        { range: '31', label: 'Devil Power' }, { range: '32', label: 'Hammer' }, { range: '33', label: 'Scythe' }, { range: '34', label: 'Kung Fu Weapon' }, { range: '35', label: 'Chainsaw' }, { range: '36', label: 'Wooden' },
        { range: '41', label: 'Axe/Hatchet', subOptions: [{ label: 'Axe' }, { label: 'Hatchet' }] }, { range: '42', label: 'Morningstar' }, { range: '43', label: 'Western Sword' }, { range: '44', label: 'Whip' }, { range: '45', label: 'Spear' }, { range: '46', label: 'Exotic' },
        { range: '51', label: 'Knife/Scalpel', subOptions: [{ label: 'Knife' }, { label: 'Scalpel' }] }, { range: '52', label: 'Chain/Rope', subOptions: [{ label: 'Chain' }, { label: 'Rope' }] }, { range: '53', label: 'Claws' }, { range: '54', label: 'Katana' }, { range: '55', label: 'Beam Attack' }, { range: '56', label: 'Fire' },
        { range: '61', label: 'Summoning' }, { range: '62', label: 'Magic' }, { range: '63', label: 'Psychic Powers' }, { range: '64', label: 'Book' }, { range: '65', label: 'Internal' }, { range: '66', label: 'Religious Symbol' },
      ],
    },
    maid_colors: {
      id: 'maid_colors',
      label: 'Maid Color Table (d66)',
      kind: 'matrix_2d',
      appearanceTemplate: { prose: '{{value}} color accents', colorValue: '{{value_lower}}', slot: 'outfit_color', priority: 75 },
      positionalMinCount: 3,
      positionalAppearanceTemplates: [
        { prose: '{{value_lower}} eyes', imageTags: '{{value_lower}} eyes', slot: 'eye_color', priority: 77 },
        { prose: '{{value_lower}} hair', imageTags: '{{value_lower}} hair', slot: 'hair_color', priority: 76 },
        { prose: '{{value_lower}}-accented outfit', colorValue: '{{value_lower}}', slot: 'outfit_color', priority: 75 },
        { prose: '{{value_lower}} secondary outfit trim', colorValue: '{{value_lower}}', slot: 'outfit_color_2', priority: 74 },
      ],
      rows: [1, 2, 3, 4, 5, 6],
      cols: [1, 2, 3, 4, 5, 6],
      cells: [
        ['Red', 'Purple', 'Orange', 'Pink', 'Brown', 'Vermillion'],
        ['Purple', 'Blue', 'Green', 'Sky Blue', 'Navy', 'Indigo'],
        ['Orange', 'Green', 'Yellow', 'Cream', 'Beige', 'Gold'],
        ['Pink', 'Sky Blue', 'Cream', 'White', 'Gray', 'Silver'],
        ['Brown', 'Navy', 'Beige', 'Gray', 'Black', 'Metallic'],
        ['Vermillion', 'Indigo', 'Gold', 'Silver', 'Metallic', 'Transparent/Rainbow'],
      ],
      cellSubOptions: {
        'Transparent/Rainbow': [{ label: 'Transparent' }, { label: 'Rainbow' }],
      },
    },
    stress_explosions: {
      id: 'stress_explosions',
      label: 'Stress Explosion Table (d66)',
      kind: 'list_1d',
      dice: 'd66',
      entries: [
        { range: '11-12', label: 'Alcohol/Drugs', subOptions: [{ label: 'Alcohol' }, { label: 'Drugs' }] },
        { range: '13-14', label: 'Stealing' },
        { range: '15-16', label: 'Violence' },
        { range: '21-22', label: 'Gambling' },
        { range: '23-24', label: 'Racing' },
        { range: '25-26', label: 'Teasing' },
        { range: '31-32', label: 'Mischief' },
        { range: '33-34', label: 'Running Away' },
        { range: '35-36', label: 'Complaining' },
        { range: '41-42', label: 'Seclusion' },
        { range: '43-44', label: 'Crying' },
        { range: '45-46', label: 'Rampage' },
        { range: '51-52', label: 'Shopping' },
        { range: '53-54', label: 'Sleep' },
        { range: '55-56', label: 'Binge' },
        { range: '61-62', label: 'Prayer' },
        { range: '63-64', label: 'Spoiled Child' },
        { range: '65-66', label: 'Master/Storyteller Choice' },
      ],
    },
    tragedy_table: {
      id: 'tragedy_table',
      label: 'Tragedy Table (1d6)',
      kind: 'list_1d',
      dice: '1d6',
      entries: [
        { range: '1', label: 'Attempted Suicide (rescue: Luck DC 6)' },
        { range: '2', label: 'Harassment' },
        { range: '3', label: 'Scandal' },
        { range: '4', label: 'Seeking Comfort From Another' },
        { range: '5', label: 'Attack Partner' },
        { range: '6', label: 'Leaves Mansion' },
      ],
    },
    butler_types: {
      id: 'butler_types',
      label: 'Butler Types (1d6)',
      kind: 'list_1d',
      dice: '1d6',
      entries: [
        { range: '1', label: 'Shadow', values: { Athletics: 1 } },
        { range: '2', label: 'Elite', values: { Cunning: 1 } },
        { range: '3', label: 'Monster', values: { Athletics: 1 } },
        { range: '4', label: 'Partner', values: { Affection: 1 } },
        { range: '5', label: 'Gothic', values: { Skill: 1 } },
        { range: '6', label: 'Veteran' },
      ],
    },
    master_types: {
      id: 'master_types',
      label: 'Master Types (1d6)',
      kind: 'list_1d',
      dice: '1d6',
      entries: [
        { range: '1', label: 'Small Child', values: { ageExpr: '2d6' } },
        { range: '2', label: 'Legitimate Child', values: { ageExpr: '5 + 2d6' } },
        { range: '3', label: 'Layman', values: { ageExpr: '8 + 2d6' } },
        { range: '4', label: 'Natural Born', values: { ageExpr: '12 + 2d6' } },
        { range: '5', label: 'Aristocrat', values: { ageExpr: 'd66' } },
        { range: '6', label: 'Recluse', values: { ageExpr: 'd66 + 10' } },
      ],
    },
    master_power_sources: {
      id: 'master_power_sources',
      label: 'Master Power Sources (2d6)',
      kind: 'list_1d',
      dice: '2d6',
      entries: [
        { range: '2', label: 'None' },
        { range: '3', label: 'Fear' },
        { range: '4', label: 'Magical Power' },
        { range: '5', label: 'Blood Ties' },
        { range: '6', label: 'Military Might' },
        { range: '7', label: 'Assets' },
        { range: '8', label: 'Political Power' },
        { range: '9', label: 'Mansion' },
        { range: '10', label: 'Talent' },
        { range: '11', label: 'Renown' },
        { range: '12', label: 'Popularity' },
      ],
    },
    mansion_worlds: {
      id: 'mansion_worlds',
      label: 'Mansion Worlds (1d6 + 3 Dreaming Maids)',
      kind: 'list_1d',
      dice: '1d6',
      entries: [
        { range: '1', label: 'Fantasy' },
        { range: '2', label: 'Early Modern' },
        { range: '3', label: 'Contemporary' },
        { range: '4', label: 'Space' },
        { range: '5', label: 'Cyber' },
        { range: '6', label: 'Post-Apocalyptic' },
        { range: '7', label: 'Wild Kingdom' },
        { range: '8', label: 'Old West' },
        { range: '9', label: 'Old Edo' },
      ],
    },
    mansion_moods: {
      id: 'mansion_moods',
      label: 'Mansion Moods (1d6)',
      kind: 'list_1d',
      dice: '1d6',
      entries: [
        { range: '1', label: 'Romance' },
        { range: '2', label: 'Light' },
        { range: '3', label: 'Action' },
        { range: '4', label: 'Hard' },
        { range: '5', label: 'Dark' },
        { range: '6', label: 'Horror' },
      ],
    },
    mansion_appearances_Fantasy: { id: 'mansion_appearances_Fantasy', label: 'Fantasy Appearances', kind: 'list_1d', dice: '1d6', entries: [{ range: '1', label: 'Castle' }, { range: '2', label: 'Palace' }, { range: '3', label: 'House' }, { range: '4', label: 'Ruins' }, { range: '5', label: 'Tower' }, { range: '6', label: 'Dungeon' }] },
    mansion_appearances_Early_Modern: { id: 'mansion_appearances_Early_Modern', label: 'Early Modern Appearances', kind: 'list_1d', dice: '1d6', entries: [{ range: '1', label: 'Castle' }, { range: '2', label: 'Palatial Residence' }, { range: '3', label: 'House' }, { range: '4', label: 'Ruins' }, { range: '5', label: 'Bar' }, { range: '6', label: 'Military Installation' }] },
    mansion_appearances_Contemporary: { id: 'mansion_appearances_Contemporary', label: 'Contemporary Appearances', kind: 'list_1d', dice: '1d6', entries: [{ range: '1', label: 'Business' }, { range: '2', label: 'Palatial Residence' }, { range: '3', label: 'House' }, { range: '4', label: 'Ruins' }, { range: '5', label: 'Room' }, { range: '6', label: 'Laboratory' }] },
    mansion_appearances_Space: { id: 'mansion_appearances_Space', label: 'Space Appearances', kind: 'list_1d', dice: '1d6', entries: [{ range: '1', label: 'Warship' }, { range: '2', label: 'Extravagant Spaceship' }, { range: '3', label: 'Colony' }, { range: '4', label: 'Second-Hand Spaceship' }, { range: '5', label: 'Private Planet' }, { range: '6', label: 'Artificial Planet' }] },
    mansion_appearances_Cyber: { id: 'mansion_appearances_Cyber', label: 'Cyber Appearances', kind: 'list_1d', dice: '1d6', entries: [{ range: '1', label: 'Palatial Residence' }, { range: '2', label: 'Business' }, { range: '3', label: 'Office' }, { range: '4', label: 'Ruins' }, { range: '5', label: 'Room' }, { range: '6', label: 'Corporate' }] },
    mansion_appearances_Post_Apocalyptic: { id: 'mansion_appearances_Post_Apocalyptic', label: 'Post-Apocalyptic Appearances', kind: 'list_1d', dice: '1d6', entries: [{ range: '1', label: 'Castle' }, { range: '2', label: 'Underground Facility' }, { range: '3', label: 'Fortress' }, { range: '4', label: 'Ruins' }, { range: '5', label: 'Tower' }, { range: '6', label: 'Prison' }] },
    mansion_appearances_Wild_Kingdom: { id: 'mansion_appearances_Wild_Kingdom', label: 'Wild Kingdom Appearances', kind: 'list_1d', dice: '1d6', entries: [{ range: '1', label: 'Treehouse' }, { range: '2', label: 'Fortress' }, { range: '3', label: 'Huts' }, { range: '4', label: 'House' }, { range: '5', label: 'Ruins' }, { range: '6', label: 'Palatial Residence' }] },
    mansion_appearances_Old_West: { id: 'mansion_appearances_Old_West', label: 'Old West Appearances', kind: 'list_1d', dice: '1d6', entries: [{ range: '1', label: 'Palatial Residence' }, { range: '2', label: 'Saloon' }, { range: '3', label: 'Casino' }, { range: '4', label: 'Church' }, { range: '5', label: 'Ranch' }, { range: '6', label: 'The Open Road' }] },
    mansion_appearances_Old_Edo: { id: 'mansion_appearances_Old_Edo', label: 'Old Edo Appearances', kind: 'list_1d', dice: '1d6', entries: [{ range: '1', label: 'Castle' }, { range: '2', label: 'Ninja Village' }, { range: '3', label: 'Samurai Residence' }, { range: '4', label: 'Tenement' }, { range: '5', label: 'Red Light District' }, { range: '6', label: 'Shinto Shrine' }] },
    mansion_facilities: {
      id: 'mansion_facilities',
      label: 'Mansion Special Facilities (d66)',
      kind: 'list_1d',
      dice: 'd66',
      entries: [
        { range: '11', label: 'Beach' }, { range: '12', label: 'Large Bath' }, { range: '13', label: 'Open-Air Bath' }, { range: '14', label: 'Indoor Pool' }, { range: '15', label: 'Outdoor Pool' }, { range: '16', label: 'Tennis Court' },
        { range: '21', label: 'Perfect Shielding' }, { range: '22', label: 'Soundproof' }, { range: '23', label: 'Preliminary Construction' }, { range: '24', label: 'Mobility' }, { range: '25', label: 'Barrier' }, { range: '26', label: 'Electromagnetic Isolation' },
        { range: '31', label: 'Game Room' }, { range: '32', label: 'Medical Room' }, { range: '33', label: 'Religious Facility' }, { range: '34', label: 'Secret Annex' }, { range: '35', label: 'Canopied Bed' }, { range: '36', label: 'Traces of Memories' },
        { range: '41', label: 'Self-Destruct Switch' }, { range: '42', label: 'Strategic Preparations' }, { range: '43', label: 'Treasury' }, { range: '44', label: 'Stable' }, { range: '45', label: 'Jungle' }, { range: '46', label: 'Private Army' },
        { range: '51', label: 'Superintendent' }, { range: '52', label: 'Secret Base' }, { range: '53', label: 'Waste Disposal Facility' }, { range: '54', label: 'Underground Kingdom' }, { range: '55', label: 'Secret Passages' }, { range: '56', label: 'Portrait' },
        { range: '61', label: 'Laboratory' }, { range: '62', label: 'Otherworld Gate' }, { range: '63', label: 'Hidden Room' }, { range: '64', label: 'Torture Room' }, { range: '65', label: 'Old Well' }, { range: '66', label: 'Dungeon' },
      ],
    },
    favor_guidelines: {
      id: 'favor_guidelines',
      label: 'Favor Award Guidelines',
      kind: 'list_1d',
      dice: '1d6',
      entries: [
        { range: '1', label: 'A. Housework: 1d6' },
        { range: '2', label: 'B. Romantic Activity: 2d6' },
        { range: '3', label: 'C. Mission / Major Goal: 2d6-3d6' },
        { range: '4', label: 'D. Life-Saver: 3d6-4d6' },
        { range: '5', label: 'E. Intimacy (first time, mature groups): 2d6-4d6' },
        { range: '6', label: 'F. Intimacy (subsequent, mature groups): 1d6' },
      ],
    },
    npc_guidelines: {
      id: 'npc_guidelines',
      label: 'NPC Guidelines',
      kind: 'list_1d',
      dice: '1d6',
      entries: [
        { range: '1', label: 'Zako/Mook: Attr 1, Spirit 0' },
        { range: '2', label: 'Minor Enemy/Master: Attr 2, Spirit 0-5' },
        { range: '3', label: 'Average Enemy: Attr 3, Spirit 0-15' },
        { range: '4', label: 'Scenario Boss: Attr 4, Spirit 5-15' },
        { range: '5', label: 'Super Boss: Attr 5, Spirit 5-15' },
        { range: '6', label: 'God?: Attr 6, Spirit 10-20' },
      ],
    },
    items_d666: {
      id: 'items_d666',
      label: 'Great List of Items (d666, In-Tabletop)',
      kind: 'sharded_table',
      dice: 'd666',
      shardFormat: 'compact_tsv',
      shardIndex: [{ min: 111, max: 666, entryName: 'Maid RPG: Items Shard (d666)' }],
    },
    weather_d66: {
      id: 'weather_d66',
      label: 'Weather Table (d66)',
      kind: 'sharded_table',
      dice: 'd66',
      shardFormat: 'compact_tsv',
      shardIndex: [{ min: 11, max: 66, entryName: 'Maid RPG: Weather Shard (d66)' }],
    },
    random_events_modern: {
      id: 'random_events_modern',
      label: 'Random Events: Modern (d66)',
      kind: 'list_1d',
      dice: 'd66',
      entries: [
        { range: '11', label: 'A rocket comes to the mansion...' },
        { range: '12', label: 'A herd of animals goes crazy' },
        { range: '13', label: 'A giant robot comes to the mansion...' },
        { range: '14', label: 'A treasure map is found in the study!' },
        { range: '15', label: 'A famous thief leaves his calling card' },
        { range: '16', label: 'An evil organization has a base beneath the mansion' },
        { range: '21', label: 'An unexploded warhead is underneath the mansion!' },
        { range: '22', label: 'Former ruler is causing trouble' },
        { range: '23', label: 'Fire!' },
        { range: '24', label: 'Earthquake!' },
        { range: '25', label: 'A wild animal escaped from the nearby zoo' },
        { range: '26', label: 'Surrounded by a mysterious group of ninjas!' },
        { range: '31', label: 'The mansion is attacked by terrorists' },
        { range: '32', label: 'Displaced local residents hold a demonstration' },
        { range: '33', label: 'A door to a fantasy world is discovered' },
        { range: '34', label: 'Zombie outbreak around the mansion!' },
        { range: '35', label: 'Someone dug up a dinosaur egg in the yard!' },
        { range: '36', label: "Ghost of one of the master's ancestors" },
        { range: '41', label: "A UFO lands in the mansion's garden" },
        { range: '42', label: 'A monster from the depths of the earth reawakens!' },
        { range: '43', label: 'An assassin targets the master!' },
        { range: '44', label: 'Abnormal Weather! The mansion is on an island.' },
        { range: '45', label: 'A demon is unsealed!' },
        { range: '46', label: 'A cursed laughing doll is in the yard!' },
        { range: '51', label: 'A TV show comes to shoot some footage' },
        { range: '52', label: 'Princess of a ruined country flees to the mansion!' },
        { range: '53', label: 'Master caught a cold' },
        { range: '54', label: 'Master falls down the stairs!' },
        { range: '55', label: 'An expensive pot/vase gets smashed!' },
        { range: '56', label: 'Discovered an animal training room!' },
        { range: '61', label: "Caught a glimpse of the master's..." },
        { range: '62', label: 'Master was in a traffic accident!' },
        { range: '63', label: 'Swapped minds with the master!' },
        { range: '64', label: 'A killer strikes, starting with the butler!' },
        { range: '65', label: 'Master ran away from home!' },
        { range: '66', label: 'The seal that held a demon is broken!' },
      ],
    },
    random_events_fantasy: {
      id: 'random_events_fantasy',
      label: 'Random Events: Fantasy (d66)',
      kind: 'list_1d',
      dice: 'd66',
      entries: [
        { range: '11', label: 'The Mage-King is reborn!' },
        { range: '12', label: 'The master is a chosen hero!' },
        { range: '13', label: "There's a dungeon underneath the mansion!" },
        { range: '14', label: 'The master is a reincarnation of an evil god!' },
        { range: '15', label: 'Discovered a secret chamber in the mansion!' },
        { range: '16', label: 'An evil dragon awakened in the mountains nearby!' },
        { range: '21', label: 'A former head of the family returns, undead!' },
        { range: '22', label: 'Found a treasure chest!' },
        { range: '23', label: 'A mobile fortress is drawing near!' },
        { range: '24', label: 'A band of heretics attacks the mansion!' },
        { range: '25', label: 'An archangel descends from heaven' },
        { range: '26', label: 'An assassin targets the master' },
        { range: '31', label: 'Princess of a ruined country flees to the mansion!' },
        { range: '32', label: 'A magical door opens into the modern world.' },
        { range: '33', label: 'Zombie outbreak around the mansion!' },
        { range: '34', label: 'Find a magical tome in the study!' },
        { range: '35', label: 'Found a magical sword stuck in a stone in the yard!' },
        { range: '36', label: 'Discovered a mysterious orb!' },
        { range: '41', label: 'The troops of the evil empire are drawing near!' },
        { range: '42', label: 'The seal that held a demon is broken!' },
        { range: '43', label: 'A demon is unsealed' },
        { range: '44', label: 'An evil army starts building siege machines' },
        { range: '45', label: 'The mansion is a giant golem!' },
        { range: '46', label: 'Someone accidentally summoned a demon!' },
        { range: '51', label: 'A band of goblins attacks!' },
        { range: '52', label: 'Found a collapsed tribesman in front of the mansion!' },
        { range: '53', label: 'Master changed into an animal!' },
        { range: '54', label: 'Drank a potion that switches genders!' },
        { range: '55', label: 'A mysterious barrier surrounds the mansion' },
        { range: '56', label: 'Bandits attack' },
        { range: '61', label: 'The mansion is hit by a mysterious magical attack' },
        { range: '62', label: 'A Demon Gate opens! Demons swarm out!' },
        { range: '63', label: 'Found a treasure map!' },
        { range: '64', label: 'Master was abducted by some villain!' },
        { range: '65', label: 'Master has lost his memory!' },
        { range: '66', label: 'Separated from the mansion, on a quest...' },
      ],
    },
    random_events_space: {
      id: 'random_events_space',
      label: 'Random Events: Space (d66)',
      kind: 'list_1d',
      dice: 'd66',
      entries: [
        { range: '11', label: 'Encounter with space pirates' },
        { range: '12', label: 'Discover space smugglers doing business' },
        { range: '13', label: 'Space merchant ship' },
        { range: '14', label: 'Space slavers! High prices for maids!' },
        { range: '15', label: 'Space refugees come begging' },
        { range: '16', label: 'Galactic empire battleship, on a secret mission' },
        { range: '21', label: 'Great Space Old Ones have returned, hungry for souls' },
        { range: '22', label: 'Space Patrol doing an inspection' },
        { range: '23', label: 'Bounty hunter trespasses!' },
        { range: '24', label: 'Encounter with an alien life form.' },
        { range: '25', label: 'A mysterious escape pod lands near the mansion.' },
        { range: '26', label: "Space wizard's tower appears" },
        { range: '31', label: 'Minefield from the great galactic war' },
        { range: '32', label: 'Unmanned weapon from the great galactic war.' },
        { range: '33', label: 'Space ninjas attack!' },
        { range: '34', label: 'Encounter with a space swordsman' },
        { range: '35', label: 'A mysterious meteor swarm is coming closer!' },
        { range: '36', label: 'Encounter with a drifting ship.' },
        { range: '41', label: 'A mysterious ghost ship' },
        { range: '42', label: 'A giant space monster stirs' },
        { range: '43', label: 'An assassin targets the master' },
        { range: '44', label: 'Discovered a mysterious unmanned space fortress!' },
        { range: '45', label: 'Attacked by space terrorists!' },
        { range: '46', label: 'Space missionaries come to the mansion' },
        { range: '51', label: 'Minor collision!' },
        { range: '52', label: 'A mysterious psychic!' },
        { range: '53', label: 'Find a magical tome in the study!' },
        { range: '54', label: 'A demon is unsealed!' },
        { range: '55', label: 'Space underwear thief!' },
        { range: '56', label: 'A space battle unfolds before your eyes!' },
        { range: '61', label: 'A famous space thief leaves his calling card' },
        { range: '62', label: 'A space TV show comes to shoot some footage' },
        { range: '63', label: 'A mysterious illness sweeps through the ship' },
        { range: '64', label: 'Black Hole!' },
        { range: '65', label: 'Bermuda Triangle of space!' },
        { range: '66', label: 'Encounter with a previously unknown alien race!' },
      ],
    },
    normal_events_light: {
      id: 'normal_events_light',
      label: 'Normal Events: Light (d66)',
      kind: 'list_1d',
      dice: 'd66',
      entries: [
        { range: '11-12', label: 'Master encourages the least active maid (+1d6 Favor).' },
        { range: '13-14', label: 'No toilet paper! (Lowest Cunning maid.)' },
        { range: '15-16', label: 'Rotten ingredients! Cook loses 2d6 Favor.' },
        { range: '21-22', label: 'Frayed uniform thread (lowest Luck maid).' },
        { range: '23-24', label: 'Lowest Athletics maid slips on stairs (both take 2d6 Stress).' },
        { range: '25-26', label: 'A stray cat wanders into the mansion! (ATH/AFF 8+.)' },
        { range: '31-32', label: 'Highest Skill maid ruins the food (-1d6 Favor).' },
        { range: '33-34', label: 'Master walks in on a maid changing (+1d6 Favor).' },
        { range: '35-36', label: "Found Master's compromising book (1 order to Master)." },
        { range: '41-42', label: 'All is fair in love and war! Forced seduction (lowest AFF).' },
        { range: '43-44', label: "Lowest Skill maid spills Master's tea (-1d6 Favor)." },
        { range: '45-46', label: 'Lowest Luck maid breaks tableware (-1d6 Favor).' },
        { range: '51-52', label: 'It starts raining! Laundry race (best ATH +1d6 Favor).' },
        { range: '53-54', label: 'Lowest Cunning maid temporarily swaps gender.' },
        { range: '55-56', label: 'Hidden power awakens! Heroines gain +1 to one attr.' },
        { range: '61-62', label: 'Highest Cunning gains a Membership Special Quality.' },
        { range: '63-64', label: 'Highest Will gains a Monster Special Quality.' },
        { range: '65-66', label: "Highest Luck finds Master's diary (-3d6 Favor if read)." },
      ],
    },
    normal_events_romance: {
      id: 'normal_events_romance',
      label: 'Normal Events: Romance (d66)',
      kind: 'list_1d',
      dice: 'd66',
      entries: [
        { range: '11-12', label: 'Master encourages the least active maid (+1d6 Favor).' },
        { range: '13-14', label: 'Accidental kiss catching Master (highest ATH +2d6 Favor).' },
        { range: '15-16', label: 'Master naps in highest Affection maid lap (+1d6 Favor).' },
        { range: '21-22', label: 'Frayed uniform thread (lowest Luck maid).' },
        { range: '23-24', label: 'Lowest Will maid cries alone (5 in-game min).' },
        { range: '25-26', label: 'Lonely Master: opposed roll for 10 in-game min alone.' },
        { range: '31-32', label: "Today is the highest Luck maid's birthday!" },
        { range: '33-34', label: 'Master walks in on a maid changing (+1d6 Favor).' },
        { range: '35-36', label: 'Unfinished love letter to highest AFF (+1 seduce).' },
        { range: '41-42', label: 'All is fair in love and war! Forced seduction.' },
        { range: '43-44', label: "Lowest Skill maid spills Master's tea (-1d6 Favor)." },
        { range: '45-46', label: 'Eyes meet with Master (highest Will +1 seduce).' },
        { range: '51-52', label: 'Accidental touch (lowest Affection +1 seduce).' },
        { range: '53-54', label: 'Sudden argument ends in passion (auto-Tragedy).' },
        { range: '55-56', label: 'Top 2 stressed maids comfort each other (0 Stress).' },
        { range: '61-62', label: 'Highest Skill maid gains a Trauma.' },
        { range: '63-64', label: 'Sprained ankle (lowest Skill maid, ATH -1).' },
        { range: '65-66', label: "Highest Favor maid turns out to be Master's sister!" },
      ],
    },
    normal_events_action: {
      id: 'normal_events_action',
      label: 'Normal Events: Action (d66)',
      kind: 'list_1d',
      dice: 'd66',
      entries: [
        { range: '11-12', label: 'A cockroach! (SKL 6+ or -1d6 Favor.)' },
        { range: '13-14', label: 'Lowest Skill maid falls; Master cares (+2d6 Favor).' },
        { range: '15-16', label: 'Dropped plates! (ATH 8+ or -1d6 Favor.)' },
        { range: '21-22', label: 'Falling hazard over Master! (ATH 10+ or 10 Stress.)' },
        { range: '23-24', label: 'Stairs crash (both take 2d6 Stress).' },
        { range: '25-26', label: 'A stray cat wanders in! (ATH/AFF 8+.)' },
        { range: '31-32', label: 'Undying love! Seduced maids stick to partners.' },
        { range: '33-34', label: 'Master sees a maid changing (+1d6 Favor).' },
        { range: '35-36', label: 'Intruder on the roof! (SKL 10+ for +2d6 Favor.)' },
        { range: '41-42', label: 'Highest AFF gets +2d6 Favor; others heal same Stress.' },
        { range: '43-44', label: 'Highest Luck maid finds a random item!' },
        { range: '45-46', label: 'Sniper! (ATH 10+ to protect the Master.)' },
        { range: '51-52', label: 'It starts raining! Laundry race (+1d6 Favor).' },
        { range: '53-54', label: 'Master witnesses special training (+1d6 Favor).' },
        { range: '55-56', label: 'Heroines awaken hidden power (+1 one attr).' },
        { range: '61-62', label: 'Mechanization surgery (Android quality, 0 Stress).' },
        { range: '63-64', label: 'Highest Will gains an extra Maid Power this session.' },
        { range: '65-66', label: 'Maid Weapon new form (+1 die this session).' },
      ],
    },
    normal_events_horror: {
      id: 'normal_events_horror',
      label: 'Normal Events: Horror (d66)',
      kind: 'list_1d',
      dice: 'd66',
      entries: [
        { range: '11-12', label: 'Black cat omen (-1 Luck die this scenario).' },
        { range: '13-14', label: 'Grudge notebook (-1d6 Favor owner, 3d6 Stress others).' },
        { range: '15-16', label: 'Lightning storm (Master takes 2d6 Stress).' },
        { range: '21-22', label: 'Signs someone was under the bed — still warm!' },
        { range: '23-24', label: 'Stalking presence (highest CUN stalks lowest).' },
        { range: '25-26', label: 'Something grabs lowest Luck maid ankle (2d6 Stress).' },
        { range: '31-32', label: 'Blood on the floor (everyone seeing takes 2d6 Stress).' },
        { range: '33-34', label: 'Unseen presence lingers in the room.' },
        { range: '35-36', label: 'Cursed doll of the Master (Master takes 2d6 Stress).' },
        { range: '41-42', label: 'A scream echoes through the mansion (1d6 Stress).' },
        { range: '43-44', label: 'Evil manifestation (lowest Will seduced: auto-Tragedy).' },
        { range: '45-46', label: 'Locked memory returns (lowest AFF gains Trauma).' },
        { range: '51-52', label: 'Poltergeist! (ATH 6+ or take 5 Stress.)' },
        { range: '53-54', label: 'Deal with the devil (+1 all attrs to highest roll).' },
        { range: '55-56', label: 'Ominous cat corpse left at the door.' },
        { range: '61-62', label: 'Lowest Luck maid gains Ghost Special Quality.' },
        { range: '63-64', label: 'No escaping terror — everyone falls unconscious.' },
        { range: '65-66', label: 'Temporary Insanity (reroll Explosion each time).' },
      ],
    },
  },
  hookGuardrails: { maxDepth: 4, defaultOncePerTx: true },
  hooks: [
    {
      id: 'head_maid_combat_bonus',
      trigger: 'onCheck',
      priority: 60,
      when: "actor.role == 'head_maid'",
      actions: [{ op: 'prime_cue', textExpr: "'The Head Maid asserts commanding authority over the rival maids.'" }],
    },
  ],
  companionSync: { castDefaultRole: 'maid', timeTickOnWthMinutes: true, exposeWthWeatherAndDate: true },
  ui: {
    panelTitle: 'Maid RPG',
    actorSwitcher: true,
    actorCreateRoles: ['maid', 'master', 'butler', 'head_maid'],
    tabs: [
      { id: 'play', label: 'Mansion' },
      { id: 'roll', label: 'Roll' },
      { id: 'sheet', label: 'Sheet' },
      { id: 'body', label: 'Uniform' },
      { id: 'system', label: 'System' },
    ],
    barColors: { stress: '#e05a6d', favor: '#f0b840', powerSources: '#7c6ff0' },
    rollBuilder: {
      showAttrPicker: true,
      showDcPicker: true,
      dcPresets: [4, 6, 8, 10, 12, 15],
      showBoostToggle: true,
      boostSpendId: 'boost_roll',
      boostLabel: '+1 Die (1d6)',
    },
    statusBadges: [
      {
        id: 'explosion_active',
        when: 'cond.stress_explosion == true',
        labelExpr: "'EXPLOSION: ' + (actor.flags.stressExplosion ? actor.flags.stressExplosion : 'Active')",
        tone: 'danger',
      },
      {
        id: 'tragedy_active',
        when: 'cond.tragedy == true',
        labelExpr: "'TRAGEDY! Roll Affection/Will DC 8 (no Favor)'",
        tone: 'danger',
      },
      {
        id: 'uniform_pen',
        when: 'uniformPenalty < 0',
        labelExpr: "'Uniform Penalty: ' + uniformPenalty + ' die'",
        tone: 'warn',
      },
      {
        id: 'decay_blocked',
        when: "actor.role == 'butler' || actor.flags.costumeChanged || world.vars.masterInExplosion",
        labelExpr: "'Stress Time Decay Blocked'",
        tone: 'warn',
      },
      {
        id: 'dismissal_risk',
        when: "res.favor < 0 && actor.role != 'master' && actor.role != 'npc'",
        labelExpr: "'DISMISSAL RISK! Lower an Attribute or lose job'",
        tone: 'danger',
      },
    ],
    actionGroups: [
      {
        id: 'master_commands',
        label: 'Master Commands',
        when: "actor.role == 'master'",
        buttons: [
          { label: 'Session Order', command: '/spend session_order', style: 'accent' },
          { label: 'Master Exp', command: '/world set masterInExplosion true', style: 'danger' },
          { label: 'Clear Exp', command: '/world set masterInExplosion false', style: 'secondary' },
        ],
      },
      {
        id: 'master_eval_staff',
        label: 'Evaluate Staff',
        when: "actor.role == 'master'",
        targetActorPicker: true,
        targetRoles: ['maid', 'head_maid', 'butler', 'apprentice_maid', 'apprentice_butler'],
        buttons: [
          { label: '+1d6 Fav', command: '/res @{{targetId}} favor +1d6', style: 'accent' },
          { label: '+2d6 Fav', command: '/res @{{targetId}} favor +2d6', style: 'accent' },
          { label: '-1d6 Fav', command: '/res @{{targetId}} favor -1d6', style: 'danger' },
          { label: '+1d6 Str', command: '/res @{{targetId}} stress +1d6', style: 'secondary' },
          { label: '-1d6 Comf', command: '/res @{{targetId}} stress -1d6 comfort', style: 'secondary' },
        ],
      },
      {
        id: 'master_eval',
        label: "Master's Evaluation",
        when: "actor.role != 'master' && actor.role != 'npc'",
        buttons: [
          { label: '+1d6 Fav', command: '/res favor +1d6', style: 'accent' },
          { label: '+2d6 Fav', command: '/res favor +2d6', style: 'accent' },
          { label: '-1d6 Fav', command: '/res favor -1d6', style: 'danger' },
          { label: '+1d6 Str', command: '/res stress +1d6 combat', style: 'secondary' },
          { label: 'Rom Good', command: '/spend romantic_activity_good', style: 'accent' },
          { label: 'Rom Bad', command: '/spend romantic_activity_bad', style: 'danger' },
        ],
      },
      {
        id: 'crisis_actions',
        label: 'Crisis & Recovery',
        when: "actor.role != 'master' && (res.stress > derived.spirit || res.favor < 0 || cond.stress_explosion || cond.tragedy)",
        buttons: [
          { label: 'Tragedy DC8', command: '/roll tragedy_resist Will 8', style: 'danger' },
          { label: 'Tragedy Tbl', command: '/table tragedy_table', style: 'danger' },
          { label: '-1 Str (1F)', command: '/spend remove_stress', style: 'accent' },
          { label: 'Suppress Exp', command: '/spend head_maid_suppress_explosion', style: 'secondary', when: "actor.role == 'head_maid' && res.stress > derived.spirit" },
          { label: 'Lower Attr', command: '/sacrifice', style: 'secondary' },
          { label: 'Order Sed(-1d6)', command: '/res favor -1d6 butler_seduce_order', style: 'danger', when: "actor.role == 'butler'" },
        ],
      },
    ],
    profileFields: [
      { key: 'age', label: 'Age' },
      { key: 'colors', label: 'Colors', itemLabels: ['Eyes', 'Hair', 'Primary 1', 'Primary 2'] },
      { key: 'roots', label: 'Roots', memoryPrefix: 'serves due to ' },
      { key: 'stressExplosion', label: 'Explosion', memoryPrefix: 'under extreme stress, snaps into ' },
      { key: 'powers', label: 'Powers', includeInSummary: true },
      { key: 'weapons', label: 'Weapons', memoryPrefix: 'favors ', memorySuffix: ' in a fight' },
    ],
    sheet: {
      nameInput: {
        enabled: true,
        label: 'Name',
        placeholder: 'Enter custom character name...',
        buttonLabel: 'Rename',
        placement: 'header',
      },
    },
    bottomBar: {
      enabled: true,
      maxQuickActions: 5,
      summaryExprs: [
        "actor.name + ' (' + actor.role + ')'",
        "'Stress ' + res.stress + '/' + derived.spirit",
        "actor.role == 'master' ? ('Power ' + res.powerSources) : ('Favor ' + res.favor)",
        "actor.role == 'master' ? 'Master' : (uniformPenalty < 0 ? ('Uniform ' + uniformPenalty + 'd') : 'Uniform OK')",
      ],
    },
    quickActions: [
      { id: 'action', label: 'Action', command: '/roll action', targetKind: 'check', targetId: 'action' },
      { id: 'combat', label: 'Combat', command: '/roll combat', targetKind: 'check', targetId: 'combat' },
      { id: 'seduction', label: 'Seduce', command: '/roll seduction', targetKind: 'check', targetId: 'seduction' },
      { id: 'trigger_random_event', label: 'Event', command: '/event', targetKind: 'spend', targetId: 'trigger_random_event' },
      { id: 'undo', label: 'Undo', command: '/undo', targetKind: 'spend', targetId: 'undo' },
    ],
    nodeBudget: { maxVisibleListRows: 12, maxLogEntries: 3 },
  },
  context: {
    boxPrefix: '[MaidRPG:',
    genreCue: 'Slapstick anime mansion comedy and melodrama following Maid: The Role-Playing Game.',
    maxAnChars: 1200,
    maxMemoryChars: 2800,
    maxInSceneActors: 6,
    compactBodyAndRestraints: true,
    statScaleNote: '0-6 scale',
    weatherLabelExpr: "stage.fields.world == 'Space' ? 'Artificial sky' : 'Weather'",
    narrativeTermHints: {
      'My Pace': 'unhurried, oblivious to others\' rush',
      'Handicapped': 'uses a mobility aid',
      'Shibui': 'understated, quietly cool',
      'Criminal Tendencies: Otaku': 'harmlessly obsessive fan who bends petty rules',
      'Criminal Tendencies: Kleptomaniac': 'compulsive petty thief',
      'Criminal Tendencies: Stalker': 'obsessively follows their fixation',
      'Criminal Tendencies: Pyromaniac': 'compulsively fascinated with fire',
      'Criminal Tendencies: Addict': 'strung-out on minor vices',
      'Criminal Tendencies: Killer': 'dangerous murderous streak',
      'Traces of Memories': 'lingering memory-echo halls',
      'Perfect Shielding': 'impenetrable protective shielding',
      'Preliminary Construction': 'reinforced unfinished wing',
      'Mobility': 'mobile estate capable of relocating',
      'Superintendent': 'resident caretaker overseeing the grounds',
      'Otherworld Gate': 'portal linking to another world',
      'Self-Destruct Switch': 'hidden mansion self-destruct button',
      'Strategic Preparations': 'fortified defense emplacements',
      'Portrait': 'uncanny ancestral portrait watching the hall',
    },
    anLines: [
      { label: 'Stress', expr: "res.stress + '/' + derived.spirit", priority: 100 },
      { label: 'Favor', expr: 'res.favor', priority: 95 },
      {
        label: 'Master Crisis',
        when: "actor.role != 'master' && world.vars.masterInExplosion == true",
        expr: "'Master is in a Stress Explosion — maid Stress does not decay with time!'",
        priority: 920,
      },
    ],
    inSceneSummaryLines: [
      {
        label: 'Standing',
        when: "actor.role != 'master' && actor.role != 'npc'",
        expr: "res.favor < 0 ? 'dismissal risk' : (res.favor < 5 ? 'low standing' : (res.favor < 15 ? 'good graces' : 'beloved favorite'))",
      },
      {
        label: 'Stress',
        when: 'res.stress > 0 || cond.stress_explosion || cond.tragedy',
        expr: "cond.tragedy ? 'TRAGEDY' : (cond.stress_explosion ? 'EXPLODING (' + res.stress + '/' + derived.spirit + ')' : (res.stress >= derived.spirit * 0.7 ? 'frazzled (' + res.stress + '/' + derived.spirit + ')' : 'stressed (' + res.stress + '/' + derived.spirit + ')'))",
      },
      {
        when: 'uniformPenalty < 0',
        expr: "'uniform disheveled (' + uniformPenalty + 'd)'",
      },
      {
        label: 'Stress Meltdown',
        when: 'actor.flags.stressExplosion',
        expr: "'snaps into ' + actor.flags.stressExplosion",
      },
    ],
    memoryLines: [
      { label: 'Power Sources', expr: 'res.powerSources', when: "actor.role == 'master'", priority: 80 },
    ],
  },
  observer: {
    trackedResources: ['stress', 'favor', 'powerSources'],
    model: 'glm-4-6',
    maxDeltaPerTurn: 25,
    maxExtraJsonFields: 6,
    trackConditions: ['fainted', 'seduced', 'costume_changed'],
    trackSlotDamage: true,
    extraJsonFields: {},
    promptRules: [
      'Only emit integer deltas for stress, favor, or powerSources; never narrate system boxes.',
      'Use actorDeltas keyed by exact actor name when multiple characters gain/lose Favor or Stress.',
      'The Master never receives Favor; emit powerSources: -1 only when the Master explicitly invokes an absolute Session Order.',
      'Use sourceTag "romantic_activity" when Stress rises from romantic heartbreak or betrayal.',
      'Include damageSlots when a maid uniform piece is torn/missing, and addConditions only when clearly fainted, seduced, or costume_changed.',
    ],
    doIntentCategories: [
      { key: 'action', description: 'Housework, chore, or general mansion action', routeToCheckId: 'action' },
      { key: 'combat', description: 'Opposed conflict (physical, social, or slapstick)', routeToCheckId: 'combat' },
      { key: 'seduction', description: 'Romantic seduction attempt', routeToCheckId: 'seduction' },
      { key: 'comforting', description: 'Comforting a stressed or exploding character', routeToCheckId: 'comforting' },
    ],
  },
  appearanceConfig: {
    flagLookupKeys: ['colors', 'weapons', 'rolledWeapon'],
    imageTagsLabel: 'NAI V5',
    underlayerThroughSlots: ['chest_under', 'intimate_front', 'intimate_rear', 'underwear_top', 'underwear_bottom', 'pelvis_gear'],
    throughTagSuffix: 'visible through clothes',
    transparentColorValues: ['transparent', 'translucent', 'clear', 'see-through'],
    garmentStateFallbacks: {
      shifted: { proseSuffix: ' (shifted aside)', imageTagsSuffix: ', clothes pull' },
      disheveled: { proseSuffix: ' (disheveled)', imageTagsSuffix: ', disheveled' },
    },
  },
  aiPrompts: {
    storyteller: [
      {
        when: "actor.role == 'master' && actor.playerControlled",
        systemPrompt:
          'Narrative Direction: Write third-person anime prose blending {{stage.fields.world | Contemporary}} and {{stage.fields.mood | Light}} atmosphere with slapstick comedy and melodrama at {{stage.name | the Mansion}}. The player controls Master {{actor.name}}; portray the AI-controlled staff ({{cast.otherAiNames | the mansion staff}}) reacting, competing, and performing duties in-character, and NEVER write actions, commands, or dialogue for {{actor.name}}.',
        mode: 'replace',
        priority: 980,
      },
      {
        when: "roles.master.exists && roles.master.playerControlled && !actor.playerControlled",
        systemPrompt:
          "Narrative Direction: Write third-person anime prose blending {{stage.fields.world | Contemporary}} and {{stage.fields.mood | Light}} atmosphere with slapstick comedy and melodrama at {{stage.name | the Mansion}}. Act proactively in-character as {{actor.name}} ({{actor.flags.aiBehaviorHint | serving eagerly and competing for Favor}}); leave Master {{roles.master.name}}'s actions, commands, and dialogue strictly to the player.",
        mode: 'replace',
        priority: 980,
      },
      {
        when: "actor.role == 'master' && !actor.playerControlled",
        systemPrompt:
          'Narrative Direction: Write third-person anime prose blending {{stage.fields.world | Contemporary}} and {{stage.fields.mood | Light}} atmosphere with slapstick comedy and melodrama at {{stage.name | the Mansion}}. Act in-character as Master {{actor.name}}, commanding, evaluating, teasing, and rewarding the staff.',
        mode: 'replace',
        priority: 980,
      },
      {
        when: "!actor.playerControlled && actor.role != 'master' && (turns.active || cast.playerCount > 0)",
        systemPrompt:
          'Narrative Direction: Write third-person anime prose blending {{stage.fields.world | Contemporary}} and {{stage.fields.mood | Light}} atmosphere with slapstick comedy and melodrama at {{stage.name | the Mansion}}. Act proactively in-character as {{actor.name}} ({{actor.flags.aiBehaviorHint | serving eagerly and competing for Favor}}). {{roles.master.summary | An eccentric Mansion Master}} observes and judges the staff in-character.',
        mode: 'replace',
        priority: 980,
      },
      {
        systemPrompt:
          "Narrative Direction: Write third-person anime prose blending {{stage.fields.world | Contemporary}} and {{stage.fields.mood | Light}} atmosphere with slapstick comedy and melodrama. {{roles.master.summary | An eccentric Mansion Master}} commands, evaluates, teases, and rewards the staff in-character at {{stage.name | the Mansion}}; leave {{actor.name}}'s actions and dialogue to the player.",
        mode: 'replace',
        priority: 980,
      },
    ],
    author_note: [
      {
        when: "actor.role != 'master' && roles.master.exists && roles.master.playerControlled && !actor.playerControlled",
        systemPrompt:
          "Spotlight {{actor.name}}'s actions, rivalry, and service in-character at {{stage.name | the Mansion}}; never speak, command, or decide for player-controlled Master {{roles.master.name}}.",
        mode: 'replace',
        priority: 930,
      },
      {
        when: "actor.role != 'master' && roles.master.exists && roles.master.playerControlled && actor.playerControlled",
        systemPrompt:
          'Describe the immediate mansion situation and AI staff reactions around {{actor.name}}, leaving actions and dialogue for {{actor.name}} and Master {{roles.master.name}} to the player.',
        mode: 'replace',
        priority: 930,
      },
      {
        when: "actor.role != 'master' && !actor.playerControlled && (turns.active || cast.playerCount > 0)",
        systemPrompt:
          "Spotlight {{actor.name}}'s in-character turn first (with {{roles.master.name | the Master}} watching to judge afterward); keep {{actor.name}} proactive.",
        mode: 'replace',
        priority: 930,
      },
      {
        when: "actor.role != 'master'",
        systemPrompt:
          'Voice {{roles.master.name | the Master}} (traits: {{roles.master.traits | eccentric}}; explosion: {{roles.master.flags.stressExplosion | Spoiled Child}}) responding directly to {{actor.name}}.',
        mode: 'replace',
        priority: 930,
      },
    ],
    observer: {
      systemPrompt:
        'Maid RPG Rules: The Master never receives Favor. Maids gain Favor from service, romance, or rescues; Stress rises from combat, humiliation, or romantic heartbreak (note sourceTag romantic_activity if heartbroken). Only emit integer deltas.',
      mode: 'append',
    },
    npc_dialogue: {
      systemPrompt:
        'Speak in-character as the Master of {{stage.name | the Mansion}}: {{roles.master.summary | the Master}}. Stay true to the Master archetype, traits, and Power Sources while addressing {{actor.name}}.',
      mode: 'replace',
    },
    event_narrator: {
      systemPrompt:
        'Weave the triggered event ({{event | a sudden mansion crisis}}) into {{stage.name | the Mansion}} ({{stage.fields.appearance | grand estate}}, {{stage.fields.world | Contemporary}} / {{stage.fields.mood | Light}}) with {{roles.master.name | the Master}} witnessing and reacting.',
      mode: 'replace',
    },
    chargen_bio: {
      systemPrompt:
        'Write a punchy anime character introduction for {{actor.name}} ({{actor.archetypes | Maid}}, traits: {{actor.traits | none}}, roots: {{actor.flags.roots | unknown}}, colors: {{actor.flags.colors | classic}}, Stress Explosion: {{actor.flags.stressExplosion | none}}).',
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
        id: 'stress_explosion',
        when: 'cond.stress_explosion == true',
        cueTemplate:
          'AI Turn ({{actor.name}}): Currently in a Stress Explosion ({{actor.flags.stressExplosion | active crisis}}) — must act out this meltdown instead of normal chores or combat until Stress reaches 0.',
      },
    ],
    promptRules: [
      'Pick the actionId and target that best fit the recent story passage and the character behavior hint.',
      'Respect Master orders when recently given, or pursue rivalries/seduction/stress recovery when fitting.',
      'Keep intent to one concise concrete sentence describing the attempted stunt without declaring success or failure.',
    ],
  },
  aiTurnActions: [
    {
      id: 'ai_calm_stress',
      label: 'Spend Favor to Calm Stress',
      description: 'Spend 1 Favor to ease rising Stress before exploding.',
      kind: 'spend',
      roles: ['maid', 'head_maid', 'butler', 'apprentice_maid', 'apprentice_butler'],
      when: 'res.stress >= derived.spirit * 0.7 && res.favor >= 1',
      weightExpr: '3',
      spendId: 'remove_stress',
    },
    {
      id: 'ai_service_chore',
      label: 'Service / Chore Check',
      description: 'Perform housework, tea service, cleaning, or a mansion order.',
      kind: 'check',
      roles: ['maid', 'head_maid', 'butler', 'apprentice_maid', 'apprentice_butler'],
      weightExpr: '3',
      checkId: 'action',
      attrMode: 'highest',
      dcExpr: '6',
    },
    {
      id: 'ai_rival_combat',
      label: 'Rival Clash',
      description: 'Challenge or ambush another maid/butler in slapstick or serious conflict.',
      kind: 'check',
      roles: ['maid', 'head_maid', 'apprentice_maid'],
      weightExpr: '2',
      checkId: 'combat',
      attrMode: 'highest',
      targetRoles: ['maid', 'head_maid', 'apprentice_maid', 'butler'],
      preferTargetEdgeTypes: ['rival'],
      onOutcomeActions: {
        win: [
          {
            op: 'delta_resource',
            target: 'target',
            resource: 'stress',
            expr: 'defenderAttr <= 0 ? total : floor(total / defenderAttr)',
            sourceTag: 'combat',
          },
        ],
        lose: [
          {
            op: 'delta_resource',
            target: 'self',
            resource: 'stress',
            expr: 'effectiveAttr <= 0 ? dc : floor(dc / effectiveAttr)',
            sourceTag: 'combat',
          },
        ],
        auto_fail: [
          {
            op: 'delta_resource',
            target: 'self',
            resource: 'stress',
            expr: 'dc',
            sourceTag: 'combat',
          },
        ],
      },
    },
    {
      id: 'ai_seduce_master',
      label: 'Seduce the Master',
      description: 'Make a romantic or flirty move on the Master.',
      kind: 'check',
      roles: ['maid', 'head_maid', 'apprentice_maid'],
      when: 'res.favor >= 2',
      weightExpr: '1',
      checkId: 'seduction',
      attrMode: 'highest',
      targetRoles: ['master'],
    },
    {
      id: 'ai_comfort_ally',
      label: 'Comfort Staff',
      description: 'Calm down or cheer up a stressed character (or steady yourself).',
      kind: 'check',
      roles: ['maid', 'head_maid', 'butler', 'apprentice_maid', 'apprentice_butler'],
      when: 'res.stress > 0',
      weightExpr: '1',
      checkId: 'comforting',
      attrMode: 'highest',
      dcExpr: '6',
      onOutcomeActions: {
        deep_comfort: [{ op: 'delta_resource', target: 'self', resource: 'stress', expr: '-2d6', sourceTag: 'comfort' }],
        comfort: [{ op: 'delta_resource', target: 'self', resource: 'stress', expr: '-1d6', sourceTag: 'comfort' }],
      },
    },
    {
      id: 'ai_random_event',
      label: 'Trigger Random Event',
      description: 'Spend 1d6 Favor to spark a sudden mansion Random Event.',
      kind: 'spend',
      roles: ['maid', 'apprentice_maid'],
      when: 'res.favor >= 6',
      weightExpr: '1',
      spendId: 'trigger_random_event',
    },
  ],
};

// ---------------- Catalog Entry Contents (In-Tabletop Only) ----------------

const CORE_RULES_MD = `##<!-- LITRPG_LB_RULES -->
# Maid RPG: Core Rules & In-Tabletop Adaptations

## Core Action Resolution
- Roll \`1d6 * Attribute\`. Compare to target Difficulty: 4–6 minimum, 6–8 amateur-hard/pro-easy, 8–10 pro-only, 10+ difficult even for pros.
- Attribute \`0\` always auto-fails actions using that attribute.

## Combat (Simultaneous Opposed Rolls)
- Both sides roll \`1d6 * relevant Attribute\`. Allies sum their Attack Powers.
- Loser takes Stress = \`floor(winnerTotal / loserAttr)\`, or full \`winnerTotal\` if \`loserAttr == 0\`.
- Tie = stalemate (no Stress). Voluntary concede avoids Stress by obeying the winner.

## Maid Uniform Integrity Penalties (Applied to Die Roll, min 0)
- Headdress: \`-2\` | Apron: \`-1\` | Blouse: \`-1\` | Skirt: \`-1\` | Underwear: \`-1\` | Stockings: \`-1\`
- Suspended while wearing a Costume Change, or for Butlers, Masters, or the \`Absolute Maid\` Will Power.

## Stress & Favor
- \`Spirit = Will * 10\`, starting \`Favor = Affection * 2\`.
- When \`Stress > Spirit\`: triggers **Stress Explosion** (or **Tragedy** if caused by Romantic Activities — lose \`4d6\` Favor and roll Affection/Will DC 8 without Favor).
- Stress Explosion recovers \`1\` Stress per **in-game minute** (tracked via \`world_time_handler\` or turns) until Stress reaches \`0\`.
- Favor spends: \`1\` = \`-1\` Stress; \`1d6\` = \`+1\` to die roll or attribute; \`newLevel * 10\` = raise attribute by +1; \`1d6\` = Random Event (not Head Maid/Butler) or Normal Event; \`10\` (typical) = Costume Change.
- Favor cannot be spent while losing Favor. Below \`0\` = dismissal unless lowering an attribute (\`newLevel * 10\` Favor; Butlers \`newLevel * 5\`; Apprentices cannot lower attributes).

## Mansion Daily Schedule & Play Styles
- Schedule: Morning (wake/breakfast/laundry) → Noon (lunch/cleaning/snack) → Evening (walk/dinner) → Night (bath/bed) → Late Night.
- Play Styles: Completely Random, Favor Race, Scenario-Based.

## NPC Guidelines
- Zako/Mook: Attr 1, Spirit 0 | Minor Enemy/Master: Attr 2, Spirit 0–5 | Average Enemy: Attr 3, Spirit 0–15 | Scenario Boss: Attr 4, Spirit 5–15 | Super Boss: Attr 5, Spirit 5–15 | God?: Attr 6, Spirit 10–20.
- NPCs have no Stress Explosions; exceeding Spirit defeats/incapacitates them.

## Omitted Off-the-Board / IRL Activities
The following tabletop-external rules are intentionally omitted or adapted to stay strictly in-story:
- **GM-swapping omitted:** Costume #65 \`Master\`, Item #366 \`Master Screen\`, Optional Rule "Everyone Is The Master?".
- **Physical stunts / out-of-game rules omitted:** Costume #24 \`Pajamas\` (sleeping IRL), Costume #66 \`Hero Suit\` (IRL pose/shout + wall-clock limit), physical dice-collection swaps in Item #146, physical name-stamping in Item #354, IRL player-taunting in Costume #15.
- **Wall-clock timers converted to in-game minutes:** All Stress Explosion recovery and timed powers/costumes/items use in-game minutes instead of real-world stopwatches.
- **IRL calendar/dialect gates adapted:** Seasonal costumes (#21, #62) check in-game weather/date; Stress Explosion 65–66 uses Master/Storyteller Choice instead of seat order.
`;

const ARCHETYPES_MD = `##<!-- LITRPG_LB_ARCHETYPES -->
# Maid RPG: Maid Types, Colors, Roots & Stress Explosions

## Maid Types (Roll 1d6 twice; duplicates stack)
1. **Lolita:** Luck +1, Athletics -1 — Childish, innocent, cute, sweet.
2. **Sexy:** Cunning +1, Will -1 — Charming, coquettish, glamorous.
3. **Pure:** Affection +1, Cunning -1 — Pure, maidenly, clean, fragile.
4. **Cool:** Skill +1, Affection -1 — Composed, expressionless, doll-like.
5. **Boyish:** Athletics +1, Skill -1 — Wild, energetic, vigorous.
6. **Heroine:** Will +1, Luck -1 — Earnest, single-minded, tries her best.

## Maid Color Table (d66)
- 1x: Red, Purple, Orange, Pink, Brown, Vermillion
- 2x: Purple, Blue, Green, Sky Blue, Navy, Indigo
- 3x: Orange, Green, Yellow, Cream, Beige, Gold
- 4x: Pink, Sky Blue, Cream, White, Gray, Silver
- 5x: Brown, Navy, Beige, Gray, Black, Metallic
- 6x: Vermillion, Indigo, Gold, Silver, Metallic, Transparent/Rainbow

## Maid Roots (d66)
11–12 Debts | 13–14 Slave | 15–16 Mistress | 21–22 Revenge | 23–24 Orphan | 25–26 Illegitimate Child | 31–32 Hereditary Maid | 33–34 Self Punishment | 35–36 Unrequited Love | 41–42 Business | 43–44 Infiltrator | 45–46 Loyalty | 51–52 Childhood Friend | 53–54 Admirer of Maids | 55–56 Returning a Favor | 61–62 Distant Relative | 63–64 Bridal Training | 65–66 Who Knows?

## Stress Explosions (d66)
11–12 Alcohol/Drugs | 13–14 Stealing | 15–16 Violence | 21–22 Gambling | 23–24 Racing | 25–26 Teasing | 31–32 Mischief | 33–34 Running Away | 35–36 Complaining | 41–42 Seclusion | 43–44 Crying | 45–46 Rampage | 51–52 Shopping | 53–54 Sleep | 55–56 Binge | 61–62 Prayer | 63–64 Spoiled Child | 65–66 Master/Storyteller Choice
`;

const QUALITIES_MD = `##<!-- LITRPG_LB_TRAITS -->
# Maid RPG: Special Qualities (d66) & Secondary Subtables (1d6)

## Main Table (11–36 Direct, 41–66 ★ Roll 1d6 on Subtable)
11 Glasses | 12 Freckles | 13 Sickly | 14 Quiet | 15 Easygoing | 16 Neat Freak
21 Brown Skin | 22 Albino | 23 Shy | 24 Actually A Guy | 25 Overactive Imagination | 26 Greedy
31 Elf Ears | 32 Nekomimi | 33 Android/Gynoid | 34 Vampire | 35 Princess | 36 Angel/Devil
41 ★ Uniform | 42 ★ Symbol | 43 ★ Delinquent | 44 ★ Accent | 45 ★ Hairstyle | 46 ★ Accessory
51 ★ Relationship/Perversion | 52 ★ Criminal Tendencies | 53 ★ Injury | 54 ★ Tragic Love | 55 ★ Dark Past | 56 ★ Trauma
61 ★ Secret Job | 62 ★ Membership | 63 ★ Shapeshifter | 64 ★ Monster | 65 ★ Magic | 66 ★ Absurd

## Secondary Subtables (1d6 each)
- **(41) Uniform:** 1 Tights, 2 China Dress, 3 Armor, 4 Bondage, 5 Miniskirt, 6 Kappougi
- **(42) Symbol:** 1 Skull, 2 Bat, 3 Cross, 4 Yin-Yang, 5 Star, 6 Card Suit
- **(43) Delinquent:** 1 Cigarettes, 2 Tattoo, 3 Sunglasses, 4 Bad Expression, 5 Piercings, 6 Rough Speak
- **(44) Accent:** 1 Southern, 2 British, 3 Pidgin English, 4 Meow, 5 Knight, 6 Foreigner
- **(45) Hairstyle:** 1 Long Ringlets, 2 Dumplings, 3 Mesh, 4 Curly Hair, 5 One Eye Hair, 6 Antenna Hair
- **(46) Accessory:** 1 Collar, 2 Large Ribbon, 3 Spike, 4 Chains, 5 Black Leather Gloves, 6 Pet
- **(51a) Relationship:** 1 Sibling, 2 Childhood Friends, 3 Mentor, 4 Friendly Rival, 5 Ex-Lover/Love Rival, 6 Vengeance
- **(51b) Perversion:** 1 Nymphomaniac, 2 Sadist, 3 Masochist, 4 Womanizer, 5 Likes Them Young, 6 Exhibitionist
- **(52) Criminal Tendencies:** 1 Killer, 2 Pyromaniac, 3 Kleptomaniac, 4 Addict, 5 Otaku, 6 Stalker
- **(53) Injury:** 1 Patchwork, 2 One Eye, 3 Burns, 4 Whip Scars, 5 Bandages, 6 Blind
- **(54) Tragic Love:** 1 Separations, 2 Lover Died, 3 Killed Your Lover, 4 Former Prostitute, 5 Betrayal, 6 Stalker Damage
- **(55) Dark Past:** 1 Former Delinquent, 2 Former Killer, 3 Amnesiac, 4 Bad Reputation, 5 Wanted, 6 Runaway
- **(56) Trauma:** 1 Suicide Attempts, 2 Killed Your Parents, 3 Saw Parent Die, 4 Sibling Hate, 5 Family Breakup, 6 Abusive Parents
- **(61) Secret Job:** 1 Assassin, 2 Hacker, 3 Scientist, 4 Doctor/Pharmacist, 5 Doujin Artist, 6 Pro Creator
- **(62) Membership:** 1 Evil Secret Society, 2 Secret Agency, 3 Cult, 4 Political Organization, 5 Shadow Clan, 6 Government Official
- **(63) Shapeshifter:** 1 Fox, 2 Spider, 3 Raven, 4 Bunny, 5 Tiger/Lion, 6 Snake
- **(64) Monster:** 1 Mermaid, 2 Zombie/Mummy, 3 Werewolf, 4 Succubus, 5 Ghost, 6 Shinigami
- **(65) Magic:** 1 Priestess, 2 Onmyouji, 3 Fortuneteller, 4 Western Magician, 5 Devil Summoner, 6 Necromancer
- **(66) Absurd:** 1 Alien, 2 Cyborg, 3 Runaway Ninja, 4 Magical Girl, 5 Fairy, 6 Mutant
`;

const POWERS_WEAPONS_MD = `##<!-- LITRPG_LB_POWERS -->
# Maid RPG: Maid Powers (36) & Maid Weapons (d66)

## Maid Powers (Roll 1d6 on Highest Attribute Table; 2 if Attribute Sum <= 9)
- **Athletics:** 1 Super Evasion (1d6 Stress: avoid 1 attack) | 2 Iron Wall (defend up to 2 others) | 3 Trespass (1d6 Stress: intrude on scene/World for Two) | 4 Weapon From Nowhere (unopposed surprise attack) | 5 Giant Weapon (+1 Athletics attacking) | 6 Ultimate Retort (2 Stress: undefendable retort)
- **Affection:** 1 Maiden's Tears (2d6 Stress: unrefusable request) | 2 World for Two (1d6 Stress: 5 in-game min private space) | 3 Power of Friendship (take 1d6 Stress to heal 2d6) | 4 Cooked With Love (eaters heal 1d6 Stress) | 5 Windows of the Soul (+2 Favor gained) | 6 Passionate Gaze (1d6 Stress to gain 1d3 Favor)
- **Skill:** 1 Lock Picking (enter any room, even World for Two) | 2 Stalking (undetectable tailing) | 3 Lie Detector (1 Stress: force lie admission) | 4 Ultimate Menu (+1 Skill cooking) | 5 Instant Cleaning (+1 Skill cleaning) | 6 4-D Dress (produce any mansion item from uniform)
- **Cunning:** 1 Punishment (unopposed punishment for mistakes) | 2 Instant Restraint (Cunning vs Athletics: restrain target) | 3 Coercion (Cunning vs Athletics: tear/damage clothes) | 4 Trap (pre-laid battle trap) | 5 Fake Crying (use Cunning for Affection) | 6 Mockery (+2 Stress when mocking someone taking Stress)
- **Luck:** 1 Karma (dodge with Luck; 10+ deals double Stress) | 2 Saw It (declare witnessing an event) | 3 Teleport (instant mansion movement) | 4 Escape (flee battle, 0 Stress) | 5 Foreboding (sense imminent danger) | 6 Chance Meeting (2 Stress: new NPC is an old acquaintance)
- **Will:** 1 Immune to Pain (0 Stress in battle) | 2 Crisis Adrenaline (1d6 Favor: add Athletics roll to Stress) | 3 Persistence (-1 to all Stress taken) | 4 Tenacity (2 Stress: rise after defeat) | 5 Hard Work (+3 final result to Skill rolls) | 6 Absolute Maid (no uniform penalties)

## Maid Weapons (d66, Cosmetic / Flavor)
11 Mop/Broom | 12 Stun Gun | 13 Kitchen Knife | 14 Frying Pan | 15 Vase/Bottle/Pot | 16 Hand-to-Hand
21 Revolver | 22 Machinegun | 23 Rifle | 24 Bomb/Grenade | 25 Bazooka | 26 Ray Gun
31 Metal Pipe/Nail Bat | 32 Hammer | 33 Scythe | 34 Kung Fu Weapon | 35 Chainsaw | 36 Wooden Sword/Staff
41 Axe/Hatchet | 42 Morningstar | 43 Western Sword | 44 Whip | 45 Spear/Lance | 46 Exotic Weapon
51 Knife/Scalpel | 52 Chain/Rope | 53 Claws | 54 Katana | 55 Shuriken/Kunai | 56 Halberd/Pole Arm
61 Summoning | 62 Magic | 63 Psychic Powers | 64 Book | 65 Internal Weapons | 66 Religious Symbol
`;

const BUTLERS_ROLES_MD = `##<!-- LITRPG_LB_ROLES -->
# Maid RPG: Head Maid, Butlers & Apprentices

## Head Maid (Max 1 per Mansion)
- Cannot hold if Favor hit 0 and attributes were lowered.
- **Advantages:** May suppress Stress Explosion for temporary \`-1\` to all attributes; can order maids to do housework (gaining half their Favor rounded down, bonus); \`+1\` die vs other maids in combat/seduction.
- **Disadvantages:** Cannot create Random Events; loses half of other maids' GM Favor penalties; demoted at \`0\` Favor.

## Butlers (Max 1 per Mansion, 2+ Maids)
- **Attributes:** Athletics/Affection/Skill/Cunning \`floor(2d6/2)\`, Luck \`floor(2d6/3)\`, Will \`2d6\`. Start with 2 Butler Types, 2 Butler Powers, 2 Qualities, 2 Weapons, 1 Root.
- **Advantages:** Suit immune to uniform penalties; higher attributes & Butler Powers.
- **Disadvantages:** No Stress Explosions (must spend Favor to drop below Spirit); no timed Stress recovery; cannot trigger Random Events; auto-loses combat vs Master/maids unless ordered; attribute-sacrifice yields \`5x\` new level Favor.
- **Butler Types (1d6):** 1 Shadow (ATH+1) | 2 Elite (CUN+1) | 3 Monster (ATH+1) | 4 Partner (AFF+1) | 5 Gothic (SKL+1) | 6 Veteran (Any+1).
- **Butler Roots (1d6):** 1 Hatred | 2 Ambition | 3 Contract | 4 Affection | 5 Loyalty | 6 Family.
- **Butler Powers (1d6 per Type):**
  - *Shadow:* 1 Super Evasion, 2 Lock Picking, 3 Stalking, 4 Surprise Attack (+10 first weapon attack), 5 Saw It, 6 Now You See Him...
  - *Elite:* 1 Support (1d6 Favor: +/-1 ally die), 2 Intrigue, 3 Knowing Laugh, 4 Insight, 5 Trap, 6 Futile (block enemy powers/Favor)
  - *Monster:* 1 Person Inside, 2 Fighting Spirit (+1 die vs non-butlers), 3 Eerie, 4 Limiter (2 attacks, 10 Stress each), 5 Giant Weapon (+1 ATH), 6 Berserker
  - *Partner:* 1 Backup (prevent maid Favor loss), 2 World for Two (5 in-game min), 3 Twisted Love (Favor gained reduces Stress), 4 Deep Trust (+2 Favor from Master), 5 Bonds of the Heart (+2 Favor), 6 Two As One (absorb Master's Stress)
  - *Gothic:* 1 Punishment, 2 Lie Detector, 3 Old Hand, 4 As Expected (2 Favor: tie Luck resist), 5 Foreboding, 6 Consequences (3 Favor: reroll)
  - *Veteran:* 1 Invincible (0 Stress from Attr <= 2), 2 Crisis Adrenaline, 3 Connections, 4 Chance Meeting, 5 Manly Tears, 6 Meatshield (absorb Stress for 2 allies)
- **Butler Special Qualities (d66):** 11 Glasses, 12 Sunglasses, 13 Furrowed Brows, 14 Quiet, 15 My Pace, 16 Shibui, 21 Brown Skin, 22 Narrow Eyes, 23 Knight Talk, 24 A Woman, 25 Giant, 26 Muscular, 31 Attractive, 32 Misshapen Body, 33 Android, 34 Vampire, 35 White Eyes, 36 Emaciated, 41 Bishonen, 42 Sadist, 43 Sibling, 44 Sportsman, 45 Patchwork, 46 One Eye, 51 Burns, 52 Masochist, 53 Former Mercenary, 54 Amnesiac, 55 Wanted, 56 Secretly an Assassin, 61 Hacker, 62 Doctor, 63 Shadow Clan, 64 Mummy, 65 Priest, 66 Cyborg.
- **Butler Weapons (d66):** 11 Striking Martial Arts, 12 Grappling Martial Arts, 13 Security, 14 Tank, 15 Combat Helicopter, 16 Torture Implements, 21 Handgun, 22 Machinegun, 23 Rifle, 24 Bomb/Grenade, 25 Bazooka, 26 Ray Gun, 31 Devil Power, 32 Hammer, 33 Scythe, 34 Kung Fu Weapon, 35 Chainsaw, 36 Wooden, 41 Axe/Hatchet, 42 Morningstar, 43 Western Sword, 44 Whip, 45 Spear, 46 Exotic, 51 Knife/Scalpel, 52 Chain/Rope, 53 Claws, 54 Katana, 55 Beam Attack, 56 Fire, 61 Summoning, 62 Magic, 63 Psychic Powers, 64 Book, 65 Internal, 66 Religious Symbol.

## Apprentices (Optional)
- **Apprentice Maid:** 1 Type (1–2 Lolita, 3–4 Pure, 5–6 Heroine); all attributes \`-1\` (min 0); no Maid Powers; 1 Physical + 1 Mental Complex; dismissed instantly at Favor < 0; full maids/butlers mirror Favor awards (non-romantic); maids cannot spend Favor in combat against them.
- **Apprentice Butler:** 1 Type (1–2 Shadow, 3–4 Elite, 5–6 Partner); Maid Special Qualities table; all attrs \`floor(2d6/3)\`; no Butler Powers; 1 Weapon; age \`3d6+5\`; dismissed instantly at Favor < 0.
`;

const MASTERS_MANSION_MD = `##<!-- LITRPG_LB_STAGE -->
# Maid RPG: Masters & Mansion Creation

## Master Creation (Max 1 per Mansion; GM-controlled or In-Story Role)
- **Attributes:** Athletics/Affection/Skill/Cunning/Luck \`floor(2d6/4)\`, Will \`2\` (Spirit \`20\`). No Favor or uniform penalties.
- **Master Types (1d6):** 1 Small Child (2d6), 2 Legitimate Child (5+2d6), 3 Layman (8+2d6), 4 Natural Born (12+2d6), 5 Aristocrat (d66), 6 Recluse (d66+10).
- **Power Sources (2d6, roll twice):** 2 None, 3 Fear, 4 Magical Power, 5 Blood Ties, 6 Military Might, 7 Assets, 8 Political Power, 9 Mansion, 10 Talent, 11 Renown, 12 Popularity.
- **Session Orders:** Expend 1 Power Source for an absolute instant success matching that source. Losing all Power Sources ends Master status. Surviving a session grants +1 chosen Power Source.
- **Master Stress Explosion:** While active, maids cannot remove Stress by passage of time.
- **Master Special Qualities (d66):** 11 Glasses, 12 Sickly, 13 Royalty, 14 Quiet, 15 My Pace, 16 OCD, 21 Brown Skin, 22 Albino, 23 Shy, 24 Cross-Dresser, 25 Imagination, 26 Hermaphrodite, 31 Bishonen, 32 Noble Hair, 33 Hedonist, 34 Vampire, 35 Otaku, 36 Angel/Devil, 41 Lecherous, 42 Sadist, 43 Masochist, 44 Handicapped, 45 Scars, 46 Kidnapped, 51 Capable Sibling, 52 Family Hate, 53 Professional Criminal, 54 Amnesiac, 55 Artist, 56 Evil Emperor, 61 Undead, 62 Scientist, 63 Oracle, 64 Magician, 65 Priest, 66 Maid Quality (41–66).

## Mansion Creation
- **Worlds (1d6 + Dreaming Maids):** 1 Fantasy, 2 Early Modern, 3 Contemporary, 4 Space, 5 Cyber, 6 Post-Apocalyptic, (7) Wild Kingdom, (8) Old West, (9) Old Edo.
- **Moods (1d6):** 1 Romance, 2 Light, 3 Action, 4 Hard, 5 Dark, 6 Horror.
- **Appearances (1d6 per World):**
  - *Fantasy:* Castle, Palace, House, Ruins, Tower, Dungeon
  - *Early Modern:* Castle, Palatial Residence, House, Ruins, Bar, Military Installation
  - *Contemporary:* Business, Palatial Residence, House, Ruins, Room, Laboratory
  - *Space:* Warship, Extravagant Spaceship, Colony, Second-Hand Spaceship, Private Planet, Artificial Planet
  - *Cyber:* Palatial Residence, Business, Office, Ruins, Room, Corporate
  - *Post-Apocalyptic:* Castle, Underground Facility, Fortress, Ruins, Tower, Prison
  - *Wild Kingdom:* Treehouse, Fortress, Huts, House, Ruins, Palatial Residence
  - *Old West:* Palatial Residence, Saloon, Casino, Church, Ranch, The Open Road
  - *Old Edo:* Castle, Ninja Village, Samurai Residence, Tenement, Red Light District, Shinto Shrine
- **Special Facilities (d66, roll twice):** 11 Beach, 12 Large Bath, 13 Open-Air Bath, 14 Indoor Pool, 15 Outdoor Pool, 16 Tennis Court, 21 Perfect Shielding, 22 Soundproof, 23 Preliminary Construction, 24 Mobility, 25 Barrier (-10 attacks vs mansion), 26 Electromagnetic Isolation, 31 Game Room, 32 Medical Room, 33 Religious Facility, 34 Secret Annex, 35 Canopied Bed, 36 Traces of Memories, 41 Self-Destruct Switch, 42 Strategic Preparations, 43 Treasury (+1 Master Power Source), 44 Stable, 45 Jungle, 46 Private Army, 51 Superintendent, 52 Secret Base, 53 Waste Disposal Facility, 54 Underground Kingdom, 55 Secret Passages, 56 Portrait, 61 Laboratory, 62 Otherworld Gate, 63 Hidden Room, 64 Torture Room, 65 Old Well, 66 Dungeon.
- **Encounter Table:** 1d6 mapping each PC/NPC (remaining slots = Master).
`;

const SOCIAL_TRAUMA_MD = `##<!-- LITRPG_LB_SOCIAL -->
# Maid RPG: Seduction, Romance, Tragedy, Comforting, Trauma & Complexes

## Seduction (Optional)
- Opposed roll: Seducer uses Affection or Cunning; target uses any attribute. No voluntary concede. Seducer cannot spend Favor (target can).
- Each failed attempt on the same target inflicts \`-1\` die penalty on subsequent attempts.
- **Success:** Seducer auto-wins combat vs seduced and awards Favor like a Master (cannot deduct). Seduced gains a second Favor source; conflicting seducers roll off and the seduced takes the Stress.
- **Master:** Failing seduction loses \`2d6\` Favor. Master's favorite Maid Type rolls 2d6kh1.
- **Butler:** Loses \`2d6\` Favor attempting to seduce maids, \`4d6\` for Master, \`1d6\` each order to a seduced target.

## Romantic Activities (Stress +/-)
- **Good:** Word of Love \`-1d6\` | Kissing \`-1d6\` (\`-3d6\` first) | Getting Physical \`-1d6\` (\`-3d6\` first) | Partner Works Hard \`-(1-4)d6\` | Seduce Partner \`-3d6\` (first).
- **Bad:** Insulted \`+1d6\` | Betrayed/Abandoned \`+2d6\` (\`3d6\` first) | Fight \`+2d6\` (\`3d6\` first) | Partner Seduces Another \`+(1-4)d6\` | Partner Seduced By Another \`+3d6\` | Tragedy \`+Spirit+10\`.

## Tragedy (Triggered when Romantic Stress Exceeds Spirit)
- Lose \`4d6\` Favor; roll Affection or Will DC \`8\` (no Favor). Fail → roll 1d6: 1 Attempted Suicide (rescue: Luck DC 6), 2 Harassment, 3 Scandal, 4 Seeking Comfort From Another, 5 Attack Partner, 6 Leaves Mansion.

## Comforting
- Accepting a Stress Explosion removes \`+1\` extra Stress per in-game minute per willing helper; good role-play cheers remove \`1d6–3d6\` Stress.

## Trauma Table (d66, Optional)
11 Former delinquent | 12 Former juvenile vagrant | 13 Former prostitute | 14 Social stigma | 15 Knows no love | 16 In love with brother/cousin | 21 Broken by training | 22 Miscarriage | 23 History of suicide attempts | 24 Horrible accident | 25 Kidnapped | 26 Assaulted | 31 Mistreated by parents | 32 Arrested on false charges | 33 Targeted by a stalker | 34 Betrayed by close friend | 35 Killed a close friend | 36 Betrayed a close friend (re-roll dup) | 41 Parents disappeared | 42 Witnessed parents' death | 43 Parents tried to kill you | 44 Attacked by parents | 45 Ran away from home | 46 Killed your parents | 51 Bad unrequited love | 52 Lover died | 53 Lover tried to kill you | 54 Betrayed by lover | 55 Killed your lover | 56 Major failure | 61 Family breakup | 62 Took part in something bad | 63 Wanted by the police | 64 Burdened by strong regret | 65 Destroyed your homeland | 66 Killed many people

## Physical Complexes (d66; exploiting gives +1 combat bonus)
11–12 Big Breasts | 13–14 Flat-Chested | 15–16 Short | 21–22 Tall | 23–24 Tanned Skin | 25–26 Big Butt | 31–32 Hair/Eye Color | 33–34 Scars | 35–36 Cat Tongue | 41–42 Looks Older | 43–44 Looks Younger | 45–46 Big Forehead | 51–52 Sickly | 53–54 Allergies | 55–56 Body Odor | 61–62 Sweaty | 63–64 Different Physiology | 65–66 Muscular

## Mental Complexes (d66)
11–12 Attention from Opposite Sex | 13–14 Physical Affection | 15–16 Impulsive | 21–22 No Independence | 23–24 Lousy Name | 25–26 Upbringing | 31–32 Loves Sleep | 33–34 Slow Eater | 35–36 Uncultured | 41–42 Ignorant of World | 43–44 Own Interior | 45–46 Jittery | 51–52 Belonging | 53–54 Loneliness | 55–56 Clumsy | 61–62 Forgetful | 63–64 Inexperienced in Love | 65–66 Naive Virgin
`;

const COSTUMES_MD = `##<!-- LITRPG_LB_COSTUMES -->
# Maid RPG: Costumes (Tables 1 & 2, In-Tabletop Only)

Costume Changes replace Maid Uniform penalties and Maid Powers (Stress Explosion becomes **Fainting**). Accessory costumes (\`+\`) stack and take precedence.
**Excluded off-the-board costumes:** Table 1 #65 Master (GM-swap), Table 2 #24 Pajamas (IRL sleeping), Table 2 #66 Hero Suit (IRL heroic pose & shout). Adapted to in-game time/weather: #15, #21, #61, #62.

## Table 1 (d66, In-Tabletop)
- **11 Maid (10):** Standard maid uniform rules and Maid Powers.
- **12 +Apron (5, Accessory):** Cannot remove until doing housework; +1 die housework.
- **13 +Bandages (5, Accessory, in Explosion):** ATH/SKL die = 0; ignore Stress Explosion effects.
- **14 +Restraints (7, Accessory):** Auto-lose combat (0 Stress); seducers auto-seduced by wearer instead.
- **15 Birthday Suit (5):** No Will rolls; +2 Seduction die mod. *(IRL taunting clause omitted.)*
- **16 School P.E. Clothes (10, WIL 2+):** +1 die Athletics & Will.
- **21 School Swimsuit (10/5 Lolita):** No housework; +1 die Affection & Affection Favor rolls.
- **22 Competitive Swimsuit (10/5 Boyish, ATH 3+):** No housework; +1 die at pools/lakes/beaches.
- **23 Daring Swimsuit (10/5 Sexy):** No housework; +1 Seduction die (opposite sex).
- **24 Frilly Swimsuit (6, Lolita/Pure):** No housework; +2 Affection/Luck at water venues.
- **25 Leotard (10, ATH 2+):** No housework; +2 unarmed Athletics die.
- **26 Tennis Wear (10):** Play tennis; +1 Seduction die (opposite sex).
- **31 Nurse (10, AFF/SKL 2+):** No weapons; spend Favor 1:1 to reduce others' Stress.
- **32 Shrine Maiden (20, Pure/Heroine):** +3 die vs occult; -2 Stress from occult.
- **33 Nun (20, Cool/Heroine):** Full result Stress vs occult; 2d6 Stress to reduce enemy attrs -1.
- **34 Scientist (15, Cool/Sexy):** No AFF/WIL; 1d6 Stress to invent 1 random item.
- **35 School Uniform (12, Heroine):** +1d6 Favor if same grade as Master; 1d6 Stress for free costume change.
- **36 Gothic Lolita Dress (10, Lolita):** 0 Stress on failed Seduction; auto-fails Tragedy Will roll.
- **41 China Dress (18):** +1 die Athletics & investigation/knowledge.
- **42 Military Uniform (10):** Absolute obedience; +1d6 weapon Stress & +1 mansion combat die.
- **43 Bikini Armor (15, ATH 3+):** +1 weapon die; Master cannot deduct Favor; Explosion shifts to #15 (0 Stress).
- **44 Armor/Reinforced Clothes (15, Cool/Boyish):** Explosion = Death; auto-win weapon combat vs total < 10.
- **45 Magician (15, SKL 3+):** Spend 1d6–3d6 Favor for direct Stress; 1d6 Favor barrier (-2d6 Stress).
- **46 Mistress Queen (25, SKL/CUN 3+):** Auto-win vs Masochist; force Masochist unless WIL 8+.
- **51 Bunny (5):** Keep until gaining 1+ Favor; force fight; others recover 2 Stress/in-game min.
- **52 Doctor (8):** No housework; 1d6 Stress to remove 6 Stress from another.
- **53 Secretary (15, Cool/Sexy, SKL 3+):** +2 Master action die; pause others' daily work 3/day.
- **54 Home Tutor (15, SKL 3+):** Both take 1d6 Stress daily for Master +1 attribute.
- **55 Beauty In Male Disguise (20, Boyish, WIL 3+):** +2 die all actions.
- **56 Stage Costume (10):** Non-stage maids -2 die all actions; Idol quality.
- **61 Tiger-Striped Bikini With Horns (10):** Electric Shock weapon resists Seduction. *(In-character dialect only.)*
- **62 Santa Suit (10, in-game Dec 24):** Give 30 Favor / +1 Power Source gift once/person; immune to dismissal.
- **63 Kimono (15, ceremonial):** Spirit = Will x 20; Skill vs Attr forces Kimono change.
- **64 Wedding Dress (30):** Auto-marry and auto-seduce partner; cannot revert this session.
- **66 Last Boss (All Favor, GM ok):** Enemy PC, all attrs 4, Spirit 15 (Ultimate Boss: attrs 5).

## Table 2 (d66, In-Tabletop)
- **11 +Damage (10, Accessory):** Ignore Stress; next weapon hit forces #15; +2 Favor per roll seen by Master.
- **12 +Cloak (3, Accessory):** Remove to negate 1 weapon Stress attack.
- **13 +Animal Set (5, Accessory):** Explosion = Rampage/Spoiled Child; no Favor loss except attacking Master.
- **14 +Succubus Mark (5, Accessory):** Cannot resist Seduction; if seduced, -3d6 Stress & +3d6 Favor.
- **15 +Aura (15, Accessory, in Explosion):** No timed Stress decay; +2 ATH/CUN/WIL.
- **16 +Blood Splatter (10, Accessory):** 2 Favor for Action/Horror event; opponents -1 attack die.
- **21 +Kotatsu (5, Accessory, cold weather in-game):** Immobile; 0 Stress taken; -1d6 Favor per 10 in-game min.
- **22 +Showing Some Cleavage (5/3 Sexy, Accessory):** May spend Favor on Seduction.
- **23 +Soaking Wet (7, Accessory):** Explosion = Sick; may spend Favor on Seduction; +1 bonus Favor gained.
- **25 Long Dress Shirt Only (12):** Targets must resist Seduction with Affection; seduced yield +1d6 Favor.
- **26 Underwear (5):** +2 Seduction die (opposite sex).
- **31 Gunslinger (20, WIL 3+):** Quick Draw adds SKL+ATH; Old West win triggers instant Explosion.
- **32 Sexy Dress (20/10 Sexy):** +1 Cunning; may spend Favor on Seduction; remove only after seduction.
- **33 Funeral Kimono (15):** Ghost/Zombie quality; triggers Horror Normal Event; attackers cannot decay Stress.
- **34 Camouflage (8):** Grants Handgun/Rifle/Grenade/Knife; +1 die in Wild Kingdom.
- **35 Black Cloak (20):** Secret identity; auto-succeed (0 Stress in combat); no Favor gained.
- **36 Princess Dress (10, Princess):** Acts as Master awarding Favor; 1 Power Source; abducted later.
- **41 Policewoman (10):** Revolver; Arrested Explosion; Lie Detector power.
- **42 Riding Suit (15/3 Racing, SKL 3+):** Motorcycle weapon; Trespass & Escape powers.
- **43 Track Suit/Sweats (5):** AFF -1, SKL -1, WIL +2 (+20 Spirit); -1 Seduction die.
- **44 Cheerleader (10, AFF 2+):** Assist with AFF (+2d6 AFF/Favor on success; -1d6 & shared Stress on fail).
- **45 Karate Gi (10, ATH 2+):** Hand-to-Hand +1 die; Explosion KO 3 in-game min.
- **46 Mourning Clothes (5):** Cannot enter or be forced into combat.
- **51 Savage (10, Fantasy/Wild):** Escape with +1 ally; steer Wild Kingdom events +/-1.
- **52 Twelve-Layered Kimono (10):** No Athletics rolls; halves Stress taken.
- **53 Retro Space Clothes (5, Space):** +1 die with rayguns/laser blades.
- **54 Valkyrie (20, ATH/WIL 2+):** Auto-win vs undead/immortals; Favor on NPC death.
- **55 Samurai (15, Japanese blade):** +2 die Japanese swords/polearms; housework uses ATH x 1d3.
- **56 Ninja (10, ATH 3+):** +1 ninja weapons; hide unless spotted by ATH 10+.
- **61 Plugsuit (10):** Grants Giant Robot item; bonus Favor equal to matching attributes.
- **62 Box Robo Suit (10):** +2 first attack die, +1 subsequent; +2 Stress/+1d6 Favor if Master laughs.
- **63 Secret Society Combat Tights (0, LCK 0):** Summon 2d6x10 cosmetic minions.
- **64 Mascot Costume (8, AFF 3+):** Auto-win AFF combat vs age <= 10; +1 chosen attr when fitting.
- **65 Evil General (15/10 Sexy, ATH/CUN 2+):** Change 1 Maid Type to Sexy at scenario end.
`;

// Compact TSV Items Shard (d666, strictly in-tabletop; #366 Master Screen omitted; real-time timers -> in-game min)
const ITEMS_SHARD_TSV = [
  '##<!-- LITRPG_LB_SHARD:items_d666 -->',
  '# roll\tlabel (In-tabletop d666 items; #366 Master Screen omitted; timers in game-minutes)',
  "111\tParents' Locket (Equipment) — Reduce any Stress taken by 2.",
  '112\tTypical Mask (Equipment) — Cunning 8+ hides identity; Master cannot deduct Favor while masked.',
  '113\tBlack Hole Cloak (Tool) — Sucks in NPCs at >= half Spirit Stress.',
  '114\tKiller Intent (Technique) — Affection = 0, Athletics +2; Explosion causes unconsciousness.',
  '115\tFlying Guillotine (Tool) — Auto-win physical combat vs ATH <= 2; ATH = 0 vs ATH >= 4.',
  '116\tMecha Suit (Equipment) — Absorbs 20 Stress then explodes for 1d6 Stress.',
  '121\tCard Dueling King of War (Tool) — 1d6 rolls 1-3=1, 4-6=6 in combat.',
  '122\tMah-Jongg Set (Tool) — Battles resolved via Mah-Jongg using Luck & Cunning (max 2 allies).',
  '123\tEvil Eye (Technique) — Treat opponent attr as -1 for Stress division.',
  '124\tChef of Destruction (Technique) — Cooking deals undivided Stress; actual cooking loses 1-2d6 Favor.',
  '125\tOgre Face (Technique) — Musclebound quality, Athletics +1, Will +1.',
  '126\tMysterious Vibrating Egg (Equipment) — Double Favor gained; labored breathing/distracted.',
  '131\tGargoyle Suit (Maid Uniform) — Athletics +1, Cunning +1.',
  '132\tFinest Maid Uniform in the World (Curse) — No uniform penalties; +10 Favor on equip, -10 on removal.',
  '133\tWater-Soluble Maid Uniform (Maid Uniform) — Getting wet requires ATH 10+ or melts.',
  '134\tNon-Removable Maid Uniform (Maid Uniform) — Master must unlock; +2d6 Favor and 1d6 Stress daily.',
  '135\tEye of the Tiger (Technique) — Replace 1 Maid Type with Cool (AFF -1, SKL +1, WIL +1).',
  '136\tDelusional Date Fix-up (Curse) — Explosion becomes Delusions (pairing others up).',
  '141\tRumbling Tummy (Curse) — Lose 1d6 Favor at each meal.',
  '142\tGrave Blade (Equipment) — Attack using Cunning instead of Athletics.',
  '143\tMystical Starfish Weapon (Tool) — Physical combat win instantly defeats target (0 Stress).',
  '144\tClub of Gol-Fu (Tool) — Use Skill instead of Athletics or Cunning.',
  '145\tCrazy Cosplayer Suit (Curse) — Can only seduce/be seduced by geeky qualities.',
  '146\tRole-playing Handbook (Tool) — Once per session substitute any roll result with 10. (IRL die-swap omitted.)',
  "151\tMurderer's Frying Pan (Equipment) — Frying Pan weapon, Cunning +1.",
  '152\tReverse Bat (Equipment) — NPCs taking Stress invert all attributes to (6 - current).',
  '153\tSundering Cross of Montezuma (Curse) — Cunning 8+ to refuse; disastrous Explosion.',
  '154\tOld Time Spectacles (Butler/Head Maid) — Cunning +1, Skill +1; archaic speech or Spirit = 0.',
  '155\tUnexpected Underwear (Equipment) — Master glimpse grants 1d6 Favor (once per 30 in-game min).',
  '156\tWartime Kappougi of Endurance (Maid Uniform) — Will +2, Luck -2.',
  '161\tBurdening Cross (Curse) — Cannot gain Favor from romantic encounters.',
  '162\tViscous Slimy Liquid (Equipment) — Sexy quality, Affection +2.',
  '163\tMaid Bath Towel (Maid Uniform) — Substitute uniform; +1 die bathing.',
  '164\tPyrenean Rose (Equipment) — Rose weapon, +1 Skill with flowers.',
  '165\tBig Ass Anime Sword (Tool) — Undivided Stress; disappears at session end.',
  '166\tDeadly Omega Rage Whip (Equipment) — Attack with Cunning instead of Athletics.',
  '211\tChivalrous Stand (Technique) — Once per session negate 1 attack.',
  "212\tAlchemist's Crystal (Equipment) — Will +1, +1 weapon combat die.",
  '213\tWhip of Love (Curse) — Attack with Affection; once/session heal seduced partner Stress.',
  '214\tMagical Baton (Equipment) — Costume change costs 0 Favor with in-character transformation incantation.',
  '215\tFood Mascot Suit (Maid Uniform) — +1 Seduction die.',
  '216\tLeft Arm Gun (Equipment) — Take extra Stress to add equal value to physical attack.',
  '221\tProtrusion (Technique) — Remove 2d6 Stress once/session (even in Explosion).',
  '222\tBattle Hair (Equipment) — +2 physical combat die; lost forever on first loss.',
  '223\tCoffin (Equipment) — Enemies need Will 6+ or auto-lose from fear.',
  '224\tReverse-Blade Katana (Equipment) — Non-lethal Explosions (Fleeing/Fainting).',
  '225\tPositive Thinking (Technique) — Romantic Activities only heal Stress, never deal it.',
  '226\tDrill Knuckle (Equipment) — Undivided Stress (3 uses).',
  '231\tPicaresque Glove (Equipment) — Forces Knocked Out of the Ring Explosion.',
  '232\tPoison Touch (Technique) — Target takes 1 extra Stress per in-game min until Skill 9+ treatment.',
  '233\tPhoenix Maid Uniform (Maid Uniform) — Once/session drop Stress to 0.',
  '234\tWorld-Changing Song (Technique) — Forces Reform Explosion.',
  '235\tLuchador Wrestling Mask (Maid Uniform) — +2 all action dice; no Favor gain/spend.',
  '236\tPiercing Fingers (Technique) — First physical attack is surprise (0 Stress on fail).',
  '241\tArtificial Arm (Equipment) — First combat attack auto-hits (unopposed).',
  '242\tWorld-Rending Grudge Sword (Equipment) — +2 Athletics vs evil targets.',
  '243\tGreenmerang (Equipment) — Roll twice and pick in combat.',
  '244\tCorset of Fate (Maid Uniform) — Replace 1 Type with Sexy (Will -1, Cunning +2).',
  '245\tOld Kokeshi Doll (Equipment) — Nostalgia weapon (AFF/WIL/CUN).',
  '246\tDemonic Poison War Elephant (Curse/Pet) — Doubles Stress taken; killing it deals Spirit+10.',
  '251\tAnnelids (Technique/Pet) — First attack auto-hits unopposed.',
  '252\tDeath Reaper (Curse/Pet) — Die rolls of 6 count as 0; transfers on Explosion.',
  '253\tPioneer (Pet) — Attr 4 robot fights for you; cannot climb stairs.',
  '254\tMark of the Scapegoat (Curse) — Attracts occult/demonic attackers.',
  '255\tAnti-Lock Blade (Equipment) — Functions as Lock Picking power.',
  '256\tHeavy Spear (Equipment) — Athletics -2, Affection +2.',
  '261\tDestructive Tone Deafness (Technique) — Singing auto-attacks all listeners.',
  '262\tEvil Whisper (Technique) — Forces Corruption Explosion.',
  '263\tHarisen/Paper Fan (Equipment) — 0 Stress; target cannot attack user back this session.',
  '264\tMaid Swimsuit (Maid Uniform) — Free swimsuit costume changes while staying a maid.',
  '265\tDark Battle Dress (Maid Uniform) — Once/session roll 2d6 physical attack.',
  '266\tRomantic Vessel (Facility) — World for Two cruise (-2d6 Stress or +1 Seduce).',
  '311\tRocket Pack (Equipment) — 3 Stress for Trespass; explodes for 2d6 on Stress Explosion.',
  '312\tMaid Training Exoskeleton (Maid Uniform) — Minimum attr 2; Spirit becomes Will x 5.',
  "313\tArchangel's Eye (Technique) — 2d6 Favor: reassign a seduction bond.",
  '314\tPoison Psychic Waves (Technique) — AOE attack; forces Brainwashing Explosion.',
  '315\tTerrorist Group (Pet) — +2 Cunning/Skill vs enemy groups.',
  '316\tCollar of Contests (Curse) — Complete Master order in 30 in-game min or explode.',
  '321\tAkashic Ouroboros (Technique/Pet) — Explosion = Reincarnation (change 1 Maid Type).',
  '322\tMurderous Stationary (Equipment) — +2 die vs humans; forces Panic Phase.',
  '323\tClassic Japanese Flag (Curse/Pet) — Attr 2 unruly faction follows you.',
  '324\tAngelic Demon Face (Technique) — Spend 2 Favor to negate a Tragedy.',
  '325\tPet Photograph (Technique/Pet) — Reduce Stress taken on rolls by 1.',
  '326\tPersonal Barrier (Technique) — 1d6 Stress: +2 highest attribute.',
  '331\tTear-Inducing Past (Technique) — 2d6 Stress: AFF 4+ triggers 10 in-game min Crying Explosion.',
  '332\tMemories of Powerful Foes (Technique) — On Explosion, reduce Stress by 2x recalled foes.',
  '333\tKitty Gloves (Lolita only) — Kitty Punch weapon, Luck +1 to attack.',
  '334\tThird-Stage Maid Uniform (Maid Uniform) — Free instant mode swaps (ATH+1/AFF-1, LCK+1/WIL-1).',
  '335\tChaos Fist (Technique) — Every combat roll triggers a free Random Event.',
  '336\tReindeer (Pet) — Attr 1; Santa Suit costume costs 0 Favor.',
  '341\tYuppie Shirt (Equipment) — +2 attrs vs rivals who gave you Stress.',
  '342\tMascara Bomb (Consumable) — Age -> 16, Lolita/Pure -> Sexy, Cunning +1.',
  '343\tMaid Soul (Non-Maids) — Turns wearer into a maid (keeps stats/powers).',
  '344\tShrine Maiden Satellite (Tool) — Free Shrine Maiden costume change.',
  '345\tDragon Crest (Technique) — Take 1d6 Stress in place of spending Favor.',
  '346\tChromosome Cream (Tool/Curse) — Swap sex quality; double Favor from macho acts.',
  '351\tSurvive Card (Technique) — +1 all dice; recovers 1 Stress per 5 in-game min.',
  '352\tGuardian Spirit (Technique/Pet) — Luck +1; eccentric Explosion.',
  "353\tSolomon's Flute (Equipment) — +4 die vs demonic/evil.",
  '354\tBureaucratic Soul (Curse) — Must request in-story Master approval before rolling. (IRL stamp omitted.)',
  '355\tMonocle (Equipment) — Toggle Head Maid status instantly.',
  '356\tSecond Personality (Curse) — Swaps Affection & Cunning whenever taking Stress.',
  '361\tDevil Star (Pet/Technique) — Summon Attr 3 / Spirit 10 zombie or demon squad.',
  "362\tIndra's Maid Uniform (Maid Uniform) — Immune to magic/psychic/flame/demonic/energy Stress.",
  '363\tCyber-Eye of Vecnut (Technique) — +4 die vs robots/internal weapons.',
  '364\tPapillion Mask (Equipment) — Cunning +2, Will +3; removal sets Will 0 & 20 in-game min Explosion.',
  '365\tSealed Power (Technique) — Raise 1 attr to 20 for 5 in-game min, then 20 in-game min Explosion.',
  '411\tOccult Book From Beyond (Equipment) — Summons Attr 6 / Spirit 15 Horror.',
  '412\tDekaBen (Consumable) — Instant meal for everyone.',
  '413\tMemento Music Box (Tool) — -3d6 Stress (2/session); if broken take full Spirit Stress.',
  '414\t102 Essential Maid Arts (Equipment) — +1 die when naming a new move.',
  '415\tChallenge Gong (Tool) — Forces Athletics-only boxing/wrestling ring.',
  '416\tDevil Pen (Curse) — Forces manga creation; Doujin/Pro Creator quality.',
  '421\tLetter Home (Equipment) — Speech saves from Stress Explosion (sets Stress = Spirit - 1).',
  '422\tCursed Straw Doll (Tool) — Target mirrors your Stress; -1d6 Favor per use.',
  '423\tCopycat (Pet) — Once/session copy any visible Power or Item.',
  '424\tJuicy Diary (Equipment) — Once/session -20 Stress; if read by rival, all maids -10 Favor.',
  '425\tDecisive Coin (Tool) — 50/50 coin flip resolves combat with 0 Stress.',
  '426\tShinigami Notebook (Curse) — Luck 8+ to inflict Death else self; permanent Death Reaper.',
  '431\tDesu Note (Curse) — Will 8+ to force Otaku quality else self.',
  '432\tCompromising Photos (Tool) — Cunning 8+ gives order (target takes 2d6 Stress).',
  '433\tAdamantium Chastity Belt (Curse) — Blocks/resists all seduction; magic/Skill/weapon 12+ to remove.',
  '434\tArsenal Guitar Case (Tool) — Random weapon each combat; +2d6 Favor on great portrayal.',
  '435\tRing Bought at Night Fair (Equipment) — Roots = Childhood Friends; +2 die coercing/seducing Master.',
  '436\tMaid Groupies (Pet) — 3/scenario assist adds die roll again.',
  '441\tInterfering Cockroaches (Pet) — +2 die interfering once per method.',
  '442\tMecha Beast (Pet) — Attr 4 / Spirit 10; roll 1 damages mansion (-10 Favor).',
  '443\tSuper Gleaming Protein Brothers (Pet) — Attr 2 duo act in place of owner.',
  '444\tDamaged Plushie (Tool) — Once/session pick target resistance attr for Seduction.',
  '445\tThe Holy Grail (Equipment) — Purely symbolic cup (0 bonus).',
  '446\tSkull Stone (Consumable) — Reroll into a new random item.',
  '451\tDemonic Ritual Book (Tool) — Explosion = Corruption (others AFF/WIL 12+).',
  '452\tPancho the Dog (Pet) — Fuse for Athletics +2, Luck -2 until Explosion.',
  '453\tThe Gimp (Curse/Pet) — Attr 1 / Spirit 10 silent follower.',
  '454\tLove Potion (Consumable) — Seduce with Cunning/Skill; target cannot spend Favor.',
  '455\tGovernment Cheese (Consumable) — 1d6 Favor: negate 1 lost combat roll.',
  '456\tRisky Dice (Tool) — Favor spend rolls: 1-5 = 0, 6 = 12.',
  '461\tHell Phone (Equipment) — 3/session summon Attr 3 demon.',
  '462\tPortable Changing Room (Tool) — Trespass during Costume Changes.',
  '463\tGolden Pail (Equipment) — Drop on failed roll for 1d6 unreduceable Stress.',
  "464\tDictator's Switch (Equipment) — 2d6 Favor removes 1 PC for 10 in-game min (2nd use = coup).",
  '465\tRed and Blue Candies (Consumable) — Change 1 Type to Lolita/Sexy for 10 in-game min.',
  '466\tProduction Model Maid Robot (Pet) — +2 housework die; splits Favor (30 = full maid).',
  '511\tMaster Capturing Cage (Tool) — Temporarily strips Master privileges until released.',
  '512\tReset Button (Tool) — All PCs return to starting Favor.',
  '513\tGiant Growth Formula (Consumable) — 30 in-game min: +3 ATH/WIL, no SKL/LCK.',
  '514\tShrinking Formula (Consumable) — 30 in-game min: +3 SKL/LCK, no ATH/WIL.',
  '515\tGod of Romance (Pet) — Seduce with any attr & spend Favor on Seduction.',
  '516\tEnigmatic Silver Key (Tool) — Shift World to Fantasy.',
  '521\tTam-Tam Seed (Tool) — Shift World to Wild Kingdom.',
  '522\tFertility Goddess Milk (Consumable) — 3 in-game days: replace 1 Type with Sexy.',
  '523\tSecret Key (Tool) — Opens secret training room event.',
  '524\tHot Spring Resort Tickets (Tool) — Refuse gift only on AFF < 8.',
  '525\tTexas-Sized T-Bone Steak (Consumable) — Sets Stress to 0.',
  '526\tMurder Condom (Consumable) — Master ATH 10+ or no more seductions this scenario.',
  '531\tCertificate For One Order (Tool) — Issue 1 absolute order to Master.',
  '532\tAngelic Rebirth Statue (Tool) — Replace 1 Maid Type with any choice.',
  '533\tFir Seeds (Equipment) — NPCs target wearer first.',
  '534\tPuppy Soba (Curse) — Puppy Girl quality; Explosion = Get Teased.',
  '535\tFriend (Pet) — 2/session: -1d6 Stress at Spirit cap.',
  '536\tGrecian Poisonous Snake (Pet) — Life-stakes duel; PC returns after 20 in-game min.',
  '541\tEasily-Broken Vase (Tool) — Cunning 6+ frames rival (-4d6 Favor).',
  '542\tCat With A Million Lives (Pet) — Grants 1 Power Source, then Spirit+30 Stress.',
  '543\tDo Your Life Over Machine (Equipment) — Recreate character from scratch.',
  '544\tCommand Curse (Technique) — 3/session command rolled Encounter target.',
  '545\tFriendship Overcomes Evil (Technique) — Ally with an enemy NPC for 1 combined attack.',
  '546\tSnapmaid Dragon (Limited) — Transform maid into stat-adding weapon.',
  '551\tUltimate Overdrive Omega Plus (Consumable) — Once/lifetime deal full Spirit Stress.',
  '552\tHeavy Metal Roadie (Pet) — Deals floor(Spirit/2)+2 Stress.',
  '553\tThe Only Neat Thing to Do (Technique) — Sacrifice self to cleanly resolve all problems.',
  '554\tRed Rice (Lolita only) — Replace Lolita with Pure or Heroine.',
  '555\tViolet Rose (Tool) — Once/session -20 Stress to another maid.',
  '556\tFan Survey Card (Consumable) — +3d6 Favor and Stress = 0.',
  '561\tMemory Fragment (Consumable) — Cure Amnesia; gain 2 new Qualities.',
  '562\tTrue Nature (Technique) — +1 random Quality and +2 chosen attr.',
  '563\tOnce In A Lifetime Request (Technique) — Unignorable request.',
  '564\tCrested Ibis (Pet) — End Explosion (Stress 0) or instant-KO NPC.',
  '565\tBridal Night Rights (Technique) — Uninterruptible night with Master.',
  '566\tEarth-Destroying Bomb (Consumable) — World becomes Post-Apocalyptic.',
  '611\tCarnivorous Refrigerator (Curse/Pet) — 1d6 Favor + Luck 10+ for item, else 10 in-game min timeout.',
  '612\tStairs of Legend (Facility) — Body swap two characters (5 in-game min cooldown).',
  '613\tExecution Pit (Facility) — Drop for 3d6 Stress instead of Favor loss.',
  '614\tDark Temple (Facility) — -1 Will rolls, Will Powers disabled.',
  '615\tDragon God Pond (Facility) — Luck 8+ to enter or leave mansion.',
  '616\tImperial Mausoleum (Curse) — Favor awards reduced by 2.',
  '621\tRose Gate (Facility) — -1 die day, +1 die night.',
  '622\tMirror Seal Hallway (Facility) — Break mirror to shift Mood to Horror.',
  '623\tZen Rock Garden (Facility) — Scenes here heal 1d6 Stress.',
  '624\tSurveillance Cameras (Facility) — Master/Head Maid/Butler see all secrets.',
  '625\tUnderground Arena (Facility) — +1 fight die; Explosion = Fainting.',
  '626\tWhat-If Box (Facility) — 2d6 Favor switches World & interrupts Random Event.',
  '631\tCreepy Laboratory (Facility) — Replaced maid in shed on Explosion.',
  '632\tSealed Room (Facility) — Triggers Horror Normal Event when disturbed.',
  '633\tPopular Guy Cell (Facility) — Males cannot seduce females.',
  '634\tUnpopular Guy Cell (Facility) — Unseduced males gain half Favor.',
  '635\tHook Shot (Equipment) — Forces Stunned Explosion.',
  '636\tPipe Organ of Memories (Tool) — Heal 2d6 Stress to all listeners.',
  '641\tDoberman (Pet) — Attr 3 / Spirit 10 guard dog (respawns in 15 in-game min).',
  '642\tCrocodile Plushie (Pet) — Attr 3 / Spirit 10; +1 ATH/WIL die for female allies.',
  '643\tNuclear Missile (Master only) — 1/session free Military Might Power Source.',
  '644\tNo Pets Allowed (Curse) — Disables Pet items.',
  '645\tBed Where Everyone Sleeps (Facility) — +1d6 Favor at bedtime.',
  '646\tIndependent Territory (Facility) — +1 Mansion Power Source for Master.',
  '651\tCarnivorous Pit (Facility) — Free Teleport/Lock Picking; 1-2 on 1d6 = 10 in-game min timeout.',
  '652\tP.E. Shed (Facility) — Free World for Two (auto-seduces).',
  '653\tSecret Garden (Facility) — +1d6 romantic Favor/Stress; roll 2d6 seducing.',
  '654\tUnseen Resident (Curse/Pet) — Stress caps at Spirit-1; cannot gain Favor.',
  '655\tBelfry Full of Bats (Facility) — Vampire PC becomes Master or Master turns Vampire.',
  '656\tGallows (Curse) — Favor < 0 executes instead of dismissal.',
  '661\tSpiritual Force Field (Curse) — First Explosion returns as Ghost/Zombie; second erases.',
  '662\tSecret Construction Plant (Technique) — Clone/Robot returns 5 in-game min after Explosion death.',
  '663\tMists of Ignorance (Facility) — Only Normal Events; seals mansion.',
  '664\tSinister Ravens (Curse) — Everyone gets Luck -2 (min 0).',
  '665\tHell Well (Facility) — 1d6 Favor resurrects dead as Ghost/Immortal.',
  '666\tBanana Peel (Curse) — Any rolled 1 auto-fails.',
].join('\n');

const WEATHER_SHARD_TSV = [
  '##<!-- LITRPG_LB_SHARD:weather_d66 -->',
  '# roll\tweather (d66)',
  '11\tSudden downpour. Hurry and take the laundry in.',
  '12\tGentle rain falls. Cannot dry laundry outside today.',
  '13\tIntense downpour threatening a flood.',
  '14\tSoothing steady rain.',
  '15\tFierce rain pounding on the roof.',
  '16\tRain passes; a beautiful rainbow lifts everyone’s mood.',
  '21\tCirrocumulus clouds; rain unlikely.',
  '22\tCirrostratus clouds casting a solar halo.',
  '23\tAltocumulus "sheep clouds" drifting overhead.',
  '24\tCumulonimbus thunderheads towering above.',
  '25\tNimbostratus rain clouds gathering.',
  '26\tCumulus clouds painted across the sky.',
  '31\tNice weather; perfect for laundry.',
  '32\tClear, cloudless, hot day.',
  '33\tStrong UV rays; best stay indoors.',
  '34\tWarm, pleasant sunlight on the veranda.',
  '35\tClear yet inexplicably gloomy day.',
  '36\tWeather suddenly turns mild and inviting.',
  '41\tCold day; heater or shared warmth beckons.',
  '42\tChilly wind; grab a shawl or cardigan.',
  '43\tPleasant temperature, neither hot nor cold.',
  '44\tJust a little warm.',
  '45\t30°C heat; everyone is sweating.',
  '46\tScorching heat above body temperature.',
  '51\tStrong winds rattling the mansion windows.',
  '52\tUnusually high humidity; everything feels damp.',
  '53\tUnusual dryness; everyone is thirsty.',
  '54\tDistant thunder rolling 10 seconds after the flash.',
  '55\tLightning strikes the mansion directly!',
  '56\tMild earthquake.',
  '61\tHail raining down from the sky.',
  '62\tSleet splattering the grounds.',
  '63\tOccasional snow for great atmosphere.',
  '64\tA foot of snowfall — perfect for playing in.',
  '65\tBlizzard threatening to bury the mansion.',
  '66\tMajor earthquake!',
].join('\n');

const NORMAL_EVENTS_MD = `##<!-- LITRPG_LB_EVENTS:normal -->
# Maid RPG: Normal Events (6 Moods, d66)

- **Romance:** 11–12 Master encourages least active (+1d6 Favor) | 13–14 Accidental kiss (highest ATH +2d6 Favor) | 15–16 Lap pillow (+1d6 Favor) | 21–22 Frayed uniform thread (lowest LCK) | 23–24 Lowest WIL cries 5 in-game min | 25–26 Opposed roll for 10 in-game min alone with Master | 31–32 Highest LCK birthday | 33–34 Master walks in on changing (+1d6 Favor) | 35–36 Love letter (+1 seduce) | 41–42 Forced seduction (lowest AFF) | 43–44 Spilled tea (-1d6 Favor) | 45–46 Eyes meet (+1 seduce) | 51–52 Accidental touch (+1 seduce) | 53–54 First seduced triggers Tragedy | 55–56 Top 2 stressed comfort each other (0 Stress) | 61–62 Highest SKL gains Trauma | 63–64 Sprained ankle (lowest SKL, ATH -1) | 65–66 Top Favor is Master's sister.
- **Light-Hearted:** 11–12 Encouragement (+1d6 Favor) | 13–14 No toilet paper (lowest CUN) | 15–16 Rotten ingredients (-2d6 Favor) | 21–22 Frayed uniform | 23–24 Stairs crash (2d6 Stress) | 25–26 Stray cat (ATH/AFF 8+) | 31–32 Ruined food (-1d6 Favor) | 33–34 Caught changing (+1d6 Favor) | 35–36 Compromising book (1 order to Master) | 41–42 Forced seduction | 43–44 Spilled tea (-1d6 Favor) | 45–46 Broken tableware (-1d6 Favor) | 51–52 Laundry rain race (+1d6 Favor) | 53–54 Gender swap (lowest CUN) | 55–56 Heroines +1 attr | 61–62 Membership quality | 63–64 Monster quality | 65–66 Read Master's diary (-3d6 Favor).
- **Action:** 11–12 Cockroach (SKL 6+ or -1d6 Favor) | 13–14 Lowest SKL falls (+2d6 Favor) | 15–16 Dropped plates (ATH 8+ or -1d6 Favor) | 21–22 Falling hazard (ATH 10+ or Master 10 Stress) | 23–24 Stairs crash | 25–26 Stray cat | 31–32 Undying love | 33–34 Caught changing | 35–36 Intruder on roof (SKL 10+, +2d6 Favor) | 41–42 Highest AFF +2d6 Favor & group heals | 43–44 Random item (highest LCK) | 45–46 Sniper (ATH 10+ to shield Master) | 51–52 Rain laundry race | 53–54 Master sees training (+1d6 Favor) | 55–56 Heroines +1 attr | 61–62 Android quality | 63–64 Extra Maid Power | 65–66 Weapon +1 die.
- **Hard Life:** 11–12 Encouragement | 13–14 Lowest SKL falls | 15–16 Storm (Master 2d6 Stress) | 21–22 Trickery revealed (seduced take 10 Stress/Tragedy) | 23–24 Crying 5 in-game min | 25–26 Master lonely | 31–32 Master loses 1 Power Source | 33–34 Blackmail order | 35–36 Death sentence on Master | 41–42 Forced seduction | 43–44 Roof intruder | 45–46 Sniper | 51–52 Mutual love | 53–54 Auto-Tragedy | 55–56 Android surgery | 61–62 Trauma | 63–64 Secret Job | 65–66 Membership.
- **Dark:** 11–12 Black cat (-1 Luck die) | 13–14 Grudge notebook (-1d6 Favor, others 3d6 Stress) | 15–16 Storm (Master 2d6 Stress) | 21–22 Trickery revealed | 23–24 Crying | 25–26 Vengeful god | 31–32 Master loses Power Source | 33–34 Bad news (Master 15 Stress) | 35–36 Master death sentence | 41–42 Pain = Favor (highest WIL) | 43–44 Mutual love | 45–46 Twisted love (AFF combat) | 51–52 Deadly love (weapon combat) | 53–54 Auto-Tragedy | 55–56 Cat corpse omen | 61–62 Injury quality | 63–64 Criminal Tendencies | 65–66 Perversion quality.
- **Horror:** 11–12 Black cat | 13–14 Grudge notebook | 15–16 Storm | 21–22 Warm under bed | 23–24 Stalking presence | 25–26 Grabbed ankle (2d6 Stress) | 31–32 Blood on floor (2d6 Stress) | 33–34 Unseen presence | 35–36 Cursed doll (Master 2d6 Stress) | 41–42 Scream (1d6 Stress) | 43–44 Evil manifestation (auto-Tragedy) | 45–46 Locked memory (Trauma) | 51–52 Poltergeist (ATH 6+ or 5 Stress) | 53–54 Deal with devil (+1 all attrs) | 55–56 Cat corpse omen | 61–62 Ghost quality | 63–64 Everyone unconscious | 65–66 Temporary Insanity Explosions.
`;

const RANDOM_EVENTS_MD = `##<!-- LITRPG_LB_EVENTS:random -->
# Maid RPG: Random Events (Core & 9 World Tables, d66)

## Core Modern Events (Summary)
11 Rocket | 12 Crazy animals | 13 Giant robot | 14 Treasure map | 15 Thief calling card | 16 Evil base | 21 Unexploded warhead | 22 Former ruler | 23 Fire! | 24 Earthquake! | 25 Escaped animal | 26 Ninjas! | 31 Terrorists | 32 Demonstration | 33 Door to fantasy | 34 Zombie outbreak | 35 Dinosaur egg | 36 Ancestor ghost | 41 UFO | 42 Earth monster | 43 Assassin targets Master | 44 Abnormal weather | 45 Demon unsealed | 46 Cursed doll | 51 TV show | 52 Ruined princess | 53 Master cold | 54 Master falls down stairs | 55 Expensive vase smashed | 56 Secret room | 61 Caught glimpse | 62 Traffic accident | 63 Mind swap | 64 Killer strikes butler | 65 Master ran away | 66 Demon seal broken.

## Core Fantasy Events (Summary)
11 Mage-King reborn | 12 Master is chosen hero | 13 Dungeon beneath mansion | 14 Master is evil god | 15 Secret chamber | 16 Evil dragon | 21 Undead ancestor | 22 Treasure chest | 23 Mobile fortress | 24 Heretics | 25 Archangel | 26 Assassin | 31 Ruined princess | 32 Door to modern | 33 Zombie outbreak | 34 Magical tome | 35 Sword in stone | 36 Mysterious orb | 41 Evil empire troops | 42 Demon seal broken | 43 Demon unsealed | 44 Siege machines | 45 Mansion is giant golem | 46 Accidental summon | 51 Goblins | 52 Collapsed tribesman | 53 Master turned animal | 54 Gender-swap potion | 55 Barrier surrounds mansion | 56 Bandits | 61 Magical attack | 62 Demon Gate | 63 Treasure map | 64 Master abducted | 65 Master amnesiac | 66 Separated on quest.

## Core Space Events (Summary)
11 Space pirates | 12 Space smugglers | 13 Merchant ship | 14 Space slavers | 15 Refugees | 16 Empire battleship | 21 Space Old Ones | 22 Space Patrol | 23 Bounty hunter | 24 Alien life form | 25 Escape pod | 26 Space wizard tower | 31 Minefield | 32 Unmanned weapon | 33 Space ninjas | 34 Space swordsman | 35 Meteor swarm | 36 Drifting ship | 41 Ghost ship | 42 Space monster | 43 Assassin | 44 Unmanned fortress | 45 Space terrorists | 46 Missionaries | 51 Minor collision | 52 Psychic | 53 Magic tome | 54 Demon unsealed | 55 Space thief | 56 Space battle | 61 Famous thief | 62 Space TV show | 63 Mysterious illness | 64 Black hole | 65 Bermuda Triangle | 66 Unknown alien race.

## Extended 9-World Highlights (World-Switching at 63–66)
- **Fantasy (Extended):** 11 Isolation mist | 12 Cultist Master | 13 Bikini Armor sword | 15 Undead ancestor | 21 Archangel | 25 Genie wish | 34 God possesses maid (5 in-game min) | 52 Dragon | 61 Shinigami (Explosion=Death) | 63→Wild Kingdom, 64→Modern, 65→Contemporary, 66→Post-Apocalyptic.
- **Early Modern:** 11 Boiler fire | 15 Storm island | 24 Rampaging mob | 31 Mass food poisoning | 32 Secret police | 44 Runaway train | 54 Noble duel | 65→Post-Apocalyptic, 66→Fantasy.
- **Contemporary:** 11 Pyromaniac fire | 16 Plane crash | 21 Mansion giant robot | 23 Bankruptcy | 24 Body swap | 43 Giant monster | 51 Bomb (Luck 12+) | 63→Cyber, 64→Fantasy, 65→Post-Apocalyptic, 66→Space.
- **Space (Extended):** 11 Pirates | 13 Black hole | 14 Berserker drones | 24 Ancient spaceship | 34 AI rebellion | 44 Outer god | 62→Cyber, 63→Wild Kingdom, 64→Post-Apocalyptic, 65→Modern, 66→Fantasy.
- **Cyber:** 12 Rampaging robot | 21 Master clone | 24 Robot Master reveal | 34 Online order item | 45 Liquid metal assassin | 53 AI rebellion | 63 Cyber-terrorism | 64→Fantasy, 65→Post-Apocalyptic, 66→Space.
- **Post-Apocalyptic:** 13 Bandits | 26 Sand zombies | 36 Meteorite mecha | 44 North Star Assassin | 51 Firearms trove | 61 New Empire | 63→Wild Kingdom, 64→Cyber, 65→Contemporary, 66→Fantasy.
- **Wild Kingdom:** 11–12 Bushfire | 21–22 Stampede | 31–32 Raiders | 41–42 Squall | 53–54 T-rex | 63–64→Post-Apocalyptic, 65–66→Fantasy.
- **Old West:** 11–12 Wanted Master | 13–14 Outlaws | 21–22 High noon gunfight | 23–24 Armory blast | 35–36 El Mariachi | 43–44 Gold rush | 61–62→Wild Kingdom, 63–64→Old Edo.
- **Old Edo:** 11–12 Ninjas | 13–14 Impostors | 25–26 Blind masseuse | 31–32 Ronin | 35–36 Spreading fire | 55–56 Shinsengumi | 63–64→Old West.
`;

// Read base category/entry shape from existing D&D lorebook so NovelAI v5 format matches 100%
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

function makeEntry(id, displayName, text, comment) {
  return {
    id,
    displayName,
    keys: [],
    secondaryKeys: [],
    comment,
    text,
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
}

const { items: MAID_CATALOG_ITEMS, facilities: MAID_CATALOG_FACILITIES } = buildMaidItemsAndFacilitiesFromTsv(ITEMS_SHARD_TSV);
const MAID_COSTUMES_CATALOG = buildMaidCostumesCatalog();
const MAID_MANSION_FACILITIES = buildMaidMansionFacilitiesCatalog();
const MAID_EXTRA_TABLES = buildMaidExtraTables();
const BUTLER_POWER_TABLES = buildButlerPowerTables();
const MAID_POWERS_CATALOG = buildMaidPowersCatalog();
MAID_RPG_MANIFEST.tables = { ...MAID_RPG_MANIFEST.tables, ...MAID_EXTRA_TABLES, ...BUTLER_POWER_TABLES };
MAID_RPG_MANIFEST.items = { ...MAID_CATALOG_ITEMS, ...MAID_COSTUMES_CATALOG };
MAID_RPG_MANIFEST.facilities = { ...MAID_MANSION_FACILITIES, ...MAID_CATALOG_FACILITIES };
MAID_RPG_MANIFEST.powers = MAID_POWERS_CATALOG;
MAID_RPG_MANIFEST.contentCreator = {
  enabled: true,
  aiDraftEnabled: true,
  aiDraftMaxTokens: 900,
  aiDraftTemperature: 0.4,
  types: [
    {
      id: 'costume',
      label: 'Costume',
      targetSection: 'items',
      description: 'Maid RPG primary or accessory costume.',
      defaults: {
        kind: 'costume',
        costumeCategory: 'primary',
        slot: 'primary_costume',
        layerId: 'costume',
        tags: ['costume'],
        equipCostResource: 'favor',
        equipCostExpr: '10',
        allowedRoles: ['maid', 'head_maid', 'apprentice_maid'],
        equipRequiresSummary: 'Maid / Head Maid / Apprentice Maid',
        appearanceSlot: 'full_outfit',
      },
      aiPromptHint: 'Primary costumes use costumeCategory="primary", slot="primary_costume", appearance.slot="full_outfit", priority=82. Accessories use costumeCategory="accessory", slot="accessory_costume", appearance.slot like "headwear"/"eyewear"/"neck_accessory"/"other", priority=79. Typical Favor cost is 5-30. Attribute keys in statMods are TitleCase (Athletics, Affection, Skill, Cunning, Luck, Will). Add occludesSlots:["outfit_color","outfit_color_2"] when the costume has fixed colors. Use revertsToUniform:true for single-scene costumes. Use comma-separated NovelAI V5 Danbooru tags in appearance.imageTags.',
      aiExample: {
        key: 'hb_starlight_idol_dress',
        def: {
          key: 'hb_starlight_idol_dress',
          name: 'Starlight Idol Dress',
          kind: 'costume',
          costumeCategory: 'primary',
          slot: 'primary_costume',
          layerId: 'costume',
          tags: ['costume'],
          summary: 'Sparkling idol stage dress (+1 Affection, +1 die on action checks).',
          allowedRoles: ['maid', 'head_maid', 'apprentice_maid'],
          equipCostResource: 'favor',
          equipCostExpr: '12',
          equipRequiresSummary: 'Maid / Head Maid / Apprentice Maid',
          statMods: { Affection: 1 },
          combat: { checkIds: ['action'], dieMod: 1 },
          appearance: {
            slot: 'full_outfit',
            priority: 82,
            prose: 'wearing a sparkling starlight idol stage dress with gold ribbons',
            imageTags: 'idol clothes, frilled dress, star hair ornament, ribbon trim',
            occludesSlots: ['outfit_color', 'outfit_color_2'],
          },
          narrative: {
            exposeTo: 'an',
            proseCue: 'Starlight Idol Dress: dazzling stage outfit radiating idol charm.',
            priority: 74,
          },
        },
      },
    },
    {
      id: 'item',
      label: 'Maid Item',
      targetSection: 'items',
      description: 'Equipment, tool, consumable, or cursed item.',
      defaults: { kind: 'equipment', slot: 'equipped_item', appearanceSlot: 'held_main' },
      aiPromptHint: 'Use exact TitleCase attribute keys (Athletics, Affection, Skill, Cunning, Luck, Will) in statMods. For consumables set kind="consumable" and consumable:true on activeActions[0]. Keep effects balanced for Maid RPG slapstick comedy/melodrama.',
      aiExample: {
        key: 'hb_golden_feather_duster',
        def: {
          key: 'hb_golden_feather_duster',
          name: 'Golden Feather Duster',
          kind: 'equipment',
          slot: 'equipped_item',
          summary: 'Gleaming heirloom duster (+1 Skill).',
          statMods: { Skill: 1 },
          appearance: {
            slot: 'held_main',
            priority: 65,
            prose: 'holding a gilded feather duster',
            imageTags: 'feather duster, holding duster',
          },
          narrative: { exposeTo: 'an', proseCue: 'Golden Feather Duster: gleaming heirloom duster that makes cleaning look effortless.', priority: 50 },
        },
      },
    },
    {
      id: 'power',
      label: 'Maid / Butler Power',
      targetSection: 'powers',
      description: 'Passive or active power disabled by costume changes.',
      defaults: { disabledWhen: 'actor.flags.costumeChanged', powerCategory: 'maid' },
      aiPromptHint: 'Include disabledWhen:"actor.flags.costumeChanged" so non-uniform costumes suppress the power. Use powerCategory "maid" or "butler". For active abilities add activeActions with op delta_resource/arm_check_mod/prime_cue.',
      aiExample: {
        key: 'hb_teatime_grace',
        def: {
          key: 'hb_teatime_grace',
          name: 'Teatime Grace',
          powerCategory: 'maid',
          disabledWhen: 'actor.flags.costumeChanged',
          summary: 'Once per session, soothe 1d6 Stress with a perfect cup of tea.',
          activeActions: [{
            id: 'use',
            label: 'Serve Soothing Tea',
            charges: 1,
            chargeReset: 'session',
            actions: [
              { op: 'delta_resource', target: 'self', resource: 'stress', expr: '-1d6' },
              { op: 'prime_cue', textExpr: '"Serves a flawlessly brewed cup of calming tea."' },
            ],
          }],
          narrative: { exposeTo: 'an', proseCue: 'Teatime Grace: calms frayed nerves with a flawlessly brewed cup of tea.', priority: 50 },
        },
      },
    },
    {
      id: 'facility',
      label: 'Mansion Facility',
      targetSection: 'facilities',
      description: 'Special facility installed in the Mansion.',
      defaults: { kind: 'facility', scope: 'stage' },
      aiPromptHint: 'Facilities live on the mansion stage (scope="stage", kind="facility"). Provide narrative.exposeTo="memory" and an optional activeAction representing using that room or feature.',
    },
    {
      id: 'table_entry',
      label: 'Table Entry',
      targetSection: 'tableAdditions',
      description: 'Append a new entry to an existing Maid RPG list table.',
      aiPromptHint: 'Pick an existing list_1d tableId from Valid list_1d tables. Provide a concise label and optional proseCue/appearance tags matching that table.',
    },
  ],
};

const manifestEntry = makeEntry(
  'entry-maid-rpg-ruleset-manifest',
  'LitRPG: Ruleset Manifest (Maid RPG)',
  [
    MANIFEST_MARKER,
    '# Maid RPG Ruleset Manifest (In-Tabletop Edition)',
    DATA_START,
    JSON.stringify(MAID_RPG_MANIFEST, null, 2),
    DATA_END,
  ].join('\n'),
  'Maid RPG RulesetManifest v1.5 (In-Tabletop only; IRL stunts/GM-swaps excluded). Loaded by LitRPG-Naiscript; disabled so JSON never enters story context.'
);

const entries = [
  manifestEntry,
  makeEntry('entry-maid-core-rules', 'Maid RPG: Core Rules & In-Tabletop Adaptations', CORE_RULES_MD, 'Core Maid RPG rules and explicit list of omitted off-board/IRL activities.'),
  makeEntry('entry-maid-archetypes', 'Maid RPG: Maid Types, Colors, Roots & Stress Explosions', ARCHETYPES_MD, '6 Maid Types, 6x6 Colors, 18 Roots, 18 Stress Explosions.'),
  makeEntry('entry-maid-qualities', 'Maid RPG: Special Qualities & Subtables', QUALITIES_MD, 'Full d66 Special Qualities and 19 1d6 secondary subtables.'),
  makeEntry('entry-maid-powers-weapons', 'Maid RPG: Maid Powers & Maid Weapons', POWERS_WEAPONS_MD, '36 Maid Powers and 36 Maid Weapons.'),
  makeEntry('entry-maid-butlers', 'Maid RPG: Head Maid, Butlers & Apprentices', BUTLERS_ROLES_MD, 'Head Maid, Butler creation/powers/tables, and Apprentices.'),
  makeEntry('entry-maid-masters-mansion', 'Maid RPG: Masters & Mansion Creation', MASTERS_MANSION_MD, 'Master types/qualities/power sources and Mansion worlds/moods/appearances/facilities.'),
  makeEntry('entry-maid-seduction-trauma', 'Maid RPG: Seduction, Romance, Tragedy, Trauma & Complexes', SOCIAL_TRAUMA_MD, 'Seduction, Romantic Activities, Tragedy, Comforting, Trauma, and Complexes.'),
  makeEntry('entry-maid-costumes', 'Maid RPG: Costumes (Tables 1 & 2, In-Tabletop Only)', COSTUMES_MD, 'Primary and Accessory Costumes excluding IRL/GM-swap costumes (#24, #65, #66).'),
  makeEntry('entry-maid-items-shard', 'Maid RPG: Items Shard (d666)', ITEMS_SHARD_TSV, 'Compact TSV shard for items_d666 (excluding #366 Master Screen; game-minute timers).'),
  makeEntry('entry-maid-weather-shard', 'Maid RPG: Weather Shard (d66)', WEATHER_SHARD_TSV, 'Compact TSV shard for weather_d66 (36 entries).'),
  makeEntry('entry-maid-normal-events', 'Maid RPG: Normal Events (6 Moods)', NORMAL_EVENTS_MD, 'Normal Event tables for all 6 Moods.'),
  makeEntry('entry-maid-random-events', 'Maid RPG: Random Events (Core & 9 Worlds)', RANDOM_EVENTS_MD, 'Random Event tables for Core and 9 Extended Worlds.'),
];

const singleCategory = {
  ...(ref.categories[0] || {}),
  id: CATEGORY_ID,
  name: CATEGORY_NAME,
  enabled: true,
};

const outLorebook = {
  lorebookVersion: 5,
  settings: ref.settings || {},
  categories: [singleCategory],
  entries,
};

const prevLb = fs.existsSync(OUT_FILE) ? JSON.parse(fs.readFileSync(OUT_FILE, 'utf8')) : null;
const prevVer = prevLb ? extractLorebookManifestVersion(prevLb) : null;
const prevHash = prevLb ? sha256(normalizeLorebookForHash(prevLb)) : null;
const nextHash = sha256(normalizeLorebookForHash(outLorebook));

const verResult = resolveNextVersion({
  pkgVersion: MAID_RPG_MANIFEST.version,
  prevVersion: prevVer,
  prevHash,
  nextHash,
  explicitBump,
  noBump,
});

if (verResult.version !== MAID_RPG_MANIFEST.version) {
  MAID_RPG_MANIFEST.version = verResult.version;
  manifestEntry.text = [
    MANIFEST_MARKER,
    '# Maid RPG Ruleset Manifest (In-Tabletop Edition)',
    DATA_START,
    JSON.stringify(MAID_RPG_MANIFEST, null, 2),
    DATA_END,
  ].join('\n');
  syncSourceVersionFile(
    THIS_FILE,
    /(id:\s*'maid_rpg',[\s\S]*?version:\s*)'[^']+'/,
    `$1'${verResult.version}'`
  );
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const outText = JSON.stringify(outLorebook, null, 2);
fs.writeFileSync(OUT_FILE, outText, 'utf8');
if (verResult.bumped) {
  console.log(`Maid RPG manifest version bumped: ${verResult.from} -> ${verResult.version}`);
}
console.log(
  `Built ${path.relative(ROOT, OUT_FILE)} v${MAID_RPG_MANIFEST.version} (${Buffer.byteLength(outText, 'utf8')} bytes, ${outLorebook.categories.length} category '${CATEGORY_NAME}', ${outLorebook.entries.length} entries)`
);
