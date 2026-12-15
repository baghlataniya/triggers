import React, { useCallback, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Zap,
  Play,
  MoreVertical,
  Pencil,
  Clock,
  Laptop,
  Battery,
  Wifi,
  Sliders,
  Trash2,
  Copy,
  ExternalLink,
  Plus,
  ArrowRight
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { Automation, TriggerCategory } from '../../types';
import { useAutomations } from '../../context/AutomationContext';
import { Toggle } from '../ui/Toggle';
import { Button } from '../ui/Button';
import { useDismissableMenu } from '../../hooks/useDismissableMenu';

export const AutomationList: React.FC = () => {
  const { automations, toggleAutomation, runAutomation, deleteAutomation, openCreateModal, openEditModal, isLoading } = useAutomations();
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const closeMenu = useCallback(() => setActiveMenuId(null), []);
  const menuRef = useDismissableMenu<HTMLDivElement>(activeMenuId !== null, closeMenu);
  const navigate = useNavigate();

  const getTriggerIcon = (type: TriggerCategory) => {
    switch (type) {
      case 'Time-based':
        return <Clock className="w-3.5 h-3.5 text-[#EAB7A4]" />;
      case 'Application opened':
        return <Laptop className="w-3.5 h-3.5 text-[#EAB7A4]" />;
      case 'Battery threshold':
        return <Battery className="w-3.5 h-3.5 text-[#EAB7A4]" />;
      case 'Network changed':
        return <Wifi className="w-3.5 h-3.5 text-[#EAB7A4]" />;
      case 'Manual trigger':
      default:
        return <Sliders className="w-3.5 h-3.5 text-[#EAB7A4]" />;
    }
  };

  const handleDuplicate = (aut: Automation) => {
    openCreateModal({
      name: `${aut.name} (Copy)`,
      description: aut.description,
      category: aut.category,
      triggerType: aut.triggerType,
      triggerConfig: aut.triggerConfig,
      actions: [...aut.actions],
      enabled: true
    });
    setActiveMenuId(null);
  };

  return (
    <div className="rounded-2xl bg-[#191716] border border-[#302A28] p-5 sm:p-6 shadow-card space-y-5">
      {/* Section Header */}
      <div className="flex items-center justify-between pb-2 border-b border-[#262220]">
        <div>
          <h3 className="text-base font-semibold text-[#F5F0ED] tracking-tight">
            Your automations
          </h3>
          <p className="text-xs text-[#A49B97] mt-0.5">
            Active workflows running in your local workspace daemon
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Link
            to="/automations"
            className="text-xs font-medium text-[#EAB7A4] hover:text-[#F4C9B8] inline-flex items-center gap-1 transition-colors"
          >
            <span>View all ({automations.length})</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
          <Button
            variant="secondary"
            size="xs"
            onClick={() => openCreateModal()}
            icon={<Plus className="w-3.5 h-3.5" />}
            iconPosition="left"
          >
            New
          </Button>
        </div>
      </div>

      {/* Sophisticated List Layout */}
      {isLoading && automations.length === 0 ? (
        <div className="py-12 text-center space-y-3">
          <div className="w-7 h-7 rounded-full border-2 border-[#EAB7A4] border-t-transparent animate-spin mx-auto" />
          <p className="text-xs text-[#A49B97]">Loading automations from MongoDB...</p>
        </div>
      ) : automations.length === 0 ? (
        <div className="py-10 px-4 text-center space-y-3 bg-[#141211] rounded-xl border border-[#262220]">
          <Zap className="w-6 h-6 text-[#EAB7A4] mx-auto opacity-70" />
          <div>
            <h4 className="text-xs font-semibold text-[#F5F0ED]">No automations configured</h4>
            <p className="text-[11px] text-[#A49B97] max-w-xs mx-auto mt-0.5">
              Your database has no workflows yet. Create a new automation or prompt the AI Assistant.
            </p>
          </div>
          <Button
            variant="primary"
            size="xs"
            onClick={() => openCreateModal()}
            className="shadow-peach-glow-subtle font-semibold"
          >
            Create first automation
          </Button>
        </div>
      ) : (
        <div className="divide-y divide-[#262220]">
        {automations.slice(0, 5).map((aut) => {
          const isMenuOpen = activeMenuId === aut.id;

          return (
            <motion.div
              key={aut.id}
              layout
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.98 }}
              className="py-4 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-4 group"
            >
              {/* Left Column: Icon + Name + Description + Metadata */}
              <div className="flex items-start gap-3.5 flex-1 min-w-0">
                {/* Trigger Icon Badge */}
                <div className="w-9 h-9 rounded-xl bg-[#221F1E] border border-[#302A28] flex items-center justify-center shrink-0 mt-0.5 group-hover:border-[#EAB7A4]/40 transition-colors">
                  {getTriggerIcon(aut.triggerType)}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <span className="font-semibold text-sm text-[#F5F0ED] tracking-tight group-hover:text-[#EAB7A4] transition-colors truncate">
                      {aut.name}
                    </span>
                    <span className="text-[10px] font-mono text-[#A49B97] px-2 py-0.5 rounded-full bg-[#121111] border border-[#2B2523]">
                      {aut.triggerType}
                    </span>
                    <span className="text-[10px] font-mono text-[#6A625E]">
                      {aut.actions.length} action{aut.actions.length > 1 ? 's' : ''}
                    </span>
                  </div>

                  <p className="text-xs text-[#A49B97] line-clamp-1 mb-2 font-normal">
                    {aut.description}
                  </p>

                  <div className="flex items-center gap-3 text-[11px] text-[#6A625E] font-mono">
                    <span>Last run: {aut.lastRun}</span>
                    <span>•</span>
                    <span>{aut.runsCount} runs</span>
                    <span>•</span>
                    <span className="text-[#5BA878]">{aut.successRate || 99}% success</span>
                  </div>
                </div>
              </div>

              {/* Right Column: Working Toggle & Actions Menu */}
              <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                {/* Run Immediate Execution Button */}
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => runAutomation(aut.id)}
                  icon={<Play className="w-3 h-3 text-[#EAB7A4]" />}
                  iconPosition="left"
                  title="Run now"
                >
                  Run
                </Button>

                {/* Working Toggle Switch */}
                <Toggle
                  checked={aut.status === 'active'}
                  onChange={() => toggleAutomation(aut.id)}
                  id={`toggle-${aut.id}`}
                  size="sm"
                />

                {/* Three-dot Context Menu */}
                <div ref={isMenuOpen ? menuRef : null} className="relative">
                  <button
                    onClick={() => setActiveMenuId((current) => current === aut.id ? null : aut.id)}
                    className="p-1.5 rounded-lg text-[#A49B97] hover:text-[#F5F0ED] hover:bg-[#221F1E] transition-colors"
                    aria-label="More actions"
                    aria-haspopup="menu"
                    aria-expanded={isMenuOpen}
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>

                  {isMenuOpen && (
                    <div role="menu" className="absolute right-0 top-8 z-30 w-44 rounded-xl bg-[#191716] border border-[#302A28] p-1.5 shadow-modal text-xs space-y-0.5">
                      <button
                        role="menuitem"
                        onClick={() => {
                          openEditModal(aut);
                          setActiveMenuId(null);
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-[#F5F0ED] hover:bg-[#262220] transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5 text-[#EAB7A4]" />
                        <span>Edit</span>
                      </button>

                      <button
                        role="menuitem"
                        onClick={() => {
                          runAutomation(aut.id);
                          setActiveMenuId(null);
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-[#F5F0ED] hover:bg-[#262220] transition-colors"
                      >
                        <Play className="w-3.5 h-3.5 text-[#EAB7A4]" />
                        <span>Run Now</span>
                      </button>

                      <button
                        role="menuitem"
                        onClick={() => handleDuplicate(aut)}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-[#F5F0ED] hover:bg-[#262220] transition-colors"
                      >
                        <Copy className="w-3.5 h-3.5 text-[#A49B97]" />
                        <span>Duplicate</span>
                      </button>

                      <button
                        role="menuitem"
                        onClick={() => {
                          navigate('/automations');
                          setActiveMenuId(null);
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-[#F5F0ED] hover:bg-[#262220] transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-[#A49B97]" />
                        <span>View Details</span>
                      </button>

                      <div className="border-t border-[#2B2523] my-1" />

                      <button
                        role="menuitem"
                        onClick={() => {
                          deleteAutomation(aut.id);
                          setActiveMenuId(null);
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-[#E06D6D] hover:bg-[#2C1818] transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>
    )}
    </div>
  );
};
