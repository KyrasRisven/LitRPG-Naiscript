import type { ActorRuntimeState, CompiledRuleset, StoreState } from '../core/types.ts';
import { computeSlotGroupPenalties } from '../engine/bodyGear.ts';
import { getActiveSceneMode } from '../engine/stage.ts';
import { resolveSettingsMap } from '../engine/settings.ts';
import { getCurrentTurnInfo } from '../engine/turns.ts';
import { evalExpr } from '../expr/evaluator.ts';
import { getEffectiveResources } from '../manifest/rolesClasses.ts';
import { getActorComputed } from '../state/cache.ts';
import { uiBox, uiBtn, uiCol, uiRow, uiText, UI_FONT, UI_THEME } from './primitives.ts';

export function isEnemyActor(actor: ActorRuntimeState): boolean {
  const fac = String(actor.faction || '').trim().toLowerCase();
  if (fac === 'hostile' || fac === 'enemy' || fac === 'monsters') return true;
  if (fac === 'party' || fac === 'ally' || fac === 'neutral') return false;
  return !actor.playerControlled && actor.role === 'creature';
}

export function renderSidebarHeader(
  compiled: CompiledRuleset,
  store: StoreState,
  actions: Record<string, any> = {}
): any[] {
  const title = compiled.manifest.ui?.panelTitle || compiled.manifest.name;
  const hasAnatomyOrRestraints = Boolean(compiled.featureFlags.anatomy || compiled.featureFlags.restraints);
  const defaultTabs: Array<{ id: 'play' | 'roll' | 'sheet' | 'body' | 'system'; label: string }> = [
    { id: 'play', label: 'Play' },
    { id: 'roll', label: 'Roll' },
    { id: 'sheet', label: 'Sheet' },
    { id: 'body', label: hasAnatomyOrRestraints ? 'Body' : 'Gear' },
    { id: 'system', label: 'System' },
  ];

  const manifestTabs = compiled.manifest.ui?.tabs;
  const tabs =
    Array.isArray(manifestTabs) && manifestTabs.length > 0
      ? manifestTabs
          .filter((t) => t.enabled !== false)
          .map((t) => ({ id: t.id as 'play' | 'roll' | 'sheet' | 'body' | 'system', label: t.label }))
      : defaultTabs;

  const tabRow = uiRow(
    tabs.slice(0, compiled.manifest.ui?.nodeBudget?.maxTabs ?? 5).map((t) =>
      uiBtn(
        t.label,
        () => actions.onSwitchTab?.(t.id),
        { ...(store.ui.activeTab === t.id ? UI_THEME.primaryBtn : UI_THEME.secondaryBtn), flex: '1', fontSize: UI_FONT.md, padding: '2px 2px' }
      )
    ),
    { marginBottom: '4px' }
  );

  const out: any[] = [
    uiRow([uiText(title, { fontSize: UI_FONT.title, fontWeight: '600', flex: '1' })], { marginBottom: '3px' }),
    tabRow,
  ];

  if (compiled.featureFlags?.sceneModes) {
    const modeEntries = Object.entries(compiled.manifest.sceneModes || {}).slice(
      0,
      compiled.manifest.ui?.nodeBudget?.maxModeButtons ?? 5
    );
    if (modeEntries.length > 0) {
      const activeMode = getActiveSceneMode(compiled, store);
      out.push(
        uiRow(
          modeEntries.map(([mKey, mDef]) =>
            uiBtn(
              mDef.label,
              () => actions.onSetSceneMode?.(mKey),
              {
                ...(activeMode?.key === mKey ? UI_THEME.accentBtn : UI_THEME.secondaryBtn),
                flex: '1',
                fontSize: UI_FONT.xxs,
                padding: '1px 4px',
              }
            )
          ),
          { marginBottom: '4px' }
        )
      );
      const sugKey = store.ui.suggestedSceneMode;
      const sugDef = sugKey ? compiled.manifest.sceneModes?.[sugKey] : undefined;
      if (sugKey && sugDef && sugKey !== activeMode?.key) {
        out.push(
          uiBox(
            [
              uiRow(
                [
                  uiText(`Switch mode to ${sugDef.label}?`, { fontSize: UI_FONT.xs, flex: '1' }),
                  uiBtn('Switch', () => actions.onSetSceneMode?.(sugKey), {
                    ...UI_THEME.accentBtn,
                    fontSize: UI_FONT.xxs,
                    padding: '1px 5px',
                  }),
                  uiBtn('✕', () => actions.onDismissSuggestedMode?.(), {
                    ...UI_THEME.secondaryBtn,
                    fontSize: UI_FONT.xxs,
                    padding: '1px 4px',
                  }),
                ],
                { alignItems: 'center' }
              ),
            ],
            UI_THEME.warnBox
          )
        );
      }
    }
  }

  const sugNpc = store.ui.suggestedNpc;
  if (sugNpc && sugNpc.name) {
    out.push(
      uiBox(
        [
          uiRow(
            [
              uiText(`Track ${sugNpc.name.slice(0, 14)}?`, { fontSize: UI_FONT.xs, flex: '1' }),
              uiBtn('+ AI', () => actions.onAcceptSuggestedNpc?.(true), {
                ...UI_THEME.accentBtn,
                fontSize: UI_FONT.xxs,
                padding: '1px 4px',
              }),
              uiBtn('Quick', () => actions.onAcceptSuggestedNpc?.(false), {
                ...UI_THEME.primaryBtn,
                fontSize: UI_FONT.xxs,
                padding: '1px 4px',
              }),
              uiBtn('✕', () => actions.onDismissSuggestedNpc?.(), {
                ...UI_THEME.secondaryBtn,
                fontSize: UI_FONT.xxs,
                padding: '1px 4px',
              }),
            ],
            { alignItems: 'center' }
          ),
        ],
        UI_THEME.warnBox
      )
    );
  }

  const sugHostiles = store.ui.suggestedHostiles;
  if (Array.isArray(sugHostiles) && sugHostiles.length > 0) {
    const firstAbove = sugHostiles.find((g) => g.outOfTier === 'above');
    const desc = sugHostiles
      .map((g) => `${g.count > 1 ? `${g.count}× ` : ''}${g.name.slice(0, 12)} (Lv.${g.level})${g.omittedCount ? ` +${g.omittedCount} bg` : ''}`)
      .join(', ');
    const btns: any[] = firstAbove
      ? [
          uiBtn(`Fight Lv.${firstAbove.level}`, () => actions.onAcceptSuggestedHostiles?.(false), {
            ...UI_THEME.dangerBtn,
            fontSize: UI_FONT.xxs,
            padding: '1px 4px',
          }),
          uiBtn(`Scale Lv.${firstAbove.idealLevel}`, () => actions.onAcceptSuggestedHostiles?.(true), {
            ...UI_THEME.accentBtn,
            fontSize: UI_FONT.xxs,
            padding: '1px 4px',
          }),
        ]
      : [
          uiBtn('Fight', () => actions.onAcceptSuggestedHostiles?.(false), {
            ...UI_THEME.dangerBtn,
            fontSize: UI_FONT.xxs,
            padding: '1px 5px',
          }),
        ];
    btns.push(
      uiBtn('✕', () => actions.onDismissSuggestedHostiles?.(), {
        ...UI_THEME.secondaryBtn,
        fontSize: UI_FONT.xxs,
        padding: '1px 4px',
      })
    );
    out.push(
      uiBox(
        [
          uiRow(
            [
              uiText(firstAbove ? `⚠ Out-of-tier: ${desc}` : `Foes: ${desc}`, { fontSize: UI_FONT.xs, flex: '1' }),
              ...btns,
            ],
            { alignItems: 'center' }
          ),
        ],
        UI_THEME.warnBox
      )
    );
  }

  const sugStage = store.ui.suggestedStage;
  if (sugStage && (sugStage.name || (sugStage.fields && Object.keys(sugStage.fields).length > 0))) {
    const label = sugStage.name
      ? sugStage.name.slice(0, 18)
      : Object.entries(sugStage.fields || {}).slice(0, 1).map(([k, v]) => `${k}=${v}`).join('');
    out.push(
      uiBox(
        [
          uiRow(
            [
              uiText(`Scene → "${label}"?`, { fontSize: UI_FONT.xs, flex: '1' }),
              uiBtn('Move', () => actions.onAcceptSuggestedStage?.(), {
                ...UI_THEME.primaryBtn,
                fontSize: UI_FONT.xxs,
                padding: '1px 5px',
              }),
              uiBtn('✕', () => actions.onDismissSuggestedStage?.(), {
                ...UI_THEME.secondaryBtn,
                fontSize: UI_FONT.xxs,
                padding: '1px 4px',
              }),
            ],
            { alignItems: 'center' }
          ),
        ],
        UI_THEME.warnBox
      )
    );
  }

  if (compiled.manifest.ui?.actorSwitcher) {
    const maxBtns = compiled.manifest.ui?.nodeBudget?.maxActorButtons ?? 4;
    const allActors = Object.values(store.actors);
    const alliedActors = allActors
      .filter((a) => !isEnemyActor(a))
      .sort((a, b) => {
        const aParty = a.playerControlled || a.faction === 'party' ? 0 : 1;
        const bParty = b.playerControlled || b.faction === 'party' ? 0 : 1;
        return aParty - bParty;
      })
      .slice(0, maxBtns);
    const sceneEnemies = allActors
      .filter((a) => isEnemyActor(a) && (a.inScene || a.id === store.activeActorId))
      .sort((a, b) => ((a.res?.hp ?? 1) > 0 ? 0 : 1) - ((b.res?.hp ?? 1) > 0 ? 0 : 1))
      .slice(0, maxBtns);

    if (alliedActors.length === 0 && sceneEnemies.length === 0) {
      const emptyBtns: any[] = [
        uiText('No characters yet — create one to begin.', { fontSize: UI_FONT.xs, flex: '1', opacity: '0.9' }),
        uiBtn('+ Create', () => actions.onAddActor?.(), { ...UI_THEME.accentBtn, fontSize: UI_FONT.xxs, padding: '1px 5px' }),
      ];
      if ((compiled.manifest.chargen?.length || 0) > 0) {
        emptyBtns.push(
          uiBtn('Wizard', () => actions.onStartChargen?.(), { ...UI_THEME.primaryBtn, fontSize: UI_FONT.xxs, padding: '1px 5px' })
        );
      }
      out.push(uiRow(emptyBtns, { marginBottom: '4px', alignItems: 'center' }));
    } else {
      const activeTurnActorId = store.turns?.active ? store.turns.order[store.turns.index]?.actorId : undefined;
      const switcherBtns = alliedActors.map((a) =>
        uiBtn(
          `${activeTurnActorId === a.id ? '▶ ' : ''}${a.name.slice(0, 10)}`,
          () => actions.onSwitchActor?.(a.id),
          {
            ...(a.id === store.activeActorId ? UI_THEME.accentBtn : UI_THEME.secondaryBtn),
            fontSize: UI_FONT.xxs,
            padding: '1px 4px',
          }
        )
      );
      switcherBtns.push(
        uiBtn('+', () => actions.onAddActor?.(), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xxs, padding: '1px 5px' })
      );
      out.push(uiRow(switcherBtns, { marginBottom: sceneEnemies.length > 0 ? '2px' : '4px' }));

      if (sceneEnemies.length > 0) {
        const foeBtns = sceneEnemies.map((a) => {
          const hpTag = a.resMax?.hp > 0 ? ((a.res?.hp ?? 0) <= 0 ? ' ✕' : ` ${a.res?.hp ?? 0}`) : '';
          return uiBtn(
            `${activeTurnActorId === a.id ? '▶ ' : ''}${a.name.slice(0, 9)}${hpTag}`,
            () => actions.onSwitchActor?.(a.id),
            {
              ...UI_THEME.dangerBtn,
              ...(a.id === store.activeActorId ? { backgroundColor: 'bg2', fontWeight: '600' } : {}),
              fontSize: UI_FONT.xxs,
              padding: '1px 4px',
            }
          );
        });
        out.push(
          uiRow(
            [uiText('Foes:', { fontSize: UI_FONT.xxs, opacity: '0.8', marginRight: '2px' }), ...foeBtns],
            { marginBottom: '4px', alignItems: 'center' }
          )
        );
      }
    }
  }

  const turnInfo = getCurrentTurnInfo(compiled, store);
  if (turnInfo.active && turnInfo.order.length > 0) {
    const orderText = turnInfo.order
      .slice(0, 8)
      .map((entry, idx) => {
        const a = store.actors[entry.actorId];
        const name = a ? a.name.slice(0, 11) : entry.actorId;
        const passTag = entry.pass > 1 ? ` (P${entry.pass})` : '';
        const deadTag = a && a.resMax?.hp > 0 && (a.res?.hp ?? 0) <= 0 ? ' ✕' : '';
        const label = `${name}${passTag}${deadTag}`;
        return idx === turnInfo.index ? `▶ ${label}` : label;
      })
      .join(' → ');
    out.push(
      uiBox(
        [uiText(`Turn Order (R${turnInfo.round}): ${orderText}`, { fontSize: UI_FONT.xxs, opacity: '0.95' })],
        {
          backgroundColor: 'bg1',
          borderLeft: '3px solid textHeadings',
          borderRadius: '4px',
          padding: '3px 6px',
          marginBottom: '4px',
        }
      )
    );
  }

  if (store.ui.pendingDecision) {
    out.push(
      uiBox(
        [
          uiText(`★ ${store.ui.pendingDecision.prompt || 'Decision required'}`, { fontSize: UI_FONT.lead, fontWeight: '600' }),
        ],
        UI_THEME.warnBox
      )
    );
  }
  if (store.ui.storyEditMissing) {
    out.push(
      uiBox(
        [
          uiRow(
            [
              uiText('⚠ Memory/AN sync paused (needs storyEdit)', { fontSize: UI_FONT.xs, flex: '1' }),
              uiBtn('Allow Memory/AN', () => actions.onSyncMemoryAndAn?.(true), {
                ...UI_THEME.accentBtn,
                fontSize: UI_FONT.xxs,
                padding: '1px 5px',
              }),
            ],
            { alignItems: 'center' }
          ),
        ],
        UI_THEME.warnBox
      )
    );
  } else if (store.ui.lorebookEditMissing) {
    out.push(
      uiBox(
        [
          uiRow(
            [
              uiText('⚠ Character Lorebook paused (needs lorebookEdit)', { fontSize: UI_FONT.xs, flex: '1' }),
              uiBtn('Allow Lorebook', () => actions.onAllowLorebookEdit?.(), {
                ...UI_THEME.accentBtn,
                fontSize: UI_FONT.xxs,
                padding: '1px 5px',
              }),
            ],
            { alignItems: 'center' }
          ),
        ],
        UI_THEME.warnBox
      )
    );
  }
  return out;
}

