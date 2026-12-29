import { LIMITS } from '../../core/limits.ts';
import type { CompiledRuleset, StoreState } from '../../core/types.ts';
import { uiBox, uiBtn, uiRow, uiSection, uiText, UI_THEME } from '../primitives.ts';

export function renderBodyTab(compiled: CompiledRuleset, store: StoreState, actions: Record<string, any> = {}): any[] {
  const actor = store.actors[store.activeActorId];
  if (!actor) return [uiText('No active actor.')];
  const maxRows = compiled.manifest.ui?.nodeBudget?.maxVisibleListRows ?? LIMITS.maxVisibleListRowsDefault;
  const out: any[] = [];

  const restraintRows = (actor.activeRestraints || []).slice(0, maxRows).map((ar) => {
    const lockedTag = ar.lockState?.locked ? ' 🔒' : '';
    return uiBox([
      uiText(`${ar.key}${lockedTag} (wear ${ar.durability})`, { fontSize: '0.72em', fontWeight: '600' }),
      uiRow([
        uiBtn('Struggle', () => actions.onEscape?.(ar.key, 'struggle'), { ...UI_THEME.accentBtn, fontSize: '0.66em', padding: '1px 5px' }),
        ...(ar.lockState?.locked
          ? [uiBtn('Pick', () => actions.onUnlock?.(ar.key, 'pick'), { ...UI_THEME.secondaryBtn, fontSize: '0.66em', padding: '1px 5px' })]
          : []),
      ]),
    ]);
  });
  out.push(
    restraintRows.length > 0
      ? uiBox([uiText('RESTRAINTS', { fontSize: '0.68em', fontWeight: '600' }), ...restraintRows])
      : uiBox([uiText('No active restraints.', { fontSize: '0.7em' })])
  );

  const damaged = Object.entries(actor.bodyPartHp || {}).slice(0, maxRows);
  if (damaged.length > 0) {
    out.push(
      uiSection(
        'Body Zones (damaged)',
        damaged.map(([k, hp]) => uiText(`${k}: ${hp} HP`, { fontSize: '0.7em' })),
        'ui.body.zones',
        false
      )
    );
  }
  return out;
}
