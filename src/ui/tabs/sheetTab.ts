import type { CompiledRuleset, StoreState } from '../../core/types.ts';
import { getChargenStepOptions } from '../../engine/chargen.ts';
import { computeSkillMod } from '../../engine/tracksSocial.ts';
import { evalExpr } from '../../expr/evaluator.ts';
import {
  getActorClassFeatures,
  getClassesForRole,
  getEffectiveAttributes,
  getEffectiveProfileFields,
  getRoleLabel,
} from '../../manifest/rolesClasses.ts';
import { buildCharacterAppearance } from '../../narrative/appearance.ts';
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

  const attrLines = getEffectiveAttributes(compiled, actor).slice(0, 8).map((a) => {
    const val = computed.attr[a.key] ?? a.defaultValue;
    const m = computed.mod[a.key] ?? 0;
    return uiText(`${a.shortLabel || a.label}: ${val} (${m >= 0 ? `+${m}` : m})`, { fontSize: '0.72em' });
  });

  const headerParts = [actor.name, getRoleLabel(compiled, actor.role), `Lv.${actor.level}`];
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
  const profileFields = getEffectiveProfileFields(compiled, actor);
  if (Array.isArray(profileFields) && profileFields.length > 0) {
    for (const pf of profileFields) {
      const val = f[pf.key];
      if (val === undefined || val === '' || (Array.isArray(val) && val.length === 0)) continue;
      flagSummary.push(`${pf.label}: ${Array.isArray(val) ? val.join(', ') : String(val)}`);
    }
  } else {
    if (f.species) flagSummary.push(`Species: ${f.species}`);
    if (f.background) flagSummary.push(`Background: ${f.background}`);
    if (Array.isArray(f.colors) && f.colors.length) flagSummary.push(`Colors: ${f.colors.join(', ')}`);
    if (f.roots) flagSummary.push(`Roots: ${f.roots}`);
    if (f.stressExplosion) flagSummary.push(`Explosion: ${f.stressExplosion}`);
    if (Array.isArray(f.powers) && f.powers.length) flagSummary.push(`Powers: ${f.powers.join(', ')}`);
    if (Array.isArray(f.weapons) && f.weapons.length) flagSummary.push(`Weapons: ${f.weapons.join(', ')}`);
    if (Array.isArray(f.spells) && f.spells.length) flagSummary.push(`Spells: ${f.spells.join(', ')}`);
  }

  const nameCfg = compiled.manifest.ui?.sheet?.nameInput;
  let showNameInput = Boolean(nameCfg?.enabled);
  if (showNameInput && nameCfg?.when) {
    showNameInput = Boolean(
      evalExpr(nameCfg.when, {
        actor,
        self: actor,
        attr: computed.attr,
        mod: computed.mod,
        derived: computed.derived,
        res: actor.res,
        resMax: actor.resMax,
        cond: actor.conditions,
        stage: store.stage,
        world: store.world,
      }).value
    );
  }
  const namePlacement = nameCfg?.placement || 'header';
  const nameRow = showNameInput
    ? uiRow(
        [
          ...(nameCfg?.label
            ? [uiText(nameCfg.label, { fontSize: '0.68em', fontWeight: '600', marginRight: '4px' })]
            : []),
          {
            type: 'textInput',
            placeholder: nameCfg?.placeholder || actor.name || 'Character name',
            style: { flex: '1', fontSize: '0.68em' },
            onChange: (v: string) => actions.onNameInput?.(v),
          },
          uiBtn(nameCfg?.buttonLabel || 'Set', () => actions.onRenameActor?.(), {
            ...UI_THEME.accentBtn,
            fontSize: '0.66em',
            padding: '2px 5px',
          }),
        ],
        { alignItems: 'center', marginTop: '3px', marginBottom: '3px' }
      )
    : null;

  const out: any[] = [];
  if (nameRow && namePlacement === 'top') {
    out.push(uiBox([nameRow]));
  }
  out.push(
    uiBox([
      uiText(headerParts.join(' · '), { fontSize: '0.78em', fontWeight: '600' }),
      ...(archLine ? [uiText(archLine, { fontSize: '0.7em', opacity: '0.9' })] : []),
      ...(nameRow && namePlacement === 'header' ? [nameRow] : []),
      ...attrLines,
      ...(nameRow && namePlacement === 'after_stats' ? [nameRow] : []),
      ...chargenBtns,
    ])
  );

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

  if (actor.traits.length > 0 || flagSummary.length > 0 || (nameRow && namePlacement === 'profile')) {
    const detailLines: any[] = [];
    if (nameRow && namePlacement === 'profile') {
      detailLines.push(nameRow);
    }
    if (actor.traits.length > 0) {
      detailLines.push(uiText(`Traits: ${actor.traits.slice(0, 6).join(', ')}`, { fontSize: '0.68em' }));
    }
    for (const line of flagSummary.slice(0, 6)) {
      detailLines.push(uiText(line, { fontSize: '0.68em' }));
    }
    out.push(uiSection('Profile', detailLines, 'ui.sheet.profile', false));
  }

  const appearance = buildCharacterAppearance(compiled, store, { actorId: actor.id });
  if (appearance.prose || appearance.imageTags) {
    const appLines: any[] = [];
    if (appearance.prose) {
      appLines.push(uiText(`Prose: ${appearance.prose}`, { fontSize: '0.66em' }));
    }
    if (appearance.imageTags) {
      appLines.push(uiText(`NAI V5: ${appearance.imageTags}`, { fontSize: '0.64em', opacity: '0.9' }));
    }
    out.push(uiSection('Appearance & NAI V5', appLines, 'ui.sheet.appearance', true));
  }

  const roleKeys = Object.keys(compiled.manifest.roles || {});
  const allowedClasses = getClassesForRole(compiled, actor.role);
  if (roleKeys.length > 1 || allowedClasses.length > 0) {
    const rcNodes: any[] = [];
    if (roleKeys.length > 1) {
      const roleBtns = roleKeys.slice(0, 6).map((rk) =>
        uiBtn(
          getRoleLabel(compiled, rk),
          () => actions.onSetRole?.(rk),
          {
            ...(actor.role === rk ? UI_THEME.primaryBtn : UI_THEME.secondaryBtn),
            fontSize: '0.62em',
            padding: '2px 4px',
            flex: '1',
          }
        )
      );
      rcNodes.push(uiText('Role', { fontSize: '0.64em', fontWeight: '600' }), ...chunkRows(roleBtns, 3));
    }
    if (allowedClasses.length > 0) {
      const clsBtns = allowedClasses.slice(0, 6).map((cls) =>
        uiBtn(
          cls.label.slice(0, 14),
          () => actions.onSetClass?.(cls.key),
          {
            ...(actor.archetypes.includes(cls.label) || actor.archetypes.includes(cls.key)
              ? UI_THEME.accentBtn
              : UI_THEME.secondaryBtn),
            fontSize: '0.62em',
            padding: '2px 4px',
            flex: '1',
          }
        )
      );
      const clsLabel = compiled.manifest.roles?.[actor.role]?.archetypeLabel || compiled.manifest.collections?.archetypes?.label || 'Class';
      rcNodes.push(uiText(clsLabel, { fontSize: '0.64em', fontWeight: '600', marginTop: '2px' }), ...chunkRows(clsBtns, 3));
    }
    out.push(uiSection('Role & Class', rcNodes, 'ui.sheet.roleClass', true));
  }

  const classFeatures = getActorClassFeatures(compiled, actor);
  if (classFeatures.length > 0) {
    out.push(
      uiSection(
        'Features',
        classFeatures.slice(0, 6).map((feat) => uiText(`• ${feat.label} (Lv.${feat.level})`, { fontSize: '0.68em' })),
        'ui.sheet.features',
        true
      )
    );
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
