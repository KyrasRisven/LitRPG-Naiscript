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
const REF_LOREBOOK = path.join(ROOT, 'lorebooks', 'dnd55_srd.lorebook');
const OUT_DIR = path.join(ROOT, 'lorebooks');
const OUT_FILE = path.join(OUT_DIR, 'velvet_labyrinth.lorebook');

const CATEGORY_ID = 'cat-velvet-labyrinth-database';
const CATEGORY_NAME = 'Velvet Labyrinth Database';

const MANIFEST_MARKER = '##<!-- LITRPG_LB_RULESET_MANIFEST -->';
const DATA_START = '<!-- LITRPG_DATA_START -->';
const DATA_END = '<!-- LITRPG_DATA_END -->';

const DEFAULT_DELVER_OUTFIT = [
  {
    key: 'outfit_cloak',
    name: 'Hooded Cloak',
    slot: 'cloak',
    layerId: 'clothing',
    equipped: true,
    damaged: false,
    wear: 100,
    maxWear: 100,
    appearance: {
      prose: 'wearing a dark hooded delver cloak',
      imageTags: 'hooded cloak, dark cloak',
      slot: 'outerwear',
      priority: 64,
      showBeneath: true,
    },
    damagedAppearance: {
      prose: 'wearing a torn, shredded cloak',
      imageTags: 'torn cloak, tattered clothes',
      slot: 'outerwear',
      priority: 64,
      showBeneath: true,
    },
  },
  {
    key: 'outfit_bodice',
    name: 'Delver Bodice',
    slot: 'bodice',
    layerId: 'clothing',
    equipped: true,
    damaged: false,
    wear: 100,
    maxWear: 100,
    appearance: {
      prose: 'in a laced leather-and-linen delver bodice',
      imageTags: 'adventurer outfit, corset, laced shirt',
      slot: 'top',
      priority: 65,
    },
    damagedAppearance: {
      prose: 'in a torn, unlaced bodice exposing skin',
      imageTags: 'torn clothes, torn shirt, exposed shoulder, disheveled',
      slot: 'top',
      priority: 65,
    },
  },
  {
    key: 'outfit_skirt_breeches',
    name: 'Delver Skirt-Breeches',
    slot: 'skirt_breeches',
    layerId: 'clothing',
    equipped: true,
    damaged: false,
    wear: 100,
    maxWear: 100,
    appearance: {
      prose: 'wearing pleated delver skirt-breeches',
      imageTags: 'pleated skirt, shorts under skirt',
      slot: 'bottom',
      priority: 65,
    },
    damagedAppearance: {
      prose: 'wearing shredded, tattered skirt-breeches',
      imageTags: 'torn skirt, torn clothes',
      slot: 'bottom',
      priority: 65,
      showBeneath: true,
    },
  },
  {
    key: 'outfit_underlayer',
    name: 'Linen Underlayer',
    slot: 'underlayer',
    layerId: 'under',
    equipped: true,
    damaged: false,
    wear: 100,
    maxWear: 100,
    appearance: { prose: 'wearing modest linen undergarments', imageTags: '', slot: 'underwear_bottom', priority: 20 },
    damagedAppearance: { prose: 'with torn undergarments', imageTags: 'torn clothes', slot: 'underwear_bottom', priority: 20 },
  },
  {
    key: 'outfit_stockings',
    name: 'Riding Stockings',
    slot: 'stockings',
    layerId: 'clothing',
    equipped: true,
    damaged: false,
    wear: 100,
    maxWear: 100,
    appearance: { prose: 'in dark thigh-high stockings', imageTags: 'thighhighs, dark thighhighs', slot: 'legwear', priority: 63 },
    damagedAppearance: { prose: 'in laddered, torn stockings', imageTags: 'torn thighhighs', slot: 'legwear', priority: 63 },
  },
  {
    key: 'outfit_boots',
    name: 'Laced Boots',
    slot: 'boots',
    layerId: 'clothing',
    equipped: true,
    damaged: false,
    wear: 100,
    maxWear: 100,
    appearance: { prose: 'in sturdy laced boots', imageTags: 'boots, lace-up boots', slot: 'footwear', priority: 60 },
    damagedAppearance: { prose: 'in scuffed, unlaced boots', imageTags: 'scuffed boots', slot: 'footwear', priority: 60 },
  },
];

