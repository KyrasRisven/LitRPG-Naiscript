# Tri-State LitRPG: Fantasy — Lorebook Data Reference

> **ID:** `tri_state_fantasy` · **Version:** `v1.0.19` · **Schema:** `v24` · **Extends:** `tri_state_core`
> High-fantasy setting expansion extending tri_state_core with 8 playable lineages, 8 fantasy classes, 7 fantasy starting scenarios, expanded tiered weapons/attire/relics/intimate items, fantasy restraints, 5 fantasy conditions, 31 powers/perks, 2 traits, 36 achievements (Combat, Social, and Intimate/Lewd), realm regions, 30 bestiary enemies across Lv. 1–20, and encounter/loot/weather tables.
> *Auto-generated from `lorebooks/tri_state_fantasy.lorebook` via `scripts/build_tri_state_fantasy_lorebook.mjs`. Do not edit by hand — rebuild the lorebook to update.*

## Table of Contents

- [Scene Modes & Stage Fields](#scene-modes-stage-fields)
- [Conditions](#conditions)
- [Equipment Layers, Slot Groups & Wear Model](#equipment-layers-slot-groups-wear-model)
- [Items Catalog (60)](#items-catalog-60)
- [Restraints Catalog (9)](#restraints-catalog-9)
- [Roles, Core Paths, Powers & Traits](#roles-core-paths-powers-traits)
- [Achievements (36)](#achievements-36)
- [Scaling & Reference Tables (40)](#scaling-reference-tables-40)
- [Hooks, Observer Routing & Context Summary](#hooks-observer-routing-context-summary)

---

## Scene Modes & Stage Fields

### Stage Fields

| Key | Label | Kind | Default | Options |
| --- | --- | :---: | :---: | --- |
| `realmRegion` | Region | `enum` | `Settled Lands` | `Settled Lands`, `Frontier Wilds`, `Enchanted Woods`, `Arcane Sanctum`, `Noble Court`, `Subterranean Ruins` |

---

## Conditions

| Key | Label | Stacking | Mods / Die | Blocks Capabilities | Opposes / Precedence | Tick Effect | Narrative Cue |
| --- | --- | :---: | --- | --- | --- | --- | --- |
| `aphrodisiac_mist` | Aphrodisiac Mist | `refresh` | — | — | — | every 1m: +1 arousal | Sweet, lingering floral mist warms the skin and quickens every breath. |
| `glamour_charmed` | Glamour-Charmed | `non_stacking` | poise -2 | — | — | — | Enchanted glamour fogs judgment, softening resistance to velvet words and gazes. |
| `webbed` | Webbed | `refresh` | evasion -2, tempo -3 | `sprint`, `flee` | — | — | Tangled in glossy silk webbing that drags heavily at footing and balance. |
| `slime_coated` | Slime-Coated | `refresh` | evasion -1 | — | — | — | Slick translucent gel clings to boots and fabric, making movement slippery. |
| `arcane_warded` | Arcane-Warded | `refresh` | evasion +1, poise +1 | — | — | — | A faint shimmer of protective ward runes steadies stance and focus. |

---

## Equipment Layers, Slot Groups & Wear Model

### Slot Groups

| ID | Label | Slots | Summary When Intact |
| --- | --- | --- | --- |
| `fantasy_pony_tack` | Fantasy Pony Tack | `headwear`, `mouth_outer`, `restraints_waist`, `hands`, `footwear`, `intimate_rear`, `pelvis_gear` | dressed in full gilded fantasy pony tack |
| `fantasy_pet_kit` | Fantasy Pet Kit | `ears_accessory`, `neck_restraint`, `hands`, `intimate_rear`, `ankles` | wearing full enchanted pet-play gear |


---

## Items Catalog (60)

| Key | Name | Kind | Slot / Layer | Mods & Blocks | Modes / Timers / Actives | Summary |
| --- | --- | :---: | --- | --- | --- | --- |
| `iron_dagger` | Iron Dagger | `equipment` | `held_main` (`gear_and_bonds`) | — | Modes: `sheathed`, `drawn` | T0 light finesse blade (1d6 + mod.grace). |
| `watch_baton` | Watchman Baton | `equipment` | `held_main` (`gear_and_bonds`) | hit +1 | Modes: `stowed`, `drawn` | T1 subdual club (+1 hit, favored by city watch). |
| `oathblade` | Oathblade | `equipment` | `held_main` (`gear_and_bonds`) | hit +1 | Modes: `sheathed`, `drawn` | T1 knightly longsword (+1 hit, versatile 1d8+1 + derived.force). |
| `thorn_bow` | Thornwood Bow | `equipment` | `held_main` (`gear_and_bonds`) | hit +1 | Modes: `slung`, `drawn` | T1 woodland recurve bow (+1 hit, light finesse ranged). |
| `duelist_rapier` | Velvet Duelist Rapier | `equipment` | `held_main` (`gear_and_bonds`) | hit +2 | Modes: `sheathed`, `drawn` | T2 enchanted rapier (+2 hit, 1d8+2 + mod.grace). |
| `runic_staff` | Runic Arcanist Staff | `equipment` | `held_main` (`gear_and_bonds`) | hit +2 | Modes: `stowed`, `channeled` | T2 arcane focus (+2 hit, tactical/spell strikes). |
| `runic_halberd` | Inquisitor Runic Halberd | `equipment` | `held_main` (`gear_and_bonds`) | hit +3 | Modes: `stowed`, `drawn` | T3 heavy polearm (+3 hit, 2d10+3 + derived.force, heavy garment wear). |
| `sovereign_scepter` | Velvet Sovereign Scepter | `equipment` | `held_main` (`gear_and_bonds`) | poise +1; hit +4 | Actives: `glamour_pulse` | T4 courtly relic focus (+4 hit, exerts glamour pressure). |
| `brigandine_coat` | Brigandine Coat | `equipment` | `torso_armor` (`armor`) | evasion +2 | — | T1 studded watch/knight coat (+2 evasion). |
| `silk_mail_doublet` | Silk-Mail Doublet | `equipment` | `torso_armor` (`armor`) | evasion +2, poise +1 | — | T2 supple duelist armor (+2 evasion, +1 poise). |
| `scholar_robe` | Arcanist Scholar Robe | `costume` | `full_outfit` (`clothing`) | poise +1 | — | T1 rune-trimmed robe (+1 poise). |
| `ranger_cloak` | Sylvan Ranger Cloak | `equipment` | `outerwear` (`clothing`) | evasion +1 | — | T1 woodland mantle (+1 evasion). |
| `silk_cape` | Velvet Duelist Cape | `equipment` | `outerwear` (`clothing`) | magnetism +1 | — | T2 dramatic shoulder cape (+1 magnetism). |
| `gossamer_bodysuit` | Gossamer Silk Bodysuit | `equipment` | `underwear_bottom` (`underlayer`) | evasion +2, poise +1 | — | T3 sheer spider-silk weave (+2 evasion, +1 poise, translucent). |
| `sovereign_mantle` | Mantle of the Velvet Court | `equipment` | `outerwear` (`armor`) | evasion +3, poise +2 | — | T4 arcane noble mantle (+3 evasion, +2 poise). |
| `living_vine_sash` | Living Vine Sash | `equipment` | `restraints_waist` (`gear_and_bonds`) | poise +1 | — | T1 supple floral sash that coils around the waist (+1 poise). |
| `siren_collar` | Enchanted Siren Collar | `equipment` | `neck_restraint` (`gear_and_bonds`) | — | Modes: `dormant`, `whisper` (+1/m arousal), `command` (+2/m arousal) | T2 courtly collar with Dormant, Whisper (+1/min), and Command (+2/min, -1 poise) modes. |
| `runic_crystal_plug` | Runic Crystal Insert | `equipment` | `intimate_front` (`skin_and_inserts`) | — | Modes: `idle`, `warm` (+1.5/m arousal), `pulsing` (+2.5/m arousal), `edging_cap` (+2/m arousal), `rapid_warmup` (+undefined/m arousal); Timers: `idle_static` (q5m [idle]), `pulse_burst` (q10m [pulsing]) | T3 arcane crystal insert: Idle (static soft cap 40), Warm (+1.5/min), Pulsing (+2.5/min + 10/10m), Edging Cap (80), and Rapid Warmup. |
| `thunderstone_orb` | Thunderstone Pulse Orb | `equipment` | `intimate_front` (`skin_and_inserts`) | — | Modes: `dormant`, `rare_thunder`, `erratic_storm`, `combat_strike`; Timers: `dormant_static` (q5m [dormant]), `rare_thunder_pulse` (q25m [rare_thunder]), `erratic_storm_pulse` (+undefinedm [erratic_storm]) | T2 storm-charged insert: Dormant (cap 40), Rare Thunder (+16 every 25m), Erratic Storm (1d10+10m), Combat Strike (+8 on attack). |
| `faerie_flutter_bead` | Faerie-Wing Flutter Bead | `equipment` | `intimate_front` (`skin_and_inserts`) | — | Modes: `dormant`, `light_flutter`, `edging_veil` (+2/m arousal), `quick_kindle` (+undefined/m arousal); Timers: `dormant_static` (q5m [dormant]), `light_flutter_tick` (q2m [light_flutter]) | T1 delicate charm bead: Dormant (cap 40), Light Flutter (+2/2m), Edging Veil (max 75), Quick Kindle (fast low-arousal warmup). |
| `battle_hymn_plug` | Battle-Hymn War Plug | `equipment` | `intimate_rear` (`skin_and_inserts`) | — | Modes: `dormant`, `vanguard_pulse`, `punish_miss`, `warm_hold` (+undefined/m arousal); Timers: `dormant_static` (q5m [dormant]) | T3 warrior relic: Dormant (cap 40), Vanguard Pulse (+1 force, +6 on attack), Punish Miss (+10 on miss/fail), Warm Hold (cap 55). |
| `teasing_siren_clamps` | Whispering Siren Clamps | `equipment` | `chest_under` (`skin_and_inserts`) | — | Modes: `static`, `gentle_tease`, `edging_lock` (+2/m arousal), `fluster_surge` (+4/m arousal); Timers: `static_tick` (q5m [static]), `gentle_tease_tick` (q3m [gentle_tease]) | T2 delicate enchanted clamps: Static (cap 40), Gentle Tease (+2/3m), Edging Lock (max 80), Fluster Surge (fires only when flustered). |
| `gilded_pony_bridle` | Gilded Pony Bridle | `equipment` | `headwear` (`gear_and_bonds`) | evasion -1 | — | Ornate leather bridle with narrow gilded blinkers (-1 evasion). |
| `runed_pony_bit_gag` | Runed Pony Bit-Gag | `equipment` | `mouth_outer` (`gear_and_bonds`) | blocks: `clear_speech`, `verbal_focus` | — | Strapped steel-and-gold bit-gag that slurs speech and blocks spell incantations. |
| `velvet_pony_harness` | Velvet Pony Harness | `equipment` | `restraints_waist` (`gear_and_bonds`) | magnetism +1 | — | Fitted brass-buckled leather body harness (+1 magnetism). |
| `equine_hoof_mittens` | Equine Hoof Mittens | `equipment` | `hands` (`gear_and_bonds`) | blocks: `weapon_use`, `two_handed`, `fine_manipulation`, `somatic_focus` | — | Sculpted hoof-shaped bondage mittens blocking weapon use and fine manipulation. |
| `dressage_pony_boots` | Dressage Pony Boots | `equipment` | `footwear` (`clothing`) | evasion -1, tempo -2; blocks: `sprint` | — | Tall laced heel-less pony boots (-1 evasion, -2 tempo, blocks sprint). |
| `braided_mane_tail_plug` | Braided Mane Tail Plug | `equipment` | `intimate_rear` (`skin_and_inserts`) | — | Modes: `static`, `trot_rhythm`, `gallop_jolt`; Timers: `static_tick` (q5m [static]), `trot_tick` (q3m [trot_rhythm]), `gallop_tick` (q18m [gallop_jolt]) | Flowing equine tail plug: Static (cap 40), Trot Rhythm (+2/3m), Gallop Jolt (+12/18m). |
| `gilded_pony_chastity` | Gilded Pony Chastity Belt | `equipment` | `pelvis_gear` (`underlayer`) | locked | — | Locked filigree chastity belt sized to pair with gilded pony tack. |
| `velvet_pet_ears` | Velvet Pet Ears | `equipment` | `ears_accessory` (`gear_and_bonds`) | magnetism +1 | — | Soft ribbon-trimmed headband with expressive velvet pet ears (+1 magnetism). |
| `silver_bell_pet_collar` | Silver Bell Pet Collar | `equipment` | `neck_restraint` (`gear_and_bonds`) | — | — | Buckled velvet collar fitted with a clear-ringing silver bell. |
| `silk_pet_leash` | Braided Silk Leash | `equipment` | `neck_accessory` (`gear_and_bonds`) | blocks: `flee` | — | Supple silk tether clipped to a collar ring (blocks fleeing). |
| `padded_paw_mittens` | Padded Paw Mittens | `equipment` | `hands` (`gear_and_bonds`) | blocks: `weapon_use`, `two_handed`, `fine_manipulation`, `somatic_focus` | — | Plush lockable paw mittens blocking weapon use and fine manipulation. |
| `fluffy_pet_tail_plug` | Fluffy Pet Tail Plug | `equipment` | `intimate_rear` (`skin_and_inserts`) | — | Modes: `idle`, `wag_buzz`, `good_pet_cap` (+2/m arousal); Timers: `idle_static` (q5m [idle]), `wag_tick` (q3m [wag_buzz]) | Plush swaying tail plug: Idle (cap 40), Wag Buzz (+2/3m), Good Pet Cap (edging cap 70). |
| `kneeling_pet_anklets` | Belled Pet Anklets | `equipment` | `ankles` (`gear_and_bonds`) | — | — | Soft leather anklets lined with whisper-light chimes. |
| `shadowsilk_petsuit` | Shadowsilk Petsuit | `costume` | `full_outfit` (`clothing`) | evasion +1, magnetism +2, tempo -1 | — | Second-skin glossy shadowsilk petsuit (+1 evasion, +2 magnetism, -1 tempo). |
| `hound_leather_petsuit` | Bound Hound Petsuit | `costume` | `full_enclosure` (`gear_and_bonds`) | evasion -2, tempo -3; blocks: `weapon_use`, `two_handed`, `fine_manipulation`, `somatic_focus`, `sprint`, `flee` | — | Strict buckled leather enclosure binding posture and limbs (-2 evasion, -3 tempo, blocks hands & sprint/flee). |
| `velvet_ponysuit` | Gilded Velvet Ponysuit | `costume` | `full_enclosure` (`gear_and_bonds`) | magnetism +2, tempo -1; blocks: `sprint` | — | Tailored velvet-and-patent show ponysuit (+2 magnetism, -1 tempo, blocks sprint). |
| `polished_ring_gag` | Polished O-Ring Gag | `equipment` | `mouth_outer` (`gear_and_bonds`) | blocks: `clear_speech`, `verbal_focus` | — | Buckled polished steel ring gag holding the jaw open (blocks clear_speech & verbal_focus). |
| `sculpted_dildo_gag` | Sculpted Dildo Gag | `equipment` | `mouth_outer` (`gear_and_bonds`) | blocks: `speech`, `clear_speech`, `verbal_focus` | — | Deep buckled sculpted gag silencing speech completely (blocks speech, clear_speech & verbal_focus). |
| `pet_training_muzzle` | Velvet Pet Muzzle | `equipment` | `mouth_outer` (`gear_and_bonds`) | blocks: `clear_speech`, `verbal_focus` | — | Strapped leather muzzle muffling words (blocks clear_speech & verbal_focus). |
| `amulet_of_transparent_hearts` | Amulet of Transparent Hearts | `equipment` | `neck_accessory` (`gear_and_bonds`) | magnetism +2, poise -1 | — | T1 rose-quartz charm (+2 magnetism, -1 poise). |
| `whisperstep_slippers` | Whisperstep Slippers | `equipment` | `footwear` (`clothing`) | evasion +2, tempo +1 | — | T2 enchanted suede slippers (+2 evasion, +1 tempo). |
| `cloak_of_lantern_moths` | Cloak of Lantern Moths | `equipment` | `outerwear` (`clothing`) | evasion +1, magnetism +1 | — | T1 twilight cloak (+1 evasion, +1 magnetism). |
| `signet_of_iron_decorum` | Signet of Iron Decorum | `equipment` | `other` (`gear_and_bonds`) | poise +2 | — | T2 cold iron ring (+2 poise, 1.5x faster arousal decay). |
| `chalice_of_velvet_truth` | Chalice of Velvet Truth | `tool` | — | — | Actives: `sip` | T2 silver goblet (1/rest: restores 1d6 composure and loosens spoken candor). |
| `ribbon_of_untying` | Ribbon of Untying | `equipment` | `held_off` (`gear_and_bonds`) | hit +1 | Actives: `loosen` | T1 charmed silk ribbon (+1 pick/check bonus, counts as pick_tool; 1/rest knot-loosening pulse). |
| `emberglass_warming_brooch` | Emberglass Warming Brooch | `equipment` | `neck_accessory` (`gear_and_bonds`) | vigor +1 | — | T1 hearth-amber brooch (+1 vigor). |
| `moonspun_illusion_veil` | Moonspun Illusion Veil | `equipment` | `face_cover` (`gear_and_bonds`) | — | Modes: `subtle`, `radiant` | T2 shimmering silver veil with Subtle (+1 poise, +1 magnetism) and Radiant (+2 magnetism) modes. |
| `circlet_of_audacious_poise` | Circlet of Audacious Poise | `equipment` | `headwear` (`gear_and_bonds`) | allure +2, wits -1 | — | T2 gilded circlet (+2 allure, -1 wits). |
| `phantom_feather_charm` | Phantom Feather Charm | `tool` | — | — | Actives: `tease` | T1 mischievous relic (2/rest: summons a teasing spectral plume dealing +8 arousal and -4 composure). |
| `sovereign_bonded_collar` | Bonded Sovereign Collar | `curse` | `neck_restraint` (`gear_and_bonds`) | locked; cursed | — | T4 relic collar sealed by a hidden sovereign curse requiring both signet key and sanctuary ritual. |
| `healing_draught` | Crimson Healing Draught | `consumable` | — | — | Actives: `drink` | Restores 2d6+6 HP. |
| `dryad_pollen_vial` | Clarified Dryad Balm | `consumable` | — | — | Actives: `apply` | Restores 2d6+2 composure and clears Aphrodisiac Mist. |
| `ward_talisman` | Runed Ward Talisman | `consumable` | — | — | Actives: `activate` | Grants Arcane-Warded (+1 evasion, +1 poise) for 30 minutes. |
| `sunlit_mace` | Sunlit Mace | `equipment` | `held_main` (`gear_and_bonds`) | hit +1 | Modes: `stowed`, `drawn` | T1 consecrated flanged mace (+1 hit, 1d6+1 + mod.might). |
| `sanctuary_vestments` | Sanctuary Vestments | `costume` | `full_outfit` (`clothing`) | evasion +1, poise +1 | — | T1 consecrated clerical vestments (+1 evasion, +1 poise). |
| `shadow_leathers` | Shadow-Stitched Leathers | `equipment` | `torso_armor` (`armor`) | evasion +2 | — | T1 supple blackened rogue leathers (+2 evasion). |
| `alchemist_bandolier` | Alchemist's Bandolier | `equipment` | `restraints_waist` (`gear_and_bonds`) | tempo +1 | Actives: `smelling_salts` | T1 reagent sash (+1 tempo) with quick smelling-salts action. |
| `gilded_lute` | Gilded Court Lute | `equipment` | `held_main` (`gear_and_bonds`) | magnetism +1 | Actives: `soothing_chord` | T1 rosewood court lute (+1 magnetism) with soothing ballad action. |

---

## Restraints Catalog (9)

**Tightness Penalty / Step:** `2` · **Default Escape DC:** `12` · **Outer Layer Occlusion:** Yes

| Key | Zones | Layer | Tightness | Wear | Cut-Res | Lock | Blocks Capabilities | Escape Methods |
| --- | --- | --- | :---: | :---: | :---: | --- | --- | --- |
| `hemp_rope_binds` | `wrists` | `gear_and_bonds` | `1/3` | `30` | No | — | `two_handed`, `fine_manipulation` | `struggle` (10), `slip` (10), `cut` (10), `ally_rescue` |
| `iron_watch_cuffs` | `wrists` | `gear_and_bonds` | `2/3` | `50` | Yes | simple (pick DC 12) | `weapon_use`, `two_handed`, `fine_manipulation` | `struggle` (13), `slip` (12), `pick` (12), `unlock`, `ally_rescue` |
| `snaring_vines` | `wrists`, `ankles` | `gear_and_bonds` | `1/3` | `40` | No | — | `sprint`, `flee`, `two_handed` | `struggle` (12), `slip` (12), `cut` (11), `ally_rescue` |
| `runic_manacles` | `wrists` | `gear_and_bonds` | `2/3` | `80` | Yes | arcane (pick DC 16) | `weapon_use`, `two_handed`, `fine_manipulation`, `somatic_focus` | `struggle` (16), `pick` (16), `unlock`, `ally_rescue` |
| `arachne_cocoon` | `wrists`, `legs`, `ankles` | `gear_and_bonds` | `3/3` | `70` | No | — | `walk`, `sprint`, `flee`, `weapon_use`, `two_handed`, `fine_manipulation`, `somatic_focus` | `struggle` (16), `cut` (15), `ally_rescue` |
| `crystal_keepsake_bind` | `wrists`, `neck` | `gear_and_bonds` | `3/3` | `100` | Yes | crystal (pick DC 19) | `weapon_use`, `two_handed`, `fine_manipulation`, `somatic_focus`, `flee` | `struggle` (19), `unlock`, `ally_rescue` |
| `runed_ring_gag` | `mouth` | `gear_and_bonds` | `1/3` | `50` | No | — | `speech`, `clear_speech`, `verbal_focus` | `slip` (13), `ally_rescue` |
| `alchemical_dildo_gag` | `mouth` | `gear_and_bonds` | `2/3` | `55` | No | — | `speech`, `clear_speech`, `verbal_focus` | `slip` (15), `ally_rescue` |
| `enchanted_pet_muzzle` | `mouth` | `gear_and_bonds` | `1/3` | `50` | No | — | `clear_speech`, `verbal_focus` | `slip` (13), `ally_rescue` |

---

## Roles, Core Paths, Powers & Traits

### Core Paths / Classes

| Key | Label | Primary Attrs | Starter Skills | Starter Items | Features (Level) |
| --- | --- | --- | --- | --- | --- |
| `knight_errant` | Knight-Errant | `might`, `resolve` | `athletics`, `intimidation`, `discipline` | `oathblade`, `brigandine_coat` | Lv.1 **Oath of Steel**, Lv.3 **Bulwark Challenge**, Lv.5 **Lockdown Grip**, Lv.7 **Unbreakable** |
| `arcanist` | Arcanist | `wits`, `resolve` | `lore`, `perception`, `discipline` | `runic_staff`, `scholar_robe` | Lv.1 **Arcane Lance**, Lv.3 **Telekinetic Bind**, Lv.5 **Focus Ward**, Lv.7 **Read Tells** |
| `blade_dancer` | Blade-Dancer | `grace`, `allure` | `acrobatics`, `persuasion`, `seduction` | `duelist_rapier`, `silk_cape` | Lv.1 **Velvet Flourish**, Lv.3 **Siren Riposte**, Lv.5 **Charming Smile**, Lv.7 **Poised Footwork** |
| `sylvan_warden` | Sylvan Warden | `grace`, `wits` | `endurance`, `stealth`, `perception` | `thorn_bow`, `ranger_cloak` | Lv.1 **Briar Snare**, Lv.3 **Shadow Veil**, Lv.5 **Blindside**, Lv.7 **Ghost Key** |
| `dawn_cleric` | Dawn Cleric | `resolve`, `vigor` | `discipline`, `insight`, `persuasion` | `sunlit_mace`, `sanctuary_vestments`, `healing_draught` | Lv.1 **Dawn Blessing**, Lv.3 **Soothing Hymn**, Lv.5 **Composure Shield**, Lv.7 **Still Mind** |
| `shadow_rogue` | Shadow Rogue | `grace`, `wits` | `stealth`, `thievery`, `acrobatics` | `iron_dagger`, `shadow_leathers`, `lockpick_kit` | Lv.1 **Cutpurse Feint**, Lv.3 **Smoke Slip**, Lv.5 **Slip & Disarm**, Lv.7 **Ghost Key** |
| `runic_alchemist` | Runic Alchemist | `wits`, `vigor` | `lore`, `endurance`, `perception` | `alchemist_bandolier`, `brigandine_coat`, `dryad_pollen_vial`, `ward_talisman` | Lv.1 **Volatile Flask**, Lv.3 **Clarifying Tincture**, Lv.5 **Counter-Signal**, Lv.7 **Mode Override** |
| `court_minstrel` | Court Minstrel | `allure`, `resolve` | `persuasion`, `seduction`, `insight` | `gilded_lute`, `silk_cape`, `charm_fan` | Lv.1 **Velvet Ballad**, Lv.3 **Captivating Chorus**, Lv.5 **Leverage Call**, Lv.7 **Velvet Command** |

### Powers & Perks (58)

| Key | Name | Mods | Summary |
| --- | --- | --- | --- |
| `oath_of_steel` | Oath of Steel | poise +1 | Channel resolve to steady your guard (+1 poise). |
| `bulwark_challenge` | Bulwark Challenge | evasion +1 | Stand unyielding in front of allies (+1 evasion while armored). |
| `arcane_lance` | Arcane Lance | — | Shape focused force along your runic staff to pierce heavy armor wear. |
| `telekinetic_bind` | Telekinetic Bind | — | Project unseen bands to slow or pin an opponent from across the room. |
| `read_tells` | Read Tells | poise +1 | Spot micro-expressions and arcane tells before an opponent commits (+1 poise). |
| `velvet_flourish` | Velvet Flourish | magnetism +1 | Graceful bladework designed to shift outer clasps as cleanly as it draws steel (+1 magnetism). |
| `siren_riposte` | Siren Riposte | — | Turn an enemy miss into a flustering counter-remark that erodes composure. |
| `briar_snare` | Briar Snare | — | Use terrain, vines, or cordage to catch retreating targets off balance. |
| `shadow_veil` | Shadow Veil | — | Blend naturally into dim forest canopies and lantern-lit alleyways. |
| `dawn_blessing` | Dawn Blessing | poise +1 | Invoke warm sanctuary light to steady allies and guard resolve (+1 poise). |
| `composure_shield` | Composure Shield | — | 2 sta: restore 1d6 + mod.resolve composure to an ally (preferred targets only). |
| `soothing_hymn` | Soothing Hymn | — | Quietly chant a calming liturgy that cools rising heat (1.15x arousal decay). |
| `cutpurse_feint` | Cutpurse Feint | tempo +1 | Dart inside an opponent's reach to lift keys, unfasten buckles, or strike first (+1 tempo). |
| `smoke_slip` | Smoke Slip | evasion +1 | Vanish into shadows and alley corners with fluid evasiveness (+1 evasion). |
| `volatile_flask` | Volatile Flask | wits +1 | Hurl tailored alchemical mixtures to rattle armor, footing, or concentration (+1 wits). |
| `clarifying_tincture` | Clarifying Tincture | — | Conditioned resistance to toxins, perfumes, and lingering mist (+15% composure recovery). |
| `velvet_ballad` | Velvet Ballad | magnetism +1 | Weave witty verses and warm melodies that bend the mood of any hall (+1 magnetism). |
| `captivating_chorus` | Captivating Chorus | — | Hold every gaze in the room with effortless poise (+1 social check die). |
| `titan_breaker` | Titan-Breaker | force +1 | Achievement Perk: +1 Force and +1 to combat checks against larger or boss foes. |
| `untouchable_footwork` | Untouchable Footwork | evasion +1, tempo +1 | Achievement Perk: +1 Evasion and +1 Tempo from razor-sharp duel instincts. |
| `aegis_of_grit` | Aegis of Grit | vigor +1, poise +1 | Achievement Perk: +1 Vigor and +1 Poise when holding the line under heavy fire. |
| `spellbreaker_edge` | Spellbreaker Edge | wits +1 | Achievement Perk: +1 Wits and +1 to combat rolls while Arcane-Warded or disrupting casters. |
| `pack_hunter_tempo` | Pack-Hunter Tempo | tempo +2 | Achievement Perk: +2 Tempo and +10% combat XP mastery from fighting outnumbered. |
| `silver_envoy` | Silver Envoy | magnetism +1 | Achievement Perk: +1 Magnetism and +1 to Social checks. |
| `gilded_broker` | Gilded Broker | wits +1, allure +1 | Achievement Perk: +1 Wits and +1 Allure when leveraging guild coin and court contacts. |
| `velvet_alibi` | Velvet Alibi | poise +2 | Achievement Perk: +2 Poise when deflecting court rumors, inspections, or scandal. |
| `oathbound_gravitas` | Oathbound Gravitas | resolve +1, poise +1 | Achievement Perk: +1 Resolve and +1 Poise from keeping sworn high-stakes promises. |
| `peacemaker_aura` | Peacemaker Aura | allure +1 | Achievement Perk: +1 Allure and +15% composure recovery through calm diplomacy. |
| `velvet_edge_mastery` | Velvet Edge Mastery | poise +1 | Achievement Perk: +1 Poise and 25% faster arousal cool-down when holding on the edge. |
| `show_pony_gait` | Show-Pony Gait | grace +1, magnetism +1 | Achievement Perk: +1 Grace and +1 Magnetism while moving with practiced poise in tack or heels. |
| `devoted_pet_charm` | Devoted Pet Charm | allure +1 | Achievement Perk: +1 Allure and +1 to Intimate checks through disarming devotion. |
| `silent_poise` | Silent Poise | resolve +1, poise +1 | Achievement Perk: +1 Resolve and +1 Poise while gagged, collared, or concealing hidden toys. |
| `crimson_stamina` | Crimson Stamina | vigor +1, magnetism +1 | Achievement Perk: +1 Vigor and +1 Magnetism after enduring intense intimate marathons. |
| `versatile_ambition` | Versatile Ambition | tempo +1 | Racial Trait (Human): +1 Tempo from adaptable mortal drive. |
| `elven_trance` | Elven Trance | poise +1 | Racial Trait (Elf): +1 Poise from serene meditative focus. |
| `bridge_of_worlds` | Bridge of Worlds | magnetism +1 | Racial Trait (Half-Elf): +1 Magnetism from easy rapport across cultures. |
| `dwarven_resilience` | Dwarven Resilience | evasion +1 | Racial Trait (Dwarf): +1 Evasion from stout stone-born grit. |
| `infernal_allure` | Infernal Allure | magnetism +1 | Racial Trait (Tiefling): +1 Magnetism from smoldering fiend-blooded presence. |
| `keen_senses` | Keen Senses | tempo +1 | Racial Trait (Beastkin): +1 Tempo from sharp ears and hunter instincts. |
| `draconic_presence` | Draconic Presence | evasion +1 | Racial Trait (Dragon-Blooded): +1 Evasion from dense collarbone scales and regal bearing. |
| `feline_poise` | Feline Poise | tempo +1, poise +1 | Subspecies Trait (Cat-kin): +1 Tempo and +1 Poise from nimble catlike balance. |
| `pack_instinct` | Pack Instinct | evasion +1 | Subspecies Trait (Wolf-kin): +1 Evasion from fierce pack-hound tenacity. |
| `vulpine_guile` | Vulpine Guile | magnetism +1 | Subspecies Trait (Fox-kin): +1 Magnetism from clever, disarming charm. |
| `stag_grace` | Stag Grace | poise +1 | Subspecies Trait (Deer-kin): +1 Poise from quiet woodland composure. |
| `ursine_might` | Ursine Might | evasion +1 | Subspecies Trait (Bear-kin): +1 Evasion from heavy frame and iron endurance. |
| `arcane_poise` | Arcane Poise | poise +1 | Subspecies Trait (High Elf): +1 Poise from disciplined high-elven training. |
| `canopy_stride` | Canopy Stride | tempo +1 | Subspecies Trait (Wood Elf): +1 Tempo from effortless forest footing. |
| `lunar_glamour` | Lunar Glamour | magnetism +1 | Subspecies Trait (Moon Elf): +1 Magnetism from pale moonlit mystique. |
| `stone_steadfast` | Stone Steadfast | evasion +1 | Subspecies Trait (Mountain Dwarf): +1 Evasion when holding the line. |
| `iron_will` | Iron Will | poise +1 | Subspecies Trait (Deep Dwarf): +1 Poise against dread and pressure. |
| `velvet_whisper` | Velvet Whisper | magnetism +1 | Subspecies Trait (Velvet-Born Tiefling): +1 Magnetism in intimate and social exchanges. |
| `ember_blood` | Ember Blood | evasion +1 | Subspecies Trait (Cinder-Born Tiefling): +1 Evasion from scorching resilience. |
| `shade_slip` | Shade Slip | tempo +1 | Subspecies Trait (Gloom-Born Tiefling): +1 Tempo from darting shadow steps. |
| `petal_charm` | Petal Charm | magnetism +1 | Subspecies Trait (Seelie Bloom): +1 Magnetism from sunlit fae warmth. |
| `thorn_ward` | Thorn Ward | poise +1 | Subspecies Trait (Unseelie Briar): +1 Poise from cold briar detachment. |
| `cinder_scale` | Cinder Scale | evasion +1 | Subspecies Trait (Crimson Scale): +1 Evasion from fiery scaled plating. |
| `frost_ward` | Frost Ward | poise +1 | Subspecies Trait (Silver Scale): +1 Poise from cool silver discipline. |
| `obsidian_hide` | Obsidian Hide | evasion +1 | Subspecies Trait (Obsidian Scale): +1 Evasion from dense volcanic scales. |


---

## Achievements (36)

| Key | Title | Type | Modes | Criteria / `when` | Rewards (`onUnlock`) |
| --- | --- | :---: | --- | --- | --- |
| `grove_truce` | Grove Truce | AI-Evaluated | — | Resolve a tense enchanted woodland or Briar Dryad encounter peacefully. | +50 xp; +1 favor |
| `velvet_wager` | Velvet Wager | AI-Evaluated | — | Win a non-lethal duel or sensual grapple stakes match in the city or court. | +55 xp |
| `silk_escapist` | Silk Escapist | AI-Evaluated | — | Slip free from spider-silk webbing or briar snares without losing composure. | +50 xp |
| `court_whisperer` | Court Whisperer | AI-Evaluated | — | Turn a high-stakes noble court rumor or inspection to your advantage. | +60 xp; +2 favor |
| `dragon_parley` | Wyrm-Speaker | AI-Evaluated | — | Successfully parley with or win the respect of an Apex Dragon. | +120 xp; +3 favor |
| `unbroken_oath` | Unbroken Oath | Deterministic | — | Hold composure steady through arcane glamour or inquisitor interrogation. (`hasCondition('glamour_charmed') && res.composure > 0`) | +55 xp |
| `first_blood_blade` | First Blood Drawn | AI-Evaluated | `combat` | Defeat your first hostile foe in steel-to-steel combat. | +50 xp; +40 coin |
| `unscathed_duelist` | Unscathed Duelist | AI-Evaluated | `combat` | Win a formal or lethal duel without taking a single point of HP damage. | +75 xp; trait `untouchable_footwork`; emit cue |
| `giant_slayer` | Giant-Slayer | AI-Evaluated | `combat` | Fell a Large, Huge, or Gargantuan monster in combat. | +100 xp; trait `titan_breaker`; emit cue |
| `iron_bulwark_stand` | Iron Bulwark | Deterministic | `combat` | Hold steady in combat while protected by an arcane ward with both HP and composure intact. (`stage.mode == 'combat' && hasCondition('arcane_warded') && res.hp > 0 && res.composure > 0`) | +60 xp; trait `aegis_of_grit`; emit cue |
| `arcane_spellbreaker` | Spellbreaker | AI-Evaluated | `combat` | Disrupt an enemy caster, fae illusionist, or arcane construct before they finish a major technique. | +85 xp; trait `spellbreaker_edge`; emit cue |
| `pack_breaker` | Pack-Breaker | AI-Evaluated | `combat` | Prevail in a fight against three or more foes at once. | +90 xp; trait `pack_hunter_tempo`; emit cue |
| `disarming_riposte` | Disarming Riposte | AI-Evaluated | `combat` | Turn an enemy miss into a decisive counterattack, disarm, or pin. | +65 xp; +1 favor |
| `mire_and_web_survivor` | Through Mire and Web | Deterministic | `combat` | Keep fighting on your feet despite being entangled in silk webbing or slime residue. (`stage.mode == 'combat' && (hasCondition('webbed') || hasCondition('slime_coated')) && res.hp > 0`) | +55 xp; +50 coin |
| `underdog_triumph` | Underdog's Triumph | AI-Evaluated | `combat` | Overcome an Elite or Boss opponent of a higher tier than your own. | +125 xp; +2 favor |
| `apex_vanquisher` | Apex Vanquisher | AI-Evaluated | `combat` | Vanquish a Tier 4 apex monster (Dragon, Phoenix, Kraken, Manticore, or Archfiend) in battle. | +180 xp; +3 favor; +500 coin |
| `silver_tongued_envoy` | Silver-Tongued Envoy | AI-Evaluated | `social` | Broker a truce, alliance, or major concession between rival factions using pure persuasion. | +75 xp; trait `silver_envoy`; emit cue |
| `tavern_favorite` | Toast of the Tavern | AI-Evaluated | `social` | Win over a tavern crowd or local regulars through wit, song, stories, or generous rounds. | +50 xp; +1 favor; +50 coin |
| `guild_broker` | Gilded Broker | AI-Evaluated | `social` | Close a profitable guild, merchant, or black-market bargain significantly in your favor. | +65 xp; +100 coin; trait `gilded_broker`; emit cue |
| `scandal_deflector` | Teflon of the Court | AI-Evaluated | `social` | Survive a noble inspection, rumor ambush, or public accusation without losing standing. | +80 xp; trait `velvet_alibi`; emit cue |
| `oathkeeper_noble` | Sworn Oathkeeper | AI-Evaluated | `social` | Uphold a costly vow or fae bargain to the letter and earn lasting respect. | +85 xp; +2 favor; trait `oathbound_gravitas`; emit cue |
| `diplomat_of_peace` | Voice of Calm | AI-Evaluated | `social`, `combat` | De-escalate a drawn-steel confrontation into peaceful conversation before blood is spilled. | +70 xp; trait `peacemaker_aura`; emit cue |
| `secret_confidant` | Keeper of Whispers | AI-Evaluated | `social` | Earn a guarded NPC's deep trust and uncover a secret they hide from the court or guild. | +60 xp; +2 favor |
| `mask_of_high_society` | Mask of High Society | Deterministic | `social` | Hold immaculate courtly poise inside a noble court. (`stage.mode == 'social' && stage.fields.realmRegion == 'Noble Court' && res.composure >= floor(resMax.composure * 0.75)`) | +55 xp; +1 favor |
| `blackmail_turnabout` | Velvet Turnabout | AI-Evaluated | `social` | Flip an attempted shakedown, bribe, or blackmail attempt back onto the schemer. | +90 xp; +2 favor; +150 coin |
| `patron_of_the_realm` | Patron of the Realm | Deterministic | `social` | Accumulate 5 or more Favor across the realm's courts, guilds, and groves. (`stage.mode == 'social' && res.favor >= 5`) | +120 xp; +250 coin |
| `edging_virtuoso` | Edging Virtuoso | Deterministic | `intimate` | Hold steady right on the razor's edge (75–99 arousal) while keeping composure above zero. (`stage.mode == 'intimate' && res.arousal >= 75 && res.arousal < 100 && res.composure > 0`) | +75 xp; trait `velvet_edge_mastery`; emit cue |
| `dressage_showpiece` | Gilded Show-Pony | AI-Evaluated | `intimate`, `social` | Parade or perform a poised dressage routine while fitted in fantasy pony tack or a ponysuit. | +80 xp; trait `show_pony_gait`; emit cue |
| `obedient_pet` | Devoted Pet | AI-Evaluated | `intimate`, `social` | Play out a full scene embracing enchanted pet-play gear or a petsuit with endearing devotion. | +75 xp; trait `devoted_pet_charm`; emit cue |
| `silent_endurance` | Hushed Endurance | AI-Evaluated | `intimate`, `social` | Navigate a tense or heated scene while silenced by a ring gag, dildo gag, bit-gag, or muzzle without losing grace. | +80 xp; trait `silent_poise`; emit cue |
| `crimson_encore` | Crimson Encore | Deterministic | `intimate` | Endure two or more climax cycles in a single intimate encounter and keep going. (`stage.mode == 'intimate' && res.climax_count >= 2`) | +95 xp; trait `crimson_stamina`; emit cue |
| `thunder_endured` | Eye of the Thunderstone | AI-Evaluated | `intimate`, `social`, `combat` | Ride out the sudden surges of an active reactive vibrating toy without giving away your composure. | +65 xp; +1 favor |
| `mist_and_silk` | Intoxicating Bloom | Deterministic | `intimate`, `combat`, `social` | Weather the rising heat of aphrodisiac mist past 40 arousal. (`hasCondition('aphrodisiac_mist') && res.arousal >= 40`) | +55 xp; +60 coin |
| `collar_claimed` | Claimed by the Collar | Deterministic | `intimate` | Enter an intimate scene wearing a siren collar, bell collar, or bonded collar. (`hasEquippedSlot('neck_restraint') && stage.mode == 'intimate'`) | +60 xp; +1 favor |
| `public_poise_secret` | Secret Beneath the Silk | Deterministic | `social`, `intimate` | Keep up polite conversation in a public or semi-private venue while wearing an active intimate insert at 35+ arousal. (`stage.mode == 'social' && stage.fields.privacyLevel != 'private' && res.arousal >= 35 && hasEquippedSlot('intimate_rear')`) | +85 xp; +2 favor |
| `velvet_surrender` | Velvet Surrender | AI-Evaluated | `intimate`, `combat` | Yield gracefully to a charismatic rival, fiend, fae noble, or partner in a consensual sensual grapple or wager. | +70 xp; +1 favor; +75 coin |

---

## Scaling & Reference Tables (40)

### Fantasy Species / Lineage (`fantasy_species`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label | `key` | `might` | `grace` | `vigor` | `wits` | `resolve` | `allure` | `defaultSize` | `childSize` | `teenAge` | `adultAge` | `matureAge` | `elderAge` | `traits` | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `1` | Human | human | `0` | `0` | `0` | `0` | `0` | `0` | medium | small | `13` | `18` | `46` | `65` | versatile_ambition | Versatile mortal baseline. |
| `2` | High / Wood Elf | elf | `0` | `1` | `-1` | `0` | `0` | `1` | medium | small | `30` | `150` | `350` | `550` | elven_trance | — |
| `3` | Half-Elf | half_elf | `0` | `0` | `0` | `1` | `0` | `1` | medium | small | `18` | `30` | `90` | `140` | bridge_of_worlds | — |
| `4` | Mountain Dwarf | dwarf | `1` | `-1` | `2` | `0` | `0` | `0` | medium | small | `13` | `18` | `180` | `280` | dwarven_resilience | — |
| `5` | Fiend-Blooded (Tiefling) | tiefling | `0` | `0` | `0` | `1` | `-1` | `2` | medium | small | `13` | `18` | `55` | `85` | infernal_allure | — |
| `6` | Beastkin | beastkin | `0` | `2` | `0` | `1` | `-1` | `0` | medium | small | `13` | `18` | `42` | `60` | keen_senses | — |
| `7` | Sylvan Fae-Touched | fae_touched | `-2` | `1` | `0` | `0` | `0` | `2` | small | tiny | `20` | `70` | `200` | `350` | fey_step | — |
| `8` | Dragon-Blooded | dragonkin | `2` | `-1` | `0` | `0` | `1` | `0` | medium | small | `13` | `18` | `120` | `200` | draconic_presence | — |

### Beastkin Subspecies (`fantasy_subspecies_beastkin`)

Kind: `list_1d` · Dice: `1d6`

| Range | Label | `key` | `might` | `grace` | `vigor` | `wits` | `resolve` | `allure` | `traits` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `1` | Cat-kin | cat_kin | `0` | `1` | `0` | `0` | `0` | `0` | feline_poise |
| `2` | Wolf-kin | wolf_kin | `1` | `0` | `1` | `0` | `0` | `0` | pack_instinct |
| `3` | Bunny-kin | bunny_kin | `0` | `1` | `0` | `0` | `0` | `1` | fleet_bound |
| `4` | Fox-kin | fox_kin | `0` | `0` | `0` | `1` | `0` | `1` | vulpine_guile |
| `5` | Deer-kin | deer_kin | `0` | `1` | `0` | `0` | `1` | `0` | stag_grace |
| `6` | Bear-kin | bear_kin | `2` | `-1` | `1` | `0` | `0` | `0` | ursine_might |

### Elf Subspecies (`fantasy_subspecies_elf`)

Kind: `list_1d` · Dice: `1d3`

| Range | Label | `key` | `might` | `grace` | `vigor` | `wits` | `resolve` | `allure` | `traits` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `1` | High Elf | high_elf | `0` | `0` | `0` | `1` | `0` | `0` | arcane_poise |
| `2` | Wood Elf | wood_elf | `0` | `1` | `1` | `0` | `0` | `0` | canopy_stride |
| `3` | Moon Elf | moon_elf | `0` | `0` | `0` | `1` | `0` | `1` | lunar_glamour |

### Dwarf Subspecies (`fantasy_subspecies_dwarf`)

Kind: `list_1d` · Dice: `1d2`

| Range | Label | `key` | `might` | `grace` | `vigor` | `wits` | `resolve` | `allure` | `traits` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `1` | Mountain Dwarf | mountain_dwarf | `1` | `0` | `0` | `0` | `0` | `0` | stone_steadfast |
| `2` | Deep Dwarf | deep_dwarf | `0` | `0` | `1` | `0` | `1` | `0` | iron_will |

### Tiefling Subspecies (`fantasy_subspecies_tiefling`)

Kind: `list_1d` · Dice: `1d3`

| Range | Label | `key` | `might` | `grace` | `vigor` | `wits` | `resolve` | `allure` | `traits` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `1` | Velvet-Born | velvet_born | `0` | `0` | `0` | `0` | `0` | `1` | velvet_whisper |
| `2` | Cinder-Born | cinder_born | `1` | `0` | `1` | `0` | `0` | `0` | ember_blood |
| `3` | Gloom-Born | gloom_born | `0` | `1` | `0` | `1` | `0` | `0` | shade_slip |

### Fae-Touched Subspecies (`fantasy_subspecies_fae_touched`)

Kind: `list_1d` · Dice: `1d2`

| Range | Label | `key` | `might` | `grace` | `vigor` | `wits` | `resolve` | `allure` | `traits` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `1` | Seelie Bloom | seelie_bloom | `0` | `0` | `0` | `0` | `0` | `1` | petal_charm |
| `2` | Unseelie Briar | unseelie_briar | `0` | `0` | `0` | `1` | `1` | `0` | thorn_ward |

### Dragon-Blooded Subspecies (`fantasy_subspecies_dragonkin`)

Kind: `list_1d` · Dice: `1d3`

| Range | Label | `key` | `might` | `grace` | `vigor` | `wits` | `resolve` | `allure` | `traits` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `1` | Crimson Scale | crimson_scale | `1` | `0` | `0` | `0` | `0` | `0` | cinder_scale |
| `2` | Silver Scale | silver_scale | `0` | `0` | `0` | `1` | `1` | `0` | frost_ward |
| `3` | Obsidian Scale | obsidian_scale | `0` | `0` | `1` | `0` | `1` | `0` | obsidian_hide |

### Fantasy Character Names (`fantasy_names`)

Kind: `list_1d` · Dice: `1d16`

| Range | Label |
| --- | --- |
| `1` | Maren |
| `2` | Haldor |
| `3` | Signe |
| `4` | Tomas |
| `5` | Britta |
| `6` | Owen |
| `7` | Linden |
| `8` | Hanna |
| `9` | Conrad |
| `10` | Greta |
| `11` | Henrik |
| `12` | Nora |
| `13` | Willem |
| `14` | Ingrid |
| `15` | Jules |
| `16` | Willa |

### Fantasy Names — Human (Female) (`fantasy_names_human_female`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label |
| --- | --- |
| `1` | Maren |
| `2` | Britta |
| `3` | Hanna |
| `4` | Greta |
| `5` | Nora |
| `6` | Petra |
| `7` | Sabine |
| `8` | Willa |

### Fantasy Names — Human (Male) (`fantasy_names_human_male`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label |
| --- | --- |
| `1` | Haldor |
| `2` | Tomas |
| `3` | Owen |
| `4` | Martin |
| `5` | Conrad |
| `6` | Henrik |
| `7` | Lukas |
| `8` | Willem |

### Fantasy Names — Human (Androgynous) (`fantasy_names_human_androgynous`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label |
| --- | --- |
| `1` | Jules |
| `2` | Robin |
| `3` | Ellis |
| `4` | Hollis |
| `5` | Merritt |
| `6` | Sutton |
| `7` | Maris |
| `8` | Quinlan |

### Fantasy Names — Elf (Female) (`fantasy_names_elf_female`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label |
| --- | --- |
| `1` | Liriel |
| `2` | Faelwen |
| `3` | Naevys |
| `4` | Saelis |
| `5` | Elenya |
| `6` | Thalia |
| `7` | Ysil |
| `8` | Caelis |

### Fantasy Names — Elf (Male) (`fantasy_names_elf_male`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label |
| --- | --- |
| `1` | Aelindor |
| `2` | Calen |
| `3` | Eryndor |
| `4` | Faelan |
| `5` | Ilian |
| `6` | Lorith |
| `7` | Olorin |
| `8` | Sylas |

### Fantasy Names — Elf (Androgynous) (`fantasy_names_elf_androgynous`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label |
| --- | --- |
| `1` | Aerin |
| `2` | Calis |
| `3` | Elyr |
| `4` | Lir |
| `5` | Nael |
| `6` | Sael |
| `7` | Therin |
| `8` | Yllan |

### Fantasy Names — Half-Elf (Female) (`fantasy_names_half_elf_female`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label |
| --- | --- |
| `1` | Amara |
| `2` | Celine |
| `3` | Elodie |
| `4` | Linnea |
| `5` | Mireille |
| `6` | Noemi |
| `7` | Seline |
| `8` | Tamsin |

### Fantasy Names — Half-Elf (Male) (`fantasy_names_half_elf_male`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label |
| --- | --- |
| `1` | Alden |
| `2` | Cedric |
| `3` | Damon |
| `4` | Evander |
| `5` | Joren |
| `6` | Lorcan |
| `7` | Matthias |
| `8` | Ronan |

### Fantasy Names — Half-Elf (Androgynous) (`fantasy_names_half_elf_androgynous`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label |
| --- | --- |
| `1` | Arden |
| `2` | Briar |
| `3` | Corin |
| `4` | Devon |
| `5` | Linden |
| `6` | Reese |
| `7` | Sable |
| `8` | Vale |

### Fantasy Names — Dwarf (Female) (`fantasy_names_dwarf_female`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label |
| --- | --- |
| `1` | Astrid |
| `2` | Brynhild |
| `3` | Dagna |
| `4` | Helga |
| `5` | Hilde |
| `6` | Inga |
| `7` | Katla |
| `8` | Runa |

### Fantasy Names — Dwarf (Male) (`fantasy_names_dwarf_male`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label |
| --- | --- |
| `1` | Balin |
| `2` | Borin |
| `3` | Dain |
| `4` | Dwalin |
| `5` | Gunnar |
| `6` | Harald |
| `7` | Sigurd |
| `8` | Torvald |

### Fantasy Names — Dwarf (Androgynous) (`fantasy_names_dwarf_androgynous`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label |
| --- | --- |
| `1` | Bryn |
| `2` | Cinder |
| `3` | Flint |
| `4` | Onyx |
| `5` | Quartz |
| `6` | Rune |
| `7` | Slate |
| `8` | Tor |

### Fantasy Names — Tiefling (Female) (`fantasy_names_tiefling_female`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label |
| --- | --- |
| `1` | Akta |
| `2` | Bryseis |
| `3` | Criella |
| `4` | Damara |
| `5` | Kallista |
| `6` | Lerissa |
| `7` | Phelaia |
| `8` | Rieta |

### Fantasy Names — Tiefling (Male) (`fantasy_names_tiefling_male`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label |
| --- | --- |
| `1` | Akmenos |
| `2` | Barakas |
| `3` | Damakos |
| `4` | Iados |
| `5` | Kairon |
| `6` | Leucis |
| `7` | Morthos |
| `8` | Pelaios |

### Fantasy Names — Tiefling (Androgynous) (`fantasy_names_tiefling_androgynous`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label |
| --- | --- |
| `1` | Ash |
| `2` | Carrion |
| `3` | Creed |
| `4` | Despair |
| `5` | Ember |
| `6` | Malice |
| `7` | Reverence |
| `8` | Temerity |

### Fantasy Names — Beastkin (Female) (`fantasy_names_beastkin_female`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label |
| --- | --- |
| `1` | Bracken |
| `2` | Clover |
| `3` | Fawn |
| `4` | Hazel |
| `5` | Lark |
| `6` | Nettle |
| `7` | Sorrel |
| `8` | Tansy |

### Fantasy Names — Beastkin (Male) (`fantasy_names_beastkin_male`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label |
| --- | --- |
| `1` | Alder |
| `2` | Badger |
| `3` | Colt |
| `4` | Finch |
| `5` | Hawk |
| `6` | Jasper |
| `7` | Pike |
| `8` | Talon |

### Fantasy Names — Beastkin (Androgynous) (`fantasy_names_beastkin_androgynous`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label |
| --- | --- |
| `1` | Birch |
| `2` | Bramble |
| `3` | Fern |
| `4` | Gale |
| `5` | Kestrel |
| `6` | Moss |
| `7` | Reed |
| `8` | Wren |

### Fantasy Names — Fae-Touched (Female) (`fantasy_names_fae_touched_female`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label |
| --- | --- |
| `1` | Aine |
| `2` | Bramblebell |
| `3` | Fior |
| `4` | Gossamer |
| `5` | Lilt |
| `6` | Mabyn |
| `7` | Niamh |
| `8` | Puckrose |

### Fantasy Names — Fae-Touched (Male) (`fantasy_names_fae_touched_male`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label |
| --- | --- |
| `1` | Aengus |
| `2` | Cian |
| `3` | Finnian |
| `4` | Gwyn |
| `5` | Lugh |
| `6` | Oisin |
| `7` | Padrig |
| `8` | Tadgh |

### Fantasy Names — Fae-Touched (Androgynous) (`fantasy_names_fae_touched_androgynous`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label |
| --- | --- |
| `1` | Dew |
| `2` | Glimmer |
| `3` | Juniper |
| `4` | Mist |
| `5` | Petal |
| `6` | Shimmer |
| `7` | Thistle |
| `8` | Wisp |

### Fantasy Names — Dragonkin (Female) (`fantasy_names_dragonkin_female`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label |
| --- | --- |
| `1` | Akra |
| `2` | Biri |
| `3` | Daar |
| `4` | Farideh |
| `5` | Harann |
| `6` | Kava |
| `7` | Mishann |
| `8` | Sora |

### Fantasy Names — Dragonkin (Male) (`fantasy_names_dragonkin_male`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label |
| --- | --- |
| `1` | Arjhan |
| `2` | Balasar |
| `3` | Bharash |
| `4` | Donaar |
| `5` | Ghesh |
| `6` | Heskan |
| `7` | Kriv |
| `8` | Rhogar |

### Fantasy Names — Dragonkin (Androgynous) (`fantasy_names_dragonkin_androgynous`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label |
| --- | --- |
| `1` | Ariz |
| `2` | Drax |
| `3` | Korr |
| `4` | Medrash |
| `5` | Nadar |
| `6` | Pandjed |
| `7` | Shamash |
| `8` | Torinn |

### Fantasy Creature Names (`fantasy_creature_names`)

Kind: `list_1d` · Dice: `1d20`

| Range | Label |
| --- | --- |
| `1` | Briarwhisper |
| `2` | Mirecoil |
| `3` | Silkfang |
| `4` | Ashwing |
| `5` | Thornmaw |
| `6` | Velvetshade |
| `7` | Gloomweaver |
| `8` | Cindercrest |
| `9` | Nightbloom |
| `10` | Crystallis |
| `11` | Galeclaw |
| `12` | Spirefang |
| `13` | Nectarbloom |
| `14` | Goldcoil |
| `15` | Moonwhisker |
| `16` | Brassheart |
| `17` | Tidesong |
| `18` | Thorncrown |
| `19` | Emberplume |
| `20` | Eclipsion |

### Fantasy Bestiary (Lv. 1–20, 30 Entries) (`fantasy_bestiary`)

Kind: `list_1d` · Dice: `1d30`

| Range | Label | `key` | `type` | `tier` | `level` | `minLevel` | `maxLevel` | `size` | `roleTemplate` | `susceptibility` | `xp` | `coinMinSp` | `coinMaxSp` | `aliases` | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `1` | Back-Alley Cutpurse | cutpurse | human | T0 | `1` | `1` | `6` | medium | standard | standard | `35` | `25` | `45` | cutpurse,thief,mugger,bandit,brigand,highwayman,rogue,pickpocket | Quick mugger who panics when bound and yields to bribes or blades. |
| `2` | Mire Slime | mire_slime | monster | T0 | `2` | `1` | `10` | medium | minion | immune | `45` | `35` | `35` | slime,ooze,gel,jelly,blob,pudding,acid slime,mire slime | Mindless engulfing ooze that wears down outer attire. |
| `3` | Corrupt City Watchman | watchman | human | T1 | `4` | `2` | `10` | medium | standard | standard | `75` | `100` | `200` | watchman,guard,guardsman,soldier,sentry,patrol,mercenary,constable | Carries iron wrist cuffs, a watch whistle, and a price for looking away. |
| `4` | Briar Dryad | briar_dryad | monster | T1 | `5` | `2` | `12` | medium | standard | vulnerable | `95` | `100` | `200` | dryad,nymph,wood spirit,forest spirit,treant,sylvan,briar,fae | Territorial grove spirit favoring snaring vines and perfumed mist. |
| `5` | Velvet Duelist | velvet_duelist | human | T2 | `7` | `4` | `14` | medium | elite | standard | `150` | `500` | `800` | duelist,fencer,swordsman,swashbuckler,knight,noble,rival,blade dancer | Flamboyant fencer drawn to wagers, whip snares, and breathless rivalries. |
| `6` | Incubus / Succubus Infiltrator | fiend_infiltrator | monster | T2 | `8` | `4` | `15` | medium | elite | standard | `180` | `600` | `1000` | incubus,succubus,fiend,demon,cambion,lesser demon,imp,temptress | Courtly fiend favoring subtle touches, glamour, and sensual contests. |
| `7` | Iron Warden / Inquisitor Captain | iron_warden | human | T3 | `11` | `7` | `17` | medium | boss | stoic | `280` | `2000` | `3000` | warden,inquisitor,captain,paladin,templar,knight commander,enforcer,jailer | Armored enforcer wielding runic halberd and cut-resistant manacles. |
| `8` | Arachne Weaver / Silk Matriarch | arachne_weaver | monster | T3 | `13` | `3` | `17` | large | boss | standard | `350` | `2500` | `4000` | arachne,spider,giant spider,weaver,drider,broodmother,silk matriarch,web | Calculating silk predator who wraps intruders in living cocoons. |
| `9` | Grand Court Archmage / Velvet Sovereign | velvet_sovereign | human | T4 | `16` | `10` | `20` | medium | boss | stoic | `500` | `6000` | `10000` | archmage,mage,sorcerer,warlock,wizard,sovereign,lord,lady,necromancer,enchantress | Master manipulator commanding arcane lances, glamour, and bonded collars. |
| `10` | Abyssal Dragon / Crystalline Empress | abyssal_dragon | monster | T4 | `19` | `8` | `20` | gargantuan | boss | imperious | `750` | `10000` | `20000` | dragon,wyrm,drake,wyvern,dragoness,empress,elder dragon | Apex sovereign who shifts between gargantuan wyrm and commanding humanoid. |
| `11` | Goblin Pilferer | goblin_pilferer | monster | T0 | `1` | `1` | `9` | small | minion | standard | `30` | `15` | `35` | goblin,goblinoid,hobgoblin,bugbear,impkin,pilferer,goblin raider,goblin chieftain | Skittish purse-snatching goblin who darts for ankles and shiny buckles. |
| `12` | Briar Pixie | briar_pixie | monster | T0 | `2` | `1` | `8` | tiny | minion | vulnerable | `45` | `25` | `50` | pixie,sprite,fairy,faerie,fae,wisp,nixie,gremlin,trickster | Giggling winged prankster dusting travelers with sweet pollen and untying laces. |
| `13` | Trap-Slinger Kobold | trap_kobold | monster | T0 | `3` | `1` | `10` | small | standard | standard | `60` | `40` | `75` | kobold,lizardfolk,scalekin,slinger,trapper,tunnel crawler | Cunning cavern scavenger deploying tripwires, net snares, and pepper-flasks. |
| `14` | Velvet Chest Mimic | velvet_mimic | monster | T0 | `3` | `2` | `12` | medium | standard | immune | `65` | `55` | `95` | mimic,living chest,shapeshifter,trap chest,ambush chest | Ambush shapeshifter disguised as gilded luggage with adhesive tendrils. |
| `15` | Gale-Crest Harpy | gale_harpy | monster | T1 | `4` | `2` | `12` | medium | standard | vulnerable | `80` | `90` | `180` | harpy,birdfolk,avian,roc,griffin,wind hunter,talon | Feather-crested cliff hunter whose lilting battle-song rattles resolve. |
| `16` | Shadowfang Dire Wolf | shadowfang_wolf | monster | T1 | `5` | `2` | `12` | large | standard | immune | `100` | `80` | `160` | wolf,dire wolf,hound,hellhound,warg,beast,panther,stalker,werewolf | Silent timberline predator that pins quarry by the cloak before lunging. |
| `17` | Nectar Alraune | nectar_alraune | monster | T1 | `6` | `3` | `14` | medium | elite | vulnerable | `125` | `150` | `280` | alraune,mandragora,plant,vine monster,flower spirit,flora,blossom,tentacle plant | Lush blossom-spirit radiating intoxicating mist and supple creeping vines. |
| `18` | Spire Gargoyle | spire_gargoyle | monster | T1 | `6` | `3` | `14` | medium | standard | stoic | `120` | `160` | `300` | gargoyle,stone sentinel,living statue,sentinel,construct,stone fiend | Chiseled slate sentinel perched over arcane parapets, slow to stir and hard to dent. |
| `19` | Gilded Coil Lamia | gilded_lamia | monster | T2 | `7` | `4` | `15` | large | elite | standard | `155` | `450` | `750` | lamia,naga,serpent,snake,yuan-ti,gorgon,medusa,basilisk,viper | Sun-scaled serpent-folk grappler who coils silk-smooth holds around rivals. |
| `20` | Three-Tailed Kitsune | moonlit_kitsune | monster | T2 | `8` | `4` | `16` | medium | elite | standard | `185` | `550` | `950` | kitsune,fox,fox spirit,nine-tails,foxfire,trickster spirit,yokai | Foxfire trickster weaving courtly illusions, sly wagers, and velvet glamour. |
| `21` | Labyrinth Minotaur | labyrinth_minotaur | monster | T2 | `9` | `4` | `16` | large | elite | stoic | `210` | `650` | `1100` | minotaur,ogre,troll,giant,orc,orc warlord,brute,bull,berserker | Horned vault-guardian who shatters shields with thunderous charges. |
| `22` | Velvet-Court Vampire | velvet_vampire | monster | T2 | `10` | `5` | `18` | medium | elite | stoic | `240` | `850` | `1400` | vampire,vampire spawn,dhampir,bloodsucker,nosferatu,night stalker,crimson lord | Aristocratic night-stalker blending hypnotic gaze, fencing grace, and crimson hunger. |
| `23` | Ashen Dullahan | ashen_dullahan | monster | T3 | `11` | `3` | `18` | large | elite | stoic | `290` | `1600` | `2600` | dullahan,wraith,specter,ghost,death knight,undead,skeleton,zombie,ghoul,revenant,lich | Headless spectral rider wielding a spine-whip and relentless border-road dread. |
| `24` | Runic Brass Golem | runic_brass_golem | monster | T3 | `12` | `6` | `19` | large | boss | immune | `320` | `2000` | `3200` | golem,automaton,clockwork,iron golem,colossus,mechanical,arcane construct | Clockwork arcane colossus etched with anti-magic seals and crushing gauntlets. |
| `25` | Tide-Song Siren Matriarch | siren_matriarch | monster | T3 | `14` | `6` | `18` | medium | boss | standard | `400` | `2800` | `4500` | siren,mermaid,merfolk,selkie,sea witch,kelpie,water spirit,undine | Pearl-draped sea enchantress whose resonant chorus unravels composure and footing. |
| `26` | Unseelie Briar Regent | unseelie_regent | monster | T3 | `15` | `7` | `19` | medium | boss | imperious | `450` | `3500` | `5500` | unseelie,fae,fey,fae lord,fae noble,sidhe,winter court,archfey,elf lord | Winter-court fae noble trading ironbound oaths, thorny snares, and perilous hospitality. |
| `27` | Obsidian Storm Manticore | obsidian_manticore | monster | T4 | `16` | `8` | `20` | huge | boss | stoic | `520` | `5500` | `9000` | manticore,chimera,sphinx,hydra,behemoth,thunder beast,apex beast | Thunder-maned apex beast loosing volleyed tail-spines and pinning prey with brutal cunning. |
| `28` | Sovereign Ember Phoenix | ember_phoenix | monster | T4 | `17` | `10` | `20` | huge | boss | imperious | `600` | `7000` | `12000` | phoenix,firebird,elemental,fire elemental,ifrit,efreet,solar spirit | Radiant solar immortal wreathed in purifying flame that respects only unyielding will. |
| `29` | Abyssal Trench Kraken | trench_kraken | monster | T4 | `18` | `10` | `20` | gargantuan | boss | immune | `680` | `8500` | `15000` | kraken,leviathan,sea monster,tentacle,aboleth,elder squid,deep one | Colossal deep-sea leviathan whose crushing tentacles engulf whole ships and piers. |
| `30` | Velvet Eclipse Archfiend | eclipse_archfiend | monster | T4 | `20` | `12` | `20` | large | boss | imperious | `900` | `14000` | `25000` | archfiend,demon,demon lord,devil,balor,abyssal lord,overlord,archdevil,fiend | Crowned abyssal sovereign commanding soul-contracts, dark glamour, and world-shaking wrath. |

### Fantasy Encounters — Wilds (`fantasy_encounters_wilds`)

Kind: `list_1d` · Dice: `1d6`

| Range | Label | `tier` | `suggestedMode` | Notes |
| --- | --- | --- | --- | --- |
| `1` | Briar Dryad Clearing | T1 | social | Blossoms drift across sunlit moss as a slender silhouette watches from the thorns. |
| `2` | Mire Slime Bog | T0 | combat | Translucent ripples shiver beneath shallow black water along the stepping stones. |
| `3` | Roving Border Scouts | T1 | social | Cloaked riders emerge on the ridge, bows resting loose across their saddles. |
| `4` | Ruined Roadside Shrine | T0 | social | Vines cling to a weathered altar faintly warm with lingering protective wards. |
| `5` | Web-Choked Ravine | T3 | combat | Thick silvery strands span the chasm overhead, trembling in a faint draft. |
| `6` | Distant Wyrm Shadow | T4 | social | A vast silhouette glides between the clouds, leaving glittering frost on the stones. |

### Fantasy Encounters — City Streets (`fantasy_encounters_city`)

Kind: `list_1d` · Dice: `1d6`

| Range | Label | `tier` | `suggestedMode` | Notes |
| --- | --- | --- | --- | --- |
| `1` | Back-Alley Cutpurse | T0 | combat | Boots scrape behind rain barrels as a hooded figure steps into the narrow lane. |
| `2` | Watchman Shakedown | T1 | social | A corrupt watchman taps an iron baton against his palm, eyeing your purse. |
| `3` | Black-Market Locksmith | T1 | social | A lantern hangs crookedly above a basement door promising discreet keys and repairs. |
| `4` | Tavern Duelist Wager | T2 | social | A velvet-clad duelist raises a goblet across the hearth and proposes high stakes. |
| `5` | Alleyway Courier Drop | T1 | social | A wax-sealed satchel lies tucked beneath a loose cobblestone near the market arch. |
| `6` | Masked Informant | T2 | social | A figure in a silk half-mask leans beside the fountain, murmuring rumors for favor. |

### Fantasy Encounters — Noble Court (`fantasy_encounters_court`)

Kind: `list_1d` · Dice: `1d6`

| Range | Label | `tier` | `suggestedMode` | Notes |
| --- | --- | --- | --- | --- |
| `1` | Velvet Duelist Challenge | T2 | social | A silk glove lands neatly beside your boots amid hushed, delighted murmurs. |
| `2` | Fiend in the Salon | T2 | intimate | A smiling noble lingers a fraction too close, perfume warm with faint glamour. |
| `3` | Archmage's Parlor Summons | T4 | social | A gilded page extends an embossed invitation sealed with shimmering blue wax. |
| `4` | Iron Warden Inspection | T3 | social | Heavy plate rings against the marble as the Inquisitor Captain surveys the room. |
| `5` | Rival House Rumor-Mill | T2 | social | Fans flutter behind lowered voices as gossip shifts dangerously toward your name. |
| `6` | Conservatory Rendezvous | T2 | intimate | Lanternlight filters through glass ferns in a quiet alcove just off the ballroom. |

### Fantasy Loot & Reagents (`fantasy_loot_trinkets`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label | `tier` | `valueSp` | Notes |
| --- | --- | --- | --- | --- |
| `1` | Clarified Slime Gel | T0 | `35` | Cool translucent gel valued by alchemists and cobblers alike. |
| `2` | Silver Signet Scrap | T0 | `50` | Stamped with a minor noble crest long rubbed smooth. |
| `3` | Sweet Briar Pollen | T1 | `120` | Fragrant golden dust sealed inside a stoppered glass vial. |
| `4` | Runed Brass Key | T1 | `180` | Warm to the touch and etched with tiny ward glyphs. |
| `5` | Spider-Silk Spool | T2 | `450` | Featherlight thread shimmering pale violet in dim light. |
| `6` | Velvet Court Token | T2 | `600` | Grants discreet passage to private salons and late-night parlors. |
| `7` | Warden's Seal Fragment | T3 | `1500` | Heavy etched iron prized for breaking high-security arcane clasps. |
| `8` | Crystalline Wyrm Scale | T4 | `5000` | Translucent prism-edged scale radiating calm ancient presence. |

### Fantasy Weather (`fantasy_weather`)

Kind: `list_1d` · Dice: `1d6`

| Range | Label |
| --- | --- |
| `1` | Sunlit Sky |
| `2` | Crisp Breeze |
| `3` | Drifting Mist |
| `4` | Steady Rain |
| `5` | Arcane Squall |
| `6` | Moonlit Calm |

### Fantasy Magic Curios & Specialty Gear (`fantasy_magic_curios`)

Kind: `list_1d` · Dice: `1d10`

| Range | Label | `key` | `tier` | `category` | Notes |
| --- | --- | --- | --- | --- | --- |
| `1` | Amulet of Transparent Hearts | amulet_of_transparent_hearts | T1 | magic_accessory | Soft rose-quartz charm that amplifies attraction while thinning emotional armor. |
| `2` | Whisperstep Slippers | whisperstep_slippers | T2 | magic_footwear | Enchanted suede slippers that silence every footfall. |
| `3` | Cloak of Lantern Moths | cloak_of_lantern_moths | T1 | magic_outerwear | Shifting golden moth-wing motes drift lazily along its hem. |
| `4` | Signet of Iron Decorum | signet_of_iron_decorum | T2 | magic_ring | Cool iron signet that steadies composure and drains heat faster. |
| `5` | Chalice of Velvet Truth | chalice_of_velvet_truth | T2 | magic_tool | Silver goblet restoring composure while loosening whispered confessions. |
| `6` | Ribbon of Untying | ribbon_of_untying | T1 | magic_tool | Silk ribbon that tugs gently toward knots, buckles, and hidden clasps. |
| `7` | Emberglass Warming Brooch | emberglass_warming_brooch | T1 | magic_accessory | Radiates a gentle hearth-warm glow against chill and damp. |
| `8` | Moonspun Illusion Veil | moonspun_illusion_veil | T2 | magic_facewear | Pale shimmering veil shifting between demure mystery and radiant allure. |
| `9` | Circlet of Audacious Poise | circlet_of_audacious_poise | T2 | magic_headwear | Gilded circlet that trades careful caution for commanding charm. |
| `10` | Phantom Feather Charm | phantom_feather_charm | T1 | magic_toy | Summons a mischievous spectral plume that teases skin through light fabric. |


---

## Hooks, Observer Routing & Context Summary

### Progression & Context Budgets

- **Context Budgets:** Memory `—` chars · AN `—` chars · In-Scene Actors `—`
