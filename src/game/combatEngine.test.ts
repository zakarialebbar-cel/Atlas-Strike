import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CombatSimulation,
  RANK_TIER_THRESHOLDS,
  advanceTournamentBracket,
  calculateEloDelta,
  computeComboDamage,
  computeWinLossDiff,
  computeWinRate,
  createEmptyInput,
  createTournamentBracket,
  evaluateCustomCombo,
  getRankTier,
  sortRankings,
} from './combatEngine';
import { FIGHTERS, getFighter } from './fighters';
import { STAGES } from './stages';

test('all 12 user fighters exist with unique IDs and valid portrait paths', () => {
  assert.equal(FIGHTERS.length, 12);
  const ids = new Set(FIGHTERS.map((f) => f.id));
  assert.equal(ids.size, 12);
  for (const newId of ['zahra', 'badr', 'zineb', 'drzack', 'rania']) {
    assert.ok(ids.has(newId), `Expected fighter ${newId} in roster`);
  }
  assert.equal(ids.has('afafe'), false, 'Afafe should be removed from roster');
  for (const f of FIGHTERS) {
    assert.ok(
      f.portraitUrl.startsWith('/assets/aistudio/') || f.portraitUrl.startsWith('/assets/images/'),
      `Unexpected portrait path for ${f.id}: ${f.portraitUrl}`
    );
    assert.ok(f.maxHp >= 900);
    assert.ok(f.moves.ultimate.exCost === 100);
  }
});

test('Moroccan city stages are registered at the front of STAGES', () => {
  const stageIds = STAGES.map((s) => s.id);
  for (const city of ['marrakech', 'casablanca_mosque', 'chefchaouen', 'fes', 'tangier', 'rabat']) {
    assert.ok(stageIds.includes(city), `Expected Moroccan city stage ${city}`);
  }
  assert.ok(STAGES.length >= 10);
});

test('combo scaling reduces subsequent hits and block reduces damage by ~82%', () => {
  const firstHit = computeComboDamage(100, 1, false);
  const thirdHit = computeComboDamage(100, 3, false);
  const blocked = computeComboDamage(100, 1, true);
  assert.equal(firstHit, 100);
  assert.ok(thirdHit < firstHit && thirdHit >= 45);
  assert.equal(blocked, 18);
});

test('combat simulation connects melee strike, deals damage, builds EX, and increments combo', () => {
  const sim = new CombatSimulation({
    p1FighterId: 'zahra',
    p2FighterId: 'riyad',
    isTraining: true,
  });
  // Place fighters within melee range
  sim.p1.x = 500;
  sim.p2.x = 565;

  const p1Hit = { ...createEmptyInput(), light: true };
  const idle = createEmptyInput();
  const initialHp = sim.p2.hp;
  const initialEx = sim.p1.ex;

  // Trigger light attack then step through startup + active frames
  sim.step(0.016, p1Hit, idle);
  for (let i = 0; i < 12; i++) {
    sim.step(0.016, idle, idle);
  }

  assert.ok(sim.p2.hp < initialHp, 'Expected P2 HP to drop after melee strike');
  assert.ok(sim.p1.ex >= initialEx, 'Expected P1 EX meter to build');
  assert.equal(sim.p1.comboCount, 1);
});

test('blocking mitigates incoming projectile damage and prevents knockdown', () => {
  const sim = new CombatSimulation({
    p1FighterId: 'zakaria',
    p2FighterId: 'hamada',
    isTraining: true,
  });
  sim.p1.x = 400;
  sim.p2.x = 640;

  const p1Special = { ...createEmptyInput(), special1: true };
  const p2Block = { ...createEmptyInput(), block: true };
  const idle = createEmptyInput();
  const startHp = sim.p2.hp;

  sim.step(0.016, p1Special, p2Block);
  for (let i = 0; i < 35; i++) {
    sim.step(0.016, idle, p2Block);
  }

  const dmgTaken = startHp - sim.p2.hp;
  assert.ok(dmgTaken > 0 && dmgTaken < 45, `Expected chip damage only, got ${dmgTaken}`);
});

test('custom combo evaluator computes total damage and rank accurately', () => {
  const simo = getFighter('simo');
  const res = evaluateCustomCombo(simo, ['light', 'heavy', 'special1', 'ultimate']);
  assert.ok(res.totalDamage > 400);
  assert.equal(res.totalExCost, 100);
  assert.equal(res.rating, 'S+ LEGENDARY');
});

test('ELO delta and rank tiers calculate deterministically', () => {
  const winDelta = calculateEloDelta(1200, 1200, true);
  const lossDelta = calculateEloDelta(1200, 1200, false);
  assert.equal(winDelta, 16);
  assert.equal(lossDelta, -16);
  assert.equal(getRankTier(2150), 'Atlas Legend');
  assert.equal(getRankTier(1400), 'Gold');
});

test('8-fighter tournament bracket advances player from Quarterfinals to Grand Final champion', () => {
  let bracket = createTournamentBracket('badr', 'Badr');
  assert.equal(bracket.length, 7);
  bracket = advanceTournamentBracket(bracket, 'qf-0', 1);
  const sf0 = bracket.find((m) => m.id === 'sf-0')!;
  assert.equal(sf0.p1FighterId, 'badr');
  assert.ok(sf0.p2FighterId !== null);

  bracket = advanceTournamentBracket(bracket, 'sf-0', 1);
  const gf = bracket.find((m) => m.id === 'gf-0')!;
  assert.equal(gf.p1FighterId, 'badr');
  assert.ok(gf.p2FighterId !== null);

  bracket = advanceTournamentBracket(bracket, 'gf-0', 1);
  const doneGf = bracket.find((m) => m.id === 'gf-0')!;
  assert.equal(doneGf.completed, true);
  assert.equal(doneGf.winnerFighterId, 'badr');
});

