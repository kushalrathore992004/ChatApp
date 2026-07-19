const Connection = require('../models/Connection');
const User = require('../models/User');

/**
 * @route   POST /api/connections/request/:userId
 * @desc    Send a connection request to another user
 * @access  Private
 */
const sendRequest = async (req, res, next) => {
  try {
    const { userId } = req.params;
    const myId = req.user._id;

    if (userId === myId.toString()) {
      return res.status(400).json({ success: false, message: 'You cannot connect with yourself' });
    }

    const targetUser = await User.findById(userId);
    if (!targetUser) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const existing = await Connection.findBetween(myId, userId);
    if (existing) {
      if (existing.status === 'accepted') {
        return res.status(400).json({ success: false, message: 'You are already connected with this user' });
      }
      if (existing.status === 'pending') {
        return res.status(400).json({ success: false, message: 'A connection request is already pending' });
      }
      // Previously rejected — allow a fresh request by resetting it
      existing.requester = myId;
      existing.recipient = userId;
      existing.status = 'pending';
      await existing.save();
      const populated = await existing.populate([
        { path: 'requester', select: 'username avatar' },
        { path: 'recipient', select: 'username avatar' }
      ]);
      return res.status(201).json({ success: true, message: 'Connection request sent', connection: populated });
    }

    const connection = await Connection.create({ requester: myId, recipient: userId });
    const populated = await connection.populate([
      { path: 'requester', select: 'username avatar' },
      { path: 'recipient', select: 'username avatar' }
    ]);

    res.status(201).json({ success: true, message: 'Connection request sent', connection: populated });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(400).json({ success: false, message: 'A connection request already exists between you two' });
    }
    next(error);
  }
};

/**
 * @route   PUT /api/connections/:connectionId/accept
 * @desc    Accept a pending connection request sent to me
 * @access  Private
 */
const acceptRequest = async (req, res, next) => {
  try {
    const { connectionId } = req.params;
    const connection = await Connection.findById(connectionId);

    if (!connection) {
      return res.status(404).json({ success: false, message: 'Connection request not found' });
    }
    if (connection.recipient.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'Only the recipient can accept this request' });
    }
    if (connection.status !== 'pending') {
      return res.status(400).json({ success: false, message: `Request is already ${connection.status}` });
    }

    connection.status = 'accepted';
    await connection.save();

    const populated = await connection.populate([
      { path: 'requester', select: 'username avatar isOnline' },
      { path: 'recipient', select: 'username avatar isOnline' }
    ]);

    res.status(200).json({ success: true, message: 'Connection accepted', connection: populated });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   PUT /api/connections/:connectionId/reject
 * @desc    Reject a pending connection request sent to me
 * @access  Private
 */
const rejectRequest = async (req, res, next) => {
  try {
    const { connectionId } = req.params;
    const connection = await Connection.findById(connectionId);

    if (!connection) {
      return res.status(404).json({ success: false, message: 'Connection request not found' });
    }
    if (connection.recipient.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'Only the recipient can reject this request' });
    }
    if (connection.status !== 'pending') {
      return res.status(400).json({ success: false, message: `Request is already ${connection.status}` });
    }

    connection.status = 'rejected';
    await connection.save();

    res.status(200).json({ success: true, message: 'Connection request rejected' });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   DELETE /api/connections/:connectionId
 * @desc    Cancel a request I sent, or remove an existing connection
 * @access  Private
 */
const removeConnection = async (req, res, next) => {
  try {
    const { connectionId } = req.params;
    const myId = req.user._id.toString();
    const connection = await Connection.findById(connectionId);

    if (!connection) {
      return res.status(404).json({ success: false, message: 'Connection not found' });
    }
    const isRequester = connection.requester.toString() === myId;
    const isRecipient = connection.recipient.toString() === myId;

    if (!isRequester && !isRecipient) {
      return res.status(403).json({ success: false, message: 'Not authorized to remove this connection' });
    }

    await connection.deleteOne();

    res.status(200).json({ success: true, message: 'Connection removed' });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   GET /api/connections
 * @desc    Get my accepted connections
 * @access  Private
 */
const getMyConnections = async (req, res, next) => {
  try {
    const myId = req.user._id;

    const connections = await Connection.find({
      status: 'accepted',
      $or: [{ requester: myId }, { recipient: myId }]
    })
      .populate('requester', 'username avatar isOnline status lastSeen')
      .populate('recipient', 'username avatar isOnline status lastSeen')
      .sort({ updatedAt: -1 });

    // Flatten to "the other user" + connectionId for easy frontend consumption
    const results = connections.map((c) => {
      const otherUser = c.requester._id.toString() === myId.toString() ? c.recipient : c.requester;
      return { connectionId: c._id, user: otherUser, connectedAt: c.updatedAt };
    });

    res.status(200).json({ success: true, connections: results });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   GET /api/connections/requests/incoming
 * @desc    Get pending requests sent TO me
 * @access  Private
 */
const getIncomingRequests = async (req, res, next) => {
  try {
    const requests = await Connection.find({ recipient: req.user._id, status: 'pending' })
      .populate('requester', 'username avatar isOnline bio')
      .sort({ createdAt: -1 });

    res.status(200).json({ success: true, requests });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   GET /api/connections/requests/outgoing
 * @desc    Get pending requests I sent that are awaiting a response
 * @access  Private
 */
const getOutgoingRequests = async (req, res, next) => {
  try {
    const requests = await Connection.find({ requester: req.user._id, status: 'pending' })
      .populate('recipient', 'username avatar isOnline bio')
      .sort({ createdAt: -1 });

    res.status(200).json({ success: true, requests });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  sendRequest,
  acceptRequest,
  rejectRequest,
  removeConnection,
  getMyConnections,
  getIncomingRequests,
  getOutgoingRequests
};