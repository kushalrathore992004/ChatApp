require('dotenv').config();
console.log('MONGODB_URI loaded:', process.env.MONGODB_URI ? 'YES' : 'NO — undefined!');  // new line

const dns = require('dns');
dns.setServers(['8.8.8.8', '1.1.1.1']);

const path = require('path');
const http = require('http');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const { Server } = require('socket.io');

const connectDB = require('./server/config/db');
const { notFound, errorHandler } = require('./server/middleware/errorHandler');
const { registerSocketHandlers } = require('./server/sockets/socketHandler');

const authRoutes = require('./server/routes/authRoutes');
const userRoutes = require('./server/routes/userRoutes');
const messageRoutes = require('./server/routes/messageRoutes');
const groupRoutes = require('./server/routes/groupRoutes');
const connectionRoutes = require('./server/routes/connectionRoutes');

// Connect to MongoDB Atlas
connectDB();

const app = express();
const server = http.createServer(app);

// Resolve allowed CORS origins from env (comma separated), default to * for dev convenience
const rawOrigins = process.env.CLIENT_ORIGIN || '*';
const corsOrigins = rawOrigins === '*' ? '*' : rawOrigins.split(',').map((o) => o.trim());

const io = new Server(server, {
  cors: {
    origin: corsOrigins,
    methods: ['GET', 'POST'],
    credentials: true
  },
  maxHttpBufferSize: 1e7
});

// ---------- Global middleware ----------
app.use(
  helmet({
    contentSecurityPolicy: false, // disabled so the vanilla-JS client can load inline scripts/styles freely
    crossOriginResourcePolicy: { policy: 'cross-origin' }
  })
);
app.use(cors({ origin: corsOrigins, credentials: true }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

if (process.env.NODE_ENV !== 'production') {
  app.use(morgan('dev'));
}

// General API rate limiter to mitigate abuse/DoS
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 500,
  standardHeaders: true,
  legacyHeaders: false
});
app.use('/api', apiLimiter);

// Serve uploaded avatars statically
app.use('/uploads', express.static(path.join(__dirname, 'server', 'uploads')));

// Serve the vanilla JS frontend
app.use(express.static(path.join(__dirname, 'client')));

// ---------- API routes ----------
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/groups', groupRoutes);
app.use('/api/connections', connectionRoutes);

// Health check endpoint, handy for uptime checks / Colab tunnel verification
app.get('/api/health', (req, res) => {
  res.status(200).json({ success: true, message: 'Server is healthy', timestamp: new Date().toISOString() });
});

// Fallback: any non-API GET request serves the SPA-like client (login page as default entry)
app.get('*', (req, res, next) => {
  if (req.originalUrl.startsWith('/api')) return next();
  res.sendFile(path.join(__dirname, 'client', 'index.html'));
});

// ---------- Socket.IO ----------
registerSocketHandlers(io);

// ---------- Error handling (must be last) ----------
app.use(notFound);
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

server.listen(PORT, () => {
  console.log(`Server running in ${process.env.NODE_ENV || 'development'} mode on port ${PORT}`);
});

// Gracefully handle unhandled promise rejections instead of crashing silently
process.on('unhandledRejection', (err) => {
  console.error(`Unhandled Rejection: ${err.message}`);
});

module.exports = { app, server, io };