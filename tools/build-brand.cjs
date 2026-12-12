// Run with Node.js, sharp and ImageMagick 7. Only the build needs these tools.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const sharp = require('sharp');

process.chdir(path.join(__dirname, '..'));
const brand = 'assets/brand';
const ios = 'ios/App/Assets.xcassets';
const mark = fs.readFileSync(brand + '/intro-silver.svg', 'utf8');

// Let the OS mask the full square. Never bake transparent corners into an app icon.
function icon(width) {
  const size = width * 1024;
  const inset = (1024 - size) / 2;
  const ribbon = mark.replace('<svg ', `<svg x="${inset}" y="${inset}" `)
    .replace('width="798" height="798"', `width="${size}" height="${size}"`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
  <defs>
    <!-- Diagonal sampled from the original Klein Blue icon. -->
    <linearGradient id="blue" x1="0" y1="0" x2="1" y2="1">
      <stop stop-color="#0033B0"/>
      <stop offset=".125" stop-color="#0134B2"/>
      <stop offset=".25" stop-color="#0438B8"/>
      <stop offset=".375" stop-color="#093DC0"/>
      <stop offset=".5" stop-color="#0E43CA"/>
      <stop offset=".625" stop-color="#154BD5"/>
      <stop offset=".75" stop-color="#1C53E1"/>
      <stop offset=".875" stop-color="#245CEF"/>
      <stop offset="1" stop-color="#2C65FE"/>
    </linearGradient>
    <filter id="depth" x="-40%" y="-40%" width="180%" height="180%" color-interpolation-filters="sRGB">
      <feGaussianBlur in="SourceAlpha" stdDeviation="28" result="blur"/>
      <feOffset in="blur" dy="20" result="offset"/>
      <feFlood flood-color="#001c8f" flood-opacity=".15"/>
      <feComposite in2="offset" operator="in"/>
      <feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
  </defs>
  <rect width="1024" height="1024" fill="url(#blue)"/>
  <g filter="url(#depth)">
${ribbon}  </g>
</svg>\n`;
}

async function render(svg, density) {
  return sharp(Buffer.from(svg), { density }).removeAlpha().png().toBuffer();
}

async function exportIcons() {
  const master = icon(.66);
  fs.writeFileSync(brand + '/logo.svg', master);
  const source = await render(master, 288);
  for (const [size, name] of [[1024,'logo-1024'], [512,'icon-512'], [192,'icon-192'], [180,'apple-touch-icon']]) {
    await sharp(source).resize(size).png().toFile(`${brand}/${name}.png`);
  }
  fs.copyFileSync(brand + '/icon-512.png', brand + '/og-logo.png');
  fs.copyFileSync(brand + '/logo-1024.png', ios + '/AppIcon.appiconset/store.png');
  // Keep the entire ribbon in the central safe circle (radius 40%).
  const masked = await render(icon(.65), 144);
  await sharp(masked).resize(512).png().toFile(brand + '/maskable-512.png');

  const small = await render(icon(.68), 72);
  for (const size of [32, 64]) {
    await sharp(small).resize(size).png().toFile(`${brand}/favicon-${size}.png`);
  }
  execFileSync('magick', ['png:-', '-define', 'icon:auto-resize=64,48,32,16', 'favicon.ico'], { input: small });

  await sharp(Buffer.from(mark), { density: 144 }).resize(1024).png().toFile(brand + '/intro-silver.png');
  fs.copyFileSync(brand + '/intro-silver.png', ios + '/LaunchMark.imageset/mark.png');
}

exportIcons().catch(error => { console.error(error); process.exitCode = 1; });
