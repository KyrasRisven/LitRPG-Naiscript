/**
 * Auto-renders a LitRPG-Naiscript RulesetManifest into a clean, human-readable
 * Markdown reference. Reusable for both `tri_state_core` and any genre
 * expansion overlay (`extends: 'tri_state_core'`).
 */

function cell(val) {
  if (val === undefined || val === null || val === '') return '—';
  return String(val).replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim();
}

function code(val) {
  if (val === undefined || val === null || val === '') return '—';
  return `\`${String(val).replace(/\|/g, '\\|').replace(/`/g, "'")}\``;
}

function codeList(arr) {
  if (!Array.isArray(arr) || arr.length === 0) return '—';
  return arr.map((x) => code(x)).join(', ');
}

function fmtStatMods(mods) {
  if (!mods || typeof mods !== 'object') return '';
  const entries = Object.entries(mods).filter(([, v]) => typeof v === 'number' && v !== 0);
  if (entries.length === 0) return '';
  return entries.map(([k, v]) => `${k} ${v > 0 ? '+' : ''}${v}`).join(', ');
}

function summarizeAction(act) {
  if (!act || typeof act !== 'object') return '';
  switch (act.op) {
    case 'delta_resource': {
      const expr = String(act.expr ?? '');
      const sign = expr.startsWith('-') || expr.startsWith('+') ? '' : '+';
      return `${sign}${expr} ${act.resource}`;
    }
    case 'apply_condition':
      return `apply \`${act.key}\`${act.durationExpr ? ` (${act.durationExpr} ${act.unit || ''})` : ''}`;
    case 'remove_condition':
      return `remove \`${act.key}\``;
    case 'grant_item':
      return `grant \`${act.itemKey}\``;
    case 'remove_item':
      return `remove \`${act.itemKey}\``;
    case 'add_trait':
      return `trait \`${act.trait}\``;
    case 'tick_track':
      return `tick \`${act.trackKey}\` +${act.expr}`;
    case 'remove_restraint':
      return `clear restraint \`${act.zoneOrKey || '*'}\``;
    case 'apply_restraint':
      return `apply restraint \`${act.restraintKey}\``;
    case 'set_item_mode':
      return `set mode \`${act.itemKey}\`→\`${act.mode}\``;
    case 'modify_tx':
      return `modify tx = \`${act.expr}\``;
    case 'prime_cue':
      return 'emit cue';
    default:
      return String(act.op || '');
  }
}

function summarizeActions(actions) {
  if (!Array.isArray(actions) || actions.length === 0) return '—';
  return cell(actions.map(summarizeAction).filter(Boolean).join('; '));
}

