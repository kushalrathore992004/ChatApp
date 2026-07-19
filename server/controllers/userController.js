const User = require('../models/User');
const Connection = require('../models/Connection');
const xss = require('xss');

/**
 * @route   GET /api/users
 * @desc    Get all users except the currently logged in user (for the contact list),
 *          each annotated with the connection status relative to the logged in user:
 *          'none' | 'pending_sent' | 'pending_received' | 'connected'
 * @access  Private
 */
const getUsers = async (req, res, next) => {
  try {
    // Never let the browser cache this — connectionStatus must always reflect
    // the latest DB state, otherwise a stale 304/cached response can make an
    // just-accepted connection appear as "none"/"pending" in the UI.
    res.set('Cache-Control', 'no-store');

    const myId = req.user._id;

    const users = await User.find({ _id: { $ne: myId } })
      .select('username email avatar bio status isOnline lastSeen')
      .sort({ username: 1 });

    // Pull every connection document involving me in one query, then map
    // each user to their relationship with me, rather than querying per-user.
    const myConnections = await Connection.find({
      $or: [{ requester: myId }, { recipient: myId }]
    });

    const connectionByOtherUserId = new Map();
    myConnections.forEach((c) => {
      const otherUserId = c.requester.toString() === myId.toString() ? c.recipient.toString() : c.requester.toString();
      connectionByOtherUserId.set(otherUserId, c);
    });

    const usersWithStatus = users.map((user) => {
      const conn = connectionByOtherUserId.get(user._id.toString());
      let connectionStatus = 'none';
      let connectionId = null;

      if (conn) {
        connectionId = conn._id;
        if (conn.status === 'accepted') {
          connectionStatus = 'connected';
        } else if (conn.status === 'pending') {
          connectionStatus = conn.requester.toString() === myId.toString() ? 'pending_sent' : 'pending_received';
        } else if (conn.status === 'rejected') {
          connectionStatus = 'none'; // treat rejected as if no request exists, allowing a fresh one
        }
      }

      return { ...user.toObject(), connectionStatus, connectionId };
    });

    res.status(200).json({ success: true, users: usersWithStatus });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   GET /api/users/:id
 * @desc    Get a single user's public profile
 * @access  Private
 */
const getUserById = async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id).select('username email avatar bio status isOnline lastSeen');
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    res.status(200).json({ success: true, user });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   PUT /api/users/profile
 * @desc    Update the logged in user's profile (username, bio, status)
 * @access  Private
 */
const updateProfile = async (req, res, next) => {
  try {
    const { username, bio, status } = req.body;
    const user = req.user;

    if (username) user.username = xss(username.trim());
    if (bio !== undefined) user.bio = xss(bio.trim());
    if (status && ['online', 'offline', 'away', 'busy'].includes(status)) {
      user.status = status;
    }

    await user.save();

    res.status(200).json({ success: true, message: 'Profile updated', user: user.toJSON() });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   POST /api/users/avatar
 * @desc    Upload / update the logged in user's profile picture
 * @access  Private
 */
const uploadAvatar = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No file uploaded' });
    }

    const user = req.user;
    user.avatar = `/uploads/${req.file.filename}`;
    await user.save();

    res.status(200).json({ success: true, message: 'Avatar updated', user: user.toJSON() });
  } catch (error) {
    next(error);
  }
};

module.exports = { getUsers, getUserById, updateProfile, uploadAvatar };