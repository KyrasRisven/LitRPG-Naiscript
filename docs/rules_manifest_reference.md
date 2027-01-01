# Rules Manifest Reference

> **Schema Version:** `26`
> **Schema Fingerprint:** `42ce73bcceaadda6`
> **Source of Truth:** `src/core/types.ts`, `src/core/limits.ts`, `src/core/appearanceSlots.ts`, `src/engine/hooks.ts`, `src/engine/chargen.ts`, `src/expr/evaluator.ts`, `src/manifest/validator.ts`
> **Last Synced Interpreter:** `v0.1.49`

This file is the canonical, machine-checked reference for every rule type, accepted value, property, key, appearance slot, hook op/trigger, chargen step kind, expression helper, and runtime status supported by the LitRPG-Naiscript TTRPG Interpreter.

**Lorebook Storage Contract**
- Marker: `##<!-- LITRPG_LB_RULESET_MANIFEST -->`
- Overlay Marker (optional user homebrew additions, same category, `enabled: false`): `##<!-- LITRPG_LB_RULESET_OVERLAY -->` (`RulesetOverlay` — `overlaySchemaVersion`, `targetRulesetId`, `updatedAt`, `items`, `facilities`, `powers`, `conditions`, `restraints`, `tableAdditions`, `meta`; strictly additive, never overrides stock base keys)
- Payload delimiters: `<!-- LITRPG_DATA_START -->` … `<!-- LITRPG_DATA_END -->` (JSON object conforming to `RulesetManifest` or `RulesetOverlay`).
- Recommended `enabled`: `false` (loaded on demand by category, never injected into story context).
- Category isolation: keep each ruleset's manifest and paired content entries in a single Lorebook category.
- Inheritance: `extends` deep-merges selected maps/arrays by key/id (see `src/manifest/merge.ts`; note some sections currently overwrite wholesale).
- Status legend: **Active** (wired end-to-end), **Partial** (some sub-properties unused or unpersisted), **Declared-Only** (parsed/typed in `src/core/types.ts` but not executed at runtime).

---

## 1. Top-Level `RulesetManifest` Properties

| Key | Req | Type | Default / Accepted Values | Status |
| --- | --- | --- | --- | --- |
| `schemaVersion` | Yes | `number` | Integer `1..MANIFEST_SCHEMA_VERSION` (current `3`; `1..2` accepted with deprecation warning) | Active |
| `extends` | No | `string` | Base manifest ID to merge onto | Partial |
| `id` | Yes | `string` | Unique ruleset ID (e.g. `dnd55_srd`, `maid_rpg`) | Active |
| `name` | Yes | `string` | Display name | Active |
| `version` | Yes | `string` | Semver `MAJOR.MINOR.PATCH` | Active |
| `description` | Yes | `string` | Short description | Active |
| `lorebookModeDefault` | Yes | `'merge' \| 'overwrite'` | Default lorebook loading mode | Active |
| `modules` | No | `Partial<Record<string, boolean>>` | Module enable/disable map (merged on `extends`; gates UI & engine features via `compiled.featureFlags`) | Active |
| `attributes` | Yes | `AttributeDef[]` | Core character attributes | Active |
| `skills` | No | `SkillSystemDef` | Multi-attribute skill subsystem | Partial |
| `conditions` | No | `Record<string, ConditionDef>` | Condition catalog | Partial |
| `derivedStats` | Yes | `DerivedStatDef[]` | Formula-driven stats (topologically sorted) | Active |
| `resources` | Yes | `ResourceDef[]` | Pools, currencies, counters, tag lists | Active |
| `tracks` | No | `TrackDef[]` | Clocks, progress tracks, discrete boxes | Partial |
| `progression` | No | `ProgressionDef` | Leveling / XP / point-buy config | Partial |
| `resolution` | Yes | `ResolutionDef` | Checks, initiative, hit locations, defeats | Active |
| `spendActions` | Yes | `SpendActionDef[]` | Resource-spend actions | Active |
| `roles` | Yes | `Record<string, RoleDef>` | Role templates (e.g. `maid`, `master`, `pc`) | Active |
| `classes` | No | `Record<string, ClassDef>` | Class / archetype templates | Active |
| `items` | No | `Record<string, ItemDef>` | Equipment, costumes, consumables, tools | Active |
| `facilities` | No | `Record<string, FacilityDef>` | Stage / mansion / dungeon facilities | Active |
| `powers` | No | `Record<string, PowerDef>` | Character powers / special abilities (extends `ItemDef` with `disabledWhen`, `powerCategory`) | Active |
| `collections` | Yes | `CollectionsDef` | Archetype/trait collection rules | Partial |
| `chargen` | Yes | `ChargenStepDef[]` | Ordered character creation wizard steps | Active |
| `equipment` | Yes | `EquipmentDef` | Slot groups, layers, wear model | Active |
| `anatomy` | No | `AnatomyModelDef` | Biometrics & body-zone graph | Partial |
| `restraints` | No | `RestraintSystemDef` | Restraint & lock catalog | Partial |
| `inventoryBudget` | No | `InventoryBudgetDef` | Slot/weight encumbrance rules | Declared-Only (not called by host/UI) |
| `compositeUnits` | No | `Record<string, CompositeUnitDef>` | Squad/group reducers | Declared-Only (not called by host/UI) |
| `relationships` | No | `RelationshipDef` | Directed/undirected relationship edges | Partial |
| `tables` | No | `Record<string, TableDef>` | 1D, 2D matrix, and sharded tables | Active |
| `decks` | No | `Record<string, DeckDef>` | Finite card/tarot/oracle decks | Partial |
| `stage` | No | `StageDef` | Mansion / location / dungeon state | Active |
| `sceneModes` | No | `Record<string, SceneModeDef>` | Declarative scene modes (e.g., `combat`, `social`, `intimate`) | Active |
| `defaultSceneMode` | No | `string` | Default mode key from `sceneModes` on store initialization | Active |
| `achievements` | No | `Record<string, AchievementDef>` | Predefined deterministic and AI-evaluated narrative achievements | Active |
| `safetyOverride` | No | `SafetyOverrideDef` | Safe word & lines/veils | Partial |
| `hookGuardrails` | Yes | `{ maxDepth: number; defaultOncePerTx: boolean }` | Recursion guards | Active |
| `hooks` | Yes | `RuleHook[]` | Global lifecycle hooks | Active |
| `companionSync` | Yes | `CompanionSyncDef` | World-time & cast sync flags | Partial |
| `ui` | No | `UiConfigDef` | Tabs, HUD, action groups, roll builder | Active |
| `context` | Yes | `ContextTemplateDef` | Memory & Author's Note templates | Active |
| `observer` | Yes | `ObserverConfigDef` | Post-turn LLM delta classifier | Partial |
| `appearanceConfig` | No | `AppearanceConfigDef` | Declarative appearance lookup flags, transparency & tag suffix config | Active |
| `aiPrompts` | No | `Record<string, AiPromptEntry>` | Per-call AI prompt overrides | Active |
| `aiTurnActions` | No | `AiTurnActionDef[]` | Candidate actions for AI-controlled turns | Active |
| `aiTurnPlanner` | No | `AiTurnPlannerConfigDef` | 3-stage AI turn planner config | Active |
| `contentCreator` | No | `ContentCreatorConfigDef` | Declarative Homebrew Studio templates (`enabled`, `aiDraftEnabled`, `aiDraftModel`, `aiDraftMaxTokens`, `aiDraftTemperature`, `types`) | Active |
| `actorGenerator` | No | `ActorGeneratorConfigDef` | Declarative Actor & NPC Studio compositional scaling axes, level scaling, presets, and AI draft config | Active |
| `characterLorebook` | No | `CharacterLorebookConfigDef` | Per-character Lorebook entry sync (`## ` commented system data + AI-visible prose) across game-defined categories | Active |
| `storyStart` | No | `StoryStartConfigDef` | Declarative Session Zero / Story Start scenarios, auto-roll defaults, and opening-scene prompt templates | Active |

*(Note: `TraitDef` is defined in `src/core/types.ts` and read loosely via `(manifest as any).traits`, though not yet a typed top-level key on `RulesetManifest`.)*

---

## 1.5 Shared Base & Mixin Interfaces

These reusable interfaces eliminate duplication across `RoleDef`, `ClassDef`, `ItemDef`, `FacilityDef`, `ItemModeDef`, `ConditionDef`, `TimedEffectRuntime`, `CheckModifierDef`, `ItemCombatModDef`, `SpendActionDef`, `ItemActiveActionDef`, and `UiConfigDef`.

- **`ProfileFieldDef`:** `key`, `label`, `itemLabels`, `memoryPrefix`, `memorySuffix`, `includeInSummary`, `exposeToMemory` (used by `RoleDef.profileFields` and `UiConfigDef.profileFields`).
- **`AttributeOverrideDef`:** `min`, `max`, `set`, `disable`, `defaultValue`, `modExpr`.
- **`DerivedStatOverrideDef`:** `formulaExpr`, `min`, `max`.
- **`ResourceOverrideDef`:** `maxExpr`, `startExpr`, `label`.
- **`ModifierBundle`:** `statMods`, `statMults`, `attributeOverrides`, `derivedStatOverrides`, `dieMod`, `dieModWhen`, `resultMod`, `rollMods`, `blocksCapabilities`, `sidelined` (extended by `ItemDef`, `ItemModeDef`, `ConditionDef`, `TimedEffectRuntime`).
- **`ActorTemplateBase`:** `key`, `label`, `description`, `attributeOverrides`, `derivedStatOverrides`, `resourceOverrides`, `canSpendActions`, `narrative`, `appearance`, `aiBehaviorHints`, `hooks` (extended by `RoleDef` and `ClassDef`).
- **`CheckModCore`:** `when`, `dieMod`, `dieModExpr`, `resultMod`, `resultModExpr`, `rollMode`, `autoOutcome` (extended by `CheckModifierDef` and `ItemCombatModDef`).
- **`ActionDefBase`:** `id`, `label`, `requiresExpr`, `costResource`, `costExpr`, `actions` (extended by `SpendActionDef` and `ItemActiveActionDef`).

---

## 2. Core Stats, Resources, Tracks & Progression

### `AttributeDef`
| Property | Type | Status / Notes |
| --- | --- | --- |
| `key` | `string` | Active. Internal attribute ID (e.g. `STR`, `Athletics`). |
| `label` | `string` | Active. Display label. |
| `shortLabel` | `string` | Active. Short code in compact memory/HUD. |
| `valueType` | `'number' \| 'die_step'` | Declared-Only. |
| `steps` | `number[]` | Declared-Only (e.g. `[4, 6, 8, 10, 12]`). |
| `min` | `number` | Active. Minimum allowed value. |
| `max` | `number` | Active. Maximum allowed value. |
| `defaultValue` | `number` | Active. Starting value. |
| `modExpr` | `string` | Active. AST expression using `val`, `attr`, `mod`, `actor`. |
| `zeroAutoFail` | `boolean` | Declared-Only. |
| `linkedResourceKey` | `string` | Declared-Only. |
| `benchmarks` | `Array<{ max: number; prose: string }>` | Active. Used in Memory `Aptitudes:` line. |
| `showInHud` | `boolean` | Declared-Only. |

