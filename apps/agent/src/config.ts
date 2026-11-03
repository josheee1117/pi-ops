/** Configuration loaded from environment variables. Secrets are never defaulted in code. */

import { loadSourceRoots, type SourceRoots } from './source-roots.js';

export interface NodeAgentEndpoint {
  nodeId: string;
  url: string;
  token: string;
}

export interface AgentConfig {
  port: number;
  notificationPolicyPath?: string;
  incidentDetailsBaseUrl?: string;
  ingestToken: string;
  operatorToken: string;
  sqlitePath: string;
  nodeId: string;
  /** Maximum request body size in bytes (default 1 MB). */
  maxBodySize: number;
  /** Aggregation window in milliseconds. Events with the same fingerprint
   *  arriving within this window join the same incident. (default 5 min) */
  aggregationWindowMs: number;
  /** Node-agent endpoints keyed by node identity. */
  nodeAgents: Map<string, NodeAgentEndpoint>;
  /** Timeout for one typed evidence request. */
  evidenceTimeoutMs: number;
  /** Maximum response body accepted from a node agent. */
  evidenceMaxResponseBytes: number;
  /** Bounded log lines requested by deterministic evidence plans. */
  evidenceLogsMaxLines: number;
  /** Poll interval for durable evidence jobs. */
  evidenceJobPollIntervalMs: number;
  /** Maximum unexpected orchestration attempts per job. */
  evidenceJobMaxAttempts: number;
  /** Maximum jobs processed in one drain. */
  evidenceJobBatchSize: number;
  /** Maximum pending Events replayed in one startup transaction. */
  eventReplayBatchSize: number;
  /** Poll interval for durable reasoning jobs. */
  reasoningJobPollIntervalMs: number;
  /** Timeout for one Reasoner invocation. */
  reasoningTimeoutMs: number;
  /** Maximum reasoning jobs processed in one drain. */
  reasoningJobBatchSize: number;
  /** Reasoner selected for newly created ReasoningJobs. Only fake remains in-process (ADR-0029). */
  reasonerType: 'fake';
  /** Maximum IncidentContext JSON bytes sent to the model. */
  reasoningMaxContextBytes: number;
  /** Maximum evidence items included in IncidentContext. */
  reasoningMaxEvidenceItems: number;
  /** Maximum log lines retained per evidence item. */
  reasoningMaxLogLines: number;
  /** Canonical: all of URL/token/callback are set. */
  externalRuntimeEnabled: boolean;
  /** External Pi Runtime base URL. When unset, investigation submit stays local/no-op. */
  piRuntimeUrl?: string;
  /** Bearer token shared with Pi Runtime. Never logged. */
  piRuntimeToken?: string;
  piRuntimeTimeoutMs?: number;
  piRuntimeCallbackUrl?: string;
  notificationWebhookUrl?: string;
  notificationWebhookToken?: string;
  notificationWebhookKind?: 'generic' | 'wecom';
  notificationTimeoutMs?: number;
  notificationMaxResponseBytes?: number;
  notificationJobPollIntervalMs?: number;
  notificationJobMaxAttempts?: number;
  notificationJobBatchSize?: number;
  /** Bounded InvestigationSession retries for the same context snapshot. */
  investigationRetryMaxAttempts: number;
  /** Minimum delay between FAILED attempts of the same snapshot. */
  investigationRetryBackoffMs: number;
  /** SUBMITTED/RUNNING sessions older than this fail and may retry. */
  investigationStaleTimeoutMs: number;
  /** Read-only source root per service, keyed by Incident service. */
  sourceRoots: SourceRoots;
}

function parseDetailsBaseUrl(value: string): string {
  const url = new URL(value);
  const normalized = url.toString();
  // `https://host/?` keeps an empty query through serialization and would corrupt the
  // generated detail path, so reject by the serialized form instead of url.search/hash.
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password
    || /[?#]/.test(normalized) || value.length > 500) {
    throw new Error('PI_OPS_INCIDENT_DETAILS_BASE_URL must be an HTTP(S) base URL without credentials, query or fragment, at most 500 characters');
  }
  return normalized.replace(/\/$/, '');
}