function anchor(title) {
  return title
    .toLowerCase()
    .replace(/[`'"().,:&/—–]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

export function renderManifestDataMarkdown(manifest, opts = {}) {
  const m = manifest || {};
  const sections = [];

  const addSection = (title, bodyLines) => {
    sections.push({ title, bodyLines });
  };

  // 1. Scene Modes & Stage Fields
  if ((m.sceneModes && Object.keys(m.sceneModes).length > 0) || (m.stage?.fields && m.stage.fields.length > 0)) {
    const lines = [];
    if (m.sceneModes && Object.keys(m.sceneModes).length > 0) {
      lines.push(`**Default Scene Mode:** ${code(m.defaultSceneMode || '—')}`, '');
      lines.push('| Mode Key | Label | Turns | AI Planner | Round Scale | Memory Stats | Loadout | Relations | Clothing State | Max Δ (Pool / Rel / Track) | Tracked Relationships | Tracked Clocks |');
      lines.push('| --- | --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | --- | --- |');
      for (const [k, sm] of Object.entries(m.sceneModes)) {
        const ctx = sm.context || {};
        const obs = sm.observer || {};
        lines.push(
          `| ${code(k)} | ${cell(sm.label)} | ${code(sm.turnsMode)} | ${code(sm.aiPlanner)} | ${code(sm.roundScale)} | ${ctx.includeNumericStatsInMemory ? 'Yes' : 'No'} | ${ctx.includeLoadoutInMemory ? 'Yes' : 'No'} | ${ctx.includeRelationsInMemory ? 'Yes' : 'No'} | ${obs.trackClothingState ? 'Yes' : 'No'} | ${cell(`${obs.maxDeltaPerTurn ?? '—'} / ${obs.maxRelationshipDeltaPerTurn ?? '—'} / ${obs.maxTrackDeltaPerTurn ?? '—'}`)} | ${codeList(obs.trackRelationships)} | ${codeList(obs.trackedTracks)} |`
        );
      }
      lines.push('');
    }
    if (Array.isArray(m.stage?.fields) && m.stage.fields.length > 0) {
      lines.push('### Stage Fields', '');
      lines.push('| Key | Label | Kind | Default | Options |');
      lines.push('| --- | --- | :---: | :---: | --- |');
      for (const f of m.stage.fields) {
        lines.push(`| ${code(f.key)} | ${cell(f.label)} | ${code(f.kind)} | ${code(f.defaultValue)} | ${codeList(f.options)} |`);
      }
    }
    addSection('Scene Modes & Stage Fields', lines);
  }

  // 2. Attributes & Derived Stats
  if ((Array.isArray(m.attributes) && m.attributes.length > 0) || (Array.isArray(m.derivedStats) && m.derivedStats.length > 0)) {
    const lines = [];
    if (Array.isArray(m.attributes) && m.attributes.length > 0) {
      lines.push('### Core Attributes', '');
      lines.push('| Key | Label | Short | Range | Default | Modifier Formula | Qualitative Benchmarks |');
      lines.push('| --- | --- | :---: | :---: | :---: | --- | --- |');
      for (const a of m.attributes) {
        const bms = Array.isArray(a.benchmarks)
          ? a.benchmarks.map((b) => `≤${b.max}: *${b.prose}*`).join('; ')
          : '—';
        lines.push(`| ${code(a.key)} | ${cell(a.label)} | ${cell(a.shortLabel)} | \`${a.min}–${a.max}\` | \`${a.defaultValue}\` | ${code(a.modExpr)} | ${cell(bms)} |`);
      }
      lines.push('');
    }
    if (Array.isArray(m.derivedStats) && m.derivedStats.length > 0) {
      lines.push('### Derived Stats', '');
      lines.push('| Key | Label | Formula | Bounds | HUD | Hookable |');
      lines.push('| --- | --- | --- | :---: | :---: | :---: |');
      for (const d of m.derivedStats) {
        const bounds = d.min !== undefined || d.max !== undefined ? `${d.min ?? '−∞'}..${d.max ?? '+∞'}` : '—';
        lines.push(`| ${code(d.key)} | ${cell(d.label)} | ${code(d.formulaExpr)} | \`${bounds}\` | ${d.showInHud ? 'Yes' : 'No'} | ${d.overrideHookable ? 'Yes' : 'No'} |`);
      }
    }
    addSection('Attributes & Derived Stats', lines);
  }

  // 3. Resources, Currencies & Clocks
  if ((Array.isArray(m.resources) && m.resources.length > 0) || (Array.isArray(m.tracks) && m.tracks.length > 0)) {
    const lines = [];
    if (Array.isArray(m.resources) && m.resources.length > 0) {
      lines.push('### Resources & Currencies', '');
      lines.push('| Key | Label | Kind | Direction | Min..Max | Start | Regen / Decay | Notes |');
      lines.push('| --- | --- | :---: | :---: | :---: | :---: | --- | --- |');
      for (const r of m.resources) {
        const notes = [];
        if (r.isDamagePool) notes.push('Damage pool');
        if (Array.isArray(r.denominations) && r.denominations.length > 0) {
          notes.push(`Units: ${r.denominations.map((d) => `${d.label} (×${d.ratioToBase})`).join(', ')}`);
        }
        if (r.decayBlockedWhen) notes.push(`Decay blocked when: \`${r.decayBlockedWhen}\``);
        if (r.onMaxCycle) {
          notes.push(`onMaxCycle→reset \`${r.onMaxCycle.resetToExpr}\`, counter \`${r.onMaxCycle.cycleCounterKey || '—'}\`, resist DC \`${r.onMaxCycle.resistDcExpr || '—'}\` (${summarizeActions(r.onMaxCycle.actions)})`);
        }
        if (Array.isArray(r.thresholds) && r.thresholds.length > 0) {
          notes.push(`Thresholds: ${r.thresholds.map((t) => `\`${t.when}\`→${summarizeActions(t.actions)}`).join('; ')}`);
        }
        const regenDecay = [
          r.regenPerHourExpr ? `regen/h: \`${r.regenPerHourExpr}\`` : '',
          r.decayPerMinuteExpr ? `decay/m: \`${r.decayPerMinuteExpr}\`` : '',
        ].filter(Boolean).join('; ') || '—';
        lines.push(`| ${code(r.key)} | ${cell(r.label)} | ${code(r.kind)} | ${code(r.direction)} | ${cell(`${r.min ?? '−∞'} .. ${r.maxExpr ?? '∞'}`)} | ${code(r.startExpr)} | ${cell(regenDecay)} | ${cell(notes.join(' · ') || '—')} |`);
      }
      lines.push('');
    }
    if (Array.isArray(m.tracks) && m.tracks.length > 0) {
      lines.push('### Clocks & Tracks', '');
      lines.push('| Key | Label | Style | Scope | Segments / Boxes | `onFull` |');
      lines.push('| --- | --- | :---: | :---: | :---: | --- |');
      for (const t of m.tracks) {
        const size = t.style === 'clock' ? `${t.segments}` : `${t.boxes}×${t.ticksPerBox || 1}`;
        lines.push(`| ${code(t.key)} | ${cell(t.label)} | ${code(t.style)} | ${code(t.scope)} | \`${size}\` | ${summarizeActions(t.onFull)} |`);
      }
    }
    addSection('Resources, Currencies & Clocks', lines);
  }

  // 4. Relationships & Safety Override
  if ((Array.isArray(m.relationships?.edgeTypes) && m.relationships.edgeTypes.length > 0) || m.safetyOverride) {
    const lines = [];
    if (Array.isArray(m.relationships?.edgeTypes) && m.relationships.edgeTypes.length > 0) {
      lines.push('### Directed Relationship Edges', '');
      lines.push('| Key | Label | Range | Default | Symmetric |');
      lines.push('| --- | --- | :---: | :---: | :---: |');
      for (const e of m.relationships.edgeTypes) {
        lines.push(`| ${code(e.key)} | ${cell(e.label)} | \`${e.min}..${e.max}\` | \`${e.defaultValue}\` | ${e.symmetric ? 'Yes' : 'No'} |`);
      }
      lines.push('');
    }
    if (m.safetyOverride) {
      const s = m.safetyOverride;
      lines.push('### Safety Override', '');
      lines.push(`- **Command:** ${code(s.command || '/safeword')} *(fadeToBlack: ${s.fadeToBlackOnTrigger ? 'Yes' : 'No'})*`);
      if (Array.isArray(s.lines) && s.lines.length > 0) lines.push(`- **Lines:** ${s.lines.map(cell).join('; ')}`);
      if (Array.isArray(s.veils) && s.veils.length > 0) lines.push(`- **Veils:** ${s.veils.map(cell).join('; ')}`);
      if (Array.isArray(s.actions) && s.actions.length > 0) lines.push(`- **Actions:** ${summarizeActions(s.actions)}`);
    }
    addSection('Relationships & Safety Override', lines);
  }

  // 5. Capabilities & Skills
  if ((Array.isArray(m.equipment?.capabilities) && m.equipment.capabilities.length > 0) || (m.skills?.skills && Object.keys(m.skills.skills).length > 0)) {
    const lines = [];
    if (Array.isArray(m.equipment?.capabilities) && m.equipment.capabilities.length > 0) {
      lines.push(`**Canonical Capabilities (${m.equipment.capabilities.length}):** ${codeList(m.equipment.capabilities)}`, '');
    }
    if (m.skills?.skills && Object.keys(m.skills.skills).length > 0) {
      lines.push('### Skills', '');
      lines.push('| Key | Label | Related Attrs | Combine | `pointCurveExpr` |');
      lines.push('| --- | --- | --- | :---: | --- |');
      for (const s of Object.values(m.skills.skills)) {
        const attrs = (s.relatedAttrs || []).map((r) => `\`${r.attr}\``).join(', ');
        lines.push(`| ${code(s.key)} | ${cell(s.label)} | ${attrs || '—'} | ${code(s.attrCombine)} | ${code(s.pointCurveExpr)} |`);
      }
    }
    addSection('Capabilities & Skills', lines);
  }

  // 6. Conditions
  if (m.conditions && Object.keys(m.conditions).length > 0) {
    const lines = [];
    lines.push('| Key | Label | Stacking | Mods / Die | Blocks Capabilities | Opposes / Precedence | Tick Effect | Narrative Cue |');
    lines.push('| --- | --- | :---: | --- | --- | --- | --- | --- |');
    for (const c of Object.values(m.conditions)) {
      const modParts = [];
      const sm = fmtStatMods(c.statMods);
      if (sm) modParts.push(sm);
      if (typeof c.dieMod === 'number' && c.dieMod !== 0) modParts.push(`die ${c.dieMod > 0 ? '+' : ''}${c.dieMod}`);
      if (typeof c.resultMod === 'number' && c.resultMod !== 0) modParts.push(`result ${c.resultMod > 0 ? '+' : ''}${c.resultMod}`);
      const rel = [
        Array.isArray(c.opposes) && c.opposes.length > 0 ? `opposes: ${codeList(c.opposes)}` : '',
        Array.isArray(c.precedenceKeys) && c.precedenceKeys.length > 0 ? `prec: ${codeList(c.precedenceKeys)}` : '',
      ].filter(Boolean).join('; ') || '—';
      const tick = c.tickIntervalExpr || c.onTick
        ? `${c.tickIntervalExpr ? `every ${c.tickIntervalExpr}m: ` : ''}${summarizeActions(c.onTick)}`
        : '—';
      lines.push(`| ${code(c.key)} | ${cell(c.label)} | ${code(c.stacking)} | ${cell(modParts.join(', ') || '—')} | ${codeList(c.blocksCapabilities)} | ${rel} | ${cell(tick)} | ${cell(c.narrative?.proseCue)} |`);
    }
    addSection('Conditions', lines);
  }

  // 7. Equipment Layers, Slot Groups & Wear Model
  if (m.equipment && (m.equipment.layers?.length || m.equipment.slotGroups?.length || m.equipment.defaultWearModel)) {
    const lines = [];
    if (Array.isArray(m.equipment.layers) && m.equipment.layers.length > 0) {
      lines.push('### Physical Layers', '');
      lines.push('| Order | Layer ID | `occludesLower` |');
      lines.push('| :---: | --- | :---: |');
      for (const l of [...m.equipment.layers].sort((a, b) => a.order - b.order)) {
        lines.push(`| ${l.order} | ${code(l.id)} | ${l.occludesLower ? 'Yes' : 'No'} |`);
      }
      lines.push('');
    }
    if (Array.isArray(m.equipment.slotGroups) && m.equipment.slotGroups.length > 0) {
      lines.push('### Slot Groups', '');
      lines.push('| ID | Label | Slots | Summary When Intact |');
      lines.push('| --- | --- | --- | --- |');
      for (const sg of m.equipment.slotGroups) {
        lines.push(`| ${code(sg.id)} | ${cell(sg.label)} | ${codeList((sg.slots || []).map((s) => s.key))} | ${cell(sg.memorySummaryWhenIntact)} |`);
      }
      lines.push('');
    }
    if (m.equipment.defaultWearModel) {
      const wm = m.equipment.defaultWearModel;
      lines.push('### Default Wear Model', '');
      lines.push(`- **Kind:** ${code(wm.kind)} · **Max:** \`${wm.max ?? '—'}\``);
      if (Array.isArray(wm.degradationBands) && wm.degradationBands.length > 0) {
        lines.push(`- **Degradation Bands:** ${wm.degradationBands.map((b) => `≤${b.maxPct}% **${b.label}**${fmtStatMods(b.statMods) ? ` (${fmtStatMods(b.statMods)})` : ''}`).join(' · ')}`);
      }
    }
    addSection('Equipment Layers, Slot Groups & Wear Model', lines);
  }

  // 8. Items Catalog
  if (m.items && Object.keys(m.items).length > 0) {
    const lines = [];
    lines.push('| Key | Name | Kind | Slot / Layer | Mods & Blocks | Modes / Timers / Actives | Summary |');
    lines.push('| --- | --- | :---: | --- | --- | --- | --- |');
    for (const it of Object.values(m.items)) {
      const modParts = [];
      const sm = fmtStatMods(it.statMods);
      if (sm) modParts.push(sm);
      if (typeof it.resultMod === 'number' && it.resultMod !== 0) modParts.push(`hit ${it.resultMod > 0 ? '+' : ''}${it.resultMod}`);
      if (typeof it.dieMod === 'number' && it.dieMod !== 0) modParts.push(`die ${it.dieMod > 0 ? '+' : ''}${it.dieMod}`);
      if (it.locked) modParts.push('locked');
      if (it.cursed) modParts.push('cursed');
      if (Array.isArray(it.blocksCapabilities) && it.blocksCapabilities.length > 0) {
        modParts.push(`blocks: ${it.blocksCapabilities.map((c) => `\`${c}\``).join(', ')}`);
      }
      const extras = [];
      if (Array.isArray(it.modes) && it.modes.length > 0) {
        extras.push(`Modes: ${it.modes.map((md) => `\`${md.id}\`${md.dotResource ? ` (+${md.dotResource.perMinute}/m ${md.dotResource.resource})` : ''}`).join(', ')}`);
      }
      if (Array.isArray(it.timers) && it.timers.length > 0) {
        extras.push(`Timers: ${it.timers.map((tm) => `\`${tm.id}\` (${tm.intervalMinutes ? `q${tm.intervalMinutes}m` : `+${tm.delayMinutes}m`}${tm.activeModes ? ` [${tm.activeModes.join('/')}]` : ''})`).join(', ')}`);
      }
      if (Array.isArray(it.activeActions) && it.activeActions.length > 0) {
        extras.push(`Actives: ${it.activeActions.map((aa) => `\`${aa.id}\``).join(', ')}`);
      }
      const slotLayer = [it.slot ? code(it.slot) : '', it.layerId ? `(${code(it.layerId)})` : ''].filter(Boolean).join(' ') || '—';
      lines.push(`| ${code(it.key)} | ${cell(it.name)} | ${code(it.kind)} | ${slotLayer} | ${cell(modParts.join('; ') || '—')} | ${cell(extras.join('; ') || '—')} | ${cell(it.summary)} |`);
    }
    addSection(`Items Catalog (${Object.keys(m.items).length})`, lines);
  }

  // 9. Restraints Catalog
  if (m.restraints?.restraints && Object.keys(m.restraints.restraints).length > 0) {
    const rs = m.restraints.restraints;
    const lines = [];
    lines.push(`**Tightness Penalty / Step:** \`${m.restraints.tightnessPenaltyPerStep ?? 0}\` · **Default Escape DC:** \`${m.restraints.defaultEscapeDc ?? '—'}\` · **Outer Layer Occlusion:** ${m.restraints.enforceOuterLayerOcclusion ? 'Yes' : 'No'}`, '');
    lines.push('| Key | Zones | Layer | Tightness | Wear | Cut-Res | Lock | Blocks Capabilities | Escape Methods |');
    lines.push('| --- | --- | --- | :---: | :---: | :---: | --- | --- | --- |');
    for (const [rk, r] of Object.entries(rs)) {
      const lock = r.lock ? `${r.lock.lockType}${r.lock.pickable ? ` (pick DC ${r.lock.pickDcExpr})` : ''}` : '—';
      const esc = (r.escapeMethods || []).map((em) => `\`${em.method}\`${em.dcExpr ? ` (${em.dcExpr})` : ''}`).join(', ') || '—';
      lines.push(`| ${code(rk)} | ${codeList(r.zones)} | ${code(r.layerId)} | \`${r.tightness}/${r.maxTightness ?? r.tightness}\` | \`${typeof r.wear === 'number' ? r.wear : '—'}\` | ${r.cutResistant ? 'Yes' : 'No'} | ${cell(lock)} | ${codeList(r.blocksCapabilities)} | ${esc} |`);
    }
    addSection(`Restraints Catalog (${Object.keys(rs).length})`, lines);
  }

  // 10. Roles, Core Paths, Powers & Traits
  if (
    (m.roles && Object.keys(m.roles).length > 0) ||
    (m.classes && Object.keys(m.classes).length > 0) ||
    (m.powers && Object.keys(m.powers).length > 0) ||
    (Array.isArray(m.traits) && m.traits.length > 0)
  ) {
    const lines = [];
    if (m.roles && Object.keys(m.roles).length > 0) {
      lines.push('### Roles', '');
      lines.push('| Key | Label | Classes Allowed | Description |');
      lines.push('| --- | --- | :---: | --- |');
      for (const r of Object.values(m.roles)) {
        lines.push(`| ${code(r.key)} | ${cell(r.label)} | ${r.allowClasses ? 'Yes' : 'No'} | ${cell(r.description)} |`);
      }
      lines.push('');
    }
    if (m.classes && Object.keys(m.classes).length > 0) {
      lines.push('### Core Paths / Classes', '');
      lines.push('| Key | Label | Primary Attrs | Starter Skills | Starter Items | Features (Level) |');
      lines.push('| --- | --- | --- | --- | --- | --- |');
      for (const c of Object.values(m.classes)) {
        const items = (c.startingItems || []).map((i) => code(i.key || i.name)).join(', ') || '—';
        const feats = (c.features || []).map((f) => `Lv.${f.level} **${f.label}**`).join(', ') || '—';
        lines.push(`| ${code(c.key)} | ${cell(c.label)} | ${codeList(c.primaryAttrs)} | ${codeList(c.startingSkills)} | ${items} | ${feats} |`);
      }
      lines.push('');
    }
    if (m.powers && Object.keys(m.powers).length > 0) {
      lines.push(`### Powers & Perks (${Object.keys(m.powers).length})`, '');
      lines.push('| Key | Name | Mods | Summary |');
      lines.push('| --- | --- | --- | --- |');
      for (const p of Object.values(m.powers)) {
        lines.push(`| ${code(p.key)} | ${cell(p.name)} | ${cell(fmtStatMods(p.statMods) || '—')} | ${cell(p.summary)} |`);
      }
      lines.push('');
    }
    if (Array.isArray(m.traits) && m.traits.length > 0) {
      lines.push('### Traits', '');
      lines.push('| Key | Name | Bypass Capabilities | Summary |');
      lines.push('| --- | --- | --- | --- |');
      for (const t of m.traits) {
        lines.push(`| ${code(t.key)} | ${cell(t.name)} | ${codeList(t.bypassCapabilities)} | ${cell(t.summary)} |`);
      }
    }
    addSection('Roles, Core Paths, Powers & Traits', lines);
  }

  // 11. Achievements
  if (m.achievements && Object.keys(m.achievements).length > 0) {
    const lines = [];
    lines.push('| Key | Title | Type | Modes | Criteria / `when` | Rewards (`onUnlock`) |');
    lines.push('| --- | --- | :---: | --- | --- | --- |');
    for (const a of Object.values(m.achievements)) {
      const type = a.aiEvaluated ? 'AI-Evaluated' : 'Deterministic';
      const cond = a.when ? `${cell(a.criteria)} (\`${a.when}\`)` : cell(a.criteria);
      lines.push(`| ${code(a.key)} | ${cell(a.title)} | ${type} | ${codeList(a.modes)} | ${cond} | ${summarizeActions(a.onUnlock)} |`);
    }
    addSection(`Achievements (${Object.keys(m.achievements).length})`, lines);
  }

  // 12. Checks, Spend Actions, Defeat Conditions & Chargen
  if (m.resolution || (Array.isArray(m.spendActions) && m.spendActions.length > 0) || (Array.isArray(m.chargen) && m.chargen.length > 0)) {
    const lines = [];
    if (m.resolution?.checks && Object.keys(m.resolution.checks).length > 0) {
      lines.push('### Checks', '');
      lines.push('| ID | Label | Mode | Default DC | `totalExpr` | Outcomes |');
      lines.push('| --- | --- | :---: | :---: | --- | --- |');
      for (const ch of Object.values(m.resolution.checks)) {
        const outs = (ch.outcomes || []).map((o) => `\`${o.id}\`: ${o.label}`).join(', ') || '—';
        lines.push(`| ${code(ch.id)} | ${cell(ch.label)} | ${code(ch.mode)} | ${ch.defaultDc !== undefined ? `\`${ch.defaultDc}\`` : '—'} | ${code(ch.totalExpr)} | ${cell(outs)} |`);
      }
      lines.push('');
    }
    if (Array.isArray(m.resolution?.defeatConditions) && m.resolution.defeatConditions.length > 0) {
      lines.push('### Defeat / Subdual Conditions', '');
      lines.push('| ID | Label | Priority | `when` | Actions |');
      lines.push('| --- | --- | :---: | --- | --- |');
      for (const dc of m.resolution.defeatConditions) {
        lines.push(`| ${code(dc.id)} | ${cell(dc.label)} | \`${dc.priority}\` | ${code(dc.when)} | ${summarizeActions(dc.actions)} |`);
      }
      lines.push('');
    }
    if (Array.isArray(m.spendActions) && m.spendActions.length > 0) {
      lines.push('### Spend Actions', '');
      lines.push('| ID | Label | Timing | Cost | Effect |');
      lines.push('| --- | --- | :---: | --- | --- |');
      for (const sa of m.spendActions) {
        lines.push(`| ${code(sa.id)} | ${cell(sa.label)} | ${code(sa.timing)} | \`${sa.costExpr} ${sa.resource}\` | ${summarizeActions(sa.actions)} |`);
      }
      lines.push('');
    }
    if (Array.isArray(m.chargen) && m.chargen.length > 0) {
      lines.push('### Character Generation Steps', '');
      lines.push('| Step | ID | Label | Kind |');
      lines.push('| :---: | --- | --- | --- |');
      m.chargen.forEach((st, idx) => {
        lines.push(`| ${idx + 1} | ${code(st.id)} | ${cell(st.label)} | ${code(st.kind)} |`);
      });
    }
    addSection('Checks, Spend Actions, Defeat Conditions & Chargen', lines);
  }

  // 12b. Scaling & Reference Tables
  if (m.tables && Object.keys(m.tables).length > 0) {
    const tableEntries = Object.entries(m.tables);
    const lines = [];
    for (const [tKey, tDef] of tableEntries) {
      lines.push(`### ${cell(tDef.label || tKey)} (${code(tKey)})`, '');
      const metaParts = [];
      if (tDef.kind) metaParts.push(`Kind: ${code(tDef.kind)}`);
      if (tDef.dice) metaParts.push(`Dice: ${code(tDef.dice)}`);
      if (metaParts.length > 0) lines.push(metaParts.join(' · '), '');

      if (Array.isArray(tDef.entries) && tDef.entries.length > 0) {
        let colKeys = [];
        if (Array.isArray(tDef.columns) && tDef.columns.length > 0) {
          colKeys = tDef.columns;
        } else {
          const seen = new Set();
          for (const e of tDef.entries) {
            if (e.values && typeof e.values === 'object') {
              for (const k of Object.keys(e.values)) seen.add(k);
            }
          }
          colKeys = [...seen];
        }
        const hasNotes = tDef.entries.some((e) => Boolean(e.proseCue));
        const headers = ['Range', 'Label', ...colKeys.map((k) => code(k)), ...(hasNotes ? ['Notes'] : [])];
        const aligns = ['---', '---', ...colKeys.map(() => '---'), ...(hasNotes ? ['---'] : [])];
        lines.push(`| ${headers.join(' | ')} |`);
        lines.push(`| ${aligns.join(' | ')} |`);
        for (const e of tDef.entries) {
          const vals = e.values || {};
          const row = [
            code(e.range),
            cell(e.label),
            ...colKeys.map((k) => {
              const v = vals[k];
              if (v === undefined || v === null || v === '') return '—';
              return typeof v === 'number' ? code(v) : cell(v);
            }),
            ...(hasNotes ? [cell(e.proseCue)] : []),
          ];
          lines.push(`| ${row.join(' | ')} |`);
        }
        lines.push('');
      }
    }
    addSection(`Scaling & Reference Tables (${tableEntries.length})`, lines);
  }

  // 13. Hooks, Observer Routing & UI / Context Summary
  if ((Array.isArray(m.hooks) && m.hooks.length > 0) || (Array.isArray(m.observer?.doIntentCategories) && m.observer.doIntentCategories.length > 0) || m.context) {
    const lines = [];
    if (Array.isArray(m.hooks) && m.hooks.length > 0) {
      lines.push('### Ruleset Hooks', '');
      lines.push('| ID | Trigger | Priority | `when` | Actions |');
      lines.push('| --- | --- | :---: | --- | --- |');
      for (const h of m.hooks) {
        lines.push(`| ${code(h.id)} | ${code(h.trigger)} | \`${h.priority ?? 0}\` | ${code(h.when)} | ${summarizeActions(h.actions)} |`);
      }
      lines.push('');
    }
    if (Array.isArray(m.observer?.doIntentCategories) && m.observer.doIntentCategories.length > 0) {
      lines.push('### Observer Intent Routing', '');
      lines.push('| Intent Key | Routes To | Description |');
      lines.push('| --- | --- | --- |');
      for (const ic of m.observer.doIntentCategories) {
        lines.push(`| ${code(ic.key)} | ${code(ic.routeToCheckId)} | ${cell(ic.description)} |`);
      }
      lines.push('');
    }
    if (m.context || m.progression) {
      lines.push('### Progression & Context Budgets', '');
      if (m.progression) {
        lines.push(`- **Progression:** \`${m.progression.mode}\` · \`xpCurveExpr\`: ${code(m.progression.xpCurveExpr)} · \`maxLevelsPerSession\`: \`${m.progression.maxLevelsPerSession ?? '—'}\``);
      }
      if (m.context) {
        lines.push(`- **Context Budgets:** Memory \`${m.context.maxMemoryChars ?? '—'}\` chars · AN \`${m.context.maxAnChars ?? '—'}\` chars · In-Scene Actors \`${m.context.maxInSceneActors ?? '—'}\``);
      }
      if (m.companionSync) {
        lines.push(`- **Companion Sync:** Default role ${code(m.companionSync.castDefaultRole)} · WTH minute sync: ${m.companionSync.timeTickOnWthMinutes ? 'Yes' : 'No'}`);
      }
    }
    addSection('Hooks, Observer Routing & Context Summary', lines);
  }

  // Assemble document
  const out = [];
  out.push(`# ${m.name || m.id} — Lorebook Data Reference`);
  out.push('');
  const meta = [
    `**ID:** \`${m.id}\``,
    `**Version:** \`v${m.version}\``,
    `**Schema:** \`v${m.schemaVersion}\``,
  ];
  if (m.extends) meta.push(`**Extends:** \`${m.extends}\``);
  out.push(`> ${meta.join(' · ')}`);
  if (m.description) out.push(`> ${cell(m.description)}`);
  const genParts = [];
  if (opts.lorebookRel) genParts.push(`\`${opts.lorebookRel}\``);
  if (opts.builderRel) genParts.push(`\`${opts.builderRel}\``);
  out.push(`> *Auto-generated from ${genParts.length > 0 ? genParts.join(' via ') : 'manifest source'}. Do not edit by hand — rebuild the lorebook to update.*`);
  out.push('');

  if (sections.length > 0) {
    out.push('## Table of Contents', '');
    for (const s of sections) {
      out.push(`- [${s.title}](#${anchor(s.title)})`);
    }
    out.push('');
  }

  for (const s of sections) {
    out.push('---', '', `## ${s.title}`, '', ...s.bodyLines, '');
  }

  return `${out.join('\n').trimEnd()}\n`;
}
