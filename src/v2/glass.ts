/** The optics of a glass lens: a capsule with a rounded rim that bends whatever is behind it. */

const REFRACTIVE_INDEX = 1.5;

export type Lens = { width: number; height: number; /** How far the rounded rim reaches in from the edge. */ rim: number; /** Height of the glass, in the same pixels. */ thickness: number };

/** How far light entering the glass `depth` pixels in from the edge lands from where it entered, by Snell's law. */
export function bendAt(depth: number, { rim, thickness }: Pick<Lens, 'rim' | 'thickness'>): number {
  if (depth >= rim) return 0;
  const t = Math.max(depth, .5) / rim;
  const rise = 1 - (1 - t) ** 4;
  const height = rise ** .25;
  const slope = (1 - t) ** 3 / rise ** .75 * (thickness / rim);
  const tilt = Math.atan(slope);
  return Math.tan(tilt - Math.asin(Math.sin(tilt) / REFRACTIVE_INDEX)) * height * thickness;
}

/** Which way, and how far, each pixel of the capsule looks: red is sideways and green is up and down. 128 means straight through. */
export function lensMap(lens: Lens): { pixels: Uint8ClampedArray<ArrayBuffer>; reach: number } {
  const { width, height } = lens;
  const radius = Math.min(width, height) / 2;
  let reach = 0;
  for (let depth = 0; depth < lens.rim; depth += .5) reach = Math.max(reach, bendAt(depth, lens));
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const px = x + .5;
    const py = y + .5;
    // Offset from the nearest point on the line (or point) the capsule is drawn around.
    const dx = px - Math.min(Math.max(px, radius), width - radius);
    const dy = py - Math.min(Math.max(py, radius), height - radius);
    const distance = Math.hypot(dx, dy);
    const bend = distance && reach ? bendAt(Math.max(0, radius - distance), lens) / reach : 0;
    const at = (y * width + x) * 4;
    // The rim is convex, so it looks in toward the middle.
    pixels[at] = 127.5 - (distance ? dx / distance : 0) * bend * 127.5;
    pixels[at + 1] = 127.5 - (distance ? dy / distance : 0) * bend * 127.5;
    pixels[at + 2] = 128;
    pixels[at + 3] = 255;
  }
  return { pixels, reach };
}

export function lensImage(lens: Lens): { href: string; reach: number } | null {
  const canvas = document.createElement('canvas');
  canvas.width = lens.width;
  canvas.height = lens.height;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const { pixels, reach } = lensMap(lens);
  context.putImageData(new ImageData(pixels, lens.width, lens.height), 0, 0);
  return { href: canvas.toDataURL('image/png'), reach };
}
