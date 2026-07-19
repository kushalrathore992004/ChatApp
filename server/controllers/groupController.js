const { validationResult } = require('express-validator');
const xss = require('xss');
const Group = require('../models/Group');

/**
 * @route   POST /api/groups
 * @desc    Create a new group chat
 * @access  Private
 */
const createGroup = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, message: errors.array()[0].msg });
    }

    const { name, description, members } = req.body;

    const uniqueMembers = Array.from(new Set([...members, req.user._id.toString()]));

    const group = await Group.create({
      name: xss(name),
      description: xss(description || ''),
      admin: req.user._id,
      members: uniqueMembers
    });

    const populated = await group.populate('members', 'username avatar isOnline');

    res.status(201).json({ success: true, message: 'Group created', group: populated });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   GET /api/groups
 * @desc    Get all groups the logged in user belongs to
 * @access  Private
 */
const getMyGroups = async (req, res, next) => {
  try {
    const groups = await Group.find({ members: req.user._id })
      .populate('members', 'username avatar isOnline')
      .populate('admin', 'username')
      .sort({ updatedAt: -1 });

    res.status(200).json({ success: true, groups });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   GET /api/groups/:id
 * @desc    Get a single group's details
 * @access  Private
 */
const getGroupById = async (req, res, next) => {
  try {
    const group = await Group.findById(req.params.id)
      .populate('members', 'username avatar isOnline')
      .populate('admin', 'username');

    if (!group) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }
    if (!group.members.some((m) => m._id.toString() === req.user._id.toString())) {
      return res.status(403).json({ success: false, message: 'You are not a member of this group' });
    }

    res.status(200).json({ success: true, group });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   PUT /api/groups/:id/members
 * @desc    Add a member to the group (admin only)
 * @access  Private
 */
const addMember = async (req, res, next) => {
  try {
    const { memberId } = req.body;
    const group = await Group.findById(req.params.id);

    if (!group) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }
    if (group.admin.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'Only the group admin can add members' });
    }
    if (group.members.some((m) => m.toString() === memberId)) {
      return res.status(400).json({ success: false, message: 'User is already a member' });
    }

    group.members.push(memberId);
    await group.save();

    const populated = await group.populate('members', 'username avatar isOnline');

    res.status(200).json({ success: true, message: 'Member added', group: populated });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   DELETE /api/groups/:id/members/:memberId
 * @desc    Remove a member from the group (admin only, or self-removal)
 * @access  Private
 */
const removeMember = async (req, res, next) => {
  try {
    const { id, memberId } = req.params;
    const group = await Group.findById(id);

    if (!group) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }

    const isAdmin = group.admin.toString() === req.user._id.toString();
    const isSelf = memberId === req.user._id.toString();

    if (!isAdmin && !isSelf) {
      return res.status(403).json({ success: false, message: 'Not authorized to remove this member' });
    }

    group.members = group.members.filter((m) => m.toString() !== memberId);
    await group.save();

    res.status(200).json({ success: true, message: 'Member removed' });
  } catch (error) {
    next(error);
  }
};

module.exports = { createGroup, getMyGroups, getGroupById, addMember, removeMember };
