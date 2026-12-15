import React from 'react';
import { motion } from 'framer-motion';
import { Sparkles, Shield, Cpu, Gauge } from 'lucide-react';

export const About: React.FC = () => {
  const pillars = [
    {
      icon: Cpu,
      title: 'Effortless Synthesis',
      description: 'Complex logic transformed into fluid, readable blocks that anyone on your team can understand and modify.'
    },
    {
      icon: Gauge,
      title: 'Sub-Millisecond Engine',
      description: 'Distributed edge triggers process events as they happen with zero queuing lag and guaranteed execution order.'
    },
    {
      icon: Shield,
      title: 'Enterprise Safeguards',
      description: 'Built-in retry loops, idempotent payloads, and exhaustive audit timelines keep your workflows rock solid.'
    }
  ];

  return (
    <section id="about" className="py-24 md:py-32 relative bg-pearl border-t border-silver-border overflow-hidden">
      {/* Subtle silver gradient background accents */}
      <div className="absolute top-1/2 right-0 -translate-y-1/2 w-96 h-96 bg-radial-glow blur-3xl opacity-50 pointer-events-none" />

      <div className="max-w-7xl mx-auto px-6 lg:px-12 relative z-10">
        <div className="max-w-3xl mx-auto text-center space-y-6 mb-16">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5 }}
            className="text-xs font-mono uppercase tracking-widest text-secondary-text"
          >
            Philosophy
          </motion.div>

          <motion.h2
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="text-3xl sm:text-5xl font-semibold tracking-tight text-primary-text leading-tight"
          >
            Technology should make life simpler.
          </motion.h2>

          <motion.p
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: 0.2 }}
            className="text-secondary-text text-base sm:text-lg leading-relaxed font-normal"
          >
            TriggerX was founded on a simple conviction: repetitive digital chores drain creative energy. We built a platform that quietly orchestrates your tools in the background so you and your team can focus on work that truly matters.
          </motion.p>
        </div>

        {/* Minimal 3-pillar composition */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-8">
          {pillars.map((pillar, idx) => {
            const Icon = pillar.icon;
            return (
              <motion.div
                key={pillar.title}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.5, delay: idx * 0.1 }}
                className="bg-white border border-silver-border rounded-2xl p-8 shadow-soft flex flex-col justify-between"
              >
                <div>
                  <div className="w-10 h-10 rounded-xl bg-soft-grey border border-silver-border flex items-center justify-center text-primary-text mb-6">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="text-base font-semibold text-primary-text mb-2 tracking-tight">
                    {pillar.title}
                  </h3>
                  <p className="text-secondary-text text-sm leading-relaxed">
                    {pillar.description}
                  </p>
                </div>
              </motion.div>
            );
          })}
        </div>

        {/* Stats Strip */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5, delay: 0.3 }}
          className="mt-12 bg-white/70 border border-silver-border rounded-2xl p-6 sm:p-8 grid grid-cols-2 md:grid-cols-4 gap-6 text-center divide-y md:divide-y-0 md:divide-x divide-silver-border"
        >
          <div className="pt-2 md:pt-0">
            <div className="text-2xl sm:text-3xl font-semibold text-primary-text">99.99%</div>
            <div className="text-xs text-secondary-text mt-1">Uptime reliability</div>
          </div>
          <div className="pt-4 md:pt-0">
            <div className="text-2xl sm:text-3xl font-semibold text-primary-text">&lt;15ms</div>
            <div className="text-xs text-secondary-text mt-1">Trigger response time</div>
          </div>
          <div className="pt-4 md:pt-0">
            <div className="text-2xl sm:text-3xl font-semibold text-primary-text">14M+</div>
            <div className="text-xs text-secondary-text mt-1">Automations processed</div>
          </div>
          <div className="pt-4 md:pt-0">
            <div className="text-2xl sm:text-3xl font-semibold text-primary-text">4.9 / 5</div>
            <div className="text-xs text-secondary-text mt-1">Customer satisfaction</div>
          </div>
        </motion.div>
      </div>
    </section>
  );
};
