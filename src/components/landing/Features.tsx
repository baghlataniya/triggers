import React from 'react';
import { motion } from 'framer-motion';
import { 
  LayoutDashboard, 
  Workflow, 
  Bot, 
  LayoutTemplate, 
  Activity, 
  SlidersHorizontal,
  ArrowUpRight
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';

interface FeatureItem {
  icon: React.ElementType;
  title: string;
  description: string;
  link: string;
  tag: string;
}

export const Features: React.FC = () => {
  const navigate = useNavigate();

  const features: FeatureItem[] = [
    {
      icon: LayoutDashboard,
      title: 'Smart Dashboard',
      description: 'Unified command center giving you immediate visibility into all running triggers, health statistics, and system states.',
      link: '/app',
      tag: 'Overview'
    },
    {
      icon: Workflow,
      title: 'Workflow Automation',
      description: 'Effortlessly assemble multi-step automations connecting webhooks, schedules, and cloud applications without coding.',
      link: '/app/automations',
      tag: 'Core Engine'
    },
    {
      icon: Bot,
      title: 'AI Assistant',
      description: 'Formulate complex workflows naturally. Describe what you need in plain English and let the assistant generate the logic.',
      link: '/app/assistant',
      tag: 'Intelligent'
    },
    {
      icon: LayoutTemplate,
      title: 'Ready-to-Use Templates',
      description: 'Pre-configured architectural blueprints designed for marketing, devops, product operations, and finance teams.',
      link: '/app/templates',
      tag: 'Turnkey'
    },
    {
      icon: Activity,
      title: 'Activity Tracking',
      description: 'Millisecond-precision execution logs, status audits, payload inspection, and instant retry debugging capabilities.',
      link: '/app/activity',
      tag: 'Telemetry'
    },
    {
      icon: SlidersHorizontal,
      title: 'Simple Settings',
      description: 'Granular workspace permissions, secure API token provisioning, and notification preferences in a clean interface.',
      link: '/app/settings',
      tag: 'Control'
    }
  ];

  return (
    <section id="features" className="py-24 md:py-32 relative bg-pearl">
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
            Capabilities
          </motion.div>
          <motion.h2
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="text-3xl sm:text-4xl lg:text-5xl font-semibold tracking-tight text-primary-text"
          >
            Designed with purpose.{' '}
            <span className="text-secondary-text font-normal block sm:inline">
              Engineered for flow.
            </span>
          </motion.h2>
          <motion.p
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: 0.2 }}
            className="text-secondary-text text-base leading-relaxed"
          >
            Every feature in TriggerX is crafted to strip away cognitive overhead, so you can automate with absolute confidence.
          </motion.p>
        </div>

        {/* 6 Feature Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8">
          {features.map((feature, idx) => {
            const Icon = feature.icon;
            return (
              <motion.div
                key={feature.title}
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.5, delay: idx * 0.08 }}
                whileHover={{ y: -5 }}
                onClick={() => navigate(feature.link)}
                className="group relative bg-white border border-silver-border hover:border-neutral-400/80 rounded-2xl p-7 sm:p-8 cursor-pointer transition-all duration-300 shadow-soft hover:shadow-card-hover flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-6">
                    <div className="w-12 h-12 rounded-xl bg-soft-grey border border-silver-border/60 flex items-center justify-center text-primary-text transition-transform duration-300 group-hover:scale-110">
                      <Icon className="w-5 h-5 text-primary-text" />
                    </div>
                    <span className="text-[11px] font-mono font-medium text-secondary-text px-2.5 py-0.5 rounded-full bg-soft-grey border border-silver-border">
                      {feature.tag}
                    </span>
                  </div>

                  <h3 className="text-lg font-semibold text-primary-text mb-2.5 tracking-tight group-hover:text-black transition-colors">
                    {feature.title}
                  </h3>

                  <p className="text-secondary-text text-sm leading-relaxed">
                    {feature.description}
                  </p>
                </div>

                <div className="pt-6 mt-6 border-t border-silver-border/60 flex items-center justify-between text-xs font-medium text-secondary-text group-hover:text-primary-text transition-colors">
                  <span>Explore in app</span>
                  <ArrowUpRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
