const express = require('express');
const router = express.Router();
const wellnessController = require('../controllers/wellnessController');
const { authenticateToken } = require('../middlewares/auth');

router.get('/today', authenticateToken, wellnessController.getTodayWellness);
router.post('/water', authenticateToken, wellnessController.logWater);
router.put('/log', authenticateToken, wellnessController.upsertWellnessLog);
router.get('/history', authenticateToken, wellnessController.getWellnessHistory);
router.get('/analytics', authenticateToken, wellnessController.getUnifiedAnalytics);

module.exports = router;
