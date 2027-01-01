// ---- RulesetManifest v1.5 Types & Runtime Interfaces ----

export type ImageRating = 'general' | 'sensitive' | 'questionable' | 'explicit';

export type GarmentState = 'intact' | 'disheveled' | 'shifted' | 'removed';

export type CanonicalAppearanceSlot =
  | 'style'
  | 'subject'
  | 'age'
  | 'species'
  | 'size'
  | 'build'
  | 'skin'
  | 'hair_color'
  | 'hair_style'
  | 'eye_color'
  | 'eyes_state'
  | 'ears'
  | 'horns'
  | 'wings'
  | 'tail'
  | 'expression'
  | 'pose'
  | 'anatomy_chest'
  | 'anatomy_front'
  | 'anatomy_rear'
  | 'chest_under'
  | 'intimate_front'
  | 'intimate_rear'
  | 'underwear_top'
  | 'underwear_bottom'
  | 'pelvis_gear'
  | 'legwear'
  | 'ankles'
  | 'footwear'
  | 'bottom'
  | 'legs_armor'
  | 'top'
  | 'shoulders'
  | 'arms'
  | 'forearms'
  | 'hands'
  | 'torso_armor'
  | 'waist'
  | 'full_outfit'
  | 'apron'
  | 'back'
  | 'outerwear'
  | 'full_enclosure'
  | 'outfit_color'
  | 'outfit_color_2'
  | 'ears_accessory'
  | 'nose'
  | 'mouth_inner'
  | 'mouth_outer'
  | 'eyewear'
  | 'headwear'
  | 'face_cover'
  | 'hood'
  | 'neck'
  | 'neck_accessory'
  | 'neck_restraint'
  | 'held_main'
  | 'held_off'
  | 'restraints_arms'
  | 'restraints_waist'
  | 'restraints_legs'
  | 'clothing_state'
  | 'markings'
  | 'surface'
  | 'aura'
  | 'device'
  | 'visibility'
  | 'other';

export type AppearanceSlot = CanonicalAppearanceSlot | (string & {});

export interface AppearanceSlotDef {
  id: AppearanceSlot;
  order: number;
  exclusive: boolean;
  occlusionDepth: number;
  occludes?: readonly AppearanceSlot[];
}

export interface AppearancePartDef {
  prose?: string;
  imageTags?: string;
  throughProse?: string;
  throughImageTags?: string;
  colorValue?: string;
  imageRating?: ImageRating;
  slot: AppearanceSlot;
  priority?: number;
  when?: string;
  showBeneath?: boolean;
  clear?: boolean;
  coversSlots?: AppearanceSlot[];
  occludesSlots?: AppearanceSlot[];
}

export interface AppearanceDef {
  prose?: string;
  imageTags?: string;
  throughProse?: string;
  throughImageTags?: string;
  colorValue?: string;
  imageRating?: ImageRating;
  slot?: AppearanceSlot;
  priority?: number;
  when?: string;
  showBeneath?: boolean;
  clear?: boolean;
  coversSlots?: AppearanceSlot[];
  occludesSlots?: AppearanceSlot[];
  parts?: AppearancePartDef[];
}

export interface ProfileFieldDef {
  key: string;
  label: string;
  itemLabels?: string[];
  memoryPrefix?: string;
  memorySuffix?: string;
  includeInSummary?: boolean;
  exposeToMemory?: boolean;
}

export interface AttributeOverrideDef {
  min?: number;
  max?: number;
  set?: number;
  disable?: boolean;
  defaultValue?: number;
  modExpr?: string;
}

export interface DerivedStatOverrideDef {
  formulaExpr?: string;
  min?: number;
  max?: number;
}

export interface ResourceOverrideDef {
  maxExpr?: string;
  startExpr?: string;
  label?: string;
}

export interface ModifierBundle {
  statMods?: Record<string, number>;
  statMults?: Record<string, number>;
  attributeOverrides?: Record<string, AttributeOverrideDef>;
  derivedStatOverrides?: Record<string, DerivedStatOverrideDef>;
  dieMod?: number;
  dieModWhen?: string;
  resultMod?: number;
  rollMods?: Record<string, number>;
  blocksCapabilities?: string[];
  sidelined?: boolean;
}

export interface ActorTemplateBase {
  key: string;
  label: string;
  description?: string;
  attributeOverrides?: Record<string, AttributeOverrideDef>;
  derivedStatOverrides?: Record<string, DerivedStatOverrideDef>;
  resourceOverrides?: Record<string, ResourceOverrideDef>;
  canSpendActions?: string[];
  narrative?: NarrativeHook;
  appearance?: AppearanceDef;
  aiBehaviorHints?: string[];
  hooks?: RuleHook[];
}

export interface CheckModCore {
  when?: string;
  dieMod?: number;
  dieModExpr?: string;
  resultMod?: number;
  resultModExpr?: string;
  rollMode?: 'advantage' | 'disadvantage';
  autoOutcome?: {
    id: string;
    label: string;
    narrativeHint?: string;
    actions?: HookAction[];
  };
}

export interface ActionDefBase {
  id: string;
  label: string;
  requiresExpr?: string;
  costResource?: string;
  costExpr?: string;
  actions: HookAction[];
}

export interface NarrativeHook {
  exposeTo?: 'none' | 'memory' | 'an' | 'event' | 'observer';
  proseCue?: string;
  secretUntilRevealed?: boolean;
  priority?: number;
  modes?: string[];
}

export interface AppearanceConfigDef {
  flagLookupKeys?: string[];
  transparentColorValues?: string[];
  underlayerThroughSlots?: AppearanceSlot[];
  throughTagSuffix?: string;
  imageTagsLabel?: string;
  slots?: AppearanceSlotDef[];
  adultOnlySlots?: string[];
  garmentStateFallbacks?: Record<string, { proseSuffix?: string; imageTagsSuffix?: string }>;
}

export type ConditionalFlag = boolean | string;

export interface SettingOptionDef {
  value: string;
  label?: string;
}

export interface SettingDef {
  key: string;
  label: string;
  description?: string;
  type: 'boolean' | 'enum' | 'number';
  default: boolean | string | number;
  options?: Array<SettingOptionDef | string>;
  min?: number;
  max?: number;
  step?: number;
  group?: string;
  when?: string;
}

export interface TargetListDef {
  id: string;
  label: string;
  roles?: string[];
  factionRelation?: 'self' | 'ally' | 'enemy' | 'neutral' | 'any';
  includeSelf?: boolean;
  when?: string;
}

export interface TargetingConfigDef {
  defaultListId?: string;
  lists?: TargetListDef[];
}

export interface ActionTargetingDef {
  mode: 'self' | 'single' | 'any' | 'none';
  preferredList?: string;
  preferredRoles?: string[];
  preferredFaction?: 'self' | 'ally' | 'enemy' | 'neutral' | 'any';
  onlyPreferredTargets?: boolean;
  blockedLists?: string[];
  blockedRoles?: string[];
  includeSelf?: boolean;
  targetWhen?: string;
}

export type SpeechGagStyle = 'default' | 'muffled' | 'ring' | 'bit' | 'muzzle' | 'heavy' | 'sealed';

export interface SpeechGagConfigDef {
  enabled?: ConditionalFlag;
  fullCapabilities?: string[];
  partialCapabilities?: string[];
  partialBaseLevel?: number;
  fullBaseLevel?: number;
  tightnessStep?: number;
  stackingBonus?: number;
  preserveEmotes?: boolean;
  preserveOoc?: boolean;
  garbleActionQuotes?: ConditionalFlag;
  partialHintInAn?: ConditionalFlag;
}

