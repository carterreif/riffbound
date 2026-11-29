const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync(require.resolve('../public/index.html'), 'utf8');

test('one nonblocking Cloudflare visitor beacon is installed after the game scripts', () => {
  const beacons = [...html.matchAll(/<script\b[^>]*src="https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js"[^>]*><\/script>/g)];
  assert.equal(beacons.length, 1, 'Do not double-count visits');
  const beacon = beacons[0][0];
  assert.match(beacon, /type="module"/);
  const config = JSON.parse(/data-cf-beacon='([^']+)'/.exec(beacon)[1]);
  assert.deepEqual(config, { token: 'ca537a215b944d4ab0a364c6e8f5665c' });
  assert.ok(beacons[0].index > html.indexOf('<script src="offline.js"></script>'));
  assert.ok(beacons[0].index < html.indexOf('</body>'));
});

test('analytics is not a required offline asset or intercepted by the game cache', () => {
  const sandbox = { self: {} };
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/offline-assets.js'), 'utf8'), sandbox);
  const manifest = sandbox.self.RiffOfflineAssets;
  assert.equal(manifest.version, 'riffbound-offline-v203-1');
  assert.ok(manifest.files.every(file => !/cloudflareinsights|beacon\.min\.js|^https?:/.test(file)));
  const worker = fs.readFileSync(require.resolve('../public/sw.js'), 'utf8');
  assert.match(worker, /url\.origin!==base\.origin\)return/);
});
