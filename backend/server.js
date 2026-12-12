'use strict';

const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');

const child = spawn(process.execPath, [path.join(__dirname, 'start.mjs')], {
  cwd: __dirname,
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

if (renderPort > 0) {
  const targetPort = Number(process.env.RARELINK_PORT_OFFSET || 0) + 8100;
  proxy = http.createServer((req, res) => {
    const upstream = http.request(
      {
        hostname: '127.0.0.1',
        port: targetPort,
        path: req.url,
        method: req.method,
        headers: { ...req.headers, host: `127.0.0.1:${targetPort}` },
      },
      (upRes) => {
        res.writeHead(upRes.statusCode || 502, upRes.headers);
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
    console.log(`Render proxy listening on 0.0.0.0:${renderPort} -> 127.0.0.1:${targetPort}`);
  });
}
