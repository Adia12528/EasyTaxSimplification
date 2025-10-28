const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const router = express.Router();

// Configure multer for file uploads
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, 'public/uploads/');
    },
    filename: (req, file, cb) => {
        cb(null, Date.now() + '-' + file.originalname);
    }
});

const upload = multer({ 
    storage: storage,
    fileFilter: (req, file, cb) => {
        const fileTypes = /jpeg|jpg|png|pdf/;
        const extname = fileTypes.test(path.extname(file.originalname).toLowerCase());
        const mimetype = fileTypes.test(file.mimetype);
        
        if (mimetype && extname) {
            return cb(null, true);
        } else {
            cb(new Error('Only PDF, JPG, and PNG files are allowed'));
        }
    },
    limits: { fileSize: 5 * 1024 * 1024 } // 5MB limit
});

// Helper: basic tax calculator used by scan (uses simple old-regime slabs)
function simpleTaxCalc(income) {
    let taxable = Math.max(0, Math.round(income));
    let tax = 0;
    if (taxable > 1000000) tax = 112500 + (taxable - 1000000) * 0.3;
    else if (taxable > 500000) tax = 12500 + (taxable - 500000) * 0.2;
    else if (taxable > 250000) tax = (taxable - 250000) * 0.05;
    else tax = 0;
    const cess = Math.round(tax * 0.04);
    return { base: Math.round(tax), cess, total: Math.round(tax + cess) };
}

// Save Form26AS / AIS / TIS reference data (simple JSON paste)
router.post('/documents/form26as', express.json(), (req, res) => {
    if (!req.session.user) return res.status(401).json({ error: 'not authenticated' });
    const payload = req.body || {};
    // Expect payload to be { entries: [ { source, type, income, tds } ] }
    const entries = Array.isArray(payload.entries) ? payload.entries : [];
    // Replace entire saved reference data with provided entries
    req.session.form26as = entries;
    return res.json({ success: true, saved: entries.length });
});

// Add a single Form26AS/AIS/TIS entry to session-stored reference data
router.post('/documents/form26as/add', express.json(), (req, res) => {
    if (!req.session.user) return res.status(401).json({ error: 'not authenticated' });
    const entry = req.body && req.body.entry;
    if (!entry || typeof entry !== 'object') return res.status(400).json({ error: 'missing entry' });
    if (!req.session.form26as) req.session.form26as = [];
    req.session.form26as.push(entry);
    return res.json({ success: true, saved: req.session.form26as.length, entryIndex: req.session.form26as.length - 1, entries: req.session.form26as });
});

// Delete a single reference entry by index
router.post('/documents/form26as/delete', express.json(), (req, res) => {
    if (!req.session.user) return res.status(401).json({ error: 'not authenticated' });
    const idx = Number.isFinite ? Number(req.body && req.body.index) : parseInt(req.body && req.body.index, 10);
    const index = Number.isNaN(idx) ? parseInt(req.body && req.body.index, 10) : idx;
    if (!req.session.form26as || typeof index !== 'number' || Number.isNaN(index) || index < 0 || index >= req.session.form26as.length) {
        return res.status(400).json({ error: 'invalid index' });
    }
    const removed = req.session.form26as.splice(index, 1);
    return res.json({ success: true, removed: removed[0] || null, entries: req.session.form26as });
});

