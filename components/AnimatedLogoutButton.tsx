'use client';

import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';

type AnimationPhase = 'idle' | 'entering' | 'dropping' | 'closing';

export interface AnimatedLogoutButtonProps {
  onClick: () => void | Promise<void>;
  label?: string;
  size?: 'sm' | 'md';
  disabled?: boolean;
  className?: string;
  title?: string;
  animateOnClick?: boolean;
}

export default function AnimatedLogoutButton({
  onClick,
  label = 'Log Out',
  size = 'md',
  disabled = false,
  className = '',
  title,
  animateOnClick = true,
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

    if (!animateOnClick) {
      void onClick();
      return;
    }

    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];

    // Phase 1 (0–320ms): Door opens wide and figure sprints into doorway threshold
    setPhase('entering');

    // Phase 2 (320–560ms): Figure steps inside behind door leaf and drops downward with gravity
    const t1 = window.setTimeout(() => {
      setPhase('dropping');
    }, 320);

    // Phase 3 (560–760ms): Door leaf sweeps closed in front of the dropped figure
    const t2 = window.setTimeout(() => {
      setPhase('closing');
    }, 560);

    // Phase 4 (760ms): Execute logout confirmation callback
    const t3 = window.setTimeout(() => {
      void onClick();
    }, 760);

    const t4 = window.setTimeout(() => {
      setPhase('idle');
    }, 1150);

    timersRef.current = [t1, t2, t3, t4];
  };

  const isEntering = phase === 'entering';
  const isDropping = phase === 'dropping';
  const isClosing = phase === 'closing';
  const isAnimating = phase !== 'idle';

  const sizeClasses =
    size === 'sm'
      ? 'h-[38px] px-3.5 gap-2.5 text-[13px] rounded-lg'
      : 'h-[44px] px-5 gap-3.5 text-sm rounded-[9px]';

  // Door swing angle (degrees around right hinge)
  const doorRotateY = isEntering
    ? 64
    : isDropping
      ? 52
      : isClosing
        ? 0
        : isHovered
          ? 36
          : 22;

  // Figure motion: runs into doorway (x -> 16), then tips & drops straight down behind the door leaf
  const figureAnimate = isDropping
    ? {
        x: [16, 17.5, 18.5],
        y: [-0.5, 8, 25],
        rotate: [14, 34, 58],
        scale: [0.95, 0.88, 0.78],
        opacity: [1, 0.95, 0],
      }
    : isClosing
      ? {
          x: 18.5,
          y: 26,
          rotate: 58,
          scale: 0.75,
          opacity: 0,
        }
      : isEntering
        ? {
            x: [0, 5.5, 11.5, 16],
            y: [0, -1.8, 0.4, -0.5],
            rotate: [0, 8, 12, 14],
            scale: [1, 1, 0.98, 0.95],
            opacity: 1,
          }
        : isHovered
          ? {
              x: 2.5,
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

  const figureTransition = isEntering
    ? { duration: 0.32, ease: 'easeInOut' as const }
    : isDropping
      ? { duration: 0.24, ease: [0.55, 0.05, 0.85, 0.25] as const }
      : { duration: 0.2, ease: [0.22, 1, 0.36, 1] as const };

  // Articulated limb kinematics
  const frontArmRotate = isEntering
    ? [-68, 36, -68, 28]
    : isDropping
      ? -132
      : isHovered
        ? [-58, -36, -58]
        : -50;

  const backArmRotate = isEntering
    ? [54, -44, 54, -36]
    : isDropping
      ? -115
      : isHovered
        ? [48, 26, 48]
        : 42;

  const frontLegRotate = isEntering
    ? [-56, 40, -56, 32]
    : isDropping
      ? -28
      : isHovered
        ? [-44, -22, -44]
        : -36;

  const frontCalfRotate = isEntering
    ? [20, 62, 20, 56]
    : isDropping
      ? 68
      : isHovered
        ? [24, 38, 24]
        : 28;

  const backLegRotate = isEntering
    ? [48, -50, 48, -42]
    : isDropping
      ? 34
      : isHovered
        ? [40, 18, 40]
        : 34;

  const backCalfRotate = isEntering
    ? [50, 16, 50, 24]
    : isDropping
      ? 58
      : isHovered
        ? [42, 26, 42]
        : 36;

  const limbTransition = isEntering
    ? { duration: 0.32, ease: 'linear' as const }
    : isDropping
      ? { duration: 0.22, ease: 'easeIn' as const }
      : isHovered && !isAnimating
        ? { duration: 0.7, repeat: Infinity, ease: 'easeInOut' as const }
        : { duration: 0.2, ease: 'easeOut' as const };

  return (
    <motion.button
      type="button"
      data-logout-btn="true"
      aria-label={label}
      title={title ?? label}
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
          opacity: isDropping || isClosing ? 0.78 : 1,
        }}
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        className="whitespace-nowrap leading-none"
      >
        {label}
      </motion.span>

      {/* Running Figure & 3-Layer Depth-Stacked Doorway Scene */}
      <span
        aria-hidden="true"
        className={`relative shrink-0 overflow-hidden ${
          size === 'sm' ? 'w-[30px] h-[22px] scale-95' : 'w-[32px] h-[24px]'
        }`}
      >
        {/* LAYER 1 (z-0): Interior Doorway Recess behind the figure */}
        <span className="logout-door-recess absolute right-0 top-[1px] z-0 w-[13px] h-[21px] rounded-[2px] block" />

        {/* LAYER 2 (z-10): Articulated Figure that runs into recess and drops down behind the door */}
        <motion.span
          animate={figureAnimate}
          transition={figureTransition}
          className="absolute left-[1px] top-[2px] z-10 w-[15px] h-[19px] block pointer-events-none"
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

        {/* LAYER 3 (z-20): 3D Swinging Door Leaf IN FRONT of the dropping figure */}
        <span className="pointer-events-none absolute right-0 top-[1px] z-20 w-[13px] h-[21px] [perspective:110px]">
          <motion.span
            animate={{ rotateY: doorRotateY }}
            transition={{
              duration: isClosing ? 0.18 : 0.24,
              ease: [0.22, 1, 0.36, 1],
            }}
            className="logout-door-leaf absolute inset-0 rounded-[2px] origin-right block shadow-[inset_1px_0_0_rgba(255,255,255,0.25)]"
          >
            {/* Doorknob */}
            <span className="logout-door-knob absolute left-[2.5px] top-1/2 -translate-y-1/2 w-[2.5px] h-[2.5px] rounded-full block" />
          </motion.span>
        </span>
      </span>
    </motion.button>
  );
}
