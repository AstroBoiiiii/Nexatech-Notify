/*
 * server2.js  ->  Second node of the distributed system (port 3001).
 * Run with:  node server2.js
 *
 * This is identical to server1.js apart from the port and label, because both
 * share chatServer.js. The two servers stay in sync through Redis.
 */
const { startServer } = require('./chatServer');

startServer(3001, 'Server 2 (3001)');
