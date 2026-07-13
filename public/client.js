/*
 * client.js — runs in the browser.
 * -----------------------------------------------------------------------------
 * 1. Login with username + role (Lecturer / Student).
 * 2. WebSocket connection:
 *      - The page you opened decides your FIRST server:
 *          http://localhost:3000  ->  connect to Server 1
 *          http://localhost:3001  ->  connect to Server 2
 *      - FAILOVER: if your server dies, the client automatically switches to
 *        the other server, re-joins, and updates the "Connected to" badge.
 * 3. Lecturers can send ANNOUNCEMENTS (highlighted) and responses.
 *    Students can send RESPONSES only.
 * -----------------------------------------------------------------------------
 */

// The two servers in the distributed system.
const SERVERS = [
  { name: 'server1 (Port 3000)', url: 'ws://localhost:3000', pill: 'pill-server1' },
  { name: 'server2 (Port 3001)', url: 'ws://localhost:3001', pill: 'pill-server2' },
];

// Start on the server that served this page (port 3001 -> index 1, else 0).
let serverIndex = window.location.port === '3001' ? 1 : 0;

let socket = null;    // active WebSocket
let profile = null;   // { username, role } kept for re-join after failover
let joined = false;   // true after login; failover only runs while logged in

// --------------------------- element shortcuts --------------------------------
const $ = (id) => document.getElementById(id);

// ------------------------------- Login ----------------------------------------
$('joinBtn').addEventListener('click', join);
$('username').addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });

function join() {
  const username = $('username').value.trim();
  const role = $('role').value;
  if (!username) { $('username').focus(); return; }

  profile = { username, role };
  joined = true;

  // Swap screens and set up header info.
  $('login').classList.add('hidden');
  $('app').classList.remove('hidden');
  $('welcome').textContent = `👋 Welcome, ${username}`;
  $('roleBadge').textContent = role === 'Lecturer' ? '👩‍🏫 LECTURER' : '🧑‍🎓 STUDENT';
  $('roleBadge').className = `pill ${role === 'Lecturer' ? 'pill-lecturer' : 'pill-student'}`;

  // Lecturers get the announcement panel; students do not.
  $('announcePanel').classList.toggle('hidden', role !== 'Lecturer');

  connect();
}

// ------------------------------- Logout ---------------------------------------
$('logoutBtn').addEventListener('click', () => {
  joined = false;                    // stop the failover loop
  if (socket) socket.close();        // server removes us from the Redis user list
  location.reload();                 // back to the login screen
});

// ---------------------- Connection + automatic failover -----------------------
function connect() {
  const target = SERVERS[serverIndex];
  setServerBadge('connecting…', 'pill-connecting');

  socket = new WebSocket(target.url);

  // Connected -> introduce ourselves (also runs again after every failover).
  socket.onopen = () => {
    socket.send(JSON.stringify({ type: 'join', username: profile.username, role: profile.role }));
  };

  socket.onmessage = (event) => handleServerMessage(JSON.parse(event.data));

  // Connection lost (server stopped / crashed) -> switch to the OTHER server.
  socket.onclose = () => {
    if (!joined) return;
    setServerBadge('reconnecting…', 'pill-reconnecting');
    addSystem('⚠ Connection lost — reconnecting to another server…');
    serverIndex = (serverIndex + 1) % SERVERS.length;   // 0 <-> 1
    setTimeout(connect, 1000);                          // retry after 1 s
  };

  socket.onerror = () => socket.close();
}

// --------------------- messages arriving from the server ----------------------
function handleServerMessage(msg) {
  // Server tells us its identity -> update the "Connected to" badge.
  if (msg.type === 'welcome') {
    const s = msg.server.includes('3000') ? SERVERS[0] : SERVERS[1];
    setServerBadge(s.name, s.pill);
    addSystem(`✔ Connected to ${s.name}`);
  }

  // A chat message (announcement or response) from ANY user on ANY server.
  if (msg.type === 'chat') addMessage(msg);

  // The shared user list changed somewhere.
  if (msg.type === 'users') renderUsers(msg.users);
}

// ------------------------------ Sending ---------------------------------------
// Students + lecturers: responses.
$('responseBtn').addEventListener('click', sendResponse);
$('responseInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') sendResponse(); });

function sendResponse() {
  sendChat($('responseInput'), 'response');
}

// Lecturers only: announcements.
$('announceBtn').addEventListener('click', () => sendChat($('announceInput'), 'announcement'));

function sendChat(inputEl, kind) {
  const text = inputEl.value.trim();
  if (!text || !socket || socket.readyState !== WebSocket.OPEN) return;
  socket.send(JSON.stringify({ type: 'chat', kind, text }));
  inputEl.value = '';
  inputEl.focus();
}

// ------------------------------ Rendering --------------------------------------
function setServerBadge(text, pillClass) {
  const el = $('serverBadge');
  el.textContent = text;
  el.className = `pill ${pillClass}`;
}

function addMessage(msg) {
  const isAnnouncement = msg.kind === 'announcement';
  const isMe = profile && msg.username === profile.username;
  const via = msg.server.includes('3000') ? 'server1' : 'server2';

  const el = document.createElement('div');
  el.className = `msg ${isAnnouncement ? 'announcement' : 'response'}`;
  el.innerHTML = `
    <div class="msg-head">
      <span class="msg-kind">${isAnnouncement ? '📣 ANNOUNCEMENT:' : '💬 RESPONSE:'}</span>
      <span class="msg-who">${msg.role === 'Lecturer' ? '👩‍🏫' : '🧑‍🎓'} ${escapeHtml(msg.username)} (${msg.role.toLowerCase()})${isMe ? ' [You]' : ''}</span>
      <span class="msg-time">${msg.timestamp}</span>
    </div>
    <div class="msg-text">${escapeHtml(msg.text)}</div>
    <div class="msg-via">via ${via}</div>`;

  const box = $('messages');
  box.appendChild(el);
  box.scrollTop = box.scrollHeight;
}

function addSystem(text) {
  const el = document.createElement('div');
  el.className = 'msg system';
  el.textContent = text;
  const box = $('messages');
  box.appendChild(el);
  box.scrollTop = box.scrollHeight;
}

function renderUsers(users) {
  $('userCount').textContent = users.length;
  const list = $('userList');
  list.innerHTML = '';
  users.forEach((u) => {
    const li = document.createElement('li');
    const isMe = profile && u.username === profile.username;
    li.innerHTML = `
      ${escapeHtml(u.username)}
      <span class="badge ${u.role === 'Lecturer' ? 'badge-lecturer' : 'badge-student'}">${u.role.toLowerCase()}</span>
      ${isMe ? '<span class="you">(You)</span>' : ''}`;
    list.appendChild(li);
  });
}

// Prevent HTML injection when displaying user-typed text.
function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}
