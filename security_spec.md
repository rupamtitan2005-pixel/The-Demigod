# Meridian Desk — Firestore Security Specification

## 1. Data Invariants
1. Every document under `/users/{userId}` belongs strictly to the authenticated, email-verified user matching `request.auth.uid == userId`.
2. PII (`email`) is isolated inside `/users/{userId}/private/info` and never stored on the main profile document.
3. Users cannot self-assign privileged roles (only `role: "analyst"` is accepted on profile creation and `role` is immutable on update).
4. Workspace slices store native Firestore maps (`payload is map`) with bounded key count (`payload.size() <= 50`) and strictly allowed `sliceKey` enum values.
5. `ownerId`, `uid`, `sliceKey`, `schemaVersion`, and `createdAt` are immutable after creation.
6. All `createdAt` and `updatedAt` timestamps must equal `request.time`.
7. Audit logs under `/users/{userId}/auditLogs/{logId}` are append-only (no client updates or deletes).
8. Every `allow list` rule restricts reads either strictly to `resource.data.ownerId == request.auth.uid` (user-private collections) or to `email_verified == true` (`isVerified()`) on shared zero-PII collaboration collections (`/clubMembers`, `/clubActivities`, `/agentChat`).
9. Shared `/clubMembers/{memberId}` directory stores strictly non-PII profile fields (`email` is prohibited), prevents non-owners from self-promoting `clubTier` or `designation`, and allows deletes only by verified owner `rupamtitan2005@gmail.com`.
10. Shared `/clubActivities/{activityId}` stream is append-only (`update` and `delete` denied), enforces `actorUid == request.auth.uid`, and enforces server timestamp `createdAt == request.time`.
11. `/callRecords/{callId}` locks `createdAt`, `callerId`, `callId`, `roomLabel`, and `callType` as immutable, restricts updates to `['status', 'durationSeconds', 'participantCount']`, and blocks updates once `status == 'completed'`.
12. `/callRooms/{roomId}/peers/{peerId}` and `/callRooms/{roomId}/signals/{signalId}` require verified sign-in, enforce `uid`/`fromUid == request.auth.uid`, validate `roomId` and signal bounds, keep signals immutable, and auto-allow stale pruning.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. Unauthenticated write to `/users/uidA/slices/cases`.
2. Authenticated `uidA` attempting to read `/users/uidB/slices/cases`.
3. Authenticated `uidA` with `email_verified: false` creating `/users/uidA`.
4. Profile creation attempting privilege escalation `{ uid: "uidA", role: "admin", ... }`.
5. Profile update injecting a ghost field `{ isVerified: true }` (Shadow Update).
6. Profile update mutating `uid` or `createdAt` (Immortal Field tampering).
7. Private PII read by non-owner `uidB` on `/users/uidA/private/info`.
8. Workspace slice creation with invalid `sliceKey: "arbitrary_table"`.
9. Workspace slice update passing `payload: "not-a-map"` (Value Poisoning).
10. Workspace slice creation with spoofed client timestamp `createdAt: 2020-01-01T00:00:00Z`.
11. Audit log or `/clubActivities` update/delete attempt on `/users/uidA/auditLogs/log1` or `/clubActivities/act1`.
12. Document ID poisoning with a >128 character or invalid-character ID such as `../../etc`.
13. Non-owner `uidA` creating `/clubMembers/uidA` with `clubTier: "Owner"` or mutating `designation`/`clubTier` on update.
14. Spoofing `/clubActivities/act1` with `actorUid: "uidB"` while authenticated as `uidA`.
15. Modifying `callRecords` after `status == 'completed'` or altering `createdAt`/`callerId`.
16. Writing a `/callRooms/{roomId}/signals/{signalId}` document with spoofed `fromUid != request.auth.uid` or attempting to mutate an existing signal doc.
