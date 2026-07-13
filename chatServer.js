/*
 * chatServer.js
 * -----------------------------------------------------------------------------
 * Shared logic for the NexaTech real-time notification system.
 *
 * Both server1.js (port 3000) and server2.js (port 3001) call startServer()
 * with their own port and label. Keeping the logic in one module means the two
 * servers behave identically and there is only one place to maintain.
 *
 * How the distributed part works:
 *   - Each server runs its own WebSocket server for the clients connected to it.
 *   - Servers do NOT talk to each other directly. Instead they use Redis
 *     Pub/Sub as a shared "message bus".
 *   - When any client sends a message, its server PUBLISHES it to Redis.
 *   - Every server SUBSCRIBES to Redis, so all servers receive the message and
 *     forward it to their own local clients. That is how a message sent on
 *     server1 reaches a student connected to server2 (cross-server messaging).
 *   - Redis also stores the global list of connected users (in a hash), so the
 *     "connected users" list is correct no matter which server a user is on.
 * -----------------------------------------------------------------------------
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { createClient } = require('redis');

// Redis channels (the "topics" servers publish/subscribe to).
const CHAT_CHANNEL = 'chat';          // carries chat/announcement messages
const PRESENCE_CHANNEL = 'presence';  // signals that the user list changed
const USERS_KEY = 'users';            // Redis hash: username -> {role, server}

/**
 * Start one node of the distributed system.
 * @param {number} port   Port to listen on (3000 or 3001).
 * @param {string} label  Human-friendly server name shown in the UI.
 */
async function startServer(port, label) {
  // ---------------------------------------------------------------------------
  // 1. Redis clients
  // A subscriber connection in Redis cannot run normal commands, so we need
  // two connections: one "main" client (publish + read/write the user hash)
  // and one dedicated "subscriber" client.
  // ---------------------------------------------------------------------------
  const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
  const pub = createClient({ url: redisUrl });
  const sub = pub.duplicate();
  pub.on('error', (err) => console.error(`[${label}] Redis error:`, err.message));
  sub.on('error', (err) => console.error(`[${label}] Redis error:`, err.message));
  await pub.connect();
  await sub.connect();

  // ---------------------------------------------------------------------------
  // 2. HTTP server — serves the web client (index.html, style.css, client.js)
  // ---------------------------------------------------------------------------
  const server = http.createServer((req, res) => {
    // Map the URL to a file inside /public. Default to index.html.
    let filePath = req.url === '/' ? '/index.html' : req.url;
    filePath = path.join(__dirname, 'public', filePath);

    const ext = path.extname(filePath);
    const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };

    fs.readFile(filePath, (err, content) => {
      if (err) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': types[ext] || 'text/plain' });
      res.end(content);
    });
  });

  // ---------------------------------------------------------------------------
  // 3. WebSocket server — real-time channel to the clients on THIS server.
  // ---------------------------------------------------------------------------
  const wss = new WebSocketServer({ server });

  // Send a JSON object to every client connected to this particular server.
  function broadcastLocal(obj) {
    const data = JSON.stringify(obj);
    wss.clients.forEach((client) => {
      if (client.readyState === client.OPEN) client.send(data);
    });
  }

  // Read the global user list from Redis and push it to this server's clients.
  async function pushUserList() {
    const raw = await pub.hGetAll(USERS_KEY);           // { username: '{"role":..,"server":..}' }
    const users = Object.entries(raw).map(([username, value]) => {
      const info = JSON.parse(value);
      return { username, role: info.role, server: info.server };
    });
    broadcastLocal({ type: 'users', users });
  }

  wss.on('connection', (socket) => {
    // Each socket remembers who it belongs to so we can clean up on disconnect.
    socket.username = null;

    // Tell the client which server it just connected to (for the UI display).
    socket.send(JSON.stringify({ type: 'welcome', server: label }));

    socket.on('message', async (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return; // ignore anything that is not valid JSON
      }

      // --- A user logs in / re-joins (also runs after an automatic failover) ---
      if (msg.type === 'join') {
        socket.username = msg.username;
        socket.role = msg.role;
        // Store/refresh this user in the shared Redis hash. Keying by username
        // means a reconnect after failover overwrites the old entry, so the
        // list self-corrects to show the user's new server.
        await pub.hSet(USERS_KEY, msg.username, JSON.stringify({ role: msg.role, server: label }));
        // Tell every server the roster changed.
        await pub.publish(PRESENCE_CHANNEL, 'update');
      }

      // --- A user sends an announcement or a response ---
      if (msg.type === 'chat' && socket.username) {
        // Role-based rule enforced on the SERVER (not just hidden in the UI):
        // only Lecturers may send announcements; anything else becomes a response.
        const isAnnouncement = msg.kind === 'announcement' && socket.role === 'Lecturer';
        const payload = {
          type: 'chat',
          // 'announcement' (lecturer notice) or 'response' (reply).
          kind: isAnnouncement ? 'announcement' : 'response',
          username: socket.username,
          role: socket.role,
          text: msg.text,
          // Authoritative date + time set by the server.
          timestamp: new Date().toLocaleString(),
          server: label,
        };
        // Publish to Redis. We do NOT send to local clients here; instead the
        // message comes back through the Redis subscription below. That single
        // path guarantees every client (local and remote) gets it exactly once.
        await pub.publish(CHAT_CHANNEL, JSON.stringify(payload));
      }
    });

    // When a client disconnects (closes tab, or this server crashes), remove it.
    socket.on('close', async () => {
      if (socket.username) {
        // Only remove the user if they are still listed on THIS server. If they
        // already reconnected elsewhere, their hash entry now points to the new
        // server and must not be deleted.
        const current = await pub.hGet(USERS_KEY, socket.username);
        if (current && JSON.parse(current).server === label) {
          await pub.hDel(USERS_KEY, socket.username);
          await pub.publish(PRESENCE_CHANNEL, 'update');
        }
      }
    });
  });

  // ---------------------------------------------------------------------------
  // 4. Redis subscriptions — this is the cross-server glue.
  // ---------------------------------------------------------------------------
  // Chat messages: whenever ANY server publishes a chat message, every server
  // (including the one that sent it) receives it here and forwards it to its
  // own connected clients.
  await sub.subscribe(CHAT_CHANNEL, (message) => {
    broadcastLocal(JSON.parse(message));
  });

  // Presence: whenever the roster changes anywhere, refresh the user list for
  // this server's clients from the shared Redis hash.
  await sub.subscribe(PRESENCE_CHANNEL, () => {
    pushUserList();
  });

  // ---------------------------------------------------------------------------
  // 5. Go live.
  // ---------------------------------------------------------------------------
  server.listen(port, () => {
    console.log(`[${label}] running at http://localhost:${port}`);
  });
}

module.exports = { startServer };
