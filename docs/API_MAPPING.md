# Frontend ↔ backend API mapping

Current endpoint-to-screen mapping of the frontend (Stage 9.3). Historical stage reports were removed from the repository; their outcomes are summarised in `../CHANGELOG.md`.

## Stage 9.3 changes

| Endpoint | Frontend | Notes |
|---|---|---|
| `GET /api/v1/projects?q&categoryId&budgetMin&budgetMax&sort&page&size` | Projects page (`#projects?…`), `loadProjectFeed` in `js/app.js` | Server-side search. `sort` = `newest` (default), `budget_desc`, `budget_asc`, `deadline`; `size` ≤ 50 when any search parameter is present. Category filter includes subcategories. Without the new parameters the endpoint behaves exactly as before (VIP ordering, `size` ≤ 100). |
| `GET /api/v1/projects?page=0&size=20` | Home and dashboard “latest projects” | Was `size=100`. |

## Core, admin, Category 3 (59 endpoints)

### Полная матрица HTTP API

| Метод | Backend API | Проверка |
|---|---|---|
| POST | `/api/v1/admin/contracts/{id}/cancel` | Браузер: отмена и read-back CANCELLED PASS |
| GET | `/api/v1/admin/overview` | Реальный HTTP / браузер: PASS |
| GET | `/api/v1/admin/reports` | Реальный HTTP / браузер: PASS |
| PATCH | `/api/v1/admin/reports/{id}/status` | Реальный HTTP / браузер: PASS |
| GET | `/api/v1/admin/skills` | Реальный HTTP / браузер: PASS |
| POST | `/api/v1/admin/skills` | Реальный HTTP / браузер: PASS |
| PATCH | `/api/v1/admin/skills/{id}` | Реальный HTTP / браузер: PASS |
| GET | `/api/v1/admin/users` | Реальный HTTP / браузер: PASS |
| GET | `/api/v1/admin/users/{id}` | Реальный HTTP / браузер: PASS |
| PATCH | `/api/v1/admin/users/{id}/status` | Реальный HTTP / браузер: PASS |
| GET | `/api/v1/admin/users/{id}/status-history` | Реальный HTTP / браузер: PASS |
| POST | `/api/v1/auth/change-password` | Реальный HTTP / браузер: PASS |
| POST | `/api/v1/auth/forgot-password` | Реальный HTTP / браузер: PASS |
| POST | `/api/v1/auth/login` | Реальный HTTP / браузер: PASS |
| POST | `/api/v1/auth/logout` | Реальный HTTP / браузер: PASS |
| POST | `/api/v1/auth/logout-all` | Реальный HTTP / браузер: PASS |
| POST | `/api/v1/auth/refresh` | Реальный HTTP / браузер: PASS |
| POST | `/api/v1/auth/register` | Реальный HTTP / браузер: PASS |
| POST | `/api/v1/auth/resend-phone-verification` | Реальный HTTP / браузер: PASS; локальный SMS-отправитель, не production SMS |
| POST | `/api/v1/auth/resend-verification` | Реальный HTTP / браузер: PASS |
| POST | `/api/v1/auth/reset-password` | Реальный HTTP / браузер: PASS |
| GET | `/api/v1/auth/verification-status` | Реальный HTTP / браузер: PASS |
| POST | `/api/v1/auth/verify-email` | Реальный HTTP / браузер: PASS |
| POST | `/api/v1/auth/verify-phone` | Реальный HTTP / браузер: PASS; локальный SMS-отправитель, не production SMS |
| GET | `/api/v1/categories` | Реальный HTTP / браузер: PASS |
| POST | `/api/v1/categories` | Реальный HTTP / браузер: PASS |
| GET | `/api/v1/contracts` | Реальный HTTP / браузер: PASS |
| GET | `/api/v1/contracts/{contractId}/submissions` | Реальный HTTP / браузер: PASS |
| POST | `/api/v1/contracts/{contractId}/submissions` | Реальный HTTP / браузер: PASS |
| POST | `/api/v1/contracts/{contractId}/submissions/{submissionId}/accept` | Реальный HTTP / браузер: PASS |
| GET | `/api/v1/contracts/{contractId}/submissions/{submissionId}/attachments/{attachmentId}` | Реальный HTTP / браузер: PASS |
| POST | `/api/v1/contracts/{contractId}/submissions/{submissionId}/request-changes` | Реальный HTTP / браузер: PASS |
| GET | `/api/v1/contracts/{id}` | Реальный HTTP / браузер: PASS |
| POST | `/api/v1/contracts/{id}/complete` | Реальный HTTP: 422 на повторное завершение; UI завершает через accept |
| GET | `/api/v1/conversations` | Два браузера: загрузка списка и чат PASS |
| POST | `/api/v1/conversations` | Реальный HTTP / браузер: PASS |
| GET | `/api/v1/conversations/{conversationId}/messages/{messageId}/attachment` | Реальный HTTP / браузер: PASS |
| GET | `/api/v1/conversations/{id}/messages` | Реальный HTTP / браузер: PASS |
| POST | `/api/v1/conversations/{id}/messages` | Реальный HTTP / браузер: PASS |
| POST | `/api/v1/files/upload` | Реальный HTTP / браузер: PASS |
| GET | `/api/v1/notifications` | Реальный HTTP / браузер: PASS |
| GET | `/api/v1/projects` | Реальный HTTP / браузер: PASS |
| POST | `/api/v1/projects` | Реальный HTTP / браузер: PASS |
| GET | `/api/v1/projects/mine` | Реальный HTTP / браузер: PASS |
| GET | `/api/v1/projects/{id}` | Реальный HTTP / браузер: PASS |
| PATCH | `/api/v1/projects/{id}` | Реальный HTTP / браузер: PASS |
| POST | `/api/v1/projects/{id}/cancel` | Реальный HTTP / браузер: PASS |
| GET | `/api/v1/projects/{id}/proposals` | Реальный HTTP / браузер: PASS |
| POST | `/api/v1/projects/{id}/proposals` | Реальный HTTP / браузер: PASS |
| POST | `/api/v1/proposals/{id}/accept` | Реальный HTTP / браузер: PASS |
| POST | `/api/v1/reports` | Браузер: создание жалобы PASS |
| POST | `/api/v1/reviews` | Реальный HTTP / браузер: PASS |
| GET | `/api/v1/skills` | Реальный HTTP / браузер: PASS |
| GET | `/api/v1/users/me` | Реальный HTTP / браузер: PASS |
| PUT | `/api/v1/users/me` | Реальный HTTP / браузер: PASS |
| POST | `/api/v1/users/me/avatar` | Реальный HTTP / браузер: PASS |
| DELETE | `/api/v1/users/me/avatar` | Реальный HTTP / браузер: PASS |
| GET | `/api/v1/users/{id}` | Реальный HTTP / браузер: PASS |
| GET | `/api/v1/users/{id}/avatar` | Реальный HTTP / браузер: PASS |

