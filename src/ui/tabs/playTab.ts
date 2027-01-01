import { LIMITS } from '../../core/limits.ts';
import type { CompiledRuleset, StoreState } from '../../core/types.ts';
import { computeSlotGroupPenalties, getActiveRestraints } from '../../engine/bodyGear.ts';
import { evaluateCostumeEligibility, getCatalogCostumes, getSimpleInventory } from '../../engine/itemsFacilities.ts';
import { getActiveActorPowerDefs, getActiveStageFacilities } from '../../manifest/itemEffects.ts';
import { formatStageSummary } from '../../engine/stage.ts';
import { getAllowedTargetLists, getTargetsForList } from '../../engine/targeting.ts';
import { resolveSettingsMap } from '../../engine/settings.ts';
import {
  FREEFORM_SCENARIO_ID,
  getStoryStartReadiness,
  getStoryStartScenarioById,
  getStoryStartScenarios,
} from '../../engine/storyStart.ts';
import { getCurrentTurnInfo } from '../../engine/turns.ts';
import { evalExpr } from '../../expr/evaluator.ts';
import {
  getEffectiveAttributes,
  getEffectiveDerivedStats,
  getEffectiveResources,
} from '../../manifest/rolesClasses.ts';
import { projectStorytellerView } from '../../narrative/spoilerFirewall.ts';
import { getActorComputed } from '../../state/cache.ts';
import { uiBar, uiBox, uiBtn, uiClockPips, uiCol, uiRow, uiSection, uiText, UI_FONT, UI_THEME } from '../primitives.ts';

function chunkRows(items: any[], size: number): any[] {
  const rows: any[] = [];
  for (let i = 0; i < items.length; i += size) {
    rows.push(uiRow(items.slice(i, i + size), { marginBottom: '2px' }));
  }
  return rows;
}

function btnStyle(style?: string): Record<string, any> {
  if (style === 'primary') return UI_THEME.primaryBtn;
  if (style === 'accent') return UI_THEME.accentBtn;
  if (style === 'danger') return UI_THEME.dangerBtn;
  return UI_THEME.secondaryBtn;
}

export function renderTargetPicker(
  compiled: CompiledRuleset,
  store: StoreState,
  actions: Record<string, any> = {}
): any[] {
  const pd = store.ui.pendingDecision;
  if (!pd || pd.kind !== 'target_picker') return [];
  const caster = store.actors[pd.actorId];
  if (!caster) return [];

  const { preferredListId, lists } = getAllowedTargetLists(compiled, pd.targeting);
  const activeList = lists.find((l) => l.id === pd.activeListId) || lists.find((l) => l.id === preferredListId) || lists[0];
  const headerAction = pd.actionLabel && pd.actionLabel !== pd.defName ? ` (${pd.actionLabel})` : '';
  const listRowNodes: any[] = [];
  if (lists.length > 1) {
    const listBtns = lists.slice(0, 4).map((l) => {
      const count = getTargetsForList(compiled, store, caster.id, l.id, pd.targeting).length;
      const isAct = activeList?.id === l.id;
      return uiBtn(
        `${l.label} (${count})`,
        () => actions.onTargetPickerList?.(l.id),
        { ...(isAct ? UI_THEME.primaryBtn : UI_THEME.secondaryBtn), flex: '1', fontSize: UI_FONT.xxs, padding: '2px 3px' }
      );
    });
    listRowNodes.push(uiRow(listBtns, { marginTop: '2px', marginBottom: '2px' }));
  } else if (pd.targeting?.onlyPreferredTargets && activeList) {
    listRowNodes.push(
      uiText(`Target list: ${activeList.label} only`, { fontSize: UI_FONT.xxs, opacity: '0.85', marginTop: '1px' })
    );
  }

  const cands = activeList
    ? getTargetsForList(compiled, store, caster.id, activeList.id, pd.targeting)
    : [];
  const candNodes: any[] = cands.length > 0
    ? chunkRows(
        cands.slice(0, 6).map((a) => {
          const selfTag = a.id === caster.id ? ' (Self)' : '';
          const hpBit = a.resMax?.hp > 0 ? ` ${a.res.hp ?? 0}/${a.resMax.hp}` : '';
          return uiBtn(
            `${a.name.slice(0, 12)}${selfTag}${hpBit}`,
            () => actions.onPickActionTarget?.(a.id),
            { ...UI_THEME.accentBtn, flex: '1', fontSize: UI_FONT.xs, padding: '2px 4px' }
          );
        }),
        2
      )
    : [uiText(`No ${activeList?.label.toLowerCase() || 'targets'} in scene.`, { fontSize: UI_FONT.xs, opacity: '0.8' })];

  return [
    uiBox(
      [
        uiText(`Target · ${pd.defName}${headerAction}`, { fontSize: UI_FONT.base, fontWeight: '600' }),
        ...listRowNodes,
        ...candNodes,
        uiRow(
          [
            uiBtn('Cancel', () => actions.onCancelTargetPicker?.(), { ...UI_THEME.dangerBtn, fontSize: UI_FONT.xs, padding: '2px 6px' }),
          ],
          { marginTop: '3px' }
        ),
      ],
      UI_THEME.warnBox
    ),
  ];
}

