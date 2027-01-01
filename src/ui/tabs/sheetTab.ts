import type { CompiledRuleset, StoreState } from '../../core/types.ts';
import {
  getActorGeneratorRoles,
  getAppearancePoolLabel,
  getAppearancePoolOptions,
  getApplicableAppearancePools,
  getAxisOptions,
  getEditableAxes,
  getExactAgeConfig,
  isDraftAdultAppearanceAllowed,
  isExactAgeEnabledForRole,
  parseDraftAge,
  resolveAgeAndSizeFromSpecies,
} from '../../engine/actorGenerator.ts';
import { getActorUnlockedAchievements } from '../../engine/achievements.ts';
import { getChargenStepOptions } from '../../engine/chargen.ts';
import { computeSkillMod } from '../../engine/tracksSocial.ts';
import { resolveSettingsMap } from '../../engine/settings.ts';
import { evalExpr } from '../../expr/evaluator.ts';
import { formatEffectSummary, getPowerDef, getTraitDef } from '../../manifest/itemEffects.ts';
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

function renderActorStudioModal(
  compiled: CompiledRuleset,
  draft: any,
  actions: Record<string, any>
): any {
  const mode = draft.mode || 'pick_mode';
  const presets = compiled.manifest.actorGenerator?.presets || [];
  const roles = getActorGeneratorRoles(compiled);
  const aiEnabled = compiled.manifest.actorGenerator?.aiDraftEnabled !== false;

  const showStudioLevel = compiled.manifest.progression?.mode === 'xp_levels' || Boolean(compiled.manifest.actorGenerator?.levelScaling);
  const studioLvlLabel = compiled.manifest.progression?.levelLabel || 'Lv.';
  const studioClsLabel = compiled.manifest.roles?.[draft.role]?.archetypeLabel || compiled.manifest.collections?.archetypes?.label || 'Class';
  const studioImgLabel = compiled.manifest.appearanceConfig?.imageTagsLabel || 'Tags';
  if (mode === 'npc_builder') {
    const allowedClasses = getClassesForRole(compiled, draft.role);
    const axes = getEditableAxes(compiled, draft.role, draft.axisValues);
    const useExactAge = isExactAgeEnabledForRole(compiled, draft.role);
    const exactAgeCfg = getExactAgeConfig(compiled);
    const defaultAge = exactAgeCfg.defaultAge;
    const resolvedAge = useExactAge
      ? resolveAgeAndSizeFromSpecies(compiled, {
          role: draft.role,
          age: parseDraftAge(draft, defaultAge),
          speciesKey: draft.axisValues?.[exactAgeCfg.speciesAxisKey],
        })
      : null;

    const allowAdultAppearance = isDraftAdultAppearanceAllowed(compiled, draft, resolvedAge?.ageCurveKey);
    const allPools = getApplicableAppearancePools(compiled, draft.role, { includeAdultOnly: allowAdultAppearance });
    const visiblePools = allPools.filter((p) => !p.adultOnly);
    const adultPools = allPools.filter((p) => p.adultOnly);
    const hasAppearanceTab = allPools.length > 0;
    const activeBuilderTab = hasAppearanceTab && draft.builderTab === 'appearance' ? 'appearance' : 'core';
    const poolSlotSet = new Set<string>(allPools.map((p) => p.slot));
    const appSelections: Record<string, string> = draft.appearanceSelections || {};
    let pinnedCount = 0;
    for (const [slot, val] of Object.entries(appSelections)) {
      if (poolSlotSet.has(slot) && val && val !== 'random') pinnedCount++;
    }
    if (String(draft.customAppearance || '').trim()) pinnedCount++;

    const subTabRow = hasAppearanceTab
      ? [
          uiRow([
            uiBtn('Core', () => actions.onActorGenBuilderTab?.('core'), {
              ...(activeBuilderTab === 'core' ? UI_THEME.accentBtn : UI_THEME.secondaryBtn),
              fontSize: UI_FONT.xs,
              padding: '2px 5px',
              flex: '1',
            }),
            uiBtn(`Appearance${pinnedCount > 0 ? ` (${pinnedCount})` : ''}`, () => actions.onActorGenBuilderTab?.('appearance'), {
              ...(activeBuilderTab === 'appearance' ? UI_THEME.accentBtn : UI_THEME.secondaryBtn),
              fontSize: UI_FONT.xs,
              padding: '2px 5px',
              flex: '1',
            }),
          ], { marginTop: '3px', marginBottom: '2px' }),
        ]
      : [];

    if (activeBuilderTab === 'appearance') {
      const makePoolBtn = (pool: any) => {
        const opts = getAppearancePoolOptions(compiled, pool, draft.axisValues);
        const selKey = appSelections[pool.slot] || 'random';
        const cur = opts.find((o) => o.key === selKey) || opts[0];
        const isPinned = cur && cur.key !== 'random';
        const label = getAppearancePoolLabel(compiled, pool, draft.axisValues);
        return uiBtn(`${label}: ${(cur?.label || 'Random').slice(0, 11)} ▸`, () => actions.onActorGenCycleAppearance?.(pool.slot), {
          ...(isPinned ? UI_THEME.primaryBtn : UI_THEME.secondaryBtn),
          fontSize: UI_FONT.xs,
          padding: '2px 4px',
          flex: '1',
        });
      };
      const visibleBtns = visiblePools.map(makePoolBtn);
      const adultBtns = adultPools.map(makePoolBtn);
      return uiBox([
        uiText('Actor Studio — Character Builder', { fontSize: UI_FONT.lead, fontWeight: '600' }),
        ...subTabRow,
        ...(visibleBtns.length > 0
          ? [
              uiText('Visible Traits (default: Random):', { fontSize: UI_FONT.xxs, opacity: '0.85', marginTop: '2px' }),
              ...chunkRows(visibleBtns, 2),
            ]
          : []),
        ...(adultBtns.length > 0
          ? [
              uiText('Base Anatomy (Adult, occluded when clothed):', { fontSize: UI_FONT.xxs, opacity: '0.85', marginTop: '3px' }),
              ...chunkRows(adultBtns, 2),
            ]
          : []),
        uiRow([
          {
            type: 'textInput',
            placeholder: draft.customAppearance || 'Extra look detail (optional)...',
            style: { flex: '1', fontSize: UI_FONT.xs },
            onChange: (v: string) => actions.onActorGenInput?.('customAppearance', v),
          },
        ], { marginTop: '3px' }),
        uiRow([
          uiBtn('Roll Looks', () => actions.onActorGenRollAppearance?.(), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xs, padding: '2px 5px', flex: '1' }),
          uiBtn('All Random', () => actions.onActorGenResetAppearance?.(), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xs, padding: '2px 5px', flex: '1' }),
        ], { marginTop: '3px' }),
        uiRow([
          uiBtn('Preview', () => actions.onActorGenPreview?.(), { ...UI_THEME.accentBtn, fontSize: UI_FONT.sm, padding: '2px 6px', flex: '1' }),
          uiBtn('Back', () => actions.onActorGenMode?.('pick_mode'), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.sm, padding: '2px 5px' }),
        ], { marginTop: '3px' }),
      ], UI_THEME.warnBox);
    }

    const axisBtns = axes.slice(0, 6).map((ax) => {
      const opts = getAxisOptions(compiled, ax, draft.axisValues);
      const cur = opts.find((o) => o.key === draft.axisValues?.[ax.key]) || opts[0];
      return uiBtn(`${ax.label}: ${(cur?.label || '—').slice(0, 11)} ▸`, () => actions.onActorGenCycleAxis?.(ax.key), {
        ...UI_THEME.secondaryBtn,
        fontSize: UI_FONT.xs,
        padding: '2px 4px',
        flex: '1',
      });
    });
    const clsObj = allowedClasses.find((c) => c.key === draft.archetype || c.label === draft.archetype);
    const clsLabel = draft.archetype === 'random' ? 'Random' : clsObj?.label || 'None';

    return uiBox([
      uiText('Actor Studio — Character Builder', { fontSize: UI_FONT.lead, fontWeight: '600' }),
      ...subTabRow,
      uiRow([
        {
          type: 'textInput',
          placeholder: draft.name || 'Name (blank = random)',
          style: { flex: '1', fontSize: UI_FONT.sm },
          onChange: (v: string) => actions.onActorGenInput?.('name', v),
        },
      ], { marginTop: '3px' }),
      uiRow([
        uiBtn(`Role: ${getRoleLabel(compiled, draft.role)} ▸`, () => actions.onActorGenCycleRole?.(), {
          ...UI_THEME.primaryBtn,
          fontSize: UI_FONT.xs,
          padding: '2px 5px',
          flex: '1',
        }),
        uiBtn(draft.playerControlled ? 'PC ✓' : 'AI', () => actions.onActorGenTogglePc?.(), {
          ...(draft.playerControlled ? UI_THEME.accentBtn : UI_THEME.secondaryBtn),
          fontSize: UI_FONT.xs,
          padding: '2px 6px',
        }),
      ], { marginTop: '2px' }),
      ...(showStudioLevel
        ? [
            uiRow([
              uiBtn('-5', () => actions.onActorGenLevel?.(-5), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xs, padding: '1px 5px' }),
              uiBtn('-1', () => actions.onActorGenLevel?.(-1), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xs, padding: '1px 5px' }),
              uiText(`${studioLvlLabel}${draft.level || 1}`, { fontSize: UI_FONT.sm, fontWeight: '600', textAlign: 'center', flex: '1' }),
              uiBtn('+1', () => actions.onActorGenLevel?.(1), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xs, padding: '1px 5px' }),
              uiBtn('+5', () => actions.onActorGenLevel?.(5), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xs, padding: '1px 5px' }),
            ], { marginTop: '2px', alignItems: 'center' }),
          ]
        : []),
      ...(useExactAge && resolvedAge
        ? [
            uiRow([
              uiText('Age:', { fontSize: UI_FONT.xs, fontWeight: '600', marginRight: '3px' }),
              {
                type: 'textInput',
                placeholder: String(resolvedAge.age ?? defaultAge),
                style: { width: '54px', fontSize: UI_FONT.xs },
                onChange: (v: string) => actions.onActorGenInput?.('age', v),
              },
              uiBtn('-5', () => actions.onActorGenAge?.(-5), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xs, padding: '1px 4px' }),
              uiBtn('-1', () => actions.onActorGenAge?.(-1), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xs, padding: '1px 4px' }),
              uiBtn('+1', () => actions.onActorGenAge?.(1), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xs, padding: '1px 4px' }),
              uiBtn('+5', () => actions.onActorGenAge?.(5), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xs, padding: '1px 4px' }),
            ], { marginTop: '2px', alignItems: 'center' }),
            uiText(
              `Age ${resolvedAge.age} · ${resolvedAge.ageCurveLabel || 'Adult'} · Size: ${resolvedAge.sizeLabel || 'Medium'}`,
              { fontSize: UI_FONT.xxs, opacity: '0.85', marginTop: '1px' }
            ),
          ]
        : []),
      ...(allowedClasses.length > 0
        ? [
            uiRow([
              uiBtn(`${studioClsLabel}: ${clsLabel.slice(0, 14)} ▸`, () => actions.onActorGenCycleArchetype?.(), {
                ...UI_THEME.secondaryBtn,
                fontSize: UI_FONT.xs,
                padding: '2px 5px',
                flex: '1',
              }),
            ], { marginTop: '2px' }),
          ]
        : []),
      ...chunkRows(axisBtns, 2),
      uiRow([
        uiBtn('Randomize', () => actions.onActorGenRandomize?.(), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.sm, padding: '2px 5px' }),
        uiBtn('Preview', () => actions.onActorGenPreview?.(), { ...UI_THEME.accentBtn, fontSize: UI_FONT.sm, padding: '2px 6px', flex: '1' }),
        uiBtn('Back', () => actions.onActorGenMode?.('pick_mode'), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.sm, padding: '2px 5px' }),
      ], { marginTop: '4px' }),
    ], UI_THEME.warnBox);
  }

  if (mode === 'ai') {
    return uiBox([
      uiText('Actor Studio — AI Draft / Extract', { fontSize: UI_FONT.lead, fontWeight: '600' }),
      uiRow([
        uiBtn(`Role: ${getRoleLabel(compiled, draft.role)} ▸`, () => actions.onActorGenCycleRole?.(), {
          ...UI_THEME.primaryBtn,
          fontSize: UI_FONT.xs,
          padding: '2px 5px',
          flex: '1',
        }),
        ...(showStudioLevel
          ? [
              uiBtn('-1', () => actions.onActorGenLevel?.(-1), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xs, padding: '1px 5px' }),
              uiText(`${studioLvlLabel}${draft.level || 1}`, { fontSize: UI_FONT.xs, padding: '0 4px' }),
              uiBtn('+1', () => actions.onActorGenLevel?.(1), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xs, padding: '1px 5px' }),
            ]
          : []),
      ], { marginTop: '3px', alignItems: 'center' }),
      uiRow([
        {
          type: 'textInput',
          placeholder: draft.concept || 'Describe character or NPC concept...',
          style: { flex: '1', fontSize: UI_FONT.sm },
          onChange: (v: string) => actions.onActorGenInput?.('concept', v),
        },
      ], { marginTop: '3px' }),
      ...(draft.error ? [uiText(draft.error, { fontSize: UI_FONT.xs, color: '#ff8a8a', marginTop: '2px' })] : []),
      uiRow([
        uiBtn('Generate AI', () => actions.onActorGenAiDraft?.(), { ...UI_THEME.accentBtn, fontSize: UI_FONT.sm, padding: '2px 6px', flex: '1' }),
        uiBtn('From Story', () => actions.onActorGenExtractStory?.(), { ...UI_THEME.primaryBtn, fontSize: UI_FONT.sm, padding: '2px 6px' }),
        uiBtn('Back', () => actions.onActorGenMode?.('pick_mode'), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.sm, padding: '2px 5px' }),
      ], { marginTop: '4px' }),
    ], UI_THEME.warnBox);
  }

  if (mode === 'preview' && draft.preview) {
    const p = draft.preview;
    return uiBox([
      uiText(`Preview: ${p.name} (${p.roleLabel}${p.archetype ? ` · ${p.archetype}` : ''}${showStudioLevel ? ` · ${studioLvlLabel}${p.level}` : ''})`, {
        fontSize: UI_FONT.lead,
        fontWeight: '600',
      }),
      ...(p.axisSummary.length > 0 ? [uiText(p.axisSummary.join(' · '), { fontSize: UI_FONT.xs, opacity: '0.9' })] : []),
      uiText(p.attrLine, { fontSize: UI_FONT.sm, marginTop: '2px' }),
      ...(p.poolLine ? [uiText(p.poolLine, { fontSize: UI_FONT.xs })] : []),
      ...(p.derivedLine ? [uiText(`Mods: ${p.derivedLine}`, { fontSize: UI_FONT.xs, opacity: '0.9' })] : []),
      ...(p.traitsLine ? [uiText(`Traits: ${p.traitsLine}`, { fontSize: UI_FONT.xs, opacity: '0.9' })] : []),
      ...(p.skillLine ? [uiText(`Skills: ${p.skillLine}`, { fontSize: UI_FONT.xs, opacity: '0.9' })] : []),
      ...(p.gearLine ? [uiText(`Gear: ${p.gearLine}`, { fontSize: UI_FONT.xs, opacity: '0.9' })] : []),
      ...(p.prose ? [uiText(`Look: ${p.prose}`, { fontSize: UI_FONT.xs, opacity: '0.9' })] : []),
      ...(p.imageTags ? [uiText(`${studioImgLabel}: ${p.imageTags}`, { fontSize: UI_FONT.xxs, opacity: '0.8' })] : []),
      ...(p.behaviorHint ? [uiText(`AI: ${p.behaviorHint}`, { fontSize: UI_FONT.xs, opacity: '0.88' })] : []),
      uiRow([
        uiBtn('Create & Switch', () => actions.onActorGenCommit?.(true), { ...UI_THEME.accentBtn, fontSize: UI_FONT.sm, padding: '2px 5px', flex: '1' }),
        uiBtn('Create Bg', () => actions.onActorGenCommit?.(false), { ...UI_THEME.primaryBtn, fontSize: UI_FONT.sm, padding: '2px 5px' }),
      ], { marginTop: '4px' }),
      uiRow([
        uiBtn('Reroll', () => actions.onActorGenPreview?.(), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xs, padding: '2px 5px' }),
        uiBtn('Edit', () => actions.onActorGenMode?.('npc_builder'), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xs, padding: '2px 5px' }),
        uiBtn('Cancel', () => actions.onActorGenCancel?.(), { ...UI_THEME.dangerBtn, fontSize: UI_FONT.xs, padding: '2px 5px' }),
      ], { marginTop: '2px' }),
    ], UI_THEME.warnBox);
  }

  // pick_mode landing
  const presetBtns = presets.length > 0
    ? presets.slice(0, 6).map((p) =>
        uiBtn(p.label.slice(0, 18), () => actions.onActorGenPreset?.(p.id), {
          ...UI_THEME.secondaryBtn,
          fontSize: UI_FONT.xs,
          padding: '2px 4px',
          flex: '1',
        })
      )
    : roles.slice(0, 4).map((rk) =>
        uiBtn(`+ ${getRoleLabel(compiled, rk)}`, () => actions.onActorGenQuickRole?.(rk), {
          ...UI_THEME.secondaryBtn,
          fontSize: UI_FONT.xs,
          padding: '2px 4px',
          flex: '1',
        })
      );

  const hasChargen = (compiled.manifest.chargen?.length || 0) > 0;
  return uiBox([
    uiText('Actor Studio — Create Character / NPC', { fontSize: UI_FONT.lead, fontWeight: '600' }),
    uiRow([
      ...(hasChargen
        ? [uiBtn('Guided Wizard', () => actions.onStartChargen?.(), { ...UI_THEME.primaryBtn, fontSize: UI_FONT.sm, padding: '2px 5px', flex: '1' })]
        : []),
      uiBtn('Build Character', () => actions.onActorGenMode?.('npc_builder'), { ...UI_THEME.accentBtn, fontSize: UI_FONT.sm, padding: '2px 5px', flex: '1' }),
    ], { marginTop: '3px' }),
    ...(aiEnabled
      ? [
          uiRow([
            uiBtn('AI Concept', () => actions.onActorGenMode?.('ai'), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.sm, padding: '2px 5px', flex: '1' }),
            uiBtn('From Story', () => actions.onActorGenExtractStory?.(), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.sm, padding: '2px 5px', flex: '1' }),
          ], { marginTop: '2px' }),
        ]
      : []),
    ...(presetBtns.length > 0
      ? [
          uiText(presets.length > 0 ? 'Quick Presets:' : 'Quick Add by Role:', { fontSize: UI_FONT.xs, opacity: '0.85', marginTop: '3px' }),
          ...chunkRows(presetBtns, 2),
        ]
      : []),
    uiRow([
      uiBtn('Cancel', () => actions.onActorGenCancel?.(), { ...UI_THEME.dangerBtn, fontSize: UI_FONT.xs, padding: '2px 6px', flex: '1' }),
    ], { marginTop: '3px' }),
  ], UI_THEME.warnBox);
}