### `DerivedStatDef`
| Property | Type | Status / Notes |
| --- | --- | --- |
| `key` | `string` | Active. Referenced as `derived.<key>`. |
| `label` | `string` | Active. |
| `formulaExpr` | `string` | Active. Topologically sorted; cycles rejected by validator. |
| `overrideHookable` | `boolean` | Declared-Only. |
| `min` | `number` | Active. Optional clamp floor. |
| `max` | `number` | Active. Optional clamp ceiling. |
| `showInHud` | `boolean` | Declared-Only. |

### `ResourceDef`
| Property | Type | Status / Notes |
| --- | --- | --- |
| `key` | `string` | Active. Referenced as `res.<key>`. |
| `label` | `string` | Active. |
| `kind` | `'pool' \| 'currency' \| 'counter' \| 'tag_list'` | Declared-Only. |
| `direction` | `'deplete' \| 'accumulate' \| 'unbounded'` | Active. |
| `min` | `number \| null` | Active. `null` permits negative values. |
| `maxExpr` | `string \| null` | Active. Computed into `resMax.<key>`. |
| `startExpr` | `string` | Active. Evaluated on creation/finalize. |
| `nonStacking` | `boolean` | Declared-Only. |
| `absorptionChain` | `string[]` | Active. Ordered pools absorbing negative deltas. |
| `overflowTo` | `{ targetType: 'resource' \| 'attribute'; key: string; onOverflow?: HookAction[] }` | Partial (`onOverflow` Declared-Only). |
| `denominations` | `Array<{ key: string; label: string; ratioToBase: number; weightPerUnit?: number }>` | Active. |
| `onMaxCycle` | `{ resistCheckId?: string; resistDcExpr?: string; resetToExpr: string; cycleCounterKey?: string; incomingMultPerCycle?: number; actions: HookAction[] }` | Partial (`resetToExpr`, `cycleCounterKey`, `actions` active; `resist*` & `incomingMultPerCycle` Declared-Only). |
| `regenPerHourExpr` | `string` | Active. Applied on world time advance. |
| `tickIntervalExpr` | `string` | Declared-Only. |
| `decayPerMinuteExpr` | `string` | Active. Applied on world time advance. |
| `decayPerTurnExpr` | `string` | Declared-Only. |
| `decayBlockedWhen` | `string` | Active. AST guard suppressing decay. |
| `spendLockedDuringLoss` | `boolean` | Declared-Only. |
| `isDamagePool` | `boolean` | Active. Enables `damagedBy`, `damageTypeImmunities`, `stressTakenMod`/`Mult`, `shields`, and `stressCapExpr`. |
| `onReachMin` | `HookAction[]` | Active. Fired when timed decay brings the resource down to `min`. |
| `showInHud` | `boolean` | Declared-Only. |
| `thresholds` | `Array<{ id: string; priority: number; when: string; actions: HookAction[] }>` | Active. Evaluated descending `priority`. |
| `stateBands` | `Array<{ maxPct?: number; min?: number; max?: number; anCue: string; priority?: number }>` | Active. Injects AN cues. |

### `TrackDef`
| Property | Type | Status / Notes |
| --- | --- | --- |
| `key` | `string` | Active. Stored in `store.tracks[key]`. |
| `label` | `string` | Active. |
| `style` | `'clock' \| 'progress' \| 'discrete_boxes'` | Active. |
| `scope` | `'actor' \| 'stage' \| 'world'` | Partial (only `'stage'` checked during `generateStage`; storage is global `store.tracks`). |
| `segments` | `number` | Active (clocks). |
| `boxes` | `number` | Active (progress). |
| `ticksPerBox` | `number` | Active (progress). |
| `progressCheckId` | `string` | Declared-Only. |
| `boxValues` | `number[]` | Declared-Only. |
| `consequenceSlots` | `Array<{ key: string; label: string; absorb: number; attachesCondition?: string; proseCue?: string }>` | Declared-Only. |
| `stateBands` | `Array<{ maxPct?: number; min?: number; max?: number; anCue: string; priority?: number }>` | Declared-Only (only read on `ResourceDef`). |
| `onFull` | `HookAction[]` | Declared-Only (`tick_track` hook op bypasses `onFull`). |

### `ProgressionDef`
| Property | Type | Status / Notes |
| --- | --- | --- |
| `mode` | `'xp_levels' \| 'metacurrency' \| 'usage_ticks' \| 'point_buy'` | Active (`'xp_levels'`). |
| `levelLabel` | `string` | Active. |
| `xpCurveExpr` | `string` | Declared-Only. |
| `enemyXpExpr` | `string` | Declared-Only. |
| `usageCheckExpr` | `string` | Declared-Only. |
| `usageGainExpr` | `string` | Declared-Only. |
| `startingPoints` | `number` | Declared-Only. |
| `disadvantageCap` | `number` | Declared-Only. |
| `perArchetypeProgression` | `boolean` | Declared-Only. |
| `maxLevelsPerSession` | `number` | Declared-Only. |
| `archetypeXpTriggers` | `Array<{ archetypeKey: string; when: string; xpExpr: string }>` | Partial (`awardArchetypeXp` not wired to host/UI). |
| `raiseAttribute` | `{ resource: string; costExpr: string }` | Active. Used by `/raise <attr>` (vars: `curLevel`, `nextLevel`, `actor`, `attr`, `res`). |
| `onLevelUp` | `HookAction[]` | Declared-Only. |

---

## 3. Resolution, Checks, Hit Locations & Spend Actions

### `ResolutionDef`
| Property | Type | Status / Notes |
| --- | --- | --- |
| `defaultCheckId` | `string` | Active. |
| `defaultDc` | `number` | Active. Default DC for checks and roll UI. |
| `opposedProfBonusDerivedKey` | `string` | Active. Derived stat key exposed as `profBonus` in AI opposed rolls (default `'pb'`). |
| `roundScales` | `Record<string, { label: string; secondsPerRound: number; narrative?: NarrativeHook }>` | Declared-Only. |
| `defaultRoundScale` | `string` | Active (stored on `store.stage.roundScale`). |
| `initiativeSource` | `{ mode: 'roll' \| 'deck' \| 'fixed' \| 'spotlight' \| 'role_order'; checkId?: string; deckId?: string; roleOrder?: string[]; passesPerRoundExpr?: string; passSpacingExpr?: string; advanceMinutesOnRound?: number; autoAdvanceOnGeneration?: boolean; skipTurnWhen?: string }` | Partial (`deck` & `fixed` modes and `deckId` Declared-Only). |
| `checks` | `Record<string, CheckDef>` | Active. |
| `hitLocations` | `Array<string \| BodyZoneDef>` | Active. |
| `hitSeverityBands` | `Array<{ maxPct: number; label: string }>` | Declared-Only. |
| `defeatConditions` | `Array<{ id: string; label: string; priority: number; when: string; actions: HookAction[] }>` | Active. |

### `BodyZoneDef`
| Property | Type | Status / Notes |
| --- | --- | --- |
| `key` | `string` | Active. |
| `label` | `string` | Active. |
| `hitMod` | `number` | Declared-Only. |
| `armorSlot` | `string` | Declared-Only. |
| `dmgMult` | `number` | Declared-Only. |
| `bypassArmor` | `boolean` | Declared-Only. |
| `proportionExpr` | `string` | Declared-Only. |
| `sizeExpr` | `string` | Declared-Only. |
| `hpExpr` | `string` | Active. |
| `vital` | `boolean` | Active. |
| `capMainHpLossToLocation` | `boolean` | Active. |
| `parentKey` | `string` | Declared-Only. |
| `distalChildren` | `string[]` | Active. |
| `adjacentParts` | `string[]` | Declared-Only. |
| `carrySide` | `'left' \| 'right' \| 'center'` | Declared-Only. |
| `wearerFitAttrs` | `string[]` | Declared-Only. |
| `damageTypeArmorKey` | `Record<string, string>` | Declared-Only. |
| `locationResistances` | `Record<string, number>` | Declared-Only. |
| `crippleThresholdExpr` | `string` | Declared-Only. |
| `majorWoundCondition` | `string` | Declared-Only. |
| `crippledCue` | `string` | Active. |
| `narrative` | `NarrativeHook` | Partial (`priority` read). |

### `CheckModifierDef`
| Property | Type | Status / Notes |
| --- | --- | --- |
| `id` | `string` | Active. |
| `when` | `string` | Active. AST guard. |
| `dieMod` | `number` | Active. |
| `resultMod` | `number` | Active. |
| `rollMode` | `'advantage' \| 'disadvantage'` | Active. |
| `autoOutcome` | `{ id: string; label: string; narrativeHint?: string; actions?: HookAction[] }` | Active. |
| `onStartActions` | `HookAction[]` | Active. |
| `onFailActions` | `HookAction[]` | Active. |

### `CheckDef`
Accepted `mode` values: `'target_number'`, `'opposed'`, `'attack_vs_derived'`, `'multi_axis'`, `'deck_draw'`, `'chained'`, `'simulation'`.

| Property | Type | Status / Notes |
| --- | --- | --- |
| `id` | `string` | Active. |
| `label` | `string` | Active. |
| `mode` | union above | Active. |
| `defaultDc` | `number` | Active. Per-check default DC override. |
| `inputs` | `Array<{ key: string; label: string; kind: 'attribute' \| 'skill' \| 'enum' \| 'actor' \| 'item' \| 'hit_location' \| 'number' \| 'string'; options?: string[]; defaultExpr?: string }>` | Active. |
| `channels` | `Record<string, DiceChannelDef>` | Active. |
| `variables` | `Array<{ key: string; expr: string }>` | Active (bound as `sim.*`). |
| `dieMin` | `number` | Declared-Only. |
| `rollModeSupport` | `Array<'normal' \| 'advantage' \| 'disadvantage' \| '2d6kh1' \| 'bonus_penalty'>` | Declared-Only. |
| `allowedAttrs` | `string[]` | Active. |
| `modifiers` | `CheckModifierDef[]` | Active. |
| `postRollPick` | `{ sumCount?: number; effectDieCount?: number; hitchFace?: number }` | Declared-Only. |
| `totalExpr` | `string` | Active. |
| `durationSecondsExpr` | `string` | Declared-Only. |
| `attackHitBands` | `{ baseDefenseExpr: string; totalDefenseExpr: string; onArmorOnlyHit: HookAction[] }` | Active. |
| `axes` | `Record<string, string>` | Active (`multi_axis`). |
| `outcomes` | `Array<{ id: string; label: string; when: string; isFailure?: boolean; resultSummaryExpr?: string; narrativeHint?: string; outputs?: Record<string, string>; itemMutations?: Array<{ prop: string; expr: string }>; actions?: HookAction[] }>` | Partial (`narrativeHint` Declared-Only in `resolution.ts`; `isFailure` and `resultSummaryExpr` Active). |
| `secondaryOutcomes` | `Array<{ id: string; label: string; when: string; narrativeHint?: string; actions: HookAction[] }>` | Active. |
| `pushRoll` | `{ allowedWhen?: string; costExpr?: string; rerollFilterExpr?: string; addChannel?: string; onPush?: HookAction[]; onPushFail?: HookAction[] }` | Declared-Only. |
| `steps` | `ChainedStepDef[]` | Active (`chained`). |
| `sideAggregation` | `'sum' \| 'highest' \| 'individual'` | Declared-Only. |
| `allowVoluntaryConcede` | `boolean` | Declared-Only. |
| `attackerCanSpend` | `boolean` | Active (or referenced by spend UI). |
| `defenderCanSpend` | `boolean` | Declared-Only. |
| `tieOutcome` | `'stalemate' \| 'defender_wins' \| 'attacker_wins'` | Declared-Only. |
| `onWin` | `HookAction[]` | Declared-Only. |
| `onLose` | `HookAction[]` | Declared-Only. |
| `onConcede` | `HookAction[]` | Declared-Only. |

