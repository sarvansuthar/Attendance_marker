# Campus Attendance

Full-stack attendance portals built with Next.js App Router, TypeScript, Tailwind CSS, Prisma, and PostgreSQL.

## Architecture

- Next.js route handlers provide the API and same-origin browser UI.
- `User` records use an `ADMIN` or `STUDENT` role; student/admin profile records hold role-specific data.
- Passwords are bcrypt-hashed. A 150-day signed session is held in an HTTP-only, same-site cookie.
- Students use the Forgot password flow for first-time setup and recovery. An eight-digit code expires after ten minutes, is stored as a keyed hash, and is consumed once. Reset requests and attempts are rate-limited. A password change invalidates existing sessions.
- Admin routes check the current database user and role. Student IDs are derived from that authenticated user, never from request data.
- A QR endpoint issues a deterministic HMAC-signed token for the current 30-second time slot. Signed-in students record attendance directly; a token hash is persisted only when a signed-out student starts a claim. Refreshing the QR does not create database rows. Tokens from previous slots cannot start new claims.
- A scan first validates the QR on the server. If the student is signed out, the server stores a two-minute, browser-bound pending claim and sets its opaque credential in an HTTP-only cookie. Login redirects to claim completion without carrying the QR token through the login URL.
- Claim completion verifies the browser binding, authenticated student, enrollment, session state, and expiry in a database transaction. A unique `(sessionId, studentId)` constraint prevents duplicate attendance.
- Administrators create numbered classes within each course, then start or reopen attendance for a class. Earlier check-ins remain attached to that class; reopening invalidates the previous attendance window's QR codes and pending claims. A class does not count toward attendance percentages until it has been started.
- Attendance endpoints use database-backed rate-limit buckets.
- Admin attendance can be exported as CSV or `.xlsx`. Student and course records are managed from the admin portal.

## Local setup

Requirements: Node.js 18.18 or newer, npm, and a PostgreSQL database. Use a separate database for development and production.

1. From this directory install dependencies:

   ```sh
   npm install
   ```

2. Copy `.env.example` to `.env`. Set `DATABASE_URL` to the PostgreSQL runtime connection and `DIRECT_URL` to a direct or session-pooler connection for migrations. Set `APP_URL`, `ADMIN_EMAIL`, and a strong `ADMIN_PASSWORD` (at least 12 characters). Generate independent secrets for `SESSION_SECRET`, `QR_SIGNING_SECRET`, and `RESET_OTP_SECRET`, each at least 32 characters. URL-encode reserved characters in database passwords.

   For student password setup, choose a delivery provider. For Gmail, set `RESET_EMAIL_PROVIDER=gmail`, `GMAIL_USER` to the Gmail address, and `GMAIL_APP_PASSWORD` to its Google App Password. The account needs two-step verification and must be eligible for App Passwords. For Resend, set `RESET_EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, and `RESET_EMAIL_FROM` to a sender on a verified domain. Configure the chosen settings on the hosting provider as well. Without them password recovery returns an unavailable message. Students have an unknown random initial password and must use Forgot password to set their own. This flow only resets student accounts. Check server logs and the provider's delivery logs when an email does not arrive; the response does not reveal whether an account exists. Hosting environments must permit outbound SMTP to Gmail port 465.

3. Generate the Prisma client, apply migrations, and create the administrator account:

   ```sh
   npm run db:generate
   npm run db:deploy
   npm run db:seed
   ```

   Deploy the migration only to the intended database. The seed creates or updates the administrator account, including its password; it does not create sample students, courses, sessions, or attendance.

4. Start Next.js:

   ```sh
   npm run dev
   ```

   Visit `http://localhost:3000/login`. Administrators add students by name and email and enroll them in courses in the portal. Student imports accept CSV or XLSX files with `name` and `email` columns.

For Supabase, use the transaction-pooler URI (port `6543`, with `pgbouncer=true`) for `DATABASE_URL` and the session-pooler URI (port `5432`) for `DIRECT_URL`. Never commit `.env` or share the connection URIs. The active schema and migration history are in `prisma/postgres/`; the older SQLite migration history under `prisma/migrations/` is not used by the npm database commands. Use `npm run db:migrate` to create development migrations against a disposable development database; use `npm run db:deploy` to apply committed migrations.

