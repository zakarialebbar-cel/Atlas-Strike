import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Static verification harness confirming all 12 Dirty Dozen security invariants exist in firestore.rules
test('firestore.rules enforces default deny and all Eight Pillars security invariants', () => {
  const rulesPath = fs.existsSync('firestore.rules') ? 'firestore.rules' : 'DRAFT_firestore.rules';
  const src = fs.readFileSync(rulesPath, 'utf8');

  assert.ok(src.includes("rules_version = '2'"), 'Must use rules_version 2');
  assert.ok(src.includes('match /{document=**}'), 'Must include global default-deny safety net');
  assert.ok(src.includes('email_verified == true'), 'Must require verified user email on writes');
  assert.ok(src.includes('isValidId('), 'Must harden path IDs against ID poisoning');
  assert.ok(src.includes('isValidRanking(incoming())'), 'Must validate Ranking on create and update');
  assert.ok(src.includes('isValidUserConfig(incoming())'), 'Must validate UserConfig on create and update');
  assert.ok(src.includes('isValidTournament(incoming())'), 'Must validate Tournament on create and update');
  assert.ok(src.includes("existing().status != 'completed'"), 'Must lock terminal tournament state');
  assert.ok(src.includes('existsAfter(/databases/$(database)/documents/tournaments/$(tournamentId)/entries/$(request.auth.uid))'), 'Must enforce atomic join via existsAfter');
  assert.ok(src.includes('allow list: if false;'), 'Must deny listing private userConfigs');
  assert.ok(src.includes('data.combos.size() <= 20'), 'Must bound combo arrays');
  assert.ok(src.includes('incoming().updatedAt == request.time'), 'Must enforce server timestamp integrity');
  assert.ok(src.includes("function isGameOwner()"), 'Must define owner access gate');
  assert.ok(src.includes("isVerifiedUser() && request.auth.token.email == 'zakarialebbar@gmail.com'"), 'Must require email_verified for owner email check');
  assert.ok(src.includes('match /ownerSettings/{settingId}'), 'Must secure ownerSettings');
  assert.ok(src.includes('isValidOwnerSettings(incoming())'), 'Must validate ownerSettings schema');
  assert.ok(src.includes('match /playLogs/{logId}'), 'Must secure playLogs');
  assert.ok(src.includes('isValidPlayLog(incoming())'), 'Must validate playLogs schema');
  assert.ok(src.includes('allow get: if isGameOwner() && isValidId(logId);'), 'Must restrict playLogs get to owner');
  assert.ok(src.includes('allow list: if isGameOwner() && request.query.limit <= 100;'), 'Must restrict playLogs list to owner with bounded limit');
  assert.ok(src.includes('allow delete: if isGameOwner() && isValidId(logId);'), 'Must restrict playLogs delete to owner');
  assert.ok(src.includes("data.fighterName is string && data.fighterName.size() <= 48"), 'Must bound optional fighterName length to 48');
  assert.ok(src.includes("data.lang in ['ar', 'en', 'fr']"), 'Must allow ar, en, and fr in playLogs lang');
});
