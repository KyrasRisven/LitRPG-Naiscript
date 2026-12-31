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
import { renderManifestDataMarkdown } from './lib/render_manifest_data_md.mjs';

const THIS_FILE = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(THIS_FILE), '..');
const { explicitBump, noBump } = parseVersionCliFlags();
const REF_LOREBOOK = path.join(ROOT, 'lorebooks', 'dnd55_srd.lorebook');
const OUT_DIR = path.join(ROOT, 'lorebooks');
const OUT_FILE = path.join(OUT_DIR, 'tri_state_fantasy.lorebook');
const DATA_MD_FILE = path.join(ROOT, 'docs', 'tri_state_fantasy_data.md');
const TABLES_JSON_FILE = path.join(ROOT, 'data', 'tri_state_fantasy_tables.json');
const FANTASY_TABLES = JSON.parse(fs.readFileSync(TABLES_JSON_FILE, 'utf8'));

const CATEGORY_ID = 'cat-tri-state-fantasy-database';
const CATEGORY_NAME = 'Tri-State Fantasy Database';

const MANIFEST_MARKER = '##<!-- LITRPG_LB_RULESET_MANIFEST -->';
const DATA_START = '<!-- LITRPG_DATA_START -->';
const DATA_END = '<!-- LITRPG_DATA_END -->';

