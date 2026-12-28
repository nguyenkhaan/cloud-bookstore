# Cloud Bookstore Production Deployment Guide

This guide covers deploying Cloud Bookstore across Neon PostgreSQL, Upstash Redis (REST), Resend HTTPS email, Cloudinary, Render (Docker backend), and Vercel (React SPA frontend).
Use Singapore (`ap-southeast-1` / `singapore`) across Neon, Upstash, and Render to keep database and cache round-trips fast.

---

## 1. Architecture Overview

| Component | Provider | Configuration Notes |
| :--- | :--- | :--- |
| PostgreSQL | Neon (`aws-ap-southeast-1`) | Enable `SslMode=Require`; use non-pooler endpoint when running manual migrations |
| Redis | Upstash (`ap-southeast-1`) | Backend calls the HTTP REST API (`UpstashRedis__RestUrl` and `UpstashRedis__RestToken`), not TCP `rediss://` |
| Email | Resend HTTPS (`443`) | Set `Email__Provider=Resend` because Render Free blocks outbound SMTP ports `25`, `465`, and `587` |
| Image Storage | Cloudinary | Signed direct uploads configured via `Cloudinary__*` environment variables |
| Backend API | Render Web Service (`runtime: docker`, `singapore`) | Uses [Dockerfile](../../Dockerfile) and [render.yaml](../../render.yaml) |
| Frontend SPA | Vercel (`app/frontend`) | Uses [vercel.json](../../app/frontend/vercel.json) with `dist_build` output and `/api` proxy rewrite |

---

## 2. Why Resend Replaces MailKit SMTP in Production

Local development uses Mailpit over SMTP (`Email__Provider=Smtp`).
Render Free web services block outbound SMTP connections on ports `25`, `465`, and `587`, which causes MailKit SMTP delivery to time out.
Production sets `Email__Provider=Resend` so `EmailService` delivers verification, employee onboarding, and password-reset emails over HTTPS (`https://api.resend.com/emails`).

Required email environment variables on Render:
- `Email__Provider=Resend`
- `Email__FromAddress=no-reply@<verified-resend-domain>`
- `Email__FromName=Cloud Bookstore`
- `Email__ResendApiKey=<resend-api-key>`
- `Email__FrontendBaseUrl=https://<your-frontend-domain>`

---

## 3. Render Backend Setup (`render.yaml`)

1. Ensure the latest [Dockerfile](../../Dockerfile), [.dockerignore](../../.dockerignore), [appsettings.Production.json](../../app/backend/appsettings.Production.json), and [render.yaml](../../render.yaml) are pushed to `master`.
2. Create the Render Docker Web Service in `singapore` pointing to the repository root with `dockerfilePath: ./Dockerfile`.
3. Provide the remaining secrets (`sync: false`) in Render:
   - `ConnectionStrings__DefaultConnection`: Neon PostgreSQL connection string with `SslMode=Require`.
   - `UpstashRedis__RestUrl` and `UpstashRedis__RestToken`: From Upstash Console -> REST API (not the `rediss://` URI).
   - `Email__FromAddress`, `Email__ResendApiKey`, `Email__FrontendBaseUrl`.
   - `Cloudinary__CloudName`, `Cloudinary__ApiKey`, `Cloudinary__ApiSecret`.
   - `AuthCookies__AllowedOrigins__0`: Exact frontend origin (`https://<your-frontend-domain>`).
   - `PayOS__ClientId`, `PayOS__ApiKey`, `PayOS__ChecksumKey`, `PayOS__WebhookUrl`, `PayOS__ReturnUrl`, `PayOS__CancelUrl`.
4. `Database__AutoMigrate=true` and `Database__AutoSeed=true` apply pending EF Core migrations and seed initial roles/data when the database is empty.
5. Health check path is `/api/health/liveness` (liveness does not fail if Redis is temporarily cold); check `/api/health/readiness` to verify Upstash Redis connectivity.

---

## 4. Vercel Frontend Setup (`app/frontend/vercel.json`)

Authentication uses `HttpOnly` cookies plus the `X-CSRF-Token` header.
If the frontend and backend sit on different root domains (`*.vercel.app` and `*.onrender.com`), some browsers block cross-site cookies.
To keep browser requests same-origin, add an `/api` rewrite rule before the SPA fallback inside `app/frontend/vercel.json` once the Render URL is known:

```json
{
  "rewrites": [
    {
      "source": "/api/:path*",
      "destination": "https://<your-render-service>.onrender.com/api/:path*"
    },
    {
      "source": "/(.*)",
      "destination": "/index.html"
    }
  ]
}
```

Leave `VITE_BASE_URL` empty when using the Vercel `/api/:path*` rewrite so the browser sends requests to `/api` on the Vercel origin.
Check **Deployment Protection** (`ssoProtection`) in Vercel Project Settings if team-external users need access to preview URLs.

---

## 5. Safe Operations for AI Agents

- Require explicit user confirmation before pushing commits to `master`, running database migrations/seeds against production, or editing environment variables on Render or Vercel.
- On Render, always pass `replace: false` when calling `update_environment_variables` so unrelated keys are preserved.
- On Vercel, when updating a `sensitive` environment variable via `edit_project_env`, send only `{ "value": "..." }` in `requestBody`.
- Never commit `.env`, `.env.local`, `appsettings.json`, or `appsettings.Development.json` secrets to Git.
