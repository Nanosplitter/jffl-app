import { useEffect, useId, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { lensImage, type Lens } from './glass';
import { mirrorPage } from './pageMirror';
import { TABS, TabLinks, tabFor } from './Shell';

/** Extra page kept around the lens, so its blur has something to blend with at the edges. */
const BLEED = 16;

function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const list = matchMedia(query);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener('change', update);
    return () => list.removeEventListener('change', update);
  }, [query]);
  return matches;
}

/** Bends an element through a lens. Blue bends a little more than red, as it does in real glass. */
function LensFilter({ id, lens, blur, inset }: { id: string; lens: Lens; blur: number; inset: number }) {
  const [image, setImage] = useState<ReturnType<typeof lensImage>>(null);
  const { width, height, rim, thickness } = lens;
  useEffect(() => setImage(lensImage({ width, height, rim, thickness })), [width, height, rim, thickness]);
  if (!image) return null;
  const area = { x: 0, y: 0, width: width + inset * 2, height: height + inset * 2 };
  const colors = [['red', '1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0', .96], ['green', '0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0', 1], ['blue', '0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0', 1.04]] as const;
  return <svg className="v2-glass-defs" width="0" height="0" aria-hidden="true"><filter id={id} {...area} filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
    <feFlood floodColor="rgb(128,128,128)" result="flat" />
    <feImage href={image.href} x={inset} y={inset} width={width} height={height} preserveAspectRatio="none" result="shape" />
    <feMerge result="map"><feMergeNode in="flat" /><feMergeNode in="shape" /></feMerge>
    {blur > 0 && <feGaussianBlur in="SourceGraphic" stdDeviation={blur} result="page" />}
    {colors.flatMap(([color, matrix, spread]) => [
      <feDisplacementMap key={`${color}-bend`} in={blur > 0 ? 'page' : 'SourceGraphic'} in2="map" scale={image.reach * 2 * spread} xChannelSelector="R" yChannelSelector="G" result={`${color}-bent`} />,
      <feColorMatrix key={color} in={`${color}-bent`} type="matrix" values={matrix} result={color} />,
    ])}
    <feBlend in="red" in2="green" mode="screen" result="warm" />
    <feBlend in="warm" in2="blue" mode="screen" />
  </filter></svg>;
}

function Glass() {
  const id = `glass-${useId().replace(/[^\w-]/g, '')}`;
  const host = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const lens = host.current;
    const bar = lens?.closest('nav');
    if (!lens || !bar) return;
    const observer = new ResizeObserver(() => setSize({ width: Math.round(bar.clientWidth), height: Math.round(bar.clientHeight) }));
    observer.observe(bar);
    const stop = mirrorPage(lens, setReady);
    return () => { observer.disconnect(); stop(); };
  }, []);
  return <div className={`v2-glass${ready ? ' ready' : ''}`} aria-hidden="true" inert>
    {size.width > 0 && <LensFilter id={id} blur={3.5} inset={BLEED} lens={{ ...size, rim: size.height * .36, thickness: size.height * .5 }} />}
    <div className="v2-glass-lens" style={{ inset: -BLEED, filter: `url(#${id})` }}><div ref={host} className="v2-glass-clip" /></div>
  </div>;
}

export function TabBar() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const small = useMedia('(max-width: 899px)');
  const solid = useMedia('(prefers-reduced-transparency: reduce)');
  const active = tabFor(pathname);
  const current = TABS.findIndex(tab => tab.id === active);
  const press = useRef<{ x: number; y: number; dragged: boolean } | null>(null);
  const openedAt = useRef(-Infinity);
  const [held, setHeld] = useState(false);
  // The tab the finger chose. It stays chosen until the page has changed, so the highlight never springs back to the old tab on the way.
  const [chosen, setChosen] = useState<number | null>(null);
  useEffect(() => setChosen(null), [pathname]);
  const position = chosen ?? current;
  const nearest = Math.round(position);

  const under = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return Math.min(TABS.length - 1, Math.max(0, (event.clientX - box.left) / box.width * TABS.length - .5));
  };
  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || !event.isPrimary || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    press.current = { x: event.clientX, y: event.clientY, dragged: false };
    event.currentTarget.setPointerCapture(event.pointerId);
    setHeld(true);
    setChosen(Math.round(under(event)));
  };
  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    if (!press.current) return;
    if (!press.current.dragged && Math.abs(event.clientX - press.current.x) < 6) return;
    press.current.dragged = true;
    setChosen(under(event));
  };
  const cancel = () => { press.current = null; setHeld(false); setChosen(null); };
  const onPointerUp = (event: PointerEvent<HTMLElement>) => {
    if (!press.current) return;
    // Letting go well above the bar backs out, like sliding off a button.
    if (Math.abs(event.clientY - press.current.y) > 60) { cancel(); return; }
    press.current = null;
    openedAt.current = event.timeStamp;
    const tab = Math.round(under(event));
    setHeld(false);
    setChosen(tab);
    navigate(TABS[tab].to, { replace: pathname === TABS[tab].to });
  };
  // The press has already opened the tab, so its own click has nothing left to do. Keyboards and screen readers click without a press.
  const onClickCapture = (event: MouseEvent<HTMLElement>) => {
    if (event.timeStamp - openedAt.current < 500) event.preventDefault();
  };

  return <div className="v2-dock"><nav className={`v2-tabs${held ? ' held' : ''}${press.current?.dragged ? ' dragged' : ''}`} aria-label="Main"
    onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={cancel} onClickCapture={onClickCapture}>
    {small && !solid && <Glass />}
    {position >= 0 && <div className="v2-tabs-selected" style={{ transform: `translateX(${position * 100}%)` }} aria-hidden="true"><span /></div>}
    <div className="v2-tabs-row"><TabLinks className="v2-tab" selected={position >= 0 ? TABS[nearest].id : null} /></div>
  </nav></div>;
}
