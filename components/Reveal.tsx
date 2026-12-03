'use client';
import { motion, useInView } from 'framer-motion';
import { useRef, ReactNode } from 'react';

export default function Reveal({
  children,
  className = '',
  delay = 0,
  distance = 18, 
  duration = 0.6,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
  distance?: number;
  duration?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);

  // Fade in once, as soon as a little of it is on screen, then stay visible
  // (re-hiding on scroll made sections look empty, especially after link navigation)
  const inView = useInView(ref, {
    margin: '0px 0px -5% 0px',
    amount: 0.1,
    once: true,
  });

  return (
    <div ref={ref} className={className}>
      <motion.div
        initial={{ opacity: 0, y: distance }}
        animate={inView ? { opacity: 1, y: 0 } : { opacity: 0, y: distance }}
        transition={{ duration, ease: 'easeOut', delay }}
      >
        {children}
      </motion.div>
    </div>
  );
}
