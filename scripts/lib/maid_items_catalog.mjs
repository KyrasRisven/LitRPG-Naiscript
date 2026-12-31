// Structured mechanical catalog builder for all 215 in-tabletop Maid RPG d666 items & facilities.
// (#366 Master Screen is intentionally excluded because it requires IRL GM-swapping.)

const FACILITY_CODES = new Set([
  '266', '612', '613', '614', '615', '616', '621', '622', '623', '624', '625', '626',
  '631', '632', '633', '634', '644', '645', '646', '651', '652', '653', '655', '656',
  '661', '663', '664', '665', '666',
]);

function inferKind(labelText) {
  const low = String(labelText || '').toLowerCase();
  if (low.includes('(maid uniform')) return 'uniform';
  if (low.includes('(curse')) return 'curse';
  if (low.includes('(technique')) return 'technique';
  if (low.includes('(pet')) return 'pet';
  if (low.includes('(consumable')) return 'consumable';
  if (low.includes('(tool')) return 'tool';
  return 'equipment';
}

const ITEM_MECHANICS = {
  '111': { stressTakenMod: -2 },
  '112': {
    appearance: { prose: 'wearing a mysterious typical mask', imageTags: 'mask, face mask', slot: 'face_cover', priority: 78 },
    narrative: { exposeTo: 'an', proseCue: 'Typical Mask: if unseen (CUN 8+), Master cannot deduct Favor.', priority: 40 },
  },
  '113': {
    appearance: { prose: 'draped in a starry abyssal Black Hole Cloak', imageTags: 'black cloak, starry cloak, void cape', slot: 'outerwear', priority: 78, showBeneath: true },
    combat: { checkIds: ['combat'], when: 'defender && defender.res.stress >= (defender.derived.spirit / 2)', autoWinWhen: 'true' },
  },
  '114': {
    attributeOverrides: { Affection: { set: 0 } },
    statMods: { Athletics: 2 },
    hooks: [{ id: 'item_114_exp', trigger: 'onResourceDelta', when: "tx.resource == 'stress' && res.stress + tx.delta > derived.spirit", actions: [{ op: 'apply_condition', target: 'self', key: 'unconscious' }] }],
  },
  '115': {
    combat: { checkIds: ['combat'], autoWinWhen: 'defender && defender.attr.Athletics <= 2', autoFailWhen: 'defender && defender.attr.Athletics >= 4' },
  },
  '116': {
    appearance: { prose: 'piloting a sleek armored mecha suit', imageTags: 'mecha, power armor, glowing visor', slot: 'full_enclosure', priority: 86 },
    shieldPool: {
      key: 'mecha_armor',
      max: 20,
      onBreak: [
        { op: 'delta_resource', target: 'self', resource: 'stress', expr: '1d6', sourceTag: 'mecha_explosion' },
        { op: 'prime_cue', textExpr: "'Mecha Suit overloads and bursts open in a comical puff of smoke!'" },
      ],
    },
  },
  '121': { combat: { checkIds: ['combat'], dieRemap: { '1': 1, '2': 1, '3': 1, '4': 6, '5': 6, '6': 6 } } },
  '122': { combat: { checkIds: ['combat'], allowedAttrs: ['Luck', 'Cunning'] } },
  '123': { combat: { checkIds: ['combat'], stressDivisorMod: -1 } },
  '124': { combat: { checkIds: ['combat'], noDivideStress: true }, narrative: { exposeTo: 'an', proseCue: 'Chef of Destruction: actual cooking loses 1-2d6 Favor.', priority: 45 } },
  '125': { statMods: { Athletics: 1, Will: 1 }, onEquip: [{ op: 'add_trait', target: 'self', trait: 'Musclebound' }] },
  '126': { resourceGainMult: { favor: 2 }, narrative: { exposeTo: 'an', proseCue: 'Labored breathing and distracted while equipped.', priority: 50 } },
  '131': {
    actsAsUniform: true,
    statMods: { Athletics: 1, Cunning: 1 },
    appearance: {
      prose: 'wearing a winged gargoyle mask and dark uniform suit',
      imageTags: 'dark bodysuit',
      slot: 'full_outfit',
      priority: 82,
      coversSlots: ['arms', 'forearms', 'legwear'],
      occludesSlots: ['outfit_color', 'outfit_color_2'],
      parts: [
        { slot: 'face_cover', priority: 82, imageTags: 'gargoyle mask' },
        { slot: 'outerwear', priority: 82, showBeneath: true, imageTags: 'cape' },
      ],
    },
  },
  '132': {
    cursed: true,
    actsAsUniform: true,
    immuneUniformPenalty: true,
    appearance: {
      prose: 'clad in the seemingly invisible Finest Maid Uniform',
      imageTags: 'shimmering aura, glowing clothes',
      slot: 'full_outfit',
      priority: 82,
      occludesSlots: ['outfit_color', 'outfit_color_2'],
      parts: [{ slot: 'expression', priority: 78, imageTags: 'embarrassed' }],
    },
    onEquip: [{ op: 'delta_resource', target: 'self', resource: 'favor', expr: '10', sourceTag: 'item_132' }],
    onUnequip: [{ op: 'delta_resource', target: 'self', resource: 'favor', expr: '-10', sourceTag: 'item_132' }],
  },
  '133': {
    actsAsUniform: true,
    appearance: { prose: 'wearing a delicate translucent water-soluble maid uniform', imageTags: '{{outfit_color_prefix}}maid dress, sheer maid uniform, frilled apron', slot: 'full_outfit', priority: 80 },
    narrative: { exposeTo: 'an', proseCue: 'Water-Soluble Uniform: getting wet requires ATH 10+ or melts.', priority: 45 },
  },
  '134': {
    actsAsUniform: true,
    locked: true,
    appearance: { prose: 'locked inside a buckled Non-Removable Maid Uniform', imageTags: '{{outfit_color_prefix}}maid dress, buckles, locked uniform, frilled apron', slot: 'full_outfit', priority: 81 },
    hooks: [{ id: 'item_134_daily', trigger: 'onDayChange', actions: [{ op: 'delta_resource', target: 'self', resource: 'favor', expr: '2d6', sourceTag: 'item_134' }, { op: 'delta_resource', target: 'self', resource: 'stress', expr: '1d6', sourceTag: 'item_134' }] }],
  },
  '135': { onEquip: [{ op: 'swap_class', target: 'self', toClass: 'Cool', statMods: { Affection: -1, Skill: 1, Will: 1 } }] },
  '136': { cursed: true, onEquip: [{ op: 'add_trait', target: 'self', trait: 'Delusional' }, { op: 'set_explosion', target: 'self', value: 'Delusions' }] },
  '141': { cursed: true, activeActions: [{ id: 'meal', label: 'Meal (-1d6 Favor)', actions: [{ op: 'delta_resource', target: 'self', resource: 'favor', expr: '-1d6', sourceTag: 'item_141' }] }] },
  '142': { combat: { checkIds: ['combat'], attrSubstitute: { from: 'Athletics', to: 'Cunning' } } },
  '143': { combat: { checkIds: ['combat'], zeroStressOnWin: true }, narrative: { exposeTo: 'an', proseCue: 'Mystical Starfish: physical win instantly defeats target.', priority: 45 } },
  '144': { combat: { checkIds: ['combat'], attrSubstitute: { to: 'Skill' } } },
  '145': {
    cursed: true,
    appearance: { prose: 'dressed in an over-the-top flashy anime cosplayer suit', imageTags: 'cosplay, flashy costume, colorful outfit', slot: 'full_outfit', priority: 80, occludesSlots: ['outfit_color', 'outfit_color_2'] },
    narrative: { exposeTo: 'memory', proseCue: 'Can only seduce/be seduced by geeky qualities.', priority: 40 },
  },
  '146': { activeActions: [{ id: 'set_10', label: 'Set Result to 10', charges: 1, actions: [{ op: 'prime_cue', textExpr: "'Role-playing Handbook: delivers a textbook maneuver by the book!'" }] }] },
  '151': { statMods: { Cunning: 1 } },
  '152': { activeActions: [{ id: 'invert', label: 'Invert NPC Attrs', targetRequired: true, actions: [{ op: 'prime_cue', textExpr: "'Reverse Bat: flips the target NPC\'s strengths and weaknesses upside down!'" }] }] },
  '153': { cursed: true, onEquip: [{ op: 'set_explosion', target: 'self', value: 'Montezuma Curse' }] },
  '154': {
    allowedRoles: ['head_maid', 'butler'],
    statMods: { Cunning: 1, Skill: 1 },
    appearance: { prose: 'wearing antique horn-rimmed spectacles', imageTags: 'round glasses, vintage glasses', slot: 'eyewear', priority: 76, showBeneath: true },
    narrative: { exposeTo: 'an', proseCue: 'Speak in archaic -zamasu dialect or Spirit drops to 0.', priority: 50 },
  },
  '155': { activeActions: [{ id: 'glimpse', label: 'Master Glimpse (+1d6F)', cooldownMinutes: 30, actions: [{ op: 'delta_resource', target: 'self', resource: 'favor', expr: '1d6', sourceTag: 'item_155' }] }] },
  '156': {
    actsAsUniform: true,
    statMods: { Will: 2, Luck: -2 },
    appearance: { prose: 'wearing a rugged white wartime kappougi smock apron', imageTags: 'kappougi, white apron, long-sleeved apron', slot: 'apron', priority: 80 },
    onEquip: [{ op: 'add_trait', target: 'self', trait: 'Endure All Hardships' }],
  },
  '161': { cursed: true, blockResourceGain: [], narrative: { exposeTo: 'an', proseCue: 'Burdening Cross: cannot gain Favor from romantic encounters.', priority: 45 } },
  '162': {
    statMods: { Affection: 2 },
    appearance: { prose: 'glistening with viscous oil and slime', imageTags: 'shiny skin, wet, glistening', slot: 'surface', priority: 78 },
    onEquip: [{ op: 'add_trait', target: 'self', trait: 'Sexy' }],
  },
  '163': {
    actsAsUniform: true,
    appearance: { prose: 'wrapped only in a frilled Maid Bath Towel', imageTags: 'towel, bath towel, frilled towel, bare shoulders', imageRating: 'sensitive', slot: 'full_outfit', priority: 82, occludesSlots: ['outfit_color', 'outfit_color_2'] },
    narrative: { exposeTo: 'an', proseCue: 'Maid Bath Towel: +1 die while bathing.', priority: 35 },
  },
  '164': { statMods: { Skill: 1 } },
  '165': { combat: { checkIds: ['combat'], noDivideStress: true } },
  '166': { combat: { checkIds: ['combat'], attrSubstitute: { from: 'Athletics', to: 'Cunning' } } },
  '211': { activeActions: [{ id: 'negate', label: 'Negate 1 Attack', charges: 1, actions: [{ op: 'prime_cue', textExpr: "'Chivalrous Stand: completely ignored 1 attack!'" }] }] },
  '212': { statMods: { Will: 1 }, combat: { checkIds: ['combat'], bonusResultExpr: '0' }, dieMod: 1, dieModWhen: "stage.fields.inCombat == true" },
  '213': { cursed: true, combat: { checkIds: ['combat'], attrSubstitute: { from: 'Athletics', to: 'Affection' } }, activeActions: [{ id: 'soothe', label: 'Heal Seduced Stress', charges: 1, targetRequired: true, actions: [{ op: 'delta_resource', target: 'target', resource: 'stress', expr: '-1d6', sourceTag: 'item_213' }] }] },
  '214': { activeActions: [{ id: 'transform', label: 'Free Costume Change', turnOnly: true, opensCostumePicker: { freeCost: true }, actions: [{ op: 'set_flag', target: 'self', key: 'costumeChanged', value: true }, { op: 'prime_cue', textExpr: "'Magical Baton: shout transformation incantation for free costume change!'" }] }] },
  '215': {
    actsAsUniform: true,
    appearance: { prose: 'encased in a giant comical food mascot costume', imageTags: 'mascot costume, food costume, oversized, silly', slot: 'full_enclosure', priority: 84, parts: [{ slot: 'pose', priority: 80, imageTags: 'standing, stiff pose' }] },
    combat: { checkIds: ['seduction'], bonusResultExpr: '0' },
    dieMod: 0,
  },
  '216': { activeActions: [{ id: 'overcharge', label: 'Take Stress for +Atk', actions: [{ op: 'delta_resource', target: 'self', resource: 'stress', expr: '2', sourceTag: 'item_216' }, { op: 'prime_cue', textExpr: "'Left Arm Gun: overcharges for a blistering extra punch at real personal strain.'" }] }] },
  '221': {
    activeActions: [{
      id: 'vent',
      label: 'Remove 2d6 Stress & Trait',
      charges: 1,
      choices: [{ key: 'trait', label: 'Choose Quality', kind: 'options', options: ['Alien', 'Robot'] }],
      actions: [
        { op: 'add_trait', target: 'self', trait: '$choice.trait' },
        { op: 'delta_resource', target: 'self', resource: 'stress', expr: '-2d6', sourceTag: 'item_221' },
      ],
    }],
  },
  '222': { combat: { checkIds: ['combat'] }, dieMod: 2, dieModWhen: "stage.fields.inCombat == true" },
  '223': { narrative: { exposeTo: 'an', proseCue: 'Coffin: enemies need Will 6+ or auto-lose from fear.', priority: 45 } },
  '224': { combat: { checkIds: ['combat'], targetExplosion: 'Fainting' } },
  '225': { narrative: { exposeTo: 'an', proseCue: 'Positive Thinking: Romantic Activities only heal Stress, never deal it.', priority: 45 } },
  '226': { combat: { checkIds: ['combat'], noDivideStress: true }, activeActions: [{ id: 'drill_hit', label: 'Drill Strike', charges: 3, actions: [{ op: 'prime_cue', textExpr: "'Drill Knuckle: undivided Stress damage!'" }] }] },
  '231': { combat: { checkIds: ['combat'], targetExplosion: 'Knocked Out of the Ring' } },
  '232': { activeActions: [{ id: 'poison', label: 'Apply Poison DoT', targetRequired: true, actions: [{ op: 'add_timed_effect', target: 'target', id: 'poison_touch', label: 'Poison Touch (+1 Stress/m)', durationMinutes: 30, dotResource: { resource: 'stress', perMinute: 1, sourceTag: 'poison_touch' } }] }] },
  '233': {
    actsAsUniform: true,
    appearance: { prose: 'wearing a radiant crimson-and-gold Phoenix Maid Uniform', imageTags: 'maid dress, red dress, gold trim, phoenix motif', slot: 'full_outfit', priority: 82, occludesSlots: ['outfit_color', 'outfit_color_2'] },
    activeActions: [{ id: 'rebirth', label: 'Zero Stress (1/sess)', charges: 1, actions: [{ op: 'delta_resource', target: 'self', resource: 'stress', expr: '-res.stress', sourceTag: 'item_233' }, { op: 'remove_condition', target: 'self', key: 'stress_explosion' }] }],
  },
  '234': { combat: { checkIds: ['combat'], targetExplosion: 'Reform' } },
  '235': {
    actsAsUniform: true,
    dieMod: 2,
    blockResourceGain: ['favor'],
    blockResourceSpend: ['favor'],
    appearance: { prose: 'wearing a colorful luchador wrestling mask', imageTags: 'luchador mask, wrestling mask', slot: 'face_cover', priority: 80, coversSlots: ['headwear', 'hair_style'] },
  },
  '236': { combat: { checkIds: ['combat'], zeroStressOnFail: true } },
  '241': { activeActions: [{ id: 'auto_hit', label: 'Surprise Auto-Hit', charges: 1, actions: [{ op: 'prime_cue', textExpr: "'Artificial Arm: first combat attack automatically succeeds!'" }] }] },
  '242': { combat: { checkIds: ['combat'], when: 'defender && defender.flags.isEvil == true', bonusResultExpr: '0' } },
  '243': { combat: { checkIds: ['combat'], rollMode: 'advantage' } },
  '244': {
    actsAsUniform: true,
    appearance: { prose: 'cinched tightly in the ornate laced Corset of Fate', imageTags: 'corset, waist cincher, laced corset', slot: 'waist', priority: 82 },
    onEquip: [{ op: 'swap_class', target: 'self', toClass: 'Sexy', statMods: { Will: -1, Cunning: 2 } }],
  },
  '245': { combat: { checkIds: ['combat'], allowedAttrs: ['Affection', 'Will', 'Cunning'] } },
  '246': { cursed: true, stressTakenMult: 2, petTemplate: { name: 'Demonic War Elephant', attrs: { Athletics: 4, Will: 4 }, spirit: 15 } },
  '251': { activeActions: [{ id: 'first_hit', label: 'Unopposed First Attack', charges: 1, actions: [{ op: 'prime_cue', textExpr: "'Annelids: first attack auto-hits unopposed.'" }] }] },
  '252': { cursed: true, combat: { dieRemap: { '6': 0 } } },
  '253': { petTemplate: { name: 'Pioneer Robot', attrs: { Athletics: 4, Affection: 4, Skill: 4, Cunning: 4, Luck: 4, Will: 4 }, spirit: 40 } },
  '254': {
    cursed: true,
    appearance: { prose: 'branded with the eerie Mark of the Scapegoat', imageTags: 'cursed mark, glowing brand, occult symbol', slot: 'markings', priority: 78 },
    narrative: { exposeTo: 'an', proseCue: 'Mark of the Scapegoat: attracts occult/demonic attackers.', priority: 45 },
  },
  '255': { onEquip: [{ op: 'add_trait', target: 'self', trait: 'Lock Picking' }] },
  '256': { statMods: { Athletics: -2, Affection: 2 } },
  '261': { activeActions: [{ id: 'sing', label: 'Sonic Song (AOE)', actions: [{ op: 'delta_all_resource', resource: 'stress', expr: '1d6', sourceTag: 'item_261' }] }] },
  '262': { combat: { checkIds: ['combat'], targetExplosion: 'Corruption' } },
  '263': { combat: { checkIds: ['combat'], zeroStressOnWin: true } },
  '264': {
    actsAsUniform: true,
    appearance: {
      prose: 'wearing a frilled lace maid swimsuit with a waterproof headdress',
      imageTags: '{{outfit_color_prefix}}maid bikini, frilled swimsuit, lace trim',
      slot: 'full_outfit',
      priority: 82,
      parts: [{ slot: 'headwear', priority: 82, showBeneath: true, imageTags: 'waterproof headdress' }],
    },
    activeActions: [{ id: 'swimsuit', label: 'Free Swimsuit Change', turnOnly: true, opensCostumePicker: { freeCost: true, tags: ['swimsuit'] }, actions: [{ op: 'prime_cue', textExpr: "'Maid Swimsuit: changed into swimsuit at 0 Favor cost while keeping uniform status.'" }] }],
  },
  '265': {
    actsAsUniform: true,
    appearance: {
      prose: 'wearing a dark gothic battle maid dress',
      imageTags: 'gothic maid, black dress, armor trim',
      slot: 'full_outfit',
      priority: 82,
      occludesSlots: ['outfit_color', 'outfit_color_2'],
      parts: [{ slot: 'aura', priority: 80, imageTags: 'dark aura' }],
    },
    activeActions: [{ id: 'dark_strike', label: '2d6 Dark Attack', charges: 1, actions: [{ op: 'prime_cue', textExpr: "'Dark Battle Dress: shouts a dramatic attack name and unleashes a dark blast!'" }] }],
  },
  '311': {
    appearance: { prose: 'wearing a twin-thruster Rocket Pack strapped to her back', imageTags: 'jetpack, rocket pack, thrusters', slot: 'back', priority: 78 },
    onEquip: [{ op: 'add_trait', target: 'self', trait: 'Highly Flammable' }],
    activeActions: [{ id: 'trespass', label: 'Trespass (3 Stress)', costResource: 'stress', costExpr: '3', actions: [{ op: 'prime_cue', textExpr: "'Rocket Pack: burst through walls/doors!'" }] }],
    hooks: [{ id: 'item_311_exp', trigger: 'onResourceDelta', when: "tx.resource == 'stress' && res.stress + tx.delta > derived.spirit", actions: [{ op: 'delta_resource', target: 'self', resource: 'stress', expr: '2d6', sourceTag: 'rocket_explode' }] }],
  },
  '312': {
    actsAsUniform: true,
    appearance: { prose: 'strapped into a bulky robotic maid training exoskeleton', imageTags: 'exoskeleton, mechanical harness, maid armor', slot: 'outerwear', priority: 81, showBeneath: true },
    attributeOverrides: {
      Athletics: { min: 2 }, Affection: { min: 2 }, Skill: { min: 2 },
      Cunning: { min: 2 }, Luck: { min: 2 }, Will: { min: 2 },
    },
    derivedStatOverrides: { spirit: { formulaExpr: 'attr.Will * 5', min: 0 } },
  },
  '313': { activeActions: [{ id: 'reassign', label: 'Reassign Bond (2d6F)', costResource: 'favor', costExpr: '2d6', targetRequired: true, actions: [{ op: 'reassign_edge', edgeType: 'seduced_by', to: 'target' }] }] },
  '314': { combat: { checkIds: ['combat'], targetExplosion: 'Brainwashing' } },
  '315': { statMods: { Cunning: 2 } },
  '316': {
    cursed: true,
    appearance: { prose: 'locked in the ticking Collar of Contests', imageTags: 'metal collar, digital collar, locked collar', slot: 'neck_restraint', priority: 82 },
    activeActions: [{ id: 'order', label: 'Start 30m Collar Timer', actions: [{ op: 'add_timed_effect', target: 'self', id: 'collar_timer', label: 'Collar Order Timer', durationMinutes: 30, onExpire: [{ op: 'apply_condition', target: 'self', key: 'stress_explosion' }] }] }],
  },
  '321': { onEquip: [{ op: 'set_explosion', target: 'self', value: 'Reincarnation' }] },
  '322': { combat: { checkIds: ['combat'], targetExplosion: 'Panic Phase' }, onEquip: [{ op: 'add_trait', target: 'self', trait: 'Quite Possibly a Psychotic Serial Killer' }] },
  '323': { cursed: true, petTemplate: { name: 'Unruly Squad', attrs: { Athletics: 2, Affection: 2, Skill: 2, Cunning: 2, Luck: 2, Will: 2 }, spirit: 20 } },
  '324': { activeActions: [{ id: 'negate_tragedy', label: 'Negate Tragedy (2F)', costResource: 'favor', costExpr: '2', actions: [{ op: 'remove_condition', target: 'self', key: 'tragedy' }] }] },
  '325': { stressTakenMod: -1 },
  '326': {
    activeActions: [{
      id: 'barrier',
      label: 'Barrier (1d6S: +2 stat)',
      costResource: 'stress',
      costExpr: '1d6',
      choices: [{ key: 'attr', label: 'Choose Attribute', kind: 'attribute' }],
      actions: [{
        op: 'add_timed_effect',
        target: 'self',
        id: 'personal_barrier',
        label: 'Personal Barrier (+2 {{choice.attr}})',
        durationMinutes: 10,
        statModChoice: { choiceKey: 'attr', delta: 2 },
      }],
    }],
  },
  '331': { activeActions: [{ id: 'tale', label: 'Tear-Inducing Past (2d6S)', costResource: 'stress', costExpr: '2d6', targetRequired: true, actions: [{ op: 'add_timed_effect', target: 'target', id: 'crying_exp', label: 'Crying Explosion', durationMinutes: 10 }, { op: 'apply_condition', target: 'target', key: 'stress_explosion' }] }] },
  '332': { narrative: { exposeTo: 'memory', proseCue: 'On Explosion, reduce Stress by 2x number of past foes recalled.', priority: 30 } },
  '333': {
    allowedClasses: ['Lolita'],
    actsAsUniform: true,
    appearance: { prose: 'wearing giant fluffy cat-paw gloves', imageTags: 'cat gloves, paw gloves, fluffy', slot: 'hands', priority: 76 },
    combat: { checkIds: ['combat'], attrSubstitute: { to: 'Luck' } },
    statMods: { Luck: 1 },
  },
  '334': {
    actsAsUniform: true,
    appearance: { prose: 'clad in an armored third-stage transforming maid uniform', imageTags: 'battle maid, {{outfit_color_prefix}}armored dress, sci-fi armor, mecha musume', slot: 'full_outfit', priority: 82, coversSlots: ['shoulders', 'arms', 'forearms', 'legs_armor'] },
    modes: [
      { id: 'operations', label: 'Operations', statMods: { Athletics: 1, Affection: -1 } },
      { id: 'flight', label: 'Flight', statMods: { Luck: 1, Will: -1 } },
    ],
  },
  '335': { hooks: [{ id: 'item_335_chk', trigger: 'onCheck', when: "checkId == 'combat'", actions: [{ op: 'prime_cue', textExpr: "'Chaos Fist: trigger a free Random Event!'" }] }] },
  '336': { petTemplate: { name: 'Reindeer', attrs: { Athletics: 1, Affection: 1, Skill: 1, Cunning: 1, Luck: 1, Will: 1 }, spirit: 10 } },
  '341': { onEquip: [{ op: 'add_trait', target: 'self', trait: 'Yuppie' }] },
  '342': { activeActions: [{ id: 'apply', label: 'Apply Mascara Bomb', consumable: true, actions: [{ op: 'swap_class', target: 'self', fromClasses: ['Lolita', 'Pure'], toClass: 'Sexy', statMods: { Cunning: 1 } }, { op: 'set_flag', target: 'self', key: 'age', expr: 'actor.flags.age != null && actor.flags.age <= 15 ? 16 : actor.flags.age' }] }] },
  '343': { activeActions: [{ id: 'convert', label: 'Become Maid', actions: [{ op: 'change_role', target: 'self', role: 'maid' }] }] },
  '344': { activeActions: [{ id: 'beam', label: 'Shrine Maiden Change', turnOnly: true, opensCostumePicker: { freeCost: true, tags: ['shrine_maiden'] }, actions: [{ op: 'prime_cue', textExpr: "'Shrine Maiden Satellite: beamed free Shrine Maiden costume!'" }] }] },
  '345': { onEquip: [{ op: 'add_trait', target: 'self', trait: 'Dragon Knight' }] },
  '346': { cursed: true, narrative: { exposeTo: 'memory', proseCue: 'Double Favor from macho activities.', priority: 35 } },
  '351': { dieMod: 1, decayRateMult: { stress: 0.2 }, onEquip: [{ op: 'rename_append', target: 'self', suffix: ' Survive' }] },
  '352': { statMods: { Luck: 1 }, onEquip: [{ op: 'set_explosion', target: 'self', value: 'I Think She Might Be Crazy...' }] },
  '353': { onEquip: [{ op: 'add_trait', target: 'self', trait: 'Demon Hunter' }] },
  '354': { cursed: true, onEquip: [{ op: 'add_trait', target: 'self', trait: 'Bureaucrat' }], narrative: { exposeTo: 'an', proseCue: 'Must request in-story Master approval before rolling.', priority: 45 } },
  '355': { activeActions: [{ id: 'toggle', label: 'Toggle Head Maid', actions: [{ op: 'change_role', target: 'self', toggleBetween: ['maid', 'head_maid'] }] }] },
  '356': {
    cursed: true,
    hooks: [{ id: 'item_356_swap', trigger: 'onResourceDelta', when: "tx.resource == 'stress' && tx.delta > 0", actions: [{ op: 'swap_attrs', target: 'self', attrA: 'Affection', attrB: 'Cunning', fallbackAttr: 'Will' }] }],
  },
  '361': { petTemplate: { name: 'Zombie/Demon Squad', attrs: { Athletics: 3, Affection: 3, Skill: 3, Cunning: 3, Luck: 3, Will: 3 }, spirit: 10 } },
  '362': {
    actsAsUniform: true,
    appearance: { prose: 'clad in the crackling gilded Indra Maid Uniform', imageTags: 'maid dress, gold armor trim, lightning aura, ornate maid', slot: 'full_outfit', priority: 82, occludesSlots: ['outfit_color', 'outfit_color_2'] },
    damageTypeImmunities: ['magic', 'psychic', 'flame', 'demonic', 'energy'],
  },
  '363': { narrative: { exposeTo: 'an', proseCue: '+4 die vs robots or internal weapons.', priority: 40 } },
  '364': {
    actsAsUniform: true,
    appearance: { prose: 'wearing an ornate butterfly Papillion Mask across her eyes', imageTags: 'domino mask, butterfly mask, masquerade mask', slot: 'eyewear', priority: 82, showBeneath: true },
    statMods: { Cunning: 2, Will: 3 },
    onUnequip: [{ op: 'set_attr', target: 'self', attr: 'Will', expr: '0' }, { op: 'apply_condition', target: 'self', key: 'stress_explosion' }],
  },
  '365': {
    activeActions: [{
      id: 'release',
      label: 'Sealed Power (5m -> Exp)',
      charges: 1,
      choices: [{ key: 'attr', label: 'Choose Attribute', kind: 'attribute' }],
      actions: [{
        op: 'add_timed_effect',
        target: 'self',
        id: 'sealed_power',
        label: 'Sealed Power ({{choice.attr}} 20)',
        durationMinutes: 5,
        attrOverrideChoice: { choiceKey: 'attr', set: 20 },
        onExpire: [{ op: 'apply_condition', target: 'self', key: 'stress_explosion' }],
      }],
    }],
  },
  '411': { activeActions: [{ id: 'summon', label: 'Summon Horror', actions: [{ op: 'spawn_actor', name: 'Horror From Beyond', role: 'npc', defaultAttr: 6, spirit: 15 }] }] },
  '412': { narrative: { exposeTo: 'memory', proseCue: 'DekaBen: instant meal for everyone.', priority: 20 } },
  '413': { activeActions: [{ id: 'play', label: 'Music Box (-3d6S)', charges: 2, actions: [{ op: 'delta_resource', target: 'self', resource: 'stress', expr: '-3d6', sourceTag: 'item_413' }] }] },
  '414': { narrative: { exposeTo: 'an', proseCue: '+1 die when calling out a new unique attack name.', priority: 35 } },
  '415': { activeActions: [{ id: 'gong', label: 'Challenge Gong', actions: [{ op: 'prime_cue', textExpr: "'Challenge Gong: Athletics-only match! Caller acts as referee.'" }] }] },
  '416': {
    cursed: true,
    activeActions: [{
      id: 'pick_creator',
      label: 'Choose Creator Quality',
      choices: [{ key: 'trait', label: 'Creator Quality', kind: 'options', options: ['Doujin Artist', 'Pro Creator'] }],
      actions: [{ op: 'add_trait', target: 'self', trait: '$choice.trait' }],
    }],
  },
  '421': { activeActions: [{ id: 'read', label: 'Letter Home (Save)', actions: [{ op: 'delta_resource', target: 'self', resource: 'stress', expr: '(derived.spirit - 1) - res.stress', sourceTag: 'item_421' }] }] },
  '422': { activeActions: [{ id: 'link', label: 'Mirror Stress (-1d6F)', targetRequired: true, costResource: 'favor', costExpr: '1d6', actions: [{ op: 'mirror_resource', from: 'self', to: 'target', resource: 'stress', sourceKey: 'straw_doll' }] }] },
  '423': { activeActions: [{ id: 'copy', label: 'Copy Power/Item', charges: 1, actions: [{ op: 'prime_cue', textExpr: "'Copycat: copy any visible Maid Power or Item once.'" }] }] },
  '424': { activeActions: [{ id: 'write', label: 'Juicy Diary (-20S)', charges: 1, actions: [{ op: 'delta_resource', target: 'self', resource: 'stress', expr: '-20', sourceTag: 'item_424' }] }] },
  '425': { activeActions: [{ id: 'flip', label: 'Decisive Coin', actions: [{ op: 'prime_cue', textExpr: "'Decisive Coin: a dramatic coin toss decides the clash cleanly without harm.'" }] }] },
  '426': { cursed: true, activeActions: [{ id: 'write_name', label: 'Shinigami Notebook', actions: [{ op: 'prime_cue', textExpr: "'Shinigami Notebook: roll Luck 8+ or suffer fatal backlash!'" }] }] },
  '431': {
    cursed: true,
    activeActions: [{
      id: 'desu',
      label: 'Desu Note',
      targetRequired: true,
      choices: [{ key: 'trait', label: 'Forced Quality', kind: 'options', options: ['Japan Otaku', 'Annoying Japanophile'] }],
      actions: [{ op: 'add_trait', target: 'target', trait: '$choice.trait' }],
    }],
  },
  '432': { activeActions: [{ id: 'blackmail', label: 'Order (2d6S target)', targetRequired: true, actions: [{ op: 'delta_resource', target: 'target', resource: 'stress', expr: '2d6', sourceTag: 'item_432' }] }] },
  '433': {
    cursed: true,
    locked: true,
    appearance: { prose: 'locked in an impervious Adamantium Chastity Belt', imageTags: 'chastity belt, metal belt, padlock', throughImageTags: 'chastity belt visible through clothes', slot: 'pelvis_gear', priority: 88 },
    narrative: { exposeTo: 'an', proseCue: 'Adamantium Chastity Belt: blocks/resists all seduction; DC 12 to remove.', priority: 55 },
  },
  '434': {
    activeActions: [{
      id: 'draw_weapon',
      label: 'Roll Random Weapon',
      actions: [{ op: 'roll_table', tableId: 'maid_weapons', target: 'weapon' }],
    }],
    narrative: { exposeTo: 'an', proseCue: 'Arsenal Guitar Case: random weapon each combat.', priority: 35 },
  },
  '435': { onEquip: [{ op: 'set_flag', target: 'self', key: 'roots', value: 'Childhood Friends' }] },
  '436': { activeActions: [{ id: 'assist', label: 'Groupies Assist', charges: 3, actions: [{ op: 'prime_cue', textExpr: "'Maid Groupies add an extra die roll to your action!'" }] }] },
  '441': { petTemplate: { name: 'Trained Cockroaches', attrs: { Athletics: 1, Affection: 1, Skill: 1, Cunning: 1, Luck: 1, Will: 1 }, spirit: 5 } },
  '442': { petTemplate: { name: 'Mecha Beast', attrs: { Athletics: 4, Affection: 4, Skill: 4, Cunning: 4, Luck: 4, Will: 4 }, spirit: 10 } },
  '443': { petTemplate: { name: 'Protein Brothers', attrs: { Athletics: 2, Affection: 2, Skill: 2, Cunning: 2, Luck: 2, Will: 2 }, spirit: 15 } },
  '444': { activeActions: [{ id: 'plush', label: 'Damaged Plushie', charges: 1, actions: [{ op: 'prime_cue', textExpr: "'Damaged Plushie: choose target resistance attribute for Seduction.'" }] }] },
  '445': { narrative: { exposeTo: 'memory', proseCue: 'The Holy Grail: purely symbolic cup (no bonus).', priority: 10 } },
  '446': {
    activeActions: [{
      id: 'reroll',
      label: 'Skull Stone (Reroll Item)',
      consumable: true,
      actions: [{ op: 'roll_table', target: 'grant_random_item', excludeKey: 'item_446' }],
    }],
  },
  '451': { activeActions: [{ id: 'corrupt', label: 'Corruption Ritual', actions: [{ op: 'set_explosion', target: 'self', value: 'Corruption' }] }] },
  '452': { statMods: { Athletics: 2, Luck: -2 }, onEquip: [{ op: 'add_trait', target: 'self', trait: 'Dog Ears' }] },
  '453': { cursed: true, petTemplate: { name: 'The Gimp', attrs: { Athletics: 1, Affection: 1, Skill: 1, Cunning: 1, Luck: 1, Will: 1 }, spirit: 10 } },
  '454': { combat: { checkIds: ['seduction'], blockDefenderSpend: true } },
  '455': { activeActions: [{ id: 'eat', label: 'Cheese (1d6F: Ignore Loss)', consumable: true, costResource: 'favor', costExpr: '1d6', actions: [{ op: 'prime_cue', textExpr: "'Government Cheese: negated lost combat roll!'" }] }] },
  '456': { combat: { spendDieRemap: { favor: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0, '6': 12 } } } },
  '461': { activeActions: [{ id: 'summon', label: 'Summon Demon', charges: 3, actions: [{ op: 'spawn_actor', name: 'Hell Demon', role: 'npc', defaultAttr: 3, spirit: 15 }] }] },
  '462': { narrative: { exposeTo: 'an', proseCue: 'Portable Changing Room: Trespass during costume changes.', priority: 30 } },
  '463': { activeActions: [{ id: 'drop', label: 'Drop Pail (1d6S)', targetRequired: true, actions: [{ op: 'delta_resource', target: 'target', resource: 'stress', expr: '1d6', sourceTag: 'golden_pail' }] }] },
  '464': { activeActions: [{ id: 'exile', label: 'Exile PC (2d6F, 10m)', costResource: 'favor', costExpr: '2d6', targetRequired: true, actions: [{ op: 'add_timed_effect', target: 'target', id: 'dictator_exile', label: 'Exiled by Goons', durationMinutes: 10, sidelined: true }] }] },
  '465': {
    activeActions: [{
      id: 'candy',
      label: 'Eat Candy (10m)',
      consumable: true,
      choices: [{ key: 'type', label: 'Candy Color', kind: 'options', options: [{ value: 'Lolita', label: 'Red (Lolita)' }, { value: 'Sexy', label: 'Blue (Sexy)' }] }],
      actions: [{
        op: 'add_timed_effect',
        target: 'self',
        id: 'candy_age',
        label: 'Candy Form ({{choice.type}})',
        durationMinutes: 10,
        tempClassSwap: { toClass: '$choice.type' },
      }],
    }],
  },
  '466': { splitResourceGain: { resource: 'favor', ratio: 0.5, counterKey: 'maid_robot_favor', promoteAt: 30, promoteRole: 'maid', promoteName: 'Maid Robot', promoteTraits: ['Robot'] } },
  '511': { activeActions: [{ id: 'cage', label: 'Cage Master', targetRequired: true, actions: [{ op: 'add_timed_effect', target: 'target', id: 'master_caged', label: 'Caged (No Master Privileges)', durationMinutes: 60, sidelined: true, appearance: { prose: 'locked inside an iron Master Capturing Cage', imageTags: 'cage, iron bars, caged, imprisoned', slot: 'device', priority: 92, parts: [{ slot: 'pose', priority: 88, imageTags: 'sitting, kneeling, trapped' }] } }] }] },
  '512': { activeActions: [{ id: 'reset', label: 'Reset All Favor', actions: [{ op: 'reset_all_resource', resource: 'favor', excludeRoles: ['master', 'npc'] }] }] },
  '513': {
    activeActions: [{
      id: 'grow',
      label: 'Giant Growth (30m)',
      consumable: true,
      actions: [{
        op: 'add_timed_effect',
        target: 'self',
        id: 'giant_growth',
        label: 'Giant (20x height)',
        durationMinutes: 30,
        statMods: { Athletics: 3, Will: 3 },
        attributeOverrides: { Skill: { disable: true }, Luck: { disable: true } },
        appearance: { prose: 'towering at twenty times her normal height', imageTags: 'giantess, huge, towering', slot: 'size', priority: 88 },
      }],
    }],
  },
  '514': {
    activeActions: [{
      id: 'shrink',
      label: 'Shrinking Formula (30m)',
      consumable: true,
      actions: [{
        op: 'add_timed_effect',
        target: 'self',
        id: 'shrinking',
        label: 'Shrunk (1/10 height)',
        durationMinutes: 30,
        statMods: { Skill: 3, Luck: 3 },
        attributeOverrides: { Athletics: { disable: true }, Will: { disable: true } },
        appearance: {
          prose: 'shrunk down to a tiny tenth of her height',
          imageTags: 'shrunken, tiny, miniature',
          slot: 'size',
          priority: 88,
          parts: [{ slot: 'clothing_state', priority: 75, when: "actor.flags.activeCostume != 'c1_15'", imageTags: 'oversized clothes' }],
        },
      }],
    }],
  },
  '515': { combat: { checkIds: ['seduction'], allowAnyAttr: true, allowAttackerSpend: true } },
  '516': { activeActions: [{ id: 'shift', label: 'World -> Fantasy', actions: [{ op: 'set_stage_field', field: 'world', value: 'Fantasy' }] }] },
  '521': { activeActions: [{ id: 'shift', label: 'World -> Wild Kingdom', actions: [{ op: 'set_stage_field', field: 'world', value: 'Wild Kingdom' }] }] },
  '522': { activeActions: [{ id: 'drink', label: 'Drink (3d Sexy)', consumable: true, actions: [{ op: 'add_timed_effect', target: 'self', id: 'goddess_milk', label: 'Fertility Goddess Milk', durationMinutes: 4320 }, { op: 'swap_class', target: 'self', toClass: 'Sexy' }] }] },
  '523': { activeActions: [{ id: 'open', label: 'Open Secret Room', actions: [{ op: 'prime_cue', textExpr: "'Secret Key: discovered a secret training room!'" }] }] },
  '524': { narrative: { exposeTo: 'memory', proseCue: 'Hot Spring Resort Tickets: refuse gift only on AFF < 8.', priority: 30 } },
  '525': { activeActions: [{ id: 'eat', label: 'Eat Steak (0 Stress)', consumable: true, actions: [{ op: 'delta_resource', target: 'self', resource: 'stress', expr: '-res.stress', sourceTag: 'item_525' }, { op: 'remove_condition', target: 'self', key: 'stress_explosion' }] }] },
  '526': { activeActions: [{ id: 'block', label: 'Target Master', targetRequired: true, actions: [{ op: 'prime_cue', textExpr: "'Murder Condom: Master needs ATH 10+ or no more seductions this scenario.'" }] }] },
  '531': { activeActions: [{ id: 'order', label: 'Order Master', consumable: true, actions: [{ op: 'prime_cue', textExpr: "'Certificate: issued 1 absolute order to the Master!'" }] }] },
  '532': {
    activeActions: [{
      id: 'rebirth',
      label: 'Swap Maid Type',
      choices: [{ key: 'type', label: 'New Maid Type', kind: 'class' }],
      actions: [{ op: 'swap_class', target: 'self', toClass: '$choice.type' }],
    }],
  },
  '533': { narrative: { exposeTo: 'an', proseCue: 'Fir Seeds: NPCs target wearer first.', priority: 35 } },
  '534': {
    cursed: true,
    appearance: {
      prose: 'wearing puppy ears, tail, collar, and leash',
      imageTags: 'dog ears',
      slot: 'ears',
      priority: 80,
      parts: [
        { slot: 'tail', priority: 80, imageTags: 'dog tail' },
        { slot: 'neck', priority: 80, imageTags: 'collar' },
        { slot: 'neck_accessory', priority: 80, imageTags: 'leash' },
      ],
    },
    onEquip: [{ op: 'add_trait', target: 'self', trait: 'Puppy Girl' }, { op: 'set_explosion', target: 'self', value: 'Get Teased by Others' }],
  },
  '535': { activeActions: [{ id: 'call', label: 'Friend (-1d6S)', charges: 2, actions: [{ op: 'delta_resource', target: 'self', resource: 'stress', expr: '-1d6', sourceTag: 'item_535' }] }] },
  '536': { petTemplate: { name: 'Grecian Snake', attrs: { Athletics: 3 }, spirit: 10 } },
  '541': { activeActions: [{ id: 'frame', label: 'Frame Rival (-4d6F)', targetRequired: true, actions: [{ op: 'delta_resource', target: 'target', resource: 'favor', expr: '-4d6', sourceTag: 'item_541' }] }] },
  '542': {
    activeActions: [{
      id: 'spend_life',
      label: '+1 Power, +Spirit+30S',
      consumable: true,
      actions: [
        { op: 'roll_table', tableId: 'master_power_sources', target: 'flag', flagKey: 'powers' },
        { op: 'delta_resource', target: 'self', resource: 'powerSources', expr: '1', sourceTag: 'item_542' },
        { op: 'delta_resource', target: 'self', resource: 'stress', expr: 'derived.spirit + 30', sourceTag: 'item_542' },
        { op: 'set_explosion', target: 'self', value: 'Crying' },
      ],
    }],
  },
  '543': { activeActions: [{ id: 'remake', label: 'Recreate Character', actions: [{ op: 'prime_cue', textExpr: "'Do Your Life Over Machine: run /chargen to recreate character.'" }] }] },
  '544': { activeActions: [{ id: 'command', label: 'Command Curse', charges: 3, actions: [{ op: 'prime_cue', textExpr: "'Command Curse: command the rolled Encounter target!'" }] }] },
  '545': { activeActions: [{ id: 'ally', label: 'Ally With Enemy', actions: [{ op: 'prime_cue', textExpr: "'Friendship Overcomes Evil: combine attack with an enemy NPC!'" }] }] },
  '546': { allowedRoles: ['maid', 'head_maid'], narrative: { exposeTo: 'memory', proseCue: 'Snapmaid Dragon: transforms maid into a stat-adding weapon.', priority: 30 } },
  '551': { activeActions: [{ id: 'final', label: 'Ultimate Overdrive', consumable: true, targetRequired: true, actions: [{ op: 'delta_resource', target: 'target', resource: 'stress', expr: 'target.resMax.stress > 0 ? target.resMax.stress : 20', sourceTag: 'item_551' }] }] },
  '552': { activeActions: [{ id: 'rock', label: 'Metal Show (AOE)', targetRequired: true, actions: [{ op: 'delta_resource', target: 'target', resource: 'stress', expr: 'floor((target.resMax.stress > 0 ? target.resMax.stress : 20) / 2) + 2', sourceTag: 'item_552' }] }] },
  '553': { narrative: { exposeTo: 'memory', proseCue: 'The Only Neat Thing to Do: sacrifice self to cleanly resolve all problems.', priority: 30 } },
  '554': {
    allowedClasses: ['Lolita'],
    activeActions: [{
      id: 'eat',
      label: 'Eat Red Rice',
      consumable: true,
      choices: [{ key: 'type', label: 'New Type', kind: 'options', options: ['Pure', 'Heroine'] }],
      actions: [{ op: 'swap_class', target: 'self', fromClasses: ['Lolita'], toClass: '$choice.type' }],
    }],
  },
  '555': { activeActions: [{ id: 'comfort', label: 'Violet Rose (-20S)', charges: 1, targetRequired: true, actions: [{ op: 'delta_resource', target: 'target', resource: 'stress', expr: '-20', sourceTag: 'item_555' }] }] },
  '556': { activeActions: [{ id: 'win', label: 'Fan Survey (+3d6F, 0S)', consumable: true, actions: [{ op: 'delta_resource', target: 'self', resource: 'favor', expr: '3d6', sourceTag: 'item_556' }, { op: 'delta_resource', target: 'self', resource: 'stress', expr: '-res.stress', sourceTag: 'item_556' }] }] },
  '561': {
    activeActions: [{
      id: 'cure',
      label: 'Cure Amnesia (+2 Qualities)',
      consumable: true,
      actions: [
        { op: 'remove_trait', target: 'self', trait: 'Amnesia' },
        { op: 'roll_table', tableId: 'maid_special_qualities', count: 2, target: 'traits' },
      ],
    }],
  },
  '562': {
    activeActions: [{
      id: 'reveal',
      label: 'True Nature (+2 Attr & Quality)',
      choices: [{ key: 'attr', label: 'Choose Attribute', kind: 'attribute' }],
      actions: [
        { op: 'roll_table', tableId: 'maid_special_qualities', count: 1, target: 'traits' },
        { op: 'set_attr', target: 'self', attr: '$choice.attr', mode: 'add', expr: '2' },
      ],
    }],
  },
  '563': { narrative: { exposeTo: 'memory', proseCue: 'Once In A Lifetime Request: unignorable narrative request.', priority: 20 } },
  '564': {
    activeActions: [{
      id: 'calm',
      label: 'Crested Ibis',
      targetRequired: true,
      choices: [{
        key: 'mode',
        label: 'Choose Effect',
        kind: 'options',
        options: [
          {
            value: 'calm',
            label: 'End Explosion (0 Stress)',
            actions: [
              { op: 'delta_resource', target: 'target', resource: 'stress', expr: '-target.res.stress', sourceTag: 'item_564' },
              { op: 'remove_condition', target: 'target', key: 'stress_explosion' },
            ],
          },
          {
            value: 'instant_death',
            label: 'Instant Death (NPC)',
            actions: [
              { op: 'delta_resource', target: 'target', resource: 'stress', expr: 'target.resMax.stress > 0 ? target.resMax.stress : 20', sourceTag: 'item_564' },
              { op: 'set_explosion', target: 'target', value: 'Instant Death' },
            ],
          },
        ],
      }],
      actions: [],
    }],
  },
  '565': { narrative: { exposeTo: 'memory', proseCue: 'Bridal Night Rights: uninterruptible night with Master.', priority: 20 } },
  '566': { activeActions: [{ id: 'detonate', label: 'Destroy World', consumable: true, actions: [{ op: 'set_stage_field', field: 'world', value: 'Post-Apocalyptic' }] }] },
  '611': { cursed: true, activeActions: [{ id: 'open', label: 'Open Fridge (1d6F)', costResource: 'favor', costExpr: '1d6', actions: [{ op: 'add_timed_effect', target: 'self', id: 'fridge_eaten', label: 'Eaten by Fridge', durationMinutes: 10, sidelined: true }] }] },
  '635': { combat: { checkIds: ['combat'], targetExplosion: 'Stunned' } },
  '636': { activeActions: [{ id: 'play', label: 'Pipe Organ (-2d6S all)', actions: [{ op: 'delta_all_resource', resource: 'stress', expr: '-2d6', sourceTag: 'item_636' }] }] },
  '641': { petTemplate: { name: 'Doberman', attrs: { Athletics: 3, Affection: 3, Skill: 3, Cunning: 3, Luck: 3, Will: 3 }, spirit: 10 } },
  '642': { petTemplate: { name: 'Crocodile Plushie', attrs: { Athletics: 3, Affection: 3, Skill: 3, Cunning: 3, Luck: 3, Will: 3 }, spirit: 10 } },
  '643': { allowedRoles: ['master'], activeActions: [{ id: 'nuke', label: 'Military Might (+1 PS)', charges: 1, actions: [{ op: 'delta_resource', target: 'self', resource: 'powerSources', expr: '1', sourceTag: 'item_643' }] }] },
  '654': { cursed: true, stressCapExpr: 'derived.spirit - 1', blockResourceGain: ['favor'] },
  '662': {
    activeActions: [{
      id: 'pick_type',
      label: 'Choose Backup Type',
      choices: [{ key: 'trait', label: 'Origin Quality', kind: 'options', options: ['Clone', 'Robot'] }],
      actions: [{ op: 'add_trait', target: 'self', trait: '$choice.trait' }],
    }],
  },
};

