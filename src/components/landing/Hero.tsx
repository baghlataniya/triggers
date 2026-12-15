import React from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, Check, Sparkles } from 'lucide-react';
import { Button } from '../ui/Button';
import { FloatingPreview } from './FloatingPreview';

export const Hero: React.FC = () => {
  const navigate = useNavigate();

  const scrollToFeatures = () => {
    const el = document.getElementById('features');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const containerVariants: any = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: {
        staggerChildren: 0.15,
        delayChildren: 0.1,
      },
    },
  };

  const itemVariants: any = {
    hidden: { opacity: 0, y: 24 },
    visible: {
      opacity: 1,
      y: 0,
      transition: { duration: 0.7, ease: 'easeOut' },
    },
  };

  return (
    <section className="relative pt-32 pb-20 md:pt-40 md:pb-28 overflow-hidden">
      {/* Delicate background architectural grid lines */}
      <div className="absolute inset-0 bg-[linear-gradient(to_right,#E4E4E1_1px,transparent_1px),linear-gradient(to_bottom,#E4E4E1_1px,transparent_1px)] bg-[size:4rem_4rem] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)] opacity-35 pointer-events-none -z-10" />

      <div className="max-w-7xl mx-auto px-6 lg:px-12">
        <motion.div
          variants={containerVariants}
          initial="hidden"
          animate="visible"
          className="text-center max-w-3xl mx-auto space-y-6"
        >
          {/* Subtle announcement chip */}
          <motion.div variants={itemVariants} className="inline-flex items-center gap-2">
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium bg-white/90 border border-silver-border text-primary-text shadow-soft">
              <Sparkles className="w-3.5 h-3.5 text-secondary-text" />
              <span>Introducing TriggerX 2.4 — Intelligent Workflows</span>
            </span>
          </motion.div>

          {/* Headline */}
          <motion.h1
            variants={itemVariants}
            className="text-4xl sm:text-6xl lg:text-7xl font-semibold tracking-tight text-primary-text leading-[1.08]"
          >
            Your workflow.{' '}
            <span className="block text-secondary-text font-normal">
              Without the busywork.
            </span>
          </motion.h1>

          {/* Supporting text */}
          <motion.p
            variants={itemVariants}
            className="text-base sm:text-lg text-secondary-text leading-relaxed max-w-2xl mx-auto font-normal"
          >
            Create intelligent automations that connect your tools, routines and ideas — all in one beautifully simple workspace.
          </motion.p>

          {/* CTA Buttons */}
          <motion.div
            variants={itemVariants}
            className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3.5"
          >
            <Button
              variant="primary"
              size="lg"
              onClick={() => navigate('/app')}
              icon={<ArrowRight className="w-4 h-4" />}
              iconPosition="right"
              className="w-full sm:w-auto px-6 py-3 text-sm font-medium"
            >
              Get Started
            </Button>
            <Button
              variant="secondary"
              size="lg"
              onClick={scrollToFeatures}
              className="w-full sm:w-auto px-6 py-3 text-sm"
            >
              Explore Features
            </Button>
          </motion.div>

          {/* Three Concise Benefits */}
          <motion.div
            variants={itemVariants}
            className="pt-4 flex flex-wrap items-center justify-center gap-6 sm:gap-10 text-xs font-medium text-secondary-text"
          >
            <div className="flex items-center gap-2">
              <div className="w-4 h-4 rounded-full bg-neutral-200 flex items-center justify-center text-primary-text">
                <Check className="w-2.5 h-2.5 stroke-[3]" />
              </div>
              <span className="text-primary-text">Save hours</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-4 h-4 rounded-full bg-neutral-200 flex items-center justify-center text-primary-text">
                <Check className="w-2.5 h-2.5 stroke-[3]" />
              </div>
              <span className="text-primary-text">Stay focused</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-4 h-4 rounded-full bg-neutral-200 flex items-center justify-center text-primary-text">
                <Check className="w-2.5 h-2.5 stroke-[3]" />
              </div>
              <span className="text-primary-text">Work smarter</span>
            </div>
          </motion.div>
        </motion.div>

        {/* Floating Dashboard Preview */}
        <motion.div
          initial={{ opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, delay: 0.4, ease: [0.16, 1, 0.3, 1] }}
          className="mt-12 sm:mt-16"
        >
          <FloatingPreview />
        </motion.div>
      </div>
    </section>
  );
};
