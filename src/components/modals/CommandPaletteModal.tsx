import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search,
  Plus,
  Compass,
  Activity,
  Bot,
  Settings,
  Zap,
  ArrowRight,
  Play,
  Sliders,
  MonitorSmartphone
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAutomations } from '../../context/AutomationContext';

interface CommandPaletteModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({ isOpen, onClose }) => {
  const [query, setQuery] = useState('');
  const { automations, runAutomation, openCreateModal } = useAutomations();
  const navigate = useNavigate();

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onClose();
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const filteredAutomations = automations.filter(
    (a) =>
      a.name.toLowerCase().includes(query.toLowerCase()) ||
      a.description.toLowerCase().includes(query.toLowerCase()) ||
      a.triggerType.toLowerCase().includes(query.toLowerCase())
  );

  const navigationCommands = [
    { label: 'Overview Dashboard', path: '/', icon: Zap },
    { label: 'All Automations', path: '/automations', icon: Sliders },
    { label: 'Activity Logs', path: '/activity', icon: Activity },
    { label: 'AI Assistant', path: '/assistant', icon: Bot },
    { label: 'Insights & Analytics', path: '/insights', icon: Compass },
    { label: 'Devices & Apps', path: '/devices', icon: MonitorSmartphone },
    { label: 'Settings & Daemon Status', path: '/settings', icon: Settings },
  ].filter((nav) => nav.label.toLowerCase().includes(query.toLowerCase()));

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-20 px-4 bg-black/60 backdrop-blur-md"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: -10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: -10 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-[#191716] border border-[#302A28] rounded-2xl shadow-modal overflow-hidden flex flex-col"
      >
        {/* Search Input Bar */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[#302A28] bg-[#141211]">
          <Search className="w-4 h-4 text-[#EAB7A4] shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type a workflow name, command, or action..."
            className="flex-1 bg-transparent text-sm text-[#F5F0ED] placeholder:text-[#6A625E] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#221F1E] border border-[#302A28] text-[#A49B97] hover:text-[#F5F0ED] hover:border-[#EAB7A4]/40 transition-colors"
          >
            ESC
          </button>
        </div>

        {/* Results List */}
        <div className="max-h-80 overflow-y-auto p-2 divide-y divide-[#262220]/50 space-y-2">
          {/* Quick Create Action */}
          <div className="pb-1">
            <button
              onClick={() => {
                onClose();
                openCreateModal();
              }}
              className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-left hover:bg-[#251E1C] transition-colors group"
            >
              <div className="flex items-center gap-2.5">
                <div className="w-6 h-6 rounded-lg bg-[#EAB7A4] text-[#0A0909] flex items-center justify-center font-bold">
                  <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                </div>
                <span className="text-xs font-semibold text-[#F5F0ED] group-hover:text-[#EAB7A4]">
                  Create new automation
                </span>
              </div>
              <ArrowRight className="w-3.5 h-3.5 text-[#6A625E] group-hover:text-[#EAB7A4]" />
            </button>
          </div>

          {/* Automations Match */}
          {filteredAutomations.length > 0 && (
            <div className="pt-2">
              <div className="px-3 pb-1 text-[10px] font-mono uppercase tracking-wider text-[#6A625E]">
                Automations ({filteredAutomations.length})
              </div>
              {filteredAutomations.slice(0, 4).map((aut) => (
                <div
                  key={aut.id}
                  className="flex items-center justify-between px-3 py-2 rounded-xl hover:bg-[#221F1E] transition-colors group"
                >
                  <div
                    onClick={() => {
                      onClose();
                      navigate('/automations');
                    }}
                    className="flex-1 min-w-0 cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-[#F5F0ED] group-hover:text-[#EAB7A4] truncate">
                      {aut.name}
                    </div>
                    <div className="text-[11px] text-[#A49B97] truncate">
                      {aut.triggerType} · {aut.actions.length} action(s)
                    </div>
                  </div>

                  <button
                    onClick={() => {
                      runAutomation(aut.id);
                      onClose();
                    }}
                    className="text-[11px] px-2.5 py-1 rounded-lg bg-[#141211] hover:bg-[#2B2523] border border-[#302A28] text-[#EAB7A4] flex items-center gap-1 shrink-0"
                  >
                    <Play className="w-3 h-3" />
                    <span>Run</span>
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Quick Page Links */}
          {navigationCommands.length > 0 && (
            <div className="pt-2">
              <div className="px-3 pb-1 text-[10px] font-mono uppercase tracking-wider text-[#6A625E]">
                Quick Navigation
              </div>
              {navigationCommands.map((nav) => {
                const Icon = nav.icon;
                return (
                  <button
                    key={nav.path}
                    onClick={() => {
                      navigate(nav.path);
                      onClose();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-left hover:bg-[#221F1E] transition-colors group text-xs text-[#F5F0ED]"
                  >
                    <div className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4 text-[#A49B97] group-hover:text-[#EAB7A4]" />
                      <span>{nav.label}</span>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-[#6A625E] group-hover:text-[#F5F0ED]" />
                  </button>
                );
              })}
            </div>
          )}

          {filteredAutomations.length === 0 && navigationCommands.length === 0 && (
            <div className="py-8 text-center text-xs text-[#A49B97]">
              No workflows or actions match "{query}"
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
};
