import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSrc } from './helpers/loadModule.mjs';
import { createMockApi, collectUiNodes, VALID_NAISCRIPT_WIDGETS } from './helpers/mockApi.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadLorebookManifest(fileName) {
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'lorebooks', fileName), 'utf8'));
  const entry = raw.entries.find((e) => String(e.text || '').includes('LITRPG_LB_RULESET_MANIFEST'));
  assert.ok(entry, `Missing manifest entry in ${fileName}`);
  const s = entry.text.indexOf('<!-- LITRPG_DATA_START -->') + '<!-- LITRPG_DATA_START -->'.length;
  const e = entry.text.indexOf('<!-- LITRPG_DATA_END -->');
  return JSON.parse(entry.text.slice(s, e).trim());
}

test('resolveActorGagState detects none, partial, full, tightness, stacking, and trait bypass', async () => {
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { resolveActorGagState } = await loadSrc('engine/speechGag.ts');

  const core = loadLorebookManifest('tri_state_core.lorebook');
  const compiled = compileRuleset(core);
  const store = createInitialStore(compiled, { actorName: 'Aria', emptyActors: true });
  const aria = createInitialActor(compiled, 'pc_aria', 'Aria', { role: 'pc', faction: 'party', playerControlled: true, seed: 1 });
  store.actors[aria.id] = aria;
  store.activeActorId = aria.id;

  // Ungagged
  assert.equal(resolveActorGagState(compiled, store, aria.id).state, 'none');

  // Partial (bit_gag, tightness 1 -> gagLevel 5, style bit)
  aria.activeRestraints = [{ key: 'bit_gag', durability: 40, tightness: 1 }];
  store.stateRev++;
  const partial = resolveActorGagState(compiled, store, aria.id);
  assert.equal(partial.state, 'partial');
  assert.equal(partial.level, 5);
  assert.equal(partial.style, 'bit');

  // Tightening bit_gag escalates level
  aria.activeRestraints = [{ key: 'bit_gag', durability: 40, tightness: 3 }];
  store.stateRev++;
  const tightPartial = resolveActorGagState(compiled, store, aria.id);
  assert.equal(tightPartial.level, 9);
  assert.equal(tightPartial.state, 'partial');

  // Full (ball_gag, tightness 2 -> explicit 13 + (2-1)*2 = 15, style muffled)
  aria.activeRestraints = [{ key: 'ball_gag', durability: 45, tightness: 2 }];
  store.stateRev++;
  const full = resolveActorGagState(compiled, store, aria.id);
  assert.equal(full.state, 'full');
  assert.equal(full.style, 'muffled');
  assert.ok(full.level >= 13);

  // Stacking two mouth restraints boosts level and caps at 20
  aria.activeRestraints = [
    { key: 'bit_gag', durability: 40, tightness: 2 },
    { key: 'ball_gag', durability: 45, tightness: 3 },
  ];
  store.stateRev++;
  const stacked = resolveActorGagState(compiled, store, aria.id);
  assert.equal(stacked.state, 'full');
  assert.equal(stacked.level, 20);
  assert.equal(stacked.sources.length, 2);

  // Trait bypass restoring speech & clear_speech suppresses garbling
  const withBypass = structuredClone(core);
  withBypass.traits = [
    ...(withBypass.traits || []),
    { key: 'telepathy', name: 'Telepathy', category: 'perk', summary: 'Bypasses gags.', bypassCapabilities: ['speech', 'clear_speech'] },
  ];
  const compBypass = compileRuleset(withBypass);
  aria.traits = ['telepathy'];
  store.stateRev++;
  assert.equal(resolveActorGagState(compBypass, store, aria.id).state, 'none');

  // Capability-only restraint without explicit gagLevel still auto-detects
  const capOnly = structuredClone(core);
  capOnly.restraints.restraints.custom_cloth = {
    zones: ['mouth'],
    layerId: 'gear_and_bonds',
    tightness: 1,
    wear: 20,
    blocksCapabilities: ['clear_speech'],
    escapeMethods: [{ method: 'struggle' }],
  };
  const compCap = compileRuleset(capOnly);
  aria.traits = [];
  aria.activeRestraints = [{ key: 'custom_cloth', durability: 20, tightness: 1 }];
  store.stateRev++;
  const autoPartial = resolveActorGagState(compCap, store, aria.id);
  assert.equal(autoPartial.state, 'partial');
  assert.equal(autoPartial.level, 4);
});

