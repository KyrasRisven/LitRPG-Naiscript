import { INTERPRETER_VERSION, LIMITS, MEMORY_LIMIT_MB } from '../core/limits.ts';
import type { CompiledRuleset, HomebrewTargetSection, RulesetManifest, RulesetOverlay, StoreState } from '../core/types.ts';
import { evaluateDeterministicAchievements } from '../engine/achievements.ts';
import { attemptEscape, buildAllyRescuePrompt, getActiveRestraints, getEligibleRescueAllies, lockInventoryItem, parseAllyRescueJson, setSlotDamaged, setSlotGarmentState, tidyActorClothing, toggleEquipSlot, unlockItem } from '../engine/bodyGear.ts';
import { transformTextAdventureSayInput } from '../engine/speechGag.ts';
import {
  addStageFacility,
  cycleItemMode,
  equipCatalogItem,
  equipCostume,
  getCatalogCostumes,
  removeInventoryItem,
  rollAndGrantItem,
  startCostumePicker,
  startItemChoicePicker,
  unequipCatalogItem,
  useFacilityAction,
  useItemAction,
  usePowerAction,
} from '../engine/itemsFacilities.ts';
import {
  buildAiHomebrewDraftPrompt,
  buildDefFromHomebrewDraft,
  createEmptyOverlay,
  createHomebrewDraft,
  getContentCreatorTypes,
  getHomebrewRatingCycle,
  getHomebrewSlotCycle,
  listOverlayEntries,
  parseAiHomebrewDraftJson,
  removeOverlayEntry,
  slugifyHomebrewKey,
  upsertOverlayEntry,
} from '../engine/homebrew.ts';
import { getItemDef } from '../manifest/itemEffects.ts';
import { applyManifestOverlay } from '../manifest/merge.ts';
import { validateManifest, validateOverlayEntryAgainstBase } from '../manifest/validator.ts';
import { recalcActorResources } from '../manifest/rolesClasses.ts';
import {
  applyPresetToSpec,
  buildActorPreview,
  buildAiActorPrompt,
  buildSpecFromDraft,
  createActorGenDraft,
  endEncounter,
  generateActorFromSpec,
  getActorGeneratorRoles,
  getAppearancePoolOptions,
  getApplicableAppearancePools,
  getAxisOptions,
  getEditableAxes,
  getExactAgeConfig,
  isDraftAdultAppearanceAllowed,
  isExactAgeEnabledForRole,
  parseDraftAge,
  pruneDraftAppearance,
  resolveAgeAndSizeFromSpecies,
  resolveRoleAndPcDefault,
  parseAiActorJson,
  spawnEncounter,
  spawnNarrativeHostiles,
  syncDraftAxesForRole,
  syncDraftDependentAxes,
} from '../engine/actorGenerator.ts';
import {
  advanceChargenStep,
  cancelChargenWizard,
  finishChargenWizard,
  getChargenStepOptions,
  popChargenSubtable,
  rollSingleChargenPick,
  runChargen,
  setChargenOptionPage,
  startChargenWizard,
  undoChargenPick,
  validateChargenManualValues,
} from '../engine/chargen.ts';
import { runCheck } from '../engine/resolution.ts';
import { formatStageSummary, generateStage, rollStageEncounter, setSceneMode, setStageField, setStageName } from '../engine/stage.ts';
import { dispatchHooks } from '../engine/hooks.ts';
import { clearShardCache, drawCard, rollTable } from '../engine/tablesDecks.ts';
import { advanceTimeMinutes, invokeSafetyOverride, rollWorldWeather } from '../engine/timeAndSafety.ts';
import {
  buildAiPlannerPrompt,
  combineBatchedAiTurnPlans,
  commitPendingTurnPlan,
  getMatchingAiTurnLock,
  parseAiPlannerJson,
  runAiTurnAction,
  stageAiTurnPlan,
} from '../engine/aiTurn.ts';
import { advanceTurn, getConsecutiveAiTurnActorIds, getCurrentTurnInfo } from '../engine/turns.ts';
import { tickTrack } from '../engine/tracksSocial.ts';
import { clearDeterministicEvents, executeSpendAction } from '../engine/transactions.ts';
import { cycleSettingValue, resetSettings, resolveSettingsMap } from '../engine/settings.ts';
import { compileRuleset } from '../manifest/compiler.ts';
import { buildCharacterAppearance } from '../narrative/appearance.ts';
import {
  AN_BLOCK_END,
  AN_BLOCK_START,
  buildAuthorNoteBlock,
  buildMemoryBlock,
  MEMORY_BLOCK_END,
  MEMORY_BLOCK_START,
  mergeManagedContextBlock,
} from '../narrative/contextBuilder.ts';
import {
  applyObserverResult,
  buildObserverPrompt,
  buildStageExtractPrompt,
  createAutoStopGuard,
  extractGenerateText,
  parseAndClampObserverJson,
  resolveEffectiveObserverConfig,
  sanitizeStageChange,
} from '../narrative/observer.ts';
import {
  buildOpeningScenePrompt,
  cleanOpeningSceneOutput,
  createStoryStartDraft,
  getStoryStartScenarioById,
  prepareStoryWorldAndCast,
} from '../engine/storyStart.ts';
import { resolveAiPrompt } from '../narrative/prompts.ts';
import { EMPTY_SHELL_MANIFEST } from '../presets/emptyShell.ts';
import { pushSnapshot, undoSnapshot } from '../state/snapshots.ts';
import {
  createInitialActor,
  createInitialStore,
  deserializeStoreFromStorage,
  peekStoredRuleset,
  reconcileStoreWithCompiled,
  serializeStoreForStorage,
  STORE_STORAGE_KEY,
} from '../state/store.ts';
import { createUiDispatcher, runSlashCommand } from '../ui/dispatcher.ts';
import { handleCompanionMessage } from './companions.ts';
import { createLorebookShardReader, discoverLorebookManifests, formatOverlayEntryText, loadManifestFromLorebook, saveLorebookOverlay } from './lorebook.ts';
import { clearManagedCharacterEntries, hydrateActorsFromLorebook, syncCharacterLorebookEntries } from './characterLorebook.ts';

declare const api: any;

export function getInterpreterMeta(): {
  version: string;
  memoryLimitMb: number;
  maxAstNodes: number;
  maxSnapshots: number;
} {
  return {
    version: INTERPRETER_VERSION,
    memoryLimitMb: MEMORY_LIMIT_MB,
    maxAstNodes: LIMITS.maxAstNodes,
    maxSnapshots: LIMITS.maxSnapshots,
  };
}

function appendLog(store: StoreState, line: string): void {
  if (!Array.isArray(store.log)) store.log = [];
  store.log.push(line);
  if (store.log.length > 25) store.log.splice(0, store.log.length - 25);
}

