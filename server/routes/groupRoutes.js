const express = require('express');
const {
  createGroup,
  getMyGroups,
  getGroupById,
  addMember,
  removeMember
} = require('../controllers/groupController');
const { protect } = require('../middleware/auth');
const { groupValidation } = require('../utils/validators');

const router = express.Router();

router.use(protect); // all group routes require authentication

router.post('/', groupValidation, createGroup);
router.get('/', getMyGroups);
router.get('/:id', getGroupById);
router.put('/:id/members', addMember);
router.delete('/:id/members/:memberId', removeMember);

module.exports = router;
