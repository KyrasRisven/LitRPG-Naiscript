import { INTERPRETER_VERSION, LIMITS, MEMORY_LIMIT_MB } from '../core/limits.ts';
import type { CompiledRuleset, RulesetManifest, StoreState } from '../core/types.ts';
import { compileRuleset } from '../manifest/compiler.ts';
import { buildAuthorNoteBlock, buildMemoryBlock } from '../narrative/contextBuilder.ts';
import { createAutoStopGuard } from '../narrative/observer.ts';
import { createInitialStore } from '../state/store.ts';
import { createUiDispatcher } from '../ui/dispatcher.ts';
import { handleCompanionMessage } from './companions.ts';
import { loadManifestFromLorebook } from './lorebook.ts';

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

export async function registerInterpreterHost(
  hostApi: any,
  opts: { defaultManifest?: RulesetManifest; registry?: Record<string, RulesetManifest> } = {}
): Promise<{ getState: () => { compiled: CompiledRuleset; store: StoreState } }> {
  const registry: Record<string, RulesetManifest> = { ...(opts.registry || {}) };
  if (opts.defaultManifest) registry[opts.defaultManifest.id] = opts.defaultManifest;

  let compiled: CompiledRuleset = compileRuleset(opts.defaultManifest || Object.values(registry)[0], { registry });
  let store: StoreState = createInitialStore(compiled);
  let guard = createAutoStopGuard(compiled);

  const dispatcher = createUiDispatcher(hostApi, () => ({ compiled, store }));

  hostApi.v1.messaging?.onMessage?.((channel: string, payload: any) => {
    handleCompanionMessage(compiled, store, { channel, payload });
  });

  hostApi.v1.hooks.register('onScriptsLoaded', async () => {
    if (Object.keys(registry).length > 0) {
      const loaded = await loadManifestFromLorebook(hostApi, registry);
      if (loaded.ok) {
        compiled = loaded.compiled;
        store = createInitialStore(compiled);
        guard = createAutoStopGuard(compiled);
      }
    }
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

if (typeof api !== 'undefined' && api?.v1?.log) {
  const meta = getInterpreterMeta();
  api.v1.log(`[LitRPG-Naiscript] Bootstrapped v${meta.version} (memoryLimit=${meta.memoryLimitMb}MB)`);
}
