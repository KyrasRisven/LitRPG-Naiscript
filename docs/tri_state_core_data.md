# Tri-State LitRPG Core — Lorebook Data Reference

> **ID:** `tri_state_core` · **Version:** `v1.0.21` · **Schema:** `v23`
> Genre-agnostic Combat / Social / Intimate LitRPG core ruleset designed for NovelAI. Features 6 cross-pillar attributes, 5 derived stats + mastery, 4 dynamic pools with Composure Shield, 12 skills, 12 canonical capabilities, 5-layer occlusion gear & GarmentState, modular restraints & active/timed toys, cross-state disposition contests, and achievement-driven perks & evolutions.
> *Auto-generated from `lorebooks/tri_state_core.lorebook` via `scripts/build_tri_state_core_lorebook.mjs`. Do not edit by hand — rebuild the lorebook to update.*

## Table of Contents

- [Scene Modes & Stage Fields](#scene-modes-stage-fields)
- [Attributes & Derived Stats](#attributes-derived-stats)
- [Resources, Currencies & Clocks](#resources-currencies-clocks)
- [Relationships & Safety Override](#relationships-safety-override)
- [Capabilities & Skills](#capabilities-skills)
- [Conditions](#conditions)
- [Equipment Layers, Slot Groups & Wear Model](#equipment-layers-slot-groups-wear-model)
- [Items Catalog (28)](#items-catalog-28)
- [Restraints Catalog (20)](#restraints-catalog-20)
- [Roles, Core Paths, Powers & Traits](#roles-core-paths-powers-traits)
- [Achievements (12)](#achievements-12)
- [Checks, Spend Actions, Defeat Conditions & Chargen](#checks-spend-actions-defeat-conditions-chargen)
- [Scaling & Reference Tables (31)](#scaling-reference-tables-31)
- [Hooks, Observer Routing & Context Summary](#hooks-observer-routing-context-summary)

---

## Scene Modes & Stage Fields

**Default Scene Mode:** `social`

| Mode Key | Label | Turns | AI Planner | Round Scale | Memory Stats | Loadout | Relations | Clothing State | Max Δ (Pool / Rel / Track) | Tracked Relationships | Tracked Clocks |
| --- | --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | --- | --- |
| `combat` | Combat | `active` | `enabled` | `combat` | Yes | Yes | No | No | 10 / 1 / 2 | `rival`, `trust`, `attraction` | `alarm` |
| `social` | Social | `paused` | `disabled` | `narrative` | No | Yes | Yes | No | 10 / 2 / 2 | `trust`, `affection`, `attraction`, `suspicion`, `rival` | `social_heat`, `privacy_risk` |
| `intimate` | Intimate | `paused` | `disabled` | `narrative` | No | No | Yes | Yes | 15 / 2 / 2 | `affection`, `attraction`, `trust` | `privacy_risk` |

### Stage Fields

| Key | Label | Kind | Default | Options |
| --- | --- | :---: | :---: | --- |
| `venueType` | Venue | `enum` | `public_venue` | `wilds`, `street`, `public_venue`, `high_society`, `private_room`, `hostile_zone` |
| `privacyLevel` | Privacy | `enum` | `semi_private` | `public`, `semi_private`, `private` |
| `dressCode` | Dress Code | `enum` | `casual` | `any`, `casual`, `formal`, `risque`, `restricted` |
| `lighting` | Lighting | `enum` | `bright` | `bright`, `dim`, `dark` |
| `combatRules` | Combat Stance | `enum` | `lethal` | `lethal`, `subdual`, `sensual_grapple` |

---

## Attributes & Derived Stats

### Core Attributes

| Key | Label | Short | Range | Default | Modifier Formula | Qualitative Benchmarks |
| --- | --- | :---: | :---: | :---: | --- | --- |
| `might` | Might | MGT | `1–20` | `10` | `floor((val - 10) / 2)` | ≤7: *physically slight and easily overpowered*; ≤11: *average physical strength*; ≤14: *athletic and capable of heavy leverage*; ≤17: *imposingly strong*; ≤20: *legendary physical power* |
| `grace` | Grace | GRC | `1–20` | `10` | `floor((val - 10) / 2)` | ≤7: *awkward footing and hesitant movement*; ≤11: *steady, unremarkable coordination*; ≤14: *agile and poised in motion*; ≤17: *lithe, precise, and effortlessly graceful*; ≤20: *legendary fluidity and kinetic control* |
| `vigor` | Vigor | VIG | `1–20` | `10` | `floor((val - 10) / 2)` | ≤7: *fragile and quick to tire*; ≤11: *ordinary stamina and resilience*; ≤14: *hardy and slow to fatigue*; ≤17: *tireless and tough*; ≤20: *legendary endurance* |
| `wits` | Wits | WIT | `1–20` | `10` | `floor((val - 10) / 2)` | ≤7: *easily caught off guard*; ≤11: *practical everyday awareness*; ≤14: *sharp, observant, and quick-thinking*; ≤17: *razor-sharp tactician*; ≤20: *legendary analytical clarity* |
| `resolve` | Resolve | RSV | `1–20` | `10` | `floor((val - 10) / 2)` | ≤7: *easily rattled or flustered*; ≤11: *ordinary self-control*; ≤14: *steady under pressure*; ≤17: *iron composure and deep focus*; ≤20: *legendary, unshakeable willpower* |
| `allure` | Allure | ALR | `1–20` | `10` | `floor((val - 10) / 2)` | ≤7: *guarded and hard to warm up to*; ≤11: *pleasant and approachable*; ≤14: *engaging and noticeably charming*; ≤17: *magnetic presence that shapes the room*; ≤20: *legendary, captivating allure* |

### Derived Stats

| Key | Label | Formula | Bounds | HUD | Hookable |
| --- | --- | --- | :---: | :---: | :---: |
| `mastery` | Mastery | `floor((actor.level - 1) / 4) + 2` | `2..6` | No | No |
| `evasion` | Evasion | `10 + mod.grace + floor(mod.wits / 2)` | `4..+∞` | Yes | Yes |
| `poise` | Poise | `10 + mod.resolve + floor(mod.allure / 2)` | `4..+∞` | Yes | Yes |
| `tempo` | Tempo | `mod.grace + mod.wits` | `—` | Yes | No |
| `force` | Force | `mod.might + floor(mod.vigor / 2)` | `—` | Yes | No |
| `magnetism` | Magnetism | `mod.allure + floor(mod.grace / 2)` | `—` | Yes | No |

---

## Resources, Currencies & Clocks

### Resources & Currencies

| Key | Label | Kind | Direction | Min..Max | Start | Regen / Decay | Notes |
| --- | --- | :---: | :---: | :---: | :---: | --- | --- |
| `hp` | HP | `pool` | `deplete` | 0 .. 12 + attr.vigor + actor.level * 4 | `max` | — | Damage pool |
| `stamina` | Stamina | `pool` | `deplete` | 0 .. 10 + floor((attr.vigor + attr.might) / 2) + actor.level * 2 | `max` | regen/h: `floor(max / 3)` | Thresholds: `res.stamina <= 0`→apply `exhausted`; `res.stamina > 0`→remove `exhausted` |
| `composure` | Composure | `pool` | `deplete` | 0 .. 10 + attr.resolve + floor(attr.wits / 2) + actor.level * 2 | `max` | regen/h: `floor(max / 2)` | Thresholds: `res.composure <= 0`→apply `flustered`; `res.composure > 0`→remove `flustered` |
| `arousal` | Arousal | `pool` | `accumulate` | 0 .. 100 | `0` | decay/m: `1` | Decay blocked when: `hasCondition('flushed') \|\| stage.mode == 'intimate'` · onMaxCycle→reset `25`, counter `climax_count`, resist DC `12 + res.climax_count * 2` (-max(6, floor(actor.resMax.stamina * 0.25)) stamina; apply `overwhelmed` (1 turns); emit cue) |
| `xp` | XP | `counter` | `accumulate` | 0 .. ∞ | `0` | — | — |
| `coin` | Coin | `currency` | `deplete` | 0 .. ∞ | `50` | — | Units: sp (×1), gp (×100) |
| `favor` | Favor | `counter` | `unbounded` | 0 .. ∞ | `0` | — | — |
| `climax_count` | Cycles | `counter` | `accumulate` | 0 .. ∞ | `0` | — | — |

### Clocks & Tracks

| Key | Label | Style | Scope | Segments / Boxes | `onFull` |
| --- | --- | :---: | :---: | :---: | --- |
| `alarm` | Alarm | `clock` | `stage` | `4` | tick `social_heat` +2; emit cue |
| `privacy_risk` | Privacy Risk | `clock` | `stage` | `6` | tick `social_heat` +1; emit cue |
| `social_heat` | Social Heat | `clock` | `world` | `6` | emit cue |

---

## Relationships & Safety Override

### Directed Relationship Edges

| Key | Label | Range | Default | Symmetric |
| --- | --- | :---: | :---: | :---: |
| `trust` | Trust | `-5..10` | `0` | No |
| `affection` | Affection | `-5..10` | `0` | No |
| `attraction` | Attraction | `0..10` | `0` | No |
| `suspicion` | Suspicion | `0..10` | `0` | No |
| `rival` | Rival | `0..10` | `0` | No |

### Safety Override

- **Command:** `/safeword` *(fadeToBlack: Yes)*
- **Actions:** clear restraint `*`; -999 arousal; emit cue

---

## Capabilities & Skills

**Canonical Capabilities (12):** `fine_manipulation`, `weapon_use`, `two_handed`, `walk`, `sprint`, `flee`, `speech`, `clear_speech`, `verbal_focus`, `somatic_focus`, `sight`, `hearing`

### Skills

| Key | Label | Related Attrs | Combine | `pointCurveExpr` |
| --- | --- | --- | :---: | --- |
| `athletics` | Athletics | `might` | `sum` | `val >= 2 ? (floor((actor.level - 1) / 4) + 4) : (val >= 1 ? (floor((actor.level - 1) / 4) + 2) : 0)` |
| `intimidation` | Intimidation | `might`, `allure` | `max` | `val >= 2 ? (floor((actor.level - 1) / 4) + 4) : (val >= 1 ? (floor((actor.level - 1) / 4) + 2) : 0)` |
| `stealth` | Stealth | `grace` | `sum` | `val >= 2 ? (floor((actor.level - 1) / 4) + 4) : (val >= 1 ? (floor((actor.level - 1) / 4) + 2) : 0)` |
| `acrobatics` | Acrobatics | `grace` | `sum` | `val >= 2 ? (floor((actor.level - 1) / 4) + 4) : (val >= 1 ? (floor((actor.level - 1) / 4) + 2) : 0)` |
| `thievery` | Thievery | `grace`, `wits` | `avg_floor` | `val >= 2 ? (floor((actor.level - 1) / 4) + 4) : (val >= 1 ? (floor((actor.level - 1) / 4) + 2) : 0)` |
| `endurance` | Endurance | `vigor` | `sum` | `val >= 2 ? (floor((actor.level - 1) / 4) + 4) : (val >= 1 ? (floor((actor.level - 1) / 4) + 2) : 0)` |
| `perception` | Perception | `wits` | `sum` | `val >= 2 ? (floor((actor.level - 1) / 4) + 4) : (val >= 1 ? (floor((actor.level - 1) / 4) + 2) : 0)` |
| `lore` | Lore | `wits` | `sum` | `val >= 2 ? (floor((actor.level - 1) / 4) + 4) : (val >= 1 ? (floor((actor.level - 1) / 4) + 2) : 0)` |
| `discipline` | Discipline | `resolve` | `sum` | `val >= 2 ? (floor((actor.level - 1) / 4) + 4) : (val >= 1 ? (floor((actor.level - 1) / 4) + 2) : 0)` |
| `insight` | Insight | `resolve`, `wits` | `avg_floor` | `val >= 2 ? (floor((actor.level - 1) / 4) + 4) : (val >= 1 ? (floor((actor.level - 1) / 4) + 2) : 0)` |
| `persuasion` | Persuasion | `allure` | `sum` | `val >= 2 ? (floor((actor.level - 1) / 4) + 4) : (val >= 1 ? (floor((actor.level - 1) / 4) + 2) : 0)` |
| `seduction` | Seduction | `allure` | `sum` | `val >= 2 ? (floor((actor.level - 1) / 4) + 4) : (val >= 1 ? (floor((actor.level - 1) / 4) + 2) : 0)` |

---

## Conditions

| Key | Label | Stacking | Mods / Die | Blocks Capabilities | Opposes / Precedence | Tick Effect | Narrative Cue |
| --- | --- | :---: | --- | --- | --- | --- | --- |
| `flustered` | Flustered | `non_stacking` | poise -1 | — | — | — | Composure cracked: visibly rattled, blushing, and fighting to steady breath. |
| `exhausted` | Exhausted | `non_stacking` | die -2 | — | — | — | Exhausted: breathing hard with heavy, sluggish limbs. |
| `overwhelmed` | Overwhelmed | `refresh` | — | `sprint` | — | — | Briefly breathless and unfocused in the shuddering aftermath of overwhelm. |
| `flushed` | Flushed | `non_stacking` | — | — | — | every 1m: +1 arousal | Warmth creeps steadily beneath the skin; lingering tension refuses to fade. |
| `distracted` | Distracted | `refresh` | die -2 | — | prec: `distracted`, `hesitant`, `swayed` | — | Attention pulled off guard, leaving openings in focus and stance. |
| `hesitant` | Hesitant | `refresh` | — | — | prec: `distracted`, `hesitant`, `swayed` | — | Wavering and reluctant to escalate, noticeably open to persuasion or restraint. |
| `swayed` | Swayed | `non_stacking` | — | — | prec: `distracted`, `hesitant`, `swayed` | — | Won over or yielding control; open hostility breaks off. |
| `snared` | Snared | `refresh` | evasion -1, tempo -2 | — | — | — | Tethered or tangled in a binding line, struggling to keep balance. |
| `grappled` | Grappled | `refresh` | — | `sprint`, `flee` | — | — | Held tight in close quarters, fighting for leverage. |
| `dominant` | Dominant | `non_stacking` | — | — | opposes: `pinned` | — | Holding the upper hand and dictating the pace of the exchange. |
| `pinned` | Pinned | `non_stacking` | — | `sprint`, `flee` | opposes: `dominant` | — | Held down firmly with limited leverage, able only to squirm, endure, or trade banter. |
| `exposed` | Exposed | `non_stacking` | poise -1 | — | — | — | Outer layers displaced, leaving skin or concealed underlayers exposed and heightening embarrassment. |

---

## Equipment Layers, Slot Groups & Wear Model

### Physical Layers

| Order | Layer ID | `occludesLower` |
| :---: | --- | :---: |
| 1 | `skin_and_inserts` | No |
| 2 | `underlayer` | Yes |
| 3 | `clothing` | Yes |
| 4 | `armor` | Yes |
| 5 | `gear_and_bonds` | No |

### Slot Groups

| ID | Label | Slots | Summary When Intact |
| --- | --- | --- | --- |
| `everyday_attire` | Attire | `top`, `bottom`, `footwear` | — |
| `pony_tack` | Pony Tack | `intimate_rear`, `pelvis_gear`, `footwear`, `hands`, `restraints_waist`, `headwear`, `mouth_inner` | wearing full pony-gear tack |
| `pet_play_kit` | Pet Play Kit | `ears_accessory`, `neck_restraint`, `hands`, `intimate_rear`, `ankles` | wearing full pet-play gear |
| `petsuit_enclosure` | Petsuit | `full_enclosure`, `headwear`, `mouth_outer` | sealed in a fitted petsuit |

### Default Wear Model

- **Kind:** `scalar` · **Max:** `100`
- **Degradation Bands:** ≤33% **Torn** (evasion -1) · ≤66% **Scuffed** (poise -1)

---

## Items Catalog (28)

| Key | Name | Kind | Slot / Layer | Mods & Blocks | Modes / Timers / Actives | Summary |
| --- | --- | :---: | --- | --- | --- | --- |
| `utility_blade` | Utility Blade | `equipment` | `held_main` (`gear_and_bonds`) | — | Modes: `sheathed`, `drawn` | Light T0 finesse blade (1d6 + mod.grace). |
| `precision_rapier` | Precision Rapier | `equipment` | `held_main` (`gear_and_bonds`) | hit +1 | Modes: `sheathed`, `drawn` | T1 masterwork finesse weapon (+1 hit, 1d6+1 + mod.grace). |
| `balanced_blade` | Balanced Blade | `equipment` | `held_main` (`gear_and_bonds`) | — | Modes: `sheathed`, `drawn` | T0 versatile weapon (1d8 + derived.force). |
| `heavy_striker` | Heavy Striker | `equipment` | `held_main` (`gear_and_bonds`) | — | Modes: `stowed`, `drawn` | T0 two-handed heavy weapon (1d10 + derived.force). |
| `tactical_focus` | Tactical Focus | `equipment` | `held_main` (`gear_and_bonds`) | — | Modes: `stowed`, `ready` | T0 focus implement for special/tactical strikes (1d6 + mod.wits). |
| `velvet_whip` | Velvet Whip | `equipment` | `held_main` (`gear_and_bonds`) | hit +1 | Modes: `coiled`, `drawn` | T1 charm/snare implement (+1 hit, applies Snared or drains composure). |
| `charm_fan` | Silk Charm Fan | `equipment` | `held_off` (`gear_and_bonds`) | poise +1 | — | T0 courtly implement for Taunt/Tease (+1 poise while held). |
| `concealed_vest` | Concealed Guard Vest | `equipment` | `torso_armor` (`armor`) | evasion +1 | — | Light concealed armor (+1 evasion, no social magnetism penalty). |
| `reinforced_vest` | Reinforced Chestpiece | `equipment` | `torso_armor` (`armor`) | evasion +2 | — | Medium armor (+2 evasion, -1 magnetism in formal scenes). |
| `heavy_plate` | Heavy Plate Harness | `equipment` | `torso_armor` (`armor`) | evasion +4, tempo -1 | — | Heavy armor (+4 evasion, -1 tempo). |
| `everyday_top` | Fitted Top | `equipment` | `top` (`clothing`) | — | — | Everyday upper garment. |
| `everyday_bottom` | Tailored Bottoms | `equipment` | `bottom` (`clothing`) | — | — | Everyday lower garment; conceals Layer 1–2 gear when intact. |
| `formal_outfit` | Formal Ensemble | `costume` | `full_outfit` (`clothing`) | poise +1 | — | High-society attire (+1 poise, +1 magnetism in formal venues). |
| `risque_outfit` | Alluring Ensemble | `costume` | `full_outfit` (`clothing`) | magnetism +2, poise -1 | — | Revealing attire (+2 magnetism, -1 poise in formal venues). |
| `travel_boots` | Travel Boots | `equipment` | `footwear` (`clothing`) | — | — | Reliable everyday boots. |
| `underwear_top` | Fitted Underlayer Top | `equipment` | `underwear_top` (`underlayer`) | — | — | Layer 2 underlayer. |
| `underwear_bottom` | Fitted Underlayer Bottom | `equipment` | `underwear_bottom` (`underlayer`) | — | — | Layer 2 underlayer. |
| `tail_plug` | Tail Plug | `equipment` | `intimate_rear` (`skin_and_inserts`) | — | Timers: `static_floor` (q5m) | Static internal insert with attached tail (soft ceiling 40 arousal). |
| `vibrating_insert` | Active Pulsing Insert | `equipment` | `intimate_front` (`skin_and_inserts`) | — | Modes: `off`, `low` (+1/m arousal), `high` (+2/m arousal), `light_frequent`, `rare_strong`, `edging_cap` (+2/m arousal), `rapid_warmup` (+undefined/m arousal), `combat_pulse`; Timers: `idle_static` (q5m [off]), `high_pulse` (q10m [high]), `light_flutter` (q2m [light_frequent]), `rare_heavy_surge` (q20m [rare_strong]) | T2 multi-mode toy: Off (static cap 40), Low, High, Light Flutter, Rare Heavy Surge, Edging Cap (75), Rapid Warmup, and Combat-Triggered. |
| `chastity_lock_belt` | Locked Chastity Belt | `equipment` | `pelvis_gear` (`underlayer`) | locked | — | Layer 2 locked containment belt; occludes Layer 1 inserts and prevents shifting them. |
| `pony_boots` | Pony Boots | `equipment` | `footwear` (`clothing`) | evasion -1, tempo -2; blocks: `sprint` | — | Restrictive heeled boots (-1 evasion, -2 tempo, blocks sprint). |
| `hoof_mittens` | Hoof Mittens | `equipment` | `hands` (`gear_and_bonds`) | blocks: `weapon_use`, `two_handed`, `fine_manipulation`, `somatic_focus` | — | Padded enclosures blocking weapon_use, two_handed, fine_manipulation, and somatic_focus. |
| `body_harness` | Strapped Body Harness | `equipment` | `restraints_waist` (`gear_and_bonds`) | — | — | Open harness layered over clothing/skin without hiding what sits beneath. |
| `bridle_headgear` | Bridle & Blinkers | `equipment` | `headwear` (`gear_and_bonds`) | evasion -1 | — | Strapped headgear with optional blinkers (-1 evasion). |
| `recovery_tonic` | Recovery Tonic | `consumable` | — | — | Actives: `use` | Restores 2d6+4 HP. |
| `calming_draught` | Calming Draught | `consumable` | — | — | Actives: `use` | Restores 2d6 composure and lowers arousal by 20. |
| `lockpick_kit` | Lockpick Kit | `tool` | — | — | — | Required/helpful tool for picking simple locks and clasps. |
| `repair_kit` | Repair Kit | `tool` | — | — | — | Restores worn or damaged clothing and armor. |

---

## Restraints Catalog (20)

**Tightness Penalty / Step:** `2` · **Default Escape DC:** `12` · **Outer Layer Occlusion:** Yes

| Key | Zones | Layer | Tightness | Wear | Cut-Res | Lock | Blocks Capabilities | Escape Methods |
| --- | --- | --- | :---: | :---: | :---: | --- | --- | --- |
| `wrist_cuffs_front_long` | `wrists` | `gear_and_bonds` | `1/3` | `45` | No | simple (pick DC 12) | `two_handed` | `struggle` (13), `slip` (12), `pick` (12), `unlock`, `ally_rescue` |
| `wrist_cuffs_front_short` | `wrists` | `gear_and_bonds` | `2/3` | `55` | No | simple (pick DC 14) | `two_handed` | `struggle` (15), `slip` (14), `unlock`, `ally_rescue` |
| `wrist_cuffs_waist` | `wrists`, `waist` | `gear_and_bonds` | `2/3` | `60` | No | — | `weapon_use`, `two_handed` | `struggle` (15), `unlock`, `ally_rescue` |
| `wrist_cuffs_back_long` | `wrists` | `gear_and_bonds` | `1/3` | `50` | No | — | `weapon_use`, `two_handed`, `fine_manipulation` | `struggle` (14), `slip` (14), `ally_rescue` |
| `wrist_cuffs_back_short` | `wrists` | `gear_and_bonds` | `2/3` | `65` | Yes | — | `weapon_use`, `two_handed`, `fine_manipulation`, `somatic_focus` | `struggle` (16), `slip` (16), `unlock`, `ally_rescue` |
| `ankle_cuffs_long` | `ankles` | `gear_and_bonds` | `1/3` | `45` | No | — | `sprint` | `struggle` (13), `slip` (12), `ally_rescue` |
| `ankle_cuffs_short` | `ankles` | `gear_and_bonds` | `2/3` | `55` | No | — | `sprint`, `flee` | `struggle` (15), `slip` (14), `ally_rescue` |
| `spreader_bar` | `ankles` | `gear_and_bonds` | `2/3` | `65` | Yes | — | `sprint`, `flee` | `unlock`, `ally_rescue` |
| `frogtie` | `legs`, `ankles` | `gear_and_bonds` | `2/3` | `40` | No | — | `walk`, `sprint`, `flee` | `struggle` (15), `slip` (14), `cut` (12), `ally_rescue` |
| `bit_gag` | `mouth` | `gear_and_bonds` | `1/3` | `40` | No | — | `clear_speech`, `verbal_focus` | `slip` (13), `ally_rescue` |
| `ball_gag` | `mouth` | `gear_and_bonds` | `2/3` | `45` | No | — | `speech`, `clear_speech`, `verbal_focus` | `slip` (14), `ally_rescue` |
| `ring_gag` | `mouth` | `gear_and_bonds` | `1/3` | `45` | No | — | `clear_speech`, `verbal_focus` | `slip` (13), `ally_rescue` |
| `dildo_gag` | `mouth` | `gear_and_bonds` | `2/3` | `50` | No | — | `speech`, `clear_speech`, `verbal_focus` | `slip` (15), `ally_rescue` |
| `pet_muzzle` | `mouth` | `gear_and_bonds` | `1/3` | `45` | No | — | `clear_speech`, `verbal_focus` | `slip` (13), `ally_rescue` |
| `blindfold` | `eyes` | `gear_and_bonds` | `1/3` | `30` | No | — | `sight` | `slip` (12), `ally_rescue` |
| `sensory_hood` | `head`, `eyes` | `gear_and_bonds` | `2/3` | `50` | No | — | `sight`, `hearing` | `struggle` (14), `unlock`, `ally_rescue` |
| `leashed_collar` | `neck` | `gear_and_bonds` | `1/3` | `55` | No | — | `flee` | `struggle` (14), `unlock`, `ally_rescue` |
| `wall_anchor` | `neck`, `wrists` | `gear_and_bonds` | `2/3` | `75` | Yes | — | `flee`, `sprint` | `struggle` (17), `unlock`, `ally_rescue` |
| `hogtie` | `wrists`, `ankles`, `legs` | `gear_and_bonds` | `3/3` | `60` | No | — | `walk`, `sprint`, `flee`, `weapon_use`, `two_handed`, `fine_manipulation`, `somatic_focus` | `struggle` (18), `slip` (18), `ally_rescue` |
| `chastity_belt` | `pelvis` | `underlayer` | `2/3` | `80` | Yes | simple (pick DC 14) | — | `pick` (14), `unlock`, `ally_rescue` |

---

## Roles, Core Paths, Powers & Traits

### Roles

| Key | Label | Classes Allowed | Description |
| --- | --- | :---: | --- |
| `pc` | Protagonist | Yes | Player protagonist balancing Combat, Social, and Intimate pillars. |
| `companion` | Companion | Yes | Allied companion with full continuity across all three modes. |
| `npc` | NPC | No | Intelligent humanoid actor (merchants, guards, nobles, rivals). |
| `creature` | Creature | No | Non-humanoid monster, beast, or construct encounter. |

### Core Paths / Classes

| Key | Label | Primary Attrs | Starter Skills | Starter Items | Features (Level) |
| --- | --- | --- | --- | --- | --- |
| `vanguard` | Vanguard | `might`, `vigor` | `athletics`, `endurance`, `intimidation` | `balanced_blade`, `reinforced_vest` | Lv.1 **Iron Guard**, Lv.3 **Power Cleave**, Lv.5 **Lockdown Grip**, Lv.7 **Unbreakable** |
| `shadow` | Shadow | `grace`, `wits` | `stealth`, `acrobatics`, `thievery` | `utility_blade`, `concealed_vest`, `lockpick_kit` | Lv.1 **Quick Step**, Lv.3 **Slip & Disarm**, Lv.5 **Blindside**, Lv.7 **Ghost Key** |
| `specialist` | Specialist | `wits`, `resolve` | `lore`, `perception`, `discipline` | `tactical_focus`, `concealed_vest` | Lv.1 **Focus Ward**, Lv.3 **Tactical Burst**, Lv.5 **Counter-Signal**, Lv.7 **Mode Override** |
| `courtier` | Courtier | `allure`, `resolve` | `persuasion`, `seduction`, `insight` | `charm_fan`, `formal_outfit` | Lv.1 **Charming Smile**, Lv.3 **Leverage Call**, Lv.5 **Composure Shield**, Lv.7 **Velvet Command** |

### Powers & Perks (27)

| Key | Name | Mods | Summary |
| --- | --- | --- | --- |
| `iron_guard` | Iron Guard | — | 2 sta: +2 evasion/poise, halves incoming wear. |
| `power_cleave` | Power Cleave | — | 3 sta: +mastery*2 damage and heavy wear. |
| `lockdown_grip` | Lockdown Grip | — | 2 sta: advantage on Restrain/pin checks. |
| `unbreakable` | Unbreakable | — | 3 sta: ignore exhausted/flustered for 2 turns. |
| `quick_step` | Quick Step | — | 2 sta: +2 evasion / dodge & disengage. |
| `slip_and_disarm` | Slip & Disarm | — | 2 sta: advantage on slip / Expose maneuvers. |
| `blindside` | Blindside | — | 3 sta: +1d6 damage from stealth or flank. |
| `ghost_key` | Ghost Key | — | 3 sta: +2 on quiet pick or sabotage checks. |
| `focus_ward` | Focus Ward | — | 2 sta: +2 vs charm, arousal, or focus breaks. |
| `tactical_burst` | Tactical Burst | — | 3 sta: ranged/focus strike vs evasion or poise. |
| `counter_signal` | Counter-Signal | — | 2 sta: interrupt or analyze active gear/locks. |
| `mode_override` | Mode Override | — | 3 sta: remote set_item_mode at +2. |
| `charming_smile` | Charming Smile | — | 2 sta: +2 on social/seduction opener. |
| `leverage_call` | Leverage Call | — | 2 sta: +2 on mid-combat Parley or bluff. |
| `composure_shield` | Composure Shield | — | 2 sta: restore 1d6 + mod.resolve composure. |
| `velvet_command` | Velvet Command | — | 3 sta: push Hesitant target toward Swayed. |
| `poised_footwork` | Poised Footwork | evasion +1 | Evolved Quick Step: full evasion bonus in boots/heels and +1 acrobatics in Social/Intimate. |
| `velvet_tongue` | Velvet Tongue | magnetism +1 | Evolved Charming Smile: converts embarrassment into +2 on persuasion/seduction against attracted targets. |
| `still_mind` | Still Mind | poise +1 | Evolved Focus Ward: negates the next passive arousal tick source for 10 minutes when activated. |
| `bloodied_resolve` | Bloodied Resolve | — | +1 to attacks and discipline while below 50% HP. |
| `velvet_blade` | Velvet Blade | — | Spend stamina on opening turn to deal composure damage instead of HP. |
| `poker_face` | Poker Face | — | +2 to discipline & stealth checks concealing active gear or arousal. |
| `disarming_presence` | Disarming Presence | — | Once per scene, force a target opening roll against your poise. |
| `iron_composure` | Iron Composure | poise +1 | +1 poise and -15% passive arousal pressure from teasing. |
| `grace_under_burden` | Grace Under Burden | — | Ignore -1 of equipped footwear/gear tempo or acrobatics penalties. |
| `dislocate_and_slip` | Dislocate & Slip | — | +2 to slip escape checks against wrist/ankle bindings. |
| `calm_in_the_dark` | Calm in the Dark | — | Halves soft-impairment penalty from missing sight on close-range checks. |

### Traits

| Key | Name | Bypass Capabilities | Summary |
| --- | --- | --- | --- |
| `keen_touch` | Keen Touch | `fine_manipulation` | Can work simple clasps and familiar locks despite bulky gloves or mittens. |
| `sure_footed` | Sure-Footed | `sprint` | Maintains sprinting balance even in restrictive heeled footwear. |

---

## Achievements (12)

| Key | Title | Type | Modes | Criteria / `when` | Rewards (`onUnlock`) |
| --- | --- | :---: | --- | --- | --- |
| `bloodied_resolve` | Bloodied Resolve | Deterministic | — | Win a fight at less than 25% HP. (`stage.mode == "combat" && res.hp > 0 && res.hp < (actor.resMax.hp * 0.25)`) | +40 xp; grant `bloodied_resolve` |
| `velvet_blade` | Velvet Blade | AI-Evaluated | `combat`, `social` | End a hostile encounter without killing or drawing lethal steel. | +45 xp |
| `poker_face` | Poker Face | Deterministic | — | Pass a discipline or persuasion check while wearing active hidden gear at 40+ arousal. (`stage.mode == "social" && res.arousal >= 40 && res.composure > 0`) | +40 xp |
| `disarming_presence` | Disarming Presence | AI-Evaluated | `social`, `combat` | Defuse a noble or guard confrontation purely through charm or bluff. | +45 xp |
| `iron_composure` | Iron Composure | Deterministic | — | Survive 80+ arousal while still keeping composure above 0. (`res.arousal >= 80 && res.composure > 0`) | +50 xp |
| `grace_under_burden` | Grace Under Burden | AI-Evaluated | — | Prevail in two encounters or social scenes while wearing heavy armor or multi-part gear. | +45 xp |
| `dislocate_and_slip` | Dislocate & Slip | AI-Evaluated | — | Escape tight restraints (tightness >= 2) solo for the first time. | +40 xp |
| `calm_in_the_dark` | Calm in the Dark | AI-Evaluated | — | Keep composure and act decisively while blindfolded or gagged. | +50 xp |
| `keen_touch` | Keen Touch | AI-Evaluated | — | Undo or pick a lock or clasp while hindered. | trait `keen_touch`; +45 xp |
| `danced_through_danger` | Danced Through Danger | AI-Evaluated | — | Evade attacks while wearing restrictive footwear or gear (evolves Quick Step -> Poised Footwork). | +50 xp; emit cue |
| `blush_of_victory` | Blush of Victory | Deterministic | — | Win a high-stakes bluff while at 50+ arousal (evolves Charming Smile -> Velvet Tongue). (`stage.mode == "social" && res.arousal >= 50`) | +50 xp; emit cue |
| `still_waters` | Still Waters | Deterministic | — | Resist an arousal threshold cycle with composure > 0 (evolves Focus Ward -> Still Mind). (`res.climax_count >= 1 && res.composure > 0`) | +50 xp; emit cue |

---

## Checks, Spend Actions, Defeat Conditions & Chargen

### Checks

| ID | Label | Mode | Default DC | `totalExpr` | Outcomes |
| --- | --- | :---: | :---: | --- | --- |
| `skill_check` | Skill Check | `target_number` | `13` | `ch.main.sum + mod(effectiveAttr) + resultMod` | `crit`: Critical Success, `pass`: Success, `partial`: Near Miss / Partial, `fail`: Hard Failure |
| `attack` | Strike | `attack_vs_derived` | — | `ch.main.sum + mod(effectiveAttr) + derived.mastery + resultMod` | `crit`: Critical Hit, `fumble`: Critical Miss, `hit`: Hit, `miss`: Miss |
| `heavy_strike` | Heavy / Power Strike | `attack_vs_derived` | — | `ch.main.sum + mod.might + derived.mastery - 2 + resultMod` | `crit`: Crushing Crit, `hit`: Heavy Hit, `miss`: Miss |
| `tactical_strike` | Tactical / Special Strike | `attack_vs_derived` | — | `ch.main.sum + mod.wits + derived.mastery + resultMod` | `crit`: Tactical Crit, `hit`: Hit, `miss`: Miss |
| `grapple` | Grapple / Pin / Restrain | `opposed` | — | `ch.main.sum + max(mod.might, mod.grace) + derived.mastery + resultMod` | `win`: Control / Restrain, `lose`: Resisted |
| `taunt` | Taunt / Feint | `opposed` | — | `ch.main.sum + derived.magnetism + derived.mastery + resultMod` | `crit`: Rattling Crit, `win`: Hit, `lose`: Shrugged Off |
| `tease` | Tease / Seduce | `opposed` | — | `ch.main.sum + mod.allure + derived.mastery + resultMod` | `crit`: Overwhelming Tease, `win`: Hits Home, `lose`: Deflected |
| `parley` | Parley / De-escalate | `opposed` | — | `ch.main.sum + mod.allure + derived.mastery + resultMod` | `crit`: Truce Won, `pass`: Hesitant, `fumble`: Scorned, `fail`: Refused |
| `covert_touch` | Covert Touch / Hidden Trigger | `target_number` | `13` | `ch.main.sum + mod.grace + derived.mastery + resultMod` | `crit`: Seamless, `pass`: Discreet, `fail`: Spotted |
| `escape_restraint` | Escape Restraint | `target_number` | `12` | `ch.main.sum + max(mod.might, mod.grace) + resultMod` | `pass`: Escaped / Loosened, `fail`: Still Bound |
| `discipline_save` | Discipline / Composure Save | `target_number` | `12` | `ch.main.sum + mod.resolve + resultMod` | `pass`: Held Firm, `fail`: Shaken |
| `initiative` | Initiative | `target_number` | — | `ch.main.sum + derived.tempo` | — |

### Defeat / Subdual Conditions

| ID | Label | Priority | `when` | Actions |
| --- | --- | :---: | --- | --- |
| `hp_defeat` | Incapacitated (0 HP) | `100` | `res.hp <= 0` | emit cue |
| `captured_bound` | Captured / Subdued | `85` | `actor.activeRestraints.length >= 2 && res.composure <= 0` | apply `swayed`; emit cue |
| `sensual_submission` | Submitted (Sensual Contest) | `80` | `stage.combatRules == 'sensual_grapple' && (hasCondition('pinned') && (res.stamina <= 0 \|\| hasCondition('overwhelmed')))` | apply `swayed`; emit cue |

### Spend Actions

| ID | Label | Timing | Cost | Effect |
| --- | --- | :---: | --- | --- |
| `push_effort` | Push Effort (+2) | `pre_roll` | `2 stamina` | emit cue |
| `steel_nerves` | Steel Nerves | `anytime` | `2 stamina` | +1d6 + max(0, mod.resolve) composure |
| `catch_breath` | Catch Breath | `anytime` | `2 composure` | +1d6 + max(0, mod.vigor) stamina |


---

## Scaling & Reference Tables (31)

### Age Curves — Mortal / Humanoid (`age_mortal_modifiers`)

Kind: `list_1d` · Dice: `1d5`

| Range | Label | `key` | `ageSpan` | `might` | `grace` | `vigor` | `wits` | `resolve` | `allure` | `defaultSize` | `sizeStepDelta` | `allowIntimate` | `statusPoiseBonus` | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `1` | Child (~6–12) | child | 6-12 | `-5` | `0` | `-3` | `-2` | `-3` | `-1` | small | `-1` | `0` | `0` | Juvenile civilian only; strictly non-intimate worldbuilding and Social scenes. |
| `2` | Teen / Youth (~13–17) | teen | 13-17 | `-2` | `1` | `-1` | `-1` | `-2` | `0` | medium | `0` | `0` | `0` | Juvenile civilian only; strictly non-intimate worldbuilding and Social scenes. |
| `3` | Prime Adult (~18–45) | adult | 18-45 | `0` | `0` | `0` | `0` | `0` | `0` | medium | `0` | `1` | `0` | Standard adult baseline (0 modifiers across all attributes). |
| `4` | Mature (~46–64) | mature | 46-64 | `-1` | `-1` | `-1` | `1` | `1` | `0` | medium | `0` | `1` | `0` | Slight physical taper offset by seasoned wits and resolve. |
| `5` | Elder (~65+) | elder | 65+ | `-3` | `-3` | `-3` | `2` | `3` | `0` | medium | `0` | `1` | `1` | Frailer frame compensated by high mental fortitude and standing (+1–2 status poise). |

### Age Curves — Apex / Magical Growth (`age_apex_growth`)

Kind: `list_1d` · Dice: `1d4`

| Range | Label | `key` | `size` | `tier` | `targetLevel` | `might` | `grace` | `vigor` | `wits` | `resolve` | `allure` | `naturalArmor` | `poiseBonus` | `hpMult` | `mastery` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `1` | Wyrmling | wyrmling | small | T1 | `4` | `12` | `12` | `12` | `10` | `10` | `10` | `1` | `0` | `0.8` | `2` |
| `2` | Young Apex | young | large | T2 | `9` | `15` | `14` | `15` | `13` | `13` | `13` | `3` | `1` | `1` | `4` |
| `3` | Adult Apex | adult | huge | T3 | `14` | `18` | `15` | `18` | `16` | `16` | `16` | `5` | `1` | `1.25` | `5` |
| `4` | Ancient / Apex | ancient | gargantuan | T4 | `19` | `20` | `16` | `20` | `18` | `18` | `18` | `6` | `2` | `1.5` | `6` |

### Creature Size Categories (`creature_size_modifiers`)

Kind: `list_1d` · Dice: `1d6`

| Range | Label | `key` | `sizeStep` | `heightRange` | `evasionMod` | `stealthMod` | `forceGrappleMod` | `intimidationMod` | `carryMult` | `monsterHpMult` | `monsterHpMultMax` | `reachFt` | `minRestraintTier` | `rigidFitTolerance` | `flexibleFitTolerance` | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `1` | Tiny | tiny | `-2` | < 2.5 ft | `2` | `4` | `-4` | `-2` | `0.25` | `0.5` | `0.5` | `5` | T0 | `0` | `1` | Fits tiny gaps; requires specialized cages or enclosures. |
| `2` | Small | small | `-1` | 2.5-4.5 ft | `1` | `2` | `-2` | `-1` | `0.5` | `0.8` | `0.8` | `5` | T0 | `0` | `1` | Easily lifted or pinned by Medium+; needs tailored gear. |
| `3` | Medium | medium | `0` | 4.5-7.5 ft | `0` | `0` | `0` | `0` | `1` | `1` | `1` | `5` | T0 | `0` | `1` | Baseline for standard clothing, armor, and restraints; shapeshifters adopt Medium physical modifiers. |
| `4` | Large | large | `1` | 7.5-14 ft | `-1` | `-2` | `2` | `1` | `2` | `1` | `1.15` | `10` | T2 | `0` | `1` | Lifts Medium easily; requires T2+ reinforced restraints. |
| `5` | Huge | huge | `2` | 14-28 ft | `-2` | `-4` | `4` | `2` | `4` | `1.25` | `1.25` | `15` | T3 | `0` | `1` | Immune to mundane humanoid grapples/cuffs without magic or siege chains. |
| `6` | Gargantuan | gargantuan | `3` | 28+ ft | `-3` | `-6` | `6` | `3` | `8` | `1.5` | `1.5` | `20` | T4 | `0` | `1` | Environmental-scale threat; requires siege or arcane bindings. |

### Actor & Creature Role Scaling Templates (`actor_role_templates`)

Kind: `list_1d` · Dice: `1d5`

| Range | Label | `key` | `defaultRole` | `attrArray` | `hpMult` | `xpPerLevel` | `baseTrainedSkills` | `shieldHpRatio` | `evenLevelAttrCap` | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `1` | Civilian | civilian | npc | 10,10,10,10,10,10 | `1` | `15` | `1` | `0` | `20` | Lv. 1 baseline + Mortal Age Curve + optional +1 occupation nudge and 1 trained skill. |
| `2` | Minion | minion | creature | 12,11,10,10,9,8 | `0.6` | `15` | `1` | `0` | `20` | Swarm or minor threat; fast defeat in 1–2 hits. |
| `3` | Standard NPC / Creature | standard | npc | 14,13,12,11,10,8 | `1` | `25` | `3` | `0` | `20` | Full named NPC, companion, or standard level-appropriate monster (+1 attr per even level). |
| `4` | Elite | elite | creature | 15,13,12,11,10,9 | `1.3` | `32` | `3` | `0.15` | `20` | +30% HP lieutenant or mini-boss; optional minor ward shield. |
| `5` | Boss / Apex | boss | creature | 16,14,13,12,11,10 | `1.5` | `40` | `4` | `0.3` | `20` | +50% HP and/or shield pool so solo encounters last 5–8 turns without breaking bounded evasion/poise. |

### Social & Intimate Susceptibility Tiers (`susceptibility_tiers`)

Kind: `list_1d` · Dice: `1d5`

| Range | Label | `key` | `poiseBonus` | `arousalResistMod` | `requiresComposureBreak` | `minLevelOrTribute` | `mindless` | `allowsIntimate` | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `1` | Vulnerable | vulnerable | `-1` | `-2` | `0` | `0` | `0` | `1` | Easily swayed, flustered, or open to peaceful/intimate resolution. |
| `2` | Standard | standard | `0` | `0` | `0` | `0` | `0` | `1` | Normal Composure Shield and disposition contest rules apply. |
| `3` | Stoic | stoic | `1` | `2` | `1` | `0` | `0` | `1` | High discipline; resists intimate/social shifts until Composure drops below 50% or is broken. |
| `4` | Imperious | imperious | `2` | `4` | `1` | `15` | `0` | `1` | Endgame sovereign or apex entity; demands equal standing (Lv. 15+), major tribute, or broken Composure. |
| `5` | Immune (Mindless) | immune | `0` | `99` | `0` | `0` | `1` | `0` | Mindless ooze, construct, or hazard; omits Composure and is immune to Taunt, Tease, Parley, and Arousal. |

### Item Rarity Tiers & Budgets (T0–T4) (`item_tier_budgets`)

Kind: `list_1d` · Dice: `1d5`

| Range | Label | `tier` | `rarity` | `minLevel` | `maxLevel` | `weaponHitBonus` | `maxArmorEvasion` | `maxArmorPoise` | `maxItemAttrBonus` | `totalGearAttrCap` | `totalMagicDefCap` | `restraintEscapeDc` | `restraintWear` | `activeToyDotMin` | `activeToyDotMax` | `activeToyPulseMin` | `activeToyPulseMax` | `priceMinSp` | `priceMaxSp` | `favorCostMin` | `favorCostMax` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `1` | T0 Common (Mundane) | T0 | Common | `1` | `3` | `0` | `0` | `0` | `0` | `4` | `4` | `10` | `30` | `0` | `0` | `0` | `0` | `10` | `80` | `0` | `0` |
| `2` | T1 Uncommon (Masterwork) | T1 | Uncommon | `3` | `6` | `1` | `1` | `1` | `1` | `4` | `4` | `12` | `45` | `1` | `1.5` | `4` | `6` | `100` | `400` | `0` | `0` |
| `3` | T2 Rare (Enchanted) | T2 | Rare | `6` | `10` | `2` | `2` | `2` | `2` | `4` | `4` | `14` | `60` | `1.5` | `2.5` | `6` | `9` | `500` | `1500` | `0` | `1` |
| `4` | T3 Epic (Renowned) | T3 | Epic | `10` | `15` | `3` | `2` | `2` | `2` | `4` | `4` | `16` | `80` | `2.5` | `3` | `10` | `12` | `2500` | `6000` | `2` | `4` |
| `5` | T4 Legendary / Relic | T4 | Legendary | `15` | `20` | `4` | `3` | `2` | `3` | `4` | `4` | `18` | `100` | `3` | `4` | `15` | `15` | `10000` | `25000` | `4` | `8` |

### Weapon Damage Curves by Archetype (T0–T4) (`weapon_archetype_curves`)

Kind: `list_1d` · Dice: `1d5`

| Range | Label | `key` | `scalingStat` | `damageResource` | `T0` | `T1` | `T2` | `T3` | `T4` | `bonusArousalT2` | `bonusArousalT3` | `bonusArousalT4` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `1` | Light / Finesse | light_finesse | mod.grace | hp | 1d6 | 1d6 + 1 | 1d8 + 2 | 2d6 + 3 | 2d8 + 4 | `0` | `0` | `0` |
| `2` | Standard / Versatile | standard_versatile | derived.force | hp | 1d8 | 1d8 + 1 | 2d6 + 2 | 2d8 + 3 | 2d10 + 4 | `0` | `0` | `0` |
| `3` | Heavy / Two-Handed | heavy_two_handed | derived.force | hp | 1d10 | 2d6 + 1 | 2d8 + 2 | 2d10 + 3 | 3d8 + 4 | `0` | `0` | `0` |
| `4` | Tactical / Focus | tactical_focus | mod.wits | hp | 1d6 | 1d8 + 1 | 2d6 + 2 | 2d8 + 3 | 2d10 + 4 | `0` | `0` | `0` |
| `5` | Courtly / Charm | courtly_charm | derived.magnetism | composure | 1d6 | 1d6 + 1 | 1d8 + 2 | 2d6 + 3 | 2d8 + 4 | `3` | `6` | `10` |

### Intimate Gear & Active Toy Profiles (`intimate_gear_profiles`)

Kind: `list_1d` · Dice: `1d3`

| Range | Label | `key` | `sourceTag` | `dotMinPerMin` | `dotMaxPerMin` | `softCeiling` | `pulse10mMin` | `pulse10mMax` | `idleFallbackKey` | `canTriggerMaxCycle` | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `1` | Containment & Restraints | containment_restraint | containment_restraint | `0` | `0.5` | `0` | `0` | `0` | containment_restraint | `0` | 0 arousal/min for T0–T2; optional +0.25–0.5/min for enchanted T3–T4 pieces. |
| `2` | Static Internal Inserts & Clamps | static_insert | static_insert | `0.5` | `1.5` | `40` | `0` | `4` | static_insert | `0` | Uses sourceTag 'static_insert' so core hook enforces soft ceiling 40; never triggers onMaxCycle alone. |
| `3` | Active / Enchanted Stimulation Toys | active_toy | active_toy | `1.5` | `4` | `100` | `6` | `15` | static_insert | `1` | Active modes push to 100; idle/Off mode falls back to static_insert (+0.5–1.5/min, soft ceiling 40). |

### Tier-Scaled XP & Cross-Pillar Income (T0–T4) (`xp_and_income_tiers`)

Kind: `list_1d` · Dice: `1d5`

| Range | Label | `tier` | `minLevel` | `maxLevel` | `minorBeatXp` | `standardSceneXp` | `majorClimaxXp` | `combatCoinMinSp` | `combatCoinMaxSp` | `socialCoinMinSp` | `socialCoinMaxSp` | `socialFavorMin` | `socialFavorMax` | `intimateCoinMinSp` | `intimateCoinMaxSp` | `intimateFavorMin` | `intimateFavorMax` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `1` | T0 (Lv. 1–3) | T0 | `1` | `3` | `20` | `35` | `60` | `25` | `60` | `20` | `50` | `0` | `1` | `15` | `40` | `0` | `1` |
| `2` | T1 (Lv. 3–6) | T1 | `3` | `6` | `40` | `75` | `125` | `100` | `300` | `100` | `200` | `1` | `1` | `100` | `200` | `1` | `1` |
| `3` | T2 (Lv. 6–10) | T2 | `6` | `10` | `75` | `150` | `250` | `400` | `1000` | `300` | `800` | `1` | `2` | `300` | `600` | `2` | `2` |
| `4` | T3 (Lv. 10–15) | T3 | `10` | `15` | `140` | `280` | `450` | `1500` | `3500` | `1000` | `2500` | `2` | `3` | `1000` | `2000` | `2` | `3` |
| `5` | T4 (Lv. 15–20) | T4 | `15` | `20` | `225` | `450` | `750` | `5000` | `10000` | `5000` | `10000` | `4` | `6` | `5000` | `10000` | `4` | `6` |

### Appearance — Build (`appearance_build`)

Kind: `list_1d` · Dice: `1d6`

| Range | Label | `key` | `prose` | `imageTags` |
| --- | --- | --- | --- | --- |
| `1` | Slender | slender | slender and lithe | slender, lithe |
| `2` | Athletic | athletic | lean and athletic | athletic, toned |
| `3` | Wiry | wiry | wiry and agile | lean, wiry |
| `4` | Curvy | curvy | softly curved figure | curvy |
| `5` | Broad | broad | broad-shouldered and solid | broad shoulders, muscular |
| `6` | Sturdy | sturdy | sturdy, compact frame | sturdy build |

### Appearance — Skin (`appearance_skin`)

Kind: `list_1d` · Dice: `1d6`

| Range | Label | `key` | `prose` | `imageTags` |
| --- | --- | --- | --- | --- |
| `1` | Pale Freckled | pale_freckled | pale freckled skin | pale skin, freckles |
| `2` | Fair Warm | fair_warm | fair warm skin | fair skin |
| `3` | Golden | golden | sunlit golden skin | light tan skin |
| `4` | Olive | olive | warm olive skin | olive skin |
| `5` | Bronze | bronze | rich bronze skin | dark skin, bronze skin |
| `6` | Umber | umber | deep umber skin | dark skin |

### Appearance — Hair Color (`appearance_hair_color`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label | `key` | `prose` | `imageTags` |
| --- | --- | --- | --- | --- |
| `1` | Raven | raven | raven-black hair | black hair |
| `2` | Chestnut | chestnut | chestnut-brown hair | brown hair |
| `3` | Auburn | auburn | warm auburn hair | auburn hair |
| `4` | Blonde | blonde | golden-blonde hair | blonde hair |
| `5` | Copper | copper | copper-red hair | red hair |
| `6` | Silver | silver | ash-silver hair | silver hair |
| `7` | Honey | honey | honey-brown hair | light brown hair |
| `8` | Espresso | espresso | dark espresso hair | dark brown hair |

### Appearance — Hair Style (`appearance_hair_style`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label | `key` | `prose` | `imageTags` |
| --- | --- | --- | --- | --- |
| `1` | Loose Long | loose_long | worn loose past the shoulders | long hair, loose hair |
| `2` | Low Bun | low_bun | gathered in a neat low bun | hair bun, low bun |
| `3` | Side Braid | side_braid | in a loose side braid | side braid, long hair |
| `4` | Cropped | cropped | cropped short and tousled | short hair, messy hair |
| `5` | High Ponytail | high_ponytail | tied back in a high ponytail | high ponytail |
| `6` | Sleek Bob | sleek_bob | cut in a sleek chin-length bob | bob cut, short hair |
| `7` | Soft Waves | soft_waves | falling in soft shoulder-length waves | medium hair, wavy hair |
| `8` | Twin Braids | twin_braids | woven into twin braids | twin braids |

### Appearance — Eye Color (`appearance_eye_color`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label | `key` | `prose` | `imageTags` |
| --- | --- | --- | --- | --- |
| `1` | Amber | amber | warm amber eyes | amber eyes |
| `2` | Emerald | emerald | clear emerald eyes | green eyes |
| `3` | Slate Blue | slate_blue | cool slate-blue eyes | blue eyes |
| `4` | Hazel | hazel | deep hazel eyes | hazel eyes |
| `5` | Espresso | espresso | dark espresso eyes | brown eyes |
| `6` | Silver-Grey | silver_grey | pale silver-grey eyes | grey eyes |
| `7` | Violet | violet | bright violet eyes | purple eyes |
| `8` | Golden | golden | sharp golden eyes | yellow eyes |

### Appearance — Base Chest Anatomy (Adult Only) (`appearance_anatomy_chest`)

Kind: `list_1d` · Dice: `1d4`

| Range | Label | `key` | `prose` | `imageTags` | `imageRating` |
| --- | --- | --- | --- | --- | --- |
| `1` | Modest | modest | a slender, modest bare chest | small breasts, nude | explicit |
| `2` | Balanced | balanced | a balanced, softly rounded bare chest | medium breasts, nude | explicit |
| `3` | Full | full | a full, softly contoured bare chest | large breasts, nude | explicit |
| `4` | Toned | toned | a lean, toned bare chest | toned chest, nude | explicit |

### Appearance — Base Front Anatomy (Adult Only) (`appearance_anatomy_front`)

Kind: `list_1d` · Dice: `1d4`

| Range | Label | `key` | `prose` | `imageTags` | `imageRating` |
| --- | --- | --- | --- | --- | --- |
| `1` | Smooth | smooth | smooth bare skin along the lower hips | nude, bare hips | explicit |
| `2` | Trimmed | trimmed | neatly kept bare lower contour | nude, bare hips | explicit |
| `3` | Toned | toned | lean, defined bare hips and waist | nude, toned abdomen | explicit |
| `4` | Soft | soft | softly curved bare hips and waist | nude, wide hips | explicit |

### Appearance — Base Rear Anatomy (Adult Only) (`appearance_anatomy_rear`)

Kind: `list_1d` · Dice: `1d4`

| Range | Label | `key` | `prose` | `imageTags` | `imageRating` |
| --- | --- | --- | --- | --- | --- |
| `1` | Firm | firm | a firm, athletic bare silhouette | toned rear, nude | questionable |
| `2` | Slender | slender | a slender, tapered bare silhouette | slender rear, nude | questionable |
| `3` | Curved | curved | a plush, rounded bare silhouette | curvy rear, nude | questionable |
| `4` | Broad | broad | a solid, sculpted bare silhouette | sculpted rear, nude | questionable |

### Gender Presentation (`actor_genders`)

Kind: `list_1d` · Dice: `1d3`

| Range | Label | `key` |
| --- | --- | --- |
| `1` | Female | female |
| `2` | Male | male |
| `3` | Androgynous | androgynous |

### Appearance — Hair Style (Female) (`appearance_hair_style_female`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label | `key` | `prose` | `imageTags` |
| --- | --- | --- | --- | --- |
| `1` | Loose Long | loose_long | worn loose past the shoulders | long hair, loose hair |
| `2` | Low Bun | low_bun | gathered in a neat low bun | hair bun, low bun |
| `3` | Side Braid | side_braid | in a loose side braid | side braid, long hair |
| `4` | High Ponytail | high_ponytail | tied back in a high ponytail | high ponytail |
| `5` | Sleek Bob | sleek_bob | cut in a sleek chin-length bob | bob cut, short hair |
| `6` | Soft Waves | soft_waves | falling in soft shoulder-length waves | medium hair, wavy hair |
| `7` | Twin Braids | twin_braids | woven into twin braids | twin braids |
| `8` | Half-Up | half_up | styled half-up with trailing locks | half updo, long hair |

### Appearance — Hair Style (Male) (`appearance_hair_style_male`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label | `key` | `prose` | `imageTags` |
| --- | --- | --- | --- | --- |
| `1` | Short Neat | short_neat | cropped neat and brushed cleanly | short hair, neat hair |
| `2` | Tousled Crop | tousled_crop | cropped short and tousled | short hair, messy hair |
| `3` | Swept Back | swept_back | swept back cleanly from the brow | short hair, slicked back |
| `4` | Undercut | undercut | trimmed close at the sides with length on top | undercut, short hair |
| `5` | Shoulder-Length | shoulder_length | falling loosely to the shoulders | medium hair, loose hair |
| `6` | Low Tie | low_tie | tied back at the nape | low ponytail, long hair |
| `7` | Warrior Knot | warrior_knot | gathered in a tight topknot | topknot, hair bun |
| `8` | Shaggy Fringe | shaggy_fringe | falling in a layered shaggy fringe | medium hair, parted bangs |

### Appearance — Base Chest Anatomy (Female) (`appearance_anatomy_chest_female`)

Kind: `list_1d` · Dice: `1d4`

| Range | Label | `key` | `prose` | `imageTags` | `imageRating` |
| --- | --- | --- | --- | --- | --- |
| `1` | Small | small | small, delicate breasts | small breasts, nude | explicit |
| `2` | Medium | medium | balanced, softly rounded breasts | medium breasts, nude | explicit |
| `3` | Full | full | full, generous breasts | large breasts, nude | explicit |
| `4` | Flat | flat | a slender, flat chest | flat chest, nude | explicit |

### Appearance — Base Chest Anatomy (Male) (`appearance_anatomy_chest_male`)

Kind: `list_1d` · Dice: `1d4`

| Range | Label | `key` | `prose` | `imageTags` | `imageRating` |
| --- | --- | --- | --- | --- | --- |
| `1` | Lean | lean | a lean, narrow bare chest | lean, male chest, nude | explicit |
| `2` | Toned | toned | a toned, defined bare chest | toned, pectorals, nude | explicit |
| `3` | Broad | broad | a broad, muscular bare chest | muscular male, pectorals, nude | explicit |
| `4` | Soft | soft | a smooth, unhurried bare chest | male chest, nude | explicit |

### Appearance — Base Front Anatomy (Female) (`appearance_anatomy_front_female`)

Kind: `list_1d` · Dice: `1d4`

| Range | Label | `key` | `prose` | `imageTags` | `imageRating` |
| --- | --- | --- | --- | --- | --- |
| `1` | Smooth | smooth | smooth bare skin along the lower hips | nude, bare hips, hairless | explicit |
| `2` | Trimmed | trimmed | neatly kept bare lower contour | nude, bare hips, trimmed | explicit |
| `3` | Toned | toned | lean, defined lower abdomen and hips | nude, toned abdomen, slim hips | explicit |
| `4` | Soft | soft | softly curved bare hips and waist | nude, wide hips, soft stomach | explicit |

### Appearance — Base Front Anatomy (Male) (`appearance_anatomy_front_male`)

Kind: `list_1d` · Dice: `1d4`

| Range | Label | `key` | `prose` | `imageTags` | `imageRating` |
| --- | --- | --- | --- | --- | --- |
| `1` | Lean | lean | narrow, lean bare hips and abdomen | nude, male, slim waist | explicit |
| `2` | Defined | defined | a defined bare abdomen and tapered hips | nude, male, abs | explicit |
| `3` | Trimmed | trimmed | neatly trimmed bare lower torso | nude, male, trimmed | explicit |
| `4` | Broad | broad | a solid, thick-waisted bare torso | nude, male, broad hips | explicit |

### Appearance — Base Rear Anatomy (Female) (`appearance_anatomy_rear_female`)

Kind: `list_1d` · Dice: `1d4`

| Range | Label | `key` | `prose` | `imageTags` | `imageRating` |
| --- | --- | --- | --- | --- | --- |
| `1` | Slender | slender | a slender, graceful bare silhouette | slender rear, nude | questionable |
| `2` | Firm | firm | a firm, athletic bare silhouette | toned rear, nude | questionable |
| `3` | Curved | curved | a plush, rounded bare silhouette | curvy rear, nude | questionable |
| `4` | Full | full | a full, softly flared bare silhouette | large rear, nude | questionable |

### Appearance — Base Rear Anatomy (Male) (`appearance_anatomy_rear_male`)

Kind: `list_1d` · Dice: `1d4`

| Range | Label | `key` | `prose` | `imageTags` | `imageRating` |
| --- | --- | --- | --- | --- | --- |
| `1` | Lean | lean | a lean, narrow bare rear silhouette | lean male, rear, nude | questionable |
| `2` | Firm | firm | a firm, muscular bare rear silhouette | muscular rear, male, nude | questionable |
| `3` | Tapered | tapered | a tapered, athletic bare back and hips | athletic male, rear, nude | questionable |
| `4` | Broad | broad | a solid, broad-hipped bare silhouette | broad male, rear, nude | questionable |

### Toy Vibration Frequency, Strength & Reactive Mode Profiles (`toy_vibration_profiles`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label | `key` | `intervalMin` | `strengthMin` | `strengthMax` | `cap` | `trigger` | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `1` | Light Frequent | light_frequent | `2` | `1` | `3` | `100` | timer | Frequent soft flutters that tease attention without immediately overwhelming. |
| `2` | Steady Moderate | steady_moderate | `5` | `4` | `6` | `100` | timer | Predictable moderate pulses that steadily build pressure. |
| `3` | Rare Strong | rare_strong | `20` | `12` | `18` | `100` | timer | Long quiet stretches punctuated by jarring, breathless surges. |
| `4` | Erratic Burst | erratic_burst | `8` | `6` | `14` | `100` | interval_expr | Unpredictable randomized intervals keep the wearer constantly braced. |
| `5` | Edging Cap | edging_cap | `1` | `2` | `3` | `75` | max_target | Automatically tapers off before crossing its arousal ceiling. |
| `6` | Rapid Warmup | rapid_warmup | `1` | `1` | `4` | `100` | per_minute_expr | Surges eagerly when arousal is low, then eases into a steady simmer. |
| `7` | Combat-Triggered | combat_triggered | `0` | `6` | `10` | `100` | on_check | Quiet at rest, spiking sharply whenever the wearer attacks in combat. |
| `8` | Composure Hunter | composure_hunter | `1` | `3` | `5` | `100` | when_expr | Activates only once composure cracks or fluster sets in. |

### Tri-State Character Names (`tri_state_names`)

Kind: `list_1d` · Dice: `1d14`

| Range | Label |
| --- | --- |
| `1` | Haldor |
| `2` | Maren |
| `3` | Tomas |
| `4` | Britta |
| `5` | Owen |
| `6` | Signe |
| `7` | Jules |
| `8` | Hanna |
| `9` | Linden |
| `10` | Greta |
| `11` | Martin |
| `12` | Nora |
| `13` | Conrad |
| `14` | Ingrid |

### Tri-State Character Names (Female) (`tri_state_names_female`)

Kind: `list_1d` · Dice: `1d12`

| Range | Label |
| --- | --- |
| `1` | Maren |
| `2` | Britta |
| `3` | Signe |
| `4` | Hanna |
| `5` | Greta |
| `6` | Nora |
| `7` | Ingrid |
| `8` | Linnea |
| `9` | Petra |
| `10` | Sabine |
| `11` | Tamsin |
| `12` | Willa |

### Tri-State Character Names (Male) (`tri_state_names_male`)

Kind: `list_1d` · Dice: `1d12`

| Range | Label |
| --- | --- |
| `1` | Haldor |
| `2` | Tomas |
| `3` | Owen |
| `4` | Martin |
| `5` | Conrad |
| `6` | Bramwell |
| `7` | Henrik |
| `8` | Jonas |
| `9` | Lukas |
| `10` | Matthias |
| `11` | Rasmus |
| `12` | Willem |

### Tri-State Character Names (Androgynous) (`tri_state_names_androgynous`)

Kind: `list_1d` · Dice: `1d12`

| Range | Label |
| --- | --- |
| `1` | Jules |
| `2` | Linden |
| `3` | Robin |
| `4` | Ellis |
| `5` | Hollis |
| `6` | Maris |
| `7` | Merritt |
| `8` | Quinlan |
| `9` | Sable |
| `10` | Shiloh |
| `11` | Sutton |
| `12` | Vale |


---

## Hooks, Observer Routing & Context Summary

### Ruleset Hooks

| ID | Trigger | Priority | `when` | Actions |
| --- | --- | :---: | --- | --- |
| `composure_overflow_to_arousal` | `onResourceDelta` | `95` | `tx.resource == 'composure' && tx.delta < 0 && res.composure + tx.delta < 0` | -(res.composure + tx.delta) arousal |
| `static_insert_soft_ceiling` | `onResourceDelta` | `90` | `tx.resource == 'arousal' && tx.sourceTag == 'static_insert' && tx.delta > 0` | modify tx = `max(0, min(tx.delta, 40 - res.arousal))` |
| `arousal_additive_mult_cap` | `onResourceDelta` | `85` | `tx.resource == 'arousal' && tx.delta > 0 && tx.sourceTag != 'static_insert'` | modify tx = `floor(tx.delta * min(2.5, 1 + (hasCondition('flustered') ? 0.5 : 0) + (hasCondition('exposed') ? 0.5 : 0) + ((!hasCapability('sight') && !hasCapability('speech')) ? 0.25 : (!hasCapability('sight') ? 0.15 : 0)) + min(0.6, (res.climax_count > 0 ? res.climax_count : 0) * 0.15)))` |

### Observer Intent Routing

| Intent Key | Routes To | Description |
| --- | --- | --- |
| `attack` | `attack` | Making a melee, finesse, or ranged attack |
| `grapple` | `grapple` | Grappling, pinning, or restraining someone |
| `parley` | `parley` | Offering terms or de-escalating mid-combat |
| `tease` | `tease` | Flirting, teasing, or seducing a target |
| `covert_touch` | `covert_touch` | Secretly touching or triggering hidden gear in social company |
| `escape` | `escape_restraint` | Struggling or slipping free from restraints |
| `skill_check` | `skill_check` | Attempting stealth, lockpicking, perception, or persuasion |

### Progression & Context Budgets

- **Progression:** `xp_levels` · `xpCurveExpr`: `100 * actor.level` · `maxLevelsPerSession`: `2`
- **Context Budgets:** Memory `1400` chars · AN `750` chars · In-Scene Actors `4`
- **Companion Sync:** Default role `companion` · WTH minute sync: Yes
