const jwt = require('jsonwebtoken');
const xss = require('xss');
const User = require('../models/User');
const Message = require('../models/Message');
const Group = require('../models/Group');
const Connection = require('../models/Connection');

// Maps userId (string) -> Set of socket ids, allowing multiple tabs/devices per user
const onlineUsers = new Map();

const addOnlineSocket = (userId, socketId) => {
  if (!onlineUsers.has(userId)) {
    onlineUsers.set(userId, new Set());
  }
  onlineUsers.get(userId).add(socketId);
};

const removeOnlineSocket = (userId, socketId) => {
  if (onlineUsers.has(userId)) {
    onlineUsers.get(userId).delete(socketId);
    if (onlineUsers.get(userId).size === 0) {
      onlineUsers.delete(userId);
    }
  }
};

const isUserOnline = (userId) => onlineUsers.has(userId);

const VALID_MESSAGE_TYPES = ['text', 'image', 'video', 'audio', 'file'];

/**
 * Registers all Socket.IO event handlers on the given io instance.
 * @param {import('socket.io').Server} io
 */
const registerSocketHandlers = (io) => {
  // Authenticate every socket connection using the JWT sent in the handshake
  io.use(async (socket, next) => {
    try {
      const token =
        socket.handshake.auth?.token ||
        socket.handshake.headers?.authorization?.split(' ')[1];

      if (!token) {
        return next(new Error('Authentication error: no token provided'));
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(decoded.id);

      if (!user) {
        return next(new Error('Authentication error: user not found'));
      }

      socket.user = user;
      next();
    } catch (error) {
      next(new Error('Authentication error: invalid or expired token'));
    }
  });

  io.on('connection', async (socket) => {
    const userId = socket.user._id.toString();
    console.log(`Socket connected: ${socket.user.username} (${socket.id})`);

    addOnlineSocket(userId, socket.id);

    // Join a personal room named after the user id so we can target them directly
    socket.join(userId);

    // Update DB status and let everyone know this user came online
    await User.findByIdAndUpdate(userId, { isOnline: true, status: 'online' });
    socket.broadcast.emit('user:online', { userId, username: socket.user.username });

    // Join all group rooms this user belongs to, so group messages reach them
    const myGroups = await Group.find({ members: userId }).select('_id');
    myGroups.forEach((g) => socket.join(`group:${g._id}`));

    // Send the initial list of currently online user ids to this socket
    socket.emit('users:online-list', Array.from(onlineUsers.keys()));

    /**
     * DIRECT (1-to-1) or GROUP MESSAGE — text or media.
     * payload: { receiverId, groupId, content, messageType, attachment }
     *   - messageType: 'text' | 'image' | 'video' | 'audio' | 'file' (defaults to 'text')
     *   - attachment: { url, mimeType, size, originalName } — required unless messageType is 'text'
     *     (obtained beforehand via POST /api/messages/upload)
     *
     * Direct messages require an accepted Connection between sender and receiver;
     * group messages require the sender to currently be a member of the group.
     */
    socket.on('message:send', async (payload, callback) => {
      try {
        const { receiverId, groupId, content, messageType, attachment } = payload || {};
        const type = VALID_MESSAGE_TYPES.includes(messageType) ? messageType : 'text';
        const cleanContent = xss((content || '').trim());

        if (type === 'text' && !cleanContent) {
          if (callback) callback({ success: false, message: 'Message content cannot be empty' });
          return;
        }
        if (type !== 'text' && !attachment?.url) {
          if (callback) callback({ success: false, message: 'Media messages require an attachment' });
          return;
        }
        if (!receiverId && !groupId) {
          if (callback) callback({ success: false, message: 'receiverId or groupId is required' });
          return;
        }

        if (receiverId) {
          const connection = await Connection.findBetween(userId, receiverId);
          if (!connection || connection.status !== 'accepted') {
            if (callback) {
              callback({ success: false, message: 'You must be connected with this user before sending a message' });
            }
            return;
          }
        } else if (groupId) {
          const group = await Group.findById(groupId);
          if (!group || !group.members.some((m) => m.toString() === userId)) {
            if (callback) callback({ success: false, message: 'You are not a member of this group' });
            return;
          }
        }

        const message = await Message.create({
          sender: userId,
          receiver: receiverId || null,
          group: groupId || null,
          messageType: type,
          content: cleanContent,
          attachment: type !== 'text' ? attachment : undefined,
          delivered: true
        });

        const populated = await message.populate('sender', 'username avatar');
        const messageData = populated.toObject();

        if (groupId) {
          // Broadcast to every member of the group room (including sender for multi-device sync)
          io.to(`group:${groupId}`).emit('message:receive', messageData);
        } else {
          // Send to receiver's personal room and echo back to sender's other devices
          io.to(receiverId).emit('message:receive', messageData);
          socket.emit('message:receive', messageData);

          // Fire a notification event to the receiver if they are online but not in this chat
          io.to(receiverId).emit('notification:new-message', {
            from: { id: userId, username: socket.user.username, avatar: socket.user.avatar },
            preview: type === 'text' ? cleanContent.slice(0, 80) : `sent a${type === 'image' ? 'n' : ''} ${type}`
          });
        }

        if (callback) callback({ success: true, message: messageData });
      } catch (error) {
        console.error('message:send error', error.message);
        if (callback) callback({ success: false, message: 'Failed to send message' });
      }
    });

    /**
     * TYPING INDICATORS
     * payload: { receiverId } or { groupId }
     */
    socket.on('typing:start', (payload) => {
      const { receiverId, groupId } = payload || {};
      const data = { userId, username: socket.user.username, groupId: groupId || null };
      if (groupId) {
        socket.to(`group:${groupId}`).emit('typing:start', data);
      } else if (receiverId) {
        io.to(receiverId).emit('typing:start', data);
      }
    });

    socket.on('typing:stop', (payload) => {
      const { receiverId, groupId } = payload || {};
      const data = { userId, username: socket.user.username, groupId: groupId || null };
      if (groupId) {
        socket.to(`group:${groupId}`).emit('typing:stop', data);
      } else if (receiverId) {
        io.to(receiverId).emit('typing:stop', data);
      }
    });

    /**
     * SEEN STATUS
     * payload: { senderId } -> marks all messages from senderId to me as seen
     */
    socket.on('message:seen', async (payload) => {
      try {
        const { senderId, groupId } = payload || {};

        if (groupId) {
          await Message.updateMany(
            { group: groupId, seenBy: { $ne: userId } },
            { $addToSet: { seenBy: userId } }
          );
          io.to(`group:${groupId}`).emit('message:seen-update', { by: userId, groupId });
        } else if (senderId) {
          await Message.updateMany(
            { sender: senderId, receiver: userId, seenBy: { $ne: userId } },
            { $addToSet: { seenBy: userId } }
          );
          io.to(senderId).emit('message:seen-update', { by: userId, viewerId: userId, chatWith: senderId });
        }
      } catch (error) {
        console.error('message:seen error', error.message);
      }
    });

    /**
     * CONNECTION REQUESTS — real-time notifications only. The actual create/accept/reject
     * logic lives in the REST API (connectionController.js); the client calls that API and,
     * on success, emits these events so the other party's UI updates live without a refresh.
     *
     * payload for 'connection:request-sent': { recipientId, connection }
     * payload for 'connection:request-accepted' / 'connection:request-rejected': { otherUserId, connection }
     */
    socket.on('connection:request-sent', (payload) => {
      const { recipientId, connection } = payload || {};
      if (recipientId) {
        io.to(recipientId).emit('connection:request-received', {
          from: { id: userId, username: socket.user.username, avatar: socket.user.avatar },
          connection
        });
      }
    });

    socket.on('connection:request-accepted', (payload) => {
      const { otherUserId, connection } = payload || {};
      if (otherUserId) {
        io.to(otherUserId).emit('connection:accepted', {
          by: { id: userId, username: socket.user.username, avatar: socket.user.avatar },
          connection
        });
      }
    });

    /**
     * GROUP ROOM MANAGEMENT - join a newly created/joined group in real time
     */
    socket.on('group:join', (groupId) => {
      socket.join(`group:${groupId}`);
    });

    socket.on('group:leave', (groupId) => {
      socket.leave(`group:${groupId}`);
    });

    /**
     * DISCONNECT - update presence and notify others
     */
    socket.on('disconnect', async () => {
      console.log(`Socket disconnected: ${socket.user.username} (${socket.id})`);
      removeOnlineSocket(userId, socket.id);

      // Only mark the user fully offline if they have no other active sockets/tabs
      if (!isUserOnline(userId)) {
        await User.findByIdAndUpdate(userId, {
          isOnline: false,
          status: 'offline',
          lastSeen: new Date()
        });
        io.emit('user:offline', { userId, lastSeen: new Date() });
      }
    });
  });
};

module.exports = { registerSocketHandlers, isUserOnline };