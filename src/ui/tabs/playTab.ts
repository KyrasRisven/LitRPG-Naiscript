import { LIMITS } from '../../core/limits.ts';
import type { CompiledRuleset, StoreState } from '../../core/types.ts';
import { computeSlotGroupPenalties } from '../../engine/bodyGear.ts';
import { evaluateCostumeEligibility, getCatalogCostumes, getSimpleInventory } from '../../engine/itemsFacilities.ts';
import { formatStageSummary } from '../../engine/stage.ts';
import { getCurrentTurnInfo } from '../../engine/turns.ts';
import { evalExpr } from '../../expr/evaluator.ts';
import { getEffectiveResources } from '../../manifest/rolesClasses.ts';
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
  const pageSize = 4;
  const totalPages = Math.max(1, Math.ceil(allCostumes.length / pageSize));
  const curPage = Math.max(0, Math.min(Number(pd.page) || 0, totalPages - 1));
  const pageItems = allCostumes.slice(curPage * pageSize, (curPage + 1) * pageSize);

  const selectedDef =
    allCostumes.find((c) => c.key === pd.selectedKey) ||
    pageItems[0] ||
    allCostumes[0];
  const freeLabel = pd.freeCost ? 'FREE' : `Favor: ${actor.res.favor ?? 0}`;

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
    const costBit = pd.freeCost ? '0F' : `${elig.cost}F`;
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
    const costStr = pd.freeCost ? 'Free (0 Favor)' : `${elig.cost} ${elig.costResource}`;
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