export function renderCostumePicker(
  compiled: CompiledRuleset,
  store: StoreState,
  actions: Record<string, any> = {}
): any[] {
  const pd = store.ui.pendingDecision;
  if (!pd || pd.kind !== 'costume_picker') return [];
  const actor = store.actors[pd.actorId];
  if (!actor) return [];

  const catFilter: 'all' | 'primary' | 'accessory' = pd.categoryFilter || 'all';
  const tagFilter: string[] | undefined = Array.isArray(pd.tagFilter) ? pd.tagFilter : undefined;
  const allCostumes = getCatalogCostumes(compiled, { category: catFilter, tags: tagFilter });
  const pageSize = compiled.manifest.ui?.nodeBudget?.costumePageSize ?? 4;
  const totalPages = Math.max(1, Math.ceil(allCostumes.length / pageSize));
  const curPage = Math.max(0, Math.min(Number(pd.page) || 0, totalPages - 1));
  const pageItems = allCostumes.slice(curPage * pageSize, (curPage + 1) * pageSize);

  const selectedDef =
    allCostumes.find((c) => c.key === pd.selectedKey) ||
    pageItems[0] ||
    allCostumes[0];
  const defaultCostResKey = compiled.manifest.equipment?.costumeConfig?.defaultCostResource || selectedDef?.equipCostResource || compiled.manifest.resources?.[0]?.key || '';
  const costResLabel = compiled.manifest.resources.find((r) => r.key === defaultCostResKey)?.label || defaultCostResKey;
  const costResShort = costResLabel.charAt(0).toUpperCase();
  const freeLabel = pd.freeCost ? 'FREE' : `${costResLabel}: ${actor.res[defaultCostResKey] ?? 0}`;

  const filterRow = uiRow(
    (['all', 'primary', 'accessory'] as const).map((cat) =>
      uiBtn(
        cat === 'all' ? 'All' : cat === 'primary' ? 'Primary' : 'Accessory',
        () => actions.onCostumeFilter?.(cat),
        { ...(catFilter === cat ? UI_THEME.primaryBtn : UI_THEME.secondaryBtn), flex: '1', fontSize: UI_FONT.xxs, padding: '1px 4px' }
      )
    ),
    { marginTop: '2px', marginBottom: '2px' }
  );

  const itemBtns = pageItems.map((c) => {
    const elig = evaluateCostumeEligibility(compiled, store, actor.id, c, { freeCost: pd.freeCost });
    const isSel = selectedDef?.key === c.key;
    const costBit = pd.freeCost ? `0${costResShort}` : `${elig.cost}${costResShort}`;
    const prefix = elig.ok ? '' : '🔒';
    return uiBtn(
      `${prefix}${c.name.slice(0, 13)} (${costBit})`,
      () => actions.onSelectCostume?.(c.key),
      { ...(isSel ? UI_THEME.accentBtn : UI_THEME.secondaryBtn), flex: '1', fontSize: UI_FONT.xxs, padding: '2px 3px' }
    );
  });

  const pageRow = totalPages > 1
    ? [
        uiRow(
          [
            uiBtn('◀ Prev', () => actions.onCostumePage?.(Math.max(0, curPage - 1)), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xxs, padding: '1px 4px' }),
            uiText(`Page ${curPage + 1}/${totalPages} (${allCostumes.length})`, { fontSize: UI_FONT.xxs, flex: '1', textAlign: 'center' }),
            uiBtn('Next ▶', () => actions.onCostumePage?.(Math.min(totalPages - 1, curPage + 1)), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xxs, padding: '1px 4px' }),
          ],
          { marginTop: '2px', alignItems: 'center' }
        ),
      ]
    : [];

  const detailNodes: any[] = [];
  if (selectedDef) {
    const elig = evaluateCostumeEligibility(compiled, store, actor.id, selectedDef, { freeCost: pd.freeCost });
    const costStr = pd.freeCost ? `Free (0 ${costResLabel})` : `${elig.cost} ${elig.costResource}`;
    detailNodes.push(
      uiText(`${selectedDef.name} [${selectedDef.costumeCategory || 'primary'}] · Cost: ${costStr}`, { fontSize: UI_FONT.xs, fontWeight: '600', marginTop: '2px' }),
      uiText(`Req: ${elig.requirementsText}${elig.ok ? ' ✓' : ` (${elig.reason})`}`, { fontSize: UI_FONT.xxs, opacity: '0.9' }),
      uiText(`Effect: ${selectedDef.summary}`, { fontSize: UI_FONT.xxs, opacity: '0.9' })
    );
  }

  return [
    uiBox(
      [
        uiText(`COSTUME CHANGE · ${freeLabel}`, { fontSize: UI_FONT.base, fontWeight: '600' }),
        filterRow,
        ...chunkRows(itemBtns, 2),
        ...pageRow,
        ...detailNodes,
        uiRow(
          [
            uiBtn('Wear Costume', () => actions.onConfirmCostume?.(selectedDef?.key), { ...UI_THEME.primaryBtn, flex: '1', fontSize: UI_FONT.xs, padding: '2px 5px' }),
            uiBtn('Cancel', () => actions.onCancelCostumePicker?.(), { ...UI_THEME.dangerBtn, fontSize: UI_FONT.xs, padding: '2px 5px' }),
          ],
          { marginTop: '3px' }
        ),
      ],
      UI_THEME.warnBox
    ),
  ];
}

