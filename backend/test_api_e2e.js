import dotenv from 'dotenv';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { User } from './src/models/User.js';
import { Automation } from './src/models/Automation.js';
import { Activity } from './src/models/Activity.js';
import { Execution } from './src/models/Execution.js';
import { Notification } from './src/models/Notification.js';
import { PushSubscription } from './src/models/PushSubscription.js';
import { UserSettings } from './src/models/UserSettings.js';

dotenv.config({ path: new URL('.env', import.meta.url) });

const BASE_URL = `http://localhost:${process.env.PORT || 5001}/api`;
const password = 'TriggerX-Test!2026';
const testSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const accountA = { fullName: 'TriggerX Test User', email: `test-a-${testSuffix}@example.com` };
const accountB = { fullName: 'TriggerX Second User', email: `test-b-${testSuffix}@example.com` };
const userIds = [];
const automationIds = [];
let automationId = null;
let executionId = null;
let passed = 0;
let failed = 0;

async function request(path, { cookie, ...options } = {}) {
  const headers = new Headers(options.headers || {});
  if (cookie) headers.set('Cookie', cookie);
  const response = await fetch(`${BASE_URL}${path}`, { ...options, headers });
  let data;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return { response, data };
}

function sessionCookie(response) {
  const values = response.headers.getSetCookie?.() || [];
  const session = values.find((value) => value.startsWith('triggerx_session='));
  return session?.split(';', 1)[0] || '';
}

async function assertTest(name, fn) {
  try {
    await fn();
    console.log(`PASS: ${name}`);
    passed++;
  } catch (error) {
    console.error(`FAIL: ${name} -> ${error.message}`);
    failed++;
  }
}

