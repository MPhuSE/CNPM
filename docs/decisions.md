# FlowOps decisions — authentication, organization and authorization (SCRUM-75/76/77)

This file records the auth, organization and contextual authorization decisions used by SCRUM-75/76/77. It does not replace the full team decision log.

## AD08 — Session-backed JWT (approved by Owner)

- Access JWT: signed `sub` (user ID), `sid` (session UUID), `authVersion`, `iat`, `exp`. Access TTL is 15 minutes, capped at absolute session expiry.
- Every authenticated Bearer request checks current user active state, user/session authVersion, session ownership, expiry and revocation in PostgreSQL. Authorities come from current `user_roles`, not JWT claims.
- Login creates a session with absolute 7-day expiry. Refresh rotates a 256-bit SecureRandom secret under user → session row locks. Only SHA-256 hash is persisted. Old secret returns 401 without clearing the cookie; no token family or session-wide replay revoke.
- Logout revokes the current `sid`; successful password change increments user authVersion and revokes every session in one transaction.
- Auth POST endpoints require exact allowed Origin and `X-FlowOps-CSRF: 1`; refresh cookie is HttpOnly, SameSite=Lax, host-only, path `/api/v1/auth`, Secure in production.

## TBD09 — provisional, Owner has not closed policy

- BCrypt strength 12, configurable. New password: at least 15 Unicode code points, at most 72 UTF-8 bytes. Existing passwords remain valid for login.
- Login limit proposal: 5 failed logins per username and 30 admitted attempts (successful or failed) per `getRemoteAddr()` IP per 15 minutes, configurable; 429 with Retry-After. Admission reserves account capacity atomically and releases it on request completion; no global lock is held during BCrypt or database work. Counter keys are SHA-256 digests, and the entry map is bounded, process-local, and reset on restart. Multi-instance deployments need a shared limiter and trusted proxy IP handling before production.
- Production needs a private `FLOWOPS_JWT_SECRET`, explicit `FLOWOPS_CORS_ORIGINS`, HTTPS and `FLOWOPS_COOKIE_SECURE=true`.

## SCRUM-76 approved organization decisions

- Departments and approval groups deliberately have no `lock_version`; their JPA mapping is unversioned. User `lock_version` remains mandatory on PATCH, including membership mutations from either API.
- Three system roles are fixed: ADMIN, EMPLOYEE and APPROVER. Organization mutations lock all three role rows in ID order, then recheck the active Admin actor under a user row lock. The same guard serializes last-Admin, department and manager graph mutations.
- Username and approval-group code are immutable. PATCH leaves absent fields unchanged, clears nullable relations on explicit null, and replaces supplied roles/groupIds/memberIds arrays as a whole.
- Admin supplies an initial password; it follows the SCRUM-75 Unicode/BCrypt policy. No forced password change or retroactive login minimum was added.
- `user_roles` uses an association entity for `assigned_by` and `assigned_at`; the legacy read-only role collection remains available to authentication. Group membership has one writer shared by user and group commands. Disabling a user or removing Approver removes group memberships and writes audit entries in the same transaction.
- V9 advances identity sequences for the four M1 tables after explicit V7 seed IDs, without decreasing an already advanced sequence. V1/V7 are unchanged. The auth test schema shim was removed.
- Task impact is a required same-transaction port. The Sprint 3 adapter locks each affected request before its pending task. Revoked assignments move to NEEDS_ASSIGNMENT. Open group tasks stay open while an eligible candidate remains. A group gaining eligible candidates can reopen its unassigned tasks. Task identity, deadline, revision, source snapshot and completed history are preserved. An unavailable adapter still fails closed with `503 TASK_IMPACT_UNAVAILABLE`.
- Organization create/update audit records a sanitized `before`/`after` state for users, departments and approval groups; user password/hash/token values are excluded. Group membership replacement flushes all additions/removals first, then calls `reconcileGroup` once with the final removed/added sets in the same transaction. Explicit `isActive: null` is invalid (400); the Admin-supplied password is passed to BCrypt without trimming.

