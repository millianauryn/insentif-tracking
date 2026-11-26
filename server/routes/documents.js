const express = require('express');
const { requireAuth, requireRole } = require('../middleware.js');

function createDocumentsRouter(db, options = {}) {
  const router = express.Router();
  const auth = options.requireAuth || requireAuth;

  router.get('/', auth, (req, res) => {
    res.json({ documents: [], total: 0 });
  });

  router.post('/', auth, (req, res) => {
    if (!['officer', 'superadmin'].includes(req.user.role)) {
      return res.status(403).json({ error: { code: 'AUTH_FORBIDDEN', message: 'Read-only role cannot create documents' } });
    }
    res.json({ message: 'Dokumen dibuat' });
  });

  router.patch('/:id', auth, (req, res) => {
    res.json({ message: 'Dokumen diupdate' });
  });

  router.delete('/:id', auth, requireRole('superadmin'), (req, res) => {
    res.json({ message: 'Dokumen dihapus' });
  });

  router.get('/:id', auth, (req, res) => {
    res.json({ document: {} });
  });

  return router;
}

module.exports = createDocumentsRouter;