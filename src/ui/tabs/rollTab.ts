import type { CompiledRuleset, StoreState } from '../../core/types.ts';
import { computeSlotGroupPenalties } from '../../engine/bodyGear.ts';
import {
  getEffectiveAttributes,
  getEffectiveChecks,
  getEffectiveSpendActions,
} from '../../manifest/rolesClasses.ts';
import { uiBox, uiBtn, uiRow, uiSection, uiText, UI_FONT, UI_THEME } from '../primitives.ts';

function tablePriority(id: string): number {
  const low = id.toLowerCase();
  if (low.includes('event')) return 0;
  if (low.includes('item')) return 1;
  if (low.includes('weather')) return 2;
  if (low.includes('stress') || low.includes('tragedy')) return 3;
  return 4;
}

export function renderRollTab(compiled: CompiledRuleset, store: StoreState, actions: Record<string, any> = {}): any[] {
  const actor = store.actors[store.activeActorId];
  const rb = compiled.manifest.ui?.rollBuilder;
  const attrs = actor ? getEffectiveAttributes(compiled, actor) : (compiled.manifest.attributes || []);
  const draft = store.ui.rollDraft || {};
  const activeAttr = draft.attr || attrs[0]?.key || '';
  const activeDc = draft.dc ?? compiled.manifest.resolution?.defaultDc ?? 10;
  const slotPen = actor ? computeSlotGroupPenalties(compiled, store, actor.id) : { dieMod: 0, resultMod: 0 };

  const out: any[] = [];

  if (rb && (rb.showAttrPicker !== false || rb.showDcPicker !== false)) {
    const builderNodes: any[] = [];
    if (rb.showAttrPicker !== false && attrs.length > 0) {
      builderNodes.push(
        uiRow(
          attrs.slice(0, 6).map((a) =>
            uiBtn(
              `${a.shortLabel || a.key}:${actor?.attr[a.key] ?? a.defaultValue}`,
              () => actions.onSetRollDraft?.({ attr: a.key }),
              {
                ...(activeAttr === a.key ? UI_THEME.primaryBtn : UI_THEME.secondaryBtn),
                flex: '1',
                fontSize: UI_FONT.xs,
                padding: '2px 2px',
              }
            )
          ),
          { marginBottom: '2px' }
        )
      );
    }
    const dcLabel = rb.dcLabel || 'DC';
    if (rb.showDcPicker !== false && Array.isArray(rb.dcPresets) && rb.dcPresets.length > 0) {
      const presets = rb.dcPresets;
      builderNodes.push(
        uiRow(
          presets.slice(0, 6).map((d) =>
            uiBtn(
              `${dcLabel}${d}`,
              () => actions.onSetRollDraft?.({ dc: d }),
              {
                ...(activeDc === d ? UI_THEME.accentBtn : UI_THEME.secondaryBtn),
                flex: '1',
                fontSize: UI_FONT.xxs,
                padding: '2px 2px',
              }
            )
          ),
          { marginBottom: '2px' }
        )
      );
    }
    const penBit = slotPen.dieMod !== 0 ? ` · Pen ${slotPen.dieMod}d` : '';
    const boostBit = draft.boostDie ? ` · Boost +${draft.boostDie}d` : draft.boostAttr ? ` · Boost +${draft.boostAttr}a` : '';
    const boostCmd = rb.boostCommand || '/boost die';
    builderNodes.push(
      uiRow([
        uiText(`${activeAttr} (${actor?.attr[activeAttr] ?? 0}) · ${dcLabel} ${activeDc}${penBit}${boostBit}`, { fontSize: UI_FONT.md, flex: '1' }),
        ...(rb.showBoostToggle && rb.boostSpendId
          ? [uiBtn(rb.boostLabel || 'Boost Roll', () => actions.onRunCommandString?.(boostCmd), { ...UI_THEME.accentBtn, fontSize: UI_FONT.xxs, padding: '1px 4px' })]
          : []),
      ])
    );
    out.push(uiBox(builderNodes));
  }

  const checks = (actor ? getEffectiveChecks(compiled, actor) : Object.values(compiled.manifest.resolution?.checks || {})).slice(0, 6);
  const checkBtns = checks.map((c) =>
    uiBtn(c.label, () => actions.onRunCheck?.(c.id), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.md, padding: '2px 4px' })
  );

  const otherInScene = actor ? Object.values(store.actors).filter((a) => a.id !== actor.id && a.inScene) : [];
  const targetActor = otherInScene.find((a) => a.id === store.ui.actionTargetId) || otherInScene[0];
  const targetRow = targetActor
    ? [
        uiRow([
          uiBtn(`Target: ${targetActor.name.slice(0, 14)} ▸`, () => actions.onCycleActionTarget?.(), {
            ...UI_THEME.secondaryBtn,
            flex: '1',
            fontSize: UI_FONT.xs,
            padding: '2px 4px',
          }),
        ], { marginBottom: '2px' }),
      ]
    : [];

  out.push(
    uiBox([
      uiText('CHECKS', { fontSize: UI_FONT.base, fontWeight: '600' }),
      ...targetRow,
      uiRow(checkBtns.length ? checkBtns : [uiText('No checks defined.', { fontSize: UI_FONT.body })]),
      uiBtn(
        compiled.manifest.resolution?.checks?.[compiled.manifest.resolution.defaultCheckId]?.label || 'Roll Check',
        () => actions.onRunCheck?.(compiled.manifest.resolution.defaultCheckId),
        { ...UI_THEME.primaryBtn, width: '100%', marginTop: '4px' }
      ),
    ])
  );

  const spendActions = (actor ? getEffectiveSpendActions(compiled, actor) : (compiled.manifest.spendActions || [])).slice(0, 6);
  if (spendActions.length > 0) {
    out.push(
      uiSection(
        'Spend Actions',
        spendActions.map((sa) =>
          uiBtn(sa.label, () => actions.onSpendAction?.(sa.id), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.sm, padding: '2px 5px' })
        ),
        'ui.roll.spends',
        true
      )
    );
  }

  const tables = compiled.featureFlags?.tables === false
    ? []
    : Object.values(compiled.manifest.tables || {})
        .sort((a, b) => {
          const pa = typeof a.rollTabPriority === 'number' ? a.rollTabPriority : tablePriority(a.id);
          const pb = typeof b.rollTabPriority === 'number' ? b.rollTabPriority : tablePriority(b.id);
          return pa - pb;
        })
        .slice(0, 6);
  const decks = compiled.featureFlags?.decks === false
    ? []
    : Object.values(compiled.manifest.decks || {});
  const drawerItems: any[] = [];
  for (const t of tables) {
    drawerItems.push(uiBtn(`Roll ${t.label}`, () => actions.onRollTable?.(t.id), { ...UI_THEME.accentBtn, fontSize: UI_FONT.sm, padding: '2px 5px' }));
  }
  if (decks.length > 0) {
    drawerItems.push(uiBtn(`Draw ${decks[0].label}`, () => actions.onDrawCard?.(decks[0].id), UI_THEME.secondaryBtn));
  }
  if (drawerItems.length > 0) {
    out.push(uiSection('Tables & Decks', drawerItems, 'ui.roll.tables', true));
  }
  return out;
}