// Heuristic extract endpoint: given a filename (or using last uploaded file in session), return prefilled fields
router.post('/documents/extract', express.json(), (req, res) => {
    if (!req.session.user) return res.status(401).json({ error: 'not authenticated' });
    const filename = (req.body && req.body.filename) || null;
    let target = null;
    if (filename) {
        target = (req.session.documents || []).find(d => d.filename === filename || d.originalName === filename) || null;
    }
    // fallback: use last uploaded file in session
    if (!target) {
        const arr = req.session.documents || [];
        if (arr.length) target = arr[arr.length - 1];
    }

    if (!target) return res.status(400).json({ error: 'no uploaded file found to extract' });

    // Simple heuristic extraction based on filename patterns
    const name = (target.originalName || target.filename || '').toLowerCase();
    const entry = { source: '', type: '', income: 0, tds: 0 };

    if (name.includes('form16') || name.includes('form-16')) {
        entry.type = 'form16';
        // try to guess employer as source
        const parts = name.replace(/[-_\.]/g, ' ').split(' ');
        entry.source = parts.slice(0, Math.min(3, parts.length)).join(' ').replace(/\d+/g,'').trim();
    } else if (name.includes('bank') || name.includes('interest')) {
        entry.type = 'bank_interest';
        entry.source = 'Bank';
    } else if (name.includes('tds')) {
        entry.type = 'tds';
        entry.source = 'Unknown';
    } else {
        entry.type = 'other';
        entry.source = name.split(' ')[0] || 'Unknown';
    }

    // Try to parse numbers from filename as a hint for income/tds
    const nums = (name.match(/\d{3,}/g) || []).map(n => Number(n));
    if (nums.length) {
        entry.income = nums[0];
        if (nums.length > 1) entry.tds = nums[1];
    }

    return res.json({ success: true, entry, file: target });
});