export function renderStoryStartModal(
  compiled: CompiledRuleset,
  store: StoreState,
  actions: Record<string, any> = {}
): any[] {
  const pd = store.ui.pendingDecision;
  const draft = pd?.draft || {};
  const actor = store.actors[store.activeActorId];
  const readiness = getStoryStartReadiness(compiled, store);

  if (draft.step === 'preview') {
    const title = draft.usedFallback ? 'OPENING SCENE PREVIEW (Template)' : 'OPENING SCENE PREVIEW';
    return [
      uiBox(
        [
          uiText(title, { fontSize: UI_FONT.base, fontWeight: '600' }),
          uiText(String(draft.draftProse || '(Empty preview)'), { fontSize: UI_FONT.xs, marginTop: '2px' }),
          uiRow(
            [
              uiBtn('Append to Story', () => actions.onStoryStartAppend?.(false), { ...UI_THEME.primaryBtn, flex: '1', fontSize: UI_FONT.xs, padding: '2px 4px' }),
              uiBtn('Append & Send', () => actions.onStoryStartAppend?.(true), { ...UI_THEME.accentBtn, flex: '1', fontSize: UI_FONT.xs, padding: '2px 4px' }),
            ],
            { marginTop: '4px' }
          ),
          uiRow(
            [
              uiBtn('Reroll', () => actions.onStoryStartDraftAi?.(), { ...UI_THEME.secondaryBtn, flex: '1', fontSize: UI_FONT.xxs, padding: '2px 3px' }),
              uiBtn('Copy', () => actions.onStoryStartCopyDraft?.(), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xxs, padding: '2px 4px' }),
              uiBtn('Back', () => actions.onStoryStartBack?.(), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xxs, padding: '2px 4px' }),
              uiBtn('Close', () => actions.onStoryStartCancel?.(), { ...UI_THEME.dangerBtn, fontSize: UI_FONT.xxs, padding: '2px 4px' }),
            ],
            { marginTop: '2px' }
          ),
        ],
        UI_THEME.warnBox
      ),
    ];
  }

  const scenarios = getStoryStartScenarios(compiled);
  const allChoices: Array<{ id: string; label: string; summary?: string }> = [
    ...scenarios.map((s) => ({ id: s.id, label: s.label, summary: s.summary })),
    { id: FREEFORM_SCENARIO_ID, label: 'Freeform', summary: 'Open-ended start using your own premise.' },
  ];
  const pageSize = 4;
  const totalPages = Math.max(1, Math.ceil(allChoices.length / pageSize));
  const curPage = Math.max(0, Math.min(Number(draft.scenarioPage) || 0, totalPages - 1));
  const pageItems = allChoices.slice(curPage * pageSize, (curPage + 1) * pageSize);
  const selectedId = draft.scenarioId || allChoices[0]?.id || FREEFORM_SCENARIO_ID;
  const selectedSc = getStoryStartScenarioById(compiled, selectedId);
  const selectedMeta = allChoices.find((c) => c.id === selectedId) || allChoices[0];
  const hasSpawn = Boolean(selectedSc && ((selectedSc.spawnPresetIds?.length || 0) > 0 || selectedSc.encounterTemplateId));

  const scBtns = pageItems.map((c) =>
    uiBtn(c.label.slice(0, 18), () => actions.onStoryStartSelectScenario?.(c.id), {
      ...(c.id === selectedId ? UI_THEME.primaryBtn : UI_THEME.secondaryBtn),
      flex: '1',
      fontSize: UI_FONT.xxs,
      padding: '2px 4px',
    })
  );

  const toggleBtns: any[] = [];
  if (readiness.hasStage) {
    toggleBtns.push(
      uiBtn(`Stage:${draft.autoRollStage !== false ? 'Auto' : 'Keep'}`, () => actions.onStoryStartField?.('autoRollStage', draft.autoRollStage === false), {
        ...(draft.autoRollStage !== false ? UI_THEME.primaryBtn : UI_THEME.secondaryBtn),
        flex: '1',
        fontSize: UI_FONT.xxs,
        padding: '1px 3px',
      })
    );
  }
  if (readiness.hasWeather) {
    toggleBtns.push(
      uiBtn(`Wth:${draft.autoRollWeather !== false ? 'Auto' : 'Keep'}`, () => actions.onStoryStartField?.('autoRollWeather', draft.autoRollWeather === false), {
        ...(draft.autoRollWeather !== false ? UI_THEME.primaryBtn : UI_THEME.secondaryBtn),
        flex: '1',
        fontSize: UI_FONT.xxs,
        padding: '1px 3px',
      })
    );
  }
  if (hasSpawn) {
    toggleBtns.push(
      uiBtn(`Cast:${draft.spawnCast !== false ? 'Spawn' : 'Solo'}`, () => actions.onStoryStartField?.('spawnCast', draft.spawnCast === false), {
        ...(draft.spawnCast !== false ? UI_THEME.accentBtn : UI_THEME.secondaryBtn),
        flex: '1',
        fontSize: UI_FONT.xxs,
        padding: '1px 3px',
      })
    );
  }
  toggleBtns.push(
    uiBtn(`Obs:${store.ui.observerEnabled ? 'On' : 'Off'}`, () => actions.onToggleObserver?.(), {
      ...(store.ui.observerEnabled ? UI_THEME.primaryBtn : UI_THEME.secondaryBtn),
      flex: '1',
      fontSize: UI_FONT.xxs,
      padding: '1px 3px',
    })
  );

  return [
    uiBox(
      [
        uiText(`START STORY · ${compiled.manifest.name}`, { fontSize: UI_FONT.base, fontWeight: '600' }),
        uiText(
          `Char: ${actor ? `${actor.name} ✓` : 'Auto'} · Stage: ${readiness.stageRolled ? `${store.stage.name || 'Rolled'} ✓` : 'Auto-roll'} · Cast: ${readiness.castCount}`,
          { fontSize: UI_FONT.xxs, opacity: '0.88' }
        ),
        ...chunkRows(scBtns, 2),
        ...(totalPages > 1
          ? [
              uiRow(
                [
                  uiBtn('◀', () => actions.onStoryStartField?.('scenarioPage', Math.max(0, curPage - 1)), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xxs, padding: '1px 5px' }),
                  uiText(`${curPage + 1}/${totalPages}`, { fontSize: UI_FONT.xxs, flex: '1', textAlign: 'center' }),
                  uiBtn('▶', () => actions.onStoryStartField?.('scenarioPage', Math.min(totalPages - 1, curPage + 1)), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xxs, padding: '1px 5px' }),
                ],
                { alignItems: 'center', marginTop: '1px' }
              ),
            ]
          : []),
        ...(selectedMeta?.summary ? [uiText(selectedMeta.summary, { fontSize: UI_FONT.xxs, opacity: '0.9', marginTop: '1px' })] : []),
        {
          type: 'textInput',
          placeholder: 'Optional opening hook or custom premise...',
          style: { width: '100%', fontSize: UI_FONT.xs, marginTop: '2px' },
          onChange: (v: string) => actions.onStoryStartField?.('premise', v),
        },
        uiRow(toggleBtns, { marginTop: '2px' }),
        uiRow(
          [
            uiBtn('Draft AI Opening', () => actions.onStoryStartDraftAi?.(), { ...UI_THEME.primaryBtn, flex: '1', fontSize: UI_FONT.xs, padding: '2px 4px' }),
            uiBtn('Prime & Send', () => actions.onStoryStartEditorGenerate?.(), { ...UI_THEME.accentBtn, flex: '1', fontSize: UI_FONT.xs, padding: '2px 4px' }),
          ],
          { marginTop: '3px' }
        ),
        uiRow(
          [
            uiBtn('Manual Start', () => actions.onStoryStartManual?.(false), { ...UI_THEME.secondaryBtn, flex: '1', fontSize: UI_FONT.xxs, padding: '2px 4px' }),
            uiBtn('Copy Starter', () => actions.onStoryStartManual?.(true), { ...UI_THEME.secondaryBtn, flex: '1', fontSize: UI_FONT.xxs, padding: '2px 4px' }),
            uiBtn('Cancel', () => actions.onStoryStartCancel?.(), { ...UI_THEME.dangerBtn, fontSize: UI_FONT.xxs, padding: '2px 4px' }),
          ],
          { marginTop: '2px' }
        ),
      ],
      UI_THEME.warnBox
    ),
  ];
}