## Attendance tests

Create a disposable local PostgreSQL database whose name starts with `campus_attendance_test`, generate the Prisma client, and apply the existing migrations to that database. Set both `DATABASE_URL` and `DIRECT_URL` to its connection URL when running `npm run db:deploy`. Then run:

```sh
ATTENDANCE_TEST_DATABASE_URL='postgresql://USER:PASSWORD@localhost:5432/campus_attendance_test' npm run test:attendance
```

The tests use local test fixtures and check concurrent scans, duplicate prevention, session closure, enrollment removal, and pending claims. The test command refuses non-local databases. Do not use a production database.

## API overview

| Endpoint | Access | Purpose |
| --- | --- | --- |
| `POST /api/auth/login` | Public, rate-limited | Sign in |
| `POST /api/auth/logout` | Any | Clear session cookie |
| `GET /api/auth/me` | Signed in | Return current account |
| `GET,POST /api/admin/students` | Admin | List/create students |
| `PATCH,DELETE /api/admin/students/:id` | Admin | Update/delete student |
| `POST /api/admin/students/import` | Admin | Import students from CSV |
| `GET,POST /api/admin/courses` | Admin | List/create courses and enrollments |
| `PATCH,DELETE /api/admin/courses/:id` | Admin | Update/delete course |
| `GET,POST /api/sessions` | Admin | List or create numbered classes for a course |
| `POST /api/sessions/start` | Admin | Start or reopen attendance for a class (`{ "sessionId": "..." }`) |
| `POST /api/sessions/end` | Admin | End a session (`{ "sessionId": "..." }`) |
| `GET /api/sessions/:id/qr` | Admin | Get the current scan URL and expiry |
| `POST /api/attendance/claim` | Public or student, rate-limited | Validate QR and record attendance or create a pending claim |
| `POST /api/attendance/complete` | Student, rate-limited | Complete the browser-bound pending claim |
| `GET /api/student/attendance` | Student | Attendance percentage, courses, and history |
| `GET /api/admin/dashboard` | Admin | Dashboard counts and recent sessions |
| `GET /api/admin/attendance/:sessionId` | Admin | Session check-ins |
| `GET /api/admin/export/:sessionId?format=csv\|xlsx` | Admin | Export session attendance |

## Production notes

- Serve the app only over HTTPS in production; production auth and claim cookies are marked `Secure`.
- Use strong, independently generated secrets and restrict database credentials to this app.
- Set `APP_URL` to the canonical HTTPS origin used in QR links.
- Configure the trusted reverse proxy to overwrite `x-real-ip` / `x-forwarded-for`; rate limits use the client address provided by that proxy.
- Pending claims are browser-bound. Once a claim is bound to an authenticated student, a different student cannot complete or reuse it.

## Vercel with Supabase PostgreSQL

Vercel uses the PostgreSQL schema in `prisma/postgres/schema.prisma`; `vercel.json` generates its Prisma client, applies migrations, and seeds the administrator during the build.

1. In Vercel, set the project root to `frontend`.
2. Add these environment variables in the Vercel project settings:
   - `DATABASE_URL`: Supabase transaction-pooler connection string for runtime.
   - `DIRECT_URL`: Supabase direct or session-pooler connection string for migrations.
   - `APP_URL`: the deployed HTTPS origin, such as `https://your-project.vercel.app`.
   - `SESSION_SECRET`, `QR_SIGNING_SECRET`, `RESET_OTP_SECRET`, `RESET_EMAIL_PROVIDER`, the chosen email provider credentials, `ADMIN_EMAIL`, and `ADMIN_PASSWORD`.
3. Use separate Supabase databases for Preview and Production deployments. The configured build migrates the target database and seeds or updates the administrator from the environment variables.

The Supabase URL and publishable key are not used by this server-rendered app; Prisma connects directly to PostgreSQL. Do not commit `.env` or paste database credentials into source files.
