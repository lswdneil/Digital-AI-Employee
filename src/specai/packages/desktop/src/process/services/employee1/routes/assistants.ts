import { collectBody } from '../utils';
import type http from 'http';
import type { RouteCtx } from './registry';
import { registerHandler } from './registry';
import type { IAssistant } from './types';

registerHandler((ctx: RouteCtx, req, res, pathname, url): boolean => {
  const { assistants, requireAuth, generateId, saveAssistants } = ctx;
// GET /api/assistants
      if (req.method === 'GET' && pathname === '/api/assistants') {
        // requireAuth auto-returns a default user in Electron Desktop mode.
        const user = requireAuth(req, res);
        if (!user) return true;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: Array.from(assistants.values()) }));
        return true;
      }

      // POST /api/assistants/import — Bulk Import
      if (req.method === 'POST' && pathname === '/api/assistants/import') {
        const user = requireAuth(req, res);
        if (!user) return true;
        collectBody(req, res, (body) => {
        try {
        const { assistants: items } = JSON.parse(body);
            let imported = 0;
            const errors: string[] = [];
            for (const item of items || []) {
              try {
                const assistant: IAssistant = {
                  id: generateId(),
                  source: 'custom',
                  name: item.name || '',
                  name_i18n: item.name_i18n || {},
                  description: item.description,
                  description_i18n: item.description_i18n || {},
                  avatar: item.avatar,
                  enabled: item.enabled !== undefined ? item.enabled : true,
                  sort_order: item.sort_order || 0,
                  preset_agent_type: item.preset_agent_type || '',
                  enabled_skills: item.enabled_skills || [],
                  custom_skill_names: item.custom_skill_names || [],
                  disabled_builtin_skills: item.disabled_builtin_skills || [],
                  context: item.context,
                  context_i18n: item.context_i18n || {},
                  created_at: new Date().toISOString(),
                  updated_at: new Date().toISOString(),
                };
                assistants.set(assistant.id, assistant);
                imported++;
              } catch {
                errors.push(`Failed to import assistant: ${item.name || 'unknown'}`);
              }
            }
            saveAssistants();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
              success: true,
              data: { imported, skipped: 0, failed: errors.length, errors },
            }));
          } catch (e) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Invalid JSON' }));
          }
        });
        return true;
      }

      // POST /api/assistants — Create Assistant
      if (req.method === 'POST' && pathname === '/api/assistants') {
        const user = requireAuth(req, res);
        if (!user) return true;
        collectBody(req, res, (body) => {
        try {
        const data = JSON.parse(body);
            const assistant: IAssistant = {
              id: generateId(),  // always server-generated
              source: 'custom',
              name: data.name || '',
              name_i18n: data.name_i18n || {},
              description: data.description,
              description_i18n: data.description_i18n || {},
              avatar: data.avatar,
              enabled: data.enabled !== undefined ? data.enabled : true,
              sort_order: data.sort_order || 0,
              preset_agent_type: data.preset_agent_type || '',
              enabled_skills: data.enabled_skills || [],
              custom_skill_names: data.custom_skill_names || [],
              disabled_builtin_skills: data.disabled_builtin_skills || [],
              context: data.context,
              context_i18n: data.context_i18n || {},
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            };
            assistants.set(assistant.id, assistant);
            saveAssistants();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: assistant }));
          } catch (e) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Invalid JSON' }));
          }
        });
        return true;
      }

      // PUT /api/assistants/:id — Update Assistant
      const assistantPutMatch = pathname.match(/^\/api\/assistants\/([^/]+)$/);
      if (req.method === 'PUT' && assistantPutMatch) {
        const assistantId = assistantPutMatch[1];
        const existing = assistants.get(assistantId);
        if (!existing) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Not found' }));
          return true;
        }
        collectBody(req, res, (body) => {
        try {
        const updates = JSON.parse(body);
            const updated = { ...existing, ...updates, updated_at: new Date().toISOString() };
            assistants.set(assistantId, updated);
            saveAssistants();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: updated }));
          } catch (e) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Invalid JSON' }));
          }
        });
        return true;
      }

      // DELETE /api/assistants/:id — Delete Assistant
      const assistantDeleteMatch = pathname.match(/^\/api\/assistants\/([^/]+)$/);
      if (req.method === 'DELETE' && assistantDeleteMatch) {
        const assistantId = assistantDeleteMatch[1];
        if (!assistants.has(assistantId)) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Not found' }));
          return true;
        }
        assistants.delete(assistantId);
        saveAssistants();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: null }));
        return true;
      }

      // PATCH /api/assistants/:id/state — Set State
      const assistantStateMatch = pathname.match(/^\/api\/assistants\/([^/]+)\/state$/);
      if (req.method === 'PATCH' && assistantStateMatch) {
        const assistantId = assistantStateMatch[1];
        const existing = assistants.get(assistantId);
        if (!existing) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Not found' }));
          return true;
        }
        collectBody(req, res, (body) => {
        try {
        const state = JSON.parse(body);
            const updated = { ...existing };
            if (state.enabled !== undefined) updated.enabled = state.enabled;
            if (state.sort_order !== undefined) updated.sort_order = state.sort_order;
            updated.updated_at = new Date().toISOString();
            assistants.set(assistantId, updated);
            saveAssistants();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: updated }));
          } catch (e) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Invalid JSON' }));
          }
        });
        return true;
      }

      // POST /api/webui/reset-password — Generate Initial Password
      if (req.method === 'POST' && pathname === '/api/webui/reset-password') {
        const user = requireAuth(req, res);
        if (!user) return true;
        const pwd = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
        (globalThis as { __webuiPassword?: string }).__webuiPassword = pwd;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: { new_password: pwd }, new_password: pwd }));
        return true;
      }

        return false;
});