### `DiceChannelDef`
| Property | Type | Status / Notes |
| --- | --- | --- |
| `diceExpr` | `string` | Active. |
| `faces` | `Array<number \| Record<string, number>>` | Active. |
| `keep` | `string` | Declared-Only (encode `khK`/`klK` in `diceExpr`). |
| `tag` | `string` | Declared-Only. |
| `when` | `string` | Active. |

### `ChainedStepDef`
| Property | Type | Status / Notes |
| --- | --- | --- |
| `id` | `string` | Active. |
| `label` | `string` | Active. |
| `checkId` | `string` | Active. |
| `when` | `string` | Declared-Only. |
| `onPass` | `'continue' \| 'stop' \| HookAction[]` | Partial (array form Declared-Only). |
| `onFail` | `'continue' \| 'stop' \| HookAction[]` | Partial (array form Declared-Only). |
| `actions` | `HookAction[]` | Declared-Only. |

### `SpendActionDef`
| Property | Type | Status / Notes |
| --- | --- | --- |
| `id` | `string` | Active. |
| `label` | `string` | Active. |
| `timing` | `'anytime' \| 'pre_roll' \| 'post_roll'` | Declared-Only. |
| `resource` | `string` | Active. |
| `costExpr` | `string` | Active. |
| `requiresExpr` | `string` | Active. |
| `payoutResource` | `string` | Active (used by `/sacrifice`). |
| `payoutExpr` | `string` | Active (used by `/sacrifice`). |
| `choices` | `Array<{ key: string; label: string; kind: 'attribute' \| 'enum' \| 'actor' \| 'table' \| 'number'; options?: string[] }>` | Declared-Only. |
| `narrative` | `NarrativeHook` | Declared-Only. |
| `actions` | `HookAction[]` | Active. |

---

## 4. Roles, Classes, Collections & Traits

### `RoleDef`
| Property | Type | Status / Notes |
| --- | --- | --- |
| `key` | `string` | Active. |
| `label` | `string` | Active. |
| `description` | `string` | Active. |
| `uniqueInStage` | `boolean` | Active (used by `onAddActor` to pick missing unique roles). |
| `defaultName` | `string` | Active (default actor name when created from UI). |
| `allowClasses` | `boolean` | Active. |
| `classCount` | `number` | Active. |
| `archetypeLabel` | `string` | Active. |
| `allowedClasses` | `string[]` | Active (validated). |
| `attributes` | `string[]` | Active. |
| `attributeOverrides` | `Record<string, { min?: number; max?: number; defaultValue?: number; modExpr?: string }>` | Active. |
| `derivedStats` | `string[]` | Active. |
| `derivedStatOverrides` | `Record<string, { formulaExpr?: string; min?: number; max?: number }>` | Active. |
| `resources` | `string[]` | Active. |
| `statRollExpr` | `string \| Record<string, string>` | Active. |
| `resourceOverrides` | `Record<string, { maxExpr?: string; startExpr?: string; label?: string }>` | Active. |
| `checks` | `string[]` | Active. |
| `slotGroups` | `string[]` | Active. |
| `profileFields` | `Array<{ key: string; label: string; itemLabels?: string[]; memoryPrefix?: string; memorySuffix?: string; includeInSummary?: boolean }>` | Active. |
| `canSpendActions` | `string[]` | Active. |
| `defaultInventory` | `Array<Record<string, any>>` | Active. |
| `narrative` | `NarrativeHook` | Declared-Only. |
| `appearance` | `AppearanceDef` | Active. |
| `aiBehaviorHints` | `string[]` | Active (suppressed if `playerControlled: true`). |
| `hooks` | `RuleHook[]` | Active. |

### `ClassDef`
| Property | Type | Status / Notes |
| --- | --- | --- |
| `key` | `string` | Active. |
| `label` | `string` | Active. |
| `description` | `string` | Active. |
| `allowedRoles` | `string[]` | Active (validated). |
| `primaryAttrs` | `string[]` | Active. |
| `hitDie` | `number` | Active. |
| `statMods` | `Record<string, number>` | Active (applied on chargen/swap). |
| `attributeOverrides` | `Record<string, { min?: number; max?: number; defaultValue?: number; modExpr?: string }>` | Active. |
| `derivedStatOverrides` | `Record<string, { formulaExpr?: string; min?: number; max?: number }>` | Active. |
| `resourceOverrides` | `Record<string, { maxExpr?: string; startExpr?: string; label?: string }>` | Active. |
| `savingThrows` | `string[]` | Declared-Only. |
| `startingSkills` | `string[]` | Active. |
| `skillChoices` | `{ count: number; pool?: string[] }` | Declared-Only. |
| `spellcasting` | `{ ability?: string; spellPool?: string[]; startingSpellCount?: number }` | Declared-Only. |
| `startingItems` | `Array<Record<string, any>>` | Active. |
| `flagRolls` | `Record<string, string>` | Active (validated). |
| `canSpendActions` | `string[]` | Active. |
| `features` | `ClassFeatureDef[]` | Active. |
| `subclasses` | `Record<string, { key: string; label: string; unlockLevel?: number; features?: ClassFeatureDef[] }>` | Declared-Only. |
| `narrative` | `NarrativeHook` | Declared-Only. |
| `appearance` | `AppearanceDef` | Active. |
| `aiBehaviorHints` | `string[]` | Active. |
| `hooks` | `RuleHook[]` | Active. |

### `ClassFeatureDef`
Properties: `level` (`number`), `key` (`string`), `label` (`string`), `summary` (`string`, Declared-Only), `narrative` (`NarrativeHook`, Declared-Only), `hooks` (`RuleHook[]`, Active when unlocked).

### `CollectionsDef`
Properties:
- `archetypes`: `{ label: string; count: number; allowDuplicates: boolean; recalcStatsOnChange: boolean; trackIndependentLevel?: boolean }` (`recalcStatsOnChange`, `trackIndependentLevel` Declared-Only).
- `traits`: `{ label: string; defaultCount: number; maxCount?: number; overflowPolicy?: 'reject' \| 'evict_random'; allowPointCost?: boolean; allowTriggerCheck?: boolean }` (`defaultCount`, `allowPointCost`, `allowTriggerCheck` Declared-Only).
- `secondaryTraits`: `Array<{ key: string; label: string; maxCount?: number }>` (Declared-Only).

### `TraitDef`
Properties: `key`, `name`, `category`, `summary`, `pointCost`, `bypassCapabilities` (read loosely via `(manifest as any).traits`), `triggerCheck` (`{ checkId, targetExpr, onFail }`), `narrative`, `appearance` (read loosely), `hooks` (never dispatched).

---

## 5. Items, Costumes & Facilities

### `ItemDef`
Accepted `kind` values: `'equipment'`, `'tool'`, `'consumable'`, `'technique'`, `'curse'`, `'pet'`, `'uniform'`, `'facility'`, `'costume'`.

| Property | Type | Status / Notes |
| --- | --- | --- |
| `key`, `name`, `kind`, `rollCode`, `slot`, `layerId`, `tags`, `summary` | basic metadata | Active |
| `allowedRoles`, `allowedClasses` | `string[]` | Active |
| `costumeCategory` | `'primary' \| 'accessory'` | Active |
| `equipCostResource`, `equipCostExpr`, `equipCostMods` | `string` / `Array<{ matchKeys?, matchTags?, mult?, set?, add? }>` | Active |
| `equipRequiresExpr`, `equipRequiresSummary` | `string` | Active |
| `revertsToUniform` | `boolean` | Active |
| `cursed`, `locked`, `autoEquip`, `actsAsUniform`, `immuneUniformPenalty`, `sidelined` | `boolean` | Active |
| `statMods` | `Record<string, number>` | Active |
| `attributeOverrides` | `Record<string, { min?: number; max?: number; set?: number; disable?: boolean }>` | Active |
| `derivedStatOverrides` | `Record<string, { formulaExpr?: string; min?: number; max?: number }>` | Active |
| `dieMod`, `dieModWhen`, `resultMod` | `number` / `string` | Active |
| `stressTakenMod`, `stressTakenMult`, `stressCapExpr` | `number` / `string` | Active (currently gated on resource `'stress'`) |
| `damageTypeImmunities` | `string[]` | Active (currently gated on resource `'stress'`) |
| `resourceGainMod`, `resourceGainMult` | `Record<string, number>` | Active |
| `blockResourceGain`, `blockResourceSpend`, `blockResourceLoss`, `blockSpendActions` | `string[]` | Active |
| `decayRateMult` | `Record<string, number>` | Active |
| `shieldPool` | `{ key: string; max: number; onBreak?: HookAction[] }` | Partial (dropped by `deserializeStoreFromStorage`) |
| `splitResourceGain` | `{ resource: string; ratio: number; counterKey: string; promoteAt?: number; promoteRole?: string; promoteName?: string; promoteTraits?: string[] }` | Active |
| `petTemplate` | `{ name: string; role?: string; attrs?: Record<string, number>; traits?: string[]; spirit?: number }` | Active |
| `combat` | `ItemCombatModDef` | Partial |
| `modes` | `ItemModeDef[]` | Active |
| `activeActions` | `ItemActiveActionDef[]` | Active |
| `onEquip`, `onUnequip` | `HookAction[]` | Active |
| `hooks` | `RuleHook[]` | Active |
| `narrative` | `NarrativeHook` | Declared-Only |
| `appearance`, `damagedAppearance` | `AppearanceDef` | Active |

### `ItemCombatModDef`
Properties: `checkIds`, `combatKinds` (Declared-Only), `when`, `dieMod`, `dieRemap`, `spendDieRemap` (`Record<string, Record<string, number>>`, Active), `favorSpendDieRemap` (legacy alias mapped to `spendDieRemap.favor`), `autoFailFaces`, `rollMode`, `attrSubstitute`, `allowAnyAttr`, `allowedAttrs`, `noDivideStress`, `stressDivisorMod`, `autoWinWhen`, `autoFailWhen`, `overrideTotalExpr`, `targetExplosion`, `zeroStressOnWin`, `zeroStressOnFail`, `allowAttackerSpend` (Declared-Only), `blockDefenderSpend` (Declared-Only), `bonusResultExpr`.

### `PowerDef`
Extends `ItemDef` with `disabledWhen` (AST expression disabling passive/active power effects when true, e.g. while wearing a non-uniform costume) and `powerCategory` (optional grouping label). Resolved from `actor.flags.powers` and `actor.traits`.

### `ContentCreatorConfigDef` / `ContentCreatorTypeDef` / `RulesetOverlay`
- `HomebrewTargetSection`: `'items' | 'facilities' | 'powers' | 'conditions' | 'restraints' | 'tableAdditions'`.
- `ContentCreatorTypeDef`: `id`, `label`, `targetSection`, `description`, `defaults`, `fields`, `aiPromptHint`, `aiExample`.
- `ContentCreatorConfigDef`: `enabled`, `aiDraftEnabled`, `aiDraftModel`, `aiDraftMaxTokens`, `aiDraftTemperature`, `types`.
- `RulesetOverlay`: `overlaySchemaVersion`, `targetRulesetId`, `updatedAt`, `items`, `facilities`, `powers`, `conditions`, `restraints`, `tableAdditions`, `meta`.

