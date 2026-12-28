# Security Specification — Atlas Strike Firestore Rules

## 1. Data Invariants
1. **No PII in Public Collections**: `/rankings/{userId}` contains zero PII (no email, phone, or address) — only public display name, ELO, wins, losses, titles, favoriteFighterId, and rankTier.
2. **Strict Ownership**: A user can only create or update their own `/rankings/{userId}` and `/userConfigs/{userId}` documents where `userId == request.auth.uid` and `incoming().ownerId == request.auth.uid`.
3. **Immutable Fields**: `ownerId` and `createdAt` on `/rankings`, `ownerId` on `/userConfigs`, and `hostId` / `createdAt` / `maxPlayers` on `/tournaments` cannot be changed after creation.
4. **Master Gate on Subcollections**: `/tournaments/{tournamentId}/entries/{userId}` checks parent `/tournaments/{tournamentId}` exists and is `'open'` on create, and uses `getAfter()` / atomic batch synchronization.
5. **Terminal State Locking**: Once a tournament reaches `status == 'completed'`, no further updates are permitted.
6. **Temporal Integrity**: All `createdAt`, `updatedAt`, and `joinedAt` timestamps strictly require `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Identity Spoofing (Rankings Create)**: User A tries to create `/rankings/userB` with `ownerId: "userB"`.
2. **Shadow Field Injection (Rankings Create)**: User A creates `/rankings/userA` with extra ghost field `isAdmin: true`.
3. **ELO Type Poisoning (Rankings Update)**: User A updates `/rankings/userA` with `elo: "99999"` (string instead of number).
4. **Immutable `createdAt` Tampering**: User A updates `/rankings/userA` with a new `createdAt` timestamp.
5. **Client-Spoofed Timestamp**: User A creates `/rankings/userA` with a past client timestamp instead of `request.time`.
6. **Unverified Email Write**: User with `email_verified == false` attempts to write to `/rankings/{uid}`.
7. **Cross-User Private Config Read**: User A tries to `get` `/userConfigs/userB`.
8. **ID Poisoning (1.5KB Document ID)**: User A tries to write `/tournaments/<200-char-invalid-id>` failing `isValidId()`.
9. **Oversized Combo Array (Denial of Wallet)**: User A writes `/userConfigs/userA` with `combos.size() > 20`.
10. **Terminal Tournament Tampering**: Host tries to update a tournament whose `existing().status == 'completed'`.
11. **Orphaned Tournament Entry**: User A tries to create `/tournaments/nonexistent/entries/userA`.
12. **Unscoped List on Private Configs**: User A attempts `list` on `/userConfigs` (strictly forbidden).
13. **Non-Owner PlayLog Read/List/Delete**: Any user other than verified `zakarialebbar@gmail.com` attempts `get`, `list`, or `delete` on `/playLogs`.
14. **Email Spoofing on Owner Routes**: User with `email == 'zakarialebbar@gmail.com'` and `email_verified == false` attempts to read `/ownerSettings/access` or `/playLogs`.
15. **PlayLog Tampering / Shadow Field**: Anyone attempts `update` on `/playLogs/{id}` or injects extra fields on `create`.
16. **OwnerSettings Leak**: Non-owner attempts to read/write/list `/ownerSettings`.