export function renderPlayTab(compiled: CompiledRuleset, store: StoreState, actions: Record<string, any> = {}): any[] {
  if (store.ui.pendingDecision?.kind === 'story_start') {
    return renderStoryStartModal(compiled, store, actions);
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
  const view = projectStorytellerView(compiled, store);
  const computed = getActorComputed(compiled, store, actor.id);
  const slotPen = computeSlotGroupPenalties(compiled, store, actor.id);

  const condMap: Record<string, boolean> = {};
  for (const c of actor.conditions || []) condMap[c.key] = true;

  const evalCtx = {
    actor,
    self: actor,
    attr: computed.attr,
    mod: computed.mod,
    derived: computed.derived,
    res: actor.res,
    resMax: actor.resMax,
    flags: actor.flags || {},
    cond: condMap,
    world: store.world,
    stage: store.stage,
    settings: resolveSettingsMap(compiled, store),
    uniformPenalty: slotPen.dieMod,
    slotPenaltyDie: slotPen.dieMod,
    slotPenaltyResult: slotPen.resultMod,
  };

  const renderBadges = (): any[] => {
    const badges = compiled.manifest.ui?.statusBadges || [];
    const maxBadges = compiled.manifest.ui?.nodeBudget?.maxBadges ?? 6;
    const active: any[] = [];
    for (const b of badges.slice(0, maxBadges)) {
      if (!evalExpr(b.when, evalCtx).value) continue;
      const label = String(evalExpr(b.labelExpr, evalCtx).value ?? b.id);
      const prefix = b.tone === 'danger' ? '🚨 ' : b.tone === 'warn' ? '⚠ ' : 'ℹ ';
      active.push(uiText(`${prefix}${label}`, { fontSize: UI_FONT.md, fontWeight: b.tone === 'danger' ? '600' : '400' }));
    }
    return active.length > 0 ? [uiBox(active, UI_THEME.warnBox)] : [];
  };

  const renderTurnTracker = (): any[] => {
    const info = getCurrentTurnInfo(compiled, store);
    if (info.active && info.currentActor) {
      const cur = info.currentActor;
      const ctrl = cur.playerControlled ? 'Player' : 'AI';
      const initBit = info.mode === 'roll' && info.currentEntry ? ` [Init ${info.currentEntry.init}]` : '';
      return [
        uiBox(
          [
            uiText(`Round ${info.round} · Turn: ${cur.name} (${ctrl})${initBit}`, { fontSize: UI_FONT.base, fontWeight: '600' }),
            ...(store.ui.pendingTurnPlan && store.ui.pendingTurnPlan.actorId === cur.id
              ? [
                  store.ui.pendingTurnPlan.batchedPlans && store.ui.pendingTurnPlan.batchedPlans.length > 1
                    ? uiText(`⏳ Wave (${store.ui.pendingTurnPlan.batchedPlans.length} AI): ${store.ui.pendingTurnPlan.batchedPlans.map((p) => p.actorName).join(', ')}`, { fontSize: UI_FONT.xs })
                    : uiText(`⏳ Planned (${store.ui.pendingTurnPlan.plannedBy === 'ai' ? 'AI' : 'Fallback'}): ${store.ui.pendingTurnPlan.label}${store.ui.pendingTurnPlan.targetName ? ` → ${store.ui.pendingTurnPlan.targetName}` : ''}${store.ui.pendingTurnPlan.outcomeLabel ? ` (${store.ui.pendingTurnPlan.outcomeLabel})` : ''}`, { fontSize: UI_FONT.xs }),
                ]
              : []),
            uiRow(
              [
                ...(!cur.playerControlled && (compiled.manifest.aiTurnActions?.length || 0) > 0
                  ? [
                      uiBtn('Play AI', () => actions.onRunAiTurns?.(), { ...UI_THEME.accentBtn, flex: '1', fontSize: UI_FONT.xs, padding: '2px 4px' }),
                      uiBtn('AI Action', () => actions.onRunAiPlanner?.(cur.id), { ...UI_THEME.secondaryBtn, flex: '1', fontSize: UI_FONT.xs, padding: '2px 4px' }),
                    ]
                  : []),
                uiBtn('Next Turn', () => actions.onNextTurn?.(), { ...UI_THEME.primaryBtn, flex: '1', fontSize: UI_FONT.xs, padding: '2px 4px' }),
                uiBtn(`Auto: ${info.autoAdvance ? 'On' : 'Off'}`, () => actions.onToggleAutoTurns?.(), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xs, padding: '2px 4px' }),
                uiBtn('End', () => actions.onEndTurns?.(), { ...UI_THEME.dangerBtn, fontSize: UI_FONT.xs, padding: '2px 4px' }),
              ],
              { marginTop: '2px' }
            ),
          ],
          UI_THEME.warnBox
        ),
      ];
    }
    if (Object.keys(store.actors).length > 1) {
      const startLabel = compiled.manifest.resolution?.initiativeSource?.mode === 'roll' ? 'Roll Initiative' : 'Start Turns';
      return [
        uiRow(
          [uiBtn(startLabel, () => actions.onStartTurns?.(), { ...UI_THEME.accentBtn, flex: '1', fontSize: UI_FONT.xs, padding: '2px 6px' })],
          { marginBottom: '4px' }
        ),
      ];
    }
    return [];
  };

  const renderResources = (sec?: { label?: string; keys?: string[]; onlyWhenNonDefault?: boolean }): any[] => {
    const filterKeys = Array.isArray(sec?.keys) && sec!.keys.length > 0 ? new Set(sec!.keys) : null;
    const resDefs = getEffectiveResources(compiled, actor)
      .filter((r) => !filterKeys || filterKeys.has(r.key))
      .filter((r) => {
        if (!sec?.onlyWhenNonDefault) return true;
        const val = actor.res[r.key] ?? 0;
        const max = actor.resMax[r.key] ?? 0;
        if (max > 0) return val !== max;
        return val !== 0;
      })
      .slice(0, 6);
    if (resDefs.length === 0 && sec?.onlyWhenNonDefault) return [];
    const resNodes: any[] = [];
    for (const rDef of resDefs) {
      const val = actor.res[rDef.key] ?? 0;
      const max = actor.resMax[rDef.key] ?? 0;
      const color = compiled.manifest.ui?.barColors?.[rDef.key] || 'textHeadings';
      resNodes.push(max > 0 ? uiBar(rDef.label, val, max, color) : uiText(`${rDef.label}: ${val}`, { fontSize: UI_FONT.lead }));
    }
    for (const sc of view.stateCues.slice(0, 2)) {
      resNodes.push(uiText(`⚠ ${sc.text}`, { fontSize: UI_FONT.base }));
    }
    return resNodes.length > 0 ? [uiBox(resNodes)] : [];
  };

  const renderConstraints = (): any[] =>
    view.activeConstraints.length > 0
      ? [uiBox(view.activeConstraints.slice(0, 4).map((c) => uiText(`• ${c.text}`, { fontSize: UI_FONT.body })), UI_THEME.warnBox)]
      : [];

  const renderActionGroups = (): any[] => {
    const maxGroups = compiled.manifest.ui?.nodeBudget?.maxActionGroups ?? 4;
    const out: any[] = [];
    for (const ag of (compiled.manifest.ui?.actionGroups || []).slice(0, maxGroups)) {
      if (ag.when && !evalExpr(ag.when, evalCtx).value) continue;
      let targetRows: any[] = [];
      let selectedTargetId = '';
      if (ag.targetActorPicker) {
        const eligible = Object.values(store.actors)
          .filter((a) => a.id !== actor.id && a.inScene && (!ag.targetRoles?.length || ag.targetRoles.includes(a.role)))
          .sort((a, b) => {
            const aOpp = actor.faction && a.faction && a.faction !== actor.faction ? 0 : 1;
            const bOpp = actor.faction && b.faction && b.faction !== actor.faction ? 0 : 1;
            if (aOpp !== bOpp) return aOpp - bOpp;
            const aLive = (a.res?.hp ?? 1) > 0 ? 0 : 1;
            const bLive = (b.res?.hp ?? 1) > 0 ? 0 : 1;
            return aLive - bLive;
          });
        if (eligible.length > 0) {
          selectedTargetId = eligible.some((a) => a.id === store.ui.actionTargetId)
            ? store.ui.actionTargetId!
            : eligible[0].id;
          targetRows = [
            uiRow(
              eligible.slice(0, 4).map((a) => {
                const hpBit = a.resMax?.hp > 0 ? ` ${a.res.hp ?? 0}` : '';
                const shBit = a.shields?.ward && a.shields.ward.cur > 0 ? `+${a.shields.ward.cur}S` : '';
                return uiBtn(
                  `${a.name.slice(0, 9)}${hpBit}${shBit}`,
                  () => actions.onSetActionTarget?.(a.id),
                  {
                    ...(a.id === selectedTargetId ? UI_THEME.primaryBtn : UI_THEME.secondaryBtn),
                    fontSize: UI_FONT.xxs,
                    padding: '1px 4px',
                  }
                );
              }),
              { marginBottom: '2px' }
            ),
          ];
        }
      }
      const safetyCmd = compiled.manifest.safetyOverride?.command?.toLowerCase();
      const btns = (ag.buttons || [])
        .filter((b) => !b.when || Boolean(evalExpr(b.when, evalCtx).value))
        .filter((b) => !safetyCmd || compiled.featureFlags?.safetyOverride !== false || !String(b.command || '').toLowerCase().startsWith(safetyCmd))
        .slice(0, compiled.manifest.ui?.nodeBudget?.maxActionButtons ?? 6)
        .map((b) => {
          const cmdStr = selectedTargetId
            ? b.command.replace(/\{\{targetId\}\}/g, selectedTargetId)
            : b.command;
          return uiBtn(
            b.label,
            () => actions.onRunCommandString?.(cmdStr),
            { ...btnStyle(b.style), flex: '1', fontSize: UI_FONT.xs, padding: '2px 3px' }
          );
        });
      if (btns.length > 0) {
        out.push(uiSection(ag.label, [...targetRows, ...chunkRows(btns, 3)], `ui.play.ag.${ag.id}`, Boolean(ag.collapsed)));
      }
    }
    return out;
  };

  const renderStageWorld = (): any[] => {
    const stageDef = compiled.manifest.stage;
    const stageLines: any[] = [];
    if (stageDef) stageLines.push(uiText(formatStageSummary(compiled, store), { fontSize: UI_FONT.base }));
    stageLines.push(uiText(`Day ${store.world.day} · ${store.world.period} · ${store.world.weather}`, { fontSize: UI_FONT.md, opacity: '0.88' }));
    const ctrlBtns: any[] = [];
    if (stageDef) {
      ctrlBtns.push(uiBtn(`Roll ${stageDef.label}`, () => actions.onGenerateStage?.(), { ...UI_THEME.accentBtn, fontSize: UI_FONT.sm, padding: '2px 4px' }));
      ctrlBtns.push(uiBtn('From Story', () => actions.onExtractStageFromStory?.(), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.sm, padding: '2px 4px' }));
    }
    const hasEncTemplates = (compiled.manifest.actorGenerator?.encounterTemplates?.length || 0) > 0;
    if (stageDef?.encounterTableSize || hasEncTemplates) {
      ctrlBtns.push(uiBtn('Encounter', () => actions.onRollEncounter?.(), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.sm, padding: '2px 4px' }));
    }
    if (hasEncTemplates && store.turns?.active) {
      ctrlBtns.push(uiBtn('End Enc', () => actions.onEndEncounter?.(), { ...UI_THEME.dangerBtn, fontSize: UI_FONT.sm, padding: '2px 4px' }));
    }
    const timeBtns = compiled.manifest.ui?.timeAdvanceButtons || [
      { label: '+10m', minutes: 10 },
      { label: '+1h', minutes: 60 },
    ];
    for (const tb of timeBtns) {
      ctrlBtns.push(uiBtn(tb.label, () => actions.onAdvanceTime?.(tb.minutes), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.sm, padding: '2px 4px' }));
    }
    if (compiled.manifest.stage?.worldWeatherTableId) {
      ctrlBtns.push(
        uiBtn('Weather', () => actions.onRollWeather?.(), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.sm, padding: '2px 4px' })
      );
    }
    stageLines.push(uiRow(ctrlBtns.slice(0, 5), { marginTop: '2px' }));
    const activeFacs = getActiveStageFacilities(compiled, store).filter((f) => Array.isArray(f.activeActions) && f.activeActions.length > 0).slice(0, 4);
    if (activeFacs.length > 0) {
      stageLines.push(
        ...chunkRows(
          activeFacs.map((f) =>
            uiBtn(f.name.slice(0, 14), () => actions.onUseFacility?.(f.key), { ...UI_THEME.secondaryBtn, flex: '1', fontSize: UI_FONT.xxs, padding: '1px 3px' })
          ),
          2
        )
      );
    }
    return [uiSection(stageDef?.label || 'Stage & World', stageLines, 'ui.play.stageWorld', false)];
  };

  const renderTracks = (sec?: { label?: string; keys?: string[]; onlyWhenNonDefault?: boolean }): any[] => {
    if (compiled.featureFlags?.tracks === false) return [];
    const filterKeys = Array.isArray(sec?.keys) && sec!.keys.length > 0 ? new Set(sec!.keys) : null;
    const tracks = (compiled.manifest.tracks || [])
      .filter((t) => !filterKeys || filterKeys.has(t.key))
      .filter((t) => !sec?.onlyWhenNonDefault || (store.tracks[t.key] ?? 0) !== 0);
    if (tracks.length === 0) return [];
    return [
      uiBox(
        tracks.slice(0, 4).map((t) =>
          uiClockPips(t.label, store.tracks[t.key] ?? 0, t.segments ?? t.boxes ?? 6, (d) => actions.onTickTrack?.(t.key, d))
        )
      ),
    ];
  };

  const renderAttributes = (sec: { label?: string; keys?: string[]; onlyWhenNonDefault?: boolean }): any[] => {
    const filterKeys = Array.isArray(sec.keys) && sec.keys.length > 0 ? new Set(sec.keys) : null;
    const attrs = getEffectiveAttributes(compiled, actor)
      .filter((a) => !filterKeys || filterKeys.has(a.key))
      .filter((a) => !sec.onlyWhenNonDefault || (computed.attr[a.key] ?? a.defaultValue) !== a.defaultValue)
      .slice(0, 8);
    if (attrs.length === 0) return [];
    const chips = attrs.map((a) =>
      uiText(`${a.shortLabel || a.label}: ${computed.attr[a.key] ?? a.defaultValue}`, { fontSize: UI_FONT.xs, flex: '1' })
    );
    return [uiBox([uiText(sec.label || 'Attributes', { fontSize: UI_FONT.sm, fontWeight: '600' }), ...chunkRows(chips, 3)])];
  };

  const renderDerived = (sec: { label?: string; keys?: string[]; onlyWhenNonDefault?: boolean }): any[] => {
    const filterKeys = Array.isArray(sec.keys) && sec.keys.length > 0 ? new Set(sec.keys) : null;
    const stats = getEffectiveDerivedStats(compiled, actor)
      .filter((d) => !filterKeys || filterKeys.has(d.key))
      .filter((d) => !sec.onlyWhenNonDefault || (computed.derived[d.key] ?? 0) !== 0)
      .slice(0, 8);
    if (stats.length === 0) return [];
    const chips = stats.map((d) =>
      uiText(`${d.label}: ${computed.derived[d.key] ?? 0}`, { fontSize: UI_FONT.xs, flex: '1' })
    );
    return [uiBox([uiText(sec.label || 'Derived', { fontSize: UI_FONT.sm, fontWeight: '600' }), ...chunkRows(chips, 2)])];
  };

  const renderRestraintsSection = (sec: { label?: string; keys?: string[]; onlyWhenNonDefault?: boolean }): any[] => {
    if (compiled.featureFlags?.restraints === false) return [];
    const filterKeys = Array.isArray(sec.keys) && sec.keys.length > 0 ? new Set(sec.keys) : null;
    const items = getActiveRestraints(compiled, actor)
      .filter((r) => !filterKeys || filterKeys.has(r.key))
      .slice(0, 6);
    if (items.length === 0) {
      return sec.onlyWhenNonDefault ? [] : [uiBox([uiText(`${sec.label || 'Restraints'}: None`, { fontSize: UI_FONT.xs, opacity: '0.8' })])];
    }
    return [
      uiBox(
        [
          uiText(sec.label || 'Restraints', { fontSize: UI_FONT.sm, fontWeight: '600' }),
          ...items.map((r) =>
            uiText(`${r.label}${r.lockState?.locked ? ' 🔒' : ''} (wear ${r.durability})`, { fontSize: UI_FONT.xs })
          ),
        ],
        UI_THEME.warnBox
      ),
    ];
  };

  const renderBodyZonesSection = (sec: { label?: string; keys?: string[]; onlyWhenNonDefault?: boolean }): any[] => {
    if (compiled.featureFlags?.anatomy === false && compiled.featureFlags?.hitLocations === false) return [];
    const filterKeys = Array.isArray(sec.keys) && sec.keys.length > 0 ? new Set(sec.keys) : null;
    const dmgEntries = Object.entries(actor.bodyPartHp || {}).filter(([k]) => !filterKeys || filterKeys.has(k));
    const disabled = (actor.disabledZones || []).filter((k) => !filterKeys || filterKeys.has(k));
    if (dmgEntries.length === 0 && disabled.length === 0) {
      return sec.onlyWhenNonDefault ? [] : [uiBox([uiText(`${sec.label || 'Body Zones'}: Healthy`, { fontSize: UI_FONT.xs, opacity: '0.8' })])];
    }
    const hpKey = compiled.manifest.anatomy?.mainHpResourceKey || 'hp';
    const hpLabel = compiled.manifest.resources?.find((r) => r.key === hpKey)?.label
      || compiled.manifest.resources?.find((r) => r.key === 'lp')?.label
      || 'HP';
    const rows: any[] = [uiText(sec.label || 'Body Zones', { fontSize: UI_FONT.sm, fontWeight: '600' })];
    for (const [k, hp] of dmgEntries.slice(0, 6)) {
      rows.push(uiText(`${compiled.zoneMap.get(k)?.label || k}: ${hp} ${hpLabel}`, { fontSize: UI_FONT.xs }));
    }
    for (const k of disabled.slice(0, 4)) {
      rows.push(uiText(`${k}: disabled`, { fontSize: UI_FONT.xs }));
    }
    return [uiBox(rows, UI_THEME.warnBox)];
  };

  const renderSkillsSection = (sec: { label?: string; keys?: string[]; onlyWhenNonDefault?: boolean }): any[] => {
    if (compiled.featureFlags?.skills === false) return [];
    const filterKeys = Array.isArray(sec.keys) && sec.keys.length > 0 ? new Set(sec.keys) : null;
    const skills = Object.values(compiled.manifest.skills?.skills || {})
      .filter((s) => !filterKeys || filterKeys.has(s.key))
      .filter((s) => {
        if (!sec.onlyWhenNonDefault) return true;
        const st = actor.skillState?.[s.key];
        return Boolean(st && ((st.level ?? 0) !== 0 || (st.marks ?? 0) !== 0 || st.trained));
      })
      .slice(0, 8);
    if (skills.length === 0) return [];
    const lines = skills.map((s) => {
      const st = actor.skillState?.[s.key];
      const rank = st?.level ?? (st?.trained ? 'T' : 0);
      return uiText(`${s.label}: ${rank}`, { fontSize: UI_FONT.xs, flex: '1' });
    });
    return [uiBox([uiText(sec.label || 'Skills', { fontSize: UI_FONT.sm, fontWeight: '600' }), ...chunkRows(lines, 2)])];
  };

  const renderDecksSection = (sec: { label?: string; keys?: string[]; onlyWhenNonDefault?: boolean }): any[] => {
    if (compiled.featureFlags?.decks === false) return [];
    const filterKeys = Array.isArray(sec.keys) && sec.keys.length > 0 ? new Set(sec.keys) : null;
    const decks = Object.values(compiled.manifest.decks || {})
      .filter((d) => !filterKeys || filterKeys.has(d.id))
      .slice(0, 4);
    if (decks.length === 0) return [];
    return [
      uiBox([
        uiText(sec.label || 'Decks', { fontSize: UI_FONT.sm, fontWeight: '600' }),
        ...decks.map((d) => {
          const left = store.decks?.[d.id]?.drawPile?.length ?? 0;
          return uiRow(
            [
              uiText(`${d.label} (${left})`, { fontSize: UI_FONT.xs, flex: '1' }),
              uiBtn('Draw', () => actions.onDrawCard?.(d.id), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xxs, padding: '1px 4px' }),
            ],
            { alignItems: 'center', marginBottom: '2px' }
          );
        }),
      ]),
    ];
  };

  const renderRelationshipsSection = (sec: { label?: string; keys?: string[]; onlyWhenNonDefault?: boolean }): any[] => {
    if (compiled.featureFlags?.relationships === false) return [];
    const filterKeys = Array.isArray(sec.keys) && sec.keys.length > 0 ? new Set(sec.keys) : null;
    const edges = (store.relationships || [])
      .filter((e) => e.from === actor.id || e.to === actor.id)
      .filter((e) => !filterKeys || filterKeys.has(e.edgeType))
      .filter((e) => !sec.onlyWhenNonDefault || e.value !== 0)
      .slice(0, 6);
    if (edges.length === 0) return [];
    return [
      uiBox([
        uiText(sec.label || 'Relationships', { fontSize: UI_FONT.sm, fontWeight: '600' }),
        ...edges.map((e) => {
          const otherId = e.from === actor.id ? e.to : e.from;
          const otherName = store.actors[otherId]?.name || otherId;
          return uiText(`${otherName} · ${e.edgeType}: ${e.value}`, { fontSize: UI_FONT.xs });
        }),
      ]),
    ];
  };

  const renderConditionsSection = (sec: { label?: string; keys?: string[]; onlyWhenNonDefault?: boolean }): any[] => {
    if (compiled.featureFlags?.conditions === false) return [];
    const filterKeys = Array.isArray(sec.keys) && sec.keys.length > 0 ? new Set(sec.keys) : null;
    const conds = (actor.conditions || [])
      .filter((c) => !filterKeys || filterKeys.has(c.key))
      .slice(0, 8);
    if (conds.length === 0) {
      return sec.onlyWhenNonDefault ? [] : [uiBox([uiText(`${sec.label || 'Conditions'}: None`, { fontSize: UI_FONT.xs, opacity: '0.8' })])];
    }
    return [
      uiBox(
        [
          uiText(sec.label || 'Conditions', { fontSize: UI_FONT.sm, fontWeight: '600' }),
          uiText(conds.map((c) => (c.remaining !== undefined ? `${c.key} (${c.remaining})` : c.key)).join(' · '), { fontSize: UI_FONT.xs }),
        ],
        UI_THEME.warnBox
      ),
    ];
  };

  const renderTurnInventory = (): any[] => {
    const entries = getSimpleInventory(compiled, actor).slice(0, 4);
    if (entries.length === 0) return [];
    const tInfo = getCurrentTurnInfo(compiled, store);
    const turnTag = tInfo.active
      ? (tInfo.currentActor?.id === actor.id ? ' (Your Turn)' : ' (Wait)')
      : '';
    const rows = entries.map((e) => {
      const qtyTag = e.qty > 1 ? ` x${e.qty}` : '';
      const eqMark = e.equipped ? '● ' : '○ ';
      const btns: any[] = [];
      if (e.usable) {
        btns.push(uiBtn('Use', () => actions.onUseItem?.(e.key), { ...UI_THEME.accentBtn, fontSize: UI_FONT.xxs, padding: '1px 4px' }));
      } else if (e.canToggleEquip) {
        btns.push(uiBtn(e.equipped ? 'Off' : 'Wear', () => actions.onToggleCatalogItem?.(e.key), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xxs, padding: '1px 4px' }));
      }
      return uiRow(
        [uiText(`${eqMark}${e.name}${qtyTag}`, { fontSize: UI_FONT.xs, flex: '1' }), ...btns],
        { alignItems: 'center', marginBottom: '2px' }
      );
    });
    return [uiSection(`Inventory${turnTag}`, rows, 'ui.play.inv', false)];
  };

  const renderTurnPowers = (sec?: { label?: string }): any[] => {
    const activePowers = getActiveActorPowerDefs(compiled, store, actor).slice(0, 4);
    if (activePowers.length === 0) return [];
    const rows = activePowers.map((p) => {
      const hasAct = Array.isArray(p.activeActions) && p.activeActions.length > 0;
      return uiRow(
        [
          uiText(`${hasAct ? '⚡' : '◆'} ${p.name}`, { fontSize: UI_FONT.xs, flex: '1' }),
          ...(hasAct
            ? [uiBtn('Use', () => actions.onUsePower?.(p.key), { ...UI_THEME.accentBtn, fontSize: UI_FONT.xxs, padding: '1px 4px' })]
            : []),
        ],
        { alignItems: 'center', marginBottom: '2px' }
      );
    });
    return [uiSection(sec?.label || 'Powers', rows, 'ui.play.powers', true)];
  };

  const renderLog = (): any[] => {
    const maxLog = compiled.manifest.ui?.nodeBudget?.maxLogEntries ?? LIMITS.maxLogEntriesDefault;
    const recent = (store.log || []).slice(-maxLog);
    return recent.length > 0 ? [uiCol(recent.map((line) => uiText(`• ${line}`, { fontSize: UI_FONT.base, opacity: '0.85' })))] : [];
  };

  const renderStartStoryBanner = (): any[] => {
    if (
      compiled.id === 'unloaded' ||
      compiled.manifest.storyStart?.enabled === false ||
      store.story?.started ||
      store.story?.dismissed ||
      store.ui.pendingDecision
    ) {
      return [];
    }
    const rd = getStoryStartReadiness(compiled, store);
    return [
      uiBox(
        [
          uiText(
            `Start Story · ${actor.name} · Stage ${rd.stageRolled ? '✓' : 'Unrolled'} · Cast ${rd.castCount}`,
            { fontSize: UI_FONT.xs, fontWeight: '600' }
          ),
          uiRow(
            [
              uiBtn('Start Story', () => actions.onOpenStoryStart?.(), { ...UI_THEME.primaryBtn, flex: '1', fontSize: UI_FONT.xxs, padding: '2px 4px' }),
              uiBtn('Quick Start', () => actions.onQuickStartStory?.(), { ...UI_THEME.accentBtn, fontSize: UI_FONT.xxs, padding: '2px 4px' }),
              uiBtn('Skip', () => actions.onDismissStoryStart?.(), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xxs, padding: '2px 4px' }),
            ],
            { marginTop: '2px' }
          ),
        ],
        UI_THEME.warnBox
      ),
    ];
  };

  const sectionOrder = compiled.manifest.ui?.hudSections;
  const out: any[] = [
    ...renderTargetPicker(compiled, store, actions),
    ...renderCostumePicker(compiled, store, actions),
    ...renderStartStoryBanner(),
  ];
  if (Array.isArray(sectionOrder) && sectionOrder.length > 0) {
    for (const sec of sectionOrder) {
      if (sec.kind === 'status_badges') out.push(...renderBadges());
      else if (sec.kind === 'turns') out.push(...renderTurnTracker());
      else if (sec.kind === 'resources') out.push(...renderResources(sec));
      else if (sec.kind === 'attributes') out.push(...renderAttributes(sec));
      else if (sec.kind === 'derived') out.push(...renderDerived(sec));
      else if (sec.kind === 'restraints') out.push(...renderRestraintsSection(sec));
      else if (sec.kind === 'body_zones') out.push(...renderBodyZonesSection(sec));
      else if (sec.kind === 'skills') out.push(...renderSkillsSection(sec));
      else if (sec.kind === 'decks') out.push(...renderDecksSection(sec));
      else if (sec.kind === 'relationships') out.push(...renderRelationshipsSection(sec));
      else if (sec.kind === 'conditions') out.push(...renderConditionsSection(sec));
      else if (sec.kind === 'powers') out.push(...renderTurnPowers(sec));
      else if (sec.kind === 'inventory') out.push(...renderTurnInventory());
      else if (sec.kind === 'constraints') out.push(...renderConstraints());
      else if (sec.kind === 'action_groups') out.push(...renderActionGroups());
      else if (sec.kind === 'stage_world') out.push(...renderStageWorld());
      else if (sec.kind === 'tracks') out.push(...renderTracks(sec));
      else if (sec.kind === 'log') out.push(...renderLog());
    }
    if (!sectionOrder.some((s) => s.kind === 'powers')) out.push(...renderTurnPowers());
    if (!sectionOrder.some((s) => s.kind === 'inventory')) out.push(...renderTurnInventory());
    return out;
  }

  out.push(...renderBadges());
  out.push(...renderTurnTracker());
  out.push(...renderResources());
  out.push(...renderConstraints());
  out.push(...renderActionGroups());
  out.push(...renderTurnPowers());
  out.push(...renderTurnInventory());
  out.push(...renderStageWorld());
  out.push(...renderTracks());
  out.push(...renderLog());
  return out;
}
