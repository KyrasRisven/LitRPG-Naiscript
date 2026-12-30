import type { CompiledRuleset, StoreState } from '../../core/types.ts';
import { getChargenStepOptions } from '../../engine/chargen.ts';
import { computeSkillMod } from '../../engine/tracksSocial.ts';
import { evalExpr } from '../../expr/evaluator.ts';
import {
  formatProfileFieldVal,
  getActorClassFeatures,
  getBehaviorHintPool,
  getClassesForRole,
  getEffectiveAttributes,
  getEffectiveProfileFields,
  getRoleLabel,
} from '../../manifest/rolesClasses.ts';
import { buildCharacterAppearance } from '../../narrative/appearance.ts';
import { projectStorytellerView } from '../../narrative/spoilerFirewall.ts';
import { getActorComputed } from '../../state/cache.ts';
import { uiBox, uiBtn, uiRow, uiSection, uiText, UI_FONT, UI_THEME } from '../primitives.ts';

function chunkRows(items: any[], size: number): any[] {
  const rows: any[] = [];
  for (let i = 0; i < items.length; i += size) {
    rows.push(uiRow(items.slice(i, i + size), { marginBottom: '2px' }));
  }
  return rows;
}

export function renderSheetTab(compiled: CompiledRuleset, store: StoreState, actions: Record<string, any> = {}): any[] {
  const actor = store.actors[store.activeActorId];
  if (!actor) {
    const hasCg = (compiled.manifest.chargen?.length || 0) > 0;
    return [
      uiBox([
        uiText(`No characters yet for ${compiled.manifest.name}. Create one to get started.`, { fontSize: UI_FONT.body }),
        uiRow([
          uiBtn('Create Character', () => actions.onAddActor?.(), { ...UI_THEME.accentBtn, flex: '1', fontSize: UI_FONT.md, padding: '2px 5px' }),
          ...(hasCg
            ? [
                uiBtn('Wizard', () => actions.onStartChargen?.(), { ...UI_THEME.primaryBtn, fontSize: UI_FONT.md, padding: '2px 5px' }),
                uiBtn('Auto-Roll', () => actions.onAutoChargen?.(), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.md, padding: '2px 5px' }),
              ]
            : []),
        ], { marginTop: '3px' }),
      ]),
    ];
  }
  const computed = getActorComputed(compiled, store, actor.id);
  const view = projectStorytellerView(compiled, store);

  const attrLines = getEffectiveAttributes(compiled, actor).slice(0, 8).map((a) => {
    const val = computed.attr[a.key] ?? a.defaultValue;
    const m = computed.mod[a.key] ?? 0;
    return uiText(`${a.shortLabel || a.label}: ${val} (${m >= 0 ? `+${m}` : m})`, { fontSize: UI_FONT.lead });
  });

  const headerParts = [actor.name, getRoleLabel(compiled, actor.role)];
  if (compiled.manifest.progression?.mode === 'xp_levels') {
    headerParts.push(`${compiled.manifest.progression?.levelLabel || 'Lv.'}${actor.level}`);
  }
  const archLine = actor.archetypes.length > 0 ? actor.archetypes.join(' / ') : '';

  const pcToggleBtn = uiBtn(
    actor.playerControlled ? 'Player Controlled ✓' : 'AI Controlled',
    () => actions.onTogglePlayerControlled?.(),
    {
      ...(actor.playerControlled ? UI_THEME.primaryBtn : UI_THEME.secondaryBtn),
      fontSize: UI_FONT.base,
      padding: '2px 6px',
    }
  );
  const chargenSteps = compiled.manifest.chargen || [];
  const chargenBtns: any[] =
    chargenSteps.length > 0
      ? [
          uiRow(
            [
              uiBtn('Auto-Roll', () => actions.onAutoChargen?.(), { ...UI_THEME.accentBtn, fontSize: UI_FONT.base, padding: '2px 6px' }),
              uiBtn('Wizard', () => actions.onStartChargen?.(), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.base, padding: '2px 6px' }),
              pcToggleBtn,
            ],
            { marginTop: '3px' }
          ),
        ]
      : [uiRow([pcToggleBtn], { marginTop: '3px' })];

  const flagSummary: string[] = [];
  const f = actor.flags || {};
  const profileFields = getEffectiveProfileFields(compiled, actor);
  if (Array.isArray(profileFields) && profileFields.length > 0) {
    for (const pf of profileFields) {
      const val = f[pf.key];
      if (val === undefined || val === '' || (Array.isArray(val) && val.length === 0)) continue;
      flagSummary.push(`${pf.label}: ${formatProfileFieldVal(val, pf.itemLabels)}`);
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
            ? [uiText(nameCfg.label, { fontSize: UI_FONT.base, fontWeight: '600', marginRight: '4px' })]
            : []),
          {
            type: 'textInput',
            placeholder: nameCfg?.placeholder || actor.name || 'Character name',
            style: { flex: '1', fontSize: UI_FONT.base },
            onChange: (v: string) => actions.onNameInput?.(v),
          },
          uiBtn(nameCfg?.buttonLabel || 'Set', () => actions.onRenameActor?.(), {
            ...UI_THEME.accentBtn,
            fontSize: UI_FONT.md,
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
      uiText(headerParts.join(' · '), { fontSize: UI_FONT.sub, fontWeight: '600' }),
      ...(archLine ? [uiText(archLine, { fontSize: UI_FONT.body, opacity: '0.9' })] : []),
      ...(nameRow && namePlacement === 'header' ? [nameRow] : []),
      ...attrLines,
      ...(nameRow && namePlacement === 'after_stats' ? [nameRow] : []),
      ...chargenBtns,
    ])
  );

  // Active Chargen Wizard Card (paginated when options exceed pageSize)
  const pd = store.ui.pendingDecision;
  if (pd?.kind === 'chargen' && pd.stepIndex < chargenSteps.length) {
    const step = chargenSteps[pd.stepIndex];
    const prompt = getChargenStepOptions(compiled, store, pd.actorId, step);
    const pageSize = Math.max(3, Math.min(12, compiled.manifest.ui?.nodeBudget?.wizardPageSize ?? 6));
    const totalOpts = prompt.options.length;
    const totalPages = Math.max(1, Math.ceil(totalOpts / pageSize));
    const curPage = Math.max(0, Math.min(Number(pd.optionPage) || 0, totalPages - 1));
    const pageOpts = prompt.options.slice(curPage * pageSize, (curPage + 1) * pageSize);
    const optBtns = pageOpts.map((opt) =>
      uiBtn(
        opt.label.slice(0, 18),
        () => actions.onAdvanceChargen?.(opt.value),
        { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.sm, padding: '2px 4px', marginRight: '2px' }
      )
    );
    const pageRow = totalPages > 1
      ? [
          uiRow(
            [
              uiBtn('◀ Prev', () => actions.onChargenPage?.(Math.max(0, curPage - 1)), {
                ...UI_THEME.secondaryBtn,
                fontSize: UI_FONT.xs,
                padding: '1px 5px',
              }),
              uiText(`Page ${curPage + 1}/${totalPages} (${totalOpts})`, {
                fontSize: UI_FONT.xs,
                flex: '1',
                textAlign: 'center',
              }),
              uiBtn('Next ▶', () => actions.onChargenPage?.(Math.min(totalPages - 1, curPage + 1)), {
                ...UI_THEME.secondaryBtn,
                fontSize: UI_FONT.xs,
                padding: '1px 5px',
              }),
            ],
            { marginTop: '2px', alignItems: 'center' }
          ),
        ]
      : [];
    out.push(
      uiBox(
        [
          uiText(`Chargen ${pd.stepIndex + 1}/${chargenSteps.length}: ${step.label}`, { fontSize: UI_FONT.lead, fontWeight: '600' }),
          ...chunkRows(optBtns, 3),
          ...pageRow,
          uiRow(
            [
              uiBtn('Roll / Next', () => actions.onAdvanceChargen?.(undefined), { ...UI_THEME.primaryBtn, fontSize: UI_FONT.md, padding: '2px 6px' }),
              uiBtn('Auto-Finish', () => actions.onFinishChargen?.(), { ...UI_THEME.accentBtn, fontSize: UI_FONT.md, padding: '2px 6px' }),
              uiBtn('Cancel', () => actions.onCancelChargen?.(), { ...UI_THEME.dangerBtn, fontSize: UI_FONT.md, padding: '2px 6px' }),
            ],
            { marginTop: '3px' }
          ),
        ],
        UI_THEME.warnBox
      )
    );
  }

  const hasBehaviorPool = !actor.playerControlled && getBehaviorHintPool(compiled, actor).length > 0;
  const behaviorText =
    !actor.playerControlled && typeof f.aiBehaviorHint === 'string' && f.aiBehaviorHint.trim()
      ? f.aiBehaviorHint.trim()
      : '';
  if (actor.traits.length > 0 || flagSummary.length > 0 || behaviorText || hasBehaviorPool || (nameRow && namePlacement === 'profile')) {
    const detailLines: any[] = [];
    if (nameRow && namePlacement === 'profile') {
      detailLines.push(nameRow);
    }
    if (actor.traits.length > 0) {
      detailLines.push(uiText(`Traits: ${actor.traits.slice(0, 6).join(', ')}`, { fontSize: UI_FONT.base }));
    }
    for (const line of flagSummary.slice(0, 6)) {
      detailLines.push(uiText(line, { fontSize: UI_FONT.base }));
    }
    if (behaviorText) {
      detailLines.push(uiText(`AI Behavior: ${behaviorText}`, { fontSize: UI_FONT.base }));
    }
    if (hasBehaviorPool) {
      detailLines.push(
        uiRow([
          uiBtn('Reroll Behavior', () => actions.onRerollBehavior?.(), {
            ...UI_THEME.secondaryBtn,
            fontSize: UI_FONT.xs,
            padding: '2px 5px',
          }),
        ], { marginTop: '2px' })
      );
    }
    out.push(uiSection('Profile', detailLines, 'ui.sheet.profile', false));
  }

  const appearance = buildCharacterAppearance(compiled, store, { actorId: actor.id });
  if (appearance.prose || appearance.imageTags) {
    const appLines: any[] = [];
    const copyBtns: any[] = [];
    if (appearance.prose) {
      appLines.push(uiText(`Prose: ${appearance.prose}`, { fontSize: UI_FONT.md }));
      copyBtns.push(
        uiBtn('Copy Prose', () => actions.onCopyText?.(appearance.prose, 'Appearance prose'), {
          ...UI_THEME.secondaryBtn,
          fontSize: UI_FONT.xs,
          padding: '2px 5px',
          flex: '1',
        })
      );
    }
    if (appearance.imageTags) {
      appLines.push(uiText(`NAI V5: ${appearance.imageTags}`, { fontSize: UI_FONT.sm, opacity: '0.9' }));
      copyBtns.push(
        uiBtn('Copy NAI V5', () => actions.onCopyText?.(appearance.imageTags, 'NAI V5 tags'), {
          ...UI_THEME.accentBtn,
          fontSize: UI_FONT.xs,
          padding: '2px 5px',
          flex: '1',
        })
      );
    }
    if (copyBtns.length > 0) {
      appLines.push(uiRow(copyBtns, { marginTop: '3px' }));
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
            fontSize: UI_FONT.xs,
            padding: '2px 4px',
            flex: '1',
          }
        )
      );
      rcNodes.push(uiText('Role', { fontSize: UI_FONT.sm, fontWeight: '600' }), ...chunkRows(roleBtns, 3));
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
            fontSize: UI_FONT.xs,
            padding: '2px 4px',
            flex: '1',
          }
        )
      );
      const clsLabel = compiled.manifest.roles?.[actor.role]?.archetypeLabel || compiled.manifest.collections?.archetypes?.label || 'Class';
      rcNodes.push(uiText(clsLabel, { fontSize: UI_FONT.sm, fontWeight: '600', marginTop: '2px' }), ...chunkRows(clsBtns, 3));
    }
    out.push(uiSection('Role & Class', rcNodes, 'ui.sheet.roleClass', true));
  }

  const classFeatures = getActorClassFeatures(compiled, actor);
  if (classFeatures.length > 0) {
    out.push(
      uiSection(
        'Features',
        classFeatures.slice(0, 6).map((feat) => uiText(`• ${feat.label} (Lv.${feat.level})`, { fontSize: UI_FONT.base })),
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
        skills.map((s) => uiText(`${s.label}: ${computeSkillMod(compiled, store, actor.id, s.key)}`, { fontSize: UI_FONT.body })),
        'ui.sheet.skills',
        true
      )
    );
  }

  if (view.inSceneRelations.length > 0) {
    out.push(
      uiSection(
        'Relationships (inScene)',
        view.inSceneRelations.slice(0, 6).map((r) => uiText(`• ${r.text}`, { fontSize: UI_FONT.body })),
        'ui.sheet.rels',
        true
      )
    );
  }

  return out;
}
