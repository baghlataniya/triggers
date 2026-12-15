import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Search,
  Bell,
  Plus,
  Menu,
  X,
  Check,
  CheckCheck,
  Trash2,
  Pause,
  Play,
  OctagonAlert,
  AlertCircle,
  CheckCircle2,
  Sparkles,
  MonitorSmartphone,
  HelpCircle
} from 'lucide-react';
import { Button } from '../ui/Button';
import { useAutomations } from '../../context/AutomationContext';
import { formatRelativeTime } from '../../lib/api';

interface TopbarProps {
  onOpenMobileSidebar: () => void;
  onOpenSearch: () => void;
  onOpenHelp: () => void;
}

export const Topbar: React.FC<TopbarProps> = ({
  onOpenMobileSidebar,
  onOpenSearch,
  onOpenHelp
}) => {
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifFilter, setNotifFilter] = useState<'all' | 'unread' | 'failures' | 'devices' | 'recommendations'>('all');
  const {
    openCreateModal,
    notifications,
    unreadNotificationCount,
    isLoadingNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
    clearNotifications,
    globalPaused,
    toggleGlobalPause,
    emergencyStop,
    uiMode,
    setUiMode
  } = useAutomations();
  const unreadCount = unreadNotificationCount;
  const location = useLocation();
  const navigate = useNavigate();

  const filteredNotifications = notifications.filter((n) => {
    if (notifFilter === 'unread') return !n.readAt;
    if (notifFilter === 'failures') return n.category === 'execution_failure' || n.severity === 'error';
    if (notifFilter === 'devices') return n.category === 'device';
    if (notifFilter === 'recommendations') return n.category === 'recommendation';
    return true;
  });

  const renderNotifIcon = (category?: string, severity?: string) => {
    if (category === 'execution_failure' || severity === 'error') {
      return <AlertCircle className="w-3.5 h-3.5 text-[#E06D6D] shrink-0 mt-0.5" />;
    }
    if (category === 'execution_success' || severity === 'success') {
      return <CheckCircle2 className="w-3.5 h-3.5 text-[#5BA878] shrink-0 mt-0.5" />;
    }
    if (category === 'device') {
      return <MonitorSmartphone className="w-3.5 h-3.5 text-[#D99B43] shrink-0 mt-0.5" />;
    }
    if (category === 'recommendation') {
      return <Sparkles className="w-3.5 h-3.5 text-[#EAB7A4] shrink-0 mt-0.5" />;
    }
    return <Bell className="w-3.5 h-3.5 text-[#A49B97] shrink-0 mt-0.5" />;
  };

  const getPageInfo = () => {
    switch (location.pathname) {
      case '/':
      case '/overview':
        return { title: 'Overview', breadcrumb: 'Workspace / Overview' };
      case '/automations':
        return { title: 'Automations', breadcrumb: 'Workspace / Automations' };
      case '/activity':
        return { title: 'Execution Activity', breadcrumb: 'Workspace / Activity' };
      case '/assistant':
        return { title: 'AI Assistant', breadcrumb: 'Workspace / AI Assistant' };
      case '/insights':
        return { title: 'Insights & Analytics', breadcrumb: 'Workspace / Insights' };
      case '/devices':
        return { title: 'Devices & Connected Apps', breadcrumb: 'Workspace / Devices & Apps' };
      case '/settings':
        return { title: 'Workspace Settings', breadcrumb: 'Workspace / Settings' };
      default:
        return { title: 'TriggerX', breadcrumb: 'Workspace' };
    }
  };

  const { title, breadcrumb } = getPageInfo();

  return (
    <header className="h-16 px-4 sm:px-6 lg:px-8 border-b border-[#302A28] bg-[#0A0909]/80 backdrop-blur-xl flex items-center justify-between shrink-0 select-none z-30 relative">
      <div className="flex items-center gap-3">
        <button
          onClick={onOpenMobileSidebar}
          className="lg:hidden text-[#A49B97] hover:text-[#F5F0ED] p-1.5 rounded-lg hover:bg-[#191716] transition-colors"
          aria-label="Open navigation sidebar"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div>
          <div className="text-[10px] font-mono tracking-wider uppercase text-[#6A625E] hidden sm:block">
            {breadcrumb}
          </div>
          <h1 className="text-sm sm:text-base font-semibold text-[#F5F0ED] tracking-tight leading-tight">
            {title}
          </h1>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-2.5">
        {/* Simple / Advanced Experience Mode Toggle */}
        <div
          className="hidden sm:inline-flex items-center rounded-xl border border-[#302A28] bg-[#121111] p-0.5 text-[11px]"
          role="group"
          aria-label="Interface complexity mode"
          title="Switch between Simple Mode (guided) and Advanced Mode (full controls)"
        >
          <button
            type="button"
            onClick={() => void setUiMode('simple')}
            className={`px-2.5 py-1 rounded-lg font-medium transition-colors ${
              uiMode === 'simple'
                ? 'bg-[#EAB7A4] text-[#0A0909]'
                : 'text-[#A49B97] hover:text-[#F5F0ED]'
            }`}
          >
            Simple
          </button>
          <button
            type="button"
            onClick={() => void setUiMode('advanced')}
            className={`px-2.5 py-1 rounded-lg font-medium transition-colors ${
              uiMode === 'advanced'
                ? 'bg-[#EAB7A4] text-[#0A0909]'
                : 'text-[#A49B97] hover:text-[#F5F0ED]'
            }`}
          >
            Advanced
          </button>
        </div>

        {/* Help Drawer Trigger */}
        <button
          type="button"
          onClick={onOpenHelp}
          title="Quick Guide & Help"
          aria-label="Open Quick Guide and Help"
          className="text-[#A49B97] hover:text-[#F5F0ED] p-2 rounded-xl border border-transparent hover:border-[#302A28] hover:bg-[#191716] transition-colors"
        >
          <HelpCircle className="w-4 h-4" />
        </button>

        {/* Global Pause / Resume Control */}
        <button
          type="button"
          onClick={() => void toggleGlobalPause()}
          title={globalPaused ? 'Resume all automations' : 'Pause all automations'}
          className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-colors ${
            globalPaused
              ? 'bg-[#2C2012] border-[#5C411E] text-[#F2B66D] hover:bg-[#3A2A17]'
              : 'bg-[#121111] border-[#302A28] text-[#A49B97] hover:text-[#F5F0ED] hover:border-[#EAB7A4]/40'
          }`}
        >
          {globalPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
          <span>{globalPaused ? 'Paused · Resume' : 'Pause All'}</span>
        </button>

        {/* Emergency Stop Button */}
        <button
          type="button"
          onClick={() => void emergencyStop()}
          title="Emergency Stop: immediately pause triggers and cancel active workflows"
          className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[#4D2323] bg-[#241313] hover:bg-[#381B1B] text-xs font-semibold text-[#F28B8B] transition-colors"
        >
          <OctagonAlert className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">Emergency Stop</span>
        </button>

        <button
          onClick={onOpenSearch}
          className="hidden sm:flex items-center gap-3 px-3 py-1.5 rounded-xl border border-[#302A28] bg-[#121111] hover:border-[#EAB7A4]/40 text-xs text-[#A49B97] hover:text-[#F5F0ED] transition-all shadow-sm group"
        >
          <Search className="w-3.5 h-3.5 text-[#A49B97] group-hover:text-[#EAB7A4]" />
          <span className="hidden xl:inline">Search automations...</span>
          <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#191716] border border-[#302A28] text-[#A49B97] shadow-sm">
            ⌘K
          </kbd>
        </button>

        <button
          onClick={onOpenSearch}
          className="sm:hidden text-[#A49B97] hover:text-[#F5F0ED] p-2 rounded-lg hover:bg-[#191716] transition-colors"
          aria-label="Search"
        >
          <Search className="w-4 h-4" />
        </button>

        <div className="relative">
          <button
            onClick={() => setNotificationsOpen(!notificationsOpen)}
            className="relative text-[#A49B97] hover:text-[#F5F0ED] p-2 rounded-xl border border-transparent hover:border-[#302A28] hover:bg-[#191716] transition-colors"
            aria-label={`Notifications, ${unreadCount} unread`}
            aria-expanded={notificationsOpen}
          >
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="absolute top-1 right-1 min-w-4 h-4 px-1 rounded-full bg-[#EAB7A4] text-[#0A0909] text-[9px] font-bold flex items-center justify-center">
                {unreadCount}
              </span>
            )}
          </button>

          {notificationsOpen && (
            <div className="absolute right-0 top-11 z-50 w-[min(92vw,24rem)] rounded-2xl bg-[#191716] border border-[#302A28] shadow-modal overflow-hidden text-xs">
              <div className="px-4 py-3 border-b border-[#2A2422] bg-[#141211] space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="font-semibold text-[#F5F0ED]">Notifications</span>
                    <p className="text-[10px] text-[#A49B97] mt-0.5">
                      {unreadCount} unread
                    </p>
                  </div>
                  <button
                    onClick={() => setNotificationsOpen(false)}
                    className="text-[#A49B97] hover:text-[#F5F0ED] p-1"
                    aria-label="Close notifications"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => void markAllNotificationsRead()}
                    disabled={unreadCount === 0}
                    className="inline-flex items-center gap-1.5 text-[10px] font-medium text-[#EAB7A4] hover:text-[#F4C9B8] disabled:text-[#6A625E] disabled:cursor-not-allowed transition-colors"
                  >
                    <CheckCheck className="w-3 h-3" />
                    Mark all as read
                  </button>
                  <button
                    type="button"
                    onClick={() => void clearNotifications()}
                    disabled={notifications.length === 0}
                    className="inline-flex items-center gap-1.5 text-[10px] font-medium text-[#E06D6D] hover:text-[#F28B8B] disabled:text-[#6A625E] disabled:cursor-not-allowed transition-colors"
                  >
                    <Trash2 className="w-3 h-3" />
                    Clear all
                  </button>
                </div>

                <div className="flex items-center gap-1 overflow-x-auto pt-1">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'unread', label: 'Unread' },
                      { id: 'failures', label: 'Errors' },
                      { id: 'devices', label: 'Devices' },
                      { id: 'recommendations', label: 'AI' }
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setNotifFilter(tab.id)}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-medium transition-colors ${
                        notifFilter === tab.id
                          ? 'bg-[#EAB7A4] text-[#0A0909] font-semibold'
                          : 'bg-[#191716] text-[#A49B97] hover:text-[#F5F0ED]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="max-h-[60vh] overflow-y-auto divide-y divide-[#262220]">
                {isLoadingNotifications && notifications.length === 0 ? (
                  <p className="p-5 text-center text-[11px] text-[#A49B97]">Loading notifications...</p>
                ) : filteredNotifications.length === 0 ? (
                  <div className="p-6 text-center">
                    <Bell className="w-5 h-5 text-[#6A625E] mx-auto mb-2" />
                    <p className="text-xs font-medium text-[#F5F0ED]">
                      {notifications.length === 0 ? 'You’re all caught up' : 'No matching notifications'}
                    </p>
                    <p className="text-[11px] text-[#6A625E] mt-1">
                      {notifications.length === 0
                        ? 'Failures, device status changes, and new AI patterns appear here.'
                        : 'Try switching filter tabs above.'}
                    </p>
                  </div>
                ) : (
                  filteredNotifications.map((notification) => (
                    <div
                      key={notification.id}
                      className={`p-3 hover:bg-[#201C1A]/60 transition-colors ${
                        !notification.readAt ? 'bg-[#1F1A18]/50' : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          void markNotificationRead(notification.id);
                          if (notification.actionUrl) {
                            navigate(notification.actionUrl);
                            setNotificationsOpen(false);
                          }
                        }}
                        className="w-full text-left space-y-1"
                        aria-label={`Open notification: ${notification.title}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0">
                            {renderNotifIcon(notification.category, notification.severity)}
                            <span className={`font-semibold truncate ${notification.readAt ? 'text-[#A49B97]' : 'text-[#F5F0ED]'}`}>
                              {notification.title}
                            </span>
                          </div>
                          <span className="text-[10px] font-mono text-[#6A625E] shrink-0">
                            {formatRelativeTime(notification.createdAt)}
                          </span>
                        </div>
                        <p className={`text-[11px] line-clamp-2 pl-5 ${notification.readAt ? 'text-[#6A625E]' : 'text-[#A49B97]'}`}>
                          {notification.message}
                        </p>
                      </button>
                      <div className="flex items-center justify-between mt-2 pl-5">
                        {notification.readAt ? (
                          <span className="text-[10px] text-[#6A625E]">Read</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void markNotificationRead(notification.id)}
                            className="inline-flex items-center gap-1 text-[10px] text-[#EAB7A4] hover:text-[#F4C9B8]"
                          >
                            <Check className="w-3 h-3" />
                            Mark as read
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void deleteNotification(notification.id)}
                          className="inline-flex items-center gap-1 text-[10px] text-[#A49B97] hover:text-[#E06D6D]"
                          aria-label={`Delete notification: ${notification.title}`}
                        >
                          <Trash2 className="w-3 h-3" />
                          Dismiss
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="px-3 py-2 border-t border-[#2A2422] bg-[#141211] flex items-center justify-between">
                <span className="text-[10px] font-mono text-[#6A625E]">
                  {filteredNotifications.length} of {notifications.length} shown
                </span>
                <button
                  type="button"
                  onClick={() => {
                    navigate('/settings');
                    setNotificationsOpen(false);
                  }}
                  className="text-[10px] font-medium text-[#EAB7A4] hover:underline"
                >
                  Alert preferences
                </button>
              </div>
            </div>
          )}
        </div>

        <Button
          variant="primary"
          size="sm"
          onClick={() => openCreateModal()}
          icon={<Plus className="w-4 h-4 stroke-[2.5]" />}
          iconPosition="left"
          className="shadow-peach-glow-subtle font-semibold"
        >
          Create automation
        </Button>
      </div>
    </header>
  );
};
