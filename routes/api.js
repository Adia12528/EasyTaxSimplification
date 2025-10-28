const express = require('express');
const router = express.Router();

function computeTaxFromBrackets(taxable, brackets){
    taxable = Math.max(0, Math.round(taxable));
    let remaining = taxable;
    let tax = 0;
    for (let i = brackets.length - 1; i >= 0; i--){
        const lower = Number(brackets[i].threshold || 0);
        const rate = Number(brackets[i].rate || 0);
        if (remaining > lower){
            const amount = remaining - lower;
            tax += amount * rate;
            remaining = lower;
        }
    }
    return Math.round(tax);
}

router.post('/calculate', (req, res) => {
    try {
        const body = req.body || {};
        const gross = Number(body.gross) || 0;
        if (!gross || gross <= 0) return res.status(400).json({ success: false, error: 'Invalid gross income' });
        const other = Number(body.other) || 0;
        const preTax = Number(body.preTax) || 0;
        const std = Number(body.std) || 0;
        const item = Number(body.item) || 0;
        const credits = Number(body.credits) || 0;
        const stateRate = Number(body.stateRate) || 0;
        const extra = Number(body.extra) || 0;
        const region = String(body.region || 'default');

        let brackets = Array.isArray(body.brackets) && body.brackets.length ? body.brackets : null;
        // fallback default brackets (simple)
        if (!brackets) brackets = [ { threshold: 0, rate: 0 }, { threshold: 250000, rate: 0.05 }, { threshold: 500000, rate: 0.2 }, { threshold: 1000000, rate: 0.3 } ];

        // compute
        const taxable = Math.max(0, gross + other + extra - preTax - std - item);
        const baseTax = computeTaxFromBrackets(taxable, brackets);
        const stateTax = Math.round(baseTax * (stateRate/100));
        const totalBeforeCredits = baseTax + stateTax;
        const afterCredits = Math.max(0, totalBeforeCredits - credits);

        // bracket breakdown
        const breakdown = [];
        let remaining = taxable;
        for (let i = brackets.length - 1; i >= 0; i--) {
            const lower = Number(brackets[i].threshold || 0);
            const rate = Number(brackets[i].rate || 0);
            if (remaining > lower) {
                const amount = remaining - lower;
                const taxPart = Math.round(amount * rate);
                breakdown.push({ lower, amount, rate, taxPart });
                remaining = lower;
            }
        }

        return res.json({ success: true, taxable, baseTax, stateTax, totalBeforeCredits, afterCredits, breakdown });
    } catch (e) {
        console.error('API calculate error', e && e.stack ? e.stack : e);
        return res.status(500).json({ success: false, error: 'Server error' });
    }
});

// Save calculation to session
router.post('/save', (req, res) => {
    if (!req.session) return res.status(500).json({ success: false, error: 'Session not available' });
    try {
        const payload = req.body || {};
        const entry = { id: Date.now(), savedAt: new Date().toISOString(), payload };
        if (!req.session.calculations) req.session.calculations = [];
        req.session.calculations.push(entry);
        return res.json({ success: true, entry });
    } catch (e) {
        console.error('Save calc error', e && e.stack ? e.stack : e);
        return res.status(500).json({ success: false, error: 'Save failed' });
    }
});

module.exports = router;
