import { CreateAutomationFormData } from '../types';

export interface EmployeeWorkflowTemplate {
  id: string;
  title: string;
  shortLabel: string;
  summary: string;
  estimatedTimeSaved: string;
  prefill: Partial<CreateAutomationFormData>;
}

export const EMPLOYEE_TEMPLATES: EmployeeWorkflowTemplate[] = [
  {
    id: 'daily-work-apps',
    title: 'Open my daily work applications',
    shortLabel: 'Daily Work Apps',
    summary: 'Launches Chrome, Slack, and your work hub every weekday morning at 9:00 AM.',
    estimatedTimeSaved: '~5 min / day',
    prefill: {
      name: 'Open My Daily Work Applications',
      description: 'Every weekday morning, launch my core work browser and messaging tools.',
      category: 'Productivity',
      triggerType: 'Time-based',
      triggerConfig: {
        time: '09:00',
        scheduleType: 'weekdays',
        weekdays: ['mon', 'tue', 'wed', 'thu', 'fri']
      },
      estimatedMinutesSaved: 5,
      enabled: false,
      actions: [
        {
          id: 'tpl-daily-1',
          type: 'Open an application',
          target: 'Google Chrome',
          label: 'Open Google Chrome',
          delayMs: 0,
          onError: 'continue'
        },
        {
          id: 'tpl-daily-2',
          type: 'Open an application',
          target: 'Slack',
          label: 'Open Slack',
          delayMs: 1500,
          onError: 'continue'
        },
        {
          id: 'tpl-daily-3',
          type: 'Show a notification',
          target: 'Daily work applications are open and ready.',
          label: 'Notify workspace ready'
        }
      ]
    }
  },
  {
    id: 'dev-environment',
    title: 'Start my development environment',
    shortLabel: 'Dev Environment',
    summary: 'When VS Code opens, ensure Docker Desktop is started and confirm workspace readiness.',
    estimatedTimeSaved: '~6 min / launch',
    prefill: {
      name: 'Start My Development Environment',
      description: 'Automatically start supporting dev tools when VS Code launches.',
      category: 'Engineering',
      triggerType: 'Application opened',
      triggerConfig: {
        appName: 'Visual Studio Code',
        executable: 'Code.exe',
        matchMode: 'contains'
      },
      estimatedMinutesSaved: 6,
      enabled: false,
      actions: [
        {
          id: 'tpl-dev-1',
          type: 'Open an application',
          target: 'Docker Desktop',
          label: 'Start Docker Desktop',
          delayMs: 0,
          onError: 'continue'
        },
        {
          id: 'tpl-dev-2',
          type: 'Show a notification',
          target: 'Development tools are starting alongside VS Code.',
          label: 'Dev environment notice'
        }
      ]
    }
  },
  {
    id: 'online-meeting',
    title: 'Prepare for an online meeting',
    shortLabel: 'Meeting Prep',
    summary: 'Before calendar meetings, enable Focus Mode and post a quick reminder to join.',
    estimatedTimeSaved: '~4 min / meeting',
    prefill: {
      name: 'Prepare for an Online Meeting',
      description: 'Quiet desktop distractions 5 minutes before a calendar meeting starts.',
      category: 'Meetings',
      triggerType: 'Calendar approaching',
      triggerConfig: {
        minutesBefore: 5,
        tag: ''
      },
      estimatedMinutesSaved: 4,
      enabled: false,
      actions: [
        {
          id: 'tpl-meet-1',
          type: 'Enable Focus Mode',
          target: 'on',
          label: 'Mute distracting notifications',
          delayMs: 0,
          onError: 'continue'
        },
        {
          id: 'tpl-meet-2',
          type: 'Show a notification',
          target: 'Your meeting starts in 5 minutes — Focus Mode is now enabled.',
          label: 'Meeting start reminder'
        }
      ]
    }
  },
  {
    id: 'focus-session',
    title: 'Start my focus session',
    shortLabel: 'Focus Session',
    summary: 'Enable Focus Mode on demand and notify yourself that deep-work mode is active.',
    estimatedTimeSaved: '~10 min / session',
    prefill: {
      name: 'Start My Focus Session',
      description: 'One-click workflow to turn on Focus Mode for uninterrupted work.',
      category: 'Focus',
      triggerType: 'Manual trigger',
      triggerConfig: {},
      estimatedMinutesSaved: 10,
      enabled: true,
      actions: [
        {
          id: 'tpl-focus-1',
          type: 'Enable Focus Mode',
          target: 'on',
          label: 'Turn on Windows Focus Mode',
          delayMs: 0,
          onError: 'continue'
        },
        {
          id: 'tpl-focus-2',
          type: 'Show a notification',
          target: 'Focus session active. Distracting notifications are silenced.',
          label: 'Confirm focus mode active'
        }
      ]
    }
  },
  {
    id: 'task-reminder',
    title: 'Remind me about important tasks',
    shortLabel: 'Task Reminder',
    summary: 'Send a weekday afternoon reminder at 5:00 PM to wrap up tasks and status notes.',
    estimatedTimeSaved: '~3 min / day',
    prefill: {
      name: 'Remind Me About Important Tasks',
      description: 'Send a gentle end-of-day reminder every weekday to check off tasks.',
      category: 'General',
      triggerType: 'Time-based',
      triggerConfig: {
        time: '17:00',
        scheduleType: 'weekdays',
        weekdays: ['mon', 'tue', 'wed', 'thu', 'fri']
      },
      estimatedMinutesSaved: 3,
      enabled: false,
      actions: [
        {
          id: 'tpl-rem-1',
          type: 'Show a notification',
          target: 'Daily wrap-up: Review your remaining tasks and save your work.',
          label: 'Send daily wrap-up reminder'
        }
      ]
    }
  }
];