### `ActorGeneratorConfigDef` / `ActorGeneratorAxisDef` / `ActorGeneratorAxisEffectsDef` / `ActorGeneratorLevelScalingDef` / `ActorGeneratorPresetDef` / `ActorGeneratorAppearancePoolDef`
- `ActorGeneratorAxisEffectsDef`: `attrArrayKey`, `attrDeltas`, `attrBaselines`, `levelFromKey`, `resourceMults`, `shieldPool` (`resource`, `ratioKey`, `label`), `derivedMods`, `skillMods`, `trainedSkillCountKey`, `flagKeys`, `traitsKey`, `powersKey`, `appearanceSlot`, `omitResourcesWhenKey` (`flagKey`, `resources`).
- `ActorGeneratorAxisDef`: `key`, `label`, `tableId`, `tableByAxis` (`axisKey`, `tables`), `appliesToRoles`, `defaultEntryKey`, `optional`, `effects`.
- `ActorGeneratorLevelScalingDef`: `evenLevelAttrStep`, `asiLevels`, `attrCap`, `grantClassFeaturesToLevel`, `tierTableId`.
- `ActorGeneratorPresetDef`: `id`, `label`, `role`, `faction`, `level`, `age`, `playerControlled`, `archetype`, `axisValues`, `grantItems`, `runChargen`.
- `ActorGeneratorExactAgeDef`: `enabled`, `appliesToRoles`, `defaultAge`, `minAge`, `maxAge`, `ageFlagKey`, `ageAxisKey`, `speciesAxisKey`, `sizeAxisKey`.
- `EncounterSpawnDef`: `presetId`, `role`, `faction`, `countExpr`, `levelOffset`, `axisValues`, `namePrefix`.
- `EncounterTemplateDef`: `id`, `label`, `mode`, `startTurns`, `venueTypes`, `spawns`.
- `ActorGeneratorAppearancePoolDef`: `slot`, `tableId`, `tableByAxis`, `appliesToRoles`, `adultOnly`, `priority`.
- `ActorGeneratorConfigDef`: `enabled`, `defaultLevel`, `maxLevel`, `axes`, `levelScaling`, `exactAge`, `presets`, `encounterTemplates`, `appearancePools`, `nameTablesByRole`, `nameKeyAxes`, `nameTablesByKey`, `aiDraftEnabled`, `aiDraftModel`, `aiDraftMaxTokens`, `aiDraftTemperature`, `aiPromptHint`, `aiExample`.

### `TargetListDef` / `TargetingConfigDef` / `ActionTargetingDef`
- `RulesetManifest`: `targeting` (`TargetingConfigDef`).
- `TargetingConfigDef`: `defaultListId`, `lists` (`TargetListDef[]`).
- `TargetListDef`: `id`, `label`, `roles`, `factionRelation` (`'self' | 'ally' | 'enemy' | 'neutral' | 'any'`), `includeSelf`, `when`.
- `ActionTargetingDef` (on `ItemDef`, `PowerDef`, `ItemActiveActionDef`, `CheckDef`, `AiTurnActionDef` via `targeting`): `mode` (`'self' | 'single' | 'any' | 'none'`), `preferredList`, `preferredRoles`, `preferredFaction`, `onlyPreferredTargets`, `blockedLists`, `blockedRoles`, `includeSelf`, `targetWhen`.
- `AiTurnActionDef`: also supports `kind: 'power'` with `powerKey` and `powerActionId`.

### `ItemRestraintConfigDef` (on `ItemDef` via `restraint`, optional `kind: 'restraint'`)
- Properties: `zones`, `tightness`, `maxTightness`, `cutResistant`, `lock`, `escapeMethods`, `destroyOnEscape`, `bindOnEquip`, `onTurnTick`.
- Allows any equipment/costume item to double as a lockable, escapable restraint using the unified `getActiveRestraints` runtime layer.

### `ItemModeDef`
Properties: `id`, `label`, `statMods`, `dieMod`, `resultMod`.

### `ItemChoiceOptionDef` & `ItemChoiceDef`
- `ItemChoiceOptionDef`: `value`, `label`, `actions` (`HookAction[]`).
- `ItemChoiceDef`: `key`, `label`, `kind` (`'options' \| 'attribute' \| 'class' \| 'table' \| 'stage_field_options' \| 'actor'`), `options`, `tableId`, `stageField`, `random`, `defaultValue`.

### `ItemActiveActionDef`
Extends `ActionDefBase`. Additional properties: `charges`, `chargeReset` (`'session' \| 'rest' \| 'never'`), `cooldownMinutes`, `consumable`, `targetRequired` (Declared-Only), `turnOnly`, `opensCostumePicker` (`{ freeCost?, category?: 'all' \| 'primary' \| 'accessory', tags? }`), `choices`.

### `FacilityDef`
Type alias for `ItemDef` (`export type FacilityDef = ItemDef`). Stage facilities can live in `manifest.facilities` OR in `manifest.items` with `kind: 'facility'` or `scope: 'stage'`. Both share validation (`validateItemOrFacilityDef`), modifier aggregation (`applyItemOrFacilityMods`), and action execution (`executeActiveAction`).

### `ItemDef` Extra Properties (beyond `ModifierBundle`)
- `scope`: `'actor' \| 'stage'` (optional; marks stage-scoped entries when unified inside `manifest.items`).
- `autoFailFaces`: `number[]` (optional; die faces that force failure).

### `TimedEffectRuntime`
Extends `ModifierBundle`. Used by `add_timed_effect` hook op: `id`, `label`, `sourceKey`, `remainingMinutes`, `dotResource` (`{ resource, perMinute, sourceTag? }`), `tempClassSwap` (`{ fromClass?, toClass, prevArchetypes? }`), `appearance`, `onExpire`.

---

## 6. Character Generation (`ChargenStepDef`)

Top-level properties: `id`, `label`, `kind`, `chanceExpr` (read only by `loop_age_years`), `config` (`Record<string, any>`).
Shared `config` keys across steps: `onlyRoles?: string[]`, `skipRoles?: string[]`, `allowManualInput?: boolean`, `pickLabels?: string[]`.

| `kind` | Accepted `config` Keys Actually Read |
| --- | --- |
| `pick_role` | `roles`, `default` (fallback `'pc'`), `resetActor` (default `true`) |
| `roll_attributes` | `mode` (`'roll' \| 'standard_array' \| 'point_buy'`), `methods`, `standardArray`, `expr`, `attrExprs`, `allowRoleOverflow`, `manualMin`, `manualMax`, plus `point_buy` keys |
| `point_buy` | `base` (8), `maxBuy` (15), `points` (27), `costTable` |
| `pick_or_roll_archetypes` | `tableId`, `roleTableMap`, `count`, `roleCountMap`, `useClasses` |
| `roll_table` | `tableId`, `roleTableMap`, `highestAttrTableMap`, `count`, `roleCountMap`, `bonusCountWhenExpr`, `bonusCount`, `target` (`'traits'` or flag), `flagKey`, `asArray`, `applyAttrMods`, `allowManualRoll` |
| `roll_flag` | `flagKey`, `expr`, `exprFromFlag`, `roleExprMap`, `min`, `max`, `manualMin`, `manualMax` |
| `pick_skills` | `pool`, `count` (2), `initialPts` (2) |
| `pick_spells` | `pool`, `archetypePools`, `count` (3) |
| `grant_items` | `roleItems`, `archetypeItems`, `items` (first match wins) |
| `loop_age_years` | `years`, `min`, `max`, `yearlyTableId` (rolled result currently discarded) |
| `roll_biometrics` | *(reads `manifest.anatomy.biometrics` in `biometricOrder`)* |
| `finalize` | *(recalcs resources to start & sets `chargenComplete: true`)* |

*(Helper UI prompt type `ChargenManualFieldPrompt`: `key`, `label`, `expr`, `min`, `max`, `fixed`, `placeholder`.)*

---

## 7. Equipment, Wear, Restraints, Locks & Curses

### `EquipmentDef`
Properties:
- `slotGroups`: `Array<{ id, label, slots: Array<{ key, label, missingPenalty?, pairedWith?, appearance? }>, penaltiesApplyTo?: 'dieMod' \| 'resultMod' \| 'none', penaltiesActiveWhen?, memorySummaryWhenIntact?, isUniformGroup?, hideFromSimpleInventory? }>` (`pairedWith` Declared-Only; `isUniformGroup` and `hideFromSimpleInventory` Active).
- `costumeConfig`: `{ primarySlot?, accessorySlot?, layerId?, conditionKey?, defaultCostResource?, revertMessage?, showCostumeButton? }` (Active; `showCostumeButton` defaults to `false`).
- `layers`: `Array<{ id, order, occludesLower?, requiresUnderLayer?, blocksLayers? }>` (`requiresUnderLayer`, `blocksLayers` Declared-Only).
- `capabilities`: `string[]` (defaults to `['hands','legs','speech','vision','somatic','verbal','item_use','movement','rest_recovery','escape_self']`).
- `modeCategories`: `Array<{ id, exclusive, precedence }>` (Declared-Only).
- `defaultWearModel`: `WearModelDef`.

### `WearModelDef`
Properties: `kind` (`'usage_die' \| 'scalar' \| 'by_damage_type'`), `steps` (Declared-Only), `stepDownOn` (Declared-Only), `max`, `byDamageType`, `degradationBands` (`statMods`, `statMults`, `narrative` Declared-Only; `maxPct`, `label`, `applyCondition` partial).

### `RestraintSystemDef`
Properties: `enforceOuterLayerOcclusion`, `defaultStruggleCheckId`, `defaultPickCheckId`, `defaultCutCheckId`, `defaultAllyRescueCheckId`, `defaultEscapeDc` (Active, default `12`), `tightnessPenaltyPerStep` (Active), `restraints` (`Record<string, RestraintDef>`).

### `RestraintDef`
Properties: `zones` (Declared-Only on `remove_restraint`), `layerId`, `tightness`, `maxTightness`, `wear` (`WearModelDef \| number`), `cutResistant` (Declared-Only), `blocksCapabilities`, `lock` (`LockDef`), `curse` (`CurseDef`), `narrative`, `appearance`, `escapeMethods` (`method`: `'struggle' \| 'slip' \| 'pick' \| 'cut' \| 'unlock' \| 'magic' \| 'ally_rescue'`, `checkId`, `dcExpr`, `costResource`, `costExpr`, `requiresCapabilities`, `requiresToolTag`, `progressExpr`, `onFail`), `onTurnTick` (Declared-Only).

### `LockDef`
Properties: `lockType` (`'simple' \| 'gold' \| 'runic' \| 'crystal' \| 'cyber' \| 'ancient' \| 'cursed' \| 'custom'`), `keyTags`, `keyholderActorId` (Declared-Only), `pickable`, `pickCheckId` (validated only), `pickDcExpr` (Declared-Only), `requiresCapabilities` (Declared-Only), `requiresToolTag` (Declared-Only), `requiresExpr`, `escapeRateMult`, `unlockAtMinutes`, `narrative`, `onUnlockFail` (Declared-Only).

