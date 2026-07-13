# NexaTech Notify — Distributed Real-Time Notification System

CSC 2883 Final Assignment · WebSocket + Redis · Node.js

A web-based notification system where lecturers post announcements and students
receive them instantly. It runs on **two servers** that share messages through
**Redis**, and clients **automatically reconnect** to the other server if one fails.

---

## Files

| File | Purpose |
|------|---------|
| `chatServer.js` | Shared server logic (WebSocket + Redis). Used by both servers. |
| `server1.js` | Starts node 1 on port **3000**. |
| `server2.js` | Starts node 2 on port **3001**. |
| `public/index.html` | Web client structure (login + chat). |
| `public/style.css` | Styling (role and server colour coding). |
| `public/client.js` | Client logic + automatic failover. |

---

## Prerequisites

- **Node.js** (v18 or newer)
- **Redis** — easiest via Docker:

```bash
docker run --name redis -p 6379:6379 -d redis
```

## Setup

```bash
npm install
```

## Run (use 3 terminals)

```bash
# Terminal 1 — make sure Redis is running (Docker command above)

# Terminal 2
node server1.js      # http://localhost:3000

# Terminal 3
node server2.js      # http://localhost:3001
```

Then open the client in your browser:

- **http://localhost:3000** — one or more tabs
- **http://localhost:3001** — one or more tabs

Log in with a name, pick **Lecturer** or **Student**, and start sending messages.
Messages appear in every tab regardless of which server it is connected to.

---

## How it works (short version)

1. Each server runs its own WebSocket server for the browsers connected to it.
2. When anyone sends a message, that server **publishes** it to a Redis channel.
3. Every server **subscribes** to that channel, so all of them receive the
   message and forward it to their own browsers → **cross-server messaging**.
4. The list of connected users is stored in a **Redis hash**, so it is the same
   on both servers.
5. If a server dies, the browser's `onclose` handler switches to the other
   server's address and re-joins → **automatic failover**.

---

## Screenshot guide (Task 1 deliverables)

| # | Required screenshot | How to capture |
|---|---------------------|----------------|
| i | User interface | The login screen, or the main chat window. |
| ii | Lecturer sending notification | Log in as Lecturer, send an announcement. |
| iii | Student receiving notification | A Student tab showing that announcement arrive. |
| iv | Student sending response | Log in as Student in another tab, send a reply. |
| v | Clients connected to different servers | Two tabs — one on `:3000` (indigo pill), one on `:3001` (violet pill). |
| vi | Cross-server communication | A message sent on `:3000` appearing in the `:3001` tab. |
| vii | Before server failure | Both servers running; note the connection pills. |
| viii | After server failure | Stop `server1` (Ctrl+C). The pill turns amber "Reconnecting…". |
| ix | Client reconnecting to another server | The same tab now shows the violet **Server 2 (3001)** pill. |

Notes for the demo / screenshots:

- The **"Connected to"** badge in the header is the server connection display:
  **green = server1 (Port 3000)**, **violet = server2 (Port 3001)**,
  **amber = reconnecting** after a failure.
- The page you open decides your first server: open `localhost:3000` to join
  server 1 and `localhost:3001` to join server 2. This makes it easy to put
  clients on different servers for screenshots v and vi.
- Every message shows **via server1 / via server2** so cross-server messages
  are visible in the screenshots.
- For the failover demo (vii–ix): have tabs on both servers chatting, press
  **Ctrl+C** in server1's terminal, and watch its clients show "reconnecting…"
  then switch to the server2 badge — while chat keeps working.