test('garbleSpeechText transforms partial, ring, full, and sealed tiers while preserving emotes, OOC, and punctuation', async () => {
  const { garbleSpeechText } = await loadSrc('engine/speechGag.ts');

  const input = 'Please LET me go! *struggles* ((hold on)) ?';

  // Light partial
  const light = garbleSpeechText(input, { state: 'partial', level: 4, style: 'muzzle', sources: ['Pet Muzzle'], primarySource: 'Pet Muzzle' });
  assert.notEqual(light, input);
  assert.ok(light.includes('*struggles*'), 'Emotes must stay untouched');
  assert.ok(light.includes('((hold on))'), 'OOC notes must stay untouched');
  assert.ok(light.includes('!') && light.endsWith('?'), 'Punctuation must stay untouched');

  // Open-jaw ring gag (full) should avoid closed-lip m/p/b sounds
  const ring = garbleSpeechText('Please help me baby!', { state: 'full', level: 12, style: 'ring', sources: ['Runed Ring Gag'], primarySource: 'Runed Ring Gag' });
  assert.ok(!/[mpb]/i.test(ring.replace(/[^A-Za-z]/g, '')), `Ring gag should not produce closed-lip m/p/b: ${ring}`);

  // Full muffled gag
  const full = garbleSpeechText('Please LET me go!', { state: 'full', level: 13, style: 'muffled', sources: ['Ball Gag'], primarySource: 'Ball Gag' });
  assert.notEqual(full, 'Please LET me go!');
  assert.ok(/^[A-Z]/.test(full), 'Leading capitalization should persist');
  const words = full.split(/\s+/);
  assert.equal(words[1], words[1].toUpperCase(), 'ALL CAPS shouting should stay ALL CAPS');

  // Sealed deep gag
  const sealed = garbleSpeechText('Untie me right now!', { state: 'full', level: 17, style: 'sealed', sources: ['Dildo Gag'], primarySource: 'Dildo Gag' });
  assert.ok(/^[mnhgp\s!]+$/i.test(sealed), `Sealed gag should output tight muffled hums: ${sealed}`);

  // Standalone punctuation shortcut untouched
  assert.equal(garbleSpeechText('!', { state: 'full', level: 17, style: 'sealed', sources: [], primarySource: '' }), '!');
  assert.equal(garbleSpeechText('?', { state: 'full', level: 17, style: 'sealed', sources: [], primarySource: '' }), '?');
});