## Reports and admin moderation (Stage 4)

### Reporter (any authenticated, ACTIVE user; own reports only — foreign ids → 404)

| Method | Endpoint | Body / params | Frontend | Status |
|---|---|---|---|---|
| POST | `/reports` | `{targetType, targetId, category, reason(10..2000), details?}` | `submitReport` | ✅ verified (IT + browser) |
| POST | `/reports/{id}/evidence` | multipart `file` (PNG/JPEG/WEBP/PDF/TXT ≤20 MB) | `uploadEvidence`, `addMyEvidence` | ✅ |
| GET | `/reports/my` | `status?, page, size` | `myReportsPage` | ✅ |
| GET | `/reports/{id}` | — → `{report, publicComments, evidence}` | `reportDetailsPage` | ✅ |
| GET | `/reports/{id}/history` **(new)** | — → reporter-safe list | `reportDetailsPage` | ✅ |
| POST | `/reports/{id}/comments` | `{body}` (only in WAITING_FOR_INFORMATION) | `replyToReport` | ✅ |
| GET | `/reports/{id}/evidence/{eid}` | — (file) | `downloadMyEvidence` | ✅ |

### Admin (ROLE_ADMIN only — others → 403)

| Method | Endpoint | Body / params | Frontend | Status |
|---|---|---|---|---|
| GET | `/admin/reports/stats` **(new)** | `recent=10` | `adminOverviewPage` | ✅ |
| GET | `/admin/reports` | `q`**(new)**, `status, priority, category`**(new)**`, targetType, createdFrom, createdTo, unassigned, sort(createdAt/updatedAt/priority/status), direction, page, size` | `adminReportsPage` | ✅ |
| GET | `/admin/reports/{id}` | → `{report, allowedTransitions, evidence, sanctions, historyCount}` | `adminReportDetailsPage` | ✅ |
| GET | `/admin/reports/{id}/comments` | `visibility?, page, size` | `adminReportDetailsPage` | ✅ |
| GET | `/admin/reports/{id}/history` | `page, size` | `adminReportDetailsPage` | ✅ |
| PATCH | `/admin/reports/{id}/status` | `{status: IN_REVIEW|WAITING_FOR_INFORMATION, comment}` | `adminStatusSubmit` | ✅ (old `?status=` query call removed from frontend) |
| PATCH | `/admin/reports/{id}/priority` | `{priority, comment?}` | `adminPriority` | ✅ |
| PATCH | `/admin/reports/{id}/assign` | `{moderatorId|null}` | `adminAssign` | ✅ |
| POST | `/admin/reports/{id}/comments` | `{visibility: INTERNAL|PUBLIC, body}` | `adminAddComment` | ✅ |
| POST | `/admin/reports/{id}/resolve` | `{decision: RESOLVED|REJECTED, publicNote, internalNote?}` | `adminResolve` | ✅ |
| POST | `/admin/reports/{id}/close` | `{comment?}` | `adminClose` | ✅ |
| POST | `/admin/reports/{id}/sanctions` | `{type, reason, durationHours? (TEMPORARY_BAN, 1..8760), confirmPermanent (PERMANENT_BAN)}` | `adminSanction` | ✅ |
| GET | `/admin/reports/{id}/sanctions` | — | (included in details) | ✅ |
| GET | `/admin/reports/sanctions` **(new)** | `targetUserId?, type?, active?, page, size` | `adminSanctionsPage` | ✅ |
| GET | `/admin/reports/{id}/evidence/{eid}` | — (file) | `downloadAdminEvidence` | ✅ |
| GET | `/admin/users?role=ADMIN&status=ACTIVE` | existing | `adminAdmins` (assignee list) | ✅ |
| POST | `/admin/contracts/{id}/cancel` | existing | `adminCancelContract` (features.js) | ✅ kept |