const TRI_STATE_FANTASY_MANIFEST = {
  schemaVersion: 18,
  id: 'tri_state_fantasy',
  name: 'Tri-State LitRPG: Fantasy',
  version: '1.0.6',
  extends: 'tri_state_core',
  description:
    'High-fantasy setting expansion extending tri_state_core with 8 playable lineages, 4 fantasy classes, 22 tiered weapons/attire/relics/intimate items, 6 fantasy restraints, 5 fantasy conditions, 8 powers, 2 traits, 6 achievements, realm regions, 10 GDD starter enemies, and encounter/loot/weather tables.',
  lorebookModeDefault: 'merge',
  conditions: {
    aphrodisiac_mist: {
      key: 'aphrodisiac_mist',
      label: 'Aphrodisiac Mist',
      stacking: 'refresh',
      tickIntervalExpr: '1',
      onTick: [{ op: 'delta_resource', target: 'self', resource: 'arousal', expr: '1', sourceTag: 'aphrodisiac_mist' }],
      narrative: { exposeTo: 'an', proseCue: 'Sweet, lingering floral mist warms the skin and quickens every breath.', priority: 78 },
      appearance: { prose: 'flushed from lingering floral mist', imageTags: 'blush, mist, warm glow', slot: 'expression', priority: 71 },
    },
    glamour_charmed: {
      key: 'glamour_charmed',
      label: 'Glamour-Charmed',
      stacking: 'non_stacking',
      statMods: { poise: -2 },
      narrative: { exposeTo: 'an', proseCue: 'Enchanted glamour fogs judgment, softening resistance to velvet words and gazes.', priority: 82 },
    },
    webbed: {
      key: 'webbed',
      label: 'Webbed',
      stacking: 'refresh',
      statMods: { evasion: -2, tempo: -3 },
      blocksCapabilities: ['sprint', 'flee'],
      narrative: { exposeTo: 'an', proseCue: 'Tangled in glossy silk webbing that drags heavily at footing and balance.', priority: 84 },
      appearance: { prose: 'caught in shimmering silk strands', imageTags: 'spider web, tangled, silk strands', slot: 'surface', priority: 76 },
    },
    slime_coated: {
      key: 'slime_coated',
      label: 'Slime-Coated',
      stacking: 'refresh',
      statMods: { evasion: -1 },
      narrative: { exposeTo: 'an', proseCue: 'Slick translucent gel clings to boots and fabric, making movement slippery.', priority: 76 },
      appearance: { prose: 'slicked with translucent glistening gel', imageTags: 'wet clothes, slime residue, glistening skin', slot: 'surface', priority: 72 },
    },
    arcane_warded: {
      key: 'arcane_warded',
      label: 'Arcane-Warded',
      stacking: 'refresh',
      statMods: { evasion: 1, poise: 1 },
      narrative: { exposeTo: 'an', proseCue: 'A faint shimmer of protective ward runes steadies stance and focus.', priority: 66 },
      appearance: { prose: 'ringed by a faint protective rune shimmer', imageTags: 'glowing runes, magic ward, soft aura', slot: 'aura', priority: 68 },
    },
  },
  restraints: {
    enforceOuterLayerOcclusion: true,
    defaultStruggleCheckId: 'escape_restraint',
    defaultPickCheckId: 'skill_check',
    defaultEscapeDc: 12,
    tightnessPenaltyPerStep: 2,
    restraints: {
      hemp_rope_binds: {
        zones: ['wrists'],
        layerId: 'gear_and_bonds',
        tightness: 1,
        maxTightness: 3,
        wear: 30,
        blocksCapabilities: ['two_handed', 'fine_manipulation'],
        escapeMethods: [
          { method: 'struggle', checkId: 'escape_restraint', dcExpr: '10', costResource: 'stamina', costExpr: '2' },
          { method: 'slip', checkId: 'escape_restraint', dcExpr: '10', costResource: 'stamina', costExpr: '2' },
          { method: 'cut', checkId: 'skill_check', dcExpr: '10', requiresCapabilities: ['fine_manipulation'] },
          { method: 'ally_rescue' },
        ],
        appearance: { prose: 'wrists lashed with rough hemp rope', imageTags: 'rope bondage, bound wrists', slot: 'restraints_arms', priority: 84 },
        narrative: { exposeTo: 'an', proseCue: 'Wrists lashed tightly with rough hemp rope; fine finger work and two-handed grips are blocked.', priority: 82 },
      },
      iron_watch_cuffs: {
        zones: ['wrists'],
        layerId: 'gear_and_bonds',
        tightness: 2,
        maxTightness: 3,
        wear: 50,
        cutResistant: true,
        blocksCapabilities: ['weapon_use', 'two_handed', 'fine_manipulation'],
        lock: { lockType: 'simple', pickable: true, pickDcExpr: '12', requiresCapabilities: ['fine_manipulation'] },
        escapeMethods: [
          { method: 'struggle', checkId: 'escape_restraint', dcExpr: '13', costResource: 'stamina', costExpr: '2' },
          { method: 'slip', checkId: 'escape_restraint', dcExpr: '12', costResource: 'stamina', costExpr: '2' },
          { method: 'pick', checkId: 'skill_check', dcExpr: '12', requiresCapabilities: ['fine_manipulation'] },
          { method: 'unlock' },
          { method: 'ally_rescue' },
        ],
        appearance: { prose: 'wrists clamped in stamped iron watchman cuffs', imageTags: 'iron handcuffs, chained wrists', slot: 'restraints_arms', priority: 86 },
        narrative: { exposeTo: 'an', proseCue: 'Wrists locked inside stamped iron watchman cuffs, preventing weapons and delicate tasks.', priority: 85 },
      },
      snaring_vines: {
        zones: ['wrists', 'ankles'],
        layerId: 'gear_and_bonds',
        tightness: 1,
        maxTightness: 3,
        wear: 40,
        blocksCapabilities: ['sprint', 'flee', 'two_handed'],
        escapeMethods: [
          { method: 'struggle', checkId: 'escape_restraint', dcExpr: '12', costResource: 'stamina', costExpr: '2' },
          { method: 'slip', checkId: 'escape_restraint', dcExpr: '12', costResource: 'stamina', costExpr: '2' },
          { method: 'cut', checkId: 'skill_check', dcExpr: '11', requiresCapabilities: ['fine_manipulation'] },
          { method: 'ally_rescue' },
        ],
        appearance: { prose: 'wrapped in blooming briar vines', imageTags: 'vine bondage, flowers, bound', slot: 'restraints_arms', priority: 85 },
        narrative: { exposeTo: 'an', proseCue: 'Supple briar vines coil around wrists and ankles, anchoring footing and preventing flight.', priority: 84 },
      },
      runic_manacles: {
        zones: ['wrists'],
        layerId: 'gear_and_bonds',
        tightness: 2,
        maxTightness: 3,
        wear: 80,
        cutResistant: true,
        blocksCapabilities: ['weapon_use', 'two_handed', 'fine_manipulation', 'somatic_focus'],
        lock: { lockType: 'arcane', pickable: true, pickDcExpr: '16', unlockAtMinutes: 360, requiresCapabilities: ['fine_manipulation'] },
        escapeMethods: [
          { method: 'struggle', checkId: 'escape_restraint', dcExpr: '16', costResource: 'stamina', costExpr: '3' },
          { method: 'pick', checkId: 'skill_check', dcExpr: '16', requiresCapabilities: ['fine_manipulation'] },
          { method: 'unlock' },
          { method: 'ally_rescue' },
        ],
        appearance: { prose: 'wrists sealed inside heavy rune-etched manacles', imageTags: 'shackles, glowing runes, heavy cuffs', slot: 'restraints_arms', priority: 89 },
        narrative: { exposeTo: 'an', proseCue: 'Heavy rune-etched manacles seal both wrists together, silencing spell gestures and locking hands completely out of play.', priority: 89 },
      },
      arachne_cocoon: {
        zones: ['wrists', 'legs', 'ankles'],
        layerId: 'gear_and_bonds',
        tightness: 3,
        maxTightness: 3,
        wear: 70,
        blocksCapabilities: ['walk', 'sprint', 'flee', 'weapon_use', 'two_handed', 'fine_manipulation', 'somatic_focus'],
        escapeMethods: [
          { method: 'struggle', checkId: 'escape_restraint', dcExpr: '16', costResource: 'stamina', costExpr: '3' },
          { method: 'cut', checkId: 'skill_check', dcExpr: '15', requiresCapabilities: ['fine_manipulation'] },
          { method: 'ally_rescue' },
        ],
        appearance: { prose: 'swathed from shoulder to ankle in pearlescent spider silk', imageTags: 'cocoon, spider web, mummy, restrained', slot: 'full_enclosure', priority: 93, showBeneath: true },
        narrative: { exposeTo: 'an', proseCue: 'Wrapped tight from shoulders to ankles inside pearlescent spider silk, completely immobilized.', priority: 92 },
      },
      crystal_keepsake_bind: {
        zones: ['wrists', 'neck'],
        layerId: 'gear_and_bonds',
        tightness: 3,
        maxTightness: 3,
        wear: 100,
        cutResistant: true,
        blocksCapabilities: ['weapon_use', 'two_handed', 'fine_manipulation', 'somatic_focus', 'flee'],
        lock: { lockType: 'crystal', pickable: true, pickDcExpr: '19', requiresCapabilities: ['fine_manipulation'] },
        escapeMethods: [
          { method: 'struggle', checkId: 'escape_restraint', dcExpr: '19', costResource: 'stamina', costExpr: '3' },
          { method: 'unlock' },
          { method: 'ally_rescue' },
        ],
        appearance: { prose: 'clasped in translucent prismatic crystal cuffs', imageTags: 'crystal shackles, glowing crystal, collared', slot: 'restraints_arms', priority: 94 },
        narrative: { exposeTo: 'an', proseCue: 'Gleaming prismatic crystal cuffs bind wrists and collar with sovereign authority, denying weapons and escape.', priority: 93 },
      },
    },
  },
  items: {
    // ---- Fantasy Weapons (T0–T4) ----
    iron_dagger: {
      key: 'iron_dagger', name: 'Iron Dagger', kind: 'equipment', slot: 'held_main', layerId: 'gear_and_bonds',
      summary: 'T0 light finesse blade (1d6 + mod.grace).',
      modes: [
        { id: 'sheathed', label: 'Sheathed' },
        { id: 'drawn', label: 'Drawn', appearance: { slot: 'held_main', prose: 'gripping a notched iron dagger', imageTags: 'holding dagger' } },
      ],
    },
    watch_baton: {
      key: 'watch_baton', name: 'Watchman Baton', kind: 'equipment', slot: 'held_main', layerId: 'gear_and_bonds',
      summary: 'T1 subdual club (+1 hit, favored by city watch).',
      resultMod: 1,
      modes: [
        { id: 'stowed', label: 'Stowed' },
        { id: 'drawn', label: 'Drawn', appearance: { slot: 'held_main', prose: 'tapping an iron-shod watch baton', imageTags: 'holding baton' } },
      ],
    },
    oathblade: {
      key: 'oathblade', name: 'Oathblade', kind: 'equipment', slot: 'held_main', layerId: 'gear_and_bonds',
      summary: 'T1 knightly longsword (+1 hit, versatile 1d8+1 + derived.force).',
      resultMod: 1,
      modes: [
        { id: 'sheathed', label: 'Sheathed' },
        { id: 'drawn', label: 'Drawn', appearance: { slot: 'held_main', prose: 'bearing an etched steel oathblade', imageTags: 'holding sword, longsword' } },
      ],
    },
    thorn_bow: {
      key: 'thorn_bow', name: 'Thornwood Bow', kind: 'equipment', slot: 'held_main', layerId: 'gear_and_bonds',
      summary: 'T1 woodland recurve bow (+1 hit, light finesse ranged).',
      resultMod: 1,
      modes: [
        { id: 'slung', label: 'Slung' },
        { id: 'drawn', label: 'Drawn', appearance: { slot: 'held_main', prose: 'drawing a carved thornwood bow', imageTags: 'holding bow, wooden bow' } },
      ],
    },
    duelist_rapier: {
      key: 'duelist_rapier', name: 'Velvet Duelist Rapier', kind: 'equipment', slot: 'held_main', layerId: 'gear_and_bonds',
      summary: 'T2 enchanted rapier (+2 hit, 1d8+2 + mod.grace).',
      resultMod: 2,
      modes: [
        { id: 'sheathed', label: 'Sheathed' },
        { id: 'drawn', label: 'Drawn', appearance: { slot: 'held_main', prose: 'poised with a gilded velvet-hilted rapier', imageTags: 'holding rapier, ornate sword' } },
      ],
    },
    runic_staff: {
      key: 'runic_staff', name: 'Runic Arcanist Staff', kind: 'equipment', slot: 'held_main', layerId: 'gear_and_bonds',
      summary: 'T2 arcane focus (+2 hit, tactical/spell strikes).',
      resultMod: 2,
      modes: [
        { id: 'stowed', label: 'Stowed' },
        { id: 'channeled', label: 'Channeled', appearance: { slot: 'held_main', prose: 'channeling pale light through a runic staff', imageTags: 'magic staff, glowing staff' } },
      ],
    },
    runic_halberd: {
      key: 'runic_halberd', name: 'Inquisitor Runic Halberd', kind: 'equipment', slot: 'held_main', layerId: 'gear_and_bonds',
      summary: 'T3 heavy polearm (+3 hit, 2d10+3 + derived.force, heavy garment wear).',
      resultMod: 3,
      modes: [
        { id: 'stowed', label: 'Slung' },
        { id: 'drawn', label: 'Drawn', appearance: { slot: 'held_main', prose: 'wielding a tall rune-carved halberd', imageTags: 'holding halberd, polearm' } },
      ],
    },
    sovereign_scepter: {
      key: 'sovereign_scepter', name: 'Velvet Sovereign Scepter', kind: 'equipment', slot: 'held_main', layerId: 'gear_and_bonds',
      summary: 'T4 courtly relic focus (+4 hit, exerts glamour pressure).',
      resultMod: 4,
      statMods: { poise: 1 },
      appearance: { slot: 'held_main', prose: 'holding a gem-crowned velvet scepter', imageTags: 'scepter, ornate staff, jewel' },
      activeActions: [
        {
          id: 'glamour_pulse',
          label: 'Glamour Pulse',
          charges: 2,
          chargeReset: 'rest',
          actions: [
            { op: 'apply_condition', target: 'self', key: 'arcane_warded', durationExpr: '10', unit: 'minutes' },
            { op: 'prime_cue', textExpr: "'A soft prism of courtly glamour ripples outward from the sovereign scepter.'" },
          ],
        },
      ],
    },
    // ---- Fantasy Armor & Attire ----
    brigandine_coat: {
      key: 'brigandine_coat', name: 'Brigandine Coat', kind: 'equipment', slot: 'torso_armor', layerId: 'armor',
      summary: 'T1 studded watch/knight coat (+2 evasion).',
      statMods: { evasion: 2 },
      appearance: { slot: 'torso_armor', prose: 'wearing a buckled leather brigandine coat', imageTags: 'brigandine, leather armor' },
      damagedAppearance: { slot: 'torso_armor', prose: 'wearing a slashed, loose brigandine coat', imageTags: 'damaged armor, torn leather', showBeneath: true },
    },
    silk_mail_doublet: {
      key: 'silk_mail_doublet', name: 'Silk-Mail Doublet', kind: 'equipment', slot: 'torso_armor', layerId: 'armor',
      summary: 'T2 supple duelist armor (+2 evasion, +1 poise).',
      statMods: { evasion: 2, poise: 1 },
      appearance: { slot: 'torso_armor', prose: 'dressed in an embroidered silk-mail doublet', imageTags: 'doublet, ornate armor, noble clothes' },
      shiftedAppearance: { slot: 'torso_armor', prose: 'wearing a half-unlaced silk-mail doublet revealing skin beneath', imageTags: 'unlaced clothes, exposed skin', showBeneath: true },
    },
    scholar_robe: {
      key: 'scholar_robe', name: 'Arcanist Scholar Robe', kind: 'costume', slot: 'full_outfit', layerId: 'clothing',
      summary: 'T1 rune-trimmed robe (+1 poise).',
      statMods: { poise: 1 },
      appearance: { slot: 'full_outfit', prose: 'wearing layered rune-trimmed scholar robes', imageTags: 'mage robe, fantasy clothes' },
      disheveledAppearance: { slot: 'full_outfit', prose: 'wearing rumpled, askew scholar robes', imageTags: 'disheveled robe, messy clothes' },
      shiftedAppearance: { slot: 'full_outfit', prose: 'wearing parted scholar robes exposing underlayers', imageTags: 'open robe, exposed', showBeneath: true },
    },
    ranger_cloak: {
      key: 'ranger_cloak', name: 'Sylvan Ranger Cloak', kind: 'equipment', slot: 'outerwear', layerId: 'clothing',
      summary: 'T1 woodland mantle (+1 evasion).',
      statMods: { evasion: 1 },
      appearance: { slot: 'outerwear', prose: 'draped in a leaf-clasped ranger cloak', imageTags: 'green cloak, hooded cloak', showBeneath: true },
    },
    silk_cape: {
      key: 'silk_cape', name: 'Velvet Duelist Cape', kind: 'equipment', slot: 'outerwear', layerId: 'clothing',
      summary: 'T2 dramatic shoulder cape (+1 magnetism).',
      statMods: { magnetism: 1 },
      appearance: { slot: 'outerwear', prose: 'sweeping a crimson velvet shoulder cape', imageTags: 'red cape, noble cape', showBeneath: true },
    },
    gossamer_bodysuit: {
      key: 'gossamer_bodysuit', name: 'Gossamer Silk Bodysuit', kind: 'equipment', slot: 'underwear_bottom', layerId: 'underlayer',
      summary: 'T3 sheer spider-silk weave (+2 evasion, +1 poise, translucent).',
      statMods: { evasion: 2, poise: 1 },
      appearance: { slot: 'underwear_bottom', prose: 'wearing a shimmering sheer gossamer weave', imageTags: 'sheer bodysuit, spider silk, translucent', showBeneath: true },
    },
    sovereign_mantle: {
      key: 'sovereign_mantle', name: 'Mantle of the Velvet Court', kind: 'equipment', slot: 'outerwear', layerId: 'armor',
      summary: 'T4 arcane noble mantle (+3 evasion, +2 poise).',
      statMods: { evasion: 3, poise: 2 },
      appearance: { slot: 'outerwear', prose: 'draped in a gold-embroidered arcane mantle', imageTags: 'ornate mantle, royal cape, glowing trim', showBeneath: true },
    },
    // ---- Fantasy Intimate Gear, Relics & Curses ----
    living_vine_sash: {
      key: 'living_vine_sash', name: 'Living Vine Sash', kind: 'equipment', slot: 'restraints_waist', layerId: 'gear_and_bonds',
      summary: 'T1 supple floral sash that coils around the waist (+1 poise).',
      statMods: { poise: 1 },
      appearance: { slot: 'restraints_waist', prose: 'belted with a gently curling living vine sash', imageTags: 'vine belt, flowers, waist wrap', showBeneath: true },
    },
    siren_collar: {
      key: 'siren_collar', name: 'Enchanted Siren Collar', kind: 'equipment', slot: 'neck_restraint', layerId: 'gear_and_bonds',
      summary: 'T2 courtly collar with Dormant, Whisper (+1/min), and Command (+2/min, -1 poise) modes.',
      appearance: { slot: 'neck_restraint', prose: 'wearing a filigree silver siren collar', imageTags: 'ornate collar, choker, silver', showBeneath: true },
      modes: [
        { id: 'dormant', label: 'Dormant' },
        {
          id: 'whisper',
          label: 'Whisper',
          dotResource: { resource: 'arousal', perMinute: 1, sourceTag: 'active_toy_whisper' },
          narrative: { exposeTo: 'an', proseCue: 'The silver collar warms softly against the throat with a hushed hypnotic hum.', modes: ['social', 'intimate'] },
        },
        {
          id: 'command',
          label: 'Command',
          statMods: { poise: -1 },
          dotResource: { resource: 'arousal', perMinute: 2, sourceTag: 'active_toy_command' },
          narrative: { exposeTo: 'an', proseCue: 'The siren collar glows faintly, pressing warm tingling pulses straight down the spine.', modes: ['combat', 'social', 'intimate'] },
        },
      ],
    },
    runic_crystal_plug: {
      key: 'runic_crystal_plug', name: 'Runic Crystal Insert', kind: 'equipment', slot: 'intimate_front', layerId: 'skin_and_inserts',
      summary: 'T3 arcane crystal insert: Idle (static soft cap 40), Warm (+1.5/min), Pulsing (+2.5/min + 10/10m).',
      appearance: { slot: 'intimate_front', prose: 'wearing a concealed facet-cut crystal insert', imageTags: 'crystal plug, concealed vibrator' },
      modes: [
        { id: 'idle', label: 'Idle (Static)' },
        {
          id: 'warm',
          label: 'Warm Glow',
          dotResource: { resource: 'arousal', perMinute: 1.5, sourceTag: 'active_toy_warm' },
          narrative: { exposeTo: 'an', proseCue: 'A gentle arcane warmth thrums quietly beneath outer layers.', modes: ['social', 'intimate'] },
        },
        {
          id: 'pulsing',
          label: 'Pulsing Resonance',
          dotResource: { resource: 'arousal', perMinute: 2.5, sourceTag: 'active_toy_pulsing' },
          appearance: { slot: 'aura', prose: 'shivering subtly from relentless crystal resonance', imageTags: 'trembling, blush, soft glow' },
          narrative: { exposeTo: 'an', proseCue: 'Sharp harmonic pulses ripple rhythmically through the crystal beneath clothing.', modes: ['combat', 'social', 'intimate'] },
        },
      ],
      timers: [
        {
          id: 'idle_static',
          intervalMinutes: 5,
          repeating: true,
          activeModes: ['idle'],
          actions: [{ op: 'delta_resource', target: 'self', resource: 'arousal', expr: '4', sourceTag: 'static_insert' }],
        },
        {
          id: 'pulse_burst',
          intervalMinutes: 10,
          repeating: true,
          activeModes: ['pulsing'],
          actions: [{ op: 'delta_resource', target: 'self', resource: 'arousal', expr: '10', sourceTag: 'active_toy_pulse' }],
        },
      ],
    },
    sovereign_bonded_collar: {
      key: 'sovereign_bonded_collar', name: 'Bonded Sovereign Collar', kind: 'curse', slot: 'neck_restraint', layerId: 'gear_and_bonds',
      summary: 'T4 relic collar sealed by a hidden sovereign curse requiring both signet key and sanctuary ritual.',
      cursed: true,
      locked: true,
      appearance: { slot: 'neck_restraint', prose: 'wearing a dark gilded collar traced in hairline runes', imageTags: 'gold collar, black collar, ornate choker', showBeneath: true },
      curse: {
        hiddenUntilEquipped: true,
        removalMode: 'all',
        removalRules: [
          { kind: 'ritual', label: 'Break the sovereign command seal at a sanctuary' },
          { kind: 'key', label: 'Obtain the sovereign signet key' },
        ],
        narrative: {
          exposeTo: 'an',
          secretUntilRevealed: true,
          proseCue: 'A finely wrought sovereign collar rests snug against the throat, humming faintly when defiance rises.',
          priority: 84,
        },
      },
    },
    // ---- Fantasy Consumables ----
    healing_draught: {
      key: 'healing_draught', name: 'Crimson Healing Draught', kind: 'consumable',
      summary: 'Restores 2d6+6 HP.',
      activeActions: [
        { id: 'drink', label: 'Drink', consumable: true, actions: [{ op: 'delta_resource', target: 'self', resource: 'hp', expr: '2d6 + 6', sourceTag: 'healing_draught' }] },
      ],
    },
    dryad_pollen_vial: {
      key: 'dryad_pollen_vial', name: 'Clarified Dryad Balm', kind: 'consumable',
      summary: 'Restores 2d6+2 composure and clears Aphrodisiac Mist.',
      activeActions: [
        {
          id: 'apply',
          label: 'Use Balm',
          consumable: true,
          actions: [
            { op: 'delta_resource', target: 'self', resource: 'composure', expr: '2d6 + 2', sourceTag: 'dryad_balm' },
            { op: 'remove_condition', target: 'self', key: 'aphrodisiac_mist' },
          ],
        },
      ],
    },
    ward_talisman: {
      key: 'ward_talisman', name: 'Runed Ward Talisman', kind: 'consumable',
      summary: 'Grants Arcane-Warded (+1 evasion, +1 poise) for 30 minutes.',
      activeActions: [
        {
          id: 'activate',
          label: 'Break Seal',
          consumable: true,
          actions: [{ op: 'apply_condition', target: 'self', key: 'arcane_warded', durationExpr: '30', unit: 'minutes' }],
        },
      ],
    },
  },
  classes: {
    knight_errant: {
      key: 'knight_errant',
      label: 'Knight-Errant',
      allowedRoles: ['pc', 'companion', 'npc'],
      primaryAttrs: ['might', 'resolve'],
      startingSkills: ['athletics', 'intimidation', 'discipline'],
      startingItems: [
        { key: 'oathblade', name: 'Oathblade', slot: 'held_main', equipped: true },
        { key: 'brigandine_coat', name: 'Brigandine Coat', slot: 'torso_armor', layerId: 'armor', equipped: true },
      ],
      features: [
        { level: 1, key: 'oath_of_steel', label: 'Oath of Steel' },
        { level: 3, key: 'bulwark_challenge', label: 'Bulwark Challenge' },
        { level: 5, key: 'lockdown_grip', label: 'Lockdown Grip' },
        { level: 7, key: 'unbreakable', label: 'Unbreakable' },
      ],
    },
    arcanist: {
      key: 'arcanist',
      label: 'Arcanist',
      allowedRoles: ['pc', 'companion', 'npc'],
      primaryAttrs: ['wits', 'resolve'],
      startingSkills: ['lore', 'perception', 'discipline'],
      startingItems: [
        { key: 'runic_staff', name: 'Runic Arcanist Staff', slot: 'held_main', equipped: true },
        { key: 'scholar_robe', name: 'Arcanist Scholar Robe', slot: 'full_outfit', layerId: 'clothing', equipped: true },
      ],
      features: [
        { level: 1, key: 'arcane_lance', label: 'Arcane Lance' },
        { level: 3, key: 'telekinetic_bind', label: 'Telekinetic Bind' },
        { level: 5, key: 'focus_ward', label: 'Focus Ward' },
        { level: 7, key: 'read_tells', label: 'Read Tells' },
      ],
    },
    blade_dancer: {
      key: 'blade_dancer',
      label: 'Blade-Dancer',
      allowedRoles: ['pc', 'companion', 'npc'],
      primaryAttrs: ['grace', 'allure'],
      startingSkills: ['acrobatics', 'persuasion', 'seduction'],
      startingItems: [
        { key: 'duelist_rapier', name: 'Velvet Duelist Rapier', slot: 'held_main', equipped: true },
        { key: 'silk_cape', name: 'Velvet Duelist Cape', slot: 'outerwear', layerId: 'clothing', equipped: true },
      ],
      features: [
        { level: 1, key: 'velvet_flourish', label: 'Velvet Flourish' },
        { level: 3, key: 'siren_riposte', label: 'Siren Riposte' },
        { level: 5, key: 'charming_smile', label: 'Charming Smile' },
        { level: 7, key: 'poised_footwork', label: 'Poised Footwork' },
      ],
    },
    sylvan_warden: {
      key: 'sylvan_warden',
      label: 'Sylvan Warden',
      allowedRoles: ['pc', 'companion', 'npc'],
      primaryAttrs: ['grace', 'wits'],
      startingSkills: ['endurance', 'stealth', 'perception'],
      startingItems: [
        { key: 'thorn_bow', name: 'Thornwood Bow', slot: 'held_main', equipped: true },
        { key: 'ranger_cloak', name: 'Sylvan Ranger Cloak', slot: 'outerwear', layerId: 'clothing', equipped: true },
      ],
      features: [
        { level: 1, key: 'briar_snare', label: 'Briar Snare' },
        { level: 3, key: 'shadow_veil', label: 'Shadow Veil' },
        { level: 5, key: 'blindside', label: 'Blindside' },
        { level: 7, key: 'ghost_key', label: 'Ghost Key' },
      ],
    },
  },
  powers: {
    oath_of_steel: {
      key: 'oath_of_steel',
      name: 'Oath of Steel',
      summary: 'Channel resolve to steady your guard (+1 poise).',
      statMods: { poise: 1 },
    },
    bulwark_challenge: {
      key: 'bulwark_challenge',
      name: 'Bulwark Challenge',
      summary: 'Stand unyielding in front of allies (+1 evasion while armored).',
      statMods: { evasion: 1 },
    },
    arcane_lance: {
      key: 'arcane_lance',
      name: 'Arcane Lance',
      summary: 'Shape focused force along your runic staff to pierce heavy armor wear.',
    },
    telekinetic_bind: {
      key: 'telekinetic_bind',
      name: 'Telekinetic Bind',
      summary: 'Project unseen bands to slow or pin an opponent from across the room.',
    },
    velvet_flourish: {
      key: 'velvet_flourish',
      name: 'Velvet Flourish',
      summary: 'Graceful bladework designed to shift outer clasps as cleanly as it draws steel (+1 magnetism).',
      statMods: { magnetism: 1 },
    },
    siren_riposte: {
      key: 'siren_riposte',
      name: 'Siren Riposte',
      summary: 'Turn an enemy miss into a flustering counter-remark that erodes composure.',
    },
    briar_snare: {
      key: 'briar_snare',
      name: 'Briar Snare',
      summary: 'Use terrain, vines, or cordage to catch retreating targets off balance.',
    },
    shadow_veil: {
      key: 'shadow_veil',
      name: 'Shadow Veil',
      summary: 'Blend naturally into dim forest canopies and lantern-lit alleyways.',
    },
  },
  traits: {
    fey_step: {
      key: 'fey_step',
      name: 'Fey Step',
      summary: 'Slips through brief blinks of glamour, able to escape even when footing is hampered.',
      bypassCapabilities: ['flee'],
    },
    silent_caster: {
      key: 'silent_caster',
      name: 'Silent Caster',
      summary: 'Shapes minor arcane wards through sheer breath and stillness without spoken incantations.',
      bypassCapabilities: ['verbal_focus'],
    },
  },
  achievements: {
    grove_truce: {
      key: 'grove_truce',
      title: 'Grove Truce',
      criteria: 'Resolve a tense Sylvan Grove or Briar Dryad encounter peacefully.',
      aiEvaluated: true,
      allowedModes: ['social', 'combat'],
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '50', sourceTag: 'achievement' },
        { op: 'delta_resource', target: 'self', resource: 'favor', expr: '1', sourceTag: 'achievement' },
      ],
    },
    velvet_wager: {
      key: 'velvet_wager',
      title: 'Velvet Wager',
      criteria: 'Win a non-lethal duel or sensual grapple stakes match in the city or court.',
      aiEvaluated: true,
      allowedModes: ['combat', 'intimate', 'social'],
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '55', sourceTag: 'achievement' },
      ],
    },
    silk_escapist: {
      key: 'silk_escapist',
      title: 'Silk Escapist',
      criteria: 'Slip free from spider-silk webbing or briar snares without losing composure.',
      aiEvaluated: true,
      allowedModes: ['combat', 'intimate'],
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '50', sourceTag: 'achievement' },
      ],
    },
    court_whisperer: {
      key: 'court_whisperer',
      title: 'Court Whisperer',
      criteria: 'Turn a high-stakes Gilded Court rumor or inspection to your advantage.',
      aiEvaluated: true,
      allowedModes: ['social'],
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '60', sourceTag: 'achievement' },
        { op: 'delta_resource', target: 'self', resource: 'favor', expr: '2', sourceTag: 'achievement' },
      ],
    },
    dragon_parley: {
      key: 'dragon_parley',
      title: 'Wyrm-Speaker',
      criteria: 'Successfully parley with or win the respect of an Apex Dragon.',
      aiEvaluated: true,
      allowedModes: ['social', 'combat'],
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '120', sourceTag: 'achievement' },
        { op: 'delta_resource', target: 'self', resource: 'favor', expr: '3', sourceTag: 'achievement' },
      ],
    },
    unbroken_oath: {
      key: 'unbroken_oath',
      title: 'Unbroken Oath',
      criteria: 'Hold composure steady through arcane glamour or inquisitor interrogation.',
      aiEvaluated: false,
      when: "hasCondition('glamour_charmed') && res.composure > 0",
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '55', sourceTag: 'achievement' },
      ],
    },
  },
  tables: FANTASY_TABLES,
  stage: {
    label: 'Scene',
    defaultName: 'Crossroads Tavern',
    worldWeatherTableId: 'fantasy_weather',
    memoryTemplate:
      '{{stage.head}} ({{stage.fields.realmRegion | High Kingdom}}): {{stage.fields.venueType | public setting}} — {{stage.fields.privacyLevel | semi-private}}; {{stage.fields.dressCode | casual}} attire.',
    fields: [
      {
        key: 'realmRegion',
        label: 'Realm',
        kind: 'enum',
        options: ['High Kingdom', 'Border Wilds', 'Sylvan Grove', 'Arcane Spire', 'Gilded Court', 'Under-Crypt'],
        defaultValue: 'High Kingdom',
        narrative: { exposeTo: 'memory', priority: 86 },
      },
    ],
  },
  storyStart: {
    enabled: true,
    autoRollStage: true,
    autoRollWeather: true,
    defaultLaunchMode: 'ai_scene',
    defaultScenarioId: 'tavern_wager',
    scenarios: [
      {
        id: 'tavern_wager',
        label: 'Crossroads Tavern Wager',
        summary: 'A gilded Velvet Duelist slides a wager across the hearthlit oak at the Crossroads Tavern.',
        sceneMode: 'social',
        stageName: 'Crossroads Tavern',
        stageOverrides: { realmRegion: 'High Kingdom', venueType: 'public_venue', privacyLevel: 'semi_private', dressCode: 'casual' },
        spawnPresetIds: ['velvet_duelist_t2'],
        primedCue: 'In the Crossroads Tavern, a smiling Velvet Duelist draws attention toward {{actor.name}} with a glittering wager.',
        openingPrompt: 'Set the hearthlit tavern scene, weather outside the shutters, and the Velvet Duelist\'s playful yet pointed opening challenge.',
      },
      {
        id: 'border_patrol',
        label: 'Border Wilds Encounter',
        summary: 'Footsteps snap along the Mistwood Trail as a back-alley cutpurse steps into view with drawn steel.',
        sceneMode: 'combat',
        stageName: 'Mistwood Trail',
        stageOverrides: { realmRegion: 'Border Wilds', venueType: 'wilds', privacyLevel: 'private', dressCode: 'any' },
        spawnPresetIds: ['cutpurse_t0'],
        startTurns: true,
        primedCue: 'Along the Mistwood Trail, a cutpurse steps from the trees confronting {{actor.name}}.',
        openingPrompt: 'Describe the misty forest trail and the tense standoff as steel gleams ahead, leaving the first move to the player.',
      },
      {
        id: 'gilded_court_parlor',
        label: 'Gilded Court Parlor',
        summary: 'Behind heavy velvet drapes in the Gilded Court, candlelight warms an intimate private parlor.',
        sceneMode: 'intimate',
        stageName: 'Velvet Salon',
        stageOverrides: { realmRegion: 'Gilded Court', venueType: 'private_room', privacyLevel: 'private', dressCode: 'formal' },
        primedCue: 'Lanterns glow softly in the Velvet Salon of the Gilded Court as silk curtains seal out the corridor.',
        openingPrompt: 'Open inside the gilded private salon with hushed courtly intrigue, silk, candlelight, and simmering anticipation.',
      },
    ],
  },
  actorGenerator: {
    axes: [
      {
        key: 'species',
        label: 'Species',
        tableId: 'fantasy_species',
        appliesToRoles: ['pc', 'companion', 'npc'],
        defaultEntryKey: 'human',
        effects: {
          attrDeltas: ['might', 'grace', 'vigor', 'wits', 'resolve', 'allure'],
          flagKeys: ['defaultSize'],
          appearanceSlot: 'species',
        },
      },
    ],
    presets: [
      { id: 'cutpurse_t0', label: 'Cutpurse (Lv.1)', role: 'npc', level: 1, axisValues: { roleTemplate: 'standard', ageCurve: 'adult', species: 'human', size: 'medium', susceptibility: 'standard' }, grantItems: ['iron_dagger'] },
      { id: 'mire_slime_t0', label: 'Mire Slime (Lv.2)', role: 'creature', level: 2, axisValues: { roleTemplate: 'minion', apexAge: 'none', size: 'medium', susceptibility: 'immune' } },
      { id: 'watchman_t1', label: 'Watchman (Lv.4)', role: 'npc', level: 4, axisValues: { roleTemplate: 'standard', ageCurve: 'adult', species: 'human', size: 'medium', susceptibility: 'standard' }, grantItems: ['watch_baton', 'brigandine_coat'] },
      { id: 'briar_dryad_t1', label: 'Briar Dryad (Lv.5)', role: 'creature', level: 5, axisValues: { roleTemplate: 'standard', apexAge: 'none', size: 'medium', susceptibility: 'vulnerable' }, grantItems: ['living_vine_sash'] },
      { id: 'velvet_duelist_t2', label: 'Velvet Duelist (Lv.7)', role: 'npc', level: 7, archetype: 'blade_dancer', axisValues: { roleTemplate: 'elite', ageCurve: 'adult', species: 'human', size: 'medium', susceptibility: 'standard' }, grantItems: ['duelist_rapier', 'silk_mail_doublet', 'silk_cape'] },
      { id: 'abyssal_dragon_t4', label: 'Abyssal Dragon (Lv.19)', role: 'creature', level: 19, axisValues: { roleTemplate: 'boss', apexAge: 'ancient', size: 'gargantuan', susceptibility: 'imperious' }, spawnEpithets: ['Abyss-Born', 'Cinder-Crowned', 'Obsidian', 'Ruin-Mawed', 'Void-Scaled', 'Ash-Winged'] },
    ],
    nameTablesByRole: {
      pc: 'fantasy_names',
      companion: 'fantasy_names',
      npc: 'fantasy_names',
      creature: 'fantasy_creature_names',
    },
    spawnEpithetsByType: {
      dragon: ['Cinder-Crowned', 'Ashen', 'Obsidian', 'Storm-Winged', 'Gilded', 'Abyss-Born', 'Ember-Scaled', 'Ruin-Mawed'],
      slime: ['Caustic', 'Iridescent', 'Translucent', 'Oozing', 'Mire-Born', 'Glistening', 'Quivering'],
      dryad: ['Thorn-Crowned', 'Bramble-Veiled', 'Moss-Draped', 'Blossom-Laced', 'Heartwood', 'Night-Blooming'],
      human: ['Scarred', 'Sly', 'Velvet-Tongued', 'Weathered', 'Sharp-Eyed', 'Lanky', 'Broad', 'Quick'],
      elf: ['Silver-Eyed', 'Lithe', 'Gilded', 'Keen-Sighted', 'Moonlit', 'Poised'],
    },
    aiPromptHint:
      'High-fantasy Tri-State character. Choose a fitting fantasy species (human, elf, half_elf, dwarf, tiefling, beastkin, fae_touched, dragonkin) and class (knight_errant, arcanist, blade_dancer, sylvan_warden).',
    aiExample: {
      name: 'Seraphina Vale',
      role: 'npc',
      level: 5,
      archetype: 'blade_dancer',
      axisValues: { roleTemplate: 'elite', ageCurve: 'adult', species: 'elf', size: 'medium', susceptibility: 'standard' },
      attrPriorities: ['grace', 'allure', 'wits'],
      grantItems: ['duelist_rapier', 'silk_cape'],
      appearance: [
        { slot: 'skin', priority: 35, prose: 'fair warm skin', imageTags: 'fair skin' },
        { slot: 'hair_color', priority: 35, prose: 'silver-white hair', imageTags: 'silver hair' },
        { slot: 'eye_color', priority: 35, prose: 'bright emerald eyes', imageTags: 'green eyes' },
      ],
      aiBehaviorHint: 'Teases with a half-smile while testing footwork and composure for the right wager.',
    },
  },
  ui: {
    panelTitle: 'Tri-State Fantasy',
  },
  characterLorebook: {
    enabled: true,
    categories: [
      { id: 'cat-tri-state-creatures', name: 'Bestiary & Creatures', roles: ['creature'] },
    ],
  },
  context: {},
  aiPrompts: {
    storyteller: {
      systemPrompt:
        'Style: Atmospheric high-fantasy prose grounded in sensory detail, character presence, and natural consequences across kingdoms, wilds, and arcane ruins.',
      priority: 980,
    },
    author_note: [
      {
        when: "stage.mode == 'combat'",
        systemPrompt: 'Fantasy combat beat: emphasize steel, footing, arcane sparks, and physical leverage.',
        priority: 880,
      },
      {
        when: "stage.mode == 'social'",
        systemPrompt: 'Fantasy court beat: emphasize whispered rumors, noble poise, oaths, and unspoken attraction.',
        priority: 880,
      },
      {
        when: "stage.mode == 'intimate'",
        systemPrompt: 'Fantasy intimate beat: emphasize candlelight, breath, layered silks and clasps, and emotional tension.',
        priority: 880,
      },
    ],
  },
};

