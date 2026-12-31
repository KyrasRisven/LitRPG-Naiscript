import { createRng } from '../core/rng.ts';
import type {
  ActorRuntimeState,
  AttributeDef,
  CheckDef,
  ClassDef,
  ClassFeatureDef,
  CompiledRuleset,
  DerivedStatDef,
  ProfileFieldDef,
  ResourceDef,
  Rng,
  RoleDef,
  RuleHook,
  SpendActionDef,
  StoreState,
} from '../core/types.ts';
import { evalExpr } from '../expr/evaluator.ts';

type ActorOrRoleRef = Pick<ActorRuntimeState, 'role' | 'archetypes'> & Partial<Pick<ActorRuntimeState, 'level' | 'archetypeLevels' | 'profileMods'>>;

export function getRoleDef(compiled: CompiledRuleset, roleKey?: string): RoleDef | undefined {
  if (!roleKey) return undefined;
  return compiled.manifest.roles?.[roleKey];
}

export function getRoleLabel(compiled: CompiledRuleset, roleKey?: string): string {
  const rd = getRoleDef(compiled, roleKey);
  return rd?.label || roleKey || '';
}

export function findClassDef(compiled: CompiledRuleset, keyOrLabel?: string): ClassDef | undefined {
  if (!keyOrLabel) return undefined;
  const classes = compiled.manifest.classes;
  if (!classes) return undefined;
  if (classes[keyOrLabel]) return classes[keyOrLabel];
  const low = String(keyOrLabel).trim().toLowerCase();
  for (const cls of Object.values(classes)) {
    if (cls.key.toLowerCase() === low || cls.label.toLowerCase() === low) {
      return cls;
    }
  }
  return undefined;
}

export function resolveActorClasses(compiled: CompiledRuleset, actor: ActorOrRoleRef): ClassDef[] {
  const out: ClassDef[] = [];
  for (const name of actor.archetypes || []) {
    const cls = findClassDef(compiled, name);
    if (cls && !out.some((x) => x.key === cls.key)) out.push(cls);
  }
  return out;
}

export function isClassAllowedForRole(compiled: CompiledRuleset, cls: ClassDef, roleKey?: string): boolean {
  const roleDef = getRoleDef(compiled, roleKey);
  if (roleDef?.allowClasses === false) return false;
  if (Array.isArray(roleDef?.allowedClasses) && roleDef!.allowedClasses.length > 0) {
    if (!roleDef!.allowedClasses.includes(cls.key)) return false;
  }
  if (Array.isArray(cls.allowedRoles) && cls.allowedRoles.length > 0) {
    if (!roleKey || !cls.allowedRoles.includes(roleKey)) return false;
  }
  return true;
}

export function getClassesForRole(compiled: CompiledRuleset, roleKey?: string): ClassDef[] {
  const classes = compiled.manifest.classes;
  if (!classes) return [];
  const roleDef = getRoleDef(compiled, roleKey);
  if (roleDef?.allowClasses === false) return [];
  return Object.values(classes).filter((cls) => isClassAllowedForRole(compiled, cls, roleKey));
}

export function getEffectiveAttributes(compiled: CompiledRuleset, actorOrRole: ActorOrRoleRef): AttributeDef[] {
  const roleDef = getRoleDef(compiled, actorOrRole.role);
  const classes = resolveActorClasses(compiled, actorOrRole);
  const filterSet =
    Array.isArray(roleDef?.attributes) && roleDef!.attributes.length > 0
      ? new Set(roleDef!.attributes)
      : null;

  return (compiled.manifest.attributes || [])
    .filter((a) => !filterSet || filterSet.has(a.key))
    .map((a) => {
      let merged: AttributeDef = { ...a };
      const rOv = roleDef?.attributeOverrides?.[a.key];
      if (rOv) merged = { ...merged, ...rOv };
      for (const cls of classes) {
        const cOv = cls.attributeOverrides?.[a.key];
        if (cOv) merged = { ...merged, ...cOv };
      }
      return merged;
    });
}

