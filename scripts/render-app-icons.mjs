// Renders the home-screen icons (เพิ่มเติม 9: "แอปหน้าจอใน iOS") to public/app-icons/:
//   member-*.png  the PPA member app (charcoal, orange dot), used by app/layout.tsx
//   admin-*.png   the back office (green, "ADMIN"), used by app/AdminConsole/layout.tsx and
//                 public/admin.webmanifest
// 180 px is the iPhone/iPad home-screen icon (apple-touch-icon), 192 and 512 px the manifest icons
// (512 is also the maskable one, so the mark stays inside the central safe circle), 32 px the browser
// tab. Every icon is a full square: iOS and Android round the corners themselves.
// Run: node scripts/render-app-icons.mjs  (uses Chrome through Playwright, like the rich menu image;
// the wordmark is Inter Black Italic from Google Fonts, the font of the member app's logo).
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const outDir = "public/app-icons";
const sizes = [32, 180, 192, 512];
const designs = {
  member: {
    background: "radial-gradient(ellipse 80% 60% at 85% 0%, rgb(255 107 0 / 32%), transparent 70%), #0a0a0c",
    text: "#ffffff",
    dot: "#ff6b00",
    caption: "POWER PLAY",
    captionColor: "#ff8a2a",
  },
  admin: {
    background: "linear-gradient(150deg, #178a42 0%, #0b5d2a 100%)",
    text: "#ffffff",
    dot: "#9be3ad",
    caption: "ADMIN",
    captionColor: "#e6f6ea",
  },
};

function page(design, size) {
  // The 32 px tab icon has no room for the caption.
  const caption = size >= 128 ? `<div class="caption">${design.caption}</div>` : "";
  return `<!doctype html><html><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:ital,wght@0,800;1,900&display=block" rel="stylesheet">
<style>
  html, body { margin: 0; background: transparent; }
  .icon { width: ${size}px; height: ${size}px; display: grid; place-items: center; background: ${design.background}; overflow: hidden; }
  .mark { display: grid; justify-items: center; gap: ${Math.round(size * 0.035)}px; }
  .word { color: ${design.text}; font: italic 900 ${Math.round(size * (size >= 128 ? 0.27 : 0.42))}px/0.9 Inter, "Helvetica Neue", Arial, sans-serif; letter-spacing: -0.02em; white-space: nowrap; }
  .word span { color: ${design.dot}; }
  .caption { color: ${design.captionColor}; font: 800 ${Math.round(size * 0.075)}px/1 Inter, "Helvetica Neue", Arial, sans-serif; letter-spacing: 0.16em; padding-left: 0.16em; white-space: nowrap; }
</style></head><body><div class="icon"><div class="mark"><div class="word">PPA<span>.</span></div>${caption}</div></div></body></html>`;
}

await mkdir(outDir, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const tab = await browser.newPage({ deviceScaleFactor: 1 });
  for (const [name, design] of Object.entries(designs)) {
    for (const size of sizes) {
      await tab.setViewportSize({ width: size, height: size });
      await tab.setContent(page(design, size), { waitUntil: "networkidle" });
      await tab.evaluate(() => document.fonts.ready);
      const inter = await tab.evaluate(() => document.fonts.check('italic 900 40px "Inter"'));
      if (!inter) console.warn(`Inter did not load for ${name}-${size}: a system font was used instead.`);
      // Keep the mark inside the maskable safe zone (the central 80% circle): at most 66% of the width.
      await tab.evaluate((limit) => {
        const mark = document.querySelector(".mark");
        const width = mark.getBoundingClientRect().width;
        if (width > limit) mark.style.transform = `scale(${limit / width})`;
      }, size * (size >= 128 ? 0.66 : 0.9));
      const png = await tab.screenshot({ type: "png", clip: { x: 0, y: 0, width: size, height: size }, omitBackground: false });
      const file = `${outDir}/${name}-${size}.png`;
      await writeFile(file, png);
      console.log(`Wrote ${file} (${size}x${size}, ${png.length} bytes)`);
    }
  }
} finally {
  await browser.close();
}
