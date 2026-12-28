import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createOidcAuthMiddleware, deriveStableCustomerId } from '../middleware/oidcAuth.js';
import { customerIdQuery, normalizeStoredCustomerId } from '../lib/data_manager/CustomerCollectionManager.js';

function makeMockIdentityLinkModel() {
  const rows = [];
  return {
    rows,
    findOne(filter) {
      return {
        async lean() {
          return rows.find((r) => r.issuer === filter.issuer && r.subject === filter.subject) || null;
        },
      };
    },
    findOneAndUpdate(filter, update) {
      return {
        async lean() {
          let row = rows.find((r) => r.issuer === filter.issuer && r.subject === filter.subject);
          if (!row) {
            row = { ...update.$setOnInsert, ...(update.$set || {}) };
            rows.push(row);
          } else if (update.$set) {
            Object.assign(row, update.$set);
          }
          return { ...row };
        },
      };
    },
  };
}

function invokeMiddleware(mw, headers = {}) {
  return new Promise((resolve) => {
    const req = { headers };
    const res = {
      statusCode: 200,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(data) {
        this.body = data;
        resolve({ nextCalled: false, req, res: this });
        return this;
      },
    };
    mw(req, res, () => resolve({ nextCalled: true, req, res }));
  });
}

test('oidcAuth verifies JWTs via discovery/JWKS, maps bootstrap & new identity links, and rejects bad tokens', async () => {
  const { publicKey, privateKey } = await generateKeyPair('EdDSA');
  const publicJwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'EdDSA', use: 'sig' };

  let issuer = '';
  const server = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/.well-known/openid-configuration') {
      res.end(JSON.stringify({ issuer, jwks_uri: `${issuer}/jwks.json` }));
      return;
    }
    if (req.url === '/jwks.json') {
      res.end(JSON.stringify({ keys: [publicJwk] }));
      return;
    }
    res.statusCode = 404;
    res.end('{}');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  issuer = `http://127.0.0.1:${server.address().port}`;

  try {
    const model = makeMockIdentityLinkModel();
    const mw = createOidcAuthMiddleware({
      env: {
        NODE_ENV: 'production',
        OIDC_ISSUER: issuer,
        OIDC_AUDIENCE: 'ahs-api',
        OIDC_BOOTSTRAP_LINKS: 'legacy-owner-sub=60000215',
      },
      identityLinkModel: model,
    });

    // Missing token -> 401
    const noTok = await invokeMiddleware(mw, {});
    assert.equal(noTok.nextCalled, false);
    assert.equal(noTok.res.statusCode, 401);

    // Bootstrap owner token -> maps to existing numeric customerId "60000215"
    const ownerJwt = await new SignJWT({ email: 'owner@example.com', name: 'Owner' })
      .setProtectedHeader({ alg: 'EdDSA', kid: 'k1' })
      .setIssuer(issuer)
      .setAudience('ahs-api')
      .setSubject('legacy-owner-sub')
      .setExpirationTime('5m')
      .sign(privateKey);
    const ownerRes = await invokeMiddleware(mw, { authorization: `Bearer ${ownerJwt}` });
    assert.equal(ownerRes.nextCalled, true);
    assert.equal(ownerRes.req.customerId, '60000215');
    assert.equal(ownerRes.req.auth.mode, 'oidc');
    assert.equal(model.rows.length, 1);

    // New user token -> auto-generates stable usr_* customerId
    const userJwt = await new SignJWT({ email: 'u@example.com', name: 'User' })
      .setProtectedHeader({ alg: 'EdDSA', kid: 'k1' })
      .setIssuer(issuer)
      .setAudience('ahs-api')
      .setSubject('new-user-sub')
      .setExpirationTime('5m')
      .sign(privateKey);
    const userRes = await invokeMiddleware(mw, { authorization: `Bearer ${userJwt}` });
    assert.equal(userRes.nextCalled, true);
    assert.equal(userRes.req.customerId, deriveStableCustomerId(issuer, 'new-user-sub'));
    assert.ok(userRes.req.customerId.startsWith('usr_'));

    // Wrong issuer & expired token -> 401
    const badIss = await new SignJWT({})
      .setProtectedHeader({ alg: 'EdDSA', kid: 'k1' })
      .setIssuer('https://wrong.example.com')
      .setAudience('ahs-api')
      .setSubject('legacy-owner-sub')
      .setExpirationTime('5m')
      .sign(privateKey);
    const badIssRes = await invokeMiddleware(mw, { authorization: `Bearer ${badIss}` });
    assert.equal(badIssRes.res.statusCode, 401);

    const expired = await new SignJWT({})
      .setProtectedHeader({ alg: 'EdDSA', kid: 'k1' })
      .setIssuer(issuer)
      .setAudience('ahs-api')
      .setSubject('legacy-owner-sub')
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(privateKey);
    const expiredRes = await invokeMiddleware(mw, { authorization: `Bearer ${expired}` });
    assert.equal(expiredRes.res.statusCode, 401);

    // Numeric legacy customerId helper compatibility
    assert.equal(normalizeStoredCustomerId('60000215'), 60000215);
    assert.equal(normalizeStoredCustomerId('usr_abc'), 'usr_abc');
    assert.deepEqual(customerIdQuery('60000215'), { $in: [60000215, '60000215'] });
    assert.equal(customerIdQuery('usr_abc'), 'usr_abc');
  } finally {
    server.close();
  }
});

test('oidcAuth supports dev bypass locally and refuses unconfigured production', async () => {
  const devMw = createOidcAuthMiddleware({ env: { NODE_ENV: 'development', DEV_BYPASS_CUSTOMER_ID: '60000215' } });
  const devRes = await invokeMiddleware(devMw, {});
  assert.equal(devRes.nextCalled, true);
  assert.equal(devRes.req.customerId, '60000215');
  assert.equal(devRes.req.auth.mode, 'dev_bypass');

  const prodMw = createOidcAuthMiddleware({ env: { NODE_ENV: 'production' } });
  const prodRes = await invokeMiddleware(prodMw, {});
  assert.equal(prodRes.nextCalled, false);
  assert.equal(prodRes.res.statusCode, 503);
});
