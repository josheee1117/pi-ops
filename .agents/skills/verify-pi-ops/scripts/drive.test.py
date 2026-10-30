#!/usr/bin/env python3
"""Check the driver's embedded notification assertions without starting a stack."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

DRIVER = Path(__file__).with_name('drive.sh').read_text()


def block(start):
    return DRIVER.split(start, 1)[1].split("\nPY\n", 1)[0]


class NotificationChecks(unittest.TestCase):
    def test_first_delivery_gate(self):
        code = block('if python3 - "$RUN_DIR/incident-detail.json" <<\'PY\'\n')
        with tempfile.TemporaryDirectory() as directory:
            detail = Path(directory) / 'detail.json'
            for status, expected in [('PENDING', 1), ('DELIVERED', 0)]:
                detail.write_text(json.dumps({'notifications': [{'type': 'INCIDENT_OPEN', 'status': status}]}))
                result = subprocess.run(['python3', '-c', code, str(detail)], capture_output=True, text=True)
                self.assertEqual(result.returncode, expected, result.stderr)
        gate = DRIVER.index('emit drill.openNotification')
        self.assertGreater(DRIVER.index('curl -fsS --max-time 5 -X POST "$DRILL/ok"', gate), gate)

    def test_empty_summary_fails(self):
        code = block('notice_out=$(BRIEF="$brief" python3 - <<\'PY\'\n')
        for summary, expected in [({}, 1), ({'whatHappened': 'Recovered'}, 0)]:
            result = subprocess.run(['python3', '-c', code], env={**os.environ, 'BRIEF': json.dumps({'summary': summary})}, capture_output=True, text=True)
            self.assertEqual(result.returncode, expected, result.stderr)
            self.assertEqual(json.loads(result.stdout)['ok'], expected == 0)
        self.assertIn('(( notice_rc == 0 )) || die drill', DRIVER)

    def test_sink_requires_each_identity_once(self):
        code = block('sink_out=$(SINK_JSON="$sink" DETAIL="$RUN_DIR/incident-detail.json" python3 - <<\'PY\'\n')
        item = lambda identity: {'notificationId': identity, 'idempotencyKey': identity, 'type': identity}
        with tempfile.TemporaryDirectory() as directory:
            detail = Path(directory) / 'detail.json'
            detail.write_text(json.dumps({'notifications': [item('open'), item('recovered')]}))
            for items, expected in [([item('open'), item('recovered')], 0), ([item('open'), item('open')], 1), ([item('open')], 1)]:
                result = subprocess.run(['python3', '-c', code], env={**os.environ, 'DETAIL': str(detail), 'SINK_JSON': json.dumps({'items': items})}, capture_output=True, text=True)
                self.assertEqual(result.returncode, expected, result.stderr)
                self.assertEqual(json.loads(result.stdout)['ok'], expected == 0)


if __name__ == '__main__':
    unittest.main()
