import { useEffect, useMemo, useRef } from 'react';
import type { Automation } from '../types';
import { api, DeviceTriggerEvent } from '../lib/api';

interface BatteryManagerLike extends EventTarget {
  level: number;
  charging: boolean;
}

interface NetworkInformationLike extends EventTarget {
  effectiveType?: string;
  type?: string;
}

interface DeviceTriggerNavigator extends Navigator {
  getBattery?: () => Promise<BatteryManagerLike>;
  connection?: NetworkInformationLike;
}

interface TriggerClaim {
  eventId: string;
  signature: string;
  claimedAt: number;
}

const recentClaims = new Map<string, TriggerClaim>();

function createEventId(): string {
  return crypto.randomUUID();
}

function claimEvent(key: string, signature: string, windowMs: number): string | null {
  const now = Date.now();
  try {
    const stored = localStorage.getItem(key);
    if (stored) {
      const previous = JSON.parse(stored) as TriggerClaim;
      if (previous.signature === signature && now - previous.claimedAt < windowMs) {
        return null;
      }
    }

    const claim = { eventId: createEventId(), signature, claimedAt: now };
    localStorage.setItem(key, JSON.stringify(claim));
    return claim.eventId;
  } catch (error) {
    console.warn('[Device triggers] Persistent duplicate guard is unavailable; using an in-memory guard.', error);
    const previous = recentClaims.get(key);
    if (previous?.signature === signature && now - previous.claimedAt < windowMs) {
      return null;
    }
    const claim = { eventId: createEventId(), signature, claimedAt: now };
    recentClaims.set(key, claim);
    return claim.eventId;
  }
}

async function reportEvent(event: DeviceTriggerEvent): Promise<void> {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const result = await api.reportDeviceTriggerEvent(event);
      console.info(
        `[Device triggers] ${event.triggerType} reported: queued=${result.queued}, duplicates=${result.duplicates}, skipped=${result.skipped}.`
      );
      return;
    } catch (error) {
      if (attempt === 3) {
        console.error(`[Device triggers] Could not report ${event.triggerType} after 3 attempts.`, error);
        return;
      }
      await new Promise((resolve) => window.setTimeout(resolve, attempt * 500));
    }
  }
}

