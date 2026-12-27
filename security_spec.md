# iBill Lotto — Firestore Security Specification

## 1. Data Invariants
1. **Strict Ticket Isolation**: A signed-in user may only read, create, update, or delete documents under `/users/{theirUid}/tickets/*`. No cross-user reads or blanket collection listings exist.
2. **Admin-Only Result Mutations**: Only verified administrator accounts (`email_verified == true` matching the configured bootstrap admin or listed in `/admins/{uid}`) may create, confirm, edit, or delete `/draws/{drawId}`.
3. **Public Confirmed Results Only**: Unauthenticated and standard users may only `get` or `list` `/draws` documents where `resource.data.status == 'confirmed'`. Pending fetches and holiday/no-result records are visible only to admins.
4. **Non-Bypassable 24-Hour Generation Lock**: `/users/{uid}/poolLocks/{gameId}` cannot be deleted by clients (`allow delete: if false`) and can only be updated once `request.time >= existing().lockedUntil`.
5. **No Self-Assigned Roles**: `/admins/{adminId}` denies all client writes.

## 2. Adversarial "Dirty Dozen" Payloads (All Must Return PERMISSION_DENIED)
1. **Cross-user ticket read**: User A calls `get('/users/userB/tickets/t1')`.
2. **Cross-user ticket create**: User A calls `create('/users/userB/tickets/t1', { userId: 'userA', ... })`.
3. **Spoofed userId inside own ticket path**: User A creates `/users/userA/tickets/t1` with `userId: 'userB'`.
4. **Shadow field injection on ticket**: User A creates a ticket with extra field `isAdmin: true`.
5. **Oversized ticket label**: User A creates a ticket with a 500-char `label`.
6. **Non-admin draw confirmation**: Standard user updates `/draws/lotto642_2026-12-26` to `status: 'confirmed'`.
7. **Unverified admin email spoof**: Auth token has `email: 'billyobemio1989@gmail.com'` and `email_verified: false`.
8. **Blanket pending draw list**: Unauthenticated user queries `/draws` without `where('status', '==', 'confirmed')`.
9. **Malformed draw ID poisoning**: Admin tries creating `/draws/../../../evil` or 200-char ID.
10. **Lock bypass via delete**: User A calls `delete('/users/userA/poolLocks/lotto642')`.
11. **Lock bypass via early update**: User A updates `/users/userA/poolLocks/lotto642` before `existing().lockedUntil`.
12. **Client-side privilege escalation**: User A creates `/admins/userA` with `{ email: 'attacker@example.com' }`.

## 3. Red Team Audit Notes
- All `allow update` blocks call their `isValid[Entity]` helper first and gate mutations via `affectedKeys().hasOnly(...)`.
- All `allow list` blocks enforce constraints directly on `resource.data`.
- All string checks enforce `.size()` bounds.
- All timestamps on creates/updates enforce `request.time`.
