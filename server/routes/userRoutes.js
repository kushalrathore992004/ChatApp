const express = require('express');
const { getUsers, getUserById, updateProfile, uploadAvatar } = require('../controllers/userController');
const { protect } = require('../middleware/auth');
const upload = require('../middleware/upload');

const router = express.Router();

router.use(protect); // all user routes require authentication

router.get('/', getUsers);
router.get('/:id', getUserById);
router.put('/profile', updateProfile);
router.post('/avatar', upload.single('avatar'), uploadAvatar);

module.exports = router;