const VELVET_LABYRINTH_MANIFEST = {
  schemaVersion: 5,
  id: 'velvet_labyrinth',
  name: 'The Velvet Labyrinth',
  version: '1.5.10',
  description:
    'Non-lethal adult fantasy ero-trap dungeon crawler focused on escalating status ladders, cross-compounding afflictions, edging/denial locks, cursed costume swaps, paralysis openers, Lewd Crest progression, and gag/blindfold sensory deprivation.',
  lorebookModeDefault: 'overwrite',
  attributes: [
    {
      key: 'STR',
      label: 'Strength',
      shortLabel: 'STR',
      min: 1,
      max: 20,
      defaultValue: 10,
      modExpr: 'floor((val - 10) / 2)',
      benchmarks: [
        { max: 7, prose: 'frail and easily overpowered' },
        { max: 11, prose: 'average physical strength' },
        { max: 15, prose: 'athletic and strong' },
        { max: 20, prose: 'formidably powerful' },
      ],
    },
    {
      key: 'DEX',
      label: 'Dexterity',
      shortLabel: 'DEX',
      min: 1,
      max: 20,
      defaultValue: 10,
      modExpr: 'floor((val - 10) / 2)',
      benchmarks: [
        { max: 7, prose: 'clumsy and slow to dodge' },
        { max: 11, prose: 'steady footing' },
        { max: 15, prose: 'nimble and quick-fingered' },
        { max: 20, prose: 'catlike agility' },
      ],
    },
    {
      key: 'CON',
      label: 'Constitution',
      shortLabel: 'CON',
      min: 1,
      max: 20,
      defaultValue: 10,
      modExpr: 'floor((val - 10) / 2)',
      benchmarks: [
        { max: 7, prose: 'easily fatigued and sensitive' },
        { max: 11, prose: 'average endurance' },
        { max: 15, prose: 'hardy and resilient' },
        { max: 20, prose: 'unflagging stamina' },
      ],
    },
    {
      key: 'INT',
      label: 'Intellect',
      shortLabel: 'INT',
      min: 1,
      max: 20,
      defaultValue: 10,
      modExpr: 'floor((val - 10) / 2)',
      benchmarks: [
        { max: 7, prose: 'misses subtle mechanisms' },
        { max: 11, prose: 'capable problem-solver' },
        { max: 15, prose: 'sharp trapcraft and arcane insight' },
        { max: 20, prose: 'brilliant tactician' },
      ],
    },
    {
      key: 'WIL',
      label: 'Willpower',
      shortLabel: 'WIL',
      min: 1,
      max: 20,
      defaultValue: 10,
      modExpr: 'floor((val - 10) / 2)',
      benchmarks: [
        { max: 7, prose: 'fragile composure, easily flustered' },
        { max: 11, prose: 'ordinary resolve' },
        { max: 15, prose: 'steely self-control' },
        { max: 20, prose: 'iron-willed focus' },
      ],
    },
    {
      key: 'CHA',
      label: 'Charm',
      shortLabel: 'CHA',
      min: 1,
      max: 20,
      defaultValue: 10,
      modExpr: 'floor((val - 10) / 2)',
      benchmarks: [
        { max: 7, prose: 'guarded and awkward' },
        { max: 11, prose: 'pleasant bearing' },
        { max: 15, prose: 'magnetic presence' },
        { max: 20, prose: 'commanding allure' },
      ],
    },
  ],
  derivedStats: [
    { key: 'evasion', label: 'Evasion', formulaExpr: '10 + mod.DEX', min: 5, showInHud: true },
    { key: 'wardAc', label: 'Ward AC', formulaExpr: 'derived.evasion + 4', min: 5, overrideHookable: true, showInHud: true },
    { key: 'escapeMod', label: 'Escape', formulaExpr: 'max(mod.STR, mod.DEX)', showInHud: false },
    { key: 'composureMod', label: 'Composure', formulaExpr: 'mod.WIL', showInHud: false },
  ],
  // Keep the 6 HUD bars first so playTab.ts displays all 6 bars; climax_count stays 7th.
  resources: [
    {
      key: 'stamina',
      label: 'Stamina',
      kind: 'pool',
      direction: 'deplete',
      min: 0,
      maxExpr: '60 + attr.CON * 4',
      startExpr: 'max',
      overflowTo: { targetType: 'resource', key: 'willpower' },
      regenPerHourExpr: '15',
      showInHud: true,
      stateBands: [
        { maxPct: 20, anCue: 'Legs trembling from exhaustion; movements heavy and desperate.', priority: 85 },
        { maxPct: 50, anCue: 'Breathing hard and winded; physical exertion is taking a toll.', priority: 60 },
      ],
    },
    {
      key: 'willpower',
      label: 'Willpower',
      kind: 'pool',
      direction: 'deplete',
      min: 0,
      maxExpr: '50 + attr.WIL * 5',
      startExpr: 'max',
      regenPerHourExpr: '10',
      showInHud: true,
      stateBands: [
        { maxPct: 20, anCue: 'Composure fraying into a hazy, compliant vulnerability.', priority: 90 },
        { maxPct: 50, anCue: 'Rattled and struggling to keep poise under mounting pressure.', priority: 65 },
      ],
    },
    {
      key: 'arousal',
      label: 'Arousal',
      kind: 'pool',
      direction: 'accumulate',
      min: 0,
      maxExpr: '100',
      startExpr: '0',
      decayPerMinuteExpr: '2',
      decayBlockedWhen:
        "hasCondition('flushed_1') || hasCondition('heat_haze_2') || hasCondition('overwhelming_heat_3') || hasCondition('edging_lock') || !hasCapability('hands')",
      showInHud: true,
      stateBands: [
        { min: 85, max: 99, anCue: 'On the razor brink of overwhelm; every breath trembles and focus shatters.', priority: 95 },
        { min: 65, max: 84, anCue: 'Breathless, flushed crimson, knees weak from surging sensitivity.', priority: 80 },
        { min: 35, max: 64, anCue: 'Flushed and distracted; pulse racing under lingering tension.', priority: 65 },
      ],
      onMaxCycle: {
        resetToExpr: '25 + min(30, res.climax_count * 5)',
        cycleCounterKey: 'climax_count',
        actions: [
          { op: 'delta_resource', target: 'self', resource: 'stamina', expr: '-20', sourceTag: 'climax' },
          { op: 'delta_resource', target: 'self', resource: 'willpower', expr: '-15', sourceTag: 'climax' },
          { op: 'delta_resource', target: 'self', resource: 'trance', expr: '15', sourceTag: 'climax' },
          { op: 'apply_condition', target: 'self', key: 'refractory_stun', durationExpr: '1', unit: 'turns' },
          { op: 'tick_track', trackKey: 'corruption', expr: '1' },
          { op: 'set_flag', target: 'self', key: 'corruptionPts', expr: '(actor.flags.corruptionPts || 0) + 4' },
          {
            op: 'prime_cue',
            textExpr:
              "'OVERSTIMULATION: Climax overwhelms composure — Stamina (-20) and Willpower (-15) drop, Trance rises (+15), leaving the delver briefly stunned and trembling.'",
          },
        ],
      },
    },
    {
      key: 'aphrodisiac',
      label: 'Aphrodisiac',
      kind: 'pool',
      direction: 'accumulate',
      min: 0,
      maxExpr: '100',
      startExpr: '0',
      decayPerMinuteExpr: '1',
      decayBlockedWhen: "hasCondition('overwhelming_heat_3')",
      showInHud: true,
      stateBands: [
        { min: 90, max: 100, anCue: 'Delirious aphrodisiac fever floods every nerve with relentless heat.', priority: 92 },
        { min: 60, max: 89, anCue: 'Feverish warmth coils through the body, magnifying every touch.', priority: 78 },
        { min: 30, max: 59, anCue: 'A rosy flush lingers beneath the skin from mild toxin warmth.', priority: 60 },
      ],
      thresholds: [
        {
          id: 'aphro_t3',
          priority: 90,
          when: 'res.aphrodisiac >= 90',
          actions: [
            { op: 'remove_condition', target: 'self', key: 'flushed_1' },
            { op: 'remove_condition', target: 'self', key: 'heat_haze_2' },
            { op: 'apply_condition', target: 'self', key: 'overwhelming_heat_3', unit: 'permanent' },
          ],
        },
        {
          id: 'aphro_t2',
          priority: 60,
          when: 'res.aphrodisiac >= 60 && res.aphrodisiac < 90',
          actions: [
            { op: 'remove_condition', target: 'self', key: 'flushed_1' },
            { op: 'remove_condition', target: 'self', key: 'overwhelming_heat_3' },
            { op: 'apply_condition', target: 'self', key: 'heat_haze_2', unit: 'permanent' },
          ],
        },
        {
          id: 'aphro_t1',
          priority: 30,
          when: 'res.aphrodisiac >= 30 && res.aphrodisiac < 60',
          actions: [
            { op: 'remove_condition', target: 'self', key: 'heat_haze_2' },
            { op: 'remove_condition', target: 'self', key: 'overwhelming_heat_3' },
            { op: 'apply_condition', target: 'self', key: 'flushed_1', unit: 'permanent' },
          ],
        },
        {
          id: 'aphro_clear',
          priority: 10,
          when: 'res.aphrodisiac < 30',
          actions: [
            { op: 'remove_condition', target: 'self', key: 'flushed_1' },
            { op: 'remove_condition', target: 'self', key: 'heat_haze_2' },
            { op: 'remove_condition', target: 'self', key: 'overwhelming_heat_3' },
          ],
        },
      ],
    },
    {
      key: 'trance',
      label: 'Trance',
      kind: 'pool',
      direction: 'accumulate',
      min: 0,
      maxExpr: '100',
      startExpr: '0',
      decayPerMinuteExpr: '1',
      decayBlockedWhen: "hasCondition('enthralled_3') || res.arousal >= 65",
      showInHud: true,
      stateBands: [
        { min: 90, max: 100, anCue: 'Enthralled in docile stillness; self-escape feels impossibly distant.', priority: 94 },
        { min: 60, max: 89, anCue: 'Suggestible hypnotic haze softens resistance and clouds sharp thought.', priority: 80 },
        { min: 30, max: 59, anCue: 'Gaze drifts lazily; reactions lag behind sudden threats.', priority: 60 },
      ],
      thresholds: [
        {
          id: 'trance_t3',
          priority: 90,
          when: 'res.trance >= 90',
          actions: [
            { op: 'remove_condition', target: 'self', key: 'drowsy_1' },
            { op: 'remove_condition', target: 'self', key: 'entranced_2' },
            { op: 'apply_condition', target: 'self', key: 'enthralled_3', unit: 'permanent' },
          ],
        },
        {
          id: 'trance_t2',
          priority: 60,
          when: 'res.trance >= 60 && res.trance < 90',
          actions: [
            { op: 'remove_condition', target: 'self', key: 'drowsy_1' },
            { op: 'remove_condition', target: 'self', key: 'enthralled_3' },
            { op: 'apply_condition', target: 'self', key: 'entranced_2', unit: 'permanent' },
          ],
        },
        {
          id: 'trance_t1',
          priority: 30,
          when: 'res.trance >= 30 && res.trance < 60',
          actions: [
            { op: 'remove_condition', target: 'self', key: 'entranced_2' },
            { op: 'remove_condition', target: 'self', key: 'enthralled_3' },
            { op: 'apply_condition', target: 'self', key: 'drowsy_1', unit: 'permanent' },
          ],
        },
        {
          id: 'trance_clear',
          priority: 10,
          when: 'res.trance < 30',
          actions: [
            { op: 'remove_condition', target: 'self', key: 'drowsy_1' },
            { op: 'remove_condition', target: 'self', key: 'entranced_2' },
            { op: 'remove_condition', target: 'self', key: 'enthralled_3' },
          ],
        },
      ],
    },
    {
      key: 'coating',
      label: 'Coating',
      kind: 'pool',
      direction: 'accumulate',
      min: 0,
      maxExpr: '100',
      startExpr: '0',
      decayPerMinuteExpr: '1',
      decayBlockedWhen: "hasCondition('encased_3')",
      showInHud: true,
      stateBands: [
        { min: 90, max: 100, anCue: 'Sealed neck-to-ankle in a clinging translucent living cocoon.', priority: 96 },
        { min: 60, max: 89, anCue: 'Heavy viscous coating weighs down limbs and dissolves cloth.', priority: 82 },
        { min: 30, max: 59, anCue: 'A slick glossy residue clings to boots and fabric.', priority: 60 },
      ],
      thresholds: [
        {
          id: 'coat_t3',
          priority: 90,
          when: 'res.coating >= 90',
          actions: [
            { op: 'remove_condition', target: 'self', key: 'slick_1' },
            { op: 'remove_condition', target: 'self', key: 'bogged_2' },
            { op: 'apply_condition', target: 'self', key: 'encased_3', unit: 'permanent' },
            { op: 'apply_restraint', target: 'self', restraintKey: 'slime_cocoon' },
          ],
        },
        {
          id: 'coat_t2',
          priority: 60,
          when: 'res.coating >= 60 && res.coating < 90',
          actions: [
            { op: 'remove_condition', target: 'self', key: 'slick_1' },
            { op: 'remove_condition', target: 'self', key: 'encased_3' },
            { op: 'remove_restraint', target: 'self', zoneOrKey: 'slime_cocoon' },
            { op: 'apply_condition', target: 'self', key: 'bogged_2', unit: 'permanent' },
          ],
        },
        {
          id: 'coat_t1',
          priority: 30,
          when: 'res.coating >= 30 && res.coating < 60',
          actions: [
            { op: 'remove_condition', target: 'self', key: 'bogged_2' },
            { op: 'remove_condition', target: 'self', key: 'encased_3' },
            { op: 'remove_restraint', target: 'self', zoneOrKey: 'slime_cocoon' },
            { op: 'apply_condition', target: 'self', key: 'slick_1', unit: 'permanent' },
          ],
        },
        {
          id: 'coat_clear',
          priority: 10,
          when: 'res.coating < 30',
          actions: [
            { op: 'remove_condition', target: 'self', key: 'slick_1' },
            { op: 'remove_condition', target: 'self', key: 'bogged_2' },
            { op: 'remove_condition', target: 'self', key: 'encased_3' },
            { op: 'remove_restraint', target: 'self', zoneOrKey: 'slime_cocoon' },
          ],
        },
      ],
    },
    {
      key: 'climax_count',
      label: 'Climaxes',
      kind: 'counter',
      direction: 'accumulate',
      min: 0,
      maxExpr: null,
      startExpr: '0',
      showInHud: false,
    },
  ],
  tracks: [
    { key: 'dungeon_depth', label: 'Dungeon Depth', style: 'progress', scope: 'stage', boxes: 6, ticksPerBox: 4 },
    { key: 'alert_clock', label: 'Alert Clock', style: 'clock', scope: 'stage', segments: 6 },
    { key: 'corruption', label: 'Corruption', style: 'progress', scope: 'actor', boxes: 10, ticksPerBox: 4 },
  ],
  conditions: {
    flushed_1: {
      key: 'flushed_1',
      label: 'Rosy Flush (T1)',
      stacking: 'non_stacking',
      narrative: { exposeTo: 'an', proseCue: 'Warm flushed skin and racing pulse from mild aphrodisiac exposure.', priority: 70 },
      appearance: { prose: 'with a warm rosy flush and glistening brow', imageTags: 'blush, light sweat, parted lips', slot: 'expression', priority: 72 },
    },
    heat_haze_2: {
      key: 'heat_haze_2',
      label: 'Feverish Heat (T2)',
      stacking: 'non_stacking',
      narrative: { exposeTo: 'an', proseCue: 'Feverish aphrodisiac heat magnifies every touch (+35% arousal gain).', priority: 84 },
      appearance: { prose: 'shivering in a feverish glossy blush', imageTags: 'heavy blush, sweat, trembling', slot: 'expression', priority: 76, parts: [{ slot: 'eyes_state', priority: 76, showBeneath: true, imageTags: 'glossy eyes' }] },
    },
    overwhelming_heat_3: {
      key: 'overwhelming_heat_3',
      label: 'Delirious Fever (T3)',
      stacking: 'non_stacking',
      blocksCapabilities: ['rest_recovery'],
      narrative: { exposeTo: 'an', proseCue: 'Delirious aphrodisiac fever overwhelms rest and focus (+60% arousal gain).', priority: 95 },
      appearance: { prose: 'flushed crimson and breathless in delirious fever', imageTags: 'full-body flush, heavy sweat, breathless', slot: 'expression', priority: 82, parts: [{ slot: 'eyes_state', priority: 82, showBeneath: true, imageTags: 'heart-shaped pupils' }] },
    },
    drowsy_1: {
      key: 'drowsy_1',
      label: 'Drifting Gaze (T1)',
      stacking: 'non_stacking',
      narrative: { exposeTo: 'an', proseCue: 'Gaze drifts lazily; reaction speed slightly dulled.', priority: 68 },
      appearance: { prose: 'with half-lidded, slightly dazed eyes', imageTags: 'half-lidded eyes, dazed expression', slot: 'eyes_state', priority: 71, showBeneath: true },
    },
    entranced_2: {
      key: 'entranced_2',
      label: 'Suggestible Haze (T2)',
      stacking: 'non_stacking',
      narrative: { exposeTo: 'an', proseCue: 'Caught in a suggestible hypnotic haze, struggling to resist commands.', priority: 85 },
      appearance: { prose: 'wearing a slack, entranced expression', imageTags: 'empty eyes, entranced', slot: 'eyes_state', priority: 77, showBeneath: true, parts: [{ slot: 'pose', priority: 77, imageTags: 'slack posture' }] },
    },
    enthralled_3: {
      key: 'enthralled_3',
      label: 'Pliant Thrall (T3)',
      stacking: 'non_stacking',
      blocksCapabilities: ['escape_self'],
      narrative: { exposeTo: 'an', proseCue: 'Enthralled and docile; cannot initiate self-escape while trance stays pinned.', priority: 96 },
      appearance: { prose: 'standing in vacant, docile stillness', imageTags: 'blank stare, glowing eyes, hypnotized', slot: 'eyes_state', priority: 83, showBeneath: true, parts: [{ slot: 'pose', priority: 83, imageTags: 'docile posture' }] },
    },
    slick_1: {
      key: 'slick_1',
      label: 'Slick Residue (T1)',
      stacking: 'non_stacking',
      narrative: { exposeTo: 'an', proseCue: 'A slick translucent sheen clings to boots and fabric.', priority: 69 },
      appearance: { prose: 'coated in a glistening translucent sheen', imageTags: 'wet clothes, glistening skin, slime residue', slot: 'surface', priority: 70 },
    },
    bogged_2: {
      key: 'bogged_2',
      label: 'Heavy Coating (T2)',
      stacking: 'non_stacking',
      narrative: { exposeTo: 'an', proseCue: 'Thick clinging slime drags at limbs and steadily dissolves clothing.', priority: 84 },
      appearance: { prose: 'weighed down by thick clinging slime strands', imageTags: 'slime-covered, torn wet clothes, sticky strands', slot: 'surface', priority: 75 },
    },
    encased_3: {
      key: 'encased_3',
      label: 'Living Cocoon (T3)',
      stacking: 'non_stacking',
      blocksCapabilities: ['hands', 'legs', 'movement', 'item_use'],
      narrative: { exposeTo: 'an', proseCue: 'Encased neck-to-ankle in a living translucent cocoon; limbs immobilized.', priority: 97 },
      appearance: { prose: 'encased neck-to-ankle in a glossy translucent living cocoon', imageTags: 'slime cocoon, encased, shiny skin, restrained', slot: 'full_enclosure', priority: 92, showBeneath: true, parts: [{ slot: 'pose', priority: 89, imageTags: 'immobile, encased pose, suspended' }] },
    },
    calming_balm: {
      key: 'calming_balm',
      label: 'Calming Balm',
      stacking: 'refresh',
      opposes: ['flushed_1', 'heat_haze_2'],
      narrative: { exposeTo: 'an', proseCue: 'Cool soothing clarity temporarily dulls lower-tier feverish heat.', priority: 60 },
    },
    focused: {
      key: 'focused',
      label: 'Focused',
      stacking: 'refresh',
      opposes: ['drowsy_1', 'entranced_2'],
      narrative: { exposeTo: 'an', proseCue: 'Mind sharpened against hypnotic fog and suggestion.', priority: 60 },
    },
    paralyzed: {
      key: 'paralyzed',
      label: 'Paralyzed',
      stacking: 'refresh',
      blocksCapabilities: ['movement', 'escape_self'],
      narrative: { exposeTo: 'an', proseCue: 'Limbs locked rigid by tingling arcane paralysis; awake but unable to dodge or struggle.', priority: 95 },
      appearance: { prose: 'limbs locked stiff by crackling arcane static', imageTags: 'stiff posture, trembling, electric sparks', slot: 'pose', priority: 84 },
    },
    weakened_knees: {
      key: 'weakened_knees',
      label: 'Weakened Knees',
      stacking: 'refresh',
      narrative: { exposeTo: 'an', proseCue: 'Legs tremble weakly with jelly-legged fatigue (-3 STR, -3 DEX while active).', priority: 82 },
    },
    edging_lock: {
      key: 'edging_lock',
      label: 'Edging Lock',
      stacking: 'non_stacking',
      narrative: { exposeTo: 'an', proseCue: 'An arcane seal blocks release at the brink (95% cap), turning every surge into agonizing tension.', priority: 96 },
    },
    refractory_stun: {
      key: 'refractory_stun',
      label: 'Refractory Stun',
      stacking: 'refresh',
      blocksCapabilities: ['movement', 'item_use'],
      narrative: { exposeTo: 'an', proseCue: 'Briefly stunned and breathless in the shuddering aftermath of overwhelm.', priority: 94 },
      appearance: { prose: 'flushed and trembling in breathless aftermath', imageTags: 'flushed, breathless, trembling', slot: 'expression', priority: 81 },
    },
    exposed: {
      key: 'exposed',
      label: 'Exposed',
      stacking: 'non_stacking',
      narrative: { exposeTo: 'an', proseCue: 'Torn or missing attire leaves skin exposed, amplifying shame and sensitivity (+20% arousal/trance).', priority: 86 },
      appearance: { prose: 'self-consciously exposed in tattered remnants', imageTags: 'tattered clothes, exposed skin', slot: 'clothing_state', priority: 78 },
    },
    humiliating_attire: {
      key: 'humiliating_attire',
      label: 'Humiliating Attire',
      stacking: 'non_stacking',
      narrative: { exposeTo: 'an', proseCue: 'Forced into impractical cursed garments that erode composure (-2 composure saves).', priority: 80 },
    },
    sensory_overload: {
      key: 'sensory_overload',
      label: 'Sensory Overload',
      stacking: 'refresh',
      narrative: { exposeTo: 'an', proseCue: 'Overlapping fever, haze, and tension overwhelm every sense.', priority: 93 },
    },
    captive: {
      key: 'captive',
      label: 'Captive',
      stacking: 'non_stacking',
      blocksCapabilities: ['rest_recovery'],
      narrative: { exposeTo: 'an', proseCue: 'Held captive in the Velvet Labyrinth; seek keys, allies, or a break in patrol timing.', priority: 98 },
    },
    compliant_haze: {
      key: 'compliant_haze',
      label: 'Compliant Haze',
      stacking: 'refresh',
      narrative: { exposeTo: 'an', proseCue: 'Willpower shattered into a dazed, pliant haze.', priority: 92 },
    },
  },
  equipment: {
    layers: [
      { id: 'under', order: 1, occludesLower: false },
      { id: 'clothing', order: 2, occludesLower: true },
      { id: 'restraint_inner', order: 3, occludesLower: true },
      { id: 'restraint_outer', order: 4, occludesLower: true },
    ],
    slotGroups: [
      {
        id: 'delver_attire',
        label: 'Delver Attire',
        penaltiesApplyTo: 'resultMod',
        penaltiesActiveWhen: "actor.role == 'delver'",
        memorySummaryWhenIntact: 'wearing an intact hooded delver outfit',
        slots: [
          { key: 'cloak', label: 'Cloak', missingPenalty: -1 },
          { key: 'bodice', label: 'Bodice', missingPenalty: -2 },
          { key: 'skirt_breeches', label: 'Skirt-Breeches', missingPenalty: -2 },
          { key: 'underlayer', label: 'Underlayer', missingPenalty: -1 },
          { key: 'stockings', label: 'Stockings', missingPenalty: -1 },
          { key: 'boots', label: 'Boots', missingPenalty: -1 },
        ],
      },
    ],
    capabilities: ['hands', 'legs', 'speech', 'vision', 'somatic', 'verbal', 'item_use', 'movement', 'rest_recovery', 'escape_self'],
    defaultWearModel: {
      kind: 'by_damage_type',
      max: 100,
      byDamageType: { acid: 100, slime: 100, snag: 100, slash: 100, blunt: null },
      degradationBands: [
        { maxPct: 50, label: 'Tattered', statMods: { wardAc: -1 } },
        { maxPct: 0, label: 'Shredded', statMods: { wardAc: -3 }, applyCondition: 'exposed' },
      ],
    },
  },
  anatomy: {
    biometrics: [
      { key: 'height_in', label: 'Height (in)', rollOrFormulaExpr: '60 + 2d6', unit: 'in', min: 52, max: 78 },
      { key: 'weight_lb', label: 'Weight (lb)', rollOrFormulaExpr: "trunc(biometric('height_in') * 2.1)", unit: 'lb', min: 90, max: 260 },
    ],
    zones: {
      head: { key: 'head', label: 'Head', armorSlot: 'cloak', vital: true },
      mouth: { key: 'mouth', label: 'Mouth' },
      eyes: { key: 'eyes', label: 'Eyes' },
      torso: { key: 'torso', label: 'Torso', armorSlot: 'bodice' },
      arms: { key: 'arms', label: 'Arms', distalChildren: ['wrists'] },
      wrists: { key: 'wrists', label: 'Wrists', parentKey: 'arms' },
      waist: { key: 'waist', label: 'Waist', armorSlot: 'skirt_breeches' },
      legs: { key: 'legs', label: 'Legs', armorSlot: 'stockings', distalChildren: ['ankles'] },
      ankles: { key: 'ankles', label: 'Ankles', armorSlot: 'boots', parentKey: 'legs' },
    },
    garmentFitToleranceDefault: 0.9,
  },
  restraints: {
    enforceOuterLayerOcclusion: true,
    defaultStruggleCheckId: 'opposed_grapple',
    tightnessPenaltyPerStep: 1,
    restraints: {
      silk_ribbons: {
        zones: ['arms', 'wrists'],
        layerId: 'restraint_inner',
        tightness: 2,
        maxTightness: 5,
        wear: 50,
        cutResistant: false,
        blocksCapabilities: ['hands', 'somatic'],
        narrative: { exposeTo: 'an', proseCue: 'Wrists bound tightly behind the back with enchanted crimson silk ribbons.', priority: 90 },
        appearance: { prose: 'wrists bound in glowing crimson silk ribbons', imageTags: 'bound wrists, ribbon bondage, red ribbon', slot: 'restraints_arms', priority: 86, parts: [{ slot: 'pose', priority: 85, imageTags: 'bound pose, wrists tied' }] },
        escapeMethods: [
          {
            method: 'struggle',
            dcExpr: '11 + item.tightness - mod.STR',
            costResource: 'stamina',
            costExpr: '8',
            progressExpr: '50',
            onFail: [{ op: 'delta_resource', target: 'self', resource: 'arousal', expr: '5', sourceTag: 'struggle' }],
          },
          { method: 'slip', dcExpr: '12 + item.tightness - mod.DEX', costResource: 'stamina', costExpr: '6', progressExpr: '50' },
          { method: 'cut', dcExpr: '8', requiresToolTag: 'shears', progressExpr: '100' },
        ],
      },
      crystal_armbinder: {
        zones: ['arms', 'wrists'],
        layerId: 'restraint_outer',
        tightness: 3,
        maxTightness: 5,
        wear: 80,
        cutResistant: true,
        blocksCapabilities: ['hands', 'somatic', 'item_use'],
        lock: {
          lockType: 'crystal',
          keyTags: ['crystal_key'],
          pickable: true,
          pickDcExpr: '16',
          requiresCapabilities: ['hands', 'vision'],
          requiresExpr: 'res.arousal < 25',
          escapeRateMult: 0.7,
          narrative: { exposeTo: 'an', proseCue: 'Sealed with a shimmering crystal clasp that hums with nervous tension.', priority: 82 },
        },
        narrative: { exposeTo: 'an', proseCue: 'Arms locked behind back inside a tight crystal armbinder; cannot use hands or items.', priority: 95 },
        appearance: { prose: 'arms encased behind her back in a crystal armbinder', imageTags: 'armbinder, restrained', slot: 'restraints_arms', priority: 89, coversSlots: ['arms', 'forearms', 'hands'], parts: [{ slot: 'pose', priority: 87, imageTags: 'bound pose, arms behind back' }] },
        escapeMethods: [
          {
            method: 'struggle',
            dcExpr: '15 + item.tightness - max(mod.STR, mod.DEX)',
            costResource: 'stamina',
            costExpr: '12',
            progressExpr: '25',
            onFail: [{ op: 'delta_resource', target: 'self', resource: 'arousal', expr: '10', sourceTag: 'struggle' }],
          },
          { method: 'ally_rescue', dcExpr: '12', progressExpr: '100' },
        ],
      },
      chastity_harness: {
        zones: ['waist'],
        layerId: 'restraint_inner',
        tightness: 3,
        maxTightness: 5,
        wear: 90,
        cutResistant: true,
        blocksCapabilities: [],
        lock: {
          lockType: 'crystal',
          keyTags: ['warden_key'],
          pickable: true,
          pickDcExpr: '17',
          requiresCapabilities: ['hands', 'vision'],
          requiresExpr: 'res.arousal < 25',
          escapeRateMult: 0.6,
          narrative: { exposeTo: 'an', proseCue: 'Locked by an intricate translucent crystal seal.', priority: 84 },
        },
        narrative: { exposeTo: 'an', proseCue: 'A gleaming crystal chastity harness enforces frustrating denial.', priority: 92 },
        appearance: { prose: 'wearing a locked crystal chastity harness', imageTags: 'chastity belt, harness, crystal lock', slot: 'pelvis_gear', priority: 87 },
        escapeMethods: [
          {
            method: 'struggle',
            dcExpr: '16 + item.tightness - mod.DEX',
            costResource: 'stamina',
            costExpr: '10',
            progressExpr: '20',
            onFail: [
              { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '10', sourceTag: 'edging_struggle' },
              { op: 'delta_resource', target: 'self', resource: 'willpower', expr: '-5', sourceTag: 'edging_struggle' },
            ],
          },
          { method: 'ally_rescue', dcExpr: '13', progressExpr: '100' },
        ],
      },
      velvet_gag: {
        zones: ['mouth'],
        layerId: 'restraint_inner',
        tightness: 2,
        maxTightness: 4,
        wear: 40,
        cutResistant: false,
        blocksCapabilities: ['speech', 'verbal'],
        lock: {
          lockType: 'simple',
          pickable: true,
          unlockAtMinutes: 30,
          narrative: { exposeTo: 'an', proseCue: 'Buckled securely behind the head with a small brass clasp.', priority: 78 },
        },
        narrative: { exposeTo: 'an', proseCue: 'Gagged with heavy velvet; only muffled sounds can escape, blocking verbal calming or spells.', priority: 91 },
        appearance: { prose: 'silenced by a snug velvet gag', imageTags: 'cloth gag, gagged, muffled', slot: 'mouth_inner', priority: 88, showBeneath: false },
        escapeMethods: [
          { method: 'struggle', dcExpr: '12 + item.tightness - mod.DEX', costResource: 'stamina', costExpr: '6', progressExpr: '50' },
          { method: 'cut', dcExpr: '8', requiresToolTag: 'shears', progressExpr: '100' },
        ],
      },
      silk_blindfold: {
        zones: ['eyes', 'head'],
        layerId: 'restraint_inner',
        tightness: 2,
        maxTightness: 4,
        wear: 35,
        cutResistant: false,
        blocksCapabilities: ['vision'],
        narrative: { exposeTo: 'an', proseCue: 'Blindfolded in dark silk; rely purely on sound, scent, and touch (+15% arousal sensitivity).', priority: 91 },
        appearance: { prose: 'wearing a dark silk blindfold', imageTags: 'blindfold, dark silk', slot: 'eyewear', priority: 88, showBeneath: false },
        escapeMethods: [
          { method: 'slip', dcExpr: '11 + item.tightness - mod.DEX', costResource: 'stamina', costExpr: '6', progressExpr: '50' },
          { method: 'struggle', dcExpr: '12 + item.tightness - mod.STR', costResource: 'stamina', costExpr: '6', progressExpr: '50' },
        ],
      },
      ankle_shackles: {
        zones: ['ankles', 'legs'],
        layerId: 'restraint_inner',
        tightness: 3,
        maxTightness: 5,
        wear: 85,
        cutResistant: true,
        blocksCapabilities: ['legs', 'movement'],
        lock: {
          lockType: 'gold',
          keyTags: ['gold_key'],
          pickable: true,
          escapeRateMult: 0.7,
          narrative: { exposeTo: 'an', proseCue: 'Linked by gilded ankle cuffs.', priority: 78 },
        },
        narrative: { exposeTo: 'an', proseCue: 'Ankles linked by short gilded shackles, limiting movement to small hesitant steps.', priority: 89 },
        appearance: { prose: 'ankles chained in gilded shackles', imageTags: 'shackles, chained ankles, gold cuffs', slot: 'ankles', priority: 86, parts: [{ slot: 'pose', priority: 80, imageTags: 'restricted stance, chained legs' }] },
        escapeMethods: [
          { method: 'slip', dcExpr: '14 + item.tightness - mod.DEX', costResource: 'stamina', costExpr: '8', progressExpr: '40' },
          { method: 'ally_rescue', dcExpr: '11', progressExpr: '100' },
        ],
      },
      slime_cocoon: {
        zones: ['arms', 'legs'],
        layerId: 'restraint_outer',
        tightness: 4,
        maxTightness: 5,
        wear: 90,
        cutResistant: true,
        blocksCapabilities: ['hands', 'legs', 'movement', 'item_use', 'rest_recovery'],
        narrative: { exposeTo: 'an', proseCue: 'Held fast inside a clinging translucent slime cocoon.', priority: 96 },
        appearance: { prose: 'wrapped tight in translucent clinging slime', imageTags: 'slime cocoon, restrained, translucent slime', slot: 'restraints_arms', priority: 90, parts: [{ slot: 'pose', priority: 88, imageTags: 'immobile, bound pose, struggling' }] },
        escapeMethods: [
          {
            method: 'struggle',
            dcExpr: '13 + item.tightness - mod.STR',
            costResource: 'stamina',
            costExpr: '10',
            progressExpr: '34',
            onFail: [{ op: 'delta_resource', target: 'self', resource: 'arousal', expr: '10', sourceTag: 'slime_struggle' }],
          },
          { method: 'ally_rescue', dcExpr: '11', progressExpr: '100' },
        ],
      },
    },
  },
  items: {
    // ---- Cursed Costumes (forced outfit swap via slot: 'full_outfit') ----
    cursed_dancer_silks: {
      key: 'cursed_dancer_silks',
      name: 'Cursed Dancer Silks',
      kind: 'curse',
      slot: 'bodice',
      layerId: 'clothing',
      cursed: true,
      locked: true,
      autoEquip: true,
      summary: 'Translucent enchanted silks that refuse removal (-2 Ward AC, +20% arousal gain, Shame -2 composure).',
      statMods: { wardAc: -2 },
      resourceGainMult: { arousal: 1.2 },
      appearance: {
        prose: 'dressed in sheer translucent cursed dancer silks and gold bangles',
        imageTags: 'sheer fabric, dancer outfit, bare midriff, gold jewelry',
        slot: 'full_outfit',
        priority: 88,
      },
      onEquip: [{ op: 'apply_condition', target: 'self', key: 'humiliating_attire', unit: 'permanent' }],
    },
    cursed_maid_livery: {
      key: 'cursed_maid_livery',
      name: 'Cursed Labyrinth Maid Livery',
      kind: 'curse',
      slot: 'bodice',
      layerId: 'clothing',
      cursed: true,
      locked: true,
      autoEquip: true,
      summary: 'Frilled enchanted maid dress that invites obedience (-1 WIL, +25% trance gain, +4 trance/turn).',
      statMods: { WIL: -1 },
      resourceGainMult: { trance: 1.25 },
      appearance: {
        prose: 'dressed in a skimpy frilled cursed labyrinth maid outfit and choker',
        imageTags: 'maid, frilled apron, short skirt, thighhighs, choker',
        slot: 'full_outfit',
        priority: 88,
      },
      hooks: [
        {
          id: 'cursed_maid_trance_tick',
          trigger: 'onTurnStart',
          when: "actor.role == 'delver'",
          actions: [{ op: 'delta_resource', target: 'self', resource: 'trance', expr: '4', sourceTag: 'cursed_maid_livery' }],
        },
      ],
    },
    cursed_bunny_corset: {
      key: 'cursed_bunny_corset',
      name: 'Cursed Velvet Bunny Corset',
      kind: 'curse',
      slot: 'bodice',
      layerId: 'clothing',
      cursed: true,
      locked: true,
      autoEquip: true,
      summary: 'High-cut velvet leotard with bunny ears (-3 Ward AC, -1 DEX, slower arousal decay).',
      statMods: { wardAc: -3, DEX: -1 },
      decayRateMult: { arousal: 0.7 },
      appearance: {
        prose: 'wearing a high-cut cursed velvet bunny leotard, cuffs, and rabbit ears',
        imageTags: 'playboy bunny, leotard, bunny ears, fishnets',
        slot: 'full_outfit',
        priority: 88,
      },
      onEquip: [{ op: 'apply_condition', target: 'self', key: 'exposed', unit: 'permanent' }],
    },
    cursed_symbiote_sheath: {
      key: 'cursed_symbiote_sheath',
      name: 'Cursed Symbiote Sheath',
      kind: 'curse',
      slot: 'bodice',
      layerId: 'clothing',
      cursed: true,
      locked: true,
      autoEquip: true,
      summary: 'Glossy living-resin bodysuit (+35% arousal gain, blocks Steady Breath, ticks arousal & coating).',
      resourceGainMult: { arousal: 1.35 },
      blockSpendActions: ['steady_breath'],
      appearance: {
        prose: 'sealed in a form-fitting glossy cursed symbiote bodysuit',
        imageTags: 'bodysuit, latex, shiny skin, tight clothes',
        slot: 'full_outfit',
        priority: 88,
      },
      hooks: [
        {
          id: 'symbiote_turn_tick',
          trigger: 'onTurnEnd',
          when: "actor.role == 'delver'",
          actions: [
            { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '5', sourceTag: 'symbiote' },
            { op: 'delta_resource', target: 'self', resource: 'coating', expr: '4', sourceTag: 'symbiote' },
          ],
        },
      ],
    },
    // ---- Lewd Crest (Inmon) Progression ----
    inmon_1: {
      key: 'inmon_1',
      name: 'Lewd Crest I: Dormant Sigil',
      kind: 'curse',
      slot: 'crest_mark',
      cursed: true,
      locked: true,
      autoEquip: true,
      summary: 'Faint arcane sigil on the lower abdomen (+15% arousal gain).',
      resourceGainMult: { arousal: 1.15 },
      appearance: {
        prose: 'marked with a faint glowing violet sigil across her lower abdomen',
        imageTags: 'womb tattoo, faint pink glow',
        slot: 'markings',
        priority: 85,
        when: 'res.arousal >= 50',
      },
    },
    inmon_2: {
      key: 'inmon_2',
      name: 'Lewd Crest II: Resonant Crest',
      kind: 'curse',
      slot: 'crest_mark',
      cursed: true,
      locked: true,
      autoEquip: true,
      summary: 'Pulsing sigil (+30% arousal, +20% trance, 0.6x arousal decay, +4 arousal/turn when exposed or aroused).',
      resourceGainMult: { arousal: 1.3, trance: 1.2 },
      decayRateMult: { arousal: 0.6 },
      appearance: {
        prose: 'bearing a vivid glowing pink crest pulsing across her lower abdomen',
        imageTags: 'glowing womb tattoo, pink aura, flushed',
        slot: 'markings',
        priority: 86,
      },
      hooks: [
        {
          id: 'inmon_2_pulse',
          trigger: 'onTurnStart',
          when: "hasCondition('exposed') || res.arousal >= 40",
          actions: [{ op: 'delta_resource', target: 'self', resource: 'arousal', expr: '4', sourceTag: 'inmon_2' }],
        },
      ],
    },
    inmon_3: {
      key: 'inmon_3',
      name: 'Lewd Crest III: Dominion Brand',
      kind: 'curse',
      slot: 'crest_mark',
      cursed: true,
      locked: true,
      autoEquip: true,
      summary: 'Blazing labyrinth brand (+50% arousal, +35% trance, blocks Steady Breath, auto-fails 1–2 on composure).',
      resourceGainMult: { arousal: 1.5, trance: 1.35 },
      blockSpendActions: ['steady_breath'],
      combat: { checkIds: ['composure_save'], autoFailFaces: [1, 2] },
      appearance: {
        prose: 'branded with an intricate blazing magenta crest flaring bright with energy',
        imageTags: 'glowing womb tattoo, intricate rune, blazing pink light, overwhelmed',
        slot: 'markings',
        priority: 87,
      },
      hooks: [
        {
          id: 'inmon_3_pulse',
          trigger: 'onTurnStart',
          when: "actor.role == 'delver'",
          actions: [
            { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '6', sourceTag: 'inmon_3' },
            { op: 'delta_resource', target: 'self', resource: 'trance', expr: '5', sourceTag: 'inmon_3' },
          ],
        },
      ],
    },
    // ---- Hidden Curse Relics ----
    whispering_collar: {
      key: 'whispering_collar',
      name: 'Whispering Collar',
      kind: 'curse',
      slot: 'neck',
      layerId: 'restraint_inner',
      cursed: true,
      locked: true,
      autoEquip: true,
      summary: 'A disguised velvet choker that whispers soothing suggestions (+4 trance/turn).',
      narrative: { exposeTo: 'an', proseCue: 'A velvet collar murmurs faintly against the throat whenever resistance rises.', priority: 84 },
      appearance: { prose: 'wearing a dark locked whispering collar', imageTags: 'collar, choker, lock', slot: 'neck', priority: 82 },
      hooks: [
        {
          id: 'whispering_collar_tick',
          trigger: 'onTurnEnd',
          when: "actor.role == 'delver'",
          actions: [{ op: 'delta_resource', target: 'self', resource: 'trance', expr: '4', sourceTag: 'whispering_collar' }],
        },
      ],
    },
    edging_seal: {
      key: 'edging_seal',
      name: 'Edging Seal',
      kind: 'curse',
      slot: 'waist',
      layerId: 'restraint_inner',
      cursed: true,
      locked: true,
      autoEquip: true,
      summary: 'An arcane seal that pins arousal at 95% and blocks climax relief.',
      onEquip: [{ op: 'apply_condition', target: 'self', key: 'edging_lock', unit: 'permanent' }],
      hooks: [
        {
          id: 'edging_seal_enforce',
          trigger: 'onTurnStart',
          when: "!hasCondition('edging_lock')",
          actions: [{ op: 'apply_condition', target: 'self', key: 'edging_lock', unit: 'permanent' }],
        },
      ],
    },
    // ---- Counterplay Tools & Consumables ----
    coolant_ampoule: {
      key: 'coolant_ampoule',
      name: 'Coolant Ampoule',
      kind: 'consumable',
      summary: 'Chilled draught (-50 aphrodisiac, -20 arousal, grants Calming Balm). Requires free hands.',
      activeActions: [
        {
          id: 'drink',
          label: 'Drink Coolant',
          requiresExpr: "hasCapability('hands')",
          consumable: true,
          actions: [
            { op: 'delta_resource', target: 'self', resource: 'aphrodisiac', expr: '-50', sourceTag: 'coolant_ampoule' },
            { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '-20', sourceTag: 'coolant_ampoule' },
            { op: 'apply_condition', target: 'self', key: 'calming_balm', durationExpr: '10', unit: 'minutes' },
            { op: 'prime_cue', textExpr: "'Coolant numbs the feverish heat, restoring steady clarity.'" },
          ],
        },
      ],
    },
    smelling_salts: {
      key: 'smelling_salts',
      name: 'Smelling Salts',
      kind: 'tool',
      summary: 'Sharp herbal vial (-50 trance, clears Refractory Stun & Weakened Knees, grants Focused).',
      activeActions: [
        {
          id: 'inhale',
          label: 'Snap Awake',
          requiresExpr: "hasCapability('hands')",
          charges: 3,
          actions: [
            { op: 'delta_resource', target: 'self', resource: 'trance', expr: '-50', sourceTag: 'smelling_salts' },
            { op: 'remove_condition', target: 'self', key: 'refractory_stun' },
            { op: 'remove_condition', target: 'self', key: 'weakened_knees' },
            { op: 'apply_condition', target: 'self', key: 'focused', durationExpr: '2', unit: 'turns' },
            { op: 'prime_cue', textExpr: "'Sharp smelling salts snap the mind sharply back into focus!'" },
          ],
        },
      ],
    },
    alchemical_solvent: {
      key: 'alchemical_solvent',
      name: 'Alchemical Solvent',
      kind: 'tool',
      summary: 'Dissolves clinging slime and living resin (-60 coating, removes Slime Cocoon).',
      activeActions: [
        {
          id: 'pour',
          label: 'Dissolve Coating',
          requiresExpr: "hasCapability('hands')",
          charges: 3,
          actions: [
            { op: 'delta_resource', target: 'self', resource: 'coating', expr: '-60', sourceTag: 'solvent' },
            { op: 'remove_restraint', target: 'self', zoneOrKey: 'slime_cocoon' },
            { op: 'prime_cue', textExpr: "'Alchemical solvent fizzes through clinging slime, peeling it free.'" },
          ],
        },
      ],
    },
    calming_incense: {
      key: 'calming_incense',
      name: 'Calming Incense',
      kind: 'consumable',
      summary: 'Soothes arousal (-30) and grants Calming Balm.',
      activeActions: [
        {
          id: 'burn',
          label: 'Burn Incense',
          requiresExpr: "hasCapability('hands')",
          consumable: true,
          actions: [
            { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '-30', sourceTag: 'incense' },
            { op: 'apply_condition', target: 'self', key: 'calming_balm', durationExpr: '10', unit: 'minutes' },
          ],
        },
      ],
    },
    purifying_talisman: {
      key: 'purifying_talisman',
      name: 'Purifying Talisman',
      kind: 'consumable',
      summary: 'Cleanses cursed attire, edging lock, and Lewd Crest (-4 corruption).',
      activeActions: [
        {
          id: 'cleanse',
          label: 'Cleanse Curse',
          requiresExpr: "hasCapability('hands')",
          consumable: true,
          actions: [
            { op: 'remove_item', target: 'self', itemKey: 'edging_seal' },
            { op: 'remove_item', target: 'self', itemKey: 'whispering_collar' },
            { op: 'remove_item', target: 'self', itemKey: 'cursed_dancer_silks' },
            { op: 'remove_item', target: 'self', itemKey: 'cursed_maid_livery' },
            { op: 'remove_item', target: 'self', itemKey: 'cursed_bunny_corset' },
            { op: 'remove_item', target: 'self', itemKey: 'cursed_symbiote_sheath' },
            { op: 'remove_item', target: 'self', itemKey: 'inmon_3' },
            { op: 'remove_item', target: 'self', itemKey: 'inmon_2' },
            { op: 'remove_item', target: 'self', itemKey: 'inmon_1' },
            { op: 'remove_condition', target: 'self', key: 'edging_lock' },
            { op: 'remove_condition', target: 'self', key: 'humiliating_attire' },
            { op: 'tick_track', trackKey: 'corruption', expr: '-4' },
            { op: 'set_flag', target: 'self', key: 'corruptionPts', expr: 'max(0, (actor.flags.corruptionPts || 0) - 10)' },
            { op: 'prime_cue', textExpr: "'White shrine-fire shatters cursed binds and fades the labyrinth mark!'" },
          ],
        },
      ],
    },
    binding_shears: {
      key: 'binding_shears',
      name: 'Binding Shears',
      kind: 'tool',
      tags: ['shears'],
      summary: 'Quickly snips cuttable silk ribbons and velvet gags.',
      activeActions: [
        {
          id: 'snip',
          label: 'Snip Soft Bonds',
          requiresExpr: "hasCapability('hands')",
          actions: [
            { op: 'remove_restraint', target: 'self', zoneOrKey: 'silk_ribbons' },
            { op: 'remove_restraint', target: 'self', zoneOrKey: 'velvet_gag' },
            { op: 'remove_restraint', target: 'self', zoneOrKey: 'silk_blindfold' },
            { op: 'prime_cue', textExpr: "'Shears cleanly slice through soft ribbon and silk bindings.'" },
          ],
        },
      ],
    },
    tailors_kit: {
      key: 'tailors_kit',
      name: "Tailor's Kit",
      kind: 'tool',
      summary: 'Patches torn garments and restores composure (+10 willpower, removes Exposed).',
      activeActions: [
        {
          id: 'patch',
          label: 'Patch Outfit',
          requiresExpr: "hasCapability('hands')",
          charges: 3,
          actions: [
            { op: 'remove_condition', target: 'self', key: 'exposed' },
            { op: 'delta_resource', target: 'self', resource: 'willpower', expr: '10', sourceTag: 'tailors_kit' },
            { op: 'prime_cue', textExpr: "'Quick stitches pull torn fabric together, restoring a shred of poise.'" },
          ],
        },
      ],
    },
    smoke_pellet: {
      key: 'smoke_pellet',
      name: 'Smoke Pellet',
      kind: 'consumable',
      summary: 'Drops alert pressure (-2 Alert Clock) to slip past patrolling Wardens.',
      activeActions: [
        {
          id: 'throw',
          label: 'Deploy Smoke',
          requiresExpr: "hasCapability('hands')",
          consumable: true,
          actions: [
            { op: 'tick_track', trackKey: 'alert_clock', expr: '-2' },
            { op: 'prime_cue', textExpr: "'A sharp hiss of dense smoke conceals the delver from patrolling eyes.'" },
          ],
        },
      ],
    },
  },
  facilities: {
    ribbon_looms: {
      key: 'ribbon_looms',
      name: 'Enchanted Ribbon Looms',
      summary: 'Animated silk strands sweep across the chamber (-1 die on evasion).',
      dieMod: -1,
      activeActions: [
        {
          id: 'cut_cords',
          label: 'Sever Loom Cords',
          requiresExpr: "hasCapability('hands')",
          actions: [{ op: 'prime_cue', textExpr: "'Animated ribbon cords snap back harmlessly across the chamber.'" }],
        },
      ],
    },
    aphrodisiac_censer: {
      key: 'aphrodisiac_censer',
      name: 'Aphrodisiac Censer',
      summary: 'Swinging brass censer venting sweet pink haze (+20 aphrodisiac on inhale).',
      activeActions: [
        {
          id: 'inhale_mist',
          label: 'Breathe Mist (Trap)',
          actions: [
            { op: 'delta_resource', target: 'self', resource: 'aphrodisiac', expr: '20', sourceTag: 'censer' },
            { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '12', sourceTag: 'censer' },
            {
              op: 'add_timed_effect',
              target: 'self',
              id: 'censer_haze',
              label: 'Censer Haze',
              durationMinutes: 10,
              dotResource: { resource: 'arousal', perMinute: 3, sourceTag: 'censer_dot' },
            },
          ],
        },
      ],
    },
    enchanted_mirror: {
      key: 'enchanted_mirror',
      name: 'Enchanted Mirror',
      summary: 'Silvered alcove mirror that drags stray glances into hypnotic trance.',
      activeActions: [
        {
          id: 'gaze',
          label: 'Gaze in Mirror',
          actions: [
            { op: 'delta_resource', target: 'self', resource: 'trance', expr: '22', sourceTag: 'mirror' },
            { op: 'delta_resource', target: 'self', resource: 'willpower', expr: '-8', sourceTag: 'mirror' },
          ],
        },
      ],
    },
    slime_vat: {
      key: 'slime_vat',
      name: 'Overflowing Slime Vat',
      summary: 'Bubbling basin of translucent living slime (+25 coating).',
      activeActions: [
        {
          id: 'splash',
          label: 'Trigger Splash',
          actions: [
            { op: 'delta_resource', target: 'self', resource: 'coating', expr: '25', sourceTag: 'slime_vat' },
            { op: 'damage_item', target: 'self', slotOrItem: 'skirt_breeches', expr: '25', damageType: 'slime' },
          ],
        },
      ],
    },
    sanctuary_basin: {
      key: 'sanctuary_basin',
      name: 'Sanctuary Cleansing Basin',
      summary: 'Rare safe-room basin that purges all three affliction gauges (-50) and restores +30 Stamina.',
      activeActions: [
        {
          id: 'cleanse',
          label: 'Cleanse & Rest',
          actions: [
            { op: 'delta_resource', target: 'self', resource: 'aphrodisiac', expr: '-50', sourceTag: 'sanctuary' },
            { op: 'delta_resource', target: 'self', resource: 'trance', expr: '-50', sourceTag: 'sanctuary' },
            { op: 'delta_resource', target: 'self', resource: 'coating', expr: '-50', sourceTag: 'sanctuary' },
            { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '-40', sourceTag: 'sanctuary' },
            { op: 'delta_resource', target: 'self', resource: 'stamina', expr: '30', sourceTag: 'sanctuary' },
            { op: 'remove_condition', target: 'self', key: 'edging_lock' },
            { op: 'prime_cue', textExpr: "'Cool sacred water washes away toxins, slime, and hypnotic haze.'" },
          ],
        },
      ],
    },
    warden_key_rack: {
      key: 'warden_key_rack',
      name: 'Warden Key Rack',
      summary: 'Wall pegboard holding spare keys to crystal and gold locks.',
      activeActions: [
        {
          id: 'steal_key',
          label: 'Lift Key',
          requiresExpr: "hasCapability('hands')",
          actions: [{ op: 'prime_cue', textExpr: "'Recovered a glistening key matching the labyrinth locks!'" }],
        },
      ],
    },
  },
  roles: {
    delver: {
      key: 'delver',
      label: 'Delver',
      description: 'Adventurer braving the Velvet Labyrinth while managing escalating status ladders.',
      allowClasses: true,
      classCount: 1,
      archetypeLabel: 'Class',
      defaultInventory: [
        ...DEFAULT_DELVER_OUTFIT,
        { key: 'coolant_ampoule', name: 'Coolant Ampoule', equipped: false },
        { key: 'smelling_salts', name: 'Smelling Salts', equipped: false },
        { key: 'alchemical_solvent', name: 'Alchemical Solvent', equipped: false },
        { key: 'binding_shears', name: 'Binding Shears', equipped: false },
        { key: 'purifying_talisman', name: 'Purifying Talisman', equipped: false },
      ],
      aiBehaviorHints: [
        'cautious explorer watching for floor plates and mist vents',
        'determined survivor balancing composure against dwindling supplies',
      ],
      hooks: [],
    },
    warden: {
      key: 'warden',
      label: 'Labyrinth Warden',
      description: 'Enchanted guardian wielding status-combo traps, restraints, and hypnotic pressure.',
      allowClasses: false,
      aiBehaviorHints: [
        'playfully relentless jailer who layers aphrodisiac mist, hypnotic whispers, and silk bindings',
        'patient trap-tender who prefers pinning arousal at the brink rather than ending the chase early',
        'methodical slime-weaver targeting garments first to expose vulnerabilities',
      ],
      hooks: [],
    },
    captive: {
      key: 'captive',
      label: 'Captive Ally',
      description: 'Fellow delver caught in the labyrinth who can assist with rescues or keys.',
      allowClasses: false,
      aiBehaviorHints: [
        'hopeful captive looking for an opportunity to aid an ally',
        'resourceful prisoner keeping track of warden patrol timing and spare keys',
      ],
      hooks: [],
    },
  },
  classes: {
    labyrinth_rogue: {
      key: 'labyrinth_rogue',
      label: 'Labyrinth Rogue',
      description: 'Nimble lockpicker specializing in dodging snares and slipping restraints.',
      allowedRoles: ['delver'],
      primaryAttrs: ['DEX', 'WIL'],
      statMods: { DEX: 2, WIL: 1 },
      startingItems: [
        { key: 'binding_shears', name: 'Binding Shears', equipped: false },
        { key: 'smoke_pellet', name: 'Smoke Pellet', equipped: false },
      ],
      appearance: { prose: 'equipped with sleek dark utility straps and lockpicks', imageTags: 'utility belt', slot: 'waist', priority: 50, parts: [{ slot: 'other', priority: 50, imageTags: 'rogue, dark clothes' }] },
    },
    shrine_acolyte: {
      key: 'shrine_acolyte',
      label: 'Shrine Acolyte',
      description: 'Steadfast purifier with stronger composure and cleansing talismans.',
      allowedRoles: ['delver'],
      primaryAttrs: ['WIL', 'CHA'],
      statMods: { WIL: 2, CHA: 1 },
      startingItems: [
        { key: 'purifying_talisman', name: 'Purifying Talisman', equipped: false },
        { key: 'calming_incense', name: 'Calming Incense', equipped: false },
      ],
      appearance: { prose: 'wearing a braided purification cord and sacred charm satchel', imageTags: 'shrine maiden accents, ofuda, charm', slot: 'other', priority: 50 },
    },
    spellblade: {
      key: 'spellblade',
      label: 'Spellblade',
      description: 'Resilient duelist who excels at breaking free and forcing locked doors.',
      allowedRoles: ['delver'],
      primaryAttrs: ['STR', 'DEX'],
      statMods: { STR: 2, DEX: 1 },
      startingItems: [
        { key: 'tailors_kit', name: "Tailor's Kit", equipped: false },
        { key: 'alchemical_solvent', name: 'Alchemical Solvent', equipped: false },
      ],
      appearance: { prose: 'carrying a rune-etched shortblade and reinforced leather vambraces', imageTags: 'spellblade, vambraces', slot: 'forearms', priority: 50, parts: [{ slot: 'held_main', priority: 50, imageTags: 'sword' }] },
    },
    arcane_scholar: {
      key: 'arcane_scholar',
      label: 'Arcane Scholar',
      description: 'Sharp theorist adept at disarming enchanted runes and resisting fog.',
      allowedRoles: ['delver'],
      primaryAttrs: ['INT', 'WIL'],
      statMods: { INT: 2, WIL: 1 },
      startingItems: [
        { key: 'coolant_ampoule', name: 'Coolant Ampoule', equipped: false },
        { key: 'smelling_salts', name: 'Smelling Salts', equipped: false },
      ],
      appearance: { prose: 'wearing brass spectacles and a rune-script satchel', imageTags: 'scholar, satchel, magic runes', slot: 'other', priority: 50, parts: [{ slot: 'eyewear', priority: 50, showBeneath: true, imageTags: 'glasses' }] },
    },
  },
  collections: {
    archetypes: { label: 'Class', count: 1, allowDuplicates: false, recalcStatsOnChange: true },
    traits: { label: 'Quirks', defaultCount: 1, maxCount: 4, overflowPolicy: 'reject' },
  },
  chargen: [
    { id: 'pick_role', label: 'Role', kind: 'pick_role', config: { defaultRole: 'delver' } },
    { id: 'roll_attrs', label: 'Attributes', kind: 'roll_attributes', config: { expr: '4d6kh3' } },
    { id: 'pick_class', label: 'Class', kind: 'pick_or_roll_archetypes', config: {} },
    { id: 'roll_colors', label: 'Colors', kind: 'roll_table', config: { tableId: 'colors_d6', flagKey: 'colors', count: 2 } },
    { id: 'roll_bio', label: 'Biometrics', kind: 'roll_biometrics', config: {} },
    { id: 'finalize', label: 'Finalize', kind: 'finalize', config: {} },
  ],
  resolution: {
    defaultCheckId: 'trap_evade',
    roundScales: {
      crawl: { label: 'Chamber Turn', secondsPerRound: 6 },
      escape: { label: 'Captive Escape', secondsPerRound: 60 },
    },
    defaultRoundScale: 'crawl',
    initiativeSource: {
      mode: 'roll',
      checkId: 'initiative',
      advanceMinutesOnRound: 1,
      autoAdvanceOnGeneration: true,
    },
    checks: {
      initiative: {
        id: 'initiative',
        label: 'Initiative',
        mode: 'target_number',
        channels: { main: { diceExpr: '1d20' } },
        totalExpr: 'ch.main.sum + mod.DEX',
      },
      trap_evade: {
        id: 'trap_evade',
        label: 'Evade Trap',
        mode: 'target_number',
        allowedAttrs: ['DEX', 'STR', 'INT'],
        channels: { main: { diceExpr: '1d20' } },
        modifiers: [
          {
            id: 'evade_paralyzed',
            when: "hasCondition('paralyzed')",
            autoOutcome: {
              id: 'fail',
              label: 'Auto-Fail (Paralyzed)',
              narrativeHint: 'Paralysis locks the delver in place as the trap springs.',
            },
          },
          { id: 'evade_blind', when: "!hasCapability('vision')", rollMode: 'disadvantage' },
          { id: 'evade_bogged', when: "hasCondition('bogged_2')", rollMode: 'disadvantage' },
          { id: 'evade_stun', when: "hasCondition('refractory_stun')", rollMode: 'disadvantage' },
          { id: 'evade_slick', when: "hasCondition('slick_1')", resultMod: -1 },
          { id: 'evade_drowsy', when: "hasCondition('drowsy_1')", resultMod: -1 },
        ],
        totalExpr: 'ch.main.sum + mod(effectiveAttr) + resultMod',
        outcomes: [
          { id: 'crit', label: 'Clean Dodge & Spot Latch', when: 'total >= dc + 5' },
          { id: 'pass', label: 'Evaded', when: 'total >= dc' },
          {
            id: 'graze',
            label: 'Grazed (Outfit Torn)',
            when: 'total >= dc - 3',
            actions: [{ op: 'damage_item', target: 'self', slotOrItem: 'bodice', expr: '40', damageType: 'snag' }],
          },
          {
            id: 'fail',
            label: 'Caught in Trap',
            when: 'true',
            actions: [
              { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '15', sourceTag: 'trap' },
              { op: 'delta_resource', target: 'self', resource: 'stamina', expr: '-10', sourceTag: 'trap' },
            ],
          },
        ],
      },
      trap_disarm: {
        id: 'trap_disarm',
        label: 'Disarm Mechanism',
        mode: 'target_number',
        allowedAttrs: ['INT', 'DEX'],
        channels: { main: { diceExpr: '1d20' } },
        modifiers: [
          {
            id: 'disarm_no_hands',
            when: "!hasCapability('hands')",
            autoOutcome: { id: 'fail', label: 'Auto-Fail (Hands Bound)' },
          },
          { id: 'disarm_blind', when: "!hasCapability('vision')", resultMod: -4 },
          { id: 'disarm_aroused', when: "res.arousal >= 65 || hasCondition('heat_haze_2')", resultMod: -2 },
          { id: 'disarm_drowsy', when: "hasCondition('drowsy_1')", resultMod: -1 },
          { id: 'disarm_brink', when: 'res.arousal >= 85', rollMode: 'disadvantage' },
          { id: 'disarm_overheat', when: "hasCondition('overwhelming_heat_3')", rollMode: 'disadvantage' },
        ],
        totalExpr: 'ch.main.sum + mod(effectiveAttr) + resultMod',
        outcomes: [
          { id: 'pass', label: 'Disarmed Safely', when: 'total >= dc' },
          {
            id: 'fail',
            label: 'Mechanism Sprung',
            when: 'true',
            actions: [
              { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '12', sourceTag: 'trap_disarm_fail' },
              { op: 'tick_track', trackKey: 'alert_clock', expr: '1' },
            ],
          },
        ],
      },
      composure_save: {
        id: 'composure_save',
        label: 'Composure Save',
        mode: 'target_number',
        allowedAttrs: ['WIL', 'CON', 'CHA'],
        channels: { main: { diceExpr: '1d20' } },
        modifiers: [
          { id: 'comp_flushed', when: "hasCondition('flushed_1')", resultMod: -1 },
          { id: 'comp_heat2', when: "hasCondition('heat_haze_2')", resultMod: -2 },
          { id: 'comp_heat3', when: "hasCondition('overwhelming_heat_3')", rollMode: 'disadvantage' },
          { id: 'comp_trance2', when: "hasCondition('entranced_2')", resultMod: -2 },
          { id: 'comp_trance3', when: "hasCondition('enthralled_3')", rollMode: 'disadvantage' },
          { id: 'comp_shame', when: "hasCondition('humiliating_attire')", resultMod: -2 },
        ],
        totalExpr: 'ch.main.sum + mod(effectiveAttr) + resultMod',
        outcomes: [
          { id: 'pass', label: 'Poise Held', when: 'total >= dc' },
          {
            id: 'fail',
            label: 'Composure Slips',
            when: 'true',
            actions: [
              { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '18', sourceTag: 'composure_fail' },
              { op: 'delta_resource', target: 'self', resource: 'willpower', expr: '-10', sourceTag: 'composure_fail' },
              { op: 'tick_track', trackKey: 'corruption', expr: '1' },
              { op: 'set_flag', target: 'self', key: 'corruptionPts', expr: '(actor.flags.corruptionPts || 0) + 2' },
            ],
          },
        ],
      },
      warden_attack: {
        id: 'warden_attack',
        label: 'Warden Strike (Garment Bands)',
        mode: 'attack_vs_derived',
        allowedAttrs: ['DEX', 'STR'],
        channels: { main: { diceExpr: '1d20' } },
        totalExpr: 'ch.main.sum + mod(effectiveAttr) + resultMod',
        attackHitBands: {
          baseDefenseExpr: 'defender.derived.evasion',
          totalDefenseExpr: 'defender.derived.wardAc',
          onArmorOnlyHit: [
            { op: 'damage_item', target: 'target', slotOrItem: 'bodice', expr: '35', damageType: 'slash' },
            { op: 'prime_cue', textExpr: "'Grazing strike catches and shreds the delver bodice!'" },
          ],
        },
        outcomes: [
          { id: 'hit', label: 'Direct Hit', when: 'total >= defender.derived.wardAc' },
          { id: 'armor', label: 'Garment Shredded', when: 'total >= defender.derived.evasion' },
          { id: 'miss', label: 'Clean Miss', when: 'true' },
        ],
      },
      opposed_grapple: {
        id: 'opposed_grapple',
        label: 'Opposed Grapple',
        mode: 'opposed',
        allowedAttrs: ['STR', 'DEX'],
        channels: { main: { diceExpr: '1d20' } },
        modifiers: [
          { id: 'grp_paralyzed', when: "hasCondition('paralyzed')", rollMode: 'disadvantage' },
          { id: 'grp_slick', when: "hasCondition('slick_1')", resultMod: -1 },
          { id: 'grp_trance2', when: "hasCondition('entranced_2')", resultMod: -2 },
        ],
        totalExpr: 'ch.main.sum + mod(effectiveAttr) + resultMod',
        outcomes: [
          { id: 'win', label: 'Break Free / Overpower', when: 'total >= dc' },
          {
            id: 'lose',
            label: 'Pinned',
            when: 'true',
            actions: [
              { op: 'delta_resource', target: 'self', resource: 'stamina', expr: '-10', sourceTag: 'grapple' },
              { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '8', sourceTag: 'grapple' },
            ],
          },
        ],
      },
      purge_aphrodisiac: {
        id: 'purge_aphrodisiac',
        label: 'Sweat Out Aphrodisiac',
        mode: 'target_number',
        allowedAttrs: ['CON', 'WIL'],
        channels: { main: { diceExpr: '1d20' } },
        modifiers: [
          { id: 'p_aphro_aroused', when: 'res.arousal >= 65', resultMod: -2 },
          { id: 'p_aphro_overload', when: "hasCondition('sensory_overload')", resultMod: -2 },
          { id: 'p_aphro_stun', when: "hasCondition('refractory_stun')", rollMode: 'disadvantage' },
        ],
        totalExpr: 'ch.main.sum + mod(effectiveAttr) + resultMod',
        outcomes: [
          {
            id: 'pass',
            label: 'Heat Eased',
            when: 'total >= dc',
            actions: [
              { op: 'delta_resource', target: 'self', resource: 'aphrodisiac', expr: '-30', sourceTag: 'purge' },
              { op: 'apply_condition', target: 'self', key: 'calming_balm', durationExpr: '10', unit: 'minutes' },
            ],
          },
          {
            id: 'fail',
            label: 'Fever Deepens',
            when: 'true',
            actions: [
              { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '8', sourceTag: 'purge_fail' },
              { op: 'delta_resource', target: 'self', resource: 'stamina', expr: '-6', sourceTag: 'purge_fail' },
            ],
          },
        ],
        pushRoll: {
          allowedWhen: "outcome == 'fail'",
          onPush: [
            { op: 'delta_resource', target: 'self', resource: 'stamina', expr: '-12', sourceTag: 'push' },
            { op: 'delta_resource', target: 'self', resource: 'willpower', expr: '-8', sourceTag: 'push' },
            { op: 'tick_track', trackKey: 'alert_clock', expr: '1' },
          ],
          onPushFail: [
            { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '15', sourceTag: 'push_fail' },
            { op: 'apply_condition', target: 'self', key: 'refractory_stun', durationExpr: '1', unit: 'turns' },
          ],
        },
      },
      purge_trance: {
        id: 'purge_trance',
        label: 'Snap Out of Trance',
        mode: 'target_number',
        allowedAttrs: ['WIL', 'INT'],
        channels: { main: { diceExpr: '1d20' } },
        modifiers: [
          { id: 'p_tr_aroused', when: 'res.arousal >= 65', resultMod: -2 },
          { id: 'p_tr_overload', when: "hasCondition('sensory_overload')", resultMod: -2 },
          { id: 'p_tr_stun', when: "hasCondition('refractory_stun')", rollMode: 'disadvantage' },
        ],
        totalExpr: 'ch.main.sum + mod(effectiveAttr) + resultMod',
        outcomes: [
          {
            id: 'pass',
            label: 'Clarity Restored',
            when: 'total >= dc',
            actions: [
              { op: 'delta_resource', target: 'self', resource: 'trance', expr: '-30', sourceTag: 'purge' },
              { op: 'apply_condition', target: 'self', key: 'focused', durationExpr: '2', unit: 'turns' },
            ],
          },
          {
            id: 'fail',
            label: 'Fog Thickens',
            when: 'true',
            actions: [
              { op: 'delta_resource', target: 'self', resource: 'trance', expr: '10', sourceTag: 'purge_fail' },
              { op: 'delta_resource', target: 'self', resource: 'willpower', expr: '-8', sourceTag: 'purge_fail' },
            ],
          },
        ],
        pushRoll: {
          allowedWhen: "outcome == 'fail'",
          onPush: [
            { op: 'delta_resource', target: 'self', resource: 'willpower', expr: '-10', sourceTag: 'push' },
            { op: 'tick_track', trackKey: 'alert_clock', expr: '1' },
          ],
          onPushFail: [{ op: 'delta_resource', target: 'self', resource: 'trance', expr: '15', sourceTag: 'push_fail' }],
        },
      },
      purge_coating: {
        id: 'purge_coating',
        label: 'Scrape Off Coating',
        mode: 'target_number',
        allowedAttrs: ['STR', 'DEX'],
        channels: { main: { diceExpr: '1d20' } },
        modifiers: [
          { id: 'p_ct_aroused', when: 'res.arousal >= 65', resultMod: -2 },
          { id: 'p_ct_stun', when: "hasCondition('refractory_stun')", rollMode: 'disadvantage' },
        ],
        totalExpr: 'ch.main.sum + mod(effectiveAttr) + resultMod',
        outcomes: [
          {
            id: 'pass',
            label: 'Coating Cleared',
            when: 'total >= dc',
            actions: [{ op: 'delta_resource', target: 'self', resource: 'coating', expr: '-35', sourceTag: 'purge' }],
          },
          {
            id: 'fail',
            label: 'Slime Spreads',
            when: 'true',
            actions: [
              { op: 'delta_resource', target: 'self', resource: 'coating', expr: '8', sourceTag: 'purge_fail' },
              { op: 'delta_resource', target: 'self', resource: 'stamina', expr: '-8', sourceTag: 'purge_fail' },
            ],
          },
        ],
        pushRoll: {
          allowedWhen: "outcome == 'fail'",
          onPush: [
            { op: 'delta_resource', target: 'self', resource: 'stamina', expr: '-12', sourceTag: 'push' },
            { op: 'tick_track', trackKey: 'alert_clock', expr: '1' },
          ],
          onPushFail: [{ op: 'delta_resource', target: 'self', resource: 'coating', expr: '15', sourceTag: 'push_fail' }],
        },
      },
      force_door_sim: {
        id: 'force_door_sim',
        label: 'Force Locked Door',
        mode: 'simulation',
        inputs: [{ key: 'doorStrength', label: 'Door Strength', kind: 'number', defaultExpr: '35' }],
        variables: [{ key: 'force', expr: "biometric('weight_lb') * 0.15 + attr.STR * 2" }],
        outcomes: [
          {
            id: 'open',
            label: 'Door Forced Open',
            when: 'sim.force >= choice.doorStrength',
            outputs: { force: 'sim.force' },
            actions: [{ op: 'tick_track', trackKey: 'alert_clock', expr: '1' }],
          },
          {
            id: 'bounce',
            label: 'Door Holds Firm',
            when: 'true',
            outputs: { force: 'sim.force' },
            actions: [{ op: 'delta_resource', target: 'self', resource: 'stamina', expr: '-8', sourceTag: 'impact' }],
          },
        ],
      },
    },
    defeatConditions: [
      {
        id: 'succumbed_cocoon',
        label: 'Succumbed: Living Cocoon',
        priority: 100,
        when: "res.coating >= 100 && !hasCapability('hands')",
        actions: [
          { op: 'apply_condition', target: 'self', key: 'captive', unit: 'permanent' },
          { op: 'set_stage_field', field: 'room_state', value: 'Encased Alcove' },
          { op: 'prime_cue', textExpr: "'SUCCUMB (Cocoon): Completely encased and immobile — shift scene to the Encased Alcove for escape/rescue.'" },
        ],
      },
      {
        id: 'succumbed_thrall',
        label: 'Succumbed: Enthralled',
        priority: 95,
        when: 'res.trance >= 100 && res.willpower <= 15',
        actions: [
          { op: 'apply_condition', target: 'self', key: 'enthralled_3', unit: 'permanent' },
          { op: 'add_timed_effect', target: 'self', id: 'thrall_haze', label: 'Thrall Haze', durationMinutes: 60, statMods: { WIL: -3 } },
          { op: 'prime_cue', textExpr: "'SUCCUMB (Thrall): Mind yields to hypnotic conditioning — transition to captive obedience and eventual snap-back arc.'" },
        ],
      },
      {
        id: 'succumbed_fever',
        label: 'Succumbed: Delirious Fever',
        priority: 90,
        when: 'res.aphrodisiac >= 100 && res.stamina <= 0',
        actions: [
          { op: 'apply_condition', target: 'self', key: 'captive', unit: 'permanent' },
          { op: 'grant_item', target: 'self', itemKey: 'inmon_1' },
          { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '-50', sourceTag: 'fever_reset' },
          { op: 'prime_cue', textExpr: "'SUCCUMB (Fever): Collapses into delirious heat — route to captive-ward recovery with a newly etched Dormant Sigil.'" },
        ],
      },
      {
        id: 'succumbed_bound',
        label: 'Succumbed: Bound & Exhausted',
        priority: 85,
        when: "res.stamina <= 0 && !hasCapability('hands')",
        actions: [
          { op: 'apply_condition', target: 'self', key: 'captive', unit: 'permanent' },
          { op: 'prime_cue', textExpr: "'SUCCUMB (Bound): Exhausted while helplessly restrained — route to holding cell recovery.'" },
        ],
      },
      {
        id: 'succumbed_broken_will',
        label: 'Succumbed: Broken Will',
        priority: 80,
        when: 'res.willpower <= 0',
        actions: [
          { op: 'apply_condition', target: 'self', key: 'compliant_haze', durationExpr: '30', unit: 'minutes' },
          { op: 'prime_cue', textExpr: "'SUCCUMB (Broken Will): Composure shatters under stacked afflictions into a dazed reprieve.'" },
        ],
      },
    ],
  },
  spendActions: [
    {
      id: 'burn_resolve',
      label: 'Burn Resolve',
      timing: 'anytime',
      resource: 'willpower',
      costExpr: '15',
      requiresExpr: 'res.willpower >= 15',
      actions: [
        { op: 'delta_resource', target: 'self', resource: 'trance', expr: '-25', sourceTag: 'burn_resolve' },
        { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '-20', sourceTag: 'burn_resolve' },
        { op: 'apply_condition', target: 'self', key: 'focused', durationExpr: '2', unit: 'turns' },
        { op: 'prime_cue', textExpr: "'Iron focus cuts sharply through hypnotic fog and mounting tension!'" },
      ],
    },
    {
      id: 'adrenaline_surge',
      label: 'Adrenaline Surge',
      timing: 'anytime',
      resource: 'stamina',
      costExpr: '15',
      requiresExpr: 'res.stamina >= 15',
      actions: [
        { op: 'delta_resource', target: 'self', resource: 'coating', expr: '-25', sourceTag: 'adrenaline_surge' },
        { op: 'remove_condition', target: 'self', key: 'refractory_stun' },
        { op: 'remove_condition', target: 'self', key: 'weakened_knees' },
        { op: 'prime_cue', textExpr: "'A sharp surge of adrenaline shakes off sluggish weakness and clinging slime!'" },
      ],
    },
    {
      id: 'steady_breath',
      label: 'Steady Breath',
      timing: 'anytime',
      resource: 'stamina',
      costExpr: '5',
      requiresExpr: "!hasCondition('overwhelming_heat_3') && hasCapability('speech')",
      actions: [
        { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '-15', sourceTag: 'steady_breath' },
        { op: 'delta_resource', target: 'self', resource: 'aphrodisiac', expr: '-10', sourceTag: 'steady_breath' },
      ],
    },
  ],
  relationships: {
    edgeTypes: [
      {
        key: 'keyholder',
        label: 'Keyholder',
        directed: true,
        allowMutual: false,
        allowMultipleSources: false,
        proseTemplate: "{{from}} holds the key to {{to}}'s locked restraints.",
        hooks: [],
      },
      {
        key: 'leverage',
        label: 'Leverage',
        directed: true,
        allowMutual: true,
        allowMultipleSources: true,
        weighted: true,
        minValue: 0,
        defaultValue: 0,
        spendable: true,
        proseTemplate: '{{from}} holds {{value}} Leverage over {{to}}.',
        hooks: [],
      },
    ],
  },
  tables: {
    colors_d6: {
      id: 'colors_d6',
      label: 'Color Palette',
      kind: 'list_1d',
      dice: '1d6',
      positionalAppearanceTemplates: [
        { prose: 'with {{value_lower}} hair', imageTags: '{{value_lower}} hair', slot: 'hair_color', priority: 75 },
        { prose: 'and {{value_lower}} eyes', imageTags: '{{value_lower}} eyes', slot: 'eye_color', priority: 74 },
      ],
      entries: [
        { range: '1', label: 'Silver' },
        { range: '2', label: 'Obsidian' },
        { range: '3', label: 'Crimson' },
        { range: '4', label: 'Sapphire' },
        { range: '5', label: 'Amber' },
        { range: '6', label: 'Violet' },
      ],
    },
    traps_d6: {
      id: 'traps_d6',
      label: 'Chamber Trap',
      kind: 'list_1d',
      dice: '1d6',
      entries: [
        { range: '1', label: 'Aphrodisiac Mist Vent', effects: [{ op: 'delta_resource', target: 'self', resource: 'aphrodisiac', expr: '25', sourceTag: 'trap' }] },
        { range: '2', label: 'Hypnotic Pendulum Chime', effects: [{ op: 'delta_resource', target: 'self', resource: 'trance', expr: '25', sourceTag: 'trap' }] },
        { range: '3', label: 'Ceiling Slime Drop', effects: [{ op: 'delta_resource', target: 'self', resource: 'coating', expr: '30', sourceTag: 'trap' }] },
        { range: '4', label: 'Shock Rune (Paralysis)', effects: [{ op: 'apply_condition', target: 'self', key: 'paralyzed', durationExpr: '2', unit: 'turns' }] },
        { range: '5', label: 'Enchanted Silk Snare', effects: [{ op: 'apply_restraint', target: 'self', restraintKey: 'silk_ribbons' }] },
        { range: '6', label: 'Mimic Wardrobe', effects: [{ op: 'grant_item', target: 'self', itemKey: 'cursed_dancer_silks' }] },
      ],
    },
    trap_mishaps_d66: {
      id: 'trap_mishaps_d66',
      label: 'Trap Mishaps (Sharded d66)',
      kind: 'sharded_table',
      dice: 'd66',
      totalEntries: 36,
      shardPrefix: 'Velvet Labyrinth: Trap Mishaps [',
      shardSize: 36,
      shardFormat: 'compact_tsv',
      shardIndex: [{ min: 11, max: 66, entryName: 'Velvet Labyrinth: Trap Mishaps [1-36]' }],
    },
    wing_hazards_silk: {
      id: 'wing_hazards_silk',
      label: 'Silk Conservatory Hazards',
      kind: 'list_1d',
      dice: '1d3',
      entries: [
        { range: '1', label: 'Crimson Ribbon Looms' },
        { range: '2', label: 'Sweet Pollen Mist' },
        { range: '3', label: 'Laced Snare Archway' },
      ],
    },
    wing_hazards_clockwork: {
      id: 'wing_hazards_clockwork',
      label: 'Clockwork Vaults Hazards',
      kind: 'list_1d',
      dice: '1d3',
      entries: [
        { range: '1', label: 'Crystal Armbinder Clamps' },
        { range: '2', label: 'Ticking Pendulum Chimes' },
        { range: '3', label: 'Shock-Plate Corridor' },
      ],
    },
    wing_hazards_baths: {
      id: 'wing_hazards_baths',
      label: 'Sunken Baths Hazards',
      kind: 'list_1d',
      dice: '1d3',
      entries: [
        { range: '1', label: 'Warm Slime Basin' },
        { range: '2', label: 'Aphrodisiac Steam Vents' },
        { range: '3', label: 'Slippery Moss Steps' },
      ],
    },
    wing_hazards_cells: {
      id: 'wing_hazards_cells',
      label: 'Obsidian Cells Hazards',
      kind: 'list_1d',
      dice: '1d3',
      entries: [
        { range: '1', label: 'Mirror Alcove' },
        { range: '2', label: 'Gilded Ankle Shackles' },
        { range: '3', label: 'Warden Key Gallery' },
      ],
    },
  },
  decks: {
    labyrinth_deck: {
      id: 'labyrinth_deck',
      label: 'Labyrinth Chamber Deck',
      autoReshuffleOnEmpty: true,
      supportsHand: true,
      cards: [
        { id: 'c_mist_gallery', label: 'Mist Gallery', tags: ['trap'], proseCue: 'Pink mist coils gently around ornate brass censers.', reversedCue: 'Pressurized censers hiss open simultaneously!' },
        { id: 'c_silk_hall', label: 'Silk Ribbon Hall', tags: ['restraint'], proseCue: 'Draped crimson ribbons sway lightly in a draft.', reversedCue: 'Ribbons snap taut from the ceiling!' },
        { id: 'c_mirror_nook', label: 'Mirror Alcove', tags: ['trance'], proseCue: 'Tall silvered mirrors reflect warm candlelight.', reversedCue: 'Reflections shimmer with hypnotic spiral light!' },
        { id: 'c_slime_cistern', label: 'Slime Cistern', tags: ['coating'], proseCue: 'Shallow translucent pool glimmers across the flagstones.', reversedCue: 'A heavy glob of living slime drops from overhead!' },
        { id: 'c_wardrobe_vault', label: 'Wardrobe Vault', tags: ['curse'], proseCue: 'Ornate mannequins display silk, velvet, and lace.', reversedCue: 'A gilded chest snaps open toward the delver!' },
        { id: 'c_sanctuary', label: 'Sanctuary Basin', tags: ['safe'], proseCue: 'Quiet marble basin glows faintly with cool purifying water.', reversedCue: 'A faint chime warns that Wardens patrol nearby.' },
      ],
    },
  },
  stage: {
    label: 'The Velvet Labyrinth',
    defaultName: 'The Velvet Labyrinth',
    encounterFillRole: 'warden',
    encounterFillLabel: 'Labyrinth Warden',
    encounterTableSize: 6,
    fields: [
      { key: 'wing', label: 'Wing', kind: 'enum', options: ['Silk Conservatory', 'Clockwork Vaults', 'Sunken Baths', 'Obsidian Cells'], defaultValue: 'Silk Conservatory' },
      {
        key: 'ambient_hazard',
        label: 'Ambient Hazard',
        kind: 'string',
        dependsOnField: 'wing',
        tableByFieldValue: {
          'Silk Conservatory': 'wing_hazards_silk',
          'Clockwork Vaults': 'wing_hazards_clockwork',
          'Sunken Baths': 'wing_hazards_baths',
          'Obsidian Cells': 'wing_hazards_cells',
        },
        narrative: { exposeTo: 'an', priority: 72 },
      },
      { key: 'lighting', label: 'Lighting', kind: 'enum', options: ['Torchlit', 'Candle-Dim', 'Bioluminescent Mist', 'Pitch Dark'], defaultValue: 'Candle-Dim', narrative: { exposeTo: 'an', priority: 68 } },
      { key: 'room_state', label: 'Room State', kind: 'enum', options: ['Untouched', 'Sprung', 'Secured', 'Holding Cell', 'Encased Alcove'], defaultValue: 'Untouched', narrative: { exposeTo: 'an', priority: 74 } },
    ],
  },
  safetyOverride: {
    command: '/safeword',
    fadeToBlackOnTrigger: true,
    lines: ['Non-consensual real-world harm or lethal gore'],
    veils: ['Explicit acts beyond chosen comfort level (fade to black)'],
    actions: [
      { op: 'remove_restraint', target: 'self', zoneOrKey: '*', force: true },
      { op: 'remove_condition', target: 'self', key: 'edging_lock' },
      { op: 'remove_condition', target: 'self', key: 'captive' },
      { op: 'remove_condition', target: 'self', key: 'enthralled_3' },
      { op: 'remove_condition', target: 'self', key: 'paralyzed' },
      { op: 'remove_condition', target: 'self', key: 'encased_3' },
      { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '-999', sourceTag: 'safeword' },
      { op: 'delta_resource', target: 'self', resource: 'aphrodisiac', expr: '-999', sourceTag: 'safeword' },
      { op: 'delta_resource', target: 'self', resource: 'trance', expr: '-999', sourceTag: 'safeword' },
      { op: 'delta_resource', target: 'self', resource: 'coating', expr: '-999', sourceTag: 'safeword' },
      { op: 'prime_cue', textExpr: "'SAFE WORD invoked: pause/fade scene and clear all restraints, locks, and acute tension.'" },
    ],
  },
  hookGuardrails: { maxDepth: 8, defaultOncePerTx: true },
  hooks: [
    // ---- Priority-ordered onResourceDelta multipliers (Edging Cap runs LAST at priority 10) ----
    {
      id: 'climax_sensitivity_mult',
      trigger: 'onResourceDelta',
      priority: 80,
      oncePerTx: true,
      when: "tx.resource == 'arousal' && tx.delta > 0 && res.climax_count > 0",
      actions: [{ op: 'modify_tx', expr: 'round(tx.delta * (1 + res.climax_count * 0.15))' }],
    },
    {
      id: 'aphrodisiac_arousal_amp_t3',
      trigger: 'onResourceDelta',
      priority: 75,
      oncePerTx: true,
      when: "tx.resource == 'arousal' && tx.delta > 0 && hasCondition('overwhelming_heat_3')",
      actions: [{ op: 'modify_tx', expr: 'round(tx.delta * 1.6)' }],
    },
    {
      id: 'aphrodisiac_arousal_amp_t2',
      trigger: 'onResourceDelta',
      priority: 70,
      oncePerTx: true,
      when: "tx.resource == 'arousal' && tx.delta > 0 && hasCondition('heat_haze_2') && !hasCondition('overwhelming_heat_3')",
      actions: [{ op: 'modify_tx', expr: 'round(tx.delta * 1.35)' }],
    },
    {
      id: 'exposed_vuln_amp',
      trigger: 'onResourceDelta',
      priority: 60,
      oncePerTx: true,
      when: "(tx.resource == 'arousal' || tx.resource == 'trance') && tx.delta > 0 && hasCondition('exposed')",
      actions: [{ op: 'modify_tx', expr: 'round(tx.delta * 1.2)' }],
    },
    {
      id: 'blindfold_touch_amp',
      trigger: 'onResourceDelta',
      priority: 50,
      oncePerTx: true,
      when: "tx.resource == 'arousal' && tx.delta > 0 && !hasCapability('vision')",
      actions: [{ op: 'modify_tx', expr: 'round(tx.delta * 1.15)' }],
    },
    {
      id: 'edging_denial_cap',
      trigger: 'onResourceDelta',
      priority: 10,
      oncePerTx: true,
      when: "tx.resource == 'arousal' && tx.delta > 0 && hasCondition('edging_lock') && (res.arousal + tx.delta) >= 95",
      actions: [
        { op: 'modify_tx', expr: 'max(0, 95 - res.arousal)' },
        { op: 'delta_resource', target: 'self', resource: 'willpower', expr: '-6', sourceTag: 'edging_denial' },
        { op: 'delta_resource', target: 'self', resource: 'trance', expr: '8', sourceTag: 'edging_denial' },
        {
          op: 'prime_cue',
          textExpr: "'EDGING DENIAL: Release is blocked at the brink (95%) — relentless tension drains Willpower and deepens Trance.'",
        },
      ],
    },
    // ---- Per-turn escalation & tier demotion sync ----
    {
      id: 'aphro_turn_t1',
      trigger: 'onTurnStart',
      when: "hasCondition('flushed_1') && !hasCondition('calming_balm')",
      actions: [{ op: 'delta_resource', target: 'self', resource: 'arousal', expr: '3', sourceTag: 'aphro_tick' }],
    },
    {
      id: 'aphro_turn_t2',
      trigger: 'onTurnStart',
      when: "hasCondition('heat_haze_2') && !hasCondition('calming_balm')",
      actions: [
        { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '7', sourceTag: 'aphro_tick' },
        { op: 'delta_resource', target: 'self', resource: 'willpower', expr: '-3', sourceTag: 'aphro_tick' },
      ],
    },
    {
      id: 'aphro_turn_t3',
      trigger: 'onTurnStart',
      when: "hasCondition('overwhelming_heat_3')",
      actions: [
        { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '12', sourceTag: 'aphro_tick' },
        { op: 'delta_resource', target: 'self', resource: 'willpower', expr: '-6', sourceTag: 'aphro_tick' },
        { op: 'tick_track', trackKey: 'corruption', expr: '1' },
        { op: 'set_flag', target: 'self', key: 'corruptionPts', expr: '(actor.flags.corruptionPts || 0) + 2' },
      ],
    },
    {
      id: 'trance_turn_t1',
      trigger: 'onTurnEnd',
      when: "hasCondition('drowsy_1') && !hasCondition('focused')",
      actions: [{ op: 'delta_resource', target: 'self', resource: 'willpower', expr: '-2', sourceTag: 'trance_tick' }],
    },
    {
      id: 'trance_turn_t2',
      trigger: 'onTurnEnd',
      when: "hasCondition('entranced_2') && !hasCondition('focused') && res.arousal >= 50",
      actions: [{ op: 'delta_resource', target: 'self', resource: 'trance', expr: '5', sourceTag: 'trance_tick' }],
    },
    {
      id: 'trance_turn_t3',
      trigger: 'onTurnStart',
      when: "hasCondition('enthralled_3')",
      actions: [
        { op: 'delta_resource', target: 'self', resource: 'willpower', expr: '-10', sourceTag: 'trance_tick' },
        { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '8', sourceTag: 'trance_tick' },
      ],
    },
    {
      id: 'coating_turn_t1',
      trigger: 'onTurnEnd',
      when: "hasCondition('slick_1')",
      actions: [{ op: 'damage_item', target: 'self', slotOrItem: 'bodice', expr: '10', damageType: 'slime' }],
    },
    {
      id: 'coating_turn_t2',
      trigger: 'onTurnEnd',
      when: "hasCondition('bogged_2')",
      actions: [
        { op: 'damage_item', target: 'self', slotOrItem: 'bodice', expr: '20', damageType: 'slime' },
        { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '6', sourceTag: 'coating_tick' },
        { op: 'delta_resource', target: 'self', resource: 'stamina', expr: '-5', sourceTag: 'coating_tick' },
      ],
    },
    {
      id: 'coating_turn_t3',
      trigger: 'onTurnEnd',
      when: "hasCondition('encased_3')",
      actions: [
        { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '10', sourceTag: 'cocoon_tick' },
        { op: 'delta_resource', target: 'self', resource: 'stamina', expr: '-8', sourceTag: 'cocoon_tick' },
      ],
    },
    // ---- Cross-status snowball synergies ----
    {
      id: 'arousal_feeds_trance',
      trigger: 'onTurnEnd',
      when: 'res.arousal >= 65 && res.trance >= 30',
      actions: [{ op: 'delta_resource', target: 'self', resource: 'trance', expr: '6', sourceTag: 'cross_synergy' }],
    },
    {
      id: 'sensory_overload_synergy',
      trigger: 'onTurnEnd',
      when: "(hasCondition('heat_haze_2') || hasCondition('overwhelming_heat_3')) && (hasCondition('entranced_2') || hasCondition('enthralled_3'))",
      actions: [
        { op: 'apply_condition', target: 'self', key: 'sensory_overload', durationExpr: '2', unit: 'turns' },
        { op: 'delta_resource', target: 'self', resource: 'willpower', expr: '-8', sourceTag: 'sensory_overload' },
        { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '10', sourceTag: 'sensory_overload' },
      ],
    },
    {
      id: 'total_sensory_deprivation',
      trigger: 'onTurnEnd',
      when: "!hasCapability('vision') && !hasCapability('speech')",
      actions: [
        { op: 'delta_resource', target: 'self', resource: 'trance', expr: '6', sourceTag: 'sensory_deprivation' },
        { op: 'delta_resource', target: 'self', resource: 'willpower', expr: '-4', sourceTag: 'sensory_deprivation' },
      ],
    },
    {
      id: 'post_climax_jelly_legs',
      trigger: 'onTurnStart',
      when: "hasCondition('refractory_stun') && res.climax_count >= 2 && !hasCondition('weakened_knees')",
      actions: [
        { op: 'apply_condition', target: 'self', key: 'weakened_knees', durationExpr: '5', unit: 'minutes' },
        {
          op: 'add_timed_effect',
          target: 'self',
          id: 'jelly_legs',
          label: 'Jelly-Legs',
          durationMinutes: 5,
          statMods: { STR: -3, DEX: -3 },
        },
      ],
    },
    // ---- Lewd Crest (Inmon) milestone promotion via actor.flags.corruptionPts ----
    {
      id: 'inmon_promote_1',
      trigger: 'onTurnEnd',
      when: '(actor.flags.corruptionPts || 0) >= 10 && (actor.flags.corruptionPts || 0) < 20',
      actions: [{ op: 'grant_item', target: 'self', itemKey: 'inmon_1' }],
    },
    {
      id: 'inmon_promote_2',
      trigger: 'onTurnEnd',
      when: '(actor.flags.corruptionPts || 0) >= 20 && (actor.flags.corruptionPts || 0) < 32',
      actions: [
        { op: 'remove_item', target: 'self', itemKey: 'inmon_1' },
        { op: 'grant_item', target: 'self', itemKey: 'inmon_2' },
      ],
    },
    {
      id: 'inmon_promote_3',
      trigger: 'onTurnEnd',
      when: '(actor.flags.corruptionPts || 0) >= 32',
      actions: [
        { op: 'remove_item', target: 'self', itemKey: 'inmon_2' },
        { op: 'grant_item', target: 'self', itemKey: 'inmon_3' },
      ],
    },
    // ---- Safe demotion sync on minute tick (guards actor presence) ----
    {
      id: 'minute_tick_guard',
      trigger: 'onMinuteTick',
      when: 'actor != null && res.aphrodisiac < 30',
      actions: [
        { op: 'remove_condition', target: 'self', key: 'flushed_1' },
        { op: 'remove_condition', target: 'self', key: 'heat_haze_2' },
        { op: 'remove_condition', target: 'self', key: 'overwhelming_heat_3' },
      ],
    },
  ],
  companionSync: {
    castDefaultRole: 'delver',
    timeTickOnWthMinutes: true,
    exposeWthWeatherAndDate: true,
  },
  ui: {
    panelTitle: 'Velvet Labyrinth',
    actorSwitcher: true,
    actorCreateRoles: ['delver', 'warden', 'captive'],
    barColors: {
      stamina: '#4caf50',
      willpower: '#42a5f5',
      arousal: '#ec407a',
      aphrodisiac: '#ab47bc',
      trance: '#7e57c2',
      coating: '#26a69a',
    },
    statusBadges: [
      { id: 'overload', labelExpr: "'SENSORY OVERLOAD'", when: "hasCondition('sensory_overload')", tone: 'danger' },
      { id: 'edging', labelExpr: "'EDGING LOCK (95% CAP)'", when: "hasCondition('edging_lock')", tone: 'danger' },
      { id: 'sens_dep', labelExpr: "'SENSORY DEPRIVED'", when: "!hasCapability('vision') && !hasCapability('speech')", tone: 'danger' },
      { id: 'paralyzed', labelExpr: "'PARALYZED'", when: "hasCondition('paralyzed')", tone: 'danger' },
      { id: 'bound', labelExpr: "'HANDS BOUND'", when: "!hasCapability('hands')", tone: 'warn' },
      { id: 'exposed', labelExpr: "'EXPOSED / SHAME'", when: "hasCondition('exposed')", tone: 'warn' },
    ],
    actionGroups: [
      {
        id: 'overcome_purge',
        label: 'Overcome / Purge',
        buttons: [
          { label: 'Sweat Out', command: '/roll purge_aphrodisiac CON 13', style: 'accent' },
          { label: 'Snap Out', command: '/roll purge_trance WIL 13', style: 'accent' },
          { label: 'Scrape Free', command: '/roll purge_coating STR 13', style: 'accent' },
          { label: 'Burn Resolve', command: '/spend burn_resolve', style: 'primary' },
          { label: 'Adrenaline', command: '/spend adrenaline_surge', style: 'secondary' },
          { label: 'Struggle', command: '/struggle', style: 'danger', when: "!hasCapability('hands')" },
        ],
      },
      {
        id: 'explore_traps',
        label: 'Explore & Traps',
        collapsed: true,
        buttons: [
          { label: 'Evade Trap', command: '/roll trap_evade DEX 13', style: 'primary' },
          { label: 'Disarm', command: '/roll trap_disarm INT 14', style: 'secondary' },
          { label: 'Composure', command: '/roll composure_save WIL 13', style: 'secondary' },
          { label: 'Roll Trap', command: '/table traps_d6', style: 'accent' },
          { label: 'Roll Stage', command: '/stage roll', style: 'secondary' },
          { label: 'Steady Breath', command: '/spend steady_breath', style: 'secondary' },
        ],
      },
    ],
    bottomBar: {
      enabled: true,
      summaryExprs: [
        "'STA ' + res.stamina",
        "'WIL ' + res.willpower",
        "'ARO ' + res.arousal + '%'",
        "'APH ' + res.aphrodisiac + ' TRN ' + res.trance + ' COT ' + res.coating",
      ],
      maxQuickActions: 5,
    },
    quickActions: [
      { id: 'qa_struggle', label: 'Struggle', command: '/struggle', targetKind: 'check', targetId: 'opposed_grapple', when: "!hasCapability('hands')" },
      { id: 'qa_breath', label: 'Breath', command: '/spend steady_breath', targetKind: 'spend', targetId: 'steady_breath' },
      { id: 'qa_evade', label: 'Evade', command: '/roll trap_evade', targetKind: 'check', targetId: 'trap_evade' },
      { id: 'qa_trap', label: 'Trap', command: '/table traps_d6', targetKind: 'table', targetId: 'traps_d6' },
      { id: 'qa_safe', label: 'Safe', command: '/safeword', targetKind: 'safety', targetId: 'safetyOverride' },
    ],
    nodeBudget: { maxVisibleListRows: 12, maxLogEntries: 3 },
  },
  context: {
    boxPrefix: '[System:',
    genreCue:
      'Non-lethal adult fantasy ero-trap dungeon crawl centered on escalating status ladders, composure erosion, clever escapes, and sensory tension.',
    maxAnChars: 1200,
    maxMemoryChars: 1800,
    compactBodyAndRestraints: true,
    includeAppearanceInMemory: true,
    includeImageTagsInMemory: true,
    anLines: [
      { label: 'Vitals', expr: "'STA ' + res.stamina + '/' + res.stamina.max + ' · WIL ' + res.willpower + '/' + res.willpower.max", priority: 100 },
      { label: 'Afflictions', expr: "'ARO ' + res.arousal + '% · APH ' + res.aphrodisiac + ' · TRN ' + res.trance + ' · COT ' + res.coating", priority: 95 },
    ],
    memoryLines: [
      { label: 'Climaxes', expr: 'res.climax_count', when: 'res.climax_count > 0', priority: 75 },
    ],
  },
  aiPrompts: {
    storyteller: {
      systemPrompt:
        'Narrate sensual-perilous dark-fantasy dungeon exploration. Reflect active restraints, torn clothing, glowing crests, and escalating status tiers strictly in prose. Never output [System: boxes or game mechanics.',
      priority: 920,
    },
    author_note: [
      {
        when: "hasCondition('captive')",
        systemPrompt: 'Focus on captive tension, watchful wardens, and subtle escape openings.',
        priority: 880,
      },
      {
        when: "hasCondition('enthralled_3')",
        systemPrompt: 'Portray hazy docile compliance while leaving inner flickers of resistance for rescue or snap-back.',
        priority: 875,
      },
      {
        when: "hasCondition('sensory_overload')",
        systemPrompt: 'Emphasize overlapping fever, hypnotic haze, and racing pulse straining every thought.',
        priority: 870,
      },
    ],
  },
  aiTurnPlanner: {
    enabledByDefault: true,
    actionLocks: [
      {
        id: 'lock_stun',
        when: "hasCondition('refractory_stun')",
        cueTemplate: '{{actor.name}} shudders breathlessly, briefly stunned and unable to act.',
      },
      {
        id: 'lock_enthralled',
        when: "hasCondition('enthralled_3')",
        cueTemplate: '{{actor.name}} hesitates in docile hypnotic stillness.',
      },
    ],
    promptRules: ['Layer status pressure: soften defenses, escalate aphrodisiac/trance/coating, then bind or exploit openings.'],
  },
  aiTurnActions: [
    {
      id: 'warden_mist_spray',
      label: 'Aphrodisiac Mist Spray',
      description: 'Infuses the air with sweet warming mist (+22 aphrodisiac).',
      kind: 'check',
      roles: ['warden'],
      checkId: 'composure_save',
      preferOppositeControl: true,
      onOutcomeActions: {
        fail: [
          { op: 'delta_resource', target: 'target', resource: 'aphrodisiac', expr: '22', sourceTag: 'warden_mist' },
          { op: 'delta_resource', target: 'target', resource: 'arousal', expr: '10', sourceTag: 'warden_mist' },
        ],
      },
    },
    {
      id: 'warden_hypno_whisper',
      label: 'Hypnotic Whisper',
      description: 'Murmurs rhythmic suggestions (+22 trance); stronger against flushed targets.',
      kind: 'check',
      roles: ['warden'],
      checkId: 'composure_save',
      preferOppositeControl: true,
      targetWhen: "res.arousal >= 50 || hasCondition('flushed_1')",
      weightExpr: '3',
      onOutcomeActions: {
        fail: [{ op: 'delta_resource', target: 'target', resource: 'trance', expr: '22', sourceTag: 'warden_whisper' }],
      },
    },
    {
      id: 'warden_slime_splash',
      label: 'Clinging Slime Splash',
      description: 'Hurls viscous translucent slime (+25 coating, damages bodice).',
      kind: 'check',
      roles: ['warden'],
      checkId: 'warden_attack',
      preferOppositeControl: true,
      onOutcomeActions: {
        hit: [
          { op: 'delta_resource', target: 'target', resource: 'coating', expr: '25', sourceTag: 'warden_slime' },
          { op: 'damage_item', target: 'target', slotOrItem: 'bodice', expr: '30', damageType: 'slime' },
        ],
      },
    },
    {
      id: 'warden_bind_exploit',
      label: 'Bind & Exploit',
      description: 'Locks restraints onto weakened, entranced, or stunned delvers.',
      kind: 'check',
      roles: ['warden'],
      checkId: 'opposed_grapple',
      preferOppositeControl: true,
      targetWhen: "hasCondition('entranced_2') || hasCondition('bogged_2') || hasCondition('refractory_stun')",
      weightExpr: '4',
      onOutcomeActions: {
        win: [{ op: 'apply_restraint', target: 'target', restraintKey: 'crystal_armbinder' }],
      },
    },
  ],
  observer: {
    trackedResources: ['stamina', 'willpower', 'arousal', 'aphrodisiac', 'trance', 'coating'],
    maxDeltaPerTurn: 25,
    trackSlotDamage: true,
    trackConditions: [
      'flushed_1',
      'heat_haze_2',
      'overwhelming_heat_3',
      'drowsy_1',
      'entranced_2',
      'enthralled_3',
      'slick_1',
      'bogged_2',
      'encased_3',
      'paralyzed',
      'weakened_knees',
      'edging_lock',
      'refractory_stun',
      'exposed',
      'humiliating_attire',
      'sensory_overload',
      'captive',
    ],
    extraJsonFields: {},
    promptRules: [
      'Only report numeric deltas and observed condition/garment changes; never narrate system boxes.',
      'Clamp single-turn resource changes realistically.',
    ],
    doIntentCategories: [
      { key: 'evade_trap', description: 'Dodging or leaping away from a dungeon trap', routeToCheckId: 'trap_evade' },
      { key: 'disarm_trap', description: 'Picking or disarming a mechanism', routeToCheckId: 'trap_disarm' },
      { key: 'composure_save', description: 'Resisting hypnosis, mist, or teasing', routeToCheckId: 'composure_save' },
      { key: 'purge_aphrodisiac', description: 'Shaking off aphrodisiac fever', routeToCheckId: 'purge_aphrodisiac' },
      { key: 'purge_trance', description: 'Snapping out of hypnotic fog', routeToCheckId: 'purge_trance' },
      { key: 'purge_coating', description: 'Scraping off slime or resin', routeToCheckId: 'purge_coating' },
      { key: 'force_door', description: 'Forcing open a barred or locked door', routeToCheckId: 'force_door_sim' },
    ],
  },
};