const FANTASY_OVERVIEW_MD = `# Tri-State LitRPG: Fantasy — Setting Overview

A high-fantasy setting expansion extending \`tri_state_core\` via \`extends: "tri_state_core"\` (\`lorebookModeDefault: "merge"\`). Load **both** \`tri_state_core.lorebook\` and \`tri_state_fantasy.lorebook\` in NovelAI.

## What This Pack Adds
- **8 Playable Lineages:** Human, High/Wood Elf, Half-Elf, Mountain Dwarf, Fiend-Blooded (Tiefling), Beastkin, Sylvan Fae-Touched, Dragon-Blooded.
- **4 Fantasy Classes:** Knight-Errant, Arcanist, Blade-Dancer, Sylvan Warden.
- **22 Tiered Items (T0–T4):** Weapons, armor/attire with GarmentState support, living vine sash, enchanted siren collar, runic crystal insert (idle soft ceiling 40), bonded sovereign collar (hidden dual-lock curse), and consumables.
- **6 Fantasy Restraints & 5 Fantasy Conditions:** Hemp rope, iron watchman cuffs, snaring vines, runic manacles, arachne cocoon, crystal keepsake bind; Aphrodisiac Mist, Glamour-Charmed, Webbed, Slime-Coated, Arcane-Warded.
- **10 Starter Enemies & Encounter Tables:** Lv.1 Back-Alley Cutpurse through Lv.19 Abyssal Dragon / Crystalline Empress, plus Wilds, City, and Gilded Court encounters, loot trinkets, and weather.
`;

