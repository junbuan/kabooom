// Starts the built site for the browser tests. This is the one place their environment is set.
process.env.HOST = 'localhost';
process.env.PORT = '4329';

await import('../../dist/server/entry.mjs');
