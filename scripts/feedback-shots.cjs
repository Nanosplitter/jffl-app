// Screenshots the same pages on two builds and writes a side-by-side report with the changes boxed.
// Usage: node feedback-shots.cjs <text file> <before url> <after url> <output folder>
//
// Each "Shot:" line in the text is one page, with optional steps:
//   Shot: /tables
//   Shot: /cups/jffl | click text=Final | show .v2-cup-legs | mark .v2-cup-legs -> Scores line up now
// A mark boxes one element and captions it. A picture without a mark gets boxes around every changed area.
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const VIEWS = [
  { id: 'phone', label: 'Phone', width: 390, height: 844, theme: 'light' },
  { id: 'phone-dark', label: 'Phone, dark', width: 390, height: 844, theme: 'dark' },
  { id: 'desktop', label: 'Desktop', width: 1280, height: 900, theme: 'light' },
];

function parseShots(text) {
  const shots = new Map();
  for (const [, line] of text.matchAll(/^Shot:\s*(\/.*)$/gm)) {
    const [path, ...steps] = line.split(' | ').map(part => part.trim());
    shots.set(line.trim(), {
      path,
      steps: steps.map(step => {
        const mark = step.match(/^mark\s+(.+?)\s+->\s+(.+)$/);
        if (mark) return { action: 'mark', selector: mark[1], caption: mark[2] };
        const match = step.match(/^(click|show)\s+(.+)$/);
        if (!match) throw new Error(`Cannot read the step "${step}". Use "click <selector>", "show <selector>", or "mark <selector> -> <caption>".`);
        return { action: match[1], selector: match[2] };
      }),
    });
  }
  return shots.size ? [...shots.values()] : [{ path: '/', steps: [] }];
}