export interface RulesetManifest {
  schemaVersion: number;
  extends?: string;
  id: string;
  name: string;
  version: string;
  description: string;
  lorebookModeDefault: 'merge' | 'overwrite';
  modules?: Partial<Record<string, boolean>>;
  targeting?: TargetingConfigDef;
  settings?: SettingDef[];
  attributes: AttributeDef[];
  skills?: SkillSystemDef;
  conditions?: Record<string, ConditionDef>;
  derivedStats: DerivedStatDef[];
  resources: ResourceDef[];
  tracks?: TrackDef[];
  progression?: ProgressionDef;
  resolution: ResolutionDef;
  spendActions: SpendActionDef[];
  roles: Record<string, RoleDef>;
  classes?: Record<string, ClassDef>;
  items?: Record<string, ItemDef>;
  facilities?: Record<string, FacilityDef>;
  powers?: Record<string, PowerDef>;
  collections: CollectionsDef;
  chargen: ChargenStepDef[];
  equipment: EquipmentDef;
  anatomy?: AnatomyModelDef;
  restraints?: RestraintSystemDef;
  inventoryBudget?: InventoryBudgetDef;
  compositeUnits?: Record<string, CompositeUnitDef>;
  relationships?: RelationshipDef;
  tables?: Record<string, TableDef>;
  decks?: Record<string, DeckDef>;
  stage?: StageDef;
  sceneModes?: Record<string, SceneModeDef>;
  defaultSceneMode?: string;
  achievements?: Record<string, AchievementDef>;
  safetyOverride?: SafetyOverrideDef;
  hookGuardrails: { maxDepth: number; defaultOncePerTx: boolean };
  hooks: RuleHook[];
  companionSync: CompanionSyncDef;
  ui?: UiConfigDef;
  context: ContextTemplateDef;
  observer: ObserverConfigDef;
  appearanceConfig?: AppearanceConfigDef;
  aiPrompts?: Record<string, AiPromptEntry>;
  aiTurnActions?: AiTurnActionDef[];
  aiTurnPlanner?: AiTurnPlannerConfigDef;
  contentCreator?: ContentCreatorConfigDef;
  actorGenerator?: ActorGeneratorConfigDef;
  characterLorebook?: CharacterLorebookConfigDef;
  storyStart?: StoryStartConfigDef;
  speechGag?: SpeechGagConfigDef;
}

export interface StoryStartScenarioDef {
  id: string;
  label: string;
  summary?: string;
  sceneMode?: string;
  stageName?: string;
  stageOverrides?: Record<string, any>;
  rollStage?: boolean;
  rollWeather?: boolean;
  weather?: string;
  worldOverrides?: Partial<{ day: number; month: number; timeMinutes: number; period: string; weather: string }>;
  spawnPresetIds?: string[];
  encounterTemplateId?: string;
  startTurns?: boolean;
  primedCue?: string;
  openingPrompt?: string;
  openingProseTemplate?: string;
  onStart?: HookAction[];
}

export interface StoryStartConfigDef {
  enabled?: boolean;
  autoRollStage?: ConditionalFlag;
  autoRollWeather?: ConditionalFlag;
  defaultLaunchMode?: 'ai_scene' | 'editor_generate' | 'manual';
  defaultScenarioId?: string;
  aiModel?: string;
  aiMaxTokens?: number;
  aiTemperature?: number;
  openingSystemPrompt?: string;
  openingUserPromptTemplate?: string;
  scenarios?: StoryStartScenarioDef[];
}

export type HomebrewTargetSection =
  | 'items'
  | 'facilities'
  | 'powers'
  | 'conditions'
  | 'restraints'
  | 'tableAdditions';

export interface ContentCreatorTypeDef {
  id: string;
  label: string;
  targetSection: HomebrewTargetSection;
  description?: string;
  defaults?: Record<string, any>;
  fields?: string[];
  aiPromptHint?: string;
  aiExample?: Record<string, any>;
}

export interface ContentCreatorConfigDef {
  enabled?: boolean;
  aiDraftEnabled?: boolean;
  aiDraftModel?: string;
  aiDraftMaxTokens?: number;
  aiDraftTemperature?: number;
  types?: ContentCreatorTypeDef[];
  appearanceSlots?: AppearanceSlot[];
}

export interface ActorGeneratorAxisEffectsDef {
  attrArrayKey?: string;
  attrDeltas?: string[];
  attrBaselines?: string[];
  levelFromKey?: string;
  resourceMults?: Record<string, string>;
  shieldPool?: { key?: string; resource: string; ratioKey: string; label?: string };
  derivedMods?: Record<string, string>;
  skillMods?: Record<string, string>;
  trainedSkillCountKey?: string;
  flagKeys?: string[];
  traitsKey?: string;
  powersKey?: string;
  appearanceSlot?: AppearanceSlot;
  omitResourcesWhenKey?: { flagKey: string; resources: string[] };
}

export interface ActorGeneratorAxisDef {
  key: string;
  label: string;
  tableId?: string;
  tableByAxis?: { axisKey: string; tables: Record<string, string> };
  appliesToRoles?: string[];
  defaultEntryKey?: string;
  optional?: boolean;
  cliAliases?: string[];
  neutralEntryKeys?: string[];
  appearancePriority?: number;
  effects: ActorGeneratorAxisEffectsDef;
}

export interface ActorGeneratorLevelScalingDef {
  evenLevelAttrStep?: number;
  asiLevels?: number[];
  asiStep?: number;
  attrCap?: number;
  grantClassFeaturesToLevel?: boolean;
  tierTableId?: string;
  tierFlagKey?: string;
  currencyResourceKey?: string;
  currencyColumnKey?: string;
}

export interface ActorGeneratorExactAgeDef {
  enabled?: boolean;
  appliesToRoles?: string[];
  defaultAge?: number;
  minAge?: number;
  maxAge?: number;
  ageFlagKey?: string;
  ageAxisKey?: string;
  speciesAxisKey?: string;
  sizeAxisKey?: string;
}

export interface ActorGeneratorPresetDef {
  id: string;
  label: string;
  role: string;
  faction?: string;
  level?: number;
  age?: number;
  playerControlled?: boolean;
  archetype?: string;
  axisValues?: Record<string, string>;
  grantItems?: string[];
  spawnEpithets?: string[];
  runChargen?: boolean;
}

export interface EncounterSpawnDef {
  presetId?: string;
  role?: string;
  faction?: string;
  countExpr?: string;
  levelOffset?: number;
  axisValues?: Record<string, string>;
  namePrefix?: string;
  spawnEpithets?: string[];
}

export interface EncounterTemplateDef {
  id: string;
  label: string;
  mode?: string;
  startTurns?: boolean;
  venueTypes?: string[];
  spawns: EncounterSpawnDef[];
}

export interface ActorGeneratorAppearancePoolDef {
  slot: AppearanceSlot;
  tableId: string;
  tableByAxis?: { axisKey: string; tables: Record<string, string> };
  appliesToRoles?: string[];
  adultOnly?: boolean;
  priority?: number;
}

export interface ActorGeneratorConfigDef {
  enabled?: boolean;
  defaultRole?: string;
  defaultLevel?: number;
  maxLevel?: number;
  trainedSkillPts?: number;
  juvenileWhenExpr?: string;
  suppressAdultAppearanceWhenExpr?: string;
  axes?: ActorGeneratorAxisDef[];
  levelScaling?: ActorGeneratorLevelScalingDef;
  exactAge?: ActorGeneratorExactAgeDef;
  presets?: ActorGeneratorPresetDef[];
  encounterTemplates?: EncounterTemplateDef[];
  appearancePools?: ActorGeneratorAppearancePoolDef[];
  nameTablesByRole?: Record<string, string>;
  nameKeyAxes?: string[];
  nameTablesByKey?: Record<string, string>;
  spawnEpithets?: string[];
  spawnEpithetsByRole?: Record<string, string[]>;
  spawnEpithetsByType?: Record<string, string[]>;
  aiDraftEnabled?: boolean;
  aiDraftModel?: string;
  aiDraftMaxTokens?: number;
  aiDraftTemperature?: number;
  aiPromptHint?: string;
  aiExample?: Record<string, any>;
}