export function getEffectiveDerivedStats(compiled: CompiledRuleset, actorOrRole: ActorOrRoleRef): DerivedStatDef[] {
  const roleDef = getRoleDef(compiled, actorOrRole.role);
  const classes = resolveActorClasses(compiled, actorOrRole);
  const filterSet =
    Array.isArray(roleDef?.derivedStats) && roleDef!.derivedStats.length > 0
      ? new Set(roleDef!.derivedStats)
      : null;

  return (compiled.manifest.derivedStats || [])
    .filter((d) => !filterSet || filterSet.has(d.key))
    .map((d) => {
      let merged: DerivedStatDef = { ...d };
      const rOv = roleDef?.derivedStatOverrides?.[d.key];
      if (rOv) merged = { ...merged, ...rOv };
      for (const cls of classes) {
        const cOv = cls.derivedStatOverrides?.[d.key];
        if (cOv) merged = { ...merged, ...cOv };
      }
      return merged;
    });
}

export function getEffectiveResources(compiled: CompiledRuleset, actorOrRole: ActorOrRoleRef): ResourceDef[] {
  const roleDef = getRoleDef(compiled, actorOrRole.role);
  const classes = resolveActorClasses(compiled, actorOrRole);
  const filterSet =
    Array.isArray(roleDef?.resources) && roleDef!.resources.length > 0
      ? new Set(roleDef!.resources)
      : null;

  const omittedSet =
    Array.isArray(actorOrRole.profileMods?.omittedResources) && actorOrRole.profileMods!.omittedResources!.length > 0
      ? new Set(actorOrRole.profileMods!.omittedResources!)
      : null;

  return (compiled.manifest.resources || [])
    .filter((r) => (!filterSet || filterSet.has(r.key)) && (!omittedSet || !omittedSet.has(r.key)))
    .map((r) => {
      let merged: ResourceDef = { ...r };
      const rOv = roleDef?.resourceOverrides?.[r.key];
      if (rOv) {
        if (rOv.maxExpr !== undefined) merged.maxExpr = rOv.maxExpr;
        if (rOv.startExpr !== undefined) merged.startExpr = rOv.startExpr;
        if (rOv.label !== undefined) merged.label = rOv.label;
      }
      for (const cls of classes) {
        const cOv = cls.resourceOverrides?.[r.key];
        if (cOv) {
          if (cOv.maxExpr !== undefined) merged.maxExpr = cOv.maxExpr;
          if (cOv.startExpr !== undefined) merged.startExpr = cOv.startExpr;
          if (cOv.label !== undefined) merged.label = cOv.label;
        }
      }
      return merged;
    });
}

export function getEffectiveChecks(compiled: CompiledRuleset, actor: ActorOrRoleRef): CheckDef[] {
  const all = Object.values(compiled.manifest.resolution?.checks || {}).filter((c) => {
    if (c.moduleFlag) return compiled.featureFlags?.[c.moduleFlag] !== false;
    return compiled.featureFlags?.deathSaves !== false || c.id !== 'death_save';
  });
  const roleDef = getRoleDef(compiled, actor.role);
  if (!Array.isArray(roleDef?.checks) || roleDef!.checks.length === 0) return all;
  const allowed = new Set(roleDef!.checks);
  return all.filter((c) => allowed.has(c.id));
}

export function getEffectiveSpendActions(compiled: CompiledRuleset, actor: ActorOrRoleRef): SpendActionDef[] {
  const all = compiled.manifest.spendActions || [];
  const roleDef = getRoleDef(compiled, actor.role);
  if (!Array.isArray(roleDef?.canSpendActions)) return all;
  const allowed = new Set<string>(roleDef!.canSpendActions);
  for (const cls of resolveActorClasses(compiled, actor)) {
    for (const id of cls.canSpendActions || []) allowed.add(id);
  }
  return all.filter((sa) => allowed.has(sa.id));
}

export function getEffectiveSlotGroups(
  compiled: CompiledRuleset,
  actor: ActorOrRoleRef
): CompiledRuleset['manifest']['equipment']['slotGroups'] {
  const all = compiled.manifest.equipment?.slotGroups || [];
  const roleDef = getRoleDef(compiled, actor.role);
  if (!Array.isArray(roleDef?.slotGroups)) return all;
  const allowed = new Set(roleDef!.slotGroups);
  return all.filter((g) => allowed.has(g.id));
}

export function getEffectiveProfileFields(
  compiled: CompiledRuleset,
  actor: ActorOrRoleRef
): ProfileFieldDef[] | undefined {
  const roleDef = getRoleDef(compiled, actor.role);
  if (Array.isArray(roleDef?.profileFields)) return roleDef!.profileFields;
  return compiled.manifest.ui?.profileFields;
}

