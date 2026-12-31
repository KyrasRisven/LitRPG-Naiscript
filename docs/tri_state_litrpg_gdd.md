# Tri-State LitRPG — Game Design Document

> **Target Engine:** `LitRPG-Naiscript` Interpreter (`v0.1.56+`, Manifest `schemaVersion: 9`)
> **Pillars:** **Combat** · **Social** · **Intimate**
> **Design Principle:** *Deterministic code owns truth, math, and continuity; the AI storyteller owns meaning, dialogue, choreography, and pacing.*

---

## Table of Contents

- **Part I — Vision, Architecture & Scene Flow**
  - [1. Vision, AI / Code Balance & Modular Architecture](#1-vision-ai--code-balance--modular-architecture)
  - [2. Scene Modes, Stage Fields & World Continuity](#2-scene-modes-stage-fields--world-continuity)
- **Part II — Character Anatomy & Creation**
  - [3. Core Attributes & Derived Stats](#3-core-attributes--derived-stats)
  - [4. Dynamic Resources, Conditions & Recovery](#4-dynamic-resources-conditions--recovery)
  - [5. Character Creation, Core Paths, Capabilities & Skills](#5-character-creation-core-paths-capabilities--skills)
- **Part III — Gameplay Resolution & Actions**
  - [6. Check Resolution, Damage & Pacing Rules](#6-check-resolution-damage--pacing-rules)
  - [7. Combat, Social, Intimate & Cross-State Actions](#7-combat-social-intimate--cross-state-actions)
- **Part IV — Gear, Restraints & Progression**
  - [8. Gear, Layering, Integrity & Scaling](#8-gear-layering-integrity--scaling)
  - [9. Restraint, Binding & Bondage Rules](#9-restraint-binding--bondage-rules)
  - [10. Progression, Perks, Achievements & Economy](#10-progression-perks-achievements--economy)
- **Part V — Creatures, Scaling & Engine Reference**
  - [11. Creature Scaling & Starter Bestiary (Lv. 1–20)](#11-creature-scaling--starter-bestiary-lv-120)
  - [12. `LitRPG-Naiscript` Schema v9 Mapping (Engine Reference)](#12-litrpg-naiscript-schema-v9-mapping-engine-reference)

---

# Part I — Vision, Architecture & Scene Flow

## 1. Vision, AI / Code Balance & Modular Architecture

This ruleset is designed for an interactive AI LitRPG novel where the scene naturally shifts between three pillars without needing separate game systems.

### 1.1 AI Storyteller vs. Deterministic Code Split

| Scene Mode | Mechanical Density | Code Owns | AI Storyteller Owns |
| --- | --- | --- | --- |
| **Combat** (`combat`) | High | Turn order, initiative, action legality, dice rolls, damage, HP/Stamina/Composure math, gear wear, restraints, XP | Choreography, banter, sensory impact, NPC tactical choice from eligible options |
| **Social** (`social`) | Medium | Relationship edges, secrets/spoiler firewall, tracks/clocks, inflection-point checks, time of day, narrative achievement gating | Dialogue, subtext, humor, emotional nuance, natural scene flow |
| **Intimate** (`intimate`) | Low interruption, High continuity | Layered clothing (`garmentState`), restraints, stamina/composure/arousal gauges & thresholds, privacy clocks, consent/safety lines, aftermath flags | Pacing, chemistry, emotional intimacy, sensory prose |

### 1.2 Core Architectural Rules
1. **No dead stats:** Every core attribute, derived stat, and dynamic resource has a concrete mechanical and narrative effect in **all three** scene modes.
2. **Exact numbers in code; qualitative meaning in prose:** Raw stat sheets are shown in **Combat** and on the Sheet tab, while **Social** and **Intimate** modes rely on qualitative `benchmarks`, `stateBands`, `inSceneRelations`, and appearance cues to preserve literary prose and NovelAI token budgets.
3. **Cross-pillar consequences:** State flows seamlessly between modes—armor torn or clothing shifted in one scene persists into the next; trust and bonding built in social/intimate scenes improve teamwork in combat; fatigue, stress/composure, and heat accumulate across the whole story.
4. **Hard safety invariance:** `safetyOverride` (`lines` / `veils`) stays pinned at top priority (`1000` / `990`) in **every** scene mode and cannot be suppressed by mode overrides.

### 1.3 Genre-Agnostic Core vs. Setting Overlays (`extends`)

The Tri-State ruleset is designed as a **100% genre-agnostic core** paired with thin **setting pack overlays** using `LitRPG-Naiscript`'s manifest inheritance (`extends`).

| Layer | Owns |
| --- | --- |
| **Tri-State Core Manifest** *(setting-neutral)* | 6 core attributes · 5 derived stats + `mastery` · 4 dynamic pools (`hp`, `stamina`, `composure`, `arousal`) + `xp`, `coin`, `favor` · 3 `sceneModes` (`combat`, `social`, `intimate`) · 12 cross-pillar skills · 12 capabilities (`fine_manipulation`, `weapon_use`, `two_handed`, `walk`, `sprint`, `flee`, `speech`, `clear_speech`, `verbal_focus`, `somatic_focus`, `sight`, `hearing`) · 5-layer gear & occlusion stack · `GarmentState` & `wear` · modular restraints & timers · unified actions, cross-state contests & disposition ladder · canonical conditions · age & size curves · progression pacing · universal achievements |
| **Setting Pack Overlay** *(`extends: 'tri_state_core'`)* | Currency denomination labels (`sp`/`gp`, `cr`/`kcr`, `$`/`$100`) · `genreCue` & `stage` theme · species / origin options · Core Path flavor & signature `PowerDef`s · setting weapons, outfits, toys & persistent-lock (`CurseDef`) catalog · setting-specific achievements · encounter tables & bestiary |

---

## 2. Scene Modes, Stage Fields & World Continuity

### 2.1 Tri-State Scene Mode Profiles (`sceneModes`)

These profiles configure `LitRPG-Naiscript`'s Stage 1–4 mode system directly:

| Setting | `combat` | `social` | `intimate` |
| --- | --- | --- | --- |
| `label` | `Combat` | `Social` | `Intimate` |
| `turnsMode` | `'active'` | `'paused'` | `'paused'` |
| `aiPlanner` | `'enabled'` | `'disabled'` | `'disabled'` |
| `roundScale` | `'combat'` | `'narrative'` | `'narrative'` |
| `context.includeNumericStatsInMemory` | `true` | `false` | `false` |
| `context.includeAppearanceInMemory` | `true` | `true` | `true` |
| `context.includeLoadoutInMemory` | `true` | `true` | `false` |
| `context.includeRelationsInMemory` | `false` *(or allies/rivals only)* | `true` | `true` |
| `context.includeUniformPenaltiesInAn` | `true` | `false` | `false` |
| `observer.suppressDamagePoolDeltas` | `true` *(rolls own HP)* | `false` | `false` |
| `observer.trackRelationships` | `['rival', 'trust', 'attraction']` | `['trust', 'affection', 'attraction', 'suspicion', 'rival']` | `['affection', 'attraction', 'trust']` |
| `observer.trackedTracks` | `['alarm']` | `['social_heat', 'privacy_risk']` | `['privacy_risk']` |
| `observer.trackClothingState` | `false` *(wear/damage handles tears)* | `false` | `true` |
| `observer.trackAchievements` | `true` | `true` | `true` |
| `observer.suggestSceneMode` | `true` | `true` | `true` |
| `observer.autoSwitchMode` | `false` *(uses 1-click banner)* | `false` | `false` |
| `observer.maxDeltaPerTurn` | `10` | `10` | `15` |
| `observer.maxRelationshipDeltaPerTurn` | `1` | `2` | `2` |
| `observer.maxTrackDeltaPerTurn` | `2` | `2` | `2` |

*(Safety `lines` and `veils` remain pinned at priority `1000` / `990` in all three modes. `trackClothingState: false` in `combat`/`social` is intentional: clothing shifts in those modes happen via deterministic actions—**Expose**, **Bold Gambit**, **Tidy**—while the Observer tracks freeform prose clothing changes in `intimate`.)*

### 2.2 Setting-Agnostic Stage Fields (`stage.fields`)

Five lightweight stage fields let Social dress codes, `privacy_risk`, `social_heat`, and hybrid contests trigger automatically in any genre:

| Field Key | Options | Primary Mechanical Link |
| --- | --- | --- |
| **`venueType`** | `wilds` · `street` · `public_venue` · `high_society` · `private_room` · `hostile_zone` | Drives default encounter tables, `social_heat` sensitivity, and style bonuses |
| **`privacyLevel`** | `public` · `semi_private` · `private` | Controls bystander `perception` checks and `privacy_risk` clock ticking |
| **`dressCode`** | `any` · `casual` · `formal` · `risque` · `restricted` | Triggers conditional clothing `poise` / `magnetism` bonuses & exposure penalties |
| **`lighting`** | `bright` · `dim` · `dark` | Modifies `stealth`, `perception`, and `sight`-based checks |
| **`combatRules`** | `lethal` · `subdual` · `sensual_grapple` | Selects active `defeatConditions` and damage pool (`hp` vs. `stamina`/`composure`/`arousal`) |

### 2.3 Directed Relationships (`relationships`) & Background Clocks (`tracks`)

#### Directed Relationships
Recommended edge types (bounded `-5..5` or `0..10`):
- **`trust`** — reliability, keeping secrets, combat backup
- **`affection`** — warmth, care, loyalty
- **`attraction`** — chemistry, romantic/physical pull
- **`suspicion`** — distrust, scrutiny (raises social DC and `social_heat`)
- **`rival`** — competitive edge (boosts tension and preferred combat targeting)

#### Background Clocks
- **`alarm`** *(clock, 4 segments)*: Combat/facility alert tracked by `combat`'s `observer.trackedTracks: ['alarm']`. Ticks on loud `struggle`, watch whistles, or blown stealth; `onFull` triggers reinforcements or `+2 social_heat`; resets when clearing or leaving the zone.
- **`privacy_risk`** *(clock, 4–6 segments)*: Active in semi-public Social/Intimate scenes; emits qualitative `stateBands` (e.g., *Footsteps echo nearby*) and fires an interruption cue on `onFull`. Resets when moving to a `private` venue or passing a quiet `perception` check.
- **`social_heat`** *(clock, 6 segments)*: Tracks gossip, scandal, or guards taking notice across scenes. Adds **`+1` to Social DCs per `2` segments**; decays by `1` per day of keeping a low profile, or clears via `coin` / `favor`.

### 2.4 Actor Roles, Companion Sync & Context / UI Budgets

- **4 Standard `roles`:** `pc` (player protagonist), `companion` (`companionSync.castDefaultRole` — allied cast with full continuity), `npc` (humanoid actors, merchants, rivals), `creature` (monsters, beasts, non-humanoid encounters).
- **`companionSync`:** `timeTickOnWthMinutes: true`, `exposeWthWeatherAndDate: true`.
- **NovelAI Context Budgets:** `maxMemoryChars: 1400`, `maxAnChars: 750`, `maxInSceneActors: 4`, `compactBodyAndRestraints: true`.
- **UI Tabs & Node Budget:** 4 tabs (`play`, `sheet`, `body`, `world`/`system`) staying under the `< 120` UI node budget via `nodeBudget` caps and collapsible sections.

---

# Part II — Character Anatomy & Creation

## 3. Core Attributes & Derived Stats

### 3.1 The 6 Core Attributes

**Scale:** `1–20` (default `10` for baseline adults)
**Modifier Formula (`modExpr`):** `floor((val - 10) / 2)` *(10 → `0`, 12 → `+1`, 14 → `+2`, 16 → `+3`, 8 → `-1`)*

Each attribute feeds **at least two derived stats or resource caps**, ensuring builds remain meaningful regardless of which pillar dominates the current chapter.

#### At-a-Glance Cross-Pillar Matrix

| Attribute | Key | Feeds Into | Combat | Social | Intimate |
| --- | --- | --- | --- | --- | --- |
| **Might** | `might` | `force`, `stamina` max | Melee damage, grappling, breaking restraints | Intimidation, imposing physical presence | Physical power, pinning, lifting, dominance |
| **Grace** | `grace` | `evasion`, `tempo`, `magnetism` | Accuracy, dodge, initiative, stealth | Poise, sleight of hand, subtle body language | Finesse, flexibility, technique, slipping free |
| **Vigor** | `vigor` | `hp` max, `stamina` max, `force` | Health pool, stamina, resisting stun/poison | Outlasting long galas, holding liquor, stamina | Physical endurance, pacing, resisting exhaustion |
| **Wits** | `wits` | `evasion`, `tempo`, `composure` max | Magic/tech potency, tactics, spotting traps | Deduction, catching lies, strategy, lore | Reading subtle cues, clever teasing, clarity |
| **Resolve** | `resolve` | `poise`, `composure` max | Mental saves, resisting fear/charm/hexes | Composure under pressure, reading motives | Self-control, resisting arousal/trance/submission |
| **Allure** | `allure` | `poise`, `magnetism` | Morale, taunts, charm/distraction effects | Persuasion, negotiation, leadership, charm | Chemistry, seduction, magnetism, driving desire |

#### Detailed Attribute Breakdown

- **Might (`might`):** Raw muscular strength, leverage, and physical force.
  - **Combat:** Drives melee weapon damage, unarmed strikes, shove/grapple checks, carry capacity, and brute-force attempts to break restraints (`struggle`).
  - **Social:** Weights physical intimidation, commanding posture, and displays of strength (stopping a door, lifting heavy cargo, standing down a bully).
  - **Intimate:** Governs lifting, pinning, holding a partner in place, physical intensity, and asserting physical dominance (or resisting being overpowered).
- **Grace (`grace`):** Agility, coordination, balance, and kinetic precision.
  - **Combat:** Primary input for `evasion` (AC/dodge) and `tempo` (initiative), finesse weapon accuracy, ranged shots, acrobatics, and stealth.
  - **Social:** Shapes physical poise, dancing, etiquette, sleight of hand, and controlled micro-gestures that avoid giving away nerves.
  - **Intimate:** Drives finesse, physical touch precision, flexibility, rhythm, and slipping out of holds or bindings (`slip`).
- **Vigor (`vigor`):** Physical toughness, stamina, and metabolic resilience.
  - **Combat:** Primary driver of max `hp`, contributes to max `stamina` and `force`, and resists poison, bleeding, stun, and crushing hits.
  - **Social:** Determines stamina for marathon negotiations, long nights of travel or revelry, holding drink, and masking exhaustion.
  - **Intimate:** Governs physical stamina during prolonged scenes, soreness recovery, pacing, and staying energized instead of hitting *Exhausted*.
- **Wits (`wits`):** Analytical sharpness, situational awareness, and mental agility.
  - **Combat:** Fuels tactical reads, spotting ambushes/traps (feeding `evasion` and `tempo`), spell/tech precision, and exploiting enemy weaknesses.
  - **Social:** Drives deduction, catching bluffs, navigating politics, recalling lore, and crafting sharp rebuttals.
  - **Intimate:** Lets a character read subtle body language and unspoken desires, devise clever playful scenarios, and maintain awareness of surroundings/privacy risks.
- **Resolve (`resolve`):** Willpower, emotional grounding, and nervous-system steadiness.
  - **Combat:** Primary driver of `poise` and max `composure`, protecting against fear, morale breaks, stun, pain, and charm/control magic.
  - **Social:** Keeps a poker face under interrogation, scandal, embarrassment, or peer pressure; anchors insight into others' sincerity.
  - **Intimate:** Governs self-control, pacing, edging/denial endurance, and resisting overwhelming `arousal`, trance, or involuntary submission.
- **Allure (`allure`):** Personal magnetism, warmth, vocal presence, and aesthetic appeal.
  - **Combat:** Powers distraction, taunts, rallying allies, charm/hex magic, and demoralizing opponents (directly feeding `magnetism` and `poise`).
  - **Social:** Primary driver of persuasion, negotiation, leadership, diplomacy, performance, and first impressions.
  - **Intimate:** Determines natural chemistry, seduction potency, how quickly words/touch erode a partner's `composure`, and how powerfully desire escalates.

#### Qualitative `benchmarks` (for Social / Intimate Memory)

| Score | Label | Example Narrative Cue |
| --- | --- | --- |
| `1–7` | Weak | Struggles visibly; NPCs notice the shortcoming |
| `8–11` | Average | Competent and unremarkable |
| `12–14` | Capable | Clearly above average; draws occasional attention |
| `15–17` | Exceptional | Impressive; frequently shapes the tone of a scene |
| `18–20` | Legendary | Unmistakable mastery; bends rooms and encounters around it |

### 3.2 The 5 Derived Stats (+ `mastery`)

Derived stats are **automatically computed** from the 6 core attributes (plus gear/condition modifiers) and topologically sorted by the interpreter. They are never edited directly by players or the AI.

```mermaid
flowchart LR
  might["Might"] --> force["Force"]
  vigor["Vigor"] --> force
  grace["Grace"] --> evasion["Evasion"]
  wits["Wits"] --> evasion
  grace --> tempo["Tempo"]
  wits --> tempo
  resolve["Resolve"] --> poise["Poise"]
  allure["Allure"] --> poise
  allure --> magnetism["Magnetism"]
  grace --> magnetism
```

| Derived Stat | Key | `formulaExpr` | Primary Pair |
| --- | --- | --- | --- |
| **Evasion** | `evasion` | `10 + mod.grace + floor(mod.wits / 2)` | Grace + Wits |
| **Poise** | `poise` | `10 + mod.resolve + floor(mod.allure / 2)` | Resolve + Allure |
| **Tempo** | `tempo` | `mod.grace + mod.wits` | Grace + Wits |
| **Force** | `force` | `mod.might + floor(mod.vigor / 2)` | Might + Vigor |
| **Magnetism** | `magnetism` | `mod.allure + floor(mod.grace / 2)` | Allure + Grace |

*(Universal scaling helper: **`mastery` = `floor((actor.level - 1) / 4) + 2`** — `+2` at Lv. 1–4, `+3` at Lv. 5–8, `+4` at Lv. 9–12, `+5` at Lv. 13–16, `+6` at Lv. 17–20 — used as a proficiency bonus on trained combat, social, and intimate skills.)*

#### Detailed Cross-Pillar Breakdown

1. **Evasion (`evasion`) — *Passive Physical Defense*** (`10 + mod.grace + floor(mod.wits / 2)` + armor/cover/condition mods)
   - **Combat:** The target number (AC) for physical attacks, ranged shots, traps, and grab/restraint attempts.
   - **Social:** Measures how cleanly a character slips past crowds, exits an awkward corner, dodges prying eyes, or deflects intrusive physical contact.
   - **Intimate:** Passive threshold for dodging sudden grabs, keeping teasing distance, or slipping gracefully out of someone's reach before being pinned.
2. **Poise (`poise`) — *Passive Social & Mental Defense*** (`10 + mod.resolve + floor(mod.allure / 2)` + attire/status/condition mods)
   - **Combat:** Passive defense against charm, fear, taunts, demoralization, and psychic/sensory attacks targeting `composure`.
   - **Social:** Passive DC for NPCs trying to bluff, intimidate, fluster, guilt-trip, or read hidden motives off the character.
   - **Intimate:** Passive resistance against teasing, flirting, and seduction attempts before they chip away at `composure` or spike `arousal`.
3. **Tempo (`tempo`) — *Initiative & Pacing Control*** (`mod.grace + mod.wits`)
   - **Combat:** Initiative bonus in turn-based order (`1d20 + derived.tempo`), governing who acts first and reacts to ambushes.
   - **Social:** Governs who seizes conversational momentum—interrupting smoothly, pivoting away from a trap question, or controlling the room's rhythm.
   - **Intimate:** Determines who sets the pace of escalation—leading the moment smoothly versus getting swept up and forced to react.
4. **Force (`force`) — *Physical Impact & Dominance*** (`mod.might + floor(mod.vigor / 2)`)
   - **Combat:** Core bonus to melee/unarmed damage, grappling, knockback, and brute-force restraint escapes.
   - **Social:** Adds weight to physical intimidation, breaking up altercations, and projecting unmistakable physical authority.
   - **Intimate:** Measures strength for lifting, pinning, holding positions effortlessly, or overpowering/resisting physical restraint.
5. **Magnetism (`magnetism`) — *Social & Emotional Pull*** (`mod.allure + floor(mod.grace / 2)`)
   - **Combat:** Potency bonus for taunts, charm/distraction tactics, rallying morale, and hex/seduction attacks that drain enemy `composure`.
   - **Social:** Core modifier for persuasion, negotiation, flirting, leadership, and earning `trust`/`affection` edges.
   - **Intimate:** Directly amplifies how strongly the character's voice, gaze, and touch wear down a partner's `composure` and build `arousal`.

---

## 4. Dynamic Resources, Conditions & Recovery

### 4.1 Dynamic Pools (`hp`, `stamina`, `composure`, `arousal`, `xp`) & Composure Shield

All 4 active pools stay meaningful in every mode via `stateBands` (qualitative Author's Note cues) and cross-pool interactions.

| Resource | Key | Direction & Cap | Regen / Decay | Combat | Social | Intimate |
| --- | --- | --- | --- | --- | --- | --- |
| **Vitality** | `hp` | Deplete `0 .. (12 + vigor + level*4)` | Short Rest `25%`, Long Rest `100%` | Physical health; `0` = defeat/incapacitated | Low HP triggers visible wound cues that shift NPC sympathy or opportunism | Tracks roughness/aftercare threshold; low HP biases pacing toward gentleness |
| **Stamina** | `stamina` | Deplete `0 .. (10 + floor((vigor + might) / 2) + level*2)` | `regenPerHourExpr: "floor(max / 3)"` | Fuels heavy attacks, dodges, special strikes, escape attempts | Spent on `spendAction` boosts, long galas, holding a facade | Fuels endurance and active pacing; at `0`, applies *Exhausted* |
| **Composure** | `composure` | Deplete `0 .. (10 + resolve + floor(wits / 2) + level*2)` | `regenPerHourExpr: "floor(max / 2)"` | Mental shield vs. fear, taunts, charm, distraction | Social "HP" / poker face; at `0`, blush/slip/lose leverage | Inhibition shield; while `> 0` you keep control; at `0`, `arousal` gains amplify |
| **Arousal / Heat** | `arousal` | Accumulate `0 .. 100` | `decayPerMinuteExpr: "1"` *(paused via `decayBlockedWhen` while wearing active/inserted stimulation gear or during `intimate` escalation; static inserts hold a floor of `25` and soft-cap at `35–45`)* | Raised by charm/traps; high bands penalize focus & evasion | Creates flustered tension in polite company (e.g., 60+ Heat) | Primary escalation gauge; `100` fires `onMaxCycle` (*Climax* / *Overwhelmed*, drains `stamina`, increments cycle counter) |
| **XP** | `xp` | Accumulate counter | N/A | Earned from defeating/surviving threats | Earned from key checks, alliances, secrets, achievements | Earned from bond milestones, composure tests, achievements |

**Cross-Pool Synergy — The Composure Shield:** When a social slight, taunt, charm attack, or intimate tease hits:
1. Damage hits **`composure`** first (resisted by `poise`).
2. While `composure > 0`, the character remains visibly collected.
3. Once **`composure == 0`**, overflow spills into **`arousal`** (or applies *Flustered* / *Exposed*), giving the AI a crisp qualitative cue that the character's mask has cracked.

### 4.2 Unified Arousal State Bands (`stateBands`) & `onMaxCycle` Resolution

| Band | Label | Mechanical Penalty | Narrative / AN Cue |
| :---: | --- | --- | --- |
| **`0–29`** | **Calm / Steady** | None | Composed and focused |
| **`30–59`** | **Flushed / Distracted** | `-1` `discipline` / `stealth` facade checks; triggers **Stage 1** reaction cues | Subtle warmth, quickened pulse, slightly distracted |
| **`60–79`** | **Heated / Pressured** | `-1 evasion`, `-2` `discipline` / `persuasion` facade checks; failed facade ticks `+1 social_heat` | Visibly flustered; breath shallow, composure strained |
| **`80–99`** | **On the Edge** | `-2 evasion`, `-2 poise`, `disadvantage` on focus checks; pushes `composure == 0` targets toward **Stage 3 Swayed** | Barely holding back; trembling, tunnel vision |
| **`100`** | **`onMaxCycle` — Climax / Overwhelmed** | Optional `discipline` resist (`resistDcExpr: '12 + cycleCount * 2'`, costs `2 stamina`) holds at `95`. On fail/yield: `resetToExpr: '25'`, increments `climax_count`, drains `max(6, floor(stamina_max * 0.25))` `stamina`, applies **`overwhelmed`** (`1` combat turn / `5` narrative min), and adds `+15%` sensitivity (`incomingMultPerCycle: 1.15`, cap `×1.6`) | Peak release / overwhelm; breathless, momentarily unfocused |

### 4.3 Canonical Condition Registry (`conditions`)

Standardized keys used across hooks, `aiTurnPlanner.actionLocks`, `defeatConditions`, and Observer `trackConditions`:

| Key | Category | Trigger / Duration | Mechanical Effect | Narrative Cue |
| --- | :---: | --- | --- | --- |
| **`flustered`** | Pool | `composure == 0` | Incoming `arousal` pressure amplified (`+50%`, additive cap); `-1 poise` | Mask cracked; visibly rattled or blushing |
| **`exhausted`** | Pool | `stamina == 0` | `-2` physical checks, `disadvantage` on `struggle`/`sprint` | Breathing hard; struggling to keep going |
| **`overwhelmed`** | Pool | Post-`arousal` `onMaxCycle` | Short recovery window; drains `stamina`; vulnerable to pin/submission | Momentarily breathless and unfocused |
| **`flushed`** | DoT | Active inserts, pheromones, heat | Ticks passive `arousal` per minute/interval (`onTick`) | Warmth creeping up; hard to ignore |
| **`distracted`** | Disposition | Stage 1 reaction *(or `arousal >= 30`)* | `-2` to attacks or Social checks against source | Attention pulled off-guard |
| **`hesitant`** | Disposition | Stage 2 reaction *(Parley / `comp == 0` + `arousal >= 50`)* | Must pass `discipline` to attack lethally; AI shifts to non-lethal; `+2` to Persuade/Restrain/Expose | Wavering; reluctant to escalate |
| **`swayed`** | Disposition | Stage 3 reaction | Breaks off hostile combat; triggers `combat` → `social` / `intimate` transition (`precedenceKeys: ['distracted', 'hesitant', 'swayed']`) | Won over or yielding control |
| **`snared`** | Grapple | Whip, lasso, vine, net, bola | `-1 evasion`, `-2 tempo`; easy follow-up `Restrain` (`tightness: 1`) | Tethered or tangled in a line |
| **`grappled`** | Grapple | Contested `athletics` hold | Cannot move freely; enables **Expose**, **Restrain**, or **Control** | Held tight in close quarters |
| **`dominant`** | Position | Won positional contest | `+2` / `advantage` on **Expose**, **Restrain**, **Stimulate** (`opposes: ['pinned']`) | Holding leverage and dictating pace |
| **`pinned`** | Position | Lost positional contest | Limits options to **Reverse / Slip**, **Resist / Edge**, **Counter-Tease** (`opposes: ['dominant']`) | Held down; fighting from underneath |
| **`exposed`** | Gear | Outer clothing `shifted`/`removed` or **Bold Gambit** | `-1`–`-2 poise` in polite scenes; `+50%` `arousal` (additive cap `×2.5`) | Layers displaced; skin/inner gear revealed |

### 4.4 Rest, Recovery & `blocksRestRecovery`
- **Short Rest (`1 hr`, safe):** Restores **`+25% max hp`**, **`+33% max stamina`**, **`+50% max composure`**.
- **Long Rest (`8 hr` sleep):** Restores **`100%` `hp` / `stamina` / `composure`**, clears **`exhausted`** and **`overwhelmed`**, and resets `climax_count` to `0`.
- **Restraint / `blocksRestRecovery`:** Sleeping restrained or wearing cursed/locked gear flagged `blocksRestRecovery: true` halves Long Rest recovery (`50%`) and prevents clearing `exhausted`.

---

## 5. Character Creation, Core Paths, Capabilities & Skills

### 5.1 5-Step Chargen Flow & The 4 Genre-Agnostic Core Paths (`chargen[]` / `classes`)

**Standard 5-Step Chargen Wizard:**
1. **Identity & Appearance** (`name`, `profileFields`, optional age/size).
2. **Origin / Species** *(optional; provided by Setting Pack overlay, default Medium adult)*.
3. **Core Path** *(pick 1 of 4 below; all special abilities fuel from `stamina`—no extra mana pool)*.
4. **Attributes** (`standard_array`: `14, 13, 12, 11, 10, 8` **or** `point_buy`: `27` pts, base `8`, max `15`).
5. **Trained Skills & Starter Kit** (pick `3` skills at **Rank 1 Trained** + path starting gear & `coin`).

Each character selects **1 Core Path** representing their reliable combat/utility backbone. Instead of a 40-node branching tree, progression uses **compact milestone picks at Levels 1, 3, 5, and 7** (plus **9, 12, 15, 18** for long novels): **1 pick per milestone** from **2–3 signature `PowerDef` options**, plus an optional **`subclasses` specialization at Level 3**.

| Core Path | Primary Stats | Setting Flavor *(Fantasy / Sci-Fi / Modern)* | Starter Skills | Lv. 1 / 3 / 5 / 7 Signature `PowerDef`s *(all `stamina`-fueled)* |
| --- | --- | --- | --- | --- |
| **Vanguard** | `might`, `vigor` | Knight / Marine / Enforcer | `athletics`, `endurance`, `intimidation` | **Lv. 1 `Iron Guard`** (`2 sta`: `+2 eva`/`poise`, halves `wear`) · **Lv. 3 `Power Cleave`** (`3 sta`: `+derived.mastery*2` dmg + heavy `wear`) · **Lv. 5 `Lockdown Grip`** (`2 sta`: `advantage` on **Restrain** / pin) · **Lv. 7 `Unbreakable`** (`3 sta`: ignore `exhausted` / `flustered` for 2 turns) |
| **Shadow** | `grace`, `wits` | Rogue / Infiltrator / Operative | `stealth`, `acrobatics`, `thievery` | **Lv. 1 `Quick Step`** (`2 sta`: `+2 eva` / dodge & disengage; evolves → `Poised Footwork`) · **Lv. 3 `Slip & Disarm`** (`2 sta`: `advantage` on `slip` / `Expose`) · **Lv. 5 `Blindside`** (`3 sta`: `+1d6` from stealth/flank) · **Lv. 7 `Ghost Key`** (`3 sta`: quiet `pick` / sabotage at `+2`) |
| **Specialist** | `wits`, `resolve` | Arcanist / Hacker / Tactician | `lore`, `perception`, `discipline` | **Lv. 1 `Focus Ward`** (`2 sta`: `+2` vs charm/arousal/focus; evolves → `Still Mind`) · **Lv. 3 `Tactical Burst`** (`3 sta`: ranged/focus strike vs `evasion` or `poise`) · **Lv. 5 `Counter-Signal`** (`2 sta`: interrupt/analyze active gear or lock) · **Lv. 7 `Mode Override`** (`3 sta`: remote `set_item_mode` at `+2`) |
| **Courtier** | `allure`, `resolve` | Bard / Envoy / Fixer | `persuasion`, `seduction`, `insight` | **Lv. 1 `Charming Smile`** (`2 sta`: `+2` social/seduction opener; evolves → `Velvet Tongue`) · **Lv. 3 `Leverage Call`** (`2 sta`: `+2` mid-combat **Parley** / bluff) · **Lv. 5 `Composure Shield`** (`2 sta`: restore `1d6 + mod.resolve` `comp`) · **Lv. 7 `Velvet Command`** (`3 sta`: push `Hesitant` target toward `Swayed`) |

### 5.2 Binary Capabilities (12 Canonical Keys) vs. Rolled Skills

Separating **binary physical capabilities** from **rolled skills** keeps NovelAI from allowing impossible actions while preventing arbitrary penalties from stacking unfairly.

- **Capabilities** (`equipment.capabilities` — **12 canonical keys**) are yes/no physical gates computed deterministically from base capabilities minus `blocksCapabilities` on active **restraints**, **conditions**, **equipped items**, and **active item modes** (with `TraitDef.bypassCapabilities` able to override specific blocks):
  - `fine_manipulation` (lockpicking, disarming traps, tying knots, handling small tools)
  - `weapon_use` / `two_handed` (wielding 1H weapons/tools in hand vs. 2H grips)
  - `walk` / `sprint` / `flee` (standard locomotion, rapid movement, and disengaging)
  - `speech` / `clear_speech` (any intelligible speech vs. crisp articulation)
  - `verbal_focus` / `somatic_focus` (incantations, voice commands, psionic triggers vs. hand signs, consoles, fine tech operation)
  - `sight` / `hearing` (visual vs. auditory perception)
- **Hard Block vs. Soft Impairment:**
  - **Hard block:** Action cannot be attempted at all (e.g., `thievery` lockpicking without `fine_manipulation`, or `verbal_focus` while gagged). The engine refuses the roll and returns a crisp narrative cue explaining why.
  - **Soft impairment:** Action remains attemptable with `disadvantage` or a flat penalty (e.g., `thievery` without `sight` → `disadvantage` / `-3`; verbal `persuasion` without `clear_speech` → `-2`).
- **Skills** (`skills.skills`) are trained proficiencies rolled on `1d20` when the required capability gate is satisfied (or downgraded to a soft impairment).

### 5.3 The 12 Cross-Pillar Skills & 3-Rank Training Formula

Rather than bloating the sheet with 30+ narrow proficiencies, the system uses **12 broad cross-pillar skills**. Specialized tasks fold cleanly into them (e.g., **lockpicking, trap disarm, and sleight of hand** → `thievery`; **spotting traps, noticing ambushes, and hearing footsteps** → `perception`).

| Skill Key | Governing Attribute(s) (`attrCombine`) | Required Capability | Combat | Social | Intimate |
| --- | --- | --- | --- | --- | --- |
| **`athletics`** | `might` | `walk` *(or `two_handed` for climbs)* | Grapple, shove, force doors, struggle out of bonds | Intimidating feats of strength, carrying cargo | Lifting/restraining, holding posture under strain |
| **`intimidation`** | `might` / `allure` (`max`) | `speech` *(soft: `-2` if blocked)* | Demoralize foes, break morale | Coerce guards, dominate negotiations | Assert dominance, command obedience |
| **`stealth`** | `grace` | `walk` | Ambush positioning, break line of sight | Eavesdrop, tail targets, slip past curfews | Hide arousal/clandestine trysts, quiet movement |
| **`acrobatics`** | `grace` | `walk` | Escape grapples, dodge hazards, slip restraints | Graceful dancing, poise in tight attire | Flexibility, balance in heels/boots or harnesses |
| **`thievery`** | `grace`, `wits` (`avg_floor`) | `fine_manipulation` *(soft: `sight` missing → `-3`)* | Disarm traps, sabotage gear mid-fight | Pick pockets, pick locks, plant evidence | Secretly undo clasps/locks, steal keys |
| **`endurance`** | `vigor` | — | Resist fatigue, poison, stun, and heavy blows | Outlast marathons, banquets, or interrogations | Hold back exhaustion/sensory overload |
| **`perception`** | `wits` | `sight` or `hearing` | Spot traps, notice ambushes, track stealthy foes | Notice whispers, tells, hidden weapons | Detect hidden toys, shifting garments, voyeurs |
| **`lore`** | `wits` | — *(focus actions need verbal/somatic)* | Identify enemy tech, wards, traps, and hazards | Recall law, science, hacking, medicine, culture, or runes | Analyze smart/enchanted toys, locks, and security seals |
| **`discipline`** | `resolve` | — | Shake off fear, charm, and concentration breaks | Keep composure under insults or blackmail | Resist tease, arousal overflow, and embarrassment |
| **`insight`** | `resolve`, `wits` (`avg_floor`) | `sight` or `hearing` | Read enemy feints and next targets | Spot lies, motives, and hidden leverage | Read genuine consent, desire, or distress |
| **`persuasion`** | `allure` | `clear_speech` *(soft: `-2` if blocked)* | Broker truces, call for surrender | Bargain, bluff, win favor, diffuse guards | Sweet-talk, negotiate boundaries, deflect suspicion |
| **`seduction`** | `allure` | — *(stronger with `clear_speech`)* | Distract foes, lower guard, exploit openings | Charm gatekeepers, gather secrets via flirtation | Tease, heighten arousal, drive tension |

#### 3-Rank Training Ladder (`SkillDef.pointCurveExpr`)
Keeps bounded accuracy tightly aligned with `derived.mastery` (`+2` to `+6` across Lv. 1–20):

| Rank | Label | Bonus (`pointCurveExpr`) | Typical Source |
| :---: | --- | --- | --- |
| **0** | Untrained | `+0` | Default for all skills |
| **1** | Trained | `+derived.mastery` | Starting class/background or level-up pick |
| **2** | Expert | `+derived.mastery + 2` | Specialization, feat, or story achievement |

**Total Skill Modifier:** `skillMod = attrMod(relatedAttrs, attrCombine) + rankBonus + gearMods + restraintMods`

---

# Part III — Gameplay Resolution & Actions

## 6. Check Resolution, Damage & Pacing Rules

### 6.1 Unified Check Formula, 4-Step Pipeline & 4-Band Outcomes

**Formula:** `1d20 + mod.<attr> + rankBonus + situational mods` vs **`DC` / `derived.evasion` / `derived.poise`**
- **Physical Attack:** vs target's `derived.evasion`
- **Social Influence / Tease / Charm:** vs target's `derived.poise`
- **Escape Restraint:** `grace` (`slip`) or `might`/`force` (`struggle`) vs restraint DC
- **Composure / Arousal Resist:** `resolve` vs incoming intensity DC

**4-Step Check Pipeline:**
1. **Capability Gate:** Verify required `capabilities.has(...)`. Abort with a descriptive refusal cue if hard-blocked; apply `disadvantage` or flat penalty if soft-impaired.
2. **Target DC:** Static DC (`10` Easy, `13` Moderate, `16` Hard, `19` Extreme), Restraint Escape DC, or Opposed (`derived.evasion` / `derived.poise`).
3. **Roll & Modifiers:** `1d20 + skillMod + situational mods` (respecting the **`-6` cap** on stacked restraint penalties in Section 9.6 and active `advantage` / `disadvantage`).
4. **4-Band Outcome Ladder:**
   - **Critical Success (Skill Checks)** (`Nat 20` or `total >= DC + 5`): Extra advantage—silent/fast completion, bonus clue, extra resource relief, or zero suspicion. *(Combat Critical Hits use `Nat 20` or `total >= targetDefense + 10` — see Section 6.2.)*
   - **Success** (`total >= DC`): Clean completion as intended.
   - **Near Miss / Partial** (`DC - 4` to `DC - 1`): Succeeds at a cost or makes partial progress without triggering the worst failure (e.g., lock half-turned, minor noise, `-composure` or `+suspicion`).
   - **Hard Failure** (`total <= DC - 5` or `Nat 1`): Clear setback—alarm raised, trap sprung, lock jammed, wasted time, or resource loss.

### 6.2 Deterministic Damage, Critical Hits & Additive Arousal Cap

| Effect Type | Formula | Target Pool |
| --- | --- | --- |
| **Unarmed** | `1d4 + max(0, derived.force)` *(`1d6` with unarmed perk/knuckles)* | `hp` |
| **Melee** | `weapon die + max(0, derived.force)` *(Section 8.5)* | `hp` |
| **Finesse / Ranged** | `weapon die + max(0, mod.grace)` *(Section 8.5)* | `hp` |
| **Tactical / Focus** | `focus/tier die + max(0, mod.wits)` *(Section 8.5)* | `hp` or `stamina` |
| **Taunt / Social Strike** | `1d6 + max(0, derived.magnetism)` *(or Charm implement tier die, Section 8.5)* | `composure` |
| **Tease / Seduction** | `1d6 + 3 + max(0, derived.magnetism) * 2` *(or Charm implement tier die)* | `composure` → overflow to `arousal` |

- **Charm Implements:** Wielding a Courtly / Charm weapon (`Section 8.5`) **replaces the base `1d6`** in Taunt/Tease with the implement's tier die (`1d6` → `2d8 + 4`), and its `(+3 / +6 / +10 arousal)` bonus leaks directly to `arousal` even while `composure > 0`.
- **Critical Hits (`Nat 20` or `total >= targetDefense + 10` in Combat; `>= DC + 5` on Skill Checks):** Roll base weapon/effect dice **twice** (add flat modifiers once), plus **`+50%` `wear`** on physical crits or **`+1` Disposition step** on social/intimate crits. *(Keeps T3–T4 crit rates bounded instead of inflating past 50%.)*
- **Additive `arousal` Multiplier Cap:** Stacking amplifiers (`composure == 0` **`+50%`**, **Bold Gambit** **`+50%`**, target **Exposed** **`+50%`**, **Blindfold + Gag** **`+25%`**) combine **additively** up to a **hard cap of `×2.5` (`+150%`) per action** so single turns cannot trigger runaway double-climaxes.

### 6.3 NovelAI Pacing Rules (Passive Thresholds & Intent Routing)

- **Passive Threshold Rule:** Outside immediate pressure (no active combat threat, countdown timer, or restraint struggle), if `10 + skillMod >= DC` and required capabilities are intact, **succeed automatically without rolling**. This keeps casual exploration and social prose flowing without interrupting the story for trivial checks.
- **Observer Intent Routing:** Configure `observer.doIntentCategories` with `routeToCheckId` so player actions written in natural prose (e.g., *"I quietly pick the chest lock"*, *"I try to slip the cuffs"*, *"I hold my composure and bluff the guard"*) route directly into `/roll <skill>` with the appropriate capability gate and emit a compact outcome cue into Author's Note.

---

## 7. Combat, Social, Intimate & Cross-State Actions

Actions use a **single unified resolution engine** (`resolution.checks` + `spendActions`) whose pacing, button sets, and AI automation adapt to `stage.mode`.

### 7.1 Action Economy by Scene Mode

| Mode | `turnsMode` | Beat / Round Scale | Action Cadence | AI Automation |
| --- | :---: | --- | --- | --- |
| **Combat** (`combat`) | `'active'` | `6s` rounds | Initiative (`1d20 + derived.tempo`); **1 Main + 1 Minor + Spend/Reaction** per turn | `aiPlanner: 'enabled'` (`aiTurnActions` drive NPC turns) |
| **Social** (`social`) | `'paused'` | `5–15 min` narrative beats | Prose-first; roll only at **inflection points** (passive threshold skips trivial checks) | `observer.doIntentCategories` routes prose intents to checks |
| **Intimate** (`intimate`) | `'paused'` | `1–5 min` narrative beats | Prose-first; optional tactical buttons for control, resistance, garments, and gear | Observer tracks `garmentState`, `arousal`, `composure`, `privacy_risk` |

### 7.2 Combat Actions (`stage.mode == 'combat'`)

| Action | Check / Roll | Cost | Capability Gate | Effect |
| --- | --- | --- | --- | --- |
| **Strike** *(melee / finesse / ranged)* | `1d20 + attackMod` vs `derived.evasion` | Main | `weapon_use` *(unarmed exempt)* | Weapon die + `max(0, derived.force)` (melee) or `mod.grace` (finesse/ranged) to `hp` |
| **Heavy / Power Strike** | `1d20 + mod.might + mastery - 2` vs `derived.evasion` | Main + `3 stamina` | `weapon_use` | Weapon die + `derived.force + (derived.mastery * 2)` to `hp`; crit also lowers target `composure` / `wear` |
| **Tactical / Special Strike** | `1d20 + mod.wits + mastery` vs `evasion` / `poise` | Main + `2–4 stamina` | `verbal_focus` / `somatic_focus` | Focus/tier die + `max(0, mod.wits)` (`Section 8.5`) to `hp` or `stamina`; applies status/debuff or exposes weakness |
| **Grapple / Pin / Restrain** | `athletics` vs target `evasion` *(or opposed `athletics`/`acrobatics`)* | Main + `2 stamina` | `walk` *(soft: `-2` if `two_handed` blocked)* | Applies grab/restraint (`apply_restraint` or tightens `+1`); supports **Snare / Entangle** & **Expose / Shift Gear** *(see Section 7.6)* |
| **Taunt / Feint / Distract** | `intimidation` / `seduction` vs target `derived.poise` | Main or Minor | `speech` *(soft: `-2` if blocked)* | `1d6 + max(0, derived.magnetism)` to `composure` (overflows to `arousal` / *Flustered*) |
| **Guard / Brace** | None | Main | — | `+2 evasion` and `+2 poise` until next turn; halves next incoming `wear` hit |
| **Escape / Struggle / Slip** | `athletics` (`struggle`) or `acrobatics` (`slip`) vs Escape DC | Main + `2 stamina` | Per restraint method *(Section 9.6)* | Reduces restraint `tightness` / wear or frees target slot cleanly |
| **Use Item / Toggle Mode** | None *(unless contested or remote-triggering foe)* | Minor | `fine_manipulation` *(self-gear)* | Drinks consumable, switches weapon `Drawn`/`Sheathed`, calls `set_item_mode` on self—or remote/command-triggers an opponent's equipped gear *(target rolls `discipline`, see Section 7.6)* |
| **Disengage / Flee / Yield** | `stealth`/`acrobatics` to flee; auto for **Yield** | Main | `walk`, `flee` *(+ `sprint` for fast escape)* | Leaves fight safely; **Yield** (`allowVoluntaryConcede: true`) transitions Combat cleanly into Social or Intimate aftermath rather than forcing lethal game-over |

### 7.3 Social Actions (`stage.mode == 'social'`)

| Action | Skill / Stat vs Target | Capability Gate / Impairment | Mechanical & Narrative Effect |
| --- | --- | --- | --- |
| **Persuade / Bargain / Bluff** | `persuasion` vs `derived.poise` or DC | `clear_speech` *(soft: `-2` if blocked)* | Shifts `trust` / `affection`, lowers `social_heat`, secures favors or information |
| **Intimidate / Assert Dominance** | `intimidation` vs `derived.poise` or DC | `speech` *(soft: `-2` if blocked)* | Forces compliance, drains target `composure`, adds `+suspicion` or `+rival` on near miss |
| **Flirt / Charm / Tease** | `seduction` vs `derived.poise` | — *(stronger with `clear_speech`)* | Boosts `attraction`, chips target `composure` (overflows to `arousal`) |
| **Covert Touch / Hidden Trigger** | `stealth` / `thievery` vs bystander `perception` + `seduction` *(or `set_item_mode`)* | `fine_manipulation` *(concealed contact)* | Stays in `social`; forces target `discipline` facade check to break poise or spike `social_heat` *(see Section 7.6)* |
| **Read the Room / Sense Motive** | `insight` or `perception` vs DC | `sight` or `hearing` | Detects lies, hidden traps/weapons, active hidden gear, or impending `privacy_risk` |
| **Maintain Facade / Hold Composure** | `discipline` vs DC *(scaled by `arousal` / heat)* | — | Conceals active hidden gear, blushes, or distress; prevents `social_heat` spike |
| **Sleight of Hand / Snooping / Lockpick** | `thievery` vs DC | `fine_manipulation` *(soft: `sight` missing → `-3`)* | Picks locks, steals keys, plants items, or disables simple clasps quietly |
| **Tidy / Redress & Recover** | Passive *(time beat)* | `walk`, `fine_manipulation` *(for own clothing)* | Calls `tidyActorClothing` (`/tidy`) to reset `garmentState` to `'intact'` (non-damaged) and lets `stamina`/`composure` recover |

### 7.4 Intimate Actions (`stage.mode == 'intimate'`)

| Action | Check / Mechanic | Cost / Trigger | Effect |
| --- | --- | --- | --- |
| **Tease / Escalate** | `seduction` vs `derived.poise` *(or passive prose)* | Beats / Observer | Deals `1d6 + 3 + max(0, derived.magnetism) * 2` (+ Charm tier bonus) to `composure`, overflowing directly into `arousal` (additive **`×2.5`** multiplier cap) |
| **Take Lead / Pin / Control Pace** | `athletics` (`force`) or `acrobatics` (`tempo`) vs target | `1–2 stamina` | Shifts pacing control to the actor; enables applying/tightening restraints or advancing escalation |
| **Shift / Remove Garment** | `setSlotGarmentState` *(enforces lock & occlusion rules)* | Free / Minor | Moves clothing between `intact` → `disheveled` → `shifted` → `removed`, revealing inner layers via `showBeneath: true` |
| **Apply / Tighten / Toggle Gear & Bonds** | `set_item_mode` / `apply_restraint` | Minor | Toggles active items (e.g., `off` → `high`), activates `dotResource` & `ItemTimerDef`s, or raises restraint `tightness` (`1..3`) |
| **Resist / Edge / Hold Back** | `discipline` or `endurance` vs intensity DC | `1–2 stamina` | Delays `arousal` `onMaxCycle` (*Climax* / *Overwhelmed*), stabilizes `composure`, or triggers endurance achievements |
| **Slip / Test Bonds** | `acrobatics` (`slip`), `athletics` (`struggle`), or `thievery` (`pick`) | `2 stamina` | Tests current binding strength against Escape DC without breaking scene tone |
| **Soothe / Aftercare / Check Surroundings** | `insight` / `perception` *(surroundings)* or passive | Beats | Restores `composure`, softens `arousal` drop, boosts `trust` / `affection`, or checks/lowers `privacy_risk` |

### 7.5 Universal Cross-Mode Spend Actions (`spendActions`)

Available across **all three** scene modes to give players tactical tension at critical moments:

| Spend Action | Timing | Cost | Effect |
| --- | :---: | --- | --- |
| **Push Effort** | `pre_roll` | `2 stamina` | Grants `+2` or `advantage` on the upcoming check (usable on attacks, bluffs, escapes, or resistance) |
| **Steel Nerves** | `anytime` | `2 stamina` *(once/scene)* | Restores `1d6 + max(0, mod.resolve)` `composure` immediately |
| **Catch Breath** | `anytime` | `2 composure` or Minor *(once/scene)* | Restores `1d6 + max(0, mod.vigor)` `stamina` immediately |
| **Safeword / Hard Stop** | `anytime` | Free | Triggers `safetyOverride` (`lines` / `veils`, optional fade-to-black, clears active crisis/restraints safely) |

### 7.6 Cross-State Actions, Disposition Ladder & Hybrid Contests

The three modes are **porous**, not walled off. Every cross-pillar tactic feeds into **one shared 4-stage target disposition ladder** wired to `aiTurnPlanner.actionLocks` and `resolution.defeatConditions`.

#### Shared 4-Stage Target Disposition Ladder
| Stage | Label | How You Push a Target Here | Mechanical & AI Effect |
| :---: | --- | --- | --- |
| **0** | **Hostile / Guarded** | Default combat or tense negotiation | Normal lethal attacks / full social guard |
| **1** | **Distracted / Rattled** | Seduction hit, Covert Touch, Feint, or `arousal >= 30` | `-2` to attacks or Social checks against you; opens flanks/slips |
| **2** | **Hesitant / Compromised** | Mid-combat Parley, `composure == 0` + `arousal >= 50`, or failed Facade | Target must pass **`discipline`** to attack lethally; AI `actionLocks` shift to parley/grapple/hesitate; `+2` to **Persuade**, **Restrain**, or **Expose** |
| **3** | **Swayed / Subdued** | 2nd/Crit Parley, `composure == 0` + `arousal >= 80`, Pinned Climax/`0 stamina`, or 2+ tight restraints | Breaks off combat; triggers clean **`combat` → `social`** or **`combat` → `intimate`** transition |

#### 1. Mid-Combat Parley / De-escalation (`Social → Combat`)
- **Action — Parley / Offer Terms** *(Main, requires `speech`)*: Roll `persuasion` or `intimidation` vs target's `derived.poise`.
- **Battlefield Leverage:** `+2` if target is `< 50% hp`, `composure == 0`, bound, or outnumbered; `+2` if offering `coin`, `favor`, or real leverage; `-3` if target is unhurt and high `rival`.
- **2-Step Payoff:**
  - **Success:** Pushes target to **`Hesitant`** (AI shifts off lethal attacks or must pass `discipline` to strike next turn).
  - **Critical Success** *(or Success against an already `Hesitant`, wounded, or bound target)*: Ends hostilities immediately and transitions **`combat` → `social`**.
  - **Hard Failure:** Target scorns the offer (`+1 rival`) and **cannot be parleyed again until battlefield leverage changes**.

#### 2. Covert Touch & Hidden Gear Mid-Negotiation (`Intimate → Social`)
Keeps the scene **in `social` mode** so onlookers, `social_heat`, and `privacy_risk` remain live while undermining someone's poker face.
- **Step 1 — Discretion *(if onlookers exist)*:** `stealth` or `thievery` vs bystander `perception` *(auto-passes via passive threshold for subtle remote triggers or concealed under-table contact)*. Failure ticks **`privacy_risk` / `social_heat` (`+1–2`)**.
- **Step 2 — Pressure:** `seduction` vs target `derived.poise` (or `set_item_mode` on a hidden toy they are wearing), dealing `composure` → `arousal` pressure.
- **Negotiation Payoff:** Forces an immediate **Maintain Facade (`discipline`)** check on the target. On failure (or at `composure == 0`), they suffer **`-2` to `-4` on their next Social check**, spike **`social_heat`** on *themselves*, or pull you somewhere private (**`social` → `intimate`**).

#### 3. Tactical Bondage Combat (`Combat ↔ Intimate`)
- **2-Step Binding Pacing:**
  - **Snare / Entangle** *(whip, lasso, bola, cuffs vs `evasion`)* attaches a *Snared* state or loose (`tightness: 1`) anchor.
  - On an already grappled, staggered, or `composure == 0` target, **Restrain** escalates faster—tightening and locking or linking wrists to waist/ankles in a single action.
- **Trigger Opponent's Gear:** Minor action calling `set_item_mode` on `target: 'target'` (via remote, command word, or tether), forcing a `discipline` check on the wearer.
- **Expose / Shift Gear:** Combat maneuver against a grappled or `composure == 0` foe calling `setSlotGarmentState` to shift outer clothing/armor out of the way so Layer 1–2 toys or restraints can be applied underneath.
- **Non-Lethal Capture Win Condition (`defeatConditions`):** **Captured / Subdued** ends combat cleanly when a target has **2+ major zones bound at `tightness >= 2`**, or is **pinned with arms bound and `composure == 0`**.

#### 4. In-Combat Seduction & Bold / Exposed Gambit (`Intimate → Combat`)
- **Bold / Exposed Gambit:** Voluntarily drop guard (`-2 evasion` until next turn) or shift your own garment (`intact` → `disheveled`/`shifted`) to gain **`advantage`** and **`+50%` `composure`/`arousal` impact** (stacks additively up to the **`×2.5` cap**, Section 6.2) on an in-combat `seduction` or intimate grapple maneuver.
- **Target Susceptibility Gating:** Add target's `attraction` edge value to `seduction` rolls; impose `disadvantage` vs. stoic/hostile strangers; mindless foes are `immune` (rewarding `insight` checks first to read who can be swayed).

#### 5. Sex Wrestling / Sensual Grappling (`Combat + Intimate` Hybrid)
Runs inside **`combat`** using `stage.vars.combatRules = 'lethal' | 'subdual' | 'sensual_grapple'` (no 4th scene mode required), driven by a **3-part loop**:
1. **Positional Control (`Dominant` / `Neutral` / `Pinned`):** Contested with `athletics` (`force`) or `acrobatics` (`grace`). **Dominant** grants `+2` / `advantage` on **Expose/Shift Garment**, **Restrain**, and **Stimulate / Overwhelm**; **Pinned** restricts options to **Reverse / Slip**, **Resist / Edge**, or **Counter-Tease**.
2. **Garment Exposure Multiplier (`GarmentState`):** Moving clothing `intact → disheveled → shifted → removed` amplifies sensual pressure (**`+50%` `arousal` when exposed**; stacks additively with `composure == 0` **`+50%`**, **Bold Gambit** **`+50%`**, and **Blindfold + Gag** **`+25%`**, capped at **`×2.5` total**).
3. **Non-Lethal Submission Win Conditions (`defeatConditions`):** Moves drain **`stamina` + `composure` → `arousal`** instead of `hp`. **Subdued / Submitted** triggers when a fighter hits an **`arousal` `onMaxCycle`** while `Pinned` or `composure == 0`, reaches **`0 stamina` while `Pinned`**, has **2+ major zones bound at `tightness >= 2`**, or voluntarily **Yields / Submits**—ending `turnsMode` and pivoting cleanly into **`intimate`** aftermath with the winner holding control.

### 7.7 Mode-Gated UI & AI Wiring

- **Mode-Gated Action Groups (`ui.actionGroups`):** Each pillar owns its own collapsible button group gated by `when: "stage.mode == 'combat'"`, `"stage.mode == 'social'"`, or `"stage.mode == 'intimate'"`, alongside a compact always-visible bar for universal actions (`Push Effort`, `Steel Nerves`, `Tidy / Redress`, `Safeword`).
- **Combat AI (`aiTurnActions`):** NPCs pick weighted legal actions each turn using `preferOppositeControl` and `preferTargetEdgeTypes` (e.g., targeting high-`rival` PCs or exploiting *Flustered* targets with `composure == 0`).
- **Social & Intimate Routing (`observer.doIntentCategories`):** Natural-language actions written in prose route directly to the matching check ID, while `dedupeDeterministicEvents: true` prevents the Observer from double-charging resource deltas already applied by a button press or slash command.

---

# Part IV — Gear, Restraints & Progression

## 8. Gear, Layering, Integrity & Scaling

To cover **underwear, inserts, everyday/formal clothing, combat armor, weapons, accessories, and full bondage/fetish sets** without slot conflicts or NovelAI context bloat, gear is organized into a **5-layer occlusion stack** backed by the interpreter's 64 canonical appearance slots (`src/core/appearanceSlots.ts`).

### 8.1 The 5-Layer Physical Stack (`equipment.layers`)

| Order | `layerId` | `occludesLower` | Canonical Slots | Purpose |
| :---: | --- | :---: | --- | --- |
| **1** | `skin_and_inserts` | `false` | `intimate_front`, `intimate_rear`, `chest_under`, `mouth_inner` | Plugs, clamps, inner gags, intimate wear directly against skin |
| **2** | `underlayer` | `true` *(when locked/opaque)* | `underwear_top`, `underwear_bottom`, `pelvis_gear`, `legwear` | Underwear, chastity belts, stockings; occludes Layer 1 inserts and stays hidden under Layer 3 |
| **3** | `clothing` | `true` | `top`, `bottom`, `full_outfit`, `footwear`, `outerwear` | Social dress code, style tags, and `GarmentState` positioning |
| **4** | `armor` | `true` | `torso_armor`, `legs_armor`, `headwear` | Combat `evasion` & wear mitigation; must be loosened/removed to access inner layers |
| **5** | `gear_and_bonds` | `false` *(except enclosures/hoods)* | `held_main`, `held_off`, `hands`, `waist`, `neck`, `neck_restraint`, `mouth_outer`, `eyewear`, `face_cover`, `hood`, `restraints_arms`, `restraints_waist`, `restraints_legs`, `full_enclosure`, `device` | Weapons, status accessories, harnesses (`showBeneath: true`), gags, blindfolds, and restraints |

**Automatic nested occlusion & lock enforcement (`isSlotOccluded`):**
- A locked `pelvis_gear` (Layer 2) automatically blocks removing or shifting `intimate_rear` (Layer 1) until unlocked.
- Wearing `bottom` (Layer 3) hides `pelvis_gear` and `intimate_rear` from `Appearance:` during **Social** scenes while keeping their `arousal`, `composure`, and `blocksCapabilities` effects active—until `bottom` becomes `shifted`, `removed`, `damaged`, or `transparent`.

### 8.2 Gear Categories Across All 3 Modes

- **Inserts & Underlayer (`skin_and_inserts` + `underlayer`):**
  - *Combat:* Zero/minimal armor, except enchanted wards (`+1 poise`, reduced `arousal` gain) or hidden curses.
  - *Social:* Normally concealed for **secret-state tension**; matching/fine sets give subtle confidence (`+1 poise`), while revealing/risque pieces cause embarrassment penalties only if exposed.
  - *Intimate:* Auto-revealed by `showBeneath: true` when outer layers are `shifted` or `removed`.
- **Everyday & Formal Clothing (`clothing`):**
  - *Combat:* Full mobility (no `grace`/`tempo` penalty), low `wear` durability (tears expose inner layers).
  - *Social:* Primary Social gear lever—style tags (`formal`, `casual`, `noble`, `uniform`, `risque`, `travel`) grant conditional `poise` / `magnetism` bonuses when matching the stage.
  - *Intimate:* Driven by `GarmentState` (`intact` → `disheveled` → `shifted` → `removed`) with optional `disheveledAppearance` / `shiftedAppearance`.
- **Armor (`armor`) — 3 Weight Tiers:**

| Tier | Combat | Social | Intimate |
| --- | --- | --- | --- |
| **Light / Concealed** *(silk-mail, reinforced corset, leather)* | `+1–2 evasion`, full `tempo` | Passes as normal attire (no `magnetism` penalty) | Quick to loosen; can stay on aesthetically |
| **Medium** *(brigandine, breastplate)* | `+2–3 evasion` & wear shield | Signals readiness (`+force` intimidate, `-1 magnetism` in formal scenes) | Blocks inner layers until unbuckled |
| **Heavy** *(full plate)* | `+4 evasion`, `-1 tempo` | Imposing (`+2 force` intimidate, `-2 magnetism` in polite society) | Must be fully removed for intimate access |

- **Weapons & Implements (`held_main`, `held_off`):** Heavy/Melee → `force`; Finesse/Ranged → `grace`; Tactical/Focus → `wits`; Courtly/Charm implements (fans, chimes, whips, staves) → `magnetism` (targeting `composure` / `arousal`). Supports `ItemDef.modes` (`Drawn` / `Sheathed` or `Lethal` / `Subdue`): `Drawn` unlocks attacks in Combat and raises `suspicion`/`social_heat` in Social.
- **Accessories, Charms & Restraints (`gear_and_bonds`):** Flat stat/derived mods, shield pools, `arousal` wards, capability blocks (`speech`, `verbal_focus`, `weapon_use`, `fine_manipulation`), status pieces (noble signets, collars), cursed items (`bindOnEquip`, `hiddenUntilEquipped`, secret `removalRules` behind the Spoiler Firewall), and persistent `activeRestraints`.

### 8.3 Integrity (`wear`) vs. Positioning (`GarmentState`)

Physical damage and positioning stay strictly separate across all three modes:
- **`wear` / `damaged` (Combat / Traps):** Attacks apply **`floor(damage * 0.25)`** *(min `1`)* `wear` to the outermost worn layer (**`×2`** on Crits, acid, or shredding attacks; **halved** while Guarding). Persists into Social/Intimate scenes until repaired (**Repair / Mend**) or replaced. Degrades through `degradationBands`:
  - **`67–100%` — Intact:** Full protection and style bonuses.
  - **`34–66%` — Scuffed:** Minor tears; `-1 poise` in formal scenes.
  - **`1–33%` — Torn:** Halves armor `evasion` bonus and reveals underlayers (`showBeneath: true`).
  - **`0%` — Breached:** `0` armor bonus; forces `exposed` until repaired or replaced.
- **`GarmentState` (Social / Intimate):** Tracks `'intact' | 'disheveled' | 'shifted' | 'removed'`, updates via Observer (`trackClothingState: true` in `intimate`), `/garment`, or deterministic actions (**Expose**, **Bold Gambit**), enforces `occludesLower` / `locked` / `curse` guardrails, reveals underlayers via `showBeneath: true`, and resets via `/tidy` / `Tidy / Redress` (as long as the item is not `damaged`).

### 8.4 Multi-Part Set Example: Complete Pony-Gear Tack

Multi-part sets populate multiple canonical slots cleanly via `appearance.parts[]` and can be grouped under a `slotGroup` (e.g., `pony_tack`) to track set completion or collapse into one Memory summary when intact:

| Piece | Canonical Slot(s) | Layer | Key Effects & Occlusion |
| --- | --- | :---: | --- |
| **Tail plug** | `intimate_rear` + `tail` *(via `parts[]`)* | `1` | Plug occluded by `pelvis_gear` / `bottom`; attached `tail` remains visible unless enclosed |
| **Chastity belt** | `pelvis_gear` | `2` | `occlusionDepth: 2` — occludes `underwear_bottom`, `intimate_front`, `intimate_rear`; supports `lock` + `escapeMethods` |
| **Pony boots** | `footwear` *(occludes `ankles`)* | `3` | Modifies `grace`/`tempo`/balance; blocks `sprint` *(unless trained trait)* |
| **Pony gloves / hoof mittens** | `hands` *(+ `occludesSlots: ['held_main', 'held_off']`)* | `5` | Blocks `weapon_use`, `two_handed`, `fine_manipulation`, and `somatic_focus` (prevents self-picking locks) |
| **Body harness** | `restraints_waist` + `torso_armor` / `shoulders` *(with `showBeneath: true`)* | `5` | Sits over skin/clothing without hiding what is beneath; supports `tightness` penalties |
| **Bridle / headgear** | `headwear` / `face_cover` + `neck_restraint` *(optional blinkers on `eyewear`)* | `5` | `showBeneath: true` on straps keeps hair/face visible; blinkers occlude `eyes_state` |
| **Bit-gag** | `mouth_inner` + `mouth_outer` | `1` / `5` | Occludes `expression`; blocks `speech` and `verbal_focus` |

### 8.5 Item Rarity Tiers (T0–T4), Weapon Curves & Slot Power Budgets

Because the interpreter uses a **`1–20` attribute scale**, **`1d20` bounded accuracy**, linear HP/Composure growth (`+4 HP` / `+2 Composure` per level), and a fixed **`0–100` Arousal gauge**, item bonuses must scale **tightly and predictably**.

| Tier | Rarity | Target Level | Weapon Hit Bonus (`resultMod`) | Weapon Base Die Upgrade | Armor / Defense Enchantment | Core Attribute `statMods` (per item) | Passive Derived / Check Bonus | Mode / Timer / Active Budget |
| :---: | --- | :---: | :---: | :---: | :---: | :---: | :---: | --- |
| **T0** | **Common** *(Mundane)* | Lv. 1–3 | `+0` | Base die (e.g. `1d6`) | `+0` *(tier base only)* | `0` | `+0` *(style tags only)* | Toggleable state only (`Drawn`/`Sheathed`) |
| **T1** | **Uncommon** *(Masterwork / Minor)* | Lv. 3–6 | `+1` | Base die + `1` *(or `1d8`)* | `+1 evasion` *or* `+1 poise` | `+1` to 1 stat *(conditional or flat)* | `+1` situational *(1 pillar)* | 1 active action (`1/rest`) or gentle DoT (`+1 arousal/min`) |
| **T2** | **Rare** *(Enchanted)* | Lv. 6–10 | `+2` | `2d6` *(or `1d10`)* | `+1 evasion` & `+1 poise` *(or `+2` one)* | `+1` to 2 stats *(or `+2` one)* | `+1` global *or* `+2` situational | `ItemModeDef` w/ `appearance` + DoT (`+1–2/min`) or repeating timer (`+5/10m`) |
| **T3** | **Epic** *(Renowned)* | Lv. 10–15 | `+3` | `2d8` *(or `2d6 + 2`)* | `+2 evasion` & `+1 poise` *(or `+2` one + shield)* | `+2` to 1 stat & `+1` to 1 stat | `+2` global *or* `+1 die` conditional | Multi-mode gear + `onEnter`/`onExit` hooks + timer (`+8–10/10m`) or ward shield |
| **T4** | **Legendary / Relic** | Lv. 15–20 | `+4` | `2d10` *(or `3d6 + 2`)* | `+3 evasion` & `+2 poise` + immunity/ward | `+2` to 2 stats *(hard cap `+3` single)* | `+2` global + unique rule override | Signature `activeActions`, `set_item_mode` traps/auras, dramatic `onExpire`/`onFull` |

#### Weapon Damage & Impact Curves by Archetype
Calibrated so a level-appropriate opponent falls (or breaks `composure`) in **3–5 solid hits**:

| Archetype | Scaling Stat | T0 Common | T1 Uncommon | T2 Rare | T3 Epic | T4 Legendary |
| --- | --- | --- | --- | --- | --- | --- |
| **Light / Finesse** *(dagger, rapier, bow)* | `mod.grace` | `1d6` | `1d6 + 1` | `1d8 + 2` | `2d6 + 3` | `2d8 + 4` |
| **Standard / Versatile** *(sword, spear)* | `derived.force` | `1d8` | `1d8 + 1` | `2d6 + 2` | `2d8 + 3` | `2d10 + 4` |
| **Heavy / Two-Handed** *(greatsword, maul)* | `derived.force` | `1d10` | `2d6 + 1` | `2d8 + 2` | `2d10 + 3` | `3d8 + 4` |
| **Tactical / Focus** *(staff, wand, emitter, sidearm-tech, gadget)* | `mod.wits` | `1d6` | `1d8 + 1` | `2d6 + 2` | `2d8 + 3` | `2d10 + 4` |
| **Courtly / Charm** *(fan, chime, whip)* | `derived.magnetism` | `1d6` *(comp.)* | `1d6 + 1` *(comp.)* | `1d8 + 2` *(+3 arousal)* | `2d6 + 3` *(+6 arousal)* | `2d8 + 4` *(+10 arousal)* |

#### Slot Role Budgets, Stacking Caps & Loot Rules
- **Slot Budgets:** Primary (`held_main`, `torso_armor`, `full_outfit`) = `100%` tier budget; Secondary (`held_off`, `legs_armor`, `headwear`, `outerwear`) = `50–65%`; Underlayer & Inserts = `poise`, `arousal` wards/DoT, hidden locks; Accessories = narrow single bonus or active.
- **Hard Total-Gear Stacking Caps:** Max **`+4`** total to any single core attribute *(base + gear core attributes clamp at **`20`** unless a T4 Relic explicitly raises the cap via `attributeOverrides.max`)*; max **`+4`** total magical `evasion`/`poise` bonus (excluding base armor & core stats); sustained combined passive `arousal` DoT capped at **`+3–4/min`** (`+15/10m`). Prefer conditional bonuses over always-on flats.
- **Mundane (T0) stays relevant:** Style tags, `GarmentState`, occlusion, and relationship context never obsolete with level. Drop mostly current-tier items plus occasional next-tier "chase" pieces.

### 8.6 Intimate Gear, Active Toys & Restraint Scaling

Passive `arousal` gain depends primarily on **what the item actually does**, not just its rarity tier:

| Gear Category | Examples | Passive `dotResource` (`arousal/min`) | Pulse `timer` (`10m`) | Primary Mechanical Role |
| --- | --- | :---: | :---: | --- |
| **Containment & Restraints** | Plain chastity belt, cuffs, collar, harness, bit-gag, pony boots/gloves | `0` *(T0–T2)* / `+0.25–0.5` *(enchanted T3–T4)* | None *(unless cursed/enchanted)* | `blocksCapabilities`, `occludesLower` lock gating, `composure` pressure, and narrative tension |
| **Static Internal Inserts & Clamps** | Non-vibrating vaginal plug, anal plug / tail plug, nipple clamps, textured inserts | `+0.5–1.5/min` *(soft ceiling **`35–45`**; never triggers `onMaxCycle` alone)* | `0–4` *(movement/tightness cues)* | Steady background distraction and passive `arousal` floor (`25`) while worn |
| **Active / Enchanted Stimulation Toys** | Vibrating or pulsing vaginal/anal plugs, remote-toggled inserts (`ItemModeDef` / `ItemTimerDef`) | **`+1.5–4/min`** *(active mode pushes to `100`; idle `Off` mode falls back to Static Insert **`+0.5–1.5/min`**, soft ceiling **`35–45`**)* | **`+6–15`** *(active mode; `0–4` when idle)* | Rapid escalation—especially dangerous when locked beneath `pelvis_gear` or paired with restraints |

| Tier | Escape DC | Durability (`wear`) | Lock / Timer Profile | Active Toy `dotResource` (`arousal/min`) | Active Toy Pulse (`10m`) | `CurseDef` / Removal |
| :---: | :---: | :---: | --- | :---: | :---: | --- |
| **T0** Common | `10` | `30` | Simple knot/buckle; easy `cut` or `slip` | `0` *(static plug: `+0.5`)* | None | None |
| **T1** Uncommon | `12` | `45` | Basic lock (`pickable`), `unlockAtMinutes: 30` | `+1`–`1.5` *(active mode)* | `+4`–`6` | Single simple rule (`item` / `spell`) |
| **T2** Rare | `14` | `60` | Reinforced lock, `unlockAtMinutes: 120`, optional `tightness` | `+1.5`–`2.5` | `+6`–`9` | 1–2 rules (`shrine` / `keyTag` / override) |
| **T3** Epic | `16` | `80` | `cutResistant: true`, `unlockAtMinutes: 360`, `set_item_mode` auto-escalate | `+2.5`–`3` | `+10`–`12` | Multi-step / `check` or `quota` |
| **T4** Relic | `18–20` | `100+` | Arcane/bonded lock, `hiddenUntilEquipped`, `removalMode: 'all'` | `+3`–`4` | `+15` | Quest/ritual removal behind Spoiler Firewall |

### 8.7 Context Budget Rules (Anti-Bloat)
1. **Intact collapsing:** Use `slotGroups[].memorySummaryWhenIntact` so neat full outfits or sets compress to a single phrase in Memory, automatically expanding whenever any slot becomes `disheveled`, `shifted`, `removed`, or `damaged`.
2. **Mode-aware projection:** **Combat** prioritizes weapons/armor/shields; **Social** prioritizes visible style, condition, and status pieces; **Intimate** suppresses weapon/combat math (`includeLoadoutInMemory: false`) so `Appearance:` focuses cleanly on layered clothing, `garmentState`, revealed underlayers, collars, and restraints.

---

## 9. Restraint, Binding & Bondage Rules

Restraints are modeled along **3 modular axes**—**Body Zone × Binding Geometry / Chain Length × Cross-Zone Tether**—yielding exact debuffs via `RestraintDef` (`tightness`, `blocksCapabilities`, `lock`, `escapeMethods`). All `blocksCapabilities` entries strictly use the **12 canonical keys** defined in Section 5.2.

### 9.1 Arms & Wrists (`restraints_arms`) — Position × Chain Length

| Binding Configuration | `evasion` / `tempo` | Check / Stat Debuffs | `blocksCapabilities` | Cross-Pillar Impact |
| --- | :---: | --- | --- | --- |
| **Unlinked Wrist Cuffs** | `0` | `0` | None *(ready anchor)* | **Social:** Suspicious if visible; **Combat/Intimate:** Can be clipped/linked in 1 action |
| **Wrists in Front — Long Chain** *(~18–24")* | `-1 evasion`, `-1 tempo` | `-1` melee/ranged attacks; `-1` fine tasks | `two_handed` | Can still hold a 1H weapon/focus, drink, write, or attempt `pick` (`-1`) |
| **Wrists in Front — Short Chain / Close-Bound** *(~2–6")* | `-2 evasion`, `-2 tempo` | `-3` melee/ranged & `force` grapples; `-2` fine tasks; hard to climb | `two_handed` | Hands forced to move together; wide gestures impossible; `pick` self-lock at `-3` (`disadvantage`) |
| **Wrists Linked to Waist Belt** *(front/side D-rings)* | `-2 evasion`, `-2 tempo` | `-3` arm reach; cannot guard face/chest or parry | `two_handed`, `weapon_use` | Arms pinned to hips; **Social:** Clear captivity unless concealed under `outerwear` |
| **Wrists Behind Back — Long Chain** | `-3 evasion`, `-2 tempo` | `-4` arm/balance checks; cannot reach front | `weapon_use`, `two_handed`, `fine_manipulation` | **Combat:** Cannot attack with arms or break a fall; **Intimate:** Front exposed (`-1 poise`) |
| **Wrists Behind Back — Short / Rigid / Elbow-Bound** | `-4 evasion`, `-3 tempo` | Auto-fail arm checks; `-2 grace` balance; `-2 poise`; cannot self-pick lock | `weapon_use`, `two_handed`, `fine_manipulation`, `somatic_focus` | **Combat:** Escape (`struggle`/`slip`) only; **Intimate:** Forces posture/arch and cedes physical control |

### 9.2 Hands & Arms Enclosure (`hands` / `full_enclosure`)

| Configuration | Stat / Roll Debuffs | `blocksCapabilities` | Notes |
| --- | --- | --- | --- |
| **Hoof / Paw / Padded Mittens** | `-2` balance/climbing | `weapon_use`, `two_handed`, `fine_manipulation`, `somatic_focus` | Even with arms free, fingers cannot grip hilts, keys, or knots; forces `struggle`, `slip`, or `ally_rescue` |
| **Straitjacket / Bondage Sleeves** | `-4 evasion`, `-3 tempo` | `weapon_use`, `two_handed`, `fine_manipulation`, `somatic_focus` | Multi-slot `coversSlots` + `occludesLower: true` blocks reaching inner layers or self-picking locks |

### 9.3 Legs, Ankles & Restrictive Footwear (`restraints_legs` / `footwear`)

| Configuration | `evasion` / `tempo` | Movement & Check Debuffs | `blocksCapabilities` |
| --- | :---: | --- | --- |
| **Ankle Cuffs — Long Chain / Hobble** | `-1 evasion`, `-2 tempo` | Half movement; `-2` acrobatics (`grace`); cannot jump well | `sprint` |
| **Ankle Cuffs — Short Chain / Close-Bound** | `-3 evasion`, `-3 tempo` | Shuffle/hop only; `-4` dodge/balance; cannot kick; shove risks Prone | `sprint`, `flee` |
| **Spreader Bar** *(ankles or knees held wide)* | `-4 evasion`, `-4 tempo` | Awkward tiny steps or stationary; cannot close legs; `-2 poise` in Social/Intimate | `sprint`, `flee` |
| **Knees + Ankles Bound / Frogtie** | `-5 evasion`, `-5 tempo` | Floor-bound/stationary; cannot stand or kick; melee foes gain `advantage` | `walk`, `sprint`, `flee` |
| **Restrictive Footwear** *(pony / ballet boots)* | `-1 evasion`, `-2 tempo` | `-1` stealth (loud hooves/heels); `grace` check on rough terrain | `sprint` *(unless trained trait)* |

### 9.4 Mouth & Sensory Restraints (`mouth_inner`, `mouth_outer`, `eyewear`, `hood`)

| Configuration | Stat / Check Debuffs | `blocksCapabilities` | Cross-Pillar Effect |
| --- | --- | --- | --- |
| **Bit-Gag / O-Ring / Ring Gag** | `-2` verbal persuasion/bluff; `-1 poise` | `verbal_focus`, `clear_speech` | **Combat:** Stops incantations/callouts; **Social:** Cannot negotiate clearly; **Intimate:** Exposed mouth cues |
| **Ball Gag / Stuffed / Cleave Gag** | Auto-fail verbal checks (`magnetism` via body language only at `-3`) | `speech`, `clear_speech`, `verbal_focus` | **Social:** Cannot argue or call for help; **Intimate:** Muffled sounds only; heightens vulnerability |
| **Blinkers (`eyewear`)** | `-1 evasion`, `-2` peripheral awareness (`wits`) | None | Narrows tunnel vision in Combat/Social without full blindness |
| **Blindfold (`eyewear`)** | `-4 evasion`, `-3 tempo`; attacks at `disadvantage`; cannot read or spot visual traps | `sight` | **Intimate:** Tactile focus amplifies incoming `arousal` (`+15%` via `resourceGainMult`) |
| **Sensory Hood (`hood`)** | `-4 evasion`, `-4 tempo`, `-2` orientation; muffled hearing | `sight`, `hearing` *(+ `speech` if gagged)* | Amplifies `arousal` (`+20%`) and conceals identity/expression in Social scenes |

### 9.5 Neck, Anchors & Cross-Zone Tethers (`neck_restraint`, `pose`)

| Configuration | Stat / Roll Debuffs | `blocksCapabilities` | Cross-Pillar Effect |
| --- | --- | --- | --- |
| **Collar (Unleashed)** | `0` *(unless cursed/enchanted)* | None | **Social:** Visible status/ownership signal (`-1` to `-2 poise` in polite company unless hidden); leash attachment point |
| **Leashed / Reined (Held by Actor)** | `-2 evasion`, `-2 tempo` | `flee` | Cannot leave tether radius without winning an opposed `force` check; holder can tug to pressure `composure` |
| **Anchored to Wall / Post / Ring** | `-3 evasion` | `flee`, `sprint` | Combat reach capped to chain length; requires `unlock`, `pick`, `cut`, `force` break, or `ally_rescue` |
| **Hogtie / Strict Full-Body Tie** *(wrists linked to ankles behind back)* | `-6 evasion`, `-6 tempo` *(Helpless / `sidelined`)* | `walk`, `sprint`, `flee`, `weapon_use`, `two_handed`, `fine_manipulation`, `somatic_focus` | Effectively `sidelined` in Combat; cannot stand; escape limited to high-DC `struggle`/`slip` or `ally_rescue` |

### 9.6 Stacking Cap, Tightness Ladder, Sensory Synergy & Escape Methods

1. **Stacking Cap (`-6` Floor):** `blocksCapabilities` always stack additively across all active restraints, **but combined `evasion` / `tempo` penalties cap at `-6`** (representing `Helpless`, where attackers already gain `advantage`).
2. **Tightness Ladder (`tightness: 1..3`, `tightnessPenaltyPerStep: 2`):**
   - **1 (Snug):** Base Escape DC (`+0`).
   - **2 (Strict):** `-2` to `slip`/`struggle` escape checks.
   - **3 (Extreme):** `-4` to escape checks; failed attempts drain extra `stamina` (`-2`).
3. **Sensory Deprivation Synergy:** Wearing **Blindfold / Hood + Gag** simultaneously upgrades the total sensory `arousal` bonus to **`+25%`** *(replaces rather than double-counts the standalone Blindfold/Hood bonus; additive toward the `×2.5` cap, Section 6.2)* and adds **`-2 poise`** against teasing, intimidation, or trance.
4. **Escape Methods (`RestraintDef.escapeMethods`):**
   - **`struggle`** (`force`/`might`, costs `stamina`, loud — ticks `privacy_risk` / alerts NPCs)
   - **`slip`** (`grace`, quiet, penalized by `tightness`)
   - **`pick`** (`grace` + `wits`, requires `fine_manipulation` + tool — blocked by mittens or behind-back bindings)
   - **`cut`** (requires blade + free hand; blocked if `cutResistant: true`)
   - **`unlock`** (requires matching `keyTag` or timed `unlockAtMinutes`)
   - **`focus / special`** *(`magic` engine key; `wits`/`resolve`, blocked by gags for `verbal_focus` or behind-back cuffs for `somatic_focus`)*
   - **`ally_rescue`** (ally removes/unlocks on their turn)

---

## 10. Progression, Perks, Achievements & Economy

### 10.1 Leveling Curve, Tier-Scaled Cross-Pillar XP & Lv. 1–20 Schedule

```json
{
  "mode": "xp_levels",
  "levelLabel": "Lv.",
  "xpCurveExpr": "100 * actor.level",
  "maxLevelsPerSession": 2
}
```

*(Incremental XP required to advance from current level: Lv. 1→2 = **`100`**, Lv. 2→3 = **`200`**, Lv. 5→6 = **`500`**, Lv. 9→10 = **`900`**.)*

#### Scene Pacing Targets
| Level Band | XP per Level | Target Pace | Feel |
| :---: | :---: | :---: | --- |
| **Lv. 1 → 2** | `100 XP` | `1–2` scenes | Fast early LitRPG hook & first milestone reward |
| **Lv. 2 → 5** | `200–400 XP` | `2–4` scenes / level | Brisk early-arc momentum as Core Path clicks in |
| **Lv. 5 → 10** | `500–900 XP` | `4–6` scenes / level | Classic mid-novel pace; achievements bridge gaps |
| **Lv. 10 → 20** | `1,000–1,900 XP` | `4–6` scenes / level | Epic progression driven by major arcs & relics |

#### Tier-Scaled Cross-Pillar XP Parity
All three pillars scale with tier to match `xpCurveExpr: "100 * actor.level"` and Section 11 enemy XP:

| Beat Size | Combat | Social | Intimate | T0 *(Lv.1–3)* | T1 *(Lv.3–6)* | T2 *(Lv.6–10)* | T3 *(Lv.10–15)* | T4 *(Lv.15–20)* |
| --- | --- | --- | --- | :---: | :---: | :---: | :---: | :---: |
| **Minor Beat** *(~15×level)* | Skirmish / trap cleared | Small secret or minor favor won | Meaningful composure/privacy beat | **`20`** | **`40`** | **`75`** | **`140`** | **`225`** |
| **Standard Scene** *(~25×level)* | Level-appropriate fight | High-stakes negotiation / bluff / crisis | Tense escalation, endurance test, or bond step | **`35`** | **`75`** | **`150`** | **`280`** | **`450`** |
| **Major Climax** *(~40×level)* | Boss / ambush survived | Arc-defining court win / major alliance | Defining romance/trust milestone or epic achievement | **`60`** | **`125`** | **`250`** | **`450`** | **`750`** |

#### Level 1–20 Progression Schedule
| Level Milestone | Unlocks |
| --- | --- |
| **Every Level** | `+4 max hp`, `+2 max stamina`, `+2 max composure` (via resource `maxExpr`) |
| **Even Levels** *(2, 4, 6, …)* | **`+1` to one core attribute** *(cap `20`, or via `raiseAttribute`)* **+ `+1` Skill Rank** (`0→1` Trained or `1→2` Expert) |
| **Core Path Picks** | Signature `PowerDef` pick at **Lv. 1, 3, 5, 7** *(and **9, 12, 15, 18** for long novels)* |
| **Subclass** | Optional specialization at **Lv. 3** |
| **`derived.mastery` Steps** | `+2` *(Lv. 1–4)* · `+3` *(Lv. 5–8)* · `+4` *(Lv. 9–12)* · `+5` *(Lv. 13–16)* · `+6` *(Lv. 17–20)* |
| **Continuous** *(any level)* | **Achievement-Earned Perks, Titles & Evolutions** *(Section 10.2)* keep progression rewarding between level-ups |

### 10.2 Achievement-Earned Perks, Titles & Perk Evolutions

*(Distinct from the 12 cross-pillar skills in Section 5.3, these are character-defining active techniques, passives, and narrative perks.)*

#### Why Hybrid Beats Pure Skill Trees
| Approach | Strength | Weakness in AI Interactive Fiction |
| --- | --- | --- |
| **Pure Skill Trees** | Strong buildcrafting agency and reliable combat scaling | Clicking nodes feels disconnected from prose; sprawling trees bloat UI and NovelAI context; pushes min-maxing over Social/Intimate roleplay |
| **Pure Hidden Achievements** | Peak LitRPG "learn by doing" immersion across all 3 pillars | Players lack clear build direction and risk falling behind in combat if they miss hidden triggers |
| **Hybrid (Recommended)** | **Intentional build backbone + emergent story rewards** | Best balance of agency, balance, and NovelAI prose magic |

Abilities split into **~30–40% Core Path** (Section 5.1) and **~60–70% Achievement-Earned Perks & Evolutions** unlocked via **deterministic** (`aiEvaluated: false` + `when`) or **AI-evaluated** Observer checks (`aiEvaluated: true` + `criteria`, `requireAchievementEvidence: true`). Rewards run strictly via deterministic `onUnlock: HookAction[]` and global `onAchievementUnlocked` tier hooks.

| Perk / Title | Pillar | Trigger Type | Unlock Condition | Mechanical & Narrative Effect |
| --- | --- | --- | --- | --- |
| **`Bloodied Resolve`** | Combat | Deterministic | Win a fight at `< 25%` `hp` | `+1` to attacks and `discipline` checks while below `50%` `hp` |
| **`Velvet Blade`** | Combat / Social | AI-Evaluated | End a hostile encounter without killing or drawing lethal steel | Spend `stamina` on opening turn to deal `composure` damage instead of `hp` |
| **`Poker Face`** | Social / Intimate | Deterministic | Pass a `discipline`/`persuasion` check while wearing active hidden gear (`arousal >= 40`) | `+2` to `discipline` & `stealth` checks to conceal active gear or arousal |
| **`Disarming Presence`** | Social / Combat | AI-Evaluated | Defuse a noble/guard confrontation purely through charm or bluff | Once per scene, force a target's opening roll against your `derived.poise` |
| **`Iron Composure`** | Intimate / Social | Deterministic | Survive `arousal >= 80` with `composure > 0` | `+1 derived.poise` and `-15%` passive `arousal` pressure from teasing |
| **`Grace Under Burden`** | Intimate / Combat | Deterministic | Win 2 encounters or social scenes while wearing heavy armor or multi-part gear | Ignore `-1` of equipped footwear/gear `tempo` or `acrobatics` penalties |
| **`Dislocate & Slip`** | Restraints | Deterministic | Escape tight restraints solo (`tightness >= 2`) for the first time | `+2` to `slip` escape checks against wrist/ankle bindings |
| **`Calm in the Dark`** | Restraints / Sensory | AI-Evaluated | Keep composure and act decisively while blindfolded or gagged | Halves the soft-impairment penalty from missing `sight` on close-range checks (`bypassCapabilities` option for touch-based tasks) |
| **`Keen Touch`** | Restraints / Gear | Deterministic | Successfully pick or undo a lock/clasp while hindered | `bypassCapabilities: ['fine_manipulation']` for simple clasps & familiar locks despite bulky gloves/mittens |

#### Perk Evolutions (Mutating Base Abilities)
Achievements can **evolve** an existing Core Path ability based on *how* you actually play—swapping the base entry inside `achievements[k].onUnlock` so the sheet stays compact:

| Base Core Path Ability | Triggering Achievement | Evolved Ability | What Changes |
| --- | --- | --- | --- |
| **`Quick Step`** *(Combat dodge)* | *Danced Through Danger* — evaded attacks while wearing restrictive footwear or gear | **`Poised Footwork`** | Keeps full `evasion` bonus in boots/heels and adds `+1 acrobatics` in Social/Intimate scenes |
| **`Charming Smile`** *(Social opener)* | *Blush of Victory* — won a high-stakes bluff while `arousal >= 50` | **`Velvet Tongue`** | Converts embarrassment penalty into `+2` on `persuasion`/`seduction` against attracted targets |
| **`Focus Ward`** *(Resolve boost)* | *Still Waters* — resisted an `arousal` threshold cycle (`onMaxCycle`) with `composure > 0` | **`Still Mind`** | Negates the next passive `arousal` tick source for 10 minutes when activated |

**Context Budget Rules:** Keep a soft cap of **`4–8` active signature perks/titles** in Memory (`exposeTitleInMemory: true`), and prefer qualitative, story-visible mechanics (capability bypasses, resource conversions, unique `activeActions`) over flat `+1%` stat clutter.

### 10.3 Dual-Currency Economy (`coin` + `favor`), Pricing, Sinks & Income

| Resource Key | `kind` | Units (`denominations[]`) | Primary Purpose |
| --- | :---: | --- | --- |
| **`coin`** *(Monetary)* | `'currency'` | **Base Unit** `ratioToBase: 1` · **Major Unit** `ratioToBase: 100` *(Setting skins — Fantasy: `sp`/`gp` · Sci-Fi: `cr`/`kcr` · Modern: `$`/`$100`)* | Everyday purchases, gear, repairs, consumables, bribes, lodging |
| **`favor`** *(Leverage)* | `'counter'` | Integer points (`0+`) | Social & patron leverage: private venue access, custom tailoring/upgrades, clearing `social_heat`, specialized lock/curse removal |

*(Tables below use `sp`/`gp` as shorthand for `1` / `100` base units; swap labels freely per setting pack.)*

#### Gear & Restraint Pricing (Aligned with Section 8.5)
| Tier | Rarity | Target Level | Typical Price | Notes |
| :---: | --- | :---: | :---: | --- |
| **T0** | Common *(Mundane)* | Lv. 1–3 | `10–80 sp` | Everyday clothing, basic weapons, plain leather/restraints |
| **T1** | Uncommon *(Masterwork)* | Lv. 3–6 | `1–4 gp` | Masterwork gear, minor wards, gentle active accessories |
| **T2** | Rare *(Enchanted)* | Lv. 6–10 | `5–15 gp` | Multi-mode gear, DoT/timer toys, reinforced/timed locks |
| **T3** | Epic *(Renowned)* | Lv. 10–15 | `25–60 gp` *(+ `2–4 favor`)* | High-tier enchantments, cut-resistant locks, signature actives |
| **T4** | Legendary / Relic | Lv. 15–20 | `100+ gp` *(or quest-only)* | Rarely sold; earned via major arcs, patronage, or hidden vaults |

#### Everyday Services & Anti-Inflation Sinks
| Service / Sink | Typical Cost | Purpose |
| --- | :---: | --- |
| **Meal / Tavern / Bathhouse** | `2–5 sp` | Minor rest flavor, recovery, gossip hooks |
| **Inn / Private Room** | `10–25 sp` | Safe rest, lowers `privacy_risk`, triggers regen |
| **Garment / Armor Repair** | `15–40 sp` *(or `10–20%` of item value)* | Clears `damaged` / `wear` after Combat or traps |
| **Consumables / Salves / Wards** | `20–100 sp` | HP/stamina/composure potions, soothing balms, keys |
| **Custom Tailoring / Outfit** | `50–150 sp` | Style tags (`formal`, `noble`, `risque`) for Social scenes |
| **Bribe / Locksmith / Info Broker** | `50–300 sp` *or* `1 favor` | Bypasses locked doors, erases `social_heat`, unlocks keys |
| **Specialized Lock / Curse Removal** | `2–10 gp` *(+ quest or `2+ favor`)* | Satisfies persistent `CurseDef` removal rules (shrine ritual, decryption rig, biometric override, master locksmith) |

**4 Anti-Inflation Sinks:** (1) `wear` repair, (2) consumables & wards, (3) social upkeep & wardrobe, and (4) **commissioned upgrades** (enchanting/upgrading iconic T0/T1 pieces into T2/T3 rather than discarding them).

#### Cross-Pillar Income Pacing (per Completed Scene / Contract)
| Tier | Combat *(Bounties / Loot)* | Social *(Contracts / Stipends / Deals)* | Intimate *(Gifts / Patronage / Keepsakes)* |
| :---: | --- | --- | --- |
| **T0** (Lv. 1–3) | `25–60 sp` | `20–50 sp` *or* `1 favor` | `15–40 sp` gift *or* `1 favor` |
| **T1** (Lv. 3–6) | `1–3 gp` | `1–2 gp` + `1 favor` | `1–2 gp` accessory/keepsake + `1 favor` |
| **T2** (Lv. 6–10) | `4–10 gp` | `3–8 gp` + `1–2 favor` | `3–6 gp` enchanted gift + `2 favor` |
| **T3** (Lv. 10–15) | `15–35 gp` | `10–25 gp` + `2–3 favor` | `10–20 gp` bespoke item + `2–3 favor` |
| **T4** (Lv. 15–20) | `50+ gp` / relic | Estate, title, `4+ favor` | Relic gift, patron backing, `4+ favor` |

---

# Part V — Creatures, Scaling & Engine Reference

## 11. Creature Scaling & Starter Bestiary (Lv. 1–20)

### 11.1 Age Categories & Lifecycle Scaling (Civilians & Long-Lived Monsters)

> **Safety Boundary (`safetyOverride`):** **Intimate pillar mechanics** (`intimate` mode, `arousal`, `seduction`, adult gear/restraints) apply **strictly to consenting adult characters only**. Juvenile humanoid stat blocks (*Child* / *Teen* civilians) exist purely for worldbuilding, Social scenes, and non-intimate story continuity.

#### 1. Mortal / Humanoid Aging Curve (Lv. 1 Civilian Stat Blocks)
Physical stats (`might`, `grace`, `vigor`) follow a **bell curve**—peaking in Prime Adulthood and tapering in later years—while mental stats (`wits`, `resolve`) **rise steadily with lived experience**:

| Age Stage | `MGT` | `GRC` | `VIG` | `WIT` | `RSV` | `ALR` | `Eva / Poise` | `Tempo / Force / Mag` | `HP / STA / COMP` | Modifiers vs. Prime Adult |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | --- |
| **Child** *(~6–12)* | `5 (-3)` | `10 (+0)` | `7 (-2)` | `8 (-1)` | `7 (-2)` | `9 (-1)` | `10* / 7` | `-1 / -4 / -1` | `23 / 18 / 23` | `MGT -5`, `VIG -3`, `WIT -2`, `RSV -3`, `ALR -1` *(Small: `+1 eva`, `+2 stealth`, `-2 force/athletics`)* |
| **Teen / Youth** *(~13–17)* | `8 (-1)` | `11 (+0)` | `9 (-1)` | `9 (-1)` | `8 (-1)` | `10 (+0)` | `9 / 9` | `-1 / -2 / 0` | `25 / 20 / 24` | `MGT -2`, `GRC +1`, `VIG -1`, `WIT -1`, `RSV -2` |
| **Prime Adult** *(~18–45)* | `10 (+0)` | `10 (+0)` | `10 (+0)` | `10 (+0)` | `10 (+0)` | `10 (+0)` | `10 / 10` | `0 / 0 / 0` | `26 / 22 / 27` | Baseline (`0` all) |
| **Mature** *(~46–64)* | `9 (-1)` | `9 (-1)` | `9 (-1)` | `11 (+0)` | `11 (+0)` | `10 (+0)` | `9 / 10` | `-1 / -2 / -1` | `25 / 21 / 28` | `MGT -1`, `GRC -1`, `VIG -1`, `WIT +1`, `RSV +1` |
| **Elder** *(~65+)* | `7 (-2)` | `7 (-2)` | `7 (-2)` | `12 (+1)` | `13 (+1)` | `10 (+0)` | `8 / 11*` | `-1 / -3 / -1` | `23 / 19 / 31` | `MGT -3`, `GRC -3`, `VIG -3`, `WIT +2`, `RSV +3` *(often `+1–2` status `poise`)* |

- **\*Note:** Child `Eva 10` includes `+1` from **Small** size (`9 + 1`). Elder `Poise 11` commonly gains `+1–2` from social standing, reputation, or titles. Class levels, training, and `mastery` stack cleanly over these age modifiers.

#### 2. Apex / Magical-Growth Aging Curve (Dragons, Demons & Ancient Monsters)
Unlike mortals, long-lived magical species **do not suffer Elder physical decay**. Both physical and mental attributes scale **monotonically upward** with age alongside Level Tier, natural armor (`scales`), size penalties, and Boss HP multipliers:

| Dragon Age Stage | Size · Tier / Lv | `MGT` | `GRC` | `VIG` | `WIT` | `RSV` | `ALR` | `Eva / Poise` *(net w/ size + scales)* | `Tempo / Force / Mag` | `HP` *(mult)* · `STA` · `COMP` | `Mastery` |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Wyrmling** | **S** · T1 · Lv. 4 | `12 (+1)` | `12 (+1)` | `12 (+1)` | `10 (+0)` | `10 (+0)` | `10 (+0)` | `13 (+1S +1sc) / 10` | `+1 / +1 / 0` | `32 (×0.8) / 30 / 33` | `+2` |
| **Young Dragon** | **L** · T2 · Lv. 9 | `15 (+2)` | `14 (+2)` | `15 (+2)` | `13 (+1)` | `13 (+1)` | `13 (+1)` | `14 (-1L +3sc) / 12 (+1)` | `+3 / +3 / +2` | `63 (×1.0) / 43 / 47` | `+4` |
| **Adult Dragon** | **H** · T3 · Lv. 14 | `18 (+4)` | `15 (+2)` | `18 (+4)` | `16 (+3)` | `16 (+3)` | `16 (+3)` | `16 (-2H +5sc) / 15 (+1)` | `+5 / +6 / +4` | `108 (×1.25) / 56 / 62` | `+5` |
| **Ancient / Apex** *(Enemy #10)* | **G** · T4 · Lv. 19 | `20 (+5)` | `16 (+3)` | `20 (+5)` | `18 (+4)` | `18 (+4)` | `18 (+4)` | `18 (-3G +6sc) / 18 (+2)` | `+7 / +7 / +5` | `162 (×1.5) / 68 / 75` | `+6` |

### 11.2 Creature Size Categories & Cross-Pillar Size Rules

| Size | Height / Length | Examples | `Evasion` | `Stealth` | `Force / Grapple` | `Intimidation` | Carry Mult | Monster HP Mult | Reach | Gear / Restraint & Tactical Notes |
| --- | :---: | --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | --- |
| **Tiny** | `< 2.5 ft` | Pixie, imp, familiar | **`+2`** | **`+4`** | **`-4`** | **`-2`** | `×0.25` | `×0.5` | `0–5 ft` | Fits tiny gaps; requires specialized cages/enclosures |
| **Small** | `2.5–4.5 ft` | Child, halfling, wyrmling | **`+1`** | **`+2`** | **`-2`** | **`-1`** | `×0.5` | `×0.8` | `5 ft` | Easily lifted/pinned by Medium+; needs tailored gear |
| **Medium** | `4.5–7.5 ft` | Adult human, dryad, succubus | **`0`** | **`0`** | **`0`** | **`0`** | `×1.0` | `×1.0` | `5 ft` | **Baseline** for standard clothing, armor, and restraints |
| **Large** | `7.5–14 ft` | Ogre, arachne, young dragon | **`-1`** | **`-2`** | **`+2`** | **`+1`** | `×2.0` | `×1.0–1.15` | `10 ft` | Lifts Medium easily; requires `T2+` reinforced restraints |
| **Huge** | `14–28 ft` | Giant, adult dragon | **`-2`** | **`-4`** | **`+4`** | **`+2`** | `×4.0` | `×1.25` | `15 ft` | Immune to mundane humanoid grapples/cuffs without magic or siege chains |
| **Gargantuan** | `28+ ft` | Ancient dragon, titan | **`-3`** | **`-6`** | **`+6`** | **`+3`** | `×8.0` | `×1.5` | `20+ ft` | Environmental-scale threat; requires siege/arcane bindings |

- **Grapple / Pin / Sensual Grapple Differential:** Each size step larger grants **`+2`** to overpower or lift. A creature **2+ sizes smaller** cannot physically pin via `might`/`force` alone—it must rely on `acrobatics`, `seduction`/`composure`, focus/special, or snares.
- **Restraint & Garment Fit (`garmentFitTolerance`):** Mundane clothing and rigid cuffs fit their matching size category *(flexible bindings like rope, silk, or enchanted sizing span `±1` step)*. Oversized cuffs drop Escape DC by **`-4`** or slip straight off; undersized cuffs cannot clasp.
- **Shapeshifting Override:** Shapeshifted dragons, demons, or fey adopt **Medium** physical size modifiers (standard `evasion`, `stealth`, reach, and garment/restraint fit) while retaining their core `wits`, `resolve`, `allure`, and `poise`.

### 11.3 Standard Enemy Stat Block Anatomy & At-a-Glance Roster

*(Example fantasy-flavored bestiary illustrating how any Setting Pack populates enemies using the core formulas.)*

- **Core 6 Attributes:** `MGT` / `GRC` / `VIG` / `WIT` / `RSV` / `ALR` (`mod = floor((val - 10) / 2)`).
- **Derived Stats:** `evasion`, `poise`, `tempo`, `force`, `magnetism`, `mastery` (with size & gear bonuses noted).
- **Dynamic Pools:** `hp` (`12 + vigor + level*4`), `stamina` (`10 + floor((vigor + might) / 2) + level*2`), `composure` (`10 + resolve + floor(wits / 2) + level*2`, or `—` if Mindless), `arousal` (`0–100`), and **Susceptibility** (`Vulnerable` / `Standard` / `Stoic` / `Imperious` / `Immune`).
- **Elite / Boss Scaling Rule:** Raise `hp` by **`+30%–50%`** or add a `shieldPool` so solo bosses last 5–8 turns without violating the `1–20` attribute cap or bounded `evasion`/`poise` ceilings.

| # | Enemy | Type | Size · Tier / Lv | `HP / Comp` | `Eva / Poise` | Susceptibility | Primary Pillar Hook |
| :---: | --- | :---: | :---: | :---: | :---: | :---: | --- |
| **1** | **Back-Alley Cutpurse** | Human | M · T0 · Lv. 1 | `26 / 26` | `12 / 8` | Standard | Quick mugger, easily intimidated or parleyed |
| **2** | **Mire Slime** | Monster | M · T0 · Lv. 2 | `34 / —` | `7 / 9` | **Immune** *(Mindless)* | Gear `wear` & enveloping snare hazard |
| **3** | **Corrupt City Watchman** | Human | M · T1 · Lv. 4 | `41 / 35` | `12 / 12` | Standard | Wrist cuffs, bribeable (`coin`/`favor`), Social heat |
| **4** | **Briar Dryad** | Monster | M · T1 · Lv. 5 | `44 / 39` | `13 / 12` | Vulnerable *(peaceful)* | Vine snares & pheromone `composure` drain |
| **5** | **Velvet Duelist** | Human | M · T2 · Lv. 7 | `52 / 44` | `16 / 14` | High Attraction | Expose/disarm flourish & `sensual_grapple` wagers |
| **6** | **Incubus / Succubus Infiltrator** | Monster | M · T2 · Lv. 8 | `57 / 47` | `15 / 15` | Standard *(reverse pin)* | Covert Touch, remote gear trigger, sensual grapple |
| **7** | **Iron Warden / Inquisitor Captain** | Human | M · T3 · Lv. 11 | `72 / 55` | `18 / 15` | Stoic *(comp > 50%)* | Heavy plate, cut-resistant runic manacles |
| **8** | **Arachne Weaver / Silk Matriarch** | Monster | **L** · T3 · Lv. 13 | `91 / 59` | `17 / 14` | Standard | Web snare volley, aphrodisiac venom, cocoon wrap |
| **9** | **Grand Court Archmage / Velvet Sovereign** | Human | M · T4 · Lv. 16 | `90 (+30) / 70` | `17 / 18` | Stoic *(seeks equal)* | Telekinetic bind, command-word gear, mind glamour |
| **10** | **Abyssal Dragon / Crystalline Empress** | Monster | **G** · T4 · Lv. 19 | `162 / 75` | `18 / 18` | Imperious *(Lv 15+ / tribute)* | Apex boss, crystal-locked keepsakes, endgame parley |

### 11.4 Detailed Enemy Stat Blocks (10 Enemies: 5 Humans · 5 Monsters)

#### 1. Back-Alley Cutpurse *(Human · Medium · T0 · Lv. 1)*
- **Attributes:** `MGT 11 (+0)` · `GRC 12 (+1)` · `VIG 10 (+0)` · `WIT 10 (+0)` · `RSV 9 (-1)` · `ALR 9 (-1)`
- **Derived:** `Eva 12` *(11 + 1 leather)* · `Poise 8` · `Tempo +1` · `Force 0` · `Mag -1` · `Mastery +2`
- **Pools:** `HP 26` · `STA 22` · `COMP 26` · `Susceptibility: Standard`
- **Loadout & Rewards:** T0 Dagger (`+3`, `1d6 + 1`), Hemp Rope (`DC 10`), ragged cloak. Drops **`35 XP`**, `25–45 sp`.
- **Tri-State Behavior:**
  - **Combat:** Opens from stealth (`Strike`), flees or **Yields** below `35% HP`.
  - **Social / Parley:** Easily cowed (`+2` leverage if armed/confident); accepts `20–30 sp` bribe to share local gossip.
  - **Intimate / Bondage:** Panics if wrists are bound; attempts `slip` (`+3`), surrenders swiftly when pinned.

#### 2. Mire Slime *(Monster · Medium · T0 · Lv. 2)*
- **Attributes:** `MGT 12 (+1)` · `GRC 8 (-1)` · `VIG 14 (+2)` · `WIT 4 (-3)` · `RSV 10 (+0)` · `ALR 6 (-2)`
- **Derived:** `Eva 7` · `Poise 9` · `Tempo -4` · `Force +2` · `Mag -3` · `Mastery +2`
- **Pools:** `HP 34` · `STA 27` · `COMP —` *(Mindless)* · `Susceptibility: Immune (Mindless)`
- **Loadout & Rewards:** *Slick Coating* (`+1 arousal/min` while grappled/coated). Drops **`45 XP`**, `35 sp` *(Slime Gel)*.
- **Tri-State Behavior:**
  - **Combat:** Slow but tough; **Acidic Pseudopod** (`+3`, `1d6 + 2` + extra garment `wear`) and **Enveloping Snare** (`DC 10`).
  - **Social / Parley:** Cannot be reasoned with, taunted, or seduced (`insight` immediately flags `Immune`).
  - **Intimate / Bondage:** Non-lethal threat revolves around dissolved outer layers (`garmentState: 'removed'` / `damaged`) and creeping slick engulfment; escapes cleanly via `struggle` (`DC 10`).

#### 3. Corrupt City Watchman *(Human · Medium · T1 · Lv. 4)*
- **Attributes:** `MGT 14 (+2)` · `GRC 11 (+0)` · `VIG 13 (+1)` · `WIT 11 (+0)` · `RSV 12 (+1)` · `ALR 10 (+0)`
- **Derived:** `Eva 12` *(10 + 2 brigandine)* · `Poise 12` *(11 + 1 badge)* · `Tempo 0` · `Force +2` · `Mag 0` · `Mastery +2`
- **Pools:** `HP 41` · `STA 31` · `COMP 35` · `Susceptibility: Standard`
- **Loadout & Rewards:** T1 Baton/Shortsword (`+5`, `1d8 + 3`), Iron Wrist Cuffs (`DC 12`, key on belt), Watch Whistle (`+1 social_heat` alarm). Drops **`75 XP`**, `1–2 gp`.
- **Tri-State Behavior:**
  - **Combat:** **Grapple → Wrist Cuffs** (`tightness 1→2`) preferred over killing; blows whistle if pushed below `50% HP`.
  - **Social / Parley:** Corrupt and transactional—`1 gp` or `1 favor` turns hostility into looking the other way.
  - **Intimate / Bondage:** Susceptible to **Covert Touch** during "inspections" or **Bold Gambit**; if compromised (`composure == 0`), easily steered into quiet side-alley hush-agreements.

#### 4. Briar Dryad *(Monster · Medium · T1 · Lv. 5)*
- **Attributes:** `MGT 11 (+0)` · `GRC 15 (+2)` · `VIG 12 (+1)` · `WIT 13 (+1)` · `RSV 13 (+1)` · `ALR 15 (+2)`
- **Derived:** `Eva 13` *(12 + 1 bark-veil)* · `Poise 12` · `Tempo +3` · `Force 0` · `Mag +3` · `Mastery +3`
- **Pools:** `HP 44` · `STA 31` · `COMP 39` · `Susceptibility: Vulnerable (if approached peacefully)`
- **Loadout & Rewards:** T1 Living Vine Sash. Drops **`95 XP`**, `1–2 gp` *(rare pollen / salve reagent)*.
- **Tri-State Behavior:**
  - **Combat:** Opens with **Snaring Vines** (`+5`, `DC 12`) and **Pheromone Mist** (`+5` vs `poise`, `1d6 + 3 comp` + *Flushed* `+1 arousal/min`).
  - **Social / Parley:** Territorial, not evil; respecting her grove or trading water/favors shifts straight to **`Hesitant`** / **`Swayed`**.
  - **Intimate / Bondage:** Prefers entangling trespassers playfully to drain resistance rather than drawing blood; **Yield** or `sensual_grapple` resolves peacefully.

#### 5. Velvet Duelist *(Human · Medium · T2 · Lv. 7)*
- **Attributes:** `MGT 11 (+0)` · `GRC 16 (+3)` · `VIG 12 (+1)` · `WIT 14 (+2)` · `RSV 13 (+1)` · `ALR 16 (+3)`
- **Derived:** `Eva 16` *(14 + 2 silk-mail)* · `Poise 14` *(12 + 2 regalia)* · `Tempo +5` · `Force 0` · `Mag +4` · `Mastery +3`
- **Pools:** `HP 52` · `STA 35` · `COMP 44` · `Susceptibility: High Attraction / Wager-Prone`
- **Loadout & Rewards:** T2 Enchanted Rapier (`+8`, `1d8 + 5`), Velvet Whip (`Snare`), silk cape. Drops **`150 XP`**, `5–8 gp` + `1 favor`.
- **Tri-State Behavior:**
  - **Combat:** Uses **Witty Taunt** (`+6` vs `poise`, `1d6 + 4 comp`), **Expose / Shift Gear** flourishes, and whip snares to humiliate rather than butcher.
  - **Social / Parley:** Loves dramatic wagers—eagerly shifts to `subdual` or `sensual_grapple` stakes (*loser obeys winner / wears winner's favor*).
  - **Intimate / Bondage:** Flirts openly under pressure; high `attraction` edge makes them a recurring rival-turned-lover.

#### 6. Incubus / Succubus Infiltrator *(Monster · Medium · T2 · Lv. 8)*
- **Attributes:** `MGT 12 (+1)` · `GRC 16 (+3)` · `VIG 13 (+1)` · `WIT 15 (+2)` · `RSV 14 (+2)` · `ALR 18 (+4)`
- **Derived:** `Eva 15` *(14 + 1 glamour)* · `Poise 15` *(14 + 1 glamour)* · `Tempo +5` · `Force +1` · `Mag +5` · `Mastery +3`
- **Pools:** `HP 57` · `STA 38` · `COMP 47` · `Susceptibility: Standard (weak to equal/higher magnetism & reverse pin)`
- **Loadout & Rewards:** T2 Enchanted Collar / Pulsing Insert (`+2 arousal/min` active). Drops **`180 XP`**, `6–10 gp`.
- **Tri-State Behavior:**
  - **Combat:** Defaults to **`sensual_grapple`**. Signature moves: **Siren Kiss** (`+7` vs `poise`, `1d6 + 13 comp → arousal`), **Remote Trigger** (`set_item_mode` on worn enchanted gear).
  - **Social / Parley:** Uses **Covert Touch** in crowded salons (`insight DC 16` to catch before `composure` breaks).
  - **Intimate / Bondage:** Respects boldness; getting reversed into a `Pinned` position or out-teased flips them quickly to **`Hesitant` / `Swayed`**.

#### 7. Iron Warden / Inquisitor Captain *(Human · Medium · T3 · Lv. 11)*
- **Attributes:** `MGT 17 (+3)` · `GRC 13 (+1)` · `VIG 16 (+3)` · `WIT 14 (+2)` · `RSV 16 (+3)` · `ALR 13 (+1)`
- **Derived:** `Eva 18` *(12 + 4 plate + 2 ward)* · `Poise 15` *(13 + 2 ward)* · `Tempo +2` *(-1 heavy armor)* · `Force +4` · `Mag +1` · `Mastery +4`
- **Pools:** `HP 72` *(Boss: `100`)* · `STA 48` · `COMP 55` · `Susceptibility: Stoic (disadvantage while comp > 50%)`
- **Loadout & Rewards:** T3 Runic Halberd (`+10`, `2d8 + 7` + heavy `wear`), T3 Cut-Resistant Runic Manacles (`DC 16`, `cutResistant: true`, `unlockAtMinutes: 360`). Drops **`280 XP`**, `20–30 gp` + `2 favor`.
- **Tri-State Behavior:**
  - **Combat:** Relentless enforcer—focuses on breaking shields/armor `wear` and locking down arms with runic manacles.
  - **Social / Parley:** Only listens to **hard proof, legal authority, or high leverage** (`+2` with faction `favor`); immune to cheap bribes.
  - **Intimate / Bondage:** Cracking their `composure` below `50%` removes the `Stoic` disadvantage, exposing deep repression beneath the armor.

#### 8. Arachne Weaver / Silk Matriarch *(Monster · Large · T3 · Lv. 13)*
- **Attributes:** `MGT 15 (+2)` · `GRC 18 (+4)` · `VIG 15 (+2)` · `WIT 16 (+3)` · `RSV 15 (+2)` · `ALR 16 (+3)`
- **Derived:** `Eva 17` *(15 - 1 Large + 3 chitin/silk)* · `Poise 14` *(13 + 1 predator)* · `Tempo +7` · `Force +3` *(+5 Large grapple)* · `Mag +5` · `Mastery +5`
- **Pools:** `HP 91` *(×1.15 Large; Lair Boss: `120`)* · `STA 51` · `COMP 59` · `Susceptibility: Standard`
- **Loadout & Rewards:** T3 Gossamer Bodysuit (`showBeneath: true`, `+2 eva`, `+1 poise`). Drops **`350 XP`**, `25–40 gp`.
- **Tri-State Behavior:**
  - **Combat:** **Web Snare Volley** (`+11`, `DC 16`, escalating `tightness`), **Aphrodisiac Venom** (`1d8 + 4 hp` + `+2.5 arousal/min`), **Cocoon Wrap** capture finisher.
  - **Social / Parley:** Calculating predator—willing to strike deals in her lair for intruders, secrets, or tribute.
  - **Intimate / Bondage:** Treats captured prey as prized trophies; favors prolonged cocoon restraint and sensory control rather than killing.

#### 9. Grand Court Archmage / Velvet Sovereign *(Human · Medium · T4 · Lv. 16)*
- **Attributes:** `MGT 10 (+0)` · `GRC 15 (+2)` · `VIG 14 (+2)` · `WIT 20 (+5)` · `RSV 18 (+4)` · `ALR 18 (+4)`
- **Derived:** `Eva 17` *(14 + 3 mantle)* · `Poise 18` *(16 + 2 ward)* · `Tempo +7` · `Force +1` · `Mag +5` · `Mastery +5`
- **Pools:** `HP 90` *(+30 Arcane Shield)* · `STA 54` · `COMP 70` · `Susceptibility: Stoic (seeks intellectual / poise equal)`
- **Loadout & Rewards:** T4 Relic Focus, T4 Bonded Collar (`hiddenUntilEquipped`, `removalMode: 'all'`). Drops **`500 XP`**, `60+ gp` + `4 favor`.
- **Tri-State Behavior:**
  - **Combat:** **Arcane Lance** (`+14`, `2d10 + 9`), **Telekinetic Bind** (`DC 18`), **Command Word** (`set_item_mode` on any active item in scene), **Mind-Bending Glamour** (`+13` vs `poise`, `2d8 + 9 comp` + `10 arousal`).
  - **Social / Parley:** Master manipulator who respects wit, poise, and audacity over brute force (`+2` leverage for clever bluffs or matching `poise`).
  - **Intimate / Bondage:** Uses layered curses and command-word collars for subtle court control; genuinely intrigued by anyone who resists or turns the tables.

#### 10. Abyssal Dragon / Crystalline Empress *(Monster · Gargantuan · T4 Apex Boss · Lv. 19)*
- **Attributes:** `MGT 20 (+5)` · `GRC 16 (+3)` · `VIG 20 (+5)` · `WIT 18 (+4)` · `RSV 18 (+4)` · `ALR 18 (+4)`
- **Derived:** `Eva 18` *(15 - 3 Gargantuan + 6 ancient scales; `19` shapeshifted: Medium `0` + `+4` ward)* · `Poise 18` *(16 + 2 presence)* · `Tempo +7` · `Force +7` *(+13 Gargantuan grapple)* · `Mag +5` · `Mastery +6`
- **Pools:** `HP 162` *(×1.5 Gargantuan Apex)* · `STA 68` · `COMP 75` · `Susceptibility: Imperious (disadv unless Lv 15+ or Bold Gambit + tribute)`
- **Loadout & Rewards:** T4 Hoard Relic / Crystal-Locked Keepsake (`lockType: 'crystal'`, `DC 20`). Drops **`750 XP`**, `100+ gp` hoard.
- **Tri-State Behavior:**
  - **Combat:** **Rending Claw** (`+15`, `3d8 + 11` + severe `wear`), **Overwhelming Breath** (`+12`, `2d10 hp/comp` + *Crystalline Aura* `+3 arousal/min`), **Pin / Crystal Cage** (`DC 19–20`).
  - **Social / Parley:** Shapeshifts into a commanding humanoid sovereign for negotiations; demands respect, tribute, or rare audacity before engaging in **Parley**.
  - **Intimate / Bondage:** Endgame power-dynamic encounter—only yields to a proven equal (winning the contest, cracking `composure`, or earning her favor through an arc-defining achievement).

---

## 12. `LitRPG-Naiscript` Schema v9 Mapping (Engine Reference)

| GDD Section | Concept | Manifest Field (`RulesetManifest` v9) |
| :---: | --- | --- |
| **1.3** | Core / Overlay Split | `extends` (Manifest inheritance) |
| **2.1–2.2** | Tri-State Modes & Stage Fields | `sceneModes` (`combat`, `social`, `intimate`), `defaultSceneMode`, `sceneModes[k].context`, `sceneModes[k].observer`, `stage.fields` |
| **2.3** | Relationships & Clocks | `relationships.edgeTypes[]`, `tracks[]` (`alarm`, `privacy_risk`, `social_heat`) with `stateBands` & `onFull` |
| **2.4** | Roles, Sync & UI/Context Budgets | `roles` (`pc`, `companion`, `npc`, `creature`), `companionSync`, `context`, `ui` |
| **3.1–3.2** | 6 Attributes & 5 Derived Stats (+ `mastery`) | `attributes[]` (`modExpr`, `benchmarks`), `derivedStats[]` (`evasion`, `poise`, `tempo`, `force`, `magnetism`, `mastery`) |
| **4.1–4.4** | Pools, Arousal Bands & Conditions | `resources[]` (`hp`, `stamina`, `composure`, `arousal` w/ `onMaxCycle`, `xp`), `stateBands`, `conditions` (`ConditionDef`) |
| **5.1–5.3** | Chargen, Core Paths, Capabilities & Skills | `chargen[]`, `classes` (`ClassDef` / `ClassFeatureDef` / `subclasses`), `equipment.capabilities`, `skills` (`SkillSystemDef` / `SkillDef`) |
| **6–7** | Resolution, Tri-State Actions & Cross-State AI | `resolution.checks`, `resolution.defeatConditions`, `spendActions`, `ui.actionGroups`, `aiTurnActions`, `aiTurnPlanner.actionLocks`, `observer.doIntentCategories`, `dedupeDeterministicEvents` |
| **8.1–8.7** | 5-Layer Gear, `GarmentState`, `wear` & Timers | `equipment.layers[]`, `equipment.slotGroups[]`, `items` (`ItemDef.modes`, `ItemDef.timers`, `appearance.parts[]`), `disheveledAppearance`/`shiftedAppearance`, `set_item_mode`, `ConditionDef.onTick`/`CurseDef.onTick` |
| **9.1–9.6** | Restraints, Locks & Capabilities | `restraints` (`RestraintDef`, `blocksCapabilities`, `lock`, `escapeMethods`) |
| **10.1–10.3** | Progression, Perks, Achievements & Economy | `progression` (`ProgressionDef`), `powers` (`PowerDef`), `traits` (`TraitDef` w/ `bypassCapabilities`), `achievements` (`AchievementDef` w/ `aiEvaluated`, `onUnlock`), `resources[]` (`kind: 'currency'`, `denominations[]`) |
| **11.1–11.4** | Bestiary & NPC Templates | `roles` (`RoleDef`), `tables` (encounter tables), `aiTurnActions`, `resolution.defeatConditions` |
| **All** | Hard Safety Boundaries | `safetyOverride` (`lines`, `veils`, `fadeToBlackOnTrigger`) |