export function renderSheetTab(compiled: CompiledRuleset, store: StoreState, actions: Record<string, any> = {}): any[] {
  if (store.ui.pendingDecision?.kind === 'actor_gen') {
    return [renderActorStudioModal(compiled, store.ui.pendingDecision.draft || {}, actions)];
  }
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
  const chargenBtns: any[] = [
    uiRow(
      [
        uiBtn('+ Actor Studio', () => actions.onAddActor?.(), { ...UI_THEME.accentBtn, fontSize: UI_FONT.base, padding: '2px 6px' }),
        pcToggleBtn,
      ],
      { marginTop: '3px' }
    ),
  ];

  const flagSummary: string[] = [];
  const f = actor.flags || {};
  const profileFields = getEffectiveProfileFields(compiled, actor);
  if (Array.isArray(profileFields) && profileFields.length > 0) {
    for (const pf of profileFields) {
      const val = f[pf.key];
      if (val === undefined || val === '' || (Array.isArray(val) && val.length === 0)) continue;
      flagSummary.push(`${pf.label}: ${formatProfileFieldVal(val, pf.itemLabels)}`);
    }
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
        settings: resolveSettingsMap(compiled, store),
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
  const hudDerived = (compiled.manifest.derivedStats || [])
    .filter((d) => d.showInHud && computed.derived[d.key] !== undefined)
    .slice(0, 5)
    .map((d) => `${d.label} ${computed.derived[d.key]}`);
  const shieldLabelMap = new Map<string, string>();
  for (const it of Object.values(compiled.manifest.items || {})) {
    if (it.shieldPool?.key && it.shieldPool.label) shieldLabelMap.set(it.shieldPool.key, it.shieldPool.label);
  }
  for (const ax of compiled.manifest.actorGenerator?.axes || []) {
    if (ax.effects?.shieldPool?.label) {
      shieldLabelMap.set(ax.effects.shieldPool.key || 'ward', ax.effects.shieldPool.label);
    }
  }
  const shieldLine = Object.entries(actor.shields || {})
    .filter(([, s]) => s && s.max > 0)
    .map(([k, s]) => `${shieldLabelMap.get(k) || (k.charAt(0).toUpperCase() + k.slice(1))}: ${s.cur}/${s.max}`)
    .join(' · ');
  out.push(
    uiBox([
      uiText(headerParts.join(' · '), { fontSize: UI_FONT.sub, fontWeight: '600' }),
      ...(archLine ? [uiText(archLine, { fontSize: UI_FONT.body, opacity: '0.9' })] : []),
      ...(nameRow && namePlacement === 'header' ? [nameRow] : []),
      ...attrLines,
      ...(hudDerived.length > 0 ? [uiText(hudDerived.join(' · '), { fontSize: UI_FONT.xs, opacity: '0.9', marginTop: '2px' })] : []),
      ...(shieldLine ? [uiText(shieldLine, { fontSize: UI_FONT.xs, fontWeight: '600', marginTop: '1px' })] : []),
      ...(nameRow && namePlacement === 'after_stats' ? [nameRow] : []),
      ...chargenBtns,
    ])
  );

  if (
    compiled.id !== 'unloaded' &&
    compiled.manifest.storyStart?.enabled !== false &&
    !store.story?.started &&
    !store.story?.dismissed &&
    !store.ui.pendingDecision &&
    (actor.flags?.chargenComplete || (compiled.manifest.chargen?.length || 0) === 0)
  ) {
    out.push(
      uiBox(
        [
          uiRow(
            [
              uiText('Character ready! Start your story →', { fontSize: UI_FONT.xs, flex: '1', fontWeight: '600' }),
              uiBtn('Start Story', () => actions.onOpenStoryStart?.(), {
                ...UI_THEME.primaryBtn,
                fontSize: UI_FONT.xs,
                padding: '2px 6px',
              }),
            ],
            { alignItems: 'center' }
          ),
        ],
        UI_THEME.warnBox
      )
    );
  }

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
  if (flagSummary.length > 0 || behaviorText || hasBehaviorPool || (nameRow && namePlacement === 'profile')) {
    const detailLines: any[] = [];
    if (nameRow && namePlacement === 'profile') {
      detailLines.push(nameRow);
    }
    for (const line of flagSummary.slice(0, 10)) {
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

  const sheetEvalCtx = {
    actor,
    self: actor,
    attr: computed.attr,
    mod: computed.mod,
    derived: computed.derived,
    res: actor.res,
    resMax: actor.resMax,
    cond: actor.conditions,
    flags: actor.flags || {},
    stage: store.stage,
    world: store.world,
    settings: resolveSettingsMap(compiled, store),
  };

  const seenTraitKeys = new Set<string>();
  const traitEntries: Array<{ name: string; line: string }> = [];
  for (const rawTrait of actor.traits || []) {
    const raw = String(rawTrait || '').trim();
    if (!raw) continue;
    const pDef = getPowerDef(compiled, raw);
    const tDef = getTraitDef(compiled, raw);
    const name = pDef?.name || tDef?.name || raw;
    const norm = name.toLowerCase();
    const rawNorm = raw.toLowerCase();
    if (seenTraitKeys.has(norm) || seenTraitKeys.has(rawNorm)) continue;
    seenTraitKeys.add(norm);
    seenTraitKeys.add(rawNorm);
    if (pDef?.key) seenTraitKeys.add(pDef.key.toLowerCase());
    if (tDef?.key) seenTraitKeys.add(tDef.key.toLowerCase());
    const effect = formatEffectSummary(compiled, pDef, tDef);
    traitEntries.push({ name, line: effect ? `• ${name} — ${effect}` : `• ${name}` });
  }
  if (traitEntries.length > 0) {
    const rows = traitEntries.slice(0, 6).map((e) => uiText(e.line, { fontSize: UI_FONT.base }));
    if (traitEntries.length > 6) {
      rows.push(
        uiText(`+${traitEntries.length - 6} more: ${traitEntries.slice(6).map((e) => e.name).join(', ')}`, {
          fontSize: UI_FONT.xs,
          opacity: '0.8',
        })
      );
    }
    out.push(uiSection(`Traits (${traitEntries.length})`, rows, 'ui.sheet.traits', false));
  }

  const seenFeatureKeys = new Set<string>();
  const featureEntries: Array<{ name: string; line: string }> = [];
  const lvlLabel = compiled.manifest.progression?.levelLabel || 'Lv.';
  for (const feat of getActorClassFeatures(compiled, actor)) {
    const pDef = getPowerDef(compiled, feat.key) || getPowerDef(compiled, feat.label);
    const effect = formatEffectSummary(compiled, pDef, undefined, feat.summary);
    const lvlTag = `${lvlLabel}${feat.level}`;
    seenFeatureKeys.add(feat.key.toLowerCase());
    seenFeatureKeys.add(feat.label.toLowerCase());
    if (pDef?.key) seenFeatureKeys.add(pDef.key.toLowerCase());
    if (pDef?.name) seenFeatureKeys.add(pDef.name.toLowerCase());
    featureEntries.push({
      name: feat.label,
      line: effect ? `• ${feat.label} (${lvlTag}) — ${effect}` : `• ${feat.label} (${lvlTag})`,
    });
  }
  const rawPowers = actor.flags?.powers;
  const powerList = Array.isArray(rawPowers)
    ? rawPowers
    : typeof rawPowers === 'string' && rawPowers.trim()
      ? [rawPowers.trim()]
      : [];
  for (const rawPower of powerList) {
    const raw = String(rawPower || '').trim();
    if (!raw) continue;
    const pDef = getPowerDef(compiled, raw);
    const name = pDef?.name || raw;
    const rawNorm = raw.toLowerCase();
    const nameNorm = name.toLowerCase();
    const keyNorm = pDef?.key?.toLowerCase();
    if (
      seenTraitKeys.has(rawNorm) ||
      seenTraitKeys.has(nameNorm) ||
      (keyNorm && seenTraitKeys.has(keyNorm)) ||
      seenFeatureKeys.has(rawNorm) ||
      seenFeatureKeys.has(nameNorm) ||
      (keyNorm && seenFeatureKeys.has(keyNorm))
    ) {
      continue;
    }
    seenFeatureKeys.add(rawNorm);
    seenFeatureKeys.add(nameNorm);
    if (keyNorm) seenFeatureKeys.add(keyNorm);
    const isInactive = Boolean(pDef?.disabledWhen && evalExpr(pDef.disabledWhen, sheetEvalCtx).value);
    const inactiveTag = isInactive ? ' (inactive)' : '';
    const effect = formatEffectSummary(compiled, pDef);
    featureEntries.push({
      name,
      line: effect ? `• ${name}${inactiveTag} — ${effect}` : `• ${name}${inactiveTag}`,
    });
  }
  if (featureEntries.length > 0) {
    const rows = featureEntries.slice(0, 6).map((e) => uiText(e.line, { fontSize: UI_FONT.base }));
    if (featureEntries.length > 6) {
      rows.push(
        uiText(`+${featureEntries.length - 6} more: ${featureEntries.slice(6).map((e) => e.name).join(', ')}`, {
          fontSize: UI_FONT.xs,
          opacity: '0.8',
        })
      );
    }
    out.push(uiSection(`Features (${featureEntries.length})`, rows, 'ui.sheet.features', false));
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

  const allSkills = Object.values(compiled.manifest.skills?.skills || {}).map((s) => ({
    key: s.key,
    label: s.label,
    mod: computeSkillMod(compiled, store, actor.id, s.key),
    pts: actor.skillState?.[s.key]?.pts ?? 0,
  }));
  if (allSkills.length > 0) {
    const skillsCfg = compiled.manifest.ui?.sheet?.skills;
    const topCount = Math.max(1, Math.trunc(skillsCfg?.topCount ?? (skillsCfg ? 3 : 6)));
    const sortByMod = skillsCfg?.sortByMod ?? Boolean(skillsCfg);
    if (sortByMod) {
      allSkills.sort((a, b) => b.mod - a.mod || b.pts - a.pts || a.label.localeCompare(b.label));
    }
    const allowExpandAll = (skillsCfg?.allowExpandAll ?? Boolean(skillsCfg)) && allSkills.length > topCount;
    const isExpanded = allowExpandAll && Boolean(store.ui?.sheetSkillsExpanded);
    const fmtMod = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
    const skillRows: any[] = [];
    if (isExpanded) {
      skillRows.push(
        uiText(allSkills.map((s) => `${s.label} ${fmtMod(s.mod)}`).join(' · '), { fontSize: UI_FONT.sm })
      );
      skillRows.push(
        uiRow(
          [
            uiBtn(skillsCfg?.collapseLabel || `Top ${topCount} Skills`, () => actions.onToggleSheetSkills?.(), {
              ...UI_THEME.secondaryBtn,
              fontSize: UI_FONT.xs,
              padding: '2px 5px',
            }),
          ],
          { marginTop: '3px' }
        )
      );
    } else {
      for (const s of allSkills.slice(0, topCount)) {
        skillRows.push(uiText(`${s.label}: ${fmtMod(s.mod)}`, { fontSize: UI_FONT.body }));
      }
      if (allowExpandAll) {
        skillRows.push(
          uiRow(
            [
              uiBtn(
                skillsCfg?.expandLabel || `Show All Skills (${allSkills.length})`,
                () => actions.onToggleSheetSkills?.(),
                {
                  ...UI_THEME.secondaryBtn,
                  fontSize: UI_FONT.xs,
                  padding: '2px 5px',
                }
              ),
            ],
            { marginTop: '3px' }
          )
        );
      }
    }
    const skillsTitle = allowExpandAll
      ? (isExpanded ? `Skills (${allSkills.length})` : `Skills (Top ${topCount}/${allSkills.length})`)
      : 'Skills';
    out.push(uiSection(skillsTitle, skillRows, 'ui.sheet.skills', true));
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

  const allActors = Object.values(store.actors);
  const showRosterLevel = compiled.manifest.progression?.mode === 'xp_levels';
  const rosterLvlLabel = compiled.manifest.progression?.levelLabel || 'Lv.';
  if (allActors.length > 0) {
    const rosterRows = allActors.slice(0, 6).map((a) =>
      uiRow([
        uiText(`${a.name.slice(0, 12)} (${getRoleLabel(compiled, a.role)}${showRosterLevel ? ` ${rosterLvlLabel}${a.level}` : ''})`, {
          fontSize: UI_FONT.xs,
          flex: '1',
        }),
        uiBtn((a.faction || 'neutral')[0].toUpperCase(), () => actions.onCycleActorFaction?.(a.id), {
          ...(a.faction === 'hostile' ? UI_THEME.dangerBtn : a.faction === 'party' ? UI_THEME.accentBtn : UI_THEME.secondaryBtn),
          fontSize: UI_FONT.xxs,
          padding: '1px 4px',
        }),
        uiBtn(a.inScene ? 'In' : 'Off', () => actions.onToggleActorInScene?.(a.id), {
          ...(a.inScene ? UI_THEME.primaryBtn : UI_THEME.secondaryBtn),
          fontSize: UI_FONT.xxs,
          padding: '1px 4px',
        }),
        uiBtn('Go', () => actions.onSwitchActor?.(a.id), {
          ...(a.id === store.activeActorId ? UI_THEME.accentBtn : UI_THEME.secondaryBtn),
          fontSize: UI_FONT.xxs,
          padding: '1px 4px',
        }),
        uiBtn('✕', () => actions.onRequestRemoveActor?.(a.id), {
          ...UI_THEME.dangerBtn,
          ...(store.ui.pendingDeleteActorId === a.id ? { backgroundColor: 'bg2', fontWeight: '600' } : {}),
          fontSize: UI_FONT.xxs,
          padding: '1px 4px',
        }),
      ], { alignItems: 'center', marginBottom: '2px' })
    );
    const delTarget = store.ui.pendingDeleteActorId ? store.actors[store.ui.pendingDeleteActorId] : undefined;
    if (delTarget) {
      rosterRows.push(
        uiRow(
          [
            uiText(`Delete ${delTarget.name.slice(0, 14)}?`, { fontSize: UI_FONT.xs, flex: '1', fontWeight: '600' }),
            uiBtn('Confirm', () => actions.onRemoveActor?.(delTarget.id), {
              ...UI_THEME.dangerBtn,
              fontSize: UI_FONT.xxs,
              padding: '1px 5px',
            }),
            uiBtn('Cancel', () => actions.onCancelRemoveActor?.(), {
              ...UI_THEME.secondaryBtn,
              fontSize: UI_FONT.xxs,
              padding: '1px 5px',
            }),
          ],
          { alignItems: 'center', marginTop: '2px' }
        )
      );
    }
    if (allActors.length > 6) {
      rosterRows.push(uiText(`+${allActors.length - 6} more (use /actor switch or /actor remove)`, { fontSize: UI_FONT.xxs, opacity: '0.8' }));
    }
    out.push(uiSection(`Cast Roster (${allActors.length})`, rosterRows, 'ui.sheet.roster', true));
  }

  return out;
}
