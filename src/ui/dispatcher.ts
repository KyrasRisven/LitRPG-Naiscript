import type { CompiledRuleset, StoreState } from '../core/types.ts';
import { attemptEscape } from '../engine/bodyGear.ts';
import { runCheck } from '../engine/resolution.ts';
import { invokeSafetyOverride } from '../engine/timeAndSafety.ts';
import { undoSnapshot } from '../state/snapshots.ts';
import { renderBottomBar, renderSidebarHeader } from './headerAndBar.ts';
import { uiCol } from './primitives.ts';
import { renderBodyTab } from './tabs/bodyTab.ts';
import { renderPlayTab } from './tabs/playTab.ts';
import { renderRollTab } from './tabs/rollTab.ts';
import { renderSheetTab } from './tabs/sheetTab.ts';
import { renderSystemTab } from './tabs/systemTab.ts';

export { renderBottomBar };

export function renderSidebarPanel(
  compiled: CompiledRuleset,
  store: StoreState,
  actions: Record<string, any> = {}
): any {
  const header = renderSidebarHeader(compiled, store, actions);
  let body: any[];
  switch (store.ui.activeTab) {
    case 'roll': body = renderRollTab(compiled, store, actions); break;
    case 'sheet': body = renderSheetTab(compiled, store, actions); break;
    case 'body': body = renderBodyTab(compiled, store, actions); break;
    case 'system': body = renderSystemTab(compiled, store, actions); break;
    case 'play':
    default: body = renderPlayTab(compiled, store, actions); break;
  }

  return {
    type: 'sidebarPanel',
    id: 'ttrpg-interpreter-panel',
    name: compiled.manifest.ui?.panelTitle || compiled.manifest.name,
    content: [uiCol([...header, ...body])],
  };
}

export function createUiDispatcher(
  api: any,
  getState: () => { compiled: CompiledRuleset; store: StoreState; actions?: Record<string, any> }
): { requestUpdate: () => Promise<void> } {
  let updating = false;
  let queued = false;

  async function requestUpdate(): Promise<void> {
    if (updating) {
      queued = true;
      return;
    }
    updating = true;
    try {
      do {
        queued = false;
        const { compiled, store, actions } = getState();
        const extensions: any[] = [renderSidebarPanel(compiled, store, actions || {})];
        if (compiled.manifest.ui?.bottomBar?.enabled !== false) {
          extensions.push(renderBottomBar(compiled, store, actions || {}));
        }
        await api.v1.ui.update(extensions);
      } while (queued);
    } finally {
      updating = false;
    }
  }

  return { requestUpdate };
}

export async function runSlashCommand(
  compiled: CompiledRuleset,
  store: StoreState,
  rawCmd: string,
  deps: Record<string, any> = {}
): Promise<{ ok: boolean; message: string }> {
  const cmd = String(rawCmd || '').trim();
  if (!cmd) return { ok: false, message: 'Empty command.' };
  const low = cmd.toLowerCase();

  if (low.startsWith('/ruleset ')) {
    const targetId = cmd.slice(9).trim();
    if (typeof deps.onSelectManifest === 'function') {
      await deps.onSelectManifest(targetId, null);
      return { ok: true, message: `Switched ruleset to ${targetId}.` };
    }
    return { ok: false, message: 'Ruleset switching unavailable.' };
  }

  const safetyCmd = (compiled.manifest.safetyOverride?.command || '/safeword').toLowerCase();
  if (low === safetyCmd) {
    invokeSafetyOverride(compiled, store, store.activeActorId);
    return { ok: true, message: 'Safety override invoked.' };
  }
  if (low === '/undo') {
    const ok = undoSnapshot(store);
    return { ok, message: ok ? 'Reverted snapshot.' : 'No snapshot available.' };
  }
  if (low === '/struggle') {
    const actor = store.actors[store.activeActorId];
    const first = actor?.activeRestraints?.[0];
    if (!first) return { ok: false, message: 'No active restraint.' };
    const res = attemptEscape(compiled, store, actor.id, first.key, 'struggle');
    return { ok: true, message: res.escaped ? `Escaped ${first.key}!` : `Struggle failed (${res.roll} vs ${res.dc}).` };
  }
  if (low.startsWith('/roll')) {
    const checkId = compiled.manifest.resolution?.defaultCheckId;
    if (!checkId) return { ok: false, message: 'No default check defined.' };
    const res = runCheck(compiled, store, checkId, {});
    return { ok: true, message: `${res.outcomeLabel}: ${res.total}` };
  }
  return { ok: false, message: `Unknown command: ${cmd}` };
}
