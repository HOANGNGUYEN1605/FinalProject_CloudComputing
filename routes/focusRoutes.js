const express = require('express');
const router = express.Router();
const focusController = require('../controllers/focusController');
const { authenticateToken } = require('../middlewares/auth');

router.post('/sessions', authenticateToken, focusController.createSession);
router.get('/stats', authenticateToken, focusController.getStats);

module.exports = router;
