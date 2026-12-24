const DEFAULT_SITE_ORIGIN = "https://belguidoumlazhar28-commits.github.io";
const DEFAULT_REPORT_VIEWER_URL = "https://belguidoumlazhar28-commits.github.io/ELGHALLA/";
const MAX_REPORT_BYTES = 200000;
const MAX_REQUESTS_PER_HOUR = 20;
const MAX_PAGE_SIZE = 100;
const REPORTER_MAX_LENGTH = 200;
const REPORT_SCHEMA_VERSION = 2;
const CAUSE_CODES = new Set([
  "MECHANICAL", "ELECTRICAL", "AUTOMATION", "PNEUMATIC",
  "HYDRAULIC", "PROCESS", "OTHER"
]);

function createReportId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const binary = Array.from(bytes, byte => String.fromCharCode(byte)).join("");
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function getReferenceDate(ref) {
  const match = /^GHL-(\d{6})-[A-Fa-f0-9]{32}$/.exec(ref);
  if (match) {
    const [, value] = match;
    const year = 2000 + Number(value.slice(0, 2));
    const month = Number(value.slice(2, 4));
    const day = Number(value.slice(4, 6));
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 &&
        date.getUTCDate() === day) {
      return value;
    }
  }
  return new Date().toISOString().slice(2, 10).replace(/-/g, "");
}

function corsHeaders(request, env) {
  const headers = new Headers({
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Cache-Control": "no-store",
    "Vary": "Origin"
  });
  const allowedOrigin = env.ALLOWED_ORIGIN || DEFAULT_SITE_ORIGIN;
  if (request.headers.get("Origin") === allowedOrigin) {
    headers.set("Access-Control-Allow-Origin", allowedOrigin);
  }
  return headers;
}

function jsonResponse(request, env, status, data) {
  const headers = corsHeaders(request, env);
  headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(data), {status, headers});
}

async function readJsonBody(request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("empty_body");

  const chunks = [];
  let size = 0;
  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_REPORT_BYTES) {
      await reader.cancel();
      throw new Error("payload_too_large");
    }
    chunks.push(value);
  }

  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(body));
}

function isStringRecord(value, keys) {
  return value && typeof value === "object" && !Array.isArray(value) &&
    keys.every(key => typeof value[key] === "string");
}

function isOptionalString(value, key, maximumLength) {
  return value[key] === undefined || value[key] === null ||
    (typeof value[key] === "string" && value[key].length <= maximumLength);
}

function isValidAssetCode(value) {
  return value === undefined || value === null ||
    (typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(value));
}

function isOptionalTimestamp(value, key) {
  const timestamp = value[key];
  if (timestamp === undefined || timestamp === null) return true;
  if (typeof timestamp !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|([+-])(\d{2}):(\d{2}))$/.exec(timestamp);
  if (!match) return false;
  const [, year, month, day, hour, minute, second, , , offsetHour, offsetMinute] = match;
  const calendar = new Date(0);
  calendar.setUTCFullYear(Number(year), Number(month), 0);
  if (Number(month) < 1 || Number(month) > 12 ||
      Number(day) < 1 || Number(day) > calendar.getUTCDate() ||
      Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59) return false;
  if (offsetHour !== undefined &&
      (Number(offsetHour) > 14 || Number(offsetMinute) > 59 ||
        (Number(offsetHour) === 14 && Number(offsetMinute) !== 0))) return false;
  return Number.isFinite(Date.parse(timestamp));
}

function hasValidTimeOrder(item, earlier, later) {
  return !item[earlier] || !item[later] ||
    Date.parse(item[later]) >= Date.parse(item[earlier]);
}

function isValidReport(report) {
  if (!isStringRecord(report, ["company", "ref", "datetime", "inspector", "notes"])) return false;
  if (!isOptionalString(report, "reported_by", 200)) return false;
  if (!Array.isArray(report.lines) || report.lines.length > 500 ||
      !report.lines.every(item =>
        isStringRecord(item, ["line", "status", "observation"]) &&
        isValidAssetCode(item.asset_code))) return false;
  if (!Array.isArray(report.faults) || report.faults.length > 500 ||
      !report.faults.every(item =>
        isStringRecord(item, ["ligne", "panne", "action", "status"]) &&
        ["technicians", "executor", "downtime"].every(key =>
          isOptionalString(item, key, 1000)) &&
        (item.failure_mode === undefined || item.failure_mode === null ||
          (typeof item.failure_mode === "string" && item.failure_mode.length <= 256)) &&
        (item.cause_code === undefined || item.cause_code === null ||
          CAUSE_CODES.has(item.cause_code)) &&
        ["asset_code", "asset_type"].every(key =>
          item[key] === undefined || item[key] === null ||
            typeof item[key] === "string") &&
        isValidAssetCode(item.asset_code) &&
        (item.asset_type === undefined || item.asset_type === null ||
          ["line", "machine", "component"].includes(item.asset_type)) &&
        (item.downtime_minutes === undefined || item.downtime_minutes === null ||
          (Number.isSafeInteger(item.downtime_minutes) && item.downtime_minutes >= 0)) &&
        ["stopped_at", "restored_at", "repair_started_at", "repair_completed_at"]
          .every(key => isOptionalTimestamp(item, key)) &&
        hasValidTimeOrder(item, "stopped_at", "restored_at") &&
        hasValidTimeOrder(item, "repair_started_at", "repair_completed_at"))) return false;
  if (!Array.isArray(report.tasks) || report.tasks.length > 500 ||
      !report.tasks.every(item =>
        isStringRecord(item, ["task", "done"]) &&
        ["technicians", "executor"].every(key =>
          isOptionalString(item, key, 1000)) &&
        isValidAssetCode(item.asset_code) &&
        (item.asset_type === undefined || item.asset_type === null ||
          ["line", "machine", "component"].includes(item.asset_type)) &&
        isOptionalString(item, "asset_label", 256))) return false;
  return Array.isArray(report.parts) && report.parts.length <= 500 &&
    report.parts.every(item => isStringRecord(item, ["name", "specs", "qty"]));
}

function normalizeFinalStatus(value) {
  const status = String(value || "").trim().toLocaleLowerCase();
  if (["تم الانتهاء", "completed", "complete", "done", "closed", "resolved"].includes(status)) {
    return "تم الانتهاء";
  }
  if (["قيد المعالجة", "in progress", "pending", "open"].includes(status)) {
    return "قيد المعالجة";
  }
  return "غير معروف";
}