test('all 12 fighters have distinct specialty status effects with 1s Hadouken and 4s Special/Ultimate', () => {
  const types = new Set(FIGHTERS.map((f) => f.specialtyEffect.type));
  assert.equal(types.size, 12);
  for (const f of FIGHTERS) {
    assert.equal(f.moves.special1.inflictsStatus, f.specialtyEffect.type, `${f.id} special1 status`);
    assert.equal(f.moves.special1.statusDuration, 1.0, `${f.id} Hadouken must be 1.0s`);
    assert.equal(f.moves.special2.inflictsStatus, f.specialtyEffect.type, `${f.id} special2 status`);
    assert.equal(f.moves.special2.statusDuration, 4.0, `${f.id} Special 2 must be 4.0s`);
    assert.equal(f.moves.ultimate.statusDuration, 4.0, `${f.id} Ultimate must be 4.0s`);
    assert.notEqual(f.moves.special1.name, f.moves.special2.name, `${f.id} Hadouken and Special 2 must be distinct`);
  }
});

test('Zahra Fire Blast Hadouken applies 1s phoenix_burn and Divine Shield heals HP', () => {
  const sim = new CombatSimulation({
    p1FighterId: 'zahra',
    p2FighterId: 'riyad',
    isTraining: true,
  });
  sim.p1.x = 400;
  sim.p2.x = 600;
  const idle = createEmptyInput();
  const p1Special = { ...createEmptyInput(), special1: true };

  // Launch Zahra's Fire Blast Hadouken and step until projectile hits Riyad & Zahra finishes recovery
  sim.step(0.016, p1Special, idle);
  for (let i = 0; i < 42; i++) {
    sim.step(0.016, idle, idle);
  }

  assert.equal(sim.p2.statusEffect, 'phoenix_burn');
  assert.ok(sim.p2.statusTimer > 0.2 && sim.p2.statusTimer <= 1.0, `Expected 1s phoenix_burn, got ${sim.p2.statusTimer}`);

  // Divine Shield (special2) heals Zahra when damaged
  sim.p1.hp = 700;
  sim.p1.ex = 100;
  sim.step(0.016, { ...createEmptyInput(), special2: true }, idle);
  assert.ok(sim.p1.hp > 700, 'Zahra Divine Shield should heal HP');

  // Step remaining ~1 second and confirm phoenix_burn expires cleanly
  for (let i = 0; i < 70; i++) {
    sim.step(0.016, idle, idle);
  }
  assert.equal(sim.p2.statusEffect, null);
});

test('Rania launches Fire Boy fireballs (small Hadouken & giant Ultimate) and Riyad uses telekinesis levitation', () => {
  const riyad = getFighter('riyad');
  const rania = getFighter('rania');
  assert.equal(riyad.title, 'Psychic Teleport');
  assert.equal(riyad.titleAr, 'التحريك والانتقال الذهني');
  assert.equal(riyad.portraitUrl, '/assets/images/riyad_psychic_teleport.jpg');
  assert.equal(rania.title, 'Fire Power');
  assert.equal(rania.titleAr, 'قوة النار');
  assert.equal(rania.portraitUrl, '/assets/images/rania_fire_power.jpg');
  assert.equal(riyad.element, 'telekinesis');
  assert.equal(rania.element, 'fire');
  assert.equal(riyad.moves.special2.isTeleport, true);

  // Small fireball (Hadouken) on Rania has compact radius = 20
  const sim = new CombatSimulation({
    p1FighterId: 'rania',
    p2FighterId: 'zahra',
    isTraining: true,
  });
  sim.p1.x = 300;
  sim.p2.x = 900;
  const idle = createEmptyInput();
  sim.step(0.016, { ...createEmptyInput(), special1: true }, idle);
  for (let i = 0; i < 13; i++) sim.step(0.016, idle, idle);
  assert.equal(sim.projectiles.length, 1);
  assert.equal(sim.projectiles[0].radius, 20, 'Hadouken should be a small fireball');

  // Hits rival and applies 1s burned status
  sim.p2.x = 560;
  for (let i = 0; i < 30; i++) sim.step(0.016, idle, idle);
  assert.equal(sim.p2.statusEffect, 'burned');
  assert.ok(sim.p2.statusTimer > 0.2 && sim.p2.statusTimer <= 1.0, `Expected 1s burned, got ${sim.p2.statusTimer}`);

  // Giant fireball (Ultimate) on Rania has huge radius = 78
  const simUlt = new CombatSimulation({
    p1FighterId: 'rania',
    p2FighterId: 'zahra',
    isTraining: true,
  });
  simUlt.p1.x = 260;
  simUlt.p2.x = 1020;
  simUlt.p1.ex = 100;
  simUlt.step(0.016, { ...createEmptyInput(), ultimate: true }, idle);
  for (let i = 0; i < 70; i++) simUlt.step(0.016, idle, idle);
  assert.ok(simUlt.projectiles.length >= 1);
  assert.equal(simUlt.projectiles[0].radius, 78, 'Ultimate should be a giant fireball');
});

test('Zineb healing power restores HP and cleanses debuffs, and Riyad Special 2 levitates for 4s', () => {
  const sim = new CombatSimulation({
    p1FighterId: 'zineb',
    p2FighterId: 'rania',
    isTraining: true,
  });
  sim.p1.hp = 600;
  sim.p1.ex = 100;
  sim.p1.statusEffect = 'crushed';
  sim.p1.statusTimer = 2.0;
  sim.p1.x = 400;
  sim.p2.x = 760;

  const idle = createEmptyInput();
  sim.step(0.016, { ...createEmptyInput(), special2: true }, idle);
  assert.ok(sim.p1.hp > 600, 'Zineb healing power should restore her own HP');
  assert.equal(sim.p1.statusEffect, null, 'Zineb healing power should cleanse negative status');

  // Riyad now has teleportation + telekinesis Special 2 warping behind rival & applying 4s levitation
  const sim2 = new CombatSimulation({
    p1FighterId: 'riyad',
    p2FighterId: 'badr',
    isTraining: true,
  });
  sim2.p1.x = 320;
  sim2.p2.x = 760;
  sim2.p2.facing = -1;
  sim2.p1.ex = 100;
  sim2.step(0.016, { ...createEmptyInput(), special2: true }, idle);
  assert.ok(sim2.p1.x > sim2.p2.x, `Expected Riyad to teleport behind Badr (riyad=${sim2.p1.x}, badr=${sim2.p2.x})`);
  assert.ok(sim2.p1.afterimages.length >= 1, 'Teleport should leave a departure afterimage');
  for (let i = 0; i < 25; i++) {
    sim2.step(0.016, idle, idle);
  }
  assert.equal(sim2.p2.statusEffect, 'telekinesis');
  assert.ok(sim2.p2.statusTimer > 3.2 && sim2.p2.statusTimer <= 4.0, `Expected 4s telekinesis, got ${sim2.p2.statusTimer}`);

  // Riyad dash triggers instant Psychic Blink teleportation
  const blinkSim = new CombatSimulation({
    p1FighterId: 'riyad',
    p2FighterId: 'badr',
    isTraining: true,
  });
  blinkSim.p1.x = 350;
  blinkSim.p2.x = 900;
  blinkSim.step(0.016, { ...createEmptyInput(), dash: true, right: true }, idle);
  assert.ok(blinkSim.p1.x >= 540, `Expected Riyad blink dash >= 540, got ${blinkSim.p1.x}`);
  assert.ok(blinkSim.p1.afterimages.length >= 2, 'Blink dash should leave departure + midpoint echoes');
});

