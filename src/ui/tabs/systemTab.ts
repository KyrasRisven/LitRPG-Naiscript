import { INTERPRETER_VERSION, LIMITS } from '../../core/limits.ts';
import type { CompiledRuleset, StoreState } from '../../core/types.ts';
import { buildAuthorNoteBlock, buildMemoryBlock } from '../../narrative/contextBuilder.ts';
import { uiBar, uiBox, uiBtn, uiRow, uiText, UI_FONT, UI_THEME } from '../primitives.ts';

export function renderSystemTab(compiled: CompiledRuleset, store: StoreState, actions: Record<string, any> = {}): any[] {
  const anMax = compiled.manifest.context?.maxAnChars ?? LIMITS.maxAnCharsDefault;
  const memMax = compiled.manifest.context?.maxMemoryChars ?? LIMITS.maxMemoryCharsDefault;
  const anLen = buildAuthorNoteBlock(compiled, store).length;
  const memLen = buildMemoryBlock(compiled, store).length;

  const activeCatLabel = store.activeCategoryName || 'Built-in';
  const manifestList = Array.isArray(store.availableManifests) ? store.availableManifests : [];
  const switcherNodes: any[] =
    manifestList.length > 1
      ? [
          uiRow(
            manifestList.slice(0, 6).map((m) =>
              uiBtn(
                m.name,
                () => actions.onSelectManifest?.(m.id, m.categoryId),
                {
                  ...(m.id === compiled.id && (m.categoryId ?? null) === (store.activeCategoryId ?? null)
                    ? UI_THEME.primaryBtn
                    : UI_THEME.secondaryBtn),
                  fontSize: UI_FONT.sm,
                  padding: '2px 5px',
                }
              )
            )
          ),
        ]
      : [];

  const out: any[] = [
    uiBox([
      uiText(`${compiled.manifest.name} [${activeCatLabel}] (v${INTERPRETER_VERSION} · ${compiled.contentHash})`, { fontSize: UI_FONT.lead, fontWeight: '600' }),
      ...switcherNodes,
      uiRow([
        uiBtn(`Undo (${(store.snapshots || []).length}/${LIMITS.maxSnapshots})`, () => actions.onUndo?.(), UI_THEME.secondaryBtn),
        uiBtn('Reload LB', () => actions.onReload?.(), UI_THEME.accentBtn),
      ]),
      uiRow([
        uiBtn(
          `Observer: ${store.ui.observerEnabled ? 'On' : 'Off'}`,
          () => actions.onToggleObserver?.(),
          { ...(store.ui.observerEnabled ? UI_THEME.primaryBtn : UI_THEME.secondaryBtn), flex: '1' }
        ),
        uiBtn('Run Observer', () => actions.onRunObserver?.(), UI_THEME.accentBtn),
      ], { marginTop: '3px' }),
      uiRow([
        uiBtn(
          `AI Planner: ${store.ui.aiPlannerEnabled ? 'On' : 'Off'}`,
          () => actions.onToggleAiPlanner?.(),
          { ...(store.ui.aiPlannerEnabled ? UI_THEME.primaryBtn : UI_THEME.secondaryBtn), flex: '1' }
        ),
        uiBtn('Plan AI Turn', () => actions.onRunAiPlanner?.(), UI_THEME.accentBtn),
      ], { marginTop: '3px' }),
    ]),
    uiBox([
      uiText('CONTEXT BUDGETS', { fontSize: UI_FONT.base, fontWeight: '600' }),
      uiBar('AN', anLen, anMax),
      uiBar('Memory', memLen, memMax),
      uiRow(
        [
          uiText(store.ui.storyEditMissing ? 'Sync: Needs storyEdit permission' : 'Sync: Active', { fontSize: UI_FONT.xs, flex: '1' }),
          uiBtn(
            store.ui.storyEditMissing ? 'Allow Memory/AN' : 'Sync Memory & AN',
            () => actions.onSyncMemoryAndAn?.(true),
            { ...(store.ui.storyEditMissing ? UI_THEME.accentBtn : UI_THEME.secondaryBtn), fontSize: UI_FONT.xxs, padding: '2px 5px' }
          ),
        ],
        { alignItems: 'center', marginTop: '3px' }
      ),
    ]),
  ];

  if (compiled.manifest.safetyOverride && compiled.featureFlags?.safetyOverride !== false) {
    out.push(
      uiBox([
        uiText(`Safety: ${(compiled.manifest.safetyOverride.lines || []).length} lines · ${(compiled.manifest.safetyOverride.veils || []).length} veils`, { fontSize: UI_FONT.body }),
        uiBtn(`Invoke ${compiled.manifest.safetyOverride.command || '/safeword'}`, () => actions.onSafetyOverride?.(), { ...UI_THEME.dangerBtn, width: '100%' }),
      ])
    );
  }

  const clearStep = store.ui.clearDataConfirmStep || 0;
  if (clearStep === 1) {
    out.push(
      uiBox([
        uiText('DATA MANAGEMENT', { fontSize: UI_FONT.base, fontWeight: '600' }),
        uiText('⚠ Clear loaded manifest, all characters, world, turns, logs, and LitRPG Memory/AN blocks?', { fontSize: UI_FONT.sm }),
        uiRow([
          uiBtn('Confirm Clear (1/2)', () => actions.onClearDataStep?.(2), { ...UI_THEME.dangerBtn, flex: '1' }),
          uiBtn('Cancel', () => actions.onClearDataCancel?.(), UI_THEME.secondaryBtn),
        ], { marginTop: '3px' }),
      ], UI_THEME.warnBox)
    );
  } else if (clearStep === 2) {
    out.push(
      uiBox([
        uiText('DATA MANAGEMENT', { fontSize: UI_FONT.base, fontWeight: '600' }),
        uiText('🚨 FINAL CONFIRMATION: Permanently erase all current LitRPG data?', { fontSize: UI_FONT.sm, fontWeight: '600' }),
        uiRow([
          uiBtn('Yes, Erase All (2/2)', () => actions.onClearAllData?.(), { ...UI_THEME.dangerBtn, flex: '1' }),
          uiBtn('Cancel', () => actions.onClearDataCancel?.(), UI_THEME.secondaryBtn),
        ], { marginTop: '3px' }),
      ], UI_THEME.warnBox)
    );
  } else {
    out.push(
      uiBox([
        uiText('DATA MANAGEMENT', { fontSize: UI_FONT.base, fontWeight: '600' }),
        uiBtn('Clear All Data', () => actions.onClearDataStep?.(1), { ...UI_THEME.dangerBtn, width: '100%' }),
      ])
    );
  }
  return out;
}
