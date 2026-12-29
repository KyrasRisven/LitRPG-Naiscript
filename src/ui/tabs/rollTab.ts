import type { CompiledRuleset, StoreState } from '../../core/types.ts';
import { uiBox, uiBtn, uiRow, uiSection, uiText, UI_THEME } from '../primitives.ts';

function tablePriority(id: string): number {
  const low = id.toLowerCase();
  if (low.includes('event')) return 0;
  if (low.includes('item')) return 1;
  if (low.includes('weather')) return 2;
  if (low.includes('stress') || low.includes('tragedy')) return 3;
  return 4;
}

export function renderRollTab(compiled: CompiledRuleset, _store: StoreState, actions: Record<string, any> = {}): any[] {
  const checks = Object.values(compiled.manifest.resolution?.checks || {}).slice(0, 6);
  const checkBtns = checks.map((c) =>
    uiBtn(c.label, () => actions.onRunCheck?.(c.id), { ...UI_THEME.secondaryBtn, fontSize: '0.68em', padding: '2px 5px' })
  );

  const spendActions = (compiled.manifest.spendActions || []).slice(0, 6);
  const tables = Object.values(compiled.manifest.tables || {})
    .sort((a, b) => tablePriority(a.id) - tablePriority(b.id))
    .slice(0, 6);
  const decks = Object.values(compiled.manifest.decks || {});
  const drawerItems: any[] = [];
  for (const t of tables) {
    drawerItems.push(uiBtn(`Roll ${t.label}`, () => actions.onRollTable?.(t.id), { ...UI_THEME.accentBtn, fontSize: '0.66em', padding: '2px 5px' }));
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

  if (spendActions.length > 0) {
    out.push(
      uiSection(
        'Spend Actions',
        spendActions.map((sa) =>
          uiBtn(sa.label, () => actions.onSpendAction?.(sa.id), { ...UI_THEME.secondaryBtn, fontSize: '0.66em', padding: '2px 5px' })
        ),
        'ui.roll.spends',
        false
      )
    );
  }

  if (drawerItems.length > 0) {
    out.push(uiSection('Tables & Decks', drawerItems, 'ui.roll.tables', true));
  }
  return out;
}