test('onTextAdventureInput hook handles Say (wrapped & raw), partial AN hint lifecycle, full gag privacy, Do quotes, and PC speaker resolution', async () => {
  const { registerInterpreterHost } = await loadSrc('host/entry.ts');
  const { createInitialActor } = await loadSrc('state/store.ts');
  const { buildAuthorNoteBlock } = await loadSrc('narrative/contextBuilder.ts');

  const core = loadLorebookManifest('tri_state_core.lorebook');
  const mock = createMockApi({
    document: 'Aria faces the guard.',
    documentEditGranted: true,
    storyEditGranted: true,
  });
  const host = await registerInterpreterHost(mock.api, { defaultManifest: core });
  await mock.triggerHook('onScriptsLoaded');
  const { compiled, store } = host.getState();

  const aria = createInitialActor(compiled, 'pc_aria', 'Aria', { role: 'pc', faction: 'party', playerControlled: true, seed: 1 });
  const guard = createInitialActor(compiled, 'npc_guard', 'Guard', { role: 'npc', faction: 'hostile', playerControlled: false, seed: 2 });
  guard.activeRestraints = [{ key: 'ball_gag', durability: 45, tightness: 2 }];
  store.actors = { [aria.id]: aria, [guard.id]: guard };
  store.activeActorId = guard.id; // Inspecting gagged NPC sheet

  // Speaking PC (Aria) is ungagged, so Say must pass through untouched
  const ungaggedRes = await mock.triggerHook('onTextAdventureInput', { mode: 'dialogue', inputText: '> You say "Stand down."' });
  assert.equal(ungaggedRes, undefined);

  // Give Aria a partial bit gag -> garbles Say AND primes partial AN hint
  aria.activeRestraints = [{ key: 'bit_gag', durability: 40, tightness: 1 }];
  store.stateRev++;
  const partialWrapped = await mock.triggerHook('onTextAdventureInput', {
    mode: 'dialogue',
    inputText: '> You say "Please untie me!"',
  });
  assert.ok(partialWrapped?.inputText?.startsWith('> You say "'));
  assert.notEqual(partialWrapped.inputText, '> You say "Please untie me!"');
  assert.ok(store.ui.gagSpeechHint?.includes('Please untie me!'));
  const partialAn = buildAuthorNoteBlock(compiled, store);
  assert.ok(partialAn.includes('Speech Note:'), `Expected Speech Note in AN:\n${partialAn}`);
  assert.ok(partialAn.includes('Please untie me!'));

  // Failed/empty generation must preserve gagSpeechHint
  await mock.triggerHook('onGenerationEnd', { text: '   ' });
  assert.ok(store.ui.gagSpeechHint?.includes('Please untie me!'));

  // Valid generation clears gagSpeechHint
  await mock.triggerHook('onGenerationEnd', { text: 'The guard tilts his head, squinting to catch the slurred plea.' });
  assert.equal(store.ui.gagSpeechHint, '');

  // Unwrapped dialogue input works too
  const partialRaw = await mock.triggerHook('onTextAdventureInput', {
    mode: 'dialogue',
    inputText: 'Help me please!',
  });
  assert.ok(partialRaw?.inputText && partialRaw.inputText !== 'Help me please!');

  // Do action untouched by default (say_only)
  const doUntouched = await mock.triggerHook('onTextAdventureInput', {
    mode: 'action',
    inputText: '> You whisper "Over here!" while stepping back.',
  });
  assert.equal(doUntouched, undefined);

  // Switch gagSpeech to say_and_do_quotes -> quotes inside Do get muffled
  store.settings = { ...(store.settings || {}), gagSpeech: 'say_and_do_quotes' };
  const doQuoted = await mock.triggerHook('onTextAdventureInput', {
    mode: 'action',
    inputText: '> You whisper "Over here!" while stepping back.',
  });
  assert.ok(doQuoted?.inputText?.startsWith('> You whisper "'));
  assert.ok(doQuoted.inputText.endsWith('" while stepping back.'));
  assert.notEqual(doQuoted.inputText, '> You whisper "Over here!" while stepping back.');

  // Full gag NEVER sets partial AN hint or leaks original text
  aria.activeRestraints = [{ key: 'ball_gag', durability: 45, tightness: 2 }];
  store.stateRev++;
  const fullRes = await mock.triggerHook('onTextAdventureInput', {
    mode: 'dialogue',
    inputText: '> You say "Secret password!"',
  });
  assert.ok(fullRes?.inputText && !fullRes.inputText.includes('Secret password'));
  assert.equal(store.ui.gagSpeechHint, '');
  const fullAn = buildAuthorNoteBlock(compiled, store);
  assert.ok(!fullAn.includes('Secret password'), 'Full gag must never leak intended words into AN');

  // Off setting disables garbling completely
  store.settings = { ...(store.settings || {}), gagSpeech: 'off' };
  const offRes = await mock.triggerHook('onTextAdventureInput', {
    mode: 'dialogue',
    inputText: '> You say "Secret password!"',
  });
  assert.equal(offRes, undefined);

  // Verify System tab stays <= 120 valid NAIScript widgets
  store.ui.activeTab = 'system';
  await mock.triggerHook('onBeforeContextBuild');
  const sysNodes = collectUiNodes(mock.state.uiUpdates.at(-1)?.[0] || []);
  assert.ok(sysNodes.length <= 120, `System tab exceeded 120 nodes: ${sysNodes.length}`);
  for (const n of sysNodes) assert.ok(VALID_NAISCRIPT_WIDGETS.has(n.type));
});