## SCRUM-76 remaining dependencies

- FE owner must send mandatory user `lockVersion` on PATCH and per-changed-user `memberVersions` on group membership PATCH. The current FE adapter omits the latter; its user editor trims initial passwords and validates only six characters, conflicting with SCRUM-75 password policy.
- V7 demo BCrypt hashes do not match README demo passwords. The production migration does not rewrite seed credentials; Owner/Leader must resolve demo fixture credentials separately.

## SCRUM-77 approved contextual authorization policy

- All access uses current active user, current roles and current active approval-group membership from PostgreSQL. Roles combine, but self-approval always wins. Admin may read every request that has been submitted at least once (including returned/completed requests); Admin alone cannot read another user's draft or working copy and cannot claim or decide a task. Only the Employee owner may read a working copy or run owner commands.
- Request lists use the union of Employee-owned requests, Admin-visible submitted requests and submitted requests with a currently eligible Approver task. Task lists use current assignee or active-group membership, exclude self-approval and filter in SQL before pagination and count. A completed approval or past membership never grants access. TBD07 remains OPEN.
- A direct assigned task needs the current assignee to be active with ROLE_APPROVER. A task originating from a group additionally needs current active membership in that group. A GROUP_OPEN task needs current active group membership and ROLE_APPROVER. Read detail outside current visibility returns 404; a forbidden command returns 403; an authorized actor losing a state/version race receives 409. Invalid authentication remains 401 under SCRUM-75.
- Protected commands take a shared lock on the three role rows in ID order at transaction entry, then reload actor roles/membership and apply contextual policy before request/task state checks. SCRUM-76 mutations take the conflicting exclusive lock. Keep policy → receipt → request → task lock order. Contextual denials are appended to audit_logs in a separate transaction with actor, resource ID, operation and status only; no request body, password, token or revision content.
- The shared policy applies to task commands and request list, detail, revisions and owner commands. Current V2 follower, workflow and active-stage grants still allow scoped reads of submitted requests.

## SCRUM-18 request API

- SCRUM-93 requires both versions when saving a draft. Every successful draft save flushes the root and working-copy versions. A schema switch is explicit and uses the workflow definition lock shared with submit and exclusive to publication. The switch retains working-copy data for subsequent validation.
- An Employee owner can delete a never-submitted DRAFT with a JSON `requestVersion`. The transaction writes a text-ID audit entry and leaves referenced history intact. Linked draft receipts retain the key, hash and completion time with a 404 tombstone and no stored draft snapshot. Matching replays return 404 and input mismatches return 409. Other commands keep their existing receipt behavior.
- SCRUM-94 uses SCRUM-17 for V1 and V2 submission. Validation uses the persisted working copy and pinned form schema. HTTPS URLs without credentials are validated as references. Assignment, revision, events and receipt remain in the same transaction.
- SCRUM-95 uses `MINE` by default, matching the release and employee page. `VISIBLE` combines Employee ownership, Admin visibility of submitted requests and current approval-task eligibility. The page and count share a DB predicate and a PostgreSQL snapshot. Dedicated workflow and followed views keep their existing scopes. TBD07 remains OPEN.
- Detail only exposes a working copy and its version to an Employee owner. `currentTask` summarizes a single visible task of the current revision. Parallel V2 progress uses `activeSteps`. Task commands still require their own authorization. Revision detail exposes stored approval provenance after the request and revision scope checks.
- `effectiveApprovals` reads `revision_approvals`. V2 decisions currently advance the runtime without writing that table, so a V2 revision may have an empty provenance list. Persisting V2 provenance belongs to the Approvals and Workflow owners.

## SCRUM-23 amendment, resubmission and cancellation

