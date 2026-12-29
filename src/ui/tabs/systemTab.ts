import { LIMITS } from '../../core/limits.ts';
import type { CompiledRuleset, StoreState } from '../../core/types.ts';
import { buildAuthorNoteBlock, buildMemoryBlock } from '../../narrative/contextBuilder.ts';
import { uiBar, uiBox, uiBtn, uiRow, uiText, UI_THEME } from '../primitives.ts';

export function renderSystemTab(compiled: CompiledRuleset, store: StoreState, actions: Record<string, any> = {}): any[] {
  const anMax = compiled.manifest.context?.maxAnChars ?? LIMITS.maxAnCharsDefault;
  const memMax = compiled.manifest.context?.maxMemoryChars ?? LIMITS.maxMemoryCharsDefault;
  const anLen = buildAuthorNoteBlock(compiled, store).length;
  const memLen = buildMemoryBlock(compiled, store).length;

  const out: any[] = [
    uiBox([
      uiText(`${compiled.manifest.name} (${compiled.contentHash})`, { fontSize: '0.74em', fontWeight: '600' }),
      uiRow([
        uiBtn(`Undo (${(store.snapshots || []).length}/${LIMITS.maxSnapshots})`, () => actions.onUndo?.(), UI_THEME.secondaryBtn),
        uiBtn('Reload LB', () => actions.onReload?.(), UI_THEME.accentBtn),
      ]),
    ]),
    uiBox([
      uiText('CONTEXT BUDGETS', { fontSize: '0.68em', fontWeight: '600' }),
      uiBar('AN', anLen, anMax),
      uiBar('Memory', memLen, memMax),
    ]),
  ];

  if (compiled.manifest.safetyOverride) {
    out.push(
      uiBox([
        uiText(`Safety: ${(compiled.manifest.safetyOverride.lines || []).length} lines · ${(compiled.manifest.safetyOverride.veils || []).length} veils`, { fontSize: '0.7em' }),
        uiBtn(`Invoke ${compiled.manifest.safetyOverride.command || '/safeword'}`, () => actions.onSafetyOverride?.(), { ...UI_THEME.dangerBtn, width: '100%' }),
      ])
    );
  }
  return out;
}
