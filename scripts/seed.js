// Load secrets with: node --env-file=.env.local scripts/seed.js
const { randomBytes } = require('node:crypto');
const { connect } = require('../lib/db');
const { hashPassword } = require('../lib/auth');
const User = require('../models/User');
const Project = require('../models/Project');
const CheckIn = require('../models/EmployeeCheckIn');
const Feedback = require('../models/ClientFeedback');
const Risk = require('../models/Risk');
const Activity = require('../models/Activity');

const LEGACY_SEEDED_EMAILS = {
  admin: 'admin@example.com',
  employee1: 'employee1@example.com',
  employee2: 'employee2@example.com',
};

class SeedError extends Error {}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function readSeedConfig() {
  const required = [
    'SEED_ADMIN_EMAIL',
    'SEED_ADMIN_PASSWORD',
    'SEED_EMPLOYEE1_EMAIL',
    'SEED_EMPLOYEE2_EMAIL',
    'SEED_EMPLOYEE_PASSWORD',
  ];
  const missing = required.filter((key) => !process.env[key]?.trim());
  if (missing.length) {
    throw new SeedError(`Missing required environment variables: ${missing.join(', ')}`);
  }

  const passwordKeys = ['SEED_ADMIN_PASSWORD', 'SEED_EMPLOYEE_PASSWORD'];
  const shortPasswords = passwordKeys.filter((key) => process.env[key].length < 10);
  if (shortPasswords.length) {
    throw new SeedError(`Passwords must be at least 10 characters: ${shortPasswords.join(', ')}`);
  }

  const config = {
    adminEmail: normalizeEmail(process.env.SEED_ADMIN_EMAIL),
    adminPassword: process.env.SEED_ADMIN_PASSWORD,
    employee1Email: normalizeEmail(process.env.SEED_EMPLOYEE1_EMAIL),
    employee2Email: normalizeEmail(process.env.SEED_EMPLOYEE2_EMAIL),
    employeePassword: process.env.SEED_EMPLOYEE_PASSWORD,
  };
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const emails = [config.adminEmail, config.employee1Email, config.employee2Email];
  if (emails.some((email) => !emailPattern.test(email))) {
    throw new SeedError('SEED_ADMIN_EMAIL, SEED_EMPLOYEE1_EMAIL, and SEED_EMPLOYEE2_EMAIL must be valid email addresses.');
  }
  if (new Set(emails).size !== emails.length) {
    throw new SeedError('The admin and employee seed email addresses must be different.');
  }
  if (emails.some((email) => ['client1@example.com', 'client2@example.com'].includes(email))) {
    throw new SeedError('Seed admin and employee emails must not use the demo client email addresses.');
  }

  return config;
}

function usersWithEmail(users, email) {
  const normalized = normalizeEmail(email);
  return users.filter((user) => normalizeEmail(user.email) === normalized);
}

async function ensureSeededAccount(users, { identity, email, legacyEmail, name, password, role }) {
  const matches = users.filter((user) => (
    user.seedAccount === identity
    || normalizeEmail(user.email) === email
    || normalizeEmail(user.email) === normalizeEmail(legacyEmail)
  ));
  const uniqueMatches = [...new Map(matches.map((user) => [user._id.toString(), user])).values()];
  if (uniqueMatches.length > 1) {
    throw new SeedError(`Conflicting existing accounts found for the seeded ${identity} identity. Resolve the email conflict before seeding.`);
  }

  const fields = {
    seedAccount: identity,
    name,
    email,
    passwordHash: await hashPassword(password),
    role,
  };
  const existingUser = uniqueMatches[0];
  if (!existingUser) {
    const user = await User.create(fields);
    users.push(user);
    return user;
  }

  const user = await User.findByIdAndUpdate(existingUser._id, fields, { new: true });
  if (!user) throw new SeedError(`Unable to update the existing seeded ${identity} account.`);
  const index = users.findIndex((entry) => entry._id.toString() === existingUser._id.toString());
  users[index] = user;
  return user;
}

async function ensureDemoClient(users, email, name, resetPassword) {
  const matches = usersWithEmail(users, email);
  if (matches.length > 1) throw new SeedError(`Duplicate demo client accounts found for ${email}.`);
  const existingUser = matches[0];
  if (!existingUser) {
    const user = await User.create({
      name,
      email,
      passwordHash: await hashPassword(randomBytes(32).toString('hex')),
      role: 'CLIENT',
    });
    users.push(user);
    return user;
  }

  if (!resetPassword) return existingUser;
  const user = await User.findByIdAndUpdate(existingUser._id, {
    passwordHash: await hashPassword(randomBytes(32).toString('hex')),
  }, { new: true });
  if (!user) throw new SeedError(`Unable to reset the demo client account for ${email}.`);
  const index = users.findIndex((entry) => entry._id.toString() === existingUser._id.toString());
  users[index] = user;
  return user;
}

