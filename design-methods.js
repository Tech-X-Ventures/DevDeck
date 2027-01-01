/* DevDeck — 7 design methods behaviour, 1 Jan 2027.
   Hand-written equivalents: CSS 3D tilt (not Three.js),
   IntersectionObserver reveal (not GSAP). Login/landing only. */
(function () {
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var fine = window.matchMedia('(pointer: fine)').matches;
  var card = document.querySelector('.login-card');
  if (!card) return;
  if (!reduced) {
    card.classList.add('dm-reveal');
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
          if (e.isIntersecting) { e.target.classList.add('dm-in'); io.disconnect(); }
        });
      }, { threshold: 0.05, rootMargin: '80px' });
      io.observe(card);
    } else {
      card.classList.add('dm-in');
    }
  }
  if (reduced || !fine) return;
  var raf = null;
  card.addEventListener('pointermove', function (ev) {
    if (raf) return;
    raf = requestAnimationFrame(function () {
      raf = null;
      var r = card.getBoundingClientRect();
      var x = (ev.clientX - r.left) / r.width - 0.5;
      var y = (ev.clientY - r.top) / r.height - 0.5;
      card.style.setProperty('--dm-ry', (x * 8).toFixed(2) + 'deg');
      card.style.setProperty('--dm-rx', (-y * 8).toFixed(2) + 'deg');
    });
  });
  card.addEventListener('pointerleave', function () {
    card.style.setProperty('--dm-rx', '0deg');
    card.style.setProperty('--dm-ry', '0deg');
  });
})();
