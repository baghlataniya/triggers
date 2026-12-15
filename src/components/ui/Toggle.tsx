import React from 'react';
import { motion } from 'framer-motion';

interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label?: string;
  size?: 'sm' | 'md';
  id?: string;
}

export const Toggle: React.FC<ToggleProps> = ({
  checked,
  onChange,
  disabled = false,
  label,
  size = 'md',
  id
}) => {
  const isSm = size === 'sm';

  return (
    <label
      htmlFor={id}
      className={`inline-flex items-center gap-2.5 cursor-pointer select-none ${
        disabled ? 'opacity-40 cursor-not-allowed' : ''
      }`}
    >
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => !disabled && onChange(!checked)}
        className={`relative inline-flex shrink-0 rounded-full transition-colors duration-200 ease-in-out focus:outline-none focus:ring-1 focus:ring-accent-peach/50 ${
          isSm ? 'w-8 h-4.5 p-0.5' : 'w-10 h-5.5 p-0.5'
        } ${checked ? 'bg-[#EAB7A4]' : 'bg-[#2B2624] border border-[#3A3330]'}`}
      >
        <motion.span
          layout
          transition={{ type: 'spring', stiffness: 500, damping: 30 }}
          className={`inline-block rounded-full shadow-sm pointer-events-none ${
            isSm ? 'w-3.5 h-3.5' : 'w-4.5 h-4.5'
          } ${checked ? 'bg-[#0A0909] translate-x-4' : 'bg-[#A49B97] translate-x-0'}`}
        />
      </button>
      {label && <span className="text-xs text-[#F5F0ED]">{label}</span>}
    </label>
  );
};
