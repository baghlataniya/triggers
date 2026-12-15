import React from 'react';

interface BadgeProps {
  children: React.ReactNode;
  variant?: 'neutral' | 'active' | 'paused' | 'peach' | 'warning' | 'error' | 'outline';
  size?: 'xs' | 'sm' | 'md';
  className?: string;
  dot?: boolean;
}

export const Badge: React.FC<BadgeProps> = ({
  children,
  variant = 'neutral',
  size = 'sm',
  className = '',
  dot = false
}) => {
  const baseStyles = 'inline-flex items-center gap-1.5 font-medium rounded-full transition-colors select-none';
  
  const sizeStyles = {
    xs: 'px-2 py-0.5 text-[10px] font-mono',
    sm: 'px-2.5 py-0.5 text-xs',
    md: 'px-3 py-1 text-xs'
  };

  const variantStyles = {
    neutral: 'bg-[#191716] text-[#A49B97] border border-[#302A28]',
    active: 'bg-[#132218] text-[#5BA878] border border-[#22442C]',
    paused: 'bg-[#191716] text-[#7E7470] border border-[#302A28]',
    peach: 'bg-[#251E1C] text-[#EAB7A4] border border-[#543D36]',
    warning: 'bg-[#261E14] text-[#D99B43] border border-[#4D3A20]',
    error: 'bg-[#291717] text-[#E06D6D] border border-[#522929]',
    outline: 'border border-[#302A28] text-[#A49B97] bg-transparent'
  };

  const dotColors = {
    neutral: 'bg-[#A49B97]',
    active: 'bg-[#5BA878]',
    paused: 'bg-[#7E7470]',
    peach: 'bg-[#EAB7A4]',
    warning: 'bg-[#D99B43]',
    error: 'bg-[#E06D6D]',
    outline: 'bg-[#A49B97]'
  };

  return (
    <span className={`${baseStyles} ${sizeStyles[size]} ${variantStyles[variant]} ${className}`}>
      {dot && (
        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColors[variant]} ${variant === 'active' ? 'animate-pulse' : ''}`} />
      )}
      {children}
    </span>
  );
};
