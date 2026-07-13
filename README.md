# NexaTech Notify

A web based real time notification system for a college. A lecturer can send announcements and students receive them instantly. Students can send short responses. The system runs on two servers at the same time and shares messages between them using Redis, and if one server stops, the clients reconnect to the other server by themselves.

Built with Node.js, WebSocket (ws), and Redis.

## Files

| File | Purpose |
|------|---------|
| `chatServer.js` | Shared server logic (WebSocket and Redis). Used by both servers. |
| `server1.js` | Starts the first server on port 3000. |
| `server2.js` | Starts the second server on port 3001. |
| `public/index.html` | Web page for login and chat. |
| `public/style.css` | Styling. |
| `public/client.js` | Browser logic and automatic reconnection. |

## Requirements

* Node.js (v18 or newer)
* Redis (easiest to run with Docker):

```bash
docker run --name redis -p 6379:6379 -d redis
```

## Setup

```bash
npm install
```

## How to run

Make sure Redis is running, then start both servers in two terminals:

```bash
node server1.js   # runs on http://localhost:3000
node server2.js   # runs on http://localhost:3001
```

Open `http://localhost:3000` or `http://localhost:3001` in the browser. Log in with a name, pick Lecturer or Student, and start sending messages. Messages show up in every tab no matter which server it is connected to.

## How it works

Each server runs its own WebSocket server for the browsers connected to it. When a user sends a message, that server publishes it to a Redis channel. Every server subscribes to that channel, so all of them get the message and send it to their own browsers. This is how a message on one server reaches users on the other server. The list of connected users is also kept in Redis so it is the same on both servers. If a server stops, the browser notices the closed connection and connects to the other server on its own.
