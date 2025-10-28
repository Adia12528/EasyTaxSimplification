const express = require('express');
const path = require('path');
const session = require('express-session');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 2999;

// Ensure uploads directory exists (prevents ENOENT when serving or referencing uploads)
try {
    const uploadsDir = path.join(__dirname, 'public', 'uploads');
    if (!fs.existsSync(uploadsDir)) {
        fs.mkdirSync(uploadsDir, { recursive: true });
        // add a small placeholder file for missing images
        const placeholder = path.join(uploadsDir, 'missing.svg');
        if (!fs.existsSync(placeholder)) {
            fs.writeFileSync(placeholder, `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300"><rect width="100%" height="100%" fill="#f8fafc"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="#9ca3af" font-family="Arial, Helvetica, sans-serif" font-size="18">Missing file</text></svg>`);
        }
    }
} catch (e) {
    console.warn('Could not ensure uploads directory exists:', e && e.message);
}

// MongoDB connection (optional)
const mongoose = require('mongoose');
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/taxmate';
mongoose.connect(MONGODB_URI, { useNewUrlParser: true, useUnifiedTopology: true })
    .then(() => console.log('Connected to MongoDB'))
    .catch(err => console.warn('MongoDB connection failed:', err.message));

// Middleware
app.use(express.static('public'));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// Session store: prefer MongoStore if mongoose is connected
const MongoStore = require('connect-mongo');
let sessionOptions = {
    secret: process.env.SESSION_SECRET || 'tax-assistant-secret',
    resave: false,
    saveUninitialized: false,
    cookie: { secure: false }
};

if (mongoose.connection && mongoose.connection.readyState === 1) {
    sessionOptions.store = MongoStore.create({ mongoUrl: MONGODB_URI });
} else {
    console.warn('Mongoose not connected yet — using default session store. For production, set MONGODB_URI and ensure MongoDB is running.');
}

app.use(session(sessionOptions));

// Middleware: prune session documents that reference missing files (defensive)
app.use((req, res, next) => {
    try {
        if (req.session && Array.isArray(req.session.documents)) {
            req.session.documents = req.session.documents.filter(d => {
                if (!d || !d.filename) return false;
                const p = path.join(__dirname, 'public', 'uploads', d.filename);
                return fs.existsSync(p);
            });
        }
    } catch (e) {
        // ignore and continue
    }
    next();
});

// Set EJS as template engine
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Routes
app.use('/', require('./routes/index'));
app.use('/auth', require('./routes/auth'));
app.use('/filing', require('./routes/filing'));
app.use('/settings', require('./routes/settings'));
app.use('/', require('./routes/features')); // Add this line for features
app.use('/documents', require('./routes/documents'));
app.use('/api', require('./routes/api'));

// Development helper: set a fake session user so devs can test protected routes quickly
if (process.env.NODE_ENV !== 'production') {
    app.get('/__dev/impersonate', (req, res) => {
        req.session.user = req.session.user || { id: 'dev-user', name: 'Developer', email: 'dev@example.com' };
        res.json({ success: true, user: req.session.user });
    });
}

// Simple proxy for DuckDuckGo Instant Answer to avoid CORS and client-side leakage
const fetch = require('node-fetch');
app.get('/api/search-ddg', async (req, res) => {
    const q = req.query.q;
    if (!q) return res.status(400).json({ error: 'missing query' });
    try {
        const ddgUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_redirect=1&skip_disambig=1`;
        const resp = await fetch(ddgUrl, { method: 'GET' });
        const data = await resp.json();
        res.json(data);
    } catch (e) {
        console.error('DDG proxy error:', e);
        res.status(500).json({ error: 'proxy failed' });
    }
});

// Enhanced knowledge endpoint: try DuckDuckGo Instant Answer, then Wikipedia summary as fallback
app.get('/api/knowledge', async (req, res) => {
    const q = req.query.q;
    if (!q) return res.status(400).json({ error: 'missing query' });
    try {
        const ddgUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_redirect=1&skip_disambig=1`;
        const resp = await fetch(ddgUrl, { method: 'GET' });
        const data = await resp.json();

        if (data && data.AbstractText && data.AbstractText.trim()) {
            return res.json({ source: 'ddg', text: data.AbstractText.trim(), url: data.AbstractURL || null });
        }

        // Try RelatedTopics
        if (data && Array.isArray(data.RelatedTopics) && data.RelatedTopics.length > 0) {
            const flat = [];
            data.RelatedTopics.forEach(rt => {
                if (rt.Text) flat.push(rt);
                if (rt.Topics && Array.isArray(rt.Topics)) rt.Topics.forEach(t => flat.push(t));
            });
            if (flat.length > 0 && flat[0].Text) {
                return res.json({ source: 'ddg', text: flat[0].Text, url: flat[0].FirstURL || data.AbstractURL || null });
            }
        }

        // Fallback to Wikipedia: try opensearch to find a page, then summary
        const wikiSearchUrl = `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(q)}&limit=1&format=json`;
        const ws = await fetch(wikiSearchUrl, { method: 'GET' });
        const wsJson = await ws.json();
        if (Array.isArray(wsJson) && wsJson[1] && wsJson[1][0]) {
            const title = wsJson[1][0];
            const wikiSummaryUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`;
            const sumResp = await fetch(wikiSummaryUrl, { method: 'GET', headers: { 'Accept': 'application/json' } });
            if (sumResp.ok) {
                const sumData = await sumResp.json();
                if (sumData && sumData.extract) {
                    return res.json({ source: 'wikipedia', text: sumData.extract, url: (sumData.content_urls && sumData.content_urls.desktop && sumData.content_urls.desktop.page) || sumData.content_urls?.desktop?.page || null });
                }
            }
        }

        // Nothing found
        return res.json({ source: 'none' });
    } catch (e) {
        console.error('Knowledge proxy error:', e);
        res.status(500).json({ error: 'knowledge proxy failed' });
    }
});

// 404 Handler
app.use((req, res) => {
    res.status(404).render('404', {
    title: 'Page Not Found - Tax Mate',
        user: req.session.user
    });
});

app.listen(PORT, () => {
    console.log(`Tax Mate running on http://localhost:${PORT}`);
});

// Global error handlers (log and continue where possible)
process.on('uncaughtException', (err) => {
    console.error('Uncaught exception:', err && err.stack ? err.stack : err);
});
process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});