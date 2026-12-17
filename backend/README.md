<div align="center">

<img src="../.github/assets/readme/header-backend.svg" alt="Data Insight backend" width="100%">

</div>

<br>

The API behind the web app and the Excel add-in. It handles sign-in, companies and roles, datasets, the AI Copilot, reports and billing. Background jobs and nightly backups run in Celery. For an overview of the whole project, see the [main README](../README.md).

## Layout

```text
app/
├── main.py            creates the FastAPI app, middleware and routes
├── api/v1/            HTTP routes only: read the request, call a service, return the result
├── api/deps.py        who is signed in, their company and what they may do
├── services/          business logic
├── repositories/      data access shared by several services
├── models/            SQLAlchemy tables
├── schemas/           Pydantic request and response models
├── permissions/       roles and the permissions each role has
├── middleware/        finds the company and the database of every request
├── db/                sessions, routing between databases, migrations
├── core/              settings, security, errors, Excel generation
└── worker/            Celery app, jobs and schedules
tests/
├── unit/              single functions
├── api/               routes, with a test client
└── integration/       whole flows: sign-in, roles, companies, backups, support access
scripts/               one-off tools, such as seed_owner.py
```

## Run it

```bash
python -m venv .venv
.venv\Scripts\activate                    # macOS or Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env                      # then fill it in
alembic upgrade head
uvicorn app.main:app --reload
```

The API runs on http://localhost:8000. When `APP_ENV=development`, the API reference is at `/docs`.

Background jobs need Redis (`docker compose up -d redis` from the project folder) and two more processes:

```bash
celery -A app.worker.celery_app worker -P threads -Q celery,datasets,reports,emails,ai
celery -A app.worker.celery_app beat
```

| Job | What it does |
|:--|:--|
| `dataset_tasks` | Reads and profiles uploaded files |
| `ai_report_tasks`, `report_tasks`, `excel_tasks` | Writes reports and builds PDF and Excel files |
| `email_tasks` | Sends sign-in codes, invitations and reports |
| `schedule_tasks` | Every minute: sends reports that are due |
| `backup_tasks` | Every day at 02:00 UTC: backs up every company |
| `tenancy_tasks` | Moves a company to or from its own database |

Celery beat only schedules jobs; the worker runs them. Without beat, scheduled reports and backups never start.

## Tests

```bash
pytest                                   # everything
pytest tests/integration -q              # one folder
pytest -k support_access                 # by name
```

The tests run on SQLite with their own settings, so they never touch the database in your `.env`. They don't need Redis, email or storage either. When you fix a bug, add a test that fails without the fix.

## Company data

Every company's content (datasets, charts, dashboards, reports, chats and more) sits in the shared database, or in the company's own database if the owner moved it there. `app/db/content.py` lists these tables, and `app/db/router.py` sends each statement to the right database.

Things to keep in mind:

- **Filter on `tenant_id`.** Every query on company content must be limited to the current user's company, even when the company has its own database.
- **Don't mix the two kinds of table in one statement.** A join of `datasets` and `users` works on the shared database but fails for a company with its own database. Load the two separately instead.
- **Migrations.** New content tables and columns are created in dedicated databases automatically. A migration that renames, changes or removes a content column has to be run on every dedicated database by hand.
- **One commit, two databases.** A commit that touches both databases is not atomic. Write the content first and the shared record second, so a failure leaves nothing half-done that users can see.

## Permissions

`app/permissions/roles.py` is the only place that says what each role may do. Routes ask for a permission, not a role:

```python
@router.post("", summary="Create Share Link")
async def create_share_link(
    body: CreateShareLinkRequest,
    current_user: User = Depends(RequirePermission("DATASET_SHARE")),
    db: AsyncSession = Depends(get_db),
):
    ...
```

A custom role can only switch off permissions of the role it is based on. Add a new permission to `PERMISSION_CATALOG` only when an API route really checks it, because that list is what the role editor shows.

## Migrations

```bash
alembic revision --autogenerate -m "add report tags"
alembic upgrade head
```

Read the generated file before you run it. A new `NOT NULL` column needs a `server_default`, or the migration fails on tables that already have rows. Migrations live in `app/db/migrations/versions/`.

## Settings

All settings are read from `.env` by `app/core/config.py`. [`.env.example`](.env.example) lists them with short notes. Never commit `.env`.

<br>

<div align="center">
<a href="https://www.hntech.in/"><img src="../.github/assets/readme/hn-tech.svg" alt="Designed and developed by HN Tech" width="100%"></a>
</div>
