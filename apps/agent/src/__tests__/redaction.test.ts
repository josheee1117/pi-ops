import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { redactSecretsInText } from '../redaction.js';

const CASES: Array<[string, string]> = [
  ['Invalid token: expired for user alice', 'Invalid token: [redacted] for user alice'],
  ['GET /orders?token=FAKE&page=2 -> 503', 'GET /orders?token=[redacted]&page=2 -> 503'],
  ['Producer{accessKey=[redacted], topic=orders, sslEnabled=false}', 'Producer{accessKey=[redacted], topic=orders, sslEnabled=false}'],
  ['password="fake pass word" retry=3', 'password=[redacted] retry=3'],
  ['{\\"password\\":\\"fake pass\\",\\"user\\":\\"alice\\"}', '{\\"password\\":[redacted],\\"user\\":\\"alice\\"}'],
  ['headers Authorization: Bearer FAKE_LOG_TOKEN', 'headers Authorization: [redacted]'],
  ['connect postgres://review:FAKE_DB_PASSWORD@db.internal:5432/orders failed',
    'connect postgres://review:[redacted]@db.internal:5432/orders failed'],
  ['Producer{accessKey=FAKE_AK, secretKey=FAKE_SK, topic=orders}', 'Producer{accessKey=[redacted], secretKey=[redacted], topic=orders}'],
  ['secret_key: FAKE_SK retry=3', 'secret_key: [redacted] retry=3'],
  ['jdbc user=alice pwd=FAKE_PWD ssl=true', 'jdbc user=alice pwd=[redacted] ssl=true'],
];

describe('text redaction stays fast on long single lines', () => {
  const size = 200_000;
  const inputs: Record<string, string> = {
    'long run of letters': 'a'.repeat(size),
    'unterminated escaped quote': `token=\\"${'a'.repeat(size)}`,
    'unterminated triple quote': `password="""${'a'.repeat(size)}`,
    'repeated escaped assignments': 'token=\\"x '.repeat(size / 10),
    'repeated plain assignments': 'token="x '.repeat(size / 10),
    'repeated triple quotes': 'password=""" '.repeat(size / 13),
  };
  for (const [name, input] of Object.entries(inputs)) {
    it(name, () => {
      const start = performance.now();
      redactSecretsInText(input);
      assert.ok(performance.now() - start < 1000, `took ${Math.round(performance.now() - start)}ms`);
    });
  }
});

describe('text redaction stops at the value', () => {
  for (const [input, expected] of CASES) {
    it(`redacts ${input}`, () => {
      assert.equal(redactSecretsInText(input), expected);
    });
  }

  it('leaves troubleshooting text after the value alone', () => {
    assert.equal(redactSecretsInText('Invalid token: expired for user alice'), 'Invalid token: [redacted] for user alice');
    assert.equal(redactSecretsInText('GET /orders?token=FAKE&page=2 -> 503'), 'GET /orders?token=[redacted]&page=2 -> 503');
    assert.ok(redactSecretsInText('{\\"password\\":\\"fake pass\\",\\"user\\":\\"alice\\"}').includes('alice'));
    assert.equal(redactSecretsInText('password="fake pass word" retry=3'), 'password=[redacted] retry=3');
  });

  it('never stacks redaction markers when run twice', () => {
    for (const [input, expected] of CASES) {
      assert.equal(redactSecretsInText(expected), expected, input);
      assert.doesNotMatch(redactSecretsInText(input), /\[redacted\]\]/, input);
    }
    for (const value of ['token=[redacted]', 'password: [redacted], retry=3', '{"secret":"[redacted]"}']) {
      assert.equal(redactSecretsInText(redactSecretsInText(value)), redactSecretsInText(value), value);
    }
  });
});
