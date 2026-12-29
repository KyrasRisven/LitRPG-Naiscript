# `RulesetManifest` v1.5 — Dynamic Tabletop RPG Interpreter Specification

This specification defines **`RulesetManifest` v1.5** (Pre-Implementation Lock + Storyteller Exposure Layer), the Lorebook-loadable contract that turns [`litrpg_system.naiscript`](file:///C:/Users/Kai/.gemini/antigravity/scratch/litrpg-system/litrpg_system.naiscript) (`v1.37.0+`) into a **general-purpose, data-driven tabletop RPG interpreter**. All v1.2–v1.5 additions are optional/additive while keeping `schemaVersion: 1` for full v1.1 backwards compatibility.

Instead of hardcoding ruleset logic in TypeScript, the script parses a `RulesetManifest` from the story's Lorebook (defaulting cleanly to the built-in `dnd55_srd` manifest when none is present) and cleanly separates three consumers: the **Deterministic Engine** (dice/AST/hooks), the **Post-Turn Observer** (`glm-4-6` delta classifier), and the **AI Storyteller** (NovelAI Memory, Author's Note, and `[System:]` Event cues via the reusable `NarrativeHook` mixin and Spoiler Firewall).

v1.3 completes full simulationist crunch coverage across all 11 F.A.T.A.L.-audited subsystems (multi-attribute skill curves, multi-pass initiative & round scales, two-tier armor hit bands, composite squad units, nested containers, stochastic multi-scale durations, data-driven anatomical models, lazy-sharded 10,000+ entry mega-tables, and dedicated physics/crafting micro-simulators).

