import React from 'react';
import { motion } from 'framer-motion';
import { Plus, Compass, Activity, Sparkles, MonitorSmartphone } from 'lucide-react';
import { Button } from '../ui/Button';
import { GlassSpheresVisual } from './GlassSpheresVisual';
import { useAutomations } from '../../context/AutomationContext';
import { useAuth } from '../../context/auth';
import { EMPLOYEE_TEMPLATES } from '../../data/employeeTemplates';
import { useNavigate } from 'react-router-dom';

export const DashboardHero: React.FC = () => {
  const { openCreateModal, stats, onlineDevice, uiMode } = useAutomations();
  const { user } = useAuth();
  const navigate = useNavigate();

  const firstName = user?.fullName?.trim()?.split(/\s+/)?.[0] || '';
  const quickTemplates = EMPLOYEE_TEMPLATES.slice(0, 3);

  return (
    <div className="relative rounded-3xl bg-gradient-to-b from-[#161413] via-[#121111] to-[#0A0909] border border-[#302A28] overflow-hidden p-6 sm:p-8 lg:p-10 shadow-2xl">
      {/* Background Halftone & Glow */}
      <div className="absolute top-0 right-0 w-2/3 h-full bg-radial-peach-orb opacity-60 pointer-events-none" />
      <div className="absolute -top-24 -left-24 w-80 h-80 rounded-full bg-[#EAB7A4]/5 blur-[90px] pointer-events-none" />

      <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left Column: Editorial Headline & Actions */}
        <div className="lg:col-span-7 space-y-6">
          {/* Eyebrow and Live Status Pill */}
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#1F1C1B] border border-[#362F2C] text-[11px] font-mono tracking-wider uppercase text-[#EAB7A4]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#EAB7A4] animate-pulse" />
              {firstName ? `WELCOME BACK, ${firstName}` : 'YOUR AUTOMATION COMMAND CENTER'}
            </span>

            <div className="hidden sm:inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#141E17] border border-[#233C2A] text-[11px] font-mono text-[#5BA878]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#5BA878] animate-ping" />
              {stats.active} active workflows
            </div>

            <div
              className={`hidden md:inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-mono ${
                onlineDevice
                  ? 'bg-[#121C15] border-[#22442C] text-[#5BA878]'
                  : 'bg-[#1F1A14] border-[#4A3720] text-[#D99B43]'
              }`}
            >
              <MonitorSmartphone className="w-3 h-3" />
              {onlineDevice ? `PC online (${onlineDevice.name})` : 'Desktop agent offline'}
            </div>
          </div>

          {/* Main Editorial Heading */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: 'easeOut' }}
          >
            <h1 className="font-editorial-heading text-4xl sm:text-5xl lg:text-6xl font-extrabold text-[#F5F0ED] tracking-tight leading-[1.06]">
              Your workflow.<br />
              <span className="text-[#EAB7A4]">Already in motion.</span>
            </h1>
          </motion.div>

          {/* Supporting Text */}
          <p className="text-sm sm:text-base text-[#A49B97] max-w-xl font-normal leading-relaxed">
            Your AI workspace is ready. Monitor automations, discover patterns, and spend less time on repetitive work.
          </p>

          {/* Action CTAs */}
          <div className="flex flex-wrap items-center gap-3.5 pt-1">
            <Button
              variant="primary"
              size="md"
              onClick={() => openCreateModal()}
              icon={<Plus className="w-4 h-4 stroke-[2.5]" />}
              iconPosition="left"
              className="shadow-peach-glow-subtle"
            >
              Create automation
            </Button>

            <Button
              variant="secondary"
              size="md"
              onClick={() => navigate('/assistant')}
              icon={<Sparkles className="w-4 h-4 text-[#EAB7A4]" />}
              iconPosition="left"
            >
              Describe with AI
            </Button>

            <Button
              variant="secondary"
              size="md"
              onClick={() => navigate('/automations')}
              icon={<Compass className="w-4 h-4 text-[#A49B97]" />}
              iconPosition="left"
            >
              Explore workflows
            </Button>
          </div>

          {uiMode === 'simple' && (
            <div className="pt-1 space-y-2">
              <div className="text-[11px] font-medium text-[#A49B97]">
                Quick start from a common workday routine:
              </div>
              <div className="flex flex-wrap gap-2">
                {quickTemplates.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => openCreateModal(tpl.prefill)}
                    className="px-3 py-1.5 rounded-xl bg-[#191716] border border-[#302A28] hover:border-[#EAB7A4]/50 text-xs text-[#F5F0ED] transition-colors"
                  >
                    + {tpl.title}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Contextual Timestamp / Date Badge */}
          <div className="pt-2 flex items-center gap-3 text-xs text-[#6A625E] font-mono">
            <span>Live execution workspace</span>
            <span>•</span>
            <span className="flex items-center gap-1.5 text-[#A49B97]">
              <Activity className="w-3.5 h-3.5 text-[#5BA878]" />
              Execution records saved to MongoDB
            </span>
          </div>
        </div>

        {/* Right Column: Original Floating Glass Spheres Visual */}
        <div className="lg:col-span-5 relative flex items-center justify-center">
          <GlassSpheresVisual />
        </div>
      </div>
    </div>
  );
};