function legacyAssetReference(label, assetCode, assetType = "line") {
  const name = String(label || "").trim();
  const type = ["line", "machine", "component"].includes(assetType) ? assetType : "line";
  const code = typeof assetCode === "string" && assetCode
    ? assetCode
    : name ? `legacy-${type}:${name.toLocaleLowerCase()}` : "";
  return code ? {id:code, code, name:name || code, assetType:type} : null;
}

function optionalTimestamp(value) {
  return typeof value === "string" && value ? value : null;
}

function getDowntimeMinutes(fault) {
  if (Number.isSafeInteger(fault.downtime_minutes) && fault.downtime_minutes >= 0) {
    return fault.downtime_minutes;
  }
  if (typeof fault.downtime === "number" && Number.isSafeInteger(fault.downtime) &&
      fault.downtime >= 0) return fault.downtime;
  if (typeof fault.downtime === "string") {
    const match = /^\s*(\d+)\s*(?:(?:min(?:ute)?s?)|m|دقائق?|دقيقة)?\s*$/i.exec(fault.downtime);
    if (match) {
      const minutes = Number(match[1]);
      if (Number.isSafeInteger(minutes)) return minutes;
    }
  }
  if (fault.stopped_at && fault.restored_at) {
    return Math.round((Date.parse(fault.restored_at) - Date.parse(fault.stopped_at)) / 60000);
  }
  return null;
}

function normalizedLineChecks(report, id) {
  return report.lines.map((line, sequence) => {
    const asset = legacyAssetReference(line.line, line.asset_code, "line");
    const status = String(line.status).trim().toUpperCase();
    return {
      id:`${id}:line:${sequence}`,
      report_id:id,
      sequence_no:sequence,
      asset_id:asset?.id || null,
      asset_code:asset?.code || null,
      asset_name:asset?.name || null,
      asset_type:asset?.assetType || "line",
      asset_label:String(line.line || "").trim() || "غير محدد",
      status:status === "ACTIVE" || status === "DESACTIVE" ? status : "UNKNOWN",
      observation:line.observation
    };
  });
}

function normalizedFaults(report, id, createdAt) {
  return report.faults.map((fault, sequence) => {
    const assetType = fault.asset_type || "line";
    const asset = legacyAssetReference(fault.ligne, fault.asset_code, assetType);
    return {
      id:`${id}:fault:${sequence}`,
      report_id:id,
      sequence_no:sequence,
      asset_id:asset?.id || null,
      asset_code:asset?.code || null,
      asset_name:asset?.name || null,
      asset_type:asset?.assetType || assetType,
      asset_label:String(fault.ligne || "").trim() || "غير محدد",
      failure_mode:fault.failure_mode || null,
      cause_code:fault.cause_code || null,
      description:fault.panne,
      stopped_at:optionalTimestamp(fault.stopped_at),
      restored_at:optionalTimestamp(fault.restored_at),
      repair_started_at:optionalTimestamp(fault.repair_started_at),
      repair_completed_at:optionalTimestamp(fault.repair_completed_at),
      downtime_minutes:getDowntimeMinutes(fault),
      executor:fault.executor || fault.technicians || null,
      action_taken:fault.action,
      final_status:normalizeFinalStatus(fault.status),
      created_at:createdAt
    };
  });
}

function normalizedTasks(report, id, createdAt) {
  return report.tasks.map((task, sequence) => {
    const asset = task.asset_code || task.asset_label
      ? legacyAssetReference(task.asset_label, task.asset_code, task.asset_type || "machine")
      : null;
    return {
      id:`${id}:task:${sequence}`,
      report_id:id,
      sequence_no:sequence,
      asset_id:asset?.id || null,
      asset_code:asset?.code || null,
      asset_name:asset?.name || null,
      asset_type:asset?.assetType || task.asset_type || "machine",
      asset_label:String(task.asset_label || "").trim() || null,
      description:task.task,
      result:task.done,
      executor:task.executor || task.technicians || null,
      created_at:createdAt
    };
  });
}

