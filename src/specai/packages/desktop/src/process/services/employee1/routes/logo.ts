/**
 * Logo route handler — serves agent logos from disk or CDN.
 */
import { registerHandler } from './registry';
import { serveLogo } from './services';

registerHandler((_ctx, req, res, pathname, _url): boolean => {
  const m = pathname.match(/^\/api\/assets\/logos\/(.+)$/);
  if (req.method === 'GET' && m) {
    const path = require('path');
    const name = path.basename(m[1], path.extname(m[1]));
    serveLogo(req, res, m[1], name).catch(() => {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Logo error');
    });
    return true;
  }
  return false;
});
