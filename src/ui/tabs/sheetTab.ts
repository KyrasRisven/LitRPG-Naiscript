import type { CompiledRuleset, StoreState } from '../../core/types.ts';
import { computeSkillMod } from '../../engine/tracksSocial.ts';
import { projectStorytellerView } from '../../narrative/spoilerFirewall.ts';
import { getActorComputed } from '../../state/cache.ts';
import { uiBox, uiSection, uiText } from '../primitives.ts';

export function renderSheetTab(compiled: CompiledRuleset, store: StoreState, _actions: Record<string, any> = {}): any[] {
  const actor = store.actors[store.activeActorId];
  if (!actor) return [uiText('No active actor.')];
  const computed = getActorComputed(compiled, store, actor.id);
  const view = projectStorytellerView(compiled, store);

  const attrLines = (compiled.manifest.attributes || []).slice(0, 8).map((a) => {
    const val = computed.attr[a.key] ?? a.defaultValue;
    const m = computed.mod[a.key] ?? 0;
    return uiText(`${a.shortLabel || a.label}: ${val} (${m >= 0 ? `+${m}` : m})`, { fontSize: '0.72em' });
  });

  const out: any[] = [
    uiBox([
      uiText(`${actor.name} · Lv.${actor.level}`, { fontSize: '0.78em', fontWeight: '600' }),
      ...attrLines,
    ]),
  ];

  const skills = Object.values(compiled.manifest.skills?.skills || {}).slice(0, 6);
  if (skills.length > 0) {
    out.push(
      uiSection(
        'Skills',
        skills.map((s) => uiText(`${s.label}: ${computeSkillMod(compiled, store, actor.id, s.key)}`, { fontSize: '0.7em' })),
        'ui.sheet.skills',
        true
      )
    );
  }

  if (view.inSceneRelations.length > 0) {
    out.push(
      uiSection(
        'Relationships (inScene)',
        view.inSceneRelations.slice(0, 6).map((r) => uiText(`• ${r.text}`, { fontSize: '0.7em' })),
        'ui.sheet.rels',
        true
      )
    );
  }

  return out;
}