It has been stress-tested against **19 core RPG systems** (D&D 5.5 / SRD 5.2.1, Maid RPG, GURPS 4e, Call of Cthulhu 7e, Blades in the Dark, Fate Core, Savage Worlds / SWADE, Vampire: The Masquerade V5, Year Zero Engine, Genesys, Ironsworn, Cortex Prime, Fabula Ultima, Cairn / Mausritter, Sword World 2.5, Lasers & Feelings, Trophy Dark, Cypher System, and Tarot / Card-Driven RPGs such as *His Majesty the Worm*), plus **simulationist & 18+ tabletop-only systems** (Japanese R-18 / Ero-Trap Dungeon crawlers, *Kinky Dungeon*, *Nechronica*, *Satasupe*, *Apocalypse World*, *Monsterhearts 2*, *Thirsty Sword Lesbians*, *Dungeon Bitches*, *Book of Erotic Fantasy*, *Nymphology*, *Kinks & Cantrips*, *Paradisium / 5e Lewd Handbooks*, and *F.A.T.A.L.*'s purely mechanical crunch).

---

## 1. Overview & Lorebook Storage Contract

### Manifest Entry

| Property | Value |
| --- | --- |
| **Lorebook Category** | `LitRPG Database` |
| **Entry Name** | `LitRPG: Ruleset Manifest` |
| **Marker** | `##<!-- LITRPG_LB_RULESET_MANIFEST -->` |
| **Payload Delimiters** | `<!-- LITRPG_DATA_START -->` … `<!-- LITRPG_DATA_END -->` (JSON) |
| **Default `enabled` Flag** | `false` (never bloats story context) |
| **Missing-Entry Fallback** | Built-in `dnd55_srd` manifest (`merge` mode) |

### Paired Lorebook Categories

Each ruleset can supply content across paired Lorebook categories (respecting `lorebookModeDefault: 'merge' | 'overwrite'`). **Bulk catalogs** (`skills`, `restraints`, `conditions`, `tables`) resolve from their paired Lorebook entries first; inline manifest maps are reserved for compact rulesets and `extends` overlays:

| Category | Role in Interpreter |
| --- | --- |
| **Ruleset Manifest** | Core rules, formulas, check pipelines, spend actions, hooks, UI/Observer schema |
| **Items** | Weapons, armor, uniforms, consumables, tools, usage-die gear, hook-bearing chaos items |
| **Bestiary** | NPC / enemy stat blocks, attacks, special abilities, loot tables |
| **Traps** | Hazard / trap templates with DCs, triggers, effects |
| **Tables** | `1d`/`d66`/`d666`/`d100`/`1d10000` random tables, chained sub-tables, `2D` lookup matrices, and lazy-loaded `sharded_table` Lorebook shards (500–1,000 rows per disabled entry for 10,000+ entry mishap/trivia/lifepath tables) |
| **Decks** | Finite playing card, Tarot, or Oracle decks with reshuffle and hand rules |
| **Archetypes** | Classes, Maid/Butler/Master Types, Playbooks, Professions |
| **Traits** | Species traits, Special Qualities, Advantages, Disadvantages (with `pointCost` & `triggerCheck`), Aspects, Complexes, Trauma |
| **Abilities / Spells** | Spells, Powers, Moves, Disciplines, Maneuvers |
| **Costumes / Modes** | Exclusive primary costumes, stackable accessory costumes, polymorph forms |
| **Effects** | Conditions, status effects, wounds, Madness, Stress Explosions |
| **Stage / Dungeons** | Authored dungeons, mansions, sectors, rooms, doors, faction/nation states |

---

## 2. Safe Expression & Extended Dice Grammar (Zero `eval`)

The interpreter compiles expressions to a lightweight AST evaluated with strict whitelisted operators and pure functions — **no `eval` or `new Function`**.

### Operators

| Category | Operators |
| --- | --- |
| **Arithmetic** | `+`, `-`, `*`, `/`, `%`, `^` (power) |
| **Comparison** | `==`, `!=`, `<`, `<=`, `>`, `>=` |
| **Boolean** | `&&`, `||`, `!` |
| **Literal / Grouping** | `cond ? a : b`, `(...)`, single/double-quoted string literals (`\'`, `\"`, `\\`) |
| **Member / Index Access** | `obj.key`, `obj[expr]` |

### Sub-Expression String Lambdas

Functions that accept a sub-expression string — `ch[id].count(predExpr)`, `anyActor(predExpr)`, `selectActor(predExpr)`, `countActors(predExpr)`, and `sumInventory(valExpr)` — compile that string to an AST with a dedicated loop variable while inheriting outer lexical scope (`attr`, `res`, `derived`, `choice`, `world`, `stage`):

- `ch[id].count(predExpr)` → binds `r` (each die result in the channel)
- `anyActor(predExpr)` / `selectActor(predExpr)` / `countActors(predExpr)` → binds `actor` (each roster actor)
- `sumInventory(valExpr)` → binds `item` (each carried + equipped inventory item)

### Extended Dice Grammar

| Syntax | Semantics | Safety Guardrail |
| --- | --- | --- |
| `NdS` / `dS` | Roll `N` dice of `S` sides and sum (`1d20`, `3d6`, `d100` ≡ `1d100`, `1d10000`). Supports dynamic counts/sides: `(expr)dS`, `(expr)d(expr)`. | `1 <= N <= 50`, `2 <= S <= 100000` (O(1) RNG) |
| `NdS khK` / `NdS klK` | Keep highest `K` / lowest `K` dice (`4d6kl1`, `2d20kh1`). | `1 <= K <= N` |
| `NdS!` | Exploding / Acing: re-roll and add whenever a die hits max face (`1d6!`, `1d8!`). | `maxExplosions = 20` |
| `NdS!>=T` | Threshold-exploding chain (e.g., Sword World 2.5 Critical Chain `2d6!>=10`). | `maxExplosions = 20` |
| `d66` / `d666` | Base-6 positional table dice: `d66` = `11..66`; `d666` = `111..666`. | Exact uniform range |
| `d100b(N)` / `d100p(N)` | Call of Cthulhu percentile with `N` Bonus / Penalty tens dice: roll `1 + N` tens dice (`00..90`) + 1 units die (`0..9`), keep lowest (`b`) or highest (`p`); `00 + 0 = 100`. | `0 <= N <= 5` |
| Custom Faces (`faces[]`) | Dice channel with explicit face array: numeric (e.g., Fate `4dF` = `[-1,-1,0,0,1,1]`) or symbol objects (e.g., Genesys `{ success: 1, advantage: 1 }`). | — |
| `attrDie(key)` / `attrDie(key)!` | Rolls the current die size of a `valueType: 'die_step'` attribute (`d4..d12`); supports postfix `!` and `!>=T`. | Uses `steps[]`, `maxExplosions = 20` |
| `usageDie(item)` | Rolls an item's current usage die (`d12 → d10 → d8 → d6 → d4 → depleted`). | Uses `item.usageDie` |

### Pure Built-In Functions

- **Math:** `floor(x)`, `ceil(x)`, `round(x)`, `trunc(x)`, `sqrt(x)`, `sin(x)`, `cos(x)`, `tan(x)`, `log(x)`, `min(...)`, `max(...)`, `clamp(x, lo, hi)`, `abs(x)`, `shiftToward(val, target, delta)` (`min`/`max` accept variadic numbers OR a single numeric array)
- **Dice Evaluation:** `roll(diceExprStr)` (parses and rolls a dynamic dice expression string such as `equippedProp('main_hand','damageDice','1d4')`)
- **Attributes, Skills & Modes:** `mod(attrKey)` (alias for `mod.KEY` map), `attrDie(attrKey)`, `skillMod(skillKey)`, `skillLearningPenalty(skillKey)`, `hasTrait(key)`, `hasCondition(key)`, `hasMode(key)`, `hasModeCategory(catId)`, `modeProp(modeOrCat, prop, fallback)`
- **Equipment, Slots, Durability, Locks, Curses & Capabilities:** `hasEquipped(slotOrTag)`, `equippedProp(slotOrTag, prop, fallback)`, `sumEquipped(prop, tag?)`, `sumInventory(expr)`, `countMissingSlots(slotGroupId)`, `isSlotLocked(slotKey)`, `isItemLocked(itemKey)`, `isItemCursed(itemKey)`, `isOccluded(slotKey)`, `hasCapability(cap)`, `itemDurability(slotOrItemKey, dmgType?)`, `itemDurabilityPct(slotOrItemKey)`, `hasKeyFor(lockTag)`, `sideWeight(side)`
- **Anatomy & Simulations:** `bodyPart(partKey, prop?)`, `biometric(key)`, `fitSimilarity(itemKey, actorId?)`, `runSim(simId, inputsObj?)`
- **Buffs, Trees & Tracks:** `sumBuffs(prop)`, `sumTrees(prop)`, `trackValue(trackId)`, `trackMax(trackId)`
- **Relationships:** `hasEdge(edgeType, fromId, toId)`, `countEdges(edgeType, 'in' | 'out', actorId)`, `edgeValue(edgeType, fromId, toId)`
- **Roster & World:** `anyActor(filterExpr)`, `selectActor(selectorExpr)`, `countActors(filterExpr)`, `worldVar(key)`
- **Tables:** `lookup1d(tableId, val, colKey?)`, `lookup2d(tableId, rowVal, colVal)` (clamps or matches range keys)

### Runtime Context Bindings

| Binding | Contents |
| --- | --- |
| `self` | Hook, item, curse, or restraint owner (the actor bearing the active rule) |
| `source` | Acting or triggering actor (e.g., attacker, caster, commanding keyholder) |
| `target` | Recipient actor of an effect, action, or resource transaction |
| `actor` | Active subject in checks, UI/HUD rendering, and roster predicates (defaults to `self`) |
| `val` | Current value inside `AttributeDef.modExpr`, `set_attr.expr`, or invested points inside `SkillDef.pointCurveExpr` |
| `partner` | Paired actor bound alongside `self` during `onIntimacy` hooks |
| `item` | Active item, garment, or restraint bound during item, lock, curse, restraint, or durability hooks |
| `attacker` / `defender` | Primary actors of each side in combat or opposed checks |
| `winner` / `loser` | Winning/losing side results after resolution |
| `ch[channelId]` | Per-channel roll object: `rolls[]`, `rawRolls[]`, `firstRoll`, `sum`, `max`, `min`, `count(pred)`, `hasMatch()`, `sym` (aggregated symbol counts) |
| `ch.all` | Aggregate roll and symbol summary across all channels (`rolls[]`, `sum`, `max`, `min`, `count(pred)`, `sym`) |
| `ch.highestChannel` | ID of the channel that produced the highest individual die (e.g., Trophy Dark Light vs Dark, Savage Worlds Trait vs Wild) |
| `roll` | Current 4-stage roll state: `rawDie`, `dieMod`, `effectiveDie`, `attr`, `attrMod`, `effectiveAttr`, `resultMod`, `rollMode`, `total`, `dc` |
| `lastRoll` | Previous roll snapshot (exposed to `post_roll` spend actions & Push Roll checks) |
| `tx` | Active `ResourceTransaction`: `{ resource, delta, sourceTag, damageType, reducible, causedBy }` |
| `choice` | User selections from `choices[]` / `inputs[]` |
| `world` | `{ timeMinutes, period, day, month, isNight, weather, vars }` (synced from `world_time_handler`) |
| `stage` | Active stage/mansion/dungeon state (`name`, `ownerFaction`, `roundScale`, custom `fields`, `encounterTable`) |
| `sim` | Intermediate computed variables and outputs inside a `CheckDef` (`mode: 'simulation'`) pipeline |

### Math Error & Complexity Guardrails

- **Safe Math Coercion:** Division by zero, `% 0`, `NaN`, `Infinity`, and domain errors (`sqrt(x < 0)`, `log(x <= 0)`) **always coerce to `0`** and emit a warning in the system log — they never poison saved actor stats.
- **Hard Execution Caps:** `maxAstNodes = 256`, `maxEvalStepsPerTurn = 5000`, `maxChargenLoopIterations = 1000`, `maxTableChainDepth = 8`, `maxSimDepth = 2`, `maxShardReadsPerTurn = 10`.

---

## 3. Complete `RulesetManifest` v1.5 TypeScript Schema

### Storyteller Exposure & Spoiler Firewall Contract

Every manifest definition serves up to three isolated consumers: the **Deterministic Engine** (TS runtime, 0 LLM tokens), the **Post-Turn Observer** (`glm-4-6` classifier prompt only), and the **AI Storyteller** (**Memory**, **Author's Note**, and **Event / `pendingOutcomeCue`**). Narrative exposure is opt-in via the reusable `NarrativeHook` mixin (`exposeTo` defaults to `'none'`):

```ts
// Reusable optional narrative projection mixin (default: exposeTo = 'none')
interface NarrativeHook {
  exposeTo?: 'none' | 'memory' | 'an' | 'event' | 'observer';
  proseCue?: string;                       // concise prose/constraint cue (supports {{var}} interpolation)
  secretUntilRevealed?: boolean;           // enforces Spoiler Firewall until revealed
  priority?: number;                       // integrates with maxAnChars / maxMemoryChars budgets
}
```

**Spoiler Firewall Rules:**
1. **`CurseDef`:** If `hiddenUntilEquipped: true`, emit **zero** text to Memory/AN until `revealed: true`. Even after reveal, keep `removalRules` hidden until `removalKnown: true`.
2. **`LockDef`:** Never expose internal DCs, timers (`unlockAtMinutes`), or `escapeRateMult` to the Storyteller — emit only observable `narrative.proseCue` (e.g., `"sealed by a shimmering crystal clasp"`).
3. **`ConditionDef.opposes[]`:** Conditions suspended/negated by an opposing condition are **omitted** from AN/Memory while suppressed and automatically re-emitted if they resume.
4. **`SafetyOverrideDef`:** `lines[]` and `veils[]` inject into AN/System guardrails at maximum priority (*never depict `lines`; fade-to-black on `veils`*).
5. **`RelationshipDef.edgeTypes[]`:** `proseTemplate` lines are emitted only for actors currently `inScene`.

### Pre-Flight Validator & Safe Fallback Contract

On `/lb load`, the interpreter runs a deterministic pre-flight validator before swapping the active manifest:

1. Parse JSON and resolve `extends` inheritance (deep-merge by `key`/`id`).
2. Compile all expressions to ASTs and enforce complexity guardrails (`maxAstNodes`, safe operators).
3. Verify cross-reference integrity (`checkId`, `attr`, `layerId`, `zone`, `condition`, `table`, `deck`).
4. Topologically sort `derivedStats` and `biometrics` and **reject circular dependencies**.
5. On any error, **preserve the previous valid manifest** and surface structured diagnostics in the Rules / Settings tab.

### Runtime Compilation, Memory (`memoryLimit: 8` MB) & Transaction Lifecycle

- **`CompiledRuleset` (ephemeral, never snapshotted):** Built once when a Lorebook manifest loads (keyed by content hash). Pre-compiles every expression string into an AST, extracts identifier dependencies, topologically sorts `derivedStats` and `biometrics`, and **rejects circular dependencies at load time**. Never persisted in `store` or `MAX_SNAPSHOTS = 30`.
- **`ActorRuntimeState` (compact delta-only, snapshotted):** Persists only per-actor deltas — sparse `bodyPartHp` (damaged zones only), compact `skillState` (`{ pts, lcRemaining?, usesToday? }`), key-referenced `activeRestraints` (`key`, `durability`, `tightness`, `lockState`), and an LRU-capped `memoizedRolls` (`<= 200` entries). Hot values (derived stats, encumbrance tiers, capability bitmasks, skill totals) are memoized per `(actorId, stateRev)`.
- **Deterministic 6-Step `ResourceTransaction` Pipeline:**
  1. Fire `onResourceDelta` hooks (`modify_tx`, respecting `oncePerTx`)
  2. Route delta through `absorptionChain`
  3. Apply clamped delta and trigger `overflowTo` (decrementing `hookGuardrails.maxDepth`)
  4. Evaluate `thresholds[]` sorted by descending `priority`
  5. Evaluate `onMaxCycle` (if `res >= max`: optional save, reset, increment `cycleCounterKey`, run `actions`)
  6. Evaluate `defeatConditions[]` sorted by descending `priority`

```ts
interface RulesetManifest {
  schemaVersion: 1;
  extends?: 'dnd55_srd' | string;          // deep-merges by key/id onto a base manifest
  id: string;                              // e.g. "dnd55_srd" | "maid_rpg" | "gurps_4e" | "coc_7e"
  name: string;
  version: string;
  description: string;
  lorebookModeDefault: 'merge' | 'overwrite';

  disabledModules?: string[];              // disable inherited SRD modules (e.g. ["deathSaves", "spellcasting"])
  modules?: Partial<Record<string, boolean>>; // optional backwards-compat overrides; features infer from populated sections
  attributes: AttributeDef[];
  skills?: SkillSystemDef;                 // Multi-attribute skills, learning curves & prerequisites
  conditions?: Record<string, ConditionDef>; // Declarative condition catalog (prefer Effects Lorebook for bulk)
  derivedStats: DerivedStatDef[];
  resources: ResourceDef[];
  tracks?: TrackDef[];                     // Clocks, Progress Tracks, Discrete Stress Boxes
  progression?: ProgressionDef;
  resolution: ResolutionDef;
  spendActions: SpendActionDef[];
  roles: Record<string, RoleDef>;
  collections: CollectionsDef;
  chargen: ChargenStepDef[];
  equipment: EquipmentDef;
  anatomy?: AnatomyModelDef;               // Canonical BodyZoneDef graph & biometrics
  restraints?: RestraintSystemDef;         // Bondage, locks, occlusion & escape rules
  inventoryBudget?: InventoryBudgetDef;    // Slots, Weight Tiers, Retroactive Load
  compositeUnits?: Record<string, CompositeUnitDef>; // Squads / armies / groups with field reducers
  relationships?: RelationshipDef;
  tables?: Record<string, TableDef>;       // 1D lists, sub-tables, 2D matrices & sharded 10k+ tables
  decks?: Record<string, DeckDef>;         // Finite card / Tarot / Oracle decks
  stage?: StageDef;
  safetyOverride?: SafetyOverrideDef;      // In-fiction Safe Word & Lines/Veils boundary cues
  hookGuardrails: { maxDepth: number; defaultOncePerTx: boolean };
  hooks: RuleHook[];
  companionSync: CompanionSyncDef;
  ui?: UiConfigDef;                        // Declarative tabs, HUD sections & slash/bar quick actions
  context: ContextTemplateDef;
  observer: ObserverConfigDef;
}

// Feature activation is inferred automatically from populated manifest sections
// (e.g., `Boolean(manifest.restraints)`). Use `disabledModules` to turn off
// inherited SRD behaviors such as `deathSaves`, `spellcasting`, `concentration`,
// `actionEconomy`, `weaponMasteries`, `rests`, or `xpProgression`.

// Modifier precedence enforced by interpreter: base -> add -> mult -> floor -> override -> clamp
interface AttributeDef {
  key: string;                             // "STR" | "Athletics" | "Might" | "Lasers"
  label: string;
  shortLabel?: string;
  valueType?: 'number' | 'die_step';       // default: 'number'
  steps?: number[];                        // for 'die_step', e.g. [4, 6, 8, 10, 12]
  min: number;
  max: number;
  defaultValue: number;
  modExpr: string;                         // "floor((val - 10) / 2)" | "val"
  zeroAutoFail?: boolean;                  // true in Maid RPG
  linkedResourceKey?: string;              // Cypher: attribute IS a spendable resource pool
  benchmarks?: Array<{ max: number; prose: string }>; // qualitative Storyteller anchor (e.g. "mighty")
  showInHud?: boolean;
}

interface DerivedStatDef {
  key: string;                             // "pb" | "ac" | "critThreshold" | "spirit" | "dodge"
  label: string;
  formulaExpr: string;
  overrideHookable?: boolean;              // allows modes/tempForm/items to override formula
  min?: number;
  max?: number;
  showInHud?: boolean;
}

interface ResourceDef {
  key: string;
  label: string;
  kind: 'pool' | 'currency' | 'counter' | 'tag_list';
  direction: 'deplete' | 'accumulate' | 'unbounded';
  min: number | null;                      // null permits negative values (e.g. Maid Favor, GURPS HP)
  maxExpr?: string | null;
  startExpr: string;
  nonStacking?: boolean;                   // true for D&D Temp HP
  absorptionChain?: string[];              // e.g. ["tempForm.hp", "tempHp", "hp"]
  overflowTo?: {                           // e.g. GURPS FP -> HP, Cairn HP -> STR
    targetType: 'resource' | 'attribute';
    key: string;
    onOverflow?: HookAction[];
  };
  denominations?: Array<{                  // e.g. D&D cp/sp/ep/gp/pp with optional coin weight
    key: string;
    label: string;
    ratioToBase: number;
    weightPerUnit?: number;
  }>;
  onMaxCycle?: {                           // Arousal/Pleasure Climax & Release / Overstimulation cycle
    resistCheckId?: string;
    resistDcExpr?: string;
    resetToExpr: string;
    cycleCounterKey?: string;
    incomingMultPerCycle?: number;
    actions: HookAction[];
  };
  regenPerHourExpr?: string;               // synced to world_time_handler
  tickIntervalExpr?: string;               // stochastic periodic interval (e.g. "1d10" minutes)
  decayPerMinuteExpr?: string;
  decayPerTurnExpr?: string;
  decayBlockedWhen?: string;
  spendLockedDuringLoss?: boolean;         // prevents last-ditch spend while losing Favor
  showInHud?: boolean;
  thresholds?: Array<{
    id: string;
    priority: number;                      // higher runs first
    when: string;                          // can inspect res.* AND abs(tx.delta) AND tx.sourceTag
    actions: HookAction[];
  }>;
  stateBands?: Array<{                     // qualitative AN cue before/between hard thresholds
    maxPct?: number;
    min?: number;
    max?: number;
    anCue: string;
    priority?: number;
  }>;
}

// Clocks (Blades), Progress Tracks (Ironsworn), Discrete Boxes + Consequence Slots (Fate)
interface TrackDef {
  key: string;
  label: string;
  style: 'clock' | 'progress' | 'discrete_boxes';
  scope: 'actor' | 'stage' | 'world';
  segments?: number;                       // clock: 4 | 6 | 8 | 12
  boxes?: number;                          // progress: 10
  ticksPerBox?: number;                    // progress: 4
  progressCheckId?: string;                // roll filled boxes vs challenge dice
  boxValues?: number[];                    // discrete_boxes: e.g. [1, 2, 3] or [1, 1, 1]
  consequenceSlots?: Array<{               // Fate named absorption slots
    key: string;
    label: string;                         // "Mild (-2)", "Moderate (-4)", "Severe (-6)"
    absorb: number;
    attachesCondition?: string;
    proseCue?: string;
  }>;
  stateBands?: Array<{
    maxPct?: number;
    min?: number;
    max?: number;
    anCue: string;
    priority?: number;
  }>;
  onFull?: HookAction[];
}

interface ProgressionDef {
  mode: 'xp_levels' | 'metacurrency' | 'usage_ticks' | 'point_buy';
  levelLabel?: string;
  xpCurveExpr?: string;
  enemyXpExpr?: string;
  usageCheckExpr?: string;                 // CoC 7e: "d100 > curSkill"
  usageGainExpr?: string;                  // CoC 7e: "1d10"
  startingPoints?: number;                 // GURPS: 100 / 150
  disadvantageCap?: number;                // GURPS: -50
  perArchetypeProgression?: boolean;       // independent level/XP per class/occupation/career
  maxLevelsPerSession?: number;
  archetypeXpTriggers?: Array<{            // award XP/AP to multiple active archetypes per action
    archetypeKey: string;
    when: string;
    xpExpr: string;
  }>;
  onLevelUp?: HookAction[];
}

interface ResolutionDef {
  defaultCheckId: string;
  roundScales?: Record<string, { label: string; secondsPerRound: number; narrative?: NarrativeHook }>; // e.g. combat: 3, warfare: 1800
  defaultRoundScale?: string;
  initiativeSource?: {
    mode: 'roll' | 'deck' | 'fixed';
    checkId?: string;
    deckId?: string;                       // Savage Worlds 54-card action deck / His Majesty the Worm Tarot
    passesPerRoundExpr?: string;           // multi-attack / multi-pass initiative
    passSpacingExpr?: string;              // e.g. min gap / weapon delivery penalty between passes
  };
  checks: Record<string, CheckDef>;
  hitLocations?: Array<string | BodyZoneDef>; // references anatomy.zones keys or inline BodyZoneDefs
  hitSeverityBands?: Array<{ maxPct: number; label: string }>;
  defeatConditions?: Array<{               // non-lethal capture, exhaustion-bondage, corruption conversion
    id: string;
    label: string;
    priority: number;
    when: string;
    actions: HookAction[];
  }>;
}

// Single canonical body-part graph shared by combat hitLocations, BPP, restraints, armor & balance
interface BodyZoneDef {
  key: string;                             // "torso" | "skull" | "eyes" | "upper_arm_r"
  label: string;
  hitMod?: number;                         // e.g. skull -7, eyes -9, arm -2
  armorSlot?: string;
  dmgMult?: number;                        // e.g. vital 3, leg 0.5
  bypassArmor?: boolean;
  proportionExpr?: string;
  sizeExpr?: string;
  hpExpr?: string;                         // per-location HP pool (BPP / RuneQuest / Nechronica)
  vital?: boolean;                         // 0 HP on vital part triggers death/defeat check
  capMainHpLossToLocation?: boolean;       // limb loss cannot exceed remaining location HP
  parentKey?: string;
  distalChildren?: string[];               // e.g. upper_arm -> ["lower_arm", "hand"]
  adjacentParts?: string[];                // oversized-weapon splash adjacency
  carrySide?: 'left' | 'right' | 'center';
  wearerFitAttrs?: string[];
  damageTypeArmorKey?: Record<string, string>; // per-damage-type defense lookup (e.g. pierce/slash/blunt)
  locationResistances?: Record<string, number>; // location + damage-type multiplier (e.g. 0.5)
  crippleThresholdExpr?: string;           // e.g. "abs(tx.delta) > actor.res.hp.max / 2"
  majorWoundCondition?: string;
  crippledCue?: string;                    // AN prose cue emitted only when damaged/crippled
  narrative?: NarrativeHook;
}

interface CheckDef {
  id: string;
  label: string;
  mode: 'target_number' | 'opposed' | 'attack_vs_derived' | 'multi_axis' | 'deck_draw' | 'chained' | 'simulation';
  inputs?: Array<{
    key: string;
    label: string;
    kind: 'attribute' | 'skill' | 'enum' | 'actor' | 'item' | 'hit_location' | 'number' | 'string';
    options?: string[];
    defaultExpr?: string;
  }>;
  channels?: Record<string, DiceChannelDef>; // optional for mode: 'simulation'
  variables?: Array<{ key: string; expr: string }>; // ordered pure AST intermediates (available as sim.*)
  dieMin?: number;                         // 0 in Maid RPG (penalties cannot drop die below 0)
  rollModeSupport?: ('normal' | 'advantage' | 'disadvantage' | '2d6kh1' | 'bonus_penalty')[];
  allowedAttrs?: string[];                 // null = any attribute
  postRollPick?: {                         // Cortex Prime: sum 2 dice, keep 3rd die's size as Effect Die
    sumCount?: number;
    effectDieCount?: number;
    hitchFace?: number;                    // e.g. 1s cannot be kept and generate complications
  };
  totalExpr?: string;                      // 4-stage formula using effectiveDie, effectiveAttr, resultMod, ch.*
  durationSecondsExpr?: string;            // fractional or multi-round action duration (e.g. "1.5", "6")
  attackHitBands?: {                       // two-tier armor hit resolution (< base miss, < total armor-only)
    baseDefenseExpr: string;
    totalDefenseExpr: string;
    onArmorOnlyHit: HookAction[];
  };
  axes?: Record<string, string>;           // Genesys: { success: "...", advantage: "...", triumph: "..." }
  outcomes?: Array<{                       // Ordered top-to-bottom; first matching entry wins
    id: string;
    label: string;
    when: string;
    narrativeHint?: string;                // auto-steers Event cue without boilerplate prime_cue
    outputs?: Record<string, string>;
    itemMutations?: Array<{ prop: string; expr: string }>;
    actions?: HookAction[];
  }>;
  secondaryOutcomes?: Array<{              // Independent triggers (Match, Messy Crit, Panic, Ruin)
    id: string;
    label: string;
    when: string;
    narrativeHint?: string;
    actions: HookAction[];
  }>;
  pushRoll?: {                             // CoC 7e Push, Year Zero Push, Trophy Dark Risk
    allowedWhen?: string;
    costExpr?: string;
    rerollFilterExpr?: string;             // e.g. "r < 6" (Year Zero keeps 6s, rerolls rest)
    addChannel?: string;
    onPush?: HookAction[];
    onPushFail?: HookAction[];
  };
  steps?: ChainedStepDef[];                // GURPS: Attack -> ActiveDefense -> Damage-DR -> MajorWound
  // Opposed & cooperative contest options
  sideAggregation?: 'sum' | 'highest' | 'individual';
  allowVoluntaryConcede?: boolean;
  attackerCanSpend?: boolean;
  defenderCanSpend?: boolean;
  tieOutcome?: 'stalemate' | 'defender_wins' | 'attacker_wins';
  onWin?: HookAction[];
  onLose?: HookAction[];
  onConcede?: HookAction[];
}

interface DiceChannelDef {
  diceExpr: string;                        // "1d20" | "1d6" | "3d6" | "d100b(bp)" | "attrDie(choice.attr)" | "2d6!>=10"
  faces?: Array<number | Record<string, number>>;
  keep?: 'all' | 'kh1' | 'kl1' | string;
  tag?: string;                            // "trait" | "wild" | "hunger" | "stress" | "dark" | "light" | "challenge"
  when?: string;                           // conditional inclusion
}

interface ChainedStepDef {
  id: string;
  label: string;
  checkId?: string;
  when?: string;                           // skip step if false (e.g. Cairn auto-hit skips to-hit step)
  onPass?: 'continue' | 'stop' | HookAction[];
  onFail?: 'continue' | 'stop' | HookAction[];
  actions?: HookAction[];
}

interface SpendActionDef {
  id: string;
  label: string;
  timing: 'anytime' | 'pre_roll' | 'post_roll';
  resource: string;                        // supports counters, currencies, tracks, linked attrs
  costExpr: string;                        // e.g. "1" | "1d6" | "lastRoll.total - effectiveAttr"
  requiresExpr?: string;
  choices?: Array<{ key: string; label: string; kind: 'attribute' | 'enum' | 'actor' | 'table' | 'number'; options?: string[] }>;
  narrative?: NarrativeHook;
  actions: HookAction[];
}

interface RoleDef {
  key: string;
  label: string;
  uniqueInStage?: boolean;                 // head_maid, butler, master
  statRollExpr?: string | Record<string, string>;
  resourceOverrides?: Record<string, { maxExpr?: string; startExpr?: string }>;
  canSpendActions?: string[];
  narrative?: NarrativeHook;
  hooks: RuleHook[];
}

interface CollectionsDef {
  archetypes: {
    label: string;
    count: number;
    allowDuplicates: boolean;
    recalcStatsOnChange: boolean;
    trackIndependentLevel?: boolean;       // e.g. Sorcerer 3 / Assassin 2
  };
  traits: {
    label: string;
    defaultCount: number;
    maxCount?: number;
    overflowPolicy?: 'reject' | 'evict_random';
    allowPointCost?: boolean;              // GURPS Advantages (+) / Disadvantages (-)
    allowTriggerCheck?: boolean;           // GURPS Self-Control roll
  };
  secondaryTraits?: Array<{ key: string; label: string; maxCount?: number }>;
}

interface TraitDef {
  key: string;
  name: string;
  category: string;
  summary: string;
  pointCost?: number;                      // positive = advantage, negative = disadvantage
  bypassCapabilities?: string[];           // e.g. ["hands", "speech"] for Flexible / Psychic traits
  triggerCheck?: {                         // GURPS Self-Control / Compulsion trigger
    checkId: string;
    targetExpr: string;                    // e.g. "12"
    onFail: HookAction[];
  };
  narrative?: NarrativeHook;
  hooks?: RuleHook[];
}

interface ChargenStepDef {
  id: string;
  label: string;
  kind: 'pick_role' | 'roll_attributes' | 'point_buy' | 'pick_or_roll_archetypes' | 'roll_table' | 'pick_skills' | 'pick_spells' | 'grant_items' | 'loop_age_years' | 'roll_biometrics' | 'finalize';
  chanceExpr?: string;                     // optional one-time probabilistic trigger during chargen
  config: Record<string, any>;
}

interface EquipmentDef {
  slotGroups: Array<{
    id: string;
    label: string;
    slots: Array<{ key: string; label: string; missingPenalty?: number; pairedWith?: string }>;
    penaltiesApplyTo?: 'dieMod' | 'resultMod' | 'none';
    penaltiesActiveWhen?: string;
  }>;
  layers?: Array<{                         // e.g. under -> clothing -> restraint_inner -> restraint_outer
    id: string;
    order: number;
    occludesLower?: boolean;               // outer layer blocks direct removal/unlock of inner items
    requiresUnderLayer?: string[];
    blocksLayers?: string[];
  }>;
  capabilities?: string[];                 // default: ["hands","legs","speech","vision","somatic","verbal","item_use","movement","rest_recovery","escape_self"]
  modeCategories?: Array<{
    id: string;
    exclusive: boolean;                    // primary_costume = true, accessory_costume = false
    precedence: number;                    // higher wins rule conflicts
  }>;
  defaultWearModel?: WearModelDef;         // shared wear model for armor, clothing, tools & restraints
}

// Unified polymorphic gear-wear model (replaces separate usage die / scalar / per-damage-type schemas)
interface WearModelDef {
  kind: 'usage_die' | 'scalar' | 'by_damage_type';
  steps?: number[];                        // usage_die: e.g. [4, 6, 8, 10, 12]
  stepDownOn?: number[];                   // usage_die: e.g. [1, 2]
  max?: number;                            // scalar: max durability / IP
  byDamageType?: Record<string, number | null>; // by_damage_type: null = immune
  degradationBands?: Array<{
    maxPct: number;
    label: string;
    statMods?: Record<string, number>;
    statMults?: Record<string, number>;
    applyCondition?: string;
    narrative?: NarrativeHook;
  }>;
}

interface LockDef {
  lockType: 'simple' | 'gold' | 'runic' | 'crystal' | 'cyber' | 'ancient' | 'cursed' | 'custom';
  keyTags?: string[];
  keyholderActorId?: string;
  pickable?: boolean;
  pickCheckId?: string;
  pickDcExpr?: string;
  requiresCapabilities?: string[];
  requiresToolTag?: string;
  requiresExpr?: string;                   // e.g. "res.arousal < 25" (Crystal lock)
  escapeRateMult?: number;                 // e.g. 0.7 for Gold lock (-30% escape rate)
  unlockAtMinutes?: number;                // timed lock synced to world_time_handler
  narrative?: NarrativeHook;               // observable clasp/seal only; NEVER expose DCs/timers
  onUnlockFail?: HookAction[];
}

interface CurseDef {
  bindOnEquip: boolean;
  hiddenUntilEquipped?: boolean;
  forceEquipOnTrigger?: boolean;
  preventsSlotReplace?: boolean;
  blocksRestRecovery?: boolean;
  removalMode?: 'any' | 'all';             // default: 'any'
  removalRules: Array<{
    kind: 'spell' | 'item' | 'shrine' | 'quota' | 'check' | 'actor_command' | 'duration';
    tagOrExpr: string;
  }>;
  tickIntervalExpr?: string;
  narrative?: NarrativeHook;               // gated by revealed / removalKnown Spoiler Firewall
  onTick?: HookAction[];
  onEquip?: HookAction[];
  onRemove?: HookAction[];
}

interface RestraintDef {
  zones: string[];                         // canonical keys from anatomy.zones (e.g. ["wrists", "arms", "legs"])
  layerId: string;
  tightness: number;
  maxTightness?: number;
  wear: WearModelDef | number;             // bare number = scalar max durability shorthand
  cutResistant?: boolean;
  blocksCapabilities: string[];
  lock?: LockDef;
  curse?: CurseDef;
  narrative?: NarrativeHook;               // active physical constraint cue injected into AN
  escapeMethods: Array<{
    method: 'struggle' | 'slip' | 'pick' | 'cut' | 'unlock' | 'magic' | 'ally_rescue';
    checkId?: string;
    dcExpr?: string;
    costResource?: string;
    costExpr?: string;
    requiresCapabilities?: string[];
    requiresToolTag?: string;
    progressExpr?: string;
    onFail?: HookAction[];
  }>;
  onTurnTick?: HookAction[];
}

interface RestraintSystemDef {
  enforceOuterLayerOcclusion: boolean;
  defaultStruggleCheckId?: string;
  defaultPickCheckId?: string;
  defaultCutCheckId?: string;
  defaultAllyRescueCheckId?: string;
  tightnessPenaltyPerStep?: number;
  restraints: Record<string, RestraintDef>;
}

interface SkillSystemDef {
  defaultCheckId?: string;
  skills: Record<string, SkillDef>;
}

interface SkillDef {
  key: string;
  label: string;
  relatedAttrs: Array<{ attr: string; when?: string; weight?: number }>;
  attrCombine: 'sum' | 'avg_trunc' | 'avg_floor' | 'max' | 'min';
  learningCurve?: {
    initialPenalty: number;
    bypassAtChargenPoints?: number;
    decayPerUse?: number;
    maxUseDecaysPerDay?: number;
    decayPerMonth?: number;
  };
  pointCurveExpr?: string;                 // non-linear SP/rank-to-bonus formula
  passiveEffects?: HookAction[];
  prerequisites?: Array<{
    kind: 'attr' | 'skill' | 'trait' | 'chargen_only';
    key?: string;
    min?: number;
  }>;
}

interface AnatomyModelDef {
  biometrics: Array<{
    key: string;
    label: string;
    rollOrFormulaExpr: string;
    unit?: string;
    min?: number;
    max?: number;
    optimalTarget?: number;                // e.g. 50 for shift_toward midpoint stats
    benchmarks?: Array<{ max: number; prose: string }>;
  }>;
  zones: Record<string, BodyZoneDef>;
  garmentFitToleranceDefault?: number;     // e.g. 0.90 similarity ratio for fitted armor/garments
  degradeToItemKey?: string;
}

interface ConditionDef {
  key: string;
  label: string;
  stacking?: 'additive' | 'highest' | 'non_stacking' | 'refresh';
  opposes?: string[];                      // mutually suspends listed conditions until shorter expires
  precedenceKeys?: string[];               // tie-breaker chain, e.g. ["spellLevel", "casterLevel"]
  blocksCapabilities?: string[];
  statMods?: Record<string, number>;
  statMults?: Record<string, number>;
  rollMods?: Record<string, number>;
  tickIntervalExpr?: string;               // stochastic interval, e.g. "1d10" minutes
  narrative?: NarrativeHook;               // active sensory/behavioral cue (omitted while suspended)
  onTick?: HookAction[];
  onExpire?: HookAction[];
}

interface CompositeUnitDef {
  key: string;
  label: string;
  memberCountExpr: string;
  memberArchetypeKey: string;
  reducers: Record<string, 'sum' | 'avg' | 'min' | 'max'>; // e.g. { lp: 'sum', ca: 'avg', drive: 'avg', sprint: 'min' }
  roundScale?: string;
  narrative?: NarrativeHook;
}

interface InventoryBudgetDef {
  mode: 'unlimited' | 'slots' | 'weight_tiers' | 'retroactive_load';
  capacityExpr?: string;                   // e.g. "10" (Cairn) | "choice.load" (Blades)
  conditionsOccupySlots?: boolean;         // Cairn: Fatigue fills item slots
  containers?: {
    enabled: boolean;
    enforceWeightCap?: boolean;
    enforceVolumeCap?: boolean;
    enforceCoinCap?: boolean;
    balanceZones?: string[];               // e.g. ["left", "right", "front_back"]
  };
  tiers?: Array<{
    key: string;
    label: string;
    maxLoadExpr: string;                   // e.g. "attr.ST * attr.ST / 5" (GURPS BL)
    statMods?: Record<string, number>;
    statMults?: Record<string, number>;    // e.g. { Sprint: 0.75, Agility: 0.95 }
    rollMods?: Record<string, number>;
    narrative?: NarrativeHook;
  }>;
}

interface RelationshipDef {
  edgeTypes: Array<{
    key: string;
    label: string;
    directed: boolean;
    allowMutual: boolean;
    allowMultipleSources: boolean;
    weighted?: boolean;                    // numeric weight (Strings / Hx / Keyholder authority)
    minValue?: number;
    maxValue?: number;
    defaultValue?: number;
    spendable?: boolean;
    proseTemplate?: string;                // e.g. "{{from}} holds {{value}} Strings over {{to}}" (inScene only)
    conflictCheckId?: string;
    conflictStressRecipient?: 'target' | 'loser';
    hooks: RuleHook[];
  }>;
}

interface TableDef {
  id: string;
  label: string;
  kind: 'list_1d' | 'matrix_2d' | 'sharded_table';
  dice?: string;                           // "1d6" | "d66" | "d666" | "1d100" | "1d10000"
  totalEntries?: number;                   // e.g. 10000 for lazy-loaded mega-tables
  shardPrefix?: string;                    // canonical entry name: `${shardPrefix}${start}-${end}]`
  shardSize?: number;                      // e.g. 500 or 1000 rows per disabled Lorebook entry
  shardIndex?: Array<{ min: number; max: number; entryName: string }>; // optional index for non-uniform ranges
  shardFormat?: 'json' | 'compact_tsv';    // compact_tsv: "range\tlabel\teffectExpr"; LRU RAM cap <= 2 shards
  memoizeScope?: 'none' | 'actor' | 'world';
  memoizeKeyExpr?: string;                 // e.g. "choice.spellKey + ':' + choice.chantAlteration"
  columns?: string[];                      // optional multi-column keys for lookup1d()
  entries?: Array<{
    range: string;                         // "11" | "11-12" | "1-3"
    label: string;
    proseCue?: string;
    values?: Record<string, number | string>; // deterministic multi-column output
    subtableRef?: string;                  // chained sub-table
    effects?: HookAction[];
  }>;
  // For matrix_2d (e.g. Sword World 2.5 Power Table, GURPS Range/Size)
  rows?: Array<number | string>;
  cols?: Array<number | string>;
  cells?: Array<Array<number | string>>;
}

interface DeckDef {
  id: string;
  label: string;
  autoReshuffleOnEmpty: boolean;
  reshuffleOnCardTags?: string[];          // e.g. ["joker"] in Savage Worlds
  supportsHand: boolean;
  cards: Array<{
    id: string;
    label: string;
    rank?: string | number;
    suit?: string;
    arcana?: 'major' | 'minor';
    value?: number;
    tags?: string[];
    proseCue?: string;                     // imagery/meaning injected on draw or while in hand
    reversedCue?: string;                  // optional inverted Tarot/Oracle reading
    effects?: HookAction[];
  }>;
}

interface StageDef {
  label: string;
  fields: Array<{
    key: string;
    label: string;
    kind: 'string' | 'number' | 'enum' | 'table_ref' | 'list';
    options?: string[];
    narrative?: NarrativeHook;
  }>;
  dynamicTables?: Record<string, string>;
  encounterTableSize?: number;
}

interface SafetyOverrideDef {
  command?: string;                        // e.g. "/safeword"
  lines?: string[];
  veils?: string[];
  fadeToBlackOnTrigger?: boolean;
  actions?: HookAction[];                  // e.g. drop restraints & zero arousal/stress tension
}

interface RuleHook {
  id: string;
  trigger:
    | 'onBeforeRoll'
    | 'onModifyRawDie'
    | 'onAfterRoll'
    | 'onResourceDelta'
    | 'onThreshold'
    | 'onTrackFull'
    | 'onCardDraw'
    | 'onTurnTick'
    | 'onMinuteTick'
    | 'onDayChange'
    | 'onModeChange'
    | 'onEdgeAdded'
    | 'onIntimacy'
    | 'onRestraintApplied'
    | 'onRestraintEscaped'
    | 'onItemLocked'
    | 'onItemUnlocked'
    | 'onCurseTriggered'
    | 'onItemDegraded'
    | 'onPassStart'
    | 'onSimulationComplete'
    | 'onSessionEnd';
  priority?: number;
  when?: string;
  oncePerTx?: boolean;
  noCascade?: boolean;                     // prevents mirror-hook infinite loops
  actions: HookAction[];
}

type HookAction =
  | { op: 'modify_roll'; field: 'rawDie' | 'dieMod' | 'attrMod' | 'resultMod' | 'rollMode' | 'dc'; expr: string }
  | { op: 'set_outcome'; outcome: 'auto_win' | 'auto_lose' | 'cancel' | 'reroll' }
  | { op: 'push_roll'; rerollFilterExpr?: string; addChannel?: string; onPushFail?: HookAction[] }
  | { op: 'delta_resource'; target: string; resource: string; expr: string; sourceTag?: string; damageType?: string; reducible?: boolean }
  | { op: 'modify_tx'; expr: string }
  | { op: 'set_attr'; target: string; attr: string; mode: 'add' | 'mult' | 'set' | 'swap' | 'shift_toward'; expr: string; targetExpr?: string; swapWith?: string }
  | { op: 'step_die'; targetType: 'attribute' | 'item'; key: string; dir: 'up' | 'down' }
  | { op: 'tick_track'; trackKey: string; expr: string }
  | { op: 'draw_card'; deckId: string; toHand?: string }
  | { op: 'shuffle_deck'; deckId: string }
  | {
      op: 'apply_condition';
      target: string;
      key: string;
      durationExpr?: string;
      unit?: 'turns' | 'minutes' | 'hours' | 'days' | 'weeks' | 'months' | 'years' | 'decades' | 'permanent';
      unitExpr?: string;                   // dynamically rolled duration unit (e.g. Coma table)
      overrides?: Partial<ConditionDef>;   // optional per-application overrides over ConditionDef catalog
      data?: Record<string, any>;
    }
  | { op: 'remove_condition'; target: string; key: string }
  | { op: 'apply_restraint'; target: string; restraintKey: string; lockType?: string; keyholder?: string }
  | { op: 'remove_restraint'; target: string; zoneOrKey: string; force?: boolean }
  | { op: 'tighten_restraint'; target: string; zoneOrKey: string; deltaExpr: string }
  | { op: 'lock_item'; target: string; slotOrItem: string; lock: LockDef }
  | { op: 'unlock_item'; target: string; slotOrItem: string; keyOrMethod?: string }
  | { op: 'apply_curse'; target: string; slotOrItem: string; curse: CurseDef }
  | { op: 'lift_curse'; target: string; slotOrItem: string; method?: string }
  | { op: 'damage_item'; target: string; slotOrItem: string; expr: string; damageType?: string }
  | { op: 'interrupt_remaining_passes'; target: string; countExpr?: string }
  | { op: 'run_check'; checkId: string; inputs?: Record<string, string> }
  | { op: 'mutate_item'; target: string; slotOrItem: string; mutations: Array<{ prop: string; expr: string }> }
  | { op: 'set_mode'; target: string; modeKey: string; free?: boolean }
  | { op: 'add_edge' | 'remove_edge'; edgeType: string; from: string; to: string; props?: Record<string, any> }
  | { op: 'delta_edge'; edgeType: string; from: string; to: string; expr: string }
  | { op: 'cancel_partner_hook'; scope?: 'onIntimacy' }
  | { op: 'replace_archetype'; target: string; from?: string; to: string }
  | { op: 'add_trait' | 'remove_trait'; target: string; traitKey: string }
  | { op: 'set_role'; target: string; role: string }
  | { op: 'roll_table'; tableKeyExpr: string; target?: string }
  | { op: 'set_world_var'; key: string; expr: string }
  | { op: 'offer_compel'; prompt: string; acceptReward?: HookAction[]; refuseCost?: HookAction[] }
  | { op: 'prompt_choice'; prompt: string; options: Array<{ label: string; actions: HookAction[] }> }
  | { op: 'prime_cue'; textExpr: string };

interface CompanionSyncDef {
  castDefaultRole: string;
  timeTickOnWthMinutes: boolean;
  exposeWthWeatherAndDate: boolean;
}

interface UiConfigDef {
  panelTitle?: string;                     // defaults to manifest.name
  actorSwitcher?: boolean;                 // auto-enabled when multi-actor sheets/party are active
  barColors?: Record<string, string>;      // theme-safe accent colors for resource/wear bars
  tabs?: Array<{ id: string; label: string; enabled?: boolean }>;
  hudSections?: Array<{
    id: string;
    label: string;
    kind: 'attributes' | 'resources' | 'tracks' | 'derived' | 'restraints' | 'body_zones' | 'skills' | 'decks' | 'relationships' | 'conditions';
    widget?: 'bar' | 'pips' | 'boxes' | 'chips' | 'cards' | 'compact_list';
    keys?: string[];
    onlyWhenNonDefault?: boolean;
  }>;
  quickActions?: Array<{
    id: string;
    label: string;
    command?: string;                      // e.g. "/struggle", "/safeword", "/bash"
    targetKind: 'check' | 'spend' | 'table' | 'safety';
    targetId: string;
    when?: string;
  }>;
  bottomBar?: {
    enabled?: boolean;
    summaryExprs?: string[];               // compact Row 1 vitals/state tokens
    maxQuickActions?: number;              // default: 5
  };
  nodeBudget?: {
    maxVisibleListRows?: number;           // default: 12 (keeps api.v1.ui.update snappy)
    maxLogEntries?: number;                // default: 3 on Play tab
  };
}

interface ContextTemplateDef {
  boxPrefix: string;
  genreCue?: string;                       // 1-2 sentence tone/genre anchor injected at top of Memory
  maxAnChars?: number;                     // default: 1200; drops lowest-priority lines first
  maxMemoryChars?: number;                 // default: 1800; drops lowest-priority lines first
  compactBodyAndRestraints?: boolean;      // emit only damaged zones & active restraints/curses
  anLines: Array<{ label: string; expr: string; when?: string; priority?: number }>;
  memoryLines: Array<{ label: string; expr: string; when?: string; priority?: number }>;
}

interface ObserverConfigDef {
  trackedResources: string[];
  maxExtraJsonFields?: number;             // recommended <= 8 to preserve Observer JSON accuracy
  extraJsonFields: Record<string, { type: 'number' | 'string' | 'boolean' | 'string[]' | 'object[]'; default: any; instruction: string }>;
  promptRules: string[];
  doIntentCategories: Array<{ key: string; description: string; routeToCheckId?: string }>;
}
```

---

## 4. System Coverage & Compact Manifest Recipes (All 19 Systems)

Each snippet below shows the exact `RulesetManifest` v1.5 encoding for that system's signature mechanics — proving zero system-specific code is needed inside the interpreter.

### 4.1 D&D 5.5 (SRD 5.2.1 — Built-In Default)

```json
{
  "id": "dnd55_srd",
  "derivedStats": [
    { "key": "pb", "label": "PB", "formulaExpr": "2 + floor((actor.level - 1) / 4)" },
    { "key": "ac", "label": "AC", "min": 5, "overrideHookable": true,
      "formulaExpr": "hasMode('temp_form') ? (modeProp('temp_form','ac',10) + sumBuffs('acMod')) : ((hasEquipped('chest') ? (equippedProp('chest','baseAc',10) + (equippedProp('chest','maxDexAc',null) == null ? mod.DEX : min(mod.DEX, equippedProp('chest','maxDexAc',0)))) : (10 + mod.DEX + (!hasEquipped('shield') ? sumEquipped('unarmoredAcBonus') : 0))) + sumEquipped('acBonus','non_chest') + sumBuffs('acMod') + sumTrees('acFlat'))" },
    { "key": "critThreshold", "label": "Crit", "min": 15, "max": 20, "formulaExpr": "clamp(20 - max(0, floor(mod.DEX / 2)) - sumTrees('crit_range'), 15, 20)" }
  ],
  "resources": [
    { "key": "hp", "label": "HP", "kind": "pool", "direction": "deplete", "min": 0, "absorptionChain": ["tempForm.hp", "tempHp", "hp"], "startExpr": "max" },
    { "key": "tempHp", "label": "Temp HP", "kind": "pool", "direction": "deplete", "min": 0, "nonStacking": true, "startExpr": "0" }
  ],
  "resolution": {
    "checks": {
      "check": {
        "id": "check", "label": "d20 Test", "mode": "target_number",
        "channels": { "main": { "diceExpr": "1d20" } },
        "rollModeSupport": ["normal", "advantage", "disadvantage"],
        "totalExpr": "ch.main.sum + mod(effectiveAttr) + sumTrees('all_checks') + resultMod",
        "outcomes": [
          { "id": "crit", "label": "Critical Success", "when": "ch.main.firstRoll >= derived.critThreshold" },
          { "id": "fumble", "label": "Critical Failure", "when": "ch.main.firstRoll == 1" },
          { "id": "pass", "label": "Success", "when": "total >= dc" },
          { "id": "fail", "label": "Failure", "when": "true" }
        ]
      }
    }
  }
}
```

### 4.2 Maid RPG

```json
{
  "id": "maid_rpg",
  "resources": [
    { "key": "stress", "label": "Stress", "kind": "pool", "direction": "accumulate", "min": 0, "maxExpr": "derived.spirit", "startExpr": "0",
      "decayPerMinuteExpr": "hasCondition('stress_explosion') ? -1 : 0",
      "decayBlockedWhen": "actor.role == 'butler' || hasModeCategory('primary_costume') || anyActor(\"role == 'master' && hasCondition('stress_explosion')\")",
      "thresholds": [
        { "id": "tragedy", "priority": 100, "when": "res.stress > derived.spirit && tx.sourceTag == 'romantic_activity'",
          "actions": [{ "op": "delta_resource", "target": "self", "resource": "favor", "expr": "-(4d6)", "sourceTag": "tragedy" }] },
        { "id": "explosion", "priority": 40, "when": "res.stress > derived.spirit",
          "actions": [{ "op": "apply_condition", "target": "self", "key": "stress_explosion" }] }
      ]
    },
    { "key": "favor", "label": "Favor", "kind": "currency", "direction": "unbounded", "min": null, "startExpr": "attr.Affection * 2", "spendLockedDuringLoss": true }
  ],
  "resolution": {
    "checks": {
      "combat": {
        "id": "combat", "label": "Opposed Contest", "mode": "opposed", "dieMin": 0, "sideAggregation": "sum", "allowVoluntaryConcede": true,
        "channels": { "main": { "diceExpr": "1d6" } },
        "totalExpr": "effectiveAttr <= 0 ? 0 : (max(0, ch.main.sum + dieMod) * effectiveAttr) + resultMod",
        "onWin": [{ "op": "delta_resource", "target": "loser_chosen_pc", "resource": "stress",
          "expr": "loser.effectiveAttr <= 0 ? winner.total : floor(winner.total / loser.effectiveAttr)", "sourceTag": "combat", "reducible": true }]
      }
    }
  },
  "equipment": {
    "slotGroups": [{
      "id": "uniform", "label": "Maid Uniform", "penaltiesApplyTo": "dieMod",
      "penaltiesActiveWhen": "actor.role == 'maid' && !hasTrait('absolute_maid') && !hasModeCategory('primary_costume')",
      "slots": [
        { "key": "headdress", "label": "Headdress", "missingPenalty": -2 },
        { "key": "apron", "label": "Apron", "missingPenalty": -1 },
        { "key": "blouse", "label": "Blouse", "missingPenalty": -1 },
        { "key": "skirt", "label": "Skirt", "missingPenalty": -1 },
        { "key": "underwear", "label": "Underwear", "missingPenalty": -1 },
        { "key": "stockings", "label": "Stockings", "missingPenalty": -1 }
      ]
    }]
  },
  "hooks": [
    { "id": "reverse_bat", "trigger": "onAfterRoll", "when": "checkId == 'combat' && passed && hasEquipped('reverse_bat') && defender.role == 'npc'",
      "actions": [{ "op": "set_attr", "target": "defender", "attr": "*", "mode": "set", "expr": "6 - val" }] },
    { "id": "risky_dice", "trigger": "onModifyRawDie", "when": "context == 'spend_favor' && hasEquipped('risky_dice')",
      "actions": [{ "op": "modify_roll", "field": "rawDie", "expr": "rawDie == 6 ? 12 : 0" }] }
  ]
}
```

### 4.3 GURPS 4e (`3d6` Roll-Under, Active Defense, Hit Locations, FP→HP, Disadvantages)

```json
{
  "id": "gurps_4e",
  "progression": { "mode": "point_buy", "startingPoints": 150, "disadvantageCap": -50 },
  "resources": [
    { "key": "fp", "label": "FP", "kind": "pool", "direction": "deplete", "min": 0, "maxExpr": "attr.HT", "startExpr": "max",
      "overflowTo": { "targetType": "resource", "key": "hp" } },
    { "key": "hp", "label": "HP", "kind": "pool", "direction": "deplete", "min": null, "maxExpr": "attr.ST", "startExpr": "max",
      "thresholds": [{ "id": "major_wound", "priority": 80, "when": "abs(tx.delta) > res.hp.max / 2",
        "actions": [{ "op": "apply_condition", "target": "self", "key": "stunned" }] }] }
  ],
  "inventoryBudget": {
    "mode": "weight_tiers",
    "tiers": [
      { "key": "none", "label": "No Encumbrance", "maxLoadExpr": "(attr.ST * attr.ST) / 5" },
      { "key": "light", "label": "Light (-1 Dodge)", "maxLoadExpr": "2 * (attr.ST * attr.ST) / 5", "rollMods": { "dodge": -1 } },
      { "key": "medium", "label": "Medium (-2 Dodge)", "maxLoadExpr": "3 * (attr.ST * attr.ST) / 5", "rollMods": { "dodge": -2 } }
    ]
  },
  "resolution": {
    "hitLocations": [
      { "key": "torso", "label": "Torso", "hitMod": 0, "armorSlot": "torso", "dmgMult": 1 },
      { "key": "skull", "label": "Skull", "hitMod": -7, "armorSlot": "head", "dmgMult": 4 },
      { "key": "eyes", "label": "Eyes", "hitMod": -9, "bypassArmor": true, "dmgMult": 4 },
      { "key": "arm", "label": "Arm", "hitMod": -2, "armorSlot": "arms", "dmgMult": 1, "crippleThresholdExpr": "abs(tx.delta) > actor.res.hp.max / 2" }
    ],
    "checks": {
      "skill_3d6": {
        "id": "skill_3d6", "label": "3d6 Roll-Under", "mode": "target_number",
        "channels": { "main": { "diceExpr": "3d6" } },
        "totalExpr": "ch.main.sum",
        "outcomes": [
          { "id": "crit_ok", "label": "Critical Success", "when": "total <= 4 || (total == 5 && dc >= 15) || (total == 6 && dc >= 16)" },
          { "id": "crit_fail", "label": "Critical Failure", "when": "total == 18 || (total == 17 && dc <= 15)" },
          { "id": "ok", "label": "Success", "when": "total <= dc" },
          { "id": "fail", "label": "Failure", "when": "true" }
        ]
      },
      "melee_attack": {
        "id": "melee_attack", "label": "GURPS Attack Sequence", "mode": "chained", "channels": {},
        "steps": [
          { "id": "to_hit", "label": "Attack Roll", "checkId": "skill_3d6", "onFail": "stop" },
          { "id": "active_def", "label": "Target Active Defense (Dodge/Parry/Block)", "checkId": "skill_3d6", "onPass": "stop" },
          { "id": "damage", "label": "Roll Damage - DR × HitLocation Mult", "actions": [{ "op": "prime_cue", "textExpr": "'Apply damage minus DR with Hit Location multiplier.'" }] }
        ]
      }
    }
  }
}
```

### 4.4 Call of Cthulhu 7e (`d100b/p`, 6-Tier Outcomes, Push Roll, Luck Spend, Sanity)

```json
{
  "id": "coc_7e",
  "progression": { "mode": "usage_ticks", "usageCheckExpr": "d100 > val", "usageGainExpr": "1d10" },
  "resources": [
    { "key": "san", "label": "Sanity", "kind": "pool", "direction": "deplete", "min": 0, "maxExpr": "99 - attr.CthulhuMythos", "startExpr": "attr.POW",
      "thresholds": [{ "id": "bout_of_madness", "priority": 100, "when": "abs(tx.delta) >= 5",
        "actions": [{ "op": "roll_table", "tableKeyExpr": "'bouts_of_madness'" }] }] },
    { "key": "luck", "label": "Luck", "kind": "pool", "direction": "deplete", "min": 0, "maxExpr": "99", "startExpr": "3d6 * 5" }
  ],
  "resolution": {
    "checks": {
      "skill_d100": {
        "id": "skill_d100", "label": "Percentile Check", "mode": "target_number",
        "channels": { "main": { "diceExpr": "d100b(bp)" } },
        "rollModeSupport": ["bonus_penalty"],
        "totalExpr": "ch.main.sum",
        "outcomes": [
          { "id": "crit", "label": "Critical", "when": "total == 1" },
          { "id": "extreme", "label": "Extreme Success", "when": "total <= floor(dc / 5)" },
          { "id": "hard", "label": "Hard Success", "when": "total <= floor(dc / 2)" },
          { "id": "regular", "label": "Regular Success", "when": "total <= dc" },
          { "id": "fumble", "label": "Fumble", "when": "total == 100 || (dc < 50 && total >= 96)" },
          { "id": "fail", "label": "Failure", "when": "true" }
        ],
        "pushRoll": { "allowedWhen": "outcome == 'fail'", "onPushFail": [{ "op": "prime_cue", "textExpr": "'PUSHED ROLL FAILED — severe Keeper consequence triggers!'" }] }
      }
    }
  },
  "spendActions": [
    { "id": "spend_luck", "label": "Spend Luck to Succeed", "timing": "post_roll", "resource": "luck",
      "costExpr": "max(1, lastRoll.total - lastRoll.dc)", "requiresExpr": "lastRoll.total > lastRoll.dc && lastRoll.total < 96",
      "actions": [{ "op": "set_outcome", "outcome": "auto_win" }] }
  ]
}
```

### 4.5 Blades in the Dark & Ironsworn

```json
{
  "blades_snippet": {
    "tracks": [{ "key": "alarm", "label": "Alert Clock", "style": "clock", "scope": "stage", "segments": 6 }],
    "inventoryBudget": { "mode": "retroactive_load", "capacityExpr": "choice.load" },
    "check": {
      "id": "action", "label": "Action Roll", "mode": "target_number",
      "channels": { "pool": { "diceExpr": "(max(1, effectiveAttr))d6", "keep": "kh1" } },
      "totalExpr": "effectiveAttr <= 0 ? min(ch.pool.rolls) : ch.pool.max",
      "outcomes": [
        { "id": "crit", "label": "Critical", "when": "ch.pool.count('r == 6') >= 2" },
        { "id": "full", "label": "Full Success", "when": "total == 6" },
        { "id": "partial", "label": "Success w/ Consequence", "when": "total >= 4" },
        { "id": "miss", "label": "Bad Outcome", "when": "true" }
      ]
    }
  },
  "ironsworn_snippet": {
    "tracks": [{ "key": "vow", "label": "Iron Vow", "style": "progress", "scope": "actor", "boxes": 10, "ticksPerBox": 4, "progressCheckId": "progress_move" }],
    "check": {
      "id": "move", "label": "Action Move", "mode": "target_number",
      "channels": {
        "action": { "diceExpr": "1d6" },
        "challenge": { "diceExpr": "2d10", "tag": "challenge" }
      },
      "totalExpr": "min(10, ch.action.sum + effectiveAttr + resultMod)",
      "outcomes": [
        { "id": "strong", "label": "Strong Hit", "when": "total > ch.challenge.rolls[0] && total > ch.challenge.rolls[1]" },
        { "id": "weak", "label": "Weak Hit", "when": "total > ch.challenge.rolls[0] || total > ch.challenge.rolls[1]" },
        { "id": "miss", "label": "Miss", "when": "true" }
      ],
      "secondaryOutcomes": [
        { "id": "match", "label": "Doubles Match (Twist!)", "when": "ch.challenge.hasMatch()", "actions": [{ "op": "prime_cue", "textExpr": "'MATCH! Introduce an unexpected twist or opportunity.'" }] }
      ]
    }
  }
}
```

### 4.6 Fate Core & Cypher System

```json
{
  "fate_snippet": {
    "tracks": [
      { "key": "physical_stress", "label": "Physical Stress", "style": "discrete_boxes", "scope": "actor",
        "boxValues": [1, 2, 3],
        "consequenceSlots": [
          { "key": "mild", "label": "Mild (-2)", "absorb": 2, "attachesCondition": "mild_consequence" },
          { "key": "moderate", "label": "Moderate (-4)", "absorb": 4, "attachesCondition": "moderate_consequence" }
        ]
      }
    ],
    "check": {
      "id": "fate_4df", "label": "4dF Roll", "mode": "target_number",
      "channels": { "fudge": { "diceExpr": "4d6", "faces": [-1, -1, 0, 0, 1, 1] } },
      "totalExpr": "ch.fudge.sum + effectiveAttr + resultMod",
      "outcomes": [
        { "id": "style", "label": "Success with Style", "when": "total >= dc + 3" },
        { "id": "pass", "label": "Success", "when": "total >= dc" },
        { "id": "tie", "label": "Tie", "when": "total == dc - 1 || total == dc" },
        { "id": "fail", "label": "Fail", "when": "true" }
      ]
    }
  },
  "cypher_snippet": {
    "attributes": [
      { "key": "Might", "label": "Might", "min": 0, "max": 40, "defaultValue": 10, "modExpr": "val", "linkedResourceKey": "might_pool" }
    ],
    "compel_action": { "op": "offer_compel", "prompt": "GM Intrusion / Aspect Compel: Accept complication?",
      "acceptReward": [{ "op": "delta_resource", "target": "self", "resource": "xp", "expr": "1" }],
      "refuseCost": [{ "op": "delta_resource", "target": "self", "resource": "xp", "expr": "-1" }] }
  }
}
```

### 4.7 Savage Worlds (SWADE), Cortex Prime & Fabula Ultima

```json
{
  "swade_snippet": {
    "attributes": [{ "key": "Agility", "label": "Agility", "valueType": "die_step", "steps": [4, 6, 8, 10, 12], "min": 4, "max": 12, "defaultValue": 6, "modExpr": "val" }],
    "initiativeSource": { "mode": "deck", "deckId": "action_deck_54" },
    "check": {
      "id": "trait", "label": "Trait Test", "mode": "target_number",
      "channels": {
        "trait": { "diceExpr": "attrDie(choice.attr)!", "tag": "trait" },
        "wild": { "diceExpr": "1d6!", "tag": "wild", "when": "actor.role == 'wildcard'" }
      },
      "totalExpr": "max(ch.trait.sum, ch.wild ? ch.wild.sum : 0) + resultMod",
      "outcomes": [
        { "id": "raise", "label": "Raise", "when": "total >= dc + 4" },
        { "id": "pass", "label": "Success", "when": "total >= dc" },
        { "id": "snake", "label": "Critical Failure", "when": "ch.trait.firstRoll == 1 && (!ch.wild || ch.wild.firstRoll == 1)" },
        { "id": "fail", "label": "Failure", "when": "true" }
      ]
    }
  },
  "cortex_prime_snippet": {
    "postRollPick": { "sumCount": 2, "effectDieCount": 1, "hitchFace": 1 }
  },
  "fabula_ultima_snippet": {
    "channels": {
      "attrA": { "diceExpr": "attrDie(choice.attr)" },
      "attrB": { "diceExpr": "attrDie(choice.attr2)" }
    },
    "totalExpr": "ch.attrA.sum + ch.attrB.sum + resultMod"
  }
}
```

### 4.8 Vampire V5, Year Zero Engine & Genesys

```json
{
  "vampire_v5_snippet": {
    "channels": {
      "normal": { "diceExpr": "(max(0, effectiveAttr - res.hunger))d10", "tag": "normal" },
      "hunger": { "diceExpr": "(min(effectiveAttr, res.hunger))d10", "tag": "hunger" }
    },
    "totalExpr": "ch.normal.count('r >= 6') + ch.hunger.count('r >= 6') + (floor((ch.normal.count('r == 10') + ch.hunger.count('r == 10')) / 2) * 2)",
    "secondaryOutcomes": [
      { "id": "messy_crit", "label": "Messy Critical!", "when": "total >= dc && (ch.normal.count('r == 10') + ch.hunger.count('r == 10')) >= 2 && ch.hunger.count('r == 10') >= 1",
        "actions": [{ "op": "prime_cue", "textExpr": "'MESSY CRITICAL — The Beast claims the victory!'" }] },
      { "id": "bestial_fail", "label": "Bestial Failure!", "when": "total < dc && ch.hunger.count('r == 1') >= 1",
        "actions": [{ "op": "prime_cue", "textExpr": "'BESTIAL FAILURE — Trigger a Compulsion.'" }] }
    ]
  },
  "year_zero_snippet": {
    "channels": {
      "base": { "diceExpr": "(effectiveAttr)d6", "tag": "base" },
      "stress": { "diceExpr": "(res.stress)d6", "tag": "stress" }
    },
    "pushRoll": {
      "rerollFilterExpr": "r < 6",
      "onPush": [{ "op": "delta_resource", "target": "self", "resource": "stress", "expr": "1" }],
      "onPushFail": [{ "op": "prime_cue", "textExpr": "'Check rolled 1s on stress dice for Panic!'" }]
    }
  },
  "genesys_snippet": {
    "mode": "multi_axis",
    "axes": {
      "netSuccess": "ch.all.sym.success - ch.all.sym.failure",
      "netAdvantage": "ch.all.sym.advantage - ch.all.sym.threat",
      "triumph": "ch.all.sym.triumph",
      "despair": "ch.all.sym.despair"
    }
  }
}
```

### 4.9 Cairn, Sword World 2.5, Lasers & Feelings, Trophy Dark & Tarot Decks

```json
{
  "cairn_snippet": {
    "inventoryBudget": { "mode": "slots", "capacityExpr": "10", "conditionsOccupySlots": true },
    "equipment": { "itemUsageDiceDefault": { "steps": [4, 6, 8, 10, 12], "stepDownOn": [1, 2] } },
    "combat": { "mode": "chained", "steps": [{ "id": "damage", "label": "Auto-Hit Damage", "actions": [{ "op": "delta_resource", "target": "target", "resource": "hp", "expr": "-roll(equippedProp('main_hand','damageDice','1d4'))" }] }] }
  },
  "sword_world_25_snippet": {
    "damage_channel": { "diceExpr": "2d6!>=10" },
    "tables": { "power_table": { "id": "power_table", "label": "Power Table", "kind": "matrix_2d", "rows": [10, 20, 30], "cols": [3, 4, 5, 6, 7, 8, 9, 10, 11, 12], "cells": [[1, 2, 3, 4, 4, 5, 6, 7, 8, 9]] } }
  },
  "lasers_and_feelings_snippet": {
    "attributes": [{ "key": "Number", "label": "Lasers/Feelings (2–5)", "min": 2, "max": 5, "defaultValue": 3, "modExpr": "val" }],
    "secondaryOutcomes": [{ "id": "laser_feelings", "label": "LASER FEELINGS!", "when": "ch.pool.count('r == attr.Number') >= 1", "actions": [{ "op": "prime_cue", "textExpr": "'Ask the GM one question about the situation!'" }] }]
  },
  "trophy_dark_snippet": {
    "channels": { "light": { "diceExpr": "(choice.lightDice)d6", "tag": "light" }, "dark": { "diceExpr": "1d6", "tag": "dark" } },
    "secondaryOutcomes": [{ "id": "ruin_check", "label": "Ruin Risk", "when": "ch.highestChannel == 'dark' && ch.dark.max > res.ruin", "actions": [{ "op": "delta_resource", "target": "self", "resource": "ruin", "expr": "1" }] }]
  },
  "tarot_deck_snippet": {
    "decks": { "major_tarot": { "id": "major_tarot", "label": "Tarot Deck", "autoReshuffleOnEmpty": true, "supportsHand": true, "cards": [{ "id": "fool", "label": "0 — The Fool", "arcana": "major", "value": 0, "tags": ["journey"] }] } }
  }
}
```

### 4.10 Adult / Ero-Trap Dungeon, Bondage, Cursed Gear & Intimacy Recipes

#### A. Ero-Trap Dungeon / *Kinky Dungeon* Pattern (Restraints, Locks, Layer Occlusion & Durability)

```json
{
  "extends": "dnd55_srd",
  "disabledModules": ["deathSaves"],
  "conditions": {
    "refractory_stun": { "key": "refractory_stun", "label": "Refractory Stun", "blocksCapabilities": ["movement", "item_use"] },
    "armor_shredded": { "key": "armor_shredded", "label": "Armor Shredded", "statMods": { "ac": -3 } }
  },
  "resources": [
    { "key": "stamina", "label": "Stamina", "kind": "pool", "direction": "deplete", "min": 0, "maxExpr": "100", "startExpr": "max" },
    { "key": "willpower", "label": "Willpower", "kind": "pool", "direction": "deplete", "min": 0, "maxExpr": "100", "startExpr": "max" },
    {
      "key": "arousal", "label": "Arousal", "kind": "pool", "direction": "accumulate", "min": 0, "maxExpr": "100", "startExpr": "0",
      "onMaxCycle": {
        "resistCheckId": "overstimulation_save",
        "resistDcExpr": "12 + actor.res.climax_count * 2",
        "resetToExpr": "25",
        "cycleCounterKey": "climax_count",
        "incomingMultPerCycle": 0.15,
        "actions": [
          { "op": "delta_resource", "target": "self", "resource": "stamina", "expr": "-20", "sourceTag": "climax" },
          { "op": "apply_condition", "target": "self", "key": "refractory_stun", "durationExpr": "1", "unit": "turns" }
        ]
      }
    }
  ],
  "tracks": [
    { "key": "corruption", "label": "Corruption", "style": "progress", "scope": "actor", "boxes": 10, "ticksPerBox": 4 }
  ],
  "resolution": {
    "defeatConditions": [
      {
        "id": "captured", "label": "Captured & Bound", "priority": 100,
        "when": "res.stamina <= 0 && hasCapability('hands') == false",
        "actions": [{ "op": "prime_cue", "textExpr": "'DEFEAT (Capture): Exhausted while bound — route scene to prison/captive recovery.'" }]
      }
    ]
  },
  "equipment": {
    "layers": [
      { "id": "under", "order": 1, "occludesLower": false },
      { "id": "clothing", "order": 2, "occludesLower": true },
      { "id": "restraint_inner", "order": 3, "occludesLower": true },
      { "id": "restraint_outer", "order": 4, "occludesLower": true }
    ],
    "defaultWearModel": {
      "kind": "by_damage_type",
      "max": 100,
      "byDamageType": { "acid": 100, "slash": 100, "blunt": 100, "snag": 100 },
      "degradationBands": [
        { "maxPct": 50, "label": "Tattered", "statMods": { "ac": -1 } },
        { "maxPct": 0, "label": "Shredded", "statMods": { "ac": -3 }, "applyCondition": "armor_shredded" }
      ]
    }
  },
  "restraints": {
    "enforceOuterLayerOcclusion": true,
    "defaultStruggleCheckId": "escape_struggle",
    "defaultPickCheckId": "lockpick_check",
    "restraints": {
      "crystal_armbinder": {
        "zones": ["arms", "wrists"],
        "layerId": "restraint_outer",
        "tightness": 3,
        "maxTightness": 5,
        "wear": 80,
        "cutResistant": true,
        "blocksCapabilities": ["hands", "somatic", "item_use"],
        "lock": {
          "lockType": "crystal",
          "keyTags": ["magic_key"],
          "pickable": true,
          "pickCheckId": "lockpick_check",
          "pickDcExpr": "16",
          "requiresCapabilities": ["hands"],
          "requiresExpr": "res.arousal < 25",
          "escapeRateMult": 0.7
        },
        "escapeMethods": [
          { "method": "struggle", "checkId": "escape_struggle", "dcExpr": "14 + item.tightness", "costResource": "stamina", "costExpr": "10", "progressExpr": "20", "onFail": [{ "op": "delta_resource", "target": "self", "resource": "arousal", "expr": "8", "sourceTag": "struggle" }] },
          { "method": "ally_rescue", "checkId": "lockpick_check", "dcExpr": "13", "requiresToolTag": "binding_shears" }
        ]
      }
    }
  }
}
```

#### B. Cursed Gear Pattern (Hidden Binding Curse & Multi-Path Removal)

```json
{
  "cursed_collar_example": {
    "bindOnEquip": true,
    "hiddenUntilEquipped": true,
    "preventsSlotReplace": true,
    "blocksRestRecovery": true,
    "removalMode": "any",
    "removalRules": [
      { "kind": "spell", "tagOrExpr": "remove_curse" },
      { "kind": "quota", "tagOrExpr": "trackValue('obedience_quota') >= 10" },
      { "kind": "actor_command", "tagOrExpr": "hasEdge('keyholder', source.id, self.id)" }
    ],
    "tickIntervalExpr": "10",
    "onTick": [
      { "op": "delta_resource", "target": "self", "resource": "arousal", "expr": "5", "sourceTag": "curse_tick" }
    ],
    "onEquip": [
      { "op": "prime_cue", "textExpr": "'CURSE REVEALED: The collar snaps shut and refuses removal until lifted.'" }
    ]
  }
}
```

#### C. Tabletop Sex & Intimacy Mechanics (Crunchy + Narrative PbtA)

```json
{
  "crunchy_and_pbta_intimacy": {
    "safetyOverride": {
      "command": "/safeword",
      "fadeToBlackOnTrigger": true,
      "actions": [
        { "op": "remove_restraint", "target": "self", "zoneOrKey": "*", "force": true },
        { "op": "delta_resource", "target": "self", "resource": "arousal", "expr": "-999", "sourceTag": "safeword" },
        { "op": "prime_cue", "textExpr": "'SAFE WORD invoked: pause/fade scene and clear restraint/tension states.'" }
      ]
    },
    "relationships": {
      "edgeTypes": [
        { "key": "strings", "label": "Strings (Leverage)", "directed": true, "allowMutual": true, "allowMultipleSources": true, "weighted": true, "minValue": 0, "defaultValue": 0, "spendable": true, "hooks": [] },
        { "key": "keyholder", "label": "Keyholder", "directed": true, "allowMutual": false, "allowMultipleSources": false, "hooks": [] }
      ]
    },
    "hooks": [
      {
        "id": "aw_battlebabe_sex_move",
        "trigger": "onIntimacy",
        "when": "hasTrait('battlebabe_guard')",
        "actions": [
          { "op": "cancel_partner_hook", "scope": "onIntimacy" },
          { "op": "delta_edge", "edgeType": "strings", "from": "self", "to": "partner", "expr": "1" }
        ]
      }
    ]
  }
}
```

### 4.11 Heavy Simulationist Crunch: Skills, Anatomy, 10k Sharded Tables & Micro-Simulators

#### A. Multi-Attribute Skills, Learning Curves, Two-Tier Armor Hit Bands & Multi-Pass Initiative

```json
{
  "resolution": {
    "roundScales": {
      "combat": { "label": "Tactical Combat", "secondsPerRound": 3 },
      "warfare": { "label": "Mass Warfare", "secondsPerRound": 1800 }
    },
    "defaultRoundScale": "combat",
    "initiativeSource": {
      "mode": "roll",
      "checkId": "init_roll",
      "passesPerRoundExpr": "max(1, derived.attacksPerRound)",
      "passSpacingExpr": "equippedProp('main_hand', 'deliveryPenalty', 0)"
    },
    "checks": {
      "melee_two_tier": {
        "id": "melee_two_tier",
        "label": "Two-Tier Armor Attack",
        "mode": "target_number",
        "durationSecondsExpr": "1.5",
        "channels": { "main": { "diceExpr": "1d100" } },
        "totalExpr": "ch.main.sum + skillMod(choice.skill)",
        "attackHitBands": {
          "baseDefenseExpr": "defender.derived.baseCa",
          "totalDefenseExpr": "defender.derived.totalCa",
          "onArmorOnlyHit": [
            { "op": "damage_item", "target": "defender", "slotOrItem": "chest", "expr": "choice.weaponDmg", "damageType": "hacking" }
          ]
        }
      }
    }
  },
  "skills": {
    "skills": {
      "swordsmanship": {
        "key": "swordsmanship",
        "label": "Swordsmanship",
        "relatedAttrs": [{ "attr": "STR" }, { "attr": "HEC" }, { "attr": "AGI" }],
        "attrCombine": "avg_trunc",
        "learningCurve": { "initialPenalty": -20, "bypassAtChargenPoints": 5, "decayPerUse": 1, "maxUseDecaysPerDay": 2 },
        "pointCurveExpr": "val < 5 ? 0 : trunc((val - 5) / 2)",
        "prerequisites": [{ "kind": "attr", "key": "STR", "min": 100 }]
      }
    }
  },
  "hooks": [
    {
      "id": "flinch_interrupt",
      "trigger": "onPassStart",
      "when": "actor.flags.roundDmgPct >= 20",
      "actions": [{ "op": "interrupt_remaining_passes", "target": "self" }]
    }
  ]
}
```

#### B. Data-Driven Anatomical Model & Composite Squad Unit

```json
{
  "anatomy": {
    "biometrics": [
      { "key": "height_in", "label": "Height (in)", "rollOrFormulaExpr": "60 + 2d6", "unit": "in", "min": 36, "max": 96 },
      { "key": "weight_lb", "label": "Weight (lb)", "rollOrFormulaExpr": "trunc(biometric('height_in') * 2.4)", "unit": "lb", "min": 40, "max": 400 },
      { "key": "vision", "label": "Vision", "rollOrFormulaExpr": "1d100", "min": 0, "max": 100, "optimalTarget": 50 }
    ],
    "zones": {
      "head": { "key": "head", "label": "Head", "proportionExpr": "0.08", "sizeExpr": "biometric('height_in') * 0.12", "hpExpr": "trunc(res.lp.max * 3 * 0.08)", "vital": true, "adjacentParts": ["neck"] },
      "upper_arm_r": { "key": "upper_arm_r", "label": "Right Upper Arm", "proportionExpr": "0.05", "sizeExpr": "biometric('height_in') * 0.18", "hpExpr": "trunc(res.lp.max * 3 * 0.05)", "distalChildren": ["lower_arm_r", "hand_r"], "carrySide": "right" }
    },
    "garmentFitToleranceDefault": 0.9
  },
  "compositeUnits": {
    "warfare_squad": {
      "key": "warfare_squad",
      "label": "Infantry Squad",
      "memberCountExpr": "10",
      "memberArchetypeKey": "foot_soldier",
      "reducers": { "lp": "sum", "ca": "avg", "drive": "avg", "sprint": "min" },
      "roundScale": "warfare"
    }
  }
}
```

#### C. 10,000-Entry Sharded Mega-Table & Memoized Mishaps

```json
{
  "tables": {
    "spell_mishaps_10k": {
      "id": "spell_mishaps_10k",
      "label": "Arcane Mishap Table (10,000 Entries)",
      "kind": "sharded_table",
      "dice": "1d10000",
      "totalEntries": 10000,
      "shardPrefix": "LitRPG Table: Mishaps [",
      "shardSize": 500,
      "shardFormat": "compact_tsv",
      "memoizeScope": "actor",
      "memoizeKeyExpr": "choice.spellKey + ':' + choice.chantAlteration"
    }
  }
}
```

#### D. Dedicated Physics & Crafting Micro-Simulators (Unified `CheckDef` `mode: 'simulation'`)

```json
{
  "resolution": {
    "checks": {
      "door_bash_physics": {
        "id": "door_bash_physics",
        "label": "Door Bash Impact Physics",
        "mode": "simulation",
        "inputs": [
          { "key": "doorThicknessCm", "label": "Door Thickness (cm)", "kind": "number", "defaultExpr": "5" }
        ],
        "variables": [
          { "key": "newtons", "expr": "biometric('weight_lb') * derived.sprint * 0.046" },
          { "key": "threshold", "expr": "choice.doorThicknessCm * 12" }
        ],
        "outcomes": [
          { "id": "shatter", "label": "Door Shatters", "when": "sim.newtons >= sim.threshold * 1.5", "outputs": { "impact": "sim.newtons" } },
          { "id": "open", "label": "Door Forced Open", "when": "sim.newtons >= sim.threshold", "outputs": { "impact": "sim.newtons" } },
          { "id": "bounce", "label": "Bounces Off", "when": "true", "actions": [{ "op": "delta_resource", "target": "self", "resource": "lp", "expr": "-1d4", "sourceTag": "impact" }] }
        ]
      },
      "blacksmith_crafting": {
        "id": "blacksmith_crafting",
        "label": "Blacksmithing Quality/Time Curve",
        "mode": "simulation",
        "inputs": [
          { "key": "timePct", "label": "Time Invested (%)", "kind": "number", "defaultExpr": "100" },
          { "key": "toolQualityPct", "label": "Tool Quality (%)", "kind": "number", "defaultExpr": "100" }
        ],
        "variables": [
          { "key": "effectiveTimePct", "expr": "trunc(choice.timePct * (choice.toolQualityPct / 100))" },
          { "key": "qualityPct", "expr": "clamp(trunc(lookup1d('crafting_curve', sim.effectiveTimePct, 'quality') + skillMod('smithing')), 10, 200)" }
        ],
        "outcomes": [
          {
            "id": "masterwork",
            "label": "Masterwork",
            "when": "sim.qualityPct >= 130",
            "itemMutations": [
              { "prop": "qualityPct", "expr": "sim.qualityPct" },
              { "prop": "damageMult", "expr": "1.2" },
              { "prop": "durability", "expr": "trunc(item.durability * 1.5)" }
            ]
          },
          {
            "id": "standard",
            "label": "Standard Craft",
            "when": "true",
            "itemMutations": [{ "prop": "qualityPct", "expr": "sim.qualityPct" }]
          }
        ]
      }
    }
  }
}
```

### 4.12 Declarative UI, Quick Actions, Narrative Exposure & Budgeted Context (`v1.5`)

```json
{
  "attributes": [
    {
      "key": "STR", "label": "Strength", "min": 1, "max": 30, "defaultValue": 10,
      "modExpr": "floor((val - 10) / 2)",
      "benchmarks": [
        { "max": 7, "prose": "frail and easily overpowered" },
        { "max": 13, "prose": "average adult strength" },
        { "max": 17, "prose": "powerfully built" },
        { "max": 30, "prose": "superhumanly strong" }
      ]
    }
  ],
  "resources": [
    {
      "key": "arousal", "label": "Arousal", "kind": "pool", "direction": "accumulate",
      "min": 0, "maxExpr": "100", "startExpr": "0",
      "stateBands": [
        { "min": 40, "max": 69, "anCue": "Flushed and distracted; breath catching under stress.", "priority": 70 },
        { "min": 70, "max": 99, "anCue": "Trembling on the edge of overwhelm; focus severely strained.", "priority": 90 }
      ]
    }
  ],
  "conditions": {
    "crystal_bind": {
      "key": "crystal_bind", "label": "Crystal Armbinder",
      "blocksCapabilities": ["hands", "somatic", "item_use"],
      "narrative": { "exposeTo": "an", "proseCue": "Arms locked tightly behind back in a crystal armbinder; cannot use hands or gesture.", "priority": 95 }
    }
  },
  "relationships": {
    "edgeTypes": [
      {
        "key": "strings", "label": "Strings", "directed": true, "allowMutual": true, "allowMultipleSources": true,
        "weighted": true, "minValue": 0, "defaultValue": 0, "spendable": true,
        "proseTemplate": "{{from}} holds {{value}} Strings of leverage over {{to}}.",
        "hooks": []
      }
    ]
  },
  "decks": {
    "oracle_tarot": {
      "id": "oracle_tarot", "label": "Oracle Tarot", "autoReshuffleOnEmpty": true, "supportsHand": true,
      "cards": [
        { "id": "tower", "label": "XVI — The Tower", "arcana": "major", "proseCue": "Sudden upheaval shatters false security.", "reversedCue": "A narrowly averted disaster or lingering dread." }
      ]
    }
  },
  "safetyOverride": {
    "command": "/safeword",
    "lines": ["Example hard boundary never depicted in prose"],
    "veils": ["Example fade-to-black topic"],
    "fadeToBlackOnTrigger": true
  },
  "ui": {
    "hudSections": [
      { "id": "res", "label": "Vitals", "kind": "resources", "keys": ["stamina", "willpower", "arousal"] },
      { "id": "restraints", "label": "Restraints", "kind": "restraints", "onlyWhenNonDefault": true },
      { "id": "zones", "label": "Body Zones", "kind": "body_zones", "onlyWhenNonDefault": true }
    ],
    "quickActions": [
      { "id": "struggle", "label": "Struggle", "command": "/struggle", "targetKind": "check", "targetId": "escape_struggle", "when": "!hasCapability('hands')" },
      { "id": "bash", "label": "Bash Door", "command": "/bash", "targetKind": "check", "targetId": "door_bash_physics" },
      { "id": "safeword", "label": "Safe Word", "command": "/safeword", "targetKind": "safety", "targetId": "safetyOverride" }
    ]
  },
  "context": {
    "boxPrefix": "[System:",
    "genreCue": "Perilous adult fantasy trap-labyrinth focusing on composure, resource drain, and clever escapes.",
    "maxAnChars": 1200,
    "maxMemoryChars": 1800,
    "compactBodyAndRestraints": true,
    "anLines": [
      { "label": "Stamina", "expr": "res.stamina + '/' + res.stamina.max", "priority": 100 },
      { "label": "Arousal", "expr": "res.arousal + '/' + res.arousal.max", "when": "res.arousal > 0", "priority": 90 }
    ],
    "memoryLines": [
      { "label": "Corruption", "expr": "trackValue('corruption') + '/' + trackMax('corruption')", "priority": 80 }
    ]
  },
  "observer": {
    "trackedResources": ["stamina", "willpower", "arousal"],
    "maxExtraJsonFields": 6,
    "extraJsonFields": {},
    "promptRules": ["Only report numeric deltas; never narrate system boxes."],
    "doIntentCategories": []
  }
}
```

---

## 5. Explicit Out-of-Scope Boundaries

These 6 categories remain outside the scope of a solo NovelAI text-RPG script interpreter by medium constraint (not schema limitation):

1. **Physical Dexterity & Tactile Props:** *Dread* (Jenga balance), *Ten Candles* (burning tea-lights), flicking games, spatial domino placement.
2. **True 2D Hex / Square Tactical Miniatures Geometry:** *Lancer*, *D&D 4e*, *Draw Steel*, chess-grid SRPGs requiring exact coordinates, AoE cone/line templates, flanking geometry, and collision knockback (use abstract Zones or Room Graphs instead).
3. **Simultaneous Blind Scripting & Hidden-Info PvP:** *Burning Wheel*'s *Fight!* / *Duel of Wits* face-down volley scripting, hidden-role social deduction, multi-player secret hands.
4. **Multi-Human GM-Swapping & Real-Time Wall-Clock Stopwatches:** *Alice is Missing* (90-min live group texting), *Maid RPG* GM-swapping / physical table stunts / 10-minute real-time player lockouts (bind durations to turns or `world_time_handler` game-minutes instead).
5. **Deterministic Arbitration of Purely Semantic / Creative Qualities:** *Wushu* (counting creative prose details), *Fate Aspect* fictional permission (numbers are automated; deciding whether an aspect applies belongs to user/LLM), *Maid RPG* *"GM judges whether the retort was funny enough"*, or unbounded reality-rewriting *Session Orders* (always handled via `{ op: 'prime_cue' }`).
6. **IRL Physical / Couples Intimacy Games:** Systems designed to escalate from tabletop prompts into real-world physical or sexual activity between players (e.g., *Lewd Dungeon Adventures*'s IRL couples triggers). All supported 18+ mechanics operate strictly inside the fictional character state machine.

---

## 6. Clean-Slate `naiscript-1.0` UI Architecture & Mockups

This section designs the **new interpreter UI from scratch**, ignoring any legacy D&D-specific layout. Every surface, widget, and interaction pattern maps strictly to verified **`naiscript-1.0` UI API** capabilities.

### 6.1 Verified `naiscript-1.0` API Constraints & Workarounds

The NovelAI script runtime exposes **2 persistent surfaces** (`sidebarPanel` ~280–340 px wide and `scriptPanel` compact horizontal bottom bar) plus ephemeral `api.v1.ui.toast(msg, { type })`, updated by sending the full declarative node tree to `api.v1.ui.update(extensions)`.

**Verified widget set (11 primitives):**
`sidebarPanel`, `scriptPanel`, `column`, `row`, `container`, `collapsibleSection`, `text`, `button`, `textInput`, `multilineTextInput`, `checkboxInput`, `sliderInput`.

| Hard API Limitation | Clean-Slate Interpreter Workaround |
| --- | --- |
| **No modals, popovers, or tooltips** | **Pinned Decision Banner** rendered at the top of both `sidebarPanel` and `scriptPanel` whenever `offer_compel`, `prompt_choice`, `pushRoll`, `post_roll` spend, or `Primed ★` is pending; **two-step armed buttons** (`dangerBtn → dangerArmedBtn`) replace confirmation dialogs. |
| **No native `<select>` dropdowns** | Chip rows (`<= 5` options), cycling **`‹ Choice ›` steppers** (`6+` options), or single-open inline `collapsibleSection` picker drawers. |
| **No SVG, Canvas, CSS Grid, or `<progress>`** | Nested flex `container` percentage bars (resource, wear, encumbrance, context budget), clickable Unicode pip strips (`●●●●○○ 4/6`), toggle box chips (`[✓1][ 2 ][ 3 ]`), and indented layer/zone text rows. |
| **Full-tree `api.v1.ui.update` inside `memoryLimit: 8` MB** | `uiUpdating` / `uiUpdateQueued` coalescer, **active-tab-only rendering** (~40–110 nodes per update), and paginated/filtered lists capped by `ui.nodeBudget.maxVisibleListRows` (default `12`) so 10,000-entry tables and large catalogs never stall the UI. |
| **Narrow sidebar (~280–340 px)** | Max **5 adaptive tabs** with single-word labels; no wide multi-column tables; put concise status strips on `scriptPanel` and detailed controls inside `collapsibleSection` drawers. |

```mermaid
flowchart LR
  M["CompiledRuleset + ActorRuntimeState"] --> P["renderSidebarPanel() (active tab only)"]
  M --> B["renderBottomBar() (scriptPanel)"]
  P --> C["Coalesced api.v1.ui.update()"]
  B --> C
  C --> T["api.v1.ui.toast() (feedback)"]
```

### 6.2 Clean-Slate 5-Tab Sidebar & Adaptive Bottom Bar

Every tab shares a compact **persistent 3-line header**:
- Line 1: Ruleset/panel title (`ui.panelTitle`), optional **`‹ Actor ›` switcher** (auto-shown for multi-actor rosters), and WTH/Cast link dots (`● WTH · ● Cast` or `○ Standalone`).
- Line 2: **Adaptive 5-tab strip** (`Play | Roll | Sheet | Body | System`). `Body` auto-relabels to `Gear` when a ruleset has no `anatomy`/`restraints`, and auto-hides if none of equipment, anatomy, restraints, or inventory are present.
- Line 3 (conditional): **Pinned Decision / Primed Banner** (floats above tab body until resolved or cleared).

| Tab | Primary Purpose | Key Manifest Drivers |
| --- | --- | --- |
| **`Play`** | Live session HUD: vitals, active constraints, tracks/clocks, card hand, active encounter/pass queue, and compact event log (`<= 3` lines). | `resources`, `stateBands`, `conditions`, `restraints`, `tracks`, `decks`, `initiativeSource` |
| **`Roll`** | Universal Resolution Workbench for **all** `CheckDef` modes (`target_number`, `opposed`, `chained`, `multi_axis`, `deck_draw`, `simulation`), plus collapsible `Tables (10k) & Decks` roller. | `resolution.checks`, `spendActions`, `pushRoll`, `tables`, `decks` |
| **`Sheet`** | Character identity: Attributes + `benchmarks[]` prose anchors, Multi-Attr Skills + Learning Curve (`LC`), Archetypes (independent levels) / Roles / Traits (`triggerCheck`), weighted Relationships (`inScene` edges), and Stage info. | `attributes`, `skills`, `collections`, `roles`, `relationships`, `stage` |
| **`Body` / `Gear`** | Outer→Inner **layered Equipment & Restraints stack** (with occlusion & lock badges + inline escape buttons), sparse **Body Zone HP tree** (vital/distal badges), encumbrance tier bar, multi-denomination currency, and containers. | `equipment.layers`, `defaultWearModel`, `restraints`, `anatomy.zones`, `inventoryBudget`, `denominations` |
| **`System`** | Pre-Flight Validator status & diagnostics, `‹ Undo` snapshot button, **Safety Override (`/safeword` + Lines/Veils)**, AN/Memory **char-budget bars**, Observer mode toggle (`Confirm / Auto / Off`), Companion Sync, and raw `/command` input. | `Pre-Flight`, `safetyOverride`, `context.maxAnChars`/`maxMemoryChars`, `observer`, `companionSync` |

The **`scriptPanel` Bottom Action Bar** stays pinned below the editor in 2 compact rows:
- **Row 1:** Dense vitals/state strip (`ui.bottomBar.summaryExprs`), current round/pass or `Exploration`, and any active `Primed ★` / Decision status with `[Clear]`.
- **Row 2:** Context-filtered **`ui.quickActions[]`** buttons (recomputed from each action's `when` expression) plus a compact inline `/cmd` `textInput` and `[Go]`.

### 6.3 Wireframe Mockups

#### Mockup 1 — `Play` Tab (~300 px Sidebar, Ero-Trap Dungeon State)

```text
┌──────────────────────────────────────┐
│ Velvet Labyrinth      ● WTH  ● Cast  │
│ ‹ Lyra (PC) ›        [Undo] [● Safe] │
│ [Play][Roll][Sheet][Body][System]    │
├──────────────────────────────────────┤
│ ┌─ ★ DECISION REQUIRED ────────────┐ │
│ │ GM Intrusion: Alarm draws near.  │ │
│ │ [Accept +1 XP]     [Refuse -1]   │ │
│ └──────────────────────────────────┘ │
│ ┌─ VITALS ─────────────────────────┐ │
│ │ Stamina   ████████░░  78 / 100   │ │
│ │ Willpower ██████░░░░  60 / 100   │ │
│ │ Arousal   ███████░░░  72 / 100   │ │
│ │ ⚠ Trembling on edge of overwhelm │ │
│ └──────────────────────────────────┘ │
│ ┌─ ACTIVE CONSTRAINTS (AN) ────────┐ │
│ │ 🔒 Crystal Armbinder (arms/wrist)│ │
│ │    Blocks: hands, somatic, items │ │
│ │ ✦ Refractory Stun (1t) [move]    │ │
│ └──────────────────────────────────┘ │
│ ┌─ TRACKS & CLOCKS ────────────────┐ │
│ │ Corruption  ■■■□□□□□□□  3.2 / 10 │ │
│ │ Alert Clock ●●●●○○  4/6  [+][-]  │ │
│ └──────────────────────────────────┘ │
│ ▸ Encounter (Rd 2 · Pass 1/2)        │
│ ▸ Recent Log (3)                     │
│   • Failed Struggle (+8 Arousal)     │
│   • Tunic degraded → Tattered (-1AC) │
│   • Primed: "Hands bound; cannot…"   │
└──────────────────────────────────────┘
```

#### Mockup 2 — `Roll` Tab (~300 px Sidebar, Universal Resolution Workbench)

```text
┌──────────────────────────────────────┐
│ [Play][Roll][Sheet][Body][System]    │
├──────────────────────────────────────┤
│ CHECK                                │
│ [Struggle][Attack][Skill][Sim:Bash]  │
│                                      │
│ INPUTS (generated from inputs[])     │
│ Attr / Skill   ‹ Escape Artistry ›   │
│ Restraint      ‹ Crystal Armbinder › │
│ Target DC      [  17  ]   [-1] [+1]  │
│                                      │
│ ROLL MODE & PRE-ROLL SPEND           │
│ [Norm][Adv][Dis]  [Spend: +1d6 WP]   │
│ ┌──────────────────────────────────┐ │
│ │         [ ROLL CHECK ]           │ │
│ └──────────────────────────────────┘ │
│                                      │
│ ┌─ RESULT: PARTIAL / COMPLICATION ─┐ │
│ │ ch.trait: [5]  ch.dark: [6!]     │ │
│ │ Total: 14 vs DC 17  (−3 margin)  │ │
│ │ ✦ Secondary: Doubles Match!      │ │
│ │ [Push Roll] [Spend Luck (-3)]    │ │
│ └──────────────────────────────────┘ │
│                                      │
│ ▾ Tables (10k) & Decks               │
│   Table: ‹ Arcane Mishaps (10k) ›    │
│   [Roll 1d10000]  Memo: actor-scoped │
│   Deck:  ‹ Oracle Tarot (54) ›       │
│   [Draw] [Shuffle]  Hand: [XVI Tower]│
└──────────────────────────────────────┘
```

#### Mockup 3 — `Body` Tab (~300 px Sidebar, Layered Restraints & Body Zones)

```text
┌──────────────────────────────────────┐
│ [Play][Roll][Sheet][Body][System]    │
├──────────────────────────────────────┤
│ LAYERED EQUIPMENT (Outer → Inner)    │
│ L4 🔒 Crystal Armbinder  (occludes!) │
│    Wear ████████░░ 80/80 · 🔒Crystal │
│    [Struggle] [Pick] [Ally] [Tight+] │
│ L3 ─ (restraint_inner empty)         │
│ L2 ▓ Velvet Tunic        (occluded)  │
│    Wear ████░░░░░░ 42/100 · Tattered │
│    [Repair]  (blocked by L4 outer)   │
│ L1 ○ Silk Underlayer     (intact)    │
│                                      │
│ ▾ Body Zones (damaged / vital)       │
│   ● Head (vital)      18/18 HP       │
│   ⚠ Upper Arm (R)      4/12 HP       │
│     ↳ distal: Forearm, Hand (weak)   │
│   [Show all undamaged zones (15)]    │
│                                      │
│ ▾ Load, Currency & Containers        │
│   Load: Light (95% AGI, 75% Sprint)  │
│   Coin: 2 gp · 14 sp · 8 cp (0.1 lb) │
│   Pack: 14/20 lb · 3/6 slots         │
└──────────────────────────────────────┘
```

#### Mockup 4 — `Sheet` & `System` Tabs (~300 px Sidebar Each)

```text
┌── SHEET TAB ─────────────────────────┐  ┌── SYSTEM TAB ────────────────────────┐
│ [Play][Roll][Sheet][Body][System]    │  │ [Play][Roll][Sheet][Body][System]    │
│                                      │  │                                      │
│ IDENTITY                             │  │ RULESET MANIFEST                     │
│ Lyra · Shrine Maiden 3 / Scout 1     │  │ velvet_labyrinth v1.5 (extends dnd55)│
│ Role: Delver   Species: Kitsune      │  │ ✓ Valid · 0 errors · 14 ASTs cached  │
│                                      │  │ [Reload Lorebook]  [‹ Undo (24/30)]  │
│ ATTRIBUTES                           │  │                                      │
│ STR 14 (+2)  powerfully built        │  │ SAFETY OVERRIDE                      │
│ DEX 16 (+3)  catlike agility         │  │ Lines: 2 active  ·  Veils: 1 active  │
│ WIS 13 (+1)  sharp instincts         │  │ [ ⚠ INVOKE /safeword (click twice) ] │
│                                      │  │                                      │
│ ▾ Skills (LC = Learning Curve)       │  │ CONTEXT BUDGETS (Storyteller)        │
│   Escape Art.  +4 (LC: 0)  [Roll]    │  │ AN     ████████░░  940 / 1200 ch     │
│   Trapcraft    +1 (LC: -4) [Roll]    │  │ Memory ██████░░░░ 1120 / 1800 ch     │
│                                      │  │ [x] Compact damaged/bound only       │
│ ▾ Traits & Relationships (inScene)   │  │                                      │
│   • Impulsive (-10 pts) [Test SC 12] │  │ OBSERVER (glm-4-6)                   │
│   • Strings → Sera: 2   [Spend 1]    │  │ Mode: [Confirm] [Auto] [Off]         │
│   • Keyholder: Warden (holds 🔒)     │  │ Sync: [x] WTH Time  [x] Cast Party   │
└──────────────────────────────────────┘  └──────────────────────────────────────┘
```

#### Mockup 5 — Adaptive `scriptPanel` Bottom Action Bar (3 Rulesets)

```text
── D&D 5.5 Combat ─────────────────────────────────────────────────────────────
│ Lyra HP 34/42 (+6 tmp) · MP 3/4 · AC 16  |  Rd 2: Lyra (Init 17)             │
│ [Attack] [Cast] [Dash] [End Turn]  │ /cmd [____________________] [Go]        │
───────────────────────────────────────────────────────────────────────────────

── Ero-Trap Dungeon (while bound, hands blocked) ──────────────────────────────
│ Lyra STA 78 · WP 60 · ARO 72 ⚠ · 🔒 Arms  |  ★ Primed — Press Send  [Clear]  │
│ [Struggle] [Steady Breath] [Ally Rescue] [Safe Word] │ /cmd [________] [Go]  │
───────────────────────────────────────────────────────────────────────────────

── Blades in the Dark / Call of Cthulhu ───────────────────────────────────────
│ Sera SAN 44/65 · Luck 52 · Load: 3/5  |  Alert Clock ●●●●○○ 4/6              │
│ [Action Roll] [Push Roll] [Spend Luck] [Draw Oracle] │ /cmd [________] [Go]  │
───────────────────────────────────────────────────────────────────────────────
```

### 6.4 Widget-to-Schema Mapping Summary

| Manifest Primitive | `naiscript-1.0` Widget Pattern | Max Nodes / Item |
| --- | --- | --- |
| `ResourceDef` pool | `row` (`text` label + flex bar `container` + `text` `cur/max`) + optional `stateBands` callout | ~5 nodes |
| `TrackDef` (`clock`) | `row` (`text` + Unicode `●●●●○○` pip `text` + `[+]`/`[-]` `button`s) | ~4 nodes |
| `TrackDef` (`progress`) | `row` (`text` + `■■■□□□□□□□` progress bar + optional `[Roll Progress]` `button`) | ~4 nodes |
| `TrackDef` (`discrete_boxes`) | `row` of toggle `button` chips (`[✓1][ 2 ][ 3 ]`) + consequence slot `text` lines | ~5–8 nodes |
| `BodyZoneDef` (sparse) | Indented `text` + mini wear/HP `container` bar (undamaged hidden unless expanded) | ~3 nodes |
| `RestraintDef` + `LockDef` | `container` card: layer/lock header + wear bar + inline `escapeMethods` `button` row | ~7–9 nodes |
| `DeckDef` hand | `row` of card `button` chips (clicking reveals `proseCue`/`reversedCue` inline) | ~2 + N cards |
| `TableDef` (`sharded_table`) | Single `‹ Table ›` stepper + `[Roll]` `button` + last rolled result `container` (zero list bloat) | ~6 nodes |
| `offer_compel` / `prompt_choice` | Pinned `container` Decision Banner with action `button`s | ~4–6 nodes |