const FANTASY_BESTIARY_MD = `# Tri-State Fantasy — Starter Bestiary (Lv. 1–19)

| # | Enemy | Type | Size · Tier / Lv | Role | Susceptibility | XP |
| :---: | --- | :---: | :---: | :---: | :---: | :---: |
| 1 | Back-Alley Cutpurse | Human | M · T0 · Lv.1 | Standard | Standard | 35 |
| 2 | Mire Slime | Monster | M · T0 · Lv.2 | Minion | Immune (Mindless) | 45 |
| 3 | Corrupt City Watchman | Human | M · T1 · Lv.4 | Standard | Standard | 75 |
| 4 | Briar Dryad | Monster | M · T1 · Lv.5 | Standard | Vulnerable | 95 |
| 5 | Velvet Duelist | Human | M · T2 · Lv.7 | Elite | Standard | 150 |
| 6 | Incubus / Succubus Infiltrator | Monster | M · T2 · Lv.8 | Elite | Standard | 180 |
| 7 | Iron Warden / Inquisitor Captain | Human | M · T3 · Lv.11 | Boss | Stoic | 280 |
| 8 | Arachne Weaver / Silk Matriarch | Monster | L · T3 · Lv.13 | Boss | Standard | 350 |
| 9 | Grand Court Archmage / Velvet Sovereign | Human | M · T4 · Lv.16 | Boss | Stoic | 500 |
| 10 | Abyssal Dragon / Crystalline Empress | Monster | G · T4 · Lv.19 | Boss | Imperious | 750 |
`;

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
  'entry-tri-state-fantasy-manifest',
  'LitRPG: Ruleset Manifest (Tri-State Fantasy)',
  [
    MANIFEST_MARKER,
    '# Tri-State LitRPG Fantasy Expansion Manifest',
    DATA_START,
    JSON.stringify(TRI_STATE_FANTASY_MANIFEST, null, 2),
    DATA_END,
  ].join('\n'),
  'High-fantasy expansion overlay extending tri_state_core (schemaVersion 12). Loaded by LitRPG-Naiscript; disabled so JSON never enters story context.'
);

