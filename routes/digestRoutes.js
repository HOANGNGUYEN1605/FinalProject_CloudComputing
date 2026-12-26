const express = require('express');
const router = express.Router();
const digestController = require('../controllers/digestController');
const { authenticateToken } = require('../middlewares/auth');

router.post('/send', authenticateToken, digestController.sendDigestNow);

module.exports = router;
