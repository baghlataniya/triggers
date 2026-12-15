import React, { useState } from 'react';
import { NavLink, Link, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Workflow,
  Activity,
  Bot,
  BarChart3,
  Settings,
  Zap,
  ChevronLeft,
  ChevronRight,
  MoreVertical,
  LogOut,
  MonitorSmartphone
} from 'lucide-react';
import { motion } from 'framer-motion';
import { useAuth } from '../../context/auth';
import { useAutomations } from '../../context/AutomationContext';

interface SidebarProps {
  onCloseMobile?: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  onCloseMobile,
  collapsed = false,
  onToggleCollapse
}) => {
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { showToast, onlineDevice, devices, globalPaused } = useAutomations();

  const handleLogout = async () => {
    setProfileMenuOpen(false);
    try {
      await logout();
    } catch {
      showToast('Sign-out could not be confirmed by the server. Your local session has been cleared.', 'error');
    } finally {
      navigate('/login', { replace: true });
    }
  };

  const initials = user?.fullName
    .split(/\s+/)
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase() || 'U';

  const navItems = [
    { label: 'Overview', path: '/', icon: LayoutDashboard, exact: true },
    { label: 'Automations', path: '/automations', icon: Workflow },
    { label: 'Activity', path: '/activity', icon: Activity },
    { label: 'AI Assistant', path: '/assistant', icon: Bot },
    { label: 'Insights', path: '/insights', icon: BarChart3 },
    { label: 'Devices & Apps', path: '/devices', icon: MonitorSmartphone },
    { label: 'Settings', path: '/settings', icon: Settings }
  ];

  const isAgentOnline = Boolean(onlineDevice);

  return (
    <aside
      className={`relative bg-[#0A0909] border-r border-[#302A28] flex flex-col justify-between h-full select-none shrink-0 transition-all duration-300 ${
        collapsed ? 'w-20' : 'w-64'
      }`}
    >
      <div>
        <div className={`p-5 border-b border-[#302A28] flex items-center ${collapsed ? 'justify-center' : 'justify-between'}`}>
          <Link
            to="/"
            onClick={onCloseMobile}
            className="flex items-center gap-3 group focus:outline-none"
            title="TriggerX Dashboard"
          >
            <div className="relative w-9 h-9 rounded-xl bg-[#191716] border border-[#3A3330] flex items-center justify-center shadow-soft group-hover:border-[#EAB7A4]/50 transition-colors">
              <Zap className="w-4 h-4 text-[#EAB7A4] fill-[#EAB7A4]/20 transition-transform group-hover:scale-110" />
              <div className="absolute inset-0 rounded-xl border border-dashed border-[#EAB7A4]/30 animate-spin [animation-duration:15s] pointer-events-none" />
            </div>

            {!collapsed && (
              <div>
                <div className="font-editorial-heading font-extrabold text-lg text-[#F5F0ED] tracking-tight leading-none flex items-center gap-1">
                  <span>Trigger</span>
                  <span className="text-[#EAB7A4]">X</span>
                </div>
                <div className="text-[9px] font-mono tracking-widest uppercase text-[#A49B97] mt-1 font-semibold">
                  INTELLIGENT AUTOMATION
                </div>
              </div>
            )}
          </Link>

          {onToggleCollapse && (
            <button
              onClick={onToggleCollapse}
              className={`hidden lg:flex text-[#6A625E] hover:text-[#F5F0ED] p-1 rounded-lg hover:bg-[#191716] transition-colors ${
                collapsed ? 'mt-2' : ''
              }`}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            </button>
          )}
        </div>

        <div className="p-3 space-y-1">
          {!collapsed && (
            <div className="px-3 py-2 text-[10px] font-mono uppercase tracking-widest text-[#6A625E]">
              Command Navigation
            </div>
          )}

          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.path}
                to={item.path}
                end={item.exact}
                onClick={onCloseMobile}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) =>
                  `group relative flex items-center ${
                    collapsed ? 'justify-center px-0 py-2.5' : 'justify-between px-3.5 py-2.5'
                  } rounded-xl text-xs font-medium transition-all ${
                    isActive
                      ? 'bg-[#EAB7A4]/10 text-[#F5F0ED] border border-[#EAB7A4]/30 shadow-sm font-semibold'
                      : 'text-[#A49B97] hover:text-[#F5F0ED] hover:bg-[#191716]/80 border border-transparent'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <div className="flex items-center gap-3">
                      <Icon
                        className={`w-4 h-4 shrink-0 transition-colors ${
                          isActive ? 'text-[#EAB7A4]' : 'text-[#A49B97] group-hover:text-[#F5F0ED]'
                        }`}
                        strokeWidth={1.75}
                      />
                      {!collapsed && <span>{item.label}</span>}
                    </div>

                    {!collapsed && isActive && (
                      <motion.div
                        layoutId="activeNavIndicator"
                        className="w-1.5 h-1.5 rounded-full bg-[#EAB7A4] shadow-[0_0_6px_#EAB7A4]"
                      />
                    )}
                  </>
                )}
              </NavLink>
            );
          })}
        </div>
      </div>

      <div className="p-3 border-t border-[#302A28] space-y-2 bg-[#0D0B0A]">
        {/* Real Desktop Agent Status Card */}
        {!collapsed ? (
          <Link
            to="/devices"
            onClick={onCloseMobile}
            className="p-2.5 rounded-xl bg-[#141211] border border-[#2B2523] hover:border-[#EAB7A4]/30 flex items-center justify-between transition-colors"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="relative flex h-2 w-2 shrink-0">
                {isAgentOnline && !globalPaused && (
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#5BA878] opacity-75" />
                )}
                <span
                  className={`relative inline-flex rounded-full h-2 w-2 ${
                    globalPaused ? 'bg-[#D99B43]' : isAgentOnline ? 'bg-[#5BA878]' : 'bg-[#6A625E]'
                  }`}
                />
              </span>
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-[#F5F0ED] truncate">
                  {globalPaused
                    ? 'Automations Paused'
                    : isAgentOnline
                      ? onlineDevice?.name || 'Desktop Agent Online'
                      : 'Desktop Agent Offline'}
                </div>
                <div className="text-[9px] font-mono text-[#6A625E] truncate">
                  {isAgentOnline
                    ? `${onlineDevice?.platform || 'os'} · ${
                        onlineDevice?.telemetry?.batteryPercent !== null && onlineDevice?.telemetry?.batteryPercent !== undefined
                          ? `${onlineDevice.telemetry.batteryPercent}%`
                          : 'Connected'
                      }`
                    : `${devices.length} registered device(s)`}
                </div>
              </div>
            </div>
            <span
              className={`text-[9px] font-mono px-1.5 py-0.5 rounded border shrink-0 ${
                isAgentOnline
                  ? 'text-[#5BA878] bg-[#162319] border-[#24422B]'
                  : 'text-[#A49B97] bg-[#191716] border-[#302A28]'
              }`}
            >
              {isAgentOnline ? `v${onlineDevice?.agentVersion || '1.0'}` : 'Pair'}
            </span>
          </Link>
        ) : (
          <Link
            to="/devices"
            className="flex justify-center py-2"
            title={isAgentOnline ? `Desktop Agent Online (${onlineDevice?.name})` : 'Desktop Agent Offline'}
          >
            <span className="relative flex h-2.5 w-2.5">
              <span className={`relative inline-flex rounded-full h-2.5 w-2.5 ${isAgentOnline ? 'bg-[#5BA878]' : 'bg-[#6A625E]'}`} />
            </span>
          </Link>
        )}

        {/* User Profile Card & Dropdown Menu */}
        <div className="relative">
          <button
            type="button"
            aria-expanded={profileMenuOpen}
            aria-label="Open account menu"
            onClick={() => setProfileMenuOpen(!profileMenuOpen)}
            className={`w-full flex items-center ${
              collapsed ? 'justify-center p-2' : 'justify-between p-2'
            } rounded-xl border border-[#2E2724] bg-[#141211] hover:bg-[#1E1A18] cursor-pointer transition-colors shadow-soft`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-[#EAB7A4] text-[#0A0909] flex items-center justify-center text-xs font-bold shrink-0">
                {initials}
              </div>
              {!collapsed && (
                <div className="overflow-hidden text-left">
                  <div className="text-xs font-semibold text-[#F5F0ED] truncate">
                    {user?.fullName || 'Account'}
                  </div>
                  <div className="text-[10px] text-[#A49B97] truncate">
                    {user?.email || 'Signed in'}
                  </div>
                </div>
              )}
            </div>

            {!collapsed && (
              <MoreVertical className="w-3.5 h-3.5 text-[#6A625E] shrink-0" />
            )}
          </button>

          {profileMenuOpen && (
            <div
              className={`absolute ${
                collapsed ? 'left-20 bottom-2' : 'left-0 right-0 bottom-14'
              } z-40 rounded-xl bg-[#191716] border border-[#302A28] p-1.5 shadow-modal text-xs space-y-0.5`}
            >
              <button
                onClick={() => {
                  navigate('/settings');
                  setProfileMenuOpen(false);
                  if (onCloseMobile) onCloseMobile();
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-[#F5F0ED] hover:bg-[#262220] transition-colors"
              >
                <Settings className="w-3.5 h-3.5 text-[#A49B97]" />
                <span>Workspace Settings</span>
              </button>

              <button
                onClick={() => {
                  navigate('/assistant');
                  setProfileMenuOpen(false);
                  if (onCloseMobile) onCloseMobile();
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-[#F5F0ED] hover:bg-[#262220] transition-colors"
              >
                <Bot className="w-3.5 h-3.5 text-[#EAB7A4]" />
                <span>AI Architect</span>
              </button>

              <div className="border-t border-[#2B2523] my-1" />

              <button
                onClick={handleLogout}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-[#F5F0ED] hover:bg-[#262220] transition-colors"
              >
                <LogOut className="w-3.5 h-3.5 text-[#EAB7A4]" />
                <span>Sign out</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