export interface RulesetOverlay {
  overlaySchemaVersion: number;
  targetRulesetId: string;
  updatedAt: string;
  items?: Record<string, ItemDef>;
  facilities?: Record<string, FacilityDef>;
  powers?: Record<string, PowerDef>;
  conditions?: Record<string, ConditionDef>;
  restraints?: Record<string, RestraintDef>;
  tableAdditions?: Record<string, Array<{
    id: string;
    range?: string;
    label: string;
    proseCue?: string;
    appearance?: AppearanceDef;
    values?: Record<string, number | string>;
    subtableRef?: string;
  }>>;
  meta?: Record<string, { section: HomebrewTargetSection; typeId: string; createdAt: string; updatedAt: string; notes?: string }>;
}

export type AiPromptEntry = AiPromptDef | AiPromptDef[];

export interface AiTurnPlannerConfigDef {
  enabledByDefault?: boolean;
  model?: string;
  maxTokens?: number;
  temperature?: number;
  promptRules?: string[];
  actionLocks?: Array<{ id: string; when: string; cueTemplate: string; forceActionId?: string }>;
}

export interface PendingTurnPlan {
  actorId: string;
  actorName: string;
  round: number;
  actionId: string;
  label: string;
  kind: 'check' | 'spend' | 'table' | 'item' | 'power' | 'narrative';
  targetId?: string;
  targetName?: string;
  attr?: string;
  intent?: string;
  outcomeId?: string;
  outcomeLabel?: string;
  total?: number;
  dc?: number;
  effectiveAttr?: number;
  defenderAttr?: number;
  modVal?: number;
  itemKey?: string;
  itemActionId?: string;
  powerKey?: string;
  powerActionId?: string;
  stagedActions: HookAction[];
  cue: string;
  plannedBy: 'ai' | 'fallback';
  batchedPlans?: PendingTurnPlan[];
}

export interface AiTurnActionDef {
  id: string;
  label: string;
  description?: string;
  kind: 'check' | 'spend' | 'table' | 'item' | 'power' | 'narrative';
  roles?: string[];
  when?: string;
  weightExpr?: string;
  checkId?: string;
  attrMode?: 'highest' | 'lowest' | 'random' | 'fixed';
  attr?: string;
  dcExpr?: string;
  targeting?: ActionTargetingDef;
  targetRoles?: string[];
  targetFaction?: 'enemy' | 'ally' | 'any';
  targetWhen?: string;
  preferOppositeControl?: boolean;
  preferTargetEdgeTypes?: string[];
  spendId?: string;
  tableId?: string;
  itemKey?: string;
  itemActionId?: string;
  powerKey?: string;
  powerActionId?: string;
  narrativeActions?: HookAction[];
  cueTemplate?: string;
  onOutcomeActions?: Record<string, HookAction[]>;
}

export interface AiPromptDef {
  systemPrompt: string;
  userPromptTemplate?: string;
  mode?: 'replace' | 'append';
  when?: string;
  priority?: number;
  maxChars?: number;
  fallback?: string;
}

export interface AttributeDef {
  key: string;
  label: string;
  shortLabel?: string;
  valueType?: 'number' | 'die_step';
  steps?: number[];
  min: number;
  max: number;
  defaultValue: number;
  modExpr: string;
  zeroAutoFail?: boolean;
  linkedResourceKey?: string;
  benchmarks?: Array<{ max: number; prose: string }>;
  showInHud?: boolean;
}

export interface DerivedStatDef {
  key: string;
  label: string;
  formulaExpr: string;
  overrideHookable?: boolean;
  min?: number;
  max?: number;
  showInHud?: boolean;
}

export interface ResourceDef {
  key: string;
  label: string;
  kind: 'pool' | 'currency' | 'counter' | 'tag_list';
  direction: 'deplete' | 'accumulate' | 'unbounded';
  min: number | null;
  maxExpr?: string | null;
  startExpr: string;
  nonStacking?: boolean;
  absorptionChain?: string[];
  overflowTo?: {
    targetType: 'resource' | 'attribute';
    key: string;
    onOverflow?: HookAction[];
  };
  denominations?: Array<{
    key: string;
    label: string;
    ratioToBase: number;
    weightPerUnit?: number;
  }>;
  onMaxCycle?: {
    resistCheckId?: string;
    resistDcExpr?: string;
    resetToExpr: string;
    cycleCounterKey?: string;
    incomingMultPerCycle?: number;
    actions: HookAction[];
  };
  regenPerHourExpr?: string;
  tickIntervalExpr?: string;
  decayPerMinuteExpr?: string;
  decayPerTurnExpr?: string;
  decayBlockedWhen?: string;
  spendLockedDuringLoss?: boolean;
  isDamagePool?: boolean;
  onReachMin?: HookAction[];
  showInHud?: boolean;
  thresholds?: Array<{
    id: string;
    priority: number;
    when: string;
    actions: HookAction[];
  }>;
  stateBands?: Array<{
    maxPct?: number;
    min?: number;
    max?: number;
    anCue: string;
    priority?: number;
    modes?: string[];
  }>;
}

export interface TrackDef {
  key: string;
  label: string;
  style: 'clock' | 'progress' | 'discrete_boxes';
  scope: 'actor' | 'stage' | 'world';
  segments?: number;
  boxes?: number;
  ticksPerBox?: number;
  progressCheckId?: string;
  boxValues?: number[];
  consequenceSlots?: Array<{
    key: string;
    label: string;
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
    modes?: string[];
  }>;
  onFull?: HookAction[];
}

export interface ProgressionDef {
  mode: 'xp_levels' | 'metacurrency' | 'usage_ticks' | 'point_buy';
  levelLabel?: string;
  xpCurveExpr?: string;
  enemyXpExpr?: string;
  usageCheckExpr?: string;
  usageGainExpr?: string;
  startingPoints?: number;
  disadvantageCap?: number;
  perArchetypeProgression?: boolean;
  maxLevelsPerSession?: number;
  archetypeXpTriggers?: Array<{
    archetypeKey: string;
    when: string;
    xpExpr: string;
  }>;
  raiseAttribute?: { resource: string; costExpr: string };
  onLevelUp?: HookAction[];
}

export interface WeaponStatsDef {
  damageExpr: string;
  critDamageExpr?: string;
  damageResource?: string;
  damageType?: string;
  attackAttr?: string;
  requiresCapability?: string;
  onHitActions?: HookAction[];
}

export interface ResolutionDef {
  defaultCheckId: string;
  defaultDc?: number;
  opposedProfBonusDerivedKey?: string;
  unarmedWeapon?: WeaponStatsDef;
  roundScales?: Record<string, { label: string; secondsPerRound: number; narrative?: NarrativeHook }>;
  defaultRoundScale?: string;
  initiativeSource?: {
    mode: 'roll' | 'deck' | 'fixed' | 'spotlight' | 'role_order';
    checkId?: string;
    deckId?: string;
    roleOrder?: string[];
    passesPerRoundExpr?: string;
    passSpacingExpr?: string;
    advanceMinutesOnRound?: number;
    autoAdvanceOnGeneration?: boolean;
    skipTurnWhen?: string;
  };
  checks: Record<string, CheckDef>;
  hitLocations?: Array<string | BodyZoneDef>;
  hitSeverityBands?: Array<{ maxPct: number; label: string }>;
  defeatConditions?: Array<{
    id: string;
    label: string;
    priority: number;
    when: string;
    actions: HookAction[];
  }>;
}

