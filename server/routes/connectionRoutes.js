const express = require('express');
const { protect } = require('../middleware/auth');
const {
  sendRequest,
  acceptRequest,
  rejectRequest,
  removeConnection,
  getMyConnections,
  getIncomingRequests,
  getOutgoingRequests
} = require('../controllers/connectionController');

const router = express.Router();

// All connection routes require authentication
router.use(protect);

// Static-path routes MUST come before the dynamic '/:connectionId' route below,
// otherwise Express would try to match "requests" as a connectionId.
router.get('/requests/incoming', getIncomingRequests);
router.get('/requests/outgoing', getOutgoingRequests);

router.get('/', getMyConnections);
router.post('/request/:userId', sendRequest);
router.put('/:connectionId/accept', acceptRequest);
router.put('/:connectionId/reject', rejectRequest);
router.delete('/:connectionId', removeConnection);

module.exports = router;