// Smart Scan endpoint: performs heuristic checks and returns findings
router.post('/documents/scan', express.json(), (req, res) => {
    if (!req.session.user) return res.status(401).json({ error: 'not authenticated' });

    // Structured result that includes only the five requested checks
    const result = {
        errorDetection: [],
        dataMatching: [],
        missingInformationAlerts: [],
        taxCalculationCheck: [],
        filingAccuracy: []
    };

    const filing = req.session.filingData || {};
    const docs = (req.session.documents || []).slice();
    const ref = req.session.form26as || [];

    // --- 1) Error Detection ---
    if (filing.pan) {
        const pan = String(filing.pan).trim();
        if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) {
            result.errorDetection.push({ code: 'PAN_INVALID', message: 'PAN looks invalid (expected format: AAAAA9999A).' });
        }
    } else {
        result.errorDetection.push({ code: 'PAN_MISSING', message: 'PAN not provided in profile.' });
    }

    if (filing.aadhaar) {
        const a = String(filing.aadhaar).replace(/\s+/g, '');
        if (!/^\d{12}$/.test(a)) {
            result.errorDetection.push({ code: 'AADHAAR_INVALID', message: 'Aadhaar should be 12 digits.' });
        }
    }

    // --- 2) Data Matching ---
    const refIncomeSum = ref.reduce((s, e) => s + (Number(e.income) || 0), 0);
    const refTdsSum = ref.reduce((s, e) => s + (Number(e.tds) || 0), 0);
    const declaredIncome = Number(filing.salary || filing.gross || filing.grossIncome || filing.income || 0);
    const declaredTds = Number(filing.tds || filing.tdsTotal || 0);

    // If Form26AS/AIS has entries, report a matching summary and mismatches
    if (ref.length > 0) {
        result.dataMatching.push({
            code: 'REF_SUMMARY',
            message: 'Reference data summary from Form26AS/AIS/TIS.',
            summary: { refIncomeSum, refTdsSum, declaredIncome, declaredTds }
        });

        if (refIncomeSum > declaredIncome) {
            result.dataMatching.push({ code: 'INCOME_MISMATCH', message: `Form26AS/AIS shows ₹${refIncomeSum.toLocaleString()} income whereas declared income is ₹${declaredIncome.toLocaleString()}.` });
        }
        if (refTdsSum > declaredTds) {
            result.dataMatching.push({ code: 'TDS_MISMATCH', message: `Form26AS/AIS shows total TDS ₹${refTdsSum.toLocaleString()} whereas declared TDS is ₹${declaredTds.toLocaleString()}.` });
        }
    } else {
        result.dataMatching.push({ code: 'NO_REFERENCE', message: 'No Form26AS/AIS/TIS reference data saved. Paste your reference data to run matching.' });
    }

    // --- 3) Missing Information Alerts ---
    // Look for bank interest / capital gains in reference data and check if declared
    const bankInterestRef = ref.filter(e => String(e.type || '').toLowerCase().includes('interest') || String(e.source || '').toLowerCase().includes('bank'));
    const capitalGainsRef = ref.filter(e => String(e.type || '').toLowerCase().includes('capital') || String(e.type || '').toLowerCase().includes('cg'));

    if (bankInterestRef.length > 0) {
        const totalBankIncome = bankInterestRef.reduce((s, e) => s + (Number(e.income) || 0), 0);
        // crude check: if not included in salary/gross fields, flag
        if (declaredIncome === 0 || declaredIncome < totalBankIncome) {
            result.missingInformationAlerts.push({ code: 'BANK_INTEREST_MISSING', message: `Form26AS shows bank interest ₹${totalBankIncome.toLocaleString()} which may be missing from your return.` });
        }
    }
    if (capitalGainsRef.length > 0) {
        const totalCg = capitalGainsRef.reduce((s, e) => s + (Number(e.income) || 0), 0);
        if (totalCg > 0 && !filing.capitalGains && !filing.capital_gain) {
            result.missingInformationAlerts.push({ code: 'CAPITAL_GAINS_MISSING', message: `Reference data shows capital gains ₹${totalCg.toLocaleString()} which are not reported in your filing.` });
        }
    }

    // --- 4) Tax Calculation Check ---
    const expected = simpleTaxCalc(Math.max(0, declaredIncome - (Number(filing.deductions || 0) + Number(filing.std || 0) || 0)));
    const savedCalc = (req.session.calculations && req.session.calculations[req.session.calculations.length - 1]) || null;
    if (savedCalc && savedCalc.payload && savedCalc.payload.results) {
        const savedTotal = Number(savedCalc.payload.results.afterCredits || savedCalc.payload.results.total || 0);
        const diff = Math.abs(savedTotal - expected.total);
        result.taxCalculationCheck.push({ code: 'EXPECTED_TAX', message: 'Expected tax computed from declared income.', expected: expected });
        result.taxCalculationCheck.push({ code: 'SAVED_TAX', message: 'Most recently saved tax calculation found in session.', saved: savedTotal, diff });
        if (diff > Math.max(500, Math.round(expected.total * 0.05))) {
            result.taxCalculationCheck.push({ code: 'TAX_MISMATCH', message: `Saved tax (₹${savedTotal.toLocaleString()}) differs from expected (₹${expected.total.toLocaleString()}). Consider recalculating.` });
        }
    } else {
        result.taxCalculationCheck.push({ code: 'NO_SAVED_CALC', message: 'No saved tax calculation found. Run the Smart Calculator to generate an authoritative calculation.' });
        result.taxCalculationCheck.push({ code: 'EXPECTED_TAX', message: 'Expected tax computed from declared income.', expected: expected });
    }

    // --- 5) Filing Accuracy ---
    const docNames = docs.map(d => ((d.filename || '') + ' ' + (d.originalName || '')).toLowerCase());
    // Home loan interest
    if (Number(filing.homeInterest || 0) > 0) {
        const found = docNames.some(n => n.includes('home') || n.includes('loan') || n.includes('interest'));
        if (!found) result.filingAccuracy.push({ code: 'HOME_DOC_MISSING', message: 'Home loan interest claimed but supporting document not found in uploads.' });
        else result.filingAccuracy.push({ code: 'HOME_DOC_FOUND', message: 'Home loan interest supporting document found.' });
    }
    // 80C proof
    if (Number(filing.sec80c || filing['80c'] || filing.ded80c || 0) > 0) {
        const found = docNames.some(n => n.includes('80c') || n.includes('investment') || n.includes('ppf') || n.includes('elss'));
        if (!found) result.filingAccuracy.push({ code: '80C_DOC_MISSING', message: '80C investments claimed but supporting proof not found in uploads.' });
        else result.filingAccuracy.push({ code: '80C_DOC_FOUND', message: '80C supporting proof found.' });
    }

    // If nothing found for filing accuracy, provide a gentle reminder
    if (result.filingAccuracy.length === 0) {
        result.filingAccuracy.push({ code: 'NO_CLAIMS_CHECKED', message: 'No deduction claims were detected to verify against uploaded documents.' });
    }

    return res.json({ success: true, findings: result });
});

