import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import { LuCircleDotDashed } from 'react-icons/lu';
import { FaArrowRotateRight } from 'react-icons/fa6';
import { TbAlertOctagonFilled } from 'react-icons/tb';
import { cn } from '../../lib/utils';

interface InlineFeedbackProps {
  errorMessage?: string;
  loadingMessage?: string;
  onRetry?: () => void;
  status?: 'error' | 'loading';
}

export const FeedbackAction: React.FC<InlineFeedbackProps> = ({
  errorMessage = 'Sync Failed',
  loadingMessage = 'Syncing',
  onRetry,
  status = 'error'
}) => {
  const handleRetry = () => {
    onRetry?.();
  };

  return (
    <div className="flex w-full max-w-full min-w-0 items-center justify-center gap-2.5">
      <MotionConfig
        transition={{ type: 'spring', bounce: 0.25, duration: 0.6 }}
      >
        <motion.div
          layout
          initial={false}
          className={cn(
            'relative z-20 flex min-w-0 flex-1 items-center justify-center overflow-hidden border px-3.5 py-2.5',
            status === 'error'
              ? 'border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-neutral-900'
              : 'border-neutral-200 bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900',
          )}
          style={{
            borderRadius: 20,
          }}
        >
          <motion.div
            initial={{ opacity: 0, filter: 'blur(8px)' }}
            animate={{ opacity: 1, filter: 'blur(0px)' }}
            exit={{ opacity: 0, filter: 'blur(8px)' }}
            transition={{ type: 'spring', stiffness: 300, damping: 24 }}
            className="flex min-w-0 items-center gap-2"
          >
            <AnimatePresence mode="popLayout">
              <motion.div
                layout
                key={status}
                initial={{ opacity: 0, scale: 0.25, filter: 'blur(2px)' }}
                animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
                exit={{ opacity: 0, scale: 0.25, filter: 'blur(2px)' }}
                transition={{ type: 'spring', bounce: 0, duration: 0.3 }}
                className="shrink-0"
              >
                {status === 'error' ? (
                  <TbAlertOctagonFilled
                    size={20}
                    className={cn('text-red-500 dark:text-red-500')}
                  />
                ) : (
                  <LuCircleDotDashed
                    size={20}
                    strokeWidth={2.8}
                    className={cn(
                      'animate-spin text-neutral-700 dark:text-neutral-200',
                    )}
                  />
                )}
              </motion.div>
            </AnimatePresence>

            <AnimatedText
              text={status === 'error' ? errorMessage : loadingMessage}
              className={cn(
                'text-xs sm:text-sm font-bold leading-snug',
                status === 'error'
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-neutral-700 dark:text-neutral-200',
              )}
            />
          </motion.div>
        </motion.div>

        <AnimatePresence mode="popLayout">
          {status === 'error' && (
            <motion.button
              initial={{
                opacity: 0,
                x: -55,
                filter: 'blur(4px)',
                scale: 0.8,
              }}
              animate={{ opacity: 1, x: 0, filter: 'blur(0px)', scale: 1 }}
              exit={{ opacity: 1, x: -55, filter: 'blur(4px)', scale: 0.8 }}
              transition={{ type: 'spring', stiffness: 260, damping: 20 }}
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.94 }}
              onClick={handleRetry}
              aria-label="Retry"
              className={cn(
                'z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-white dark:bg-neutral-100 dark:text-black cursor-pointer',
              )}
            >
              <FaArrowRotateRight size={17} />
            </motion.button>
          )}
        </AnimatePresence>
      </MotionConfig>
    </div>
  );
};

function AnimatedText({
  text,
  className,
  delayStep = 0.014,
}: {
  text: string;
  className?: string;
  delayStep?: number;
}) {
  const chars = text.split('');

  return (
    <span className="inline-flex flex-wrap min-w-0">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          layout
          key={text}
          className="inline-flex flex-wrap"
          style={{ willChange: 'transform' }}
        >
          {chars.map((char, i) => (
            <motion.span
              key={i}
              initial={{ y: 10, opacity: 0, scale: 0.5, filter: 'blur(2px)' }}
              animate={{ y: 0, opacity: 1, scale: 1, filter: 'blur(0px)' }}
              exit={{ y: -10, opacity: 0, scale: 0.5, filter: 'blur(2px)' }}
              transition={{
                type: 'spring',
                stiffness: 240,
                damping: 16,
                mass: 1.2,
                delay: i * delayStep,
              }}
              style={{
                display: 'inline-block',
                whiteSpace: char === ' ' ? 'pre' : undefined,
              }}
              className={className}
            >
              {char}
            </motion.span>
          ))}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
