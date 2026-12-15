import React from 'react';
import { motion } from 'framer-motion';
import { LucideIcon, ArrowDownRight, ArrowUpRight } from 'lucide-react';

interface MetricCardProps {
  label: string;
  value: string | number;
  trend: string;
  trendPositive?: boolean;
  subtext?: string;
  icon: LucideIcon;
  delay?: number;
}

export const MetricCard: React.FC<MetricCardProps> = ({
  label,
  value,
  trend,
  trendPositive = true,
  subtext,
  icon: Icon,
  delay = 0,
}) => {
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay, ease: [0.16, 1, 0.3, 1] }}
      whileHover={{ y: -3 }}
      className="relative rounded-2xl bg-[#191716] border border-[#302A28] hover:border-[#EAB7A4]/35 p-5 sm:p-6 shadow-card hover:shadow-card-hover transition-all duration-200 group flex flex-col justify-between overflow-hidden"
    >
      {/* Top subtle highlight */}
      <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-[#EAB7A4]/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />

      <div>
        {/* Label and Icon Header */}
        <div className="flex items-center justify-between gap-3 mb-3">
          <span className="text-xs font-medium text-[#A49B97] tracking-tight">
            {label}
          </span>
          <div className="w-8 h-8 rounded-xl bg-[#221F1E] border border-[#362F2C] flex items-center justify-center text-[#EAB7A4] group-hover:border-[#EAB7A4]/40 transition-colors">
            <Icon className="w-4 h-4" />
          </div>
        </div>

        {/* Big Metric Value */}
        <div className="font-editorial-heading text-3xl sm:text-4xl font-bold text-[#F5F0ED] tracking-tight mb-2">
          {value}
        </div>
      </div>

      {/* Trend & Subtext Footer */}
      <div className="flex items-center justify-between pt-2 border-t border-[#26211F] text-xs">
        <span className={`inline-flex items-center gap-1 font-mono text-[11px] font-medium ${trendPositive ? 'text-[#5BA878]' : 'text-[#E06D6D]'}`}>
          {trendPositive ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
          {trend}
        </span>
        {subtext && (
          <span className="text-[11px] text-[#6A625E] truncate max-w-[140px]">
            {subtext}
          </span>
        )}
      </div>
    </motion.div>
  );
};
