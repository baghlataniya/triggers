import React, { useRef } from 'react';
import { motion, useMotionValue, useSpring, useTransform } from 'framer-motion';
import { Zap, Play, CheckCircle2, Clock, GitBranch, ArrowUpRight, ShieldCheck, Activity } from 'lucide-react';

export const FloatingPreview: React.FC = () => {
  const cardRef = useRef<HTMLDivElement>(null);

  // 3D tilt motion values
  const x = useMotionValue(0);
  const y = useMotionValue(0);

  const mouseXSpring = useSpring(x, { stiffness: 150, damping: 20 });
  const mouseYSpring = useSpring(y, { stiffness: 150, damping: 20 });

  const rotateX = useTransform(mouseYSpring, [-0.5, 0.5], ['6deg', '-6deg']);
  const rotateY = useTransform(mouseXSpring, [-0.5, 0.5], ['-6deg', '6deg']);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;

    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    const xPct = mouseX / width - 0.5;
    const yPct = mouseY / height - 0.5;

    x.set(xPct);
    y.set(yPct);
  };

  const handleMouseLeave = () => {
    x.set(0);
    y.set(0);
  };

  return (
    <div className="relative w-full max-w-4xl mx-auto perspective-1000 py-6">
      {/* Soft silver radial glow behind preview */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[120%] h-[120%] -z-10 pointer-events-none">
        <div className="w-full h-full rounded-full bg-radial-glow blur-2xl opacity-75" />
      </div>

      {/* Floating container */}
      <motion.div
        animate={{ y: [-5, 5, -5] }}
        transition={{ duration: 7, ease: 'easeInOut', repeat: Infinity }}
      >
        <motion.div
          ref={cardRef}
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
          style={{
            rotateX,
            rotateY,
            transformStyle: 'preserve-3d',
          }}
          className="relative bg-white/95 backdrop-blur-2xl border border-silver-border rounded-2xl shadow-2xl p-4 sm:p-7 overflow-hidden transition-shadow duration-300 hover:shadow-card-hover"
        >
          {/* Subtle light reflection overlay */}
          <div className="absolute inset-0 bg-gradient-to-tr from-transparent via-white/40 to-transparent pointer-events-none opacity-60" />

          {/* Window Chrome Header */}
          <div className="flex items-center justify-between pb-4 mb-5 border-b border-silver-border/70 text-xs text-secondary-text">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-neutral-300" />
              <span className="w-2.5 h-2.5 rounded-full bg-neutral-200" />
              <span className="w-2.5 h-2.5 rounded-full bg-neutral-200" />
              <span className="ml-2 font-medium text-primary-text hidden sm:inline">TriggerX Studio</span>
            </div>

            <div className="flex items-center gap-2 bg-soft-grey/80 px-3 py-1 rounded-full text-[11px] text-secondary-text border border-silver-border/50">
              <span className="w-1.5 h-1.5 rounded-full bg-neutral-800 animate-pulse" />
              <span>Workspace: Production Environment</span>
            </div>

            <div className="text-[11px] font-mono text-secondary-text hidden sm:block">
              v2.4.0 • Live
            </div>
          </div>

          {/* Quick Metrics Grid */}
          <div className="grid grid-cols-3 gap-3 sm:gap-4 mb-5">
            <div className="bg-pearl/70 border border-silver-border rounded-xl p-3 sm:p-4">
              <div className="text-[11px] text-secondary-text font-medium flex items-center justify-between">
                <span>Total Automations</span>
                <Zap className="w-3.5 h-3.5 text-secondary-text" />
              </div>
              <div className="text-xl sm:text-2xl font-semibold text-primary-text mt-1.5 tracking-tight">
                12
              </div>
              <div className="text-[10px] text-secondary-text mt-0.5 font-medium">
                All workflows synchronized
              </div>
            </div>

            <div className="bg-pearl/70 border border-silver-border rounded-xl p-3 sm:p-4">
              <div className="text-[11px] text-secondary-text font-medium flex items-center justify-between">
                <span>Active Automations</span>
                <CheckCircle2 className="w-3.5 h-3.5 text-primary-text" />
              </div>
              <div className="text-xl sm:text-2xl font-semibold text-primary-text mt-1.5 tracking-tight">
                8
              </div>
              <div className="text-[10px] text-primary-text mt-0.5 font-medium">
                66.7% operational rate
              </div>
            </div>

            <div className="bg-pearl/70 border border-silver-border rounded-xl p-3 sm:p-4">
              <div className="text-[11px] text-secondary-text font-medium flex items-center justify-between">
                <span>Tasks Executed</span>
                <Activity className="w-3.5 h-3.5 text-secondary-text" />
              </div>
              <div className="text-xl sm:text-2xl font-semibold text-primary-text mt-1.5 tracking-tight">
                142
              </div>
              <div className="text-[10px] text-secondary-text mt-0.5 font-medium">
                Today • 99.9% success
              </div>
            </div>
          </div>

          {/* Featured Workflow Simulation Card */}
          <div className="bg-pearl/40 border border-silver-border rounded-xl p-4 sm:p-5 mb-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3.5">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-primary-btn text-white flex items-center justify-center shrink-0">
                  <Play className="w-3.5 h-3.5 fill-white" />
                </div>
                <div>
                  <h4 className="text-xs sm:text-sm font-semibold text-primary-text">
                    Customer Feedback to Slack & Notion
                  </h4>
                  <p className="text-[11px] text-secondary-text hidden sm:block">
                    Auto-categorizes sentiment and alerts response teams
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium bg-white px-2.5 py-1 rounded-full border border-silver-border text-primary-text self-start sm:self-auto shadow-sm">
                <span className="w-1.5 h-1.5 rounded-full bg-neutral-900" />
                Active
              </span>
            </div>

            {/* Visual Workflow Steps */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2">
              <div className="bg-white border border-silver-border rounded-lg p-2.5">
                <div className="text-[10px] font-mono uppercase tracking-wider text-secondary-text">
                  01 Trigger
                </div>
                <div className="text-xs font-medium text-primary-text mt-1 flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-neutral-400" />
                  Form Webhook Received
                </div>
              </div>

              <div className="bg-white border border-silver-border rounded-lg p-2.5">
                <div className="text-[10px] font-mono uppercase tracking-wider text-secondary-text">
                  02 Condition
                </div>
                <div className="text-xs font-medium text-primary-text mt-1 flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-neutral-400" />
                  Rating ≤ 3 Stars
                </div>
              </div>

              <div className="bg-white border border-silver-border rounded-lg p-2.5">
                <div className="text-[10px] font-mono uppercase tracking-wider text-secondary-text">
                  03 Action
                </div>
                <div className="text-xs font-medium text-primary-text mt-1 flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-neutral-900" />
                  Dispatch Slack & Notion
                </div>
              </div>
            </div>
          </div>

          {/* Mini Activity Stream */}
          <div className="border-t border-silver-border/70 pt-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between text-xs gap-3">
            <div className="flex items-center gap-3">
              <span className="text-[11px] font-mono text-secondary-text flex items-center gap-1.5">
                <Clock className="w-3 h-3" />
                Last run: 2m ago
              </span>
              <span className="text-[11px] text-secondary-text flex items-center gap-1.5">
                <ShieldCheck className="w-3 h-3 text-primary-text" />
                Zero errors
              </span>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-primary-text font-medium">
              <span>View detailed telemetry</span>
              <ArrowUpRight className="w-3 h-3 text-secondary-text" />
            </div>
          </div>
        </motion.div>
      </motion.div>
    </div>
  );
};
