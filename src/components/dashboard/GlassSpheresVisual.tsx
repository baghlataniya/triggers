import React, { useState, useEffect } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

export const GlassSpheresVisual: React.FC = () => {
  const shouldReduceMotion = useReducedMotion();
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });

  useEffect(() => {
    if (shouldReduceMotion) return;

    const handleMouseMove = (e: MouseEvent) => {
      const { innerWidth, innerHeight } = window;
      const x = (e.clientX / innerWidth - 0.5) * 20;
      const y = (e.clientY / innerHeight - 0.5) * 20;
      setMousePos({ x, y });
    };

    window.addEventListener('mousemove', handleMouseMove);
    return () => window.removeEventListener('mousemove', handleMouseMove);
  }, [shouldReduceMotion]);

  return (
    <div className="relative w-full h-[320px] sm:h-[360px] lg:h-[400px] flex items-center justify-center select-none overflow-hidden rounded-2xl">
      {/* Ambient Peach Glow & Radial Atmosphere */}
      <div className="absolute inset-0 bg-radial-peach-orb opacity-90 pointer-events-none" />
      <div className="absolute w-[280px] h-[280px] rounded-full bg-[#EAB7A4]/10 blur-[60px] pointer-events-none" />

      {/* Halftone grid texture backdrop */}
      <div className="absolute inset-4 rounded-xl bg-halftone-pattern opacity-40 pointer-events-none" />

      {/* SVG Thin Orbital Rings */}
      <svg
        className="absolute w-[340px] sm:w-[420px] h-[340px] sm:h-[420px] pointer-events-none opacity-40"
        viewBox="0 0 400 400"
        fill="none"
      >
        {/* Outer Orbit */}
        <ellipse
          cx="200"
          cy="200"
          rx="170"
          ry="90"
          transform="rotate(-25 200 200)"
          stroke="#EAB7A4"
          strokeWidth="0.8"
          strokeDasharray="4 6"
          className="opacity-60"
        />
        {/* Inner Orbit */}
        <ellipse
          cx="200"
          cy="200"
          rx="125"
          ry="65"
          transform="rotate(35 200 200)"
          stroke="#302A28"
          strokeWidth="1"
        />
        {/* Accent circle */}
        <circle
          cx="200"
          cy="200"
          r="150"
          stroke="rgba(234, 183, 164, 0.15)"
          strokeWidth="0.5"
        />
      </svg>

      {/* Animated Orbiting Micro-dot */}
      {!shouldReduceMotion && (
        <motion.div
          animate={{
            rotate: 360,
          }}
          transition={{
            duration: 24,
            repeat: Infinity,
            ease: "linear",
          }}
          className="absolute w-[320px] h-[320px] pointer-events-none"
        >
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-[#EAB7A4] shadow-[0_0_8px_#EAB7A4]" />
        </motion.div>
      )}

      {/* Parallax Container for Spheres Cluster */}
      <motion.div
        animate={
          shouldReduceMotion
            ? {}
            : {
                x: mousePos.x * 0.8,
                y: mousePos.y * 0.8,
              }
        }
        transition={{ type: 'spring', damping: 25, stiffness: 60 }}
        className="relative w-full h-full flex items-center justify-center"
      >
        {/* SPHERE 1: Central Liquid-Glass Hero Sphere */}
        <motion.div
          animate={
            shouldReduceMotion
              ? {}
              : {
                  y: [-10, 10, -10],
                  rotate: [-2, 2, -2],
                }
          }
          transition={{
            duration: 6,
            repeat: Infinity,
            ease: 'easeInOut',
          }}
          className="relative z-20 w-[160px] h-[160px] sm:w-[190px] sm:h-[190px] rounded-full sphere-glass flex items-center justify-center cursor-pointer group"
        >
          {/* Internal Refraction Highlight */}
          <div className="absolute top-4 left-6 w-16 h-8 rounded-full bg-gradient-to-b from-white/40 to-transparent blur-[3px] -rotate-35 pointer-events-none" />
          <div className="absolute bottom-4 right-6 w-12 h-6 rounded-full bg-gradient-to-t from-[#EAB7A4]/35 to-transparent blur-[2px] rotate-25 pointer-events-none" />

          {/* Minimal Central Core Dot */}
          <div className="w-4 h-4 rounded-full bg-[#EAB7A4]/30 border border-[#EAB7A4]/60 shadow-[0_0_12px_rgba(234,183,164,0.6)] flex items-center justify-center transition-transform duration-300 group-hover:scale-125">
            <div className="w-1.5 h-1.5 rounded-full bg-[#F5F0ED]" />
          </div>

          {/* Subtle curved rim highlight */}
          <div className="absolute inset-0 rounded-full border border-white/20 pointer-events-none" />
        </motion.div>

        {/* SPHERE 2: Chrome Reflective Sphere (Top-Right) */}
        <motion.div
          animate={
            shouldReduceMotion
              ? {}
              : {
                  y: [12, -12, 12],
                  x: [mousePos.x * 0.4, mousePos.x * 0.4 - 6, mousePos.x * 0.4],
                }
          }
          transition={{
            duration: 7.5,
            repeat: Infinity,
            ease: 'easeInOut',
          }}
          className="absolute z-10 top-10 sm:top-12 right-12 sm:right-16 w-[95px] h-[95px] sm:w-[115px] sm:h-[115px] rounded-full sphere-chrome"
        >
          <div className="absolute top-3 left-4 w-8 h-4 rounded-full bg-white/60 blur-[1px] -rotate-30" />
        </motion.div>

        {/* SPHERE 3: Liquid Warm Peach Orb (Bottom-Left) */}
        <motion.div
          animate={
            shouldReduceMotion
              ? {}
              : {
                  y: [-8, 8, -8],
                  x: [4, -4, 4],
                }
          }
          transition={{
            duration: 5.5,
            repeat: Infinity,
            ease: 'easeInOut',
          }}
          className="absolute z-30 bottom-10 sm:bottom-12 left-10 sm:left-14 w-[70px] h-[70px] sm:w-[84px] sm:h-[84px] rounded-full sphere-accent shadow-2xl"
        >
          <div className="absolute top-2 left-3 w-5 h-2.5 rounded-full bg-white/70 blur-[1px] -rotate-25" />
        </motion.div>

        {/* SPHERE 4: Tiny Glass Satellite (Top-Left) */}
        <motion.div
          animate={
            shouldReduceMotion
              ? {}
              : {
                  y: [6, -6, 6],
                }
          }
          transition={{
            duration: 4.5,
            repeat: Infinity,
            ease: 'easeInOut',
          }}
          className="absolute z-10 top-16 left-20 w-[42px] h-[42px] rounded-full sphere-glass opacity-90"
        >
          <div className="absolute top-1.5 left-2 w-3 h-1.5 rounded-full bg-white/50 blur-[0.5px]" />
        </motion.div>

        {/* SPHERE 5: Micro Orbiting Particle (Bottom-Right) */}
        <motion.div
          animate={
            shouldReduceMotion
              ? {}
              : {
                  y: [-5, 7, -5],
                  x: [-3, 3, -3],
                }
          }
          transition={{
            duration: 3.8,
            repeat: Infinity,
            ease: 'easeInOut',
          }}
          className="absolute z-20 bottom-14 right-20 w-[26px] h-[26px] rounded-full sphere-chrome opacity-95"
        />
      </motion.div>

      {/* Floating Status Tag Indicator */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.5, duration: 0.4 }}
        className="absolute bottom-3 right-4 z-40 px-3 py-1 rounded-full bg-[#121111]/90 border border-[#302A28] backdrop-blur-md flex items-center gap-2 text-[10px] font-mono text-[#A49B97] shadow-soft"
      >
        <span className="w-1.5 h-1.5 rounded-full bg-[#5BA878] animate-pulse" />
        <span>CONTEXT ENGINE ACTIVE</span>
      </motion.div>
    </div>
  );
};