export async function registerInterpreterHost(
  hostApi: any,
  opts: { defaultManifest?: RulesetManifest; registry?: Record<string, RulesetManifest> } = {}
): Promise<{
  getState: () => { compiled: CompiledRuleset; store: StoreState };
  resolvePrompt: (callType: string, vars?: Record<string, any>) => ReturnType<typeof resolveAiPrompt>;
}> {
  const registry: Record<string, RulesetManifest> = {
    [EMPTY_SHELL_MANIFEST.id]: EMPTY_SHELL_MANIFEST,
    ...(opts.registry || {}),
  };
  const fallback = opts.defaultManifest || EMPTY_SHELL_MANIFEST;
  registry[fallback.id] = fallback;

  let baseManifest: RulesetManifest = fallback;
  let activeOverlay: RulesetOverlay | null = null;
  let overlayEntryId: string | null = null;
  let compiled: CompiledRuleset = compileRuleset(fallback, { registry });
  let activeExtendsId: string | undefined = fallback.extends;
  let store: StoreState = createInitialStore(compiled);
  if (compiled.id === EMPTY_SHELL_MANIFEST.id) {
    store.ui.activeTab = 'system';
  }
  let guard = createAutoStopGuard(compiled);
  let activeCategoryId: string | null = null;
  let cmdDraft = '';
  let nameDraft = '';
  let chargenManualDraft: Record<string, string> = {};
  let observerRunning = false;
  let plannerRunning = false;
  let homebrewRunning = false;
  let actorGenRunning = false;
  let storyStartRunning = false;
  let stageExtractRunning = false;
  let allyRescueRunning = false;
  let autoContinueAiTurnsRemaining = 0;
  let storyEditPrompted = false;
  let documentEditPrompted = false;
  let lorebookEditPrompted = false;
  const charLbSyncCache = new Map<string, string>();

  let readShard = createLorebookShardReader(hostApi, activeCategoryId);
  const toast = (msg: string, type = 'info') => {
    hostApi.v1.ui?.toast?.(msg, { type });
  };

  function toAvailableManifestList(discovered: Array<{ id: string; name: string; categoryId: string | null; categoryName: string; manifest?: { extends?: string } }>) {
    return discovered.map((d) => ({
      id: d.id,
      name: d.name,
      categoryId: d.categoryId,
      categoryName: d.categoryName,
      ...(d.manifest?.extends ? { extends: d.manifest.extends } : {}),
    }));
  }

  async function applyLoadedManifest(
    selectedManifestId?: string,
    selectedCategoryId?: string | null,
    loadOpts: { clearCharacters?: boolean; clearCharactersIfChanged?: boolean; preserveCharactersIfCompatible?: boolean; upgradeExtendedBase?: boolean } = {}
  ): Promise<{ ok: boolean; msg: string; clearedCharacters?: boolean }> {
    const prevManifestId = compiled.id;
    const prevExtends = activeExtendsId;
    const prevStore = store;
    const loaded = await loadManifestFromLorebook(hostApi, registry, {
      selectedManifestId,
      selectedCategoryId,
      upgradeExtendedBase: loadOpts.upgradeExtendedBase,
    });
    if (loaded.ok) {
      const nextId = loaded.compiled.id;
      const nextExtends = loaded.extendsId;
      const isCompatibleUpdate =
        prevManifestId !== EMPTY_SHELL_MANIFEST.id &&
        (nextId === prevManifestId || nextExtends === prevManifestId || prevExtends === nextId);
      const shouldPreserve = Boolean(loadOpts.preserveCharactersIfCompatible) && isCompatibleUpdate;
      const rulesetChanged = nextId !== prevManifestId && !isCompatibleUpdate;
      const emptyActors =
        !shouldPreserve &&
        (Boolean(loadOpts.clearCharacters) ||
          (Boolean(loadOpts.clearCharactersIfChanged) && rulesetChanged));
      compiled = loaded.compiled;
      baseManifest = loaded.baseManifest;
      activeExtendsId = loaded.extendsId;
      activeOverlay = loaded.activeOverlay;
      overlayEntryId = loaded.overlayEntryId;
      activeCategoryId = loaded.activeCategoryId;
      nameDraft = '';
      readShard = createLorebookShardReader(hostApi, activeCategoryId);
      guard = createAutoStopGuard(compiled);
      if (shouldPreserve) {
        store = reconcileStoreWithCompiled(compiled, prevStore);
        charLbSyncCache.clear();
      } else {
        store = createInitialStore(compiled, { emptyActors });
      }
      if (activeOverlay) store.customOverlay = activeOverlay;
      store.activeCategoryId = loaded.activeCategoryId;
      store.activeCategoryName = loaded.activeCategoryName;
      store.availableManifests = toAvailableManifestList(loaded.discovered);
      return {
        ok: true,
        clearedCharacters: emptyActors,
        msg: shouldPreserve
          ? `Reloaded ${compiled.manifest.name} [${loaded.activeCategoryName}] — characters preserved.`
          : emptyActors
            ? `Loaded ${compiled.manifest.name} [${loaded.activeCategoryName}] — characters cleared; create a new character.`
            : `Loaded ${compiled.manifest.name} [${loaded.activeCategoryName}]`,
      };
    }
    store.availableManifests = toAvailableManifestList(loaded.discovered);
    return { ok: false, msg: `Fallback: ${loaded.errors[0] || 'default'}` };
  }

  async function persistStore(): Promise<void> {
    if (!hostApi?.v1?.storyStorage?.set) return;
    try {
      await hostApi.v1.storyStorage.set(STORE_STORAGE_KEY, serializeStoreForStorage(store));
    } catch (e: any) {
      hostApi.v1.error?.('[LitRPG-Naiscript] Failed to persist storyStorage:', e?.message || e);
    }
  }

  function coerceContextText(raw: any): string {
    if (typeof raw === 'string') return raw;
    if (raw && typeof raw.text === 'string') return raw.text;
    return '';
  }

  async function ensureStoryEditPermission(opts: { interactive?: boolean } = {}): Promise<boolean> {
    if (typeof hostApi?.v1?.permissions?.has === 'function') {
      let allowed = Boolean(await hostApi.v1.permissions.has('storyEdit'));
      if (!allowed && (opts.interactive || !storyEditPrompted) && typeof hostApi?.v1?.permissions?.request === 'function') {
        storyEditPrompted = true;
        allowed = Boolean(
          await hostApi.v1.permissions.request(
            'storyEdit',
            "Sync character sheet, status effects, and turn cues into NovelAI Memory and Author's Note."
          )
        );
      }
      store.ui.storyEditMissing = !allowed;
      return allowed;
    }
    store.ui.storyEditMissing = false;
    return true;
  }

  async function ensureLorebookEditPermission(opts: { interactive?: boolean } = {}): Promise<boolean> {
    if (typeof hostApi?.v1?.permissions?.has === 'function') {
      let allowed = Boolean(await hostApi.v1.permissions.has('lorebookEdit'));
      if (!allowed && (opts.interactive || !lorebookEditPrompted) && typeof hostApi?.v1?.permissions?.request === 'function') {
        lorebookEditPrompted = true;
        allowed = Boolean(
          await hostApi.v1.permissions.request(
            'lorebookEdit',
            'Sync character sheets and custom homebrew entries into the NovelAI Lorebook.'
          )
        );
      }
      store.ui.lorebookEditMissing = !allowed;
      return allowed;
    }
    store.ui.lorebookEditMissing = false;
    return true;
  }

  async function syncMemoryAndAn(opts: { interactive?: boolean } = {}): Promise<{ ok: boolean; reason?: string; characterEntriesSynced?: boolean }> {
    if (compiled.id === EMPTY_SHELL_MANIFEST.id) {
      return { ok: true };
    }
    const allowed = await ensureStoryEditPermission(opts);
    if (!allowed) {
      return { ok: false, reason: 'permission_denied' };
    }
    let lastError: string | undefined;
    let characterEntriesSynced = false;
    if (compiled.manifest.characterLorebook?.enabled) {
      const lbAllowed = await ensureLorebookEditPermission(opts);
      if (lbAllowed) {
        const charSync = await syncCharacterLorebookEntries(hostApi, compiled, store, charLbSyncCache);
        characterEntriesSynced = charSync.ok && !charSync.fallbackToMemory;
        if (!charSync.ok) {
          store.ui.lorebookEditMissing = true;
        }
      }
    }
    try {
      const anBlock = buildAuthorNoteBlock(compiled, store);
      if (hostApi?.v1?.an?.set) {
        const curAn = typeof hostApi.v1.an.get === 'function' ? coerceContextText(await hostApi.v1.an.get()) : '';
        const nextAn = mergeManagedContextBlock(curAn, anBlock, AN_BLOCK_START, AN_BLOCK_END);
        if (nextAn !== curAn) await hostApi.v1.an.set(nextAn);
      }
    } catch (e: any) {
      const msg = e?.message || String(e);
      lastError = msg;
      if (/permission|storyEdit|denied/i.test(msg)) store.ui.storyEditMissing = true;
      hostApi.v1.error?.('[LitRPG-Naiscript] Failed to sync Author\'s Note:', msg);
    }
    try {
      const memBlock = buildMemoryBlock(compiled, store, { characterEntriesSynced });
      if (hostApi?.v1?.memory?.set) {
        const curMem = typeof hostApi.v1.memory.get === 'function' ? coerceContextText(await hostApi.v1.memory.get()) : '';
        const nextMem = mergeManagedContextBlock(curMem, memBlock, MEMORY_BLOCK_START, MEMORY_BLOCK_END);
        if (nextMem !== curMem) await hostApi.v1.memory.set(nextMem);
      }
    } catch (e: any) {
      const msg = e?.message || String(e);
      lastError = msg;
      if (/permission|storyEdit|denied/i.test(msg)) store.ui.storyEditMissing = true;
      hostApi.v1.error?.('[LitRPG-Naiscript] Failed to sync Memory:', msg);
    }
    if (lastError) return { ok: false, reason: lastError, characterEntriesSynced };
    store.ui.storyEditMissing = false;
    return { ok: true, characterEntriesSynced };
  }

  function recompileActiveManifestLive(nextOverlay: RulesetOverlay | null): { ok: boolean; errors: string[] } {
    const merged = nextOverlay ? applyManifestOverlay(baseManifest, nextOverlay) : baseManifest;
    const rep = validateManifest(merged, registry);
    if (!rep.ok) return { ok: false, errors: rep.errors };
    compiled = compileRuleset(merged, { registry });
    guard = createAutoStopGuard(compiled);
    activeOverlay = nextOverlay;
    store.customOverlay = nextOverlay;
    store.stateRev++;
    return { ok: true, errors: [] };
  }

  function grantHomebrewEntryToActor(section: HomebrewTargetSection, key: string, def: any): string {
    const actorId = store.activeActorId;
    const actor = store.actors[actorId];
    if (!actor) return '';
    if (section === 'items') {
      if (def?.kind === 'costume') {
        const res = equipCostume(compiled, store, actorId, key, { freeCost: true, enforceTurn: false });
        return res.message;
      }
      const res = grantCatalogItem(compiled, store, actorId, key, { autoEquip: true });
      return res.message;
    }
    if (section === 'powers') {
      const pName = String(def?.name || key);
      if (!Array.isArray(actor.flags.powers)) actor.flags.powers = [];
      if (!actor.flags.powers.includes(pName)) actor.flags.powers.push(pName);
      recalcActorResources(compiled, actor, { resetToStart: false });
      store.stateRev++;
      return `Granted ${pName} to ${actor.name}.`;
    }
    if (section === 'facilities') {
      const res = addStageFacility(compiled, store, key);
      return res.message;
    }
    if (section === 'conditions') {
      if (!actor.conditions.some((c) => c.key === key)) {
        actor.conditions.push({ key, unit: 'permanent' });
      }
      store.stateRev++;
      return `Applied ${def?.label || key} to ${actor.name}.`;
    }
    return '';
  }

  async function saveAndApplyHomebrewEntry(
    section: HomebrewTargetSection,
    key: string,
    def: any,
    typeId: string,
    saveOpts: { isEdit?: boolean; grantToActive?: boolean } = {}
  ): Promise<{ ok: boolean; message: string }> {
    const rep = validateOverlayEntryAgainstBase(baseManifest, activeOverlay, section, key, def, {
      isEdit: saveOpts.isEdit,
      registry,
    });
    if (!rep.ok) {
      return { ok: false, message: rep.errors.join(' ') };
    }
    const nextOverlay = upsertOverlayEntry(
      activeOverlay || createEmptyOverlay(baseManifest.id),
      baseManifest.id,
      section,
      key,
      def,
      typeId
    );
    await ensureLorebookEditPermission({ interactive: true });
    const saveRes = await saveLorebookOverlay(hostApi, {
      categoryId: activeCategoryId,
      rulesetId: baseManifest.id,
      rulesetName: baseManifest.name,
      overlay: nextOverlay,
      existingEntryId: overlayEntryId,
    });
    overlayEntryId = saveRes.entryId || overlayEntryId;
    const rec = recompileActiveManifestLive(nextOverlay);
    if (!rec.ok) {
      return { ok: false, message: `Recompile failed: ${rec.errors.join(' ')}` };
    }
    let msg = `Saved ${section}:${section === 'tableAdditions' ? def.id : key}. ${saveRes.message}`;
    if (saveOpts.grantToActive) {
      const gMsg = grantHomebrewEntryToActor(section, key, def);
      if (gMsg) msg = `${msg} ${gMsg}`;
    }
    return { ok: true, message: msg };
  }

  async function deleteHomebrewEntry(
    section: HomebrewTargetSection,
    key: string,
    tableEntryId?: string
  ): Promise<{ ok: boolean; message: string }> {
    if (!activeOverlay) return { ok: false, message: 'No custom overlay entries to remove.' };
    const nextOverlay = removeOverlayEntry(activeOverlay, section, key, tableEntryId);
    if (nextOverlay) {
      await ensureLorebookEditPermission({ interactive: true });
      const saveRes = await saveLorebookOverlay(hostApi, {
        categoryId: activeCategoryId,
        rulesetId: baseManifest.id,
        rulesetName: baseManifest.name,
        overlay: nextOverlay,
        existingEntryId: overlayEntryId,
      });
      overlayEntryId = saveRes.entryId || overlayEntryId;
    }
    const rec = recompileActiveManifestLive(nextOverlay);
    if (!rec.ok) return { ok: false, message: `Recompile failed: ${rec.errors.join(' ')}` };
    return { ok: true, message: `Removed custom entry ${section}:${tableEntryId || key}.` };
  }

  async function runAiHomebrewDraft(typeId: string, description: string): Promise<{ ok: boolean; message: string }> {
    if (homebrewRunning) return { ok: false, message: 'AI Draft already running.' };
    if (typeof hostApi?.v1?.generate !== 'function') {
      return { ok: false, message: 'AI Draft unavailable: api.v1.generate is not provided by this host.' };
    }
    const desc = String(description || '').trim();
    if (!desc) return { ok: false, message: 'Please describe the custom content first.' };
    const types = getContentCreatorTypes(compiled.manifest);
    const typeDef = types.find((t) => t.id === typeId) || types[0];
    homebrewRunning = true;
    try {
      const { systemPrompt, userPrompt } = buildAiHomebrewDraftPrompt(baseManifest, typeDef, desc);
      const cc = compiled.manifest.contentCreator;
      const model = cc?.aiDraftModel || compiled.manifest.observer?.model || 'glm-4-6';
      const resp = await hostApi.v1.generate(
        [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        { model, temperature: cc?.aiDraftTemperature ?? 0.4, max_tokens: cc?.aiDraftMaxTokens ?? 900 }
      );
      const rawText = extractGenerateText(resp);
      const parsed = parseAiHomebrewDraftJson(rawText, baseManifest, activeOverlay, typeDef);
      if (!parsed.ok) {
        if (store.ui.pendingDecision?.kind === 'homebrew') {
          store.ui.pendingDecision.draft.validationErrors = [parsed.error || 'Failed to parse AI draft.'];
        }
        return { ok: false, message: parsed.error || 'Failed to parse AI draft.' };
      }
      const draft = createHomebrewDraft(compiled.manifest, typeDef);
      draft.mode = 'preview';
      draft.step = 3;
      draft.typeId = typeDef.id;
      draft.section = parsed.section;
      draft.builtKey = parsed.key;
      draft.builtDef = parsed.def;
      draft.rawJsonText = JSON.stringify(parsed.def, null, 2);
      draft.validationErrors = [];
      store.ui.activeTab = 'system';
      store.ui.pendingDecision = { kind: 'homebrew', draft };
      store.stateRev++;
      return { ok: true, message: `AI drafted ${parsed.section}:${parsed.key} — review and save!` };
    } catch (e: any) {
      return { ok: false, message: `AI Draft failed: ${e?.message || e}` };
    } finally {
      homebrewRunning = false;
    }
  }

  async function runAiActorDraft(opts: {
    concept?: string;
    extractFromStory?: boolean;
    roleHint?: string;
    levelHint?: number;
    nameHint?: string;
  }): Promise<{ ok: boolean; message: string }> {
    if (actorGenRunning) return { ok: false, message: 'AI Actor Draft already running.' };
    if (typeof hostApi?.v1?.generate !== 'function') {
      return { ok: false, message: 'AI Draft unavailable: api.v1.generate is not provided by this host.' };
    }
    actorGenRunning = true;
    try {
      let storyExcerpt = '';
      if (opts.extractFromStory) {
        const docText = await readDocumentText();
        storyExcerpt = docText.slice(-1500).trim();
      }
      if (!opts.concept?.trim() && !storyExcerpt) {
        return { ok: false, message: opts.extractFromStory ? 'No recent story text to extract an NPC from.' : 'Please enter a concept first.' };
      }
      const { systemPrompt, userPrompt } = buildAiActorPrompt(compiled, store, {
        concept: opts.concept,
        storyExcerpt,
        roleHint: opts.roleHint,
        levelHint: opts.levelHint,
        nameHint: opts.nameHint,
      });
      const ag = compiled.manifest.actorGenerator;
      const model = ag?.aiDraftModel || compiled.manifest.observer?.model || 'glm-4-6';
      const resp = await hostApi.v1.generate(
        [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        { model, temperature: ag?.aiDraftTemperature ?? 0.5, max_tokens: ag?.aiDraftMaxTokens ?? 900 }
      );
      const rawText = extractGenerateText(resp);
      const parsed = parseAiActorJson(rawText, compiled, {
        name: opts.nameHint,
        role: opts.roleHint,
        level: opts.levelHint,
      });
      if (!parsed.ok || !parsed.spec) {
        const curDraft = store.ui.pendingDecision?.kind === 'actor_gen' ? store.ui.pendingDecision.draft : createActorGenDraft(compiled, { mode: 'ai' });
        curDraft.mode = 'ai';
        curDraft.error = parsed.error || 'Failed to parse AI actor draft.';
        store.ui.activeTab = 'sheet';
        store.ui.pendingDecision = { kind: 'actor_gen', prompt: 'Actor Studio', draft: curDraft };
        store.stateRev++;
        return { ok: false, message: curDraft.error };
      }
      const draft = createActorGenDraft(compiled, {
        mode: 'preview',
        name: parsed.spec.name || '',
        role: parsed.spec.role || opts.roleHint || 'npc',
        level: parsed.spec.level || opts.levelHint || 1,
        playerControlled: Boolean(parsed.spec.playerControlled),
        archetype: parsed.spec.archetype || 'none',
        axisValues: parsed.spec.axisValues || {},
        concept: opts.concept || '',
        builtSpec: parsed.spec,
      });
      draft.preview = buildActorPreview(compiled, store, parsed.spec, buildCharacterAppearance);
      store.ui.activeTab = 'sheet';
      store.ui.pendingDecision = { kind: 'actor_gen', prompt: 'Actor Studio', draft };
      store.stateRev++;
      return { ok: true, message: `AI drafted ${draft.preview?.name || 'NPC'} — review and create!` };
    } catch (e: any) {
      return { ok: false, message: `AI Actor Draft failed: ${e?.message || e}` };
    } finally {
      actorGenRunning = false;
    }
  }

  function extractSectionText(item: any): string {
    if (typeof item === 'string') return item;
    if (item && typeof item === 'object') {
      if (typeof item.text === 'string') return item.text;
      if (typeof item.section?.text === 'string') return item.section.text;
      if (typeof item.data?.text === 'string') return item.data.text;
    }
    return '';
  }

  async function readDocumentText(): Promise<string> {
    const doc = hostApi?.v1?.document;
    if (!doc) return '';

    // 1. document.scan(callback) — handles both flat { text }[], wrapped { section: { text } }[], and callback-only void returns
    if (typeof doc.scan === 'function') {
      try {
        const cbParts: string[] = [];
        const sections = await doc.scan((a: any, b: any) => {
          const t = extractSectionText(b) || extractSectionText(a);
          if (t) cbParts.push(t);
        });
        const retParts = Array.isArray(sections)
          ? sections.map(extractSectionText).filter((t) => t.length > 0)
          : [];
        const joined = (retParts.length > 0 ? retParts : cbParts).join('\n');
        if (joined.trim()) return joined;
      } catch (e: any) {
        hostApi.v1.error?.('[LitRPG-Naiscript] document.scan failed:', e?.message || e);
      }
    }

    // 2. document.sectionIds() + sectionForId()/section() fallback (reads last 60 sections)
    if (typeof doc.sectionIds === 'function') {
      const readById = typeof doc.sectionForId === 'function'
        ? doc.sectionForId.bind(doc)
        : typeof doc.section === 'function'
          ? doc.section.bind(doc)
          : null;
      if (readById) {
        try {
          const ids = await doc.sectionIds();
          if (Array.isArray(ids) && ids.length > 0) {
            const tailIds = ids.slice(-60);
            const parts: string[] = [];
            for (const id of tailIds) {
              const sec = await readById(id);
              const t = extractSectionText(sec);
              if (t) parts.push(t);
            }
            const joined = parts.join('\n');
            if (joined.trim()) return joined;
          }
        } catch (e: any) {
          hostApi.v1.error?.('[LitRPG-Naiscript] document.sectionIds failed:', e?.message || e);
        }
      }
    }

    // 3. document.get() fallback
    if (typeof doc.get === 'function') {
      try {
        const raw = await doc.get();
        const text = extractSectionText(raw) || (raw !== undefined && raw !== null ? String(raw) : '');
        if (text.trim()) return text;
      } catch (e: any) {
        hostApi.v1.error?.('[LitRPG-Naiscript] document.get failed:', e?.message || e);
      }
    }

    return '';
  }

  async function ensureDocumentEditPermission(opts: { interactive?: boolean } = {}): Promise<boolean> {
    if (typeof hostApi?.v1?.permissions?.has === 'function') {
      let allowed = Boolean(await hostApi.v1.permissions.has('documentEdit'));
      if (!allowed && (opts.interactive || !documentEditPrompted) && typeof hostApi?.v1?.permissions?.request === 'function') {
        documentEditPrompted = true;
        allowed = Boolean(
          await hostApi.v1.permissions.request(
            'documentEdit',
            'Append the generated opening scene directly into your story document.'
          )
        );
      }
      store.ui.documentEditMissing = !allowed;
      return allowed;
    }
    store.ui.documentEditMissing = false;
    return true;
  }

  async function appendToStoryDocument(text: string): Promise<{ ok: boolean; reason?: string }> {
    const clean = String(text ?? '').trim();
    if (!clean) return { ok: false, reason: 'empty' };
    const allowed = await ensureDocumentEditPermission({ interactive: true });
    if (!allowed) return { ok: false, reason: 'permission_denied' };
    try {
      if (typeof hostApi?.v1?.document?.append === 'function') {
        await hostApi.v1.document.append(clean);
        store.ui.documentEditMissing = false;
        return { ok: true };
      }
      if (typeof hostApi?.v1?.document?.appendParagraph === 'function') {
        await hostApi.v1.document.appendParagraph({ text: clean });
        store.ui.documentEditMissing = false;
        return { ok: true };
      }
      if (typeof hostApi?.v1?.document?.set === 'function') {
        const cur = await readDocumentText();
        await hostApi.v1.document.set(cur.trim() ? `${cur.trimEnd()}\n\n${clean}` : clean);
        store.ui.documentEditMissing = false;
        return { ok: true };
      }
      return { ok: false, reason: 'unavailable' };
    } catch (e: any) {
      const msg = e?.message || String(e);
      if (/permission|documentEdit|denied/i.test(msg)) store.ui.documentEditMissing = true;
      hostApi.v1.error?.('[LitRPG-Naiscript] Failed to append to document:', msg);
      return { ok: false, reason: msg };
    }
  }

  async function triggerEditorGenerate(): Promise<{ ok: boolean; reason?: string }> {
    if (typeof hostApi?.v1?.editor?.generate === 'function') {
      try {
        await hostApi.v1.editor.generate();
        return { ok: true };
      } catch (e: any) {
        const msg = e?.message || String(e);
        hostApi.v1.error?.('[LitRPG-Naiscript] Failed to trigger editor.generate:', msg);
        return { ok: false, reason: msg };
      }
    }
    return { ok: false, reason: 'unavailable' };
  }

  async function runStoryStartAiDraft(opts: {
    scenarioId?: string;
    premise?: string;
    autoRollStage?: boolean;
    autoRollWeather?: boolean;
    spawnCast?: boolean;
  }): Promise<{ ok: boolean; message: string }> {
    if (storyStartRunning) return { ok: false, message: 'Opening scene draft already running.' };
    storyStartRunning = true;
    try {
      pushSnapshot(store);
      const prep = await prepareStoryWorldAndCast(compiled, store, {
        ...opts,
        launchMode: 'ai_scene',
        readShard,
      });
      await persistStore();
      await syncMemoryAndAn({ interactive: true });
      const { systemPrompt, userPrompt, fallbackStarter } = buildOpeningScenePrompt(compiled, store, {
        scenarioId: opts.scenarioId,
        premise: opts.premise,
      });
      let draftProse = fallbackStarter;
      let usedFallback = true;
      if (typeof hostApi?.v1?.generate === 'function') {
        try {
          const cfg = compiled.manifest.storyStart;
          const model = cfg?.aiModel || compiled.manifest.observer?.model || 'glm-4-6';
          const resp = await hostApi.v1.generate(
            [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
            {
              model,
              temperature: cfg?.aiTemperature ?? 0.75,
              max_tokens: cfg?.aiMaxTokens ?? 420,
            }
          );
          const cleaned = cleanOpeningSceneOutput(extractGenerateText(resp));
          if (cleaned) {
            draftProse = cleaned;
            usedFallback = false;
          }
        } catch (e: any) {
          hostApi.v1.error?.('[LitRPG-Naiscript] Story Start AI draft error (using fallback):', e?.message || e);
        }
      }
      const nextDraft = store.ui.pendingDecision?.kind === 'story_start'
        ? store.ui.pendingDecision.draft
        : createStoryStartDraft(compiled, store);
      nextDraft.step = 'preview';
      nextDraft.scenarioId = opts.scenarioId || store.story?.scenarioId || nextDraft.scenarioId;
      nextDraft.premise = opts.premise ?? nextDraft.premise;
      nextDraft.draftProse = draftProse;
      nextDraft.usedFallback = usedFallback;
      nextDraft.error = '';
      store.ui.activeTab = 'play';
      store.ui.pendingDecision = { kind: 'story_start', prompt: 'Opening Scene Preview', draft: nextDraft };
      store.stateRev++;
      appendLog(store, prep.summary);
      await persistStore();
      await dispatcher.requestUpdate();
      return {
        ok: true,
        message: usedFallback
          ? `${prep.summary} — prepared starter preview (AI unavailable, using template).`
          : `${prep.summary} — AI opening scene ready to review!`,
      };
    } finally {
      storyStartRunning = false;
    }
  }

  async function runStoryStartEditorGenerate(opts: {
    scenarioId?: string;
    premise?: string;
    autoRollStage?: boolean;
    autoRollWeather?: boolean;
    spawnCast?: boolean;
  }): Promise<{ ok: boolean; message: string }> {
    pushSnapshot(store);
    const prep = await prepareStoryWorldAndCast(compiled, store, {
      ...opts,
      launchMode: 'editor_generate',
      readShard,
    });
    store.ui.pendingDecision = null;
    store.ui.activeTab = 'play';
    appendLog(store, prep.summary);
    await persistStore();
    await syncMemoryAndAn({ interactive: true });
    await dispatcher.requestUpdate();
    const genRes = await triggerEditorGenerate();
    if (genRes.ok) {
      return { ok: true, message: `${prep.summary} — generating opening in editor!` };
    }
    return {
      ok: true,
      message: `${prep.summary} — Memory & Author's Note primed; click Send in the editor to begin.`,
    };
  }

  async function runStoryStartManual(opts: {
    scenarioId?: string;
    premise?: string;
    autoRollStage?: boolean;
    autoRollWeather?: boolean;
    spawnCast?: boolean;
    copyPrompt?: boolean;
  }): Promise<{ ok: boolean; message: string }> {
    pushSnapshot(store);
    const prep = await prepareStoryWorldAndCast(compiled, store, {
      ...opts,
      launchMode: 'manual',
      readShard,
    });
    store.ui.pendingDecision = null;
    store.ui.activeTab = 'play';
    appendLog(store, prep.summary);
    await persistStore();
    await syncMemoryAndAn({ interactive: true });
    await dispatcher.requestUpdate();
    if (opts.copyPrompt) {
      const built = buildOpeningScenePrompt(compiled, store, {
        scenarioId: opts.scenarioId,
        premise: opts.premise,
      });
      await copyTextWithPermission(built.fallbackStarter, 'Starter opening');
      return { ok: true, message: `${prep.summary} — Memory/AN synced & starter copied!` };
    }
    return { ok: true, message: `${prep.summary} — Memory & Author's Note synced.` };
  }

  async function copyTextWithPermission(text: string, label: string): Promise<{ ok: boolean; message: string }> {
    try {
      if (typeof hostApi?.v1?.permissions?.has === 'function') {
        const has = await hostApi.v1.permissions.has('clipboardWrite');
        if (!has && typeof hostApi?.v1?.permissions?.request === 'function') {
          const granted = await hostApi.v1.permissions.request('clipboardWrite', `Copy ${label} to clipboard.`);
          if (!granted) return { ok: false, message: 'Clipboard permission denied.' };
        }
      }
      if (typeof hostApi?.v1?.clipboard?.writeText === 'function') {
        await hostApi.v1.clipboard.writeText(text);
        return { ok: true, message: `Copied ${label} to clipboard.` };
      }
      return { ok: false, message: 'Clipboard API unavailable.' };
    } catch (e: any) {
      return { ok: false, message: `Copy failed: ${e?.message || e}` };
    }
  }

  async function runAllyRescuePass(restraintKey: string): Promise<{ ok: boolean; rescued: boolean; message: string }> {
    if (allyRescueRunning) return { ok: false, rescued: false, message: 'Ally Rescue check already running.' };
    const actor = store.actors[store.activeActorId];
    if (!actor) return { ok: false, rescued: false, message: 'No active character.' };
    const view = getActiveRestraints(compiled, actor).find((r) => r.key === restraintKey);
    if (!view) return { ok: false, rescued: false, message: `Restraint '${restraintKey}' not active.` };
    const hasMethod = (view.def?.escapeMethods || []).some((m) => m.method === 'ally_rescue');
    if (!hasMethod) return { ok: false, rescued: false, message: `${view.label} does not allow Ally Rescue.` };
    const allies = getEligibleRescueAllies(compiled, store, actor.id);
    if (allies.length === 0) {
      const msg = 'No allies available for rescue.';
      toast(msg, 'warning');
      return { ok: false, rescued: false, message: msg };
    }
    if (typeof hostApi?.v1?.generate !== 'function') {
      const msg = 'Ally Rescue requires AI generation (api.v1.generate unavailable).';
      toast(msg, 'warning');
      return { ok: false, rescued: false, message: msg };
    }
    allyRescueRunning = true;
    try {
      const docText = await readDocumentText();
      const { systemPrompt, userPrompt } = buildAllyRescuePrompt(
        compiled,
        store,
        actor.id,
        restraintKey,
        docText.slice(-1400).trim()
      );
      const model = compiled.manifest.observer?.model || 'glm-4-6';
      const resp = await hostApi.v1.generate(
        [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        { model, temperature: 0.2, max_tokens: 220 }
      );
      const parsed = parseAllyRescueJson(extractGenerateText(resp), allies);
      if (!parsed.canRescue) {
        const msg = `Ally Rescue denied: ${parsed.reason}`;
        store.ui.primedCue = parsed.cue || `${actor.name} seeks help with ${view.label}, but ${parsed.reason}`;
        store.stateRev++;
        appendLog(store, msg);
        toast(msg, 'warning');
        await commitMutation(true);
        return { ok: true, rescued: false, message: msg };
      }
      pushSnapshot(store);
      const esc = attemptEscape(compiled, store, actor.id, restraintKey, 'ally_rescue', {
        rescueApproved: true,
        rescuerId: parsed.rescuerId,
      });
      const rescuerLabel = parsed.rescuerName || 'An ally';
      const msg = esc.escaped
        ? `Ally Rescue: ${rescuerLabel} freed ${actor.name} from ${view.label}!`
        : `Ally Rescue attempt failed (${rescuerLabel}: ${esc.roll}/${esc.dc}) on ${view.label}.`;
      store.ui.primedCue = parsed.cue || (
        esc.escaped
          ? `${rescuerLabel} steps in to unlock and free ${actor.name} from ${view.label}.`
          : `${rescuerLabel} tries to unlock ${view.label} for ${actor.name}, but struggles with the clasp.`
      );
      store.stateRev++;
      appendLog(store, msg);
      toast(msg, esc.escaped ? 'success' : 'warning');
      await commitMutation(true);
      return { ok: true, rescued: esc.escaped, message: msg };
    } catch (e: any) {
      const msg = `Ally Rescue failed: ${e?.message || e}`;
      hostApi.v1.error?.('[LitRPG-Naiscript]', msg);
      toast(msg, 'warning');
      return { ok: false, rescued: false, message: msg };
    } finally {
      allyRescueRunning = false;
    }
  }

  async function commitMutation(syncCtx = true): Promise<void> {
    await persistStore();
    if (syncCtx) await syncMemoryAndAn();
    await dispatcher.requestUpdate();
  }

  async function runObserverPass(passageOverride?: string): Promise<{ ok: boolean; message: string }> {
    if (observerRunning) return { ok: false, message: 'Observer pass already running.' };
    if (!resolveEffectiveObserverConfig(compiled, store).enabled) {
      return { ok: true, message: 'Observer disabled in current scene mode.' };
    }
    if (typeof hostApi?.v1?.generate !== 'function') {
      return { ok: false, message: 'Observer unavailable: api.v1.generate is not provided by this host.' };
    }
    observerRunning = true;
    try {
      let passage = typeof passageOverride === 'string' ? passageOverride.trim() : '';
      let prevContext = '';
      const docText = await readDocumentText();
      if (docText) {
        if (!passage) {
          passage = docText.slice(-1200).trim();
          prevContext = docText.slice(-2400, -1200).trim();
        } else {
          prevContext = docText.slice(-1200).trim();
        }
      }
      if (!passage) {
        return { ok: false, message: 'Observer: no passage text to analyze.' };
      }
      const { systemPrompt, userPrompt } = buildObserverPrompt(compiled, store, prevContext, passage);
      const obsCfg = compiled.manifest.observer;
      const model = obsCfg?.model || 'glm-4-6';
      const resp = await hostApi.v1.generate(
        [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        { model, temperature: obsCfg?.temperature ?? 0.1, max_tokens: obsCfg?.maxTokens ?? 240 }
      );
      const rawText = extractGenerateText(resp);
      const parsed = parseAndClampObserverJson(compiled, store, rawText);
      const hasChanges =
        Object.keys(parsed.actorDeltas).length > 0 ||
        Object.keys(parsed.deltas).length > 0 ||
        parsed.relationshipDeltas.length > 0 ||
        Object.keys(parsed.trackDeltas).length > 0 ||
        parsed.clothingChanges.length > 0 ||
        parsed.unlockAchievements.length > 0 ||
        Boolean(parsed.suggestedMode) ||
        Boolean(parsed.suggestedNpc) ||
        (parsed.newHostiles?.length || 0) > 0 ||
        Boolean(parsed.stageChange) ||
        Boolean(parsed.intentCheckId);
      if (!hasChanges) {
        return { ok: true, message: 'Observer: no state changes detected.' };
      }
      pushSnapshot(store);
      const applied = applyObserverResult(compiled, store, parsed);
      appendLog(store, applied.summary);
      if (
        parsed.intentCheckId &&
        compiled.manifest.observer?.autoRollIntent &&
        !store.actors[store.activeActorId]?.playerControlled
      ) {
        const aiRes = await runAiTurnAction(compiled, store, {
          actionId: parsed.intentCheckId,
          readShard,
        });
        if (aiRes.ok) appendLog(store, aiRes.message);
      }
      toast(applied.summary, applied.changes.length > 0 ? 'info' : 'warning');
      return { ok: true, message: applied.summary };
    } catch (e: any) {
      const msg = `Observer failed: ${e?.message || e}`;
      hostApi.v1.error?.('[LitRPG-Naiscript]', msg);
      return { ok: false, message: msg };
    } finally {
      observerRunning = false;
    }
  }

  async function runStageExtractPass(): Promise<{ ok: boolean; message: string }> {
    if (stageExtractRunning) return { ok: false, message: 'Scene extraction already running.' };
    if (!compiled.manifest.stage) return { ok: false, message: 'No stage defined for this ruleset.' };
    if (typeof hostApi?.v1?.generate !== 'function') {
      return { ok: false, message: 'Scene extraction unavailable: api.v1.generate is not provided by this host.' };
    }
    stageExtractRunning = true;
    try {
      const docText = await readDocumentText();
      const excerpt = docText.slice(-1500).trim();
      if (!excerpt) return { ok: false, message: 'No recent story text to extract a scene from.' };
      const { systemPrompt, userPrompt } = buildStageExtractPrompt(compiled, store, excerpt);
      const model = compiled.manifest.observer?.model || 'glm-4-6';
      const resp = await hostApi.v1.generate(
        [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        { model, temperature: 0.1, max_tokens: 180 }
      );
      const rawText = extractGenerateText(resp);
      let parsedObj: any = null;
      try {
        const s = rawText.indexOf('{');
        const e = rawText.lastIndexOf('}');
        if (s >= 0 && e > s) parsedObj = JSON.parse(rawText.slice(s, e + 1));
      } catch {
        parsedObj = null;
      }
      const change = sanitizeStageChange(
        compiled,
        store,
        parsedObj?.stageChange ?? parsedObj
      );
      if (!change) {
        return { ok: true, message: 'No scene change detected in recent story.' };
      }
      pushSnapshot(store);
      if (change.name) setStageName(store, change.name);
      if (change.fields) {
        for (const [k, v] of Object.entries(change.fields)) {
          setStageField(compiled, store, k, v);
        }
      }
      store.ui.suggestedStage = null;
      store.stateRev++;
      const msg = `Scene synced: ${formatStageSummary(compiled, store)}`;
      appendLog(store, msg);
      return { ok: true, message: msg };
    } catch (e: any) {
      return { ok: false, message: `Scene extraction failed: ${e?.message || e}` };
    } finally {
      stageExtractRunning = false;
    }
  }

  async function ensureDocumentParagraphBreak(): Promise<boolean> {
    if (!resolveSettingsMap(compiled, store).autoParagraphBreak) return false;
    if (typeof hostApi?.v1?.permissions?.has === 'function') {
      const allowed = Boolean(await hostApi.v1.permissions.has('documentEdit'));
      if (!allowed) return false;
    }
    const docText = await readDocumentText();
    if (!docText || !docText.trim()) return false;
    if (docText.endsWith('\n\n')) return false;
    const sep = docText.endsWith('\n') ? '\n' : '\n\n';
    try {
      if (typeof hostApi?.v1?.document?.append === 'function') {
        await hostApi.v1.document.append(sep);
        return true;
      }
      if (typeof hostApi?.v1?.document?.appendParagraph === 'function') {
        await hostApi.v1.document.appendParagraph({ text: '' });
        return true;
      }
      if (typeof hostApi?.v1?.document?.set === 'function') {
        await hostApi.v1.document.set(`${docText}${sep}`);
        return true;
      }
    } catch (e: any) {
      hostApi.v1.error?.('[LitRPG-Naiscript] Failed to append paragraph break:', e?.message || e);
    }
    return false;
  }

  async function runSingleAiActorPlan(
    actorId: string,
    passOpts: { forcePlayer?: boolean; actionId?: string; extraContext?: string } = {}
  ): Promise<{ ok: boolean; plan?: any; message: string; plannedBy: 'ai' | 'fallback' }> {
    const actor = store.actors[actorId];
    if (!actor) return { ok: false, message: 'No active actor.', plannedBy: 'fallback' };
    if (actor.playerControlled && !passOpts.forcePlayer) {
      return { ok: false, message: `${actor.name} is Player-Controlled; AI turn plan skipped.`, plannedBy: 'fallback' };
    }
    const lockInfo = getMatchingAiTurnLock(compiled, store, actor);
    if (lockInfo.locked && !lockInfo.forceActionId) {
      const locked = await stageAiTurnPlan(compiled, store, {
        actorId: actor.id,
        plannedBy: 'ai',
        force: passOpts.forcePlayer,
        readShard,
      });
      return { ok: locked.ok, plan: locked.plan, message: locked.message, plannedBy: 'ai' };
    }
    const baseStory = (await readDocumentText()).slice(-1200).trim();
    const recentStory = passOpts.extraContext ? `${baseStory}\n\n${passOpts.extraContext}`.trim() : baseStory;
    if (typeof hostApi?.v1?.generate === 'function') {
      const { systemPrompt, userPrompt, eligible } = buildAiPlannerPrompt(compiled, store, actor.id, recentStory);
      if (eligible.length > 0 || lockInfo.forceActionId) {
        const cfg = compiled.manifest.aiTurnPlanner;
        const model = cfg?.model || compiled.manifest.observer?.model || 'glm-4-6';
        try {
          const resp = await hostApi.v1.generate(
            [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
            {
              model,
              temperature: cfg?.temperature ?? 0.3,
              max_tokens: cfg?.maxTokens ?? 180,
            }
          );
          const rawText = extractGenerateText(resp);
          const parsed = parseAiPlannerJson(rawText, compiled, store, actor, eligible);
          const plannedBy = parsed.valid ? 'ai' : 'fallback';
          const staged = await stageAiTurnPlan(compiled, store, {
            actorId: actor.id,
            actionId: passOpts.actionId || lockInfo.forceActionId || (parsed.valid ? parsed.actionId : undefined),
            targetId: parsed.valid ? parsed.targetId : undefined,
            attr: parsed.valid ? parsed.attr : undefined,
            intent: parsed.valid ? parsed.intent : undefined,
            plannedBy,
            force: passOpts.forcePlayer,
            readShard,
          });
          return { ok: staged.ok, plan: staged.plan, message: staged.message, plannedBy };
        } catch (e: any) {
          hostApi.v1.error?.('[LitRPG-Naiscript] AI Planner generate error (falling back):', e?.message || e);
        }
      }
    }
    const fallback = await stageAiTurnPlan(compiled, store, {
      actorId: actor.id,
      actionId: passOpts.actionId || lockInfo.forceActionId,
      plannedBy: 'fallback',
      force: passOpts.forcePlayer,
      readShard,
    });
    return { ok: fallback.ok, plan: fallback.plan, message: fallback.message, plannedBy: 'fallback' };
  }

  async function runAiPlannerPass(passOpts: { actorId?: string; replan?: boolean; forcePlayer?: boolean; actionId?: string } = {}): Promise<{ ok: boolean; message: string }> {
    if (plannerRunning) return { ok: false, message: 'AI Planner already running.' };
    const turnInfo = getCurrentTurnInfo(compiled, store);
    const targetActorId =
      passOpts.actorId ||
      (turnInfo.active && turnInfo.currentActor ? turnInfo.currentActor.id : store.activeActorId);
    const actor = store.actors[targetActorId];
    if (!actor) return { ok: false, message: 'No active actor.' };
    if (actor.playerControlled && !passOpts.forcePlayer) {
      return { ok: false, message: `${actor.name} is Player-Controlled; AI turn plan skipped.` };
    }
    const curRound = store.turns?.round || 0;
    const existing = store.ui.pendingTurnPlan;
    if (existing && existing.actorId === actor.id && existing.round === curRound && !passOpts.replan) {
      return { ok: true, message: `Reusing staged AI turn plan: ${existing.label}` };
    }
    plannerRunning = true;
    try {
      const isCombatMode = store.stage.mode === 'combat' || store.stage.roundScale === 'combat';
      const shouldBatch =
        turnInfo.active &&
        isCombatMode &&
        !passOpts.actorId &&
        !passOpts.actionId &&
        !passOpts.forcePlayer &&
        Boolean(resolveSettingsMap(compiled, store).batchAiTurns);
      if (shouldBatch) {
        const waveIds = getConsecutiveAiTurnActorIds(compiled, store, 4);
        if (waveIds.length > 1) {
          const wavePlans: any[] = [];
          const priorBeats: string[] = [];
          for (const wId of waveIds) {
            const single = await runSingleAiActorPlan(wId, {
              extraContext: priorBeats.length > 0 ? `Earlier in this enemy wave:\n${priorBeats.join('\n')}` : '',
            });
            if (single.ok && single.plan) {
              wavePlans.push(single.plan);
              priorBeats.push(`- ${single.plan.actorName}: ${single.plan.label}${single.plan.targetName ? ` vs ${single.plan.targetName}` : ''}${single.plan.outcomeLabel ? ` (${single.plan.outcomeLabel})` : ''}`);
            }
          }
          if (wavePlans.length > 1) {
            const wave = combineBatchedAiTurnPlans(compiled, store, wavePlans);
            appendLog(store, `[AI Wave] ${wavePlans.map((p) => p.actorName).join(', ')}`);
            return { ok: true, message: wave.cue };
          }
        }
      }
      const single = await runSingleAiActorPlan(targetActorId, passOpts);
      const tag = single.plannedBy === 'ai' ? '[AI]' : '[Fallback]';
      if (single.ok) appendLog(store, `${tag} ${single.message}`);
      return { ok: single.ok, message: single.ok ? `${tag} ${single.message}` : single.message };
    } finally {
      plannerRunning = false;
    }
  }

  async function runAiTurnsAuto(): Promise<{ ok: boolean; message: string }> {
    const turnInfo = getCurrentTurnInfo(compiled, store);
    if (!turnInfo.active || !turnInfo.currentActor) {
      return { ok: false, message: 'Turn tracker is inactive.' };
    }
    if (turnInfo.currentActor.playerControlled) {
      return { ok: false, message: `It is ${turnInfo.currentActor.name}'s (Player) turn.` };
    }
    const planRes = await runAiPlannerPass({ replan: false });
    if (!planRes.ok) return planRes;
    await ensureDocumentParagraphBreak();
    autoContinueAiTurnsRemaining = resolveSettingsMap(compiled, store).batchAiTurns ? 0 : 6;
    await persistStore();
    await syncMemoryAndAn();
    await dispatcher.requestUpdate();
    const genRes = await triggerEditorGenerate();
    return genRes.ok
      ? { ok: true, message: 'Running AI turn(s)...' }
      : { ok: true, message: 'AI turn planned & ready — click Send to generate.' };
  }

  async function clearAllData(): Promise<{ ok: boolean; message: string }> {
    try {
      if (typeof hostApi?.v1?.storyStorage?.remove === 'function') {
        await hostApi.v1.storyStorage.remove(STORE_STORAGE_KEY);
      } else if (typeof hostApi?.v1?.storyStorage?.set === 'function') {
        await hostApi.v1.storyStorage.set(STORE_STORAGE_KEY, null);
      }
    } catch (e: any) {
      hostApi.v1.error?.('[LitRPG-Naiscript] Failed to remove storyStorage:', e?.message || e);
    }
    clearShardCache();
    await ensureLorebookEditPermission({ interactive: true });
    await clearManagedCharacterEntries(hostApi, compiled, store);
    charLbSyncCache.clear();
    await ensureStoryEditPermission({ interactive: true });
    try {
      if (hostApi?.v1?.memory?.set) {
        const curMem = typeof hostApi.v1.memory.get === 'function' ? coerceContextText(await hostApi.v1.memory.get()) : '';
        const cleanedMem = mergeManagedContextBlock(curMem, '', MEMORY_BLOCK_START, MEMORY_BLOCK_END);
        if (cleanedMem !== curMem) await hostApi.v1.memory.set(cleanedMem);
      }
      if (hostApi?.v1?.an?.set) {
        const curAn = typeof hostApi.v1.an.get === 'function' ? coerceContextText(await hostApi.v1.an.get()) : '';
        const cleanedAn = mergeManagedContextBlock(curAn, '', AN_BLOCK_START, AN_BLOCK_END);
        if (cleanedAn !== curAn) await hostApi.v1.an.set(cleanedAn);
      }
    } catch (e: any) {
      hostApi.v1.error?.('[LitRPG-Naiscript] Failed to clear Memory/AN blocks:', e?.message || e);
    }
    baseManifest = fallback;
    activeOverlay = null;
    overlayEntryId = null;
    compiled = compileRuleset(fallback, { registry });
    activeCategoryId = null;
    readShard = createLorebookShardReader(hostApi, null);
    guard = createAutoStopGuard(compiled);
    cmdDraft = '';
    nameDraft = '';
    chargenManualDraft = {};
    store = createInitialStore(compiled);
    store.ui.activeTab = 'system';
    store.ui.clearDataConfirmStep = 0;
    store.ui.pendingLorebookConfirm = null;
    store.ui.pendingDeleteActorId = null;
    store.activeCategoryId = null;
    store.activeCategoryName = '';
    try {
      const disc = await discoverLorebookManifests(hostApi);
      store.availableManifests = toAvailableManifestList(disc.manifests);
    } catch {
      store.availableManifests = [];
    }
    const msg = 'Cleared all LitRPG data (manifest, characters, world, and context reset).';
    toast(msg, 'warning');
    await dispatcher.requestUpdate();
    return { ok: true, message: msg };
  }

  const actions: Record<string, any> = {
    onSwitchTab: async (tab: 'play' | 'roll' | 'sheet' | 'body' | 'system') => {
      if (tab !== 'system') {
        store.ui.clearDataConfirmStep = 0;
        store.ui.pendingLorebookConfirm = null;
      }
      if (tab !== 'sheet') {
        store.ui.pendingDeleteActorId = null;
      }
      store.ui.activeTab = tab;
      await commitMutation(false);
    },
    onClearDataStep: async (step: 1 | 2) => {
      store.ui.clearDataConfirmStep = step;
      await dispatcher.requestUpdate();
    },
    onClearDataCancel: async () => {
      store.ui.clearDataConfirmStep = 0;
      await dispatcher.requestUpdate();
    },
    onClearAllData: async () => {
      await clearAllData();
    },
    onRunCheck: async (checkId: string) => {
      const draft = store.ui.rollDraft || {};
      const cDef = compiled.manifest.resolution?.checks?.[checkId];
      const dcArg = cDef?.mode === 'target_number' && draft.dc !== undefined ? `${draft.dc}` : '';
      const res = await runSlashCommand(
        compiled,
        store,
        `/roll ${checkId} ${draft.attr || ''} ${dcArg}`.trim(),
        { readShard, onSelectManifest: actions.onSelectManifest }
      );
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onSetRollDraft: async (patch: Record<string, any>) => {
      store.ui.rollDraft = { ...(store.ui.rollDraft || {}), ...patch };
      store.stateRev++;
      await commitMutation(false);
    },
    onSwitchActor: async (actorId: string) => {
      if (store.actors[actorId]) {
        const turnInfo = getCurrentTurnInfo(compiled, store);
        const keepForActiveTurn = Boolean(
          turnInfo.active &&
          turnInfo.currentActor &&
          store.ui.pendingTurnPlan?.actorId === turnInfo.currentActor.id
        );
        if (store.ui.pendingTurnPlan && store.ui.pendingTurnPlan.actorId !== actorId && !keepForActiveTurn) {
          store.ui.pendingTurnPlan = null;
        }
        store.activeActorId = actorId;
        nameDraft = '';
        store.stateRev++;
        await commitMutation(true);
      }
    },
    onNameInput: (v: string) => {
      nameDraft = String(v ?? '');
    },
    onRenameActor: async () => {
      const trimmed = nameDraft.trim();
      if (!trimmed) {
        toast('Enter a character name first.', 'warning');
        return;
      }
      pushSnapshot(store);
      const res = await runSlashCommand(compiled, store, `/rename ${trimmed}`, { readShard, onSelectManifest: actions.onSelectManifest });
      nameDraft = '';
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'success' : 'warning');
      await commitMutation(true);
    },
    onSetRole: async (roleKey: string) => {
      pushSnapshot(store);
      const res = await runSlashCommand(compiled, store, `/role ${roleKey}`, { readShard, onSelectManifest: actions.onSelectManifest });
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'success' : 'warning');
      await commitMutation(true);
    },
    onSetClass: async (classKey: string) => {
      pushSnapshot(store);
      const res = await runSlashCommand(compiled, store, `/class set ${classKey}`, { readShard, onSelectManifest: actions.onSelectManifest });
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'success' : 'warning');
      await commitMutation(true);
    },
    onRerollBehavior: async () => {
      const res = await runSlashCommand(compiled, store, '/behavior roll', { readShard, onSelectManifest: actions.onSelectManifest });
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onTogglePlayerControlled: async () => {
      const res = await runSlashCommand(compiled, store, '/player toggle', { readShard, onSelectManifest: actions.onSelectManifest });
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'success' : 'warning');
      await commitMutation(true);
    },
    onToggleSheetSkills: async () => {
      store.ui.sheetSkillsExpanded = !store.ui.sheetSkillsExpanded;
      store.stateRev++;
      await commitMutation(false);
    },
    onStartTurns: async () => {
      const res = await runSlashCommand(compiled, store, '/turn start', { readShard, onSelectManifest: actions.onSelectManifest });
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onNextTurn: async () => {
      autoContinueAiTurnsRemaining = 0;
      pushSnapshot(store);
      store.ui.pendingTurnPlan = null;
      const res = await runSlashCommand(compiled, store, '/turn next', { readShard, onSelectManifest: actions.onSelectManifest });
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onRunAiTurns: async () => {
      const res = await runAiTurnsAuto();
      toast(res.message, res.ok ? 'info' : 'warning');
    },
    onToggleAiPlanner: async () => {
      const res = await runSlashCommand(compiled, store, '/aiplan toggle', { readShard, onSelectManifest: actions.onSelectManifest });
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(false);
    },
    onRunAiPlanner: async (actorId?: string) => {
      const res = await runAiPlannerPass({ actorId, replan: true });
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onClearAiPlan: async () => {
      const res = await runSlashCommand(compiled, store, '/aiplan clear', { readShard, onSelectManifest: actions.onSelectManifest });
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onAiTurnAction: async (actionId?: string) => {
      pushSnapshot(store);
      const cmd = actionId ? `/aiact ${actionId}` : '/aiact';
      const res = await runSlashCommand(compiled, store, cmd, { readShard, onSelectManifest: actions.onSelectManifest });
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onEndTurns: async () => {
      autoContinueAiTurnsRemaining = 0;
      const res = await runSlashCommand(compiled, store, '/turn end', { readShard, onSelectManifest: actions.onSelectManifest });
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onToggleAutoTurns: async () => {
      const res = await runSlashCommand(compiled, store, '/turn auto toggle', { readShard, onSelectManifest: actions.onSelectManifest });
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(false);
    },
    onToggleObserver: async () => {
      const res = await runSlashCommand(compiled, store, '/observer toggle', { readShard, onSelectManifest: actions.onSelectManifest });
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(false);
    },
    onRunObserver: async () => {
      const res = await runObserverPass();
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onSetActionTarget: async (targetId: string) => {
      if (store.actors[targetId]) {
        store.ui.actionTargetId = targetId;
        store.stateRev++;
        await commitMutation(false);
      }
    },
    onCycleActionTarget: async () => {
      const others = Object.values(store.actors).filter((a) => a.id !== store.activeActorId && a.inScene);
      if (others.length === 0) return;
      const idx = others.findIndex((a) => a.id === store.ui.actionTargetId);
      store.ui.actionTargetId = others[(idx + 1) % others.length].id;
      store.stateRev++;
      await commitMutation(false);
    },
    onCycleActorFaction: async (actorId: string) => {
      const target = store.actors[actorId];
      if (!target) return;
      const order = ['party', 'neutral', 'hostile'];
      const cur = order.indexOf(target.faction || 'neutral');
      target.faction = order[(cur + 1) % order.length];
      store.stateRev++;
      appendLog(store, `${target.name} faction → ${target.faction}`);
      await commitMutation(true);
    },
    onCopyText: async (text: string, label = 'Text') => {
      const clean = String(text || '').trim();
      if (!clean) {
        toast(`Nothing to copy for ${label}.`, 'warning');
        return;
      }
      try {
        if (hostApi?.v1?.clipboard?.writeText) {
          let allowed = true;
          if (hostApi?.v1?.permissions?.has) {
            allowed = Boolean(await hostApi.v1.permissions.has('clipboardWrite'));
          }
          if (!allowed && hostApi?.v1?.permissions?.request) {
            allowed = Boolean(
              await hostApi.v1.permissions.request(
                'clipboardWrite',
                `Copy character appearance prose or ${compiled.manifest.appearanceConfig?.imageTagsLabel || 'image'} tags to your clipboard.`
              )
            );
          }
          if (!allowed) {
            toast('Clipboard permission denied.', 'warning');
            return;
          }
          await hostApi.v1.clipboard.writeText(clean);
          toast(`Copied ${label} to clipboard!`, 'success');
          return;
        }
        const navClip = (globalThis as any)?.navigator?.clipboard;
        if (navClip?.writeText) {
          await navClip.writeText(clean);
          toast(`Copied ${label} to clipboard!`, 'success');
          return;
        }
        toast('Clipboard API unavailable in this host.', 'warning');
      } catch (e: any) {
        hostApi.v1.error?.('[LitRPG-Naiscript] Failed to copy to clipboard:', e?.message || e);
        toast(`Failed to copy ${label}.`, 'warning');
      }
    },
    onUseItem: async (itemKey: string) => {
      pushSnapshot(store);
      const started = startItemChoicePicker(compiled, store, store.activeActorId, itemKey, { isFacility: false });
      if (!started.needsChoice && started.result) {
        appendLog(store, started.result.message);
        toast(started.result.message, started.result.ok ? 'info' : 'warning');
      }
      await commitMutation(true);
    },
    onCycleItemMode: async (itemKey: string) => {
      pushSnapshot(store);
      const res = cycleItemMode(compiled, store, store.activeActorId, itemKey);
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onToggleCatalogItem: async (itemKey: string) => {
      pushSnapshot(store);
      const inv = store.actors[store.activeActorId]?.inventory?.find((i) => i.key === itemKey);
      const def = getItemDef(compiled, itemKey);
      const res = inv?.equipped
        ? unequipCatalogItem(compiled, store, store.activeActorId, itemKey)
        : def?.kind === 'costume'
          ? equipCostume(compiled, store, store.activeActorId, itemKey, { enforceTurn: true })
          : equipCatalogItem(compiled, store, store.activeActorId, itemKey);
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onOpenCostumePicker: async () => {
      const res = startCostumePicker(compiled, store, store.activeActorId, { enforceTurn: true });
      if (!res.ok) toast(res.message, 'warning');
      await commitMutation(false);
    },
    onCostumeFilter: async (category: 'all' | 'primary' | 'accessory') => {
      const pd = store.ui.pendingDecision;
      if (!pd || pd.kind !== 'costume_picker') return;
      pd.categoryFilter = category;
      pd.page = 0;
      const list = getCatalogCostumes(compiled, { category, tags: pd.tagFilter });
      pd.selectedKey = list[0]?.key || '';
      store.stateRev++;
      await commitMutation(false);
    },
    onCostumePage: async (page: number) => {
      const pd = store.ui.pendingDecision;
      if (!pd || pd.kind !== 'costume_picker') return;
      pd.page = Math.max(0, Math.floor(Number(page) || 0));
      store.stateRev++;
      await commitMutation(false);
    },
    onSelectCostume: async (key: string) => {
      const pd = store.ui.pendingDecision;
      if (!pd || pd.kind !== 'costume_picker') return;
      pd.selectedKey = key;
      store.stateRev++;
      await commitMutation(false);
    },
    onConfirmCostume: async (key?: string) => {
      const pd = store.ui.pendingDecision;
      if (!pd || pd.kind !== 'costume_picker') return;
      const targetKey = key || pd.selectedKey;
      if (!targetKey) {
        toast('Select a costume first.', 'warning');
        return;
      }
      pushSnapshot(store);
      const res = equipCostume(compiled, store, pd.actorId, targetKey, {
        freeCost: Boolean(pd.freeCost),
        consumeItemKey: pd.sourceItemKey,
        enforceTurn: true,
      });
      if (!res.ok) {
        toast(res.message, 'warning');
        return;
      }
      store.ui.pendingDecision = null;
      appendLog(store, res.message);
      toast(res.message, 'success');
      await commitMutation(true);
    },
    onCancelCostumePicker: async () => {
      if (store.ui.pendingDecision?.kind === 'costume_picker') {
        store.ui.pendingDecision = null;
        store.stateRev++;
        await commitMutation(false);
      }
    },
    onDropItem: async (itemKey: string) => {
      pushSnapshot(store);
      const res = removeInventoryItem(compiled, store, store.activeActorId, itemKey, 1);
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onRequestLockItem: async (itemKey: string) => {
      store.ui.pendingLockItemKey = itemKey;
      store.stateRev++;
      await commitMutation(false);
    },
    onCancelLockItem: async () => {
      store.ui.pendingLockItemKey = null;
      store.stateRev++;
      await commitMutation(false);
    },
    onConfirmLockItem: async (itemKey: string) => {
      store.ui.pendingLockItemKey = null;
      pushSnapshot(store);
      const res = lockInventoryItem(compiled, store, store.activeActorId, itemKey);
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'warning' : 'danger');
      await commitMutation(true);
    },
    onRollItem: async () => {
      const tableId = compiled.manifest.stage?.defaultItemTableId;
      if (!tableId) {
        toast('No default item table configured for this ruleset.', 'warning');
        return;
      }
      pushSnapshot(store);
      const res = await rollAndGrantItem(compiled, store, store.activeActorId, tableId, { readShard });
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onUseFacility: async (facKey: string) => {
      pushSnapshot(store);
      const started = startItemChoicePicker(compiled, store, store.activeActorId, facKey, { isFacility: true });
      if (!started.needsChoice && started.result) {
        appendLog(store, started.result.message);
        toast(started.result.message, started.result.ok ? 'info' : 'warning');
      }
      await commitMutation(true);
    },
    onUsePower: async (powerKey: string) => {
      pushSnapshot(store);
      const started = startItemChoicePicker(compiled, store, store.activeActorId, powerKey, { isPower: true });
      if (!started.needsChoice && started.result) {
        appendLog(store, started.result.message);
        toast(started.result.message, started.result.ok ? 'info' : 'warning');
      }
      await commitMutation(true);
    },
    onPickItemChoice: async (value: string | undefined) => {
      const pd = store.ui.pendingDecision;
      if (!pd || pd.kind !== 'item_choice') return;
      store.ui.pendingDecision = null;
      const choice = value !== undefined ? { [pd.choiceKey]: value } : undefined;
      const res = pd.isPower
        ? usePowerAction(compiled, store, pd.actorId, pd.key, pd.actionId, { targetId: pd.targetId, choice })
        : pd.isFacility
          ? useFacilityAction(compiled, store, pd.actorId, pd.key, { targetId: pd.targetId, choice })
          : useItemAction(compiled, store, pd.actorId, pd.key, pd.actionId, { targetId: pd.targetId, choice });
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onTargetPickerList: async (listId: string) => {
      const pd = store.ui.pendingDecision;
      if (!pd || pd.kind !== 'target_picker') return;
      pd.activeListId = listId;
      store.stateRev++;
      await commitMutation(false);
    },
    onPickActionTarget: async (targetId: string) => {
      const pd = store.ui.pendingDecision;
      if (!pd || pd.kind !== 'target_picker') return;
      store.ui.pendingDecision = null;
      const started = startItemChoicePicker(compiled, store, pd.actorId, pd.key, {
        isPower: Boolean(pd.isPower),
        isFacility: Boolean(pd.isFacility),
        actionId: pd.actionId,
        targetId,
      });
      if (!started.needsChoice && started.result) {
        appendLog(store, started.result.message);
        toast(started.result.message, started.result.ok ? 'info' : 'warning');
      }
      await commitMutation(true);
    },
    onCancelTargetPicker: async () => {
      if (store.ui.pendingDecision?.kind === 'target_picker') {
        store.ui.pendingDecision = null;
        store.stateRev++;
        await commitMutation(false);
      }
    },
    onCancelItemChoice: async () => {
      if (store.ui.pendingDecision?.kind === 'item_choice') {
        store.ui.pendingDecision = null;
        store.stateRev++;
        await commitMutation(false);
      }
    },
    onAddActor: async () => {
      const roles = getActorGeneratorRoles(compiled);
      const isEmpty = Object.keys(store.actors).length === 0;
      const draft = createActorGenDraft(compiled, {
        mode: 'pick_mode',
        ...(isEmpty && roles.includes('pc') ? { role: 'pc', playerControlled: true } : {}),
      });
      store.ui.activeTab = 'sheet';
      store.ui.pendingDecision = { kind: 'actor_gen', prompt: 'Actor Studio', draft };
      store.stateRev++;
      await commitMutation(false);
    },
    onActorGenMode: async (mode: 'pick_mode' | 'npc_builder' | 'ai' | 'preview') => {
      const cur = store.ui.pendingDecision?.kind === 'actor_gen' ? store.ui.pendingDecision.draft : createActorGenDraft(compiled);
      cur.mode = mode;
      cur.error = '';
      if (mode === 'npc_builder') cur.builtSpec = null;
      store.ui.pendingDecision = { kind: 'actor_gen', prompt: 'Actor Studio', draft: cur };
      store.stateRev++;
      await commitMutation(false);
    },
    onActorGenInput: (field: 'name' | 'concept' | 'age' | 'customAppearance', value: string) => {
      if (store.ui.pendingDecision?.kind === 'actor_gen') {
        const draft = store.ui.pendingDecision.draft;
        draft[field] = String(value ?? '');
        if (field === 'customAppearance') draft.builtSpec = null;
      }
    },
    onActorGenBuilderTab: async (tab: 'core' | 'appearance') => {
      if (store.ui.pendingDecision?.kind !== 'actor_gen') return;
      const draft = store.ui.pendingDecision.draft;
      if (tab === 'appearance') {
        const allowedPools = getApplicableAppearancePools(compiled, draft.role, {
          includeAdultOnly: isDraftAdultAppearanceAllowed(compiled, draft),
        });
        draft.builderTab = allowedPools.length > 0 ? 'appearance' : 'core';
      } else {
        draft.builderTab = 'core';
      }
      store.stateRev++;
      await commitMutation(false);
    },
    onActorGenCycleAppearance: async (slot: string) => {
      if (store.ui.pendingDecision?.kind !== 'actor_gen') return;
      const draft = store.ui.pendingDecision.draft;
      const allowedPools = getApplicableAppearancePools(compiled, draft.role, {
        includeAdultOnly: isDraftAdultAppearanceAllowed(compiled, draft),
      });
      const pool = allowedPools.find((p) => p.slot === slot);
      if (!pool) return;
      const opts = getAppearancePoolOptions(compiled, pool, draft.axisValues).map((o) => o.key);
      if (opts.length === 0) return;
      const cur = draft.appearanceSelections?.[slot] || 'random';
      const idx = opts.indexOf(cur);
      const next = opts[(idx + 1) % opts.length];
      draft.appearanceSelections = { ...(draft.appearanceSelections || {}) };
      if (!next || next === 'random') {
        delete draft.appearanceSelections[slot];
      } else {
        draft.appearanceSelections[slot] = next;
      }
      draft.builtSpec = null;
      store.stateRev++;
      await commitMutation(false);
    },
    onActorGenRollAppearance: async () => {
      if (store.ui.pendingDecision?.kind !== 'actor_gen') return;
      const draft = store.ui.pendingDecision.draft;
      const allowedPools = getApplicableAppearancePools(compiled, draft.role, {
        includeAdultOnly: isDraftAdultAppearanceAllowed(compiled, draft),
      });
      const nextSel: Record<string, string> = {};
      for (const pool of allowedPools) {
        const opts = getAppearancePoolOptions(compiled, pool, draft.axisValues).filter((o) => o.key !== 'random');
        if (opts.length > 0) {
          nextSel[pool.slot] = opts[Math.floor(Math.random() * opts.length)].key;
        }
      }
      draft.appearanceSelections = nextSel;
      draft.builtSpec = null;
      store.stateRev++;
      await commitMutation(false);
    },
    onActorGenResetAppearance: async () => {
      if (store.ui.pendingDecision?.kind !== 'actor_gen') return;
      const draft = store.ui.pendingDecision.draft;
      draft.appearanceSelections = {};
      draft.customAppearance = '';
      draft.builtSpec = null;
      store.stateRev++;
      await commitMutation(false);
    },
    onActorGenAge: async (delta: number) => {
      if (store.ui.pendingDecision?.kind !== 'actor_gen') return;
      const draft = store.ui.pendingDecision.draft;
      const cfg = getExactAgeConfig(compiled);
      const cur = parseDraftAge(draft, cfg.defaultAge);
      draft.age = String(Math.max(cfg.minAge, Math.min(cfg.maxAge, cur + delta)));
      pruneDraftAppearance(compiled, draft);
      store.stateRev++;
      await commitMutation(false);
    },
    onActorGenCycleRole: async () => {
      if (store.ui.pendingDecision?.kind !== 'actor_gen') return;
      const draft = store.ui.pendingDecision.draft;
      const roles = getActorGeneratorRoles(compiled);
      const idx = roles.indexOf(draft.role);
      const resolved = resolveRoleAndPcDefault(compiled, roles[(idx + 1) % roles.length] || roles[0] || 'npc');
      draft.role = resolved.role;
      draft.playerControlled = resolved.playerControlled;
      syncDraftAxesForRole(compiled, draft);
      store.stateRev++;
      await commitMutation(false);
    },
    onActorGenTogglePc: async () => {
      if (store.ui.pendingDecision?.kind !== 'actor_gen') return;
      const draft = store.ui.pendingDecision.draft;
      draft.playerControlled = !draft.playerControlled;
      store.stateRev++;
      await commitMutation(false);
    },
    onActorGenLevel: async (delta: number) => {
      if (store.ui.pendingDecision?.kind !== 'actor_gen') return;
      const draft = store.ui.pendingDecision.draft;
      const maxLv = Math.max(1, compiled.manifest.actorGenerator?.maxLevel ?? 20);
      draft.level = Math.max(1, Math.min(maxLv, (Number(draft.level) || 1) + delta));
      store.stateRev++;
      await commitMutation(false);
    },
    onActorGenCycleArchetype: async () => {
      if (store.ui.pendingDecision?.kind !== 'actor_gen') return;
      const draft = store.ui.pendingDecision.draft;
      const allowed = getClassesForRole(compiled, draft.role);
      const cycle = ['none', 'random', ...allowed.map((c) => c.key)];
      const idx = cycle.indexOf(draft.archetype || 'none');
      draft.archetype = cycle[(idx + 1) % cycle.length] || 'none';
      store.stateRev++;
      await commitMutation(false);
    },
    onActorGenCycleAxis: async (axisKey: string) => {
      if (store.ui.pendingDecision?.kind !== 'actor_gen') return;
      const draft = store.ui.pendingDecision.draft;
      const ax = getEditableAxes(compiled, draft.role, draft.axisValues).find((a) => a.key === axisKey);
      if (!ax) return;
      const opts = getAxisOptions(compiled, ax, draft.axisValues).map((o) => o.key);
      if (opts.length === 0) return;
      const idx = opts.indexOf(draft.axisValues?.[axisKey] || '');
      draft.axisValues[axisKey] = opts[(idx + 1) % opts.length];
      syncDraftDependentAxes(compiled, draft);
      pruneDraftAppearance(compiled, draft);
      store.stateRev++;
      await commitMutation(false);
    },
    onActorGenRandomize: async () => {
      if (store.ui.pendingDecision?.kind !== 'actor_gen') return;
      const draft = store.ui.pendingDecision.draft;
      const allowed = getClassesForRole(compiled, draft.role);
      draft.archetype = allowed.length > 0 ? allowed[Math.floor(Math.random() * allowed.length)].key : 'none';
      const editable = getEditableAxes(compiled, draft.role);
      for (const ax of editable) {
        if (ax.tableByAxis) continue;
        const opts = getAxisOptions(compiled, ax, draft.axisValues).filter((o) => o.key !== 'none');
        if (opts.length > 0) {
          draft.axisValues[ax.key] = opts[Math.floor(Math.random() * opts.length)].key;
        }
      }
      syncDraftDependentAxes(compiled, draft);
      for (const ax of editable) {
        if (!ax.tableByAxis) continue;
        const opts = getAxisOptions(compiled, ax, draft.axisValues).filter((o) => o.key !== 'none');
        if (opts.length > 0) {
          draft.axisValues[ax.key] = opts[Math.floor(Math.random() * opts.length)].key;
        }
      }
      if (isExactAgeEnabledForRole(compiled, draft.role)) {
        const cfg = getExactAgeConfig(compiled);
        const bounds = resolveAgeAndSizeFromSpecies(compiled, {
          role: draft.role,
          speciesKey: draft.axisValues?.[cfg.speciesAxisKey],
        });
        const lo = bounds.adultAge;
        const hi = Math.max(lo, Math.min(cfg.maxAge, Math.max(lo + 35, Math.round(bounds.matureAge * 1.1))));
        draft.age = String(lo + Math.floor(Math.random() * (hi - lo + 1)));
      }
      pruneDraftAppearance(compiled, draft);
      draft.builtSpec = null;
      store.stateRev++;
      await commitMutation(false);
    },
    onActorGenPreview: async () => {
      if (store.ui.pendingDecision?.kind !== 'actor_gen') return;
      const draft = store.ui.pendingDecision.draft;
      const spec = buildSpecFromDraft(draft);
      draft.builtSpec = spec;
      draft.preview = buildActorPreview(compiled, store, spec, buildCharacterAppearance);
      draft.mode = 'preview';
      store.stateRev++;
      await commitMutation(false);
    },
    onActorGenAiDraft: async () => {
      const draft = store.ui.pendingDecision?.kind === 'actor_gen' ? store.ui.pendingDecision.draft : createActorGenDraft(compiled, { mode: 'ai' });
      const res = await runAiActorDraft({
        concept: draft.concept,
        roleHint: draft.role,
        levelHint: draft.level,
        nameHint: draft.name,
      });
      toast(res.message, res.ok ? 'success' : 'warning');
      await commitMutation(false);
    },
    onActorGenExtractStory: async () => {
      const draft = store.ui.pendingDecision?.kind === 'actor_gen' ? store.ui.pendingDecision.draft : createActorGenDraft(compiled, { mode: 'ai' });
      const res = await runAiActorDraft({
        extractFromStory: true,
        roleHint: draft.role,
        levelHint: draft.level,
        nameHint: draft.name,
      });
      toast(res.message, res.ok ? 'success' : 'warning');
      await commitMutation(false);
    },
    onActorGenPreset: async (presetId: string) => {
      const preset = (compiled.manifest.actorGenerator?.presets || []).find((p) => p.id === presetId);
      if (!preset) return;
      pushSnapshot(store);
      const spec = applyPresetToSpec(preset);
      const gen = generateActorFromSpec(compiled, store, spec, { commit: true, switchTo: true });
      store.ui.pendingDecision = null;
      store.ui.activeTab = 'sheet';
      if (spec.runChargen && (compiled.manifest.chargen?.length || 0) > 0) {
        startChargenWizard(compiled, store, gen.actor.id);
      } else if (gen.actor.playerControlled || gen.actor.role === 'pc') {
        gen.actor.flags.chargenComplete = true;
      }
      appendLog(store, gen.summary);
      toast(gen.summary, 'success');
      await commitMutation(true);
    },
    onActorGenQuickRole: async (roleKey: string) => {
      pushSnapshot(store);
      const gen = generateActorFromSpec(compiled, store, { role: roleKey }, { commit: true, switchTo: true });
      store.ui.pendingDecision = null;
      store.ui.activeTab = 'sheet';
      appendLog(store, gen.summary);
      toast(gen.summary, 'success');
      await commitMutation(true);
    },
    onActorGenCommit: async (switchTo: boolean) => {
      if (store.ui.pendingDecision?.kind !== 'actor_gen') return;
      const draft = store.ui.pendingDecision.draft;
      pushSnapshot(store);
      const spec = buildSpecFromDraft(draft);
      const gen = generateActorFromSpec(compiled, store, spec, { commit: true, switchTo });
      if (gen.actor.playerControlled || gen.actor.role === 'pc') {
        gen.actor.flags.chargenComplete = true;
      }
      store.ui.pendingDecision = null;
      store.ui.activeTab = 'sheet';
      appendLog(store, gen.summary);
      toast(gen.summary, 'success');
      await commitMutation(true);
    },
    onActorGenCancel: async () => {
      if (store.ui.pendingDecision?.kind === 'actor_gen') {
        store.ui.pendingDecision = null;
        store.stateRev++;
        await commitMutation(false);
      }
    },
    onToggleActorInScene: async (actorId: string) => {
      const target = store.actors[actorId];
      if (!target) return;
      target.inScene = !target.inScene;
      store.stateRev++;
      appendLog(store, `${target.name} is now ${target.inScene ? 'In Scene' : 'Offstage'}.`);
      await commitMutation(true);
    },
    onRequestRemoveActor: async (actorId: string) => {
      store.ui.pendingDeleteActorId = actorId;
      await dispatcher.requestUpdate();
    },
    onCancelRemoveActor: async () => {
      store.ui.pendingDeleteActorId = null;
      await dispatcher.requestUpdate();
    },
    onRemoveActor: async (actorId: string) => {
      store.ui.pendingDeleteActorId = null;
      const target = store.actors[actorId];
      if (!target) return;
      pushSnapshot(store);
      const res = await runSlashCommand(compiled, store, `/actor remove ${target.id}`, { readShard });
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onAcceptSuggestedNpc: async (useAi: boolean) => {
      const sug = store.ui.suggestedNpc;
      if (!sug) return;
      store.ui.suggestedNpc = null;
      if (useAi && typeof hostApi?.v1?.generate === 'function') {
        const res = await runAiActorDraft({
          concept: sug.concept || `Character named ${sug.name}`,
          extractFromStory: true,
          roleHint: sug.role || 'npc',
          nameHint: sug.name,
        });
        toast(res.message, res.ok ? 'success' : 'warning');
        await commitMutation(false);
        return;
      }
      pushSnapshot(store);
      const gen = generateActorFromSpec(
        compiled,
        store,
        { name: sug.name, role: sug.role || 'npc', notes: sug.concept },
        { commit: true, switchTo: false }
      );
      appendLog(store, gen.summary);
      toast(gen.summary, 'success');
      await commitMutation(true);
    },
    onDismissSuggestedNpc: async () => {
      store.ui.suggestedNpc = null;
      store.stateRev++;
      await commitMutation(false);
    },
    onAcceptSuggestedHostiles: async (forceScaleToParty = false) => {
      const groups = store.ui.suggestedHostiles;
      if (!Array.isArray(groups) || groups.length === 0) return;
      store.ui.suggestedHostiles = null;
      pushSnapshot(store);
      const sp = spawnNarrativeHostiles(compiled, store, groups, {
        forceScaleToParty: Boolean(forceScaleToParty),
        startCombat: true,
      });
      appendLog(store, sp.summary);
      toast(sp.summary, sp.ok ? 'success' : 'warning');
      await commitMutation(true);
    },
    onDismissSuggestedHostiles: async () => {
      store.ui.suggestedHostiles = null;
      store.stateRev++;
      await commitMutation(false);
    },
    onAcceptSuggestedStage: async () => {
      const sc = store.ui.suggestedStage;
      if (!sc) return;
      pushSnapshot(store);
      if (sc.name) setStageName(store, sc.name);
      if (sc.fields) {
        for (const [k, v] of Object.entries(sc.fields)) {
          setStageField(compiled, store, k, v);
        }
      }
      store.ui.suggestedStage = null;
      store.stateRev++;
      const msg = `Scene updated: ${formatStageSummary(compiled, store)}`;
      appendLog(store, msg);
      toast(msg, 'success');
      await commitMutation(true);
    },
    onDismissSuggestedStage: async () => {
      store.ui.suggestedStage = null;
      store.stateRev++;
      await commitMutation(false);
    },
    onExtractStageFromStory: async () => {
      const res = await runStageExtractPass();
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onCycleSetting: async (key: string, delta = 1) => {
      pushSnapshot(store);
      const res = cycleSettingValue(compiled, store, key, delta);
      if (res.ok) {
        dispatchHooks(compiled, store, 'onSettingChange', { key: res.key, value: res.value, world: store.world, stage: store.stage });
        appendLog(store, `Setting: ${res.message}`);
      }
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onResetSettings: async () => {
      pushSnapshot(store);
      const res = resetSettings(compiled, store);
      appendLog(store, res.message);
      toast(res.message, 'info');
      await commitMutation(true);
    },
    onRunCommandString: async (command: string) => {
      pushSnapshot(store);
      const res = await runSlashCommand(compiled, store, command, {
        readShard,
        onSelectManifest: actions.onSelectManifest,
        getOverlay: () => activeOverlay,
        onHomebrewAdd: async (sec: string, rawJson: string) => {
          try {
            const parsed = JSON.parse(rawJson);
            const types = getContentCreatorTypes(compiled.manifest);
            const td = types.find((t) => t.targetSection === sec) || types[0];
            const section = sec as HomebrewTargetSection;
            const key = section === 'tableAdditions'
              ? String(parsed.tableId || parsed.key || '').trim()
              : slugifyHomebrewKey(parsed.key || parsed.name || parsed.label || 'custom', 'hb_');
            const def = section === 'tableAdditions' ? (parsed.entry || parsed) : { ...parsed, ...(section !== 'restraints' ? { key } : {}) };
            return await saveAndApplyHomebrewEntry(section, key, def, td?.id || section);
          } catch (e: any) {
            return { ok: false, message: `Invalid JSON: ${e?.message || e}` };
          }
        },
        onHomebrewAiDraft: async (typeId: string, desc: string) => await runAiHomebrewDraft(typeId, desc),
        onAiActorDraft: async (concept: string) => await runAiActorDraft({ concept }),
        onExtractNpcFromStory: async () => await runAiActorDraft({ extractFromStory: true }),
        onHomebrewRemove: async (sec: string, key: string, entryId?: string) => await deleteHomebrewEntry(sec as HomebrewTargetSection, key, entryId),
        onHomebrewExport: async () => {
          const text = activeOverlay ? formatOverlayEntryText(baseManifest.name, activeOverlay) : '';
          if (!text) return { ok: true, message: 'Overlay is empty.' };
          return await copyTextWithPermission(text, 'Homebrew overlay');
        },
      });
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onRollTable: async (tableId: string) => {
      const res = await rollTable(compiled, store, tableId, {}, { readShard });
      store.ui.primedCue = `[${res.roll}] ${res.label}`;
      appendLog(store, `Table ${tableId} [${res.roll}]: ${res.label}`);
      toast(`[${res.roll}] ${res.label}`, 'info');
      await commitMutation(true);
    },
    onSpendAction: async (actionId: string) => {
      pushSnapshot(store);
      const res = await executeSpendAction(compiled, store, actionId, { readShard });
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onGenerateStage: async () => {
      pushSnapshot(store);
      const res = await generateStage(compiled, store, { readShard });
      const msg = res.ok ? formatStageSummary(compiled, store) : res.summary[0];
      appendLog(store, msg);
      toast(msg, res.ok ? 'success' : 'warning');
      await commitMutation(true);
    },
    onSetSceneMode: async (modeKey: string) => {
      pushSnapshot(store);
      const res = setSceneMode(compiled, store, modeKey);
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onDismissSuggestedMode: async () => {
      store.ui.suggestedSceneMode = null;
      store.stateRev++;
      await commitMutation(false);
    },
    onRollEncounter: async () => {
      pushSnapshot(store);
      const hasTemplates = (compiled.manifest.actorGenerator?.encounterTemplates?.length || 0) > 0;
      if (hasTemplates && !compiled.manifest.stage?.encounterTableSize) {
        const res = spawnEncounter(compiled, store, 'random');
        appendLog(store, res.message);
        toast(res.message, res.ok ? 'success' : 'warning');
        await commitMutation(true);
        return;
      }
      const res = rollStageEncounter(compiled, store);
      const msg = res.ok && res.entry ? `Encounter [${res.roll}]: ${res.entry.label}` : 'No encounter table.';
      appendLog(store, msg);
      toast(msg, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onEndEncounter: async () => {
      pushSnapshot(store);
      const res = endEncounter(compiled, store, { removeDefeated: true });
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onAdvanceTime: async (minutes: number) => {
      pushSnapshot(store);
      advanceTimeMinutes(compiled, store, minutes);
      const msg = `Time +${minutes}m (Day ${store.world.day}, ${store.world.period})`;
      appendLog(store, msg);
      toast(msg, 'info');
      await commitMutation(true);
    },
    onRollWeather: async () => {
      pushSnapshot(store);
      const res = await rollWorldWeather(compiled, store, { readShard });
      const msg = res.ok ? `Weather: ${res.weather}` : 'No weather table.';
      appendLog(store, msg);
      toast(msg, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onDrawCard: async (deckId: string) => {
      const card = drawCard(compiled, store, deckId, { toHand: store.activeActorId });
      if (card) {
        appendLog(store, `Drew: ${card.label}`);
        toast(`Drew: ${card.label}`, 'info');
      }
      await commitMutation(true);
    },
    onTickTrack: async (trackKey: string, delta: number) => {
      pushSnapshot(store);
      tickTrack(compiled, store, trackKey, delta);
      await commitMutation(true);
    },
    onEscape: async (restraintKey: string, method: string) => {
      if (method === 'ally_rescue') {
        await runAllyRescuePass(restraintKey);
        return;
      }
      pushSnapshot(store);
      const res = attemptEscape(compiled, store, store.activeActorId, restraintKey, method);
      appendLog(store, res.escaped ? `Escaped ${restraintKey}` : `Escape failed (${res.roll}/${res.dc})`);
      await commitMutation(true);
    },
    onUnlock: async (restraintKey: string, method: string) => {
      pushSnapshot(store);
      const res = unlockItem(compiled, store, store.activeActorId, restraintKey, { method });
      appendLog(store, res.ok ? `Unlocked ${restraintKey}` : `Unlock failed (${res.reason})`);
      await commitMutation(true);
    },
    onToggleEquipSlot: async (slotKey: string) => {
      pushSnapshot(store);
      const res = toggleEquipSlot(compiled, store, store.activeActorId, slotKey);
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onToggleDamageSlot: async (slotKey: string) => {
      pushSnapshot(store);
      const item = store.actors[store.activeActorId]?.inventory?.find((i) => i.slot === slotKey);
      const isDamaged = Boolean(item && (item.damaged === true || (typeof item.wear === 'number' && item.wear <= 0)));
      const res = setSlotDamaged(compiled, store, store.activeActorId, slotKey, !isDamaged);
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onSetGarmentState: async (slotKey: string, state: any) => {
      pushSnapshot(store);
      const res = setSlotGarmentState(compiled, store, store.activeActorId, slotKey, state);
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onTidyClothing: async (opts: { includeRemoved?: boolean } = {}) => {
      pushSnapshot(store);
      const res = tidyActorClothing(compiled, store, store.activeActorId, opts);
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onUndo: async () => {
      const ok = undoSnapshot(store);
      toast(ok ? 'Reverted snapshot.' : 'No snapshot available.', ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onRequestReload: async () => {
      store.ui.clearDataConfirmStep = 0;
      store.ui.pendingLorebookConfirm = { kind: 'reload' };
      await dispatcher.requestUpdate();
    },
    onReload: async () => {
      store.ui.pendingLorebookConfirm = null;
      const res = await applyLoadedManifest(compiled.id, activeCategoryId, {
        preserveCharactersIfCompatible: true,
        clearCharactersIfChanged: true,
        upgradeExtendedBase: true,
      });
      if (res.ok && compiled.id !== EMPTY_SHELL_MANIFEST.id) {
        await hydrateActorsFromLorebook(hostApi, compiled, store, { extendsId: activeExtendsId });
      }
      toast(res.msg, res.ok ? 'success' : 'warning');
      await commitMutation(true);
    },
    getOverlay: () => activeOverlay,
    onHomebrewOpen: async () => {
      store.ui.activeTab = 'system';
      store.ui.pendingDecision = { kind: 'homebrew', draft: createHomebrewDraft(compiled.manifest) };
      store.stateRev++;
      await commitMutation(false);
    },
    onHomebrewClose: async () => {
      if (store.ui.pendingDecision?.kind === 'homebrew') {
        store.ui.pendingDecision = null;
        store.stateRev++;
        await commitMutation(false);
      }
    },
    onHomebrewSetMode: async (mode: string) => {
      const pd = store.ui.pendingDecision;
      if (!pd || pd.kind !== 'homebrew') return;
      pd.draft.mode = mode;
      pd.draft.validationErrors = [];
      store.stateRev++;
      await commitMutation(false);
    },
    onHomebrewSelectType: async (typeId: string) => {
      const types = getContentCreatorTypes(compiled.manifest);
      const td = types.find((t) => t.id === typeId) || types[0];
      const draft = createHomebrewDraft(compiled.manifest, td);
      draft.mode = 'wizard';
      draft.step = 1;
      store.ui.pendingDecision = { kind: 'homebrew', draft };
      store.stateRev++;
      await commitMutation(false);
    },
    onHomebrewField: async (key: string, value: any) => {
      const pd = store.ui.pendingDecision;
      if (!pd || pd.kind !== 'homebrew') return;
      pd.draft[key] = value;
      store.stateRev++;
      if (key === 'typeId' || key === 'section' || key === 'hasActiveAction' || key === 'targetTableId' || key === 'tablePage' || key === 'managePage' || key === 'dieMod') {
        await commitMutation(false);
      }
    },
    onHomebrewCycle: async (key: string) => {
      const pd = store.ui.pendingDecision;
      if (!pd || pd.kind !== 'homebrew') return;
      const d = pd.draft;
      if (key === 'costumeCategory') {
        d.costumeCategory = d.costumeCategory === 'accessory' ? 'primary' : 'accessory';
      } else if (key === 'slot') {
        const slots = getHomebrewSlotCycle();
        const i = slots.indexOf(d.slot);
        d.slot = slots[(i + 1) % slots.length];
      } else if (key === 'imageRating') {
        const ratings = getHomebrewRatingCycle();
        const i = ratings.indexOf(d.imageRating);
        d.imageRating = ratings[(i + 1) % ratings.length];
      } else if (key === 'checkId') {
        const cks = Object.keys(compiled.manifest.resolution?.checks || {});
        if (cks.length > 0) {
          const i = cks.indexOf(d.checkId);
          d.checkId = cks[(i + 1) % cks.length];
        }
      } else if (key === 'actionEffectKind') {
        const kinds = ['prime_cue', 'delta_resource', 'apply_condition', 'arm_check_mod'];
        const i = kinds.indexOf(d.actionEffectKind);
        d.actionEffectKind = kinds[(i + 1) % kinds.length];
      }
      store.stateRev++;
      await commitMutation(false);
    },
    onHomebrewStatMod: async (attrKey: string, delta: number) => {
      const pd = store.ui.pendingDecision;
      if (!pd || pd.kind !== 'homebrew') return;
      if (!pd.draft.statMods) pd.draft.statMods = {};
      pd.draft.statMods[attrKey] = (Number(pd.draft.statMods[attrKey]) || 0) + delta;
      store.stateRev++;
      await commitMutation(false);
    },
    onHomebrewStep: async (step: number) => {
      const pd = store.ui.pendingDecision;
      if (!pd || pd.kind !== 'homebrew') return;
      pd.draft.mode = 'wizard';
      pd.draft.step = step;
      store.stateRev++;
      await commitMutation(false);
    },
    onHomebrewBuildPreview: async () => {
      const pd = store.ui.pendingDecision;
      if (!pd || pd.kind !== 'homebrew') return;
      const built = buildDefFromHomebrewDraft(compiled.manifest, pd.draft);
      const rep = validateOverlayEntryAgainstBase(baseManifest, activeOverlay, built.section, built.key, built.def, {
        isEdit: Boolean(pd.draft.isEdit),
        registry,
      });
      pd.draft.builtKey = built.key;
      pd.draft.section = built.section;
      pd.draft.builtDef = built.def;
      pd.draft.rawJsonText = JSON.stringify(built.def, null, 2);
      pd.draft.validationErrors = rep.errors;
      pd.draft.mode = 'preview';
      pd.draft.step = 3;
      store.stateRev++;
      await commitMutation(false);
    },
    onHomebrewAiDraft: async () => {
      const pd = store.ui.pendingDecision;
      if (!pd || pd.kind !== 'homebrew') return;
      const res = await runAiHomebrewDraft(pd.draft.typeId, pd.draft.aiPromptText);
      toast(res.message, res.ok ? 'success' : 'warning');
      await commitMutation(false);
    },
    onHomebrewParseJson: async () => {
      const pd = store.ui.pendingDecision;
      if (!pd || pd.kind !== 'homebrew') return;
      try {
        const parsed = JSON.parse(String(pd.draft.rawJsonText || '').trim());
        const sec = pd.draft.section as HomebrewTargetSection;
        const key = sec === 'tableAdditions'
          ? String(parsed.tableId || pd.draft.targetTableId || parsed.key || '').trim()
          : slugifyHomebrewKey(parsed.key || parsed.name || parsed.label || 'custom', 'hb_');
        const def = sec === 'tableAdditions'
          ? { ...(parsed.entry || parsed), id: slugifyHomebrewKey((parsed.entry || parsed).id || (parsed.entry || parsed).label || 'entry', 'hb_') }
          : { ...parsed, ...(sec !== 'restraints' ? { key } : {}) };
        const rep = validateOverlayEntryAgainstBase(baseManifest, activeOverlay, sec, key, def, {
          isEdit: Boolean(pd.draft.isEdit),
          registry,
        });
        pd.draft.builtKey = key;
        pd.draft.builtDef = def;
        pd.draft.validationErrors = rep.errors;
        pd.draft.mode = 'preview';
        pd.draft.step = 3;
      } catch (e: any) {
        pd.draft.validationErrors = [`Invalid JSON: ${e?.message || e}`];
      }
      store.stateRev++;
      await commitMutation(false);
    },
    onHomebrewSave: async (grantToActive: boolean) => {
      const pd = store.ui.pendingDecision;
      if (!pd || pd.kind !== 'homebrew' || !pd.draft.builtDef) return;
      pushSnapshot(store);
      const res = await saveAndApplyHomebrewEntry(
        pd.draft.section,
        pd.draft.builtKey,
        pd.draft.builtDef,
        pd.draft.typeId,
        { isEdit: Boolean(pd.draft.isEdit), grantToActive }
      );
      if (res.ok) {
        store.ui.pendingDecision = null;
        appendLog(store, res.message);
        toast(res.message, 'success');
        await commitMutation(true);
      } else {
        pd.draft.validationErrors = [res.message];
        toast(res.message, 'warning');
        await commitMutation(false);
      }
    },
    onHomebrewGrant: async (section: HomebrewTargetSection, key: string) => {
      const def = (activeOverlay as any)?.[section]?.[key];
      if (!def) return;
      pushSnapshot(store);
      const msg = grantHomebrewEntryToActor(section, key, def);
      if (msg) {
        appendLog(store, msg);
        toast(msg, 'success');
      }
      await commitMutation(true);
    },
    onHomebrewEdit: async (section: HomebrewTargetSection, key: string, entryId?: string) => {
      const entry = listOverlayEntries(activeOverlay).find(
        (e) => e.section === section && e.key === key && (!entryId || e.entryId === entryId)
      );
      if (!entry) return;
      const td = getContentCreatorTypes(compiled.manifest).find((t) => t.id === entry.typeId)
        || getContentCreatorTypes(compiled.manifest).find((t) => t.targetSection === section);
      store.ui.pendingDecision = {
        kind: 'homebrew',
        draft: createHomebrewDraft(compiled.manifest, td, { section, key, entryId, def: entry.def }),
      };
      store.stateRev++;
      await commitMutation(false);
    },
    onHomebrewDelete: async (section: HomebrewTargetSection, key: string, entryId?: string) => {
      pushSnapshot(store);
      const res = await deleteHomebrewEntry(section, key, entryId);
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
    onHomebrewCopyJson: async () => {
      const pd = store.ui.pendingDecision;
      if (!pd || pd.kind !== 'homebrew') return;
      const text = JSON.stringify({ key: pd.draft.builtKey, def: pd.draft.builtDef }, null, 2);
      const res = await copyTextWithPermission(text, 'custom entry JSON');
      toast(res.message, res.ok ? 'success' : 'warning');
    },
    onHomebrewExport: async () => {
      const text = activeOverlay ? formatOverlayEntryText(baseManifest.name, activeOverlay) : '';
      if (!text) {
        toast('No custom overlay entries to export.', 'warning');
        return;
      }
      const res = await copyTextWithPermission(text, 'Homebrew Lorebook overlay');
      toast(res.message, res.ok ? 'success' : 'warning');
    },
    onRequestSelectManifest: async (manifestId: string, manifestName: string, categoryId: string | null) => {
      store.ui.clearDataConfirmStep = 0;
      store.ui.pendingLorebookConfirm = { kind: 'select', manifestId, manifestName, categoryId };
      await dispatcher.requestUpdate();
    },
    onCancelLorebookAction: async () => {
      store.ui.pendingLorebookConfirm = null;
      await dispatcher.requestUpdate();
    },
    onConfirmLorebookAction: async () => {
      const pend = store.ui.pendingLorebookConfirm;
      if (!pend) return;
      store.ui.pendingLorebookConfirm = null;
      if (pend.kind === 'select' && pend.manifestId) {
        await actions.onSelectManifest(pend.manifestId, pend.categoryId ?? null);
      } else {
        await actions.onReload();
      }
    },
    onSelectManifest: async (manifestId: string, categoryId: string | null) => {
      store.ui.pendingLorebookConfirm = null;
      const res = await applyLoadedManifest(manifestId, categoryId, {
        preserveCharactersIfCompatible: true,
        clearCharacters: true,
      });
      toast(res.msg, res.ok ? 'success' : 'warning');
      await commitMutation(true);
    },
    onAutoChargen: async () => {
      if (!store.actors[store.activeActorId]) {
        const roles = compiled.manifest.ui?.actorCreateRoles || [];
        const role = roles[0] || compiled.manifest.companionSync?.castDefaultRole || Object.keys(compiled.manifest.roles || {})[0] || '';
        const id = `${role || 'actor'}_${Date.now()}`;
        const defaultName = compiled.manifest.roles?.[role]?.defaultName || 'Character';
        const rolePc = compiled.manifest.roles?.[role]?.defaultPlayerControlled;
        store.actors[id] = createInitialActor(compiled, id, defaultName, {
          role,
          ...(typeof rolePc === 'boolean' ? { playerControlled: rolePc } : {}),
        });
        store.activeActorId = id;
      }
      pushSnapshot(store);
      const res = await runChargen(compiled, store, store.activeActorId, { readShard });
      const msg = res.stepsRun.length > 0 ? `Generated ${store.actors[store.activeActorId]?.role || 'character'}` : 'No chargen defined.';
      appendLog(store, msg);
      toast(msg, res.stepsRun.length > 0 ? 'success' : 'warning');
      await commitMutation(true);
    },
    onStartChargen: async () => {
      if (!store.actors[store.activeActorId]) {
        const roles = compiled.manifest.ui?.actorCreateRoles || [];
        const role = roles[0] || compiled.manifest.companionSync?.castDefaultRole || Object.keys(compiled.manifest.roles || {})[0] || '';
        const id = `${role || 'actor'}_${Date.now()}`;
        const defaultName = compiled.manifest.roles?.[role]?.defaultName || 'Character';
        const rolePc = compiled.manifest.roles?.[role]?.defaultPlayerControlled;
        store.actors[id] = createInitialActor(compiled, id, defaultName, {
          role,
          ...(typeof rolePc === 'boolean' ? { playerControlled: rolePc } : {}),
        });
        store.activeActorId = id;
      }
      chargenManualDraft = {};
      pushSnapshot(store);
      startChargenWizard(compiled, store, store.activeActorId);
      await commitMutation(false);
    },
    onChargenPage: async (page: number) => {
      setChargenOptionPage(store, page);
      await commitMutation(false);
    },
    onChargenManualInput: (key: string, value: string) => {
      chargenManualDraft[String(key)] = String(value ?? '');
    },
    onSubmitChargenManual: async () => {
      const pd = store.ui.pendingDecision;
      const steps = compiled.manifest.chargen || [];
      if (!pd || pd.kind !== 'chargen' || pd.stepIndex >= steps.length) return;
      const step = steps[pd.stepIndex];
      const prompt = getChargenStepOptions(compiled, store, pd.actorId, step);
      const check = validateChargenManualValues(prompt.manualFields, chargenManualDraft, step);
      if (!check.ok) {
        toast(check.error || 'Invalid manual value.', 'warning');
        return;
      }
      const payload =
        step.kind === 'roll_flag' && prompt.manualFields.length === 1
          ? check.values[prompt.manualFields[0].key]
          : check.values;
      chargenManualDraft = {};
      const res = await advanceChargenStep(compiled, store, payload, { readShard });
      if (res.done) {
        appendLog(store, 'Character creation complete.');
        toast('Character creation complete!', 'success');
      } else if (res.result) {
        toast(`${res.result.label}: ${res.result.summary}`, 'info');
      }
      await commitMutation(true);
    },
    onRollChargenPick: async () => {
      chargenManualDraft = {};
      const res = await rollSingleChargenPick(compiled, store, { readShard });
      if (res.done) {
        appendLog(store, 'Character creation complete.');
        toast('Character creation complete!', 'success');
      } else if (res.rolledValue !== undefined) {
        toast(`Rolled: ${String(res.rolledValue)}`, 'info');
      }
      await commitMutation(true);
    },
    onUndoChargenPick: async () => {
      undoChargenPick(store);
      await commitMutation(false);
    },
    onChargenSubtableBack: async () => {
      popChargenSubtable(store);
      await commitMutation(false);
    },
    onAdvanceChargen: async (choice: any) => {
      chargenManualDraft = {};
      const res = await advanceChargenStep(compiled, store, choice, { readShard });
      if (res.done) {
        appendLog(store, 'Character creation complete.');
        toast('Character creation complete!', 'success');
      }
      await commitMutation(true);
    },
    onFinishChargen: async () => {
      chargenManualDraft = {};
      await finishChargenWizard(compiled, store, { readShard });
      appendLog(store, 'Character creation auto-finished.');
      toast('Character creation complete!', 'success');
      await commitMutation(true);
    },
    onCancelChargen: async () => {
      chargenManualDraft = {};
      cancelChargenWizard(store);
      await commitMutation(false);
    },
    onOpenStoryStart: async () => {
      const draft = createStoryStartDraft(compiled, store);
      store.ui.activeTab = 'play';
      store.ui.pendingDecision = { kind: 'story_start', prompt: 'Start Story', draft };
      store.stateRev++;
      await commitMutation(false);
    },
    onDismissStoryStart: async () => {
      store.story = { ...(store.story || { started: false }), dismissed: true };
      if (store.ui.pendingDecision?.kind === 'story_start') {
        store.ui.pendingDecision = null;
      }
      store.stateRev++;
      await commitMutation(false);
    },
    onStoryStartSelectScenario: async (scenarioId: string) => {
      const pd = store.ui.pendingDecision;
      if (!pd || pd.kind !== 'story_start') return;
      pd.draft.scenarioId = scenarioId;
      const sc = getStoryStartScenarioById(compiled, scenarioId);
      pd.draft.spawnCast = Boolean(sc && ((sc.spawnPresetIds?.length || 0) > 0 || sc.encounterTemplateId));
      store.stateRev++;
      await commitMutation(false);
    },
    onStoryStartField: async (key: string, value: any) => {
      const pd = store.ui.pendingDecision;
      if (!pd || pd.kind !== 'story_start') return;
      pd.draft[key] = value;
      if (key !== 'premise') {
        store.stateRev++;
        await commitMutation(false);
      }
    },
    onStoryStartDraftAi: async () => {
      const d = store.ui.pendingDecision?.kind === 'story_start'
        ? store.ui.pendingDecision.draft
        : createStoryStartDraft(compiled, store);
      const res = await runStoryStartAiDraft({
        scenarioId: d.scenarioId,
        premise: d.premise,
        autoRollStage: d.autoRollStage,
        autoRollWeather: d.autoRollWeather,
        spawnCast: d.spawnCast,
      });
      toast(res.message, res.ok ? 'success' : 'warning');
    },
    onStoryStartEditorGenerate: async () => {
      const d = store.ui.pendingDecision?.kind === 'story_start'
        ? store.ui.pendingDecision.draft
        : createStoryStartDraft(compiled, store);
      const res = await runStoryStartEditorGenerate({
        scenarioId: d.scenarioId,
        premise: d.premise,
        autoRollStage: d.autoRollStage,
        autoRollWeather: d.autoRollWeather,
        spawnCast: d.spawnCast,
      });
      toast(res.message, res.ok ? 'success' : 'warning');
    },
    onStoryStartManual: async (copyPrompt = false) => {
      const d = store.ui.pendingDecision?.kind === 'story_start'
        ? store.ui.pendingDecision.draft
        : createStoryStartDraft(compiled, store);
      const res = await runStoryStartManual({
        scenarioId: d.scenarioId,
        premise: d.premise,
        autoRollStage: d.autoRollStage,
        autoRollWeather: d.autoRollWeather,
        spawnCast: d.spawnCast,
        copyPrompt: Boolean(copyPrompt),
      });
      toast(res.message, res.ok ? 'success' : 'warning');
    },
    onQuickStartStory: async () => {
      const d = createStoryStartDraft(compiled, store);
      const res = await runStoryStartManual({
        scenarioId: d.scenarioId,
        premise: d.premise,
        autoRollStage: true,
        autoRollWeather: true,
        spawnCast: d.spawnCast,
      });
      toast(res.message, res.ok ? 'success' : 'warning');
    },
    onStoryStartAppend: async (andGenerate = false) => {
      const pd = store.ui.pendingDecision;
      if (!pd || pd.kind !== 'story_start') return;
      const prose = String(pd.draft.draftProse || '').trim();
      if (!prose) {
        toast('Nothing to append yet.', 'warning');
        return;
      }
      const appRes = await appendToStoryDocument(prose);
      if (!appRes.ok) {
        await copyTextWithPermission(prose, 'Opening scene');
        toast(
          appRes.reason === 'permission_denied'
            ? "Copied opening scene (grant 'documentEdit' to append directly)."
            : 'Copied opening scene to clipboard (document append unavailable).',
          'warning'
        );
        await commitMutation(true);
        return;
      }
      store.ui.pendingDecision = null;
      store.ui.activeTab = 'play';
      appendLog(store, 'Appended opening scene to story.');
      await commitMutation(true);
      if (andGenerate) {
        const genRes = await triggerEditorGenerate();
        toast(
          genRes.ok ? 'Appended opening & started generation!' : 'Appended opening to story! Click Send to continue.',
          'success'
        );
      } else {
        toast('Appended opening scene to story!', 'success');
      }
    },
    onStoryStartCopyDraft: async () => {
      const pd = store.ui.pendingDecision;
      if (!pd || pd.kind !== 'story_start') return;
      const text = String(pd.draft.draftProse || '').trim() || buildOpeningScenePrompt(compiled, store, {
        scenarioId: pd.draft.scenarioId,
        premise: pd.draft.premise,
      }).fallbackStarter;
      const res = await copyTextWithPermission(text, 'Opening scene');
      toast(res.message, res.ok ? 'success' : 'warning');
    },
    onStoryStartBack: async () => {
      const pd = store.ui.pendingDecision;
      if (!pd || pd.kind !== 'story_start') return;
      pd.draft.step = 'setup';
      store.stateRev++;
      await commitMutation(false);
    },
    onStoryStartCancel: async () => {
      if (store.ui.pendingDecision?.kind === 'story_start') {
        store.ui.pendingDecision = null;
        store.stateRev++;
        await commitMutation(false);
      }
    },
    onSafetyOverride: async () => {
      pushSnapshot(store);
      invokeSafetyOverride(compiled, store, store.activeActorId);
      appendLog(store, 'Safety override invoked.');
      toast('Safety override invoked.', 'warning');
      await commitMutation(true);
    },
    onQuickAction: async (qa: any) => {
      if (qa?.command) {
        const lowCmd = String(qa.command).trim().toLowerCase();
        if (
          lowCmd.startsWith('/spend') ||
          lowCmd.startsWith('/event') ||
          lowCmd.startsWith('/chargen') ||
          lowCmd.startsWith('/stage') ||
          lowCmd.startsWith('/mode') ||
          lowCmd.startsWith('/garment') ||
          lowCmd.startsWith('/clothing') ||
          lowCmd.startsWith('/tidy') ||
          lowCmd.startsWith('/redress') ||
          lowCmd.startsWith('/ach') ||
          lowCmd.startsWith('/time') ||
          lowCmd.startsWith('/weather')
        ) {
          pushSnapshot(store);
        }
        const res = await runSlashCommand(compiled, store, qa.command, { readShard, onSelectManifest: actions.onSelectManifest, onRunObserver: runObserverPass, onRunAiPlanner: runAiPlannerPass, onClearAllData: clearAllData, onSyncMemoryAndAn: actions.onSyncMemoryAndAn, onStartStoryAi: runStoryStartAiDraft, onStartStoryEditorGenerate: runStoryStartEditorGenerate, onExtractStageFromStory: runStageExtractPass, onRunAiTurns: runAiTurnsAuto });
        appendLog(store, res.message);
        toast(res.message, res.ok ? 'info' : 'warning');
        await commitMutation(true);
      }
    },
    onCmdInput: (v: string) => {
      cmdDraft = String(v ?? '');
    },
    onSyncMemoryAndAn: async (interactive = true) => {
      const res = await syncMemoryAndAn({ interactive });
      await dispatcher.requestUpdate();
      if (res.ok) {
        toast("Synced Memory & Author's Note.", 'success');
      } else {
        toast("Memory/AN sync needs 'storyEdit' permission — click Allow when prompted.", 'warning');
      }
      return res;
    },
    onAllowLorebookEdit: async () => {
      const res = await syncMemoryAndAn({ interactive: true });
      await dispatcher.requestUpdate();
      if (res.characterEntriesSynced) {
        toast('Character Lorebook sync active!', 'success');
      } else if (store.ui.lorebookEditMissing) {
        toast("Character Lorebook needs 'lorebookEdit' permission — click Allow when prompted.", 'warning');
      } else {
        toast('Character Lorebook synced.', 'info');
      }
      return res;
    },
    onRunCmd: async () => {
      const res = await runSlashCommand(compiled, store, cmdDraft, { readShard, onSelectManifest: actions.onSelectManifest, onRunObserver: runObserverPass, onRunAiPlanner: runAiPlannerPass, onClearAllData: clearAllData, onSyncMemoryAndAn: actions.onSyncMemoryAndAn, onStartStoryAi: runStoryStartAiDraft, onStartStoryEditorGenerate: runStoryStartEditorGenerate, onExtractStageFromStory: runStageExtractPass, onRunAiTurns: runAiTurnsAuto, onAllyRescue: runAllyRescuePass });
      cmdDraft = '';
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'info' : 'warning');
      await commitMutation(true);
    },
  };

  const dispatcher = createUiDispatcher(hostApi, () => ({ compiled, store, actions }));

  hostApi.v1.messaging?.onMessage?.((channel: string, payload: any) => {
    const res = handleCompanionMessage(compiled, store, { channel, payload });
    if (res?.handled) {
      persistStore().catch(() => {});
    }
  });

  hostApi.v1.hooks.register('onScriptsLoaded', async () => {
    const rawSaved = typeof hostApi.v1.storyStorage?.get === 'function'
      ? await hostApi.v1.storyStorage.get(STORE_STORAGE_KEY)
      : undefined;
    const peek = peekStoredRuleset(rawSaved);
    await applyLoadedManifest(peek?.rulesetId, peek?.activeCategoryId, { upgradeExtendedBase: true });
    if (rawSaved) {
      const restored = deserializeStoreFromStorage(compiled, rawSaved, { extendsId: activeExtendsId });
      if (restored) {
        const avail = store.availableManifests;
        const catId = store.activeCategoryId;
        const catName = store.activeCategoryName;
        store = restored;
        store.availableManifests = avail;
        if (!store.activeCategoryId) store.activeCategoryId = catId;
        if (!store.activeCategoryName) store.activeCategoryName = catName;
      } else if (peek?.rulesetId && peek.rulesetId !== compiled.id) {
        store.actors = {};
        store.activeActorId = '';
        store.stateRev++;
      }
    }
    if (compiled.id !== EMPTY_SHELL_MANIFEST.id) {
      await hydrateActorsFromLorebook(hostApi, compiled, store, { extendsId: activeExtendsId });
    }
    store.ui.storyEditMissing = false;
    await syncMemoryAndAn({ interactive: false });
    await dispatcher.requestUpdate();
  });

  hostApi.v1.hooks.register('onBeforeContextBuild', async () => {
    const turnInfo = getCurrentTurnInfo(compiled, store);
    const turnActor =
      turnInfo.active && turnInfo.currentActor
        ? turnInfo.currentActor
        : store.actors[store.activeActorId];
    const hasMixedOrTurns = Boolean(store.turns?.active) || Object.values(store.actors).some((a) => a.playerControlled);
    if (
      store.ui.aiPlannerEnabled &&
      !plannerRunning &&
      !observerRunning &&
      turnActor &&
      !turnActor.playerControlled &&
      hasMixedOrTurns
    ) {
      await runAiPlannerPass();
      await syncMemoryAndAn();
      await dispatcher.requestUpdate();
      return;
    }
    await syncMemoryAndAn();
  });

  hostApi.v1.hooks.register('onTextAdventureInput', async (params: any) => {
    const res = transformTextAdventureSayInput(compiled, store, params || {});
    if (!res.changed) return undefined;
    if (res.partialHint) {
      store.ui.gagSpeechHint = res.partialHint;
      store.stateRev++;
      await syncMemoryAndAn({ interactive: false });
      persistStore().catch(() => {});
    } else if (store.ui.gagSpeechHint) {
      store.ui.gagSpeechHint = '';
      store.stateRev++;
      await syncMemoryAndAn({ interactive: false });
      persistStore().catch(() => {});
    }
    const label = res.gag?.state === 'full' ? 'Full' : 'Partial';
    const src = res.gag?.primarySource ? ` · ${res.gag.primarySource}` : '';
    toast(`Gagged (${label}${src}): muffled Say input.`, 'info');
    return { inputText: res.inputText };
  });

  hostApi.v1.hooks.register('onResponse', (params: any) => {
    if (guard.inspect(params?.text || '')) {
      return { stop: true };
    }
    return undefined;
  });

  hostApi.v1.hooks.register('onGenerationEnd', async (params: any) => {
    const isFailedGen = Boolean(
      params?.aborted ||
        params?.error ||
        (typeof params?.text === 'string' && params.text.trim().length === 0)
    );
    if (isFailedGen) {
      autoContinueAiTurnsRemaining = 0;
      toast('Generation empty or aborted — turn state preserved.', 'warning');
      await dispatcher.requestUpdate();
      return;
    }
    let committedCount = 1;
    if (store.ui.pendingTurnPlan) {
      const stagedPlan = store.ui.pendingTurnPlan;
      store.ui.pendingTurnPlan = null;
      pushSnapshot(store);
      store.ui.pendingTurnPlan = stagedPlan;
      const committed = commitPendingTurnPlan(compiled, store);
      if (committed.committed) {
        committedCount = Math.max(1, committed.batchedCount || 1);
        appendLog(store, committed.summary);
        toast(committed.summary, 'info');
      }
    }
    if (store.ui.primedCue) {
      store.ui.primedCue = '';
      store.stateRev++;
    }
    if (store.ui.gagSpeechHint) {
      store.ui.gagSpeechHint = '';
      store.stateRev++;
    }
    if (store.ui.observerEnabled && !observerRunning) {
      await runObserverPass(params?.text);
    }
    const detUnlocked = evaluateDeterministicAchievements(compiled, store);
    for (const u of detUnlocked) {
      appendLog(store, u.message);
      toast(u.message, 'success');
    }
    clearDeterministicEvents(store);
    if (store.turns?.active && store.turns.autoAdvance) {
      for (let i = 0; i < committedCount; i++) {
        const tRes = advanceTurn(compiled, store);
        if (tRes.ok) appendLog(store, tRes.message);
      }
    }
    if (store.turns?.active) {
      await ensureDocumentParagraphBreak();
    }
    await commitMutation(true);
    if (autoContinueAiTurnsRemaining > 0) {
      const nextInfo = getCurrentTurnInfo(compiled, store);
      if (nextInfo.active && nextInfo.currentActor && !nextInfo.currentActor.playerControlled) {
        autoContinueAiTurnsRemaining--;
        await runAiPlannerPass({ replan: false });
        await syncMemoryAndAn();
        await dispatcher.requestUpdate();
        await triggerEditorGenerate();
      } else {
        autoContinueAiTurnsRemaining = 0;
      }
    }
  });

  return {
    getState: () => ({ compiled, store }),
    resolvePrompt: (callType: string, vars?: Record<string, any>) =>
      resolveAiPrompt(compiled, store, callType, { vars }),
    persistStore,
    syncMemoryAndAn,
  };
}

// Auto-boot inside NovelAI runtime (skipped when imported by Node tests)
if (typeof api !== 'undefined' && api?.v1?.hooks?.register) {
  const meta = getInterpreterMeta();
  api.v1.log?.(`[LitRPG-Naiscript] Booting v${meta.version} (memoryLimit=${meta.memoryLimitMb}MB)`);
  registerInterpreterHost(api, { defaultManifest: EMPTY_SHELL_MANIFEST }).catch((e: any) => {
    api.v1.error?.('[LitRPG-Naiscript] Boot error:', e?.message || e);
  });
}