async function ensureProject(name, details) {
  return await Project.findOne({ name }).lean() || await Project.create({ name, ...details });
}

async function seed() {
  const config = readSeedConfig();
  const { client } = await connect();
  try {
    const users = await User.find().select('_id email seedAccount').lean();
    const admin = await ensureSeededAccount(users, {
      identity: 'admin',
      email: config.adminEmail,
      legacyEmail: LEGACY_SEEDED_EMAILS.admin,
      name: 'Admin User',
      password: config.adminPassword,
      role: 'ADMIN',
    });
    const employee1 = await ensureSeededAccount(users, {
      identity: 'employee1',
      email: config.employee1Email,
      legacyEmail: LEGACY_SEEDED_EMAILS.employee1,
      name: 'Employee One',
      password: config.employeePassword,
      role: 'EMPLOYEE',
    });
    const employee2 = await ensureSeededAccount(users, {
      identity: 'employee2',
      email: config.employee2Email,
      legacyEmail: LEGACY_SEEDED_EMAILS.employee2,
      name: 'Employee Two',
      password: config.employeePassword,
      role: 'EMPLOYEE',
    });
    const resetDemoClients = process.argv.includes('--reset-demo-clients');
    const client1 = await ensureDemoClient(users, 'client1@example.com', 'Client One', resetDemoClients);
    const client2 = await ensureDemoClient(users, 'client2@example.com', 'Client Two', resetDemoClients);

    const now = new Date();
    const p1 = await ensureProject('Project Alpha', {
      description: 'Important integration',
      clientId: client1._id,
      employeeIds: [employee1._id],
      startDate: new Date(now.getTime() - 1000 * 60 * 60 * 24 * 14),
      endDate: new Date(now.getTime() + 1000 * 60 * 60 * 24 * 30),
      status: 'ON_TRACK',
    });
    const p2 = await ensureProject('Project Beta', {
      description: 'Redesign',
      clientId: client2._id,
      employeeIds: [employee1._id, employee2._id],
      startDate: new Date(now.getTime() - 1000 * 60 * 60 * 24 * 40),
      endDate: new Date(now.getTime() - 1000 * 60 * 60 * 24 * 2),
      status: 'AT_RISK',
    });
    await ensureProject('Project Gamma', {
      description: 'Maintenance',
      clientId: client1._id,
      employeeIds: [employee2._id],
      startDate: new Date(now.getTime() - 1000 * 60 * 60 * 24 * 70),
      endDate: new Date(now.getTime() - 1000 * 60 * 60 * 24),
      status: 'CRITICAL',
    });

    const previousWeek = new Date(now.getTime() - 1000 * 60 * 60 * 24 * 7);
    if (!await CheckIn.findOne({ projectId: p1._id, employeeId: employee1._id }).lean()) {
      await CheckIn.create({
        projectId: p1._id,
        employeeId: employee1._id,
        weekStartDate: previousWeek,
        progressSummary: 'Completed initial integration',
        blockers: '',
        confidenceLevel: 4,
        completionPercentage: 30,
      });
    }
    if (!await Feedback.findOne({ projectId: p1._id, clientId: client1._id }).lean()) {
      await Feedback.create({
        projectId: p1._id,
        clientId: client1._id,
        weekStartDate: previousWeek,
        satisfactionRating: 5,
        communicationRating: 5,
        comments: 'Great progress',
        issueFlagged: false,
      });
    }
    if (!await Risk.findOne({ projectId: p2._id, title: 'API instability' }).lean()) {
      await Risk.create({
        projectId: p2._id,
        createdBy: employee2._id,
        title: 'API instability',
        severity: 'HIGH',
        mitigationPlan: 'Add retries and fallback',
        status: 'OPEN',
      });
    }
    if (!await Activity.findOne({ projectId: p1._id, type: 'PROJECT_CREATED', description: 'Created project' }).lean()) {
      await Activity.create({ projectId: p1._id, actorId: employee1._id, type: 'PROJECT_CREATED', description: 'Created project' });
    }

    console.log(`Seed complete: ${admin.email}, ${employee1.email}, and ${employee2.email} are ready.`);
  } finally {
    await client.close();
  }
}

seed().catch((error) => {
  if (error instanceof SeedError) {
    console.error(`Seed failed: ${error.message}`);
  } else {
    console.error('Seed failed because of a database error.');
  }
  process.exitCode = 1;
});
