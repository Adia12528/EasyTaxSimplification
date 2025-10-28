const express = require('express');
const router = express.Router();
const multer = require('multer');
const { createClient } = require('@supabase/supabase-js');
const requireAuth = require('../middleware/auth');
const path = require('path');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } }); // 25MB limit

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_KEY;
const SUPABASE_BUCKET = process.env.SUPABASE_BUCKET || 'documents';

let supabase = null;
if (SUPABASE_URL && SUPABASE_KEY) {
  supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
} else {
  console.warn('Supabase not configured (SUPABASE_URL/SUPABASE_KEY missing). Document uploads will be disabled.');
}

router.get('/upload', requireAuth, (req, res) => {
  res.render('documents/upload', { title: 'Upload Documents', user: req.session.user, error: null, success: null });
});

router.post('/upload', requireAuth, upload.single('file'), async (req, res) => {
  if (!supabase) return res.status(500).render('documents/upload', { title: 'Upload Documents', user: req.session.user, error: 'Storage not configured on server.', success: null });
  if (!req.file) return res.status(400).render('documents/upload', { title: 'Upload Documents', user: req.session.user, error: 'No file uploaded.', success: null });

  try {
    const userId = req.session.user.userid || req.session.user.email || 'unknown';
    const ext = path.extname(req.file.originalname);
    const filename = `${userId}/${Date.now()}_${req.file.originalname}`.replace(/\s+/g, '_');

    const { data, error } = await supabase.storage
      .from(SUPABASE_BUCKET)
      .upload(filename, req.file.buffer, { cacheControl: '3600', upsert: false });

    if (error) throw error;

    // Make public URL
    const { publicURL, error: urlErr } = await supabase.storage.from(SUPABASE_BUCKET).getPublicUrl(data.path);
    if (urlErr) throw urlErr;

    return res.render('documents/upload', { title: 'Upload Documents', user: req.session.user, error: null, success: publicURL });
  } catch (e) {
    console.error('Upload error', e.message || e);
    return res.status(500).render('documents/upload', { title: 'Upload Documents', user: req.session.user, error: 'Upload failed. ' + (e.message || ''), success: null });
  }
});

module.exports = router;
