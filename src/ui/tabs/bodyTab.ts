import { LIMITS } from '../../core/limits.ts';
import type { CompiledRuleset, StoreState } from '../../core/types.ts';
import { computeSlotGroupPenalties, getActiveRestraints, getEligibleRescueAllies, getItemGarmentState } from '../../engine/bodyGear.ts';
import { getActiveStageFacilities } from '../../manifest/itemEffects.ts';
import { getCatalogCostumes, getSimpleInventory } from '../../engine/itemsFacilities.ts';
import { getEffectiveSlotGroups } from '../../manifest/rolesClasses.ts';
import { uiBox, uiBtn, uiRow, uiSection, uiText, UI_FONT, UI_THEME } from '../primitives.ts';
import { renderCostumePicker, renderTargetPicker } from './playTab.ts';

export function renderBodyTab(compiled: CompiledRuleset, store: StoreState, actions: Record<string, any> = {}): any[] {
  const actor = store.actors[store.activeActorId];
  if (!actor) {
    return [
      uiBox([
        uiText(`No characters yet for ${compiled.manifest.name}. Create one to get started.`, { fontSize: UI_FONT.body }),
        uiRow([
          uiBtn('Create Character', () => actions.onAddActor?.(), { ...UI_THEME.accentBtn, flex: '1', fontSize: UI_FONT.md, padding: '2px 5px' }),
        ], { marginTop: '3px' }),
      ]),
    ];
  }
  const maxRows = compiled.manifest.ui?.nodeBudget?.maxVisibleListRows ?? LIMITS.maxVisibleListRowsDefault;
  const out: any[] = [
    ...renderTargetPicker(compiled, store, actions),
    ...renderCostumePicker(compiled, store, actions),
  ];

  // Active Item / Facility Choice Picker
  const pd = store.ui.pendingDecision;
  if (pd?.kind === 'item_choice' && Array.isArray(pd.options)) {
    const optBtns = pd.options.slice(0, 6).map((opt: any) =>
      uiBtn(
        String(opt.label || opt.value).slice(0, 16),
        () => actions.onPickItemChoice?.(opt.value),
        { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xs, padding: '2px 4px', marginRight: '2px' }
      )
    );
    const rows: any[] = [];
    for (let i = 0; i < optBtns.length; i += 3) {
      rows.push(uiRow(optBtns.slice(i, i + 3), { marginBottom: '2px' }));
    }
    out.push(
      uiBox(
        [
          uiText(pd.prompt || 'Choose option', { fontSize: UI_FONT.body, fontWeight: '600' }),
          ...rows,
          uiRow(
            [
              uiBtn('Random', () => actions.onPickItemChoice?.(undefined), { ...UI_THEME.accentBtn, fontSize: UI_FONT.xs, padding: '2px 5px' }),
              uiBtn('Cancel', () => actions.onCancelItemChoice?.(), { ...UI_THEME.dangerBtn, fontSize: UI_FONT.xs, padding: '2px 5px' }),
            ],
            { marginTop: '2px' }
          ),
        ],
        UI_THEME.warnBox
      )
    );
  }

  // Slot groups with missing/damaged penalty tracking (e.g., Maid Uniform)
  const hasMessyClothing = (actor.inventory || []).some((i) => {
    if (!i?.equipped) return false;
    const isDamaged = i.damaged === true || (typeof i.wear === 'number' && i.wear <= 0);
    if (isDamaged) return false;
    const gs = getItemGarmentState(i);
    return gs === 'disheveled' || gs === 'shifted';
  });
  let tidyBtnEmitted = false;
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
    const showClothingState =
      group.clothingStateEnabled === true ||
      (group.clothingStateEnabled === undefined && (Boolean(group.isUniformGroup) || Boolean(compiled.manifest.observer?.trackClothingState)));
    const tidyLabel = group.tidyActionLabel || 'Tidy / Redress';
    const rows = penSlots.slice(0, maxRows).map((slot) => {
      const item = (actor.inventory || []).find((i) => i.slot === slot.key);
      const isEquipped = Boolean(item?.equipped);
      const isDamaged = Boolean(item && (item.damaged === true || (typeof item.wear === 'number' && item.wear <= 0)));
      const gStateSlot = showClothingState && isEquipped && !isDamaged ? getItemGarmentState(item) : 'intact';
      const icon = !isEquipped ? '✗' : isDamaged ? '⚠' : gStateSlot !== 'intact' ? '◐' : '✓';
      const detail = !isEquipped
        ? ` (missing ${slot.missingPenalty})`
        : isDamaged
          ? ` (damaged ${slot.missingPenalty})`
          : gStateSlot !== 'intact'
            ? ` (${gStateSlot})`
            : '';
      return uiRow(
        [
          uiText(`${icon} ${slot.label}${detail}`, { fontSize: UI_FONT.base, flex: '1' }),
          uiBtn(isEquipped ? 'Off' : 'On', () => actions.onToggleEquipSlot?.(slot.key), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xs, padding: '1px 4px' }),
          ...(isEquipped
            ? [uiBtn(isDamaged ? 'Fix' : 'Dmg', () => actions.onToggleDamageSlot?.(slot.key), { ...(isDamaged ? UI_THEME.accentBtn : UI_THEME.dangerBtn), fontSize: UI_FONT.xs, padding: '1px 4px' })]
            : []),
        ],
        { alignItems: 'center', marginBottom: '2px' }
      );
    });
    if (showClothingState && hasMessyClothing && !tidyBtnEmitted) {
      tidyBtnEmitted = true;
      rows.push(
        uiRow(
          [
            uiBtn(tidyLabel, () => actions.onTidyClothing?.(), {
              ...UI_THEME.accentBtn,
              flex: '1',
              fontSize: UI_FONT.xs,
              padding: '2px 5px',
            }),
          ],
          { marginTop: '3px' }
        )
      );
    }
    out.push(uiSection(`${group.label} · ${totalLabel}`, rows, `ui.body.group.${group.id}`, false));
  }
  if (hasMessyClothing && !tidyBtnEmitted) {
    out.push(
      uiRow(
        [
          uiBtn('Tidy / Redress', () => actions.onTidyClothing?.(), {
            ...UI_THEME.accentBtn,
            flex: '1',
            fontSize: UI_FONT.xs,
            padding: '2px 5px',
          }),
        ],
        { marginBottom: '4px' }
      )
    );
  }

  if (compiled.featureFlags?.restraints !== false) {
    const activeRestraints = getActiveRestraints(compiled, actor);
    const rescueAllies = activeRestraints.length > 0 ? getEligibleRescueAllies(compiled, store, actor.id) : [];
    const restraintRows = activeRestraints.slice(0, maxRows).map((ar) => {
      const lockedTag = ar.lockState?.locked ? ' 🔒' : '';
      const rDef = ar.def;
      const methods = Array.isArray(rDef?.escapeMethods) && rDef!.escapeMethods.length > 0
        ? rDef!.escapeMethods.slice(0, 3)
        : [{ method: 'struggle' }];
      const escBtns = methods.map((em) => {
        const label = em.method.charAt(0).toUpperCase() + em.method.slice(1).replace(/_/g, ' ');
        if (em.method === 'ally_rescue' && rescueAllies.length === 0) {
          return uiBtn(
            label,
            undefined,
            { ...UI_THEME.secondaryBtn, opacity: '0.45', fontSize: UI_FONT.md, padding: '1px 5px' },
            { disabled: true }
          );
        }
        if (em.method === 'ally_rescue') {
          return uiBtn(
            label,
            () => actions.onEscape?.(ar.key, em.method),
            { ...UI_THEME.accentBtn, fontSize: UI_FONT.md, padding: '1px 5px' },
            { disableWhileCallbackRunning: true }
          );
        }
        return uiBtn(label, () => actions.onEscape?.(ar.key, em.method), { ...UI_THEME.accentBtn, fontSize: UI_FONT.md, padding: '1px 5px' });
      });
      return uiBox([
        uiText(`${ar.label}${lockedTag} (wear ${ar.durability})`, { fontSize: UI_FONT.lead, fontWeight: '600' }),
        uiRow([
          ...escBtns,
          ...(ar.lockState?.locked && rDef?.lock?.pickable !== false
            ? [uiBtn('Pick', () => actions.onUnlock?.(ar.key, 'pick'), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.md, padding: '1px 5px' })]
            : []),
        ]),
      ]);
    });
    out.push(
      restraintRows.length > 0
        ? uiBox([uiText('RESTRAINTS', { fontSize: UI_FONT.base, fontWeight: '600' }), ...restraintRows])
        : uiBox([uiText('No active restraints.', { fontSize: UI_FONT.body })])
    );
  }

  if (compiled.featureFlags?.anatomy !== false || compiled.featureFlags?.hitLocations !== false) {
    const damaged = Object.entries(actor.bodyPartHp || {}).slice(0, maxRows);
    if (damaged.length > 0) {
      const hpKey = compiled.manifest.anatomy?.mainHpResourceKey || 'hp';
      const hpLabel = compiled.manifest.resources?.find((r) => r.key === hpKey)?.label
        || compiled.manifest.resources?.find((r) => r.key === 'lp')?.label
        || 'HP';
      out.push(
        uiSection(
          'Body Zones (damaged)',
          damaged.map(([k, hp]) => uiText(`${compiled.zoneMap.get(k)?.label || k}: ${hp} ${hpLabel}`, { fontSize: UI_FONT.body })),
          'ui.body.zones',
          false
        )
      );
    }
  }

  // Timed Effects (game-minute buffs, DoTs, sidelined status)
  const timed = (actor.timedEffects || []).slice(0, 6);
  if (timed.length > 0) {
    out.push(
      uiBox(
        [
          uiText('TIMED EFFECTS', { fontSize: UI_FONT.base, fontWeight: '600' }),
          ...timed.map((te) =>
            uiText(`${te.sidelined ? '⏸ ' : '⏱ '}${te.label} (${te.remainingMinutes}m)`, { fontSize: UI_FONT.base })
          ),
        ],
        UI_THEME.warnBox
      )
    );
  }

  // Simple Inventory (carried non-uniform items, consumables, costumes, gear)
  const invEntries = getSimpleInventory(compiled, actor).slice(0, Math.min(maxRows, 8));
  const invRows: any[] = invEntries.map((entry) => {
    const qtyTag = entry.qty > 1 ? ` x${entry.qty}` : '';
    const activeMode = entry.def?.modes?.length ? (actor.itemModes?.[entry.def.key] || entry.def.modes[0].id) : '';
    const modeTag = activeMode ? ` [${activeMode}]` : '';
    const btns: any[] = [];
    if (entry.usable) {
      btns.push(uiBtn('Use', () => actions.onUseItem?.(entry.key), { ...UI_THEME.accentBtn, fontSize: UI_FONT.xxs, padding: '1px 4px' }));
    }
    if (entry.def?.modes?.length) {
      btns.push(uiBtn('Mode', () => actions.onCycleItemMode?.(entry.key), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xxs, padding: '1px 4px' }));
    }
    if (entry.canLock) {
      btns.push(
        uiBtn('Lock', () => actions.onRequestLockItem?.(entry.key), {
          ...UI_THEME.dangerBtn,
          ...(store.ui.pendingLockItemKey === entry.key ? { backgroundColor: 'bg2', fontWeight: '600' } : {}),
          fontSize: UI_FONT.xxs,
          padding: '1px 4px',
        })
      );
    }
    if (entry.canToggleEquip) {
      btns.push(uiBtn(entry.equipped ? 'Off' : 'Wear', () => actions.onToggleCatalogItem?.(entry.key), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xxs, padding: '1px 4px' }));
    }
    if (entry.canDrop) {
      btns.push(uiBtn('Drop', () => actions.onDropItem?.(entry.key), { ...UI_THEME.dangerBtn, fontSize: UI_FONT.xxs, padding: '1px 4px' }));
    }
    const lockMark = entry.inv.bound || entry.inv.lockState?.locked || entry.inv.locked || entry.lockedBy ? ' 🔒' : '';
    return uiRow(
      [uiText(`${entry.equipped ? '●' : '○'} ${entry.name}${lockMark}${qtyTag}${modeTag}`, { fontSize: UI_FONT.md, flex: '1' }), ...btns],
      { alignItems: 'center', marginBottom: '2px' }
    );
  });
  const lockTarget = store.ui.pendingLockItemKey
    ? invEntries.find((e) => e.key === store.ui.pendingLockItemKey && e.canLock)
    : undefined;
  if (lockTarget) {
    invRows.push(
      uiRow(
        [
          uiText(`🔒 Lock ${lockTarget.name.slice(0, 18)} on?`, { fontSize: UI_FONT.xs, flex: '1', fontWeight: '600' }),
          uiBtn('Confirm Lock', () => actions.onConfirmLockItem?.(lockTarget.key), {
            ...UI_THEME.dangerBtn,
            fontSize: UI_FONT.xxs,
            padding: '1px 5px',
          }),
          uiBtn('Cancel', () => actions.onCancelLockItem?.(), {
            ...UI_THEME.secondaryBtn,
            fontSize: UI_FONT.xxs,
            padding: '1px 5px',
          }),
        ],
        { alignItems: 'center', marginTop: '2px' }
      )
    );
  }
  if (invRows.length === 0) {
    invRows.push(uiText('Inventory empty.', { fontSize: UI_FONT.xs, opacity: '0.8' }));
  }
  const footerBtns: any[] = [];
  if (compiled.manifest.stage?.defaultItemTableId) {
    footerBtns.push(uiBtn('Roll Item', () => actions.onRollItem?.(), { ...UI_THEME.secondaryBtn, flex: '1', fontSize: UI_FONT.xxs, padding: '2px 4px' }));
  }
  if (compiled.manifest.equipment?.costumeConfig?.showCostumeButton === true && getCatalogCostumes(compiled).length > 0) {
    footerBtns.push(uiBtn('Costumes', () => actions.onOpenCostumePicker?.(), { ...UI_THEME.accentBtn, flex: '1', fontSize: UI_FONT.xxs, padding: '2px 4px' }));
  }
  if (footerBtns.length > 0) {
    invRows.push(uiRow(footerBtns, { marginTop: '3px' }));
  }
  out.push(uiSection('Inventory', invRows, 'ui.body.inventory', false));

  // Active Stage Facilities
  const facs = getActiveStageFacilities(compiled, store).slice(0, 6);
  if (facs.length > 0) {
    const facRows = facs.map((fac) =>
      uiRow(
        [
          uiText(`🏛 ${fac.name}`, { fontSize: UI_FONT.md, flex: '1' }),
          ...(fac.activeActions?.length
            ? [uiBtn('Use', () => actions.onUseFacility?.(fac.key), { ...UI_THEME.accentBtn, fontSize: UI_FONT.xxs, padding: '1px 4px' })]
            : []),
        ],
        { alignItems: 'center', marginBottom: '2px' }
      )
    );
    out.push(uiSection(`${compiled.manifest.stage?.label || 'Stage'} Facilities`, facRows, 'ui.body.facilities', true));
  }

  return out;
}