const RULES_OVERVIEW_MD = `# The Velvet Labyrinth — Rules Overview

## Core Status Loop ("Overcome or Succumb")
- **Resistance Pools:** \`stamina\` and \`willpower\` fuel struggles, emergency spends, and composure.
- **4 Escalating Affliction Gauges (0–100):**
  - **Arousal:** Cyclic meter; reaching 100 triggers climax aftermath, drains Stamina/Willpower, spikes Trance, increments \`climax_count\`, and scales sensitivity up (+15% per cycle).
  - **Aphrodisiac:** T1 Rosy Flush (30+) → T2 Feverish Heat (60+, +35% arousal gain) → T3 Delirious Fever (90+, +60% arousal gain, blocks rest).
  - **Trance:** T1 Drifting Gaze (30+) → T2 Suggestible Haze (60+) → T3 Pliant Thrall (90+, blocks self-escape).
  - **Coating:** T1 Slick Residue (30+) → T2 Heavy Coating (60+, dissolves garments) → T3 Living Cocoon (90+, auto-applies \`slime_cocoon\`).

## Special Modules
- **Edging / Denial Lock:** Pins \`arousal\` strictly at 95%, blocking climax relief while draining Willpower and raising Trance.
- **Forced Cursed Costumes:** Overwrites outfit prose & NAI V5 image tags via \`slot: 'full_outfit'\` until cleansed.
- **Paralysis & Jelly-Legs:** \`paralyzed\` auto-fails evasion; post-climax \`jelly_legs\` lowers STR/DEX by 3 for 5 minutes.
- **Lewd Crest (Inmon):** Escalates through I → II → III as \`corruptionPts\` climbs (10 / 20 / 32), with arousal-reactive appearance cues.
- **Gag & Blindfold:** Blocks \`speech\`/\`verbal\` and \`vision\`; blindfolds add +15% arousal sensitivity; combining both triggers Sensory Deprivation ticks.

## Safety Override
- Invoke \`/safeword\` anytime to clear restraints, locks, acute gauges, and fade to a safe recovery scene.
`;

