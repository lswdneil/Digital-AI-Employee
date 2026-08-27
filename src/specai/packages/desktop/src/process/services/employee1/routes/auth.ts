import { collectBody } from '../utils';
import type http from 'http';
import type { RouteCtx } from './registry';
import { registerHandler } from './registry';

registerHandler((ctx: RouteCtx, req, res, pathname, url): boolean => {
  const { userStore, requireAuth, getUserFromRequest } = ctx;
  const _userStore: any = userStore;
// GET /api/auth/internal/users/system - Get the first (admin) username
      if (req.method === 'GET' && pathname === '/api/auth/internal/users/system') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: { username: 'admin' } }));
        return true;
      }

      // GET /api/auth/status (and POST) - Check auth status and setup requirement
      if ((req.method === 'GET' || req.method === 'POST') && pathname === '/api/auth/status') {
        const user = getUserFromRequest(req);
        const needsSetup = _userStore.needsSetup();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: true,
          data: {
            authenticated: user !== null,
            user_count: _userStore.getUserCount(),
          },
        }));
        return true;
      }

      // POST /api/auth/online-session - Bridge a spec-ai.cn online token into
      // a local session (verified remotely against the cloud; no local user row).
      if (req.method === 'POST' && pathname === '/api/auth/online-session') {
        collectBody(req, res, (body) => {
          (async () => {
            try {
              const { onlineToken } = JSON.parse(body);
              if (!onlineToken || typeof onlineToken !== 'string') {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: 'onlineToken required' }));
                return;
              }
              const result = await _userStore.createOnlineSession(onlineToken);
              if (result.success) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                  success: true,
                  data: {
                    accessToken: result.tokens.accessToken,
                    refreshToken: result.tokens.refreshToken,
                    tokenType: result.tokens.tokenType,
                    expiresIn: result.tokens.expiresIn,
                    user: result.user,
                  },
                }));
              } else {
                res.writeHead(401, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: result.message || 'Online session invalid', code: result.code }));
              }
            } catch {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'Invalid request body' }));
            }
          })();
        });
        return true;
      }

      // POST /api/auth/login - JWT Login
      if (req.method === 'POST' && pathname === '/api/auth/login') {
        collectBody(req, res, (body) => {
          try {
            const { username, password } = JSON.parse(body);
            if (!username || !password) {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'Username and password required' }));
              return true;
            }
            const result = _userStore.login(username, password);
            if (result.success) {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({
                success: true,
                data: {
                  accessToken: result.tokens.accessToken,
                  refreshToken: result.tokens.refreshToken,
                  tokenType: result.tokens.tokenType,
                  expiresIn: result.tokens.expiresIn,
                  user: result.user,
                },
              }));
            } else {
              const sc = result.code === 'invalidCredentials' ? 401 : result.code === 'tooManyAttempts' ? 429 : 401;
              res.writeHead(sc, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: result.message, code: result.code }));
            }
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Invalid request body' }));
          }
        });
        return true;
      }

      // POST /api/auth/refresh - Refresh JWT tokens (rotation)
      if (req.method === 'POST' && pathname === '/api/auth/refresh') {
        collectBody(req, res, (body) => {
          try {
            const { refreshToken } = JSON.parse(body);
            if (!refreshToken) {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'refreshToken required' }));
              return true;
            }
            const result = _userStore.refreshTokens(refreshToken);
            if (result.success) {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({
                success: true,
                data: {
                  accessToken: result.tokens.accessToken,
                  refreshToken: result.tokens.refreshToken,
                  tokenType: result.tokens.tokenType,
                  expiresIn: result.tokens.expiresIn,
                },
              }));
            } else {
              res.writeHead(401, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: result.message || 'Invalid refresh token' }));
            }
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Invalid request body' }));
          }
        });
        return true;
      }

      // POST /api/auth/logout - Revoke refresh tokens for a user
      if (req.method === 'POST' && pathname === '/api/auth/logout') {
        const user = requireAuth(req, res);
        if (!user) return true;
        _userStore.logout(user.id);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: null }));
        return true;
      }

      // GET /api/auth/user - Get current authenticated user
      if (req.method === 'GET' && pathname === '/api/auth/user') {
        const user = getUserFromRequest(req);
        if (user) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, data: { user } }));
        } else {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Unauthorized' }));
        }
        return true;
      }

      // POST /api/auth/setup - Create the first admin user
      if (req.method === 'POST' && pathname === '/api/auth/setup') {
        collectBody(req, res, (body) => {
          try {
            const { username, password } = JSON.parse(body);
            if (!username || !password) {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'Username and password required' }));
              return true;
            }
            if (password.length < 6) {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'Password must be at least 6 characters' }));
              return true;
            }
            const result = _userStore.setupFirstUser(username, password);
            if (result.success) {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({
                success: true,
                data: {
                  accessToken: result.tokens.accessToken,
                  refreshToken: result.tokens.refreshToken,
                  tokenType: result.tokens.tokenType,
                  expiresIn: result.tokens.expiresIn,
                  user: result.user,
                },
              }));
            } else {
              res.writeHead(409, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: result.message }));
            }
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Invalid request body' }));
          }
        });
        return true;
      }

      // POST /api/auth/admin-login - Embedded admin credential login (EXE resource)
      if (req.method === 'POST' && pathname === '/api/auth/admin-login') {
        collectBody(req, res, (body) => {
          try {
            const { username, password } = JSON.parse(body);
            if (!username || !password) {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'Username and password required' }));
              return true;
            }
            const result = _userStore.adminLogin(username, password);
            if (result.success) {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({
                success: true,
                data: {
                  accessToken: result.tokens.accessToken,
                  refreshToken: result.tokens.refreshToken,
                  tokenType: result.tokens.tokenType,
                  expiresIn: result.tokens.expiresIn,
                  user: result.user,
                },
              }));
            } else {
              const sc = result.code === 'adminExpired' ? 403 : result.code === 'invalidCredentials' ? 401 : 400;
              res.writeHead(sc, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: result.message, code: result.code }));
            }
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Invalid request body' }));
          }
        });
        return true;
      }

        return false;
});
