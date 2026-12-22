(function () {
  'use strict';
  const holiday = document.getElementById('saludo-navidad');
  // Fechas en hora de Chile continental. Se oculta automáticamente al terminar Navidad.
  const now = Date.now();
  if (holiday && now >= Date.parse('2026-12-20T00:00:00-03:00') &&
      now < Date.parse('2026-12-27T00:00:00-03:00')) holiday.hidden = false;

  const carousel = document.getElementById('proyectos-portada');
  if (!carousel) return;
  const stages = [...carousel.querySelectorAll('.b-project-card')];
  const controls = carousel.querySelector('.b-project-controls');
  if (stages.length < 3 || !controls) return;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const pause = controls.querySelector('[data-project-action="toggle"]');
  const playLabel = pause.querySelector('[data-project-play-label]');
  const icon = pause.querySelector('[data-project-icon] path');
  const counter = carousel.querySelector('[data-project-count]');
  const announcement = carousel.querySelector('[data-project-announcement]');
  const stage = carousel.querySelector('.b-project-stage');
  const cycle = 3000;
  let current = 0, timer = 0;
  let playing = !motion.matches, hover = false, visible = true;

  function wrap(i) { return (i + stages.length) % stages.length; }
  function render(manual) {
    const left = wrap(current - 1);
    const right = wrap(current + 1);
    stages.forEach((slide, index) => {
      slide.dataset.slot = index === current ? 'center' : index === left ? 'left' : index === right ? 'right' : 'off';
      slide.setAttribute('aria-hidden', String(index !== current));
    });
    counter.textContent = String(current + 1).padStart(2,'0') + ' / ' + String(stages.length).padStart(2,'0');
    if (manual) announcement.textContent = 'Proyecto ' + (current + 1) + ' de ' + stages.length +
      ': ' + stages[current].querySelector('figcaption strong').textContent;
  }
  function schedule() {
    window.clearTimeout(timer);
    if (playing && !hover && visible && !document.hidden) {
      timer = window.setTimeout(() => { current = wrap(current + 1); render(false); schedule(); }, cycle);
    }
  }
  function setPlaying(next) {
    playing = next;
    playLabel.textContent = next ? 'Pausar' : 'Continuar';
    icon.setAttribute('d', next ? 'M5 3h3v14H5zm7 0h3v14h-3z' : 'M6 3l11 7-11 7z');
    schedule();
  }
  // Keyboard users get a stable slide as soon as they navigate to the controls.
  controls.addEventListener('focusin', (event) => {
    if (event.target.matches(':focus-visible')) setPlaying(false);
  });
  controls.addEventListener('click', (event) => {
    const button = event.target.closest('[data-project-action]');
    if (!button) return;
    const action = button.dataset.projectAction;
    if (action === 'toggle') { setPlaying(!playing); return; }
    setPlaying(false);
    current = wrap(current + (action === 'next' ? 1 : -1));
    render(true);
  });
  stage.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'mouse') { hover = true; schedule(); }
  });
  stage.addEventListener('pointerleave', () => { hover = false; schedule(); });
  document.addEventListener('visibilitychange', schedule);
  motion.addEventListener?.('change', (event) => { if (event.matches) setPlaying(false); });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; schedule(); }).observe(carousel);
  }
  render(false);
  controls.hidden = false;
  setPlaying(playing);
})();