export interface BodyZoneDef {
  key: string;
  label: string;
  hitMod?: number;
  armorSlot?: string;
  dmgMult?: number;
  bypassArmor?: boolean;
  proportionExpr?: string;
  sizeExpr?: string;
  hpExpr?: string;
  vital?: boolean;
  capMainHpLossToLocation?: boolean;
  parentKey?: string;
  distalChildren?: string[];
  adjacentParts?: string[];
  carrySide?: 'left' | 'right' | 'center';
  wearerFitAttrs?: string[];
  damageTypeArmorKey?: Record<string, string>;
  locationResistances?: Record<string, number>;
  crippleThresholdExpr?: string;
  majorWoundCondition?: string;
  crippledCue?: string;
  narrative?: NarrativeHook;
}

export interface CheckModifierDef extends CheckModCore {
  id: string;
  when: string;
  onStartActions?: HookAction[];
  onFailActions?: HookAction[];
}

export interface CheckDef {
  id: string;
  label: string;
  mode: 'target_number' | 'opposed' | 'attack_vs_derived' | 'multi_axis' | 'deck_draw' | 'chained' | 'simulation';
  moduleFlag?: string;
  targeting?: ActionTargetingDef;
  defaultDc?: number;
  dcExpr?: string;
  opposedDefendExpr?: string;
  inputs?: Array<{
    key: string;
    label: string;
    kind: 'attribute' | 'skill' | 'enum' | 'actor' | 'item' | 'hit_location' | 'number' | 'string';
    options?: string[];
    defaultExpr?: string;
  }>;
  channels?: Record<string, DiceChannelDef>;
  variables?: Array<{ key: string; expr: string }>;
  dieMin?: number;
  rollModeSupport?: Array<'normal' | 'advantage' | 'disadvantage' | '2d6kh1' | 'bonus_penalty'>;
  allowedAttrs?: string[];
  modifiers?: CheckModifierDef[];
  postRollPick?: {
    sumCount?: number;
    effectDieCount?: number;
    hitchFace?: number;
  };
  totalExpr?: string;
  durationSecondsExpr?: string;
  attackHitBands?: {
    baseDefenseExpr: string;
    totalDefenseExpr: string;
    onArmorOnlyHit: HookAction[];
  };
  axes?: Record<string, string>;
  outcomes?: Array<{
    id: string;
    label: string;
    when: string;
    isFailure?: boolean;
    resultSummaryExpr?: string;
    narrativeHint?: string;
    outputs?: Record<string, string>;
    itemMutations?: Array<{ prop: string; expr: string }>;
    actions?: HookAction[];
  }>;
  secondaryOutcomes?: Array<{
    id: string;
    label: string;
    when: string;
    narrativeHint?: string;
    actions: HookAction[];
  }>;
  pushRoll?: {
    allowedWhen?: string;
    costExpr?: string;
    rerollFilterExpr?: string;
    addChannel?: string;
    onPush?: HookAction[];
    onPushFail?: HookAction[];
  };
  steps?: ChainedStepDef[];
  sideAggregation?: 'sum' | 'highest' | 'individual';
  allowVoluntaryConcede?: boolean;
  attackerCanSpend?: boolean;
  defenderCanSpend?: boolean;
  tieOutcome?: 'stalemate' | 'defender_wins' | 'attacker_wins';
  onWin?: HookAction[];
  onLose?: HookAction[];
  onConcede?: HookAction[];
}

export interface DiceChannelDef {
  diceExpr: string;
  faces?: Array<number | Record<string, number>>;
  keep?: string;
  tag?: string;
  when?: string;
}

export interface ChainedStepDef {
  id: string;
  label: string;
  checkId?: string;
  when?: string;
  onPass?: 'continue' | 'stop' | HookAction[];
  onFail?: 'continue' | 'stop' | HookAction[];
  actions?: HookAction[];
}

export interface SpendActionDef extends ActionDefBase {
  timing: 'anytime' | 'pre_roll' | 'post_roll';
  resource: string;
  costExpr: string;
  when?: string;
  payoutResource?: string;
  payoutExpr?: string;
  choices?: Array<{ key: string; label: string; kind: 'attribute' | 'enum' | 'actor' | 'table' | 'number'; options?: string[] }>;
  narrative?: NarrativeHook;
}

export interface ItemCombatModDef extends CheckModCore {
  checkIds?: string[];
  combatKinds?: string[];
  dieRemap?: Record<string, number>;
  spendDieRemap?: Record<string, Record<string, number>>;
  favorSpendDieRemap?: Record<string, number>;
  autoFailFaces?: number[];
  attrSubstitute?: { from?: string; to: string };
  allowAnyAttr?: boolean;
  allowedAttrs?: string[];
  noDivideStress?: boolean;
  stressDivisorMod?: number;
  autoWinWhen?: string;
  autoFailWhen?: string;
  overrideTotalExpr?: string;
  targetExplosion?: string;
  zeroStressOnWin?: boolean;
  zeroStressOnFail?: boolean;
  allowAttackerSpend?: boolean;
  blockDefenderSpend?: boolean;
  bonusResultExpr?: string;
}

export interface ItemTimerDef {
  id: string;
  intervalMinutes?: number;
  intervalExpr?: string;
  delayMinutes?: number;
  repeating?: boolean;
  activeModes?: string[];
  when?: string;
  actions: HookAction[];
}

export interface ItemModeDef extends ModifierBundle {
  id: string;
  label: string;
  appearance?: AppearanceDef;
  dotResource?: {
    resource: string;
    perMinute?: number;
    perMinuteExpr?: string;
    when?: string;
    maxTarget?: number;
    minTarget?: number;
    sourceTag?: string;
  };
  narrative?: NarrativeHook;
  onEnter?: HookAction[];
  onExit?: HookAction[];
  hooks?: RuleHook[];
}

export interface ItemChoiceOptionDef {
  value: string;
  label: string;
  actions?: HookAction[];
}

export interface ItemChoiceDef {
  key: string;
  label: string;
  kind: 'options' | 'attribute' | 'class' | 'table' | 'stage_field_options' | 'actor';
  options?: Array<string | ItemChoiceOptionDef>;
  tableId?: string;
  stageField?: string;
  random?: boolean;
  defaultValue?: string;
}

export interface ItemActiveActionDef extends ActionDefBase {
  charges?: number;
  chargeReset?: 'session' | 'rest' | 'never';
  cooldownMinutes?: number;
  consumable?: boolean;
  targetRequired?: boolean;
  targeting?: ActionTargetingDef;
  turnOnly?: boolean;
  opensCostumePicker?: {
    freeCost?: boolean;
    category?: 'all' | 'primary' | 'accessory';
    tags?: string[];
  };
  choices?: ItemChoiceDef[];
}

export interface ItemRestraintConfigDef {
  zones?: string[];
  tightness?: number;
  maxTightness?: number;
  cutResistant?: boolean;
  lock?: LockDef;
  escapeMethods?: RestraintDef['escapeMethods'];
  destroyOnEscape?: boolean;
  bindOnEquip?: boolean;
  gagLevel?: number;
  gagStyle?: SpeechGagStyle;
  onTurnTick?: HookAction[];
}