- DEC01 remains OPEN. Resubmission always creates a fresh revision and restarts from the pinned workflow's first step, including when the canonical diff is empty. Approval provenance stays on its original revision. Number and VND diffs use exact decimal comparison. Workflow versions, request codes, source snapshots and first-submission timestamps remain tied to the original request.
- The Employee owner edits and submits a RETURNED working copy only while its base revision is current. Successful resubmit removes the working copy. Cancellation retains any working copy in storage and hides it from terminal request detail and working-copy APIs.
- Cancellation closes the root request's pending tasks, active execution and open incidents. It writes a single `REQUEST_CANCELLED` notification for the owner with the cancellation event key in the same transaction as state, audit and receipt. Retries replay after checking current ownership and role. Request cancellation leaves the existing runtime's descendant handling in place.
- SCRUM-22 owns task decisions and runtime integration evidence. SCRUM-25 owns FE amendment previews and notification labels. The existing CONTINUE preview for legacy fields is advisory while DEC01 is open. The optional resubmit reason sent by FE is outside the current backend contract and remains unstored.

## SCRUM-24 SLA and notification delivery

- FR18/FR19 and AT12 follow SAD WF08. `SlaNotificationIntegrationTest` covers deadline and recipient policy for SCRUM-112, atomic writes and recipient-scoped API for SCRUM-113, and reassign, replay and competing workers for SCRUM-114.
- SLA starts at task creation using continuous time, including `NEEDS_ASSIGNMENT`. Claim and reassign preserve the deadline. Resubmit creates new tasks with new deadlines. Overdue means `dueAt < cutoff` for an open task of the current revision on a pending request.
- At each tick the scheduler uses one cutoff and a bounded attempt budget. SQL looks for an eligible recipient without a reminder before choosing the next task in due-time and ID order. Each task uses its own transaction with shared policy lock, request lock with `SKIP LOCKED`, then task lock. Eligibility is checked again under those locks. Failed tasks can be retried at the next tick.
- ASSIGNED uses the current active Approver, including active group membership for a group-origin task. GROUP_OPEN uses active Approvers in the active group. Both exclude the requester. NEEDS_ASSIGNMENT uses active Admins. Opening a deep link remains subject to the target API's current authorization.
- Overdue delivery uses the existing partial unique constraint on task and recipient. Each successful insert shares a server event key with the timeline and audit entries. The actor is the system. Reassign uses the same writer within its transaction. Existing notice history is the checkpoint across workers and restarts.
- Notification reads are recipient-scoped before page and count. Page size is limited to 100. Conditional mark-read retains the first timestamp under concurrent requests.
- DEC03 remains OPEN. Report backlog size, recipient count, budget, workers and measured latency before evaluating the five-minute target. SCRUM-17 supplies the initial task contract, SCRUM-25 owns the NEEDS_ASSIGNMENT Admin deep link for `TASK_OVERDUE`, and SCRUM-28 consumes scheduler and audit evidence.

## Baseline corrections from SCRUM-75

- V1 omits `lock_version` from `departments` and `approval_groups`; SCRUM-76 corrected their mapping without altering the applied migration. Hibernate validation on a fresh database no longer needs a test shim.
- V7 seeds demo accounts in the common Flyway location, and its BCrypt hash does not match README `admin123`. Those Leader-added demo credentials are not a SCRUM-75 acceptance contract. The auth test instead creates an isolated short legacy password to verify non-retroactive login policy. V7 remains unchanged; Owner can resolve demo credentials and profile/seed strategy separately before demo or production deployment.

## Acceptance trace (SCRUM-75 only)

| Requirement | Auth implementation | Evidence |
|---|---|---|
| FR01 | Login, refresh rotation, per-session logout, password change | `AuthSessionIntegrationTest` login/refresh/logout/password cases |
| FR03 authentication portion | Live user/session validation and current DB roles for Bearer requests | `SessionAuthenticationService`, JWT negative cases |
| NFR04 | BCrypt, 15 Unicode character/72 UTF-8 byte policy, Origin/CSRF, 256-bit refresh secret hash, rate limiting | Password boundary, Origin/CSRF, cookie, 429 tests |
| AT01 authentication portion | Invalid JWT/session, generic login failure, revocation and race checks | JWT, concurrent refresh, login/password and refresh/logout race tests |