function createReportStatements(env, report, id, createdAt) {
  const lineChecks = normalizedLineChecks(report, id);
  const faults = normalizedFaults(report, id, createdAt);
  const tasks = normalizedTasks(report, id, createdAt);
  const assets = new Map();
  for (const asset of [...lineChecks, ...faults, ...tasks]) {
    if (asset.asset_id && asset.asset_code && asset.asset_name) {
      if (!assets.has(asset.asset_id)) {
        assets.set(asset.asset_id, {
          id:asset.asset_id,
          asset_code:asset.asset_code,
          name:asset.asset_name,
          asset_type:asset.asset_type
        });
      }
    }
  }

  return [
    env.DB.prepare(
      "INSERT INTO reports (id, ref, payload, created_at) VALUES (?, ?, ?, ?)"
    ).bind(id, report.ref, JSON.stringify(report), createdAt),
    env.DB.prepare(
      `INSERT INTO report_metadata (report_id, reported_by, source_schema_version, created_at)
       VALUES (?, ?, ?, ?)`
    ).bind(id, typeof report.reported_by === "string" ? report.reported_by.trim() || null : null,
      REPORT_SCHEMA_VERSION, createdAt),
    env.DB.prepare(
      `INSERT OR IGNORE INTO assets (id, asset_code, name, asset_type, created_at)
       SELECT json_extract(item.value, '$.id'),
              json_extract(item.value, '$.asset_code'),
              json_extract(item.value, '$.name'),
              json_extract(item.value, '$.asset_type'),
              ?
       FROM json_each(?) AS item`
    ).bind(createdAt, JSON.stringify(Array.from(assets.values()))),
    env.DB.prepare(
      `INSERT OR IGNORE INTO report_line_checks
       (id, report_id, sequence_no, asset_id, asset_label, status, observation)
       SELECT json_extract(item.value, '$.id'),
              json_extract(item.value, '$.report_id'),
              CAST(json_extract(item.value, '$.sequence_no') AS INTEGER),
              json_extract(item.value, '$.asset_id'),
              json_extract(item.value, '$.asset_label'),
              json_extract(item.value, '$.status'),
              json_extract(item.value, '$.observation')
       FROM json_each(?) AS item`
    ).bind(JSON.stringify(lineChecks)),
    env.DB.prepare(
      `INSERT OR IGNORE INTO fault_events
       (id, report_id, sequence_no, asset_id, asset_label, failure_mode, cause_code,
        description, stopped_at, restored_at, repair_started_at, repair_completed_at,
        downtime_minutes, executor, action_taken, final_status,
        verified_by_manager, created_at)
       SELECT json_extract(item.value, '$.id'),
              json_extract(item.value, '$.report_id'),
              CAST(json_extract(item.value, '$.sequence_no') AS INTEGER),
              json_extract(item.value, '$.asset_id'),
              json_extract(item.value, '$.asset_label'),
              json_extract(item.value, '$.failure_mode'),
              json_extract(item.value, '$.cause_code'),
              json_extract(item.value, '$.description'),
              json_extract(item.value, '$.stopped_at'),
              json_extract(item.value, '$.restored_at'),
              json_extract(item.value, '$.repair_started_at'),
              json_extract(item.value, '$.repair_completed_at'),
              json_extract(item.value, '$.downtime_minutes'),
              json_extract(item.value, '$.executor'),
              json_extract(item.value, '$.action_taken'),
              json_extract(item.value, '$.final_status'),
              0,
              json_extract(item.value, '$.created_at')
       FROM json_each(?) AS item`
    ).bind(JSON.stringify(faults)),
    env.DB.prepare(
      `INSERT OR IGNORE INTO report_tasks
       (id, report_id, sequence_no, asset_id, asset_label, description, result, executor, created_at)
       SELECT json_extract(item.value, '$.id'),
              json_extract(item.value, '$.report_id'),
              CAST(json_extract(item.value, '$.sequence_no') AS INTEGER),
              json_extract(item.value, '$.asset_id'),
              json_extract(item.value, '$.asset_label'),
              json_extract(item.value, '$.description'),
              json_extract(item.value, '$.result'),
              json_extract(item.value, '$.executor'),
              json_extract(item.value, '$.created_at')
       FROM json_each(?) AS item`
    ).bind(JSON.stringify(tasks)),
    env.DB.prepare(
      `INSERT INTO audit_log
       (id, actor_type, actor_id, action, entity_type, entity_id, details_json, created_at)
       VALUES (?, 'public', NULL, 'report_created', 'report', ?, ?, ?)`
    ).bind(createReportId(), id, JSON.stringify({source_schema_version:REPORT_SCHEMA_VERSION}), createdAt)
  ];
}

async function isWithinWriteLimit(request, env) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip));
  const ipHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  const windowHour = Math.floor(Date.now() / 3600000);

  await env.DB.prepare(
    `INSERT INTO write_rate_limits (ip_hash, window_hour, request_count)
     VALUES (?, ?, 1)
     ON CONFLICT (ip_hash, window_hour)
     DO UPDATE SET request_count = request_count + 1`
  ).bind(ipHash, windowHour).run();

  const row = await env.DB.prepare(
    "SELECT request_count FROM write_rate_limits WHERE ip_hash = ? AND window_hour = ?"
  ).bind(ipHash, windowHour).first();

  await env.DB.prepare("DELETE FROM write_rate_limits WHERE window_hour < ?")
    .bind(windowHour - 24).run();
  return row && row.request_count <= MAX_REQUESTS_PER_HOUR;
}

function constantTimeDigestEquals(left, right) {
  let difference = 0;
  for (let index = 0; index < left.length; index++) {
    difference |= left[index] ^ right[index];
  }
  return difference === 0;
}

async function tokenMatches(candidate, expected) {
  if (typeof candidate !== "string" || typeof expected !== "string" ||
      expected.length < 32) return false;
  const encoder = new TextEncoder();
  const [candidateDigest, expectedDigest] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(candidate)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected))
  ]);
  return constantTimeDigestEquals(
    new Uint8Array(candidateDigest),
    new Uint8Array(expectedDigest)
  );
}

async function authorizationStatus(request, env, role) {
  const adminConfigured = typeof env.ADMIN_TOKEN === "string" && env.ADMIN_TOKEN.length >= 32;
  const managerConfigured = typeof env.MANAGER_TOKEN === "string" && env.MANAGER_TOKEN.length >= 32;
  if (role === "manager" ? !managerConfigured : !adminConfigured && !managerConfigured) {
    return "not_configured";
  }

  const match = /^Bearer\s+(.+)$/i.exec(request.headers.get("Authorization") || "");
  if (!match) return "denied";
  const candidate = match[1];
  if (role === "manager") {
    return await tokenMatches(candidate, env.MANAGER_TOKEN) ? "ok" : "denied";
  }
  if (adminConfigured && await tokenMatches(candidate, env.ADMIN_TOKEN)) return "ok";
  if (managerConfigured && await tokenMatches(candidate, env.MANAGER_TOKEN)) return "ok";
  return "denied";
}

function isCalendarDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day;
}

function addUtcDays(date, days) {
  const value = new Date(date);
  value.setUTCDate(value.getUTCDate() + days);
  return value;
}

function getPeriodBounds(period, now = new Date()) {
  const current = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  let start;
  let end;
  let previousStart;
  let previousEnd;
  if (period === "week") {
    start = addUtcDays(current, -((current.getUTCDay() + 6) % 7));
    end = addUtcDays(start, 7);
    previousStart = addUtcDays(start, -7);
    previousEnd = start;
  } else if (period === "month") {
    start = new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth(), 1));
    end = new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth() + 1, 1));
    previousStart = new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth() - 1, 1));
    previousEnd = start;
  } else {
    start = new Date(Date.UTC(current.getUTCFullYear(), 0, 1));
    end = new Date(Date.UTC(current.getUTCFullYear() + 1, 0, 1));
    previousStart = new Date(Date.UTC(current.getUTCFullYear() - 1, 0, 1));
    previousEnd = start;
  }
  return {
    start:start.toISOString(),
    end:end.toISOString(),
    previousStart:previousStart.toISOString(),
    previousEnd:previousEnd.toISOString()
  };
}

function reportUrl(env, reportId) {
  const base = env.REPORT_VIEWER_URL || DEFAULT_REPORT_VIEWER_URL;
  return new URL(`#r=${encodeURIComponent(reportId)}`, base).toString();
}

