const http = require('node:http');
const { env, validateProductionEnv } = require('./config/env');
const { createApp } = require('./app');
const { attachWebSocketServer } = require('./sockets/socketServer');

validateProductionEnv();
const app = createApp();
const server = http.createServer(app);
attachWebSocketServer(server);

const storageBackend = env.nodeEnv === 'test' ? 'in-memory (test)' : 'Supabase PostgreSQL';
server.listen(env.port, () => console.log(`Server listening on port ${env.port} | Storage: ${storageBackend}`));
server.on('error', error => {
  console.error('Server failed to start:', error.code || 'UNKNOWN');
  process.exitCode = 1;
});

function shutdown() {
  server.close(error => {
    if (error) process.exitCode = 1;
    process.exit();
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.once('SIGTERM', () => shutdown('SIGTERM'));
process.once('SIGINT', () => shutdown('SIGINT'));

module.exports = { server };
