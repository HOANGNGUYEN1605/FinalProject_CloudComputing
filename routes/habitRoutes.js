const express = require('express');
const router = express.Router();
const habitController = require('../controllers/habitController');
const { authenticateToken } = require('../middlewares/auth');

router.get('/', authenticateToken, habitController.getHabits);
router.post('/', authenticateToken, habitController.createHabit);
router.post('/:id/toggle', authenticateToken, habitController.toggleHabit);
router.delete('/:id', authenticateToken, habitController.deleteHabit);

module.exports = router;
