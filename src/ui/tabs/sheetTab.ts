import type { CompiledRuleset, StoreState } from '../../core/types.ts';
import { getChargenStepOptions } from '../../engine/chargen.ts';
import { computeSkillMod } from '../../engine/tracksSocial.ts';
import { projectStorytellerView } from '../../narrative/spoilerFirewall.ts';
import { getActorComputed } from '../../state/cache.ts';
import { uiBox, uiBtn, uiRow, uiSection, uiText, UI_THEME } from '../primitives.ts';

function chunkRows(items: any[], size: number): any[] {
  const rows: any[] = [];
  for (let i = 0; i < items.length; i += size) {
    rows.push(uiRow(items.slice(i, i + size), { marginBottom: '2px' }));
  }
  return rows;
}

export function renderSheetTab(compiled: CompiledRuleset, store: StoreState, actions: Record<string, any> = {}): any[] {
  const actor = store.actors[store.activeActorId];
  if (!actor) return [uiText('No active actor.')];
  const computed = getActorComputed(compiled, store, actor.id);
  const view = projectStorytellerView(compiled, store);

  const attrLines = (compiled.manifest.attributes || []).slice(0, 8).map((a) => {
    const val = computed.attr[a.key] ?? a.defaultValue;
    const m = computed.mod[a.key] ?? 0;
    return uiText(`${a.shortLabel || a.label}: ${val} (${m >= 0 ? `+${m}` : m})`, { fontSize: '0.72em' });
  });

  const headerParts = [actor.name, actor.role, `Lv.${actor.level}`];
  const archLine = actor.archetypes.length > 0 ? actor.archetypes.join(' / ') : '';

  const chargenSteps = compiled.manifest.chargen || [];
  const chargenBtns: any[] =
    chargenSteps.length > 0
      ? [
          uiRow(
            [
              uiBtn('Auto-Roll', () => actions.onAutoChargen?.(), { ...UI_THEME.accentBtn, fontSize: '0.68em', padding: '2px 6px' }),
              uiBtn('Wizard', () => actions.onStartChargen?.(), { ...UI_THEME.secondaryBtn, fontSize: '0.68em', padding: '2px 6px' }),
            ],
            { marginTop: '3px' }
          ),
        ]
      : [];

  const flagSummary: string[] = [];
  const f = actor.flags || {};
  if (f.species) flagSummary.push(`Species: ${f.species}`);
  if (f.background) flagSummary.push(`Background: ${f.background}`);
  if (Array.isArray(f.colors) && f.colors.length) flagSummary.push(`Colors: ${f.colors.join(', ')}`);
  if (f.roots) flagSummary.push(`Roots: ${f.roots}`);
  if (f.stressExplosion) flagSummary.push(`Explosion: ${f.stressExplosion}`);
  if (Array.isArray(f.powers) && f.powers.length) flagSummary.push(`Powers: ${f.powers.join(', ')}`);
  if (Array.isArray(f.weapons) && f.weapons.length) flagSummary.push(`Weapons: ${f.weapons.join(', ')}`);
  if (Array.isArray(f.spells) && f.spells.length) flagSummary.push(`Spells: ${f.spells.join(', ')}`);

  const out: any[] = [
    uiBox([
      uiText(headerParts.join(' · '), { fontSize: '0.78em', fontWeight: '600' }),
      ...(archLine ? [uiText(archLine, { fontSize: '0.7em', opacity: '0.9' })] : []),
      ...attrLines,
      ...chargenBtns,
    ]),
  ];

  // Active Chargen Wizard Card
  const pd = store.ui.pendingDecision;
  if (pd?.kind === 'chargen' && pd.stepIndex < chargenSteps.length) {
    const step = chargenSteps[pd.stepIndex];
    const prompt = getChargenStepOptions(compiled, store, pd.actorId, step);
    const optBtns = prompt.options.slice(0, 6).map((opt) =>
      uiBtn(
        opt.label.slice(0, 18),
        () => actions.onAdvanceChargen?.(opt.value),
        { ...UI_THEME.secondaryBtn, fontSize: '0.64em', padding: '2px 4px', marginRight: '2px' }
      )
    );
    out.push(
      uiBox(
        [
          uiText(`Chargen ${pd.stepIndex + 1}/${chargenSteps.length}: ${step.label}`, { fontSize: '0.72em', fontWeight: '600' }),
          ...chunkRows(optBtns, 3),
          uiRow(
            [
              uiBtn('Roll / Next', () => actions.onAdvanceChargen?.(undefined), { ...UI_THEME.primaryBtn, fontSize: '0.66em', padding: '2px 6px' }),
              uiBtn('Auto-Finish', () => actions.onFinishChargen?.(), { ...UI_THEME.accentBtn, fontSize: '0.66em', padding: '2px 6px' }),
              uiBtn('Cancel', () => actions.onCancelChargen?.(), { ...UI_THEME.dangerBtn, fontSize: '0.66em', padding: '2px 6px' }),
            ],
            { marginTop: '3px' }
          ),
        ],
        UI_THEME.warnBox
      )
    );
  }

  if (actor.traits.length > 0 || flagSummary.length > 0) {
    const detailLines: any[] = [];
    if (actor.traits.length > 0) {
      detailLines.push(uiText(`Traits: ${actor.traits.slice(0, 6).join(', ')}`, { fontSize: '0.68em' }));
    }
    for (const line of flagSummary.slice(0, 6)) {
      detailLines.push(uiText(line, { fontSize: '0.68em' }));
    }
    out.push(uiSection('Profile', detailLines, 'ui.sheet.profile', false));
  }

  const skills = Object.values(compiled.manifest.skills?.skills || {}).slice(0, 6);
  if (skills.length > 0) {
    out.push(
      uiSection(
        'Skills',
        skills.map((s) => uiText(`${s.label}: ${computeSkillMod(compiled, store, actor.id, s.key)}`, { fontSize: '0.7em' })),
        'ui.sheet.skills',
        true
      )
    );
  }

  if (view.inSceneRelations.length > 0) {
    out.push(
      uiSection(
        'Relationships (inScene)',
        view.inSceneRelations.slice(0, 6).map((r) => uiText(`• ${r.text}`, { fontSize: '0.7em' })),
        'ui.sheet.rels',
        true
      )
    );
  }

  return out;
}
