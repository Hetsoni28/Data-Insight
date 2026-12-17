<div align="center">

<img src=".github/assets/readme/hero.svg" alt="Data Insight — from raw spreadsheets to clear decisions" width="100%">

<br>
<br>

<a href="#what-it-does">What it does</a>&nbsp;&nbsp;·&nbsp;&nbsp;<a href="#how-it-works">How it works</a>&nbsp;&nbsp;·&nbsp;&nbsp;<a href="#architecture">Architecture</a>&nbsp;&nbsp;·&nbsp;&nbsp;<a href="#roles">Roles</a>&nbsp;&nbsp;·&nbsp;&nbsp;<a href="#getting-started">Getting started</a>&nbsp;&nbsp;·&nbsp;&nbsp;<a href="#security">Security</a>

</div>

<br>

## What it does

Data Insight is an analytics platform for many companies at once. You run the platform as its owner. Each company you bring on gets its own workspace, team and data. Inside a company, people upload spreadsheets, ask questions about them in plain English, build dashboards and send reports. Each person only gets the access their role allows.

<table>
<tr>
<td width="50%" valign="top">

**Data**

- Upload CSV, Excel (`.xlsx`, `.xls`), JSON, TSV and Parquet files. Large files upload in parts.
- Each file is profiled on arrival: column types, missing values, duplicates and a quality score.
- Clean, filter and export data, and set alerts on values.
- Share a dataset with a public link that you can turn off at any time.

</td>
<td width="50%" valign="top">

**AI Copilot**

- Ask about a dataset in plain English and get answers with charts.
- Runs on Groq or Google Gemini. The owner picks the provider and sees the token use of each company.
- AI Excel builds a formatted workbook from a dataset, with formulas, charts and a written summary.
- Trend forecasts with a confidence range.

</td>
</tr>
<tr>
<td width="50%" valign="top">

**Dashboards and reports**

- Drag-and-drop dashboard builder, with charts drawn by ECharts.
- AI writes reports from a dataset. Each one is reviewed and approved before it goes out, and every step is kept in its history.
- Reports come as PDF, Excel or both, also export to CSV or JSON, and can be emailed on a schedule.
- Live updates over WebSockets, so the whole team sees changes at once.

</td>
<td width="50%" valign="top">

**Teams**

- Five built-in roles, plus custom roles that switch permissions off.
- Invitations by email, and workspaces inside each company.
- Notifications for each person, and announcements for the whole company.
- API keys for scripts and integrations, each with its own rate limit.

</td>
</tr>
<tr>
<td width="50%" valign="top">

**Owner console**

- Companies, users, plans and invoices, with Stripe for payments.
- Storage per company, nightly backups, restore and download.
- Move a company to its own PostgreSQL database, and back again.
- Feature flags, AI providers, system health, audit log and access requests.

</td>
<td width="50%" valign="top">

**Excel add-in**

- A task pane inside Microsoft Excel that is linked to a dataset.
- Chat about the open workbook, or run quick actions: data quality scan, auto-clean, charts, formulas, anomalies, forecasts.
- Write a full report from the workbook's real numbers.

</td>
</tr>
</table>

## How it works

<img src=".github/assets/readme/how-it-works.svg" alt="Upload, profile and clean, ask, build, share" width="100%">

1. **Upload.** Large files are sent in parts. A background job reads the file, so even very large files don't slow the website down.
2. **Profile and clean.** Column types, gaps, duplicates and outliers are measured and turned into a quality score. Cleaning steps are shown, never hidden.
3. **Ask.** The Copilot works from the dataset's profile and a sample of its rows. Charts and totals come from queries on the data itself, not from the model's memory.
4. **Build.** Answers become charts, charts become dashboards, and dashboards can be shared.
5. **Share.** Reports are reviewed and approved, then downloaded, shared by link or emailed on a schedule.

## Architecture

<img src=".github/assets/readme/architecture.svg" alt="Clients talk to the FastAPI API, which uses PostgreSQL, file storage, Redis, Celery and the AI models" width="100%">

