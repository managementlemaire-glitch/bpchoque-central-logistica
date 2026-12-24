'use strict';
const { createApp } = require('./server/app');

const port = Number(process.env.PORT) || 3000;
const host = process.env.HOST || '127.0.0.1';
createApp({ dbFile: process.env.DB_FILE }).server.listen(port, host, () =>
  console.log(`BPCHOQUE • Central de Logística em execução em http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`));
