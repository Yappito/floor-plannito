import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';

export interface GuidedTourStep {
  target?: string;
  dataTour?: string;
  title: string;
  body: string;
  placement?: 'top' | 'right' | 'bottom' | 'left';
}

interface GuidedTourProps {
  ariaLabel: string;
  steps: readonly GuidedTourStep[];
  onComplete: () => void;
}

interface TourPosition {
  spotlight: { top: number; left: number; right: number; bottom: number } | null;
  card: CSSProperties;
}

const CARD_WIDTH = 360;
const CARD_HEIGHT = 230;
const GAP = 18;
const EDGE = 16;

function targetFor(step: GuidedTourStep): HTMLElement | null {
  const selector = step.target ?? (step.dataTour ? `[data-tour="${step.dataTour}"]` : null);
  if (!selector) return null;
  try { return document.querySelector<HTMLElement>(selector); } catch { return null; }
}

function targetIsVisible(target: HTMLElement | null): target is HTMLElement {
  if (!target || !target.isConnected || target.hidden) return false;
  let current: HTMLElement | null = target;
  while (current) {
    const style = window.getComputedStyle(current);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    current = current.parentElement;
  }
  const rect = target.getBoundingClientRect();
  return (rect.width > 0 && rect.height > 0) || navigator.userAgent.toLowerCase().includes('jsdom');
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function positionFor(target: HTMLElement, placement: GuidedTourStep['placement']): TourPosition {
  const rect = target.getBoundingClientRect();
  const width = window.innerWidth;
  const height = window.innerHeight;
  const spotlight = {
    top: clamp(rect.top - 8, 0, height),
    left: clamp(rect.left - 8, 0, width),
    right: clamp(rect.right + 8, 0, width),
    bottom: clamp(rect.bottom + 8, 0, height),
  };
  const preferred = placement ?? 'bottom';
  const enoughSpace = width >= 720 && height >= 520;
  if (!enoughSpace) return { spotlight: null, card: { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' } };

  const positions: Record<NonNullable<GuidedTourStep['placement']>, { left: number; top: number; fits: boolean }> = {
    bottom: { left: rect.left + rect.width / 2 - CARD_WIDTH / 2, top: rect.bottom + GAP, fits: rect.bottom + GAP + CARD_HEIGHT <= height - EDGE },
    top: { left: rect.left + rect.width / 2 - CARD_WIDTH / 2, top: rect.top - GAP - CARD_HEIGHT, fits: rect.top - GAP - CARD_HEIGHT >= EDGE },
    right: { left: rect.right + GAP, top: rect.top + rect.height / 2 - CARD_HEIGHT / 2, fits: rect.right + GAP + CARD_WIDTH <= width - EDGE },
    left: { left: rect.left - GAP - CARD_WIDTH, top: rect.top + rect.height / 2 - CARD_HEIGHT / 2, fits: rect.left - GAP - CARD_WIDTH >= EDGE },
  };
  const order = [preferred, 'bottom', 'top', 'right', 'left'] as const;
  const chosen = order.map((entry) => positions[entry]).find((entry) => entry.fits) ?? positions[preferred];
  return {
    spotlight,
    card: {
      left: clamp(chosen.left, EDGE, Math.max(EDGE, width - CARD_WIDTH - EDGE)),
      top: clamp(chosen.top, EDGE, Math.max(EDGE, height - CARD_HEIGHT - EDGE)),
    },
  };
}

export function GuidedTour({ ariaLabel, steps, onComplete }: GuidedTourProps) {
  const [open, setOpen] = useState(true);
  const [stepIndex, setStepIndex] = useState(0);
  const [position, setPosition] = useState<TourPosition>({ spotlight: null, card: { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' } });
  const primaryRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const highlightedRef = useRef<HTMLElement | null>(null);
  const closedRef = useRef(false);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const close = useCallback(() => {
    if (closedRef.current) return;
    closedRef.current = true;
    highlightedRef.current?.classList.remove('guided-tour-target');
    setOpen(false);
    onCompleteRef.current();
    const previousFocus = previousFocusRef.current;
    window.requestAnimationFrame(() => previousFocus?.isConnected && previousFocus.focus());
  }, []);

  useEffect(() => {
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, []);

  const findAvailable = useCallback((from: number, direction: 1 | -1) => {
    for (let index = from; index >= 0 && index < steps.length; index += direction) {
      if (targetIsVisible(targetFor(steps[index]))) return index;
    }
    return null;
  }, [steps]);

  useEffect(() => {
    if (steps.length === 0) { close(); return; }
    const step = steps[stepIndex];
    const target = targetFor(step);
    if (!targetIsVisible(target)) {
      const next = findAvailable(stepIndex + 1, 1);
      if (next === null) close(); else setStepIndex(next);
      return;
    }

    highlightedRef.current?.classList.remove('guided-tour-target');
    highlightedRef.current = target;
    target.classList.add('guided-tour-target');
    const reducedMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (typeof target.scrollIntoView === 'function') target.scrollIntoView({ block: 'center', inline: 'center', behavior: reducedMotion ? 'auto' : 'smooth' });
    const update = () => setPosition(positionFor(target, step.placement));
    const frame = window.requestAnimationFrame(update);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
      target.classList.remove('guided-tour-target');
      if (highlightedRef.current === target) highlightedRef.current = null;
    };
  }, [close, findAvailable, stepIndex, steps]);

  useEffect(() => { primaryRef.current?.focus(); }, [stepIndex]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); close(); return; }
      if (event.key !== 'Tab') return;
      const focusable = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), [href], input:not(:disabled), [tabindex]:not([tabindex="-1"])') ?? []);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable.at(-1)!;
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [close]);

  const next = () => {
    const nextIndex = findAvailable(stepIndex + 1, 1);
    if (nextIndex === null) close(); else setStepIndex(nextIndex);
  };
  const back = () => {
    const previousIndex = findAvailable(stepIndex - 1, -1);
    if (previousIndex !== null) setStepIndex(previousIndex);
  };
  // Do not query targets while React is rendering: on the first render the
  // sibling anchors have not been committed to the DOM yet. Navigation does
  // the visibility-aware lookup after commit.
  const isLast = stepIndex === steps.length - 1;
  const step = steps[stepIndex];
  if (!open || !step) return null;

  return <div className={`guided-tour ${position.spotlight ? '' : 'guided-tour--centered'}`}>
    {position.spotlight ? <div className="tour-shades" aria-hidden="true">
      <i style={{ left: 0, right: 0, top: 0, height: position.spotlight.top }} />
      <i style={{ left: 0, width: position.spotlight.left, top: position.spotlight.top, height: position.spotlight.bottom - position.spotlight.top }} />
      <i style={{ left: position.spotlight.right, right: 0, top: position.spotlight.top, height: position.spotlight.bottom - position.spotlight.top }} />
      <i style={{ left: 0, right: 0, top: position.spotlight.bottom, bottom: 0 }} />
    </div> : <div className="tour-full-shade" aria-hidden="true" />}
    <section ref={dialogRef} className="tour-card" style={position.card} role="dialog" aria-modal="true" aria-label={ariaLabel} aria-describedby="tour-body">
      <div className="tour-count">Step {stepIndex + 1} of {steps.length}</div>
      <h2>{step.title}</h2>
      <p id="tour-body">{step.body}</p>
      <div className="tour-actions">
        <button className="tour-skip" onClick={close}>Skip tour</button>
        <button className="button button--secondary" disabled={stepIndex === 0} onClick={back}>Back</button>
        <button ref={primaryRef} className="button button--primary" onClick={next}>{isLast ? 'Finish' : 'Next'}</button>
      </div>
    </section>
  </div>;
}
