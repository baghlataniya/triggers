import React from 'react';
import { motion, HTMLMotionProps } from 'framer-motion';

interface ButtonProps extends HTMLMotionProps<'button'> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'outline' | 'danger';
  size?: 'xs' | 'sm' | 'md' | 'lg';
  children: React.ReactNode;
  icon?: React.ReactNode;
  iconPosition?: 'left' | 'right';
  className?: string;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  children,
  icon,
  iconPosition = 'left',
  className = '',
  disabled,
  ...props
}) => {
  const baseStyles = 'inline-flex items-center justify-center font-medium rounded-xl transition-all duration-200 focus:outline-none focus:ring-1 focus:ring-accent-peach/50 disabled:opacity-40 disabled:cursor-not-allowed select-none cursor-pointer';

  const sizeStyles = {
    xs: 'text-[11px] px-2.5 py-1 gap-1.5 rounded-lg',
    sm: 'text-xs px-3.5 py-1.5 gap-1.5 rounded-lg',
    md: 'text-xs sm:text-sm px-4 py-2 gap-2 rounded-xl',
    lg: 'text-sm px-5 py-2.5 gap-2.5 rounded-xl'
  };

  const variantStyles = {
    primary: 'bg-[#EAB7A4] text-[#0A0909] font-semibold hover:bg-[#F4C9B8] shadow-sm hover:shadow-peach-glow-subtle border border-[#EAB7A4]',
    secondary: 'bg-[#191716] text-[#F5F0ED] hover:bg-[#221F1E] border border-[#302A28] hover:border-[#423A37]',
    ghost: 'bg-transparent text-[#A49B97] hover:text-[#F5F0ED] hover:bg-[#191716] border border-transparent',
    outline: 'bg-transparent text-[#F5F0ED] border border-[#302A28] hover:border-[#EAB7A4]/40 hover:bg-[#191716]/60',
    danger: 'bg-[#261515] text-[#F87171] border border-[#442323] hover:bg-[#341B1B]'
  };

  return (
    <motion.button
      whileHover={!disabled ? { y: -1 } : undefined}
      whileTap={!disabled ? { scale: 0.98 } : undefined}
      transition={{ duration: 0.15, ease: 'easeOut' }}
      className={`${baseStyles} ${sizeStyles[size]} ${variantStyles[variant]} ${className}`}
      disabled={disabled}
      {...props}
    >
      {icon && iconPosition === 'left' && <span className="shrink-0">{icon}</span>}
      <span>{children}</span>
      {icon && iconPosition === 'right' && (
        <span className="shrink-0 transition-transform duration-200 group-hover:translate-x-0.5">
          {icon}
        </span>
      )}
    </motion.button>
  );
};
