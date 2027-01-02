'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const files = ['public/index.html', 'public/app.html'].map((f) =>
  fs.readFileSync(path.join(__dirname, '..', f), 'utf8'));
const MARGIN = 6;
function geo(navW, navH, tabLeft, tabW) {
  const cx = tabLeft + tabW / 2;
  const w = Math.max(24, Math.min(Math.round(tabW) + 8, navW - MARGIN * 2));
  const x = Math.max(MARGIN, Math.min(Math.round(cx - w / 2), navW - w - MARGIN));
  return { x, w, y: MARGIN, h: Math.max(24, navH - MARGIN * 2), cx };
}
test('geometri terkunci: margin >=4 semua sisi, tinggi nav-12, terpusat', () => {
  for (const navW of [336, 366, 460, 620]) for (const tabs of [5, 6]) {
    const tabW = (navW - 12 - 4 * (tabs - 1)) / tabs;
    for (let i = 0; i < tabs; i++) {
      const g = geo(navW, 64, 6 + i * (tabW + 4), tabW);
      assert.ok(g.x >= 4 && g.x + g.w <= navW - 4, 'horizontal di dalam nav');
      assert.strictEqual(g.y, 6); assert.strictEqual(g.h, 52);
      assert.ok(g.y + g.h <= 64 - 4, 'bawah tidak meluber');
      assert.ok(g.w <= tabW + 9, 'tidak menutupi label sebelah');
      assert.ok(Math.abs(g.x + g.w / 2 - g.cx) <= 5, 'terpusat di tab');
    }
  }
});
test('posisi akhir murni left/top/width/height, tanpa transform sisa', () => {
  for (const html of files) {
    assert.match(html, /p\.style\.left=g\.x/);
    assert.match(html, /p\.style\.height=g\.h/);
    assert.match(html, /p\.style\.transform='none'/);
    assert.match(html, /fill:'none'/);
    assert.doesNotMatch(html, /translateX\('\+g\.x/);
    assert.match(html, /cancelAnims\(\)/);
  }
});
test('recalc setelah layout stabil + animasi tidak diganggu recalc', () => {
  for (const html of files) {
    assert.match(html, /document\.fonts\.ready/);
    assert.match(html, /orientationchange/);
    assert.match(html, /addEventListener\('load',schedulePlace\)/);
    assert.match(html, /MutationObserver/);
    assert.match(html, /if\(animating\)\{setTimeout\(schedulePlace,850\)/);
    assert.match(html, /requestAnimationFrame\(function\(\)\{requestAnimationFrame/);
    assert.match(html, /duration:780/);
  }
});
test('pill dibuat ulang bila renderNav menghapusnya', () => {
  for (const html of files) {
    assert.match(html, /function ensurePill\(\)/);
    assert.match(html, /overflow:hidden/);
  }
});
test('blob air: radius morph asimetris, bukan kapsul 9999px', () => {
  for (const html of files) {
    assert.match(html, /@keyframes blobWobble/);
    assert.match(html, /border-radius:58% 42% 55% 45%\/64% 58% 42% 36%/);
    assert.match(html, /animation:blobWobble/);
    assert.doesNotMatch(html, /\.nav-pill\{[^}]*border-radius:9999px/);
  }
});
test('blob melar seperti air tertarik lalu membulat, animasi terlihat', () => {
  for (const html of files) {
    assert.match(html, /var stretch=Math\.min\(Math\.max\(g1\.w,g2\.w\)\+dist\*\.82/);
    assert.match(html, /borderRadius:rDrop/);
    assert.match(html, /hThin=Math\.round\(g1\.h\*\.72\)/);
    assert.match(html, /duration:780/);
    assert.match(html, /location\.href=a\.href;\},560\)/);
    // klik menyimpan tab asal supaya halaman baru blob meluncur dari sana
    assert.match(html, /var asal=cur\(\); if\(asal&&asal!==a\)save\(asal\)/);
  }
});
test('geometri stretch blob tetap di dalam nav', () => {
  for (const navW of [336, 366, 620]) for (const tabs of [5, 6]) {
    const tabW = (navW - 12 - 4 * (tabs - 1)) / tabs;
    const gs = Array.from({length: tabs}, (_, i) => geo(navW, 64, 6 + i * (tabW + 4), tabW));
    for (const g1 of gs) for (const g2 of gs) {
      const dist = Math.abs(g2.x - g1.x), dir = g2.x > g1.x ? 1 : -1;
      const stretch = Math.min(Math.max(g1.w, g2.w) + dist * .82, navW - MARGIN * 2);
      const midX = Math.max(MARGIN, Math.min(dir > 0 ? g1.x : g2.x + g2.w - stretch, navW - stretch - MARGIN));
      assert.ok(midX >= MARGIN && midX + stretch <= navW - MARGIN, 'stretch di dalam nav');
    }
  }
});
