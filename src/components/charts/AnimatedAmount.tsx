import { useEffect, useRef, useState } from 'react';
import { formatCents } from '../../lib/subscription';
import { useReducedMotion } from './useReducedMotion';

type Props = {
  cents: number;
  duration?: number;
  className?: string;
  testId?: string;
  suffix?: string;
};

/**
 * 金额滚动动画：
 * - 中间值只是视觉过渡，辅助技术读取的是隐藏的最终金额；
 * - 全部用整数分插值，最终显示的金额与 computeTotalCents 完全一致；
 * - 系统开启「减少动态效果」时直接显示终值。
 */
export function AnimatedAmount({
  cents,
  duration = 900,
  className = '',
  testId,
  suffix = '元',
}: Props) {
  const reduced = useReducedMotion();
  const [display, setDisplay] = useState(reduced ? cents : 0);
  const displayRef = useRef(display);

  useEffect(() => {
    if (reduced || duration <= 0) {
      displayRef.current = cents;
      setDisplay(cents);
      return;
    }

    const from = displayRef.current;
    const startedAt = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = Math.round(from + (cents - from) * eased);
      displayRef.current = next;
      setDisplay(next);
      if (progress < 1) raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [cents, duration, reduced]);

  return (
    <span className={`animated-amount ${className}`.trim()} data-testid={testId}>
      <span aria-hidden="true">
        {formatCents(display)}
        <span className="animated-amount__unit"> {suffix}</span>
      </span>
      <span className="sr-only">
        {formatCents(cents)} {suffix}
      </span>
    </span>
  );
}
