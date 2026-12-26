(function () {
  'use strict';
  const holiday = document.getElementById('saludo-navidad');
  if (holiday) {
    function updateHoliday() {
      try {
        const parts = new Intl.DateTimeFormat('en-US', {
          timeZone: holiday.dataset.timezone,
          month: 'numeric', day: 'numeric'
        }).formatToParts(new Date());
        const month = Number(parts.find(part => part.type === 'month').value);
        const day = Number(parts.find(part => part.type === 'day').value);
        holiday.hidden = !(month === Number(holiday.dataset.month) &&
          day >= Number(holiday.dataset.startDay) && day <= Number(holiday.dataset.endDay));
      } catch (_) {
        // Fail closed if the timezone or date configuration is invalid.
        holiday.hidden = true;
      }
    }
    updateHoliday();
    document.addEventListener('visibilitychange', updateHoliday);
    // Recheck if a tab remains open across midnight in Chile.
    window.setInterval(updateHoliday, 60000);
  }

  const carousel = document.getElementById('proyectos-portada');
  if (!carousel) return;
  const stage = carousel.querySelector('.b-project-stage');
  const cards = [...stage.querySelectorAll('.b-project-card')];
  const controls = carousel.querySelector('.b-project-controls');
  if (cards.length < 5 || !controls) return;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const toggle = controls.querySelector('[data-project-action="toggle"]');
  const label = toggle.querySelector('[data-project-play-label]');
  const icon = toggle.querySelector('[data-project-icon] path');
  const counter = carousel.querySelector('[data-project-count]');
  const announcement = carousel.querySelector('[data-project-announcement]');
  const interval = 3000, duration = 620;
  let current = 0, timer = 0, frame = 0, tween = null, lastTime = null;
  let playing = !motion.matches, hovering = false, touch = null, inView = true;

  const wrap = i => (i + cards.length) % cards.length;
  const interpolate = (a,b,t) => a + (b-a)*t;
  const canRun = () => playing && !hovering && !touch && inView && !document.hidden;
  const canAnimate = () => tween && (tween.manual ? inView && !document.hidden : canRun());

  function render(manual) {
    cards.forEach((card,index) => {
      card.dataset.slot = index === current ? 'center' : index === wrap(current-1) ? 'left' : index === wrap(current+1) ? 'right' : 'off';
      card.setAttribute('aria-hidden', String(index !== current));
      card.removeAttribute('data-moving');
      card.removeAttribute('data-lead');
      ['--position','--animated-scale','--animated-opacity'].forEach(prop => card.style.removeProperty(prop));
    });
    counter.textContent = String(current+1).padStart(2,'0') + ' / ' + String(cards.length).padStart(2,'0');
    if (manual) announcement.textContent = 'Proyecto ' + (current+1) + ' de ' + cards.length +
      ': ' + cards[current].querySelector('figcaption strong').textContent;
  }

  function sync(delay = interval) {
    clearTimeout(timer); timer = 0;
    if (frame) { cancelAnimationFrame(frame); frame = 0; }
    lastTime = null;
    if (canAnimate()) frame = requestAnimationFrame(tick);
    if (!tween && canRun()) timer = setTimeout(() => move(1,false), typeof delay === 'number' ? delay : interval);
  }

  function finish(announce) {
    current = wrap(current+tween.direction);
    const manual = tween.manual;
    tween = null;
    render(announce && manual);
    sync(manual ? interval : interval-duration);
  }

  function paint(progress) {
    const t = (1-Math.cos(Math.PI*progress))/2;
    for (const {card,from,to} of tween.entries) {
      const scale = p => p === 0 ? 1 : tween.sideScale;
      const opacity = p => p === 0 ? 1 : Math.abs(p) === 1 ? .9 : 0;
      card.style.setProperty('--position', interpolate(from,to,t));
      card.style.setProperty('--animated-scale', interpolate(scale(from),scale(to),t));
      card.style.setProperty('--animated-opacity', interpolate(opacity(from),opacity(to),t));
      card.toggleAttribute('data-lead', t < .5 ? from===0 : to===0);
    }
  }

  function tick(time) {
    frame = 0;
    if (!canAnimate()) { lastTime = null; return; }
    if (lastTime !== null) tween.elapsed += time-lastTime;
    lastTime = time;
    if (tween.elapsed >= duration) { finish(true); return; }
    paint(tween.elapsed / duration);
    frame = requestAnimationFrame(tick);
  }

  function move(direction,manual) {
    if (tween) finish(false);
    if (motion.matches) {
      current = wrap(current+direction); render(manual); sync(); return;
    }
    const entryOffsets = direction===1 ? [-1,0,1,2] : [-2,-1,0,1];
    const entries = entryOffsets.map(from => ({card:cards[wrap(current+from)],from,to:from-direction}));
    const sideScale = Number(getComputedStyle(stage).getPropertyValue('--project-scale')) || .76;
    tween = {direction,manual,elapsed:0,entries,sideScale};
    for (const {card} of entries) card.setAttribute('data-moving','');
    paint(0);
    sync();
  }

  function setPlaying(value) {
    playing = value;
    label.textContent = value ? 'Pausar' : 'Continuar';
    icon.setAttribute('d', value ? 'M5 3h3v14H5zm7 0h3v14h-3z' : 'M6 3l11 7-11 7z');
    sync();
  }

  controls.addEventListener('focusin', e => { if(e.target.matches(':focus-visible')) setPlaying(false); });
  controls.addEventListener('click', e => {
    const button = e.target.closest('[data-project-action]');
    if (!button) return;
    if (button.dataset.projectAction === 'toggle') { setPlaying(!playing); return; }
    setPlaying(false);
    move(button.dataset.projectAction === 'next' ? 1 : -1,true);
  });
  function setHovering(value) {
    if (hovering === value) return;
    hovering = value;
    sync();
  }

  // Al abrir un enlace de ancla, la galería puede quedar debajo de un
  // cursor inmóvil. Solo un movimiento del mouse sobre una tarjeta pausa.
  stage.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    const overCard = cards.some(card => {
      if (card.dataset.slot === 'off' && !card.hasAttribute('data-moving')) return false;
      const rect = card.getBoundingClientRect();
      return e.clientX >= rect.left && e.clientX <= rect.right &&
             e.clientY >= rect.top && e.clientY <= rect.bottom;
    });
    setHovering(overCard);
  });
  stage.addEventListener('pointerleave', e => {
    if (e.pointerType === 'mouse') setHovering(false);
  });
  stage.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' || touch || !e.isPrimary) return;
    touch = {id:e.pointerId,x:e.clientX,y:e.clientY};
    sync();
  });
  function release(e) {
    if (!touch || touch.id !== e.pointerId) return;
    const x = e.clientX-touch.x, y = e.clientY-touch.y;
    touch = null;
    if (e.type==='pointerup' && Math.abs(x)>45 && Math.abs(x)>1.4*Math.abs(y)) {
      move(x<0 ? 1 : -1,true);
    } else sync();
  }
  window.addEventListener('pointerup',release);
  window.addEventListener('pointercancel',release);
  window.addEventListener('blur', () => { hovering=false; touch=null; sync(); });
  document.addEventListener('visibilitychange',sync);
  motion.addEventListener?.('change', e => { if(e.matches) { if(tween) finish(false); setPlaying(false); } });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => { inView=entry.isIntersecting; sync(); }).observe(carousel);
  }
  render(false);
  controls.hidden = false;
  setPlaying(playing);
})();
