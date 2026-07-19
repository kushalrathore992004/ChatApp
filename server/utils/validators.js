const { body, query } = require('express-validator');

// Validation rules for user registration
const registerValidation = [
  body('username')
    .trim()
    .isLength({ min: 3, max: 30 })
    .withMessage('Username must be between 3 and 30 characters')
    .matches(/^[a-zA-Z0-9_.]+$/)
    .withMessage('Username can only contain letters, numbers, underscores and dots'),
  body('email').trim().isEmail().withMessage('Please provide a valid email address').normalizeEmail(),
  body('password')
    .isLength({ min: 6 })
    .withMessage('Password must be at least 6 characters long')
];

// Validation rules for login
const loginValidation = [
  body('email').trim().isEmail().withMessage('Please provide a valid email address').normalizeEmail(),
  body('password').notEmpty().withMessage('Password is required')
];

// Validation rules for sending a message via REST (socket messages are validated separately).
// content is only required for plain text messages — media messages (image/video/audio/file)
// carry their content via a separate upload step and may have an empty/optional caption.
const messageValidation = [
  body('messageType')
    .optional()
    .isIn(['text', 'image', 'video', 'audio', 'file'])
    .withMessage('Invalid message type'),
  body('content')
    .trim()
    .isLength({ max: 5000 })
    .withMessage('Message cannot exceed 5000 characters')
    .custom((value, { req }) => {
      const type = req.body.messageType || 'text';
      if (type === 'text' && value.length === 0) {
        throw new Error('Message content is required for text messages');
      }
      return true;
    }),
  body('attachment')
    .custom((value, { req }) => {
      const type = req.body.messageType || 'text';
      if (type !== 'text' && (!value || !value.url)) {
        throw new Error('Media messages must include an attachment with a url');
      }
      return true;
    })
];

// Validation rules for creating a group
const groupValidation = [
  body('name').trim().isLength({ min: 2, max: 50 }).withMessage('Group name must be between 2 and 50 characters'),
  body('members').isArray({ min: 1 }).withMessage('A group needs at least one member besides the admin')
];

// Validation rules for search
const searchValidation = [
  query('q').trim().isLength({ min: 1 }).withMessage('Search query cannot be empty')
];

module.exports = {
  registerValidation,
  loginValidation,
  messageValidation,
  groupValidation,
  searchValidation
};