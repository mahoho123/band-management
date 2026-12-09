import { mkdir, writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { io, Socket } from "socket.io-client";

type Credential = { memberId: number; password: string };
type Metric = {
  operation: string;
  durationMs: number;
  ok: boolean;
  status?: number;
  error?: string;
};
type DeviceResult = {
  deviceId: number;
  ok: boolean;
  metrics: Metric[];
  socketConnected: boolean;
  error?: string;
};

type Config = {
  baseUrl: string;
  bandId: number;
  devices: number;
  credentials: Credential[];
  timeoutMs: number;
  allowWrites: boolean;
  eventId?: number;
  memberId?: number;
};

const arg = (name: string, fallback?: string) => {
  const prefix = `--${name}=`;
  const value = process.argv.find(item => item.startsWith(prefix));
  return value ? value.slice(prefix.length) : fallback;
};

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function parseCredentials(): Credential[] {
  const raw = requiredEnv("LOAD_TEST_MEMBER_CREDENTIALS");
  const parsed = JSON.parse(raw) as Record<string, string> | Credential[];
  const credentials = Array.isArray(parsed)
    ? parsed
    : Object.entries(parsed).map(([memberId, password]) => ({
        memberId: Number(memberId),
        password,
      }));
  if (
    !credentials.length ||
    credentials.some(item => !Number.isInteger(item.memberId) || !item.password)
  ) {
    throw new Error(
      'LOAD_TEST_MEMBER_CREDENTIALS must be JSON like {"12":"password"} or [{"memberId":12,"password":"password"}]'
    );
  }
  return credentials;
}

function inputParam(input: unknown): string {
  return encodeURIComponent(JSON.stringify({ json: input }));
}

function parseSetCookies(response: Response): string[] {
  const values =
    typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : (response.headers.get("set-cookie") ?? "")
          .split(/,(?=[^;]+=[^;]+)/g)
          .filter(Boolean);
  return values.map(value => value.split(";", 1)[0]).filter(Boolean);
}

class CookieJar {
  private readonly values = new Map<string, string>();

  update(response: Response) {
    for (const cookie of parseSetCookies(response)) {
      const separator = cookie.indexOf("=");
      if (separator > 0)
        this.values.set(
          cookie.slice(0, separator),
          cookie.slice(separator + 1)
        );
    }
  }

  header(): string {
    return [...this.values.entries()]
      .map(([key, value]) => `${key}=${value}`)
      .join("; ");
  }
}

async function request(
  config: Config,
  jar: CookieJar,
  procedure: string,
  input: unknown,
  method: "GET" | "POST"
): Promise<{ response: Response; body: any; durationMs: number }> {
  const url = `${config.baseUrl}/api/trpc/${procedure}${method === "GET" ? `?input=${inputParam(input)}` : ""}`;
  const started = performance.now();
  const response = await fetch(url, {
    method,
    headers: {
      "content-type": "application/json",
      ...(jar.header() ? { cookie: jar.header() } : {}),
    },
    body: method === "POST" ? JSON.stringify({ json: input }) : undefined,
    signal: AbortSignal.timeout(config.timeoutMs),
  });
  const durationMs = performance.now() - started;
  jar.update(response);
  const body = await response.json().catch(() => null);
  return { response, body, durationMs };
}

function errorMessage(body: any): string {
  return (
    body?.[0]?.error?.json?.message ??
    body?.error?.json?.message ??
    body?.error?.message ??
    "request failed"
  );
}

async function measure(
  config: Config,
  jar: CookieJar,
  metrics: Metric[],
  operation: string,
  procedure: string,
  input: unknown,
  method: "GET" | "POST" = "GET"
) {
  try {
    const { response, body, durationMs } = await request(
      config,
      jar,
      procedure,
      input,
      method
    );
    const ok = response.ok && !body?.error && !body?.[0]?.error;
    metrics.push({
      operation,
      durationMs,
      ok,
      status: response.status,
      ...(ok ? {} : { error: errorMessage(body) }),
    });
    if (!ok) throw new Error(`${operation}: ${errorMessage(body)}`);
    return body;
  } catch (error) {
    const existing = metrics.findLast(
      metric => metric.operation === operation && !metric.error
    );
    if (!existing)
      metrics.push({
        operation,
        durationMs: 0,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    throw error;
  }
}

function connectSocket(
  config: Config
): Promise<{ socket: Socket; durationMs: number }> {
  return new Promise((resolve, reject) => {
    const started = performance.now();
    const socket = io(config.baseUrl, {
      path: "/socket.io",
      transports: ["websocket", "polling"],
      reconnection: false,
      timeout: config.timeoutMs,
    });
    const timer = setTimeout(() => {
      socket.disconnect();
      reject(new Error("socket connection timeout"));
    }, config.timeoutMs + 100);
    socket.once("connect", () => {
      clearTimeout(timer);
      resolve({ socket, durationMs: performance.now() - started });
    });
    socket.once("connect_error", error => {
      clearTimeout(timer);
      socket.disconnect();
      reject(error);
    });
  });
}

async function runDevice(
  config: Config,
  deviceId: number
): Promise<DeviceResult> {
  const jar = new CookieJar();
  const metrics: Metric[] = [];
  const credential = config.credentials[deviceId % config.credentials.length];
  let socket: Socket | undefined;
  let socketConnected = false;
  try {
    await measure(
      config,
      jar,
      metrics,
      "login member list",
      "band.getLoginMembers",
      { bandId: config.bandId }
    );
    await measure(
      config,
      jar,
      metrics,
      "member login",
      "band.verifyMemberPassword",
      {
        memberId: credential.memberId,
        password: credential.password,
        bandId: config.bandId,
      },
      "POST"
    );

    const month = new Date().toISOString().slice(0, 7);
    await Promise.all([
      measure(config, jar, metrics, "members", "band.getMembers", {
        bandId: config.bandId,
      }),
      measure(config, jar, metrics, "events by month", "band.getEvents", {
        bandId: config.bandId,
        month,
      }),
      measure(config, jar, metrics, "holidays", "band.getHolidays", {
        bandId: config.bandId,
      }),
      measure(
        config,
        jar,
        metrics,
        "unread notifications",
        "band.getUnreadNotifications",
        { bandId: config.bandId }
      ),
    ]);

    const connected = await connectSocket(config);
    socket = connected.socket;
    socketConnected = true;
    metrics.push({
      operation: "Socket.IO connect",
      durationMs: connected.durationMs,
      ok: true,
    });

    if (config.allowWrites) {
      if (!config.eventId || !config.memberId) {
        throw new Error(
          "LOAD_TEST_ALLOW_WRITES=true requires --event-id and --member-id"
        );
      }
      await measure(
        config,
        jar,
        metrics,
        "attendance write",
        "band.setAttendance",
        {
          bandId: config.bandId,
          eventId: config.eventId,
          memberId: config.memberId,
          status: "unknown",
        },
        "POST"
      );
    }
    return { deviceId, ok: true, metrics, socketConnected };
  } catch (error) {
    return {
      deviceId,
      ok: false,
      metrics,
      socketConnected,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    socket?.disconnect();
  }
}

function percentile(values: number[], percentileValue: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(
    sorted.length - 1,
    Math.ceil((percentileValue / 100) * sorted.length) - 1
  );
  return sorted[Math.max(0, index)];
}

function markdownReport(
  config: Config,
  results: DeviceResult[],
  elapsedMs: number
): string {
  const metrics = results.flatMap(result => result.metrics);
  const successful = metrics.filter(metric => metric.ok);
  const operationNames = [...new Set(metrics.map(metric => metric.operation))];
  const errors =
    metrics.filter(metric => !metric.ok).length +
    results.filter(result => result.error).length;
  const lines = [
    `# Band 管理系統 staging load test`,
    ``,
    `- Target: \`${config.baseUrl}\``,
    `- Band ID: ${config.bandId}`,
    `- Virtual devices: ${config.devices}`,
    `- Credentials: ${config.credentials.length} member credential(s), round-robin reuse`,
    `- Write mode: ${config.allowWrites ? "enabled (unknown attendance only)" : "disabled (read-only)"}`,
    `- Wall time: ${elapsedMs.toFixed(1)} ms`,
    `- Device success rate: ${((100 * results.filter(result => result.ok).length) / results.length).toFixed(2)}%`,
    `- Error rate: ${((100 * errors) / Math.max(1, metrics.length)).toFixed(2)}%`,
    `- Throughput: ${(results.length / (elapsedMs / 1000)).toFixed(2)} device sessions/sec`,
    ``,
    `| Operation | Count | p50 (ms) | p95 (ms) | Errors |`,
    `|---|---:|---:|---:|---:|`,
  ];
  for (const operation of operationNames) {
    const items = metrics.filter(metric => metric.operation === operation);
    const durations = items
      .filter(metric => metric.ok)
      .map(metric => metric.durationMs);
    lines.push(
      `| ${operation} | ${items.length} | ${percentile(durations, 50).toFixed(1)} | ${percentile(durations, 95).toFixed(1)} | ${items.filter(metric => !metric.ok).length} |`
    );
  }
  lines.push(
    "",
    "> Note: this script measures server/API and Socket.IO timings. Browser UI reaction time requires a real browser crawl and is not inferred from API latency."
  );
  return `${lines.join("\n")}\n`;
}

async function main() {
  const devices = Number(arg("devices", "50"));
  if (![50, 100].includes(devices))
    throw new Error("Use --devices=50 or --devices=100");
  const config: Config = {
    baseUrl: requiredEnv("LOAD_TEST_BASE_URL").replace(/\/$/, ""),
    bandId: Number(process.env.LOAD_TEST_BAND_ID ?? "1"),
    devices,
    credentials: parseCredentials(),
    timeoutMs: Number(process.env.LOAD_TEST_TIMEOUT_MS ?? "15000"),
    allowWrites: process.env.LOAD_TEST_ALLOW_WRITES === "true",
    eventId: process.env.LOAD_TEST_EVENT_ID
      ? Number(process.env.LOAD_TEST_EVENT_ID)
      : undefined,
    memberId: process.env.LOAD_TEST_MEMBER_ID
      ? Number(process.env.LOAD_TEST_MEMBER_ID)
      : undefined,
  };
  if (
    config.baseUrl.includes("manus.computer") ||
    config.baseUrl.includes("localhost")
  ) {
    console.warn(
      "Warning: target looks like preview/local, not an independent staging environment."
    );
  }

  const started = performance.now();
  const results = await Promise.all(
    Array.from({ length: devices }, (_, deviceId) =>
      runDevice(config, deviceId)
    )
  );
  const elapsedMs = performance.now() - started;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outputDir = process.env.LOAD_TEST_OUTPUT_DIR ?? "load-test-results";
  await mkdir(outputDir, { recursive: true });
  const jsonPath = `${outputDir}/load-test-${devices}-${stamp}.json`;
  const markdownPath = `${outputDir}/load-test-${devices}-${stamp}.md`;
  await writeFile(
    jsonPath,
    JSON.stringify({ config, elapsedMs, results }, null, 2)
  );
  await writeFile(markdownPath, markdownReport(config, results, elapsedMs));
  console.log(
    JSON.stringify(
      {
        jsonPath,
        markdownPath,
        devices,
        elapsedMs,
        successfulDevices: results.filter(result => result.ok).length,
      },
      null,
      2
    )
  );
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
