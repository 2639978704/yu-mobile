'use strict';
const fs = require('node:fs');
const path = require('node:path');

const assets = new Map([
  ['/app.css', ['app.css', 'text/css']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/project-events.mjs', ['project-events.mjs', 'text/javascript']],
  ['/task-notice.mjs', ['task-notice.mjs', 'text/javascript']],
]);

function readAsset(baseDir, name) {
  const dir = path.resolve(baseDir, 'mobile');
  if (!fs.lstatSync(dir).isDirectory() || fs.realpathSync.native(dir) !== dir) {
    throw Error('Unsupported asset directory');
  }
  const file = path.join(dir, name);
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 4 * 1024 * 1024) {
    throw Error('Unsupported asset file');
  }
  return fs.readFileSync(file);
}

// Pass the parsed pathname, not a filesystem path. False leaves the response untouched.
function servePwaAsset(baseDir, method, pathname, res, read = readAsset) {
  const asset = assets.get(pathname);
  if (method !== 'GET' || !asset) return false;
  const [name, type] = asset;
  let body, status = 200;
  try {
    body = read(baseDir, name);
    if (!body.length) throw Error('Empty asset');
  } catch (error) {
    status = error.code === 'ENOENT' ? 404 : 500;
    body = Buffer.from('Asset unavailable');
  }
  res.writeHead(status, {
    'content-type': `${status === 200 ? type : 'text/plain'}; charset=utf-8`,
    'content-length': body.length,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(body);
  return true;
}

module.exports = { servePwaAsset };
