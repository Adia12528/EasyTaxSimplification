const express = require('express');
const multer = require('multer');
const path = require('path');
const router = express.Router();

// Configure multer for file uploads
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, 'public/uploads/');
    },
    filename: (req, file, cb) => {
        cb(null, Date.now() + path.extname(file.originalname));
    }
});

const upload = multer({ storage });

// Defensive middleware: ensure req.session exists and filingData is always an object
router.use((req, res, next) => {
    try {
        if (!req.session) req.session = {};
        if (!req.session.filingData) req.session.filingData = {};
    } catch (e) {
        // If session store isn't configured this will still prevent crashes when reading filingData
        req.session = req.session || {};
        req.session.filingData = req.session.filingData || {};
    }
    next();
});

// Filing steps
router.get('/start', (req, res) => {
    if (!req.session.user) return res.redirect('/auth/login');
    res.render('filing-start', { 
    title: 'Start Filing - Tax Mate',
        user: req.session.user 
    });
});

// Support legacy link: redirect /filing/quick-start to the central quick-start route
router.get('/quick-start', (req, res) => {
    if (!req.session.user) return res.redirect('/auth/login');
    // prefer rendering the central quick-start if available at /quick-start, otherwise redirect
    return res.redirect('/quick-start');
});

// POST handler to initiate quick filing from /filing/quick-start/start
router.post('/quick-start/start', (req, res) => {
    if (!req.session.user) return res.redirect('/auth/login');
    if (!req.session.filingData) req.session.filingData = {};
    req.session.quickFiling = true;

    const docs = (req.session.documents || []);
    const form16 = docs.find(d => (d.type || '').toLowerCase().includes('form-16') || (d.originalName || '').toLowerCase().includes('form16') || (d.originalName || '').toLowerCase().includes('form-16'));
    if (form16) req.session.filingData.form16 = form16.filename;

    return res.redirect('/filing/step2');
});

router.get('/step1', (req, res) => {
    if (!req.session.user) return res.redirect('/auth/login');
    res.render('filing-step1', { 
    title: 'Step 1: Profile Setup - Tax Mate',
        user: req.session.user 
    });
});

router.post('/step1', (req, res) => {
    if (!req.session.filingData) req.session.filingData = {};
    req.session.filingData = { ...req.session.filingData, ...req.body };
    res.redirect('/filing/step2');
});

router.get('/step2', (req, res) => {
    if (!req.session.user) return res.redirect('/auth/login');
    res.render('filing-step2', { 
    title: 'Step 2: Income Details - Tax Mate',
        user: req.session.user 
    });
});

router.get('/step3', (req, res) => {
    if (!req.session.user) return res.redirect('/auth/login');
    // Step 3: Deductions
    res.render('filing-step3', {
        title: 'Step 3: Deductions - Tax Mate',
        user: req.session.user,
        filingData: req.session.filingData || {}
    });
});

router.post('/step3', (req, res) => {
    if (!req.session.user) return res.redirect('/auth/login');
    if (!req.session.filingData) req.session.filingData = {};
    req.session.filingData = { ...req.session.filingData, ...req.body };
    res.redirect('/filing/step4');
});

router.post('/step2', upload.single('form16'), (req, res) => {
    if (!req.session.filingData) req.session.filingData = {};
    if (req.file) {
        req.session.filingData.form16 = req.file.filename;
    }
    req.session.filingData = { ...req.session.filingData, ...req.body };
    res.redirect('/filing/step3');
});

router.get('/step4', (req, res) => {
    if (!req.session.user) return res.redirect('/auth/login');
    // Regime comparison / analyzer page
    res.render('filing-step4', {
        title: 'Regime Comparison - Tax Mate',
        user: req.session.user,
        filingData: req.session.filingData || {},
        quickFiling: !!req.session.quickFiling
    });
});

router.get('/review', (req, res) => {
    if (!req.session.user) return res.redirect('/auth/login');
    res.render('filing/review', {
        title: 'Calculation Review - Tax Mate',
        user: req.session.user,
        filingData: req.session.filingData || {},
        regimeHistory: req.session.regimeHistory || []
    });
});

// Save a regime comparison entry into session history
router.post('/regime-history/add', express.json(), (req, res) => {
    if (!req.session.user) return res.status(401).json({ error: 'not authenticated' });
    const payload = req.body || {};
    // expected payload: { inputs: {...}, oldTax: number, newTax: number, breakdown: { old:..., new:... } }
    const entry = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2,8),
        createdAt: new Date().toISOString(),
        inputs: payload.inputs || {},
        oldTax: Number(payload.oldTax || 0),
        newTax: Number(payload.newTax || 0),
        breakdown: payload.breakdown || {}
    };
    if (!req.session.regimeHistory) req.session.regimeHistory = [];
    req.session.regimeHistory.unshift(entry);
    // keep last 25
    req.session.regimeHistory = req.session.regimeHistory.slice(0,25);
    return res.json({ success: true, entry, count: req.session.regimeHistory.length });
});

// Clear regime history
router.post('/regime-history/clear', (req, res) => {
    if (!req.session.user) return res.status(401).json({ error: 'not authenticated' });
    req.session.regimeHistory = [];
    return res.json({ success: true });
});

// Add more steps similarly...

// Tax calculation API
router.post('/calculate', (req, res) => {
    const { income, deductions, regime } = req.body;
    
    // Simple tax calculation logic
    const tax = calculateTax(income, deductions, regime);
    
    res.json({ 
        success: true, 
        taxLiability: tax,
        recommendedRegime: tax.old > tax.new ? 'new' : 'old'
    });
});

function calculateTax(income, deductions, regime) {
    // Basic tax calculation logic (simplified)
    let taxableIncome = income - deductions;
    let tax = 0;
    
    if (regime === 'old') {
        // Old regime calculation
        if (taxableIncome > 1000000) tax = 112500 + (taxableIncome - 1000000) * 0.3;
        else if (taxableIncome > 500000) tax = 12500 + (taxableIncome - 500000) * 0.2;
        else if (taxableIncome > 250000) tax = (taxableIncome - 250000) * 0.05;
    } else {
        // New regime calculation
        if (taxableIncome > 1500000) tax = 187500 + (taxableIncome - 1500000) * 0.3;
        else if (taxableIncome > 1200000) tax = 90000 + (taxableIncome - 1200000) * 0.2;
        else if (taxableIncome > 900000) tax = 45000 + (taxableIncome - 900000) * 0.15;
        else if (taxableIncome > 600000) tax = 15000 + (taxableIncome - 600000) * 0.1;
        else if (taxableIncome > 300000) tax = (taxableIncome - 300000) * 0.05;
    }
    
    return {
        old: regime === 'old' ? tax : calculateTax(income, 0, 'old').tax,
        new: regime === 'new' ? tax : calculateTax(income, 0, 'new').tax
    };
}

module.exports = router;