test('14-bone skeletal animation rig solves smooth FK poses for punch, high kick, 2-hand Hadouken, headbutt, walk, and taco inflation', async () => {
  const {
    computeTargetJoints,
    createNeutralJoints,
    getFighterRigMetrics,
    lerpJointAngles,
    solveSkeletonPoints,
  } = await import('./animationRig');
  const { createFighterRuntime } = await import('./combatEngine');
  const zahra = getFighter('zahra');
  const hamada = getFighter('hamada');
  const zahraMetrics = getFighterRigMetrics('zahra');
  const hamadaMetrics = getFighterRigMetrics('hamada');

  // 1. Single-arm straight punch (light) extends frontHand far forward with straight elbow
  const fPunch = createFighterRuntime(1, 'zahra');
  fPunch.state = 'attack';
  fPunch.activeMove = 'light';
  fPunch.moveTimer = zahra.moves.light.startup + 0.03;
  const punchJoints = computeTargetJoints(fPunch, zahra, 1.0);
  const punchSk = solveSkeletonPoints(punchJoints, zahraMetrics);
  assert.equal(punchJoints.extendedLimb, 'punch_arm');
  assert.ok(punchSk.frontHand.x > punchSk.frontShoulder.x + 65, 'Punch should extend front fist far forward');
  assert.ok(punchSk.backHand.x < punchSk.frontHand.x - 45, 'Punch should chamber back fist behind');

  // 2. Single-leg high kick (heavy) lifts frontFoot high with counter-leaned spine
  const fKick = createFighterRuntime(1, 'zahra');
  fKick.state = 'attack';
  fKick.activeMove = 'heavy';
  fKick.moveTimer = zahra.moves.heavy.startup + 0.03;
  const kickJoints = computeTargetJoints(fKick, zahra, 1.0);
  const kickSk = solveSkeletonPoints(kickJoints, zahraMetrics);
  assert.equal(kickJoints.extendedLimb, 'kick_leg');
  assert.ok(kickJoints.spineAngle < -0.25, 'Kick should counter-lean torso back');
  assert.ok(kickSk.frontFoot.y < kickSk.pelvis.y, 'High kick should raise front foot above pelvis');
  assert.ok(kickSk.frontFoot.x > kickSk.frontHip.x + 70, 'High kick should extend front leg forward');

  // 3. Two-handed Hadouken (special1) thrusts BOTH hands forward together
  const fHadouken = createFighterRuntime(1, 'zahra');
  fHadouken.state = 'attack';
  fHadouken.activeMove = 'special1';
  fHadouken.moveTimer = zahra.moves.special1.startup + 0.04;
  const hadoukenJoints = computeTargetJoints(fHadouken, zahra, 1.0);
  const hadoukenSk = solveSkeletonPoints(hadoukenJoints, zahraMetrics);
  assert.equal(hadoukenJoints.extendedLimb, 'hadouken_hands');
  assert.ok(hadoukenSk.frontHand.x > hadoukenSk.chest.x + 55 && hadoukenSk.backHand.x > hadoukenSk.chest.x + 40, 'Hadouken should thrust BOTH arms forward');

  // 4. Headbutt strike (Hamada special2) pitches spine & head forward independently
  const fHead = createFighterRuntime(1, 'hamada');
  fHead.state = 'attack';
  fHead.activeMove = 'special2';
  fHead.moveTimer = hamada.moves.special2.startup + 0.04;
  const headJoints = computeTargetJoints(fHead, hamada, 1.0);
  const headSk = solveSkeletonPoints(headJoints, hamadaMetrics);
  assert.equal(headJoints.extendedLimb, 'headbutt');
  assert.ok(headSk.head.x > headSk.pelvis.x + 35, 'Headbutt should ram head forward');

  // 5. Walk cycle alternates front/back legs smoothly across walkPhase
  const fWalkA = createFighterRuntime(1, 'zahra');
  fWalkA.state = 'walk';
  fWalkA.walkPhase = 0.5;
  const fWalkB = createFighterRuntime(1, 'zahra');
  fWalkB.state = 'walk';
  fWalkB.walkPhase = 0.5 + Math.PI;
  const skWalkA = solveSkeletonPoints(computeTargetJoints(fWalkA, zahra, 1.0), zahraMetrics);
  const skWalkB = solveSkeletonPoints(computeTargetJoints(fWalkB, zahra, 1.0), zahraMetrics);
  assert.ok((skWalkA.frontFoot.x - skWalkA.backFoot.x) * (skWalkB.frontFoot.x - skWalkB.backFoot.x) < 0, 'Walk cycle should alternate legs cleanly');

  // 6. Exponential joint interpolation blends smoothly instead of snapping
  const neutral = createNeutralJoints();
  const mid = lerpJointAngles(neutral, punchJoints, 0.016, true, false);
  assert.ok(mid.frontShoulder > neutral.frontShoulder && mid.frontShoulder < punchJoints.frontShoulder, 'Joint angles should smoothly interpolate toward target');

  // 7. Rania Fire Power uses flame hand pose
  const fFire = createFighterRuntime(1, 'rania');
  const fireJoints = computeTargetJoints(fFire, getFighter('rania'), 1.0);
  assert.equal(fireJoints.handPose, 'flame', 'Rania Fire Power should use flame palm handPose');
});

