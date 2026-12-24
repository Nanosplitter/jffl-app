/** Past this size, copying the page costs more than the effect is worth on a phone. */
const MAX_ELEMENTS = 6000;
const NOT_MIRRORED = 'script, iframe, video, .ask-threads, .ask-threads-backdrop, .ask-toast, .ask-confirm-backdrop, .score-popover';

function copyPart(part: HTMLElement): HTMLElement {
  const copy = part.cloneNode(true) as HTMLElement;
  const originals = [part, ...part.querySelectorAll<HTMLElement>('*')];
  const copies = [copy, ...copy.querySelectorAll<HTMLElement>('*')];
  const scrolled: [HTMLElement, number][] = [];
  originals.forEach((original, index) => {
    const twin = copies[index];
    // The copy must never answer for the original: no shared ids, and no shared radio groups.
    for (const name of ['id', 'name', 'for', 'autofocus']) twin.removeAttribute(name);
    if (original.scrollLeft) scrolled.push([twin, original.scrollLeft]);
    if (original instanceof HTMLCanvasElement && original.width && original.height) (twin as HTMLCanvasElement).getContext('2d')?.drawImage(original, 0, 0);
    else if (original instanceof HTMLInputElement || original instanceof HTMLTextAreaElement || original instanceof HTMLSelectElement) (twin as HTMLInputElement).value = original.value;
  });
  copy.querySelectorAll(NOT_MIRRORED).forEach(element => element.remove());
  // Scroll positions only take once the copy is on the page.
  queueMicrotask(() => scrolled.forEach(([twin, left]) => { twin.scrollLeft = left; }));
  return copy;
}

/**
 * Keep a live copy of the page inside `host`, lined up with the real one.
 * Safari cannot bend what is behind an element, only what is inside it, so the glass holds its own copy.
 * `onReady` says whether there is a copy to show.
 */
export function mirrorPage(host: HTMLElement, onReady: (ready: boolean) => void): () => void {
  const main = document.getElementById('main');
  if (!main) return () => {};
  const parts = [main, main.nextElementSibling].filter((part): part is HTMLElement => part instanceof HTMLElement && part.matches('main, footer'));
  const sheet = document.createElement('div');
  sheet.className = 'v2-glass-page';
  host.append(sheet);
  let left = 0;
  let top = 0;
  let frame = 0;
  let timer = 0;
  let copiedAt = -Infinity;
  let movedAt = 0;

  const align = () => {
    const copy = sheet.firstElementChild;
    if (!copy) return;
    const from = copy.getBoundingClientRect();
    const to = main.getBoundingClientRect();
    if (Math.abs(to.left - from.left) < .1 && Math.abs(to.top - from.top) < .1) return;
    left += to.left - from.left;
    top += to.top - from.top;
    sheet.style.transform = `translate(${left}px, ${top}px)`;
  };
  const follow = () => {
    align();
    frame = performance.now() - movedAt < 250 ? requestAnimationFrame(follow) : 0;
  };
  const moved = () => {
    movedAt = performance.now();
    frame ||= requestAnimationFrame(follow);
  };
  const copyPage = () => {
    timer = 0;
    copiedAt = performance.now();
    // JAI has its own solid backing behind the bar, so there is no page to see through it.
    const covered = !!main.querySelector('.ask-composer');
    if (!covered && main.getElementsByTagName('*').length > MAX_ELEMENTS) { sheet.replaceChildren(); onReady(false); return; }
    sheet.style.width = `${document.documentElement.clientWidth}px`;
    sheet.replaceChildren(...covered ? [] : parts.map(copyPart));
    align();
    onReady(true);
  };
  // A new page shows through at once. A burst of changes after that is copied together.
  const changed = () => { timer ||= window.setTimeout(copyPage, Math.max(0, copiedAt + 250 - performance.now())); };
  const scrolled = (event: Event) => { if (event.target === document) moved(); else if (event.target instanceof Node && main.contains(event.target)) changed(); };

  const mutations = new MutationObserver(changed);
  parts.forEach(part => mutations.observe(part, { subtree: true, childList: true, characterData: true, attributes: true }));
  const theme = new MutationObserver(changed);
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const sizes = new ResizeObserver(changed);
  parts.forEach(part => sizes.observe(part));
  main.addEventListener('load', changed, true);
  main.addEventListener('input', changed, true);
  window.addEventListener('scroll', scrolled, { capture: true, passive: true });
  window.addEventListener('resize', moved);
  copyPage();
  return () => {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    mutations.disconnect();
    theme.disconnect();
    sizes.disconnect();
    main.removeEventListener('load', changed, true);
    main.removeEventListener('input', changed, true);
    window.removeEventListener('scroll', scrolled, { capture: true });
    window.removeEventListener('resize', moved);
    sheet.remove();
  };
}