### Notifications (existing `/notifications` + STOMP `/user/queue/notifications`)

| Type | Recipient | Trigger |
|---|---|---|
| REPORT_CREATED | reporter | report created |
| REPORT_IN_REVIEW | reporter | first move NEW → IN_REVIEW |
| REPORT_INFO_REQUESTED | reporter | WAITING_FOR_INFORMATION (with question) |
| REPORT_ADMIN_RESPONSE **(new)** | reporter | PUBLIC admin comment |
| REPORT_RESOLVED / REPORT_REJECTED | reporter | decision |
| REPORT_CLOSED | reporter | close |
| REPORT_ASSIGNED **(new)** | assigned admin | assignment to another admin |
| REPORT_MODERATION_ACTION | sanctioned user | any sanction |

## Directory, profiles, catalogue (Stage 5)

### Reviews

| Method | Endpoint | Access | Origin | Frontend | Tests |
|---|---|---|---|---|---|
| POST | /reviews | authenticated participant of a COMPLETED contract | Reused (stricter rules) | My orders / My contracts → review dialog (`app.js submitReview`) | Stage5HttpIT, Stage5UnitTest, stage5.test.cjs |
| GET | /reviews/eligibility?contractIds= | authenticated, own contracts only | New | My orders: review button only when `canReview` | Stage5HttpIT, Stage5UnitTest, stage5.test.cjs |
| GET | /users/{id}/reviews?sort=newest\|oldest\|rating_desc\|rating_asc&page&size | public | Extended (sorting, author, date) | Public profile → Reviews section | Stage5HttpIT, stage5.test.cjs |
| GET | /users/{id}/reviews/summary | public | New | Rating summary (average, count, 5…1 bars) | Stage5HttpIT, Stage5UnitTest, stage5.test.cjs |
| PUT/DELETE | review edit/delete | — | Not provided (reviews immutable, existing rule) | — | Stage5HttpIT asserts no such endpoint |

### Categories

