PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY NOT NULL,
  ref TEXT NOT NULL UNIQUE,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS write_rate_limits (
  ip_hash TEXT NOT NULL,
  window_hour INTEGER NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (ip_hash, window_hour)
);

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY NOT NULL,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS report_metadata (
  report_id TEXT PRIMARY KEY NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  reported_by TEXT,
  source_schema_version INTEGER NOT NULL DEFAULT 1 CHECK (source_schema_version > 0),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY NOT NULL,
  asset_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  asset_type TEXT NOT NULL CHECK (asset_type IN ('line', 'machine', 'component')),
  parent_asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cause_codes (
  code TEXT PRIMARY KEY NOT NULL,
  label_ar TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
);

INSERT OR IGNORE INTO cause_codes (code, label_ar) VALUES
  ('MECHANICAL', 'ميكانيكي'),
  ('ELECTRICAL', 'كهربائي'),
  ('AUTOMATION', 'تحكم وأتمتة'),
  ('PNEUMATIC', 'هوائي'),
  ('HYDRAULIC', 'هيدروليكي'),
  ('PROCESS', 'عملية إنتاج'),
  ('OTHER', 'أخرى');

CREATE TABLE IF NOT EXISTS report_line_checks (
  id TEXT PRIMARY KEY NOT NULL,
  report_id TEXT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  sequence_no INTEGER NOT NULL CHECK (sequence_no >= 0),
  asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
  asset_label TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'DESACTIVE', 'UNKNOWN')),
  observation TEXT NOT NULL DEFAULT '',
  UNIQUE (report_id, sequence_no)
);

CREATE TABLE IF NOT EXISTS fault_events (
  id TEXT PRIMARY KEY NOT NULL,
  report_id TEXT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  sequence_no INTEGER NOT NULL CHECK (sequence_no >= 0),
  asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
  asset_label TEXT NOT NULL,
  failure_mode TEXT,
  cause_code TEXT REFERENCES cause_codes(code),
  description TEXT NOT NULL DEFAULT '',
  stopped_at TEXT,
  restored_at TEXT,
  repair_started_at TEXT,
  repair_completed_at TEXT,
  downtime_minutes INTEGER CHECK (
    downtime_minutes IS NULL OR
    (typeof(downtime_minutes) = 'integer' AND downtime_minutes >= 0)
  ),
  executor TEXT,
  action_taken TEXT NOT NULL DEFAULT '',
  final_status TEXT NOT NULL DEFAULT 'غير معروف'
    CHECK (final_status IN ('تم الانتهاء', 'قيد المعالجة', 'غير معروف')),
  verified_by_manager INTEGER NOT NULL DEFAULT 0 CHECK (verified_by_manager IN (0, 1)),
  verified_at TEXT,
  verified_by TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (report_id, sequence_no),
  CHECK (restored_at IS NULL OR stopped_at IS NULL OR
    julianday(restored_at) >= julianday(stopped_at)),
  CHECK (repair_completed_at IS NULL OR repair_started_at IS NULL OR
    julianday(repair_completed_at) >= julianday(repair_started_at))
);

CREATE TABLE IF NOT EXISTS report_tasks (
  id TEXT PRIMARY KEY NOT NULL,
  report_id TEXT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  sequence_no INTEGER NOT NULL CHECK (sequence_no >= 0),
  asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
  asset_label TEXT,
  description TEXT NOT NULL DEFAULT '',
  result TEXT NOT NULL DEFAULT '',
  executor TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (report_id, sequence_no)
);

CREATE TABLE IF NOT EXISTS asset_operating_periods (
  id TEXT PRIMARY KEY NOT NULL,
  asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  scheduled_minutes INTEGER NOT NULL CHECK (
    typeof(scheduled_minutes) = 'integer' AND scheduled_minutes >= 0
  ),
  operating_minutes INTEGER CHECK (
    operating_minutes IS NULL OR
    (typeof(operating_minutes) = 'integer' AND operating_minutes >= 0)
  ),
  source TEXT NOT NULL DEFAULT 'manual',
  verified_by TEXT,
  verified_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (asset_id, period_start, period_end),
  CHECK (julianday(period_end) > julianday(period_start)),
  CHECK (operating_minutes IS NULL OR operating_minutes <= scheduled_minutes)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY NOT NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('public', 'user', 'system')),
  actor_id TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}'
    CHECK (json_valid(details_json)),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_report_metadata_reporter
  ON report_metadata(reported_by, created_at);
CREATE INDEX IF NOT EXISTS idx_assets_parent ON assets(parent_asset_id);
CREATE INDEX IF NOT EXISTS idx_fault_events_asset_time
  ON fault_events(asset_id, stopped_at);
CREATE INDEX IF NOT EXISTS idx_fault_events_cause_time
  ON fault_events(cause_code, stopped_at);
CREATE INDEX IF NOT EXISTS idx_fault_events_status
  ON fault_events(final_status, verified_by_manager);
CREATE INDEX IF NOT EXISTS idx_fault_events_report
  ON fault_events(report_id, sequence_no);
CREATE INDEX IF NOT EXISTS idx_line_checks_asset_report
  ON report_line_checks(asset_id, report_id);
CREATE INDEX IF NOT EXISTS idx_tasks_report
  ON report_tasks(report_id, sequence_no);
CREATE INDEX IF NOT EXISTS idx_operating_periods_asset_time
  ON asset_operating_periods(asset_id, period_start, period_end);
CREATE INDEX IF NOT EXISTS idx_audit_entity_time
  ON audit_log(entity_type, entity_id, created_at);

INSERT OR IGNORE INTO schema_migrations (version, applied_at)
VALUES ('0002_analytics_foundation', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

INSERT OR IGNORE INTO schema_migrations (version, applied_at)
VALUES ('0003_asset_identity_backfill', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
