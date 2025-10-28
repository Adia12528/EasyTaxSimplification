const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');

router.get('/', (req, res) => {
    res.render('index', { 
    title: 'Tax Mate - Smart Income Tax Filing',
        user: req.session.user 
    });
});

// Return list of available videos (filenames) in public/videos
router.get('/videos/list', (req, res) => {
    try {
        const videosDir = path.join(__dirname, '..', 'public', 'videos');
        if (!fs.existsSync(videosDir)) return res.json([]);
        const files = fs.readdirSync(videosDir).filter(f => f.toLowerCase().endsWith('.mp4'));
        return res.json(files);
    } catch (err) {
        console.error('Failed to read videos dir', err);
        return res.status(500).json([]);
    }
});

router.get('/taxbot', (req, res) => {
    res.render('taxbot', { 
        title: 'TaxBot Assistant - Get Tax Help',
        user: req.session.user 
    });
});

router.get('/learn', (req, res) => {
    res.render('learn', { 
        title: 'Learn Center - Tax Education',
        user: req.session.user 
    });
});

router.get('/dashboard', (req, res) => {
    if (!req.session.user) return res.redirect('/auth/login');
    // Prepare documents and saved reference entries for dashboard
    const docs = (req.session.documents || []).filter(d => {
        try {
            const p = path.join(__dirname, '..', 'public', 'uploads', d.filename || '');
            return d.filename && fs.existsSync(p);
        } catch (e) { return false; }
    });

    res.render('dashboard', {
        title: 'Dashboard - Tax Mate',
        user: req.session.user,
        documents: docs,
        form26as: req.session.form26as || []
    });
});

module.exports = router;