export function formatProfileFieldVal(val: any, itemLabels?: string[]): string {
  if (Array.isArray(val)) {
    if (Array.isArray(itemLabels) && itemLabels.length > 0) {
      return val
        .map((item, idx) => (itemLabels[idx] ? `${itemLabels[idx]} ${String(item)}` : String(item)))
        .join(', ');
    }
    return val.join(', ');
  }
  return String(val ?? '');
}

export function getBehaviorHintPool(compiled: CompiledRuleset, actor: ActorOrRoleRef): string[] {
  const clsHints: string[] = [];
  for (const cls of resolveActorClasses(compiled, actor)) {
    for (const h of cls.aiBehaviorHints || []) {
      const clean = String(h || '').trim();
      if (clean && !clsHints.includes(clean)) clsHints.push(clean);
    }
  }
  if (clsHints.length > 0) return clsHints;
  const roleDef = getRoleDef(compiled, actor.role);
  const roleHints: string[] = [];
  for (const h of roleDef?.aiBehaviorHints || []) {
    const clean = String(h || '').trim();
    if (clean && !roleHints.includes(clean)) roleHints.push(clean);
  }
  return roleHints;
}

export function rollActorBehaviorHint(
  compiled: CompiledRuleset,
  actor: ActorRuntimeState,
  opts: { rng?: Rng; avoidCurrent?: boolean } = {}
): string | undefined {
  if (actor.playerControlled) return undefined;
  const pool = getBehaviorHintPool(compiled, actor);
  if (pool.length === 0) return undefined;
  const current = typeof actor.flags?.aiBehaviorHint === 'string' ? actor.flags.aiBehaviorHint.trim() : '';
  const candidates =
    opts.avoidCurrent && pool.length > 1 && current
      ? pool.filter((h) => h !== current)
      : pool;
  const src = candidates.length > 0 ? candidates : pool;
  const rng = opts.rng ?? createRng();
  const chosen = src[rng.rollDie(src.length) - 1];
  actor.flags.aiBehaviorHint = chosen;
  return chosen;
}

export function getActorClassFeatures(compiled: CompiledRuleset, actor: ActorOrRoleRef): ClassFeatureDef[] {
  const out: ClassFeatureDef[] = [];
  for (const cls of resolveActorClasses(compiled, actor)) {
    const clsLevel =
      actor.archetypeLevels?.[cls.label] ??
      actor.archetypeLevels?.[cls.key] ??
      actor.level ??
      1;
    for (const f of cls.features || []) {
      if ((f.level ?? 1) <= clsLevel) out.push(f);
    }
  }
  return out;
}

export function getActorRoleAndClassHooks(compiled: CompiledRuleset, actor?: ActorOrRoleRef): RuleHook[] {
  if (!actor) return [];
  const out: RuleHook[] = [];
  const roleDef = getRoleDef(compiled, actor.role);
  if (Array.isArray(roleDef?.hooks)) out.push(...roleDef!.hooks);
  for (const cls of resolveActorClasses(compiled, actor)) {
    if (Array.isArray(cls.hooks)) out.push(...cls.hooks);
  }
  for (const feat of getActorClassFeatures(compiled, actor)) {
    if (Array.isArray(feat.hooks)) out.push(...feat.hooks);
  }
  return out;
}

