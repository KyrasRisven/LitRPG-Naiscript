import type { CompiledRuleset, StoreState } from '../core/types.ts';
import { evalExpr } from '../expr/evaluator.ts';
import { getActorComputed } from '../state/cache.ts';
import { uiBox, uiBtn, uiCol, uiRow, uiText, UI_THEME } from './primitives.ts';

export function renderSidebarHeader(
  compiled: CompiledRuleset,
  store: StoreState,
  actions: Record<string, any> = {}
): any[] {
  const title = compiled.manifest.ui?.panelTitle || compiled.manifest.name;
  const hasAnatomyOrRestraints = Boolean(compiled.featureFlags.anatomy || compiled.featureFlags.restraints);
  const tabs: Array<{ id: 'play' | 'roll' | 'sheet' | 'body' | 'system'; label: string }> = [
    { id: 'play', label: 'Play' },
    { id: 'roll', label: 'Roll' },
    { id: 'sheet', label: 'Sheet' },
    { id: 'body', label: hasAnatomyOrRestraints ? 'Body' : 'Gear' },
    { id: 'system', label: 'System' },
  ];

  const tabRow = uiRow(
    tabs.map((t) =>
      uiBtn(
        t.label,
        () => actions.onSwitchTab?.(t.id),
        { ...(store.ui.activeTab === t.id ? UI_THEME.primaryBtn : UI_THEME.secondaryBtn), flex: '1', fontSize: '0.66em', padding: '2px 2px' }
      )
    ),
    { marginBottom: '5px' }
  );

  const out: any[] = [
    uiRow([uiText(title, { fontSize: '0.8em', fontWeight: '600', flex: '1' })], { marginBottom: '3px' }),
    tabRow,
  ];

  if (store.ui.pendingDecision) {
    out.push(
      uiBox(
        [
          uiText(`★ ${store.ui.pendingDecision.prompt || 'Decision required'}`, { fontSize: '0.72em', fontWeight: '600' }),
        ],
        UI_THEME.warnBox
      )
    );
  }
  return out;
}

export function renderBottomBar(
  compiled: CompiledRuleset,
  store: StoreState,
  actions: Record<string, any> = {}
): any {
  const actor = store.actors[store.activeActorId];
  const computed = actor ? getActorComputed(compiled, store, actor.id) : null;
  const statusBits: string[] = [];
  if (actor) {
    statusBits.push(actor.name);
    for (const rDef of (compiled.manifest.resources || []).slice(0, 3)) {
      statusBits.push(`${rDef.label} ${actor.res[rDef.key] ?? 0}`);
    }
  }
  if (store.ui.primedCue) statusBits.push(`★ Primed`);

  const maxQa = compiled.manifest.ui?.bottomBar?.maxQuickActions ?? 5;
  const qaBtns: any[] = [];
  if (actor && computed) {
    const evalCtx = { actor, self: actor, attr: computed.attr, mod: computed.mod, derived: computed.derived, res: actor.res, capabilities: computed.capabilities };
    for (const qa of (compiled.manifest.ui?.quickActions || []).slice(0, maxQa)) {
      if (qa.when && !evalExpr(qa.when, evalCtx).value) continue;
      qaBtns.push(
        uiBtn(qa.label, () => actions.onQuickAction?.(qa), { ...UI_THEME.secondaryBtn, fontSize: '0.66em', padding: '2px 6px' })
      );
    }
  }

  return {
    type: 'scriptPanel',
    id: 'ttrpg-bottom-bar',
    content: [
      uiCol([
        uiRow([uiText(statusBits.join('  ·  '), { fontSize: '0.72em', flex: '1', fontWeight: '600' })]),
        uiRow([
          ...qaBtns,
          {
            type: 'textInput',
            placeholder: '/command',
            style: { flex: '1', fontSize: '0.7em' },
            onChange: (v: string) => actions.onCmdInput?.(v),
          },
          uiBtn('Go', () => actions.onRunCmd?.(), { ...UI_THEME.accentBtn, fontSize: '0.68em', padding: '2px 6px' }),
        ]),
      ]),
    ],
  };
}
