import { LIMITS } from '../../core/limits.ts';
import type { CompiledRuleset, StoreState } from '../../core/types.ts';
import { computeSlotGroupPenalties } from '../../engine/bodyGear.ts';
import { uiBox, uiBtn, uiRow, uiSection, uiText, UI_THEME } from '../primitives.ts';

export function renderBodyTab(compiled: CompiledRuleset, store: StoreState, actions: Record<string, any> = {}): any[] {
  const actor = store.actors[store.activeActorId];
  if (!actor) return [uiText('No active actor.')];
  const maxRows = compiled.manifest.ui?.nodeBudget?.maxVisibleListRows ?? LIMITS.maxVisibleListRowsDefault;
  const out: any[] = [];

  // Slot groups with missing/damaged penalty tracking (e.g., Maid Uniform)
  const penInfo = computeSlotGroupPenalties(compiled, store, actor.id);
  for (const group of compiled.manifest.equipment?.slotGroups || []) {
    const penSlots = (group.slots || []).filter((s) => typeof s.missingPenalty === 'number' && s.missingPenalty !== 0);
    if (penSlots.length === 0) continue;
    const gState = penInfo.activeGroups.find((g) => g.id === group.id);
    const totalLabel = gState?.active
      ? gState.penalty !== 0
        ? `Penalty: ${gState.penalty} ${gState.applyTo}`
        : 'Penalty: 0'
      : 'Suspended';
    const rows = penSlots.slice(0, maxRows).map((slot) => {
      const item = (actor.inventory || []).find((i) => i.slot === slot.key);
      const isEquipped = Boolean(item?.equipped);
      const isDamaged = Boolean(item && (item.damaged === true || (typeof item.wear === 'number' && item.wear <= 0)));
      const icon = !isEquipped ? '✗' : isDamaged ? '⚠' : '✓';
      const detail = !isEquipped
        ? ` (missing ${slot.missingPenalty})`
        : isDamaged
          ? ` (damaged ${slot.missingPenalty})`
          : '';
      return uiRow(
        [
          uiText(`${icon} ${slot.label}${detail}`, { fontSize: '0.68em', flex: '1' }),
          uiBtn(isEquipped ? 'Off' : 'On', () => actions.onToggleEquipSlot?.(slot.key), { ...UI_THEME.secondaryBtn, fontSize: '0.62em', padding: '1px 4px' }),
          ...(isEquipped
            ? [uiBtn(isDamaged ? 'Fix' : 'Dmg', () => actions.onToggleDamageSlot?.(slot.key), { ...(isDamaged ? UI_THEME.accentBtn : UI_THEME.dangerBtn), fontSize: '0.62em', padding: '1px 4px' })]
            : []),
        ],
        { alignItems: 'center', marginBottom: '2px' }
      );
    });
    out.push(uiSection(`${group.label} · ${totalLabel}`, rows, `ui.body.group.${group.id}`, false));
  }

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
