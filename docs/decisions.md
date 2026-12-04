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
- Task impact is a required same-transaction port. Until the approvals owner supplies its adapter, affected mutations fail with `503 TASK_IMPACT_UNAVAILABLE` and roll back. Required adapter behavior: transition ineligible assignee tasks to NEEDS_ASSIGNMENT, or GROUP_OPEN if eligible group candidates remain; preserve task ID, deadline, revision, source snapshot and completed history; no automatic reassignment.
- Organization create/update audit records a sanitized `before`/`after` state for users, departments and approval groups; user password/hash/token values are excluded. Group membership replacement flushes all additions/removals first, then calls `reconcileGroup` once with the final removed/added sets in the same transaction. Explicit `isActive: null` is invalid (400); the Admin-supplied password is passed to BCrypt without trimming.

## SCRUM-76 remaining dependencies

- The approvals owner must implement and verify the TaskImpactPort adapter with request → task locking, audit rollback and PostgreSQL concurrency tests. No runtime no-op is accepted.
- FE owner must send mandatory user `lockVersion` on PATCH and per-changed-user `memberVersions` on group membership PATCH. The current FE adapter omits the latter; its user editor trims initial passwords and validates only six characters, conflicting with SCRUM-75 password policy.
- V7 demo BCrypt hashes do not match README demo passwords. The production migration does not rewrite seed credentials; Owner/Leader must resolve demo fixture credentials separately.

## SCRUM-77 approved contextual authorization policy

- All access uses current active user, current roles and current active approval-group membership from PostgreSQL. Roles combine, but self-approval always wins. Admin may read every request that has been submitted at least once (including returned/completed requests); Admin alone cannot read another user's draft or working copy and cannot claim or decide a task. Only the Employee owner may read a working copy or run owner commands.
- Request lists use the union of Employee-owned requests, Admin-visible submitted requests and submitted requests with a currently eligible Approver task. Task lists use current assignee or active-group membership, exclude self-approval and filter in SQL before pagination and count. A completed approval or past membership never grants access. TBD07 remains OPEN.
- A direct assigned task needs the current assignee to be active with ROLE_APPROVER. A task originating from a group additionally needs current active membership in that group. A GROUP_OPEN task needs current active group membership and ROLE_APPROVER. Read detail outside current visibility returns 404; a forbidden command returns 403; an authorized actor losing a state/version race receives 409. Invalid authentication remains 401 under SCRUM-75.
- Protected commands take a shared lock on the three role rows in ID order at transaction entry, then reload actor roles/membership and apply contextual policy before request/task state checks. SCRUM-76 mutations take the conflicting exclusive lock. Keep policy → receipt → request → task lock order. Contextual denials are appended to audit_logs in a separate transaction with actor, resource ID, operation and status only; no request body, password, token or revision content.
- The shared policy and PostgreSQL tests are implemented in M1. Request and Approvals owners must wire the documented call sites and permission-filtered SQL queries; the OpenAPI authorization entries are marked pending integration. No Access Context HTTP API, JWT/session change, schema change or new role was introduced.

## SCRUM-77 owner integration still pending

- Request owner: `RequestService.getMyRequests/getRequestDetail/createDraft/updateDraft/submitRequest/resubmitRequest/cancelRequest` and `SpringDataRequestRepository`. Use `requestListScope` and a single SQL visibility predicate for data and count; check detail visibility before loading edit, and fetch working copy only for the Employee owner. For commands call `lockForCommand` first, then `requireEmployeeOwner` before resource state/version checks. Agree the list response/filter contract with this owner before claiming API AC.
- Approvals owner: `TaskService.getTasks/getTaskDetail/claimTask/decideTask/reassignTask` and `SpringDataTaskRepository`. Use `taskListScope` plus SQL predicates before page/count; map current task state into `TaskContext`, call `requireTaskRead` before building detail/allowedActions; command transaction calls `lockForCommand`, then `requireClaimCandidate`, `requireDecisionAssignee` or `requireReassignAdmin` before state/version checks. TaskImpactPort remains owned by Approvals and is required for real revoke-vs-command integration tests.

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

SCRUM-77 now provides shared contextual policy and lock tests; Request/Approvals endpoint integration and business-race acceptance remain with their service owners.
