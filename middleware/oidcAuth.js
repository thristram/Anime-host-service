import { randomBytes } from 'node:crypto';
import { createRemoteJWKSet, decodeJwt, jwtVerify } from 'jose';
import IdentityLink from '../models/IdentityLink.js';

const ALLOWED_ALGS = ['EdDSA', 'RS256', 'ES256'];

function normalizeIssuer(value) {
  return String(value || '').trim().replace(/\/+$/, '');
}

/**
 * Parse comma-separated OIDC issuer URLs into a deduplicated normalized list.
 */
export function parseIssuers(raw) {
  if (!raw || typeof raw !== 'string') return [];
  const seen = new Set();
  const out = [];
  for (const part of raw.split(',')) {
    const normalized = normalizeIssuer(part);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      out.push(normalized);
    }
  }
  return out;
}

/**
 * Parse OIDC_BOOTSTRAP_LINKS: comma-separated `[issuer|]sub=customerId` pairs.
 * Example: `abc-sub=usr_0123456789abcdef01234567,https://auth.example.com/api/auth|xyz-sub=usr_0123456789abcdef01234567`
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

/**
 * Generate a provider-agnostic, persistent customerId (`usr_<24 hex chars>`).
 */
export function generateCustomerId() {
  return `usr_${randomBytes(12).toString('hex')}`;
}