### `CurseDef`
Properties: `bindOnEquip`, `hiddenUntilEquipped`, `forceEquipOnTrigger` (Declared-Only), `preventsSlotReplace`, `blocksRestRecovery` (Declared-Only), `removalMode` (`'any' \| 'all'`), `removalRules` (`kind`: `'spell' \| 'item' \| 'shrine' \| 'quota' \| 'check' \| 'actor_command' \| 'duration'`, `tagOrExpr`), `tickIntervalExpr` (Declared-Only), `narrative`, `appearance` (Declared-Only), `onTick` (Declared-Only), `onEquip` (Declared-Only), `onRemove` (Declared-Only).

---

## 8. Skills, Anatomy, Conditions, Composite Units, Inventory Budget & Relationships

### `SkillSystemDef` & `SkillDef`
- `SkillSystemDef`: `defaultCheckId` (Declared-Only), `skills` (`Record<string, SkillDef>`).
- `SkillDef`: `key`, `label`, `relatedAttrs` (`attr`, `when` Declared-Only, `weight` Declared-Only), `attrCombine` (`'sum' \| 'avg_trunc' \| 'avg_floor' \| 'max' \| 'min'`), `learningCurve` (`initialPenalty`, `bypassAtChargenPoints` Declared-Only, `decayPerUse`, `maxUseDecaysPerDay`, `decayPerMonth` Declared-Only), `pointCurveExpr`, `passiveEffects` (Declared-Only), `prerequisites` (Declared-Only).

### `AnatomyModelDef`
Properties: `biometrics` (`key`, `label`, `rollOrFormulaExpr`, `unit`, `min`, `max`, `optimalTarget`, `benchmarks` — last 5 Declared-Only), `zones` (`Record<string, BodyZoneDef>`), `mainHpResourceKey` (Active), `garmentFitToleranceDefault` (Declared-Only), `degradeToItemKey` (Declared-Only).

### `ConditionDef`
Extends `ModifierBundle`. Properties: `key`, `label`, `stacking` (`'additive' \| 'highest' \| 'non_stacking' \| 'refresh'`), `opposes`, `precedenceKeys` (Declared-Only), `blocksCapabilities`, `statMods` (Active), `statMults` (Active), `rollMods` (Declared-Only), `tickIntervalExpr` (Declared-Only), `narrative`, `appearance`, `onTick` (Declared-Only), `onExpire` (Active when timed condition expires).

### `CompositeUnitDef` *(Declared-Only at runtime)*
Properties: `key`, `label`, `memberCountExpr`, `memberArchetypeKey`, `reducers` (`'sum' \| 'avg' \| 'min' \| 'max'`), `roundScale`, `narrative`.

### `InventoryBudgetDef` *(Declared-Only at runtime)*
Properties: `mode` (`'unlimited' \| 'slots' \| 'weight_tiers' \| 'retroactive_load'`), `capacityExpr`, `conditionsOccupySlots`, `containers` (`enabled`, `enforceWeightCap`, `enforceVolumeCap`, `enforceCoinCap`, `balanceZones`), `tiers` (`key`, `label`, `maxLoadExpr`, `statMods`, `statMults`, `rollMods`, `narrative`).

### `RelationshipDef`
Properties: `edgeTypes` (`key`, `label`, `directed`, `allowMutual`, `allowMultipleSources`, `weighted`, `minValue`, `maxValue`, `defaultValue`, `spendable`, `proseTemplate` using `{{from}}`/`{{to}}`/`{{value}}`, `conflictCheckId`, `conflictStressRecipient`: `'target' \| 'loser'`, `hooks`). *(Only `key`, `label`, `minValue`, `maxValue`, `defaultValue`, `proseTemplate` are actively used.)*

---

## 9. Tables, Decks, Stage & Safety

### `TableSubOptionDef`
Properties: `label`, `proseCue`, `appearance`, `values`, `subtableRef`, `effects`, `subOptions` (recursive).

### `TableDef`
Properties: `id`, `label`, `kind` (`'list_1d' \| 'matrix_2d' \| 'sharded_table'`), `dice`, `totalEntries`, `shardPrefix`, `shardSize`, `shardIndex`, `shardFormat` (`'json' \| 'compact_tsv'`), `memoizeScope` (`'none' \| 'actor' \| 'world'`), `memoizeKeyExpr`, `appearanceTemplate`, `positionalAppearanceTemplates`, `positionalMinCount`, `columns` (Declared-Only), `entries` (`range`, `label`, `proseCue`, `appearance`, `values`, `subtableRef`, `effects`, `subOptions`), `rows`, `cols`, `cells`, `cellSubOptions`.

### `DeckDef`
Properties: `id`, `label`, `autoReshuffleOnEmpty`, `reshuffleOnCardTags`, `supportsHand` (Declared-Only), `cards` (`id`, `label`, `rank`, `suit`, `arcana`, `value`, `tags`, `proseCue`, `reversedCue`, `effects` — most card fields Declared-Only).

### `StageDef`
Properties: `label`, `defaultName`, `encounterFillRole`, `encounterFillLabel`, `worldWeatherTableId`, `defaultItemTableId`, `eventSpendIds` (`{ random?, normal? }`), `worldClockPeriods` (`Array<{ maxMinute, period, isNight }>`), `fields` (`key`, `label`, `kind`: `'string' \| 'number' \| 'enum' \| 'table_ref' \| 'list'`, `options`, `defaultValue`, `rollTableId`, `rollExpr`, `dependsOnField`, `tableByFieldValue`, `rollCount`, `syncToFacilities`, `narrative`), `dynamicTables` (Declared-Only), `encounterTableSize`, `memoryTemplate`.

### `SafetyOverrideDef`
Properties: `command`, `lines`, `veils`, `fadeToBlackOnTrigger` (Declared-Only), `actions`.

---

## 10. Hooks (`RuleHook`, `hookGuardrails`, and All 36 `HookAction.op` Ops)

### `RuleHook`
Properties: `id`, `trigger`, `priority`, `when`, `oncePerTx`, `noCascade`, `actions`.

### Fired Trigger Names (12 total)
| Trigger | Source Location |
| --- | --- |
| `onCheck` | `src/engine/resolution.ts` (autoOutcome & normal check end) |
| `onPassStart` | `src/engine/resolution.ts` (`rollInitiativeOrder`) |
| `onResourceDelta` | `src/engine/transactions.ts` (`applyResourceDelta`) |
| `onConditionRemoved` | `src/engine/timeAndSafety.ts` (when `stress` decays to 0 and clears `stress_explosion`) |
| `onMinuteTick` | `src/engine/timeAndSafety.ts` (`advanceTimeMinutes`) |
| `onDayChange` | `src/engine/timeAndSafety.ts` (`advanceTimeMinutes`) |
| `onRoundStart` | `src/engine/turns.ts` |
| `onTurnStart` | `src/engine/turns.ts` |
| `onTurnEnd` | `src/engine/turns.ts` |
| `onSceneModeEnter` | `src/engine/stage.ts` (`setSceneMode`) |
| `onSceneModeExit` | `src/engine/stage.ts` (`setSceneMode`) |
| `onAchievementUnlocked` | `src/engine/achievements.ts` (`unlockAchievement`) |

### `AchievementDef`
| Property | Type | Status / Notes |
| --- | --- | --- |
| `key` | `string` | Active. Achievement identifier (defaults to map key when omitted). |
| `title` | `string` | Active. Display title shown in primed cue, Sheet UI, and optional Memory `Titles:` line. |
| `description` | `string` | Active. Optional short description appended to default unlock cue. |
| `criteria` | `string` | Active. Semantic unlock condition sent to Observer when `aiEvaluated !== false`. |
| `aiEvaluated` | `boolean` | Active. When `false`, evaluated deterministically from `when` (zero LLM tokens). Default `true`. |
| `when` | `string` | Active. AST precondition (required if `aiEvaluated === false`; pre-filters Observer candidates if `true`). |
| `modes` | `string[]` | Active. Optional `sceneModes` filter. |
| `roles` | `string[]` | Active. Optional actor role filter (for `scope: 'actor'`). |
| `scope` | `'actor' \| 'world'` | Active. Unlock storage scope (default `'actor'`). |
| `tier` | `string` | Active. Optional display/reward tier label. |
| `repeatable` | `boolean` | Active. When `true`, increments `count` instead of blocking re-unlock. |
| `hidden` | `boolean` | Active. Hidden in Sheet UI until unlocked. |
| `exposeTitleInMemory` | `boolean` | Active. When `true`, includes title in Memory `Titles:` line (up to 3 most recent). |
| `priority` | `number` | Active. Candidate sort priority (higher sent to Observer first; default `50`). |
| `cueText` | `string` | Active. Custom `primedCue` text on unlock. |
| `onUnlock` | `HookAction[]` | Active. Deterministic reward actions executed on unlock. |

### `SceneModeDef`
| Property | Type | Status / Notes |
| --- | --- | --- |
| `label` | `string` | Active. Display label for mode switcher pill and bottom bar. |
| `description` | `string` | Declared-Only. Optional human-readable description. |
| `turnsMode` | `'active' \| 'paused' \| 'unchanged'` | Active. Starts or ends turn tracker on mode switch. |
| `aiPlanner` | `'enabled' \| 'disabled' \| 'unchanged'` | Active. Enables/disables AI turn planner on mode switch (clears `pendingTurnPlan` when disabled). |
| `roundScale` | `string` | Active. Optional `resolution.roundScales` key applied on enter. |
| `context` | `SceneModeContextOverrides` | Active. Per-mode Memory/AN inclusion flags, character budgets, and priority overrides. |
| `observer` | `SceneModeObserverOverrides` | Active. Per-mode observer enablement, allowlists, caps, mode suggestion, and prompt rules. |
| `onEnter` | `HookAction[]` | Active. Actions executed after switching into the mode. |
| `onExit` | `HookAction[]` | Active. Actions executed before leaving the previous mode. |

### `SceneModeObserverOverrides`
| Property | Type | Status / Notes |
| --- | --- | --- |
| `enabled` | `boolean` | Active. When `false`, skips `runObserverPass` in this mode. |
| `trackedResources` | `string[]` | Active. Overrides `observer.trackedResources` in this mode. |
| `trackConditions` | `string[]` | Active. Overrides `observer.trackConditions` in this mode. |
| `trackSlotDamage` | `boolean` | Active. Overrides `observer.trackSlotDamage` in this mode. |
| `trackClothingState` | `boolean` | Active. Enables `clothingChanges` (`GarmentState`: `'intact' \| 'disheveled' \| 'shifted' \| 'removed'`) in observer JSON. |
| `trackAchievements` | `boolean` | Active. Enables predefined AI-evaluated achievement checking (`unlockAchievements`) in observer JSON. |
| `maxAchievementCandidates` | `number` | Active. Max eligible achievement candidates included in observer prompt (default `8`). |
| `requireAchievementEvidence` | `boolean` | Active. When `true`, drops `unlockAchievements` entries lacking non-empty `evidence`. |
| `trackRelationships` | `string[]` | Active. Whitelisted relationship `edgeType` keys for `relationshipDeltas`. |
| `trackedTracks` | `string[]` | Active. Whitelisted track keys for `trackDeltas`. |
| `maxDeltaPerTurn` | `number` | Active. Per-mode resource delta cap. |
| `maxRelationshipDeltaPerTurn` | `number` | Active. Per-mode relationship delta cap (default `2`). |
| `maxTrackDeltaPerTurn` | `number` | Active. Per-mode track delta cap (default `2`). |
| `suggestSceneMode` | `boolean` | Active. Enables `suggestedMode` output in observer JSON. |
| `autoSwitchMode` | `boolean` | Active. Immediately calls `setSceneMode` instead of showing suggestion banner. |
| `suggestNewNpcs` | `boolean` | Active. Enables `newNpc` detection in observer JSON to prompt tracking newly introduced named characters. |
| `suppressDamagePoolDeltas` | `boolean` | Active. Excludes damage-pool resources (`isDamagePool` or `stress`) from observer tracking. |
| `promptRules` | `string[]` | Active. Extra mode-specific observer rules appended to `observer.promptRules`. |