export function recalcActorResources(
  compiled: CompiledRuleset,
  actor: ActorRuntimeState,
  opts: { resetToStart?: boolean; rng?: Rng } = {}
): void {
  const rng = opts.rng ?? createRng();
  const effAttrs = getEffectiveAttributes(compiled, actor);
  const effAttrMap = new Map(effAttrs.map((a) => [a.key, a]));
  const mod: Record<string, number> = {};
  for (const a of compiled.manifest.attributes || []) {
    const def = effAttrMap.get(a.key) || a;
    const val = actor.attr[a.key] ?? def.defaultValue;
    mod[a.key] = Number(evalExpr(def.modExpr, { val, attr: actor.attr, mod, actor }, { rng }).value ?? 0);
  }

  const effDerived = getEffectiveDerivedStats(compiled, actor);
  const effDerivedMap = new Map(effDerived.map((d) => [d.key, d]));
  const derived: Record<string, number> = {};
  for (const k of compiled.derivedOrder) {
    const def = effDerivedMap.get(k);
    if (!def) continue;
    let v = Number(
      evalExpr(def.formulaExpr, { actor, attr: actor.attr, mod, derived, biometrics: actor.biometrics }, { rng }).value ?? 0
    );
    const pMod = actor.profileMods?.derivedMods?.[k];
    if (typeof pMod === 'number' && Number.isFinite(pMod)) v += pMod;
    if (typeof def.min === 'number') v = Math.max(def.min, v);
    if (typeof def.max === 'number') v = Math.min(def.max, v);
    derived[k] = v;
  }

  for (const ok of actor.profileMods?.omittedResources || []) {
    delete actor.res[ok];
    delete actor.resMax[ok];
  }

  const effRes = getEffectiveResources(compiled, actor);
  for (const r of effRes) {
    let maxVal = r.maxExpr
      ? Number(evalExpr(r.maxExpr, { actor, attr: actor.attr, mod, derived, res: actor.res }, { rng }).value ?? 0)
      : 0;
    const rMult = actor.profileMods?.resourceMults?.[r.key];
    if (typeof rMult === 'number' && Number.isFinite(rMult) && rMult > 0 && maxVal > 0) {
      maxVal = Math.max(1, Math.round(maxVal * rMult));
    }
    actor.resMax[r.key] = maxVal;
    const shouldReset = opts.resetToStart || !(r.key in actor.res);
    if (shouldReset) {
      if (r.startExpr === 'max') actor.res[r.key] = maxVal;
      else if (r.startExpr) {
        actor.res[r.key] = Number(evalExpr(r.startExpr, { actor, attr: actor.attr, mod, derived, res: actor.res }, { rng }).value ?? 0);
      } else {
        actor.res[r.key] = 0;
      }
    } else if (maxVal > 0 && r.direction === 'deplete' && actor.res[r.key] > maxVal) {
      actor.res[r.key] = maxVal;
    }
  }
}

export function applyClassToActor(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  classKeyOrLabel: string,
  opts: { replace?: boolean; level?: number; resetResources?: boolean; rng?: Rng } = {}
): { ok: boolean; message: string; cls?: ClassDef } {
  const actor = store.actors[actorId];
  if (!actor) return { ok: false, message: 'No active actor.' };
  const clsLabel = compiled.manifest.roles?.[actor.role]?.archetypeLabel || compiled.manifest.collections?.archetypes?.label || 'Archetype';
  const lvlLabel = compiled.manifest.progression?.levelLabel || 'Lv.';
  const cls = findClassDef(compiled, classKeyOrLabel);
  if (!cls) return { ok: false, message: `Unknown ${clsLabel.toLowerCase()} '${classKeyOrLabel}'.` };
  if (!isClassAllowedForRole(compiled, cls, actor.role)) {
    return {
      ok: false,
      message: `${clsLabel} '${cls.label}' is not allowed for role '${getRoleLabel(compiled, actor.role)}'.`,
    };
  }

  const roleDef = getRoleDef(compiled, actor.role);
  const allowDup = compiled.manifest.collections?.archetypes?.allowDuplicates !== false;
  const maxCount = roleDef?.classCount;
  const wasPresent = actor.archetypes.includes(cls.label) || actor.archetypes.includes(cls.key);

  if (opts.replace) {
    actor.archetypes = [cls.label];
    actor.archetypeLevels = { [cls.label]: opts.level ?? actor.level ?? 1 };
  } else {
    if (!allowDup && wasPresent) {
      return { ok: false, message: `${actor.name} already has ${clsLabel.toLowerCase()} '${cls.label}'.` };
    }
    if (typeof maxCount === 'number' && maxCount > 0 && actor.archetypes.length >= maxCount) {
      return { ok: false, message: `Role '${getRoleLabel(compiled, actor.role)}' allows at most ${maxCount} ${clsLabel.toLowerCase()}(s).` };
    }
    actor.archetypes.push(cls.label);
    actor.archetypeLevels[cls.label] = opts.level ?? 1;
  }

  if (!wasPresent && cls.statMods) {
    const attrMap = new Map((compiled.manifest.attributes || []).map((a) => [a.key, a]));
    for (const [k, delta] of Object.entries(cls.statMods)) {
      const aDef = attrMap.get(k);
      if (aDef && typeof delta === 'number') {
        actor.attr[k] = Math.max(aDef.min, Math.min(aDef.max, (actor.attr[k] ?? aDef.defaultValue) + delta));
      }
    }
  }

  if (cls.primaryAttrs?.length) actor.flags.primaryAttr = cls.primaryAttrs[0];
  if (typeof cls.hitDie === 'number') actor.flags.hitDie = cls.hitDie;
  if (cls.flagRolls) {
    const rng = opts.rng ?? createRng();
    for (const [fk, fExpr] of Object.entries(cls.flagRolls)) {
      if (typeof fExpr === 'string' && fExpr.trim()) {
        const rolled = Math.floor(Number(evalExpr(fExpr, { actor, attr: actor.attr, res: actor.res }, { rng }).value ?? 0));
        actor.flags[fk] = rolled;
        actor.flags[`${fk}Expr`] = fExpr;
      }
    }
  }
  if (Array.isArray(cls.aiBehaviorHints) && cls.aiBehaviorHints.length > 0) {
    rollActorBehaviorHint(compiled, actor, { rng: opts.rng });
  }

  for (const itm of cls.startingItems || []) {
    const key = String(itm.key || itm.name || 'item');
    if (!actor.inventory.some((x) => x.key === key)) {
      actor.inventory.push({ ...itm });
    }
  }
  const startSkillPts = cls.startingSkillPts ?? compiled.manifest.skills?.defaultStartingPts ?? 2;
  for (const sk of cls.startingSkills || []) {
    if (!actor.skillState[sk]) actor.skillState[sk] = { pts: startSkillPts };
  }

  recalcActorResources(compiled, actor, { resetToStart: Boolean(opts.resetResources), rng: opts.rng });
  store.stateRev++;
  return { ok: true, message: `${actor.name} is now ${cls.label} (${lvlLabel}${actor.archetypeLevels[cls.label]}).`, cls };
}

