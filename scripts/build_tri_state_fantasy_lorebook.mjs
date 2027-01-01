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
  schemaVersion: 26,
  id: 'tri_state_fantasy',
  name: 'Tri-State LitRPG: Fantasy',
  version: '1.0.25',
  extends: 'tri_state_core',
  description:
    'High-fantasy setting expansion extending tri_state_core with 8 playable lineages, 8 fantasy classes, 7 fantasy starting scenarios, expanded tiered weapons/attire/relics/intimate items, fantasy restraints, 5 fantasy conditions, 31 powers/perks, 2 traits, 36 achievements (Combat, Social, and Intimate/Lewd), realm regions, 30 bestiary enemies across Lv. 1–20, and encounter/loot/weather tables.',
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
  equipment: {
    slotGroups: [
      {
        id: 'fantasy_pony_tack',
        label: 'Fantasy Pony Tack',
        penaltiesApplyTo: 'none',
        memorySummaryWhenIntact: 'dressed in full gilded fantasy pony tack',
        slots: [
          { key: 'headwear', label: 'Gilded Bridle' },
          { key: 'mouth_outer', label: 'Runed Bit-Gag' },
          { key: 'restraints_waist', label: 'Pony Harness' },
          { key: 'hands', label: 'Hoof Mittens' },
          { key: 'footwear', label: 'Dressage Boots' },
          { key: 'intimate_rear', label: 'Mane Tail Plug' },
          { key: 'pelvis_gear', label: 'Chastity Belt' },
        ],
      },
      {
        id: 'fantasy_pet_kit',
        label: 'Fantasy Pet Kit',
        penaltiesApplyTo: 'none',
        memorySummaryWhenIntact: 'wearing full enchanted pet-play gear',
        slots: [
          { key: 'ears_accessory', label: 'Pet Ears' },
          { key: 'neck_restraint', label: 'Bell Collar' },
          { key: 'hands', label: 'Paw Mittens' },
          { key: 'intimate_rear', label: 'Fluffy Tail Plug' },
          { key: 'ankles', label: 'Pet Anklets' },
        ],
      },
    ],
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
      runed_ring_gag: {
        zones: ['mouth'],
        layerId: 'gear_and_bonds',
        tightness: 1,
        maxTightness: 3,
        wear: 50,
        blocksCapabilities: ['speech', 'clear_speech', 'verbal_focus'],
        gagLevel: 12,
        gagStyle: 'ring',
        escapeMethods: [
          { method: 'slip', checkId: 'escape_restraint', dcExpr: '13', costResource: 'stamina', costExpr: '2' },
          { method: 'ally_rescue' },
        ],
        appearance: { prose: 'mouth stretched open by a glowing runed ring gag', imageTags: 'ring gag, glowing runes, open mouth', slot: 'mouth_outer', priority: 87 },
        narrative: { exposeTo: 'an', proseCue: 'A runed brass O-ring gag holds the jaw open with a faint arcane hum, preventing words and incantations.', priority: 87 },
      },
      alchemical_dildo_gag: {
        zones: ['mouth'],
        layerId: 'gear_and_bonds',
        tightness: 2,
        maxTightness: 3,
        wear: 55,
        blocksCapabilities: ['speech', 'clear_speech', 'verbal_focus'],
        gagLevel: 18,
        gagStyle: 'sealed',
        escapeMethods: [
          { method: 'slip', checkId: 'escape_restraint', dcExpr: '15', costResource: 'stamina', costExpr: '2' },
          { method: 'ally_rescue' },
        ],
        appearance: { prose: 'silenced by a deep warm alchemical sculpted gag', imageTags: 'dildo gag, gag, gagged', slot: 'mouth_outer', priority: 88 },
        narrative: { exposeTo: 'an', proseCue: 'A gently warmed sculpted alchemical gag fills the mouth completely, silencing speech into muffled hums.', priority: 88 },
      },
      enchanted_pet_muzzle: {
        zones: ['mouth'],
        layerId: 'gear_and_bonds',
        tightness: 1,
        maxTightness: 3,
        wear: 50,
        blocksCapabilities: ['clear_speech', 'verbal_focus'],
        gagLevel: 4,
        gagStyle: 'muzzle',
        escapeMethods: [
          { method: 'slip', checkId: 'escape_restraint', dcExpr: '13', costResource: 'stamina', costExpr: '2' },
          { method: 'ally_rescue' },
        ],
        appearance: { prose: 'wearing a velvet-lined enchanted pet muzzle', imageTags: 'muzzle, leather straps, pet play', slot: 'mouth_outer', priority: 86 },
        narrative: { exposeTo: 'an', proseCue: 'A velvet-lined leather pet muzzle latched with a tiny silver bell softens words into playful muffled sounds.', priority: 86 },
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
      summary: 'T3 arcane crystal insert: Idle (static soft cap 40), Warm (+1.5/min), Pulsing (+2.5/min + 10/10m), Edging Cap (80), and Rapid Warmup.',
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
        {
          id: 'edging_cap',
          label: 'Edging Cap (80)',
          dotResource: { resource: 'arousal', perMinute: 2, maxTarget: 80, sourceTag: 'active_toy_edging' },
          narrative: { exposeTo: 'an', proseCue: 'The crystal cools and eases its hum whenever arousal approaches 80%, holding tension razor-taut.', modes: ['social', 'intimate'] },
        },
        {
          id: 'rapid_warmup',
          label: 'Rapid Warmup',
          dotResource: { resource: 'arousal', perMinuteExpr: 'res.arousal < 45 ? 4 : 1', sourceTag: 'active_toy_warmup' },
          narrative: { exposeTo: 'an', proseCue: 'The crystal flares eagerly while arousal is low, then settles into a slow, possessive simmer.', modes: ['social', 'intimate'] },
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
    // ---- New Fantasy Vibrating Toys (Frequency, Strength & Reactive Modes) ----
    thunderstone_orb: {
      key: 'thunderstone_orb', name: 'Thunderstone Pulse Orb', kind: 'equipment', slot: 'intimate_front', layerId: 'skin_and_inserts',
      summary: 'T2 storm-charged insert: Dormant (cap 40), Rare Thunder (+16 every 25m), Erratic Storm (1d10+10m), Combat Strike (+8 on attack).',
      appearance: { slot: 'intimate_front', prose: 'wearing a concealed storm-charged thunderstone orb', imageTags: 'concealed vibrator' },
      modes: [
        { id: 'dormant', label: 'Dormant (Static)' },
        {
          id: 'rare_thunder',
          label: 'Rare Thunder',
          narrative: { exposeTo: 'an', proseCue: 'Deceptively silent for long stretches before detonating in a breathless, thunderous jolt.', modes: ['combat', 'social', 'intimate'] },
        },
        {
          id: 'erratic_storm',
          label: 'Erratic Storm',
          narrative: { exposeTo: 'an', proseCue: 'Hums erratically at unpredictable intervals, keeping posture braced for the next sharp jolt.', modes: ['combat', 'social', 'intimate'] },
        },
        {
          id: 'combat_strike',
          label: 'Combat Strike',
          hooks: [
            {
              id: 'thunderstone_combat_strike',
              trigger: 'onCheck',
              when: "stage.mode == 'combat' && (checkId == 'attack' || checkId == 'heavy_strike' || checkId == 'tactical_strike')",
              actions: [
                { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '8', sourceTag: 'active_toy_combat' },
                { op: 'prime_cue', textExpr: "'The thunderstone orb cracks with a sharp internal jolt the instant the attack lands.'" },
              ],
            },
          ],
          narrative: { exposeTo: 'an', proseCue: 'Still until steel flies — jolts with sharp thunder whenever the wearer attacks in combat.', modes: ['combat'] },
        },
      ],
      timers: [
        {
          id: 'dormant_static',
          intervalMinutes: 5,
          repeating: true,
          activeModes: ['dormant'],
          actions: [{ op: 'delta_resource', target: 'self', resource: 'arousal', expr: '4', sourceTag: 'static_insert' }],
        },
        {
          id: 'rare_thunder_pulse',
          intervalMinutes: 25,
          repeating: true,
          activeModes: ['rare_thunder'],
          actions: [
            { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '16', sourceTag: 'active_toy_rare_heavy' },
            { op: 'prime_cue', textExpr: "'A blinding surge of thunderstone vibration breaks the long silence beneath clothing.'" },
          ],
        },
        {
          id: 'erratic_storm_pulse',
          intervalExpr: '1d10 + 10',
          repeating: true,
          activeModes: ['erratic_storm'],
          actions: [
            { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '12', sourceTag: 'active_toy_erratic' },
            { op: 'prime_cue', textExpr: "'An unpredictable crackle of thunderstone buzz jolts sharply without warning.'" },
          ],
        },
      ],
    },
    faerie_flutter_bead: {
      key: 'faerie_flutter_bead', name: 'Faerie-Wing Flutter Bead', kind: 'equipment', slot: 'intimate_front', layerId: 'skin_and_inserts',
      summary: 'T1 delicate charm bead: Dormant (cap 40), Light Flutter (+2/2m), Edging Veil (max 75), Quick Kindle (fast low-arousal warmup).',
      appearance: { slot: 'intimate_front', prose: 'wearing a featherlight faerie-wing charm bead', imageTags: 'concealed vibrator' },
      modes: [
        { id: 'dormant', label: 'Dormant (Static)' },
        {
          id: 'light_flutter',
          label: 'Light Flutter',
          narrative: { exposeTo: 'an', proseCue: 'Quick, gossamer flutters brush lightly every couple of minutes, distracting focus without sudden shocks.', modes: ['social', 'intimate'] },
        },
        {
          id: 'edging_veil',
          label: 'Edging Veil (75)',
          dotResource: { resource: 'arousal', perMinute: 2, maxTarget: 75, sourceTag: 'active_toy_edging' },
          narrative: { exposeTo: 'an', proseCue: 'Enchanted to hush whenever arousal nears 75%, teasing relentlessly without letting go over.', modes: ['social', 'intimate'] },
        },
        {
          id: 'quick_kindle',
          label: 'Quick Kindle',
          dotResource: { resource: 'arousal', perMinuteExpr: 'res.arousal < 45 ? 4 : 1', sourceTag: 'active_toy_warmup' },
          narrative: { exposeTo: 'an', proseCue: 'Flutters briskly while cool to build heat quickly, then softens to a gentle simmer.', modes: ['social', 'intimate'] },
        },
      ],
      timers: [
        {
          id: 'dormant_static',
          intervalMinutes: 5,
          repeating: true,
          activeModes: ['dormant'],
          actions: [{ op: 'delta_resource', target: 'self', resource: 'arousal', expr: '4', sourceTag: 'static_insert' }],
        },
        {
          id: 'light_flutter_tick',
          intervalMinutes: 2,
          repeating: true,
          activeModes: ['light_flutter'],
          actions: [{ op: 'delta_resource', target: 'self', resource: 'arousal', expr: '2', sourceTag: 'active_toy_light_freq' }],
        },
      ],
    },
    battle_hymn_plug: {
      key: 'battle_hymn_plug', name: 'Battle-Hymn War Plug', kind: 'equipment', slot: 'intimate_rear', layerId: 'skin_and_inserts',
      summary: 'T3 warrior relic: Dormant (cap 40), Vanguard Pulse (+1 force, +6 on attack), Punish Miss (+10 on miss/fail), Warm Hold (cap 55).',
      appearance: { slot: 'intimate_rear', prose: 'wearing a brass-inlaid battle-hymn plug', imageTags: 'butt plug' },
      modes: [
        { id: 'dormant', label: 'Dormant (Static)' },
        {
          id: 'vanguard_pulse',
          label: 'Vanguard Pulse',
          statMods: { force: 1 },
          hooks: [
            {
              id: 'battle_hymn_vanguard_attack',
              trigger: 'onCheck',
              when: "stage.mode == 'combat' && (checkId == 'attack' || checkId == 'heavy_strike' || checkId == 'tactical_strike')",
              actions: [
                { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '6', sourceTag: 'active_toy_combat' },
                { op: 'prime_cue', textExpr: "'A deep martial thrum pulses through the battle-hymn plug in time with the strike.'" },
              ],
            },
          ],
          narrative: { exposeTo: 'an', proseCue: 'Lends fierce drive to every swing, resonating deeply on each combat attack.', modes: ['combat'] },
        },
        {
          id: 'punish_miss',
          label: 'Punish Miss',
          hooks: [
            {
              id: 'battle_hymn_punish_miss',
              trigger: 'onCheck',
              when: "stage.mode == 'combat' && (outcomeId == 'fail' || outcomeId == 'miss' || outcomeId == 'fumble')",
              actions: [
                { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '10', sourceTag: 'active_toy_punish' },
                { op: 'prime_cue', textExpr: "'The battle-hymn plug snaps with a stinging reprimand pulse for the missed strike.'" },
              ],
            },
          ],
          narrative: { exposeTo: 'an', proseCue: 'Punishes every clumsy miss or failed check in combat with a sharp, unforgiving buzz.', modes: ['combat'] },
        },
        {
          id: 'warm_hold',
          label: 'Warm Hold (55)',
          dotResource: { resource: 'arousal', perMinuteExpr: 'res.arousal < 50 ? 3 : 0', maxTarget: 55, sourceTag: 'active_toy_warmup' },
          narrative: { exposeTo: 'an', proseCue: 'Warms steadily up to a taut 55% threshold before resting quietly as a constant distraction.', modes: ['combat', 'social', 'intimate'] },
        },
      ],
      timers: [
        {
          id: 'dormant_static',
          intervalMinutes: 5,
          repeating: true,
          activeModes: ['dormant'],
          actions: [{ op: 'delta_resource', target: 'self', resource: 'arousal', expr: '4', sourceTag: 'static_insert' }],
        },
      ],
    },
    teasing_siren_clamps: {
      key: 'teasing_siren_clamps', name: 'Whispering Siren Clamps', kind: 'equipment', slot: 'chest_under', layerId: 'skin_and_inserts',
      summary: 'T2 delicate enchanted clamps: Static (cap 40), Gentle Tease (+2/3m), Edging Lock (max 80), Fluster Surge (fires only when flustered).',
      appearance: { slot: 'chest_under', prose: 'wearing delicate silver siren clamps beneath clothing', imageTags: 'nipple clamps, silver chain' },
      modes: [
        { id: 'static', label: 'Static' },
        {
          id: 'gentle_tease',
          label: 'Gentle Tease',
          narrative: { exposeTo: 'an', proseCue: 'Fine silver siren clamps shimmer with tiny rhythmic tugs every few minutes.', modes: ['social', 'intimate'] },
        },
        {
          id: 'edging_lock',
          label: 'Edging Lock (80)',
          dotResource: { resource: 'arousal', perMinute: 2, maxTarget: 80, sourceTag: 'active_toy_edging' },
          narrative: { exposeTo: 'an', proseCue: 'Hums steadily against sensitive skin until arousal reaches 80%, then holds it trembling on the brink.', modes: ['social', 'intimate'] },
        },
        {
          id: 'fluster_surge',
          label: 'Fluster Surge',
          dotResource: { resource: 'arousal', perMinute: 4, when: "res.composure <= 0 || hasCondition('flustered')", sourceTag: 'active_toy_fluster' },
          narrative: { exposeTo: 'an', proseCue: 'Dormant while calm — the moment composure cracks, the siren clamps burst to life with merciless intensity.', modes: ['combat', 'social', 'intimate'] },
        },
      ],
      timers: [
        {
          id: 'static_tick',
          intervalMinutes: 5,
          repeating: true,
          activeModes: ['static'],
          actions: [{ op: 'delta_resource', target: 'self', resource: 'arousal', expr: '4', sourceTag: 'static_insert' }],
        },
        {
          id: 'gentle_tease_tick',
          intervalMinutes: 3,
          repeating: true,
          activeModes: ['gentle_tease'],
          actions: [{ op: 'delta_resource', target: 'self', resource: 'arousal', expr: '2', sourceTag: 'active_toy_light_freq' }],
        },
      ],
    },
    // ---- Full Fantasy Pony Gear Set ----
    gilded_pony_bridle: {
      key: 'gilded_pony_bridle', name: 'Gilded Pony Bridle', kind: 'equipment', slot: 'headwear', layerId: 'gear_and_bonds',
      summary: 'Ornate leather bridle with narrow gilded blinkers (-1 evasion).',
      statMods: { evasion: -1 },
      restraint: {
        zones: ['head'],
        tightness: 1,
        maxTightness: 3,
        lock: { lockType: 'key', keyTags: ['iron_key', 'pony_key'], pickable: true },
        escapeMethods: [
          { method: 'slip', checkId: 'escape_restraint', dcExpr: '13', costResource: 'stamina', costExpr: '2' },
          { method: 'ally_rescue' },
        ],
      },
      appearance: { slot: 'headwear', prose: 'wearing a gilded leather pony bridle with blinkers', imageTags: 'bridle, blinkers, pony play, leather straps', showBeneath: true },
      narrative: { exposeTo: 'an', proseCue: 'Narrow gilded blinkers frame the eyes and tug gently with every turn of the head.', priority: 74 },
    },
    runed_pony_bit_gag: {
      key: 'runed_pony_bit_gag', name: 'Runed Pony Bit-Gag', kind: 'equipment', slot: 'mouth_outer', layerId: 'gear_and_bonds',
      summary: 'Strapped steel-and-gold bit-gag that slurs speech and blocks spell incantations.',
      blocksCapabilities: ['clear_speech', 'verbal_focus'],
      restraint: {
        zones: ['mouth'],
        tightness: 1,
        maxTightness: 3,
        lock: { lockType: 'key', keyTags: ['iron_key', 'pony_key'], pickable: true },
        escapeMethods: [
          { method: 'slip', checkId: 'escape_restraint', dcExpr: '13', costResource: 'stamina', costExpr: '2' },
          { method: 'ally_rescue' },
        ],
      },
      appearance: { slot: 'mouth_outer', prose: 'wearing a gilded bit-gag strapped behind the head', imageTags: 'bit gag, gagged, pony play' },
      narrative: { exposeTo: 'an', proseCue: 'A polished bit-gag holds the jaw parted on twin leather reins; words emerge slurred.', priority: 84 },
    },
    velvet_pony_harness: {
      key: 'velvet_pony_harness', name: 'Velvet Pony Harness', kind: 'equipment', slot: 'restraints_waist', layerId: 'gear_and_bonds',
      summary: 'Fitted brass-buckled leather body harness (+1 magnetism).',
      statMods: { magnetism: 1 },
      restraint: {
        zones: ['torso', 'waist'],
        tightness: 1,
        maxTightness: 3,
        lock: { lockType: 'key', keyTags: ['iron_key', 'pony_key'], pickable: true },
        escapeMethods: [
          { method: 'slip', checkId: 'escape_restraint', dcExpr: '14', costResource: 'stamina', costExpr: '2' },
          { method: 'ally_rescue' },
        ],
      },
      appearance: { slot: 'restraints_waist', prose: 'strapped into a velvet-lined brass-buckled pony harness', imageTags: 'leather harness, body harness, pony play', showBeneath: true },
      narrative: { exposeTo: 'an', proseCue: 'Crisp leather harness straps cross the torso and waist, framing every breath and posture shift.', priority: 72 },
    },
    equine_hoof_mittens: {
      key: 'equine_hoof_mittens', name: 'Equine Hoof Mittens', kind: 'equipment', slot: 'hands', layerId: 'gear_and_bonds',
      summary: 'Sculpted hoof-shaped bondage mittens blocking weapon use and fine manipulation.',
      blocksCapabilities: ['weapon_use', 'two_handed', 'fine_manipulation', 'somatic_focus'],
      restraint: {
        zones: ['hands'],
        tightness: 2,
        maxTightness: 3,
        lock: { lockType: 'key', keyTags: ['iron_key', 'pony_key'], pickable: true },
        escapeMethods: [
          { method: 'struggle', checkId: 'escape_restraint', dcExpr: '14', costResource: 'stamina', costExpr: '2' },
          { method: 'slip', checkId: 'escape_restraint', dcExpr: '15', costResource: 'stamina', costExpr: '2' },
          { method: 'ally_rescue' },
        ],
      },
      appearance: { slot: 'hands', prose: 'hands locked inside sculpted equine hoof mittens', imageTags: 'hoof mittens, bondage mittens, pony play', occludesSlots: ['held_main', 'held_off'] },
      narrative: { exposeTo: 'an', proseCue: 'Hands are sealed helplessly inside rounded hoof mittens, making gripping weapons or clasps impossible.', priority: 84 },
    },
    dressage_pony_boots: {
      key: 'dressage_pony_boots', name: 'Dressage Pony Boots', kind: 'equipment', slot: 'footwear', layerId: 'clothing',
      summary: 'Tall laced heel-less pony boots (-1 evasion, -2 tempo, blocks sprint).',
      statMods: { evasion: -1, tempo: -2 },
      blocksCapabilities: ['sprint'],
      restraint: {
        zones: ['feet', 'ankles'],
        tightness: 1,
        maxTightness: 3,
        lock: { lockType: 'key', keyTags: ['iron_key', 'pony_key'], pickable: true },
        escapeMethods: [
          { method: 'slip', checkId: 'escape_restraint', dcExpr: '14', costResource: 'stamina', costExpr: '2' },
          { method: 'ally_rescue' },
        ],
      },
      appearance: { slot: 'footwear', prose: 'balanced in tall laced dressage pony boots', imageTags: 'pony boots, high heel boots, laced boots' },
      narrative: { exposeTo: 'an', proseCue: 'High arched dressage boots enforce a poised, high-stepping stride and prevent sprinting.', priority: 78 },
    },
    braided_mane_tail_plug: {
      key: 'braided_mane_tail_plug', name: 'Braided Mane Tail Plug', kind: 'equipment', slot: 'intimate_rear', layerId: 'skin_and_inserts',
      summary: 'Flowing equine tail plug: Static (cap 40), Trot Rhythm (+2/3m), Gallop Jolt (+12/18m).',
      appearance: {
        slot: 'intimate_rear',
        prose: 'wearing a gilded equine tail plug',
        imageTags: 'butt plug, horse tail',
        parts: [{ slot: 'tail', prose: 'a glossy braided horse tail swaying behind', imageTags: 'horse tail, braided tail', priority: 72 }],
      },
      modes: [
        { id: 'static', label: 'Static' },
        { id: 'trot_rhythm', label: 'Trot Rhythm', narrative: { exposeTo: 'an', proseCue: 'A gentle trotting buzz pulses quietly at the base of the braided tail.', modes: ['social', 'intimate'] } },
        { id: 'gallop_jolt', label: 'Gallop Jolt', narrative: { exposeTo: 'an', proseCue: 'Long quiet strides break suddenly into a heavy, breathless gallop surge.', modes: ['combat', 'social', 'intimate'] } },
      ],
      timers: [
        { id: 'static_tick', intervalMinutes: 5, repeating: true, activeModes: ['static'], actions: [{ op: 'delta_resource', target: 'self', resource: 'arousal', expr: '4', sourceTag: 'static_insert' }] },
        { id: 'trot_tick', intervalMinutes: 3, repeating: true, activeModes: ['trot_rhythm'], actions: [{ op: 'delta_resource', target: 'self', resource: 'arousal', expr: '2', sourceTag: 'active_toy_light_freq' }] },
        { id: 'gallop_tick', intervalMinutes: 18, repeating: true, activeModes: ['gallop_jolt'], actions: [{ op: 'delta_resource', target: 'self', resource: 'arousal', expr: '12', sourceTag: 'active_toy_rare_heavy' }, { op: 'prime_cue', textExpr: "'The tail plug erupts in a sudden galloping surge that buckles the knees.'" }] },
      ],
    },
    gilded_pony_chastity: {
      key: 'gilded_pony_chastity', name: 'Gilded Pony Chastity Belt', kind: 'equipment', slot: 'pelvis_gear', layerId: 'underlayer',
      summary: 'Lockable filigree chastity belt sized to pair with gilded pony tack.',
      restraint: {
        zones: ['hips', 'pelvis'],
        tightness: 2,
        maxTightness: 3,
        cutResistant: true,
        lock: { lockType: 'key', keyTags: ['chastity_key', 'pony_key'], pickable: true },
        escapeMethods: [
          { method: 'unlock' },
          { method: 'ally_rescue' },
        ],
      },
      appearance: { slot: 'pelvis_gear', prose: 'wearing a locked gilded chastity belt', imageTags: 'chastity belt, gold, locked', occludesSlots: ['intimate_front', 'intimate_rear', 'underwear_bottom'] },
      narrative: { exposeTo: 'an', proseCue: 'A locked gilded chastity belt holds intimate gear securely concealed beneath clothing.', priority: 74 },
    },
    // ---- Full Pet Play Gear Set ----
    velvet_pet_ears: {
      key: 'velvet_pet_ears', name: 'Velvet Pet Ears', kind: 'equipment', slot: 'ears_accessory', layerId: 'gear_and_bonds',
      summary: 'Soft ribbon-trimmed headband with expressive velvet pet ears (+1 magnetism).',
      statMods: { magnetism: 1 },
      appearance: { slot: 'ears_accessory', prose: 'wearing plush velvet pet ears', imageTags: 'animal ears, cat ears, headband, pet play' },
      narrative: { exposeTo: 'an', proseCue: 'Plush velvet pet ears tilt playfully with every motion, drawing lingering glances.', priority: 66 },
    },
    silver_bell_pet_collar: {
      key: 'silver_bell_pet_collar', name: 'Silver Bell Pet Collar', kind: 'equipment', slot: 'neck_restraint', layerId: 'gear_and_bonds',
      summary: 'Buckled velvet collar fitted with a clear-ringing silver bell.',
      appearance: { slot: 'neck_restraint', prose: 'wearing a buckled pet collar with a bright silver bell', imageTags: 'collar, bell, choker, pet play', showBeneath: true },
      narrative: { exposeTo: 'an', proseCue: 'A tiny silver bell at the throat chimes softly with every hurried step or shiver.', priority: 70 },
    },
    silk_pet_leash: {
      key: 'silk_pet_leash', name: 'Braided Silk Leash', kind: 'equipment', slot: 'neck_accessory', layerId: 'gear_and_bonds',
      summary: 'Supple silk tether clipped to a collar ring (blocks fleeing).',
      blocksCapabilities: ['flee'],
      restraint: {
        zones: ['neck'],
        tightness: 1,
        maxTightness: 3,
        escapeMethods: [
          { method: 'slip', checkId: 'escape_restraint', dcExpr: '12', costResource: 'stamina', costExpr: '1' },
          { method: 'cut', checkId: 'escape_restraint', dcExpr: '11', requiresCapabilities: ['fine_manipulation'] },
          { method: 'ally_rescue' },
        ],
      },
      appearance: { slot: 'neck_accessory', prose: 'linked to a braided silk leash', imageTags: 'leash, collar, pet play', showBeneath: true },
      narrative: { exposeTo: 'an', proseCue: 'A supple silk leash hangs from the collar ring, tethering escape attempts short.', priority: 80 },
    },
    padded_paw_mittens: {
      key: 'padded_paw_mittens', name: 'Padded Paw Mittens', kind: 'equipment', slot: 'hands', layerId: 'gear_and_bonds',
      summary: 'Plush lockable paw mittens blocking weapon use and fine manipulation.',
      blocksCapabilities: ['weapon_use', 'two_handed', 'fine_manipulation', 'somatic_focus'],
      restraint: {
        zones: ['hands'],
        tightness: 2,
        maxTightness: 3,
        lock: { lockType: 'key', keyTags: ['iron_key', 'pet_key'], pickable: true },
        escapeMethods: [
          { method: 'slip', checkId: 'escape_restraint', dcExpr: '14', costResource: 'stamina', costExpr: '2' },
          { method: 'ally_rescue' },
        ],
      },
      appearance: { slot: 'hands', prose: 'hands tucked inside plush padded paw mittens', imageTags: 'paw gloves, bondage mittens, pet play', occludesSlots: ['held_main', 'held_off'] },
      narrative: { exposeTo: 'an', proseCue: 'Thick padded paw mittens enclose every finger, rendering tools, blades, and buckles unusable.', priority: 84 },
    },
    fluffy_pet_tail_plug: {
      key: 'fluffy_pet_tail_plug', name: 'Fluffy Pet Tail Plug', kind: 'equipment', slot: 'intimate_rear', layerId: 'skin_and_inserts',
      summary: 'Plush swaying tail plug: Idle (cap 40), Wag Buzz (+2/3m), Good Pet Cap (edging cap 70).',
      appearance: {
        slot: 'intimate_rear',
        prose: 'wearing a fitted pet tail plug',
        imageTags: 'butt plug, fluffy tail',
        parts: [{ slot: 'tail', prose: 'a fluffy swaying pet tail', imageTags: 'fluffy tail, animal tail', priority: 72 }],
      },
      modes: [
        { id: 'idle', label: 'Idle (Static)' },
        { id: 'wag_buzz', label: 'Wag Buzz', narrative: { exposeTo: 'an', proseCue: 'A playful fluttering hum wags softly beneath the plush tail every few minutes.', modes: ['social', 'intimate'] } },
        { id: 'good_pet_cap', label: 'Good Pet Cap (70)', dotResource: { resource: 'arousal', perMinute: 2, maxTarget: 70, sourceTag: 'active_toy_edging' }, narrative: { exposeTo: 'an', proseCue: 'Holds tension sweetly just below 70%, humming warmly without pushing over the edge.', modes: ['social', 'intimate'] } },
      ],
      timers: [
        { id: 'idle_static', intervalMinutes: 5, repeating: true, activeModes: ['idle'], actions: [{ op: 'delta_resource', target: 'self', resource: 'arousal', expr: '4', sourceTag: 'static_insert' }] },
        { id: 'wag_tick', intervalMinutes: 3, repeating: true, activeModes: ['wag_buzz'], actions: [{ op: 'delta_resource', target: 'self', resource: 'arousal', expr: '2', sourceTag: 'active_toy_light_freq' }] },
      ],
    },
    kneeling_pet_anklets: {
      key: 'kneeling_pet_anklets', name: 'Belled Pet Anklets', kind: 'equipment', slot: 'ankles', layerId: 'gear_and_bonds',
      summary: 'Soft leather anklets lined with whisper-light chimes.',
      appearance: { slot: 'ankles', prose: 'wearing belled leather pet anklets', imageTags: 'ankle cuffs, bells, pet play', showBeneath: true },
      narrative: { exposeTo: 'an', proseCue: 'Delicate silver ankle chimes betray even the quietest shifting of weight.', priority: 68 },
    },
    // ---- Petsuits & Ponysuits ----
    shadowsilk_petsuit: {
      key: 'shadowsilk_petsuit', name: 'Shadowsilk Petsuit', kind: 'costume', slot: 'full_outfit', layerId: 'clothing',
      summary: 'Second-skin glossy shadowsilk petsuit (+1 evasion, +2 magnetism, -1 tempo).',
      statMods: { evasion: 1, magnetism: 2, tempo: -1 },
      appearance: { slot: 'full_outfit', prose: 'clad in a glossy second-skin shadowsilk petsuit', imageTags: 'bodysuit, latex, petsuit, pet play' },
      disheveledAppearance: { slot: 'full_outfit', prose: 'in a slightly unzipped glossy shadowsilk petsuit', imageTags: 'unzipped bodysuit, latex, disheveled' },
      shiftedAppearance: { slot: 'full_outfit', prose: 'in a partially peeled-back shadowsilk petsuit', imageTags: 'open bodysuit, exposed skin', showBeneath: true },
      narrative: { exposeTo: 'an', proseCue: 'Sleek shadowsilk clings to every contour with a faint rustle and cool shine.', priority: 72 },
    },
    hound_leather_petsuit: {
      key: 'hound_leather_petsuit', name: 'Bound Hound Petsuit', kind: 'costume', slot: 'full_enclosure', layerId: 'gear_and_bonds',
      summary: 'Strict buckled leather enclosure binding posture and limbs (-2 evasion, -3 tempo, blocks hands & sprint/flee).',
      statMods: { evasion: -2, tempo: -3 },
      blocksCapabilities: ['weapon_use', 'two_handed', 'fine_manipulation', 'somatic_focus', 'sprint', 'flee'],
      restraint: {
        zones: ['torso', 'arms', 'legs'],
        tightness: 3,
        maxTightness: 4,
        lock: { lockType: 'key', keyTags: ['iron_key', 'pet_key'], pickable: true },
        escapeMethods: [
          { method: 'struggle', checkId: 'escape_restraint', dcExpr: '17', costResource: 'stamina', costExpr: '3' },
          { method: 'ally_rescue' },
        ],
      },
      appearance: { slot: 'full_enclosure', prose: 'sealed tightly inside a buckled leather hound petsuit', imageTags: 'petsuit, strict bondage, leather bodysuit, pet play' },
      narrative: { exposeTo: 'an', proseCue: 'Buckled leather completely encloses arms and legs in a sleek, helpless pet silhouette.', priority: 90 },
    },
    velvet_ponysuit: {
      key: 'velvet_ponysuit', name: 'Gilded Velvet Ponysuit', kind: 'costume', slot: 'full_outfit', layerId: 'clothing',
      summary: 'Tailored velvet-and-patent show ponysuit (+2 magnetism, -1 tempo, blocks sprint).',
      statMods: { magnetism: 2, tempo: -1 },
      blocksCapabilities: ['sprint'],
      restraint: {
        zones: ['torso', 'legs'],
        tightness: 1,
        maxTightness: 3,
        lock: { lockType: 'key', keyTags: ['iron_key', 'pony_key'], pickable: true },
        escapeMethods: [
          { method: 'struggle', checkId: 'escape_restraint', dcExpr: '15', costResource: 'stamina', costExpr: '2' },
          { method: 'ally_rescue' },
        ],
      },
      appearance: { slot: 'full_outfit', prose: 'dressed in a glossy gilded velvet ponysuit', imageTags: 'pony play, bodysuit, glossy, harness' },
      narrative: { exposeTo: 'an', proseCue: 'A tight gilded ponysuit commands every glance while keeping movement measured and poised.', priority: 84 },
    },
    // ---- Equippable Ring, Dildo & Muzzle Gags ----
    polished_ring_gag: {
      key: 'polished_ring_gag', name: 'Polished O-Ring Gag', kind: 'equipment', slot: 'mouth_outer', layerId: 'gear_and_bonds',
      summary: 'Buckled polished steel ring gag holding the jaw open (blocks clear_speech & verbal_focus).',
      blocksCapabilities: ['clear_speech', 'verbal_focus'],
      restraint: {
        zones: ['mouth'],
        tightness: 1,
        maxTightness: 3,
        escapeMethods: [
          { method: 'slip', checkId: 'escape_restraint', dcExpr: '13', costResource: 'stamina', costExpr: '2' },
          { method: 'ally_rescue' },
        ],
      },
      appearance: { slot: 'mouth_outer', prose: 'wearing a buckled polished O-ring gag', imageTags: 'ring gag, gagged, open mouth' },
      narrative: { exposeTo: 'an', proseCue: 'A polished O-ring gag keeps the mouth parted wide; speech degrades to strained vowels.', priority: 85 },
    },
    sculpted_dildo_gag: {
      key: 'sculpted_dildo_gag', name: 'Sculpted Dildo Gag', kind: 'equipment', slot: 'mouth_outer', layerId: 'gear_and_bonds',
      summary: 'Deep buckled sculpted gag silencing speech completely (blocks speech, clear_speech & verbal_focus).',
      blocksCapabilities: ['speech', 'clear_speech', 'verbal_focus'],
      restraint: {
        zones: ['mouth'],
        tightness: 2,
        maxTightness: 3,
        escapeMethods: [
          { method: 'slip', checkId: 'escape_restraint', dcExpr: '15', costResource: 'stamina', costExpr: '2' },
          { method: 'ally_rescue' },
        ],
      },
      appearance: { slot: 'mouth_outer', prose: 'silenced behind a deep buckled sculpted gag', imageTags: 'dildo gag, gag, gagged' },
      narrative: { exposeTo: 'an', proseCue: 'A deep sculpted gag fills the mouth completely, leaving only breathless muffled hums.', priority: 88 },
    },
    pet_training_muzzle: {
      key: 'pet_training_muzzle', name: 'Velvet Pet Muzzle', kind: 'equipment', slot: 'mouth_outer', layerId: 'gear_and_bonds',
      summary: 'Strapped leather muzzle muffling words (blocks clear_speech & verbal_focus).',
      blocksCapabilities: ['clear_speech', 'verbal_focus'],
      restraint: {
        zones: ['mouth'],
        tightness: 1,
        maxTightness: 3,
        escapeMethods: [
          { method: 'slip', checkId: 'escape_restraint', dcExpr: '13', costResource: 'stamina', costExpr: '2' },
          { method: 'ally_rescue' },
        ],
      },
      appearance: { slot: 'mouth_outer', prose: 'wearing a strapped leather pet muzzle', imageTags: 'muzzle, leather straps, pet play' },
      narrative: { exposeTo: 'an', proseCue: 'A fitted leather muzzle softens every remark into hushed, obedient muffles.', priority: 84 },
    },
    // ---- Random Magical Items (Unique Stat & Prose Effects) ----
    amulet_of_transparent_hearts: {
      key: 'amulet_of_transparent_hearts', name: 'Amulet of Transparent Hearts', kind: 'equipment', slot: 'neck_accessory', layerId: 'gear_and_bonds',
      summary: 'T1 rose-quartz charm (+2 magnetism, -1 poise).',
      statMods: { magnetism: 2, poise: -1 },
      appearance: { slot: 'neck_accessory', prose: 'wearing a glowing rose-quartz heart amulet', imageTags: 'heart necklace, pink gem', showBeneath: true },
      narrative: { exposeTo: 'an', proseCue: 'The rose-quartz amulet warms gently against the chest, making lingering gazes harder to hide.', priority: 70 },
    },
    whisperstep_slippers: {
      key: 'whisperstep_slippers', name: 'Whisperstep Slippers', kind: 'equipment', slot: 'footwear', layerId: 'clothing',
      summary: 'T2 enchanted suede slippers (+2 evasion, +1 tempo).',
      statMods: { evasion: 2, tempo: 1 },
      appearance: { slot: 'footwear', prose: 'wearing soft silver-stitched whisperstep slippers', imageTags: 'slippers, fantasy shoes, glowing trim' },
      narrative: { exposeTo: 'an', proseCue: 'Every footstep lands in unnatural, velvet-soft silence.', priority: 66 },
    },
    cloak_of_lantern_moths: {
      key: 'cloak_of_lantern_moths', name: 'Cloak of Lantern Moths', kind: 'equipment', slot: 'outerwear', layerId: 'clothing',
      summary: 'T1 twilight cloak (+1 evasion, +1 magnetism).',
      statMods: { evasion: 1, magnetism: 1 },
      appearance: { slot: 'outerwear', prose: 'draped in a dusky cloak rimmed with golden moth-light', imageTags: 'dark cloak, glowing particles, fantasy cloak', showBeneath: true },
      narrative: { exposeTo: 'an', proseCue: 'Tiny golden motes like sleepy lantern moths drift lazily along the hem of the cloak.', priority: 68 },
    },
    signet_of_iron_decorum: {
      key: 'signet_of_iron_decorum', name: 'Signet of Iron Decorum', kind: 'equipment', slot: 'other', layerId: 'gear_and_bonds',
      summary: 'T2 cold iron ring (+2 poise, 1.5x faster arousal decay).',
      statMods: { poise: 2 },
      decayRateMult: { arousal: 1.5 },
      appearance: { slot: 'other', prose: 'wearing a stark cold-iron signet ring', imageTags: 'ring, iron ring' },
      narrative: { exposeTo: 'an', proseCue: 'A cool calm settles over the hand wearing the iron signet, steadying breath and poise.', priority: 68 },
    },
    chalice_of_velvet_truth: {
      key: 'chalice_of_velvet_truth', name: 'Chalice of Velvet Truth', kind: 'tool',
      summary: 'T2 silver goblet (1/rest: restores 1d6 composure and loosens spoken candor).',
      activeActions: [
        {
          id: 'sip',
          label: 'Sip (1d6 CMP)',
          charges: 1,
          chargeReset: 'rest',
          actions: [
            { op: 'delta_resource', target: 'self', resource: 'composure', expr: '1d6', sourceTag: 'velvet_truth' },
            { op: 'prime_cue', textExpr: "'A sip from the silver chalice steadies the nerves while nudging a dangerously honest truth to the tongue.'" },
          ],
        },
      ],
    },
    ribbon_of_untying: {
      key: 'ribbon_of_untying', name: 'Ribbon of Untying', kind: 'equipment', slot: 'held_off', layerId: 'gear_and_bonds',
      summary: 'T1 charmed silk ribbon (+1 pick/check bonus, counts as pick_tool; 1/rest knot-loosening pulse).',
      tags: ['pick_tool'],
      resultMod: 1,
      appearance: { slot: 'held_off', prose: 'wrapping a faintly shimmering silk ribbon around the wrist', imageTags: 'silk ribbon, glowing ribbon' },
      narrative: { exposeTo: 'an', proseCue: 'The silk ribbon twitches subtly whenever a locked clasp or knot lies within reach.', priority: 66 },
      activeActions: [
        {
          id: 'loosen',
          label: 'Coax Knot',
          charges: 1,
          chargeReset: 'rest',
          actions: [{ op: 'prime_cue', textExpr: "'The silk ribbon slips deftly beneath a nearby buckle, coaxing it a notch looser.'" }],
        },
      ],
    },
    emberglass_warming_brooch: {
      key: 'emberglass_warming_brooch', name: 'Emberglass Warming Brooch', kind: 'equipment', slot: 'neck_accessory', layerId: 'gear_and_bonds',
      summary: 'T1 hearth-amber brooch (+1 vigor).',
      statMods: { vigor: 1 },
      appearance: { slot: 'neck_accessory', prose: 'wearing a softly glowing amber emberglass brooch', imageTags: 'brooch, amber gem, warm glow', showBeneath: true },
      narrative: { exposeTo: 'an', proseCue: 'Gentle hearth-warmth radiates from the amber brooch, pushing back cold and fatigue.', priority: 64 },
    },
    moonspun_illusion_veil: {
      key: 'moonspun_illusion_veil', name: 'Moonspun Illusion Veil', kind: 'equipment', slot: 'face_cover', layerId: 'gear_and_bonds',
      summary: 'T2 shimmering silver veil with Subtle (+1 poise, +1 magnetism) and Radiant (+2 magnetism) modes.',
      appearance: { slot: 'face_cover', prose: 'wearing a gossamer moonspun illusion veil', imageTags: 'veil, sheer veil, silver veil', showBeneath: true },
      modes: [
        { id: 'subtle', label: 'Subtle Shimmer', statMods: { poise: 1, magnetism: 1 }, narrative: { exposeTo: 'an', proseCue: 'A demure shimmer drifts across the veil, softening expressions into enigmatic calm.', modes: ['social', 'intimate'] } },
        { id: 'radiant', label: 'Radiant Glamour', statMods: { magnetism: 2 }, appearance: { slot: 'aura', prose: 'haloed in soft moonlit glamour', imageTags: 'glowing, ethereal, moonlit' }, narrative: { exposeTo: 'an', proseCue: 'Moonlit radiance ripples across the veil, drawing every eye in the room.', modes: ['social', 'intimate'] } },
      ],
    },
    circlet_of_audacious_poise: {
      key: 'circlet_of_audacious_poise', name: 'Circlet of Audacious Poise', kind: 'equipment', slot: 'headwear', layerId: 'gear_and_bonds',
      summary: 'T2 gilded circlet (+2 allure, -1 wits).',
      statMods: { allure: 2, wits: -1 },
      appearance: { slot: 'headwear', prose: 'crowned by a slender gilded circlet', imageTags: 'circlet, gold headpiece, tiara', showBeneath: true },
      narrative: { exposeTo: 'an', proseCue: 'The gilded circlet invites bold, reckless charm at the expense of careful second thoughts.', priority: 68 },
    },
    phantom_feather_charm: {
      key: 'phantom_feather_charm', name: 'Phantom Feather Charm', kind: 'tool',
      summary: 'T1 mischievous relic (2/rest: summons a teasing spectral plume dealing +8 arousal and -4 composure).',
      activeActions: [
        {
          id: 'tease',
          label: 'Summon Plume',
          charges: 2,
          chargeReset: 'rest',
          actions: [
            { op: 'delta_resource', target: 'self', resource: 'arousal', expr: '8', sourceTag: 'phantom_feather' },
            { op: 'delta_resource', target: 'self', resource: 'composure', expr: '-4', sourceTag: 'phantom_feather' },
            { op: 'prime_cue', textExpr: "'A translucent spectral feather materializes briefly, brushing teasingly along sensitive skin before vanishing.'" },
          ],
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
    // ---- Additional Class Starter Gear ----
    sunlit_mace: {
      key: 'sunlit_mace', name: 'Sunlit Mace', kind: 'equipment', slot: 'held_main', layerId: 'gear_and_bonds',
      summary: 'T1 consecrated flanged mace (+1 hit, 1d6+1 + mod.might).',
      resultMod: 1,
      weapon: { damageExpr: '1d6 + 1 + mod.might', critDamageExpr: '2d6 + 1 + mod.might', damageResource: 'hp', damageType: 'bludgeoning', attackAttr: 'might', requiresCapability: 'weapon_use' },
      modes: [
        { id: 'stowed', label: 'Stowed' },
        { id: 'drawn', label: 'Drawn', appearance: { slot: 'held_main', prose: 'bearing a gleaming sunlit brass mace', imageTags: 'holding mace, golden weapon' } },
      ],
    },
    sanctuary_vestments: {
      key: 'sanctuary_vestments', name: 'Sanctuary Vestments', kind: 'costume', slot: 'full_outfit', layerId: 'clothing',
      summary: 'T1 consecrated clerical vestments (+1 evasion, +1 poise).',
      statMods: { evasion: 1, poise: 1 },
      appearance: { slot: 'full_outfit', prose: 'robed in white-and-gold sanctuary vestments', imageTags: 'cleric robe, priest vestments, white and gold' },
      disheveledAppearance: { slot: 'full_outfit', prose: 'wearing rumpled, askew sanctuary vestments', imageTags: 'disheveled robe, messy clothes' },
      shiftedAppearance: { slot: 'full_outfit', prose: 'wearing parted sanctuary vestments revealing underlayers', imageTags: 'open robe, exposed', showBeneath: true },
    },
    shadow_leathers: {
      key: 'shadow_leathers', name: 'Shadow-Stitched Leathers', kind: 'equipment', slot: 'torso_armor', layerId: 'armor',
      summary: 'T1 supple blackened rogue leathers (+2 evasion).',
      statMods: { evasion: 2 },
      appearance: { slot: 'torso_armor', prose: 'fitted in matte shadow-stitched leather armor', imageTags: 'black leather armor, rogue outfit' },
      damagedAppearance: { slot: 'torso_armor', prose: 'wearing torn, unbuckled leather armor', imageTags: 'damaged leather armor, torn clothes', showBeneath: true },
    },
    alchemist_bandolier: {
      key: 'alchemist_bandolier', name: "Alchemist's Bandolier", kind: 'equipment', slot: 'restraints_waist', layerId: 'gear_and_bonds',
      summary: 'T1 reagent sash (+1 tempo) with quick smelling-salts action.',
      statMods: { tempo: 1 },
      appearance: { slot: 'restraints_waist', prose: 'belted with a clinking alchemical reagent bandolier', imageTags: 'potion belt, bandolier, vials', showBeneath: true },
      activeActions: [
        {
          id: 'smelling_salts',
          label: 'Smelling Salts',
          charges: 2,
          chargeReset: 'rest',
          actions: [
            { op: 'delta_resource', target: 'self', resource: 'composure', expr: '1d6 + 2', sourceTag: 'alchemist_salts' },
            { op: 'prime_cue', textExpr: "'A sharp whiff of alchemical salts snaps focus back into crystalline clarity.'" },
          ],
        },
      ],
    },
    gilded_lute: {
      key: 'gilded_lute', name: 'Gilded Court Lute', kind: 'equipment', slot: 'held_main', layerId: 'gear_and_bonds',
      summary: 'T1 rosewood court lute (+1 magnetism) with soothing ballad action.',
      statMods: { magnetism: 1 },
      appearance: { slot: 'held_main', prose: 'cradling an inlaid rosewood court lute', imageTags: 'holding lute, musical instrument, bard' },
      activeActions: [
        {
          id: 'soothing_chord',
          label: 'Soothing Chord',
          charges: 2,
          chargeReset: 'rest',
          actions: [
            { op: 'delta_resource', target: 'self', resource: 'composure', expr: '1d6 + max(0, mod.allure)', sourceTag: 'gilded_lute' },
            { op: 'prime_cue', textExpr: "'A warm, resonant chord drifts across the room, steadying breath and softening wary eyes.'" },
          ],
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
    dawn_cleric: {
      key: 'dawn_cleric',
      label: 'Dawn Cleric',
      allowedRoles: ['pc', 'companion', 'npc'],
      primaryAttrs: ['resolve', 'vigor'],
      startingSkills: ['discipline', 'insight', 'persuasion'],
      startingItems: [
        { key: 'sunlit_mace', name: 'Sunlit Mace', slot: 'held_main', equipped: true },
        { key: 'sanctuary_vestments', name: 'Sanctuary Vestments', slot: 'full_outfit', layerId: 'clothing', equipped: true },
        { key: 'healing_draught', name: 'Healing Draught', equipped: false },
      ],
      features: [
        { level: 1, key: 'dawn_blessing', label: 'Dawn Blessing' },
        { level: 3, key: 'soothing_hymn', label: 'Soothing Hymn' },
        { level: 5, key: 'composure_shield', label: 'Composure Shield' },
        { level: 7, key: 'still_mind', label: 'Still Mind' },
      ],
    },
    shadow_rogue: {
      key: 'shadow_rogue',
      label: 'Shadow Rogue',
      allowedRoles: ['pc', 'companion', 'npc'],
      primaryAttrs: ['grace', 'wits'],
      startingSkills: ['stealth', 'thievery', 'acrobatics'],
      startingItems: [
        { key: 'iron_dagger', name: 'Iron Dagger', slot: 'held_main', equipped: true },
        { key: 'shadow_leathers', name: 'Shadow-Stitched Leathers', slot: 'torso_armor', layerId: 'armor', equipped: true },
        { key: 'lockpick_kit', name: 'Lockpick Kit', equipped: false },
      ],
      features: [
        { level: 1, key: 'cutpurse_feint', label: 'Cutpurse Feint' },
        { level: 3, key: 'smoke_slip', label: 'Smoke Slip' },
        { level: 5, key: 'slip_and_disarm', label: 'Slip & Disarm' },
        { level: 7, key: 'ghost_key', label: 'Ghost Key' },
      ],
    },
    runic_alchemist: {
      key: 'runic_alchemist',
      label: 'Runic Alchemist',
      allowedRoles: ['pc', 'companion', 'npc'],
      primaryAttrs: ['wits', 'vigor'],
      startingSkills: ['lore', 'endurance', 'perception'],
      startingItems: [
        { key: 'alchemist_bandolier', name: "Alchemist's Bandolier", slot: 'restraints_waist', layerId: 'gear_and_bonds', equipped: true },
        { key: 'brigandine_coat', name: 'Brigandine Coat', slot: 'torso_armor', layerId: 'armor', equipped: true },
        { key: 'dryad_pollen_vial', name: 'Clarified Dryad Balm', equipped: false },
        { key: 'ward_talisman', name: 'Runed Ward Talisman', equipped: false },
      ],
      features: [
        { level: 1, key: 'volatile_flask', label: 'Volatile Flask' },
        { level: 3, key: 'clarifying_tincture', label: 'Clarifying Tincture' },
        { level: 5, key: 'counter_signal', label: 'Counter-Signal' },
        { level: 7, key: 'mode_override', label: 'Mode Override' },
      ],
    },
    court_minstrel: {
      key: 'court_minstrel',
      label: 'Court Minstrel',
      allowedRoles: ['pc', 'companion', 'npc'],
      primaryAttrs: ['allure', 'resolve'],
      startingSkills: ['persuasion', 'seduction', 'insight'],
      startingItems: [
        { key: 'gilded_lute', name: 'Gilded Court Lute', slot: 'held_main', equipped: true },
        { key: 'silk_cape', name: 'Velvet Duelist Cape', slot: 'outerwear', layerId: 'clothing', equipped: true },
        { key: 'charm_fan', name: 'Silk Charm Fan', slot: 'held_off', equipped: true },
      ],
      features: [
        { level: 1, key: 'velvet_ballad', label: 'Velvet Ballad' },
        { level: 3, key: 'captivating_chorus', label: 'Captivating Chorus' },
        { level: 5, key: 'leverage_call', label: 'Leverage Call' },
        { level: 7, key: 'velvet_command', label: 'Velvet Command' },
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
      targeting: { mode: 'single', preferredList: 'enemy', blockedLists: ['self'] },
      activeActions: [
        {
          id: 'cast',
          label: 'Cast (1d8+Wits)',
          costResource: 'stamina',
          costExpr: '2',
          targeting: { mode: 'single', preferredList: 'enemy', blockedLists: ['self'] },
          actions: [
            { op: 'delta_resource', target: 'target', resource: 'hp', expr: '-(1d8 + max(0, mod.wits))', sourceTag: 'power:arcane_lance' },
            { op: 'prime_cue', textExpr: "self.name + ' hurls a crackling Arcane Lance at ' + target.name + '.'" },
          ],
        },
      ],
    },
    telekinetic_bind: {
      key: 'telekinetic_bind',
      name: 'Telekinetic Bind',
      summary: 'Project unseen bands to slow or pin an opponent from across the room.',
    },
    read_tells: {
      key: 'read_tells',
      name: 'Read Tells',
      summary: 'Spot micro-expressions and arcane tells before an opponent commits (+1 poise).',
      statMods: { poise: 1 },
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
    dawn_blessing: {
      key: 'dawn_blessing',
      name: 'Dawn Blessing',
      summary: 'Invoke warm sanctuary light to steady allies and guard resolve (+1 poise).',
      statMods: { poise: 1 },
      targeting: { mode: 'single', preferredList: 'ally', includeSelf: true },
      activeActions: [
        {
          id: 'cast',
          label: 'Heal (1d8+Rsv)',
          costResource: 'stamina',
          costExpr: '2',
          targeting: { mode: 'single', preferredList: 'ally', includeSelf: true },
          actions: [
            { op: 'delta_resource', target: 'target', resource: 'hp', expr: '1d8 + max(0, mod.resolve)', sourceTag: 'power:dawn_blessing' },
            { op: 'prime_cue', textExpr: "self.name + ' channels Dawn Blessing onto ' + target.name + '.'" },
          ],
        },
      ],
    },
    composure_shield: {
      key: 'composure_shield',
      name: 'Composure Shield',
      kind: 'technique',
      summary: '2 sta: restore 1d6 + mod.resolve composure to an ally (preferred targets only).',
      targeting: { mode: 'single', preferredList: 'ally', onlyPreferredTargets: true, includeSelf: true },
      activeActions: [
        {
          id: 'cast',
          label: 'Shield Ally (1d6+Rsv)',
          costResource: 'stamina',
          costExpr: '2',
          targeting: { mode: 'single', preferredList: 'ally', onlyPreferredTargets: true, includeSelf: true },
          actions: [
            { op: 'delta_resource', target: 'target', resource: 'composure', expr: '1d6 + max(0, mod.resolve)', sourceTag: 'power:composure_shield' },
            { op: 'prime_cue', textExpr: "self.name + ' steadies ' + target.name + ' with Composure Shield.'" },
          ],
        },
      ],
    },
    soothing_hymn: {
      key: 'soothing_hymn',
      name: 'Soothing Hymn',
      summary: 'Quietly chant a calming liturgy that cools rising heat (1.15x arousal decay).',
      decayRateMult: { arousal: 1.15 },
    },
    cutpurse_feint: {
      key: 'cutpurse_feint',
      name: 'Cutpurse Feint',
      summary: "Dart inside an opponent's reach to lift keys, unfasten buckles, or strike first (+1 tempo).",
      statMods: { tempo: 1 },
    },
    smoke_slip: {
      key: 'smoke_slip',
      name: 'Smoke Slip',
      summary: 'Vanish into shadows and alley corners with fluid evasiveness (+1 evasion).',
      statMods: { evasion: 1 },
    },
    volatile_flask: {
      key: 'volatile_flask',
      name: 'Volatile Flask',
      summary: 'Hurl tailored alchemical mixtures to rattle armor, footing, or concentration (+1 wits).',
      statMods: { wits: 1 },
    },
    clarifying_tincture: {
      key: 'clarifying_tincture',
      name: 'Clarifying Tincture',
      summary: 'Conditioned resistance to toxins, perfumes, and lingering mist (+15% composure recovery).',
      resourceGainMult: { composure: 1.15 },
    },
    velvet_ballad: {
      key: 'velvet_ballad',
      name: 'Velvet Ballad',
      summary: 'Weave witty verses and warm melodies that bend the mood of any hall (+1 magnetism).',
      statMods: { magnetism: 1 },
    },
    captivating_chorus: {
      key: 'captivating_chorus',
      name: 'Captivating Chorus',
      summary: 'Hold every gaze in the room with effortless poise (+1 social check die).',
      dieMod: 1,
      dieModWhen: "stage.mode == 'social'",
    },
    // ---- Achievement-Earned Combat Perks ----
    titan_breaker: {
      key: 'titan_breaker',
      name: 'Titan-Breaker',
      kind: 'technique',
      summary: 'Achievement Perk: +1 Force and +1 to combat checks against larger or boss foes.',
      statMods: { force: 1 },
    },
    untouchable_footwork: {
      key: 'untouchable_footwork',
      name: 'Untouchable Footwork',
      kind: 'technique',
      summary: 'Achievement Perk: +1 Evasion and +1 Tempo from razor-sharp duel instincts.',
      statMods: { evasion: 1, tempo: 1 },
    },
    aegis_of_grit: {
      key: 'aegis_of_grit',
      name: 'Aegis of Grit',
      kind: 'technique',
      summary: 'Achievement Perk: +1 Vigor and +1 Poise when holding the line under heavy fire.',
      statMods: { vigor: 1, poise: 1 },
    },
    spellbreaker_edge: {
      key: 'spellbreaker_edge',
      name: 'Spellbreaker Edge',
      kind: 'technique',
      summary: 'Achievement Perk: +1 Wits and +1 to combat rolls while Arcane-Warded or disrupting casters.',
      statMods: { wits: 1 },
      dieMod: 1,
      dieModWhen: "stage.mode == 'combat'",
    },
    pack_hunter_tempo: {
      key: 'pack_hunter_tempo',
      name: 'Pack-Hunter Tempo',
      kind: 'technique',
      summary: 'Achievement Perk: +2 Tempo and +10% combat XP mastery from fighting outnumbered.',
      statMods: { tempo: 2 },
      resourceGainMult: { xp: 1.1 },
    },
    // ---- Achievement-Earned Social Perks ----
    silver_envoy: {
      key: 'silver_envoy',
      name: 'Silver Envoy',
      kind: 'technique',
      summary: 'Achievement Perk: +1 Magnetism and +1 to Social checks.',
      statMods: { magnetism: 1 },
      dieMod: 1,
      dieModWhen: "stage.mode == 'social'",
    },
    gilded_broker: {
      key: 'gilded_broker',
      name: 'Gilded Broker',
      kind: 'technique',
      summary: 'Achievement Perk: +1 Wits and +1 Allure when leveraging guild coin and court contacts.',
      statMods: { wits: 1, allure: 1 },
    },
    velvet_alibi: {
      key: 'velvet_alibi',
      name: 'Velvet Alibi',
      kind: 'technique',
      summary: 'Achievement Perk: +2 Poise when deflecting court rumors, inspections, or scandal.',
      statMods: { poise: 2 },
    },
    oathbound_gravitas: {
      key: 'oathbound_gravitas',
      name: 'Oathbound Gravitas',
      kind: 'technique',
      summary: 'Achievement Perk: +1 Resolve and +1 Poise from keeping sworn high-stakes promises.',
      statMods: { resolve: 1, poise: 1 },
    },
    peacemaker_aura: {
      key: 'peacemaker_aura',
      name: 'Peacemaker Aura',
      kind: 'technique',
      summary: 'Achievement Perk: +1 Allure and +15% composure recovery through calm diplomacy.',
      statMods: { allure: 1 },
      resourceGainMult: { composure: 1.15 },
    },
    // ---- Achievement-Earned Lewd / Intimate Perks ----
    velvet_edge_mastery: {
      key: 'velvet_edge_mastery',
      name: 'Velvet Edge Mastery',
      kind: 'technique',
      summary: 'Achievement Perk: +1 Poise and 25% faster arousal cool-down when holding on the edge.',
      statMods: { poise: 1 },
      decayRateMult: { arousal: 1.25 },
    },
    show_pony_gait: {
      key: 'show_pony_gait',
      name: 'Show-Pony Gait',
      kind: 'technique',
      summary: 'Achievement Perk: +1 Grace and +1 Magnetism while moving with practiced poise in tack or heels.',
      statMods: { grace: 1, magnetism: 1 },
    },
    devoted_pet_charm: {
      key: 'devoted_pet_charm',
      name: 'Devoted Pet Charm',
      kind: 'technique',
      summary: 'Achievement Perk: +1 Allure and +1 to Intimate checks through disarming devotion.',
      statMods: { allure: 1 },
      dieMod: 1,
      dieModWhen: "stage.mode == 'intimate'",
    },
    silent_poise: {
      key: 'silent_poise',
      name: 'Silent Poise',
      kind: 'technique',
      summary: 'Achievement Perk: +1 Resolve and +1 Poise while gagged, collared, or concealing hidden toys.',
      statMods: { resolve: 1, poise: 1 },
    },
    crimson_stamina: {
      key: 'crimson_stamina',
      name: 'Crimson Stamina',
      kind: 'technique',
      summary: 'Achievement Perk: +1 Vigor and +1 Magnetism after enduring intense intimate marathons.',
      statMods: { vigor: 1, magnetism: 1 },
    },
    versatile_ambition: {
      key: 'versatile_ambition',
      name: 'Versatile Ambition',
      kind: 'technique',
      summary: 'Racial Trait (Human): +1 Tempo from adaptable mortal drive.',
      statMods: { tempo: 1 },
    },
    elven_trance: {
      key: 'elven_trance',
      name: 'Elven Trance',
      kind: 'technique',
      summary: 'Racial Trait (Elf): +1 Poise from serene meditative focus.',
      statMods: { poise: 1 },
    },
    bridge_of_worlds: {
      key: 'bridge_of_worlds',
      name: 'Bridge of Worlds',
      kind: 'technique',
      summary: 'Racial Trait (Half-Elf): +1 Magnetism from easy rapport across cultures.',
      statMods: { magnetism: 1 },
    },
    dwarven_resilience: {
      key: 'dwarven_resilience',
      name: 'Dwarven Resilience',
      kind: 'technique',
      summary: 'Racial Trait (Dwarf): +1 Evasion from stout stone-born grit.',
      statMods: { evasion: 1 },
    },
    infernal_allure: {
      key: 'infernal_allure',
      name: 'Infernal Allure',
      kind: 'technique',
      summary: 'Racial Trait (Tiefling): +1 Magnetism from smoldering fiend-blooded presence.',
      statMods: { magnetism: 1 },
    },
    keen_senses: {
      key: 'keen_senses',
      name: 'Keen Senses',
      kind: 'technique',
      summary: 'Racial Trait (Beastkin): +1 Tempo from sharp ears and hunter instincts.',
      statMods: { tempo: 1 },
    },
    draconic_presence: {
      key: 'draconic_presence',
      name: 'Draconic Presence',
      kind: 'technique',
      summary: 'Racial Trait (Dragon-Blooded): +1 Evasion from dense collarbone scales and regal bearing.',
      statMods: { evasion: 1 },
    },
    feline_poise: {
      key: 'feline_poise',
      name: 'Feline Poise',
      kind: 'technique',
      summary: 'Subspecies Trait (Cat-kin): +1 Tempo and +1 Poise from nimble catlike balance.',
      statMods: { tempo: 1, poise: 1 },
    },
    pack_instinct: {
      key: 'pack_instinct',
      name: 'Pack Instinct',
      kind: 'technique',
      summary: 'Subspecies Trait (Wolf-kin): +1 Evasion from fierce pack-hound tenacity.',
      statMods: { evasion: 1 },
    },
    vulpine_guile: {
      key: 'vulpine_guile',
      name: 'Vulpine Guile',
      kind: 'technique',
      summary: 'Subspecies Trait (Fox-kin): +1 Magnetism from clever, disarming charm.',
      statMods: { magnetism: 1 },
    },
    stag_grace: {
      key: 'stag_grace',
      name: 'Stag Grace',
      kind: 'technique',
      summary: 'Subspecies Trait (Deer-kin): +1 Poise from quiet woodland composure.',
      statMods: { poise: 1 },
    },
    ursine_might: {
      key: 'ursine_might',
      name: 'Ursine Might',
      kind: 'technique',
      summary: 'Subspecies Trait (Bear-kin): +1 Evasion from heavy frame and iron endurance.',
      statMods: { evasion: 1 },
    },
    arcane_poise: {
      key: 'arcane_poise',
      name: 'Arcane Poise',
      kind: 'technique',
      summary: 'Subspecies Trait (High Elf): +1 Poise from disciplined high-elven training.',
      statMods: { poise: 1 },
    },
    canopy_stride: {
      key: 'canopy_stride',
      name: 'Canopy Stride',
      kind: 'technique',
      summary: 'Subspecies Trait (Wood Elf): +1 Tempo from effortless forest footing.',
      statMods: { tempo: 1 },
    },
    lunar_glamour: {
      key: 'lunar_glamour',
      name: 'Lunar Glamour',
      kind: 'technique',
      summary: 'Subspecies Trait (Moon Elf): +1 Magnetism from pale moonlit mystique.',
      statMods: { magnetism: 1 },
    },
    stone_steadfast: {
      key: 'stone_steadfast',
      name: 'Stone Steadfast',
      kind: 'technique',
      summary: 'Subspecies Trait (Mountain Dwarf): +1 Evasion when holding the line.',
      statMods: { evasion: 1 },
    },
    iron_will: {
      key: 'iron_will',
      name: 'Iron Will',
      kind: 'technique',
      summary: 'Subspecies Trait (Deep Dwarf): +1 Poise against dread and pressure.',
      statMods: { poise: 1 },
    },
    velvet_whisper: {
      key: 'velvet_whisper',
      name: 'Velvet Whisper',
      kind: 'technique',
      summary: 'Subspecies Trait (Velvet-Born Tiefling): +1 Magnetism in intimate and social exchanges.',
      statMods: { magnetism: 1 },
    },
    ember_blood: {
      key: 'ember_blood',
      name: 'Ember Blood',
      kind: 'technique',
      summary: 'Subspecies Trait (Cinder-Born Tiefling): +1 Evasion from scorching resilience.',
      statMods: { evasion: 1 },
    },
    shade_slip: {
      key: 'shade_slip',
      name: 'Shade Slip',
      kind: 'technique',
      summary: 'Subspecies Trait (Gloom-Born Tiefling): +1 Tempo from darting shadow steps.',
      statMods: { tempo: 1 },
    },
    petal_charm: {
      key: 'petal_charm',
      name: 'Petal Charm',
      kind: 'technique',
      summary: 'Subspecies Trait (Seelie Bloom): +1 Magnetism from sunlit fae warmth.',
      statMods: { magnetism: 1 },
    },
    thorn_ward: {
      key: 'thorn_ward',
      name: 'Thorn Ward',
      kind: 'technique',
      summary: 'Subspecies Trait (Unseelie Briar): +1 Poise from cold briar detachment.',
      statMods: { poise: 1 },
    },
    cinder_scale: {
      key: 'cinder_scale',
      name: 'Cinder Scale',
      kind: 'technique',
      summary: 'Subspecies Trait (Crimson Scale): +1 Evasion from fiery scaled plating.',
      statMods: { evasion: 1 },
    },
    frost_ward: {
      key: 'frost_ward',
      name: 'Frost Ward',
      kind: 'technique',
      summary: 'Subspecies Trait (Silver Scale): +1 Poise from cool silver discipline.',
      statMods: { poise: 1 },
    },
    obsidian_hide: {
      key: 'obsidian_hide',
      name: 'Obsidian Hide',
      kind: 'technique',
      summary: 'Subspecies Trait (Obsidian Scale): +1 Evasion from dense volcanic scales.',
      statMods: { evasion: 1 },
    },
  },
  traits: {
    fey_step: {
      key: 'fey_step',
      name: 'Fey Step',
      summary: 'Slips through brief blinks of glamour, able to escape even when footing is hampered.',
      bypassCapabilities: ['flee'],
    },
    fleet_bound: {
      key: 'fleet_bound',
      name: 'Fleet Bound',
      summary: 'Explosive springing leap lets bunny-kin slip clear and flee even when snared.',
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
      criteria: 'Resolve a tense enchanted woodland or Briar Dryad encounter peacefully.',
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
      criteria: 'Turn a high-stakes noble court rumor or inspection to your advantage.',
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
    // ---- 10 Combat Achievements ----
    first_blood_blade: {
      key: 'first_blood_blade',
      title: 'First Blood Drawn',
      criteria: 'Defeat your first hostile foe in steel-to-steel combat.',
      aiEvaluated: true,
      modes: ['combat'],
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '50', sourceTag: 'achievement' },
        { op: 'delta_resource', target: 'self', resource: 'coin', expr: '40', sourceTag: 'achievement' },
      ],
    },
    unscathed_duelist: {
      key: 'unscathed_duelist',
      title: 'Unscathed Duelist',
      criteria: 'Win a formal or lethal duel without taking a single point of HP damage.',
      aiEvaluated: true,
      modes: ['combat'],
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '75', sourceTag: 'achievement' },
        { op: 'add_trait', target: 'self', trait: 'untouchable_footwork' },
        { op: 'prime_cue', textExpr: "'Effortless evasion locks into muscle memory — unlocked perk: Untouchable Footwork.'" },
      ],
    },
    giant_slayer: {
      key: 'giant_slayer',
      title: 'Giant-Slayer',
      criteria: 'Fell a Large, Huge, or Gargantuan monster in combat.',
      aiEvaluated: true,
      modes: ['combat'],
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '100', sourceTag: 'achievement' },
        { op: 'add_trait', target: 'self', trait: 'titan_breaker' },
        { op: 'prime_cue', textExpr: "'Toppling a towering foe steels your strike — unlocked perk: Titan-Breaker.'" },
      ],
    },
    iron_bulwark_stand: {
      key: 'iron_bulwark_stand',
      title: 'Iron Bulwark',
      criteria: 'Hold steady in combat while protected by an arcane ward with both HP and composure intact.',
      aiEvaluated: false,
      modes: ['combat'],
      when: "stage.mode == 'combat' && hasCondition('arcane_warded') && res.hp > 0 && res.composure > 0",
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '60', sourceTag: 'achievement' },
        { op: 'add_trait', target: 'self', trait: 'aegis_of_grit' },
        { op: 'prime_cue', textExpr: "'Warded stance fuses with raw stubbornness — unlocked perk: Aegis of Grit.'" },
      ],
    },
    arcane_spellbreaker: {
      key: 'arcane_spellbreaker',
      title: 'Spellbreaker',
      criteria: 'Disrupt an enemy caster, fae illusionist, or arcane construct before they finish a major technique.',
      aiEvaluated: true,
      modes: ['combat'],
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '85', sourceTag: 'achievement' },
        { op: 'add_trait', target: 'self', trait: 'spellbreaker_edge' },
        { op: 'prime_cue', textExpr: "'Instinctive timing cuts cleanly through enemy wards — unlocked perk: Spellbreaker Edge.'" },
      ],
    },
    pack_breaker: {
      key: 'pack_breaker',
      title: 'Pack-Breaker',
      criteria: 'Prevail in a fight against three or more foes at once.',
      aiEvaluated: true,
      modes: ['combat'],
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '90', sourceTag: 'achievement' },
        { op: 'add_trait', target: 'self', trait: 'pack_hunter_tempo' },
        { op: 'prime_cue', textExpr: "'Fighting outnumbered sharpens rhythm and speed — unlocked perk: Pack-Hunter Tempo.'" },
      ],
    },
    disarming_riposte: {
      key: 'disarming_riposte',
      title: 'Disarming Riposte',
      criteria: 'Turn an enemy miss into a decisive counterattack, disarm, or pin.',
      aiEvaluated: true,
      modes: ['combat'],
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '65', sourceTag: 'achievement' },
        { op: 'delta_resource', target: 'self', resource: 'favor', expr: '1', sourceTag: 'achievement' },
      ],
    },
    mire_and_web_survivor: {
      key: 'mire_and_web_survivor',
      title: 'Through Mire and Web',
      criteria: 'Keep fighting on your feet despite being entangled in silk webbing or slime residue.',
      aiEvaluated: false,
      modes: ['combat'],
      when: "stage.mode == 'combat' && (hasCondition('webbed') || hasCondition('slime_coated')) && res.hp > 0",
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '55', sourceTag: 'achievement' },
        { op: 'delta_resource', target: 'self', resource: 'coin', expr: '50', sourceTag: 'achievement' },
      ],
    },
    underdog_triumph: {
      key: 'underdog_triumph',
      title: "Underdog's Triumph",
      criteria: 'Overcome an Elite or Boss opponent of a higher tier than your own.',
      aiEvaluated: true,
      modes: ['combat'],
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '125', sourceTag: 'achievement' },
        { op: 'delta_resource', target: 'self', resource: 'favor', expr: '2', sourceTag: 'achievement' },
      ],
    },
    apex_vanquisher: {
      key: 'apex_vanquisher',
      title: 'Apex Vanquisher',
      criteria: 'Vanquish a Tier 4 apex monster (Dragon, Phoenix, Kraken, Manticore, or Archfiend) in battle.',
      aiEvaluated: true,
      modes: ['combat'],
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '180', sourceTag: 'achievement' },
        { op: 'delta_resource', target: 'self', resource: 'favor', expr: '3', sourceTag: 'achievement' },
        { op: 'delta_resource', target: 'self', resource: 'coin', expr: '500', sourceTag: 'achievement' },
      ],
    },
    // ---- 10 Social Achievements ----
    silver_tongued_envoy: {
      key: 'silver_tongued_envoy',
      title: 'Silver-Tongued Envoy',
      criteria: 'Broker a truce, alliance, or major concession between rival factions using pure persuasion.',
      aiEvaluated: true,
      modes: ['social'],
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '75', sourceTag: 'achievement' },
        { op: 'add_trait', target: 'self', trait: 'silver_envoy' },
        { op: 'prime_cue', textExpr: "'Diplomacy flows effortlessly from every word — unlocked perk: Silver Envoy.'" },
      ],
    },
    tavern_favorite: {
      key: 'tavern_favorite',
      title: 'Toast of the Tavern',
      criteria: 'Win over a tavern crowd or local regulars through wit, song, stories, or generous rounds.',
      aiEvaluated: true,
      modes: ['social'],
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '50', sourceTag: 'achievement' },
        { op: 'delta_resource', target: 'self', resource: 'favor', expr: '1', sourceTag: 'achievement' },
        { op: 'delta_resource', target: 'self', resource: 'coin', expr: '50', sourceTag: 'achievement' },
      ],
    },
    guild_broker: {
      key: 'guild_broker',
      title: 'Gilded Broker',
      criteria: 'Close a profitable guild, merchant, or black-market bargain significantly in your favor.',
      aiEvaluated: true,
      modes: ['social'],
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '65', sourceTag: 'achievement' },
        { op: 'delta_resource', target: 'self', resource: 'coin', expr: '100', sourceTag: 'achievement' },
        { op: 'add_trait', target: 'self', trait: 'gilded_broker' },
        { op: 'prime_cue', textExpr: "'Sharp instinct for leverage and coin settles in — unlocked perk: Gilded Broker.'" },
      ],
    },
    scandal_deflector: {
      key: 'scandal_deflector',
      title: 'Teflon of the Court',
      criteria: 'Survive a noble inspection, rumor ambush, or public accusation without losing standing.',
      aiEvaluated: true,
      modes: ['social'],
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '80', sourceTag: 'achievement' },
        { op: 'add_trait', target: 'self', trait: 'velvet_alibi' },
        { op: 'prime_cue', textExpr: "'Every rumor slides harmlessly past your composure — unlocked perk: Velvet Alibi.'" },
      ],
    },
    oathkeeper_noble: {
      key: 'oathkeeper_noble',
      title: 'Sworn Oathkeeper',
      criteria: 'Uphold a costly vow or fae bargain to the letter and earn lasting respect.',
      aiEvaluated: true,
      modes: ['social'],
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '85', sourceTag: 'achievement' },
        { op: 'delta_resource', target: 'self', resource: 'favor', expr: '2', sourceTag: 'achievement' },
        { op: 'add_trait', target: 'self', trait: 'oathbound_gravitas' },
        { op: 'prime_cue', textExpr: "'Your word carries unmistakable weight — unlocked perk: Oathbound Gravitas.'" },
      ],
    },
    diplomat_of_peace: {
      key: 'diplomat_of_peace',
      title: 'Voice of Calm',
      criteria: 'De-escalate a drawn-steel confrontation into peaceful conversation before blood is spilled.',
      aiEvaluated: true,
      modes: ['social', 'combat'],
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '70', sourceTag: 'achievement' },
        { op: 'add_trait', target: 'self', trait: 'peacemaker_aura' },
        { op: 'prime_cue', textExpr: "'Steady presence lowers raised blades — unlocked perk: Peacemaker Aura.'" },
      ],
    },
    secret_confidant: {
      key: 'secret_confidant',
      title: 'Keeper of Whispers',
      criteria: "Earn a guarded NPC's deep trust and uncover a secret they hide from the court or guild.",
      aiEvaluated: true,
      modes: ['social'],
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '60', sourceTag: 'achievement' },
        { op: 'delta_resource', target: 'self', resource: 'favor', expr: '2', sourceTag: 'achievement' },
      ],
    },
    mask_of_high_society: {
      key: 'mask_of_high_society',
      title: 'Mask of High Society',
      criteria: 'Hold immaculate courtly poise inside a noble court.',
      aiEvaluated: false,
      modes: ['social'],
      when: "stage.mode == 'social' && stage.fields.realmRegion == 'Noble Court' && res.composure >= floor(resMax.composure * 0.75)",
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '55', sourceTag: 'achievement' },
        { op: 'delta_resource', target: 'self', resource: 'favor', expr: '1', sourceTag: 'achievement' },
      ],
    },
    blackmail_turnabout: {
      key: 'blackmail_turnabout',
      title: 'Velvet Turnabout',
      criteria: 'Flip an attempted shakedown, bribe, or blackmail attempt back onto the schemer.',
      aiEvaluated: true,
      modes: ['social'],
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '90', sourceTag: 'achievement' },
        { op: 'delta_resource', target: 'self', resource: 'favor', expr: '2', sourceTag: 'achievement' },
        { op: 'delta_resource', target: 'self', resource: 'coin', expr: '150', sourceTag: 'achievement' },
      ],
    },
    patron_of_the_realm: {
      key: 'patron_of_the_realm',
      title: 'Patron of the Realm',
      criteria: "Accumulate 5 or more Favor across the realm's courts, guilds, and groves.",
      aiEvaluated: false,
      modes: ['social'],
      when: "stage.mode == 'social' && res.favor >= 5",
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '120', sourceTag: 'achievement' },
        { op: 'delta_resource', target: 'self', resource: 'coin', expr: '250', sourceTag: 'achievement' },
      ],
    },
    // ---- 10 Lewd / Intimate Achievements ----
    edging_virtuoso: {
      key: 'edging_virtuoso',
      title: 'Edging Virtuoso',
      criteria: "Hold steady right on the razor's edge (75–99 arousal) while keeping composure above zero.",
      aiEvaluated: false,
      modes: ['intimate'],
      when: "stage.mode == 'intimate' && res.arousal >= 75 && res.arousal < 100 && res.composure > 0",
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '75', sourceTag: 'achievement' },
        { op: 'add_trait', target: 'self', trait: 'velvet_edge_mastery' },
        { op: 'prime_cue', textExpr: "'Breathless restraint becomes second nature — unlocked perk: Velvet Edge Mastery.'" },
      ],
    },
    dressage_showpiece: {
      key: 'dressage_showpiece',
      title: 'Gilded Show-Pony',
      criteria: 'Parade or perform a poised dressage routine while fitted in fantasy pony tack or a ponysuit.',
      aiEvaluated: true,
      modes: ['intimate', 'social'],
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '80', sourceTag: 'achievement' },
        { op: 'add_trait', target: 'self', trait: 'show_pony_gait' },
        { op: 'prime_cue', textExpr: "'High-stepping poise shines in full harness — unlocked perk: Show-Pony Gait.'" },
      ],
    },
    obedient_pet: {
      key: 'obedient_pet',
      title: 'Devoted Pet',
      criteria: 'Play out a full scene embracing enchanted pet-play gear or a petsuit with endearing devotion.',
      aiEvaluated: true,
      modes: ['intimate', 'social'],
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '75', sourceTag: 'achievement' },
        { op: 'add_trait', target: 'self', trait: 'devoted_pet_charm' },
        { op: 'prime_cue', textExpr: "'Playful devotion wins effortless warmth — unlocked perk: Devoted Pet Charm.'" },
      ],
    },
    silent_endurance: {
      key: 'silent_endurance',
      title: 'Hushed Endurance',
      criteria: 'Navigate a tense or heated scene while silenced by a ring gag, dildo gag, bit-gag, or muzzle without losing grace.',
      aiEvaluated: true,
      modes: ['intimate', 'social'],
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '80', sourceTag: 'achievement' },
        { op: 'add_trait', target: 'self', trait: 'silent_poise' },
        { op: 'prime_cue', textExpr: "'Stillness speaks louder than words — unlocked perk: Silent Poise.'" },
      ],
    },
    crimson_encore: {
      key: 'crimson_encore',
      title: 'Crimson Encore',
      criteria: 'Endure two or more climax cycles in a single intimate encounter and keep going.',
      aiEvaluated: false,
      modes: ['intimate'],
      when: "stage.mode == 'intimate' && res.climax_count >= 2",
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '95', sourceTag: 'achievement' },
        { op: 'add_trait', target: 'self', trait: 'crimson_stamina' },
        { op: 'prime_cue', textExpr: "'Endurance outlasts every breathless peak — unlocked perk: Crimson Stamina.'" },
      ],
    },
    thunder_endured: {
      key: 'thunder_endured',
      title: 'Eye of the Thunderstone',
      criteria: 'Ride out the sudden surges of an active reactive vibrating toy without giving away your composure.',
      aiEvaluated: true,
      modes: ['intimate', 'social', 'combat'],
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '65', sourceTag: 'achievement' },
        { op: 'delta_resource', target: 'self', resource: 'favor', expr: '1', sourceTag: 'achievement' },
      ],
    },
    mist_and_silk: {
      key: 'mist_and_silk',
      title: 'Intoxicating Bloom',
      criteria: 'Weather the rising heat of aphrodisiac mist past 40 arousal.',
      aiEvaluated: false,
      modes: ['intimate', 'combat', 'social'],
      when: "hasCondition('aphrodisiac_mist') && res.arousal >= 40",
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '55', sourceTag: 'achievement' },
        { op: 'delta_resource', target: 'self', resource: 'coin', expr: '60', sourceTag: 'achievement' },
      ],
    },
    collar_claimed: {
      key: 'collar_claimed',
      title: 'Claimed by the Collar',
      criteria: 'Enter an intimate scene wearing a siren collar, bell collar, or bonded collar.',
      aiEvaluated: false,
      modes: ['intimate'],
      when: "hasEquippedSlot('neck_restraint') && stage.mode == 'intimate'",
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '60', sourceTag: 'achievement' },
        { op: 'delta_resource', target: 'self', resource: 'favor', expr: '1', sourceTag: 'achievement' },
      ],
    },
    public_poise_secret: {
      key: 'public_poise_secret',
      title: 'Secret Beneath the Silk',
      criteria: 'Keep up polite conversation in a public or semi-private venue while wearing an active intimate insert at 35+ arousal.',
      aiEvaluated: false,
      modes: ['social', 'intimate'],
      when: "stage.mode == 'social' && stage.fields.privacyLevel != 'private' && res.arousal >= 35 && hasEquippedSlot('intimate_rear')",
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '85', sourceTag: 'achievement' },
        { op: 'delta_resource', target: 'self', resource: 'favor', expr: '2', sourceTag: 'achievement' },
      ],
    },
    velvet_surrender: {
      key: 'velvet_surrender',
      title: 'Velvet Surrender',
      criteria: 'Yield gracefully to a charismatic rival, fiend, fae noble, or partner in a consensual sensual grapple or wager.',
      aiEvaluated: true,
      modes: ['intimate', 'combat'],
      exposeTitleInMemory: true,
      onUnlock: [
        { op: 'delta_resource', target: 'self', resource: 'xp', expr: '70', sourceTag: 'achievement' },
        { op: 'delta_resource', target: 'self', resource: 'favor', expr: '1', sourceTag: 'achievement' },
        { op: 'delta_resource', target: 'self', resource: 'coin', expr: '75', sourceTag: 'achievement' },
      ],
    },
  },
  tables: FANTASY_TABLES,
  stage: {
    label: 'Scene',
    defaultName: 'Crossroads Tavern',
    worldWeatherTableId: 'fantasy_weather',
    memoryTemplate:
      '{{stage.head}} ({{stage.fields.realmRegion | Settled Lands}}): {{stage.fields.venueType | public setting}} — {{stage.fields.privacyLevel | semi-private}}; {{stage.fields.dressCode | casual}} attire.',
    fields: [
      {
        key: 'realmRegion',
        label: 'Region',
        kind: 'enum',
        options: ['Settled Lands', 'Frontier Wilds', 'Enchanted Woods', 'Arcane Sanctum', 'Noble Court', 'Subterranean Ruins'],
        defaultValue: 'Settled Lands',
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
        stageOverrides: { realmRegion: 'Settled Lands', venueType: 'public_venue', privacyLevel: 'semi_private', dressCode: 'casual' },
        spawnPresetIds: ['velvet_duelist_t2'],
        primedCue: 'In the Crossroads Tavern, a smiling Velvet Duelist draws attention toward {{actor.name}} with a glittering wager.',
        openingPrompt: 'Set the hearthlit tavern scene, weather outside the shutters, and the Velvet Duelist\'s playful yet pointed opening challenge.',
      },
      {
        id: 'border_patrol',
        label: 'Frontier Trail Ambush',
        summary: 'Footsteps snap along the Mistwood Trail as a back-alley cutpurse steps into view with drawn steel.',
        sceneMode: 'combat',
        stageName: 'Mistwood Trail',
        stageOverrides: { realmRegion: 'Frontier Wilds', venueType: 'wilds', privacyLevel: 'private', dressCode: 'any' },
        spawnPresetIds: ['cutpurse_t0'],
        startTurns: true,
        primedCue: 'Along the Mistwood Trail, a cutpurse steps from the trees confronting {{actor.name}}.',
        openingPrompt: 'Describe the misty forest trail and the tense standoff as steel gleams ahead, leaving the first move to the player.',
      },
      {
        id: 'gilded_court_parlor',
        label: 'Noble Parlor',
        summary: 'Behind heavy velvet drapes in a quiet noble manor, candlelight warms an intimate private parlor.',
        sceneMode: 'intimate',
        stageName: 'Velvet Salon',
        stageOverrides: { realmRegion: 'Noble Court', venueType: 'private_room', privacyLevel: 'private', dressCode: 'formal' },
        primedCue: 'Lanterns glow softly in the Velvet Salon as silk curtains seal out the corridor.',
        openingPrompt: 'Open inside the gilded private salon with hushed courtly intrigue, silk, candlelight, and simmering anticipation.',
      },
      {
        id: 'sylvan_grove_shrine',
        label: 'Enchanted Woodland Shrine',
        summary: 'Blossoms drift across a moonlit mossy clearing where a watchful Briar Dryad bars the ancient shrine path.',
        sceneMode: 'social',
        stageName: 'Moonlit Briar Shrine',
        stageOverrides: { realmRegion: 'Enchanted Woods', venueType: 'wilds', privacyLevel: 'semi_private', dressCode: 'any', lighting: 'dim' },
        spawnPresetIds: ['briar_dryad_t1'],
        primedCue: 'Blossoms drift across the Moonlit Briar Shrine as a watchful Briar Dryad steps from the thorns to size up {{actor.name}}.',
        openingPrompt: 'Open at the moonlit woodland shrine with drifting pollen, rustling briars, and the Briar Dryad challenging the traveler to explain their trespass or strike a bargain.',
      },
      {
        id: 'arcane_spire_archive',
        label: 'Arcane Archive Inspection',
        summary: 'Blue ward-lanterns hum at an arcane archive gate as a stern watchman demands credentials and inspects your gear.',
        sceneMode: 'social',
        stageName: 'Hall of Seals',
        stageOverrides: { realmRegion: 'Arcane Sanctum', venueType: 'high_society', privacyLevel: 'semi_private', dressCode: 'formal', lighting: 'bright' },
        spawnPresetIds: ['watchman_t1'],
        primedCue: 'Beneath humming blue ward-lanterns in the Hall of Seals, a sharp-eyed watchman steps forward to inspect {{actor.name}}.',
        openingPrompt: 'Set the scene inside a vaulted arcane archive entrance with glowing seals, hushed scholars, and a watchman conducting an awkward, pointed inspection.',
      },
      {
        id: 'under_crypt_delve',
        label: 'Torchlight Crypt Delve',
        summary: 'Torchlight flickers over wet flagstones beneath the capital as a goblin pilferer and a translucent mire slime block the reliquary arch.',
        sceneMode: 'combat',
        stageName: 'Sunken Reliquary',
        stageOverrides: { realmRegion: 'Subterranean Ruins', venueType: 'hostile_zone', privacyLevel: 'private', dressCode: 'any', lighting: 'dim' },
        spawnPresetIds: ['goblin_pilferer_t0', 'mire_slime_t0'],
        startTurns: true,
        primedCue: 'In the damp torchlight of the Sunken Reliquary, a grinning Goblin Pilferer and an oozing Mire Slime close in on {{actor.name}}.',
        openingPrompt: 'Open deep in the subterranean crypt as torchlight catches wet stone, a darting goblin blade, and a quivering mire slime blocking the passage, leaving the first tactical move to the player.',
      },
      {
        id: 'alraune_conservatory',
        label: 'Glasshouse of Nectar',
        summary: 'Warm floral mist curls beneath vaulted glass panes where a languid Nectar Alraune waits amidst velvet cushions and blooming vines.',
        sceneMode: 'intimate',
        stageName: 'Gilded Conservatory',
        stageOverrides: { realmRegion: 'Noble Court', venueType: 'private_room', privacyLevel: 'private', dressCode: 'risque', lighting: 'dim' },
        spawnPresetIds: ['nectar_alraune_t1'],
        primedCue: 'Sweet mist warms the Gilded Conservatory as a languid Nectar Alraune unfurls among velvet cushions and beckons {{actor.name}} closer.',
        openingPrompt: 'Open inside the candlelit glass conservatory filled with intoxicating floral mist, warm humidity, and the playful, unhurried allure of the Nectar Alraune.',
      },
      {
        id: 'pony_paddock_showcase',
        label: 'Gilded Pony Tack (Test)',
        summary: 'Testing scenario: start equipped in full gilded fantasy pony tack (ponysuit, bridle, bit-gag, harness, hoof mittens, boots, tail plug, and chastity belt).',
        sceneMode: 'intimate',
        stageName: 'Gilded Dressage Ring',
        stageOverrides: { realmRegion: 'Noble Court', venueType: 'private_room', privacyLevel: 'private', dressCode: 'risque', lighting: 'bright' },
        onStart: [
          { op: 'grant_item', target: 'self', itemKey: 'velvet_ponysuit', equip: true },
          { op: 'grant_item', target: 'self', itemKey: 'gilded_pony_bridle', equip: true },
          { op: 'grant_item', target: 'self', itemKey: 'runed_pony_bit_gag', equip: true, lock: true },
          { op: 'grant_item', target: 'self', itemKey: 'velvet_pony_harness', equip: true },
          { op: 'grant_item', target: 'self', itemKey: 'equine_hoof_mittens', equip: true },
          { op: 'grant_item', target: 'self', itemKey: 'dressage_pony_boots', equip: true },
          { op: 'grant_item', target: 'self', itemKey: 'braided_mane_tail_plug', equip: true },
          { op: 'grant_item', target: 'self', itemKey: 'gilded_pony_chastity', equip: true, lock: true },
        ],
        primedCue: '{{actor.name}} stands outfitted in full gilded fantasy pony tack inside the sunlit dressage ring.',
        openingPrompt: 'Open inside a polished private dressage ring with bright lanterns gleaming off velvet, brass buckles, and full gilded pony tack.',
      },
      {
        id: 'simple_bondage_trial',
        label: 'Simple Bondage (Test)',
        summary: 'Testing scenario: start bound in simple restraints (iron cuffs, ball gag, blindfold) with a belled collar and silk leash.',
        sceneMode: 'intimate',
        stageName: 'Candlelit Velvet Chamber',
        stageOverrides: { realmRegion: 'Noble Court', venueType: 'private_room', privacyLevel: 'private', dressCode: 'casual', lighting: 'dim' },
        onStart: [
          { op: 'apply_restraint', target: 'self', restraintKey: 'iron_watch_cuffs' },
          { op: 'apply_restraint', target: 'self', restraintKey: 'ball_gag' },
          { op: 'apply_restraint', target: 'self', restraintKey: 'blindfold' },
          { op: 'grant_item', target: 'self', itemKey: 'silver_bell_pet_collar', equip: true },
          { op: 'grant_item', target: 'self', itemKey: 'silk_pet_leash', equip: true },
        ],
        primedCue: '{{actor.name}} waits in the candlelit velvet chamber bound in iron cuffs, a ball gag, and a blindfold, wearing a belled collar and silk leash.',
        openingPrompt: 'Open inside a hushed candlelit velvet chamber emphasizing sound, leather, steel cuffs, the chime of a collar bell, and the weight of sensory deprivation.',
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
          traitsKey: 'traits',
          appearanceSlot: 'species',
        },
      },
      {
        key: 'subspecies',
        label: 'Subspecies',
        tableByAxis: {
          axisKey: 'species',
          tables: {
            beastkin: 'fantasy_subspecies_beastkin',
            elf: 'fantasy_subspecies_elf',
            dwarf: 'fantasy_subspecies_dwarf',
            tiefling: 'fantasy_subspecies_tiefling',
            fae_touched: 'fantasy_subspecies_fae_touched',
            dragonkin: 'fantasy_subspecies_dragonkin',
          },
        },
        appliesToRoles: ['pc', 'companion', 'npc'],
        effects: {
          attrDeltas: ['might', 'grace', 'vigor', 'wits', 'resolve', 'allure'],
          traitsKey: 'traits',
          appearanceSlot: 'species',
        },
      },
    ],
    presets: [
      { id: 'cutpurse_t0', label: 'Cutpurse (Lv.1)', role: 'npc', level: 1, age: 22, axisValues: { roleTemplate: 'standard', species: 'human', susceptibility: 'standard' }, grantItems: ['iron_dagger'] },
      { id: 'mire_slime_t0', label: 'Mire Slime (Lv.2)', role: 'creature', level: 2, axisValues: { roleTemplate: 'minion', apexAge: 'none', size: 'medium', susceptibility: 'immune' } },
      { id: 'watchman_t1', label: 'Watchman (Lv.4)', role: 'npc', level: 4, age: 34, axisValues: { roleTemplate: 'standard', species: 'human', susceptibility: 'standard' }, grantItems: ['watch_baton', 'brigandine_coat'] },
      { id: 'briar_dryad_t1', label: 'Briar Dryad (Lv.5)', role: 'creature', level: 5, axisValues: { roleTemplate: 'standard', apexAge: 'none', size: 'medium', susceptibility: 'vulnerable' }, grantItems: ['living_vine_sash'] },
      { id: 'velvet_duelist_t2', label: 'Velvet Duelist (Lv.7)', role: 'npc', level: 7, age: 28, archetype: 'blade_dancer', axisValues: { roleTemplate: 'elite', species: 'human', susceptibility: 'standard' }, grantItems: ['duelist_rapier', 'silk_mail_doublet', 'silk_cape'] },
      { id: 'abyssal_dragon_t4', label: 'Abyssal Dragon (Lv.19)', role: 'creature', level: 19, axisValues: { roleTemplate: 'boss', apexAge: 'ancient', size: 'gargantuan', susceptibility: 'imperious' }, spawnEpithets: ['Abyss-Born', 'Cinder-Crowned', 'Obsidian', 'Ruin-Mawed', 'Void-Scaled', 'Ash-Winged'] },
      { id: 'goblin_pilferer_t0', label: 'Goblin Pilferer (Lv.1)', role: 'creature', level: 1, axisValues: { roleTemplate: 'minion', apexAge: 'none', size: 'small', susceptibility: 'standard' }, grantItems: ['iron_dagger'] },
      { id: 'velvet_mimic_t0', label: 'Velvet Chest Mimic (Lv.3)', role: 'creature', level: 3, axisValues: { roleTemplate: 'standard', apexAge: 'none', size: 'medium', susceptibility: 'immune' } },
      { id: 'gale_harpy_t1', label: 'Gale-Crest Harpy (Lv.4)', role: 'creature', level: 4, axisValues: { roleTemplate: 'standard', apexAge: 'none', size: 'medium', susceptibility: 'vulnerable' } },
      { id: 'nectar_alraune_t1', label: 'Nectar Alraune (Lv.6)', role: 'creature', level: 6, axisValues: { roleTemplate: 'elite', apexAge: 'none', size: 'medium', susceptibility: 'vulnerable' }, grantItems: ['living_vine_sash'] },
      { id: 'gilded_lamia_t2', label: 'Gilded Coil Lamia (Lv.7)', role: 'creature', level: 7, axisValues: { roleTemplate: 'elite', apexAge: 'none', size: 'large', susceptibility: 'standard' }, grantItems: ['silk_cape'] },
      { id: 'labyrinth_minotaur_t2', label: 'Labyrinth Minotaur (Lv.9)', role: 'creature', level: 9, axisValues: { roleTemplate: 'elite', apexAge: 'young', size: 'large', susceptibility: 'stoic' }, grantItems: ['runic_halberd'] },
      { id: 'runic_brass_golem_t3', label: 'Runic Brass Golem (Lv.12)', role: 'creature', level: 12, axisValues: { roleTemplate: 'boss', apexAge: 'none', size: 'large', susceptibility: 'immune' } },
      { id: 'unseelie_regent_t3', label: 'Unseelie Briar Regent (Lv.15)', role: 'creature', level: 15, axisValues: { roleTemplate: 'boss', apexAge: 'none', size: 'medium', susceptibility: 'imperious' }, grantItems: ['duelist_rapier', 'sovereign_mantle'] },
      { id: 'ember_phoenix_t4', label: 'Sovereign Ember Phoenix (Lv.17)', role: 'creature', level: 17, axisValues: { roleTemplate: 'boss', apexAge: 'none', size: 'huge', susceptibility: 'imperious' } },
      { id: 'eclipse_archfiend_t4', label: 'Velvet Eclipse Archfiend (Lv.20)', role: 'creature', level: 20, axisValues: { roleTemplate: 'boss', apexAge: 'none', size: 'large', susceptibility: 'imperious' }, grantItems: ['sovereign_scepter', 'sovereign_mantle'] },
    ],
    nameTablesByRole: {
      pc: 'fantasy_names',
      companion: 'fantasy_names',
      npc: 'fantasy_names',
      creature: 'fantasy_creature_names',
    },
    nameKeyAxes: ['species', 'gender'],
    nameTablesByKey: {
      'human:female': 'fantasy_names_human_female',
      'human:male': 'fantasy_names_human_male',
      'human:androgynous': 'fantasy_names_human_androgynous',
      'elf:female': 'fantasy_names_elf_female',
      'elf:male': 'fantasy_names_elf_male',
      'elf:androgynous': 'fantasy_names_elf_androgynous',
      'half_elf:female': 'fantasy_names_half_elf_female',
      'half_elf:male': 'fantasy_names_half_elf_male',
      'half_elf:androgynous': 'fantasy_names_half_elf_androgynous',
      'dwarf:female': 'fantasy_names_dwarf_female',
      'dwarf:male': 'fantasy_names_dwarf_male',
      'dwarf:androgynous': 'fantasy_names_dwarf_androgynous',
      'tiefling:female': 'fantasy_names_tiefling_female',
      'tiefling:male': 'fantasy_names_tiefling_male',
      'tiefling:androgynous': 'fantasy_names_tiefling_androgynous',
      'beastkin:female': 'fantasy_names_beastkin_female',
      'beastkin:male': 'fantasy_names_beastkin_male',
      'beastkin:androgynous': 'fantasy_names_beastkin_androgynous',
      'fae_touched:female': 'fantasy_names_fae_touched_female',
      'fae_touched:male': 'fantasy_names_fae_touched_male',
      'fae_touched:androgynous': 'fantasy_names_fae_touched_androgynous',
      'dragonkin:female': 'fantasy_names_dragonkin_female',
      'dragonkin:male': 'fantasy_names_dragonkin_male',
      'dragonkin:androgynous': 'fantasy_names_dragonkin_androgynous',
    },
    spawnEpithetsByType: {
      dragon: ['Cinder-Crowned', 'Ashen', 'Obsidian', 'Storm-Winged', 'Gilded', 'Abyss-Born', 'Ember-Scaled', 'Ruin-Mawed'],
      slime: ['Caustic', 'Iridescent', 'Translucent', 'Oozing', 'Mire-Born', 'Glistening', 'Quivering'],
      dryad: ['Thorn-Crowned', 'Bramble-Veiled', 'Moss-Draped', 'Blossom-Laced', 'Heartwood', 'Night-Blooming'],
      human: ['Scarred', 'Sly', 'Velvet-Tongued', 'Weathered', 'Sharp-Eyed', 'Lanky', 'Broad', 'Quick'],
      elf: ['Silver-Eyed', 'Lithe', 'Gilded', 'Keen-Sighted', 'Moonlit', 'Poised'],
      goblin: ['Sneering', 'Nimble', 'Patchwork', 'Grinning', 'Coin-Eyed', 'Twitchy'],
      harpy: ['Gale-Crest', 'Talon-Sharp', 'Wind-Borne', 'Siren-Voiced', 'Plumed', 'Cliff-Born'],
      alraune: ['Nectar-Sweet', 'Petal-Draped', 'Dew-Slick', 'Vine-Coiled', 'Velvet-Bloomed'],
      lamia: ['Gold-Scaled', 'Sun-Coiled', 'Silk-Fanged', 'Sinuous', 'Amber-Eyed'],
      kitsune: ['Moonlit', 'Foxfire', 'Three-Tailed', 'Silk-Masked', 'Sly-Smiling'],
      minotaur: ['Labyrinth-Born', 'Brass-Horned', 'Thunder-Hooved', 'Vault-Sworn', 'Iron-Shouldered'],
      vampire: ['Crimson-Eyed', 'Velvet-Caped', 'Pale-Fanged', 'Moon-Drunk', 'Silk-Gloved'],
      golem: ['Runic', 'Clockwork', 'Brass-Plated', 'Seal-Bound', 'Thunder-Fisted'],
      siren: ['Pearl-Draped', 'Tide-Sung', 'Sea-Crowned', 'Brine-Kissed', 'Choral'],
      fey: ['Unseelie', 'Frost-Crowned', 'Briar-Throned', 'Glamour-Veiled', 'Oath-Bound'],
      phoenix: ['Solar-Plumed', 'Ember-Crowned', 'Ashen-Born', 'Radiant', 'Cinder-Winged'],
      kraken: ['Abyssal', 'Trench-Born', 'Brine-Mawed', 'Ink-Veiled', 'Titan-Tentacled'],
      fiend: ['Eclipse-Crowned', 'Brimstone', 'Contract-Bound', 'Velvet-Horned', 'Abyss-Sworn'],
    },
    aiPromptHint:
      'High-fantasy Tri-State character. Choose a fitting fantasy species (human, elf, half_elf, dwarf, tiefling, beastkin, fae_touched, dragonkin), matching subspecies when applicable (e.g., cat_kin/wolf_kin/bunny_kin/fox_kin/deer_kin/bear_kin for beastkin; high_elf/wood_elf/moon_elf for elf), gender (female, male, androgynous), exact integer age (life stage & size derive automatically from age + species), and class (knight_errant, arcanist, blade_dancer, sylvan_warden, dawn_cleric, shadow_rogue, runic_alchemist, court_minstrel).',
    aiExample: {
      name: 'Saelis',
      role: 'npc',
      level: 5,
      age: 115,
      archetype: 'blade_dancer',
      axisValues: { roleTemplate: 'elite', gender: 'female', species: 'elf', subspecies: 'high_elf', susceptibility: 'standard' },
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
  aiTurnActions: [
    {
      id: 'ai_dawn_blessing',
      label: 'Dawn Blessing',
      kind: 'power',
      powerKey: 'dawn_blessing',
      powerActionId: 'cast',
      targetWhen: 'res.hp > 0 && res.hp < actor.resMax.hp',
      weightExpr: '4',
    },
    {
      id: 'ai_arcane_lance',
      label: 'Arcane Lance',
      kind: 'power',
      powerKey: 'arcane_lance',
      powerActionId: 'cast',
      targetWhen: 'res.hp > 0',
      weightExpr: '3',
    },
  ],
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
- **8 Fantasy Classes:** Knight-Errant, Arcanist, Blade-Dancer, Sylvan Warden, Dawn Cleric, Shadow Rogue, Runic Alchemist, Court Minstrel.
- **7 Fantasy Starting Scenarios:** Crossroads Tavern Wager, Frontier Trail Ambush, Noble Parlor, Enchanted Woodland Shrine, Arcane Archive Inspection, Torchlight Crypt Delve, and Glasshouse of Nectar.
- **Expanded Tiered Items & Curios (T0–T4):** Weapons, armor/attire with GarmentState support, reactive vibrating toys (rare/strong, light/frequent, erratic, edging-cap, rapid-warmup, combat-triggered, fluster-triggered), full fantasy pony-gear & pet-play sets, petsuits & ponysuits, ring/dildo/muzzle gags, 10 random magical curios, and consumables.
- **6 Fantasy Restraints & 5 Fantasy Conditions:** Hemp rope, iron watchman cuffs, snaring vines, runic manacles, arachne cocoon, crystal keepsake bind; Aphrodisiac Mist, Glamour-Charmed, Webbed, Slime-Coated, Arcane-Warded.
- **36 Achievements & 15 Special Perks:** 6 starter achievements plus 30 expanded achievements (10 Combat, 10 Social, 10 Lewd / Intimate) rewarding XP, Coin, Favor, and 15 unlockable special perks.
- **30 Bestiary Enemies (Lv. 1–20) & Encounter Tables:** Lv.1 Back-Alley Cutpurse and Goblin Pilferer through Lv.19 Abyssal Dragon and Lv.20 Velvet Eclipse Archfiend, plus Wilds, City, and Noble Court encounters, loot trinkets, and weather.
`;

const FANTASY_BESTIARY_MD = `# Tri-State Fantasy — Bestiary (Lv. 1–20, 30 Entries)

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
| 11 | Goblin Pilferer | Monster | S · T0 · Lv.1 | Minion | Standard | 30 |
| 12 | Briar Pixie | Monster | T · T0 · Lv.2 | Minion | Vulnerable | 45 |
| 13 | Trap-Slinger Kobold | Monster | S · T0 · Lv.3 | Standard | Standard | 60 |
| 14 | Velvet Chest Mimic | Monster | M · T0 · Lv.3 | Standard | Immune (Mindless) | 65 |
| 15 | Gale-Crest Harpy | Monster | M · T1 · Lv.4 | Standard | Vulnerable | 80 |
| 16 | Shadowfang Dire Wolf | Monster | L · T1 · Lv.5 | Standard | Immune (Mindless) | 100 |
| 17 | Nectar Alraune | Monster | M · T1 · Lv.6 | Elite | Vulnerable | 125 |
| 18 | Spire Gargoyle | Monster | M · T1 · Lv.6 | Standard | Stoic | 120 |
| 19 | Gilded Coil Lamia | Monster | L · T2 · Lv.7 | Elite | Standard | 155 |
| 20 | Three-Tailed Kitsune | Monster | M · T2 · Lv.8 | Elite | Standard | 185 |
| 21 | Labyrinth Minotaur | Monster | L · T2 · Lv.9 | Elite | Stoic | 210 |
| 22 | Velvet-Court Vampire | Monster | M · T2 · Lv.10 | Elite | Stoic | 240 |
| 23 | Ashen Dullahan | Monster | L · T3 · Lv.11 | Elite | Stoic | 290 |
| 24 | Runic Brass Golem | Monster | L · T3 · Lv.12 | Boss | Immune (Mindless) | 320 |
| 25 | Tide-Song Siren Matriarch | Monster | M · T3 · Lv.14 | Boss | Standard | 400 |
| 26 | Unseelie Briar Regent | Monster | M · T3 · Lv.15 | Boss | Imperious | 450 |
| 27 | Obsidian Storm Manticore | Monster | H · T4 · Lv.16 | Boss | Stoic | 520 |
| 28 | Sovereign Ember Phoenix | Monster | H · T4 · Lv.17 | Boss | Imperious | 600 |
| 29 | Abyssal Trench Kraken | Monster | G · T4 · Lv.18 | Boss | Immune (Mindless) | 680 |
| 30 | Velvet Eclipse Archfiend | Monster | L · T4 · Lv.20 | Boss | Imperious | 900 |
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
    'Reference summary of the 30 Lv.1–20 fantasy bestiary enemies.'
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
