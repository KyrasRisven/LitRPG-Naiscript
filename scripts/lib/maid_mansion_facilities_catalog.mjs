// All 36 Mansion Creation Special Facilities (Maid RPG Corebook p. 63 / PDF p. 69).
// Exact `name` values match `mansion_facilities` table labels so `generateStage()` syncs them automatically.

function mkMfac(code, name, summary, extra = {}) {
  return {
    key: `mfac_${code}`,
    name,
    kind: 'facility',
    scope: 'stage',
    rollCode: `MF-${code}`,
    summary,
    ...extra,
    narrative: {
      exposeTo: 'memory',
      proseCue: summary,
      priority: 40,
      ...(extra.narrative || {}),
    },
  };
}

export function buildMaidMansionFacilitiesCatalog() {
  return {
    mfac_11: mkMfac('11', 'Beach', 'Private beach: roll an extra die for Romantic Activities done by two people on the beach.', {
      activeActions: [{
        id: 'beach_romance',
        label: 'Beach Romance (-1d6 Stress)',
        actions: [
          { op: 'delta_resource', target: 'self', resource: 'stress', expr: '-1d6', sourceTag: 'romantic_activity' },
          { op: 'prime_cue', textExpr: "'A romantic mood sweeps across the sunlit beach between the two of them.'" },
        ],
      }],
    }),
    mfac_12: mkMfac('12', 'Large Bath', 'Everyone can bathe at once. Gain +1d6 Favor when bathing.', {
      activeActions: [{
        id: 'bathe',
        label: 'Bathe Together (+1d6 Favor)',
        actions: [
          { op: 'delta_resource', target: 'self', resource: 'favor', expr: '1d6', sourceTag: 'large_bath' },
          { op: 'prime_cue', textExpr: "'Enjoyed the Large Bath together and gained Favor!'" },
        ],
      }],
    }),
    mfac_13: mkMfac('13', 'Open-Air Bath', 'Hot spring open-air bath: once a day bathe to remove 2d6 Stress.', {
      activeActions: [{
        id: 'hot_spring',
        label: 'Soak (1/day, -2d6 Stress)',
        charges: 1,
        chargeReset: 'rest',
        actions: [
          { op: 'delta_resource', target: 'self', resource: 'stress', expr: '-2d6', sourceTag: 'hot_spring' },
          { op: 'prime_cue', textExpr: "'Relaxed in the Open-Air Bath hot spring.'" },
        ],
      }],
    }),
    mfac_14: mkMfac('14', 'Indoor Pool', 'Warm indoor pool: halves the Favor cost of swimsuit costume changes (round down).', {
      equipCostMods: [{ matchKeys: ['c1_21', 'c1_22', 'c1_23', 'c1_24'], matchTags: ['swimsuit'], mult: 0.5 }],
    }),
    mfac_15: mkMfac('15', 'Outdoor Pool', 'Unusable in winter; houses a shark or crocodile pet (all attributes 3).', {
      activeActions: [{
        id: 'release_pet',
        label: 'Call Pool Shark/Croc',
        charges: 1,
        actions: [{
          op: 'spawn_actor',
          name: 'Pool Shark/Crocodile',
          role: 'npc',
          attrs: { Athletics: 3, Affection: 3, Skill: 3, Cunning: 3, Luck: 3, Will: 3 },
          spirit: 30,
          traits: ['Pool Pet'],
        }],
      }],
    }),
    mfac_16: mkMfac('16', 'Tennis Court', 'Reduces the cost of the Tennis Wear costume change to 2 Favor.', {
      equipCostMods: [{ matchKeys: ['c1_26'], set: 2 }],
    }),
    mfac_21: mkMfac('21', 'Perfect Shielding', 'Mansion survives underwater, in vacuum, or during floods normally.'),
    mfac_22: mkMfac('22', 'Soundproof', 'Impossible to overhear between rooms without wiretaps or similar.'),
    mfac_23: mkMfac('23', 'Preliminary Construction', 'Backup mansion site ready; if destroyed, rebuild once for next session.'),
    mfac_24: mkMfac('24', 'Mobility', 'The mansion can move quickly and even fend off attackers.', {
      activeActions: [{
        id: 'evade',
        label: 'Move Mansion',
        actions: [{ op: 'prime_cue', textExpr: "'The mansion engages its mobile engines to reposition or fend off attackers!'" }],
      }],
    }),
    mfac_25: mkMfac('25', 'Barrier', 'Electromagnetic barrier: attacks against the mansion suffer -10 to the die roll.', {
      activeActions: [{
        id: 'barrier_cue',
        label: 'Raise Barrier (-10 Enemy)',
        actions: [{ op: 'prime_cue', textExpr: "'The Electromagnetic Barrier hums alive, shielding the mansion from incoming assaults.'" }],
      }],
    }),
    mfac_26: mkMfac('26', 'Electromagnetic Isolation', 'Signals and telepathy cannot penetrate inside the mansion.'),
    mfac_31: mkMfac('31', 'Game Room', 'Games of chance; losers may remove a piece of clothing instead of taking Stress.', {
      activeActions: [{
        id: 'play_game',
        label: 'Strip Game Wager',
        actions: [{ op: 'prime_cue', textExpr: "'Game Room wager! Loser may remove an article of clothing instead of taking Stress.'" }],
      }],
    }),
    mfac_32: mkMfac('32', 'Medical Room', 'Spend your own Favor to reduce another PC\'s Stress without rolling.', {
      activeActions: [{
        id: 'treat',
        label: 'Treat Ally (1d6 Favor -> -Stress)',
        costResource: 'favor',
        costExpr: '1d6',
        targetRequired: true,
        actions: [
          { op: 'delta_resource', target: 'target', resource: 'stress', expr: '-1d6', sourceTag: 'medical_room' },
          { op: 'prime_cue', textExpr: "'Treated ally in the Medical Room, removing Stress with no roll!'" },
        ],
      }],
    }),
    mfac_33: mkMfac('33', 'Religious Facility', 'Shrine or church: halves the Favor cost of Shrine Maiden and Nun costume changes.', {
      equipCostMods: [{ matchKeys: ['c1_32', 'c1_33'], mult: 0.5 }],
    }),
    mfac_34: mkMfac('34', 'Secret Annex', 'Spend 10 Favor for a 5-minute World for Two seclusion.', {
      activeActions: [{
        id: 'world_for_two',
        label: 'World for Two (10 Favor)',
        costResource: 'favor',
        costExpr: '10',
        actions: [
          { op: 'add_timed_effect', target: 'self', id: 'world_for_two', label: 'World for Two', durationMinutes: 5 },
          { op: 'prime_cue', textExpr: "'Secret Annex: sealed away in a World for Two for 5 in-game minutes!'" },
        ],
      }],
    }),
    mfac_35: mkMfac('35', 'Canopied Bed', 'Maids and Head Maids get +1 die for actions relating to this bed.', {
      activeActions: [{
        id: 'bed_bonus',
        label: 'Canopied Bed (+1 Die)',
        requiresExpr: "actor.role == 'maid' || actor.role == 'head_maid'",
        actions: [
          { op: 'arm_check_mod', target: 'self', dieModExpr: '1' },
          { op: 'prime_cue', textExpr: "'The lush Canopied Bed invites effortless comfort and intimacy.'" },
        ],
      }],
    }),
    mfac_36: mkMfac('36', 'Traces of Memories', 'If Roots are Childhood Friend, Hereditary Maid, or Distant Relative, gain +10 starting Favor.', {
      activeActions: [{
        id: 'claim_memories',
        label: 'Claim Memory Favor (+10)',
        charges: 1,
        requiresExpr: "actor.flags.roots == 'Childhood Friend' || actor.flags.roots == 'Hereditary Maid' || actor.flags.roots == 'Distant Relative'",
        actions: [
          { op: 'delta_resource', target: 'self', resource: 'favor', expr: '10', sourceTag: 'traces_of_memories' },
          { op: 'prime_cue', textExpr: "'Nostalgic Traces of Memories warm the Master\'s heart deeply.'" },
        ],
      }],
    }),
    mfac_41: mkMfac('41', 'Self-Destruct Switch', 'Master can instantly eliminate any NPC at the cost of destroying the mansion.', {
      activeActions: [{
        id: 'detonate',
        label: 'Self-Destruct (Master)',
        requiresExpr: "actor.role == 'master'",
        charges: 1,
        actions: [{ op: 'prime_cue', textExpr: "'SELF-DESTRUCT ACTIVATED! The targeted NPC is eliminated, but the mansion is annihilated!'" }],
      }],
    }),
    mfac_42: mkMfac('42', 'Strategic Preparations', '+1 die when attacking with a Maid Weapon or Butler Weapon.', {
      combat: { checkIds: ['combat'], when: 'actor.flags.weapons && actor.flags.weapons.length > 0', dieMod: 1 },
    }),
    mfac_43: mkMfac('43', 'Treasury', 'The Master may hold a third Power Source.', {
      activeActions: [{
        id: 'claim_power_source',
        label: 'Claim 3rd Power Source',
        requiresExpr: "actor.role == 'master'",
        charges: 1,
        actions: [
          { op: 'delta_resource', target: 'self', resource: 'powerSources', expr: '1', sourceTag: 'treasury' },
          { op: 'prime_cue', textExpr: "'Treasury wealth grants the Master a third Power Source!'" },
        ],
      }],
    }),
    mfac_44: mkMfac('44', 'Stable', 'Provides a horse (attributes 2, Spirit 0) for each resident.', {
      activeActions: [{
        id: 'summon_horse',
        label: 'Mount Horse',
        actions: [{
          op: 'spawn_actor',
          name: 'Mansion Horse',
          role: 'npc',
          attrs: { Athletics: 2, Affection: 2, Skill: 2, Cunning: 2, Luck: 2, Will: 0 },
          spirit: 0,
          traits: ['Mount'],
        }],
      }],
    }),
    mfac_45: mkMfac('45', 'Jungle', 'Mansion surrounded by thick jungle: use the Wild Kingdom random event table.', {
      activeActions: [{
        id: 'jungle_event',
        label: 'Wild Kingdom Event',
        actions: [{ op: 'roll_table', tableId: 'random_events_wild_kingdom', prefix: 'JUNGLE EVENT: ' }],
      }],
    }),
    mfac_46: mkMfac('46', 'Private Army', 'Private military force treated as pets with all attributes at 3.', {
      activeActions: [{
        id: 'deploy_troops',
        label: 'Deploy Private Army',
        charges: 1,
        actions: [{
          op: 'spawn_actor',
          name: 'Private Army Squad',
          role: 'npc',
          attrs: { Athletics: 3, Affection: 3, Skill: 3, Cunning: 3, Luck: 3, Will: 3 },
          spirit: 30,
          traits: ['Private Army'],
        }],
      }],
    }),
    mfac_51: mkMfac('51', 'Superintendent', 'Head Maid gains the Superintendent Special Quality and +1 Affection and Will.', {
      activeActions: [{
        id: 'appoint_superintendent',
        label: 'Head Maid Bonus (+1 AFF/WIL)',
        requiresExpr: "actor.role == 'head_maid'",
        charges: 1,
        actions: [
          { op: 'add_trait', target: 'self', trait: 'Superintendent' },
          { op: 'set_attr', target: 'self', attr: 'Affection', mode: 'add', expr: '1' },
          { op: 'set_attr', target: 'self', attr: 'Will', mode: 'add', expr: '1' },
          { op: 'prime_cue', textExpr: "'Appointed as Superintendent, carrying new poise and authority throughout the mansion.'" },
        ],
      }],
    }),
    mfac_52: mkMfac('52', 'Secret Base', '+1 die in combat against organizations.', {
      activeActions: [{
        id: 'org_bonus',
        label: 'Base Ambush (+1 Die vs Org)',
        actions: [
          { op: 'arm_check_mod', target: 'self', dieModExpr: '1' },
          { op: 'prime_cue', textExpr: "'The Secret Base gives a sharp tactical edge against shadowy rivals.'" },
        ],
      }],
    }),
    mfac_53: mkMfac('53', 'Waste Disposal Facility', 'Take 10 Stress to discard cursed items.', {
      activeActions: [{
        id: 'dispose_curse',
        label: 'Incinerate Curse (+10 Stress)',
        actions: [
          { op: 'delta_resource', target: 'self', resource: 'stress', expr: '10', sourceTag: 'waste_disposal' },
          { op: 'remove_item', target: 'self', itemKey: '*', kind: 'curse' },
          { op: 'prime_cue', textExpr: "'Incinerated cursed items in the Waste Disposal Facility amidst acrid, nerve-wracking smoke.'" },
        ],
      }],
    }),
    mfac_54: mkMfac('54', 'Underground Kingdom', 'Character with the highest Cunning gets +1 to all die rolls.', {
      activeActions: [{
        id: 'cunning_boon',
        label: 'Highest CUN (+1 Die)',
        actions: [
          { op: 'arm_check_mod', target: 'self', dieModExpr: '1' },
          { op: 'prime_cue', textExpr: "'The sprawling Underground Kingdom lends cunning leverage beneath the mansion.'" },
        ],
      }],
    }),
    mfac_55: mkMfac('55', 'Secret Passages', 'Roll on the mansion encounter table to see who you run into.', {
      activeActions: [{
        id: 'passage_encounter',
        label: 'Sneak Passage',
        actions: [{ op: 'prime_cue', textExpr: "'Slips quietly through hidden Secret Passages — someone unexpected may be just around the corner!'" }],
      }],
    }),
    mfac_56: mkMfac('56', 'Portrait', 'Highest-Affection character can gaze at the Master\'s portrait once per day for +2 Favor.', {
      activeActions: [{
        id: 'gaze_portrait',
        label: 'Gaze Portrait (1/day, +2F)',
        charges: 1,
        chargeReset: 'rest',
        actions: [
          { op: 'delta_resource', target: 'self', resource: 'favor', expr: '2', sourceTag: 'portrait' },
          { op: 'prime_cue', textExpr: "'Gazed affectionately at the Master\'s Portrait, winning warm goodwill.'" },
        ],
      }],
    }),
    mfac_61: mkMfac('61', 'Laboratory', 'Halves the Favor cost of the Scientist costume change (round down).', {
      equipCostMods: [{ matchKeys: ['c1_34'], mult: 0.5 }],
    }),
    mfac_62: mkMfac('62', 'Otherworld Gate', 'Open to roll on the World table and shift the entire mansion to a new world!', {
      activeActions: [{
        id: 'open_gate',
        label: 'Open Gate (New World)',
        actions: [{ op: 'roll_table', tableId: 'mansion_worlds', prefix: 'OTHERWORLD GATE: World shifts to ' }],
      }],
    }),
    mfac_63: mkMfac('63', 'Hidden Room', 'Once per scenario, open to obtain a random Item or Special Facility.', {
      activeActions: [{
        id: 'loot_room',
        label: 'Open Hidden Room (1/sess)',
        charges: 1,
        actions: [{ op: 'roll_table', target: 'grant_random_item' }],
      }],
    }),
    mfac_64: mkMfac('64', 'Torture Room', 'Spend 2d6 Favor to use the Punishment or Lie Detector Maid Power.', {
      activeActions: [{
        id: 'use_torture_power',
        label: 'Interrogate (2d6 Favor)',
        costResource: 'favor',
        costExpr: '2d6',
        choices: [{
          key: 'power',
          label: 'Power',
          kind: 'options',
          options: [
            { value: 'Punishment', label: 'Punishment', actions: [{ op: 'prime_cue', textExpr: "'Torture Room: delivers stern, dramatic mansion discipline.'" }] },
            { value: 'Lie Detector', label: 'Lie Detector', actions: [{ op: 'prime_cue', textExpr: "'Torture Room (Lie Detector): force target to confess whether they lied!'" }] },
          ],
        }],
        actions: [],
      }],
    }),
    mfac_65: mkMfac('65', 'Old Well', 'Spend 1 Favor at the well to roll on the Horror Normal Event table.', {
      activeActions: [{
        id: 'peer_well',
        label: 'Peer Into Well (1 Favor)',
        costResource: 'favor',
        costExpr: '1',
        actions: [{ op: 'roll_table', tableId: 'normal_events_horror', prefix: 'OLD WELL (HORROR): ' }],
      }],
    }),
    mfac_66: mkMfac('66', 'Dungeon', 'Underground prison: NPC enemies can be imprisoned instead of dying.', {
      activeActions: [{
        id: 'imprison',
        label: 'Imprison Defeated NPC',
        actions: [{ op: 'prime_cue', textExpr: "'Enemy NPC imprisoned in the mansion Dungeon instead of being slain.'" }],
      }],
    }),
  };
}
