# Pi-Ops

Event-driven AI operations platform for the test environment.

The core design is **dual-source observation**:

```text
Source-controlled application                     Third-party / black-box services
DataAsset RecordingStream/JFR                     Docker / Host / Logs / Health
             │                                                │
             │ high-semantic OpsEvent                         │ node observer event
             └───────────────────┐                  ┌─────────┘
                                 ▼                  ▼
                              pi-ops-agent
                         Event / Incident / Evidence
                                  │
                             Pi Reasoner
                                  │
                              Notification
```

Pi-Ops is not designed as an LLM that continuously reads every log line. Deterministic collectors detect important events, incidents are aggregated, evidence is collected on demand, and only then does Pi reason over the bounded evidence set.

## Repository layout

```text
.
├── apps/
│   ├── agent/                  # central pi-ops-agent
│   └── node-agent/             # one deterministic observer per managed host
├── packages/
│   └── protocol/               # canonical OpsEvent / Evidence / API contracts
├── test/
│   └── integration/            # cross-process and E2E scenarios
├── AGENTS.md                   # agent entry: commands, boundaries, verification
├── package.json
├── pnpm-workspace.yaml
└── tsconfig.base.json
```

### `apps/agent`

Central responsibilities:

- event ingress and persistence
- deterministic dedupe / Incident lifecycle
- evidence orchestration
- PiReasoner integration
- notification
- audit

### `apps/node-agent`

One instance per host. Responsibilities:

- Docker events / inspect / stats / bounded logs
- host memory / load / disk / OOM evidence
- HTTP health probes
- future read-only middleware adapters
- typed evidence API

It is **not** an LLM agent.

### `packages/protocol`

The one shared contract between applications and node agents. Do not copy protocol models independently into each app.

## v0.1 security boundary

v0.1 is observation-first and read-only:

```text
allowed:
  observe / query / analyze / notify

not allowed:
  arbitrary shell
  restart / kill / redeploy
  file modification
  DB writes
  JVM configuration mutation
```

Future controlled remediation requires a separate ADR and policy/approval/audit design.

## Runtime / infrastructure boundary

This repository contains application source code and application-level Docker artifacts.

Infrastructure desired state remains in:

```text
josheee1117/test-infra
```

That repository owns Ansible, server-side Compose/runtime configuration, global Nginx and deployment topology.

DataAsset RecordingStream implementation lives in the DataAsset repository; Pi-Ops owns the event wire contract and receiving/incident/evidence pipeline. DataAsset posts `EventBatch` with `producer.type=application` to central `POST /v1/events` using the shared protocol. The JFR callback never performs HTTP: it offers onto a bounded in-memory queue and a single-flight async sender flushes batches of at most 1000 events. Accepted JFR OpsEvents are projected by Pi-Ops into canonical `jfr.signal` Evidence (push-derived; Pi Runtime cannot request or control JFR).

## Reasoner selection

The control plane does not call a model. `PI_OPS_REASONER_TYPE=fake` is the only in-process mode: FakeReasoner returns fixed output and needs no credentials. `PI_OPS_REASONER_TYPE=pi` fails at startup. Model calls go to the external Pi Runtime when its URL, token, and callback URL are all set (ADR-0029).

A runtime or model outage fails only the investigation. Event ingest, Incident aggregation, and Evidence collection continue.

## Notification

Set `PI_OPS_NOTIFICATION_WEBHOOK_KIND=wecom` and `PI_OPS_NOTIFICATION_WEBHOOK_URL` to the enterprise WeCom group robot webhook; the default `generic` kind keeps the existing JSON webhook behavior.
Keep the webhook URL (including its key) only in the server `.env`, never in Git or logs.

## Setup

```bash
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
```

[`AGENTS.md`](AGENTS.md) has the commands, the code-as-source-of-truth boundary, and the verification entry point. See `CONTRIBUTING.md` for the contribution rules and `SECURITY.md` for the security boundary.

## Verifying a change

`.agents/skills/verify-pi-ops/SKILL.md` drives the local stack and proves the fault → Incident → diagnosis → notification chain, leaving evidence outside the repo. Claude Code reads the same skill through `.claude/skills/verify-pi-ops`. The per-feature journeys and their known limits are in its `features/`.
