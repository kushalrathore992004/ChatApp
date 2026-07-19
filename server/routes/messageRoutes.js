const express = require('express');
const {
  getConversation,
  getGroupMessages,
  sendMessage,
  searchMessages,
  markAsSeen
} = require('../controllers/messageController');
const { protect } = require('../middleware/auth');
const { messageValidation, searchValidation } = require('../utils/validators');

const router = express.Router();

router.use(protect); // all message routes require authentication

// IMPORTANT: specific routes must be declared before the dynamic /:userId route
router.get('/search', searchValidation, searchMessages);
router.get('/group/:groupId', getGroupMessages);
router.put('/seen/:userId', markAsSeen);
router.get('/:userId', getConversation);
router.post('/', messageValidation, sendMessage);

module.exports = router;