export interface ItemDef extends ModifierBundle {
  key: string;
  name: string;
  kind?: 'equipment' | 'tool' | 'consumable' | 'technique' | 'curse' | 'pet' | 'uniform' | 'facility' | 'costume' | 'restraint';
  scope?: 'actor' | 'stage';
  rollCode?: string;
  slot?: string;
  layerId?: string;
  tags?: string[];
  summary: string;
  restraint?: ItemRestraintConfigDef;
  allowedRoles?: string[];
  allowedClasses?: string[];
  costumeCategory?: 'primary' | 'accessory';
  equipCostResource?: string;
  equipCostExpr?: string;
  equipCostMods?: Array<{ matchKeys?: string[]; matchTags?: string[]; mult?: number; set?: number; add?: number }>;
  equipRequiresExpr?: string;
  equipRequiresSummary?: string;
  revertsToUniform?: boolean;
  alwaysActive?: boolean;
  equippable?: boolean;
  cursed?: boolean;
  locked?: boolean;
  autoEquip?: boolean;
  actsAsUniform?: boolean;
  immuneUniformPenalty?: boolean;
  immuneSlotGroupIds?: string[];
  actsAsSlotGroupIds?: string[];
  blocksItemTags?: string[];
  autoFailFaces?: number[];
  stressTakenMod?: number;
  stressTakenMult?: number;
  stressCapExpr?: string;
  damagePoolGainMod?: number;
  damagePoolGainMult?: number;
  resourceCapExpr?: Record<string, string>;
  damageTypeImmunities?: string[];
  gagLevel?: number;
  gagStyle?: SpeechGagStyle;
  resourceGainMod?: Record<string, number>;
  resourceGainMult?: Record<string, number>;
  blockResourceGain?: string[];
  blockResourceSpend?: string[];
  blockResourceLoss?: string[];
  blockSpendActions?: string[];
  decayRateMult?: Record<string, number>;
  shieldPool?: { key: string; max: number; label?: string; onBreak?: HookAction[] };
  splitResourceGain?: { resource: string; ratio: number; counterKey: string; promoteAt?: number; promoteRole?: string; promoteName?: string; promoteTraits?: string[]; promoteCueTemplate?: string };
  petTemplate?: { name: string; role?: string; attrs?: Record<string, number>; traits?: string[]; spirit?: number; resources?: Record<string, number> };
  combat?: ItemCombatModDef;
  weapon?: WeaponStatsDef;
  modes?: ItemModeDef[];
  timers?: ItemTimerDef[];
  targeting?: ActionTargetingDef;
  activeActions?: ItemActiveActionDef[];
  onEquip?: HookAction[];
  onUnequip?: HookAction[];
  hooks?: RuleHook[];
  narrative?: NarrativeHook;
  appearance?: AppearanceDef;
  damagedAppearance?: AppearanceDef;
  disheveledAppearance?: AppearanceDef;
  shiftedAppearance?: AppearanceDef;
}

export type FacilityDef = ItemDef;

export interface PowerDef extends ItemDef {
  disabledWhen?: string;
  powerCategory?: string;
}

export interface TimedEffectRuntime extends ModifierBundle {
  id: string;
  label: string;
  sourceKey?: string;
  remainingMinutes: number;
  dotResource?: { resource: string; perMinute: number; sourceTag?: string };
  tempClassSwap?: { fromClass?: string; toClass: string; prevArchetypes?: string[] };
  appearance?: AppearanceDef;
  onExpire?: HookAction[];
}

export interface ClassFeatureDef {
  level: number;
  key: string;
  label: string;
  summary?: string;
  narrative?: NarrativeHook;
  hooks?: RuleHook[];
}

export interface ClassDef extends ActorTemplateBase {
  allowedRoles?: string[];
  primaryAttrs?: string[];
  hitDie?: number;
  statMods?: Record<string, number>;
  savingThrows?: string[];
  startingSkills?: string[];
  startingSkillPts?: number;
  skillChoices?: { count: number; pool?: string[] };
  spellcasting?: { ability?: string; spellPool?: string[]; startingSpellCount?: number };
  startingItems?: Array<Record<string, any>>;
  flagRolls?: Record<string, string>;
  features?: ClassFeatureDef[];
  subclasses?: Record<string, { key: string; label: string; unlockLevel?: number; features?: ClassFeatureDef[] }>;
}

export interface RoleDef extends ActorTemplateBase {
  uniqueInStage?: boolean;
  defaultName?: string;
  defaultFaction?: string;
  defaultPlayerControlled?: boolean;
  allowClasses?: boolean;
  classCount?: number;
  archetypeLabel?: string;
  allowedClasses?: string[];
  attributes?: string[];
  derivedStats?: string[];
  resources?: string[];
  statRollExpr?: string | Record<string, string>;
  checks?: string[];
  slotGroups?: string[];
  profileFields?: ProfileFieldDef[];
  defaultInventory?: Array<Record<string, any>>;
  hooks: RuleHook[];
}

export interface CollectionsDef {
  archetypes: {
    label: string;
    count: number;
    allowDuplicates: boolean;
    recalcStatsOnChange: boolean;
    trackIndependentLevel?: boolean;
  };
  traits: {
    label: string;
    defaultCount: number;
    maxCount?: number;
    overflowPolicy?: 'reject' | 'evict_random';
    allowPointCost?: boolean;
    allowTriggerCheck?: boolean;
  };
  secondaryTraits?: Array<{ key: string; label: string; maxCount?: number }>;
}

export interface TraitDef {
  key: string;
  name: string;
  category: string;
  summary: string;
  pointCost?: number;
  bypassCapabilities?: string[];
  triggerCheck?: {
    checkId: string;
    targetExpr: string;
    onFail: HookAction[];
  };
  narrative?: NarrativeHook;
  appearance?: AppearanceDef;
  hooks?: RuleHook[];
}

export interface ChargenManualFieldPrompt {
  key: string;
  label: string;
  expr?: string;
  min: number;
  max: number;
  fixed?: boolean;
  placeholder?: string;
}

export interface ChargenStepDef {
  id: string;
  label: string;
  kind: 'pick_role' | 'roll_attributes' | 'point_buy' | 'pick_or_roll_archetypes' | 'roll_table' | 'roll_flag' | 'pick_skills' | 'pick_spells' | 'grant_items' | 'loop_age_years' | 'roll_biometrics' | 'finalize';
  chanceExpr?: string;
  config: Record<string, any>;
}

export interface WearModelDef {
  kind: 'usage_die' | 'scalar' | 'by_damage_type';
  steps?: number[];
  stepDownOn?: number[];
  max?: number;
  byDamageType?: Record<string, number | null>;
  degradationBands?: Array<{
    maxPct: number;
    label: string;
    statMods?: Record<string, number>;
    statMults?: Record<string, number>;
    applyCondition?: string;
    narrative?: NarrativeHook;
  }>;
}

export interface EquipmentDef {
  defaultLayerId?: string;
  slotGroups: Array<{
    id: string;
    label: string;
    slots: Array<{ key: string; label: string; missingPenalty?: number; skipPenaltyWhen?: string; pairedWith?: string; appearance?: AppearanceDef }>;
    penaltiesApplyTo?: 'dieMod' | 'resultMod' | 'none';
    penaltiesActiveWhen?: string;
    memorySummaryWhenIntact?: string;
    isUniformGroup?: boolean;
    clothingStateEnabled?: boolean;
    tidyActionLabel?: string;
    hideFromSimpleInventory?: boolean;
  }>;
  costumeConfig?: {
    primarySlot?: string;
    accessorySlot?: string;
    layerId?: string;
    conditionKey?: string;
    defaultCostResource?: string;
    revertMessage?: string;
    showCostumeButton?: boolean;
  };
  layers?: Array<{
    id: string;
    order: number;
    occludesLower?: boolean;
    requiresUnderLayer?: string[];
    blocksLayers?: string[];
  }>;
  capabilities?: string[];
  modeCategories?: Array<{
    id: string;
    exclusive: boolean;
    precedence: number;
  }>;
  defaultWearModel?: WearModelDef;
}

export interface LockDef {
  lockType: 'simple' | 'gold' | 'runic' | 'crystal' | 'cyber' | 'ancient' | 'cursed' | 'custom';
  keyTags?: string[];
  keyholderActorId?: string;
  pickable?: boolean;
  pickCheckId?: string;
  pickDcExpr?: string;
  requiresCapabilities?: string[];
  requiresToolTag?: string;
  requiresExpr?: string;
  escapeRateMult?: number;
  unlockAtMinutes?: number;
  narrative?: NarrativeHook;
  onUnlockFail?: HookAction[];
}

