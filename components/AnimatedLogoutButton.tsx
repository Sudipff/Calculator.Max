'use client';

import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';

type AnimationPhase = 'idle' | 'running' | 'exiting' | 'closing';

export interface AnimatedLogoutButtonProps {
  onClick: () => void | Promise<void>;
  label?: string;
  size?: 'sm' | 'md';
  disabled?: boolean;
  className?: string;
  title?: string;
}

export default function AnimatedLogoutButton({
  onClick,
  label = 'Log Out',
  size = 'md',
  disabled = false,
  className = '',
  title = 'Log Out',
}: AnimatedLogoutButtonProps) {
  const [phase, setPhase] = useState<AnimationPhase>('idle');
  const [isHovered, setIsHovered] = useState(false);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((id) => window.clearTimeout(id));
      timersRef.current = [];
    };
  }, []);

  const handleClick = () => {
    if (disabled || phase !== 'idle') return;

    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];

    setPhase('running');

    const t1 = window.setTimeout(() => {
      setPhase('exiting');
    }, 320);

    const t2 = window.setTimeout(() => {
      setPhase('closing');
    }, 520);

    const t3 = window.setTimeout(() => {
      void onClick();
    }, 600);

    const t4 = window.setTimeout(() => {
      setPhase('idle');
    }, 950);

    timersRef.current = [t1, t2, t3, t4];
  };

  const isRunning = phase === 'running';
  const isExiting = phase === 'exiting';
  const isClosing = phase === 'closing';
  const isAnimating = phase !== 'idle';

  const sizeClasses =
    size === 'sm'
      ? 'h-[38px] px-3.5 gap-2.5 text-[13px] rounded-lg'
      : 'h-[44px] px-5 gap-3.5 text-sm rounded-[9px]';

  // Door swing angle (degrees around right hinge)
  const doorRotateY = isExiting
    ? 68
    : isRunning
      ? 58
      : isClosing
        ? 0
        : isHovered
          ? 36
          : 22;

  // Figure overall translation & tilt
  const figureAnimate = isExiting
    ? {
        x: 20,
        y: 9,
        rotate: 26,
        scale: 0.72,
        opacity: 0,
      }
    : isClosing
      ? {
          x: 20,
          y: 10,
          rotate: 26,
          scale: 0.68,
          opacity: 0,
        }
      : isRunning
        ? {
            x: [0, 5, 11, 15],
            y: [0, -1.6, 0.5, -1.2],
            rotate: [0, 8, 12, 16],
            scale: 1,
            opacity: 1,
          }
        : isHovered
          ? {
              x: 2,
              y: -0.6,
              rotate: 5,
              scale: 1,
              opacity: 1,
            }
          : {
              x: 0,
              y: 0,
              rotate: 0,
              scale: 1,
              opacity: 1,
            };

  const figureTransition = isRunning
    ? { duration: 0.32, ease: 'easeInOut' as const }
    : isExiting
      ? { duration: 0.22, ease: [0.4, 0, 0.2, 1] as const }
      : { duration: 0.2, ease: [0.22, 1, 0.36, 1] as const };

  // Articulated limb kinematics
  const frontArmRotate = isRunning
    ? [-68, 36, -68, 36]
    : isExiting
      ? -78
      : isHovered
        ? [-58, -36, -58]
        : -50;

  const backArmRotate = isRunning
    ? [54, -44, 54, -44]
    : isExiting
      ? 62
      : isHovered
        ? [48, 26, 48]
        : 42;

  const frontLegRotate = isRunning
    ? [-56, 40, -56, 40]
    : isExiting
      ? -44
      : isHovered
        ? [-44, -22, -44]
        : -36;

  const frontCalfRotate = isRunning
    ? [20, 62, 20, 62]
    : isExiting
      ? 52
      : isHovered
        ? [24, 38, 24]
        : 28;

  const backLegRotate = isRunning
    ? [48, -50, 48, -50]
    : isExiting
      ? 48
      : isHovered
        ? [40, 18, 40]
        : 34;

  const backCalfRotate = isRunning
    ? [50, 16, 50, 16]
    : isExiting
      ? 44
      : isHovered
        ? [42, 26, 42]
        : 36;

  const limbTransition = isRunning
    ? { duration: 0.32, ease: 'linear' as const }
    : isHovered && !isAnimating
      ? { duration: 0.7, repeat: Infinity, ease: 'easeInOut' as const }
      : { duration: 0.2, ease: 'easeOut' as const };

  return (
    <motion.button
      type="button"
      data-logout-btn="true"
      aria-label={label}
      title={title}
      disabled={disabled}
      onClick={handleClick}
      onHoverStart={() => setIsHovered(true)}
      onHoverEnd={() => setIsHovered(false)}
      whileTap={!disabled ? { scale: 0.97 } : undefined}
      className={`group relative inline-flex items-center justify-center font-semibold tracking-[0.01em] border shadow-sm select-none overflow-hidden cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${sizeClasses} ${className}`}
    >
      <motion.span
        animate={{
          x: isAnimating ? 3 : 0,
          opacity: isExiting || isClosing ? 0.75 : 1,
        }}
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        className="whitespace-nowrap leading-none"
      >
        {label}
      </motion.span>

      {/* Running Figure & 3D Swinging Doorway Scene */}
      <span
        aria-hidden="true"
        className={`relative shrink-0 overflow-hidden ${
          size === 'sm' ? 'w-[28px] h-[22px] scale-95' : 'w-[30px] h-[23px]'
        }`}
      >
        {/* 3D Doorway Frame & Swinging Door Leaf */}
        <span className="absolute right-0 top-[1px] w-[12px] h-[20px] [perspective:110px]">
          {/* Interior Doorway Recess */}
          <span className="logout-door-recess absolute inset-0 rounded-[2px] block" />

          {/* Swinging Door Panel */}
          <motion.span
            animate={{ rotateY: doorRotateY }}
            transition={{
              duration: isClosing ? 0.16 : 0.24,
              ease: [0.22, 1, 0.36, 1],
            }}
            className="logout-door-leaf absolute inset-0 rounded-[2px] origin-right block shadow-[inset_1px_0_0_rgba(255,255,255,0.22)]"
          >
            {/* Doorknob */}
            <span className="logout-door-knob absolute left-[2.5px] top-1/2 -translate-y-1/2 w-[2.5px] h-[2.5px] rounded-full block" />
          </motion.span>
        </span>

        {/* Articulated Running Figure */}
        <motion.span
          animate={figureAnimate}
          transition={figureTransition}
          className="absolute left-[1px] top-[2px] w-[15px] h-[19px] block pointer-events-none"
        >
          {/* Head */}
          <span className="logout-figure-front absolute left-[6.5px] top-[0.5px] w-[3.8px] h-[3.8px] rounded-full block" />

          {/* Back Arm */}
          <motion.span
            animate={{ rotate: backArmRotate }}
            transition={limbTransition}
            className="logout-figure-back absolute left-[5.8px] top-[5.2px] w-[2px] h-[4.6px] rounded-full origin-top block"
          >
            <span className="logout-figure-back absolute left-0 top-[3.4px] w-[1.8px] h-[3.4px] rounded-full origin-top -rotate-[34deg] block" />
          </motion.span>

          {/* Back Leg */}
          <motion.span
            animate={{ rotate: backLegRotate }}
            transition={limbTransition}
            className="logout-figure-back absolute left-[5.4px] top-[10.2px] w-[2.3px] h-[5px] rounded-full origin-top block"
          >
            <motion.span
              animate={{ rotate: backCalfRotate }}
              transition={limbTransition}
              className="logout-figure-back absolute left-0 top-[3.7px] w-[2px] h-[4.5px] rounded-full origin-top block"
            />
          </motion.span>

          {/* Torso */}
          <span className="logout-figure-front absolute left-[5.8px] top-[4.6px] w-[3px] h-[6.8px] rounded-full rotate-[14deg] block" />

          {/* Front Leg */}
          <motion.span
            animate={{ rotate: frontLegRotate }}
            transition={limbTransition}
            className="logout-figure-front absolute left-[6.3px] top-[10.2px] w-[2.3px] h-[5.1px] rounded-full origin-top block"
          >
            <motion.span
              animate={{ rotate: frontCalfRotate }}
              transition={limbTransition}
              className="logout-figure-front absolute left-0 top-[3.7px] w-[2px] h-[4.6px] rounded-full origin-top block"
            />
          </motion.span>

          {/* Front Arm */}
          <motion.span
            animate={{ rotate: frontArmRotate }}
            transition={limbTransition}
            className="logout-figure-front absolute left-[7.1px] top-[5.2px] w-[2px] h-[4.7px] rounded-full origin-top block"
          >
            <span className="logout-figure-front absolute left-0 top-[3.4px] w-[1.8px] h-[3.6px] rounded-full origin-top -rotate-[26deg] block" />
          </motion.span>
        </motion.span>
      </span>
    </motion.button>
  );
}