### `SceneModeContextOverrides`
| Property | Type | Status / Notes |
| --- | --- | --- |
| `includeNumericStatsInMemory` | `boolean` | Active. Overrides `context.includeNumericStatsInMemory` in this mode. |
| `includeAppearanceInMemory` | `boolean` | Active. Overrides `context.includeAppearanceInMemory` in this mode. |
| `includeImageTagsInMemory` | `boolean` | Active. Overrides `context.includeImageTagsInMemory` in this mode. |
| `includeLoadoutInMemory` | `boolean` | Active. When `false`, suppresses loadout/features/powers/spells/gear line in Memory. |
| `includeRelationsInMemory` | `boolean` | Active. When `false`, suppresses `inSceneRelations` lines in Memory. |
| `includeUniformPenaltiesInAn` | `boolean` | Active. When `false`, suppresses `Uniform/Gear Penalty` line in Author's Note. |
| `maxMemoryChars` | `number` | Active. Per-mode Memory character budget override. |
| `maxAnChars` | `number` | Active. Per-mode Author's Note character budget override. |
| `priorityOverrides` | `object` | Active. Per-mode numeric priority overrides: `stats`, `appearance`, `imageTags`, `behavior`, `loadout`, `relations`, `benchmarks`, `stateCues`, `constraints`, `damagedZones`, `uniformPenalties`. |

*(Target actor refs: `'self'`, `'target'`, `'source'`, `'partner'`, or literal actor ID. Choice tokens: `$choice.<key>` and `{{choice.<key>}}`.)*

### All 37 Implemented `HookAction.op` Operations (`src/engine/hooks.ts`)
| `op` | Accepted Properties / Notes |
| --- | --- |
| `prime_cue` | `textExpr` |
| `modify_tx` | `expr` |
| `delta_resource` | `target`, `resource`, `expr`, `sourceTag`, `damageType` |
| `apply_condition` | `target`, `key`, `durationExpr`, `unit`, `data` |
| `remove_condition` | `target`, `key` |
| `apply_restraint` | `target`, `restraintKey`, `lockType`, `keyholder` |
| `grant_item` | `target`, `itemKey`/`key`, `equip` |
| `remove_item` | `target`, `itemKey`/`key`, `kind` |
| `remove_restraint` | `target`, `zoneOrKey` (`'*'` clears all; otherwise matches `r.key` only) |
| `delta_edge` | `from`, `to`, `edgeType`, `expr` |
| `cancel_partner_hook` | *(sets flag; currently unused by callers)* |
| `tick_track` | `trackKey`, `expr` *(raw add; bypasses `onFull`)* |
| `draw_card` | `deckId`, `toHand` |
| `shuffle_deck` | `deckId` |
| `set_world_var` | `key`, `expr` |
| `interrupt_remaining_passes` | *(sets `out.interrupted`)* |
| `damage_item` | `target`, `slotOrItem`, `expr` |
| `set_attr` | `target`, `attr`, `expr`, `mode` (`'add' \| 'mult' \| 'shift_toward'`), `targetExpr` |
| `add_timed_effect` | `target`, `id`, `label`, `sourceKey`, `durationMinutes`, `durationExpr`, `statMods`, `statModChoice`, `attributeOverrides`, `attrOverrideChoice`, `sidelined`, `dotResource`, `tempClassSwap`, `appearance`, `onExpire` *(legacy `disabledAttrs` normalized into `attributeOverrides[k].disable`)* |
| `add_trait` | `target`, `trait` |
| `remove_trait` | `target`, `trait` |
| `set_flag` | `target`, `key`, `expr`, `value` |
| `set_explosion` | `target`, `value` (writes `actor.flags.stressExplosion`) |
| `swap_attrs` | `target`, `attrA`, `attrB`, `fallbackAttr` |
| `set_stage_field` | `field`, `expr`, `value` |
| `change_role` | `target`, `toggleBetween`, `role` |
| `swap_class` | `target`, `toClass`, `fromClasses`, `statMods` |
| `rename_append` | `target`, `suffix` |
| `reassign_edge` | `edgeType` (default `'seduced_by'`), `to` |
| `spawn_actor` | `name`, `attrs`, `defaultAttr`, `spirit`, `role`, `traits` |
| `roll_table` | `targetActor`, `target` (`'cue' \| 'grant_random_item' \| 'traits' \| 'flag' \| 'weapon' \| 'spawn_actor'`), `excludeKey`, `tableId`, `stageFieldTableMap`, `count`, `flagKey`, `asArray`, `defaultAttr`, `spirit`, `role`, `prefix` *(legacy `primePrefix` also accepted)* |
| `mirror_resource` | `from`, `to`, `resource` (default `'stress'`), `sourceKey` |
| `reset_all_resource` | `resource` (default `'favor'`), `excludeRoles` |
| `delta_all_resource` | `resource` (default `'stress'`), `expr`, `sourceTag` |
| `arm_check_mod` | `target`, `dieMod` / `dieModExpr`, `attrModExpr`, `resultMod` / `resultModExpr` |
| `swap_bodies` | `actorA`, `actorB` |
| `set_item_mode` | `target`, `itemKey`/`key`, `mode`/`modeId` (omit or `'next'`/`'cycle'` to cycle; runs `onExit`/`onEnter`) |

### `ItemTimerDef` (`timers` on `ItemDef`)
| Property | Type | Status / Notes |
| --- | --- | --- |
| `id` | `string` | Active. Timer identifier scoped under `actor.itemTimers[\`${itemKey}:${id}\`]`. |
| `intervalMinutes` | `number` | Active. Positive repeating interval in game minutes. |
| `intervalExpr` | `string` | Active. AST expression evaluating to a positive interval in minutes. |
| `delayMinutes` | `number` | Active. Initial delay before the first firing (or sole delay when `repeating: false`). |
| `repeating` | `boolean` | Active. Defaults to `true` when an interval is set; `false` fires once then marks completed (`-1`). |
| `activeModes` | `string[]` | Active. When non-empty, timer advances/fires only while item is in a matching `ItemModeDef.id`. |
| `when` | `string` | Active. Optional AST guard checked when firing. |
| `actions` | `HookAction[]` | Active. Non-empty hook actions executed when the timer fires. |

*(Extended `ItemModeDef`: supports `appearance`, `dotResource` (`resource`, `perMinute`, `perMinuteExpr`, `when`, `maxTarget`, `minTarget`, `sourceTag`), `narrative`, `onEnter`, `onExit`, and `hooks` in addition to `ModifierBundle`.)*

---

## 11. Appearance, Occlusion & Image Generation

### `ImageRating`
Accepted values: `'general'`, `'sensitive'`, `'questionable'`, `'explicit'`. Highest tier across surviving (non-occluded) entries wins and emits a single leading `rating:<tier>` tag.

### `GarmentState`
Accepted values: `'intact'`, `'disheveled'`, `'shifted'`, `'removed'`. Optional runtime state on equipped inventory items. `'shifted'` forces `showBeneath: true` (revealing underlayers); `'disheveled'` appends `(disheveled)` / `disheveled` unless overridden by `disheveledAppearance` or `shiftedAppearance` on `ItemDef`.

### `AppearanceConfigDef`
Properties: `flagLookupKeys` (`string[]`), `transparentColorValues` (`string[]`), `underlayerThroughSlots` (`AppearanceSlot[]`), `throughTagSuffix` (`string`), `imageTagsLabel` (`string`).

### `AppearanceDef` & `AppearancePartDef`
| Property | Type | Status / Notes |
| --- | --- | --- |
| `prose` | `string` | Active. Supports `{{actor.name}}`, `{{value}}`, `{{value_lower}}`, `{{label}}`, and deferred `{{outfit_color*}}`. |
| `imageTags` | `string` | Active. Comma-separated NAI V5 tags; inline `rating:*` stripped & promoted. |
| `throughProse` | `string` | Active. Used when slot is in `seenThrough` (behind intact transparent layer). |
| `throughImageTags` | `string` | Active. Used when slot is in `seenThrough` (e.g. `panties visible through clothes`). |
| `colorValue` | `string` | Active. Raw color name for deferred outfit-color prefixing; `transparent` / `translucent` / `clear` / `see-through` prevents occlusion and marks covered layers `seenThrough`. |
| `imageRating` | `ImageRating` | Active. First-class content rating. |
| `slot` | `AppearanceSlot` | Active. Must be one of the 64 canonical slots below (required on `AppearancePartDef`). |
| `priority` | `number` | Active. Finite number; breaks ties in exclusive slots. |
| `when` | `string` | Active. AST guard (`hasEquippedSlot`, `hasIntactSlot`, `isSlotDamaged`, `slotGarmentState`, `isSlotDisheveled`, `isSlotShifted`). |
| `showBeneath` | `boolean` | Active. Reveals occluded layers directly (not marked `seenThrough`). |
| `clear` | `boolean` | Active. Suppresses lower-priority entries in that slot. |
| `coversSlots` | `AppearanceSlot[]` | Active. Priority-checked occlusion/see-through propagation. |
| `occludesSlots` | `AppearanceSlot[]` | Active. Unconditional occlusion/see-through propagation. |
| `parts` | `AppearancePartDef[]` | Active (`AppearanceDef` only). |

**Deferred Outfit Color Tokens:** `{{outfit_color}}`, `{{outfit_color_prefix}}`, `{{outfit_color_1}}`, `{{outfit_color_2}}`, `{{outfit_color_1_prefix}}`, `{{outfit_color_2_prefix}}`. In image tags, `transparent` formats as `see-through`.

### `AppearanceSlotDef`
Properties: `id`, `order`, `exclusive`, `occlusionDepth`, `occludes`.

