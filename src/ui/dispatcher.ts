import type { CompiledRuleset, StoreState } from '../core/types.ts';
import { attemptEscape } from '../engine/bodyGear.ts';
import { runChargen, startChargenWizard } from '../engine/chargen.ts';
import { runCheck } from '../engine/resolution.ts';
import {
  formatStageSummary,
  generateStage,
  rollStageEncounter,
  setStageField,
  setStageName,
} from '../engine/stage.ts';
import { rollTable } from '../engine/tablesDecks.ts';
import {
  advanceTimeMinutes,
  invokeSafetyOverride,
  rollWorldWeather,
  setWorldVar,
} from '../engine/timeAndSafety.ts';
import { executeSpendAction } from '../engine/transactions.ts';
import { listAiPromptTypes, resolveAiPrompt } from '../narrative/prompts.ts';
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

  if (low === '/chargen' || low.startsWith('/chargen ')) {
    const arg = cmd.slice(8).trim();
    if (arg.toLowerCase() === 'wizard') {
      const prompt = startChargenWizard(compiled, store, store.activeActorId);
      return prompt
        ? { ok: true, message: 'Started character creation wizard.' }
        : { ok: false, message: 'No chargen steps defined for this ruleset.' };
    }
    const roleArg = arg && arg.toLowerCase() !== 'auto' ? arg : undefined;
    const res = await runChargen(compiled, store, store.activeActorId, {
      role: roleArg,
      readShard: deps.readShard,
    });
    store.ui.activeTab = 'sheet';
    return res.stepsRun.length > 0
      ? { ok: true, message: `Generated character (${store.actors[store.activeActorId]?.role || 'pc'}).` }
      : { ok: false, message: 'No chargen steps defined for this ruleset.' };
  }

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
  if (low === '/prompt' || low.startsWith('/prompt ')) {
    const callType = cmd.slice(7).trim();
    if (!callType) {
      const types = listAiPromptTypes(compiled);
      return {
        ok: true,
        message: types.length > 0 ? `AI prompts: ${types.join(', ')}` : 'No custom aiPrompts defined.',
      };
    }
    const res = resolveAiPrompt(compiled, store, callType);
    return res.found
      ? { ok: true, message: res.systemPrompt }
      : { ok: false, message: `No active prompt for '${callType}'.` };
  }

  if (low === '/stage' || low.startsWith('/stage ')) {
    const rest = cmd.slice(6).trim();
    const restLow = rest.toLowerCase();
    if (!rest) {
      return { ok: true, message: formatStageSummary(compiled, store) };
    }
    if (restLow === 'roll') {
      const res = await generateStage(compiled, store, { readShard: deps.readShard, rng: deps.rng });
      return { ok: res.ok, message: res.ok ? formatStageSummary(compiled, store) : res.summary[0] };
    }
    if (restLow === 'encounter') {
      const res = rollStageEncounter(compiled, store, { rng: deps.rng });
      return res.ok && res.entry
        ? { ok: true, message: `Encounter [${res.roll}]: ${res.entry.label}` }
        : { ok: false, message: 'No encounter table defined.' };
    }
    if (restLow.startsWith('name ')) {
      const newName = rest.slice(5).trim().replace(/^["']|["']$/g, '');
      setStageName(store, newName);
      return { ok: true, message: `Stage renamed to ${newName}.` };
    }
    if (restLow.startsWith('set ')) {
      const setRest = rest.slice(4).trim();
      const sp = setRest.indexOf(' ');
      if (sp <= 0) return { ok: false, message: 'Usage: /stage set <field> <value>' };
      const key = setRest.slice(0, sp).trim();
      const val = setRest.slice(sp + 1).trim();
      const res = setStageField(compiled, store, key, val);
      return { ok: res.ok, message: res.message };
    }
    return { ok: false, message: 'Usage: /stage [roll|encounter|name <text>|set <field> <value>]' };
  }

  if (low.startsWith('/time ')) {
    const raw = cmd.slice(6).trim().toLowerCase().replace(/^\+/, '');
    const m = /^(\d+)\s*(m|min|mins|h|hr|hrs)?$/.exec(raw);
    if (!m) return { ok: false, message: 'Usage: /time +10m | +1h | 30' };
    const n = Number(m[1]);
    const unit = m[2] || 'm';
    const mins = unit.startsWith('h') ? n * 60 : n;
    advanceTimeMinutes(compiled, store, mins, { rng: deps.rng });
    return { ok: true, message: `Advanced +${mins}m (Day ${store.world.day}, ${store.world.period}).` };
  }

  if (low === '/weather') {
    const res = await rollWorldWeather(compiled, store, { readShard: deps.readShard, rng: deps.rng });
    return res.ok
      ? { ok: true, message: `Weather [${res.roll}]: ${res.weather}` }
      : { ok: false, message: 'No weather table defined.' };
  }

  if (low.startsWith('/world set ')) {
    const wRest = cmd.slice(11).trim();
    const sp = wRest.indexOf(' ');
    if (sp <= 0) return { ok: false, message: 'Usage: /world set <key> <value>' };
    const key = wRest.slice(0, sp).trim();
    const rawVal = wRest.slice(sp + 1).trim();
    let parsed: any = rawVal;
    if (rawVal.toLowerCase() === 'true') parsed = true;
    else if (rawVal.toLowerCase() === 'false') parsed = false;
    else if (/^-?\d+(\.\d+)?$/.test(rawVal)) parsed = Number(rawVal);
    setWorldVar(store, key, parsed);
    return { ok: true, message: `world.vars.${key} = ${String(parsed)}` };
  }

  if (low.startsWith('/spend ')) {
    const actionId = cmd.slice(7).trim();
    const res = await executeSpendAction(compiled, store, actionId, {
      readShard: deps.readShard,
      rng: deps.rng,
    });
    return { ok: res.ok, message: res.message };
  }

  if (low === '/event' || low.startsWith('/event ')) {
    const arg = cmd.slice(6).trim().toLowerCase();
    const spendList = compiled.manifest.spendActions || [];
    if (arg === 'normal' && spendList.some((s) => s.id === 'trigger_normal_event')) {
      const res = await executeSpendAction(compiled, store, 'trigger_normal_event', {
        readShard: deps.readShard,
        rng: deps.rng,
      });
      return { ok: res.ok, message: res.message };
    }
    if (spendList.some((s) => s.id === 'trigger_random_event')) {
      const res = await executeSpendAction(compiled, store, 'trigger_random_event', {
        readShard: deps.readShard,
        rng: deps.rng,
      });
      return { ok: res.ok, message: res.message };
    }
    const eventTable = Object.keys(compiled.manifest.tables || {}).find((k) => k.toLowerCase().includes('event'));
    if (eventTable) {
      const rolled = await rollTable(compiled, store, eventTable, {}, { readShard: deps.readShard, rng: deps.rng });
      store.ui.primedCue = `[${rolled.roll}] ${rolled.label}`;
      return { ok: true, message: `${eventTable} [${rolled.roll}]: ${rolled.label}` };
    }
    return { ok: false, message: 'No event action or table defined.' };
  }

  if (low.startsWith('/table ')) {
    const tableId = cmd.slice(7).trim();
    if (!compiled.manifest.tables?.[tableId]) {
      return { ok: false, message: `Unknown table: ${tableId}` };
    }
    const rolled = await rollTable(compiled, store, tableId, {}, { readShard: deps.readShard, rng: deps.rng });
    store.ui.primedCue = `[${rolled.roll}] ${rolled.label}`;
    return { ok: true, message: `${tableId} [${rolled.roll}]: ${rolled.label}` };
  }

  if (low.startsWith('/roll')) {
    const arg = cmd.slice(5).trim();
    const checkId =
      arg && compiled.manifest.resolution?.checks?.[arg]
        ? arg
        : compiled.manifest.resolution?.defaultCheckId;
    if (!checkId) return { ok: false, message: 'No default check defined.' };
    const res = runCheck(compiled, store, checkId, {}, { rng: deps.rng });
    return { ok: true, message: `${res.outcomeLabel}: ${res.total}` };
  }
  return { ok: false, message: `Unknown command: ${cmd}` };
}