async function capture(browser, base, shot, view) {
  const context = await browser.newContext({ viewport: { width: view.width, height: view.height }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
  try {
    await context.addInitScript(theme => localStorage.setItem('jffl-theme', theme), view.theme);
    const page = await context.newPage();
    await page.goto(base + shot.path, { waitUntil: 'load' });
    // Live data keeps a connection open, so the page never goes fully idle.
    await page.locator('main .waiting').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(3000);
    const missed = [];
    for (const { action, selector } of shot.steps.filter(step => step.action !== 'mark')) {
      const target = page.locator(selector).first();
      try {
        if (action === 'click') await target.click({ timeout: 5000 });
        else await target.evaluate(element => element.scrollIntoView({ block: 'center' }), undefined, { timeout: 5000 });
        await page.waitForTimeout(800);
      } catch { missed.push(`${action} ${selector}`); }
    }
    const boxes = [];
    for (const { selector } of shot.steps.filter(step => step.action === 'mark')) {
      const box = await page.locator(selector).filter({ visible: true }).first().boundingBox({ timeout: 1000 }).catch(() => null);
      const onScreen = box && box.y < view.height && box.y + box.height > 0 && box.x < view.width && box.x + box.width > 0;
      boxes.push(onScreen ? box : null);
    }
    return { image: await page.screenshot(), missed, boxes };
  } finally {
    await context.close();
  }
}

// Runs in a browser page, which already knows how to decode, compare, and draw images.
async function annotateInPage({ sources, marks, scale }) {
  const canvases = await Promise.all(sources.map(async source => {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext('2d', { willReadFrequently: true }).drawImage(image, 0, 0);
    return canvas;
  }));
  const [old, next] = canvases;

  function changedAreas() {
    const cell = 8 * scale;
    const columns = Math.ceil(next.width / cell);
    const rows = Math.ceil(next.height / cell);
    const [a, b] = canvases.map(canvas => canvas.getContext('2d').getImageData(0, 0, next.width, next.height).data);
    const changed = new Uint8Array(columns * rows);
    for (let y = 0; y < next.height; y += 1) for (let x = 0; x < next.width; x += 1) {
      const at = (y * next.width + x) * 4;
      if (Math.abs(a[at] - b[at]) + Math.abs(a[at + 1] - b[at + 1]) + Math.abs(a[at + 2] - b[at + 2]) > 24) changed[Math.floor(y / cell) * columns + Math.floor(x / cell)] = 1;
    }
    // Changed cells within two cells of each other are one area.
    const areas = [];
    for (let start = 0; start < changed.length; start += 1) {
      if (changed[start] !== 1) continue;
      const area = { left: columns, top: rows, right: 0, bottom: 0 };
      const queue = [start];
      changed[start] = 2;
      while (queue.length) {
        const at = queue.pop();
        const x = at % columns;
        const y = Math.floor(at / columns);
        area.left = Math.min(area.left, x); area.right = Math.max(area.right, x + 1);
        area.top = Math.min(area.top, y); area.bottom = Math.max(area.bottom, y + 1);
        for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= columns || ny >= rows || changed[ny * columns + nx] !== 1) continue;
          changed[ny * columns + nx] = 2;
          queue.push(ny * columns + nx);
        }
      }
      areas.push({ x: area.left * 8, y: area.top * 8, width: (area.right - area.left) * 8, height: (area.bottom - area.top) * 8 });
    }
    return areas.sort((p, q) => q.width * q.height - p.width * p.height).slice(0, 8).sort((p, q) => p.y - q.y || p.x - q.x);
  }

  const auto = marks.length ? null : changedAreas();
  const boxes = auto ? auto.map((box, index) => ({ number: index + 1, before: box, after: box })) : marks;
  const color = '#e6007a';
  function draw(canvas, side) {
    const context = canvas.getContext('2d');
    context.setTransform(scale, 0, 0, scale, 0, 0);
    const width = canvas.width / scale;
    const height = canvas.height / scale;
    for (const item of boxes) {
      const box = item[side];
      if (!box) continue;
      const left = Math.max(2, box.x - 4);
      const top = Math.max(2, box.y - 4);
      const right = Math.min(width - 2, box.x + box.width + 4);
      const bottom = Math.min(height - 2, box.y + box.height + 4);
      context.lineWidth = 3;
      context.strokeStyle = color;
      context.strokeRect(left, top, right - left, bottom - top);
      const x = Math.min(width - 14, Math.max(14, left));
      const y = Math.min(height - 14, Math.max(14, top));
      context.fillStyle = color;
      context.beginPath();
      context.arc(x, y, 12, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = '#fff';
      context.font = 'bold 14px sans-serif';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText(String(item.number), x, y + 1);
    }
    return canvas.toDataURL('image/png');
  }
  return { images: [draw(old, 'before'), draw(next, 'after')], count: boxes.length };
}

async function annotate(browser, old, next, marks) {
  const page = await browser.newPage();
  try {
    const sources = [old, next].map(shot => `data:image/png;base64,${shot.image.toString('base64')}`);
    const result = await page.evaluate(annotateInPage, { sources, marks, scale: 2 });
    return { count: result.count, images: result.images.map(image => Buffer.from(image.split(',')[1], 'base64')) };
  } finally {
    await page.close();
  }
}

async function main([text, before, after, out]) {
  const { chromium } = require('playwright');
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const report = [];
  try {
    for (const [index, shot] of parseShots(readFileSync(text, 'utf8')).entries()) {
      const captions = shot.steps.filter(step => step.action === 'mark');
      const seen = new Set();
      report.push(`## ${shot.path}`, '');
      for (const view of VIEWS) {
        const [old, next] = await Promise.all([capture(browser, before, shot, view), capture(browser, after, shot, view)]);
        // A step may only exist after the change. Missing it there means the report shows the wrong thing.
        if (next.missed.length) throw new Error(`${shot.path} (${view.label}): could not ${next.missed.join(', ')}`);
        report.push(`### ${view.label}`, '');
        if (old.image.equals(next.image)) { report.push('No visible change.', ''); continue; }
        // Something added is only in the after picture, and something removed is only in the before picture.
        const marks = captions.map((step, at) => ({ number: at + 1, before: old.boxes[at], after: next.boxes[at], caption: step.caption })).filter(mark => mark.before || mark.after);
        marks.forEach(mark => seen.add(mark.number));
        const drawn = await annotate(browser, old, next, marks.map(({ number, before: was, after: now }) => ({ number, before: was, after: now })));
        const names = ['before', 'after'].map(side => `${index + 1}-${view.id}-${side}.png`);
        names.forEach((name, side) => writeFileSync(join(out, name), drawn.images[side]));
        if (marks.length) report.push(...marks.map(mark => `- **${mark.number}:** ${mark.caption}`), '');
        report.push('| Before | After |', '| --- | --- |', `| ![Before](${names[0]}) | ![After](${names[1]}) |`, '');
      }
      const unseen = captions.filter((_, at) => !seen.has(at + 1));
      if (unseen.length) throw new Error(`${shot.path}: nothing on screen to mark for ${unseen.map(step => step.selector).join(', ')}`);
    }
  } finally {
    await browser.close();
  }
  writeFileSync(join(out, 'report.md'), `${report.join('\n')}\n`);
}

if (require.main === module) main(process.argv.slice(2)).catch(error => { console.error(error); process.exit(1); });
module.exports = { parseShots };
