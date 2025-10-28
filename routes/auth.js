const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');

const User = require('../models/User');

router.get('/login', (req, res) => {
    res.render('login', {
        title: 'Login - Tax Mate',
        user: req.session.user,
        error: null
    });
});

router.post('/login', async (req, res) => {
    const { userid, password } = req.body;
    if (!userid || !password) {
        return res.status(400).render('login', { title: 'Login - Tax Mate', user: req.session.user, error: 'User ID and password are required.' });
    }

    const user = await User.findOne({ userid }).exec();
    if (!user) {
        return res.status(401).render('login', { title: 'Login - Tax Mate', user: req.session.user, error: 'Invalid user ID or password.' });
    }

    const match = await bcrypt.compare(password, user.passwordHash);
    if (!match) {
        return res.status(401).render('login', { title: 'Login - Tax Mate', user: req.session.user, error: 'Invalid user ID or password.' });
    }

    // Authentication successful
    req.session.user = { userid: user.userid, name: user.name, email: user.email };
    res.redirect('/dashboard');
});

router.get('/register', (req, res) => {
    res.render('register', {
        title: 'Register - Tax Mate',
        user: req.session.user,
        error: null
    });
});

router.post('/register', async (req, res) => {
    try {
        const { userid, name, email, password, pan } = req.body;
        if (!userid || !password) {
            return res.status(400).render('register', { title: 'Register - Tax Mate', user: req.session.user, error: 'User ID and password are required.' });
        }

        // check if userid already exists (use the User model instead of an undefined `users` variable)
        const existingUser = await User.findOne({ userid }).exec();
        if (existingUser) {
            return res.status(409).render('register', { title: 'Register - Tax Mate', user: req.session.user, error: 'User ID already taken. Choose another.' });
        }

        const passwordHash = await bcrypt.hash(password, 10);
        const newUser = new User({ userid, name, email, pan, passwordHash });
        await newUser.save();
        req.session.user = { userid, name, email };
        return res.redirect('/dashboard');
    } catch (err) {
        console.error('Error during registration:', err);
        // handle duplicate key error just in case the unique index triggers
        if (err && err.code === 11000) {
            return res.status(409).render('register', { title: 'Register - Tax Mate', user: req.session.user, error: 'User ID already taken. Choose another.' });
        }
        return res.status(500).render('register', { title: 'Register - Tax Mate', user: req.session.user, error: 'An unexpected error occurred. Please try again later.' });
    }
});

router.get('/logout', (req, res) => {
    req.session.destroy();
    res.redirect('/');
});

module.exports = router;