const { validationResult } = require('express-validator');
const xss = require('xss');
const Message = require('../models/Message');
const Group = require('../models/Group');
const Connection = require('../models/Connection');
const { mimeToMessageType } = require('../middleware/uploadMedia');

/**
 * Shared guard: two users must have an accepted Connection before they can
 * exchange direct messages. Group messages are governed by group membership
 * instead (checked separately) and never go through this guard.
 */
const assertConnected = async (userIdA, userIdB) => {
  const connection = await Connection.findBetween(userIdA, userIdB);
  if (!connection || connection.status !== 'accepted') {
    const err = new Error('You must be connected with this user before sending a message');
    err.statusCode = 403;
    throw err;
  }
};

/**
 * @route   GET /api/messages/:userId
 * @desc    Get one-to-one conversation history between the logged in user and :userId
 * @access  Private
 */
const getConversation = async (req, res, next) => {
  try {
    const { userId } = req.params;
    const myId = req.user._id;

    // Only connected users can view each other's conversation history
    await assertConnected(myId, userId);

    const messages = await Message.find({
      group: null,
      $or: [
        { sender: myId, receiver: userId },
        { sender: userId, receiver: myId }
      ]
    })
      .sort({ createdAt: 1 })
      .populate('sender', 'username avatar')
      .populate('receiver', 'username avatar');

    res.status(200).json({ success: true, messages });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    next(error);
  }
};

/**
 * @route   GET /api/messages/group/:groupId
 * @desc    Get group conversation history
 * @access  Private
 */
const getGroupMessages = async (req, res, next) => {
  try {
    const { groupId } = req.params;

    const group = await Group.findById(groupId);
    if (!group) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }
    if (!group.members.some((m) => m.toString() === req.user._id.toString())) {
      return res.status(403).json({ success: false, message: 'You are not a member of this group' });
    }

    const messages = await Message.find({ group: groupId })
      .sort({ createdAt: 1 })
      .populate('sender', 'username avatar');

    res.status(200).json({ success: true, messages });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   POST /api/messages
 * @desc    Send a message over REST (fallback; primary path is Socket.IO).
 *          Supports both text messages and media messages (image/video/audio/file),
 *          the latter referencing a file already uploaded via /api/messages/upload.
 * @access  Private
 */
const sendMessage = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, message: errors.array()[0].msg });
    }

    const { receiverId, groupId, content, messageType, attachment } = req.body;

    if (!receiverId && !groupId) {
      return res.status(400).json({ success: false, message: 'Either receiverId or groupId is required' });
    }

    if (receiverId) {
      // Direct messages require an accepted connection between the two users
      await assertConnected(req.user._id, receiverId);
    } else {
      // Group messages require the sender to be a current member
      const group = await Group.findById(groupId);
      if (!group) {
        return res.status(404).json({ success: false, message: 'Group not found' });
      }
      if (!group.members.some((m) => m.toString() === req.user._id.toString())) {
        return res.status(403).json({ success: false, message: 'You are not a member of this group' });
      }
    }

    const message = await Message.create({
      sender: req.user._id,
      receiver: receiverId || null,
      group: groupId || null,
      messageType: messageType || 'text',
      content: content ? xss(content) : '',
      attachment: attachment || undefined
    });

    const populated = await message.populate('sender', 'username avatar');

    res.status(201).json({ success: true, message: populated });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    next(error);
  }
};

/**
 * @route   POST /api/messages/upload
 * @desc    Upload a media file (image/video/audio/file) for use in a chat message.
 *          Returns attachment metadata; the client then calls sendMessage (REST)
 *          or emits message:send (Socket.IO) with this attachment attached.
 * @access  Private
 */
const uploadMediaMessage = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No file uploaded' });
    }

    const messageType = mimeToMessageType(req.file.mimetype);

    const attachment = {
      url: `/uploads/media/${req.file.filename}`,
      mimeType: req.file.mimetype,
      size: req.file.size,
      originalName: req.file.originalname
    };

    res.status(200).json({ success: true, messageType, attachment });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   GET /api/messages/search?q=term
 * @desc    Search messages (of the logged in user) containing a term
 * @access  Private
 */
const searchMessages = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, message: errors.array()[0].msg });
    }

    const { q } = req.query;
    const myId = req.user._id;

    const messages = await Message.find({
      $and: [
        { $or: [{ sender: myId }, { receiver: myId }] },
        { content: { $regex: q, $options: 'i' } }
      ]
    })
      .sort({ createdAt: -1 })
      .limit(50)
      .populate('sender', 'username avatar')
      .populate('receiver', 'username avatar');

    res.status(200).json({ success: true, messages });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   PUT /api/messages/seen/:userId
 * @desc    Mark all messages from :userId to me as seen
 * @access  Private
 */
const markAsSeen = async (req, res, next) => {
  try {
    const { userId } = req.params;
    const myId = req.user._id;

    await Message.updateMany(
      { sender: userId, receiver: myId, seenBy: { $ne: myId } },
      { $addToSet: { seenBy: myId } }
    );

    res.status(200).json({ success: true, message: 'Messages marked as seen' });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getConversation,
  getGroupMessages,
  sendMessage,
  uploadMediaMessage,
  searchMessages,
  markAsSeen,
  assertConnected
};