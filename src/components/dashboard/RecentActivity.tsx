import React from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, AlertTriangle, AlertCircle, Clock, ArrowRight, ExternalLink } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ActivityEvent } from '../../types';
import { useAutomations } from '../../context/AutomationContext';

export const RecentActivity: React.FC = () => {
  const { activities, openActivityModal } = useAutomations();

  const getStatusIcon = (status: ActivityEvent['status']) => {
    switch (status) {
      case 'success':
        return <CheckCircle2 className="w-4 h-4 text-[#5BA878]" />;
      case 'warning':
        return <AlertTriangle className="w-4 h-4 text-[#D99B43]" />;
      case 'error':
        return <AlertCircle className="w-4 h-4 text-[#E06D6D]" />;
      case 'queued':
      default:
        return <Clock className="w-4 h-4 text-[#A49B97]" />;
    }
  };

  const getStatusBadge = (status: ActivityEvent['status']) => {
    switch (status) {
      case 'success':
        return 'text-[#5BA878] bg-[#122217] border-[#22442C]';
      case 'warning':
        return 'text-[#D99B43] bg-[#221A11] border-[#44331C]';
      case 'error':
        return 'text-[#E06D6D] bg-[#241515] border-[#462323]';
      default:
        return 'text-[#A49B97] bg-[#191716] border-[#302A28]';
    }
  };

  return (
    <div className="rounded-2xl bg-[#191716] border border-[#302A28] p-5 sm:p-6 shadow-card space-y-4 flex flex-col justify-between h-full">
      <div>
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-[#262220]">
          <div>
            <h3 className="text-base font-semibold text-[#F5F0ED] tracking-tight">
              Recent activity
            </h3>
            <p className="text-xs text-[#A49B97] mt-0.5">
              Persisted automation executions & events
            </p>
          </div>
          <Link
            to="/activity"
            className="text-xs font-medium text-[#EAB7A4] hover:text-[#F4C9B8] inline-flex items-center gap-1 transition-colors"
          >
            <span>Activity log</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {/* Timeline list */}
        {activities.length === 0 ? (
          <div className="py-8 text-center space-y-2">
            <Clock className="w-5 h-5 text-[#6A625E] mx-auto" />
            <p className="text-xs text-[#A49B97]">No execution logs yet</p>
            <p className="text-[11px] text-[#6A625E]">Runs triggered manually or automatically will appear here</p>
          </div>
        ) : (
          <div className="pt-2 divide-y divide-[#262220]">
            {activities.slice(0, 5).map((act) => (
              <motion.div
                key={act.id}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                onClick={() => openActivityModal(act)}
                className="py-3 first:pt-1 last:pb-1 flex items-start gap-3 cursor-pointer group hover:bg-[#201C1A]/50 px-2 -mx-2 rounded-xl transition-colors"
              >
                {/* Status Icon */}
                <div className="mt-0.5 shrink-0">
                  {getStatusIcon(act.status)}
                </div>

                {/* Content */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 mb-0.5">
                    <span className="font-semibold text-xs text-[#F5F0ED] group-hover:text-[#EAB7A4] transition-colors truncate">
                      {act.automationName}
                    </span>
                    <span className="text-[10px] font-mono text-[#6A625E] shrink-0">
                      {act.timestamp}
                    </span>
                  </div>

                  <p className="text-[11px] text-[#A49B97] line-clamp-2 leading-relaxed">
                    {act.details}
                  </p>

                  <div className="flex items-center gap-2 mt-1.5">
                    <span className={`text-[9px] font-mono uppercase px-1.5 py-0.2 rounded border ${getStatusBadge(act.status)}`}>
                      {act.status}
                    </span>
                    <span className="text-[10px] font-mono text-[#6A625E]">
                      {act.duration}
                    </span>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        )}
      </div>

      {/* Footer link to full audit log */}
      <div className="pt-3 border-t border-[#262220] flex items-center justify-between text-xs text-[#A49B97]">
        <span className="font-mono text-[11px] text-[#6A625E]">5 of {activities.length} events</span>
        <button
          onClick={() => activities[0] && openActivityModal(activities[0])}
          className="text-xs text-[#EAB7A4] hover:underline flex items-center gap-1"
        >
          <span>View latest trace</span>
          <ExternalLink className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};
