import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';

import { createServer } from './server/app.js';

const port = Number(process.env.PORT || 5173);
const host = process.env.HOST || '0.0.0.0';

const server = createServer({
  dataFile: fileURLToPath(new URL('./data/list.json', import.meta.url)),
  staticDir: fileURLToPath(new URL('./dist', import.meta.url)),
});

server.listen(port, host, () => {
  console.log(`Snackslist: http://localhost:${port}`);
  for (const { family, internal, address } of Object.values(networkInterfaces()).flat()) {
    if (family === 'IPv4' && !internal) console.log(`LAN: http://${address}:${port}`);
  }
});

// Every save finishes before the next event, so stopping here cannot lose data.
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(0));
