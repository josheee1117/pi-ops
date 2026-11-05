# Evidence and brief

Evidence is what the model and the on-call engineer are allowed to see. The center stores raw evidence, exposes a redacted and bounded "safe" view for reasoning and for the brief, and has a dedicated human-readable brief endpoint.

## Sub-features

- `GET /v1/ops/incidents/:id/evidence?view=safe` (default) masks secret-named fields and env arrays, and scans every string, so a credential inside a log line, a probe URL or a report sentence is masked while the troubleshooting text around it stays. It trims logs to `MODEL_SAFE_MAX_LOG_LINES` and bounds data size. Unlike the model context, it removes `source.snippet.data.text`.
- `GET /v1/ops/incidents/:id/evidence?view=raw` returns raw records for authorized debugging, except that source-snippet text remains hidden. Source-secret redaction also happens before storage, so raw cannot recover those values.
- `GET /v1/ops/incidents/:id/brief`: JSON brief with incident facts, plain-language summary, reports, sessions, safe evidence and the notification decision. The assembled object is redacted as a whole, so the JSON and the markdown both mask credentials found in logs, probe URLs and report prose. When merging uncertain repair actions into recovery suggestions, duplicate `修复：` prefixes are stripped to avoid stacking `修复尚未确定：修复：`.
- `GET /v1/ops/incidents/:id/brief?format=markdown`: the same content as the on-call document. Its last line says the `view=raw` read path is intranet-only, because the public gateway does not forward that endpoint.

## How to get to it (user POV)

The on-call engineer opens the brief, not the raw tables. The WeCom message ends with a complete `curl` that reads the brief and takes its token from `PI_OPS_OPERATOR_TOKEN`, so the token itself never travels in the message. That makes the brief the user-facing document.

## Driving it with drive.sh

- `drive.sh evidence` captures `incident-brief.md`, `evidence-safe.json` and `evidence-raw.json` for the current run's Incident.
- `drill.investigation` reports the evidence kinds the center collected; `drill.notice` reports the summary the brief produced.
- The brief masks credentials that sit inside log lines, probe URLs and report sentences, so a probe URL carrying `token=` shows `[redacted]` while the host and path around it keep the troubleshooting value. The health drill's own evidence carries no credential, so a marker will not appear in a routine run. To check this rule, feed a log line or report that contains one; running the two redaction test files is the smaller substitute (`redaction.test.ts` and `secret-redaction.test.ts` under `apps/agent/src/__tests__/`), and neither replaces a live read of the brief.

Passing end state: for a health failure, safe and raw evidence both list `http.probe`, `docker.inspect` and `docker.logs`; `http.probe` shows `healthy=false` with the 503; the brief markdown opens with the incident id and carries a non-empty what-happened sentence and recovery steps.

## Source-snippet prerequisites and verification

The center reads `source.snippet` before investigation submission when evidence contains a Java application frame such as `at com.example.Fault.run(Fault.java:25)`. Configure `PI_OPS_SOURCE_ROOTS` as a JSON object whose key exactly matches the Incident's `service` and whose value is an absolute directory visible inside the Agent process. In Docker, mount that source checkout read-only and use its container path. The default compose stack provides no source mount, and the HTTP drill emits no Java stack, so `drill health` cannot exercise this path.

A found snippet is limited to 40 lines and 1500 characters and has `versionStatus=unchecked`, not a verified deployment version. Missing roots or files produce `missing`; an unrecognized method window or out-of-range stack line produces `drifted`. `matched` is not currently generated. `status=succeeded` alone does not mean source was found.

In an authorized isolated Java environment, trigger a real exception through the workload's business endpoint. Wait for investigation submission. Read safe evidence, raw evidence, brief JSON, and brief markdown with the operator token. Require a `source.snippet` with relative file, retained line range, and version metadata but no evidence `text` field. For a readable matching method, require `unchecked`. An authorized local database check may confirm that the frozen model context contains non-empty text, but export only a boolean and its length, not the body. Do not substitute an in-memory fixture for this live check.

The existing boundary tests are a separate, smaller check:

```bash
cd apps/agent
./node_modules/.bin/tsx --test src/__tests__/source-snippet.test.ts
```

They cover source limits, configuration, model visibility, and operator-output isolation. They do not prove the deployed source mount or a real Java fault path.

## Gotchas

- Safe and raw retain the same evidence identities but both deliberately omit source-snippet text. Missing text does not prove missing collection. Inspect `versionStatus` and, for dynamic requests, `evidenceAudits`.
- The safe view's log trimming is deliberate. Reasoning over a trimmed log must not be reported as having seen the full log.
- The brief is generated at read time from stored facts and the latest report. It reflects the incident's state now, which is why the captured `incident-brief.md` reads "已收到恢复事实" after recovery rather than the original open text.
- `data/` contains private SQLite copies and can include source text and frozen model contexts even when all exported API JSON hides them. Do not publish the run directory as a sanitized evidence bundle. Copies happen while containers run; use API JSON for observed state rather than claiming the copy is a consistent snapshot.
