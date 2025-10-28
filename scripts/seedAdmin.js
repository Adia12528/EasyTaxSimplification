// Seed an admin user into MongoDB
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../models/User');

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/taxmate';

async function seed() {
  await mongoose.connect(MONGODB_URI, { useNewUrlParser: true, useUnifiedTopology: true });
  const userid = process.env.SEED_USERID || 'admin';
  const password = process.env.SEED_PASSWORD || 'Password123!';
  const name = process.env.SEED_NAME || 'Administrator';
  const email = process.env.SEED_EMAIL || 'admin@example.com';

  const exists = await User.findOne({ userid }).exec();
  if (exists) {
    console.log('User already exists:', userid);
    process.exit(0);
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const u = new User({ userid, name, email, passwordHash });
  await u.save();
  console.log('Seeded user:', userid);
  process.exit(0);
}

seed().catch(err => { console.error(err); process.exit(1); });
