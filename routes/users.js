const express = require('express');
const { body, validationResult, param } = require('express-validator');
const { query } = require('../config/database');
const { asyncHandler } = require('../middleware/errorHandler.js');
const { authenticateToken, requireAdmin } = require('../middleware/auth');

const router = express.Router();

// All user routes require authentication and admin role
router.use(authenticateToken, requireAdmin);

// @route   GET /api/users
// @desc    Get all users with pagination and filtering
// @access  Admin only
router.get('/', asyncHandler(async (req, res) => {
  const { 
    page = 1, 
    limit = 10, 
    status, 
    search,
    sortBy = 'lastLoginTime',
    sortOrder = 'DESC'
  } = req.query;

  const offset = (parseInt(page) - 1) * parseInt(limit);
  
  // Build WHERE clause
  let whereConditions = [];
  let queryParams = [];

  if (status && ['active', 'blocked'].includes(status)) {
    whereConditions.push('status = ?');
    queryParams.push(status);
  }

  if (search) {
    whereConditions.push('(name LIKE ? OR email LIKE ?)');
    queryParams.push(`%${search}%`, `%${search}%`);
  }

  const whereClause = whereConditions.length > 0 
    ? `WHERE ${whereConditions.join(' AND ')}`
    : '';

  // Validate sort fields
  const allowedSortFields = ['name', 'email', 'lastLoginTime', 'registrationTime', 'status'];
  const sortField = allowedSortFields.includes(sortBy) ? sortBy : 'lastLoginTime';
  const sortDirection = sortOrder.toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

  // Get users with pagination
  const users = await query(
    `SELECT id, name, email, status, role, lastLoginTime, registrationTime, createdAt
     FROM users 
     ${whereClause}
     ORDER BY ${sortField} ${sortDirection}
     LIMIT ? OFFSET ?`,
    [...queryParams, parseInt(limit), offset]
  );

  // Get total count for pagination
  const totalResult = await query(
    `SELECT COUNT(*) as total FROM users ${whereClause}`,
    queryParams
  );

  const total = totalResult[0].total;
  const totalPages = Math.ceil(total / parseInt(limit));

  res.json({
    success: true,
    data: {
      users,
      pagination: {
        currentPage: parseInt(page),
        totalPages,
        totalUsers: total,
        hasNext: parseInt(page) < totalPages,
        hasPrev: parseInt(page) > 1
      }
    }
  });
}));

// @route   GET /api/users/stats
// @desc    Get user statistics
// @access  Admin only
router.get('/stats', asyncHandler(async (req, res) => {
  const [totalUsers] = await query('SELECT COUNT(*) as count FROM users');
  const [activeUsers] = await query('SELECT COUNT(*) as count FROM users WHERE status = "active"');
  const [blockedUsers] = await query('SELECT COUNT(*) as count FROM users WHERE status = "blocked"');
  const [recentUsers] = await query(
    'SELECT COUNT(*) as count FROM users WHERE registrationTime >= DATE_SUB(NOW(), INTERVAL 30 DAY)'
  );

  res.json({
    success: true,
    data: {
      totalUsers: totalUsers.count,
      activeUsers: activeUsers.count,
      blockedUsers: blockedUsers.count,
      recentUsers: recentUsers.count
    }
  });
}));

// @route   GET /api/users/:id
// @desc    Get user by ID
// @access  Admin only
router.get('/:id', [
  param('id').isUUID().withMessage('Invalid user ID format')
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors: errors.array()
    });
  }

  const users = await query(
    `SELECT id, name, email, status, role, lastLoginTime, registrationTime, createdAt
     FROM users WHERE id = ?`,
    [req.params.id]
  );

  if (users.length === 0) {
    return res.status(404).json({
      success: false,
      message: 'User not found'
    });
  }

  res.json({
    success: true,
    data: {
      user: users[0]
    }
  });
}));

// @route   PUT /api/users/:id/block
// @desc    Block a user
// @access  Admin only
router.put('/:id/block', [
  param('id').isUUID().withMessage('Invalid user ID format')
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors: errors.array()
    });
  }

  const userId = req.params.id;

  // Check if user exists
  const users = await query('SELECT id, status, role FROM users WHERE id = ?', [userId]);
  if (users.length === 0) {
    return res.status(404).json({
      success: false,
      message: 'User not found'
    });
  }

  const user = users[0];

  // Prevent blocking admin users (optional security measure)
  if (user.role === 'admin') {
    return res.status(400).json({
      success: false,
      message: 'Cannot block admin users'
    });
  }

  // Prevent self-blocking
  if (userId === req.user.id) {
    return res.status(400).json({
      success: false,
      message: 'Cannot block yourself'
    });
  }

  if (user.status === 'blocked') {
    return res.status(400).json({
      success: false,
      message: 'User is already blocked'
    });
  }

  // Block the user
  await query('UPDATE users SET status = "blocked" WHERE id = ?', [userId]);

  res.json({
    success: true,
    message: 'User blocked successfully'
  });
}));