export interface CurseDef {
  bindOnEquip: boolean;
  hiddenUntilEquipped?: boolean;
  forceEquipOnTrigger?: boolean;
  preventsSlotReplace?: boolean;
  blocksRestRecovery?: boolean;
  removalMode?: 'any' | 'all';
  removalRules: Array<{
    kind: 'spell' | 'item' | 'shrine' | 'quota' | 'check' | 'actor_command' | 'duration';
    tagOrExpr: string;
    proseCue?: string;
  }>;
  tickIntervalExpr?: string;
  gagLevel?: number;
  gagStyle?: SpeechGagStyle;
  narrative?: NarrativeHook;
  appearance?: AppearanceDef;
  onTick?: HookAction[];
  onEquip?: HookAction[];
  onRemove?: HookAction[];
}

export interface RestraintDef {
  zones: string[];
  layerId: string;
  tightness: number;
  maxTightness?: number;
  wear: WearModelDef | number;
  cutResistant?: boolean;
  blocksCapabilities: string[];
  gagLevel?: number;
  gagStyle?: SpeechGagStyle;
  lock?: LockDef;
  curse?: CurseDef;
  narrative?: NarrativeHook;
  appearance?: AppearanceDef;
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

export interface RestraintSystemDef {
  enforceOuterLayerOcclusion: boolean;
  defaultStruggleCheckId?: string;
  defaultPickCheckId?: string;
  defaultCutCheckId?: string;
  defaultAllyRescueCheckId?: string;
  defaultEscapeDc?: number;
  tightnessPenaltyPerStep?: number;
  restraints: Record<string, RestraintDef>;
}

export interface SkillDef {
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
  pointCurveExpr?: string;
  passiveEffects?: HookAction[];
  prerequisites?: Array<{
    kind: 'attr' | 'skill' | 'trait' | 'chargen_only';
    key?: string;
    min?: number;
  }>;
}

export interface SkillSystemDef {
  defaultCheckId?: string;
  defaultStartingPts?: number;
  skills: Record<string, SkillDef>;
}

export interface AnatomyModelDef {
  biometrics: Array<{
    key: string;
    label: string;
    rollOrFormulaExpr: string;
    unit?: string;
    min?: number;
    max?: number;
    optimalTarget?: number;
    benchmarks?: Array<{ max: number; prose: string }>;
  }>;
  zones: Record<string, BodyZoneDef>;
  mainHpResourceKey?: string;
  garmentFitToleranceDefault?: number;
  degradeToItemKey?: string;
}

export interface ConditionDef extends ModifierBundle {
  key: string;
  label: string;
  stacking?: 'additive' | 'highest' | 'non_stacking' | 'refresh';
  opposes?: string[];
  precedenceKeys?: string[];
  tickIntervalExpr?: string;
  gagLevel?: number;
  gagStyle?: SpeechGagStyle;
  narrative?: NarrativeHook;
  appearance?: AppearanceDef;
  onTick?: HookAction[];
  onExpire?: HookAction[];
}

export interface CompositeUnitDef {
  key: string;
  label: string;
  memberCountExpr: string;
  memberArchetypeKey: string;
  reducers: Record<string, 'sum' | 'avg' | 'min' | 'max'>;
  roundScale?: string;
  narrative?: NarrativeHook;
}

export interface InventoryBudgetDef {
  mode: 'unlimited' | 'slots' | 'weight_tiers' | 'retroactive_load';
  capacityExpr?: string;
  conditionsOccupySlots?: boolean;
  containers?: {
    enabled: boolean;
    enforceWeightCap?: boolean;
    enforceVolumeCap?: boolean;
    enforceCoinCap?: boolean;
    balanceZones?: string[];
  };
  tiers?: Array<{
    key: string;
    label: string;
    maxLoadExpr: string;
    statMods?: Record<string, number>;
    statMults?: Record<string, number>;
    rollMods?: Record<string, number>;
    narrative?: NarrativeHook;
  }>;
}

export interface RelationshipDef {
  edgeTypes: Array<{
    key: string;
    label: string;
    directed: boolean;
    allowMutual: boolean;
    allowMultipleSources: boolean;
    weighted?: boolean;
    minValue?: number;
    maxValue?: number;
    defaultValue?: number;
    spendable?: boolean;
    proseTemplate?: string;
    priority?: number;
    modes?: string[];
    conflictCheckId?: string;
    conflictResourceKey?: string;
    conflictStressRecipient?: 'target' | 'loser';
    hooks: RuleHook[];
  }>;
}

export interface TableSubOptionDef {
  label: string;
  proseCue?: string;
  appearance?: AppearanceDef;
  values?: Record<string, number | string>;
  subtableRef?: string;
  effects?: HookAction[];
  subOptions?: TableSubOptionDef[];
}

export interface TableDef {
  id: string;
  label: string;
  kind: 'list_1d' | 'matrix_2d' | 'sharded_table';
  dice?: string;
  totalEntries?: number;
  shardPrefix?: string;
  shardSuffix?: string;
  shardSize?: number;
  rollTabPriority?: number;
  shardIndex?: Array<{ min: number; max: number; entryName: string }>;
  shardFormat?: 'json' | 'compact_tsv';
  memoizeScope?: 'none' | 'actor' | 'world';
  memoizeKeyExpr?: string;
  appearanceTemplate?: AppearanceDef;
  positionalAppearanceTemplates?: AppearanceDef[];
  positionalMinCount?: number;
  columns?: string[];
  entries?: Array<{
    range: string;
    label: string;
    proseCue?: string;
    appearance?: AppearanceDef;
    values?: Record<string, number | string>;
    subtableRef?: string;
    effects?: HookAction[];
    subOptions?: TableSubOptionDef[];
  }>;
  rows?: Array<number | string>;
  cols?: Array<number | string>;
  cells?: Array<Array<number | string>>;
  cellSubOptions?: Record<string, TableSubOptionDef[]>;
}

export interface DeckDef {
  id: string;
  label: string;
  autoReshuffleOnEmpty: boolean;
  reshuffleOnCardTags?: string[];
  supportsHand: boolean;
  cards: Array<{
    id: string;
    label: string;
    rank?: string | number;
    suit?: string;
    arcana?: 'major' | 'minor';
    value?: number;
    tags?: string[];
    proseCue?: string;
    reversedCue?: string;
    effects?: HookAction[];
  }>;
}

export interface StageDef {
  label: string;
  defaultName?: string;
  encounterFillRole?: string;
  encounterFillLabel?: string;
  worldWeatherTableId?: string;
  weatherTables?: Record<string, string>;
  defaultEventTableId?: string;
  calendar?: { minutesPerHour?: number; hoursPerDay?: number; daysPerWeek?: number; daysPerMonth?: number; monthsPerYear?: number };
  initialWorld?: { timeMinutes?: number; period?: string; day?: number; month?: number; weather?: string };
  fields: Array<{
    key: string;
    label: string;
    kind: 'string' | 'number' | 'enum' | 'table_ref' | 'list';
    options?: string[];
    defaultValue?: any;
    rollTableId?: string;
    rollExpr?: string;
    dependsOnField?: string;
    tableByFieldValue?: Record<string, string>;
    rollCount?: number;
    syncToFacilities?: boolean;
    when?: string;
    narrative?: NarrativeHook;
  }>;
  dynamicTables?: Record<string, string>;
  encounterTableSize?: number;
  defaultItemTableId?: string;
  eventSpendIds?: { random?: string; normal?: string };
  worldClockPeriods?: Array<{ maxMinute: number; period: string; isNight: boolean }>;
  memoryTemplate?: string;
}

export interface SceneModeContextOverrides {
  includeNumericStatsInMemory?: ConditionalFlag;
  includeAppearanceInMemory?: ConditionalFlag;
  includeImageTagsInMemory?: ConditionalFlag;
  includeLoadoutInMemory?: ConditionalFlag;
  includeRelationsInMemory?: ConditionalFlag;
  includeUniformPenaltiesInAn?: ConditionalFlag;
  includeNextTurnInAn?: ConditionalFlag;
  combatPacingCue?: string;
  maxMemoryChars?: number;
  maxAnChars?: number;
  priorityOverrides?: {
    stats?: number;
    appearance?: number;
    imageTags?: number;
    behavior?: number;
    loadout?: number;
    relations?: number;
    benchmarks?: number;
    stateCues?: number;
    constraints?: number;
    damagedZones?: number;
    uniformPenalties?: number;
  };
}

export interface SceneModeObserverOverrides {
  enabled?: ConditionalFlag;
  trackedResources?: string[];
  trackConditions?: string[];
  trackSlotDamage?: ConditionalFlag;
  trackClothingState?: ConditionalFlag;
  trackAchievements?: ConditionalFlag;
  maxAchievementCandidates?: number;
  requireAchievementEvidence?: boolean;
  trackRelationships?: string[];
  trackedTracks?: string[];
  maxDeltaPerTurn?: number;
  maxRelationshipDeltaPerTurn?: number;
  maxTrackDeltaPerTurn?: number;
  suggestSceneMode?: ConditionalFlag;
  autoSwitchMode?: ConditionalFlag;
  suggestNewNpcs?: ConditionalFlag;
  suppressDamagePoolDeltas?: ConditionalFlag;
  trackStage?: ConditionalFlag;
  autoApplyStage?: ConditionalFlag;
  trackStageFields?: string[];
  promptRules?: string[];
}

export interface SceneModeDef {
  label: string;
  description?: string;
  turnsMode?: 'active' | 'paused' | 'unchanged';
  aiPlanner?: 'enabled' | 'disabled' | 'unchanged';
  roundScale?: string;
  context?: SceneModeContextOverrides;
  observer?: SceneModeObserverOverrides;
  onEnter?: HookAction[];
  onExit?: HookAction[];
}

export interface AchievementDef {
  key: string;
  title: string;
  description?: string;
  criteria: string;
  aiEvaluated?: boolean;
  when?: string;
  modes?: string[];
  roles?: string[];
  scope?: 'actor' | 'world';
  tier?: string;
  repeatable?: boolean;
  hidden?: boolean;
  exposeTitleInMemory?: boolean;
  priority?: number;
  cueText?: string;
  onUnlock?: HookAction[];
}

export interface SafetyOverrideDef {
  command?: string;
  lines?: string[];
  veils?: string[];
  fadeToBlackOnTrigger?: boolean;
  actions?: HookAction[];
}

export interface RuleHook {
  id: string;
  trigger: string;
  priority?: number;
  when?: string;
  oncePerTx?: boolean;
  noCascade?: boolean;
  actions: HookAction[];
}

export type HookAction = Record<string, any> & { op: string };

export interface CompanionSyncDef {
  castDefaultRole: string;
  timeTickOnWthMinutes: boolean;
  exposeWthWeatherAndDate: boolean;
}

export interface UiConfigDef {
  panelTitle?: string;
  actorSwitcher?: boolean;
  actorCreateRoles?: string[];
  barColors?: Record<string, string>;
  tabs?: Array<{ id: string; label: string; enabled?: boolean }>;
  hudSections?: Array<{
    id: string;
    label: string;
    kind:
      | 'attributes'
      | 'resources'
      | 'tracks'
      | 'derived'
      | 'restraints'
      | 'body_zones'
      | 'skills'
      | 'decks'
      | 'relationships'
      | 'conditions'
      | 'powers'
      | 'inventory'
      | 'status_badges'
      | 'action_groups'
      | 'stage_world'
      | 'turns'
      | 'log'
      | 'constraints';
    widget?: 'bar' | 'pips' | 'boxes' | 'chips' | 'cards' | 'compact_list';
    keys?: string[];
    onlyWhenNonDefault?: boolean;
  }>;
  statusBadges?: Array<{
    id: string;
    labelExpr: string;
    when: string;
    tone?: 'info' | 'warn' | 'danger';
  }>;
  actionGroups?: Array<{
    id: string;
    label: string;
    when?: string;
    collapsed?: boolean;
    targetActorPicker?: boolean;
    targetRoles?: string[];
    buttons: Array<{
      label: string;
      command: string;
      style?: 'primary' | 'accent' | 'secondary' | 'danger';
      when?: string;
    }>;
  }>;
  rollBuilder?: {
    showAttrPicker?: boolean;
    showDcPicker?: boolean;
    dcLabel?: string;
    dcPresets?: number[];
    showBoostToggle?: boolean;
    boostSpendId?: string;
    boostCommand?: string;
    boostLabel?: string;
  };
  timeAdvanceButtons?: Array<{ label: string; minutes: number }>;
  profileFields?: ProfileFieldDef[];
  sheet?: {
    nameInput?: {
      enabled: boolean;
      label?: string;
      placeholder?: string;
      buttonLabel?: string;
      placement?: 'top' | 'header' | 'after_stats' | 'profile';
      maxLength?: number;
      when?: string;
    };
    skills?: {
      topCount?: number;
      sortByMod?: boolean;
      allowExpandAll?: boolean;
      expandLabel?: string;
      collapseLabel?: string;
    };
  };
  quickActions?: Array<{
    id: string;
    label: string;
    command?: string;
    targetKind?: 'check' | 'spend' | 'table' | 'safety';
    targetId?: string;
    when?: string;
  }>;
  bottomBar?: {
    enabled?: boolean;
    summaryExprs?: string[];
    maxQuickActions?: number;
  };
  nodeBudget?: {
    maxVisibleListRows?: number;
    maxLogEntries?: number;
    wizardPageSize?: number;
    maxActorButtons?: number;
    maxTabs?: number;
    maxModeButtons?: number;
    maxBadges?: number;
    maxActionGroups?: number;
    maxActionButtons?: number;
    costumePageSize?: number;
  };
}

export interface ContextTemplateDef {
  boxPrefix: string;
  genreCue?: string;
  maxAnChars?: number;
  maxMemoryChars?: number;
  maxInSceneActors?: number;
  compactBodyAndRestraints?: boolean;
  includeAppearanceInMemory?: ConditionalFlag;
  includeImageTagsInMemory?: ConditionalFlag;
  includeNumericStatsInMemory?: ConditionalFlag;
  includeNextTurnInAn?: ConditionalFlag;
  combatPacingCue?: string;
  omitMetaLabelsInMemory?: boolean;
  useFullStatLabelsInMemory?: boolean;
  statScaleNote?: string;
  narrativeTermHints?: Record<string, string>;
  weatherLabelExpr?: string;
  inSceneSummaryLines?: Array<{ label?: string; expr: string; when?: string }>;
  anLines: Array<{ label: string; expr: string; when?: string; priority?: number }>;
  memoryLines: Array<{ label: string; expr: string; when?: string; priority?: number }>;
}

export interface ObserverConfigDef {
  trackedResources: string[];
  model?: string;
  temperature?: number;
  maxTokens?: number;
  autoStopMarkers?: string[];
  maxDeltaPerTurn?: number;
  maxExtraJsonFields?: number;
  trackConditions?: string[];
  trackSlotDamage?: ConditionalFlag;
  trackClothingState?: ConditionalFlag;
  trackAchievements?: ConditionalFlag;
  maxAchievementCandidates?: number;
  requireAchievementEvidence?: boolean;
  trackRelationships?: string[];
  trackedTracks?: string[];
  maxRelationshipDeltaPerTurn?: number;
  maxTrackDeltaPerTurn?: number;
  suggestSceneMode?: ConditionalFlag;
  autoSwitchMode?: ConditionalFlag;
  suggestNewNpcs?: ConditionalFlag;
  trackStage?: ConditionalFlag;
  autoApplyStage?: ConditionalFlag;
  trackStageFields?: string[];
  dedupeDeterministicEvents?: boolean;
  autoRollIntent?: boolean;
  extraJsonFields: Record<string, { type: 'number' | 'string' | 'boolean' | 'string[]' | 'object[]'; default: any; instruction: string }>;
  promptRules: string[];
  doIntentCategories: Array<{ key: string; description: string; routeToCheckId?: string }>;
}

export interface CharacterLorebookCategoryDef {
  id: string;
  name: string;
  roles?: string[];
  when?: string;
  default?: boolean;
  enabled?: boolean;
}

export interface CharacterLorebookConfigDef {
  enabled: boolean;
  categories: CharacterLorebookCategoryDef[];
  defaultCategoryName?: string;
  forceActivateInScene?: boolean;
  keywordActivateOffstage?: boolean;
  dedupeFromMemory?: boolean;
  includeReadableSystemLines?: boolean;
  entryNameTemplate?: string;
}

// ---- Runtime Types ----

export interface Rng {
  nextFloat(): number;
  rollDie(sides: number): number;
}

export interface AstNode {
  type: string;
  [k: string]: any;
}

export interface EvalResult {
  value: any;
  warnings: string[];
  steps: number;
}

export interface ValidationReport {
  ok: boolean;
  errors: string[];
  warnings: string[];
}

export interface CompiledRuleset {
  id: string;
  manifest: RulesetManifest;
  contentHash: string;
  astCache: Map<string, AstNode>;
  derivedOrder: string[];
  biometricOrder: string[];
  layerOrder: Array<{ id: string; order: number; occludesLower?: boolean; requiresUnderLayer?: string[]; blocksLayers?: string[] }>;
  zoneMap: Map<string, BodyZoneDef>;
  conditionMap: Map<string, ConditionDef>;
  opposesMap: Map<string, string[]>;
  featureFlags: Record<string, boolean>;
}

export interface ActorProfileMods {
  derivedMods?: Record<string, number>;
  skillMods?: Record<string, number>;
  resourceMults?: Record<string, number>;
  omittedResources?: string[];
  appearanceEntries?: AppearanceDef[];
}

export interface ActorRuntimeState {
  id: string;
  name: string;
  role: string;
  faction?: string;
  inScene: boolean;
  playerControlled?: boolean;
  level: number;
  archetypes: string[];
  archetypeLevels: Record<string, number>;
  archetypeXp: Record<string, number>;
  traits: string[];
  attr: Record<string, number>;
  res: Record<string, number>;
  resMax: Record<string, number>;
  bodyPartHp: Record<string, number>;
  disabledZones: string[];
  skillState: Record<string, { pts: number; lcRemaining?: number; usesToday?: number }>;
  conditions: Array<{ key: string; remaining?: number; unit?: string; data?: Record<string, any> }>;
  activeRestraints: Array<{ key: string; durability: number; tightness: number; lockState?: Record<string, any>; progress?: number }>;
  revealedCurses: string[];
  knownCurseRemovals: string[];
  inventory: Array<Record<string, any>>;
  flags: Record<string, any>;
  memoizedRolls: Record<string, any>;
  biometrics: Record<string, number>;
  hands: Record<string, any[]>;
  timedEffects?: TimedEffectRuntime[];
  itemCharges?: Record<string, number>;
  itemCooldowns?: Record<string, number>;
  itemModes?: Record<string, string>;
  itemTimers?: Record<string, number>;
  tickTimers?: Record<string, number>;
  shields?: Record<string, { cur: number; max: number; sourceKey: string }>;
  mirrorTargets?: Array<{ resource: string; targetId: string; sourceKey: string }>;
  achievements?: UnlockedAchievement[];
  profileMods?: ActorProfileMods;
}

export interface UnlockedAchievement {
  key: string;
  title: string;
  description?: string;
  tier?: string;
  evidence?: string;
  unlockedAtMinutes: number;
  count?: number;
}

export interface ActorComputedState {
  rev: number;
  attr: Record<string, number>;
  mod: Record<string, number>;
  biometrics: Record<string, number>;
  derived: Record<string, number>;
  capabilities: Set<string>;
  attrDieSizes?: Record<string, number>;
}

export interface TurnEntry {
  actorId: string;
  pass: number;
  init: number;
}

export interface TurnState {
  active: boolean;
  round: number;
  index: number;
  order: TurnEntry[];
  mode: string;
  autoAdvance?: boolean;
}

export interface StoryStartState {
  started: boolean;
  dismissed?: boolean;
  scenarioId?: string;
  scenarioLabel?: string;
  premise?: string;
  launchMode?: 'ai_scene' | 'editor_generate' | 'manual';
  startedAtMinutes?: number;
}

export interface SuggestedHostileGroup {
  name: string;
  type?: string;
  concept?: string;
  requestedCount: number;
  count: number;
  omittedCount?: number;
  threat: 'minion' | 'standard' | 'elite' | 'boss';
  level: number;
  idealLevel: number;
  minLevel?: number;
  maxLevel?: number;
  outOfTier?: 'above' | 'below' | null;
  matchedKey?: string;
  matchedLabel?: string;
  presetId?: string;
  role?: string;
  size?: string;
  susceptibility?: string;
}

export interface StoreState {
  schemaVersion: 1;
  rulesetId: string;
  stateRev: number;
  activeActorId: string;
  actors: Record<string, ActorRuntimeState>;
  actorLorebookIds?: Record<string, string>;
  turns?: TurnState;
  tracks: Record<string, number>;
  relationships: Array<{ edgeType: string; from: string; to: string; value: number }>;
  decks: Record<string, { drawPile: string[]; discardPile: string[] }>;
  world: { timeMinutes: number; period: string; day: number; month: number; isNight: boolean; weather: string; vars: Record<string, any> };
  settings?: Record<string, boolean | string | number>;
  story?: StoryStartState;
  stage: {
    name: string;
    ownerFaction?: string;
    roundScale: string;
    mode?: string;
    fields: Record<string, any>;
    encounterTable?: Array<{ slot: number; actorId?: string; label: string }>;
    facilities?: string[];
  };
  ui: {
    activeTab: 'play' | 'roll' | 'sheet' | 'body' | 'system';
    pendingDecision: any | null;
    primedCue: string;
    gagSpeechHint?: string;
    actionTargetId?: string;
    observerEnabled?: boolean;
    aiPlannerEnabled?: boolean;
    pendingTurnPlan?: PendingTurnPlan | null;
    suggestedSceneMode?: string | null;
    suggestedStage?: { name?: string; fields?: Record<string, any> } | null;
    suggestedNpc?: { name: string; role?: string; concept?: string } | null;
    suggestedHostiles?: SuggestedHostileGroup[] | null;
    recentDeterministicEvents?: Array<{
      kind: 'resource' | 'relationship' | 'track' | 'check' | 'spend';
      actorId?: string;
      actorName?: string;
      key: string;
      delta?: number;
      summary: string;
    }>;
    clearDataConfirmStep?: 0 | 1 | 2;
    pendingLorebookConfirm?: {
      kind: 'select' | 'reload';
      manifestId?: string;
      manifestName?: string;
      categoryId?: string | null;
    } | null;
    pendingDeleteActorId?: string | null;
    pendingLockItemKey?: string | null;
    sheetSkillsExpanded?: boolean;
    storyEditMissing?: boolean;
    documentEditMissing?: boolean;
    lorebookEditMissing?: boolean;
    rollDraft?: { attr?: string; dc?: number; boostDie?: number; boostAttr?: number };
  };
  log: string[];
  snapshots: any[];
  memoizedRolls: Record<string, any>;
  achievements?: UnlockedAchievement[];
  customOverlay?: RulesetOverlay | null;
  shardCacheSize?: number;
  activeCategoryId?: string | null;
  activeCategoryName?: string;
  availableManifests?: Array<{ id: string; name: string; categoryId: string | null; categoryName: string; extends?: string }>;
}