| Method | Endpoint | Access | Origin | Frontend | Tests |
|---|---|---|---|---|---|
| GET | /categories?q= | public, ACTIVE tree | Extended (search, slug, description, translations, counts) | `#categories`, project filters, project form, directory filter | Stage5HttpIT, stage5.test.cjs |
| GET | /categories/{id or slug} | public, ACTIVE only | New | `#category-<slug>` details | Stage5HttpIT, stage5.test.cjs |
| GET | /admin/categories?q&status | ADMIN | New | `#admin-categories` | Stage5HttpIT, stage5.test.cjs |
| POST | /categories | ADMIN | Extended (slug, description, translations, parent, order) | Admin category form | Stage5HttpIT, stage5.test.cjs |
| PUT | /categories/{id} | ADMIN | New | Admin category form (edit) | Stage5HttpIT, stage5.test.cjs |
| PATCH | /categories/{id}/status | ADMIN | New | Activate / deactivate buttons | Stage5HttpIT, stage5.test.cjs |
| DELETE | /categories/{id} | ADMIN, only if unused (else 409) | New | Delete button (disabled while in use) + confirmation | Stage5HttpIT, stage5.test.cjs |

### Skills

| Method | Endpoint | Access | Origin | Frontend | Tests |
|---|---|---|---|---|---|
| GET | /skills?q&categoryId&page&size | public, active | Extended (categoryId, description) | Directory filter, category details, profile | Stage5HttpIT |
| GET | /skills/suggest?q&limit | public, active | New | Suggestions in directory and "My skills" | Stage5HttpIT, stage5.test.cjs |
| GET | /users/me/skills | authenticated | New | My profile → My skills (count / limit) | Stage5HttpIT, stage5.test.cjs |
| POST | /users/me/skills | FREELANCER | New | Add skill | Stage5HttpIT, Stage5UnitTest, stage5.test.cjs |
| DELETE | /users/me/skills/{skillId} | FREELANCER | New | Remove skill (confirmation) | Stage5HttpIT, stage5.test.cjs |
| GET | /admin/skills?q&status&categoryId | ADMIN | Extended | `#admin-skills` | Stage5HttpIT |
| GET | /admin/skills/usage?ids= | ADMIN | Reused | Admin skills "used by freelancers" column | existing tests |
| POST | /admin/skills | ADMIN | Extended (description, category) | Admin skill form | Stage5HttpIT, stage5.test.cjs |
| PATCH | /admin/skills/{id} | ADMIN | Extended (description, category, removeCategory) | Admin skill edit / activate / deactivate | Stage5HttpIT, stage5.test.cjs |
| PUT | /users/me (skillIds) | authenticated | Reused | Still supported for compatibility | existing tests |

### Freelancers and public profiles

| Method | Endpoint | Access | Origin | Frontend | Tests |
|---|---|---|---|---|---|
| GET | /freelancers?q&city&skillIds&categoryId&minRating&maxRating&verified&sort&page&size | public | Extended | `#freelancers` directory, filters synced to the URL | Stage5HttpIT, stage5.test.cjs |
| GET | /freelancers/{id} | public, ACTIVE freelancers only | New | `#user-<id>` public profile | Stage5HttpIT, stage5.test.cjs |
| GET | /users/{id} | public whitelist | Extended (title, reviewCount) | Profile header, chat/contract names | ProfileHttpIT |
| GET | /users/me | authenticated | Extended (title; role read from user_roles) | Session restore, role-dependent menus | existing + Stage5HttpIT |
| PUT | /users/me | authenticated | Extended (title; rating/reviewCount ignored) | My profile | ProfileHttpIT, Stage5HttpIT |
| GET | /users/{id}/portfolio | public | New | Public profile portfolio | Stage5HttpIT |
| GET/POST | /users/me/portfolio | authenticated owner | New | My profile → Portfolio | Stage5HttpIT, stage5.test.cjs |
| PUT/DELETE | /users/me/portfolio/{itemId} | owner only (foreign id 404) | New | Edit / delete (confirmation) | Stage5HttpIT, stage5.test.cjs |

### Roles (security rule)

| Item | Before | After |
|---|---|---|
| Storage | `users.role` column | `user_roles` table (V18); column dropped |
| Authorisation | role from JWT | role from `user_roles` on every request (same single access query) |
| Admin checks | `hasRole('ADMIN')` | unchanged annotations, now fed from the table |
| Admin user list filter/sort by role | users.role | EXISTS / join on user_roles |
| Frontend | role from `/users/me` | unchanged; never from browser storage |

### Suggested endpoint names from the task vs. actual

