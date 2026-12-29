import { LIMITS } from '../../core/limits.ts';
import type { CompiledRuleset, StoreState } from '../../core/types.ts';
import { formatStageSummary } from '../../engine/stage.ts';
import { projectStorytellerView } from '../../narrative/spoilerFirewall.ts';
import { uiBar, uiBox, uiBtn, uiClockPips, uiCol, uiRow, uiSection, uiText, UI_THEME } from '../primitives.ts';

export function renderPlayTab(compiled: CompiledRuleset, store: StoreState, actions: Record<string, any> = {}): any[] {
  const actor = store.actors[store.activeActorId];
  if (!actor) return [uiText('No active actor.')];
  const view = projectStorytellerView(compiled, store);
  const out: any[] = [];

  const resNodes: any[] = [];
  for (const rDef of (compiled.manifest.resources || []).slice(0, 6)) {
    const val = actor.res[rDef.key] ?? 0;
    const max = actor.resMax[rDef.key] ?? 0;
    const color = compiled.manifest.ui?.barColors?.[rDef.key] || 'textHeadings';
    resNodes.push(max > 0 ? uiBar(rDef.label, val, max, color) : uiText(`${rDef.label}: ${val}`, { fontSize: '0.72em' }));
  }
  for (const sc of view.stateCues.slice(0, 2)) {
    resNodes.push(uiText(`⚠ ${sc.text}`, { fontSize: '0.68em' }));
  }
  out.push(uiBox(resNodes));

  if (view.activeConstraints.length > 0) {
    out.push(
      uiBox(
        view.activeConstraints.slice(0, 4).map((c) => uiText(`• ${c.text}`, { fontSize: '0.7em' })),
        UI_THEME.warnBox
      )
    );
  }

  // Compact Stage & World collapsible section
  const stageDef = compiled.manifest.stage;
  const stageLines: any[] = [];
  if (stageDef) {
    stageLines.push(uiText(formatStageSummary(compiled, store), { fontSize: '0.68em' }));
  }
  stageLines.push(uiText(`Day ${store.world.day} · ${store.world.period} · ${store.world.weather}`, { fontSize: '0.66em', opacity: '0.88' }));
  const ctrlBtns: any[] = [];
  if (stageDef) {
    ctrlBtns.push(uiBtn(`Roll ${stageDef.label}`, () => actions.onGenerateStage?.(), { ...UI_THEME.accentBtn, fontSize: '0.64em', padding: '2px 4px' }));
  }
  if (stageDef?.encounterTableSize) {
    ctrlBtns.push(uiBtn('Encounter', () => actions.onRollEncounter?.(), { ...UI_THEME.secondaryBtn, fontSize: '0.64em', padding: '2px 4px' }));
  }
  ctrlBtns.push(
    uiBtn('+10m', () => actions.onAdvanceTime?.(10), { ...UI_THEME.secondaryBtn, fontSize: '0.64em', padding: '2px 4px' }),
    uiBtn('+1h', () => actions.onAdvanceTime?.(60), { ...UI_THEME.secondaryBtn, fontSize: '0.64em', padding: '2px 4px' }),
    uiBtn('Weather', () => actions.onRollWeather?.(), { ...UI_THEME.secondaryBtn, fontSize: '0.64em', padding: '2px 4px' })
  );
  stageLines.push(uiRow(ctrlBtns.slice(0, 5), { marginTop: '2px' }));
  out.push(uiSection('Stage & World', stageLines, 'ui.play.stageWorld', false));

  const tracks = compiled.manifest.tracks || [];
  if (tracks.length > 0) {
    out.push(
      uiBox(
        tracks.slice(0, 4).map((t) =>
          uiClockPips(t.label, store.tracks[t.key] ?? 0, t.segments ?? t.boxes ?? 6, (d) => actions.onTickTrack?.(t.key, d))
        )
      )
    );
  }

  const maxLog = compiled.manifest.ui?.nodeBudget?.maxLogEntries ?? LIMITS.maxLogEntriesDefault;
  const recent = (store.log || []).slice(-maxLog);
  if (recent.length > 0) {
    out.push(uiCol(recent.map((line) => uiText(`• ${line}`, { fontSize: '0.68em', opacity: '0.85' }))));
  }

  return out;
}