test('Training Dojo supports dummy modes, position reset, infinite EX, no-KO, and delayed auto-heal', () => {
  const sim = new CombatSimulation({
    p1FighterId: 'zahra',
    p2FighterId: 'riyad',
    isTraining: true,
  });

  // Dummy behavior inputs
  assert.equal(sim.computeTrainingDummyInput('stand', 0.016).block, false);
  assert.equal(sim.computeTrainingDummyInput('block', 0.016).block, true);

  let jumped = false;
  for (let i = 0; i < 90; i++) {
    if (sim.computeTrainingDummyInput('jump', 0.016).jump) {
      jumped = true;
      break;
    }
  }
  assert.ok(jumped, 'Jump dummy mode should periodically trigger jump');

  // Training never triggers KO and auto-heals after idle delay
  sim.p2.hp = 200;
  sim.p1.ex = 10;
  sim.trainingInfiniteEx = true;
  const idle = createEmptyInput();
  for (let i = 0; i < 140; i++) {
    sim.step(0.016, idle, idle);
  }
  assert.equal(sim.phase, 'fight');
  assert.ok(sim.p2.hp > 500, 'Dummy HP should auto-heal after combo/idle delay');
  assert.equal(Math.round(sim.p1.ex), 100, 'Infinite EX should refill P1 EX to 100');

  // Position reset centers fighters and clears status effects
  sim.p1.x = 120;
  sim.p2.x = 1120;
  sim.p2.statusEffect = 'phoenix_burn';
  sim.p2.statusTimer = 2.0;
  sim.resetTrainingPositions();
  assert.equal(sim.p1.x, 430);
  assert.equal(sim.p2.x, 850);
  assert.equal(sim.p2.statusEffect, null);
});

test('all 12 fighters have unique special cast & impact foley profiles and CombatSimulation triggers onSwing/onPower/onPowerImpact', async () => {
  const { FIGHTER_SOUND_PROFILES } = await import('./audio');
  const castTags = new Set<string>();
  const impactTags = new Set<string>();
  for (const f of FIGHTERS) {
    const prof = FIGHTER_SOUND_PROFILES[f.id];
    assert.ok(prof, `Missing sound profile for ${f.id}`);
    castTags.add(prof.castTag);
    impactTags.add(prof.impactTag);
  }
  assert.equal(castTags.size, 12, 'Each fighter must have a unique special cast foley sound');
  assert.equal(impactTags.size, 12, 'Each fighter must have a unique special impact foley sound');
  assert.equal(FIGHTER_SOUND_PROFILES.rania.castTag, 'fireball_ignite_whoosh');
  assert.equal(FIGHTER_SOUND_PROFILES.rania.impactTag, 'fireball_explosion_crackle');
  assert.equal(FIGHTER_SOUND_PROFILES.riyad.castTag, 'psychic_mind_hum');
  assert.equal(FIGHTER_SOUND_PROFILES.riyad.impactTag, 'telekinesis_gravity_lift');
  assert.equal(FIGHTER_SOUND_PROFILES.hamada.impactTag, 'iron_cap_metallic_clang');

  const swings: string[] = [];
  const hits: string[] = [];
  const powerCasts: string[] = [];
  const powerImpacts: string[] = [];

  const sim = new CombatSimulation({
    p1FighterId: 'rania',
    p2FighterId: 'hamada',
    isTraining: true,
    events: {
      onSwing: (w) => swings.push(w),
      onHit: (w) => hits.push(w),
      onPower: (_el, _sup, fid) => powerCasts.push(fid),
      onPowerImpact: (fid) => powerImpacts.push(fid),
    },
  });

  // 1. Regular punch triggers realistic swing + light melee hit
  sim.p1.x = 500;
  sim.p2.x = 560;
  const idle = createEmptyInput();
  sim.step(0.016, { ...createEmptyInput(), light: true }, idle);
  for (let i = 0; i < 14; i++) sim.step(0.016, idle, idle);
  assert.ok(swings.includes('light'), 'Light punch should trigger onSwing');
  assert.ok(hits.includes('light'), 'Light punch should trigger realistic onHit');

  // 2. Rania Fireball Hadouken triggers Rania cast + explosion impact (swapped from Riyad)
  sim.p1.x = 400;
  sim.p2.x = 620;
  for (let i = 0; i < 20; i++) sim.step(0.016, idle, idle);
  sim.step(0.016, { ...createEmptyInput(), special1: true }, idle);
  for (let i = 0; i < 40; i++) sim.step(0.016, idle, idle);
  assert.ok(powerCasts.includes('rania'), 'Rania fireball should trigger Rania bespoke cast sound');
  assert.ok(powerImpacts.includes('rania'), 'Rania fireball hit should trigger Rania bespoke explosion impact sound');
});

test('all 16 Moroccan cities (including Essaouira, Meknes, Oujda, Laayoune) are on map with zero non-Moroccan stages', () => {
  assert.equal(STAGES.length, 16);
  const mapCities = STAGES.filter((s) => Boolean(s.mapCoords));
  assert.equal(mapCities.length, 16);
  const ids = new Set(mapCities.map((s) => s.id));
  for (const city of [
    'tangier',
    'marrakech',
    'essaouira',
    'meknes',
    'oujda',
    'laayoune',
    'agadir',
    'ouarzazate',
    'merzouga',
    'dakhla',
  ]) {
    assert.ok(ids.has(city), `Expected Moroccan city ${city} to have mapCoords`);
  }
  assert.equal(ids.has('tacos_alley'), false);
  assert.equal(ids.has('haunted_elevator'), false);
});

