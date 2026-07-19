# ChatApp — Real-Time Chat Application

A complete, production-ready real-time chat application built with **Node.js, Express, Socket.IO, MongoDB (Mongoose), JWT auth, and vanilla HTML/CSS/JS**. Supports one-to-one chat, group chat, typing indicators, seen receipts, online/offline presence, emoji, message search, profile pictures, and dark mode.

---

## 1. Tech Stack

| Layer          | Technology                                   |
|----------------|-----------------------------------------------|
| Frontend       | HTML5, CSS3, Vanilla JavaScript               |
| Backend        | Node.js, Express.js, Socket.IO                |
| Database       | MongoDB Atlas + Mongoose                      |
| Auth           | JWT + bcrypt                                  |
| File Uploads   | Multer                                        |
| Security       | Helmet, CORS, express-rate-limit, xss, express-validator |

## 2. Folder Structure

```
chat-app/
├── client/
│   ├── index.html
│   ├── login.html
│   ├── register.html
│   ├── chat.html
│   ├── css/
│   │   ├── style.css
│   │   ├── auth.css
│   │   └── chat.css
│   ├── js/
│   │   ├── utils.js
│   │   ├── login.js
│   │   ├── register.js
│   │   └── chat.js
│   └── assets/
├── server/
│   ├── config/db.js
│   ├── controllers/
│   │   ├── authController.js
│   │   ├── userController.js
│   │   ├── messageController.js
│   │   └── groupController.js
│   ├── middleware/
│   │   ├── auth.js
│   │   ├── errorHandler.js
│   │   └── upload.js
│   ├── models/
│   │   ├── User.js
│   │   ├── Message.js
│   │   └── Group.js
│   ├── routes/
│   │   ├── authRoutes.js
│   │   ├── userRoutes.js
│   │   ├── messageRoutes.js
│   │   └── groupRoutes.js
│   ├── sockets/socketHandler.js
│   ├── uploads/            (profile pictures land here)
│   └── utils/
│       ├── generateToken.js
│       └── validators.js
├── package.json
├── .env.example
├── server.js
└── README.md
```

## 3. Features

- **Auth**: Register, Login, Logout, JWT auth, bcrypt password hashing, protected routes.
- **Real-time chat**: 1-to-1 chat, group chat, instant messaging via Socket.IO, online/offline status, typing indicators, seen receipts, timestamps, in-app + browser notifications, emoji picker, message search, full message history.
- **Profile**: username, avatar upload, bio, status (online/away/busy/appear offline).
- **UI**: modern responsive design, mobile + desktop friendly, dark mode, smooth animations.
- **Security**: bcrypt hashing, JWT, input validation (express-validator), CORS, XSS sanitization, environment variables, centralized error handling, rate limiting.

---

## 4. MongoDB Atlas Setup (do this first)

1. Go to https://www.mongodb.com/cloud/atlas and create a free account / cluster.
2. Create a database user (Database Access → Add New Database User) and note the username/password.
3. Network Access → Add IP Address → **Allow access from anywhere** (`0.0.0.0/0`) — required since Colab's outbound IP is not static.
4. Clusters → Connect → "Drivers" → copy the connection string. It looks like:
   ```
   mongodb+srv://<username>:<password>@cluster0.xxxxx.mongodb.net/chatapp?retryWrites=true&w=majority
   ```
5. Replace `<username>` and `<password>` with your actual credentials, and keep the database name (e.g. `chatapp`) in the path.

---

## 5. Running Locally (non-Colab)

```bash
cd chat-app
cp .env.example .env
# edit .env and paste your MONGODB_URI and a strong JWT_SECRET
npm install
npm start
```

Then open `http://localhost:5000/login.html`.

---

## 6. Running Inside Google Colab (step by step)

Colab cells run shell commands with a leading `!`. Create a new notebook and run the following cells **in order**.

### Step 1 — Install Node.js (Colab ships with an old/no Node by default)

```python
!curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
!apt-get install -y nodejs
!node -v
!npm -v
```

### Step 2 — Upload or clone the project

If you have the project as a zip, upload it in the Colab file browser, then:

```python
!unzip -o chat-app.zip -d /content/
%cd /content/chat-app
```

