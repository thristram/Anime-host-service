import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createOidcAuthMiddleware, generateCustomerId, parseIssuers } from '../middleware/oidcAuth.js';
import { customerIdQuery, normalizeStoredCustomerId } from '../lib/data_manager/CustomerCollectionManager.js';

function makeMockIdentityLinkModel() {
  const rows = [];
  return {
    rows,
    findOne(filter) {
      return {
        async lean() {
          return rows.find((r) => Object.entries(filter).every(([k, v]) => r[k] === v)) || null;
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

async function startMockOidcServer(kid) {
  const { publicKey, privateKey } = await generateKeyPair('EdDSA');
  const publicJwk = { ...(await exportJWK(publicKey)), kid, alg: 'EdDSA', use: 'sig' };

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
  return { server, issuer, privateKey, kid };
}

test('generateCustomerId returns unique random usr_<24-hex> IDs', () => {
  const id1 = generateCustomerId();
  const id2 = generateCustomerId();
  assert.match(id1, /^usr_[0-9a-f]{24}$/);
  assert.match(id2, /^usr_[0-9a-f]{24}$/);
  assert.notEqual(id1, id2);
});

test('parseIssuers normalizes and deduplicates comma-separated issuers', () => {
  assert.deepEqual(
    parseIssuers(' https://a.example.com/api/auth/ , https://b.example.com , https://a.example.com/api/auth '),
    ['https://a.example.com/api/auth', 'https://b.example.com']
  );
});

test('oidcAuth supports multi-issuer JWKS, bootstrap links, verified-email migration, and rejects untrusted issuers', async () => {
  const idp1 = await startMockOidcServer('k1');
  const idp2 = await startMockOidcServer('k2');
  const idp3 = await startMockOidcServer('k3');

  try {
    const model = makeMockIdentityLinkModel();
    const mw = createOidcAuthMiddleware({
      env: {
        NODE_ENV: 'production',
        OIDC_ISSUER: `${idp1.issuer},${idp2.issuer}`,
        OIDC_AUDIENCE: 'ahs-api',
        OIDC_BOOTSTRAP_LINKS: `${idp1.issuer}|legacy-owner-sub=usr_legacyowner000000000001`,
        OIDC_LINK_BY_VERIFIED_EMAIL: 'true',
      },
      identityLinkModel: model,
    });

    // Missing token -> 401
    const noTok = await invokeMiddleware(mw, {});
    assert.equal(noTok.nextCalled, false);
    assert.equal(noTok.res.statusCode, 401);

    // Bootstrap owner token on IdP 1 -> maps to explicit customerId
    const ownerJwt = await new SignJWT({ email: 'Owner@Example.com', email_verified: true, name: 'Owner' })
      .setProtectedHeader({ alg: 'EdDSA', kid: idp1.kid })
      .setIssuer(idp1.issuer)
      .setAudience('ahs-api')
      .setSubject('legacy-owner-sub')
      .setExpirationTime('5m')
      .sign(idp1.privateKey);
    const ownerRes = await invokeMiddleware(mw, { authorization: `Bearer ${ownerJwt}` });
    assert.equal(ownerRes.nextCalled, true);
    assert.equal(ownerRes.req.customerId, 'usr_legacyowner000000000001');
    assert.equal(ownerRes.req.auth.mode, 'oidc');
    assert.equal(model.rows[0].email, 'owner@example.com');

    // Same user logs in via IdP 2 with email_verified=true -> reuses exact customerId
    const ownerIdp2Jwt = await new SignJWT({ email: 'owner@example.com', email_verified: true, name: 'Owner New' })
      .setProtectedHeader({ alg: 'EdDSA', kid: idp2.kid })
      .setIssuer(idp2.issuer)
      .setAudience('ahs-api')
      .setSubject('new-provider-owner-sub')
      .setExpirationTime('5m')
      .sign(idp2.privateKey);
    const ownerIdp2Res = await invokeMiddleware(mw, { authorization: `Bearer ${ownerIdp2Jwt}` });
    assert.equal(ownerIdp2Res.nextCalled, true);
    assert.equal(ownerIdp2Res.req.customerId, 'usr_legacyowner000000000001');
    assert.equal(model.rows.length, 2);

    // Unverified matching email on IdP 2 -> MUST NOT hijack existing customerId
    const unverifiedJwt = await new SignJWT({ email: 'owner@example.com', email_verified: false, name: 'Spoof' })
      .setProtectedHeader({ alg: 'EdDSA', kid: idp2.kid })
      .setIssuer(idp2.issuer)
      .setAudience('ahs-api')
      .setSubject('spoof-sub')
      .setExpirationTime('5m')
      .sign(idp2.privateKey);
    const unverifiedRes = await invokeMiddleware(mw, { authorization: `Bearer ${unverifiedJwt}` });
    assert.equal(unverifiedRes.nextCalled, true);
    assert.match(unverifiedRes.req.customerId, /^usr_[0-9a-f]{24}$/);
    assert.notEqual(unverifiedRes.req.customerId, 'usr_legacyowner000000000001');

    // Untrusted 3rd issuer -> 401
    const untrustedJwt = await new SignJWT({ email: 'owner@example.com', email_verified: true })
      .setProtectedHeader({ alg: 'EdDSA', kid: idp3.kid })
      .setIssuer(idp3.issuer)
      .setAudience('ahs-api')
      .setSubject('sub-3')
      .setExpirationTime('5m')
      .sign(idp3.privateKey);
    const untrustedRes = await invokeMiddleware(mw, { authorization: `Bearer ${untrustedJwt}` });
    assert.equal(untrustedRes.res.statusCode, 401);

    // Expired token -> 401
    const expired = await new SignJWT({})
      .setProtectedHeader({ alg: 'EdDSA', kid: idp1.kid })
      .setIssuer(idp1.issuer)
      .setAudience('ahs-api')
      .setSubject('legacy-owner-sub')
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(idp1.privateKey);
    const expiredRes = await invokeMiddleware(mw, { authorization: `Bearer ${expired}` });
    assert.equal(expiredRes.res.statusCode, 401);

    // Helper compatibility
    assert.equal(normalizeStoredCustomerId('60000215'), 60000215);
    assert.equal(normalizeStoredCustomerId('usr_abc'), 'usr_abc');
    assert.deepEqual(customerIdQuery('60000215'), { $in: [60000215, '60000215'] });
    assert.equal(customerIdQuery('usr_abc'), 'usr_abc');
  } finally {
    idp1.server.close();
    idp2.server.close();
    idp3.server.close();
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