test('opposing projectiles collide mid-air in a CLASH! explosion', () => {
  let clashCount = 0;
  const sim = new CombatSimulation({
    p1FighterId: 'zahra',
    p2FighterId: 'zakaria',
    isTraining: true,
    events: {
      onClash: () => {
        clashCount += 1;
      },
    },
  });
  sim.p1.x = 320;
  sim.p2.x = 960;
  const idle = createEmptyInput();
  const fire = { ...createEmptyInput(), special1: true };

  sim.step(0.016, fire, fire);
  for (let i = 0; i < 45; i++) {
    sim.step(0.016, idle, idle);
  }
  assert.ok(clashCount >= 1, 'Opposing projectiles should clash mid-air');
  assert.equal(sim.projectiles.length, 0, 'Equal-tier projectiles should cancel each other on clash');
  assert.ok(
    sim.callouts.some((c) => c.text === 'CLASH!'),
    'Mid-air clash should spawn a CLASH! comic callout'
  );
});

test('Easy (rookie) vs Hard (champion) AI difficulties have distinct decision cadence', () => {
  const easySim = new CombatSimulation({
    p1FighterId: 'badr',
    p2FighterId: 'rania',
    difficulty: 'rookie',
    isTraining: false,
  });
  easySim.phase = 'fight';
  easySim.p2.aiDecisionTimer = 0;
  easySim.computeAiInput(easySim.p2, easySim.p1, 0.016);
  const easyResetTimer = easySim.p2.aiDecisionTimer;

  const hardSim = new CombatSimulation({
    p1FighterId: 'badr',
    p2FighterId: 'rania',
    difficulty: 'champion',
    isTraining: false,
  });
  hardSim.phase = 'fight';
  hardSim.p2.aiDecisionTimer = 0;
  hardSim.computeAiInput(hardSim.p2, hardSim.p1, 0.016);
  const hardResetTimer = hardSim.p2.aiDecisionTimer;

  assert.ok(
    hardResetTimer < easyResetTimer * 0.35,
    `Expected Hard AI decision timer (${hardResetTimer}) to be much faster than Easy (${easyResetTimer})`
  );
});

test('exportOnlineState & applyOnlineState synchronize HP, positions, rounds, and projectiles from Host to Guest', () => {
  const host = new CombatSimulation({ p1FighterId: 'badr', p2FighterId: 'rania' });
  const guest = new CombatSimulation({ p1FighterId: 'badr', p2FighterId: 'rania' });

  host.phase = 'fight';
  host.p1.x = 480;
  host.p2.hp = 640;
  host.p1RoundsWon = 1;
  host.timer = 74;
  host.step(0.016, { ...createEmptyInput(), special1: true }, createEmptyInput());

  const payload = host.exportOnlineState(42);
  guest.applyOnlineState(payload);

  assert.equal(guest.phase, 'fight');
  assert.equal(Math.round(guest.p1.x), Math.round(host.p1.x));
  assert.equal(Math.round(guest.p2.hp), Math.round(host.p2.hp));
  assert.equal(guest.p1RoundsWon, 1);
  assert.equal(Math.round(guest.timer), Math.round(host.timer));
});

test('holding crouch while airborne applies fast-fall downward velocity', () => {
  const sim = new CombatSimulation({ p1FighterId: 'zakaria', p2FighterId: 'zahra', isTraining: true });
  const idle = createEmptyInput();
  sim.step(0.016, { ...createEmptyInput(), jump: true }, idle);
  for (let i = 0; i < 6; i++) sim.step(0.016, idle, idle);
  assert.equal(sim.p1.isGrounded, false);
  const preFastFallVy = sim.p1.vy;
  sim.step(0.016, { ...createEmptyInput(), crouch: true }, idle);
  assert.ok(sim.p1.vy > preFastFallVy + 150, `Expected fast-fall downward acceleration, got ${sim.p1.vy}`);
});

test('Counter Hit deals +15% bonus damage and spawns COUNTER! comic callout when interrupting rival attack', () => {
  const sim = new CombatSimulation({ p1FighterId: 'zakaria', p2FighterId: 'badr', isTraining: false });
  sim.phase = 'fight';
  sim.p1.x = 500;
  sim.p2.x = 560;
  // Put P2 in mid-attack startup so P1 light punch catches them on Counter Hit
  sim.p2.state = 'attack';
  sim.p2.activeMove = 'heavy';
  sim.p2.moveTimer = 0.02;

  const baseLightDmg = getFighter('zakaria').moves.light.damage;
  const startHp = sim.p2.hp;
  const idle = createEmptyInput();
  sim.step(0.016, { ...createEmptyInput(), light: true }, idle);
  for (let i = 0; i < 10; i++) {
    sim.step(0.016, idle, idle);
  }

  const dealt = startHp - sim.p2.hp;
  assert.ok(dealt > baseLightDmg, `Counter Hit (${dealt}) should exceed base damage (${baseLightDmg})`);
  assert.ok(
    sim.callouts.some((c) => c.text === 'COUNTER!'),
    'Expected COUNTER! comic callout on Counter Hit'
  );
  assert.ok(
    sim.callouts.some((c) => c.text === 'FIRST ATTACK!'),
    'Expected FIRST ATTACK! callout on first round hit'
  );
});

test('fighters turn to face rival when swapping sides and head tilts toward rival elevation', async () => {
  const { computeTargetJoints } = await import('./animationRig');
  const sim = new CombatSimulation({ p1FighterId: 'zineb', p2FighterId: 'zakaria', isTraining: true });
  assert.equal(sim.p1.facing, 1);
  assert.equal(sim.p2.facing, -1);

  // Swap sides: P1 moves past P2 to the right
  sim.p1.x = 850;
  sim.p2.x = 430;
  const idle = createEmptyInput();
  sim.step(0.016, idle, idle);
  assert.equal(sim.p1.facing, -1, 'P1 on right side must turn facing left toward rival');
  assert.equal(sim.p2.facing, 1, 'P2 on left side must turn facing right toward rival');

  // Even immediately after dash ends into attack, move startup snaps facing toward rival
  sim.p1.facing = 1;
  sim.step(0.016, { ...createEmptyInput(), light: true }, idle);
  assert.equal(sim.p1.facing, -1, 'Attack startup turns fighter toward rival position');

  // Head pitches up when rival is airborne above, and pitches down when rival is below
  const def = getFighter('zineb');
  const lookAhead = computeTargetJoints(sim.p2, getFighter('zakaria'), 1.0, { x: sim.p1.x, y: sim.p2.y });
  const lookUp = computeTargetJoints(sim.p2, getFighter('zakaria'), 1.0, { x: sim.p1.x, y: sim.p2.y - 180 });
  const lookDown = computeTargetJoints(sim.p2, getFighter('zakaria'), 1.0, { x: sim.p1.x, y: sim.p2.y + 180 });
  assert.ok(lookUp.headTilt < lookAhead.headTilt, 'Head should tilt upward when rival is high above');
  assert.ok(lookDown.headTilt > lookAhead.headTilt, 'Head should tilt downward when rival is below');
  assert.ok(def.id === 'zineb');
});

