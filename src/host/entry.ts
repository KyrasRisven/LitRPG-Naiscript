import { INTERPRETER_VERSION, LIMITS, MEMORY_LIMIT_MB } from '../core/limits.ts';
import type { CompiledRuleset, RulesetManifest, StoreState } from '../core/types.ts';
import { attemptEscape, unlockItem } from '../engine/bodyGear.ts';
import { runCheck } from '../engine/resolution.ts';
import { drawCard, rollTable } from '../engine/tablesDecks.ts';
import { invokeSafetyOverride } from '../engine/timeAndSafety.ts';
import { tickTrack } from '../engine/tracksSocial.ts';
import { compileRuleset } from '../manifest/compiler.ts';
import { buildAuthorNoteBlock, buildMemoryBlock } from '../narrative/contextBuilder.ts';
import { createAutoStopGuard } from '../narrative/observer.ts';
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
): Promise<{ getState: () => { compiled: CompiledRuleset; store: StoreState } }> {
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
      appendLog(store, `Table ${tableId}: ${res.label}`);
      toast(`${res.label}`, 'info');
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
    onSafetyOverride: async () => {
      pushSnapshot(store);
      invokeSafetyOverride(compiled, store, store.activeActorId);
      appendLog(store, 'Safety override invoked.');
      toast('Safety override invoked.', 'warning');
      await dispatcher.requestUpdate();
    },
    onQuickAction: async (qa: any) => {
      if (qa?.command) {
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
