import { INTERPRETER_VERSION, LIMITS } from '../../core/limits.ts';
import type { CompiledRuleset, StoreState } from '../../core/types.ts';
import {
  getContentCreatorTypes,
  listOverlayEntries,
} from '../../engine/homebrew.ts';
import {
  formatSettingValue,
  getVisibleSettings,
  resolveSettingsMap,
} from '../../engine/settings.ts';
import { buildAuthorNoteBlock, buildMemoryBlock } from '../../narrative/contextBuilder.ts';
import { uiBar, uiBox, uiBtn, uiRow, uiSection, uiText, UI_FONT, UI_THEME } from '../primitives.ts';

function chunkHbRows(items: any[], size: number): any[] {
  const rows: any[] = [];
  for (let i = 0; i < items.length; i += size) {
    rows.push(uiRow(items.slice(i, i + size), { marginBottom: '2px' }));
  }
  return rows;
}

function renderHomebrewStudio(
  compiled: CompiledRuleset,
  store: StoreState,
  actions: Record<string, any>
): any[] {
  const pd = store.ui.pendingDecision;
  const draft = pd.draft || {};
  const types = getContentCreatorTypes(compiled.manifest);
  const customEntries = listOverlayEntries(actions.getOverlay?.() || store.customOverlay);
  const mode = draft.mode || 'pick_type';
  const curType = types.find((t) => t.id === draft.typeId) || types[0];
  const aiEnabled = compiled.manifest.contentCreator?.aiDraftEnabled !== false;

  if (mode === 'pick_type') {
    const typeBtns = types.slice(0, 8).map((t) =>
      uiBtn(t.label, () => actions.onHomebrewSelectType?.(t.id), {
        ...UI_THEME.accentBtn,
        flex: '1',
        fontSize: UI_FONT.xs,
        padding: '3px 4px',
      })
    );
    return [
      uiBox([
        uiText('HOMEBREW STUDIO (New Entries Only)', { fontSize: UI_FONT.base, fontWeight: '600' }),
        uiText('Pick a type to create via wizard:', { fontSize: UI_FONT.xs, opacity: '0.85' }),
        ...chunkHbRows(typeBtns, 2),
        uiRow([
          ...(aiEnabled
            ? [uiBtn('AI Draft', () => actions.onHomebrewSetMode?.('ai'), { ...UI_THEME.primaryBtn, flex: '1', fontSize: UI_FONT.xs, padding: '2px 4px' })]
            : []),
          uiBtn('JSON', () => actions.onHomebrewSetMode?.('json'), { ...UI_THEME.secondaryBtn, flex: '1', fontSize: UI_FONT.xs, padding: '2px 4px' }),
          uiBtn(`Manage (${customEntries.length})`, () => actions.onHomebrewSetMode?.('manage'), { ...UI_THEME.secondaryBtn, flex: '1', fontSize: UI_FONT.xs, padding: '2px 4px' }),
        ], { marginTop: '3px' }),
        uiRow([
          uiBtn('Close', () => actions.onHomebrewClose?.(), { ...UI_THEME.dangerBtn, width: '100%', fontSize: UI_FONT.xs, padding: '2px 4px' }),
        ], { marginTop: '3px' }),
      ]),
    ];
  }

  if (mode === 'ai') {
    const typeChips = types.slice(0, 6).map((t) =>
      uiBtn(t.label.slice(0, 11), () => actions.onHomebrewField?.('typeId', t.id), {
        ...(draft.typeId === t.id ? UI_THEME.primaryBtn : UI_THEME.secondaryBtn),
        flex: '1',
        fontSize: UI_FONT.xxs,
        padding: '2px 3px',
      })
    );
    const errs = Array.isArray(draft.validationErrors) ? draft.validationErrors : [];
    return [
      uiBox([
        uiText(`AI DRAFT: ${curType?.label || 'Custom'}`, { fontSize: UI_FONT.base, fontWeight: '600' }),
        ...chunkHbRows(typeChips, 3),
        {
          type: 'multilineTextInput',
          placeholder: `Describe the ${types.length > 0 ? types.map((t) => t.label.toLowerCase()).join(', ') : 'custom entry'}...`,
          style: { width: '100%', minHeight: '64px', fontSize: UI_FONT.xs, marginTop: '3px' },
          onChange: (v: string) => actions.onHomebrewField?.('aiPromptText', v),
        },
        ...errs.slice(0, 2).map((e: string) => uiText(`⚠ ${e}`, { fontSize: UI_FONT.xxs, color: 'rgba(255,140,140,0.95)' })),
        uiRow([
          uiBtn('Generate Draft', () => actions.onHomebrewAiDraft?.(), { ...UI_THEME.primaryBtn, flex: '1', fontSize: UI_FONT.xs, padding: '2px 4px' }),
          uiBtn('Back', () => actions.onHomebrewSetMode?.('pick_type'), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xs, padding: '2px 4px' }),
        ], { marginTop: '3px' }),
      ]),
    ];
  }

  if (mode === 'json') {
    const secs = ['items', 'facilities', 'powers', 'conditions', 'restraints', 'tableAdditions'];
    const secChips = secs.map((s) =>
      uiBtn(s === 'tableAdditions' ? 'table' : s, () => actions.onHomebrewField?.('section', s), {
        ...(draft.section === s ? UI_THEME.primaryBtn : UI_THEME.secondaryBtn),
        flex: '1',
        fontSize: UI_FONT.xxs,
        padding: '2px 2px',
      })
    );
    const errs = Array.isArray(draft.validationErrors) ? draft.validationErrors : [];
    return [
      uiBox([
        uiText(`IMPORT JSON (${draft.section || 'items'})`, { fontSize: UI_FONT.base, fontWeight: '600' }),
        ...chunkHbRows(secChips, 3),
        {
          type: 'multilineTextInput',
          placeholder: '{"key":"hb_custom","name":"Custom Item","summary":"..."}',
          style: { width: '100%', minHeight: '72px', fontSize: UI_FONT.xxs, marginTop: '3px' },
          onChange: (v: string) => actions.onHomebrewField?.('rawJsonText', v),
        },
        ...errs.slice(0, 2).map((e: string) => uiText(`⚠ ${e}`, { fontSize: UI_FONT.xxs, color: 'rgba(255,140,140,0.95)' })),
        uiRow([
          uiBtn('Validate & Preview', () => actions.onHomebrewParseJson?.(), { ...UI_THEME.primaryBtn, flex: '1', fontSize: UI_FONT.xs, padding: '2px 4px' }),
          uiBtn('Back', () => actions.onHomebrewSetMode?.('pick_type'), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xs, padding: '2px 4px' }),
        ], { marginTop: '3px' }),
      ]),
    ];
  }

  if (mode === 'manage') {
    const pageSize = 4;
    const totalPages = Math.max(1, Math.ceil(customEntries.length / pageSize));
    const curPage = Math.max(0, Math.min(Number(draft.managePage) || 0, totalPages - 1));
    const pageItems = customEntries.slice(curPage * pageSize, (curPage + 1) * pageSize);
    const rows = pageItems.length > 0
      ? pageItems.map((it) =>
          uiRow([
            uiText(it.label.slice(0, 18), { fontSize: UI_FONT.xxs, flex: '1' }),
            ...(it.section !== 'tableAdditions'
              ? [uiBtn('+', () => actions.onHomebrewGrant?.(it.section, it.key), { ...UI_THEME.accentBtn, fontSize: UI_FONT.xxs, padding: '1px 4px' })]
              : []),
            uiBtn('Edit', () => actions.onHomebrewEdit?.(it.section, it.key, it.entryId), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xxs, padding: '1px 4px' }),
            uiBtn('Del', () => actions.onHomebrewDelete?.(it.section, it.key, it.entryId), { ...UI_THEME.dangerBtn, fontSize: UI_FONT.xxs, padding: '1px 4px' }),
          ], { alignItems: 'center', marginBottom: '2px' })
        )
      : [uiText('No custom entries yet.', { fontSize: UI_FONT.xs, opacity: '0.8' })];
    return [
      uiBox([
        uiText(`MANAGE CUSTOM (${customEntries.length})`, { fontSize: UI_FONT.base, fontWeight: '600' }),
        ...rows,
        ...(totalPages > 1
          ? [uiRow([
              uiBtn('◀', () => actions.onHomebrewField?.('managePage', Math.max(0, curPage - 1)), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xxs, padding: '1px 5px' }),
              uiText(`${curPage + 1}/${totalPages}`, { fontSize: UI_FONT.xxs, flex: '1', textAlign: 'center' }),
              uiBtn('▶', () => actions.onHomebrewField?.('managePage', Math.min(totalPages - 1, curPage + 1)), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xxs, padding: '1px 5px' }),
            ], { alignItems: 'center', marginTop: '2px' })]
          : []),
        uiRow([
          uiBtn('Export Overlay', () => actions.onHomebrewExport?.(), { ...UI_THEME.accentBtn, flex: '1', fontSize: UI_FONT.xs, padding: '2px 4px' }),
          uiBtn('Back', () => actions.onHomebrewSetMode?.('pick_type'), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xs, padding: '2px 4px' }),
        ], { marginTop: '3px' }),
      ]),
    ];
  }

  if (mode === 'wizard' && draft.step === 1) {
    const isTable = draft.section === 'tableAdditions';
    const isCostume = draft.section === 'items' && draft.kind === 'costume';
    return [
      uiBox([
        uiText(`${draft.isEdit ? 'EDIT' : 'NEW'} ${curType?.label || 'Entry'} (1/3)`, { fontSize: UI_FONT.base, fontWeight: '600' }),
        {
          type: 'textInput',
          placeholder: isTable
            ? 'Table entry label...'
            : curType?.aiExample?.name
              ? `Name (e.g. ${curType.aiExample.name})`
              : 'Name...',
          style: { width: '100%', fontSize: UI_FONT.xs, marginTop: '2px' },
          onChange: (v: string) => actions.onHomebrewField?.(isTable ? 'tableLabel' : 'name', v),
        },
        {
          type: 'textInput',
          placeholder: 'Short summary / effect cue...',
          style: { width: '100%', fontSize: UI_FONT.xs, marginTop: '2px' },
          onChange: (v: string) => actions.onHomebrewField?.('summary', v),
        },
        ...(isCostume
          ? [uiRow([
              uiBtn(draft.costumeCategory === 'accessory' ? 'Accessory (+)' : 'Primary Costume', () => actions.onHomebrewCycle?.('costumeCategory'), { ...UI_THEME.accentBtn, flex: '1', fontSize: UI_FONT.xxs, padding: '2px 4px' }),
              uiText(`Cost:`, { fontSize: UI_FONT.xxs }),
              { type: 'textInput', placeholder: String(draft.costExpr || '10'), style: { width: '48px', fontSize: UI_FONT.xxs }, onChange: (v: string) => actions.onHomebrewField?.('costExpr', v) },
            ], { alignItems: 'center', marginTop: '2px' })]
          : []),
        uiRow([
          uiBtn(`Slot: ${draft.slot || 'other'}`, () => actions.onHomebrewCycle?.('slot'), { ...UI_THEME.secondaryBtn, flex: '1', fontSize: UI_FONT.xxs, padding: '2px 4px' }),
          uiBtn(`Rate: ${draft.imageRating || 'general'}`, () => actions.onHomebrewCycle?.('imageRating'), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xxs, padding: '2px 4px' }),
        ], { marginTop: '2px' }),
        {
          type: 'textInput',
          placeholder: 'Appearance prose (optional)...',
          style: { width: '100%', fontSize: UI_FONT.xs, marginTop: '2px' },
          onChange: (v: string) => actions.onHomebrewField?.('prose', v),
        },
        {
          type: 'textInput',
          placeholder: `${compiled.manifest.appearanceConfig?.imageTagsLabel || 'Image'} tags (optional)...`,
          style: { width: '100%', fontSize: UI_FONT.xs, marginTop: '2px' },
          onChange: (v: string) => actions.onHomebrewField?.('imageTags', v),
        },
        uiRow([
          uiBtn('Next: Mechanics ▶', () => actions.onHomebrewStep?.(2), { ...UI_THEME.primaryBtn, flex: '1', fontSize: UI_FONT.xs, padding: '2px 4px' }),
          uiBtn('Back', () => actions.onHomebrewSetMode?.(draft.isEdit ? 'manage' : 'pick_type'), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xs, padding: '2px 4px' }),
        ], { marginTop: '3px' }),
      ]),
    ];
  }

  if (mode === 'wizard' && draft.step === 2) {
    if (draft.section === 'tableAdditions') {
      const listTables = Object.keys(compiled.manifest.tables || {}).filter(
        (tid) => compiled.manifest.tables![tid]?.kind === 'list_1d'
      );
      const tPageSize = 6;
      const tPages = Math.max(1, Math.ceil(listTables.length / tPageSize));
      const tCur = Math.max(0, Math.min(Number(draft.tablePage) || 0, tPages - 1));
      const tSlice = listTables.slice(tCur * tPageSize, (tCur + 1) * tPageSize);
      const tBtns = tSlice.map((tid) =>
        uiBtn(tid.slice(0, 14), () => actions.onHomebrewField?.('targetTableId', tid), {
          ...(draft.targetTableId === tid ? UI_THEME.primaryBtn : UI_THEME.secondaryBtn),
          flex: '1',
          fontSize: UI_FONT.xxs,
          padding: '2px 3px',
        })
      );
      return [
        uiBox([
          uiText('TARGET TABLE (2/3)', { fontSize: UI_FONT.base, fontWeight: '600' }),
          uiText(`Selected: ${draft.targetTableId || '(none)'}`, { fontSize: UI_FONT.xs }),
          ...chunkHbRows(tBtns, 2),
          ...(tPages > 1
            ? [uiRow([
                uiBtn('◀', () => actions.onHomebrewField?.('tablePage', Math.max(0, tCur - 1)), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xxs, padding: '1px 5px' }),
                uiText(`${tCur + 1}/${tPages}`, { fontSize: UI_FONT.xxs, flex: '1', textAlign: 'center' }),
                uiBtn('▶', () => actions.onHomebrewField?.('tablePage', Math.min(tPages - 1, tCur + 1)), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xxs, padding: '1px 5px' }),
              ], { alignItems: 'center', marginTop: '2px' })]
            : []),
          uiRow([
            uiBtn('Preview ▶', () => actions.onHomebrewBuildPreview?.(), { ...UI_THEME.primaryBtn, flex: '1', fontSize: UI_FONT.xs, padding: '2px 4px' }),
            uiBtn('◀ Back', () => actions.onHomebrewStep?.(1), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xs, padding: '2px 4px' }),
          ], { marginTop: '3px' }),
        ]),
      ];
    }

    const attrs = (compiled.manifest.attributes || []).slice(0, 6);
    const statRows = chunkHbRows(
      attrs.map((a) => {
        const curVal = Number(draft.statMods?.[a.key] ?? 0);
        return uiRow([
          uiText(`${a.shortLabel || a.key}:${curVal >= 0 ? `+${curVal}` : curVal}`, { fontSize: UI_FONT.xxs, flex: '1' }),
          uiBtn('-', () => actions.onHomebrewStatMod?.(a.key, -1), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xxs, padding: '0px 4px' }),
          uiBtn('+', () => actions.onHomebrewStatMod?.(a.key, 1), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xxs, padding: '0px 4px' }),
        ], { flex: '1', alignItems: 'center' });
      }),
      2
    );

    return [
      uiBox([
        uiText(`MECHANICS (2/3): ${draft.name || curType?.label}`, { fontSize: UI_FONT.base, fontWeight: '600' }),
        ...statRows,
        uiRow([
          uiBtn(`Check: ${draft.checkId || 'none'}`, () => actions.onHomebrewCycle?.('checkId'), { ...UI_THEME.secondaryBtn, flex: '1', fontSize: UI_FONT.xxs, padding: '2px 3px' }),
          uiText(`Die:${Number(draft.dieMod || 0) >= 0 ? `+${draft.dieMod || 0}` : draft.dieMod}`, { fontSize: UI_FONT.xxs }),
          uiBtn('-', () => actions.onHomebrewField?.('dieMod', Number(draft.dieMod || 0) - 1), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xxs, padding: '0px 4px' }),
          uiBtn('+', () => actions.onHomebrewField?.('dieMod', Number(draft.dieMod || 0) + 1), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xxs, padding: '0px 4px' }),
        ], { alignItems: 'center', marginTop: '2px' }),
        uiRow([
          uiBtn(draft.hasActiveAction ? 'Active Action: ON' : 'Active Action: OFF', () => actions.onHomebrewField?.('hasActiveAction', !draft.hasActiveAction), {
            ...(draft.hasActiveAction ? UI_THEME.accentBtn : UI_THEME.secondaryBtn),
            flex: '1',
            fontSize: UI_FONT.xxs,
            padding: '2px 4px',
          }),
          ...(draft.hasActiveAction
            ? [uiBtn(`Fx: ${draft.actionEffectKind}`, () => actions.onHomebrewCycle?.('actionEffectKind'), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xxs, padding: '2px 4px' })]
            : []),
        ], { marginTop: '2px' }),
        ...(draft.hasActiveAction
          ? [uiRow([
              { type: 'textInput', placeholder: 'Action label (e.g. Activate)', style: { flex: '1', fontSize: UI_FONT.xxs }, onChange: (v: string) => actions.onHomebrewField?.('actionLabel', v) },
              { type: 'textInput', placeholder: 'Expr (1d6)', style: { width: '58px', fontSize: UI_FONT.xxs }, onChange: (v: string) => actions.onHomebrewField?.('actionEffectExpr', v) },
            ], { marginTop: '2px' })]
          : []),
        uiRow([
          uiBtn('Preview ▶', () => actions.onHomebrewBuildPreview?.(), { ...UI_THEME.primaryBtn, flex: '1', fontSize: UI_FONT.xs, padding: '2px 4px' }),
          uiBtn('◀ Back', () => actions.onHomebrewStep?.(1), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xs, padding: '2px 4px' }),
        ], { marginTop: '3px' }),
      ]),
    ];
  }

  // mode === 'preview' (Step 3 — shared by Wizard, AI Draft, and JSON Import)
  const errs = Array.isArray(draft.validationErrors) ? draft.validationErrors : [];
  const def = draft.builtDef || {};
  const label = String(def.name || def.label || draft.builtKey || 'Draft');
  const sum = String(def.summary || def.proseCue || '');
  const canGrant = draft.section !== 'tableAdditions' && Boolean(store.actors[store.activeActorId]);
  return [
    uiBox([
      uiText(`PREVIEW (3/3): ${label}`, { fontSize: UI_FONT.base, fontWeight: '600' }),
      uiText(`Section: ${draft.section} · Key: ${draft.builtKey}`, { fontSize: UI_FONT.xxs, opacity: '0.85' }),
      ...(sum ? [uiText(sum, { fontSize: UI_FONT.xs })] : []),
      ...(def.appearance?.imageTags ? [uiText(`Tags: ${def.appearance.imageTags}`, { fontSize: UI_FONT.xxs, opacity: '0.85' })] : []),
      ...(errs.length > 0
        ? errs.slice(0, 3).map((e: string) => uiText(`✖ ${e}`, { fontSize: UI_FONT.xxs, color: 'rgba(255,140,140,0.95)' }))
        : [uiText('✓ Validated against base manifest', { fontSize: UI_FONT.xxs, color: 'textHeadings' })]),
      uiRow([
        uiBtn('Save to Lorebook', () => actions.onHomebrewSave?.(false), { ...UI_THEME.primaryBtn, flex: '1', fontSize: UI_FONT.xs, padding: '2px 4px' }),
        ...(canGrant
          ? [uiBtn('Save & Grant', () => actions.onHomebrewSave?.(true), { ...UI_THEME.accentBtn, flex: '1', fontSize: UI_FONT.xs, padding: '2px 4px' })]
          : []),
      ], { marginTop: '3px' }),
      uiRow([
        uiBtn('Copy JSON', () => actions.onHomebrewCopyJson?.(), { ...UI_THEME.secondaryBtn, flex: '1', fontSize: UI_FONT.xxs, padding: '2px 4px' }),
        uiBtn('◀ Back', () => actions.onHomebrewSetMode?.('pick_type'), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xxs, padding: '2px 4px' }),
        uiBtn('Cancel', () => actions.onHomebrewClose?.(), { ...UI_THEME.dangerBtn, fontSize: UI_FONT.xxs, padding: '2px 4px' }),
      ], { marginTop: '2px' }),
    ]),
  ];
}