test('Perfect Parry blocks within 0.18s for zero chip damage, +22 EX, PARRY! callout, and increments parryCount', () => {
  let parryEvents = 0;
  const sim = new CombatSimulation({
    p1FighterId: 'zakaria',
    p2FighterId: 'badr',
    isTraining: true,
    events: {
      onParry: () => {
        parryEvents += 1;
      },
    },
  });
  sim.p1.x = 500;
  sim.p2.x = 560;
  const startHp = sim.p2.hp;
  const startEx = sim.p2.ex;
  const idle = createEmptyInput();
  const blockIn = { ...createEmptyInput(), block: true };

  // P1 starts light punch; P2 starts blocking right before hit connects
  sim.step(0.016, { ...createEmptyInput(), light: true }, idle);
  sim.step(0.016, idle, blockIn);
  for (let i = 0; i < 8; i++) {
    sim.step(0.016, idle, blockIn);
  }

  assert.equal(sim.p2.hp, startHp, 'Perfect Parry should take zero chip damage');
  assert.ok(sim.p2.ex >= startEx + 22, 'Perfect Parry should grant +22 EX');
  assert.equal(sim.p2.parryCount, 1);
  assert.ok(parryEvents >= 1);
  assert.ok(
    sim.callouts.some((c) => c.text === 'PARRY!'),
    'Perfect Parry should spawn PARRY! callout'
  );
});

test('Atlas Fury triggers once at <= 30% HP with +28 EX and +18% damage boost', () => {
  const sim = new CombatSimulation({
    p1FighterId: 'badr',
    p2FighterId: 'rania',
    isTraining: false,
  });
  sim.phase = 'fight';
  sim.p1.x = 500;
  sim.p2.x = 565;
  sim.p1.ex = 10;
  // Drop P1 to 28% HP so Atlas Fury triggers on next step
  sim.p1.hp = Math.round(sim.p1.maxHp * 0.28);

  const idle = createEmptyInput();
  sim.step(0.016, idle, idle);

  assert.equal(sim.p1.furyActive, true);
  assert.equal(sim.p1.furyTriggered, true);
  assert.ok(sim.p1.ex >= 38, 'Atlas Fury should grant +28 EX burst');
  assert.ok(
    sim.callouts.some((c) => c.text === 'ATLAS FURY!'),
    'Atlas Fury should display ATLAS FURY! callout'
  );

  // Strike deals ~18% more damage while furyActive
  const baseLight = getFighter('badr').moves.light.damage;
  const p2Start = sim.p2.hp;
  sim.step(0.016, { ...createEmptyInput(), light: true }, idle);
  for (let i = 0; i < 12; i++) sim.step(0.016, idle, idle);
  const dealt = p2Start - sim.p2.hp;
  assert.ok(dealt > baseLight, `Atlas Fury strike (${dealt}) should exceed base damage (${baseLight})`);
});

test('Moroccan Arena Orbs grant Atay EX, Argan Heal, and Flame Boost when enabled and stay off in Training', () => {
  const trainingSim = new CombatSimulation({
    p1FighterId: 'zahra',
    p2FighterId: 'riyad',
    isTraining: true,
    enableArenaOrbs: true,
  });
  assert.equal(trainingSim.enableArenaOrbs, false, 'Training Dojo must keep Arena Orbs disabled');

  const pickedTypes: string[] = [];
  const sim = new CombatSimulation({
    p1FighterId: 'zahra',
    p2FighterId: 'riyad',
    enableArenaOrbs: true,
    events: {
      onOrbPickup: (kind) => pickedTypes.push(kind),
    },
  });
  sim.phase = 'fight';
  sim.p1.x = 640;
  sim.p1.ex = 20;
  sim.p1.hp = 600;
  const idle = createEmptyInput();

  sim.spawnArenaOrb('atay_ex', 640);
  sim.step(0.016, idle, idle);
  assert.equal(Math.round(sim.p1.ex), 52);

  sim.spawnArenaOrb('argan_heal', 640);
  sim.step(0.016, idle, idle);
  assert.equal(Math.round(sim.p1.hp), 715);

  sim.spawnArenaOrb('atlas_fury', 640);
  sim.step(0.016, idle, idle);
  assert.ok(sim.p1.orbBoostTimer > 5.5);
  assert.deepEqual(pickedTypes, ['atay_ex', 'argan_heal', 'atlas_fury']);
});

test('Comeback KO banner triggers below 25% winner HP and computeMatchGrade scores S+/S/A/B accurately', async () => {
  const { computeMatchGrade } = await import('./combatEngine');
  assert.equal(
    computeMatchGrade({ won: true, roundsWon: 2, roundsLost: 0, maxCombo: 5, parries: 2, remainingHpRatio: 0.9 }),
    'S+'
  );
  assert.equal(
    computeMatchGrade({ won: true, roundsWon: 2, roundsLost: 1, maxCombo: 2, parries: 0, remainingHpRatio: 0.4 }),
    'A'
  );
  assert.equal(
    computeMatchGrade({ won: false, roundsWon: 0, roundsLost: 2, maxCombo: 1, parries: 0, remainingHpRatio: 0 }),
    'B'
  );

  const sim = new CombatSimulation({ p1FighterId: 'badr', p2FighterId: 'rania' });
  sim.phase = 'fight';
  sim.p1.hp = Math.round(sim.p1.maxHp * 0.2);
  sim.p2.hp = 0;
  sim.step(0.016, createEmptyInput(), createEmptyInput());
  assert.equal(sim.phase, 'ko');
  assert.equal(sim.bannerText, 'COMEBACK K.O.!');
});