**One database, or one each.** By default every company lives in a shared PostgreSQL database. Every row carries a `tenant_id`, and every query filters on it. When a company needs more separation, the owner moves its content to a database of its own. The worker backs up the data, copies it, counts the rows on both sides and only then switches over. Accounts, billing, sessions and audit logs always stay in the shared database. The rules for developers are in [`backend/README.md`](backend/README.md#company-data).

**Backups.** Celery beat starts a backup of every company at 02:00 UTC. It contains all content rows and files, and is kept for 30 days by default. The owner can also start, download, restore or delete backups by hand. Backups sit in a private bucket of the same storage account. That protects against deleted or damaged data, but not against losing the storage account itself.

**Background work.** Anything slow runs in a Celery worker, with Redis as its queue: reading files, building reports, sending email, AI jobs and backups. The API stays fast, and jobs are retried when they fail.

## Roles

| Role | What they can do |
|:--|:--|
| **Platform owner** | Runs the platform: companies, billing, AI providers, storage, backups and security. Can sign in as a customer to help them: a reason is required, it lasts one hour, the customer is notified and it is logged. |
| **Organization admin** | Everything inside their company, including team, roles and settings. |
| **Manager** | Uploads and analyses data, builds dashboards, publishes and schedules reports, invites analysts and viewers. |
| **Analyst** | Uploads and analyses data, builds dashboards and reports, deletes only their own work. |
| **Viewer** | Views and downloads datasets and reports, and asks the Copilot questions. |

A **custom role** starts from manager, analyst or viewer and switches permissions off. It can never allow more than the role it is based on. The server checks permissions on every request; the interface only hides what you can't use.

## Built with

| | |
|:--|:--|
| **Web app** | Next.js 16, React 19, TypeScript, Tailwind CSS 4, TanStack Query and Table, Zustand, ECharts, Framer Motion |
| **API** | Python 3.12, FastAPI, async SQLAlchemy 2, Pydantic v2, Alembic |
| **Data** | PostgreSQL (Supabase), Supabase Storage, Polars, DuckDB, pandas, scikit-learn |
| **Jobs** | Celery worker and beat, Redis |
| **AI** | Groq, Google Gemini |
| **Documents** | OpenPyXL and XlsxWriter for Excel, WeasyPrint for PDF |
| **Excel add-in** | Office.js, React, Webpack |
| **Checks** | pytest, ESLint, TypeScript, GitHub Actions |

## Getting started

**You need** Node.js 20 or newer, Python 3.12, Docker Desktop (for Redis) and a PostgreSQL database. A free Supabase project gives you both the database and file storage.

**1. Get the code and settings**

```bash
git clone https://github.com/Hetsoni28/Data-Insight.git
cd Data-Insight
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
```

Fill in `backend/.env`. These are the settings that matter most:

| Setting | What it is for |
|:--|:--|
| `DATABASE_URL` | Your PostgreSQL database, as `postgresql+asyncpg://…` |
| `SECRET_KEY` | Signs sign-in tokens. A long random string. |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | File storage |
| `REDIS_URL` | `redis://localhost:6379/0` when you run Redis in Docker |
| `GROQ_API_KEY` or `GEMINI_API_KEY` | The AI Copilot. `DEFAULT_AI_PROVIDER` picks which one is used. |
| `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD` | Sign-in codes, invitations and report emails |
| `OWNER_EMAIL`, `OWNER_PASSWORD` | The first owner account (step 2) |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Optional. Payments. |

**2. Install, create the tables and the owner account**

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate          # macOS or Linux: source .venv/bin/activate
pip install -r requirements.txt
alembic upgrade head
python scripts/seed_owner.py
cd ../frontend
npm install
```

On Windows, run `$env:PYTHONPATH="."` in the `backend` folder before `seed_owner.py`.

**3. Run it**

On Windows, `start_everything.bat` starts Redis, the API, the worker, the scheduler and the website, each in its own window. To start them by hand instead:

```bash
docker compose up -d redis
cd backend  && uvicorn app.main:app --reload                       # API
cd backend  && celery -A app.worker.celery_app worker -P threads   # background jobs
cd backend  && celery -A app.worker.celery_app beat                # schedules and backups
cd frontend && npm run dev                                         # website
```

You can also run everything with `docker compose up --build`. The backend container runs `alembic upgrade head` each time it starts.

| | |
|:--|:--|
| Website | http://localhost:3000 |
| API | http://localhost:8000 |
| API reference | http://localhost:8000/docs (only when `APP_ENV=development`) |
| Celery monitor | http://localhost:5555 (Docker only) |

> [!TIP]
> In development mode, pages are built the first time you open them, so the first visit is slow. For a fast local copy, run `frontend/start_fast.bat`. It builds every page once.

**4. Run the checks**

```bash
cd backend  && pytest                       # unit, API and integration tests
cd frontend && npm run lint && npx tsc --noEmit
```

The tests use SQLite and never touch the database in your `.env`. GitHub Actions runs the same checks on every push.

## Project layout

```text
.
├── frontend/            Next.js web app            → frontend/README.md
│   └── src/app/         public site, owner console and one area per role
├── backend/             FastAPI API and workers    → backend/README.md
│   ├── app/api/v1/      HTTP routes
│   ├── app/services/    business logic
│   ├── app/models/      database tables
│   ├── app/worker/      Celery jobs and schedules
│   └── tests/           unit, API and integration tests
├── excel-addin/         Microsoft Excel add-in     → excel-addin/README.md
├── docs/                product specification
├── docker-compose.yml
└── start_everything.bat
```

## Security

- **Sign-in.** Passwords are hashed with bcrypt. Two-step sign-in works with any authenticator app. Every sign-in is a session that the user can see and end. Sign-in, MFA and API traffic are rate limited.
- **Separation.** Every query is limited to the user's company, or runs on that company's own database. Notifications, files and backups are kept apart in the same way.
- **Permissions.** Checked on the server for every action. Custom roles can only take permissions away.
- **API keys.** Shown once and stored only as a SHA-256 hash. Each key has its own rate limit and can be revoked.
- **Support access.** The owner must give a reason, and access ends after one hour. The customer gets a notification, every action is logged, and passwords, MFA and account settings cannot be changed.
- **Audit log.** Important actions are recorded with who did them, when and from where.

Found a security problem? Please report it privately to the maintainers. Do not open a public issue.

## Documentation

- [`SETUP.md`](SETUP.md): Docker setup and common errors
- [`frontend/README.md`](frontend/README.md), [`backend/README.md`](backend/README.md), [`excel-addin/README.md`](excel-addin/README.md): one guide for each part
- [`docs/`](docs): the product specification
- `http://localhost:8000/docs`: the live API reference

## License

Proprietary. Copyright © 2026 Data Insight. All rights reserved. You may not copy, share or use this code without written permission.

<br>

<div align="center">
<a href="https://www.hntech.in/"><img src=".github/assets/readme/hn-tech.svg" alt="Designed and developed by HN Tech" width="100%"></a>
</div>