export function createOidcAuthMiddleware({ env = process.env, identityLinkModel = IdentityLink, fetchImpl = fetch } = {}) {
  const trustedIssuers = parseIssuers(env.OIDC_ISSUER);
  const trustedIssuerSet = new Set(trustedIssuers);
  const explicitJwksUri = trustedIssuers.length === 1 ? String(env.OIDC_JWKS_URI || '').trim() : '';
  const audience = String(env.OIDC_AUDIENCE || '').trim() || undefined;
  const bootstrapLinks = parseBootstrapLinks(env.OIDC_BOOTSTRAP_LINKS);
  const linkByVerifiedEmail = String(env.OIDC_LINK_BY_VERIFIED_EMAIL || '').trim().toLowerCase() === 'true';
  const devBypassCustomerId = String(env.DEV_BYPASS_CUSTOMER_ID || '').trim();
  const adminIdentifiers = new Set(
    [
      ...String(env.AHS_ADMIN_CUSTOMER_IDS || '').split(','),
      ...String(env.AHS_ADMIN_SUBJECTS || '').split(','),
    ]
      .map((s) => s.trim())
      .filter(Boolean)
  );
  const isProd = env.NODE_ENV === 'production';

  function resolveIsAdmin({ customerId = '', subject = '', issuer = '', payload = null } = {}) {
    if (customerId && adminIdentifiers.has(String(customerId))) return true;
    if (subject && adminIdentifiers.has(String(subject))) return true;
    if (issuer && subject && adminIdentifiers.has(`${issuer}|${subject}`)) return true;
    if (payload) {
      if (payload.role === 'admin' || payload.is_admin === true) return true;
      if (Array.isArray(payload.roles) && payload.roles.includes('admin')) return true;
      if (Array.isArray(payload.groups) && payload.groups.includes('admin')) return true;
    }
    return false;
  }

  const jwksCache = new Map();
  const identityLinkCache = new Map();
  const IDENTITY_CACHE_TTL_MS = 5 * 60 * 1000;

  async function getJwksForIssuer(issuer) {
    if (jwksCache.has(issuer)) return jwksCache.get(issuer);
    const promise = (async () => {
      let jwksUri = explicitJwksUri;
      if (!jwksUri) {
        const discoveryUrl = `${issuer}/.well-known/openid-configuration`;
        const resp = await fetchImpl(discoveryUrl);
        if (!resp.ok) {
          throw new Error(`OIDC discovery failed (${resp.status}) for ${issuer}`);
        }
        const doc = await resp.json();
        if (!doc?.jwks_uri) {
          throw new Error(`OIDC discovery document missing jwks_uri for ${issuer}`);
        }
        jwksUri = doc.jwks_uri;
      }
      return createRemoteJWKSet(new URL(jwksUri));
    })().catch((err) => {
      jwksCache.delete(issuer);
      throw err;
    });
    jwksCache.set(issuer, promise);
    return promise;
  }

  async function resolveIdentityLink({ issuer: iss, subject: sub, email, emailVerified, name }) {
    const cacheKey = `${iss}|${sub}`;
    const cached = identityLinkCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const existing = await identityLinkModel.findOne({ issuer: iss, subject: sub }).lean();
    if (existing?.customerId) {
      if (identityLinkCache.size > 500) identityLinkCache.clear();
      identityLinkCache.set(cacheKey, { value: existing, expiresAt: Date.now() + IDENTITY_CACHE_TTL_MS });
      return existing;
    }

    let mappedCustomerId = bootstrapLinks.get(`${iss}|${sub}`) || bootstrapLinks.get(sub) || '';
    if (!mappedCustomerId && linkByVerifiedEmail && emailVerified === true && normalizedEmail) {
      const emailMatch = await identityLinkModel.findOne({ email: normalizedEmail }).lean();
      if (emailMatch?.customerId) {
        mappedCustomerId = String(emailMatch.customerId);
      }
    }
    if (!mappedCustomerId) {
      mappedCustomerId = generateCustomerId();
    }

    const setFields = {};
    if (normalizedEmail) setFields.email = normalizedEmail;
    if (name) setFields.name = String(name);

    const saved = await identityLinkModel.findOneAndUpdate(
      { issuer: iss, subject: sub },
      {
        $setOnInsert: {
          issuer: iss,
          subject: sub,
          customerId: String(mappedCustomerId),
        },
        ...(Object.keys(setFields).length > 0 ? { $set: setFields } : {}),
      },
      { upsert: true, new: true }
    ).lean();
    if (saved?.customerId) {
      if (identityLinkCache.size > 500) identityLinkCache.clear();
      identityLinkCache.set(cacheKey, { value: saved, expiresAt: Date.now() + IDENTITY_CACHE_TTL_MS });
    }
    return saved;
  }

  return async function oidcAuth(req, res, next) {
    // Mode 1: Generic OIDC JWT verification (supports one or more comma-separated issuers)
    if (trustedIssuers.length > 0) {
      const authHeader = String(req.headers.authorization || '');
      const match = authHeader.match(/^Bearer\s+(.+)$/i);
      if (!match || !match[1].trim()) {
        return res.status(401).json({
          success: false,
          code: 'AUTH_REQUIRED',
          message: 'Authorization Bearer token is required',
        });
      }

      const token = match[1].trim();
      let tokenIssuer = '';
      try {
        const unverified = decodeJwt(token);
        tokenIssuer = normalizeIssuer(unverified?.iss);
      } catch {
        return res.status(401).json({
          success: false,
          code: 'INVALID_TOKEN',
          message: 'Malformed bearer token',
        });
      }

      if (!tokenIssuer || !trustedIssuerSet.has(tokenIssuer)) {
        return res.status(401).json({
          success: false,
          code: 'INVALID_TOKEN',
          message: 'Token issuer is not trusted',
        });
      }

      try {
        const jwks = await getJwksForIssuer(tokenIssuer);
        const verifyOpts = {
          issuer: tokenIssuer,
          algorithms: ALLOWED_ALGS,
        };
        if (audience) verifyOpts.audience = audience;

        const { payload } = await jwtVerify(token, jwks, verifyOpts);
        const subject = typeof payload.sub === 'string' ? payload.sub.trim() : '';
        if (!subject) {
          return res.status(401).json({
            success: false,
            code: 'INVALID_TOKEN',
            message: 'Token missing valid sub claim',
          });
        }
        const email = typeof payload.email === 'string' ? payload.email : '';
        const emailVerified = payload.email_verified === true;
        const name = typeof payload.name === 'string' ? payload.name : email;

        const link = await resolveIdentityLink({
          issuer: tokenIssuer,
          subject,
          email,
          emailVerified,
          name,
        });
        req.customerId = String(link.customerId);
        req.auth = {
          mode: 'oidc',
          issuer: tokenIssuer,
          subject,
          customerId: String(link.customerId),
          email: link.email || email,
          name: link.name || name,
          isAdmin: resolveIsAdmin({ customerId: link.customerId, subject, issuer: tokenIssuer, payload }),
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
        isAdmin: resolveIsAdmin({ customerId: fallbackId }),
      };
    } else {
      req.auth = { mode: 'dev_bypass', customerId: null, isAdmin: false };
    }
    return next();
  };
}

export default createOidcAuthMiddleware;
