# TajFreelance Frontend

Стильный MVP фронтенда TajFreelance — фриланс-платформы для Таджикистана.

## Брендинг
- Логотип Taj Freelance добавлен в `assets/logo.png`.
- Отдельный знак TF добавлен в `assets/mark.png` и используется в шапке.
- Иконка сайта: `assets/favicon.png`.
- Основная визуальная система: глубокий navy, синий, cyan, фиолетовый и золотой акцент.
- Обновлены шапка, hero-блок, кнопки, теги, поля, фоновые эффекты и footer.

## Запуск
Откройте `index.html` через локальный веб-сервер (рекомендуется), например VS Code Live Server.

API base в `js/app.js` пока указан как `http://localhost:8080/api/v1`.


Brand assets: `assets/logo.png` is the complete Taj Freelance logo and is used in the header, hero and footer. `assets/mark.png` and `assets/favicon.png` also contain the complete logo as requested.


## Backend integration (v1.1)

This frontend is wired to the TajFreelance Spring Boot backend at:

`http://localhost:8080/api/v1`

Implemented API calls:
- `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`
- `GET /categories`
- `GET /projects`, `GET /projects/{id}`
- `POST /projects` (CLIENT)
- `POST /projects/{id}/proposals` (FREELANCER)
- `GET /users/me`, `PUT /users/me`
- `GET /contracts`, `POST /contracts/{id}/complete`
- `GET /conversations`, `GET /conversations/{id}/messages`, `POST /conversations/{id}/messages`
- `GET /notifications`

JWT access/refresh tokens are stored in browser storage for this MVP; a 401 automatically attempts `/auth/refresh`. For production, move tokens to an HttpOnly/Secure/SameSite cookie flow.

### Run

1. Start the Spring Boot backend on port `8080`.
2. Serve this frontend directory with any static HTTP server (do not open `index.html` with `file://`).
3. Open the frontend in the browser.

### Production API address

All backend URLs come from `config.js` (loaded first by `index.html`):

```js
window.TAJ_API_BASE = 'https://api.example.tj/api/v1'; // REST, must be https in production
window.TAJ_WS_BASE  = 'wss://api.example.tj/ws-chat';  // optional; derived from TAJ_API_BASE when empty
```

Empty values mean local development (`http://localhost:8080/api/v1`). If the page is opened from a non-localhost host while the API still points to localhost (or an https page uses an http API), the app shows a red configuration banner. Replace `config.js` per environment at deploy time (e.g. a Netlify build step) instead of editing `js/app.js`.

### Important backend limitation

Backend v1.1 does not expose a public `GET /users` / freelancer-search endpoint or a `GET /proposals/my` endpoint. The frontend therefore does not invent those routes. The "Фрилансеры" page shows the authenticated user's profile, and the "Отклики" dashboard page is ready for a future personal-proposals endpoint.

### Chat attachments
Files are uploaded to the backend and referenced by an opaque storage key. The browser opens attachments through an authenticated backend endpoint; MinIO is not publicly readable.

## Auth hardening compatibility (v3.2)

Adapted to the hardened backend auth module:
- `POST /auth/register` may answer `202` without tokens (enumeration-safe mode); the frontend then signs in with the same credentials. Legacy `201` + tokens still works.
- `POST /auth/logout` is called on logout (revokes the session server-side immediately); `POST /auth/logout-all` in Settings.
- `POST /auth/change-password` in Settings; the returned fresh tokens replace the old ones.
- Forgot / reset password pages: `#forgot-password`, `#reset-password`.
- Email verification page `#verify-email`, resend email, phone OTP (`/auth/resend-phone-verification`, `/auth/verify-phone`), banner from `GET /auth/verification-status`.
- `429` shows a "too many attempts" message (uses `Retry-After`); a rejected refresh token signs the user out ("session ended").

### Email link configuration (backend env)
Both link styles are supported:
- Path style (needs SPA fallback; `_redirects` included for Netlify): defaults `/verify-email`, `/reset-password`.
- Hash style for any static host: `EMAIL_VERIFICATION_PATH=/#verify-email`, `PASSWORD_RESET_PATH=/#reset-password`, `FRONTEND_URL=<frontend origin>`.
The one-time token is removed from the address bar immediately.

## Backend v2 compatibility (frontend v4)

Re-checked against every controller of the current backend. New screens (code in `js/features.js`):

| Feature | Backend API |
|---|---|
| Skills picker in the profile (catalog only, ≤20) | `GET /skills` (paginated), `PUT /users/me` with `skillIds` |
| Profile photo upload / delete (PNG/JPEG/WebP ≤5 MB) | `POST /users/me/avatar` (multipart `file`), `DELETE /users/me/avatar`; relative avatar URLs resolved to the backend origin |
| Public profile page `#user-{id}` | `GET /users/{id}` |
| Client "My projects", edit, cancel | `GET /projects/mine`, `PATCH /projects/{id}`, `POST /projects/{id}/cancel` |
| Deal page `#contract-{id}`: freelancer submits work (text, links, files); client accepts or requests changes; file download | `GET /contracts/{id}`, `GET/POST /contracts/{id}/submissions`, `.../{sid}/accept`, `.../{sid}/request-changes`, `.../{sid}/attachments/{aid}` |
| Reports on projects and profiles | `POST /reports` |
| Admin panel (`#admin`, role ADMIN): overview, user search with all filters + sort + pages, user card with activity and status history, block/unblock with reason, skill catalog, reports, deal cancellation | `GET /admin/overview`, `GET /admin/users`, `GET /admin/users/{id}`, `GET /admin/users/{id}/status-history`, `PATCH /admin/users/{id}/status`, `GET/POST/PATCH /admin/skills`, `GET /admin/reports`, `PATCH /admin/reports/{id}/status`, `POST /admin/contracts/{id}/cancel` |

Behavior fixes:
- Project status is `CREATED` (not `OPEN`); proposal/edit/cancel buttons only show for open projects and the right role.
- "Complete deal" no longer calls `/contracts/{id}/complete` blindly: completion goes through accepting a submitted work version (that is what the backend requires).
- Proposals show the freelancer's real name with a link to the profile.
- Category filter understands nested categories.
- Contracts/notifications refresh when the dashboard pages are opened.

## Frontend v6 / Category 3 (2026-11-02)

Полная матрица API: **docs/API_MAPPING.md**. История этапов: **CHANGELOG.md**.

- Профиль отправляет только изменённые поля; очистка bio/city и skills работает, системные поля не отправляются.
- Каталог не обрезается после 500 навыков; существующие неактивные навыки сохраняются при изменении других полей; сбой каталога не очищает навыки.
- Фото проверяется до отправки: непустой PNG/JPEG/WebP ≤5 MiB, 16–4096 px по каждой стороне; версия ссылки сохраняется.
- Админка дополнена всеми фильтрами, карточкой пользователя, историей статусов, причиной изменения и управлением навыками.
- Параллельные 401 используют одну операцию refresh; защищённые скачивания обновляют токен; имена файлов с апострофом безопасны.
- Категории действительно приходят деревом (`children`); иерархия сохранена, дочерние категории доступны при создании проекта.
- Необходимые исправления бэкенда уже включены в Backend Stage 9.

Предыдущие разделы README описывают историю, а не результаты этого аудита. Публичный поиск фрилансеров и список собственных откликов отсутствуют в Backend Category 3; фронтенд не выдумывает эти API.