// Quick File Start
router.get('/quick-start', (req, res) => {
    if (!req.session.user) return res.redirect('/auth/login');
    const filingData = req.session.filingData || {};
    const docs = (req.session.documents || []);
    const hasForm16 = docs.some(d => (d.type || '').toLowerCase().includes('form-16') || (d.originalName || '').toLowerCase().includes('form16') || (d.originalName || '').toLowerCase().includes('form-16'));
    const previousReturnsExists = Array.isArray(req.session.previousReturns) && req.session.previousReturns.length > 0;

    res.render('filing/quick-start', {
        title: 'Quick File - Tax Mate',
        user: req.session.user,
        filingData,
        hasForm16,
        previousReturnsExists
    });
});

// Start quick filing flow (initializes quick mode and redirects to step2 upload/manual entry)
router.post('/quick-start/start', (req, res) => {
    if (!req.session.user) return res.redirect('/auth/login');
    if (!req.session.filingData) req.session.filingData = {};
    // Mark session as quick filing to adapt later steps
    req.session.quickFiling = true;

    // If a Form-16 is available in session documents, attach it so step2 shows it
    const docs = (req.session.documents || []);
    const form16 = docs.find(d => (d.type || '').toLowerCase().includes('form-16') || (d.originalName || '').toLowerCase().includes('form16') || (d.originalName || '').toLowerCase().includes('form-16'));
    if (form16) {
        req.session.filingData.form16 = form16.filename;
    }

    // Redirect user to Step 2 (income entry/upload) for quick flow
    return res.redirect('/filing/step2');
});

// Tax Planner
router.get('/planner', (req, res) => {
    if (!req.session.user) return res.redirect('/auth/login');
    res.render('features/planner', {
    title: 'Tax Planner - Tax Mate',
        user: req.session.user
    });
});

// Document Vault
router.get('/documents', (req, res) => {
    if (!req.session.user) return res.redirect('/auth/login');
    const docs = (req.session.documents || []).filter(d => {
        try {
            const p = path.join(__dirname, '..', 'public', 'uploads', d.filename || '');
            return d.filename && require('fs').existsSync(p);
        } catch (e) { return false; }
    });
    res.render('features/documents', {
    title: 'Document Vault - Tax Mate',
        user: req.session.user,
        documents: docs,
        form26as: req.session.form26as || []
    });
});

router.get('/documents/upload', (req, res) => {
    if (!req.session.user) return res.redirect('/auth/login');
    const docs = (req.session.documents || []).filter(d => {
        try {
            const p = path.join(__dirname, '..', 'public', 'uploads', d.filename || '');
            return d.filename && require('fs').existsSync(p);
        } catch (e) { return false; }
    });
    res.render('features/upload-documents', {
    title: 'Upload Documents - Tax Mate',
        user: req.session.user,
        documents: docs,
        session: req.session
    });
});

router.get('/documents/upload', (req, res) => {
    if (!req.session.user) return res.redirect('/auth/login');
    const docs = (req.session.documents || []).filter(d => {
        try {
            const p = path.join(__dirname, '..', 'public', 'uploads', d.filename || '');
            return d.filename && require('fs').existsSync(p);
        } catch (e) { return false; }
    });
    res.render('features/upload-documents', {
    title: 'Upload Documents - Tax Mate',
        user: req.session.user,
        documents: docs,
        session: req.session
    });
});

// Delete a document (removes file and session reference)
router.post('/documents/delete', (req, res) => {
    if (!req.session.user) return res.status(401).json({ error: 'not authenticated' });
    const filename = req.body && req.body.filename;
    if (!filename) return res.status(400).json({ error: 'missing filename' });

    try {
        const filePath = path.join(__dirname, '..', 'public', 'uploads', filename);
        if (fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
        }
    } catch (err) {
        console.warn('Failed to delete file:', err && err.message);
        // continue to remove session reference even if file unlink failed
    }

    // Remove from session metadata
    try {
        req.session.documents = (req.session.documents || []).filter(d => d.filename !== filename);
    } catch (e) {
        // ignore
    }

    return res.json({ success: true });
});

