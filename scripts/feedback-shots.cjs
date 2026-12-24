// Screenshots the same pages on two builds and writes a side-by-side report.
// Usage: node feedback-shots.cjs <commit messages file> <before url> <after url> <output folder>
//
// Each "Shot:" line in the commit messages is one page, with optional steps:
//   Shot: /tables
//   Shot: /cups/jffl | click text=Final | show .v2-cup-legs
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
        const match = step.match(/^(click|show)\s+(.+)$/);
        if (!match) throw new Error(`Cannot read the step "${step}". Use "click <selector>" or "show <selector>".`);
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
    for (const { action, selector } of shot.steps) {
      const target = page.locator(selector).first();
      try {
        if (action === 'click') await target.click({ timeout: 5000 });
        else await target.evaluate(element => element.scrollIntoView({ block: 'center' }), undefined, { timeout: 5000 });
        await page.waitForTimeout(800);
      } catch { missed.push(`${action} ${selector}`); }
    }
    return { image: await page.screenshot(), missed };
  } finally {
    await context.close();
  }
}

async function main([commits, before, after, out]) {
  const { chromium } = require('playwright');
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const report = [];
  try {
    for (const [index, shot] of parseShots(readFileSync(commits, 'utf8')).entries()) {
      report.push(`## ${shot.path}`, '');
      for (const view of VIEWS) {
        const [old, next] = await Promise.all([capture(browser, before, shot, view), capture(browser, after, shot, view)]);
        // A step may only exist after the change. Missing it there means the report shows the wrong thing.
        if (next.missed.length) throw new Error(`${shot.path} (${view.label}): could not ${next.missed.join(', ')}`);
        report.push(`### ${view.label}`, '');
        if (old.image.equals(next.image)) { report.push('No visible change.', ''); continue; }
        const names = ['before', 'after'].map(side => `${index + 1}-${view.id}-${side}.png`);
        writeFileSync(join(out, names[0]), old.image);
        writeFileSync(join(out, names[1]), next.image);
        report.push('| Before | After |', '| --- | --- |', `| ![Before](${names[0]}) | ![After](${names[1]}) |`, '');
      }
    }
  } finally {
    await browser.close();
  }
  writeFileSync(join(out, 'report.md'), `${report.join('\n')}\n`);
}

if (require.main === module) main(process.argv.slice(2)).catch(error => { console.error(error); process.exit(1); });
module.exports = { parseShots };
