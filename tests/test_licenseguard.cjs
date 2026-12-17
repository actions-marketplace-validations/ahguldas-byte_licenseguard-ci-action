const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { isDenied, scanWorkspaceLicenses, buildSbomReport } = require('../src/scanner');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'licguard-'));
fs.writeFileSync(
  path.join(tmp, 'package-lock.json'),
  JSON.stringify({
    name: 'demo-app',
    lockfileVersion: 3,
    packages: {
      '': { name: 'demo-app', version: '1.0.0', license: 'MIT' },
      'node_modules/good-pkg': { version: '1.2.0', license: 'MIT' },
      'node_modules/dual-pkg': { version: '2.0.0', license: '(MIT OR GPL-3.0-only)' },
      'node_modules/bad-gpl': { version: '3.1.0', license: 'GPL-3.0-only' },
      'node_modules/bad-agpl': { version: '0.9.0', license: 'AGPL-3.0-or-later' },
    },
  }),
  'utf8'
);

assert.strictEqual(isDenied('MIT', ['GPL', 'AGPL']), false);
assert.strictEqual(isDenied('(MIT OR GPL-3.0-only)', ['GPL', 'AGPL']), false);
assert.strictEqual(isDenied('GPL-3.0-only', ['GPL', 'AGPL']), true);
assert.strictEqual(isDenied('AGPL-3.0-or-later', ['GPL', 'AGPL']), true);

const r1 = scanWorkspaceLicenses(tmp);
assert.strictEqual(r1.packagesScanned, 4);
assert.strictEqual(r1.violationsCount, 2);

const r2 = scanWorkspaceLicenses(tmp, { allowPackages: ['bad-gpl'] });
assert.strictEqual(r2.violationsCount, 1);

const sbom = buildSbomReport(r1);
assert.strictEqual(sbom.spdxVersion, 'SPDX-2.3');
assert.strictEqual(sbom.packages.length, 4);

fs.rmSync(tmp, { recursive: true, force: true });
console.log('LICENSEGUARD_CI_ALL_TESTS_PASSED');
