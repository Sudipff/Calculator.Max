'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { motion } from 'motion/react';

type DeletePhase = 'idle' | 'deconstructing' | 'collapsing';

export interface AnimatedDeleteButtonProps {
  onConfirm: () => void | Promise<void>;
  label?: string;
  disabled?: boolean;
  isDeleting?: boolean;
  className?: string;
}

export default function AnimatedDeleteButton({
  onConfirm,
  label = 'Delete',
  disabled = false,
  isDeleting = false,
  className = '',
}: AnimatedDeleteButtonProps) {
  const [phase, setPhase] = useState<DeletePhase>('idle');
  const [isHovered, setIsHovered] = useState(false);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((id) => window.clearTimeout(id));
      timersRef.current = [];
    };
  }, []);

  const handleTrigger = () => {
    if (disabled || isDeleting || phase !== 'idle') return;

    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];

    setPhase('deconstructing');

    const t1 = window.setTimeout(() => {
      setPhase('collapsing');
    }, 360);

    const t2 = window.setTimeout(() => {
      void onConfirm();
    }, 620);

    const t3 = window.setTimeout(() => {
      setPhase('idle');
    }, 1500);

    timersRef.current = [t1, t2, t3];
  };

  const isDeconstructing = phase === 'deconstructing';
  const isCollapsing = phase === 'collapsing';
  const isActive = isHovered || isDeconstructing || isCollapsing || isDeleting;
  const characters = label.split('');

  return (
    <motion.button
      type="button"
      data-delete-btn="true"
      data-delete-active={isActive ? 'true' : 'false'}
      disabled={disabled || isDeleting}
      onClick={handleTrigger}
      onHoverStart={() => setIsHovered(true)}
      onHoverEnd={() => setIsHovered(false)}
      whileTap={!disabled && !isDeleting && phase === 'idle' ? { scale: 0.96 } : undefined}
      animate={
        isCollapsing
          ? {
              scaleX: 0.72,
              scaleY: 0.84,
              opacity: 0.14,
              y: 2,
            }
          : {
              scaleX: 1,
              scaleY: 1,
              opacity: 1,
              y: 0,
            }
      }
      transition={{
        duration: isCollapsing ? 0.25 : 0.2,
        ease: [0.22, 1, 0.36, 1],
      }}
      className={`relative inline-flex items-center justify-center gap-2.5 h-[42px] min-w-[126px] px-5 rounded-full text-white font-bold text-sm tracking-[0.01em] select-none overflow-hidden cursor-pointer disabled:cursor-not-allowed ${className}`}
    >
      {/* Subtle top glossy highlight inside the 3D pill */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-3 top-0.5 h-[40%] rounded-full bg-gradient-to-b from-white/22 to-transparent"
      />

      {isDeleting && phase === 'idle' ? (
        <span className="relative z-10 inline-flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Deleting...</span>
        </span>
      ) : (
        <span className="relative z-10 inline-flex items-center justify-center gap-2.5">
          {/* Articulated Trash Can Icon (Lid flips open to swallow deconstructing letters) */}
          <motion.span
            aria-hidden="true"
            animate={
              isDeconstructing
                ? { rotate: 14, scale: 1.12, x: 4 }
                : isCollapsing
                  ? { rotate: 0, scaleY: [1, 0.78, 1.1, 1], x: 2 }
                  : isHovered
                    ? { rotate: 7, scale: 1.05, x: 0 }
                    : { rotate: 0, scale: 1, x: 0 }
            }
            transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
            className="relative w-[17px] h-[20px] shrink-0 block"
          >
            {/* Swinging Lid + Handle */}
            <motion.span
              animate={
                isDeconstructing
                  ? { rotate: -62, y: -3.5, x: -2 }
                  : isCollapsing
                    ? { rotate: 0, y: 0, x: 0 }
                    : isHovered
                      ? { rotate: -34, y: -2, x: -1 }
                      : { rotate: 0, y: 0, x: 0 }
              }
              transition={{
                type: 'spring',
                stiffness: 420,
                damping: 22,
              }}
              className="absolute top-[2px] left-0 right-0 h-[4px] origin-left block"
            >
              {/* Top Lid Handle */}
              <span className="absolute left-1/2 -translate-x-1/2 -top-[2.5px] w-[6px] h-[3px] rounded-t-[2px] border-[1.7px] border-b-0 border-white block" />
              {/* Lid Rim Bar */}
              <span className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full bg-white block" />
            </motion.span>

            {/* Tapered Open Trash Bin Body */}
            <span className="absolute bottom-[1px] left-[2px] right-[2px] h-[13px] rounded-b-[4px] rounded-t-[1px] border-[1.8px] border-white flex items-center justify-center gap-[2.5px] pt-[1px]">
              <span className="w-[1.5px] h-[6.5px] rounded-full bg-white/85 block" />
              <span className="w-[1.5px] h-[6.5px] rounded-full bg-white/85 block" />
            </span>

            {/* Shredded paper particles dropping into the open bin */}
            {isDeconstructing && (
              <>
                <motion.span
                  initial={{ opacity: 0, x: 16, y: -4, scale: 1, rotate: 0 }}
                  animate={{ opacity: [0, 1, 1, 0], x: 5, y: 8, scale: 0.3, rotate: -90 }}
                  transition={{ duration: 0.32, ease: 'easeIn' }}
                  className="absolute top-0 left-0 w-[3.5px] h-[3.5px] rounded-[1px] bg-white block"
                />
                <motion.span
                  initial={{ opacity: 0, x: 24, y: -6, scale: 1, rotate: 15 }}
                  animate={{ opacity: [0, 1, 1, 0], x: 7, y: 9, scale: 0.25, rotate: -135 }}
                  transition={{ duration: 0.34, delay: 0.05, ease: 'easeIn' }}
                  className="absolute top-0 left-0 w-[3px] h-[3px] rounded-full bg-white/90 block"
                />
              </>
            )}
          </motion.span>

          {/* Physically Deconstructing "Delete" Text */}
          <span className="relative inline-flex items-center leading-none">
            {characters.map((char, index) => (
              <motion.span
                key={`${char}-${index}`}
                animate={
                  isDeconstructing || isCollapsing
                    ? {
                        x: -(18 + index * 6.5),
                        y: [0, -9 - (index % 3) * 2.5, 6],
                        rotate: -(28 + index * 14),
                        scale: 0.15,
                        opacity: 0,
                      }
                    : {
                        x: 0,
                        y: 0,
                        rotate: 0,
                        scale: 1,
                        opacity: 1,
                      }
                }
                transition={{
                  duration: isDeconstructing ? 0.32 : 0.18,
                  delay: isDeconstructing ? index * 0.022 : 0,
                  ease: [0.4, 0, 0.2, 1],
                }}
                className="inline-block whitespace-pre"
              >
                {char}
              </motion.span>
            ))}
          </span>
        </span>
      )}
    </motion.button>
  );
}
