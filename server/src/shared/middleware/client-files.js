import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { config } from '../../config.js';

// Serves the built React app (the client/dist folder) when it exists.
//   assets   - the files (JS, CSS, fonts) with long cache times in production
//   fallback - sends index.html for pages like /track so React Router can show them
export function clientFiles(distFolder) {
  const indexHtml = path.join(distFolder, 'index.html');
  const found = fs.existsSync(indexHtml);

  const assets = express.static(distFolder, {
    index: false,
    dotfiles: 'ignore',
    setHeaders(res, filePath) {
      // Vite puts a hash in every file name under /assets, so those files never change.
      const hashed = filePath.includes(`${path.sep}assets${path.sep}`);
      res.setHeader(
        'Cache-Control',
        hashed && config.isProduction ? 'public, max-age=31536000, immutable' : 'no-cache',
      );
    },
  });

  function fallback(req, res, next) {
    const isRead = req.method === 'GET' || req.method === 'HEAD';
    // A missing file (like /assets/old.js) must be a 404, not the HTML page.
    if (!isRead || path.extname(req.path) !== '' || !req.accepts('html')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(indexHtml, (err) => {
      if (err) next(err);
    });
  }

  return { found, assets, fallback };
}