export function useDeviceTriggers(
  userId: string | null,
  automations: Automation[],
  isLoading: boolean
): void {
  const applicationOpenReportedUserId = useRef<string | null>(null);
  const hasApplicationOpenTrigger = automations.some(
    (automation) => automation.enabled && automation.triggerType === 'Application opened'
  );
  const batteryAutomations = useMemo(
    () => automations.filter(
      (automation) => automation.enabled &&
        automation.triggerType === 'Battery threshold' &&
        Number.isInteger(automation.triggerConfig?.batteryLevel)
    ),
    [automations]
  );
  const batterySignature = batteryAutomations
    .map((automation) => `${automation.id}:${automation.triggerConfig?.batteryLevel}`)
    .sort()
    .join('|');
  const hasNetworkTrigger = automations.some(
    (automation) => automation.enabled &&
      automation.triggerType === 'Network changed' &&
      ['any', 'online', 'offline'].includes(automation.triggerConfig?.networkState || '')
  );

  useEffect(() => {
    if (!userId) {
      applicationOpenReportedUserId.current = null;
      return;
    }
    if (isLoading || applicationOpenReportedUserId.current === userId) return;
    applicationOpenReportedUserId.current = userId;
    if (!hasApplicationOpenTrigger) return;

    const eventId = claimEvent(
      `triggerx:device-event:${userId}:application_opened`,
      'application-opened',
      5000
    );
    if (!eventId) return;

    console.info('[Device triggers] TriggerX application opened in this browser session.');
    void reportEvent({
      triggerType: 'application_opened',
      eventId,
      event: { launch: true }
    });
  }, [hasApplicationOpenTrigger, isLoading, userId]);

  useEffect(() => {
    if (!userId || !batterySignature) return;
    const deviceNavigator = navigator as DeviceTriggerNavigator;
    if (!deviceNavigator.getBattery) {
      console.info('[Device triggers] Battery monitoring is unavailable in this browser.');
      return;
    }

    let active = true;
    let previousLevel: number | null = null;
    let battery: BatteryManagerLike | null = null;

    const handleLevelChange = () => {
      if (!active || !battery) return;
      const level = Math.floor(battery.level * 100);
      const priorLevel = previousLevel;
      previousLevel = level;
      if (priorLevel === null || level >= priorLevel || battery.charging) return;

      const crossedThreshold = batteryAutomations.some((automation) => {
        const threshold = automation.triggerConfig?.batteryLevel;
        return typeof threshold === 'number' && priorLevel > threshold && level <= threshold;
      });
      if (!crossedThreshold) return;

      const eventId = claimEvent(
        `triggerx:device-event:${userId}:battery_threshold`,
        `battery:${priorLevel}:${level}`,
        5000
      );
      if (!eventId) return;

      console.info(`[Device triggers] Battery threshold crossed: ${priorLevel}% to ${level}%.`);
      void reportEvent({
        triggerType: 'battery_threshold',
        eventId,
        event: { previousLevel: priorLevel, level, isCharging: battery.charging }
      });
    };

    deviceNavigator.getBattery()
      .then((manager) => {
        if (!active) return;
        battery = manager;
        previousLevel = Math.floor(manager.level * 100);
        manager.addEventListener('levelchange', handleLevelChange);
        manager.addEventListener('chargingchange', handleLevelChange);
        console.info(
          `[Device triggers] Battery monitoring active (level=${previousLevel}%, charging=${manager.charging}).`
        );
      })
      .catch((error: unknown) => {
        console.warn('[Device triggers] Could not access the browser battery API.', error);
      });

    return () => {
      active = false;
      battery?.removeEventListener('levelchange', handleLevelChange);
      battery?.removeEventListener('chargingchange', handleLevelChange);
    };
  }, [batteryAutomations, batterySignature, userId]);

  useEffect(() => {
    if (!userId || !hasNetworkTrigger) return;

    const deviceNavigator = navigator as DeviceTriggerNavigator;
    const connection = deviceNavigator.connection;
    let online = navigator.onLine;
    let lastConnection = `${connection?.type || ''}:${connection?.effectiveType || ''}`;
    let pendingTimer = 0;
    let pendingChange: 'status' | 'connection' = 'connection';

    const flushNetworkChange = () => {
      window.clearTimeout(pendingTimer);
      const change = pendingChange;
      pendingChange = 'connection';
      const effectiveType = connection?.effectiveType;
      const connectionType = connection?.type;
      const isOnline = navigator.onLine;
      const signature = `${change}:${isOnline}:${connectionType || ''}:${effectiveType || ''}`;
      const eventId = claimEvent(
        `triggerx:device-event:${userId}:network_changed`,
        signature,
        2000
      );
      if (!eventId) return;

      console.info(
        `[Device triggers] Network changed: online=${isOnline}, type=${connectionType || 'unknown'}, effectiveType=${effectiveType || 'unknown'}.`
      );
      void reportEvent({
        triggerType: 'network_changed',
        eventId,
        event: {
          isOnline,
          change,
          ...(effectiveType ? { effectiveType } : {}),
          ...(connectionType ? { connectionType } : {})
        }
      });
    };

    const scheduleNetworkChange = (change: 'status' | 'connection') => {
      if (change === 'status') pendingChange = 'status';
      else if (pendingChange !== 'status') pendingChange = 'connection';
      window.clearTimeout(pendingTimer);
      pendingTimer = window.setTimeout(flushNetworkChange, 300);
    };

    const handleOnline = () => {
      if (online === navigator.onLine) return;
      online = navigator.onLine;
      scheduleNetworkChange('status');
    };

    const handleConnectionChange = () => {
      const nextConnection = `${connection?.type || ''}:${connection?.effectiveType || ''}`;
      if (nextConnection === lastConnection) return;
      lastConnection = nextConnection;
      scheduleNetworkChange('connection');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOnline);
    connection?.addEventListener('change', handleConnectionChange);
    console.info(
      `[Device triggers] Network monitoring active (online=${online}, connectionApi=${Boolean(connection)}).`
    );

    return () => {
      window.clearTimeout(pendingTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOnline);
      connection?.removeEventListener('change', handleConnectionChange);
    };
  }, [hasNetworkTrigger, userId]);
}
