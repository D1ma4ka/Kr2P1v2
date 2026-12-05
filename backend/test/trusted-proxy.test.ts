import assert from 'node:assert/strict';
import test from 'node:test';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';

test('forwarded client addresses are accepted only from the configured proxy peer', async () => {
  const proxyIp = '172.30.113.1';
  const clientIp = '198.51.100.10';
  const spoofedIp = '203.0.113.20';
  const requests = [
    {trustedProxyIp: undefined, peer: proxyIp, forwarded: clientIp, expected: proxyIp},
    {trustedProxyIp: proxyIp, peer: clientIp, forwarded: spoofedIp, expected: clientIp},
    {trustedProxyIp: proxyIp, peer: proxyIp, forwarded: clientIp, expected: clientIp},
  ];
  for (const {trustedProxyIp, peer, forwarded, expected} of requests) {
    const config = readConfig({LOG_LEVEL: 'silent', KRAPIVA_TRUSTED_PROXY_IP: trustedProxyIp});
    const app = buildApp(config);
    try {
      app.get('/peer', async request => ({ip: request.ip}));
      const response = await app.inject({
        url: '/peer',
        remoteAddress: peer,
        headers: {'x-forwarded-for': `${spoofedIp}, ${forwarded}`},
      });
      assert.equal(response.statusCode, 200);
      assert.equal(response.json().ip, expected);
    } finally {
      await app.close();
    }
  }
  assert.throws(() => readConfig({KRAPIVA_TRUSTED_PROXY_IP: '172.30.113.0/28'}));
});