export function renderBottomBar(
  compiled: CompiledRuleset,
  store: StoreState,
  actions: Record<string, any> = {}
): any {
  const actor = store.actors[store.activeActorId];
  const computed = actor ? getActorComputed(compiled, store, actor.id) : null;
  const slotPen = actor ? computeSlotGroupPenalties(compiled, store, actor.id) : { dieMod: 0, resultMod: 0 };
  const evalCtx = actor && computed
    ? {
        actor,
        self: actor,
        attr: computed.attr,
        mod: computed.mod,
        derived: computed.derived,
        res: actor.res,
        resMax: actor.resMax,
        capabilities: computed.capabilities,
        stage: store.stage,
        world: store.world,
        settings: resolveSettingsMap(compiled, store),
        uniformPenalty: slotPen.dieMod,
        slotPenaltyDie: slotPen.dieMod,
        slotPenaltyResult: slotPen.resultMod,
      }
    : {};

  const statusBits: string[] = [];
  const activeMode = getActiveSceneMode(compiled, store);
  if (activeMode) {
    statusBits.push(`[${activeMode.def.label}]`);
  }
  const summaryExprs = compiled.manifest.ui?.bottomBar?.summaryExprs;
  if (actor && computed && Array.isArray(summaryExprs) && summaryExprs.length > 0) {
    for (const expr of summaryExprs.slice(0, 4)) {
      const val = evalExpr(expr, evalCtx).value;
      if (val !== undefined && val !== null && String(val).trim()) {
        statusBits.push(String(val));
      }
    }
  } else if (actor) {
    statusBits.push(actor.name);
    for (const rDef of getEffectiveResources(compiled, actor).slice(0, 3)) {
      statusBits.push(`${rDef.label} ${actor.res[rDef.key] ?? 0}`);
    }
  } else {
    statusBits.push('No character — create one in the character bar');
  }
  if (store.ui.primedCue) statusBits.push('★ Primed');

  const maxQa = compiled.manifest.ui?.bottomBar?.maxQuickActions ?? 5;
  const qaBtns: any[] = [];
  if (actor && computed) {
    for (const qa of (compiled.manifest.ui?.quickActions || []).slice(0, maxQa)) {
      if (qa.targetKind === 'safety' && compiled.featureFlags?.safetyOverride === false) continue;
      if (qa.when && !evalExpr(qa.when, evalCtx).value) continue;
      qaBtns.push(
        uiBtn(qa.label, () => actions.onQuickAction?.(qa), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.md, padding: '2px 6px' })
      );
    }
  }

  return {
    type: 'scriptPanel',
    id: 'ttrpg-bottom-bar',
    content: [
      uiCol([
        uiRow([uiText(statusBits.join('  ·  '), { fontSize: UI_FONT.lead, flex: '1', fontWeight: '600' })]),
        uiRow([
          ...qaBtns,
          {
            type: 'textInput',
            placeholder: '/command',
            style: { flex: '1', fontSize: UI_FONT.body },
            onChange: (v: string) => actions.onCmdInput?.(v),
          },
          uiBtn('Go', () => actions.onRunCmd?.(), { ...UI_THEME.accentBtn, fontSize: UI_FONT.base, padding: '2px 6px' }),
        ]),
      ]),
    ],
  };
}
