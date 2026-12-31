import type { CompiledRuleset, StoreState } from '../../core/types.ts';
import { getActorUnlockedAchievements } from '../../engine/achievements.ts';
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

  // Active Chargen Wizard Card (paginated options + bounded manual numeric inputs + multi-pick)
  const pd = store.ui.pendingDecision;
  if (pd?.kind === 'chargen' && pd.stepIndex < chargenSteps.length) {
    const step = chargenSteps[pd.stepIndex];
    const prompt = getChargenStepOptions(compiled, store, pd.actorId, step);
    const pageSize = Math.max(3, Math.min(12, compiled.manifest.ui?.nodeBudget?.wizardPageSize ?? 6));
    const totalOpts = prompt.options.length;
    const totalPages = Math.max(1, Math.ceil(totalOpts / pageSize));
    const curPage = Math.max(0, Math.min(Number(pd.optionPage) || 0, totalPages - 1));
    const pageOpts = prompt.options.slice(curPage * pageSize, (curPage + 1) * pageSize);
    const optBtns = pageOpts.map((opt) => {
      const btnLbl = opt.hasSubtable
        ? `${opt.label.slice(0, 16)} ▸`
        : opt.label.slice(0, 18);
      return uiBtn(
        btnLbl,
        () => actions.onAdvanceChargen?.(opt.value),
        { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.sm, padding: '2px 4px', marginRight: '2px' }
      );
    });
    const subCrumb = prompt.activeSubtable ? ` → ${prompt.activeSubtable.parentLabel}` : '';
    const headerTitle =
      prompt.pickCount > 1
        ? `Chargen ${pd.stepIndex + 1}/${chargenSteps.length}: ${step.label}${subCrumb} — ${prompt.pickLabel} (${prompt.picks.length + 1}/${prompt.pickCount})`
        : `Chargen ${pd.stepIndex + 1}/${chargenSteps.length}: ${step.label}${subCrumb}`;
    const pickedSummary =
      prompt.picks.length > 0
        ? [
            uiText(
              `Picked: ${prompt.picks
                .map((val, idx) => `${prompt.pickLabels[idx] || `#${idx + 1}`}: ${String(val)}`)
                .join(' · ')}`,
              { fontSize: UI_FONT.xs, opacity: '0.9', marginTop: '1px' }
            ),
          ]
        : [];
    const manualRows: any[] = [];
    if (prompt.manualFields.length === 1) {
      const f = prompt.manualFields[0];
      if (f.expr) {
        manualRows.push(uiText(`Dice: ${f.expr} (${f.min}-${f.max})`, { fontSize: UI_FONT.xs, opacity: '0.85', marginTop: '2px' }));
      }
      manualRows.push(
        uiRow(
          [
            uiText(`${f.label} (${f.min}-${f.max})`, { fontSize: UI_FONT.xs, marginRight: '4px' }),
            {
              type: 'textInput',
              placeholder: f.placeholder || `${f.min}-${f.max}`,
              style: { flex: '1', fontSize: UI_FONT.sm },
              onChange: (v: string) => actions.onChargenManualInput?.(f.key, v),
            },
            uiBtn('Set', () => actions.onSubmitChargenManual?.(), {
              ...UI_THEME.accentBtn,
              fontSize: UI_FONT.sm,
              padding: '2px 6px',
            }),
          ],
          { alignItems: 'center', marginTop: '2px' }
        )
      );
    } else if (prompt.manualFields.length > 1) {
      const fields = prompt.manualFields.slice(0, 8);
      const minBound = Math.min(...fields.map((f) => f.min));
      const maxBound = Math.max(...fields.map((f) => f.max));
      manualRows.push(
        uiText(`Manual (${minBound}-${maxBound}, blank = roll):`, {
          fontSize: UI_FONT.xs,
          opacity: '0.85',
          marginTop: '3px',
        })
      );
      for (let i = 0; i < fields.length; i += 2) {
        const pair = fields.slice(i, i + 2);
        const cells: any[] = [];
        for (const f of pair) {
          cells.push(
            uiText(`${f.label} (${f.min}-${f.max})`, { fontSize: UI_FONT.xs, width: '58px' }),
            {
              type: 'textInput',
              placeholder: f.placeholder || `${f.min}-${f.max}`,
              style: { flex: '1', fontSize: UI_FONT.xs, marginRight: '3px' },
              onChange: (v: string) => actions.onChargenManualInput?.(f.key, v),
            }
          );
        }
        manualRows.push(uiRow(cells, { alignItems: 'center', marginTop: '2px' }));
      }
      manualRows.push(
        uiRow(
          [
            uiBtn('Apply Numbers', () => actions.onSubmitChargenManual?.(), {
              ...UI_THEME.accentBtn,
              fontSize: UI_FONT.sm,
              padding: '2px 6px',
              flex: '1',
            }),
          ],
          { marginTop: '3px' }
        )
      );
    }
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
    const pickCtrlBtns: any[] = [];
    if (prompt.activeSubtable) {
      pickCtrlBtns.push(
        uiBtn('◀ Back', () => actions.onChargenSubtableBack?.(), {
          ...UI_THEME.secondaryBtn,
          fontSize: UI_FONT.sm,
          padding: '2px 5px',
        })
      );
    }
    if (prompt.pickCount > 1 || prompt.activeSubtable) {
      pickCtrlBtns.push(
        uiBtn(prompt.activeSubtable ? 'Roll Subtable' : 'Roll Slot', () => actions.onRollChargenPick?.(), {
          ...UI_THEME.secondaryBtn,
          fontSize: UI_FONT.sm,
          padding: '2px 5px',
        })
      );
      if (prompt.picks.length > 0 && !prompt.activeSubtable) {
        pickCtrlBtns.push(
          uiBtn('Undo Pick', () => actions.onUndoChargenPick?.(), {
            ...UI_THEME.secondaryBtn,
            fontSize: UI_FONT.sm,
            padding: '2px 5px',
          })
        );
      }
    }
    out.push(
      uiBox(
        [
          uiText(headerTitle, { fontSize: UI_FONT.lead, fontWeight: '600' }),
          ...pickedSummary,
          ...chunkRows(optBtns, 3),
          ...pageRow,
          ...manualRows,
          ...(pickCtrlBtns.length > 0 ? [uiRow(pickCtrlBtns, { marginTop: '2px' })] : []),
          uiRow(
            [
              uiBtn(prompt.picks.length > 0 ? 'Roll Rest' : 'Roll / Next', () => actions.onAdvanceChargen?.(undefined), { ...UI_THEME.primaryBtn, fontSize: UI_FONT.md, padding: '2px 6px' }),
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
    const imgLabel = compiled.manifest.appearanceConfig?.imageTagsLabel || 'NAI V5';
    if (appearance.imageTags) {
      appLines.push(uiText(`${imgLabel}: ${appearance.imageTags}`, { fontSize: UI_FONT.sm, opacity: '0.9' }));
      copyBtns.push(
        uiBtn(`Copy ${imgLabel}`, () => actions.onCopyText?.(appearance.imageTags, `${imgLabel} tags`), {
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
    out.push(uiSection(`Appearance & ${imgLabel}`, appLines, 'ui.sheet.appearance', true));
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

  if (compiled.featureFlags?.achievements && compiled.manifest.achievements) {
    const catalog = compiled.manifest.achievements;
    const totalCount = Object.keys(catalog).length;
    if (totalCount > 0) {
      const unlocked = getActorUnlockedAchievements(store, actor.id);
      const unlockedSet = new Set(unlocked.map((u) => u.key));
      const rows: any[] = [];
      for (const u of unlocked.slice(0, 8)) {
        const countTag = (u.count || 1) > 1 ? ` ×${u.count}` : '';
        rows.push(uiText(`🏆 ${u.title}${countTag}`, { fontSize: UI_FONT.base }));
      }
      if (rows.length < 8) {
        for (const [k, def] of Object.entries(catalog)) {
          if (rows.length >= 8) break;
          if (unlockedSet.has(k) || def.hidden) continue;
          rows.push(uiText(`○ ${def.title}`, { fontSize: UI_FONT.base, opacity: '0.78' }));
        }
      }
      out.push(
        uiSection(
          `Achievements (${unlocked.length}/${totalCount})`,
          rows.length > 0 ? rows : [uiText('None unlocked yet.', { fontSize: UI_FONT.xs, opacity: '0.8' })],
          'ui.sheet.achievements',
          true
        )
      );
    }
  }

  return out;
}
