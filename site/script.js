// The page's manners, as on mayfly-labs.dev: sections that slide in, a bar that turns to paper, arrow keys that
// step between sections, and a mayfly that flies off when you reach for it.

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

function revealOnScroll() {
  const seen = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('in');
      seen.unobserve(entry.target);
    }
  }, { threshold: 0.08 });
  document.querySelectorAll('.reveal').forEach((el) => seen.observe(el));
}

function navOnScroll() {
  const nav = document.querySelector('.nav');
  const update = () => nav.classList.toggle('scrolled', scrollY > 8);
  addEventListener('scroll', update, { passive: true });
  update();
}

// The left and right arrow keys step back and forth a section, like slides.
// They leave alone anything that uses the arrows itself: text fields, sideways scrollers, and full screen.
function arrowKeys() {
  const sections = [...new Set(document.querySelectorAll('#top, main > section, .close'))];
  const nav = () => parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
  let aim = null;
  let settle;
  // Where a section starts on the page, leaving out the slide-up it does while it is revealed.
  const top = (el) => { let y = 0; for (; el; el = el.offsetParent) y += el.offsetTop; return y; };
  addEventListener('keydown', (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || document.fullscreenElement) return;
    for (let el = event.target; el instanceof Element && el !== document.documentElement; el = el.parentElement) {
      if (el.matches('input, textarea, select, [contenteditable], video')) return;
      if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return;
    }
    // The section in view is the last one whose top has reached just under the nav,
    // unless a press is still scrolling: then quick presses count on from where that one is going.
    let here = aim;
    if (here === null) {
      here = 0;
      sections.forEach((section, i) => { if (top(section) <= scrollY + nav() + 2) here = i; });
    }
    aim = Math.max(0, Math.min(sections.length - 1, here + step));
    event.preventDefault();
    scrollTo({ top: top(sections[aim]) - nav() });
    clearTimeout(settle);
    settle = setTimeout(() => { aim = null; }, 1200);
  });
  addEventListener('scrollend', () => { clearTimeout(settle); aim = null; });
}

// Hovering over the mayfly (or tapping it) sends it off: it flies an arc over the pond and hangs somewhere else,
// facing the way it flew, with its reflection under it. It stays put for visitors who asked for less motion.
async function mayfly() {
  if (reducedMotion) return;
  const figure = document.querySelector('.scene');
  const img = figure.querySelector('img');
  // The drawing has to be part of the page to be moved. Without it, say from a file, the picture stays.
  let svg;
  try {
    const response = await fetch(img.src);
    if (!response.ok) return;
    svg = new DOMParser().parseFromString(await response.text(), 'image/svg+xml').documentElement;
  } catch { return; }
  img.replaceWith(document.adoptNode(svg));

  const fly = svg.querySelector('.flyer');
  const mirror = svg.querySelector('.mirror');
  if (!fly?.animate) return;
  // In the drawing's units: the mayfly's middle, its reflection's, and how far to either side it may go.
  const MIDDLE = [353, 216];
  const BELOW = [353, 373];
  const LEFT = -130;
  const RIGHT = 80;
  let at = 0;
  let face = 1; // 1 faces left, as drawn; -1 faces right.
  let flying = false;

  const place = ([cx, cy], x, y, pitch, facing) =>
    `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) translate(${cx}px, ${cy}px) rotate(${pitch.toFixed(2)}deg) scaleX(${facing}) translate(${-cx}px, ${-cy}px)`;
  const ease = (t) => (1 - Math.cos(Math.PI * t)) / 2;

  function takeOff() {
    if (flying) return;
    flying = true;
    let to;
    do to = LEFT + Math.random() * (RIGHT - LEFT); while (Math.abs(to - at) < 70);
    const dx = to - at;
    const lift = 60 + Math.abs(dx) * 0.2;
    face = dx < 0 ? 1 : -1;

    const steps = 60;
    const path = [];
    for (let i = 0; i <= steps; i++) {
      const t = ease(i / steps);
      const x = at + dx * t;
      const y = -lift * Math.sin(Math.PI * t) + Math.sin(t * Math.PI * 3) * 5 * Math.sin(t * Math.PI);
      const pitch = -face * Math.cos(Math.PI * t) * 12 * Math.sin(Math.PI * i / steps);
      path.push({ x, y, pitch });
    }
    const timing = { duration: 1700 + Math.abs(dx) * 3, easing: 'linear', fill: 'forwards' };
    const beat = 'beat 70ms ease-in-out infinite alternate';
    for (const el of [fly, mirror]) el.style.setProperty('--wing', beat);
    const above = fly.animate(path.map(({ x, y, pitch }) => ({ transform: place(MIDDLE, x, y, pitch, face) })), timing);
    const below = mirror.animate(path.map(({ x, y, pitch }) => ({ transform: place(BELOW, x, y * -0.45, -pitch, face) })), timing);
    above.onfinish = () => {
      // Settle in the new spot, then let the flight go.
      at = to;
      fly.style.transform = place(MIDDLE, at, 0, 0, face);
      mirror.style.transform = place(BELOW, at, 0, 0, face);
      above.cancel();
      below.cancel();
      setTimeout(() => {
        for (const el of [fly, mirror]) el.style.removeProperty('--wing');
        flying = false;
      }, 180);
    };
  }

  fly.addEventListener('pointerenter', takeOff);
  fly.addEventListener('click', takeOff);
}

revealOnScroll();
navOnScroll();
arrowKeys();
mayfly();