const FACILITY_MECHANICS = {
  '266': {
    activeActions: [{
      id: 'cruise',
      label: 'Romantic Cruise',
      choices: [{
        key: 'effect',
        label: 'Choose Effect',
        kind: 'options',
        options: [
          { value: 'heal', label: 'Restore 2d6 Stress', actions: [{ op: 'delta_resource', target: 'self', resource: 'stress', expr: '-2d6', sourceTag: 'fac_266' }] },
          { value: 'seduce', label: '+1 Seduction Die', actions: [{ op: 'prime_cue', textExpr: "'Romantic Vessel: creates an intimate mood, making it easier to seduce a companion!'" }] },
        ],
      }],
      actions: [],
    }],
  },
  '612': { activeActions: [{ id: 'swap', label: 'Swap Bodies (1d6F)', costResource: 'favor', costExpr: '1d6', targetRequired: true, actions: [{ op: 'swap_bodies', actorA: 'self', actorB: 'target' }] }] },
  '613': { blockResourceLoss: ['favor'], activeActions: [{ id: 'drop', label: 'Drop in Pit (3d6S)', targetRequired: true, actions: [{ op: 'delta_resource', target: 'target', resource: 'stress', expr: '3d6', sourceTag: 'fac_613' }] }] },
  '614': { dieMod: -1, narrative: { exposeTo: 'memory', proseCue: 'Dark Temple: -1 to Will rolls; Will-based Maid Powers disabled.', priority: 60 } },
  '615': { narrative: { exposeTo: 'memory', proseCue: 'Dragon God Pond: Luck 8+ to enter or leave mansion.', priority: 50 } },
  '616': { resourceGainMod: { favor: -2 } },
  '621': { dieMod: -1, dieModWhen: '!world.isNight', hooks: [{ id: 'fac_621_night', trigger: 'onCheck', when: 'world.isNight', actions: [{ op: 'prime_cue', textExpr: "'Rose Gate blooms with eerie grace after sunset.'" }] }], narrative: { exposeTo: 'an', proseCue: 'Rose Gate: moody and dim by day, alluring and vivid after sunset.', priority: 60 } },
  '622': { activeActions: [{ id: 'break', label: 'Break Mirror (-> Horror)', actions: [{ op: 'set_stage_field', field: 'mood', value: 'Horror' }] }] },
  '623': { activeActions: [{ id: 'rest', label: 'Zen Garden (-1d6S all)', actions: [{ op: 'delta_all_resource', resource: 'stress', expr: '-1d6', sourceTag: 'fac_623' }] }] },
  '624': { narrative: { exposeTo: 'memory', proseCue: 'Surveillance Cameras: Master/Head Maid/Butler see all secrets.', priority: 50 } },
  '625': { dieMod: 1, dieModWhen: "stage.fields.inCombat == true", combat: { checkIds: ['combat'], targetExplosion: 'Fainting' } },
  '626': {
    activeActions: [{
      id: 'shift',
      label: 'What-If Box (2d6F)',
      costResource: 'favor',
      costExpr: '2d6',
      choices: [{ key: 'world', label: 'Choose World', kind: 'stage_field_options', stageField: 'world' }],
      actions: [{ op: 'set_stage_field', field: 'world', value: '$choice.world' }],
    }],
  },
  '631': { narrative: { exposeTo: 'memory', proseCue: 'Creepy Laboratory: shed holds a replacement maid.', priority: 40 } },
  '632': {
    activeActions: [{
      id: 'open',
      label: 'Disturb Sealed Room',
      actions: [{ op: 'roll_table', tableId: 'normal_events_horror', target: 'cue', prefix: 'SEALED ROOM: ' }],
    }],
  },
  '633': { narrative: { exposeTo: 'memory', proseCue: 'Popular Guy Cell: males cannot seduce females.', priority: 45 } },
  '634': { narrative: { exposeTo: 'memory', proseCue: 'Unpopular Guy Cell: unseduced males receive half Favor.', priority: 45 } },
  '644': { tags: ['no_pets'] },
  '645': { activeActions: [{ id: 'sleep', label: 'Bedtime (+1d6F all)', actions: [{ op: 'delta_all_resource', resource: 'favor', expr: '1d6', sourceTag: 'fac_645' }] }] },
  '646': { activeActions: [{ id: 'claim', label: 'Grant Mansion PS', actions: [{ op: 'delta_resource', target: 'self', resource: 'powerSources', expr: '1', sourceTag: 'fac_646' }] }] },
  '651': { activeActions: [{ id: 'enter', label: 'Risk Pit (10m timeout)', actions: [{ op: 'add_timed_effect', target: 'self', id: 'pit_caught', label: 'Caught in Pit', durationMinutes: 10, sidelined: true }] }] },
  '652': { activeActions: [{ id: 'enter', label: 'World for Two (Free)', actions: [{ op: 'prime_cue', textExpr: "'P.E. Shed: slips into a cramped, heart-pounding private moment together.'" }] }] },
  '653': { resourceGainMod: { favor: 0 }, narrative: { exposeTo: 'an', proseCue: 'Secret Garden: +1d6 romantic Favor/Stress, roll 2d6 seducing.', priority: 50 } },
  '655': { narrative: { exposeTo: 'memory', proseCue: 'Belfry Full of Bats: Vampire PC becomes Master or Master turns Vampire.', priority: 45 } },
  '656': { blockSpendActions: ['sacrifice_attribute_for_favor'], narrative: { exposeTo: 'memory', proseCue: 'Gallows: Favor < 0 executes instead of dismissal.', priority: 70 } },
  '661': {
    activeActions: [{
      id: 'revive',
      label: 'Return After Explosion',
      choices: [{ key: 'trait', label: 'Undead Quality', kind: 'options', options: ['Ghost', 'Zombie'] }],
      actions: [
        { op: 'add_trait', target: 'self', trait: '$choice.trait' },
        { op: 'delta_resource', target: 'self', resource: 'stress', expr: '-res.stress', sourceTag: 'fac_661' },
      ],
    }],
    narrative: { exposeTo: 'memory', proseCue: 'Spiritual Force Field: first Explosion returns as Ghost/Zombie; second erases.', priority: 60 },
  },
  '663': { blockSpendActions: ['trigger_random_event'], narrative: { exposeTo: 'memory', proseCue: 'Mists of Ignorance: seals mansion; only Normal Events occur.', priority: 75 } },
  '664': { statMods: { Luck: -2 } },
  '665': {
    activeActions: [{
      id: 'revive',
      label: 'Resurrect (1d6F)',
      costResource: 'favor',
      costExpr: '1d6',
      targetRequired: true,
      choices: [{ key: 'trait', label: 'Return Quality', kind: 'options', options: ['Ghost', 'Immortal'] }],
      actions: [{ op: 'add_trait', target: 'target', trait: '$choice.trait' }],
    }],
  },
  '666': { autoFailFaces: [1] },
};

export function buildMaidItemsAndFacilitiesFromTsv(tsvText) {
  const items = {};
  const facilities = {};

  for (const rawLine of String(tsvText || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split('\t');
    if (parts.length < 2) continue;
    const code = parts[0].trim();
    const rest = parts[1].trim();
    if (!/^\d{3}$/.test(code)) continue;

    const dashIdx = rest.indexOf('—');
    const namePart = (dashIdx > 0 ? rest.slice(0, dashIdx) : rest).replace(/\([^)]*\)/g, '').trim();
    const summary = dashIdx > 0 ? rest.slice(dashIdx + 1).trim() : rest;

    if (FACILITY_CODES.has(code)) {
      const mech = FACILITY_MECHANICS[code] || {};
      facilities[`fac_${code}`] = {
        key: `fac_${code}`,
        name: namePart,
        rollCode: code,
        summary,
        ...mech,
      };
    } else {
      const mech = ITEM_MECHANICS[code] || {};
      items[`item_${code}`] = {
        key: `item_${code}`,
        name: namePart,
        kind: inferKind(rest),
        rollCode: code,
        summary,
        ...mech,
      };
    }
  }

  return { items, facilities };
}
