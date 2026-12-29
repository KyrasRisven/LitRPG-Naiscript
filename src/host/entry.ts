import { INTERPRETER_VERSION, LIMITS, MEMORY_LIMIT_MB } from '../core/limits.ts';
import type { CompiledRuleset, RulesetManifest, StoreState } from '../core/types.ts';
import { attemptEscape, unlockItem } from '../engine/bodyGear.ts';
import {
  advanceChargenStep,
  cancelChargenWizard,
  finishChargenWizard,
  runChargen,
  startChargenWizard,
} from '../engine/chargen.ts';
import { runCheck } from '../engine/resolution.ts';
import { formatStageSummary, generateStage, rollStageEncounter } from '../engine/stage.ts';
import { drawCard, rollTable } from '../engine/tablesDecks.ts';
import { advanceTimeMinutes, invokeSafetyOverride, rollWorldWeather } from '../engine/timeAndSafety.ts';
import { tickTrack } from '../engine/tracksSocial.ts';
import { executeSpendAction } from '../engine/transactions.ts';
import { compileRuleset } from '../manifest/compiler.ts';
import { buildAuthorNoteBlock, buildMemoryBlock } from '../narrative/contextBuilder.ts';
import { createAutoStopGuard } from '../narrative/observer.ts';
import { resolveAiPrompt } from '../narrative/prompts.ts';
import { DEFAULT_DND55_MANIFEST } from '../presets/dnd55.ts';
import { pushSnapshot, undoSnapshot } from '../state/snapshots.ts';
import { createInitialStore } from '../state/store.ts';
import { createUiDispatcher, runSlashCommand } from '../ui/dispatcher.ts';
import { handleCompanionMessage } from './companions.ts';
import { createLorebookShardReader, loadManifestFromLorebook } from './lorebook.ts';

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
    [DEFAULT_DND55_MANIFEST.id]: DEFAULT_DND55_MANIFEST,
    ...(opts.registry || {}),
  };
  const fallback = opts.defaultManifest || DEFAULT_DND55_MANIFEST;
  registry[fallback.id] = fallback;

  let compiled: CompiledRuleset = compileRuleset(fallback, { registry });
  let store: StoreState = createInitialStore(compiled);
  let guard = createAutoStopGuard(compiled);
  let activeCategoryId: string | null = null;
  let cmdDraft = '';

  let readShard = createLorebookShardReader(hostApi, activeCategoryId);
  const toast = (msg: string, type = 'info') => {
    hostApi.v1.ui?.toast?.(msg, { type });
  };

  async function applyLoadedManifest(selectedManifestId?: string, selectedCategoryId?: string | null): Promise<{ ok: boolean; msg: string }> {
    const loaded = await loadManifestFromLorebook(hostApi, registry, { selectedManifestId, selectedCategoryId });
    if (loaded.ok) {
      compiled = loaded.compiled;
      activeCategoryId = loaded.activeCategoryId;
      readShard = createLorebookShardReader(hostApi, activeCategoryId);
      store = createInitialStore(compiled);
      guard = createAutoStopGuard(compiled);
      store.activeCategoryId = loaded.activeCategoryId;
      store.activeCategoryName = loaded.activeCategoryName;
      store.availableManifests = loaded.discovered.map((d) => ({
        id: d.id,
        name: d.name,
        categoryId: d.categoryId,
        categoryName: d.categoryName,
      }));
      return { ok: true, msg: `Loaded ${compiled.manifest.name} [${loaded.activeCategoryName}]` };
    }
    store.availableManifests = loaded.discovered.map((d) => ({
      id: d.id,
      name: d.name,
      categoryId: d.categoryId,
      categoryName: d.categoryName,
    }));
    return { ok: false, msg: `Fallback: ${loaded.errors[0] || 'default'}` };
  }

  const actions: Record<string, any> = {
    onSwitchTab: async (tab: 'play' | 'roll' | 'sheet' | 'body' | 'system') => {
      store.ui.activeTab = tab;
      await dispatcher.requestUpdate();
    },
    onRunCheck: async (checkId: string) => {
      const res = runCheck(compiled, store, checkId, {});
      appendLog(store, `${res.checkId}: ${res.outcomeLabel} (${res.total})`);
      toast(`${res.outcomeLabel}: ${res.total}`, 'info');
      await dispatcher.requestUpdate();
    },
    onRollTable: async (tableId: string) => {
      const res = await rollTable(compiled, store, tableId, {}, { readShard });
      store.ui.primedCue = `[${res.roll}] ${res.label}`;
      appendLog(store, `Table ${tableId} [${res.roll}]: ${res.label}`);
      toast(`[${res.roll}] ${res.label}`, 'info');
      await dispatcher.requestUpdate();
    },
    onSpendAction: async (actionId: string) => {
      pushSnapshot(store);
      const res = await executeSpendAction(compiled, store, actionId, { readShard });
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'info' : 'warning');
      await dispatcher.requestUpdate();
    },
    onGenerateStage: async () => {
      pushSnapshot(store);
      const res = await generateStage(compiled, store, { readShard });
      const msg = res.ok ? formatStageSummary(compiled, store) : res.summary[0];
      appendLog(store, msg);
      toast(msg, res.ok ? 'success' : 'warning');
      await dispatcher.requestUpdate();
    },
    onRollEncounter: async () => {
      pushSnapshot(store);
      const res = rollStageEncounter(compiled, store);
      const msg = res.ok && res.entry ? `Encounter [${res.roll}]: ${res.entry.label}` : 'No encounter table.';
      appendLog(store, msg);
      toast(msg, res.ok ? 'info' : 'warning');
      await dispatcher.requestUpdate();
    },
    onAdvanceTime: async (minutes: number) => {
      pushSnapshot(store);
      advanceTimeMinutes(compiled, store, minutes);
      const msg = `Time +${minutes}m (Day ${store.world.day}, ${store.world.period})`;
      appendLog(store, msg);
      toast(msg, 'info');
      await dispatcher.requestUpdate();
    },
    onRollWeather: async () => {
      pushSnapshot(store);
      const res = await rollWorldWeather(compiled, store, { readShard });
      const msg = res.ok ? `Weather: ${res.weather}` : 'No weather table.';
      appendLog(store, msg);
      toast(msg, res.ok ? 'info' : 'warning');
      await dispatcher.requestUpdate();
    },
    onDrawCard: async (deckId: string) => {
      const card = drawCard(compiled, store, deckId, { toHand: store.activeActorId });
      if (card) {
        appendLog(store, `Drew: ${card.label}`);
        toast(`Drew: ${card.label}`, 'info');
      }
      await dispatcher.requestUpdate();
    },
    onTickTrack: async (trackKey: string, delta: number) => {
      pushSnapshot(store);
      tickTrack(compiled, store, trackKey, delta);
      await dispatcher.requestUpdate();
    },
    onEscape: async (restraintKey: string, method: string) => {
      pushSnapshot(store);
      const res = attemptEscape(compiled, store, store.activeActorId, restraintKey, method);
      appendLog(store, res.escaped ? `Escaped ${restraintKey}` : `Escape failed (${res.roll}/${res.dc})`);
      await dispatcher.requestUpdate();
    },
    onUnlock: async (restraintKey: string, method: string) => {
      pushSnapshot(store);
      const res = unlockItem(compiled, store, store.activeActorId, restraintKey, { method });
      appendLog(store, res.ok ? `Unlocked ${restraintKey}` : `Unlock failed (${res.reason})`);
      await dispatcher.requestUpdate();
    },
    onUndo: async () => {
      const ok = undoSnapshot(store);
      toast(ok ? 'Reverted snapshot.' : 'No snapshot available.', ok ? 'info' : 'warning');
      await dispatcher.requestUpdate();
    },
    onReload: async () => {
      const res = await applyLoadedManifest(compiled.id, activeCategoryId);
      toast(res.msg, res.ok ? 'success' : 'warning');
      await dispatcher.requestUpdate();
    },
    onSelectManifest: async (manifestId: string, categoryId: string | null) => {
      const res = await applyLoadedManifest(manifestId, categoryId);
      toast(res.msg, res.ok ? 'success' : 'warning');
      await dispatcher.requestUpdate();
    },
    onAutoChargen: async () => {
      pushSnapshot(store);
      const res = await runChargen(compiled, store, store.activeActorId, { readShard });
      const msg = res.stepsRun.length > 0 ? `Generated ${store.actors[store.activeActorId]?.role || 'character'}` : 'No chargen defined.';
      appendLog(store, msg);
      toast(msg, res.stepsRun.length > 0 ? 'success' : 'warning');
      await dispatcher.requestUpdate();
    },
    onStartChargen: async () => {
      pushSnapshot(store);
      startChargenWizard(compiled, store, store.activeActorId);
      await dispatcher.requestUpdate();
    },
    onAdvanceChargen: async (choice: any) => {
      const res = await advanceChargenStep(compiled, store, choice, { readShard });
      if (res.done) {
        appendLog(store, 'Character creation complete.');
        toast('Character creation complete!', 'success');
      }
      await dispatcher.requestUpdate();
    },
    onFinishChargen: async () => {
      await finishChargenWizard(compiled, store, { readShard });
      appendLog(store, 'Character creation auto-finished.');
      toast('Character creation complete!', 'success');
      await dispatcher.requestUpdate();
    },
    onCancelChargen: async () => {
      cancelChargenWizard(store);
      await dispatcher.requestUpdate();
    },
    onSafetyOverride: async () => {
      pushSnapshot(store);
      invokeSafetyOverride(compiled, store, store.activeActorId);
      appendLog(store, 'Safety override invoked.');
      toast('Safety override invoked.', 'warning');
      await dispatcher.requestUpdate();
    },
    onQuickAction: async (qa: any) => {
      if (qa?.command) {
        const lowCmd = String(qa.command).trim().toLowerCase();
        if (
          lowCmd.startsWith('/spend') ||
          lowCmd.startsWith('/event') ||
          lowCmd.startsWith('/chargen') ||
          lowCmd.startsWith('/stage') ||
          lowCmd.startsWith('/time') ||
          lowCmd.startsWith('/weather')
        ) {
          pushSnapshot(store);
        }
        const res = await runSlashCommand(compiled, store, qa.command, { readShard, onSelectManifest: actions.onSelectManifest });
        appendLog(store, res.message);
        toast(res.message, res.ok ? 'info' : 'warning');
        await dispatcher.requestUpdate();
      }
    },
    onCmdInput: (v: string) => {
      cmdDraft = String(v ?? '');
    },
    onRunCmd: async () => {
      const res = await runSlashCommand(compiled, store, cmdDraft, { readShard, onSelectManifest: actions.onSelectManifest });
      cmdDraft = '';
      appendLog(store, res.message);
      toast(res.message, res.ok ? 'info' : 'warning');
      await dispatcher.requestUpdate();
    },
  };

  const dispatcher = createUiDispatcher(hostApi, () => ({ compiled, store, actions }));

  hostApi.v1.messaging?.onMessage?.((channel: string, payload: any) => {
    handleCompanionMessage(compiled, store, { channel, payload });
  });

  hostApi.v1.hooks.register('onScriptsLoaded', async () => {
    await applyLoadedManifest();
    await dispatcher.requestUpdate();
  });

  hostApi.v1.hooks.register('onBeforeContextBuild', async () => {
    const an = buildAuthorNoteBlock(compiled, store);
    const mem = buildMemoryBlock(compiled, store);
    if (an && hostApi.v1.an?.set) await hostApi.v1.an.set(an);
    if (mem && hostApi.v1.memory?.set) await hostApi.v1.memory.set(mem);
  });

  hostApi.v1.hooks.register('onResponse', (params: any) => {
    if (guard.inspect(params?.text || '')) {
      return { stop: true };
    }
    return undefined;
  });

  hostApi.v1.hooks.register('onGenerationEnd', async () => {
    if (store.ui.primedCue) {
      store.ui.primedCue = '';
      store.stateRev++;
    }
    await dispatcher.requestUpdate();
  });

  return {
    getState: () => ({ compiled, store }),
    resolvePrompt: (callType: string, vars?: Record<string, any>) =>
      resolveAiPrompt(compiled, store, callType, { vars }),
  };
}

// Auto-boot inside NovelAI runtime (skipped when imported by Node tests)
if (typeof api !== 'undefined' && api?.v1?.hooks?.register) {
  const meta = getInterpreterMeta();
  api.v1.log?.(`[LitRPG-Naiscript] Booting v${meta.version} (memoryLimit=${meta.memoryLimitMb}MB)`);
  registerInterpreterHost(api, { defaultManifest: DEFAULT_DND55_MANIFEST }).catch((e: any) => {
    api.v1.error?.('[LitRPG-Naiscript] Boot error:', e?.message || e);
  });
}
