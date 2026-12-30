import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

/** An area that slides sideways when it is wider than the screen. The far edge fades and carries an arrow while there is more to see. */
export function SideScroll({ className = '', label, children }: { className?: string; label?: string; children: ReactNode }) {
  const area = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ before: false, after: false });
  useEffect(() => {
    const node = area.current;
    if (!node) return;
    const measure = () => {
      const before = node.scrollLeft > 2;
      const after = node.scrollWidth - node.clientWidth - node.scrollLeft > 2;
      setEdges(current => current.before === before && current.after === after ? current : { before, after });
    };
    const sizes = new ResizeObserver(measure);
    sizes.observe(node);
    for (const child of node.children) sizes.observe(child);
    node.addEventListener('scroll', measure, { passive: true });
    measure();
    return () => { sizes.disconnect(); node.removeEventListener('scroll', measure); };
  });
  const more = () => {
    const node = area.current;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    node?.scrollBy({ left: node.clientWidth * .7, behavior: calm ? 'auto' : 'smooth' });
  };
  return <div className={`v2-side${edges.before ? ' before' : ''}${edges.after ? ' after' : ''}`}>
    <div className={className} ref={area} tabIndex={0} role="region" aria-label={label}>{children}</div>
    <button type="button" className="v2-side-more" aria-label="See more to the right" tabIndex={-1} hidden={!edges.after} onClick={more}><ChevronRight size={16} strokeWidth={2.5} aria-hidden="true" /></button>
  </div>;
}
