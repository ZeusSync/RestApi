'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const files = ['public/index.html', 'public/app.html'].map((f) =>
  fs.readFileSync(path.join(__dirname, '..', f), 'utf8'));

/* Geometri pill sama seperti geo() di kedua halaman. */
function geo(navW, tabLeft, tabW) {
  const cx = tabLeft + tabW / 2;
  const w = Math.min(Math.round(tabW * 1.16), tabW + 10, navW - 12);
  const x = Math.max(6, Math.min(Math.round(cx - w / 2), navW - w - 6));
  return { x, w, cx };
}

test('pill terkunci di dalam nav secara vertikal', () => {
  for (const html of files) {
    assert.match(html, /\.nav-pill\{position:absolute;top:6px;height:calc\(100% - 12px\);max-height:calc\(100% - 12px\)/);
    assert.match(html, /\.bottomnav\{[^}]*overflow:hidden/);
  }
});

test('pill dibuat ulang bila renderNav menghapusnya (app.html)', () => {
  for (const html of files) {
    assert.match(html, /function ensurePill\(\)/);
    assert.match(html, /p\.isConnected/);
    assert.match(html, /MutationObserver/);
  }
});

test('geometri: pill di dalam nav, terpusat, tidak menutupi label sebelah', () => {
  for (const navW of [336, 366, 620]) {
    for (const tabs of [5, 6]) {
      const inner = navW - 12; // padding 6px kiri-kanan
      const gap = 4;
      const tabW = (inner - gap * (tabs - 1)) / tabs;
      for (let i = 0; i < tabs; i++) {
        const left = 6 + i * (tabW + gap);
        const g = geo(navW, left, tabW);
        assert.ok(g.x >= 6, `x ${g.x} >= 6`);
        assert.ok(g.x + g.w <= navW - 6, `kanan ${g.x + g.w} <= ${navW - 6}`);
        assert.ok(g.w <= tabW + 10, 'meluber maks 5px per sisi');
        assert.ok(Math.abs(g.x + g.w / 2 - g.cx) <= 5, 'pusat pill ~ pusat tab');
      }
    }
  }
});
