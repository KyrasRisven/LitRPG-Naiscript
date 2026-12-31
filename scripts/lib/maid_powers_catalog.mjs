// All 36 Maid Powers (Corebook pp. 16–17) & 36 Butler Powers (pp. 51–52),
// deduplicating the 12 shared power names into single canonical PowerDefs
// so `getPowerDef(compiled, name)` resolves cleanly for both Maids and Butlers.

const MAID_DISABLED = "actor.flags.costumeChanged";
const BUTLER_DISABLED = "actor.flags.activeCostume == 'c1_66' || actor.flags.activeCostume == 'c1_XX'";
const SHARED_DISABLED = "(actor.role != 'butler' && actor.flags.costumeChanged) || actor.flags.activeCostume == 'c1_66' || actor.flags.activeCostume == 'c1_XX'";

function slug(name) {
  return String(name).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

function mkPower(name, category, summary, extra = {}) {
  const isShared = category === 'shared';
  const isButler = category === 'butler';
  return {
    key: `pwr_${slug(name)}`,
    name,
    powerCategory: category,
    disabledWhen: isShared ? SHARED_DISABLED : isButler ? BUTLER_DISABLED : MAID_DISABLED,
    summary,
    ...extra,
    narrative: {
      exposeTo: 'memory',
      proseCue: `Power (${name}): ${summary}`,
      priority: 35,
      ...(extra.narrative || {}),
    },
  };
}

export function buildMaidPowersCatalog() {
  const list = [
    // ---- Shared Maid & Butler Powers (12 names) ----
    mkPower('Super Evasion', 'shared', 'Take 1d6 Stress to completely avoid a single attack.', {
      activeActions: [{
        id: 'evade',
        label: 'Evade (+1d6 Stress)',
        actions: [
          { op: 'delta_resource', target: 'self', resource: 'stress', expr: '1d6', sourceTag: 'power_evasion' },
          { op: 'prime_cue', textExpr: "'Super Evasion! Dives clear in a breathless blur, narrowly negating the incoming attack.'" },
        ],
      }],
    }),
    mkPower('Lock Picking', 'shared', 'Enter any locked room whenever you like, even bypassing World for Two.', {
      activeActions: [{ id: 'pick', label: 'Pick Lock / Enter', actions: [{ op: 'prime_cue', textExpr: "'Lock Picking: silently enters any locked room (even World for Two).'" }] }],
    }),
    mkPower('Stalking', 'shared', 'Follow anyone completely undetected (no roll possible).', {
      activeActions: [{ id: 'stalk', label: 'Stalk Target', actions: [{ op: 'prime_cue', textExpr: "'Stalking: follows the target completely unnoticed.'" }] }],
    }),
    mkPower('Giant Weapon', 'shared', 'Wield a massive weapon (+1 to Athletics when attacking).', {
      combat: { checkIds: ['combat'], when: "attrKey == 'Athletics'", dieMod: 0, resultModExpr: '1 * 0' },
      activeActions: [{
        id: 'heft',
        label: 'Giant Weapon (+1 ATH atk)',
        actions: [
          { op: 'arm_check_mod', target: 'self', attrModExpr: '1' },
          { op: 'prime_cue', textExpr: "'Giant Weapon readied! An absurdly oversized weapon swings into position for the next strike.'" },
        ],
      }],
    }),
    mkPower('World for Two', 'shared', 'Take 1d6 Stress to seal a private 5-minute space for you and one other person.', {
      activeActions: [{
        id: 'seclude',
        label: 'Seclude (+1d6 Stress)',
        actions: [
          { op: 'delta_resource', target: 'self', resource: 'stress', expr: '1d6', sourceTag: 'power_wft' },
          { op: 'add_timed_effect', target: 'self', id: 'world_for_two', label: 'World for Two', durationMinutes: 5 },
          { op: 'prime_cue', textExpr: "'World for Two! Private secluded space for 5 in-game minutes.'" },
        ],
      }],
    }),
    mkPower('Trap', 'shared', 'Have a trap prepared in advance during combat even if absent.', {
      activeActions: [{
        id: 'spring_trap',
        label: 'Spring Trap',
        actions: [
          { op: 'arm_check_mod', target: 'self', dieModExpr: '1' },
          { op: 'prime_cue', textExpr: "'Trap sprung! A clever ambush catches the foe completely off guard.'" },
        ],
      }],
    }),
    mkPower('Punishment', 'shared', 'Punish maids for mistakes with no opposed roll allowed.', {
      activeActions: [{ id: 'punish', label: 'Deliver Punishment', actions: [{ op: 'prime_cue', textExpr: "'Punishment! Delivers sharp, undeniable discipline to an errant maid.'" }] }],
    }),
    mkPower('Lie Detector', 'shared', 'Take 1 Stress to force others (or the Master) to admit if they lied.', {
      activeActions: [{
        id: 'detect',
        label: 'Lie Detector (+1 Stress)',
        actions: [
          { op: 'delta_resource', target: 'self', resource: 'stress', expr: '1', sourceTag: 'power_lie_detector' },
          { op: 'prime_cue', textExpr: "'Lie Detector! Target must confess if they lied.'" },
        ],
      }],
    }),
    mkPower('Saw It', 'shared', 'Declare you witnessed something happening in the mansion at a timing of your choice.', {
      activeActions: [{ id: 'witness', label: 'I Saw It!', actions: [{ op: 'prime_cue', textExpr: "'Saw It! Declares witnessing an event in the mansion right now.'" }] }],
    }),
    mkPower('Foreboding', 'shared', 'Act as though you knew of impending danger (especially Random Events) beforehand.', {
      activeActions: [{ id: 'forebode', label: 'Foreboding', actions: [{ op: 'prime_cue', textExpr: "'Foreboding: anticipates the impending danger before it strikes!'" }] }],
    }),
    mkPower('Chance Meeting', 'shared', 'Take 2 Stress to declare a newly appeared NPC is someone you already knew.', {
      activeActions: [{
        id: 'know_npc',
        label: 'Acquaintance (+2 Stress)',
        actions: [
          { op: 'delta_resource', target: 'self', resource: 'stress', expr: '2', sourceTag: 'power_chance_meeting' },
          { op: 'prime_cue', textExpr: "'Chance Meeting! Declares a prior relationship with the arriving NPC.'" },
        ],
      }],
    }),
    mkPower('Crisis Adrenaline', 'shared', 'Spend 1d6 Favor to add an Athletics roll to Stress (cannot prevent decay).', {
      activeActions: [{
        id: 'adrenaline',
        label: 'Adrenaline (1d6 Favor)',
        costResource: 'favor',
        costExpr: '1d6',
        actions: [
          { op: 'delta_resource', target: 'self', resource: 'stress', expr: '1d6 * max(1, attr.Athletics)', sourceTag: 'power_adrenaline' },
          { op: 'prime_cue', textExpr: "'Crisis Adrenaline! Added Athletics roll to Stress.'" },
        ],
      }],
    }),

    // ---- Maid-Only Powers (24 remaining of 36) ----
    mkPower('Iron Wall', 'maid', 'Once per attack, negate all Stress from a hit on the Master or yourself by taking the blow.', {
      activeActions: [{ id: 'block', label: 'Iron Wall', actions: [{ op: 'prime_cue', textExpr: "'Iron Wall! Intercepts the attack to protect the Master.'" }] }],
    }),
    mkPower('Trespass', 'maid', 'Take 1d6 Stress to enter any locked room or scene.', {
      activeActions: [{
        id: 'trespass',
        label: 'Trespass (+1d6 Stress)',
        actions: [
          { op: 'delta_resource', target: 'self', resource: 'stress', expr: '1d6', sourceTag: 'power_trespass' },
          { op: 'prime_cue', textExpr: "'Trespass! Crashes into the locked room or private scene.'" },
        ],
      }],
    }),
    mkPower('Weapon From Nowhere', 'maid', 'Draw your Maid Weapon anywhere instantaneously.', {
      activeActions: [{ id: 'draw', label: 'Draw Weapon', actions: [{ op: 'prime_cue', textExpr: "'Weapon From Nowhere! Produces weapon instantly.'" }] }],
    }),
    mkPower('Ultimate Retort', 'maid', 'Take 2 Stress to shut down an argument with an uncounterable retort.', {
      activeActions: [{
        id: 'retort',
        label: 'Ultimate Retort (+2S)',
        actions: [
          { op: 'delta_resource', target: 'self', resource: 'stress', expr: '2', sourceTag: 'power_retort' },
          { op: 'prime_cue', textExpr: "'Ultimate Retort! Argument instantly silenced.'" },
        ],
      }],
    }),
    mkPower('Windows of the Soul', 'maid', 'Expressive eyes: +2 bonus when gaining Favor from the Master.', {
      resourceGainMod: { favor: 2 },
    }),
    mkPower('Maiden\'s Tears', 'maid', 'Take 2d6 Stress to make a tearful request others cannot easily refuse.', {
      activeActions: [{
        id: 'cry',
        label: 'Maiden\'s Tears (+2d6S)',
        actions: [
          { op: 'delta_resource', target: 'self', resource: 'stress', expr: '2d6', sourceTag: 'power_tears' },
          { op: 'prime_cue', textExpr: "'Maiden\'s Tears! Tearful plea makes refusal nearly impossible.'" },
        ],
      }],
    }),
    mkPower('Power of Friendship', 'maid', 'Take 1d6 Stress to remove 2d6 Stress from a fellow maid.', {
      activeActions: [{
        id: 'heal_friend',
        label: 'Friendship (+1d6S/-2d6S)',
        targetRequired: true,
        actions: [
          { op: 'delta_resource', target: 'self', resource: 'stress', expr: '1d6', sourceTag: 'power_friendship' },
          { op: 'delta_resource', target: 'target', resource: 'stress', expr: '-2d6', sourceTag: 'power_friendship' },
          { op: 'prime_cue', textExpr: "'Power of Friendship! Shoulders an ally\'s burden with heartfelt resolve.'" },
        ],
      }],
    }),
    mkPower('Cooked With Love', 'maid', 'Serve a heartfelt dish that removes 1d6 Stress from the eater.', {
      activeActions: [{
        id: 'serve',
        label: 'Serve Meal (-1d6S target)',
        targetRequired: true,
        actions: [
          { op: 'delta_resource', target: 'target', resource: 'stress', expr: '-1d6', sourceTag: 'power_cooking' },
          { op: 'prime_cue', textExpr: "'Cooked With Love! A warm home-cooked dish melts away tension.'" },
        ],
      }],
    }),
    mkPower('Passionate Gaze', 'maid', 'Take 1d6 Stress to earn +1d3 Favor with an intense gaze.', {
      activeActions: [{
        id: 'gaze',
        label: 'Passionate Gaze (+1d6S)',
        actions: [
          { op: 'delta_resource', target: 'self', resource: 'stress', expr: '1d6', sourceTag: 'power_gaze' },
          { op: 'delta_resource', target: 'self', resource: 'favor', expr: '1d3', sourceTag: 'power_gaze' },
          { op: 'prime_cue', textExpr: "'Passionate Gaze! Earned Favor through sheer intensity.'" },
        ],
      }],
    }),
    mkPower('Ultimate Menu', 'maid', 'Whip up any impossible dish on command.', {
      activeActions: [{ id: 'cook', label: 'Ultimate Menu', actions: [{ op: 'prime_cue', textExpr: "'Ultimate Menu: effortlessly serves an impossible culinary masterpiece!'" }] }],
    }),
    mkPower('Instant Cleaning', 'maid', 'Clean any wrecked room instantly.', {
      activeActions: [{ id: 'clean', label: 'Instant Cleaning', actions: [{ op: 'prime_cue', textExpr: "'Instant Cleaning: the entire room sparkles immediately!'" }] }],
    }),
    mkPower('Hard Work', 'maid', 'Sheer diligence grants +3 to Skill action results.', {
      combat: { checkIds: ['action'], when: "attrKey == 'Skill'", resultMod: 3 },
    }),
    mkPower('Absolute Maid', 'maid', 'Immune to Maid Uniform missing/damage penalties.', {
      immuneUniformPenalty: true,
    }),
    mkPower('4-D Dress', 'maid', 'Pull any ordinary household item out of your maid outfit.', {
      activeActions: [{ id: 'pull_item', label: '4-D Dress', actions: [{ op: 'prime_cue', textExpr: "'4-D Dress: pulls an ordinary item straight from a skirt pocket!'" }] }],
    }),
    mkPower('Instant Restraint', 'maid', 'Bind a target instantly with Instant Restraint ropes.', {
      activeActions: [{
        id: 'bind',
        label: 'Bind Target',
        targetRequired: true,
        actions: [
          { op: 'apply_restraint', target: 'target', restraintKey: 'instant_restraint_rope' },
          { op: 'prime_cue', textExpr: "'Instant Restraint! Target bound tight in ropes.'" },
        ],
      }],
    }),
    mkPower('Fake Crying', 'maid', 'Substitute Cunning in place of Affection on action and seduction rolls.', {
      combat: { checkIds: ['action', 'seduction'], attrSubstitute: { from: 'Affection', to: 'Cunning' } },
    }),
    mkPower('Coercion', 'maid', 'Intimidate or blackmail others into backing down.', {
      activeActions: [{ id: 'coerce', label: 'Coercion', actions: [{ op: 'prime_cue', textExpr: "'Coercion: pressures target with menacing aura or leverage.'" }] }],
    }),
    mkPower('Mockery', 'maid', 'Deal 2 Stress to a target with a cutting insult.', {
      activeActions: [{
        id: 'mock',
        label: 'Mockery (+2S target)',
        targetRequired: true,
        actions: [
          { op: 'delta_resource', target: 'target', resource: 'stress', expr: '2', sourceTag: 'power_mockery' },
          { op: 'prime_cue', textExpr: "'Mockery! A cutting remark stings the target\'s pride.'" },
        ],
      }],
    }),
    mkPower('Karma', 'maid', 'Turn a rival\'s own bad luck back onto them.', {
      activeActions: [{ id: 'karma', label: 'Invoke Karma', actions: [{ op: 'prime_cue', textExpr: "'Karma! Rival suffers poetic justice for their mischief.'" }] }],
    }),
    mkPower('Teleport', 'maid', 'Appear anywhere inside the mansion instantaneously.', {
      activeActions: [{ id: 'teleport', label: 'Teleport', actions: [{ op: 'prime_cue', textExpr: "'Teleport! Appears instantaneously elsewhere in the mansion.'" }] }],
    }),
    mkPower('Escape', 'maid', 'Slip away from combat or pursuit with 0 Stress.', {
      activeActions: [{ id: 'escape', label: 'Escape', actions: [{ op: 'prime_cue', textExpr: "'Escape! Slips safely away unscathed.'" }] }],
    }),
    mkPower('Persistence', 'maid', 'Reduce incoming Stress by 1 (min 0).', {
      stressTakenMod: -1,
    }),
    mkPower('Tenacity', 'maid', 'Take 2 Stress to bounce right back up from defeat or fainting.', {
      activeActions: [{
        id: 'rally',
        label: 'Tenacity (+2S, Stand Up)',
        actions: [
          { op: 'delta_resource', target: 'self', resource: 'stress', expr: '2', sourceTag: 'power_tenacity' },
          { op: 'remove_condition', target: 'self', key: 'fainted' },
          { op: 'prime_cue', textExpr: "'Tenacity! Refuses to stay down and returns to action.'" },
        ],
      }],
    }),
    mkPower('Immune to Pain', 'maid', 'Ignore Stress damage from losing combat.', {
      combat: { checkIds: ['combat'], zeroStressOnFail: true },
    }),

    // ---- Butler-Only Powers (24 remaining of 36) ----
    mkPower('Surprise Attack', 'butler', 'Add +10 to the result of your first weapon attack in combat.', {
      activeActions: [{
        id: 'ambush',
        label: 'Surprise Attack (+10 Res)',
        actions: [
          { op: 'arm_check_mod', target: 'self', resultModExpr: '10' },
          { op: 'prime_cue', textExpr: "'Surprise Attack! Strikes suddenly from an unexpected angle with devastating precision.'" },
        ],
      }],
    }),
    mkPower('Now You See Him...', 'butler', 'Move anywhere inside the mansion instantaneously.', {
      activeActions: [{ id: 'blink', label: 'Appear Anywhere', actions: [{ op: 'prime_cue', textExpr: "'Now You See Him...: instantly appears anywhere inside the mansion.'" }] }],
    }),
    mkPower('Support', 'butler', 'Spend 1d6 Favor to modify someone else\'s die roll by +1 or -1.', {
      activeActions: [{
        id: 'support',
        label: 'Support (1d6F, +1/-1 Die)',
        costResource: 'favor',
        costExpr: '1d6',
        targetRequired: true,
        choices: [{
          key: 'dir',
          label: 'Direction',
          kind: 'options',
          options: [
            { value: '1', label: '+1 Die', actions: [{ op: 'arm_check_mod', target: 'target', dieModExpr: '1' }] },
            { value: '-1', label: '-1 Die', actions: [{ op: 'arm_check_mod', target: 'target', dieModExpr: '-1' }] },
          ],
        }],
        actions: [{ op: 'prime_cue', textExpr: "'Support! Steps in smoothly to guide the target\'s next move.'" }],
      }],
    }),
    mkPower('Intrigue', 'butler', 'Resist maid actions when the Master isn\'t watching.', {
      activeActions: [{ id: 'intrigue', label: 'Intrigue', actions: [{ op: 'prime_cue', textExpr: "'Intrigue: counters maid actions while the Master is away.'" }] }],
    }),
    mkPower('Knowing Laugh', 'butler', 'Auto-succeed ignoring maid disruptions (except Seduction).', {
      activeActions: [{ id: 'laugh', label: 'Knowing Laugh', actions: [{ op: 'prime_cue', textExpr: "'Knowing Laugh: calmly brushes aside maid disruptions.'" }] }],
    }),
    mkPower('Insight', 'butler', 'With an intent gaze, make an opponent refuse to attack.', {
      activeActions: [{ id: 'insight', label: 'Insight', actions: [{ op: 'prime_cue', textExpr: "'Insight: intense gaze makes opponent unwilling to attack.'" }] }],
    }),
    mkPower('Futile', 'butler', 'Prevent an opponent from using special powers or Favor.', {
      activeActions: [{ id: 'futile', label: 'Futile!', actions: [{ op: 'prime_cue', textExpr: "'Futile! Opponent cannot use special powers or Favor this exchange.'" }] }],
    }),
    mkPower('Person Inside', 'butler', 'Switch roles between Butler and Maid whenever you wish.', {
      activeActions: [{
        id: 'swap_role',
        label: 'Toggle Maid/Butler',
        actions: [
          { op: 'change_role', target: 'self', toggleBetween: ['butler', 'maid'] },
          { op: 'prime_cue', textExpr: "'Person Inside! Revealed the maid inside and swapped roles.'" },
        ],
      }],
    }),
    mkPower('Fighting Spirit', 'butler', '+1 die in combat against any non-butler opponent.', {
      combat: { checkIds: ['combat'], when: "defender && defender.role != 'butler'", dieMod: 1 },
    }),
    mkPower('Eerie', 'butler', '-1 penalty to resistance rolls against you by the opposite sex.', {
      activeActions: [{ id: 'eerie', label: 'Eerie Aura', actions: [{ op: 'prime_cue', textExpr: "'Eerie: an unsettling aura unnerves onlookers and shakes their composure.'" }] }],
    }),
    mkPower('Limiter', 'butler', 'Release limiter for 2 Athletics attacks, taking 10 Stress per attack.', {
      activeActions: [{
        id: 'release',
        label: 'Release Limiter (+10S)',
        actions: [
          { op: 'delta_resource', target: 'self', resource: 'stress', expr: '10', sourceTag: 'power_limiter' },
          { op: 'prime_cue', textExpr: "'Limiter released! Pushes recklessly past normal limits in a strain-inducing flurry.'" },
        ],
      }],
    }),
    mkPower('Berserker', 'butler', 'All-out Athletics attack hitting friend and foe alike (+1 die).', {
      activeActions: [{
        id: 'berserk',
        label: 'Berserker (+1 Die)',
        actions: [
          { op: 'arm_check_mod', target: 'self', dieModExpr: '1' },
          { op: 'prime_cue', textExpr: "'Berserker! Launches a wild all-out assault regardless of friend or foe.'" },
        ],
      }],
    }),
    mkPower('Backup', 'butler', 'Prevent a maid who failed from losing Favor.', {
      activeActions: [{ id: 'backup', label: 'Backup Maid', actions: [{ op: 'prime_cue', textExpr: "'Backup! Stepped in to prevent a maid\'s Favor loss.'" }] }],
    }),
    mkPower('Twisted Love', 'butler', 'Every time you gain Favor, also reduce Stress by the same amount.', {
      hooks: [{
        id: 'twisted_love_heal',
        trigger: 'onResourceDelta',
        priority: 40,
        when: "tx.resource == 'favor' && tx.delta > 0",
        actions: [{ op: 'delta_resource', target: 'self', resource: 'stress', expr: '-tx.delta', sourceTag: 'power_twisted_love' }],
      }],
    }),
    mkPower('Deep Trust', 'butler', 'Each time you gain Favor from the Master, receive +2 extra Favor.', {
      resourceGainMod: { favor: 2 },
    }),
    mkPower('Bonds of the Heart', 'butler', 'Sensible assistance grants +2 additional Favor when rewarded.', {
      resourceGainMod: { favor: 2 },
    }),
    mkPower('Two As One', 'butler', 'Instantly arrive and absorb Stress intended for the Master.', {
      activeActions: [{ id: 'intercept', label: 'Two As One', actions: [{ op: 'prime_cue', textExpr: "'Two As One! Instantly arrives to absorb the Master\'s Stress.'" }] }],
    }),
    mkPower('Old Hand', 'butler', 'Declare familiarity with a Special Quality or weapon you weren\'t listed as having.', {
      activeActions: [{ id: 'old_hand', label: 'Old Hand', actions: [{ op: 'prime_cue', textExpr: "'Old Hand: demonstrates unexpected mastery of a skill or weapon.'" }] }],
    }),
    mkPower('As Expected', 'butler', 'Spend 2 Favor to automatically match an opponent\'s Luck resistance roll.', {
      activeActions: [{
        id: 'expected',
        label: 'As Expected (2 Favor)',
        costResource: 'favor',
        costExpr: '2',
        actions: [{ op: 'prime_cue', textExpr: "'As Expected! Automatically ties the opponent\'s Luck roll.'" }],
      }],
    }),
    mkPower('Consequences', 'butler', 'Spend 3 Favor to reroll the die for any action.', {
      activeActions: [{
        id: 'reroll',
        label: 'Consequences (3 Favor)',
        costResource: 'favor',
        costExpr: '3',
        actions: [{ op: 'prime_cue', textExpr: "'Consequences! Cools nerves and calls in goodwill to turn the moment around.'" }],
      }],
    }),
    mkPower('Invincible', 'butler', 'Take no Stress from attacks made with Attributes of 2 or less.', {
      combat: { checkIds: ['combat'], when: 'defenderAttr <= 2', zeroStressOnFail: true },
    }),
    mkPower('Connections', 'butler', 'Call upon outside organizations for assistance.', {
      activeActions: [{ id: 'call_help', label: 'Call Connections', actions: [{ op: 'prime_cue', textExpr: "'Connections: requests outside organizational support.'" }] }],
    }),
    mkPower('Manly Tears', 'butler', 'Take 2d6 Stress to make a heartfelt request of others.', {
      activeActions: [{
        id: 'cry',
        label: 'Manly Tears (+2d6S)',
        actions: [
          { op: 'delta_resource', target: 'self', resource: 'stress', expr: '2d6', sourceTag: 'power_tears' },
          { op: 'prime_cue', textExpr: "'Manly Tears! Heartfelt request moves others.'" },
        ],
      }],
    }),
    mkPower('Meatshield', 'butler', 'Absorb Stress meant for up to two allies in sight.', {
      activeActions: [{ id: 'shield', label: 'Meatshield', actions: [{ op: 'prime_cue', textExpr: "'Meatshield! Intercepts incoming Stress for up to two allies.'" }] }],
    }),
  ];

  const out = {};
  for (const p of list) out[p.key] = p;
  return out;
}

export function buildButlerPowerTables() {
  const mk = (id, label, names) => ({
    id,
    label,
    kind: 'list_1d',
    dice: '1d6',
    entries: names.map((n, i) => ({ range: String(i + 1), label: n })),
  });
  return {
    butler_powers_Shadow: mk('butler_powers_Shadow', 'Butler Powers: Shadow (1d6)', [
      'Super Evasion', 'Lock Picking', 'Stalking', 'Surprise Attack', 'Saw It', 'Now You See Him...',
    ]),
    butler_powers_Elite: mk('butler_powers_Elite', 'Butler Powers: Elite (1d6)', [
      'Support', 'Intrigue', 'Knowing Laugh', 'Insight', 'Trap', 'Futile',
    ]),
    butler_powers_Monster: mk('butler_powers_Monster', 'Butler Powers: Monster (1d6)', [
      'Person Inside', 'Fighting Spirit', 'Eerie', 'Limiter', 'Giant Weapon', 'Berserker',
    ]),
    butler_powers_Partner: mk('butler_powers_Partner', 'Butler Powers: Partner (1d6)', [
      'Backup', 'World for Two', 'Twisted Love', 'Deep Trust', 'Bonds of the Heart', 'Two As One',
    ]),
    butler_powers_Gothic: mk('butler_powers_Gothic', 'Butler Powers: Gothic (1d6)', [
      'Punishment', 'Lie Detector', 'Old Hand', 'As Expected', 'Foreboding', 'Consequences',
    ]),
    butler_powers_Veteran: mk('butler_powers_Veteran', 'Butler Powers: Veteran (1d6)', [
      'Invincible', 'Crisis Adrenaline', 'Connections', 'Chance Meeting', 'Manly Tears', 'Meatshield',
    ]),
  };
}