### Canonical 64-Slot Registry (`src/core/appearanceSlots.ts`)
| Slot `id` | Order | Excl | Depth | Occludes |
| --- | ---: | :---: | ---: | --- |
| `style` | 10 | Yes | 0 | — |
| `subject` | 20 | Yes | 0 | — |
| `age` | 25 | Yes | 0 | — |
| `species` | 30 | Yes | 0 | — |
| `size` | 40 | Yes | 0 | — |
| `build` | 50 | Yes | 0 | — |
| `skin` | 60 | Yes | 0 | — |
| `hair_color` | 70 | Yes | 0 | — |
| `hair_style` | 80 | Yes | 0 | — |
| `eye_color` | 90 | Yes | 0 | — |
| `eyes_state` | 100 | Yes | 2 | `eye_color` |
| `ears` | 110 | Yes | 0 | — |
| `horns` | 120 | Yes | 0 | — |
| `wings` | 130 | Yes | 0 | — |
| `tail` | 140 | Yes | 0 | — |
| `expression` | 150 | Yes | 0 | — |
| `pose` | 160 | Yes | 0 | — |
| `anatomy_chest` | 164 | Yes | 0 | — |
| `anatomy_front` | 166 | Yes | 0 | — |
| `anatomy_rear` | 168 | Yes | 0 | — |
| `chest_under` | 170 | Yes | 0 | — |
| `intimate_front` | 172 | Yes | 0 | — |
| `intimate_rear` | 174 | Yes | 0 | — |
| `underwear_top` | 180 | Yes | 1 | `chest_under`, `anatomy_chest` |
| `underwear_bottom` | 185 | Yes | 1 | `intimate_front`, `intimate_rear`, `anatomy_front`, `anatomy_rear` |
| `pelvis_gear` | 195 | Yes | 2 | `underwear_bottom`, `intimate_front`, `intimate_rear`, `anatomy_front`, `anatomy_rear` |
| `legwear` | 210 | Yes | 0 | — |
| `ankles` | 215 | Yes | 0 | — |
| `footwear` | 225 | Yes | 2 | `ankles` |
| `bottom` | 230 | Yes | 3 | `pelvis_gear`, `underwear_bottom` |
| `legs_armor` | 235 | Yes | 3 | `legwear` |
| `top` | 245 | Yes | 2 | `underwear_top` |
| `shoulders` | 248 | Yes | 0 | — |
| `arms` | 250 | Yes | 0 | — |
| `forearms` | 252 | Yes | 0 | — |
| `hands` | 254 | Yes | 0 | — |
| `torso_armor` | 258 | Yes | 3 | `top`, `underwear_top` |
| `waist` | 260 | Yes | 0 | — |
| `full_outfit` | 265 | Yes | 4 | `torso_armor`, `top`, `bottom`, `waist`, `shoulders`, `arms` |
| `apron` | 270 | Yes | 0 | — |
| `back` | 275 | Yes | 0 | — |
| `outerwear` | 280 | Yes | 5 | `full_outfit`, `torso_armor`, `top`, `bottom`, `waist`, `apron`, `shoulders`, `arms`, `back` |
| `full_enclosure` | 285 | Yes | 7 | `hood`, `outerwear`, `full_outfit`, `restraints_legs`, `legs_armor`, `footwear`, `ankles`, `forearms`, `hands`, `neck_restraint`, `outfit_color`, `outfit_color_2`, `clothing_state` |
| `outfit_color` | 290 | Yes | 0 | — |
| `outfit_color_2` | 292 | Yes | 0 | — |
| `ears_accessory` | 300 | Yes | 0 | — |
| `nose` | 302 | Yes | 0 | — |
| `mouth_inner` | 305 | Yes | 2 | `expression` |
| `mouth_outer` | 308 | Yes | 3 | `mouth_inner`, `expression` |
| `eyewear` | 312 | Yes | 3 | `eyes_state`, `eye_color` |
| `headwear` | 316 | Yes | 3 | `hair_style` |
| `face_cover` | 320 | Yes | 5 | `mouth_outer`, `nose`, `expression` |
| `hood` | 324 | Yes | 6 | `headwear`, `face_cover`, `eyewear`, `mouth_outer`, `hair_color`, `hair_style`, `ears`, `ears_accessory`, `nose`, `expression` |
| `neck` | 330 | Yes | 0 | — |
| `neck_accessory` | 334 | Yes | 0 | — |
| `neck_restraint` | 338 | Yes | 3 | `neck`, `neck_accessory` |
| `held_main` | 350 | Yes | 0 | — |
| `held_off` | 354 | Yes | 0 | — |
| `restraints_arms` | 370 | Yes | 5 | `held_main`, `held_off` |
| `restraints_waist` | 372 | Yes | 0 | — |
| `restraints_legs` | 374 | Yes | 5 | `legs_armor`, `bottom`, `legwear` |
| `clothing_state` | 390 | Yes | 0 | — |
| `markings` | 400 | Yes | 0 | — |
| `surface` | 410 | Yes | 0 | — |
| `aura` | 420 | Yes | 0 | — |
| `device` | 440 | Yes | 8 | `restraints_arms`, `restraints_waist`, `restraints_legs`, `held_main`, `held_off` |
| `visibility` | 450 | Yes | 9 | `device`, `full_enclosure`, `hood`, `outerwear`, `full_outfit`, `restraints_arms`, `restraints_waist`, `restraints_legs`, `skin`, `markings`, `surface`, `ears`, `horns`, `wings`, `tail`, `held_main`, `held_off` |
| `other` | 900 | No | 0 | — *(non-colliding catch-all)* |

---

## 12. Narrative, Prompts, Context, Observer, AI Turn Planner & Companion Sync

### `NarrativeHook`
Properties: `exposeTo` (`'none' \| 'memory' \| 'an' \| 'event' \| 'observer'`), `proseCue`, `secretUntilRevealed`, `priority`, `modes` (`string[]` — optional scene-mode filter; when non-empty, only emitted in matching modes). *(Also supported on `ResourceDef.stateBands`, `TrackDef.stateBands`, and `RelationshipDef.edgeTypes` alongside `priority` on `edgeTypes`.)*

### `CompanionSyncDef`
Properties: `castDefaultRole`, `timeTickOnWthMinutes` (Declared-Only), `exposeWthWeatherAndDate`.

### `ContextTemplateDef`
Properties: `boxPrefix`, `genreCue`, `maxAnChars`, `maxMemoryChars`, `maxInSceneActors`, `compactBodyAndRestraints` (Declared-Only), `includeAppearanceInMemory`, `includeImageTagsInMemory`, `includeNumericStatsInMemory`, `omitMetaLabelsInMemory`, `useFullStatLabelsInMemory`, `statScaleNote`, `narrativeTermHints`, `weatherLabelExpr`, `inSceneSummaryLines`, `anLines`, `memoryLines`.

### `CharacterLorebookConfigDef` & `CharacterLorebookCategoryDef`
- `CharacterLorebookCategoryDef`: `id`, `name`, `roles`, `when`, `default`, `enabled`.
- `CharacterLorebookConfigDef`: `enabled`, `categories`, `defaultCategoryName`, `forceActivateInScene`, `keywordActivateOffstage`, `dedupeFromMemory`, `includeReadableSystemLines`, `entryNameTemplate`.

### `ObserverConfigDef`
Properties: `trackedResources`, `model`, `temperature`, `maxTokens`, `autoStopMarkers`, `maxDeltaPerTurn`, `maxExtraJsonFields`, `trackConditions`, `trackSlotDamage`, `trackRelationships`, `trackedTracks`, `maxRelationshipDeltaPerTurn`, `maxTrackDeltaPerTurn`, `suggestSceneMode`, `autoSwitchMode`, `suggestNewNpcs`, `dedupeDeterministicEvents`, `autoRollIntent`, `extraJsonFields` (`type`, `default`, `instruction` — parsed `extras` currently unused), `promptRules`, `doIntentCategories` (`key`, `description`, `routeToCheckId`).

### `AiPromptDef` & `AiPromptEntry`
- `AiPromptEntry`: `AiPromptDef | AiPromptDef[]`.
- `AiPromptDef`: `systemPrompt`, `userPromptTemplate` (only consumed by `observer`), `mode` (`'replace' \| 'append'`), `when`, `priority`, `maxChars`, `fallback`.
- Keys read at runtime: `storyteller`, `author_note`, `observer`, `turn_planner` (plus arbitrary keys via `/prompt <key>`).

### `AiTurnPlannerConfigDef`
Properties: `enabledByDefault`, `model`, `maxTokens`, `temperature`, `promptRules`, `actionLocks` (`id`, `when`, `cueTemplate`, `forceActionId`). *(All condition/crisis turn locks are expressed uniformly via `actionLocks`.)*

### `AiTurnActionDef`
Properties: `id`, `label`, `description`, `kind` (`'check' \| 'spend' \| 'table' \| 'item' \| 'narrative'`), `roles`, `when`, `weightExpr`, `checkId`, `attrMode` (`'highest' \| 'lowest' \| 'random' \| 'fixed'`), `attr`, `dcExpr`, `targetRoles`, `targetFaction` (`'enemy' \| 'ally' \| 'any'`), `targetWhen`, `preferOppositeControl`, `preferTargetEdgeTypes`, `spendId`, `tableId`, `itemKey`, `itemActionId`, `narrativeActions`, `cueTemplate`, `onOutcomeActions`. *(`runAiTurnAction` delegates through `stageAiTurnPlan` + `commitPendingTurnPlan` so both paths share identical lock, cue, and action handling.)*

---

## 13. Declarative UI (`UiConfigDef`)

| Property | Type | Status / Notes |
| --- | --- | --- |
| `panelTitle` | `string` | Active |
| `actorSwitcher` | `boolean` | Active (capped at 4 buttons) |
| `actorCreateRoles` | `string[]` | Active |
| `barColors` | `Record<string, string>` | Active |
| `tabs` | `Array<{ id, label, enabled? }>` | Active (capped at 5) |
| `hudSections` | `Array<{ id, label, kind, widget?, keys?, onlyWhenNonDefault? }>` | Partial (8 of 16 `kind` values rendered; `widget`, `keys`, `onlyWhenNonDefault` Declared-Only) |
| `statusBadges` | `Array<{ id, labelExpr, when, tone? }>` | Active |
| `actionGroups` | `Array<{ id, label, when?, collapsed?, targetActorPicker?, targetRoles?, buttons }>` | Active |
| `rollBuilder` | `{ showAttrPicker?, showDcPicker?, dcPresets?, showBoostToggle?, boostSpendId?, boostLabel? }` | Active |
| `timeAdvanceButtons` | `Array<{ label, minutes }>` | Active |
| `profileFields` | `Array<{ key, label, itemLabels?, memoryPrefix?, memorySuffix?, includeInSummary? }>` | Active |
| `sheet` | `{ nameInput?: { enabled, label?, placeholder?, buttonLabel?, placement?, maxLength?, when? }, skills?: { topCount?, sortByMod?, allowExpandAll?, expandLabel?, collapseLabel? } }` | Active |
| `quickActions` | `Array<{ id, label, command?, targetKind, targetId, when? }>` | Partial (`targetKind` & `targetId` Declared-Only; only `command` runs) |
| `bottomBar` | `{ enabled?, summaryExprs?, maxQuickActions? }` | Active |
| `nodeBudget` | `{ maxVisibleListRows?, maxLogEntries?, wizardPageSize?, maxActorButtons?, maxTabs?, maxModeButtons?, maxBadges?, maxActionGroups?, maxActionButtons?, costumePageSize? }` | Active |

---

## 14. Expression & Dice Language + Hard Guardrails (`src/core/limits.ts`)

- **Operators:** `? :`, `||`, `&&`, `==`, `!=`, `<`, `<=`, `>`, `>=`, `+`, `-`, `*`, `/`, `%`, `!`, `^`, `.prop`, `[idx]`, `fn(...)`.
- **Dice Grammar:** `NdS`, `dS`, `NdSkhK`, `NdSklK`, `(expr)dS`, `(expr)d(expr)`, `NdS!`, `NdS!>=T`, `d66`/`1d66`, `d666`/`1d666`, `d100b(n)`, `d100p(n)`.
- **Core Built-Ins:** `floor`, `ceil`, `round`, `trunc`, `abs`, `sqrt`, `sin`, `cos`, `tan`, `log`, `min`, `max`, `clamp`, `shiftToward`, `roll`, `mod`, `attrDie`, `hasTrait`, `hasCondition`, `hasRestraint`, `hasCapability`, `biometric`.
- **Context Helpers:** `lookup1d`, `lookup2d`, `hasEdge`, `hasArchetype`, `hasEquippedSlot`, `hasIntactSlot`, `isSlotDamaged`, `hasItem`, `hasWeapon`, `includesText`.
- **Guardrails (`LIMITS`):** `maxAstNodes = 256`, `maxEvalStepsPerTurn = 5000`, `maxExplosions = 20`, `maxDiceCount = 50`, `maxDiceSides = 100000`, `maxBonusPenaltyDice = 5`, `maxHookDepth = 4`, `maxChargenLoopIterations = 1000`, `maxTableChainDepth = 8`, `maxSimDepth = 2`, `maxShardReadsPerTurn = 10`, `maxShardCache = 2`, `maxMemoRolls = 200`, `maxSnapshots = 30`.

