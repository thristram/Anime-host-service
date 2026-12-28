import { createHash } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import IdentityLink from '../models/IdentityLink.js';

const ALLOWED_ALGS = ['EdDSA', 'RS256', 'ES256'];

function normalizeIssuer(value) {
  return String(value || '').trim().replace(/\/+$/, '');
}

/**
 * Parse OIDC_BOOTSTRAP_LINKS: comma-separated `[issuer|]sub=customerId` pairs.
 * Example: `abc-sub=60000215,https://auth.example.com/api/auth|xyz-sub=60000215`
 */
export function parseBootstrapLinks(raw) {
  const map = new Map();
  if (!raw || typeof raw !== 'string') return map;
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const customerId = trimmed.slice(eqIdx + 1).trim();
    if (key && customerId) {
      map.set(key, customerId);
    }
  }
  return map;
}

export function deriveStableCustomerId(issuer, subject) {
  const digest = createHash('sha256').update(`${issuer}\0${subject}`).digest('hex').slice(0, 24);
  return `usr_${digest}`;
}

export function createOidcAuthMiddleware({ env = process.env, identityLinkModel = IdentityLink, fetchImpl = fetch } = {}) {
  const issuer = normalizeIssuer(env.OIDC_ISSUER);
  const explicitJwksUri = String(env.OIDC_JWKS_URI || '').trim();
  const audience = String(env.OIDC_AUDIENCE || '').trim() || undefined;
  const bootstrapLinks = parseBootstrapLinks(env.OIDC_BOOTSTRAP_LINKS);
  const devBypassCustomerId = String(env.DEV_BYPASS_CUSTOMER_ID || '').trim();
  const isProd = env.NODE_ENV === 'production';

  let jwksPromise = null;

  async function getJwks() {
    if (jwksPromise) return jwksPromise;
    jwksPromise = (async () => {
      let jwksUri = explicitJwksUri;
      if (!jwksUri) {
        const discoveryUrl = `${issuer}/.well-known/openid-configuration`;
        const resp = await fetchImpl(discoveryUrl);
        if (!resp.ok) {
          throw new Error(`OIDC discovery failed (${resp.status})`);
        }
        const doc = await resp.json();
        if (!doc?.jwks_uri) {
          throw new Error('OIDC discovery document missing jwks_uri');
        }
        jwksUri = doc.jwks_uri;
      }
      return createRemoteJWKSet(new URL(jwksUri));
    })().catch((err) => {
      jwksPromise = null;
      throw err;
    });
    return jwksPromise;
  }

  async function resolveIdentityLink({ issuer: iss, subject: sub, email, name }) {
    const existing = await identityLinkModel.findOne({ issuer: iss, subject: sub }).lean();
    if (existing?.customerId) {
      return existing;
    }
    const mappedCustomerId = bootstrapLinks.get(`${iss}|${sub}`)
      || bootstrapLinks.get(sub)
      || deriveStableCustomerId(iss, sub);

    const saved = await identityLinkModel.findOneAndUpdate(
      { issuer: iss, subject: sub },
      {
        $setOnInsert: {
          issuer: iss,
          subject: sub,
          customerId: String(mappedCustomerId),
        },
        $set: {
          ...(email ? { email: String(email) } : {}),
          ...(name ? { name: String(name) } : {}),
        },
      },
      { upsert: true, new: true }
    ).lean();
    return saved;
  }

  return async function oidcAuth(req, res, next) {
    // Mode 1: Generic OIDC JWT verification (enforced whenever OIDC_ISSUER is set)
    if (issuer) {
      const authHeader = String(req.headers.authorization || '');
      const match = authHeader.match(/^Bearer\s+(.+)$/i);
      if (!match || !match[1].trim()) {
        return res.status(401).json({
          success: false,
          code: 'AUTH_REQUIRED',
          message: 'Authorization Bearer token is required',
        });
      }

      try {
        const jwks = await getJwks();
        const verifyOpts = {
          issuer,
          algorithms: ALLOWED_ALGS,
        };
        if (audience) verifyOpts.audience = audience;

        const { payload } = await jwtVerify(match[1].trim(), jwks, verifyOpts);
        const subject = typeof payload.sub === 'string' ? payload.sub.trim() : '';
        if (!subject) {
          return res.status(401).json({
            success: false,
            code: 'INVALID_TOKEN',
            message: 'Token missing valid sub claim',
          });
        }
        const email = typeof payload.email === 'string' ? payload.email : '';
        const name = typeof payload.name === 'string' ? payload.name : email;

        const link = await resolveIdentityLink({ issuer, subject, email, name });
        req.customerId = String(link.customerId);
        req.auth = {
          mode: 'oidc',
          issuer,
          subject,
          customerId: String(link.customerId),
          email: link.email || email,
          name: link.name || name,
        };
        return next();
      } catch (err) {
        return res.status(401).json({
          success: false,
          code: 'INVALID_TOKEN',
          message: err.message || 'Invalid or expired bearer token',
        });
      }
    }

    // Mode 2: Refuse unauthenticated production traffic
    if (isProd) {
      return res.status(503).json({
        success: false,
        code: 'AUTH_NOT_CONFIGURED',
        message: 'OIDC_ISSUER must be configured in production',
      });
    }

    // Mode 3: Local development bypass
    const headerCustomerId = String(req.headers['customer-id'] || '').trim();
    const fallbackId = headerCustomerId || devBypassCustomerId;
    if (fallbackId) {
      req.customerId = fallbackId;
      req.auth = {
        mode: 'dev_bypass',
        customerId: fallbackId,
      };
    } else {
      req.auth = { mode: 'dev_bypass', customerId: null };
    }
    return next();
  };
}

export default createOidcAuthMiddleware;
