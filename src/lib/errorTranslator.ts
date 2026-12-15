import { ActivityEvent } from '../types';

export interface TranslatedActivitySummary {
  headline: string;
  explanation: string;
  suggestion: string | null;
  actionRoute?: string;
  actionLabel?: string;
  hasTechnicalError: boolean;
}

export function translateExecutionSummary(activity: ActivityEvent): TranslatedActivitySummary {
  const actionErrors = (activity.actionResults || [])
    .map((r) => r.error || '')
    .filter(Boolean)
    .join(' ');
  const combined = `${activity.details || ''} ${actionErrors}`.toLowerCase();

  if (activity.status === 'success') {
    const count = activity.actionResults?.length || activity.actionsCount || 1;
    return {
      headline: `Completed ${count} step${count === 1 ? '' : 's'} smoothly`,
      explanation: activity.details || 'All steps in this automation finished successfully.',
      suggestion: null,
      hasTechnicalError: false
    };
  }

  if (activity.status === 'queued') {
    return {
      headline: 'Waiting for your Windows PC to run this',
      explanation: 'TriggerX queued this automation and is delivering it to your paired Desktop Agent.',
      suggestion: 'If it stays queued for more than a minute, check that the Desktop Agent app is online.',
      actionRoute: '/devices',
      actionLabel: 'Check Devices & Apps',
      hasTechnicalError: false
    };
  }

  if (
    combined.includes('offline') ||
    combined.includes('not connected') ||
    combined.includes('no online device') ||
    combined.includes('device') && combined.includes('revoked')
  ) {
    return {
      headline: 'Your Windows computer appears offline',
      explanation: 'TriggerX could not reach the target Windows PC when this automation ran.',
      suggestion: 'Open the TriggerX Desktop Agent on that computer and confirm it shows Online.',
      actionRoute: '/devices',
      actionLabel: 'Open Devices & Apps',
      hasTechnicalError: true
    };
  }

  if (
    combined.includes('enoent') ||
    combined.includes('not found') ||
    combined.includes('cannot find') ||
    combined.includes('executable') ||
    combined.includes('no such file')
  ) {
    return {
      headline: 'App or file path could not be found',
      explanation: 'One of the apps, folders, or files in this workflow could not be located on your PC.',
      suggestion: 'Run Discover Apps in Devices & Apps or edit the step with the exact Windows path.',
      actionRoute: '/devices',
      actionLabel: 'Discover Apps',
      hasTechnicalError: true
    };
  }

  if (
    combined.includes('consent') ||
    combined.includes('permission') ||
    combined.includes('allowlist') ||
    combined.includes('blocked') ||
    combined.includes('policy')
  ) {
    return {
      headline: 'Blocked by a safety or permission setting',
      explanation: 'TriggerX paused this step because a required permission or safety consent box was not enabled.',
      suggestion: 'Review your Workspace Permissions or check the consent box when editing the automation.',
      actionRoute: '/settings',
      actionLabel: 'Review Permissions',
      hasTechnicalError: true
    };
  }

  if (combined.includes('timeout') || combined.includes('timed out') || combined.includes('econnrefused')) {
    return {
      headline: 'The app or service took too long to respond',
      explanation: 'TriggerX waited for a local port, service, or website to respond, but it did not reply in time.',
      suggestion: 'Make sure the required service or app is started first, or try running the workflow again.',
      hasTechnicalError: true
    };
  }

  if (combined.includes('invalid') && combined.includes('url')) {
    return {
      headline: 'Invalid website link in step',
      explanation: 'One of the Open URL steps does not have a valid https:// or http:// web address.',
      suggestion: 'Edit the workflow step and make sure the link starts with https://.',
      hasTechnicalError: true
    };
  }

  if (activity.status === 'warning') {
    return {
      headline: 'Paused or finished with a notice',
      explanation: activity.details || 'This workflow paused or completed partially.',
      suggestion: 'Check your steps or retry if needed.',
      hasTechnicalError: Boolean(actionErrors)
    };
  }

  return {
    headline: 'Something interrupted this workflow',
    explanation: activity.details || 'One or more steps did not finish as expected.',
    suggestion: 'You can click Retry Execution below, or open Technical details for exact diagnostics.',
    hasTechnicalError: true
  };
}
