const mongoose = require('mongoose');

const connectionSchema = new mongoose.Schema(
  {
    requester: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    status: {
      type: String,
      enum: ['pending', 'accepted', 'rejected'],
      default: 'pending'
    }
  },
  { timestamps: true }
);

// Prevent duplicate connection requests between the same two users
connectionSchema.index({ requester: 1, recipient: 1 }, { unique: true });

// A user can never send a request to themselves
connectionSchema.pre('validate', function preventSelfConnection(next) {
  if (this.requester.toString() === this.recipient.toString()) {
    return next(new Error('Cannot send a connection request to yourself'));
  }
  next();
});

/**
 * Helper: find any connection document between two users regardless of who
 * sent the original request (since requester/recipient are directional).
 */
connectionSchema.statics.findBetween = function findBetween(userIdA, userIdB) {
  return this.findOne({
    $or: [
      { requester: userIdA, recipient: userIdB },
      { requester: userIdB, recipient: userIdA }
    ]
  });
};

module.exports = mongoose.model('Connection', connectionSchema);