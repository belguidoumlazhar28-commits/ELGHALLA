# ELGHALLA CMMS: architecture, deployment, and operation

## Architecture and delivery status

The raw `reports.payload` JSON and public `GET /reports/:id` endpoint remain
the compatibility boundary for archived reports and QR links. Normalized
records are stored beside the original payload; the archive is not rewritten.

| Stage | Delivered scope |
| --- | --- |
| 1. Data foundation | D1 schema, legacy backfill, validation, normalized assets/faults/tasks, optional downtime/timestamps, audit entries, QR compatibility. |
| 2. Analytics API | Protected, paginated report search and weekly/monthly/yearly reliability metrics, trends, recurring-failure groups, solution-reuse signals, and source links. |
| 3. Executive dashboard | `analytics.html`, bearer-token role separation, line comparisons, report drill-down/CSV export, manager review queue, and operating-hours entry. |
| 4. Verified assistant | Local similarity retrieval and period summaries limited to manager-verified completed cases, with links and evidence confidence. No external model or automatic training is used. |

The relational model includes:

- `report_metadata`: reporter separated from the fixed `B.BENSBAA` manager.
- `assets`: stable codes and typed line/machine/component identities.
- `cause_codes`: controlled fault-cause vocabulary.
- `report_line_checks`, `fault_events`, `report_tasks`: searchable work facts,
  executors, action, normalized final status, event/repair times, optional
  integer downtime, and manager verification.
- `asset_operating_periods`: reserved for future integration with a trustworthy operating-hours source; no manual entry is required.
- `audit_log`: public report creation, legacy backfills, and case verification.

### Endpoints

| Endpoint | Access | Purpose |
| --- | --- | --- |
| `GET /health` | Public | Worker health. |
| `POST /reports`, `GET /reports/:id` | Public, rate-limited writes | Compatible report creation and QR/archive reads. |
| `GET /api/reports` | `ADMIN_TOKEN` or `MANAGER_TOKEN` | Date/line/cause/status filters and pagination; includes links to original reports. |
| `GET /api/analytics/overview?period=week\|month\|year` | Admin | Period comparison, MTTR/median/P90, downtime, causes, lines, recurring cases, trend, and solution-reuse signals. |
| `GET /api/analytics/assets` | Admin | Active assets for the dashboard. |
| `GET /api/assistant/summary?period=week\|month\|year` | Admin | Rule-based period summary with verified-case citations. |
| `POST /api/assistant/diagnose` | Admin | Similarity search against verified, completed cases only. |
| `GET /api/manager/fault-events/pending` | Manager | Queue of complete cases eligible for review. |
| `POST /api/manager/fault-verification` | Manager | Verify/unverify a case; writes an audit event. |

MTTR is the average elapsed minutes between repair start and repair completion
for events with both timestamps. Median and P90 use that same eligible set.
Downtime totals include only events whose duration is known. MTBF and availability are explicit `null` unless a trustworthy integrated
source provides complete scheduled/operating-hour coverage for the affected
assets. No one needs to enter those hours manually. Missing hours are never
interpreted as zero.

Solution signals describe reuse of an action for the same asset/cause and the
associated completion ratio. They are a review signal, not causal proof of a
solution's effectiveness. The assistant's similarity score is a lexical
match-confidence estimate, not a calibrated probability. It cites reports and
never learns from unverified submissions.

## Database deployment

### Existing D1 database

1. Make and verify a D1 backup/export before applying SQL.
2. Run `migration_add_report_ref.sql` once only if the database does not
   already have the `reports.ref` column and unique index.
3. Apply the foundation/backfill migration:

```powershell
npx wrangler d1 execute elghalla-reports --remote --file=.\migrations\0002_analytics_foundation.sql
```

4. Apply the asset-identity upgrade. It is repeatable and repairs typed
   machine/task links if an earlier version of Stage 1 was already applied:

```powershell
npx wrangler d1 execute elghalla-reports --remote --file=.\migrations\0003_asset_identity_backfill.sql
```

Do not run `schema.sql` over an existing production database as a substitute
for these migrations. The migrations preserve `reports.payload`.

### New D1 database

Run the fresh-install schema once:

```powershell
npx wrangler d1 execute elghalla-reports --remote --file=.\schema.sql
```

`schema.sql` creates the current tables and records the foundation migration
versions. Do not run the existing-database backfill migrations on a fresh,
empty database.

## Worker configuration and secrets

1. Bind the D1 database to the Worker as `DB`.
2. Set the exact Pages origin as `ALLOWED_ORIGIN`, for example
   `https://belguidoumlazhar28-commits.github.io`.
3. Set `REPORT_VIEWER_URL` to the published report page, for example
   `https://belguidoumlazhar28-commits.github.io/ELGHALLA/`. This controls
   dashboard drill-down links.
4. Configure two different Cloudflare Worker secrets, each a random value of
   at least 32 characters. Wrangler prompts for the value; do not put it in a
   source file or command history:

```powershell
npx wrangler secret put ADMIN_TOKEN
npx wrangler secret put MANAGER_TOKEN
```

`ADMIN_TOKEN` grants read/analysis access. `MANAGER_TOKEN` grants that access
plus case verification. These are shared role
secrets, not per-user accounts; audit entries record the role action, not an
individual employee identity. Use separate, access-controlled secrets and
rotate them if exposed.

Deploy `worker.js` only after the database schema is ready. Verify
`https://YOUR-WORKER.workers.dev/health` returns `{"ok":true}`. Publish
`index.html`, `analytics.html`, `api-config.js`, and `logo_elghalla.png` to the
Pages site. The analytics page keeps entered tokens in page memory only; they
are not written to local storage.

## Stage 1–4 tests

Run from the workspace root:

```powershell
python -m unittest discover -s tests -p "test_*.py"
deno test --allow-read=. tests\worker_test.js
deno check worker.js tests\worker_test.js
```

Tests cover fresh and legacy schemas, repeatable migrations, typed asset
backfill, raw-payload preservation, duration/status normalization, protected
routes, pagination, manager-only writes, auditing, and verified-case-only
retrieval. Open `analytics.html` and confirm the API URL is configured before
entering the appropriate role secret.

Useful post-deployment checks in the D1 console:

```sql
SELECT version, applied_at FROM schema_migrations ORDER BY version;

SELECT report_id, reported_by, source_schema_version
FROM report_metadata ORDER BY created_at DESC LIMIT 10;

SELECT report_id, asset_id, asset_label, cause_code, downtime_minutes,
       executor, stopped_at, restored_at, final_status, verified_by_manager
FROM fault_events ORDER BY created_at DESC LIMIT 20;

SELECT action, entity_type, entity_id, created_at
FROM audit_log ORDER BY created_at DESC LIMIT 20;
```

Also open a QR link created before deployment and confirm it still loads via
`GET /reports/:id`.

## Security and governance

- Anyone holding a report QR link can read that report. Do not put information
  in it that should be private to link holders.
- CORS allows only `ALLOWED_ORIGIN`; protected API routes require a bearer
  secret and return no data when the secrets are missing.
- Keep secrets out of `api-config.js`, browser storage, source control, and
  screenshots. The dashboard transmits them only in the HTTPS Authorization
  header.
- The dashboard compares lines/assets and system metrics, not individual
  technician performance.
- Legacy and public cases begin unverified. Only completed cases with a
  description and recorded action can be approved for retrieval.
- Back up D1 before migrations and keep a tested recovery procedure.
