/**
 * Chinese welcome-page ink wash. Faithful port of the welcome-qr-drafts
 * prototype (ink-wash.js), wrapped so the SPA can mount it only on /welcome
 * and tear it down when leaving the Chinese page.
 */
export const INK_WASH_BLOCK_SELECTOR =
  "a, button, video, audio, input, textarea, select, label, .shiguang-film-stage, .shiguang-recording, .shiguang-nav nav, .shiguang-choice-overlay, .shiguang-choice-dialog";

export function mountInkWash(landing) {
  if (!landing || !landing.classList || !landing.classList.contains("shiguang-landing--ink")) return function () {};
  var canvas = landing.querySelector("canvas.shiguang-ink");
  if (!canvas) return function () {};
  var ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) return function () {};

  var JADE = [111, 145, 132];
  var LAKE = [138, 162, 186];
  var WARM = [206, 164, 122];
  var MAX_STAINS = 48;
  var TAP = 12;
  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var stains = [];
  var dpr = 1;
  var viewW = 0;
  var viewH = 0;
  var dirty = true;
  var running = false;
  var lastUser = 0;
  var down = null;
  var ambientTimer = 0;
  var grain = null;
  var off = document.createElement("canvas");
  var offCtx = off.getContext("2d");

  function rng(seed) {
    var s = seed | 0;
    return function () {
      s = (s + 0x6d2b79f5) | 0;
      var t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function easeOut(t) {
    t = Math.min(1, Math.max(0, t));
    return 1 - Math.pow(1 - t, 3);
  }

  function makeLobes(seed, count) {
    var rand = rng(seed);
    var lobes = [];
    var i;
    for (i = 0; i < count; i++) {
      var a = rand() * Math.PI * 2;
      var d = rand() * 0.4;
      lobes.push({
        dx: Math.cos(a) * d,
        dy: Math.sin(a) * d,
        scale: 0.6 + rand() * 0.52,
        aspect: 0.8 + rand() * 0.36,
        rot: rand() * Math.PI
      });
    }
    return lobes;
  }

  function addStain(opts) {
    if (stains.length >= MAX_STAINS) stains.shift();
    var now = performance.now();
    stains.push({
      x: opts.x,
      y: opts.y,
      color: opts.color,
      maxR: opts.maxR,
      opacity: opts.opacity,
      lobes: makeLobes(opts.seed || ((Math.random() * 1e9) | 0), opts.lobes || 6),
      born: now,
      duration: reduced ? 1 : (opts.duration || 2400),
      settled: !!opts.settled
    });
    dirty = true;
    kick();
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    viewW = window.innerWidth;
    viewH = window.innerHeight;
    canvas.width = Math.max(1, Math.round(viewW * dpr));
    canvas.height = Math.max(1, Math.round(viewH * dpr));
    canvas.style.width = viewW + "px";
    canvas.style.height = viewH + "px";
    dirty = true;
    kick();
  }

  function ensureGrain() {
    if (grain) return;
    grain = document.createElement("canvas");
    grain.width = grain.height = 256;
    var g = grain.getContext("2d");
    var img = g.createImageData(256, 256);
    var rand = rng(20261129);
    var i;
    for (i = 0; i < img.data.length; i += 4) {
      var n = 160 + rand() * 95;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = n;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }

  function drawStain(s, now) {
    var t = s.settled ? 1 : easeOut((now - s.born) / s.duration);
    if (!s.settled && t >= 1) s.settled = true;
    var radius = s.maxR * (0.16 + 0.84 * t);
    var alpha = s.opacity * (reduced ? 1 : Math.min(1, t * 1.35));
    var sx = s.x - window.scrollX;
    var sy = s.y - window.scrollY;
    if (sx + radius < -50 || sy + radius < -50 || sx - radius > viewW + 50 || sy - radius > viewH + 50) return;
    ensureGrain();
    var size = Math.max(8, Math.ceil(radius * 2.5));
    if (off.width !== size) {
      off.width = size;
      off.height = size;
    } else {
      offCtx.clearRect(0, 0, size, size);
    }
    var cx = size / 2;
    var cy = size / 2;
    var cr = s.color[0];
    var cg = s.color[1];
    var cb = s.color[2];
    var i;
    offCtx.globalCompositeOperation = "source-over";
    offCtx.globalAlpha = 1;
    for (i = 0; i < s.lobes.length; i++) {
      var lobe = s.lobes[i];
      var lx = cx + lobe.dx * radius;
      var ly = cy + lobe.dy * radius;
      var rr = radius * lobe.scale;
      var g = offCtx.createRadialGradient(lx, ly, rr * 0.05, lx, ly, rr);
      g.addColorStop(0, "rgba(" + cr + "," + cg + "," + cb + "," + (alpha * 0.82) + ")");
      g.addColorStop(0.34, "rgba(" + cr + "," + cg + "," + cb + "," + (alpha * 0.4) + ")");
      g.addColorStop(0.7, "rgba(" + cr + "," + cg + "," + cb + "," + (alpha * 0.14) + ")");
      g.addColorStop(1, "rgba(" + cr + "," + cg + "," + cb + ",0)");
      offCtx.fillStyle = g;
      offCtx.beginPath();
      offCtx.ellipse(lx, ly, rr, rr * lobe.aspect, lobe.rot, 0, Math.PI * 2);
      offCtx.fill();
    }
    offCtx.globalCompositeOperation = "source-atop";
    offCtx.globalAlpha = 0.4;
    offCtx.fillStyle = offCtx.createPattern(grain, "repeat");
    offCtx.fillRect(0, 0, size, size);
    offCtx.globalAlpha = 1;
    ctx.save();
    ctx.globalCompositeOperation = "multiply";
    ctx.drawImage(off, sx - cx, sy - cy, size, size);
    ctx.restore();
  }

  function frame(now) {
    running = true;
    if (dirty || stains.some(function (s) { return !s.settled; })) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, viewW, viewH);
      var i;
      for (i = 0; i < stains.length; i++) drawStain(stains[i], now);
      dirty = false;
    }
    if (stains.some(function (s) { return !s.settled; })) {
      raf = requestAnimationFrame(frame);
    } else {
      running = false;
      raf = 0;
    }
  }

  var raf = 0;

  function kick() {
    dirty = true;
    if (!running) {
      running = true;
      raf = requestAnimationFrame(frame);
    }
  }

  function docPoint(e) {
    return { x: e.clientX + window.scrollX, y: e.clientY + window.scrollY };
  }

  function blocked(el) {
    return !!(el && el.closest && el.closest(INK_WASH_BLOCK_SELECTOR));
  }

  function dropAt(x, y, strength) {
    lastUser = performance.now();
    var jadeFirst = Math.random() < 0.55;
    var main = jadeFirst ? JADE : LAKE;
    var other = jadeFirst ? LAKE : JADE;
    var r = (strength || 1) * (88 + Math.random() * 84);
    addStain({
      x: x,
      y: y,
      color: main,
      maxR: r,
      opacity: 0.12 + Math.random() * 0.04,
      duration: 2300 + Math.random() * 1300
    });
    if (Math.random() < 0.5) {
      var ang = Math.random() * Math.PI * 2;
      var d = r * (0.42 + Math.random() * 0.28);
      var ox = x + Math.cos(ang) * d;
      var oy = y + Math.sin(ang) * d;
      addStain({
        x: ox,
        y: oy,
        color: other,
        maxR: r * 0.64,
        opacity: 0.13,
        duration: 2800 + Math.random() * 800
      });
      addStain({
        x: x + Math.cos(ang) * d * 0.45,
        y: y + Math.sin(ang) * d * 0.45,
        color: WARM,
        maxR: r * 0.3,
        opacity: 0.1,
        duration: 2000,
        lobes: 4
      });
    }
  }

  function onDown(e) {
    if (e.button != null && e.button !== 0) return;
    if (blocked(e.target)) return;
    if (window.getSelection) {
      var sel = window.getSelection();
      if (sel && sel.removeAllRanges) sel.removeAllRanges();
    }
    var p = docPoint(e);
    down = {
      x: p.x,
      y: p.y,
      lastX: p.x,
      lastY: p.y,
      painted: false,
      cancelled: false,
      id: e.pointerId,
      type: e.pointerType || "mouse",
      color: Math.random() < 0.55 ? JADE : LAKE
    };
  }

  function onMove(e) {
    if (!down || e.pointerId !== down.id) return;
    var p = docPoint(e);
    var dist = Math.hypot(p.x - down.x, p.y - down.y);
    if (down.type !== "mouse" && down.type !== "pen") {
      if (dist > TAP) down.cancelled = true;
      return;
    }
    if (blocked(e.target) && !down.painted) {
      down.cancelled = true;
      return;
    }
    var step = 44;
    var lx = down.lastX;
    var ly = down.lastY;
    var moved = Math.hypot(p.x - lx, p.y - ly);
    while (moved >= step) {
      var ang = Math.atan2(p.y - ly, p.x - lx);
      lx += Math.cos(ang) * step;
      ly += Math.sin(ang) * step;
      addStain({
        x: lx,
        y: ly,
        color: down.color,
        maxR: 48 + Math.random() * 24,
        opacity: 0.11,
        duration: 1700 + Math.random() * 600,
        lobes: 5
      });
      down.painted = true;
      lastUser = performance.now();
      moved = Math.hypot(p.x - lx, p.y - ly);
    }
    down.lastX = lx;
    down.lastY = ly;
  }

  function onUp(e) {
    if (!down || (e.pointerId != null && e.pointerId !== down.id)) return;
    if (!down.painted && !down.cancelled) {
      var p = e.clientX != null ? docPoint(e) : { x: down.x, y: down.y };
      if (Math.hypot(p.x - down.x, p.y - down.y) <= TAP + 6) dropAt(down.x, down.y, 1);
    }
    down = null;
  }

  function pointHitsRect(x, y, el) {
    if (!el) return false;
    var r = el.getBoundingClientRect();
    var cx = x - window.scrollX;
    var cy = y - window.scrollY;
    var pad = 12;
    return cx >= r.left - pad && cx <= r.right + pad && cy >= r.top - pad && cy <= r.bottom + pad;
  }

  function ambientTick() {
    if (reduced) return;
    var now = performance.now();
    if (now - lastUser < 4500) return;
    if (stains.length >= 36) return;
    var tries = 8;
    var i;
    for (i = 0; i < tries; i++) {
      var x = window.scrollX + 40 + Math.random() * Math.max(80, viewW - 80);
      var y = window.scrollY + 80 + Math.random() * Math.max(80, viewH - 160);
      if (pointHitsRect(x, y, landing.querySelector(".shiguang-film-stage"))) continue;
      if (pointHitsRect(x, y, landing.querySelector(".shiguang-nav"))) continue;
      var buttons = landing.querySelectorAll(".shiguang-primary, .shiguang-recording");
      var blockedHit = false;
      var b;
      for (b = 0; b < buttons.length; b++) {
        if (pointHitsRect(x, y, buttons[b])) {
          blockedHit = true;
          break;
        }
      }
      if (blockedHit) continue;
      var color = Math.random() < 0.55 ? JADE : LAKE;
      addStain({
        x: x,
        y: y,
        color: color,
        maxR: 52 + Math.random() * 40,
        opacity: 0.07 + Math.random() * 0.03,
        duration: 4000 + Math.random() * 1600,
        lobes: 5
      });
      break;
    }
  }

  function seedAtmosphere() {
    var hero = landing.querySelector(".shiguang-hero");
    if (!hero) return;
    var r = hero.getBoundingClientRect();
    var mobile = r.width < 700;
    var pairX = window.scrollX + r.left + r.width * (mobile ? 0.62 : 0.74);
    var pairY = window.scrollY + r.top + r.height * (mobile ? 0.7 : 0.5);
    var jadeR = Math.min(mobile ? 160 : 230, r.width * (mobile ? 0.42 : 0.28));
    addStain({
      x: pairX,
      y: pairY,
      color: JADE,
      maxR: jadeR,
      opacity: 0.15,
      duration: 3800,
      settled: reduced,
      seed: 11
    });
    addStain({
      x: pairX + jadeR * 0.46,
      y: pairY + jadeR * 0.34,
      color: LAKE,
      maxR: jadeR * 0.68,
      opacity: 0.14,
      duration: 4400,
      settled: reduced,
      seed: 23
    });
    addStain({
      x: pairX + jadeR * 0.22,
      y: pairY + jadeR * 0.18,
      color: WARM,
      maxR: jadeR * 0.28,
      opacity: 0.1,
      duration: 3200,
      settled: reduced,
      seed: 37,
      lobes: 4
    });
    if (!mobile) {
      addStain({
        x: window.scrollX + r.left + r.width * 0.18,
        y: window.scrollY + r.top + r.height * 0.42,
        color: JADE,
        maxR: 170,
        opacity: 0.07,
        duration: 5000,
        settled: reduced,
        seed: 41
      });
    }
  }

  function onScroll() { kick(); }

  resize();
  seedAtmosphere();
  window.addEventListener("resize", resize, { passive: true });
  window.addEventListener("scroll", onScroll, { passive: true });
  document.addEventListener("pointerdown", onDown, { passive: true });
  document.addEventListener("pointermove", onMove, { passive: true });
  document.addEventListener("pointerup", onUp, { passive: true });
  document.addEventListener("pointercancel", onUp, { passive: true });
  if (!reduced) {
    ambientTimer = window.setInterval(ambientTick, 16000);
  }

  return function unmount() {
    window.removeEventListener("resize", resize);
    window.removeEventListener("scroll", onScroll);
    document.removeEventListener("pointerdown", onDown);
    document.removeEventListener("pointermove", onMove);
    document.removeEventListener("pointerup", onUp);
    document.removeEventListener("pointercancel", onUp);
    if (ambientTimer) {
      window.clearInterval(ambientTimer);
      ambientTimer = 0;
    }
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    running = false;
    down = null;
    stains.length = 0;
  };
}
