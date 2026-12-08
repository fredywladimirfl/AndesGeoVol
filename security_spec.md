# Security Specification — AndesGeo Firestore Rules

## 1. Data Invariants
1. A `UserWorkspaceProfile` at `/users/{userId}` can only be read, created, or updated by the verified authenticated user whose `request.auth.uid == userId`, with `incoming().uid == userId`.
2. A `FieldLog` at `/fieldLogs/{logId}` must always belong to a single verified `ownerId == request.auth.uid`; encrypted payloads (`encryptedPayload`) are bounded to 8,192 characters and `publicSummary` to 240 characters.
3. An `AlertRule` at `/alertRules/{ruleId}` must belong to `request.auth.uid` and enforce valid magnitude thresholds (`0.0 <= minMagnitude <= 10.0`).
4. A `VolcanoAssessment` at `/volcanoAssessments/{assessmentId}` is an immutable snapshot (`allow update: if false`) owned by `request.auth.uid` with bounded probabilities (`0 <= prob <= 100`).
5. All `createdAt` and `updatedAt` timestamps must match `request.time` (server timestamps).
6. All document IDs (`userId`, `logId`, `ruleId`, `assessmentId`) must match `^[a-zA-Z0-9_\\-]+$` and stay under 128 characters.

## 2. Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. **Identity Spoofing on FieldLog**: Authenticated user A writes `/fieldLogs/log1` with `ownerId: "userB"`.
2. **Unverified Email Bypass**: User with `email_verified: false` attempts to write `/users/{uid}`.
3. **Shadow Field Injection**: User creates `/fieldLogs/log2` with extra field `isAdmin: true`.
4. **Resource Poisoning (ID)**: User attempts write to `/fieldLogs/` with a 512-character document ID.
5. **Resource Poisoning (Payload)**: User writes `/fieldLogs/log3` with `encryptedPayload` exceeding 8,192 bytes.
6. **Privilege Escalation on Profile**: User adds `role: "superadmin"` to `/users/{uid}`.
7. **Timestamp Forgery**: User submits `createdAt: "2020-01-01T00:00:00Z"` instead of `serverTimestamp()`.
8. **Immutable Owner Reassignment**: User updates `/fieldLogs/log1` changing `ownerId` from self to another UID.
9. **Blanket List Scraping**: User queries `/fieldLogs` without `where('ownerId', '==', uid)` filter.
10. **Out-of-Bounds Magnitude**: User creates `/alertRules/rule1` with `minMagnitude: 99.9`.
11. **Invalid Alert Level Enum**: User writes `/volcanoAssessments/v1` with `alertLevel: "Catastrofe"`.
12. **Snapshot Tampering**: User attempts to update an immutable `/volcanoAssessments/v1` snapshot.
