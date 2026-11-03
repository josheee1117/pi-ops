import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createEventStore } from '../store.js';
import { incidentBrief, renderIncidentBrief } from '../incident-brief.js';
import { MODEL_SAFE_MAX_LOG_LINES, toRuntimeSafeEvidence } from '../incident-context.js';
import { buildInvestigationPlan } from '../reasoning-strategy.js';
import { buildDelegationTask } from '../delegation-task.js';

const AT = '2026-11-02T10:00:00.000Z';
const SECRETS = ['FAKE_LOG_TOKEN', 'FAKE_DB_PASSWORD', 'FAKE_QUERY_TOKEN', 'FAKE_REPORT_TOKEN'];
const LOG_LINES = [
  '2026-11-02 10:00:00.000 INFO  o.a.c.RequestFilter : headers Authorization: Bearer FAKE_LOG_TOKEN',
  '2026-11-02 10:00:00.100 ERROR o.a.c.DataSourcePool : connect postgres://review:FAKE_DB_PASSWORD@db.internal:5432/orders failed',
];
const PROBE_URL = 'https://api.internal/orders?token=FAKE_QUERY_TOKEN&page=2';
const REPORT_TEXT = '调用 orders 接口时带上 Bearer FAKE_REPORT_TOKEN，返回 503。';

function seeded() {
  const store = createEventStore(':memory:');
  const incident = store.createIncident({
    service: 'orders', node_id: 'node-1', type: 'business.error', state: 'OPEN',
    fingerprint: 'f', first_seen: AT, last_seen: AT, event_count: 1, severity: 'error',
  });
  store.insertEvidence({
    id: 'evd-logs', incidentId: incident.id, nodeId: 'node-1', source: 'docker',
    kind: 'docker.logs', collectedAt: AT, status: 'succeeded', data: { lines: LOG_LINES },
  });
  store.insertEvidence({
    id: 'evd-probe', incidentId: incident.id, nodeId: 'node-1', source: 'health',
    kind: 'http.probe', collectedAt: AT, status: 'succeeded',
    data: { url: PROBE_URL, method: 'GET', status: 503, healthy: false },
  });
  const sessionId = 'isess-redact';
  const plan = { ...buildInvestigationPlan(`rj-inv-${sessionId}`, incident, 'delegated_analysis', AT), id: `iplan-${sessionId}` };
  const task = buildDelegationTask(plan);
  store.createInvestigationAttempt({
    reasoningJob: { id: `rj-inv-${sessionId}`, incidentId: incident.id, reasonerType: 'delegated_analysis', reasonerVersion: '1', createdAt: AT },
    plan,
    task,
    session: {
      id: sessionId, incidentId: incident.id, contextSnapshotHash: 'hash-1', delegationTaskId: task.id,
      runtimeRequestId: 'rreq-1', evidenceGeneration: 1, status: 'COMPLETED', createdAt: AT,
    },
  });
  store.insertInvestigationReport({
    id: 'irpt-redact', sessionId, schemaVersion: 1, hypothesis: REPORT_TEXT,
    supportingEvidenceIds: ['evd-logs'], contradictingEvidenceIds: [], confidence: 0.8,
    recommendation: REPORT_TEXT, createdAt: AT,
  });
  return { store, incident };
}

describe('detail output hides credentials', () => {
  it('redacts log, url and report secrets in the brief JSON and markdown', () => {
    const { store, incident } = seeded();
    try {
      const brief = incidentBrief(store, incident.id);
      assert.ok(brief);
      const json = JSON.stringify(brief);
      const markdown = renderIncidentBrief(brief);
      for (const secret of SECRETS) {
        assert.equal(json.includes(secret), false, `brief JSON leaks ${secret}`);
        assert.equal(markdown.includes(secret), false, `brief markdown leaks ${secret}`);
      }
      // Troubleshooting facts around the secret must survive.
      for (const kept of ['db.internal:5432/orders', 'api.internal/orders', 'RequestFilter']) {
        assert.ok(json.includes(kept), `brief JSON dropped ${kept}`);
        assert.ok(markdown.includes(kept), `brief markdown dropped ${kept}`);
      }
    } finally {
      store.close();
    }
  });

  it('redacts the same secrets in the model evidence view', () => {
    const safe = JSON.stringify(toRuntimeSafeEvidence({
      id: 'evd-logs', incidentId: 'inc-1', nodeId: 'node-1', source: 'docker', kind: 'docker.logs',
      collectedAt: AT, status: 'succeeded', data: { lines: LOG_LINES, url: PROBE_URL },
    }, MODEL_SAFE_MAX_LOG_LINES));
    for (const secret of SECRETS.slice(0, 3)) {
      assert.equal(safe.includes(secret), false, `model evidence leaks ${secret}`);
    }
    assert.ok(safe.includes('db.internal:5432/orders'));
  });

  it('says the raw evidence endpoint is internal only', () => {
    const { store, incident } = seeded();
    try {
      const brief = incidentBrief(store, incident.id);
      assert.ok(brief);
      const markdown = renderIncidentBrief(brief);
      assert.match(markdown, /完整证据读取：GET \/v1\/ops\/incidents\/[^\s]+\/evidence\?view=raw。/);
      assert.match(markdown, /仅内网/);
    } finally {
      store.close();
    }
  });
});