export function changeActorRole(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  roleKey: string,
  opts: { resetInventory?: boolean; rng?: Rng } = {}
): { ok: boolean; message: string } {
  const actor = store.actors[actorId];
  if (!actor) return { ok: false, message: 'No active actor.' };
  const roles = compiled.manifest.roles || {};
  const norm = String(roleKey || '').trim().toLowerCase();
  const matchedKey = Object.keys(roles).find(
    (k) => k.toLowerCase() === norm || roles[k].label.toLowerCase() === norm
  );
  if (Object.keys(roles).length > 0 && !matchedKey) {
    return { ok: false, message: `Unknown role '${roleKey}'. Available: ${Object.keys(roles).join(', ')}` };
  }
  const targetKey = matchedKey || roleKey;
  actor.role = targetKey;

  const roleDef = roles[targetKey];
  if (roleDef?.allowClasses === false) {
    actor.archetypes = [];
    actor.archetypeLevels = {};
  } else {
    actor.archetypes = actor.archetypes.filter((name) => {
      const cls = findClassDef(compiled, name);
      return !cls || isClassAllowedForRole(compiled, cls, targetKey);
    });
  }

  if (opts.resetInventory && roleDef) {
    actor.inventory = (roleDef.defaultInventory || []).map((item) => ({ ...item }));
  }

  const nextHint = rollActorBehaviorHint(compiled, actor, { rng: opts.rng });
  if (!nextHint && !actor.playerControlled && actor.flags.aiBehaviorHint !== undefined) {
    delete actor.flags.aiBehaviorHint;
  }

  recalcActorResources(compiled, actor, { resetToStart: true, rng: opts.rng });
  store.stateRev++;
  return { ok: true, message: `Changed ${actor.name}'s role to ${getRoleLabel(compiled, targetKey)}.` };
}

export function setActorPlayerControlled(
  compiled: CompiledRuleset,
  store: StoreState,
  actorId: string,
  enabled: boolean,
  opts: { rng?: Rng } = {}
): { ok: boolean; message: string } {
  const actor = store.actors[actorId];
  if (!actor) return { ok: false, message: 'No active actor.' };
  actor.playerControlled = enabled;
  if (enabled) {
    actor.flags.aiBehaviorHint = '';
    store.stateRev++;
    return { ok: true, message: `${actor.name} is now Player Controlled (AI behavior hints disabled).` };
  }
  if (!actor.flags.aiBehaviorHint) {
    rollActorBehaviorHint(compiled, actor, { rng: opts.rng });
  }
  store.stateRev++;
  const hintNote = actor.flags.aiBehaviorHint ? ` (AI Behavior: ${actor.flags.aiBehaviorHint})` : '';
  return { ok: true, message: `${actor.name} is now AI Controlled.${hintNote}` };
}