// Refund Tracker
router.get('/refunds', (req, res) => {
    if (!req.session.user) return res.redirect('/auth/login');
    res.render('features/refunds', {
    title: 'Refund Tracker - Tax Mate',
        user: req.session.user,
        refunds: req.session.refunds || getSampleRefunds()
    });
});

router.get('/refunds/history', (req, res) => {
    if (!req.session.user) return res.redirect('/auth/login');
    res.render('features/refund-history', {
    title: 'Refund History - Tax Mate',
        user: req.session.user,
        refundHistory: getRefundHistory()
    });
});

// Tax Calendar
router.get('/calendar', (req, res) => {
    if (!req.session.user) return res.redirect('/auth/login');
    res.render('features/calendar', {
    title: 'Tax Calendar - Tax Mate',
        user: req.session.user,
        deadlines: getTaxDeadlines()
    });
});

// Support Center
router.get('/support', (req, res) => {
    res.render('features/support', {
    title: 'Support Center - Tax Mate',
        user: req.session.user
    });
});

// Security Page
router.get('/security', (req, res) => {
    res.render('features/security', {
    title: 'Security - Tax Mate',
        user: req.session.user
    });
});

// Privacy Page
router.get('/privacy', (req, res) => {
    res.render('features/privacy', {
    title: 'Privacy Policy - Tax Mate',
        user: req.session.user
    });
});

// Contact Page
router.get('/contact', (req, res) => {
    res.render('features/contact', {
    title: 'Contact Us - Tax Mate',
        user: req.session.user
    });
});

// Calculator
router.get('/calculator', (req, res) => {
    if (!req.session.user) return res.redirect('/auth/login');
    res.render('features/calculator', {
    title: 'Tax Calculator - Tax Mate',
        user: req.session.user
    });
});

// Helper functions
function getDocumentType(filename) {
    const lower = filename.toLowerCase();
    if (lower.includes('form16') || lower.includes('form-16')) return 'Form-16';
    if (lower.includes('salary') || lower.includes('payslip')) return 'Salary Slip';
    if (lower.includes('investment') || lower.includes('80c')) return 'Investment Proof';
    if (lower.includes('rent') || lower.includes('hra')) return 'Rent Receipt';
    if (lower.includes('insurance') || lower.includes('80d')) return 'Insurance Proof';
    return 'Other';
}

function getSampleRefunds() {
    return [
        {
            assessmentYear: '2023-24',
            status: 'Processed',
            amount: 8250,
            filedDate: '2023-07-28',
            processedDate: '2023-09-15',
            estimatedCredit: '2023-09-20'
        },
        {
            assessmentYear: '2022-23',
            status: 'Completed',
            amount: 7170,
            filedDate: '2022-07-15',
            processedDate: '2022-09-10',
            creditedDate: '2022-09-15'
        }
    ];
}

function getRefundHistory() {
    return [
        { year: '2023-24', amount: 8250, status: 'Credited', date: '2023-09-20' },
        { year: '2022-23', amount: 7170, status: 'Credited', date: '2022-09-15' },
        { year: '2021-22', amount: 5250, status: 'Credited', date: '2021-09-18' },
        { year: '2020-21', amount: 3200, status: 'Credited', date: '2020-09-12' }
    ];
}

function getTaxDeadlines() {
    const currentYear = new Date().getFullYear();
    return [
        { title: 'Advance Tax Installment 1', date: `${currentYear}-06-15`, passed: true },
        { title: 'Advance Tax Installment 2', date: `${currentYear}-09-15`, passed: true },
        { title: 'Advance Tax Installment 3', date: `${currentYear}-12-15`, passed: false },
        { title: 'Financial Year End', date: `${currentYear}-03-31`, passed: false },
        { title: 'ITR Filing Deadline', date: `${currentYear}-07-31`, passed: false },
        { title: 'Revised ITR Deadline', date: `${currentYear}-12-31`, passed: false }
    ];
}

module.exports = router;