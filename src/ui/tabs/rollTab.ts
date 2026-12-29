import type { CompiledRuleset, StoreState } from '../../core/types.ts';
import { uiBox, uiBtn, uiRow, uiSection, uiText, UI_THEME } from '../primitives.ts';

export function renderRollTab(compiled: CompiledRuleset, _store: StoreState, actions: Record<string, any> = {}): any[] {
  const checks = Object.values(compiled.manifest.resolution?.checks || {}).slice(0, 6);
  const checkBtns = checks.map((c) =>
    uiBtn(c.label, () => actions.onRunCheck?.(c.id), { ...UI_THEME.secondaryBtn, fontSize: '0.68em', padding: '2px 5px' })
  );

  const tables = Object.values(compiled.manifest.tables || {});
  const decks = Object.values(compiled.manifest.decks || {});
  const drawerItems: any[] = [];
  if (tables.length > 0) {
    drawerItems.push(uiBtn(`Roll ${tables[0].label}`, () => actions.onRollTable?.(tables[0].id), UI_THEME.accentBtn));
  }
  if (decks.length > 0) {
    drawerItems.push(uiBtn(`Draw ${decks[0].label}`, () => actions.onDrawCard?.(decks[0].id), UI_THEME.secondaryBtn));
  }

  const out: any[] = [
    uiBox([
      uiText('CHECKS', { fontSize: '0.68em', fontWeight: '600' }),
      uiRow(checkBtns.length ? checkBtns : [uiText('No checks defined.', { fontSize: '0.7em' })]),
      uiBtn('ROLL DEFAULT CHECK', () => actions.onRunCheck?.(compiled.manifest.resolution.defaultCheckId), { ...UI_THEME.primaryBtn, width: '100%', marginTop: '4px' }),
    ]),
  ];

  if (drawerItems.length > 0) {
    out.push(uiSection('Tables & Decks', drawerItems, 'ui.roll.tables', true));
  }
  return out;
}