---

## 15. Schema Versioning & Maintenance Contract

- **`MANIFEST_SCHEMA_VERSION`** (currently `2`) in `src/core/limits.ts` is the authoritative current schema version for `RulesetManifest`. `src/manifest/validator.ts` accepts integers `1..MANIFEST_SCHEMA_VERSION` (emitting a compatibility warning on older versions) and rejects anything outside that range. (`StoreState.schemaVersion` remains `1` for save-file storage.)
- **`> **Schema Fingerprint:**`** stores a deterministic 16-hex SHA-256 hash of all manifest type aliases, manifest interfaces/properties (excluding `Runtime Types` and the literal `schemaVersion` type line), `APPEARANCE_SLOT_DEFS`, and `HookAction.op` cases.
- **Automatic Bump on Build:** `scripts/build.mjs` calls `syncManifestSchemaVersion()` before bundling. Whenever the computed schema fingerprint differs from `docs/rules_manifest_reference.md`, it automatically increments `MANIFEST_SCHEMA_VERSION` (unless already bumped above `HEAD` or `--no-bump` is passed), syncs `schemaVersion:` in `src/presets/dnd55.ts` and the lorebook builders, and updates the `Schema Version` and `Schema Fingerprint` headers in this doc.
- **Automated Enforcement:** `scripts/check_manifest_reference.mjs` runs automatically via `scripts/check_version.mjs` (`.githooks/pre-commit`), `npm run check:manifest-ref`, and `tests/manifest_reference.test.mjs` to verify:
  1. `MANIFEST_SCHEMA_VERSION` matches `docs/rules_manifest_reference.md` and the computed schema fingerprint matches `> **Schema Fingerprint:**`.
  2. When `--staged` (or `headSnapshotOverride`) runs and the schema fingerprint changed relative to `HEAD`, `MANIFEST_SCHEMA_VERSION` must have incremented above `HEAD` and `docs/rules_manifest_reference.md` must be updated and staged.
  3. Every manifest interface name and top-level property in `src/core/types.ts` (before `// ---- Runtime Types ----`) is documented in backticks.
  4. All 64 canonical `AppearanceSlot` IDs from `src/core/appearanceSlots.ts` are documented.
  5. All `HookAction.op` cases from `src/engine/hooks.ts` and all fired `dispatchHooks` trigger strings across `src/` are documented.
  6. All `ChargenStepDef.kind` union members from `src/core/types.ts` are documented.

---

## 16. Schema v13 Additions (Phase 2 Generalization)

- **`CanonicalAppearanceSlot` & `AppearanceSlot`:** Widened `AppearanceSlot` to `CanonicalAppearanceSlot | (string & {})` so manifests can declare custom slots via `appearanceConfig.slots`.
- **`AppearanceConfigDef`:** `slots`, `adultOnlySlots`, `garmentStateFallbacks` (`proseSuffix`, `imageTagsSuffix`).
- **`ItemDef`:** `alwaysActive`, `equippable`, `immuneSlotGroupIds`, `actsAsSlotGroupIds`, `blocksItemTags`, `damagePoolGainMod`, `damagePoolGainMult`, `resourceCapExpr`, `shieldPool.label`, `splitResourceGain.promoteCueTemplate`, `petTemplate.resources`.
- **`CheckDef`:** `moduleFlag`.
- **`RoleDef`:** `defaultPlayerControlled`, `defaultFaction`.
- **`ResolutionDef` & `CheckDef` & `ItemDef`:** `unarmedWeapon` (`WeaponStatsDef`: `damageExpr`, `critDamageExpr`, `damageResource`, `damageType`, `attackAttr`, `requiresCapability`, `onHitActions`), `dcExpr`, `opposedDefendExpr`, `weapon`.
- **`ClassDef` & `SkillSystemDef`:** `startingSkillPts`, `defaultStartingPts`.
- **`EquipmentDef`:** `defaultLayerId`, `slotGroups[].clothingStateEnabled`, `slotGroups[].tidyActionLabel`, `slotGroups[].slots[].skipPenaltyWhen`.
- **`CurseDef`:** `removalRules[].proseCue`.

---

## 17. Schema v15 Additions (Character Lorebook & Story Start)

- **`ContextTemplateDef`:** `omitMetaLabelsInMemory`, `useFullStatLabelsInMemory`.
- **Canonical Appearance Slot:** `age` (base age descriptor slot).
- **`CharacterLorebookCategoryDef`:** `id`, `name`, `roles`, `when`, `default`, `enabled`.
- **`CharacterLorebookConfigDef`:** `enabled`, `categories`, `defaultCategoryName`, `forceActivateInScene`, `keywordActivateOffstage`, `dedupeFromMemory`, `includeReadableSystemLines`, `entryNameTemplate`.
- **`StoryStartConfigDef`:** `enabled`, `autoRollStage`, `autoRollWeather`, `defaultLaunchMode` (`'ai_scene' | 'editor_generate' | 'manual'`), `defaultScenarioId`, `aiModel`, `aiMaxTokens`, `aiTemperature`, `openingSystemPrompt`, `openingUserPromptTemplate`, `scenarios`.
- **`StoryStartScenarioDef`:** `id`, `label`, `summary`, `sceneMode`, `stageName`, `stageOverrides`, `rollStage`, `rollWeather`, `weather`, `worldOverrides`, `spawnPresetIds`, `encounterTemplateId`, `startTurns`, `primedCue`, `openingPrompt`, `openingProseTemplate`, `onStart`.
- **Fired Hook Trigger:** `onStoryStart` (dispatched by `prepareStoryWorldAndCast` when starting a story).

---

## 18. Schema v17 Additions (Settings, Conditionals & Observer Stage Sync)

- **`ConditionalFlag`:** `boolean | string` (safe expression evaluated against `actor`, `attr`, `mod`, `derived`, `res`, `resMax`, `flags`, `cond`, `world`, `stage`, and `settings`). Supported across `observer`, `sceneModes.*.observer`, `context`, `sceneModes.*.context`, and `storyStart` (`autoRollStage`, `autoRollWeather`).
- **`SettingOptionDef`:** `value`, `label`.
- **`SettingDef`:** `key`, `label`, `description`, `type` (`'boolean' | 'enum' | 'number'`), `default`, `options`, `min`, `max`, `step`, `group`, `when`.
- **`RulesetManifest.settings`:** Array of manifest-defined user `settings` surfaced in the System tab (`Settings` collapsible section) and via `/settings` & `/setting <key> [value|toggle|reset]`.
- **Stage/Location Detection (`ObserverConfigDef` & `SceneModeObserverOverrides`):** `trackStage` (`ConditionalFlag`), `autoApplyStage` (`ConditionalFlag`), `trackStageFields` (`string[]`).
- **Conditionals:** `stage.fields[].when`, `spendActions[].when`, `HookAction.when`, `setting(key, fallback)` expression built-in, and `settings.*` bindings across all runtime expression contexts and `aiPrompts`.
- **Fired Hook Trigger:** `onSettingChange` (dispatched when a user changes a setting via UI or `/setting`).

---

## 19. Schema v18 Additions (Combat Narrative Flow)

- **`ContextTemplateDef` & `SceneModeContextOverrides`:** `includeNextTurnInAn` (`ConditionalFlag`, hides premature `Next:` actor cues in combat Author's Note), `combatPacingCue` (`string`, tight per-beat pacing directive for single combat AI turns).
- **`ActorGeneratorConfigDef`:** `spawnEpithets` (`string[]`, prose-friendly epithets used by `spawnEncounter` for multi-spawns instead of numbered clones), `spawnEpithetsByRole` (`Record<string, string[]>`, per-role epithet pools merged on `extends`), and `spawnEpithetsByType` (`Record<string, string[]>`, per-enemy-type/species/preset/name-token epithet pools merged on `extends`).
- **`ActorGeneratorPresetDef` & `EncounterSpawnDef`:** `spawnEpithets` (`string[]`, per-preset or per-encounter-spawn epithet pool override with precedence: spawn > preset > `spawnEpithetsByType` > `spawnEpithetsByRole` > `spawnEpithets` > default).
- **Built-in Combat Settings:** `batchAiTurns` (default `true`, batches consecutive AI turns into one Enemy Wave) and `autoParagraphBreak` (default `true`, inserts a clean paragraph break after turns when `documentEdit` is granted).
- **`RelationshipDef`:** `edgeTypes[].conflictResourceKey`.
- **`TableDef`:** `shardSuffix`, `rollTabPriority`.
- **`StageDef`:** `weatherTables`, `defaultEventTableId`, `calendar` (`minutesPerHour`, `hoursPerDay`, `daysPerWeek`, `daysPerMonth`, `monthsPerYear`), `initialWorld`.
- **`UiConfigDef`:** `hudSections[].kind` adds `'inventory'`; `rollBuilder` adds `dcLabel`, `boostCommand`.
- **`ContentCreatorConfigDef`:** `appearanceSlots`.
- **`ActorGeneratorConfigDef` / `ActorGeneratorAxisDef` / `ActorGeneratorLevelScalingDef`:** `defaultRole`, `trainedSkillPts`, `juvenileWhenExpr`, `suppressAdultAppearanceWhenExpr`, `cliAliases`, `neutralEntryKeys`, `appearancePriority`, `shieldPool.key`, `asiStep`, `tierFlagKey`, `currencyResourceKey`, `currencyColumnKey`.

---

## 20. Schema v26 Additions (Gag Speech Filter)

- **`SpeechGagStyle`:** `'default' | 'muffled' | 'ring' | 'bit' | 'muzzle' | 'heavy' | 'sealed'`.
- **`SpeechGagConfigDef` (`RulesetManifest.speechGag`):** `enabled` (`ConditionalFlag`), `fullCapabilities` (`string[]`, default `['speech']`), `partialCapabilities` (`string[]`, default `['clear_speech']`), `partialBaseLevel` (`number`, `0..20`), `fullBaseLevel` (`number`, `0..20`), `tightnessStep` (`number`, `0..10`), `stackingBonus` (`number`, `0..10`), `preserveEmotes` (`boolean`), `preserveOoc` (`boolean`), `garbleActionQuotes` (`ConditionalFlag`), `partialHintInAn` (`ConditionalFlag`).
- **`RestraintDef`, `ItemRestraintConfigDef`, `ItemDef`, & `ConditionDef`:** `gagLevel` (`number`, `0..20`) and `gagStyle` (`SpeechGagStyle`).
- **Built-in Setting:** `gagSpeech` (`say_only` [default] / `say_and_do_quotes` / `off`, auto-surfaced whenever a ruleset supports speech/gag capabilities or defines `speechGag`).
- **Host Hook & CLI:** Registers `onTextAdventureInput` to muffle **Say** dialogue (and optional quoted **Do** dialogue), primes a one-turn Author's Note `Speech Note:` hint for **partial** gags only (never full gags), and adds `/say <text>`.