async function getRows(env, sql, bindings = []) {
  const result = await env.DB.prepare(sql).bind(...bindings).all();
  if (!result || result.success === false || !Array.isArray(result.results)) {
    throw new Error("database_query_failed");
  }
  return result.results;
}

async function getFirstRow(env, sql, bindings = []) {
  return env.DB.prepare(sql).bind(...bindings).first();
}

function metricValue(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

async function getMetricSnapshot(env, start, end) {
  const row = await getFirstRow(env, `
    WITH scoped AS (
      SELECT
        f.downtime_minutes,
        CASE
          WHEN f.repair_started_at IS NOT NULL AND f.repair_completed_at IS NOT NULL
            AND julianday(f.repair_completed_at) >= julianday(f.repair_started_at)
          THEN (julianday(f.repair_completed_at) - julianday(f.repair_started_at)) * 1440.0
          ELSE NULL
        END AS repair_minutes
      FROM fault_events AS f
      JOIN reports AS r ON r.id = f.report_id
      WHERE julianday(COALESCE(f.stopped_at, r.created_at)) >= julianday(?)
        AND julianday(COALESCE(f.stopped_at, r.created_at)) < julianday(?)
    ),
    ranked AS (
      SELECT
        repair_minutes,
        ROW_NUMBER() OVER (ORDER BY repair_minutes) AS row_number,
        COUNT(*) OVER () AS item_count
      FROM scoped
      WHERE repair_minutes IS NOT NULL
    ),
    distribution AS (
      SELECT
        AVG(CASE
          WHEN row_number IN ((item_count + 1) / 2, (item_count + 2) / 2)
          THEN repair_minutes
        END) AS median_repair_minutes,
        MAX(CASE
          WHEN row_number = (9 * item_count + 9) / 10 THEN repair_minutes
        END) AS p90_repair_minutes
      FROM ranked
    )
    SELECT
      (SELECT COUNT(*) FROM scoped) AS fault_count,
      (SELECT COUNT(downtime_minutes) FROM scoped) AS known_downtime_count,
      (SELECT SUM(downtime_minutes) FROM scoped) AS downtime_minutes,
      (SELECT COUNT(repair_minutes) FROM scoped) AS repair_count,
      (SELECT AVG(repair_minutes) FROM scoped) AS mttr_minutes,
      distribution.median_repair_minutes,
      distribution.p90_repair_minutes
    FROM distribution
  `, [start, end]);

  const reports = await getFirstRow(env,
    "SELECT COUNT(*) AS report_count FROM reports WHERE created_at >= ? AND created_at < ?",
    [start, end]);
  const operating = await getFirstRow(env, `
    WITH period_data AS (
      SELECT asset_id, scheduled_minutes, operating_minutes
      FROM asset_operating_periods
      WHERE period_start >= ? AND period_end <= ?
    ),
    fault_assets AS (
      SELECT DISTINCT f.asset_id
      FROM fault_events AS f
      JOIN reports AS r ON r.id = f.report_id
      WHERE julianday(COALESCE(f.stopped_at, r.created_at)) >= julianday(?)
        AND julianday(COALESCE(f.stopped_at, r.created_at)) < julianday(?)
    )
    SELECT
      (SELECT SUM(scheduled_minutes) FROM period_data) AS scheduled_minutes,
      (SELECT SUM(operating_minutes) FROM period_data) AS operating_minutes,
      (SELECT COUNT(*) FROM period_data) AS period_count,
      (SELECT COUNT(operating_minutes) FROM period_data) AS recorded_period_count,
      (SELECT COUNT(*) FROM fault_assets) AS faulted_asset_count,
      (SELECT COUNT(*) FROM fault_assets AS fa
       WHERE fa.asset_id IS NOT NULL AND EXISTS (
         SELECT 1 FROM period_data AS pd WHERE pd.asset_id = fa.asset_id
       )) AS covered_faulted_asset_count,
      (SELECT COUNT(*) FROM fault_assets WHERE asset_id IS NULL) AS unlinked_faulted_asset_count
  `, [start, end, start, end]);

  const faultCount = Number(row?.fault_count || 0);
  const periodCount = Number(operating?.period_count || 0);
  const completeOperatingData = periodCount > 0 &&
    Number(operating.recorded_period_count) === periodCount &&
    Number(operating.covered_faulted_asset_count) === Number(operating.faulted_asset_count) &&
    Number(operating.unlinked_faulted_asset_count) === 0;
  const scheduledMinutes = periodCount ? metricValue(operating.scheduled_minutes) : null;
  const operatingMinutes = completeOperatingData ? metricValue(operating.operating_minutes) : null;
  return {
    reportCount:Number(reports?.report_count || 0),
    faultCount,
    knownDowntimeCount:Number(row?.known_downtime_count || 0),
    downtimeMinutes:metricValue(row?.downtime_minutes),
    repairCount:Number(row?.repair_count || 0),
    mttrMinutes:metricValue(row?.mttr_minutes),
    medianRepairMinutes:metricValue(row?.median_repair_minutes),
    p90RepairMinutes:metricValue(row?.p90_repair_minutes),
    scheduledMinutes,
    operatingMinutes,
    mtbfMinutes:operatingMinutes !== null && faultCount > 0
      ? operatingMinutes / faultCount : null,
    availabilityPercent:operatingMinutes !== null && scheduledMinutes > 0
      ? operatingMinutes / scheduledMinutes * 100 : null,
    operatingCoverage:{
      periods:periodCount,
      faultedAssets:Number(operating?.faulted_asset_count || 0),
      coveredFaultedAssets:Number(operating?.covered_faulted_asset_count || 0)
    }
  };
}

async function getAnalyticsOverview(env, period) {
  const bounds = getPeriodBounds(period);
  const trendDateFormat = period === "year" ? "%Y-%m" : "%Y-%m-%d";
  const [metrics, previousMetrics, lineRows, previousLineRows, causeRows, trendRows,
    recurringRows, solutionRows] =
    await Promise.all([
      getMetricSnapshot(env, bounds.start, bounds.end),
      getMetricSnapshot(env, bounds.previousStart, bounds.previousEnd),
      getRows(env, `
        SELECT
          COALESCE(a.asset_code, f.asset_id, f.asset_label) AS asset_code,
          COALESCE(a.name, f.asset_label) AS asset_name,
          f.asset_label,
          COUNT(*) AS fault_count,
          SUM(f.downtime_minutes) AS downtime_minutes
        FROM fault_events AS f
        JOIN reports AS r ON r.id = f.report_id
        LEFT JOIN assets AS a ON a.id = f.asset_id
        WHERE julianday(COALESCE(f.stopped_at, r.created_at)) >= julianday(?)
          AND julianday(COALESCE(f.stopped_at, r.created_at)) < julianday(?)
        GROUP BY f.asset_id, f.asset_label
        ORDER BY fault_count DESC, downtime_minutes DESC
        LIMIT 100
      `, [bounds.start, bounds.end]),
      getRows(env, `
        SELECT
          COALESCE(a.asset_code, f.asset_id, f.asset_label) AS asset_code,
          COUNT(*) AS fault_count,
          SUM(f.downtime_minutes) AS downtime_minutes
        FROM fault_events AS f
        JOIN reports AS r ON r.id = f.report_id
        LEFT JOIN assets AS a ON a.id = f.asset_id
        WHERE julianday(COALESCE(f.stopped_at, r.created_at)) >= julianday(?)
          AND julianday(COALESCE(f.stopped_at, r.created_at)) < julianday(?)
        GROUP BY f.asset_id, f.asset_label
      `, [bounds.previousStart, bounds.previousEnd]),
      getRows(env, `
        SELECT c.code AS cause_code, c.label_ar, COUNT(*) AS fault_count,
               SUM(f.downtime_minutes) AS downtime_minutes
        FROM fault_events AS f
        JOIN reports AS r ON r.id = f.report_id
        LEFT JOIN cause_codes AS c ON c.code = f.cause_code
        WHERE julianday(COALESCE(f.stopped_at, r.created_at)) >= julianday(?)
          AND julianday(COALESCE(f.stopped_at, r.created_at)) < julianday(?)
        GROUP BY f.cause_code
        ORDER BY fault_count DESC
        LIMIT 20
      `, [bounds.start, bounds.end]),
      getRows(env, `
        SELECT strftime(
          '${trendDateFormat}',
          COALESCE(f.stopped_at, r.created_at)
        ) AS bucket,
        COUNT(*) AS fault_count, SUM(f.downtime_minutes) AS downtime_minutes
        FROM fault_events AS f
        JOIN reports AS r ON r.id = f.report_id
        WHERE julianday(COALESCE(f.stopped_at, r.created_at)) >= julianday(?)
          AND julianday(COALESCE(f.stopped_at, r.created_at)) < julianday(?)
        GROUP BY bucket
        ORDER BY bucket
      `, [bounds.start, bounds.end]),
      getRows(env, `
        SELECT
          COALESCE(a.asset_code, f.asset_id, f.asset_label) AS asset_code,
          COALESCE(a.name, f.asset_label) AS asset_name,
          f.cause_code, f.failure_mode,
          COUNT(*) AS fault_count,
          SUM(f.downtime_minutes) AS downtime_minutes,
          GROUP_CONCAT(DISTINCT f.report_id) AS report_ids
        FROM fault_events AS f
        JOIN reports AS r ON r.id = f.report_id
        LEFT JOIN assets AS a ON a.id = f.asset_id
        WHERE julianday(COALESCE(f.stopped_at, r.created_at)) >= julianday(?)
          AND julianday(COALESCE(f.stopped_at, r.created_at)) < julianday(?)
        GROUP BY f.asset_id, f.asset_label, f.cause_code, f.failure_mode
        HAVING COUNT(*) >= 2
        ORDER BY fault_count DESC
        LIMIT 20
      `, [bounds.start, bounds.end]),
      getRows(env, `
        SELECT
          COALESCE(a.asset_code, f.asset_id, f.asset_label) AS asset_code,
          COALESCE(a.name, f.asset_label) AS asset_name,
          f.cause_code, substr(f.action_taken, 1, 240) AS action_taken,
          COUNT(*) AS use_count,
          SUM(CASE WHEN f.final_status = 'تم الانتهاء' THEN 1 ELSE 0 END) AS completed_count,
          GROUP_CONCAT(DISTINCT f.report_id) AS report_ids
        FROM fault_events AS f
        JOIN reports AS r ON r.id = f.report_id
        LEFT JOIN assets AS a ON a.id = f.asset_id
        WHERE julianday(COALESCE(f.stopped_at, r.created_at)) >= julianday(?)
          AND julianday(COALESCE(f.stopped_at, r.created_at)) < julianday(?)
          AND trim(f.action_taken) <> ''
        GROUP BY f.asset_id, f.asset_label, f.cause_code, substr(f.action_taken, 1, 240)
        HAVING COUNT(*) >= 2
        ORDER BY use_count DESC
        LIMIT 20
      `, [bounds.start, bounds.end])
    ]);

  const assets = await getRows(env,
    "SELECT asset_code, name, asset_type FROM assets WHERE is_active = 1 ORDER BY asset_type, name");
  const linkGroups = rows => rows.map(row => ({
    ...row,
    reportLinks:(row.report_ids || "").split(",").filter(Boolean).map(id => ({
      report_id:id,
      url:reportUrl(env, id)
    }))
  }));
  const effectiveSolutions = solutionRows.map(row => ({
    ...row,
    completed_percent:row.use_count
      ? Math.round(row.completed_count * 10000 / row.use_count) / 100 : null,
    repeat_count:Math.max(0, row.use_count - 1),
    interpretation:"إشارة وصفية لتكرار الإجراء على الأصل والسبب نفسيهما، وليست إثباتًا سببيًا لفعاليته."
  }));
  const previousByAsset = new Map(previousLineRows.map(row => [row.asset_code, row]));
  const lineComparison = lineRows.map(row => {
    const previous = previousByAsset.get(row.asset_code);
    return {
      ...row,
      previous_fault_count:Number(previous?.fault_count || 0),
      previous_downtime_minutes:metricValue(previous?.downtime_minutes)
    };
  });
  const currentAssetCodes = new Set(lineComparison.map(row => row.asset_code));
  for (const row of previousLineRows) {
    if (!currentAssetCodes.has(row.asset_code)) {
      lineComparison.push({
        ...row,
        fault_count:0,
        downtime_minutes:null,
        previous_fault_count:Number(row.fault_count || 0),
        previous_downtime_minutes:metricValue(row.downtime_minutes)
      });
    }
  }

  return {
    period:{
      key:period,
      start:bounds.start,
      end_exclusive:bounds.end,
      previous_start:bounds.previousStart,
      previous_end_exclusive:bounds.previousEnd
    },
    metrics,
    previous_metrics:previousMetrics,
    trend:trendRows,
    line_comparison:lineComparison,
    causes:causeRows,
    recurring_failures:linkGroups(recurringRows),
    solution_signals:linkGroups(effectiveSolutions),
    drilldown_endpoint:"/api/reports",
    assets
  };
}

async function listReports(env, url) {
  const params = url.searchParams;
  const page = Number(params.get("page") || 1);
  const pageSize = Number(params.get("page_size") || 25);
  const from = params.get("from") || "";
  const to = params.get("to") || "";
  const line = (params.get("line") || "").trim();
  const causeCode = (params.get("cause_code") || "").trim();
  const status = (params.get("status") || "").trim();
  if (!Number.isSafeInteger(page) || page < 1 || page > 1000000 ||
      !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > MAX_PAGE_SIZE ||
      (from && !isCalendarDate(from)) || (to && !isCalendarDate(to)) ||
      (from && to && from > to) || line.length > 128 ||
      (causeCode && !CAUSE_CODES.has(causeCode)) ||
      (status && !["تم الانتهاء", "قيد المعالجة", "غير معروف"].includes(status))) {
    return {status:400, body:{error:"invalid_filters"}};
  }

  const clauses = [];
  const bindings = [];
  if (from) {
    clauses.push("r.created_at >= ?");
    bindings.push(`${from}T00:00:00.000Z`);
  }
  if (to) {
    const exclusiveEnd = addUtcDays(new Date(`${to}T00:00:00.000Z`), 1).toISOString();
    clauses.push("r.created_at < ?");
    bindings.push(exclusiveEnd);
  }
  const eventFilters = [];
  const eventBindings = [];
  if (line) {
    eventFilters.push("(f.asset_label = ? OR a.asset_code = ?)");
    eventBindings.push(line, line);
  }
  if (causeCode) {
    eventFilters.push("f.cause_code = ?");
    eventBindings.push(causeCode);
  }
  if (status) {
    eventFilters.push("f.final_status = ?");
    eventBindings.push(status);
  }
  if (eventFilters.length) {
    clauses.push(`EXISTS (
      SELECT 1 FROM fault_events AS f
      LEFT JOIN assets AS a ON a.id = f.asset_id
      WHERE f.report_id = r.id AND ${eventFilters.join(" AND ")}
    )`);
    bindings.push(...eventBindings);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const count = await getFirstRow(env,
    `SELECT COUNT(*) AS total FROM reports AS r ${where}`, bindings);
  const reports = await getRows(env, `
    SELECT
      r.id, r.ref, r.created_at,
      m.reported_by,
      (SELECT COUNT(*) FROM fault_events AS f WHERE f.report_id = r.id) AS fault_count,
      (SELECT SUM(f.downtime_minutes) FROM fault_events AS f WHERE f.report_id = r.id)
        AS downtime_minutes,
      (SELECT group_concat(DISTINCT c.asset_label)
       FROM report_line_checks AS c WHERE c.report_id = r.id) AS checked_lines
    FROM reports AS r
    LEFT JOIN report_metadata AS m ON m.report_id = r.id
    ${where}
    ORDER BY r.created_at DESC, r.id DESC
    LIMIT ? OFFSET ?
  `, [...bindings, pageSize, (page - 1) * pageSize]);
  return {
    status:200,
    body:{
      data:reports.map(report => ({
        ...report,
        report_url:reportUrl(env, report.id)
      })),
      pagination:{
        page,
        page_size:pageSize,
        total:Number(count?.total || 0),
        total_pages:Math.ceil(Number(count?.total || 0) / pageSize)
      },
      filters:{from:from || null, to:to || null, line:line || null,
        cause_code:causeCode || null, status:status || null}
    }
  };
}

async function listManagerReviewQueue(env) {
  const rows = await getRows(env, `
    SELECT f.id AS fault_event_id, f.report_id, r.ref AS report_ref,
           f.asset_label, f.cause_code, f.description, f.action_taken,
           f.final_status, f.downtime_minutes, f.created_at
    FROM fault_events AS f
    JOIN reports AS r ON r.id = f.report_id
    WHERE f.verified_by_manager = 0
      AND f.final_status = 'تم الانتهاء'
      AND trim(f.description) <> ''
      AND trim(f.action_taken) <> ''
    ORDER BY f.created_at DESC
    LIMIT 100
  `);
  return rows.map(row => ({...row, report_url:reportUrl(env, row.report_id)}));
}

async function updateFaultVerification(request, env) {
  let body;
  try {
    body = await readJsonBody(request);
  } catch {
    return {status:400, body:{error:"invalid_json"}};
  }
  if (!body || typeof body.fault_event_id !== "string" ||
      !/^(?:[A-Za-z0-9_-]{22}|[a-f0-9]{32}):fault:\d+$/.test(body.fault_event_id) ||
      typeof body.verified !== "boolean") {
    return {status:400, body:{error:"invalid_verification_request"}};
  }
  const event = await getFirstRow(env,
    "SELECT id, final_status, description, action_taken FROM fault_events WHERE id = ?",
    [body.fault_event_id]);
  if (!event) return {status:404, body:{error:"fault_event_not_found"}};
  if (body.verified && (event.final_status !== "تم الانتهاء" ||
      !String(event.description || "").trim() || !String(event.action_taken || "").trim())) {
    return {status:409, body:{error:"case_not_ready_for_verification"}};
  }
  const verifiedAt = body.verified ? new Date().toISOString() : null;
  const actorId = "maintenance_manager";
  await env.DB.batch([
    env.DB.prepare(`
      UPDATE fault_events
      SET verified_by_manager = ?, verified_at = ?, verified_by = ?
      WHERE id = ?
    `).bind(body.verified ? 1 : 0, verifiedAt, body.verified ? "B.BENSBAA" : null,
      body.fault_event_id),
    env.DB.prepare(`
      INSERT INTO audit_log
      (id, actor_type, actor_id, action, entity_type, entity_id, details_json, created_at)
      VALUES (?, 'user', ?, ?, 'fault_event', ?, ?, ?)
    `).bind(createReportId(), actorId,
      body.verified ? "fault_verified" : "fault_unverified",
      body.fault_event_id, JSON.stringify({verified_by_manager:body.verified}),
      new Date().toISOString())
  ]);
  return {status:200, body:{ok:true, fault_event_id:body.fault_event_id, verified:body.verified}};
}

function tokenize(text) {
  const normalized = String(text || "").normalize("NFKC").toLocaleLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "");
  const stopWords = new Set([
    "في", "من", "على", "الى", "إلى", "عن", "مع", "تم", "كان", "هذا", "هذه",
    "the", "and", "for", "with", "from", "was", "were", "is", "are"
  ]);
  return new Set((normalized.match(/[\p{L}\p{N}]+/gu) || [])
    .filter(token => token.length > 1 && !stopWords.has(token)));
}

function tokenSimilarity(left, right) {
  if (!left.size || !right.size) return 0;
  let intersection = 0;
  for (const token of left) if (right.has(token)) intersection++;
  return intersection / (left.size + right.size - intersection);
}

async function diagnoseFromVerifiedCases(request, env) {
  let body;
  try {
    body = await readJsonBody(request);
  } catch {
    return {status:400, body:{error:"invalid_json"}};
  }
  if (!body || typeof body.description !== "string" ||
      body.description.trim().length < 3 || body.description.length > 2000 ||
      !isValidAssetCode(body.asset_code) ||
      (body.cause_code && !CAUSE_CODES.has(body.cause_code))) {
    return {status:400, body:{error:"invalid_diagnosis_request"}};
  }
  const cases = await getRows(env, `
    SELECT f.id AS fault_event_id, f.report_id, r.ref AS report_ref,
           f.asset_label, COALESCE(a.asset_code, '') AS asset_code,
           f.cause_code, f.description, f.action_taken, f.verified_at
    FROM fault_events AS f
    JOIN reports AS r ON r.id = f.report_id
    LEFT JOIN assets AS a ON a.id = f.asset_id
    WHERE f.verified_by_manager = 1
      AND f.final_status = 'تم الانتهاء'
      AND trim(f.description) <> ''
      AND trim(f.action_taken) <> ''
    ORDER BY f.verified_at DESC
    LIMIT 1000
  `);
  const queryTokens = tokenize(body.description);
  const suggestions = cases.map(item => {
    const textScore = tokenSimilarity(queryTokens,
      tokenize(`${item.description} ${item.action_taken}`));
    const causeMatch = Boolean(body.cause_code && item.cause_code === body.cause_code);
    const assetMatch = Boolean(body.asset_code && item.asset_code === body.asset_code);
    const confidence = Math.min(0.99,
      textScore * 0.65 + (causeMatch ? 0.2 : 0) + (assetMatch ? 0.25 : 0));
    const matchedSignals = [];
    if (textScore > 0) matchedSignals.push("وصف أو إجراء متشابه");
    if (causeMatch) matchedSignals.push("رمز السبب مطابق");
    if (assetMatch) matchedSignals.push("الأصل مطابق");
    return {
      fault_event_id:item.fault_event_id,
      asset_label:item.asset_label,
      cause_code:item.cause_code,
      previous_failure:item.description,
      verified_action:item.action_taken,
      confidence:Math.round(confidence * 100) / 100,
      matched_signals:matchedSignals,
      source:{
        report_id:item.report_id,
        report_ref:item.report_ref,
        report_url:reportUrl(env, item.report_id),
        verified_at:item.verified_at
      }
    };
  }).filter(item => item.confidence >= 0.12)
    .sort((left, right) => right.confidence - left.confidence)
    .slice(0, 5);
  return {
    status:200,
    body:{
      method:"verified_case_similarity_v1",
      trained_automatically:false,
      verified_case_limit:1000,
      suggestions,
      notice:suggestions.length
        ? "اقتراحات مسترجعة من حالات مكتملة ومعتمدة فقط؛ راجع المصدر قبل اعتماد الإجراء."
        : "لا توجد حالة معتمدة مشابهة بدرجة كافية؛ لا يوجد اقتراح موثوق."
    }
  };
}

async function getAssistantSummary(env, period) {
  const overview = await getAnalyticsOverview(env, period);
  const verified = await getRows(env, `
    SELECT f.id AS fault_event_id, f.report_id, r.ref AS report_ref,
           f.asset_label, f.cause_code, f.description, f.action_taken, f.verified_at
    FROM fault_events AS f
    JOIN reports AS r ON r.id = f.report_id
    WHERE f.verified_by_manager = 1
      AND f.final_status = 'تم الانتهاء'
      AND julianday(COALESCE(f.stopped_at, r.created_at)) >= julianday(?)
      AND julianday(COALESCE(f.stopped_at, r.created_at)) < julianday(?)
    ORDER BY f.verified_at DESC
    LIMIT 250
  `, [overview.period.start, overview.period.end_exclusive]);
  const groups = new Map();
  for (const item of verified) {
    const key = `${item.asset_label}\u0000${item.cause_code || ""}`;
    const group = groups.get(key) || {
      asset_label:item.asset_label,
      cause_code:item.cause_code,
      count:0,
      sources:[]
    };
    group.count++;
    if (group.sources.length < 5) {
      group.sources.push({
        report_ref:item.report_ref,
        report_url:reportUrl(env, item.report_id),
        verified_at:item.verified_at
      });
    }
    groups.set(key, group);
  }
  const highlights = Array.from(groups.values())
    .sort((left, right) => right.count - left.count)
    .slice(0, 5);
  const lines = [
    `الفترة ${overview.period.start.slice(0, 10)} إلى ${overview.period.end_exclusive.slice(0, 10)}: ` +
      `${overview.metrics.faultCount} عطل مسجل و${overview.metrics.downtimeMinutes ?? "غير متاح"} دقيقة توقف معروفة.`,
    `مؤشرات الإصلاح مبنية على ${overview.metrics.repairCount} سجلًا يتضمن وقت بداية ونهاية الإصلاح.`,
    `ملخص الحالات المعتمدة يستند إلى ${verified.length} حالة مكتملة ومراجعة من المسؤول؛ ولا يتعلم تلقائيًا من الإدخالات الخام.`
  ];
  if (highlights.length) {
    lines.push(`أكثر مجموعة تكرارًا بين الحالات المعتمدة: ${highlights[0].asset_label} / ` +
      `${highlights[0].cause_code || "سبب غير مصنف"} (${highlights[0].count} حالة).`);
  }
  return {
    period:overview.period,
    summary:lines,
    verified_case_count:verified.length,
    confidence:verified.length >= 10 ? "medium" : verified.length ? "low" : "insufficient",
    highlights,
    metrics:overview.metrics,
    source_links:verified.slice(0, 20).map(item => ({
      report_ref:item.report_ref,
      report_url:reportUrl(env, item.report_id),
      verified_at:item.verified_at
    }))
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");
    const allowedOrigin = env.ALLOWED_ORIGIN || DEFAULT_SITE_ORIGIN;

    if (request.method === "OPTIONS") {
      if (origin !== allowedOrigin) return new Response(null, {status:403});
      return new Response(null, {status:204, headers:corsHeaders(request, env)});
    }

    if (url.pathname === "/health" && request.method === "GET") {
      return jsonResponse(request, env, 200, {ok:true});
    }

    if (origin !== allowedOrigin) {
      return jsonResponse(request, env, 403, {error:"origin_not_allowed"});
    }

    if (url.pathname.startsWith("/api/")) {
      let role = "admin";
      const knownEndpoint =
        (url.pathname === "/api/reports" && request.method === "GET") ||
        (url.pathname === "/api/analytics/overview" && request.method === "GET") ||
        (url.pathname === "/api/analytics/assets" && request.method === "GET") ||
        (url.pathname === "/api/assistant/summary" && request.method === "GET") ||
        (url.pathname === "/api/assistant/diagnose" && request.method === "POST") ||
        (url.pathname === "/api/manager/fault-events/pending" && request.method === "GET") ||
        (url.pathname === "/api/manager/fault-verification" && request.method === "POST");
      if (!knownEndpoint) return jsonResponse(request, env, 404, {error:"not_found"});
      if (url.pathname.startsWith("/api/manager/")) role = "manager";

      const auth = await authorizationStatus(request, env, role);
      if (auth === "not_configured") {
        return jsonResponse(request, env, 503, {error:"api_auth_not_configured"});
      }
      if (auth !== "ok") return jsonResponse(request, env, 401, {error:"unauthorized"});

      try {
        let result;
        if (url.pathname === "/api/reports") {
          result = await listReports(env, url);
        } else if (url.pathname === "/api/analytics/overview") {
          const period = url.searchParams.get("period") || "month";
          if (!["week", "month", "year"].includes(period)) {
            result = {status:400, body:{error:"invalid_period"}};
          } else {
            result = {status:200, body:await getAnalyticsOverview(env, period)};
          }
        } else if (url.pathname === "/api/analytics/assets") {
          result = {
            status:200,
            body:{data:await getRows(env,
              "SELECT asset_code, name, asset_type FROM assets WHERE is_active = 1 ORDER BY asset_type, name")}
          };
        } else if (url.pathname === "/api/assistant/summary") {
          const period = url.searchParams.get("period") || "week";
          if (!["week", "month", "year"].includes(period)) {
            result = {status:400, body:{error:"invalid_period"}};
          } else {
            result = {status:200, body:await getAssistantSummary(env, period)};
          }
        } else if (url.pathname === "/api/assistant/diagnose") {
          result = await diagnoseFromVerifiedCases(request, env);
        } else if (url.pathname === "/api/manager/fault-events/pending") {
          result = {status:200, body:{data:await listManagerReviewQueue(env)}};
        } else if (url.pathname === "/api/manager/fault-verification") {
          result = await updateFaultVerification(request, env);
        }
        return jsonResponse(request, env, result.status, result.body);
      } catch (error) {
        console.error("Protected API request failed", error);
        return jsonResponse(request, env, 500, {error:"api_request_failed"});
      }
    }

    if (url.pathname === "/reports" && request.method === "POST") {
      let report;
      try {
        report = await readJsonBody(request);
      } catch (error) {
        const status = error instanceof Error && error.message === "payload_too_large" ? 413 : 400;
        return jsonResponse(request, env, status, {error:status === 413 ? "report_too_large" : "invalid_json"});
      }

      if (!isValidReport(report)) {
        return jsonResponse(request, env, 400, {error:"invalid_report"});
      }
      if (new TextEncoder().encode(JSON.stringify(report)).byteLength > MAX_REPORT_BYTES) {
        return jsonResponse(request, env, 413, {error:"report_too_large"});
      }

      const id = createReportId();
      report.ref = `GHL-${getReferenceDate(report.ref)}-${id}`;
      report.inspector = "B.BENSBAA";
      report.schema_version = REPORT_SCHEMA_VERSION;
      const createdAt = new Date().toISOString();
      if (new TextEncoder().encode(JSON.stringify(report)).byteLength > MAX_REPORT_BYTES) {
        return jsonResponse(request, env, 413, {error:"report_too_large"});
      }

      try {
        if (!await isWithinWriteLimit(request, env)) {
          return jsonResponse(request, env, 429, {error:"rate_limit_exceeded"});
        }
        await env.DB.batch(createReportStatements(env, report, id, createdAt));
        return jsonResponse(request, env, 201, {id, ref:report.ref});
      } catch (error) {
        console.error("Report save failed", error);
        return jsonResponse(request, env, 500, {error:"report_save_failed"});
      }
    }

    const match = url.pathname.match(/^\/reports\/([A-Za-z0-9_-]{22}|[a-f0-9]{32})$/);
    if (match && request.method === "GET") {
      try {
        const row = await env.DB.prepare(
          "SELECT payload FROM reports WHERE id = ?"
        ).bind(match[1]).first();
        if (!row) return jsonResponse(request, env, 404, {error:"report_not_found"});
        const report = JSON.parse(row.payload);
        report.inspector = "B.BENSBAA";
        return jsonResponse(request, env, 200, {report});
      } catch (error) {
        console.error("Report read failed", error);
        return jsonResponse(request, env, 500, {error:"report_read_failed"});
      }
    }

    return jsonResponse(request, env, 404, {error:"not_found"});
  }
};