test('/say slash command, extends merge, and validator rules', async () => {
  const { resolveManifestExtends } = await loadSrc('manifest/merge.ts');
  const { validateManifest } = await loadSrc('manifest/validator.ts');
  const { compileRuleset } = await loadSrc('manifest/compiler.ts');
  const { createInitialStore, createInitialActor } = await loadSrc('state/store.ts');
  const { runSlashCommand } = await loadSrc('ui/dispatcher.ts');

  const core = loadLorebookManifest('tri_state_core.lorebook');
  const fantasy = loadLorebookManifest('tri_state_fantasy.lorebook');
  const merged = resolveManifestExtends(fantasy, { [core.id]: core });
  assert.equal(validateManifest(merged).errors.length, 0);

  // Check explicit gagLevel/gagStyle on Tri-State Fantasy restraints
  assert.equal(merged.restraints.restraints.runed_ring_gag.gagStyle, 'ring');
  assert.equal(merged.restraints.restraints.runed_ring_gag.gagLevel, 12);

  // Validator rejects bad gagLevel/gagStyle and bad speechGag config
  const bad = structuredClone(core);
  bad.restraints.restraints.ball_gag.gagLevel = 99;
  bad.restraints.restraints.bit_gag.gagStyle = 'invalid_style';
  bad.speechGag = { fullBaseLevel: -1, preserveEmotes: 'yes' };
  const badReport = validateManifest(bad);
  assert.ok(badReport.errors.some((e) => e.includes('gagLevel')));
  assert.ok(badReport.errors.some((e) => e.includes('gagStyle')));
  assert.ok(badReport.errors.some((e) => e.includes('speechGag.fullBaseLevel')));
  assert.ok(badReport.errors.some((e) => e.includes('speechGag.preserveEmotes')));

  // /say command across ungagged, partial, and full
  const compiled = compileRuleset(core);
  const store = createInitialStore(compiled, { actorName: 'Kai', emptyActors: true });
  const kai = createInitialActor(compiled, 'pc_kai', 'Kai', { role: 'pc', faction: 'party', playerControlled: true, seed: 1 });
  store.actors[kai.id] = kai;
  store.activeActorId = kai.id;

  const ungagged = await runSlashCommand(compiled, store, '/say Hello there!');
  assert.equal(ungagged.ok, true);
  assert.ok(ungagged.message.includes('Hello there!') && ungagged.message.includes('ungagged'));

  kai.activeRestraints = [{ key: 'pet_muzzle', durability: 45, tightness: 1 }];
  store.stateRev++;
  const partial = await runSlashCommand(compiled, store, '/say Let me go!');
  assert.equal(partial.ok, true);
  assert.ok(partial.message.includes('AN partial-gag hint primed'));
  assert.ok(store.ui.gagSpeechHint?.includes('Let me go!'));

  kai.activeRestraints = [{ key: 'dildo_gag', durability: 50, tightness: 2 }];
  store.stateRev++;
  const full = await runSlashCommand(compiled, store, '/say Stop right now!');
  assert.equal(full.ok, true);
  assert.ok(!full.message.includes('Stop right now!'));
  assert.equal(store.ui.gagSpeechHint, '');
});
