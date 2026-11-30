import { useEffect, useRef, useState } from 'react';

const reducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

// Animates a displayed number toward `target`: from `from` on first render
// (0 for a count-up), then from the last shown value whenever it changes.
// Jumps straight to the value under reduced motion.
export const useCountUp = (
  target: number,
  {
    from = target,
    durationMs = 700,
  }: { from?: number; durationMs?: number } = {}
): number => {
  const [shown, setShown] = useState(() => (reducedMotion() ? target : from));
  // The value on screen, for starting the next animation from it.
  const shownRef = useRef(shown);
  const show = (value: number) => {
    shownRef.current = value;
    setShown(value);
  };

  useEffect(() => {
    const start = shownRef.current;
    if (start === target) return;
    if (reducedMotion()) return;
    const began = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - began) / durationMs);
      // Ease out: fast at first, settling onto the number.
      const eased = 1 - Math.pow(1 - t, 3);
      show(Math.round(start + (target - start) * eased));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, durationMs]);

  // Under reduced motion, show the number as it is.
  return reducedMotion() ? target : shown;
};
