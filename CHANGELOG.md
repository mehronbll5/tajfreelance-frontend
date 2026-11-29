# Changelog

Short history of the frontend stages. Detailed per-stage reports were removed in Stage 9.3; the current
endpoint mapping lives in `docs/API_MAPPING.md`.

## Stage 9.3
- Layout resilience for long Russian/Tajik labels: one definition each for `.btn`, `.tag`, `.chip`, `.cat`, nav links; wrapping buttons, flex-wrap button groups, wrapping tables, header collapses into a burger menu by real content width, two-line bottom-nav labels with full text in `title`.
- Text-overflow audit (`tests/visual/i18n_audit.py --overflow`): ru/tg/en × 320/390/768/1366 × all pages, admin pages and modals.
- `config.js` with `TAJ_API_BASE` / `TAJ_WS_BASE`; one API base for all scripts; red banner when a non-localhost page points to a localhost API (or an https page to an http API).
- Projects page: server-side search (`q`, `categoryId`, `budgetMin`, `budgetMax`, `sort`, `page`, `size`), “Show more” pagination, 300 ms debounce, filters in the URL hash, loading/empty/error states.
- Repository clean-up, `_headers` with security headers (CSP in Report-Only), `.editorconfig`.
- Inline `on*="…"` handlers replaced by `data-on*` attributes and delegated listeners (`js/events.js`).

## Stage 9.2
VIP system (gold badge, user VIP card, admin VIP management) and messenger redesign inside the dashboard layout.

## Stage 9.1
Identity verification (blue badge): own application page, admin queue/review, protected document viewing.

## Stage 7
Hardening and UX fixes on top of Stage 6.

## Stage 6
UI/UX redesign, responsive layouts (320–1920 px), complete ru/tg/en localisation, visual test harness.

## Stage 5
Freelancer directory, public profiles, reviews summary, categories, own skills/portfolio, admin catalogue.

## Stage 4
Reports (complaints) and admin moderation screens.

## Stage 3
Frontend ↔ backend integration fixes, real-time WebSocket chat (single STOMP connection).

## Category 3 / Frontend v6
Changed-fields-only profile updates, full admin filters, shared token refresh, category tree support.

## Frontend v4 and earlier
Initial SPA adapted to Backend v2: projects, proposals, contracts, chat, notifications.
