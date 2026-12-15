import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Zap, Filter, ArrowRight, CheckCircle2, Play, ChevronRight } from 'lucide-react';
import { Button } from '../ui/Button';
import { useNavigate } from 'react-router-dom';

export const HowItWorks: React.FC = () => {
  const navigate = useNavigate();
  const [activeStep, setActiveStep] = useState<number>(0);

  const steps = [
    {
      num: '01',
      title: 'Trigger',
      subtitle: 'The Catalyst',
      description: 'An event starts your automation. Capture webhooks, monitor database changes, or trigger on strict cron schedules.',
      examples: ['Stripe payment created', 'GitHub PR opened', 'Form submitted', 'Cron 09:00 AM'],
      icon: Zap
    },
    {
      num: '02',
      title: 'Condition',
      subtitle: 'The Guardrails',
      description: 'Apply rules and intelligent criteria to ensure only relevant events pass forward. Filter by attributes or AI score.',
      examples: ['Amount > $500', 'Status == "urgent"', 'Tag contains "lead"', 'Sprint active'],
      icon: Filter
    },
    {
      num: '03',
      title: 'Action',
      subtitle: 'The Resolution',
      description: 'Execute your destination tasks automatically with sub-second latency across dozens of connected services.',
      examples: ['Send Slack message', 'Create Notion task', 'Trigger Webhook', 'Update CRM'],
      icon: Play
    }
  ];

  return (
    <section id="how-it-works" className="py-24 md:py-32 relative bg-pearl border-t border-silver-border">
      <div className="max-w-7xl mx-auto px-6 lg:px-12">
        {/* Section Header */}
        <div className="max-w-2xl mx-auto text-center space-y-4 mb-16 md:mb-20">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5 }}
            className="text-xs font-mono uppercase tracking-widest text-secondary-text"
          >
            Architecture
          </motion.div>
          <motion.h2
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="text-3xl sm:text-4xl lg:text-5xl font-semibold tracking-tight text-primary-text"
          >
            How it works.{' '}
            <span className="text-secondary-text font-normal block sm:inline">
              Three simple steps.
            </span>
          </motion.h2>
          <motion.p
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: 0.2 }}
            className="text-secondary-text text-base leading-relaxed"
          >
            Build resilient automations using our battle-tested pipeline structure: Trigger, Condition, and Action.
          </motion.p>
        </div>

        {/* Steps Grid with Animated Connecting Lines */}
        <div className="relative">
          {/* Desktop Connecting Line */}
          <div className="hidden lg:block absolute top-1/2 left-[15%] right-[15%] -translate-y-8 h-[2px] bg-silver-border -z-0">
            <motion.div
              initial={{ scaleX: 0 }}
              whileInView={{ scaleX: 1 }}
              viewport={{ once: true }}
              transition={{ duration: 1.2, ease: 'easeInOut' }}
              className="h-full bg-neutral-400 origin-left"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 relative z-10">
            {steps.map((step, idx) => {
              const Icon = step.icon;
              const isSelected = activeStep === idx;
              return (
                <motion.div
                  key={step.title}
                  initial={{ opacity: 0, y: 30 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.6, delay: idx * 0.2 }}
                  onClick={() => setActiveStep(idx)}
                  className={`bg-white rounded-2xl p-8 border transition-all duration-300 cursor-pointer shadow-soft hover:shadow-card-hover ${
                    isSelected
                      ? 'border-neutral-900 ring-1 ring-neutral-900/10'
                      : 'border-silver-border hover:border-neutral-400'
                  }`}
                >
                  <div className="flex items-center justify-between mb-6">
                    <span className="text-2xl font-mono font-semibold text-primary-text">
                      {step.num}
                    </span>
                    <div
                      className={`w-12 h-12 rounded-xl flex items-center justify-center transition-colors ${
                        isSelected
                          ? 'bg-primary-btn text-white'
                          : 'bg-soft-grey text-primary-text border border-silver-border'
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                  </div>

                  <div className="space-y-1 mb-3">
                    <div className="text-[11px] font-mono uppercase tracking-wider text-secondary-text">
                      {step.subtitle}
                    </div>
                    <h3 className="text-xl font-semibold text-primary-text tracking-tight">
                      {step.title}
                    </h3>
                  </div>

                  <p className="text-secondary-text text-sm leading-relaxed mb-6">
                    {step.description}
                  </p>

                  <div className="pt-4 border-t border-silver-border/60">
                    <div className="text-[11px] font-medium text-primary-text mb-2">
                      Examples:
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {step.examples.map((ex) => (
                        <span
                          key={ex}
                          className="text-[11px] px-2.5 py-1 rounded-md bg-soft-grey text-primary-text border border-silver-border/70"
                        >
                          {ex}
                        </span>
                      ))}
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>

        {/* Live Step Flow Demo Bar */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6, delay: 0.5 }}
          className="mt-12 bg-white border border-silver-border rounded-2xl p-6 sm:p-8 shadow-soft flex flex-col md:flex-row items-center justify-between gap-6"
        >
          <div className="flex items-center gap-3 w-full md:w-auto">
            <div className="w-10 h-10 rounded-xl bg-soft-grey border border-silver-border flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5 text-primary-text" />
            </div>
            <div>
              <div className="text-sm font-semibold text-primary-text">
                Ready to assemble your first workflow?
              </div>
              <div className="text-xs text-secondary-text">
                Use our guided step builder to launch in under 2 minutes.
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 w-full sm:w-auto">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate('/app/templates')}
              className="w-full sm:w-auto"
            >
              Browse Templates
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => navigate('/app')}
              icon={<ArrowRight className="w-3.5 h-3.5" />}
              iconPosition="right"
              className="w-full sm:w-auto"
            >
              Build Automation
            </Button>
          </div>
        </motion.div>
      </div>
    </section>
  );
};