async function waitForExecution(cookie, id, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const { response, data } = await request(`/executions/${id}`, { cookie });
    if (response.status !== 200) throw new Error(`Execution lookup failed: ${JSON.stringify(data)}`);
    if (!['pending', 'running'].includes(data.data.status)) return data.data;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Execution ${id} did not finish before the test timeout.`);
}

async function createDeviceTriggerAutomation(cookie, name, type, configuration) {
  const { response, data } = await request('/automations', {
    method: 'POST',
    cookie,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: `${name} ${testSuffix}`,
      enabled: true,
      trigger: { type, configuration },
      actions: [{ type: 'show_notification', target: `${name} executed` }]
    })
  });
  if (response.status !== 201 || !data.data?.id) {
    throw new Error(`Could not create ${type} automation: ${JSON.stringify(data)}`);
  }
  automationIds.push(data.data.id);
  return data.data.id;
}

async function reportDeviceEvent(cookie, triggerType, eventId, event) {
  return request('/triggers/events', {
    method: 'POST',
    cookie,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ triggerType, eventId, event })
  });
}

async function testApi() {
  console.log('=== TriggerX Authentication & API Verification ===\n');
  let cookieA = '';
  let cookieB = '';

  await assertTest('Public health check (GET /api/health)', async () => {
    const { response, data } = await request('/health');
    if (response.status !== 200 || data.data.status !== 'ok' || data.data.database !== 'connected') {
      throw new Error(`Unexpected response: ${JSON.stringify(data)}`);
    }
  });

  await assertTest('Protected API rejects missing token', async () => {
    const { response, data } = await request('/automations');
    if (response.status !== 401 || data.error?.code !== 'AUTH_REQUIRED') {
      throw new Error(`Expected 401 AUTH_REQUIRED, received ${response.status}`);
    }
  });

  await assertTest('Protected API rejects an invalid token', async () => {
    const { response, data } = await request('/automations', {
      headers: { Authorization: 'Bearer not-a-valid-jwt' }
    });
    if (response.status !== 401 || data.error?.code !== 'INVALID_TOKEN') {
      throw new Error(`Expected 401 INVALID_TOKEN, received ${response.status}`);
    }
  });

  await assertTest('Session profile rejects missing token', async () => {
    const { response } = await request('/auth/me');
    if (response.status !== 401) throw new Error(`Expected 401, received ${response.status}`);
  });

  await assertTest('Signup stores a public user profile and HttpOnly JWT cookie', async () => {
    const { response, data } = await request('/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...accountA, password, confirmPassword: password })
    });
    cookieA = sessionCookie(response);
    if (response.status !== 201 || !data.data?.user?.id || !cookieA) {
      throw new Error(`Signup failed: ${JSON.stringify(data)}`);
    }
    if (JSON.stringify(data).includes('passwordHash') || JSON.stringify(data).includes(password)) {
      throw new Error('Signup response exposed password data.');
    }
    const setCookie = response.headers.getSetCookie().find((value) => value.startsWith('triggerx_session='));
    if (!setCookie?.includes('HttpOnly') || !setCookie.includes('SameSite=Lax')) {
      throw new Error('Session cookie is missing required security attributes.');
    }
    userIds.push(data.data.user.id);
  });

  await assertTest('Duplicate email signup returns 409', async () => {
    const { response, data } = await request('/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...accountA, password, confirmPassword: password })
    });
    if (response.status !== 409 || data.error?.code !== 'EMAIL_ALREADY_REGISTERED') {
      throw new Error(`Expected duplicate-email conflict, received ${response.status}`);
    }
  });

  await assertTest('Signup rejects a weak password', async () => {
    const { response } = await request('/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...accountB,
        email: `weak-${testSuffix}@example.com`,
        password: 'short',
        confirmPassword: 'short'
      })
    });
    if (response.status !== 400) throw new Error(`Expected 400, received ${response.status}`);
  });

  await assertTest('Password is bcrypt-hashed in MongoDB', async () => {
    if (!userIds[0]) throw new Error('Signup did not create the test account.');
    await mongoose.connect(process.env.MONGODB_URI);
    const user = await User.findById(userIds[0]).select('+passwordHash');
    if (!user?.passwordHash || user.passwordHash === password || !(await bcrypt.compare(password, user.passwordHash))) {
      throw new Error('Password is missing, un-hashed, or does not verify.');
    }
  });

  await assertTest('Protected API rejects an expired JWT', async () => {
    const expiredToken = jwt.sign({}, process.env.JWT_SECRET, {
      subject: userIds[0],
      expiresIn: -1,
      algorithm: 'HS256'
    });
    const { response, data } = await request('/automations', {
      headers: { Authorization: `Bearer ${expiredToken}` }
    });
    if (response.status !== 401 || data.error?.code !== 'SESSION_EXPIRED') {
      throw new Error(`Expected 401 SESSION_EXPIRED, received ${response.status}`);
    }
  });

  await assertTest('Login rejects an incorrect password', async () => {
    const { response, data } = await request('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: accountA.email, password: 'Wrong-Password!2026' })
    });
    if (response.status !== 401 || data.error?.code !== 'INVALID_CREDENTIALS') {
      throw new Error(`Expected 401 INVALID_CREDENTIALS, received ${response.status}`);
    }
  });

  await assertTest('Login issues a JWT and authenticates a valid session', async () => {
    const { response, data } = await request('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: accountA.email, password })
    });
    cookieA = sessionCookie(response);
    if (
      response.status !== 200 ||
      data.data?.user?.email !== accountA.email ||
      !cookieA ||
      JSON.stringify(data).includes('passwordHash')
    ) {
      throw new Error(`Login failed: ${JSON.stringify(data)}`);
    }
    const token = decodeURIComponent(cookieA.slice('triggerx_session='.length));
    const claims = jwt.decode(token);
    if (!claims?.sub || !claims.exp || claims.exp <= Math.floor(Date.now() / 1000)) {
      throw new Error('JWT is missing a subject or future expiration.');
    }
    jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    const profile = await request('/auth/me', { cookie: cookieA });
    if (profile.response.status !== 200 || profile.data.data?.user?.id !== data.data.user.id) {
      throw new Error('The issued JWT did not authenticate the profile request.');
    }
  });

  await assertTest('Protected automation list accepts a valid token', async () => {
    const { response, data } = await request('/automations?limit=5', { cookie: cookieA });
    if (response.status !== 200 || !Array.isArray(data.data)) {
      throw new Error(`Protected request failed: ${JSON.stringify(data)}`);
    }
  });

  await assertTest('Create automation (POST /api/automations)', async () => {
    const payload = {
      name: `E2E Authentication Test ${testSuffix}`,
      description: 'Created during automated end-to-end backend tests.',
      category: 'Engineering',
      enabled: true,
      trigger: { type: 'manual', configuration: {} },
      actions: [{ type: 'show_notification', target: 'Authentication test' }]
    };
    const { response, data } = await request('/automations', {
      method: 'POST',
      cookie: cookieA,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (response.status !== 201 || !data.data?.id || data.data.name !== payload.name || data.data.userId) {
      throw new Error(`Creation failed or exposed owner data: ${JSON.stringify(data)}`);
    }
    automationId = data.data.id;
    automationIds.push(automationId);
  });

  await assertTest('Automation validation and ObjectId checks remain enforced', async () => {
    const invalidPayload = await request('/automations', {
      method: 'POST',
      cookie: cookieA,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        trigger: { type: 'manual' },
        actions: [{ type: 'show_notification', target: 'Invalid test' }]
      })
    });
    const invalidId = await request('/automations/not-a-valid-id', { cookie: cookieA });
    const invalidSchedule = await request('/automations', {
      method: 'POST',
      cookie: cookieA,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: `Invalid schedule ${testSuffix}`,
        trigger: { type: 'time_based', configuration: { time: 'not a schedule' } },
        actions: [{ type: 'show_notification', target: 'Invalid schedule' }]
      })
    });
    const invalidBattery = await request('/automations', {
      method: 'POST',
      cookie: cookieA,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: `Invalid battery ${testSuffix}`,
        trigger: { type: 'battery_threshold', configuration: { batteryLevel: 101 } },
        actions: [{ type: 'show_notification', target: 'Invalid battery' }]
      })
    });
    if (
      invalidPayload.response.status !== 422 ||
      invalidId.response.status !== 400 ||
      invalidSchedule.response.status !== 422 ||
      invalidSchedule.data.error?.code !== 'INVALID_SCHEDULE' ||
      invalidBattery.response.status !== 422 ||
      invalidBattery.data.error?.code !== 'INVALID_BATTERY_THRESHOLD'
    ) {
      throw new Error('Existing automation validation behavior changed.');
    }
  });

  await assertTest('A different account cannot read or edit another user’s automation', async () => {
    const { response, data } = await request('/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...accountB, password, confirmPassword: password })
    });
    cookieB = sessionCookie(response);
    if (response.status !== 201 || !cookieB) throw new Error(`Second signup failed: ${JSON.stringify(data)}`);
    userIds.push(data.data.user.id);

    const record = await request(`/automations/${automationId}`, { cookie: cookieB });
    if (record.response.status !== 404) throw new Error(`Expected 404, received ${record.response.status}`);
    const list = await request('/automations', { cookie: cookieB });
    if (list.data.data.some((item) => item.id === automationId)) {
      throw new Error('Another user’s automation appeared in the list.');
    }
    const edit = await request(`/automations/${automationId}`, {
      method: 'PATCH',
      cookie: cookieB,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Unauthorized edit attempt' })
    });
    if (edit.response.status !== 404) {
      throw new Error(`Expected an owner-scoped 404 for edit, received ${edit.response.status}`);
    }
  });

  await assertTest('Device trigger events authenticate, match, execute, persist, and deduplicate', async () => {
    const deviceAutomationIds = [];
    const unauthenticated = await reportDeviceEvent('', 'application_opened', `unauth-${testSuffix}`, { launch: true });
    if (unauthenticated.response.status !== 401) {
      throw new Error(`Unauthenticated event was accepted: ${unauthenticated.response.status}`);
    }

    deviceAutomationIds.push(await createDeviceTriggerAutomation(
      cookieA,
      'Application opened trigger',
      'application_opened',
      {}
    ));
    const applicationEventId = `app-${testSuffix}`;
    const applicationEvent = await reportDeviceEvent(cookieA, 'application_opened', applicationEventId, { launch: true });
    if (
      applicationEvent.response.status !== 202 ||
      applicationEvent.data.data?.matched !== 1 ||
      applicationEvent.data.data?.queued !== 1
    ) {
      throw new Error(`Application-opened event did not queue: ${JSON.stringify(applicationEvent.data)}`);
    }
    const applicationExecutionId = applicationEvent.data.data.results[0].executionId;
    const applicationExecution = await waitForExecution(cookieA, applicationExecutionId);
    if (applicationExecution.status !== 'success') {
      throw new Error(`Application-opened execution failed: ${JSON.stringify(applicationExecution)}`);
    }
    const persistedApplicationExecution = await Execution.findById(applicationExecutionId);
    const duplicateApplicationEvent = await reportDeviceEvent(
      cookieA,
      'application_opened',
      applicationEventId,
      { launch: true }
    );
    if (
      !persistedApplicationExecution ||
      duplicateApplicationEvent.data.data?.queued !== 0 ||
      duplicateApplicationEvent.data.data?.duplicates !== 1
    ) {
      throw new Error('Application-opened execution was not persisted or its duplicate was not suppressed.');
    }

    const batteryId = await createDeviceTriggerAutomation(
      cookieA,
      'Battery threshold trigger',
      'battery_threshold',
      { batteryLevel: 20 }
    );
    deviceAutomationIds.push(batteryId);
    const batteryCrossing = await reportDeviceEvent(cookieA, 'battery_threshold', `battery-${testSuffix}`, {
      previousLevel: 21,
      level: 20,
      isCharging: false
    });
    if (batteryCrossing.response.status !== 202 || batteryCrossing.data.data?.matched !== 1) {
      throw new Error(`Battery threshold crossing did not match: ${JSON.stringify(batteryCrossing.data)}`);
    }
    const batteryExecution = await waitForExecution(cookieA, batteryCrossing.data.data.results[0].executionId);
    const batteryNonCrossing = await reportDeviceEvent(
      cookieA,
      'battery_threshold',
      `battery-above-${testSuffix}`,
      { previousLevel: 19, level: 18, isCharging: false }
    );
    if (
      batteryExecution.status !== 'success' ||
      batteryNonCrossing.data.data?.matched !== 0 ||
      batteryNonCrossing.data.data?.queued !== 0 ||
      !await Automation.exists({ _id: batteryId, userId: userIds[0] })
    ) {
      throw new Error('Battery threshold crossing, filtering, or persistence failed.');
    }

    deviceAutomationIds.push(await createDeviceTriggerAutomation(cookieA, 'Online network trigger', 'network_changed', {
      networkState: 'online'
    }));
    deviceAutomationIds.push(await createDeviceTriggerAutomation(cookieA, 'Offline network trigger', 'network_changed', {
      networkState: 'offline'
    }));
    const onlineEvent = await reportDeviceEvent(cookieA, 'network_changed', `network-on-${testSuffix}`, {
      isOnline: true,
      change: 'status'
    });
    const offlineEvent = await reportDeviceEvent(cookieA, 'network_changed', `network-off-${testSuffix}`, {
      isOnline: false,
      change: 'status'
    });
    if (
      onlineEvent.response.status !== 202 ||
      onlineEvent.data.data?.matched !== 1 ||
      offlineEvent.response.status !== 202 ||
      offlineEvent.data.data?.matched !== 1
    ) {
      throw new Error(`Network state filters did not match independently: online=${JSON.stringify(onlineEvent.data)}, offline=${JSON.stringify(offlineEvent.data)}`);
    }
    const networkExecutions = await Promise.all([
      waitForExecution(cookieA, onlineEvent.data.data.results[0].executionId),
      waitForExecution(cookieA, offlineEvent.data.data.results[0].executionId)
    ]);
    if (networkExecutions.some((execution) => execution.status !== 'success')) {
      throw new Error('At least one network-triggered execution did not succeed.');
    }

    const crossAccountEvent = await reportDeviceEvent(
      cookieB,
      'application_opened',
      `foreign-${testSuffix}`,
      { launch: true }
    );
    if (crossAccountEvent.data.data?.matched !== 0 || crossAccountEvent.data.data?.queued !== 0) {
      throw new Error('A device event triggered another account’s automation.');
    }

    const deviceObjectIds = deviceAutomationIds.map((id) => new mongoose.Types.ObjectId(id));
    await Promise.all([
      Execution.deleteMany({ userId: userIds[0], automationId: { $in: deviceObjectIds } }),
      Activity.deleteMany({ userId: userIds[0], automationId: { $in: deviceObjectIds } }),
      Notification.deleteMany({ userId: userIds[0], automationId: { $in: deviceObjectIds } }),
      Automation.deleteMany({ userId: userIds[0], _id: { $in: deviceObjectIds } })
    ]);
    for (const id of deviceAutomationIds) {
      automationIds.splice(automationIds.indexOf(id), 1);
    }
  });

  await assertTest('Web Push subscriptions are authenticated, private, and owner-scoped', async () => {
    const unauthenticatedConfig = await request('/push/config');
    const config = await request('/push/config', { cookie: cookieA });
    const publicResponse = JSON.stringify(config.data);
    if (
      unauthenticatedConfig.response.status !== 401 ||
      config.response.status !== 200 ||
      typeof config.data.data.configured !== 'boolean' ||
      publicResponse.includes(process.env.VAPID_PRIVATE_KEY || '__no_private_key__')
    ) {
      throw new Error('Push configuration was unavailable or exposed private configuration.');
    }

    const endpoint = `https://fcm.googleapis.com/fcm/send/test-${testSuffix}`;
    const subscriptionPayload = {
      endpoint,
      expirationTime: null,
      keys: { p256dh: 'B'.repeat(87), auth: 'A'.repeat(22) }
    };
    const invalidEndpoint = await request('/push/subscriptions', {
      method: 'POST',
      cookie: cookieA,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...subscriptionPayload, endpoint: 'http://localhost/subscription' })
    });
    const created = await request('/push/subscriptions', {
      method: 'POST',
      cookie: cookieA,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(subscriptionPayload)
    });
    const updated = await request('/push/subscriptions', {
      method: 'POST',
      cookie: cookieA,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(subscriptionPayload)
    });
    const crossAccountCreate = await request('/push/subscriptions', {
      method: 'POST',
      cookie: cookieB,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(subscriptionPayload)
    });
    const stored = await PushSubscription.findOne({ endpoint }).select('+userId');
    const foreignDelete = await request('/push/subscriptions', {
      method: 'DELETE',
      cookie: cookieB,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint })
    });
    const preservedAfterForeignDelete = await PushSubscription.exists({ endpoint });
    const ownerDelete = await request('/push/subscriptions', {
      method: 'DELETE',
      cookie: cookieA,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint })
    });
    if (
      invalidEndpoint.response.status !== 400 ||
      created.response.status !== 201 ||
      updated.response.status !== 201 ||
      crossAccountCreate.response.status !== 409 ||
      stored?.userId.toString() !== userIds[0] ||
      JSON.stringify(created.data).includes(endpoint) ||
      JSON.stringify(created.data).includes(subscriptionPayload.keys.p256dh) ||
      foreignDelete.response.status !== 200 ||
      !preservedAfterForeignDelete ||
      ownerDelete.response.status !== 200 ||
      await PushSubscription.exists({ endpoint })
    ) {
      throw new Error('Push subscription storage, ownership, or privacy checks failed.');
    }
  });

  await assertTest('Edit automation persists changes and preserves ID and execution history', async () => {
    const original = await request(`/automations/${automationId}`, { cookie: cookieA });
    if (original.response.status !== 200 || !original.data.data?.id) {
      throw new Error('Unable to load automation before editing.');
    }

    const firstRun = await request(`/automations/${automationId}/run`, {
      method: 'POST',
      cookie: cookieA,
      headers: { 'Content-Type': 'application/json' }
    });
    if (firstRun.response.status !== 202 || !firstRun.data.data?.execution?._id) {
      throw new Error(`Unable to start a real execution: ${JSON.stringify(firstRun.data)}`);
    }
    executionId = firstRun.data.data.execution._id;
    const completedExecution = await waitForExecution(cookieA, executionId);
    if (completedExecution.status !== 'success' || completedExecution.actionResults?.[0]?.status !== 'success') {
      throw new Error(`Notification action did not execute successfully: ${JSON.stringify(completedExecution)}`);
    }
    const pushClaim = await Execution.findById(executionId).select('+desktopPushClaimedAt');
    if (!pushClaim?.desktopPushClaimedAt) {
      throw new Error('Successful execution did not claim its single desktop push dispatch.');
    }

    const updatedPayload = {
      name: `Edited E2E Automation ${testSuffix}`,
      description: 'Updated automation description',
      category: 'Focus',
      enabled: false,
      trigger: { type: 'time_based', configuration: { time: '08:15 AM (Mon-Fri)' } },
      actions: [{ type: 'open_url', target: 'https://example.com/updated', label: 'Updated URL' }]
    };
    const { response, data } = await request(`/automations/${automationId}`, {
      method: 'PATCH',
      cookie: cookieA,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updatedPayload)
    });
    if (
      response.status !== 200 ||
      data.data.id !== original.data.data.id ||
      data.data.name !== updatedPayload.name ||
      data.data.description !== updatedPayload.description ||
      data.data.category !== updatedPayload.category ||
      data.data.enabled !== updatedPayload.enabled ||
      data.data.trigger?.type !== updatedPayload.trigger.type ||
      data.data.trigger?.configuration?.time !== updatedPayload.trigger.configuration.time ||
      data.data.actions?.[0]?.type !== updatedPayload.actions[0].type ||
      data.data.actions?.[0]?.target !== updatedPayload.actions[0].target
    ) {
      throw new Error(`Update failed: ${JSON.stringify(data)}`);
    }

    const persisted = await Automation.findById(automationId).lean();
    const history = await Activity.find({ automationId });
    if (
      !persisted ||
      persisted._id.toString() !== original.data.data.id ||
      persisted.name !== updatedPayload.name ||
      persisted.description !== updatedPayload.description ||
      persisted.category !== updatedPayload.category ||
      persisted.enabled !== updatedPayload.enabled ||
      persisted.trigger.configuration.time !== updatedPayload.trigger.configuration.time ||
      persisted.actions[0].target !== updatedPayload.actions[0].target ||
      persisted.runCount !== 1 ||
      !persisted.lastRunAt ||
      history.length !== 1 ||
      history[0].automationName !== original.data.data.name
    ) {
      throw new Error('MongoDB edit did not preserve the automation identity and execution history.');
    }

    const refreshed = await request(`/automations/${automationId}`, { cookie: cookieA });
    if (refreshed.response.status !== 200 || refreshed.data.data.name !== updatedPayload.name) {
      throw new Error('The edited automation was not returned by the refreshed detail request.');
    }
  });

  await assertTest('Disabled automations reject execution', async () => {
    const { response, data } = await request(`/automations/${automationId}/run`, {
      method: 'POST',
      cookie: cookieA,
      headers: { 'Content-Type': 'application/json' }
    });
    if (response.status !== 409 || data.error?.code !== 'AUTOMATION_DISABLED') {
      throw new Error(`Expected disabled automation conflict, received ${response.status}: ${JSON.stringify(data)}`);
    }
  });

  await assertTest('Real execution history and in-app notification are persisted', async () => {
    const executionAccess = await request(`/executions/${executionId}`, { cookie: cookieB });
    if (executionAccess.response.status !== 404) {
      throw new Error('Another account was able to access an execution record.');
    }
    const ownerStats = await request('/executions/stats', { cookie: cookieA });
    const otherStats = await request('/executions/stats', { cookie: cookieB });
    if (
      ownerStats.response.status !== 200 ||
      ownerStats.data.data.totalRuns !== 1 ||
      ownerStats.data.data.successfulRuns !== 1 ||
      ownerStats.data.data.successRate !== 100 ||
      otherStats.response.status !== 200 ||
      otherStats.data.data.totalRuns !== 0
    ) {
      throw new Error('Execution statistics were not accurate and owner-scoped.');
    }
    const activities = await request('/activity?limit=10', { cookie: cookieA });
    if (activities.response.status !== 200 ||
      !activities.data.data.some((item) => item.metadata?.executionId === executionId)) {
      throw new Error('New activity was not visible to its owner.');
    }
    const notifications = await request('/notifications', { cookie: cookieA });
    const notification = notifications.data.data?.find((item) =>
      item.message === 'Authentication test' && item.executionId === executionId
    );
    if (notifications.response.status !== 200 || !notification || notifications.data.unreadCount !== 1) {
      throw new Error('The notification action did not persist an unread notification linked to its execution.');
    }
    const marked = await request(`/notifications/${notification._id}/read`, {
      method: 'PATCH',
      cookie: cookieA
    });
    if (marked.response.status !== 200 || !marked.data.data.readAt || marked.data.unreadCount !== 0) {
      throw new Error('Notification read state did not persist.');
    }
    const otherUserNotifications = await request('/notifications', { cookie: cookieB });
    if (otherUserNotifications.data.data?.some((item) => item._id === notification._id)) {
      throw new Error('Notification data was visible to another account.');
    }
  });

  await assertTest('Notification management is owner-scoped and persists without deleting execution history', async () => {
    const ownedNotifications = await Notification.create([
      { userId: userIds[0], title: 'Read all one', message: `read-all-one-${testSuffix}` },
      { userId: userIds[0], title: 'Read all two', message: `read-all-two-${testSuffix}` }
    ]);
    const otherNotification = await Notification.create({
      userId: userIds[1],
      title: 'Other user notification',
      message: `other-user-${testSuffix}`
    });

    const unreadList = await request('/notifications', { cookie: cookieA });
    if (unreadList.response.status !== 200 || unreadList.data.unreadCount !== 2) {
      throw new Error(`Unread badge count was not accurate: ${JSON.stringify(unreadList.data)}`);
    }

    const unauthorizedRead = await request(`/notifications/${ownedNotifications[0]._id}/read`, {
      method: 'PATCH',
      cookie: cookieB
    });
    const markedAll = await request('/notifications/read-all', {
      method: 'PATCH',
      cookie: cookieA
    });
    const persistedReadAll = await Notification.find({ _id: { $in: ownedNotifications.map((item) => item._id) } });
    if (
      unauthorizedRead.response.status !== 404 ||
      markedAll.response.status !== 200 ||
      markedAll.data.data.modifiedCount !== 2 ||
      markedAll.data.unreadCount !== 0 ||
      persistedReadAll.some((item) => !item.readAt)
    ) {
      throw new Error('Mark-all-read did not persist safely for the owner.');
    }

    const deleteTarget = await Notification.create({
      userId: userIds[0],
      title: 'Delete this notification',
      message: `delete-target-${testSuffix}`
    });
    const unauthorizedDelete = await request(`/notifications/${deleteTarget._id}`, {
      method: 'DELETE',
      cookie: cookieB
    });
    const deleted = await request(`/notifications/${deleteTarget._id}`, {
      method: 'DELETE',
      cookie: cookieA
    });
    const refreshedAfterDelete = await request('/notifications', { cookie: cookieA });
    if (
      unauthorizedDelete.response.status !== 404 ||
      deleted.response.status !== 200 ||
      deleted.data.unreadCount !== 0 ||
      refreshedAfterDelete.data.data.some((item) => item._id === deleteTarget._id.toString()) ||
      await Notification.exists({ _id: deleteTarget._id })
    ) {
      throw new Error('Individual notification deletion was not private and persistent.');
    }

    const cleared = await request('/notifications', { method: 'DELETE', cookie: cookieA });
    const refreshedAfterClear = await request('/notifications', { cookie: cookieA });
    const otherUserNotifications = await Notification.find({ userId: userIds[1] });
    if (
      cleared.response.status !== 200 ||
      cleared.data.data.deletedCount < 2 ||
      cleared.data.unreadCount !== 0 ||
      refreshedAfterClear.data.data.length !== 0 ||
      refreshedAfterClear.data.unreadCount !== 0 ||
      otherUserNotifications.length !== 1 ||
      otherUserNotifications[0]._id.toString() !== otherNotification._id.toString()
    ) {
      throw new Error('Clear-all did not persist or affected another user’s notifications.');
    }

    const executionStillExists = await Execution.exists({ _id: executionId, userId: userIds[0] });
    const activityStillExists = await Activity.exists({ userId: userIds[0], metadata: { $exists: true } });
    if (!executionStillExists || !activityStillExists) {
      throw new Error('Clearing notifications unexpectedly removed execution or activity history.');
    }
  });

  await assertTest('Webhook requires a secret and deduplicates event IDs', async () => {
    const webhookSecret = 'Webhook-Test-Secret-0123456789-ABCDEF';
    const created = await request('/automations', {
      method: 'POST',
      cookie: cookieA,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: `Webhook E2E ${testSuffix}`,
        enabled: true,
        trigger: { type: 'webhook', configuration: {} },
        webhookSecret,
        actions: [{ type: 'show_notification', target: 'Webhook delivered' }]
      })
    });
    const webhookId = created.data.data?.id;
    if (created.response.status !== 201 || !webhookId) {
      throw new Error(`Webhook automation creation failed: ${JSON.stringify(created.data)}`);
    }
    automationIds.push(webhookId);
    if (JSON.stringify(created.data).includes('webhookSecret') || JSON.stringify(created.data).includes('webhookSecretHash')) {
      throw new Error('Webhook secret data was returned by the API.');
    }
    const headers = {
      'Content-Type': 'application/json',
      'X-TriggerX-Webhook-Secret': webhookSecret,
      'X-Webhook-Event-Id': `test-${testSuffix}`
    };
    const first = await request(`/webhooks/automations/${webhookId}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ event: 'created' })
    });
    if (first.response.status !== 202 || !first.data.data?.execution?._id) {
      throw new Error(`Webhook trigger failed: ${JSON.stringify(first.data)}`);
    }
    const completed = await waitForExecution(cookieA, first.data.data.execution._id);
    if (completed.status !== 'success') throw new Error(`Webhook execution failed: ${JSON.stringify(completed)}`);
    const duplicate = await request(`/webhooks/automations/${webhookId}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ event: 'created' })
    });
    if (
      duplicate.response.status !== 202 ||
      duplicate.data.data?.duplicate !== true ||
      duplicate.data.data.execution._id !== first.data.data.execution._id
    ) {
      throw new Error('Repeated webhook event was not deduplicated.');
    }
    const unauthorized = await request(`/webhooks/automations/${webhookId}`, {
      method: 'POST',
      headers: { 'X-TriggerX-Webhook-Secret': 'x'.repeat(32), 'X-Webhook-Event-Id': `wrong-${testSuffix}` },
      body: '{}'
    });
    if (unauthorized.response.status !== 401) throw new Error('Invalid webhook secret was accepted.');
  });

  await assertTest('Sequential actions stop at first real failure and retain each result', async () => {
    const created = await request('/automations', {
      method: 'POST',
      cookie: cookieA,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: `Sequential failure E2E ${testSuffix}`,
        enabled: true,
        trigger: { type: 'manual', configuration: {} },
        actions: [
          { type: 'show_notification', target: 'First action completed' },
          { type: 'http_request', target: 'http://127.0.0.1/', configuration: { method: 'GET' } },
          { type: 'show_notification', target: 'Must be skipped' }
        ]
      })
    });
    const id = created.data.data?.id;
    if (created.response.status !== 201 || !id) throw new Error(`Test automation creation failed: ${JSON.stringify(created.data)}`);
    automationIds.push(id);
    const run = await request(`/automations/${id}/run`, {
      method: 'POST',
      cookie: cookieA,
      headers: { 'Content-Type': 'application/json' }
    });
    if (run.response.status !== 202) throw new Error(`Execution start failed: ${JSON.stringify(run.data)}`);
    const result = await waitForExecution(cookieA, run.data.data.execution._id);
    const statuses = result.actionResults.map((action) => action.status);
    if (result.status !== 'failed' || statuses.join(',') !== 'success,failed,skipped') {
      throw new Error(`Failure policy or ordered results were incorrect: ${JSON.stringify(result.actionResults)}`);
    }
    const failedPushClaim = await Execution.findById(run.data.data.execution._id)
      .select('+desktopPushClaimedAt');
    if (failedPushClaim?.desktopPushClaimedAt) {
      throw new Error('Failed execution was incorrectly marked for a desktop push.');
    }
  });

  await assertTest('Execution can be cancelled and records a cancelled terminal state', async () => {
    const created = await request('/automations', {
      method: 'POST',
      cookie: cookieA,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: `Cancellation E2E ${testSuffix}`,
        enabled: true,
        trigger: { type: 'manual', configuration: {} },
        actions: Array.from({ length: 30 }, (_, index) => ({
          type: 'show_notification',
          target: `Cancellation action ${index + 1}`
        }))
      })
    });
    const id = created.data.data?.id;
    if (created.response.status !== 201 || !id) throw new Error(`Cancellation automation creation failed: ${JSON.stringify(created.data)}`);
    automationIds.push(id);
    const run = await request(`/automations/${id}/run`, {
      method: 'POST',
      cookie: cookieA,
      headers: { 'Content-Type': 'application/json' }
    });
    if (run.response.status !== 202) throw new Error(`Execution start failed: ${JSON.stringify(run.data)}`);
    const cancelled = await request(`/executions/${run.data.data.execution._id}/cancel`, {
      method: 'POST',
      cookie: cookieA
    });
    if (cancelled.response.status !== 200) {
      throw new Error(`Execution could not be cancelled: ${JSON.stringify(cancelled.data)}`);
    }
    const result = await waitForExecution(cookieA, run.data.data.execution._id);
    if (result.status !== 'cancelled') throw new Error(`Expected cancelled status, received ${result.status}.`);
  });

  await assertTest('Time-based automation executes on its scheduled minute', async () => {
    const created = await request('/automations', {
      method: 'POST',
      cookie: cookieA,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: `Scheduled E2E ${testSuffix}`,
        enabled: true,
        trigger: { type: 'time_based', configuration: { time: '* * * * *' } },
        actions: [{ type: 'show_notification', target: 'Scheduled execution completed' }]
      })
    });
    const id = created.data.data?.id;
    if (created.response.status !== 201 || !id) throw new Error(`Scheduled automation creation failed: ${JSON.stringify(created.data)}`);
    automationIds.push(id);
    const deadline = Date.now() + 75_000;
    let scheduledActivity = null;
    while (Date.now() < deadline && !scheduledActivity) {
      const activities = await request('/activity?limit=50', { cookie: cookieA });
      scheduledActivity = activities.data.data?.find((item) =>
        item.automationId === id && item.triggerSource === 'scheduled'
      );
      if (!scheduledActivity) await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    if (!scheduledActivity || scheduledActivity.status !== 'success') {
      throw new Error('No successful scheduled execution was recorded within 75 seconds.');
    }
  });

  await assertTest('Settings are scoped to the signed-in user', async () => {
    const first = await request('/settings', { cookie: cookieA });
    const second = await request('/settings', { cookie: cookieB });
    if (
      first.response.status !== 200 ||
      second.response.status !== 200 ||
      first.data.data.id === second.data.data.id ||
      first.data.data.userId
    ) {
      throw new Error('Settings were not created separately for each account.');
    }
    const updated = await request('/settings', {
      method: 'PATCH',
      cookie: cookieA,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceName: `Private workspace ${testSuffix}` })
    });
    const otherUser = await request('/settings', { cookie: cookieB });
    if (
      updated.response.status !== 200 ||
      updated.data.data.workspaceName !== `Private workspace ${testSuffix}` ||
      otherUser.data.data.workspaceName === updated.data.data.workspaceName
    ) {
      throw new Error('Settings did not persist privately for the account.');
    }
  });

  await assertTest('Delete automation and confirm it is unavailable', async () => {
    const deleted = await request(`/automations/${automationId}`, {
      method: 'DELETE',
      cookie: cookieB
    });
    if (deleted.response.status !== 404) {
      throw new Error('A different account was able to delete this automation.');
    }
    const { response, data } = await request(`/automations/${automationId}`, {
      method: 'DELETE',
      cookie: cookieA
    });
    if (response.status !== 200 || !data.success) throw new Error(`Delete failed: ${JSON.stringify(data)}`);
    automationIds.splice(automationIds.indexOf(automationId), 1);
  });

  await assertTest('Logout clears the session and revokes token against later requests', async () => {
    const { response } = await request('/auth/logout', { method: 'POST', cookie: cookieA });
    const clearCookie = response.headers.getSetCookie().find((value) => value.startsWith('triggerx_session='));
    if (response.status !== 200 || !clearCookie?.includes('Expires=')) {
      throw new Error('Logout did not expire the session cookie.');
    }
    const protectedUnauth = await request('/automations');
    if (protectedUnauth.response.status !== 401) {
      throw new Error(`Expected 401 after logout, received ${protectedUnauth.response.status}`);
    }
    const protectedRevokedCookie = await request('/automations', { cookie: cookieA });
    if (protectedRevokedCookie.response.status !== 401) {
      throw new Error(`Expected 401 on revoked JWT cookie after logout, received ${protectedRevokedCookie.response.status}`);
    }
  });

  if (mongoose.connection.readyState === 1 && userIds.length > 0) {
    const ids = userIds.map((id) => new mongoose.Types.ObjectId(id));
    await Promise.all([
      Activity.deleteMany({ userId: { $in: ids } }),
      Execution.deleteMany({ userId: { $in: ids } }),
      Notification.deleteMany({ userId: { $in: ids } }),
      PushSubscription.deleteMany({ userId: { $in: ids } }),
      Automation.deleteMany({ _id: { $in: automationIds.map((id) => new mongoose.Types.ObjectId(id)) } }),
      UserSettings.deleteMany({ userId: { $in: ids } }),
      User.deleteMany({ _id: { $in: ids } })
    ]);
    await mongoose.disconnect();
  }

  console.log(`\n=== Verification Results: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exitCode = 1;
}

testApi().catch(async (error) => {
  console.error('Fatal error in testApi:', error);
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  process.exitCode = 1;
});
