import { LIMITS } from '../../core/limits.ts';
import type { CompiledRuleset, StoreState } from '../../core/types.ts';
import { computeSlotGroupPenalties } from '../../engine/bodyGear.ts';
import { getActiveStageFacilities, getItemDef } from '../../manifest/itemEffects.ts';
import { getEffectiveSlotGroups } from '../../manifest/rolesClasses.ts';
import { uiBox, uiBtn, uiRow, uiSection, uiText, UI_THEME } from '../primitives.ts';

export function renderBodyTab(compiled: CompiledRuleset, store: StoreState, actions: Record<string, any> = {}): any[] {
  const actor = store.actors[store.activeActorId];
  if (!actor) return [uiText('No active actor.')];
  const maxRows = compiled.manifest.ui?.nodeBudget?.maxVisibleListRows ?? LIMITS.maxVisibleListRowsDefault;
  const out: any[] = [];

  // Active Item / Facility Choice Picker
  const pd = store.ui.pendingDecision;
  if (pd?.kind === 'item_choice' && Array.isArray(pd.options)) {
    const optBtns = pd.options.slice(0, 6).map((opt: any) =>
      uiBtn(
        String(opt.label || opt.value).slice(0, 16),
        () => actions.onPickItemChoice?.(opt.value),
        { ...UI_THEME.secondaryBtn, fontSize: '0.62em', padding: '2px 4px', marginRight: '2px' }
      )
    );
    const rows: any[] = [];
    for (let i = 0; i < optBtns.length; i += 3) {
      rows.push(uiRow(optBtns.slice(i, i + 3), { marginBottom: '2px' }));
    }
    out.push(
      uiBox(
        [
          uiText(pd.prompt || 'Choose option', { fontSize: '0.7em', fontWeight: '600' }),
          ...rows,
          uiRow(
            [
              uiBtn('Random', () => actions.onPickItemChoice?.(undefined), { ...UI_THEME.accentBtn, fontSize: '0.62em', padding: '2px 5px' }),
              uiBtn('Cancel', () => actions.onCancelItemChoice?.(), { ...UI_THEME.dangerBtn, fontSize: '0.62em', padding: '2px 5px' }),
            ],
            { marginTop: '2px' }
          ),
        ],
        UI_THEME.warnBox
      )
    );
  }

  // Slot groups with missing/damaged penalty tracking (e.g., Maid Uniform)
  const penInfo = computeSlotGroupPenalties(compiled, store, actor.id);
  for (const group of getEffectiveSlotGroups(compiled, actor)) {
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

  // Timed Effects (game-minute buffs, DoTs, sidelined status)
  const timed = (actor.timedEffects || []).slice(0, 6);
  if (timed.length > 0) {
    out.push(
      uiBox(
        [
          uiText('TIMED EFFECTS', { fontSize: '0.68em', fontWeight: '600' }),
          ...timed.map((te) =>
            uiText(`${te.sidelined ? '⏸ ' : '⏱ '}${te.label} (${te.remainingMinutes}m)`, { fontSize: '0.68em' })
          ),
        ],
        UI_THEME.warnBox
      )
    );
  }

  // Catalog Items & Abilities with compact Use / Mode / On-Off buttons
  const catalogRows: any[] = [];
  for (const inv of (actor.inventory || []).slice(0, Math.min(maxRows, 6))) {
    const def = getItemDef(compiled, inv.key || inv.name);
    if (!def) continue;
    const isEquipped = Boolean(inv.equipped);
    const activeMode = def.modes?.length ? (actor.itemModes?.[def.key] || def.modes[0].id) : '';
    const modeTag = activeMode ? ` [${activeMode}]` : '';
    const btns: any[] = [];
    if (def.activeActions?.length) {
      btns.push(uiBtn('Use', () => actions.onUseItem?.(def.key), { ...UI_THEME.accentBtn, fontSize: '0.6em', padding: '1px 4px' }));
    }
    if (def.modes?.length) {
      btns.push(uiBtn('Mode', () => actions.onCycleItemMode?.(def.key), { ...UI_THEME.secondaryBtn, fontSize: '0.6em', padding: '1px 4px' }));
    }
    if (!def.cursed && !def.locked && def.kind !== 'technique' && def.kind !== 'consumable') {
      btns.push(uiBtn(isEquipped ? 'Off' : 'On', () => actions.onToggleCatalogItem?.(def.key), { ...UI_THEME.secondaryBtn, fontSize: '0.6em', padding: '1px 4px' }));
    }
    catalogRows.push(
      uiRow(
        [uiText(`${isEquipped ? '●' : '○'} ${def.name}${modeTag}`, { fontSize: '0.66em', flex: '1' }), ...btns],
        { alignItems: 'center', marginBottom: '2px' }
      )
    );
  }
  if (catalogRows.length > 0) {
    out.push(uiSection('Items & Abilities', catalogRows, 'ui.body.items', true));
  }

  // Active Stage Facilities
  const facs = getActiveStageFacilities(compiled, store).slice(0, 6);
  if (facs.length > 0) {
    const facRows = facs.map((fac) =>
      uiRow(
        [
          uiText(`🏛 ${fac.name}`, { fontSize: '0.66em', flex: '1' }),
          ...(fac.activeActions?.length
            ? [uiBtn('Use', () => actions.onUseFacility?.(fac.key), { ...UI_THEME.accentBtn, fontSize: '0.6em', padding: '1px 4px' })]
            : []),
        ],
        { alignItems: 'center', marginBottom: '2px' }
      )
    );
    out.push(uiSection('Stage Facilities', facRows, 'ui.body.facilities', true));
  }

  return out;
}