const TRAP_MISHAPS_TSV = [
  '11\tLoose tile sprays a faint puff of rosy mist\taphrodisiac+12',
  '12\tWarm steam vent dampens cloak hems\tarousal+10',
  '13\tSilk ribbon brushes across the ankle\tarousal+8',
  '14\tSoft chime echoes hypnotically off stone walls\ttrance+12',
  '15\tCool slime droplet lands on the shoulder\tcoating+12',
  '16\tFaint lavender haze lingers at waist height\taphrodisiac+15',
  '21\tFlickering mirror catches a passing glance\ttrance+15',
  '22\tAnimated tassel wraps loosely around one wrist\trestraint:silk_ribbons',
  '23\tSticky resin thread snags the bodice lace\tdamage_item:bodice:15',
  '24\tShock rune sparks sharply beneath a boot heel\tparalyzed:1t',
  '25\tPressurized censer releases warm pink vapor\taphrodisiac+20',
  '26\tOverhead pendulum hums in a dizzying arc\ttrance+18',
  '31\tShallow slime puddle splashes boots and stockings\tcoating+18',
  '32\tSnagging bramble tears a strip of skirt fabric\tdamage_item:skirt_breeches:20',
  '33\tHidden speaker whispers soft rhythmic cues\ttrance+20',
  '34\tWarm oil mist settles across exposed skin\tarousal+18',
  '35\tSilk blindfold drops from an overhead latch\trestraint:silk_blindfold',
  '36\tVelvet gag snaps smoothly across the jaw\trestraint:velvet_gag',
  '41\tGilded ankle cuffs click shut around flagstones\trestraint:ankle_shackles',
  '42\tSpore pod bursts in a shimmering cloud\taphrodisiac+22',
  '43\tViscous ceiling drop coats the shoulders\tcoating+25',
  '44\tCrackling ward rune stiffens both knees\tparalyzed:2t',
  '45\tCrystal clasp snaps onto the delver wrists\trestraint:crystal_armbinder',
  '46\tMimic wardrobe drapes sheer enchanted silks\tcurse:cursed_dancer_silks',
  '51\tMaid-crest pedestal swaps attire in a flash\tcurse:cursed_maid_livery',
  '52\tVelvet trap-box latches a bunny corset on\tcurse:cursed_bunny_corset',
  '53\tResin fountain clings like a glossy second skin\tcurse:cursed_symbiote_sheath',
  '54\tCrystal seal hums into place around the waist\trestraint:chastity_harness',
  '55\tWhispering choker snaps softly around the throat\tcurse:whispering_collar',
  '56\tRune plate etches a glowing sigil on the belly\tcurse:inmon_1',
  '61\tDouble mist vents cross-coat the whole room\taphrodisiac+25;arousal+15',
  '62\tEchoing mirror hall loops a hypnotic phrase\ttrance+25;willpower-10',
  '63\tBursting slime vat drenches the entire corridor\tcoating+30',
  '64\tAlarm bell chimes softly as ribbons drop\talert+1;restraint:silk_ribbons',
  '65\tEdging rune flares, blocking climax release\tcurse:edging_seal',
  '66\tQuiet sanctuary breeze cools flushed skin\taphrodisiac-20;arousal-20',
].join('\n');

