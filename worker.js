const DEFAULT_SITE_ORIGIN = "https://belguidoumlazhar28-commits.github.io";
const MAX_REPORT_BYTES = 200000;
const MAX_REQUESTS_PER_HOUR = 20;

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
    "Access-Control-Allow-Headers": "Content-Type",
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

function isValidReport(report) {
  if (!isStringRecord(report, ["company", "ref", "datetime", "inspector", "notes"])) return false;
  const sections = [
    {key:"lines", fields:["line", "status", "observation"]},
    {key:"faults", fields:["ligne", "panne", "action", "status"]},
    {key:"tasks", fields:["task", "done"]},
    {key:"parts", fields:["name", "specs", "qty"]}
  ];
  const optionalFields = {
    faults:["technicians", "downtime"],
    tasks:["technicians"]
  };
  return sections.every(section => Array.isArray(report[section.key]) &&
    report[section.key].length <= 500 &&
    report[section.key].every(item => isStringRecord(item, section.fields) &&
      (optionalFields[section.key] || []).every(field =>
        item[field] === undefined || typeof item[field] === "string")));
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

      try {
        if (!await isWithinWriteLimit(request, env)) {
          return jsonResponse(request, env, 429, {error:"rate_limit_exceeded"});
        }
        const id = createReportId();
        report.ref = `GHL-${getReferenceDate(report.ref)}-${id}`;
        report.inspector = "B.BENSBAA";
        await env.DB.prepare(
          "INSERT INTO reports (id, ref, payload, created_at) VALUES (?, ?, ?, ?)"
        ).bind(id, report.ref, JSON.stringify(report), new Date().toISOString()).run();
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
