import dotenv from 'dotenv';
dotenv.config();

import { connectDB, disconnectDB } from '../config/db.js';
import { Automation } from '../models/Automation.js';
import { Activity } from '../models/Activity.js';
import { User } from '../models/User.js';
import { UserSettings } from '../models/UserSettings.js';

function buildSeedAutomations(userId) {
  return [
    {
      userId,
      name: 'Java Development Setup',
      description: 'Launches Docker Desktop, starts MySQL container, opens Postman, opens project docs, and sends ready notification when IntelliJ IDEA opens.',
      category: 'Engineering',
      enabled: true,
      trigger: {
        type: 'application_opened',
        configuration: { appName: 'IntelliJ IDEA' }
      },
      actions: [
        { type: 'docker_control', target: 'Docker Desktop', label: 'Ensure Docker Desktop is running', configuration: { operation: 'ensure_running' }, requiresConsent: true, consentGranted: false },
        { type: 'open_app', target: 'Postman', label: 'Open Postman' },
        { type: 'open_url', target: 'https://docs.oracle.com/en/java/', label: 'Open Java documentation' },
        { type: 'show_notification', target: 'Java environment ready', label: 'Java Development Setup' }
      ],
      estimatedMinutesSaved: 6
    },
    {
      userId,
      name: 'Interview Focus Mode',
      description: 'Prepares workspace 5 minutes before calendar interviews: enables Focus Mode, opens resume and meeting link.',
      category: 'Focus',
      enabled: true,
      trigger: {
        type: 'calendar_approaching',
        configuration: { minutesBefore: 5, tag: 'interview' }
      },
      actions: [
        { type: 'focus_mode', target: 'dnd_enable', label: 'Enable Do Not Disturb' },
        { type: 'open_url', target: 'https://meet.google.com', label: 'Open meeting link' },
        { type: 'show_notification', target: 'Interview Focus activated', label: 'Interview Prep' }
      ],
      estimatedMinutesSaved: 5
    },
    {
      userId,
      name: 'Daily Workspace Reset',
      description: 'Runs every weekday at 18:30: enables Evening Focus Mode and displays end-of-day summary.',
      category: 'Productivity',
      enabled: true,
      trigger: {
        type: 'time_based',
        configuration: { time: '06:30 PM (Mon-Fri)' }
      },
      actions: [
        { type: 'show_notification', target: 'Workday completed: review open tasks and wrap up.', label: 'Daily Workspace Reset' },
        { type: 'focus_mode', target: 'dnd_enable', label: 'Evening Focus Mode' }
      ],
      estimatedMinutesSaved: 4
    },
    {
      userId,
      name: 'Low Battery Saver',
      description: 'Notifies and activates power saving mode when battery drops below 20% while discharging.',
      category: 'System',
      enabled: false,
      trigger: {
        type: 'battery_threshold',
        configuration: { batteryLevel: 20 }
      },
      actions: [
        { type: 'show_notification', target: 'Battery dropped below 20% — switching to power saver profile.', label: 'Low Battery Alert' },
        { type: 'focus_mode', target: 'eco_power_saver', label: 'Enable Eco Power Saver' }
      ],
      estimatedMinutesSaved: 3
    },
    {
      userId,
      name: 'Office Wi-Fi Auto Connect',
      description: 'Opens Slack and shows a confirmation alert whenever connected to the configured office Wi-Fi.',
      category: 'System',
      enabled: true,
      trigger: {
        type: 'wifi_connected',
        configuration: { wifiSsid: 'HQ-Enterprise-Secure' }
      },
      actions: [
        { type: 'show_notification', target: 'Connected to HQ Wi-Fi', label: 'Network Automation' },
        { type: 'open_app', target: 'Slack', label: 'Open Slack' }
      ],
      estimatedMinutesSaved: 3
    }
  ];
}

async function seed() {
  console.log('--- TriggerX Database Seeder ---');
  await connectDB();

  const user = await User.findOne().sort({ createdAt: 1 });
  if (!user) {
    console.log('[Seed] No registered user found yet. Sign up first, then run seed to populate starter automations.');
    await disconnectDB();
    process.exit(0);
  }

  const isForce = process.argv.includes('--force');
  const existingCount = await Automation.countDocuments({ userId: user._id });

  if (existingCount > 0 && !isForce) {
    console.log(`[Seed] User ${user.email} already has ${existingCount} automations.`);
    console.log('[Seed] To overwrite existing records for this user, run: npm run seed -- --force');
    await disconnectDB();
    process.exit(0);
  }

  if (isForce) {
    await Automation.deleteMany({ userId: user._id });
    await Activity.deleteMany({ userId: user._id });
  }

  const inserted = await Automation.insertMany(buildSeedAutomations(user._id));
  console.log(`[Seed] Inserted ${inserted.length} starter automations for ${user.email}.`);
  await UserSettings.getForUser(user);
  await disconnectDB();
  process.exit(0);
}

seed().catch((err) => {
  console.error('[Seed] Error during database seed:', err);
  process.exit(1);
});