const ref = JSON.parse(fs.readFileSync(REF_LOREBOOK, 'utf8'));
const baseContextConfig = ref.entries?.[0]?.contextConfig || {
  prefix: '',
  suffix: '\n',
  tokenBudget: 2048,
  reservedTokens: 0,
  budgetPriority: 400,
  trimDirection: 'trimBottom',
  insertionType: 'newline',
  maximumTrimType: 'sentence',
  insertionPosition: -1,
};

function makeEntry(id, displayName, text, comment = '') {
  return {
    id,
    displayName,
    keys: [],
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

const manifestEntry = makeEntry(
  'entry-velvet-labyrinth-manifest',
  'LitRPG: Ruleset Manifest (Velvet Labyrinth)',
  [
    MANIFEST_MARKER,
    '# The Velvet Labyrinth Ruleset Manifest',
    DATA_START,
    JSON.stringify(VELVET_LABYRINTH_MANIFEST, null, 2),
    DATA_END,
  ].join('\n'),
  'The Velvet Labyrinth RulesetManifest v1.5. Loaded by LitRPG-Naiscript; disabled so JSON never enters story context.'
);

const entries = [
  manifestEntry,
  makeEntry(
    'entry-velvet-rules-overview',
    'Velvet Labyrinth: Rules Overview',
    RULES_OVERVIEW_MD,
    'Summary of status ladders, edging/denial, cursed costumes, paralysis, Lewd Crest, and sensory deprivation.'
  ),
  makeEntry(
    'entry-velvet-traps-shard',
    'Velvet Labyrinth: Trap Mishaps [1-36]',
    TRAP_MISHAPS_TSV,
    'Compact TSV shard for trap_mishaps_d66 (36 entries).'
  ),
];

const singleCategory = {
  ...(ref.categories?.[0] || {}),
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
  pkgVersion: VELVET_LABYRINTH_MANIFEST.version,
  prevVersion: prevVer,
  prevHash,
  nextHash,
  explicitBump,
  noBump,
});

if (verResult.version !== VELVET_LABYRINTH_MANIFEST.version) {
  VELVET_LABYRINTH_MANIFEST.version = verResult.version;
  manifestEntry.text = [
    MANIFEST_MARKER,
    '# The Velvet Labyrinth Ruleset Manifest',
    DATA_START,
    JSON.stringify(VELVET_LABYRINTH_MANIFEST, null, 2),
    DATA_END,
  ].join('\n');
  syncSourceVersionFile(
    THIS_FILE,
    /(id:\s*'velvet_labyrinth',[\s\S]*?version:\s*)'[^']+'/,
    `$1'${verResult.version}'`
  );
}

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT_FILE, JSON.stringify(outLorebook, null, 2), 'utf8');
console.log(
  `[build_velvet_labyrinth_lorebook] Wrote ${path.relative(ROOT, OUT_FILE)} (v${VELVET_LABYRINTH_MANIFEST.version}, ${entries.length} entries)`
);