| Suggested | Actual (reason) |
|---|---|
| GET /skills/search | `GET /skills?q=` and `GET /skills/suggest` (existing list reused, no duplicate) |
| POST /skills, PUT /skills/{id} | `POST /admin/skills`, `PATCH /admin/skills/{id}` (Stage 4 endpoints reused) |
| others | same paths as suggested |

## Identity verification (Stage 9.1)

### What users get

| Who | What |
|---|---|
| Client / freelancer | Кабинет → «Верификация личности»: status, application form (name as in document, date of birth, issuing country, document type/number/expiry, front, back where required, selfie with document, consent), withdraw, history, privacy notes. |
| Everyone | One global blue badge next to verified names: directory cards, public profile, proposal/user links, reviews, chat list and chat header. Directory filter «Только с подтверждённой личностью» (`identityVerified=true`). |
| Admin | «Верификация» queue with counters and filters, application review (documents open only on click, every view audited), approve / reject with reason and comment, account page with suspend / reinstate and audit trail, link from the user card. |
| Notifications | Submitted, new request (admins), verified, rejected, suspended, reinstated — each opens the right page. |

### Tests

| Suite | Result |
|---|---|
| Backend unit tests (`mvn test`) | 532 passed (25 new: `IdentityVerificationServiceTest`, `IdentityBadgeServiceTest`) |
| Backend HTTP integration tests, PostgreSQL 16 | 166 passed across all 15 IT classes (7 new in `IdentityHttpIT`) |
| Frontend (`node --test tests/*.test.cjs`) | 85 passed (14 new in `tests/stage9.test.cjs`) |

## VIP and messenger (Stage 9.2)

### VIP SYSTEM

| Feature | Status |
|---|---|
| Admin "VIP" section (sidebar → VIP, `#admin-vip`): 8 statistics cards (total, active, expired, revoked, clients, freelancers, expiring in 7 days, permanent) | COMPLETED |
| VIP table: avatar, name, user ID, role, status, activation, expiry, days left, issuing administrator, actions | COMPLETED (no "username" column: accounts have no username field, so the ID is shown) |
| Search, pagination, sorting (activated / expires), role / status / expiry-window filters | COMPLETED |
| Grant (temporary by days or date, permanent), renew, re-grant after revoke, revoke with required reason, history modal (periods + audit log), open profile / admin user card | COMPLETED |
| Confirmation modals for every action; non-admins get "admin only" and no admin API calls (backend `@PreAuthorize` + `requireAdmin` unchanged) | COMPLETED |
| User dashboard VIP card: active (type, activated, valid until / permanent, days left) and "no VIP — granted by administrators" | COMPLETED |
| Separate "expired" vs "revoked" wording on the user card | PARTIALLY COMPLETED: `/vip/me` reports only the effective state by design, so both show as "no active VIP" |

### MESSAGING SYSTEM

| Item | Status |
|---|---|
| New messenger: conversation list (avatar, name, role, VIP, verified, project, preview with "You:", time, unread, search, active highlight) and conversation panel (header, date separators, grouped bubbles, timestamps, composer) | COMPLETED |
| Navigation fix: chat now renders inside the dashboard layout. Switching conversations repaints only the messenger and keeps the composer draft and attached file. The conversation is kept in the URL (`#chat?c=ID`), so a page refresh stays on the same conversation | COMPLETED |
| Clickable avatar and name in the list and header open a profile side panel (other participant only; it never opens your own profile) | COMPLETED |
| "VIEW FULL PROFILE" opens the existing `#user-ID` page, which has a "← Back to conversation" button | COMPLETED |
| Load earlier messages with scroll preserved, auto-scroll only when near the bottom, "New messages ↓" pill, loading / empty / error-with-retry states | COMPLETED |
| Composer: rounded multiline textarea, Enter sends, Shift+Enter adds a new line, disabled while sending, attachments, sticky above the keyboard / mobile nav | COMPLETED |
| Image attachments shown as inline previews (authenticated fetch) | COMPLETED |
| Mobile: list first → full-screen chat → back button; mobile nav kept; no horizontal scroll | COMPLETED (checked at 390×844) |
| Unread counters | PARTIALLY COMPLETED: exact for messages received live; for older activity a dot only, tracked per device (the backend keeps no read markers) |
| Read receipts, delivery status, typing indicators, online presence | NOT IMPLEMENTED: the backend does not support them. The old fake "✓✓" was removed |
