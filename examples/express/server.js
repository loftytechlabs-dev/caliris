const express = require('express');
const app = express();

app.get('/', (_request, response) => {
  response.type('html').send(`<!doctype html><html><head><meta charset="utf-8"><title>Caliris Express example</title></head><body style="font:16px system-ui;padding:3rem"><h1>Hello from Express</h1><p>This page is served by a bundled Node backend.</p><button id="ping">Test API</button><p id="result"></p><script>document.querySelector('#ping').onclick=async()=>{const result=await fetch('/api/ping').then(r=>r.json());document.querySelector('#result').textContent=result.message}</script></body></html>`);
});
app.get('/api/ping', (_request, response) => response.json({ message: 'The bundled server works.' }));

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';
app.listen(port, host, () => console.log(`Listening at http://${host}:${port}`));
