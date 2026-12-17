// Actual modal markup and styles, isolated Chromium, fictional directions only.
// This checks layout and keyboard access, not application authorization or gameplay.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const browserModule = process.env.MR_PLAYWRIGHT_MODULE || require.resolve('playwright');
const playwright = await import(pathToFileURL(browserModule).href);
const { chromium } = playwright.default || playwright;
const styles = await readFile(new URL('../game/css/styles.css', import.meta.url), 'utf8');
const coachStyles = await readFile(new URL('../coach-review/coach-review.css', import.meta.url), 'utf8');
const bubbleImage = 'data:image/png;base64,' + (await readFile(new URL('../assets/game/skin-v2/speech-bubble-left.png', import.meta.url))).toString('base64');
const renderedStyles = styles.replaceAll('../../assets/game/skin-v2/speech-bubble-left.png', bubbleImage);
const directions = Array.from({ length: 18 }, (_, i) =>
  `• Fictional reminder ${i + 1}: read the complete example, consider the classroom moment, and use the stated practice steps. This is layout test text, not a student's plan.`
).join('\n') + '\nFINAL FICTIONAL REMINDER: all directions must remain reachable.';
const sizes = [
  [1440, 900], [1366, 768], [1024, 768], [800, 600], [701, 600], [1024, 560], [1024, 561],
  [844, 390], [740, 360], [1024, 320], [390, 844], [375, 667], [320, 568],
  // 640 x 360 also exercises the CSS viewport of a 1280 x 720 screen at 200% zoom.
  [640, 360]
];
const browser = await chromium.launch({ headless: true, executablePath: process.env.MR_CHROME_PATH || undefined, args: ['--no-sandbox'] });
const results = [];

try {
  for (const entry of ['coach-review', 'game', 'demo-game']) {
    const original = await readFile(new URL(`../${entry}/index.html`, import.meta.url), 'utf8');
    // Never execute app scripts or load remote assets/accounts in a layout test.
    const html = original.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<link\b[^>]*>/gi, '').replace(/<base\b[^>]*>/gi, '')
      .replace('</head>', `<style>${renderedStyles}\n${entry === 'coach-review' ? coachStyles : ''}</style></head>`);
    const page = await browser.newPage();
    await page.route('**/*', route => route.abort());
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await page.setContent(html);
      await page.evaluate(text => {
        const modal = document.getElementById('wizard-modal');
        modal.dataset.mode = 'briefing';
        modal.hidden = false;
        document.getElementById('wizard-modal-title').textContent = 'Mission Briefing';
        document.getElementById('wizard-modal-text').textContent = text;
        document.getElementById('wizard-modal-exit').hidden = false;
        document.getElementById('wizard-modal-continue').textContent = 'Start Mission';
      }, directions);
      const bounds = await page.evaluate(() => {
        const rect = id => {
          const r = document.getElementById(id).getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height };
        };
        const text = document.getElementById('wizard-modal-text');
        const bubble = document.querySelector('.wizard-modal-bubble').getBoundingClientRect();
        return { bubble: { top: bubble.top, height: bubble.height }, heading: rect('wizard-modal-title'), text: rect('wizard-modal-text'), button: rect('wizard-modal-continue'), scrollable: text.scrollHeight > text.clientHeight };
      });
      const label = `${entry} ${width}x${height}`;
      assert.ok(bounds.scrollable, `${label}: long instructions need a scrollable region`);
      assert.ok(bounds.text.height >= 72, `${label}: readable text region`);
      for (const part of ['heading', 'text']) {
        const rect = bounds[part];
        assert.ok(rect.top >= 0 && rect.bottom <= height && rect.left >= 0 && rect.right <= width, `${label}: ${part} must fit the viewport`);
      }
      assert.ok(bounds.heading.bottom <= bounds.text.top + 1, `${label}: heading must not overlap text`);
      if (width > 700) {
        const whiteInterior = await page.evaluate(async src => {
          const image = new Image();
          image.src = src;
          await image.decode();
          const bubble = document.querySelector('.wizard-modal-bubble').getBoundingClientRect();
          const heading = document.getElementById('wizard-modal-title').getBoundingClientRect();
          const text = document.getElementById('wizard-modal-text').getBoundingClientRect();
          // Sample the entire rendered text width, including the stepped corners.
          const left = Math.floor((Math.min(heading.left, text.left) - bubble.left) / bubble.width * image.width);
          const right = Math.ceil((Math.max(heading.right, text.right) - bubble.left) / bubble.width * image.width);
          const canvas = document.createElement('canvas');
          canvas.width = image.width;
          canvas.height = image.height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(image, 0, 0);
          const span = right - left;
          const pixels = ctx.getImageData(left, 0, span, image.height).data;
          const rows = [];
          for (let y = 0; y < image.height; y++) {
            let light = true;
            for (let x = 0; x < span; x++) {
              const i = (y * span + x) * 4;
              if (pixels[i] <= 235 || pixels[i + 1] <= 235 || pixels[i + 2] <= 235 || pixels[i + 3] <= 240) { light = false; break; }
            }
            if (light) rows.push(y);
          }
          return { top: rows[0] / image.height, bottom: (rows.at(-1) + 1) / image.height };
        }, bubbleImage);
        const whiteTop = bounds.bubble.top + bounds.bubble.height * whiteInterior.top;
        const whiteBottom = bounds.bubble.top + bounds.bubble.height * whiteInterior.bottom;
        assert.ok(bounds.heading.top >= whiteTop + 4, `${label}: dark heading must sit on the artwork's white interior`);
        assert.ok(bounds.heading.bottom <= whiteBottom && bounds.text.bottom <= whiteBottom + 1, `${label}: readable content must stay above the artwork's lower border`);
      }
      assert.ok(bounds.text.bottom + 8 <= bounds.button.top, `${label}: directions must not run behind Start Mission`);
      assert.ok(bounds.button.top >= 0 && bounds.button.bottom <= height, `${label}: Start Mission must fit the viewport`);
      assert.ok(bounds.button.left >= 0 && bounds.button.right <= width, `${label}: button must fit the viewport width`);
      assert.equal(await page.locator('#wizard-modal-text').innerText(), directions, `${label}: complete authored text preserved`);
      await page.locator('#wizard-modal-exit').focus();
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'wizard-modal-text', `${label}: keyboard reaches directions`);
      await page.keyboard.press('End');
      await page.waitForFunction(() => {
        const p = document.getElementById('wizard-modal-text');
        return p.scrollTop + p.clientHeight >= p.scrollHeight - 2;
      }, undefined, { timeout: 2000 });
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'wizard-modal-continue', `${label}: keyboard reaches Start Mission`);
      results.push({ entry, width, height, textHeight: Math.round(bounds.text.height), gap: Math.round(bounds.button.top - bounds.text.bottom), keyboardEnd: true });
    }
    await page.close();
  }
  console.log(JSON.stringify({ passed: results.length, results }, null, 2));
} finally {
  await browser.close();
}
