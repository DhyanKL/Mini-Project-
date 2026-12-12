'use strict';

const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');
const child = spawn(process.execPath, [path.join(__dirname, 'start.mjs')], {
  cwd: path.join(__dirname, '..'),
  stdio: 'inherit',
  env: process.env,
});

let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  child.kill();
  if (proxy) proxy.close();
}

child.on('exit', (code) => stop(code ?? 1));
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

const renderPort = Number(process.env.PORT || 0);
let proxy = null;

function getTargetPort(req, defaultPort) {
  const cookieHeader = req.headers.cookie || '';
  const match = cookieHeader.match(/(?:^|;\s*)rarelink_port=(\d+)/);
  if (match) {
    const port = Number(match[1]);
    if (port >= 8100 && port <= 8999) return port;
  }
  return defaultPort;
}

if (renderPort > 0) {
  const defaultPort = Number(process.env.RARELINK_PORT_OFFSET || 0) + 8100;

  proxy = http.createServer((req, res) => {
    const switchMatch = (req.url || '').match(/^\/switch\/(\d+)(\/.*)?$/);
    if (switchMatch) {
      const port = Number(switchMatch[1]);
      const nextPath = switchMatch[2] || '/';
      res.writeHead(302, {
        'Set-Cookie': `rarelink_port=${port}; Path=/; HttpOnly; SameSite=Lax`,
        Location: nextPath,
      });
      res.end();
      return;
    }

    const targetPort = getTargetPort(req, defaultPort);
    const headers = { ...req.headers, host: `127.0.0.1:${targetPort}` };
    delete headers['accept-encoding'];

    const upstream = http.request(
      {
        hostname: '127.0.0.1',
        port: targetPort,
        path: req.url,
        method: req.method,
        headers,
      },
      (upRes) => {
        const outHeaders = { ...upRes.headers };
        if (typeof outHeaders.location === 'string') {
          outHeaders.location = outHeaders.location.replace(
            /^http:\/\/127\.0\.0\.1:(\d+)(\/.*)?$/,
            (_, p, rest) => `/switch/${p}${rest || '/'}`
          );
        }

        const contentType = String(outHeaders['content-type'] || '');
        if (contentType.includes('text/html')) {
          const chunks = [];
          upRes.on('data', (chunk) => chunks.push(chunk));
          upRes.on('end', () => {
            const html = Buffer.concat(chunks)
              .toString('utf8')
              .replace(/http:\/\/127\.0\.0\.1:(\d+)/g, '/switch/$1');
            delete outHeaders['content-length'];
            res.writeHead(upRes.statusCode || 502, outHeaders);
            res.end(html);
          });
          return;
        }

        res.writeHead(upRes.statusCode || 502, outHeaders);
        upRes.pipe(res);
      }
    );

    upstream.on('error', () => {
      if (!res.headersSent) {
        res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('RareLink is starting up, please refresh in a moment.');
      }
    });

    req.pipe(upstream);
  });

  proxy.listen(renderPort, '0.0.0.0', () => {
    console.log(`Render proxy listening on 0.0.0.0:${renderPort} -> 127.0.0.1:${defaultPort}`);
  });
}
