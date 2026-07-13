/*
 * server1.js  ->  First node of the distributed system (port 3000).
 * Run with:  node server1.js
 */
const { startServer } = require('./chatServer');

// "Server 1 (3000)" is the label shown in each client's connection display.
startServer(3000, 'Server 1 (3000)');