// @route   PUT /api/users/:id/unblock
// @desc    Unblock a user
// @access  Admin only
router.put('/:id/unblock', [
  param('id').isUUID().withMessage('Invalid user ID format')
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors: errors.array()
    });
  }

  const userId = req.params.id;

  // Check if user exists
  const users = await query('SELECT id, status FROM users WHERE id = ?', [userId]);
  if (users.length === 0) {
    return res.status(404).json({
      success: false,
      message: 'User not found'
    });
  }

  const user = users[0];

  if (user.status === 'active') {
    return res.status(400).json({
      success: false,
      message: 'User is already active'
    });
  }

  // Unblock the user
  await query('UPDATE users SET status = "active" WHERE id = ?', [userId]);

  res.json({
    success: true,
    message: 'User unblocked successfully'
  });
}));

// @route   POST /api/users/bulk-action
// @desc    Perform bulk actions on users (block, unblock, delete)
// @access  Admin only
router.post('/bulk-action', [
  body('userIds')
    .isArray({ min: 1 })
    .withMessage('User IDs array is required and must not be empty'),
  body('userIds.*')
    .isUUID()
    .withMessage('Invalid user ID format'),
  body('action')
    .isIn(['block', 'unblock', 'delete'])
    .withMessage('Action must be block, unblock, or delete')
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors: errors.array()
    });
  }

  const { userIds, action } = req.body;

  // Prevent self-action
  if (userIds.includes(req.user.id)) {
    return res.status(400).json({
      success: false,
      message: 'Cannot perform bulk actions on yourself'
    });
  }

  // Check if all users exist and get their roles
  const placeholders = userIds.map(() => '?').join(',');
  const users = await query(
    `SELECT id, role, status FROM users WHERE id IN (${placeholders})`,
    userIds
  );

  if (users.length !== userIds.length) {
    return res.status(404).json({
      success: false,
      message: 'One or more users not found'
    });
  }

  // Prevent actions on admin users (optional security measure)
  const adminUsers = users.filter(user => user.role === 'admin');
  if (adminUsers.length > 0 && (action === 'block' || action === 'delete')) {
    return res.status(400).json({
      success: false,
      message: `Cannot ${action} admin users`
    });
  }

  let result;
  switch (action) {
    case 'block':
      result = await query(
        `UPDATE users SET status = 'blocked' WHERE id IN (${placeholders}) AND status = 'active'`,
        userIds
      );
      break;
    case 'unblock':
      result = await query(
        `UPDATE users SET status = 'active' WHERE id IN (${placeholders}) AND status = 'blocked'`,
        userIds
      );
      break;
    case 'delete':
      result = await query(
        `DELETE FROM users WHERE id IN (${placeholders}) AND role != 'admin'`,
        userIds
      );
      break;
  }

  res.json({
    success: true,
    message: `Bulk ${action} completed successfully`,
    data: {
      affectedRows: result.affectedRows
    }
  });
}));

// @route   DELETE /api/users/:id
// @desc    Delete a user
// @access  Admin only
router.delete('/:id', [
  param('id').isUUID().withMessage('Invalid user ID format')
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors: errors.array()
    });
  }

  const userId = req.params.id;

  // Check if user exists
  const users = await query('SELECT id, role FROM users WHERE id = ?', [userId]);
  if (users.length === 0) {
    return res.status(404).json({
      success: false,
      message: 'User not found'
    });
  }

  const user = users[0];

  // Prevent deleting admin users
  if (user.role === 'admin') {
    return res.status(400).json({
      success: false,
      message: 'Cannot delete admin users'
    });
  }

  // Prevent self-deletion
  if (userId === req.user.id) {
    return res.status(400).json({
      success: false,
      message: 'Cannot delete yourself'
    });
  }

  // Delete the user
  await query('DELETE FROM users WHERE id = ?', [userId]);

  res.json({
    success: true,
    message: 'User deleted successfully'
  });
}));

module.exports = router;