const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema(
  {
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    // Set when this is a direct one-to-one message
    receiver: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    // Set when this message belongs to a group chat
    group: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Group',
      default: null
    },
    messageType: {
      type: String,
      enum: ['text', 'image', 'video', 'audio', 'file'],
      default: 'text'
    },
    // Required for text messages; optional caption for media messages
    content: {
      type: String,
      trim: true,
      default: '',
      maxlength: [5000, 'Message cannot exceed 5000 characters']
    },
    // Populated only when messageType !== 'text'
    attachment: {
      url: { type: String, default: null }, // e.g. "/uploads/media/169999-clip.mp4"
      mimeType: { type: String, default: null }, // e.g. "image/png", "video/mp4"
      size: { type: Number, default: null }, // bytes
      originalName: { type: String, default: null } // original filename, for downloads
    },
    seenBy: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
      }
    ],
    delivered: {
      type: Boolean,
      default: false
    }
  },
  { timestamps: true }
);

// Index to speed up conversation history lookups
messageSchema.index({ sender: 1, receiver: 1, createdAt: -1 });
messageSchema.index({ group: 1, createdAt: -1 });
messageSchema.index({ content: 'text' });

// A message must belong to either a 1-1 conversation or a group, never both/neither.
// Text messages need content; media messages need an attachment URL.
messageSchema.pre('validate', function enforceMessageShape(next) {
  if (!this.receiver && !this.group) {
    return next(new Error('Message must have either a receiver or a group'));
  }
  if (this.receiver && this.group) {
    return next(new Error('Message cannot have both a receiver and a group'));
  }
  if (this.messageType === 'text' && !this.content) {
    return next(new Error('Message content is required'));
  }
  if (this.messageType !== 'text' && !this.attachment?.url) {
    return next(new Error('Media messages must include an attachment URL'));
  }
  next();
});

module.exports = mongoose.model('Message', messageSchema);