export function renderPlayTab(compiled: CompiledRuleset, store: StoreState, actions: Record<string, any> = {}): any[] {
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
    uniformPenalty: slotPen.dieMod,
  };

  const renderBadges = (): any[] => {
    const badges = compiled.manifest.ui?.statusBadges || [];
    const active: any[] = [];
    for (const b of badges.slice(0, 6)) {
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
      const strip = info.order.slice(0, 4).map((entry, idx) => {
        const a = store.actors[entry.actorId];
        const label = a ? a.name.slice(0, 10) : entry.actorId;
        return idx === info.index ? `▶ ${label}` : label;
      }).join(' · ');
      return [
        uiBox(
          [
            uiText(`Round ${info.round} · Turn: ${cur.name} (${ctrl})${initBit}`, { fontSize: UI_FONT.base, fontWeight: '600' }),
            uiText(strip, { fontSize: UI_FONT.sm, opacity: '0.9' }),
            ...(store.ui.pendingTurnPlan && store.ui.pendingTurnPlan.actorId === cur.id
              ? [uiText(`⏳ Planned (${store.ui.pendingTurnPlan.plannedBy === 'ai' ? 'AI' : 'Fallback'}): ${store.ui.pendingTurnPlan.label}${store.ui.pendingTurnPlan.targetName ? ` → ${store.ui.pendingTurnPlan.targetName}` : ''}${store.ui.pendingTurnPlan.outcomeLabel ? ` (${store.ui.pendingTurnPlan.outcomeLabel})` : ''}`, { fontSize: UI_FONT.xs })]
              : []),
            uiRow(
              [
                ...(!cur.playerControlled && (compiled.manifest.aiTurnActions?.length || 0) > 0
                  ? [uiBtn('AI Action', () => actions.onRunAiPlanner?.(), { ...UI_THEME.accentBtn, flex: '1', fontSize: UI_FONT.xs, padding: '2px 4px' })]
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

  const renderResources = (): any[] => {
    const resNodes: any[] = [];
    for (const rDef of getEffectiveResources(compiled, actor).slice(0, 6)) {
      const val = actor.res[rDef.key] ?? 0;
      const max = actor.resMax[rDef.key] ?? 0;
      const color = compiled.manifest.ui?.barColors?.[rDef.key] || 'textHeadings';
      resNodes.push(max > 0 ? uiBar(rDef.label, val, max, color) : uiText(`${rDef.label}: ${val}`, { fontSize: UI_FONT.lead }));
    }
    for (const sc of view.stateCues.slice(0, 2)) {
      resNodes.push(uiText(`⚠ ${sc.text}`, { fontSize: UI_FONT.base }));
    }
    return [uiBox(resNodes)];
  };

  const renderConstraints = (): any[] =>
    view.activeConstraints.length > 0
      ? [uiBox(view.activeConstraints.slice(0, 4).map((c) => uiText(`• ${c.text}`, { fontSize: UI_FONT.body })), UI_THEME.warnBox)]
      : [];

  const renderActionGroups = (): any[] => {
    const out: any[] = [];
    for (const ag of (compiled.manifest.ui?.actionGroups || []).slice(0, 4)) {
      if (ag.when && !evalExpr(ag.when, evalCtx).value) continue;
      let targetRows: any[] = [];
      let selectedTargetId = '';
      if (ag.targetActorPicker) {
        const eligible = Object.values(store.actors).filter(
          (a) => a.id !== actor.id && (!ag.targetRoles?.length || ag.targetRoles.includes(a.role))
        );
        if (eligible.length === 0) continue;
        selectedTargetId = eligible.some((a) => a.id === store.ui.actionTargetId)
          ? store.ui.actionTargetId!
          : eligible[0].id;
        targetRows = [
          uiRow(
            eligible.slice(0, 4).map((a) =>
              uiBtn(
                a.name.slice(0, 10),
                () => actions.onSetActionTarget?.(a.id),
                {
                  ...(a.id === selectedTargetId ? UI_THEME.primaryBtn : UI_THEME.secondaryBtn),
                  fontSize: UI_FONT.xxs,
                  padding: '1px 4px',
                }
              )
            ),
            { marginBottom: '2px' }
          ),
        ];
      }
      const btns = (ag.buttons || [])
        .filter((b) => !b.when || Boolean(evalExpr(b.when, evalCtx).value))
        .slice(0, 6)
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
    }
    if (stageDef?.encounterTableSize) {
      ctrlBtns.push(uiBtn('Encounter', () => actions.onRollEncounter?.(), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.sm, padding: '2px 4px' }));
    }
    ctrlBtns.push(
      uiBtn('+10m', () => actions.onAdvanceTime?.(10), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.sm, padding: '2px 4px' }),
      uiBtn('+1h', () => actions.onAdvanceTime?.(60), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.sm, padding: '2px 4px' }),
      uiBtn('Weather', () => actions.onRollWeather?.(), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.sm, padding: '2px 4px' })
    );
    stageLines.push(uiRow(ctrlBtns.slice(0, 5), { marginTop: '2px' }));
    return [uiSection('Stage & World', stageLines, 'ui.play.stageWorld', false)];
  };

  const renderTracks = (): any[] => {
    const tracks = compiled.manifest.tracks || [];
    if (tracks.length === 0) return [];
    return [
      uiBox(
        tracks.slice(0, 4).map((t) =>
          uiClockPips(t.label, store.tracks[t.key] ?? 0, t.segments ?? t.boxes ?? 6, (d) => actions.onTickTrack?.(t.key, d))
        )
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

  const renderLog = (): any[] => {
    const maxLog = compiled.manifest.ui?.nodeBudget?.maxLogEntries ?? LIMITS.maxLogEntriesDefault;
    const recent = (store.log || []).slice(-maxLog);
    return recent.length > 0 ? [uiCol(recent.map((line) => uiText(`• ${line}`, { fontSize: UI_FONT.base, opacity: '0.85' })))] : [];
  };

  const sectionOrder = compiled.manifest.ui?.hudSections;
  const out: any[] = [...renderCostumePicker(compiled, store, actions)];
  if (Array.isArray(sectionOrder) && sectionOrder.length > 0) {
    for (const sec of sectionOrder) {
      if (sec.kind === 'status_badges') out.push(...renderBadges());
      else if (sec.kind === 'turns') out.push(...renderTurnTracker());
      else if (sec.kind === 'resources') out.push(...renderResources());
      else if (sec.kind === 'constraints') out.push(...renderConstraints());
      else if (sec.kind === 'action_groups') out.push(...renderActionGroups());
      else if (sec.kind === 'stage_world') out.push(...renderStageWorld());
      else if (sec.kind === 'tracks') out.push(...renderTracks());
      else if (sec.kind === 'log') out.push(...renderLog());
    }
    out.push(...renderTurnInventory());
    return out;
  }

  out.push(...renderBadges());
  out.push(...renderTurnTracker());
  out.push(...renderResources());
  out.push(...renderConstraints());
  out.push(...renderActionGroups());
  out.push(...renderTurnInventory());
  out.push(...renderStageWorld());
  out.push(...renderTracks());
  out.push(...renderLog());
  return out;
}