const entries = [
  manifestEntry,
  makeEntry(
    'entry-tri-state-fantasy-overview',
    'Tri-State Fantasy: Setting Overview',
    FANTASY_OVERVIEW_MD,
    'Overview of the Tri-State LitRPG Fantasy expansion pack.'
  ),
  makeEntry(
    'entry-tri-state-fantasy-bestiary',
    'Tri-State Fantasy: Bestiary Reference',
    FANTASY_BESTIARY_MD,
    'Reference summary of the 10 Lv.1–19 fantasy starter enemies.'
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
  pkgVersion: TRI_STATE_FANTASY_MANIFEST.version,
  prevVersion: prevVer,
  prevHash,
  nextHash,
  explicitBump,
  noBump,
});

if (verResult.version !== TRI_STATE_FANTASY_MANIFEST.version) {
  TRI_STATE_FANTASY_MANIFEST.version = verResult.version;
  manifestEntry.text = [
    MANIFEST_MARKER,
    '# Tri-State LitRPG Fantasy Expansion Manifest',
    DATA_START,
    JSON.stringify(TRI_STATE_FANTASY_MANIFEST, null, 2),
    DATA_END,
  ].join('\n');
  syncSourceVersionFile(
    THIS_FILE,
    /(id:\s*'tri_state_fantasy',[\s\S]*?version:\s*)'[^']+'/,
    `$1'${verResult.version}'`
  );
}

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT_FILE, JSON.stringify(outLorebook, null, 2), 'utf8');
const dataMd = renderManifestDataMarkdown(TRI_STATE_FANTASY_MANIFEST, {
  lorebookRel: 'lorebooks/tri_state_fantasy.lorebook',
  builderRel: 'scripts/build_tri_state_fantasy_lorebook.mjs',
});
fs.mkdirSync(path.dirname(DATA_MD_FILE), { recursive: true });
fs.writeFileSync(DATA_MD_FILE, dataMd, 'utf8');
console.log(
  `[build_tri_state_fantasy_lorebook] Wrote ${path.relative(ROOT, OUT_FILE)} (v${TRI_STATE_FANTASY_MANIFEST.version}, ${entries.length} entries) and ${path.relative(ROOT, DATA_MD_FILE)}`
);
