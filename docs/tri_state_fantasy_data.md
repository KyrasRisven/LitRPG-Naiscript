# Tri-State LitRPG: Fantasy — Lorebook Data Reference

> **ID:** `tri_state_fantasy` · **Version:** `v1.0.4` · **Schema:** `v17` · **Extends:** `tri_state_core`
> High-fantasy setting expansion extending tri_state_core with 8 playable lineages, 4 fantasy classes, 22 tiered weapons/attire/relics/intimate items, 6 fantasy restraints, 5 fantasy conditions, 8 powers, 2 traits, 6 achievements, realm regions, 10 GDD starter enemies, and encounter/loot/weather tables.
> *Auto-generated from `lorebooks/tri_state_fantasy.lorebook` via `scripts/build_tri_state_fantasy_lorebook.mjs`. Do not edit by hand — rebuild the lorebook to update.*

## Table of Contents

- [Scene Modes & Stage Fields](#scene-modes-stage-fields)
- [Conditions](#conditions)
- [Items Catalog (22)](#items-catalog-22)
- [Restraints Catalog (6)](#restraints-catalog-6)
- [Roles, Core Paths, Powers & Traits](#roles-core-paths-powers-traits)
- [Achievements (6)](#achievements-6)
- [Scaling & Reference Tables (9)](#scaling-reference-tables-9)
- [Hooks, Observer Routing & Context Summary](#hooks-observer-routing-context-summary)

---

## Scene Modes & Stage Fields

### Stage Fields

| Key | Label | Kind | Default | Options |
| --- | --- | :---: | :---: | --- |
| `realmRegion` | Realm | `enum` | `High Kingdom` | `High Kingdom`, `Border Wilds`, `Sylvan Grove`, `Arcane Spire`, `Gilded Court`, `Under-Crypt` |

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

## Items Catalog (22)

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
| `runic_crystal_plug` | Runic Crystal Insert | `equipment` | `intimate_front` (`skin_and_inserts`) | — | Modes: `idle`, `warm` (+1.5/m arousal), `pulsing` (+2.5/m arousal); Timers: `idle_static` (q5m [idle]), `pulse_burst` (q10m [pulsing]) | T3 arcane crystal insert: Idle (static soft cap 40), Warm (+1.5/min), Pulsing (+2.5/min + 10/10m). |
| `sovereign_bonded_collar` | Bonded Sovereign Collar | `curse` | `neck_restraint` (`gear_and_bonds`) | locked; cursed | — | T4 relic collar sealed by a hidden sovereign curse requiring both signet key and sanctuary ritual. |
| `healing_draught` | Crimson Healing Draught | `consumable` | — | — | Actives: `drink` | Restores 2d6+6 HP. |
| `dryad_pollen_vial` | Clarified Dryad Balm | `consumable` | — | — | Actives: `apply` | Restores 2d6+2 composure and clears Aphrodisiac Mist. |
| `ward_talisman` | Runed Ward Talisman | `consumable` | — | — | Actives: `activate` | Grants Arcane-Warded (+1 evasion, +1 poise) for 30 minutes. |

---

## Restraints Catalog (6)

**Tightness Penalty / Step:** `2` · **Default Escape DC:** `12` · **Outer Layer Occlusion:** Yes

| Key | Zones | Layer | Tightness | Wear | Cut-Res | Lock | Blocks Capabilities | Escape Methods |
| --- | --- | --- | :---: | :---: | :---: | --- | --- | --- |
| `hemp_rope_binds` | `wrists` | `gear_and_bonds` | `1/3` | `30` | No | — | `two_handed`, `fine_manipulation` | `struggle` (10), `slip` (10), `cut` (10), `ally_rescue` |
| `iron_watch_cuffs` | `wrists` | `gear_and_bonds` | `2/3` | `50` | Yes | simple (pick DC 12) | `weapon_use`, `two_handed`, `fine_manipulation` | `struggle` (13), `slip` (12), `pick` (12), `unlock`, `ally_rescue` |
| `snaring_vines` | `wrists`, `ankles` | `gear_and_bonds` | `1/3` | `40` | No | — | `sprint`, `flee`, `two_handed` | `struggle` (12), `slip` (12), `cut` (11), `ally_rescue` |
| `runic_manacles` | `wrists` | `gear_and_bonds` | `2/3` | `80` | Yes | arcane (pick DC 16) | `weapon_use`, `two_handed`, `fine_manipulation`, `somatic_focus` | `struggle` (16), `pick` (16), `unlock`, `ally_rescue` |
| `arachne_cocoon` | `wrists`, `legs`, `ankles` | `gear_and_bonds` | `3/3` | `70` | No | — | `walk`, `sprint`, `flee`, `weapon_use`, `two_handed`, `fine_manipulation`, `somatic_focus` | `struggle` (16), `cut` (15), `ally_rescue` |
| `crystal_keepsake_bind` | `wrists`, `neck` | `gear_and_bonds` | `3/3` | `100` | Yes | crystal (pick DC 19) | `weapon_use`, `two_handed`, `fine_manipulation`, `somatic_focus`, `flee` | `struggle` (19), `unlock`, `ally_rescue` |

---

## Roles, Core Paths, Powers & Traits

### Core Paths / Classes

| Key | Label | Primary Attrs | Starter Skills | Starter Items | Features (Level) |
| --- | --- | --- | --- | --- | --- |
| `knight_errant` | Knight-Errant | `might`, `resolve` | `athletics`, `intimidation`, `discipline` | `oathblade`, `brigandine_coat` | Lv.1 **Oath of Steel**, Lv.3 **Bulwark Challenge**, Lv.5 **Lockdown Grip**, Lv.7 **Unbreakable** |
| `arcanist` | Arcanist | `wits`, `resolve` | `lore`, `perception`, `discipline` | `runic_staff`, `scholar_robe` | Lv.1 **Arcane Lance**, Lv.3 **Telekinetic Bind**, Lv.5 **Focus Ward**, Lv.7 **Read Tells** |
| `blade_dancer` | Blade-Dancer | `grace`, `allure` | `acrobatics`, `persuasion`, `seduction` | `duelist_rapier`, `silk_cape` | Lv.1 **Velvet Flourish**, Lv.3 **Siren Riposte**, Lv.5 **Charming Smile**, Lv.7 **Poised Footwork** |
| `sylvan_warden` | Sylvan Warden | `grace`, `wits` | `endurance`, `stealth`, `perception` | `thorn_bow`, `ranger_cloak` | Lv.1 **Briar Snare**, Lv.3 **Shadow Veil**, Lv.5 **Blindside**, Lv.7 **Ghost Key** |

### Powers & Perks (8)

| Key | Name | Mods | Summary |
| --- | --- | --- | --- |
| `oath_of_steel` | Oath of Steel | poise +1 | Channel resolve to steady your guard (+1 poise). |
| `bulwark_challenge` | Bulwark Challenge | evasion +1 | Stand unyielding in front of allies (+1 evasion while armored). |
| `arcane_lance` | Arcane Lance | — | Shape focused force along your runic staff to pierce heavy armor wear. |
| `telekinetic_bind` | Telekinetic Bind | — | Project unseen bands to slow or pin an opponent from across the room. |
| `velvet_flourish` | Velvet Flourish | magnetism +1 | Graceful bladework designed to shift outer clasps as cleanly as it draws steel (+1 magnetism). |
| `siren_riposte` | Siren Riposte | — | Turn an enemy miss into a flustering counter-remark that erodes composure. |
| `briar_snare` | Briar Snare | — | Use terrain, vines, or cordage to catch retreating targets off balance. |
| `shadow_veil` | Shadow Veil | — | Blend naturally into dim forest canopies and lantern-lit alleyways. |


---

## Achievements (6)

| Key | Title | Type | Modes | Criteria / `when` | Rewards (`onUnlock`) |
| --- | --- | :---: | --- | --- | --- |
| `grove_truce` | Grove Truce | AI-Evaluated | — | Resolve a tense Sylvan Grove or Briar Dryad encounter peacefully. | +50 xp; +1 favor |
| `velvet_wager` | Velvet Wager | AI-Evaluated | — | Win a non-lethal duel or sensual grapple stakes match in the city or court. | +55 xp |
| `silk_escapist` | Silk Escapist | AI-Evaluated | — | Slip free from spider-silk webbing or briar snares without losing composure. | +50 xp |
| `court_whisperer` | Court Whisperer | AI-Evaluated | — | Turn a high-stakes Gilded Court rumor or inspection to your advantage. | +60 xp; +2 favor |
| `dragon_parley` | Wyrm-Speaker | AI-Evaluated | — | Successfully parley with or win the respect of an Apex Dragon. | +120 xp; +3 favor |
| `unbroken_oath` | Unbroken Oath | Deterministic | — | Hold composure steady through arcane glamour or inquisitor interrogation. (`hasCondition('glamour_charmed') && res.composure > 0`) | +55 xp |

---

## Scaling & Reference Tables (9)

### Fantasy Species / Lineage (`fantasy_species`)

Kind: `list_1d` · Dice: `1d8`

| Range | Label | `key` | `might` | `grace` | `vigor` | `wits` | `resolve` | `allure` | `defaultSize` | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `1` | Human | human | `0` | `0` | `0` | `0` | `0` | `0` | medium | Versatile mortal baseline. |
| `2` | High / Wood Elf | elf | `0` | `1` | `-1` | `0` | `0` | `1` | medium | — |
| `3` | Half-Elf | half_elf | `0` | `0` | `0` | `1` | `0` | `1` | medium | — |
| `4` | Mountain Dwarf | dwarf | `1` | `-1` | `2` | `0` | `0` | `0` | medium | — |
| `5` | Fiend-Blooded (Tiefling) | tiefling | `0` | `0` | `0` | `1` | `-1` | `2` | medium | — |
| `6` | Beastkin | beastkin | `0` | `2` | `0` | `1` | `-1` | `0` | medium | — |
| `7` | Sylvan Fae-Touched | fae_touched | `-2` | `1` | `0` | `0` | `0` | `2` | medium | — |
| `8` | Dragon-Blooded | dragonkin | `2` | `-1` | `0` | `0` | `1` | `0` | medium | — |

### Fantasy Character Names (`fantasy_names`)

Kind: `list_1d` · Dice: `1d16`

| Range | Label |
| --- | --- |
| `1` | Aldric |
| `2` | Seraphina |
| `3` | Corvus |
| `4` | Elara |
| `5` | Theron |
| `6` | Isolde |
| `7` | Kaelen |
| `8` | Veyra |
| `9` | Garrick |
| `10` | Sylvie |
| `11` | Lucian |
| `12` | Aurelia |
| `13` | Bram |
| `14` | Nyxia |
| `15` | Cassian |
| `16` | Rowena |

### Fantasy Creature Names (`fantasy_creature_names`)

Kind: `list_1d` · Dice: `1d10`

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

### Fantasy Starter Bestiary (Lv. 1–19) (`fantasy_bestiary`)

Kind: `list_1d` · Dice: `1d10`

| Range | Label | `key` | `type` | `tier` | `level` | `size` | `roleTemplate` | `susceptibility` | `xp` | `coinMinSp` | `coinMaxSp` | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `1` | Back-Alley Cutpurse | cutpurse | human | T0 | `1` | medium | standard | standard | `35` | `25` | `45` | Quick mugger who panics when bound and yields to bribes or blades. |
| `2` | Mire Slime | mire_slime | monster | T0 | `2` | medium | minion | immune | `45` | `35` | `35` | Mindless engulfing ooze that wears down outer attire. |
| `3` | Corrupt City Watchman | watchman | human | T1 | `4` | medium | standard | standard | `75` | `100` | `200` | Carries iron wrist cuffs, a watch whistle, and a price for looking away. |
| `4` | Briar Dryad | briar_dryad | monster | T1 | `5` | medium | standard | vulnerable | `95` | `100` | `200` | Territorial grove spirit favoring snaring vines and perfumed mist. |
| `5` | Velvet Duelist | velvet_duelist | human | T2 | `7` | medium | elite | standard | `150` | `500` | `800` | Flamboyant fencer drawn to wagers, whip snares, and breathless rivalries. |
| `6` | Incubus / Succubus Infiltrator | fiend_infiltrator | monster | T2 | `8` | medium | elite | standard | `180` | `600` | `1000` | Courtly fiend favoring subtle touches, glamour, and sensual contests. |
| `7` | Iron Warden / Inquisitor Captain | iron_warden | human | T3 | `11` | medium | boss | stoic | `280` | `2000` | `3000` | Armored enforcer wielding runic halberd and cut-resistant manacles. |
| `8` | Arachne Weaver / Silk Matriarch | arachne_weaver | monster | T3 | `13` | large | boss | standard | `350` | `2500` | `4000` | Calculating silk predator who wraps intruders in living cocoons. |
| `9` | Grand Court Archmage / Velvet Sovereign | velvet_sovereign | human | T4 | `16` | medium | boss | stoic | `500` | `6000` | `10000` | Master manipulator commanding arcane lances, glamour, and bonded collars. |
| `10` | Abyssal Dragon / Crystalline Empress | abyssal_dragon | monster | T4 | `19` | gargantuan | boss | imperious | `750` | `10000` | `20000` | Apex sovereign who shifts between gargantuan wyrm and commanding humanoid. |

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

### Fantasy Encounters — Gilded Court (`fantasy_encounters_court`)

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


---

## Hooks, Observer Routing & Context Summary

### Progression & Context Budgets

- **Context Budgets:** Memory `—` chars · AN `—` chars · In-Scene Actors `—`
