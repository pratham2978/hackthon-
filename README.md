# HackRadar (MERN Stack)

**A daily hackathon digest that finds what's open, ranks it for you, and reminds you before it closes — built on MongoDB, Express, React, and Node.js (plain JavaScript ESM).**

HackRadar checks Devpost, Unstop, and Devfolio every morning, keeps events near you and aligned with your topics, scores and summarizes them with an AI recommender, and delivers morning digests and deadline reminders over Discord, email, and WhatsApp.

---

## Tech Stack (MERN)

| Layer | Technology |
|---|---|
| **MongoDB** | Mongoose 8 ODM (`Event`, `EventSource`, `User`, `UserEvent`, `Score`, `BusyPeriod`, `ReminderSent`, `Send`, `Login`, `LoginToken`, `Place`, `Run`) |
| **Express** | Express 4 REST API (`server/src/app.js`, `server/src/routes/*`), cookie-based HMAC-SHA256 sessions, AES-256-GCM encryption at rest |
| **React** | React 19, Vite 6, React Router 7, SWR, `d3-force`, `lenis`, `canvas-confetti` (`client/src/*`) |
| **Node.js** | Node 20+ ESM server + Node.js daily pipeline (`server/src/pipeline/*`) with `robots-parser`, `nodemailer`, and `node-cron` |

---

## Features

- **Public Browsing & Search**: Browse open hackathons without an account (`/events`, `/events/:id`), filter by keyword, event kind, city, and Haversine travel radius, and generate pre-filled ChatGPT / Claude prompts.
- **Native MERN Authentication**:
  - Native **Email + Password** (`scrypt` password hashing, email verification & password reset when SMTP is configured)
  - **Email Magic Link** (one-time SHA-256 hashed tokens with per-email and per-IP rate limiting)
  - **Google OAuth** & **Discord OAuth** (optional via env vars)
  - **Sign out everywhere** (`sessionsValidAfter`) & full cascading account deletion (`DELETE /api/me` and one-click email unsubscribe)
- **Personalized Picks & Busy Dates**: Set home city, radius, format, priorities, topics, and channels (`/welcome`, `/settings`). Block busy date ranges so clashing in-person hackathons or submission deadlines are flagged and ranked lower.
- **Save → Register → Submit Flow & Calendars**: Track event statuses (`/my-events`), generate Google Calendar template links, and subscribe to a personal RFC 5545 ICS calendar feed (`/api/me/calendar.ics`).
- **Public Profiles & Leaderboard**: Claim a handle (`/u/:handle`) with a 52-week IST activity grid and `d3-force` interest graph, and compete on `/leaderboard` (points require a project URL for submissions/wins).
- **Admin Dashboard**: Owner analytics (`/admin`) with 30-day IST login charts, signup counts, channel adoption, and latest pipeline run status.
- **Node.js Daily Pipeline**: Polite `robots.txt`-checked scrapers (`devpost`, `unstop`, `devfolio`), cross-platform deduplication, place geocoding, Groq AI summarization & Fit Scoring, 7/3/1/0-day reminders, and Discord/Email/WhatsApp digests.

---

## Local Setup

### 1. Prerequisites
- **Node.js 20+** (tested on Node 22)
- **MongoDB** (local `mongod` or MongoDB Atlas URI)

### 2. Configure environment variables
Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Fill in at minimum:
- `MONGODB_URI` (e.g. `mongodb://127.0.0.1:27017/hackradar`)
- `SESSION_SECRET` (random hex/string)
- `ENCRYPTION_KEY` (32-byte base64 key, e.g. `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`)
- `CAL_FEED_SECRET` (random hex string)

Optional integrations:
- `GROQ_API_KEY` for AI summarization and Fit Score ranking
- `SMTP_USER` & `SMTP_APP_PASSWORD` for Gmail SMTP magic links, verification, and digest emails
- `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` for Google OAuth
- `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` / `DISCORD_WEBHOOK_URL` for Discord OAuth & shared digests
- `ENABLE_PIPELINE_CRON=true` to run the daily 04:47 IST (23:17 UTC) pipeline automatically inside Express

### 3. Install dependencies

```bash
npm install
npm --prefix server install
npm --prefix client install
```

### 4. Seed places & optional demo events

```bash
npm run seed
# Or force seeding sample open hackathons into an existing DB:
npm --prefix server run seed -- --demo
```

### 5. Run development servers

```bash
npm run dev
```

- **Frontend (Vite + React)**: http://localhost:5173 (proxies `/api/*` to Express)
- **Backend (Express + MongoDB)**: http://localhost:5000

### 6. Run the live scraper & digest pipeline

```bash
npm run pipeline
```

### 7. Build & run in production

```bash
npm run build
NODE_ENV=production npm start
```

Express automatically serves the built `client/dist` bundle alongside `/api/*`.

---

## Testing

Server & pipeline tests run against a throwaway local MongoDB database (`TEST_MONGODB_URI` or `mongodb://127.0.0.1:27017`):

```bash
npm test
```
