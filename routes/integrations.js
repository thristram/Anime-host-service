import express from 'express';
import defaultOAuthEngine from '../lib/integrations/oauthEngine.js';
import defaultSyncDispatcher from '../lib/integrations/syncDispatcher.js';

export function createIntegrationsRouter({
  oauthEngine = defaultOAuthEngine,
  syncDispatcher = defaultSyncDispatcher,
} = {}) {
  const router = express.Router();

  function resolveCustomerId(req) {
    return String(req.customerId || req.headers['customer-id'] || '').trim();
  }

  function resolveBearerToken(req) {
    const authHeader = String(req.headers.authorization || '');
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    return match ? match[1].trim() : '';
  }

  // GET /api/integrations/providers - Dynamic list of available providers & connection status
  router.get('/providers', async (req, res) => {
    try {
      const customerId = resolveCustomerId(req);
      if (!customerId) {
        return res.status(400).json({ success: false, message: 'Customer ID is required' });
      }
      const data = await oauthEngine.listProviderStatuses(customerId);
      return res.json({ success: true, data });
    } catch (error) {
      return res.status(error.status || 500).json({
        success: false,
        message: 'Failed to list integration providers',
        error: error.message,
      });
    }
  });

  // POST /api/integrations/sync - Pull from all connected providers & flush pending outbox
  router.post('/sync', async (req, res) => {
    try {
      const customerId = resolveCustomerId(req);
      if (!customerId) {
        return res.status(400).json({ success: false, message: 'Customer ID is required' });
      }
      const results = await syncDispatcher.pullAllConnected(customerId, { aksBearerToken: resolveBearerToken(req) });
      return res.json({ success: true, data: results });
    } catch (error) {
      return res.status(error.status || 500).json({
        success: false,
        message: 'Failed to sync integrations',
        error: error.message,
      });
    }
  });

  // POST /api/integrations/:provider/authorize - Build OAuth authorizeUrl (+ PKCE if required)
  router.post('/:provider/authorize', async (req, res) => {
    try {
      const customerId = resolveCustomerId(req);
      const redirectUri = String(req.body?.redirectUri || '').trim();
      if (!customerId) {
        return res.status(400).json({ success: false, message: 'Customer ID is required' });
      }
      if (!redirectUri) {
        return res.status(400).json({ success: false, message: 'redirectUri is required' });
      }
      const data = await oauthEngine.startAuthorization({
        providerId: req.params.provider,
        customerId,
        redirectUri,
      });
      return res.json({ success: true, data });
    } catch (error) {
      return res.status(error.status || 500).json({
        success: false,
        message: error.message || 'Failed to start OAuth authorization',
      });
    }
  });

  // POST /api/integrations/:provider/exchange - Exchange OAuth code & trigger initial pull
  router.post('/:provider/exchange', async (req, res) => {
    try {
      const customerId = resolveCustomerId(req);
      const { code, state } = req.body || {};
      if (!customerId) {
        return res.status(400).json({ success: false, message: 'Customer ID is required' });
      }
      if (!code || !state) {
        return res.status(400).json({ success: false, message: 'code and state are required' });
      }
      const data = await oauthEngine.exchangeCode({
        providerId: req.params.provider,
        customerId,
        code,
        state,
      });
      // Await initial pull before responding (serverless runtimes freeze background tasks after res.json)
      const aksBearerToken = resolveBearerToken(req);
      let sync = null;
      try {
        sync = await syncDispatcher.pullFromProvider(customerId, req.params.provider, { aksBearerToken });
      } catch (syncErr) {
        console.warn(`Initial sync skipped for ${req.params.provider}:`, syncErr.message);
        sync = { provider: req.params.provider, importedEpisodes: 0, error: syncErr.message };
      }
      return res.json({ success: true, data: { ...data, sync } });
    } catch (error) {
      return res.status(error.status || 500).json({
        success: false,
        message: error.message || 'Failed to exchange OAuth code',
      });
    }
  });

  // POST /api/integrations/:provider/sync - Pull from one connected provider
  router.post('/:provider/sync', async (req, res) => {
    try {
      const customerId = resolveCustomerId(req);
      if (!customerId) {
        return res.status(400).json({ success: false, message: 'Customer ID is required' });
      }
      const aksBearerToken = resolveBearerToken(req);
      const data = await syncDispatcher.pullFromProvider(customerId, req.params.provider, { aksBearerToken });
      await syncDispatcher.flushOutbox(customerId, { aksBearerToken });
      return res.json({ success: true, data });
    } catch (error) {
      return res.status(error.status || 500).json({
        success: false,
        message: error.message || 'Failed to sync provider',
      });
    }
  });

  // DELETE /api/integrations/:provider - Revoke & disconnect provider
  router.delete('/:provider', async (req, res) => {
    try {
      const customerId = resolveCustomerId(req);
      if (!customerId) {
        return res.status(400).json({ success: false, message: 'Customer ID is required' });
      }
      const data = await oauthEngine.disconnect(customerId, req.params.provider);
      return res.json({ success: true, data });
    } catch (error) {
      return res.status(error.status || 500).json({
        success: false,
        message: error.message || 'Failed to disconnect provider',
      });
    }
  });

  return router;
}

export default createIntegrationsRouter;
