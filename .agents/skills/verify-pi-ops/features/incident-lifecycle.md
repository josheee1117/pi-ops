# Incident lifecycle

New events with the same fingerprint can join one Incident within the default 5-minute aggregation window. A bound active fault can also reuse its Incident across windows. Each newly linked event id increments `eventCount`; retransmitting the same id does not. A matching recovery fact moves the same Incident to `RECOVERED`.

## Sub-features

- Fingerprint and aggregation window decide whether an event opens an Incident or joins an existing one.
- State machine: an open event sets `OPEN`; a recovery event sets `RECOVERED`. The Incident keeps the same id across the transition.
- `eventCount` counts linked events, so it shows how many facts were folded into the record.
- The automatic reconciler reuses an active investigation session and stops after a completed session for that evidence generation. Failed attempts can retry, by default up to 3 attempts with a 5-second base backoff. A new evidence generation can also create a later session. Multiple sessions in the detail are not by themselves duplicate submission.
- The notification decision (`policyVersion`, `action`, `reason`, `facts`, `valueKeys`) is part of the Incident record and explains why a message was or was not sent.

## How to get to it (user POV)

The operator lists Incidents and opens one:

```bash
curl -fsS -H 'Authorization: Bearer local-operator-token' http://127.0.0.1:18080/v1/ops/incidents
curl -fsS -H 'Authorization: Bearer local-operator-token' http://127.0.0.1:18080/v1/ops/incidents/<id>
```

What the operator reads: one row per failure window with `state`, `eventCount`, `firstSeen`, `lastSeen`; the detail adds evidence, sessions and notification jobs.

## Driving it with drive.sh

`drive.sh drill health` covers the open and the recovery half of this feature:

- `drill.incident` proves the failure event opened a new `health.failure` Incident.
- `drill.recovery` proves `POST /ok` moved the same Incident to `RECOVERED`; the id does not change.
- The final `drill` line repeats `incidentId` and `state`, and `incident-detail.json` in the evidence contains `eventCount`, both timestamps, and the session list.

Passing end state: the Incident created by this run is `RECOVERED`, its `eventCount` is at least 2 (failure plus recovery), and it has exactly one session.

## Gotchas

- The health detector emits only transitions. Hold `/fail` across several probe intervals and expect `eventCount=1`, not a rising count. After `/ok`, expect 2. Testing repeated-event aggregation needs distinct event ids, not more failed probes.
- The driver selects a fresh Incident but does not independently assert uniqueness, initial OPEN state, or final `eventCount`. Check those in the saved detail when those behaviors changed. Its exactly-one-session assertion covers a successful first attempt, not retry recovery.
- If a `health.failure` Incident stays `OPEN` after `/ok`, inspect the node probe recovery and `PI_OPS_HEALTH_FAILURE_DURATION`. A recovery that reaches the center can still wait for an unambiguous matching active Incident.
- ADR-0030 makes health-target identity part of the fingerprint, so a re-failure after recovery creates a new Incident on purpose. Two Incidents for two separated failures are correct; two Incidents for one failure window are not.
- Reusing the SQLite data (`launch --keep-data`) can leave old Incidents in the list. The drill filters by `firstSeen` after the run start, but evidence files will then contain older history too. Prefer a fresh launch.