test('Malak and Riyad telekinesis balance tuning allows blocking/dashing during float and caps repeat status refresh', () => {
  const malak = getFighter('malak');
  const riyad = getFighter('riyad');
  const zineb = getFighter('zineb');
  assert.equal(malak.moves.special2.exCost, 35);
  assert.ok(malak.moves.special2.damage <= 100);
  assert.equal(riyad.moves.special2.exCost, 35);
  assert.ok(riyad.moves.special2.damage <= 100);
  assert.ok((zineb.moves.special1.healSelf ?? 0) <= 25);

  const sim = new CombatSimulation({ p1FighterId: 'malak', p2FighterId: 'badr', isTraining: true });
  sim.p1.x = 450;
  sim.p2.x = 590;
  sim.p2.statusEffect = 'haunted';
  sim.p2.statusTimer = 2.0;
  sim.p2.isGrounded = false;
  sim.p2.y = 574;

  // Defender can still block while haunted
  sim.step(0.016, createEmptyInput(), { ...createEmptyInput(), block: true });
  assert.equal(sim.p2.state, 'block', 'Haunted defender must still be able to block');

  // Defender can dash out while telekinesis is active
  sim.p2.state = 'idle';
  sim.p2.statusEffect = 'telekinesis';
  sim.p2.statusTimer = 2.5;
  sim.p2.dashCooldown = 0;
  sim.step(0.016, createEmptyInput(), { ...createEmptyInput(), dash: true, right: true });
  assert.equal(sim.p2.state, 'dash', 'Telekinesis defender must be able to dash out');

  // Repeat status application does not reset remaining timer to full 4.0s
  const tkSim = new CombatSimulation({ p1FighterId: 'riyad', p2FighterId: 'badr', isTraining: true });
  tkSim.p1.x = 480;
  tkSim.p2.x = 550;
  tkSim.p1.ex = 100;
  tkSim.p2.statusEffect = 'telekinesis';
  tkSim.p2.statusTimer = 0.8;
  tkSim.step(0.016, { ...createEmptyInput(), special2: true }, createEmptyInput());
  for (let i = 0; i < 20; i++) tkSim.step(0.016, createEmptyInput(), createEmptyInput());
  assert.ok(
    tkSim.p2.statusTimer <= 1.45,
    `Expected repeat telekinesis refresh capped around 1.4s, got ${tkSim.p2.statusTimer}`
  );
});

test('global ranking helpers sort accurately by wins/losses, win rate, ELO, and tournament titles', () => {
  assert.equal(computeWinRate(0, 0), 0);
  assert.equal(computeWinRate(3, 1), 75);
  assert.equal(computeWinLossDiff(10, 4), 6);
  assert.equal(computeWinLossDiff(3, 8), -5);

  const sample = [
    {
      id: 'alpha',
      ownerId: 'alpha',
      displayName: 'Alpha',
      elo: 1900,
      wins: 10,
      losses: 10,
      tournamentTitles: 1,
      favoriteFighterId: 'zakaria',
      rankTier: getRankTier(1900),
    },
    {
      id: 'bravo',
      ownerId: 'bravo',
      displayName: 'Bravo',
      elo: 1500,
      wins: 12,
      losses: 2,
      tournamentTitles: 2,
      favoriteFighterId: 'zahra',
      rankTier: getRankTier(1500),
    },
    {
      id: 'charlie',
      ownerId: 'charlie',
      displayName: 'Charlie',
      elo: 1700,
      wins: 20,
      losses: 10,
      tournamentTitles: 4,
      favoriteFighterId: 'riyad',
      rankTier: getRankTier(1700),
    },
    {
      id: 'delta',
      ownerId: 'delta',
      displayName: 'Delta',
      elo: 1650,
      wins: 15,
      losses: 5,
      tournamentTitles: 0,
      favoriteFighterId: 'badr',
      rankTier: getRankTier(1650),
    },
  ];

  // 'wl' sorts by (wins - losses) desc, then wins desc, then losses asc
  const byWl = sortRankings(sample, 'wl').map((r) => r.id);
  assert.deepEqual(byWl, ['charlie', 'delta', 'bravo', 'alpha']);

  // 'winRate' puts Bravo (86%) first
  const byRate = sortRankings(sample, 'winRate').map((r) => r.id);
  assert.equal(byRate[0], 'bravo');
  assert.equal(byRate[byRate.length - 1], 'alpha');

  // 'elo' puts Alpha (1900) first
  const byElo = sortRankings(sample, 'elo').map((r) => r.id);
  assert.equal(byElo[0], 'alpha');

  // 'titles' puts Charlie (4) first
  const byTitles = sortRankings(sample, 'titles').map((r) => r.id);
  assert.equal(byTitles[0], 'charlie');

  // RANK_TIER_THRESHOLDS aligns cleanly with getRankTier
  for (const th of RANK_TIER_THRESHOLDS) {
    assert.equal(getRankTier(th.minElo), th.tier);
  }
});