(If instead you're pushing this to your own GitHub repo, use `!git clone <your-repo-url>` and `%cd` into it.)

### Step 3 — Install dependencies

```python
!npm install
```

### Step 4 — Configure environment variables

Create the `.env` file with your real MongoDB Atlas URI and a JWT secret. Run this in a Python cell (safer than shell-escaping quotes):

```python
env_content = """PORT=5000
NODE_ENV=production
MONGODB_URI=mongodb+srv://<username>:<password>@cluster0.xxxxx.mongodb.net/chatapp?retryWrites=true&w=majority
JWT_SECRET=replace_with_a_long_random_secret_string
JWT_EXPIRES_IN=7d
CLIENT_ORIGIN=*
MAX_UPLOAD_SIZE=5242880
"""
with open('/content/chat-app/.env', 'w') as f:
    f.write(env_content)
print("Wrote .env")
```

### Step 5 — Start the server in the background

Colab cells block while a process runs in the foreground, so launch it as a background process and log to a file:

```python
import subprocess
server_process = subprocess.Popen(
    ["npm", "start"],
    cwd="/content/chat-app",
    stdout=open("/content/server.log", "w"),
    stderr=subprocess.STDOUT
)
print("Server starting... PID:", server_process.pid)
```

Wait a few seconds, then check the log:

```python
!sleep 3 && cat /content/server.log
```

You should see: `Server running in production mode on port 5000` and `MongoDB connected: ...`.

### Step 6 — Expose the server publicly with a tunnel

Colab's local `localhost:5000` isn't reachable from your browser directly, so use a tunnel. Two options:

**Option A — ngrok (recommended)**

```python
!pip install pyngrok -q
from pyngrok import ngrok

# Sign up free at https://dashboard.ngrok.com/signup and paste your authtoken below
ngrok.set_auth_token("YOUR_NGROK_AUTHTOKEN")

public_url = ngrok.connect(5000, "http")
print("Your app is live at:", public_url)
```

Open the printed URL, append `/login.html` (e.g. `https://xxxx.ngrok-free.app/login.html`), and use the app.

**Option B — Cloudflare Tunnel (no signup required)**

```python
!wget -q https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -O cloudflared
!chmod +x cloudflared
!nohup ./cloudflared tunnel --url http://localhost:5000 > /content/cloudflared.log 2>&1 &
!sleep 6 && grep -o 'https://.*trycloudflare.com' /content/cloudflared.log
```

Open the printed `trycloudflare.com` URL + `/login.html`.

> Note: `cloudflared` downloads from `github.com`/`release-assets.githubusercontent.com`; if your network policy blocks these, use the ngrok option instead.

### Step 7 — Stop the server when done

```python
server_process.terminate()
```

---

## 7. API Overview

| Method | Endpoint                         | Description                          | Auth |
|--------|-----------------------------------|---------------------------------------|------|
| POST   | `/api/auth/register`              | Register a new user                   | No   |
| POST   | `/api/auth/login`                 | Login, returns JWT                    | No   |
| POST   | `/api/auth/logout`                | Logout, marks user offline            | Yes  |
| GET    | `/api/auth/me`                    | Get current authenticated user        | Yes  |
| GET    | `/api/users`                      | List all other users                  | Yes  |
| GET    | `/api/users/:id`                  | Get a user's public profile           | Yes  |
| PUT    | `/api/users/profile`              | Update username/bio/status            | Yes  |
| POST   | `/api/users/avatar`               | Upload profile picture (multipart)    | Yes  |
| GET    | `/api/messages/:userId`           | Get 1-1 conversation history          | Yes  |
| GET    | `/api/messages/group/:groupId`    | Get group conversation history        | Yes  |
| POST   | `/api/messages`                   | Send a message (REST fallback)        | Yes  |
| GET    | `/api/messages/search?q=term`     | Search your messages                  | Yes  |
| PUT    | `/api/messages/seen/:userId`      | Mark messages from a user as seen     | Yes  |
| POST   | `/api/groups`                     | Create a group                        | Yes  |
| GET    | `/api/groups`                     | List my groups                        | Yes  |
| GET    | `/api/groups/:id`                 | Get group details                     | Yes  |
| PUT    | `/api/groups/:id/members`         | Add a member (admin only)             | Yes  |
| DELETE | `/api/groups/:id/members/:memberId`| Remove a member                      | Yes  |
| GET    | `/api/health`                     | Health check                          | No   |

## 8. Socket.IO Events

| Event                    | Direction        | Payload                                    |
|---------------------------|------------------|---------------------------------------------|
| `message:send`            | client → server  | `{ receiverId or groupId, content }`         |
| `message:receive`          | server → client  | full message object                          |
| `typing:start` / `typing:stop` | both        | `{ receiverId or groupId }`                  |
| `message:seen`             | client → server  | `{ senderId or groupId }`                    |
| `message:seen-update`      | server → client  | `{ by, chatWith/groupId }`                   |
| `user:online` / `user:offline` | server → client | `{ userId }`                            |
| `notification:new-message` | server → client  | `{ from, preview }`                          |

## 9. Security Notes

- Never commit your real `.env` file. Only `.env.example` should be in version control.
- Rotate `JWT_SECRET` and MongoDB credentials if they are ever exposed.
- `CLIENT_ORIGIN=*` is convenient for Colab/demo use but should be restricted to your real domain in production.