function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

function integerEnv(
  key: string,
  fallback: number,
  options: { min?: number; max?: number } = {},
): number {
  const raw = process.env[key];
  const value = raw === undefined ? fallback : Number(raw);
  const min = options.min ?? 1;
  const max = options.max ?? Number.MAX_SAFE_INTEGER;
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${key} must be an integer between ${min} and ${max}`);
  }
  return value;
}

function parseNodeAgents(): Map<string, NodeAgentEndpoint> {
  const raw = process.env['PI_OPS_NODE_AGENTS'];
  if (!raw) return new Map();

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('PI_OPS_NODE_AGENTS must be valid JSON');
  }

  if (!Array.isArray(parsed)) {
    throw new Error('PI_OPS_NODE_AGENTS must be a JSON array');
  }

  const endpoints = new Map<string, NodeAgentEndpoint>();
  for (const item of parsed) {
    if (!item || typeof item !== 'object') {
      throw new Error('Each PI_OPS_NODE_AGENTS item requires nodeId, url, and token');
    }
    const candidate = item as Record<string, unknown>;
    const nodeId = candidate['nodeId'];
    const url = candidate['url'];
    const token = candidate['token'];
    if (
      typeof nodeId !== 'string' ||
      typeof url !== 'string' ||
      typeof token !== 'string' ||
      !nodeId ||
      !url ||
      !token
    ) {
      throw new Error('Each PI_OPS_NODE_AGENTS item requires nodeId, url, and token');
    }
    if (endpoints.has(nodeId)) {
      throw new Error(`Duplicate node-agent config for nodeId: ${nodeId}`);
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      throw new Error(`Invalid node-agent URL for nodeId: ${nodeId}`);
    }
    if (
      !['http:', 'https:'].includes(parsedUrl.protocol)
      || parsedUrl.username
      || parsedUrl.password
      || parsedUrl.search
      || parsedUrl.hash
    ) {
      throw new Error(`Invalid node-agent URL for nodeId: ${nodeId}`);
    }

    endpoints.set(nodeId, {
      nodeId,
      url: parsedUrl.toString().replace(/\/$/, ''),
      token,
    });
  }
  return endpoints;
}

export function loadConfig(): AgentConfig {
  const reasonerType = parseReasonerType();
  const notificationWebhookKind = process.env['PI_OPS_NOTIFICATION_WEBHOOK_KIND'] ?? 'generic';
  if (notificationWebhookKind !== 'generic' && notificationWebhookKind !== 'wecom') {
    throw new Error('PI_OPS_NOTIFICATION_WEBHOOK_KIND must be generic or wecom');
  }
  const incidentDetailsBaseUrl = process.env['PI_OPS_INCIDENT_DETAILS_BASE_URL']
    ? parseDetailsBaseUrl(process.env['PI_OPS_INCIDENT_DETAILS_BASE_URL'])
    : undefined;
  if (notificationWebhookKind === 'wecom' && process.env['PI_OPS_NOTIFICATION_WEBHOOK_URL'] && !incidentDetailsBaseUrl) {
    throw new Error('PI_OPS_INCIDENT_DETAILS_BASE_URL is required when PI_OPS_NOTIFICATION_WEBHOOK_KIND is wecom: set the base address the on-call person can open from their own terminal');
  }
  const ingestToken = requireEnv('PI_OPS_INGEST_TOKEN');
  const operatorToken = requireEnv('PI_OPS_OPERATOR_TOKEN');
  const externalRuntime = resolveExternalRuntimeSettings();
  assertDistinctTokens([
    { name: 'PI_OPS_INGEST_TOKEN', value: ingestToken },
    { name: 'PI_OPS_OPERATOR_TOKEN', value: operatorToken },
    ...(externalRuntime.externalRuntimeEnabled && externalRuntime.piRuntimeToken
      ? [{ name: 'PI_OPS_PI_RUNTIME_TOKEN', value: externalRuntime.piRuntimeToken }]
      : []),
  ]);
  return {
    port: integerEnv('PI_OPS_AGENT_PORT', 8080, { max: 65_535 }),
    ingestToken,
    operatorToken,
    sqlitePath: requireEnv('PI_OPS_SQLITE_PATH'),
    nodeId: process.env['PI_OPS_NODE_ID'] ?? 'default',
    maxBodySize: integerEnv('PI_OPS_MAX_BODY_SIZE', 1024 * 1024, {
      max: 1024 * 1024 * 1024,
    }),
    aggregationWindowMs: integerEnv('PI_OPS_AGGREGATION_WINDOW_MS', 5 * 60 * 1000, {
      max: 30 * 24 * 60 * 60 * 1000,
    }),
    nodeAgents: parseNodeAgents(),
    ...(incidentDetailsBaseUrl ? { incidentDetailsBaseUrl } : {}),
    ...(process.env['PI_OPS_NOTIFICATION_POLICY_PATH'] ? { notificationPolicyPath: process.env['PI_OPS_NOTIFICATION_POLICY_PATH'] } : {}),
    evidenceTimeoutMs: integerEnv('PI_OPS_EVIDENCE_TIMEOUT_MS', 5000, {
      max: 10 * 60 * 1000,
    }),
    evidenceMaxResponseBytes: integerEnv(
      'PI_OPS_EVIDENCE_MAX_RESPONSE_BYTES',
      1024 * 1024,
      { max: 100 * 1024 * 1024 },
    ),
    evidenceLogsMaxLines: integerEnv('PI_OPS_EVIDENCE_LOGS_MAX_LINES', 200, {
      max: 100_000,
    }),
    evidenceJobPollIntervalMs: integerEnv('PI_OPS_EVIDENCE_JOB_POLL_INTERVAL_MS', 1000, {
      max: 60 * 60 * 1000,
    }),
    evidenceJobMaxAttempts: integerEnv('PI_OPS_EVIDENCE_JOB_MAX_ATTEMPTS', 3, {
      max: 100,
    }),
    evidenceJobBatchSize: integerEnv('PI_OPS_EVIDENCE_JOB_BATCH_SIZE', 10, {
      max: 1000,
    }),
    eventReplayBatchSize: integerEnv('PI_OPS_EVENT_REPLAY_BATCH_SIZE', 100, {
      max: 10_000,
    }),
    reasoningJobPollIntervalMs: integerEnv('PI_OPS_REASONING_JOB_POLL_INTERVAL_MS', 2000, {
      max: 60 * 60 * 1000,
    }),
    reasoningTimeoutMs: integerEnv('PI_OPS_REASONING_TIMEOUT_MS', 5000, {
      max: 10 * 60 * 1000,
    }),
    reasoningJobBatchSize: integerEnv('PI_OPS_REASONING_JOB_BATCH_SIZE', 10, {
      max: 1000,
    }),
    reasonerType,
    reasoningMaxContextBytes: integerEnv('PI_OPS_REASONING_MAX_CONTEXT_BYTES', 32_768, {
      min: 1024,
      max: 1_000_000,
    }),
    reasoningMaxEvidenceItems: integerEnv('PI_OPS_REASONING_MAX_EVIDENCE_ITEMS', 12, {
      max: 50,
    }),
    reasoningMaxLogLines: integerEnv('PI_OPS_REASONING_MAX_LOG_LINES', 50, {
      max: 500,
    }),
    externalRuntimeEnabled: externalRuntime.externalRuntimeEnabled,
    ...(externalRuntime.externalRuntimeEnabled
      ? {
        piRuntimeUrl: externalRuntime.piRuntimeUrl,
        piRuntimeToken: externalRuntime.piRuntimeToken,
        piRuntimeCallbackUrl: externalRuntime.piRuntimeCallbackUrl,
      }
      : {}),
    piRuntimeTimeoutMs: integerEnv('PI_OPS_PI_RUNTIME_TIMEOUT_MS', 5000, {
      max: 10 * 60 * 1000,
    }),
    ...(process.env['PI_OPS_NOTIFICATION_WEBHOOK_URL']
      ? { notificationWebhookUrl: process.env['PI_OPS_NOTIFICATION_WEBHOOK_URL'] }
      : {}),
    ...(process.env['PI_OPS_NOTIFICATION_WEBHOOK_TOKEN']
      ? { notificationWebhookToken: process.env['PI_OPS_NOTIFICATION_WEBHOOK_TOKEN'] }
      : {}),
    notificationWebhookKind,
    notificationTimeoutMs: integerEnv('PI_OPS_NOTIFICATION_TIMEOUT_MS', 3000, {
      max: 60_000,
    }),
    notificationMaxResponseBytes: integerEnv('PI_OPS_NOTIFICATION_MAX_RESPONSE_BYTES', 8192, {
      max: 1024 * 1024,
    }),
    notificationJobPollIntervalMs: integerEnv('PI_OPS_NOTIFICATION_JOB_POLL_INTERVAL_MS', 1000, {
      max: 60 * 60 * 1000,
    }),
    notificationJobMaxAttempts: integerEnv('PI_OPS_NOTIFICATION_JOB_MAX_ATTEMPTS', 5, {
      max: 100,
    }),
    notificationJobBatchSize: integerEnv('PI_OPS_NOTIFICATION_JOB_BATCH_SIZE', 20, {
      max: 1000,
    }),
    investigationRetryMaxAttempts: integerEnv('PI_OPS_INVESTIGATION_RETRY_MAX_ATTEMPTS', 3, {
      max: 20,
    }),
    investigationRetryBackoffMs: integerEnv('PI_OPS_INVESTIGATION_RETRY_BACKOFF_MS', 5000, {
      min: 0,
      max: 60 * 60 * 1000,
    }),
    investigationStaleTimeoutMs: integerEnv('PI_OPS_INVESTIGATION_STALE_TIMEOUT_MS', 15 * 60 * 1000, {
      max: 7 * 24 * 60 * 60 * 1000,
    }),
    sourceRoots: loadSourceRoots(),
  };
}

export function resolveExternalRuntimeSettings(env: NodeJS.ProcessEnv = process.env): {
  externalRuntimeEnabled: boolean;
  piRuntimeUrl?: string;
  piRuntimeToken?: string;
  piRuntimeCallbackUrl?: string;
} {
  const url = present(env['PI_OPS_PI_RUNTIME_URL']);
  const token = present(env['PI_OPS_PI_RUNTIME_TOKEN']);
  const callback = present(env['PI_OPS_PI_RUNTIME_CALLBACK_URL']);
  const count = [url, token, callback].filter(Boolean).length;
  if (count === 0) return { externalRuntimeEnabled: false };
  if (count === 3 && url && token && callback) {
    return {
      externalRuntimeEnabled: true,
      piRuntimeUrl: url,
      piRuntimeToken: token,
      piRuntimeCallbackUrl: callback,
    };
  }
  throw new Error(
    'PI_OPS_PI_RUNTIME_URL, PI_OPS_PI_RUNTIME_TOKEN, and PI_OPS_PI_RUNTIME_CALLBACK_URL must all be set together',
  );
}

function present(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function assertDistinctTokens(tokens: Array<{ name: string; value: string }>): void {
  for (let i = 0; i < tokens.length; i += 1) {
    for (let j = i + 1; j < tokens.length; j += 1) {
      if (tokens[i]!.value === tokens[j]!.value) {
        throw new Error(`${tokens[i]!.name} and ${tokens[j]!.name} must be distinct`);
      }
    }
  }
}

function parseReasonerType(): 'fake' {
  const raw = process.env['PI_OPS_REASONER_TYPE'] ?? 'fake';
  if (raw === 'pi') {
    throw new Error("reasonerType 'pi' removed in ADR-0029; use external Pi Runtime");
  }
  if (raw !== 'fake') {
    throw new Error('PI_OPS_REASONER_TYPE must be fake');
  }
  return raw;
}