export function renderSystemTab(compiled: CompiledRuleset, store: StoreState, actions: Record<string, any> = {}): any[] {
  if (store.ui.pendingDecision?.kind === 'homebrew') {
    return renderHomebrewStudio(compiled, store, actions);
  }

  const anMax = compiled.manifest.context?.maxAnChars ?? LIMITS.maxAnCharsDefault;
  const memMax = compiled.manifest.context?.maxMemoryChars ?? LIMITS.maxMemoryCharsDefault;
  const anLen = buildAuthorNoteBlock(compiled, store).length;
  const memLen = buildMemoryBlock(compiled, store).length;
  const customCount = listOverlayEntries(actions.getOverlay?.() || store.customOverlay).length;

  const activeCatLabel = store.activeCategoryName || (compiled.id === 'unloaded' ? 'None' : 'Built-in');
  const manifestList = Array.isArray(store.availableManifests) ? store.availableManifests : [];
  const extendedBaseIds = new Set(
    manifestList
      .map((m) => m.extends)
      .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
  );
  const selectableManifests = manifestList.filter((m) => !extendedBaseIds.has(m.id));
  const displayList = selectableManifests.length > 0 ? selectableManifests : manifestList;
  const showSwitcher = displayList.length > 1 || (compiled.id === 'unloaded' && displayList.length === 1);
  const switcherNodes: any[] = showSwitcher
    ? [
        uiRow(
          displayList.slice(0, 6).map((m) =>
            uiBtn(
              m.name,
              () => actions.onRequestSelectManifest?.(m.id, m.name, m.categoryId),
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
    : compiled.id === 'unloaded'
      ? [uiText('Import a Ruleset Manifest .lorebook file, then click Reload LB.', { fontSize: UI_FONT.xs, opacity: '0.85' })]
      : [];

  const pendLb = store.ui.pendingLorebookConfirm;
  const confirmLbNodes: any[] = pendLb
    ? [
        uiBox(
          [
            uiText(
              pendLb.kind === 'select'
                ? `⚠ Switch lorebook to ${pendLb.manifestName || pendLb.manifestId}? Current characters and session state will be reset.`
                : 'Reload Lorebook entries? Existing characters and session state will be preserved.',
              { fontSize: UI_FONT.xs }
            ),
            uiRow(
              [
                uiBtn(
                  pendLb.kind === 'select' ? 'Confirm Switch' : 'Confirm Reload',
                  () => actions.onConfirmLorebookAction?.(),
                  { ...UI_THEME.dangerBtn, flex: '1', fontSize: UI_FONT.xs, padding: '2px 5px' }
                ),
                uiBtn('Cancel', () => actions.onCancelLorebookAction?.(), {
                  ...UI_THEME.secondaryBtn,
                  fontSize: UI_FONT.xs,
                  padding: '2px 5px',
                }),
              ],
              { marginTop: '3px' }
            ),
          ],
          UI_THEME.warnBox
        ),
      ]
    : [];

  const out: any[] = [
    uiBox([
      uiText(`${compiled.manifest.name} [${activeCatLabel}] (v${INTERPRETER_VERSION} · ${compiled.contentHash})`, { fontSize: UI_FONT.lead, fontWeight: '600' }),
      ...switcherNodes,
      ...confirmLbNodes,
      uiRow([
        uiBtn(`Undo (${(store.snapshots || []).length}/${LIMITS.maxSnapshots})`, () => actions.onUndo?.(), UI_THEME.secondaryBtn),
        uiBtn('Reload LB', () => actions.onRequestReload?.(), UI_THEME.accentBtn),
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
      uiRow([
        ...(compiled.id !== 'unloaded' && compiled.manifest.storyStart?.enabled !== false
          ? [uiBtn('Start Story', () => actions.onOpenStoryStart?.(), { ...UI_THEME.primaryBtn, flex: '1' })]
          : []),
        uiBtn(`Homebrew Studio (${customCount})`, () => actions.onHomebrewOpen?.(), { ...UI_THEME.accentBtn, flex: '1' }),
      ], { marginTop: '3px' }),
    ]),
    uiBox([
      uiText('CONTEXT BUDGETS', { fontSize: UI_FONT.base, fontWeight: '600' }),
      uiBar('AN', anLen, anMax),
      uiBar('Memory', memLen, memMax),
      uiRow(
        [
          uiText(
            store.ui.storyEditMissing
              ? 'Sync: Needs storyEdit permission'
              : store.ui.lorebookEditMissing
                ? 'Sync: Needs lorebookEdit permission'
                : 'Sync: Active',
            { fontSize: UI_FONT.xs, flex: '1' }
          ),
          uiBtn(
            store.ui.storyEditMissing
              ? 'Allow Memory/AN'
              : store.ui.lorebookEditMissing
                ? 'Allow Lorebook'
                : 'Sync Memory & AN',
            () => (store.ui.lorebookEditMissing && !store.ui.storyEditMissing ? actions.onAllowLorebookEdit?.() : actions.onSyncMemoryAndAn?.(true)),
            { ...(store.ui.storyEditMissing || store.ui.lorebookEditMissing ? UI_THEME.accentBtn : UI_THEME.secondaryBtn), fontSize: UI_FONT.xxs, padding: '2px 5px' }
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
        uiBtn(`Invoke ${compiled.manifest.safetyOverride.command}`, () => actions.onSafetyOverride?.(), { ...UI_THEME.dangerBtn, width: '100%' }),
      ])
    );
  }

  const visibleSettings = getVisibleSettings(compiled, store);
  if (visibleSettings.length > 0 && compiled.id !== 'unloaded') {
    const curSettings = resolveSettingsMap(compiled, store);
    const sRows: any[] = visibleSettings.slice(0, 8).map((s) => {
      const val = curSettings[s.key];
      if (s.type === 'number') {
        return uiRow(
          [
            uiText(`${s.label}: ${val}`, { fontSize: UI_FONT.xs, flex: '1' }),
            uiBtn('-', () => actions.onCycleSetting?.(s.key, -1), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xxs, padding: '1px 6px' }),
            uiBtn('+', () => actions.onCycleSetting?.(s.key, 1), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.xxs, padding: '1px 6px' }),
          ],
          { alignItems: 'center', marginBottom: '2px' }
        );
      }
      const valStr = formatSettingValue(s, val);
      const isOn = s.type === 'boolean' && Boolean(val);
      return uiRow(
        [
          uiBtn(
            `${s.label}: ${valStr}${s.type === 'enum' ? ' ▸' : ''}`,
            () => actions.onCycleSetting?.(s.key, 1),
            { ...(isOn ? UI_THEME.primaryBtn : UI_THEME.secondaryBtn), flex: '1', fontSize: UI_FONT.xs, padding: '2px 5px' }
          ),
        ],
        { marginBottom: '2px' }
      );
    });
    sRows.push(
      uiRow(
        [
          uiBtn('Reset Defaults', () => actions.onResetSettings?.(), { ...UI_THEME.secondaryBtn, flex: '1', fontSize: UI_FONT.xxs, padding: '2px 4px' }),
        ],
        { marginTop: '2px' }
      )
    );
    out.push(uiSection(`Settings (${visibleSettings.length})`, sRows, 'ui.system.settings', true));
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