test('smooth hit-cancel system chains light -> heavy -> special1/special2 -> ultimate Super Cancel', () => {
  const sim = new CombatSimulation({
    p1FighterId: 'badr',
    p2FighterId: 'rania',
    isTraining: true,
  });
  sim.p1.x = 500;
  sim.p2.x = 562;
  sim.p1.ex = 100;
  const badr = getFighter('badr');
  const idle = createEmptyInput();

  // 1. Land light punch, wait for hitstop frames to end, then cancel directly into heavy
  sim.step(0.016, { ...createEmptyInput(), light: true }, idle);
  for (let i = 0; i < 10; i++) {
    if (sim.p1.moveHitConnected) break;
    sim.step(0.016, idle, idle);
  }
  assert.equal(sim.p1.moveHitConnected, true, 'Light punch should connect');
  while (sim.hitstopTimer > 0) {
    sim.step(0.016, idle, idle);
  }
  sim.p1.moveTimer = badr.moves.light.startup + badr.moves.light.active * 0.6;
  sim.step(0.016, { ...createEmptyInput(), heavy: true }, idle);
  assert.equal(sim.p1.activeMove, 'heavy', 'Light hit should cancel into heavy');
  assert.ok(
    sim.callouts.some((c) => c.text === 'CHAIN!'),
    'Expected CHAIN! callout on light -> heavy cancel'
  );

  // 2. Hit-cancel light straight into special1 (POWER CANCEL!)
  sim.hitstopTimer = 0;
  sim.superCutIn = null;
  sim.p1.activeMove = 'light';
  sim.p1.state = 'attack';
  sim.p1.moveHitConnected = true;
  sim.p1.moveTimer = badr.moves.light.startup + badr.moves.light.active * 0.6;
  sim.step(0.016, { ...createEmptyInput(), special1: true }, idle);
  assert.equal(sim.p1.activeMove, 'special1', 'Light hit should cancel into special1');
  assert.ok(
    sim.callouts.some((c) => c.text === 'POWER CANCEL!'),
    'Expected POWER CANCEL! callout on normal -> power cancel'
  );

  // 3. Hit-cancel heavy straight into special2 (EX power)
  sim.hitstopTimer = 0;
  sim.superCutIn = null;
  sim.p1.activeMove = 'heavy';
  sim.p1.state = 'attack';
  sim.p1.moveHitConnected = true;
  sim.p1.ex = 100;
  sim.p1.moveTimer = badr.moves.heavy.startup + badr.moves.heavy.active * 0.6;
  sim.step(0.016, { ...createEmptyInput(), special2: true }, idle);
  assert.equal(sim.p1.activeMove, 'special2', 'Heavy hit should cancel into EX special2');

  // 4. Hit-cancel special1 into ultimate (SUPER CANCEL!)
  sim.hitstopTimer = 0;
  sim.superCutIn = null;
  sim.p1.activeMove = 'special1';
  sim.p1.state = 'attack';
  sim.p1.moveHitConnected = true;
  sim.p1.ex = 100;
  sim.p1.moveTimer = badr.moves.special1.startup + badr.moves.special1.active * 0.6;
  sim.step(0.016, { ...createEmptyInput(), ultimate: true }, idle);
  assert.equal(sim.p1.activeMove, 'ultimate', 'Special1 hit should cancel into ultimate');
  assert.ok(
    sim.callouts.some((c) => c.text === 'SUPER CANCEL!'),
    'Expected SUPER CANCEL! callout on special -> ultimate cancel'
  );
});

test('buffered input cancels cleanly out of hitstop and chains special1 -> special2 POWER CHAIN!', () => {
  const sim = new CombatSimulation({
    p1FighterId: 'badr',
    p2FighterId: 'rania',
    isTraining: true,
  });
  sim.p1.x = 500;
  sim.p2.x = 562;
  sim.p1.ex = 100;
  const badr = getFighter('badr');
  const idle = createEmptyInput();

  // 1. Land light punch, press heavy while hitstopTimer > 0, then release and let frames drain
  sim.step(0.016, { ...createEmptyInput(), light: true }, idle);
  for (let i = 0; i < 12; i++) {
    if (sim.p1.moveHitConnected) break;
    sim.step(0.016, idle, idle);
  }
  assert.equal(sim.p1.moveHitConnected, true, 'Light punch should connect');
  sim.hitstopTimer = 0.05;
  sim.step(0.016, { ...createEmptyInput(), heavy: true }, idle);
  assert.equal(sim.p1.bufferedAction, 'heavy', 'Heavy should be buffered during hitstop');

  let chainedIntoHeavy = false;
  for (let i = 0; i < 20; i++) {
    sim.step(0.016, idle, idle);
    if (sim.p1.activeMove === 'heavy') {
      chainedIntoHeavy = true;
      break;
    }
  }
  assert.equal(chainedIntoHeavy, true, 'Buffered heavy should auto-fire when cancel window opens');
  assert.equal(sim.p1.bufferedAction, null, 'Buffer should clear once consumed');

  // 2. special1 hit-cancels into special2 (POWER CHAIN!)
  sim.hitstopTimer = 0;
  sim.superCutIn = null;
  sim.p1.activeMove = 'special1';
  sim.p1.state = 'attack';
  sim.p1.moveHitConnected = true;
  sim.p1.ex = 100;
  sim.p1.moveTimer = badr.moves.special1.startup + badr.moves.special1.active * 0.45;
  sim.step(0.016, { ...createEmptyInput(), special2: true }, idle);
  assert.equal(sim.p1.activeMove, 'special2', 'Special1 hit should chain into EX special2');
  assert.ok(
    sim.callouts.some((c) => c.text === 'POWER CHAIN!'),
    'Expected POWER CHAIN! callout on special1 -> special2 cancel'
  );
});

test('createTournamentBracket seeds registered online entries alongside the player', () => {
  const onlineEntries = [
    { userId: 'u-self', displayName: 'AtlasHero', fighterId: 'badr', joinedAt: 1 },
    { userId: 'u-1', displayName: 'RabatKing', fighterId: 'riyad', joinedAt: 2 },
    { userId: 'u-2', displayName: 'CasaQueen', fighterId: 'rania', joinedAt: 3 },
  ];
  const bracket = createTournamentBracket('badr', 'AtlasHero', onlineEntries);
  const qf = bracket.filter((m) => m.roundIndex === 0);
  assert.equal(qf.length, 4);
  const allNames = qf.flatMap((m) => [m.p1Name, m.p2Name]);
  assert.ok(allNames.includes('AtlasHero'), 'Player should be seeded in bracket');
  assert.ok(
    allNames.some((n) => n?.startsWith('RabatKing')),
    'Online rival RabatKing should be seeded in bracket'
  );
  assert.ok(
    allNames.some((n) => n?.startsWith('CasaQueen')),
    'Online rival CasaQueen should be seeded in bracket'
  );
  const selfCount = allNames.filter((n) => n === 'AtlasHero').length;
  assert.equal(selfCount, 1, 'Player should not be duplicated from online entries');
});
