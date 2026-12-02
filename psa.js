if (matchMedia('(prefers-reduced-motion: no-preference)').matches) {
  document.documentElement.classList.add('motion-initializing');
}

document.addEventListener('DOMContentLoaded', () => {
  const page = document.querySelector('.case');
  const cursor = document.querySelector('.case-cursor');
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)');
  const hideCursor = () => document.body.classList.remove('case-pointer-active');

  page.addEventListener('pointermove', event => {
    if (!finePointer.matches || event.pointerType !== 'mouse') {
      hideCursor();
      return;
    }
    cursor.style.transform = 'translate(' + event.clientX + 'px, ' + event.clientY + 'px)';
    document.body.classList.add('case-pointer-active');
  }, {passive: true});
  page.addEventListener('pointerleave', hideCursor);
  page.addEventListener('pointercancel', hideCursor);
  finePointer.addEventListener('change', hideCursor);
  window.addEventListener('blur', hideCursor);

  const chapters = [...page.querySelectorAll('.chapter')];
  const clock = page.querySelector('[data-clock]');
  const reports = page.querySelector('[data-reports]');
  const reduction = matchMedia('(prefers-reduced-motion: reduce)');
  const svgNS = 'http://www.w3.org/2000/svg';
  const typing = new Map();
  let activeAnimations = [];
  let reportsReady = false;
  const waitingForReports = new Set();
  const scenePlayback = new Map();

  function prepareText() {
    for (const chapter of chapters) {
      const defs = document.createElementNS(svgNS, 'defs');
      chapter.querySelector('svg').prepend(defs);
      for (const text of chapter.querySelectorAll('[data-type]')) {
        const lines = [...text.querySelectorAll(':scope > tspan')];
        let offset = Number(text.dataset.delay || 200);
        const steps = [];
        for (const line of lines) {
          const box = line.getBBox();
          if (!box.width || !line.textContent.trim()) continue;
          const clip = document.createElementNS(svgNS, 'clipPath');
          const reveal = document.createElementNS(svgNS, 'rect');
          clip.id = 'typing-' + defs.parentNode.id + '-' + defs.childElementCount;
          reveal.setAttribute('x', box.x - 2);
          reveal.setAttribute('y', box.y - 2);
          reveal.setAttribute('width', box.width + 4);
          reveal.setAttribute('height', box.height + 4);
          clip.append(reveal);
          defs.append(clip);
          const count = Array.from(line.textContent.trim()).length;
          const duration = text.hasAttribute('data-letter') ? 28 : Math.min(900, Math.max(120, count * 21));
          steps.push({line, clip, reveal, duration, count, offset, width: box.width + 4});
          offset += duration;
        }
        typing.set(text, steps);
      }
    }
  }

  function runTyping(chapter) {
    for (const text of chapter.querySelectorAll('[data-type]')) {
      for (const step of typing.get(text) || []) {
        const animation = step.reveal.animate(
          [{width: '0px'}, {width: step.width + 'px'}],
          {duration: step.duration, delay: step.offset, fill: 'both', easing: 'steps(' + step.count + ', end)'}
        );
        animation.onfinish = () => {
          step.line.removeAttribute('clip-path');
          animation.cancel();
          activeAnimations = activeAnimations.filter(item => item !== animation);
        };
        activeAnimations.push(animation);
      }
    }
  }

  const structure = page.querySelector('#psa-wireframes-art');
  const structureRows = [
    {offset: 0, screens: structure.querySelectorAll('[data-structure-row="top"]')},
    {offset: 1080, screens: structure.querySelectorAll('[data-structure-row="bottom"]')}
  ];
  let structureFrame = 0;

  function updateStructure() {
    structureFrame = 0;
    const bounds = structure.getBoundingClientRect();
    const scale = bounds.height / structure.viewBox.baseVal.height;

    for (const row of structureRows) {
      const rowTop = bounds.top + row.offset * scale;
      const start = innerHeight * 0.9;
      const distance = Math.min(innerHeight * 0.75, 960 * scale);
      if (rowTop >= start && !row.animations) continue;

      if (!row.animations) {
        row.animations = [...row.screens].flatMap(screen => {
          screen.classList.add('played');
          drawStructure(screen);
          return screen.getAnimations({subtree: true});
        });
        for (const animation of row.animations) animation.pause();
        row.duration = Math.max(...row.animations.map(animation => animation.effect.getComputedTiming().endTime));
      }

      const progress = Math.max(0, Math.min(1, (start - rowTop) / distance));
      if (row.progress === progress) continue;
      row.progress = progress;
      for (const animation of row.animations) animation.currentTime = progress * row.duration;
    }
  }

  function scheduleStructure() {
    if (!structureFrame) structureFrame = requestAnimationFrame(updateStructure);
  }

  function drawStructure(screen) {
    const content = screen.querySelector('[data-structure-content]');
    const frame = screen.getBoundingClientRect();
    const entry = screen.getAnimations().find(animation => animation.animationName === 'structure-enter');
    const entryDuration = entry.effect.getTiming().duration;
    const elements = content.querySelectorAll('path, rect, line, polyline, circle, ellipse, text, image, use');

    const drawings = [];
    for (const element of elements) {
      if (element.closest('defs, mask, clipPath')) continue;

      // Client coordinates account for translated SVG layers, unlike a local bounding box.
      const bounds = element.getBoundingClientRect();
      const row = Math.max(0, Math.min(1, (bounds.top - frame.top) / frame.height));
      const column = Math.max(0, Math.min(1, (bounds.left - frame.left) / frame.width));
      const box = element.getBBox();
      const style = getComputedStyle(element);
      let keyframes;
      let duration = 420;
      let easing = 'linear';
      let delay = entryDuration + Math.floor(row * 12) * 145 + column * 140;

      if (style.stroke !== 'none' && style.fill === 'none' && element.getTotalLength) {
        const length = element.getTotalLength();
        keyframes = [
          {strokeDasharray: length, strokeDashoffset: length},
          {strokeDasharray: length, strokeDashoffset: 0}
        ];
      } else if (element.matches('path, rect') && Math.min(box.width, box.height) <= 4 && Math.max(box.width, box.height) >= 12) {
        const hiddenEdge = box.width >= box.height ? 'inset(-2px 100% -2px -2px)' : 'inset(-2px -2px 100% -2px)';
        keyframes = [{clipPath: hiddenEdge}, {clipPath: 'inset(-2px)'}];
      } else {
        // Put labels and filled shapes in place after the lines in their band.
        keyframes = [{opacity: 0}, {opacity: style.opacity}];
        delay += duration;
        duration = 1;
        easing = 'steps(1, end)';
      }

      drawings.push({element, keyframes, duration, delay, easing});
    }

    for (const {element, keyframes, duration, delay, easing} of drawings) {
      element.animate(keyframes, {duration, delay, easing, fill: 'backwards'});
    }
  }

  function playScene(target) {
    if (target.classList.contains('played')) return;
    if (target.closest('[data-reports]') && !reportsReady) {
      waitingForReports.add(target);
      return;
    }
    const prerequisite = target.dataset.after;
    if (prerequisite && !scenePlayback.get(prerequisite)?.done) {
      const earlier = page.querySelector('[data-scene="' + prerequisite + '"]');
      playScene(earlier);
      scenePlayback.get(prerequisite).finished.then(() => {
        if (!reduction.matches) playScene(target);
      });
      return;
    }
    target.classList.add('played');
    const chapter = target.closest('.chapter');
    const prefix = target.dataset.scene;
    const beats = [];
    for (const beat of chapter.querySelectorAll('[data-beat^="' + prefix + ':"]')) {
      beat.classList.add('beat-ready');
      const index = Number(beat.dataset.beat.split(':').at(-1));
      const effects = {
        reveal: [{opacity: 0, translate: '0 7px'}, {opacity: 1, translate: '0 0'}],
        focus: [{opacity: 1}, {opacity: .62, offset: .36}, {opacity: 1}],
        pulse: [{opacity: 0}, {opacity: 1, offset: .42}, {opacity: 0}]
      };
      const animation = beat.animate(effects[beat.dataset.effect], {
        duration: 540, delay: 600 + index * 560,
        easing: 'ease', fill: beat.dataset.effect === 'reveal' ? 'backwards' : 'none'
      });
      animation.onfinish = () => {activeAnimations = activeAnimations.filter(item => item !== animation);};
      activeAnimations.push(animation);
      beats.push(animation.finished);
    }
    const playback = {done: false, finished: Promise.allSettled(beats)};
    scenePlayback.set(prefix, playback);
    playback.finished.then(() => {playback.done = true;});
  }

  const commentField = page.querySelector('[data-comment-field]');
  const commentVisibility = new IntersectionObserver(([entry]) => {
    commentField.classList.toggle('comment-active', entry.isIntersecting);
    if (entry.isIntersecting) commentField.classList.add('comment-started');
  }, {threshold: 0.25});

  const scenes = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
      scenes.unobserve(entry.target);
      playScene(entry.target);
    }
  }, {threshold: .15});

  const sections = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
      sections.unobserve(entry.target);
      enter(entry.target);
    }
  }, {threshold: .075});

  const clockVisibility = new IntersectionObserver(([entry]) => {
    clock.classList.toggle('in-view', entry.isIntersecting);
  });

  function enter(chapter) {
    if (chapter.classList.contains('entered')) return;
    chapter.classList.add('entered');
    const gridSegments=chapter.querySelectorAll('[data-grid-wave] path');
    if(gridSegments.length){
      const strokes=[...gridSegments].flatMap(segment=>segment.getAnimations());
      Promise.allSettled(strokes.map(stroke=>stroke.finished)).then(()=>chapter.classList.add('grid-settled'));
    }
    runTyping(chapter);
    if (chapter === clock) {
      for (const hand of chapter.querySelectorAll('[data-hand]')) hand.classList.add('ticking');
    }
    if (chapter === reports) {
      const contours = [...chapter.querySelectorAll('[data-motion="circle"]')];
      const drawing = contours.flatMap(contour => contour.getAnimations());
      Promise.allSettled(drawing.map(animation => animation.finished)).then(() => {
        reportsReady = true;
        for (const target of waitingForReports) playScene(target);
        waitingForReports.clear();
      });
    }
  }

  function visibleDocument() {
    clock.classList.toggle('running', !document.hidden);
  }

  function finishWithoutMotion() {
    page.classList.remove('motion-ready');
    window.removeEventListener('scroll', scheduleStructure);
    window.removeEventListener('resize', scheduleStructure);
    cancelAnimationFrame(structureFrame);
    structureFrame = 0;
    for (const row of structureRows) {
      for (const animation of row.animations || []) animation.cancel();
    }
    commentVisibility.disconnect();
    scenes.disconnect();
    sections.disconnect();
    clockVisibility.disconnect();
    for (const animation of activeAnimations) animation.cancel();
    activeAnimations = [];
    for (const steps of typing.values()) for (const {line} of steps) line.removeAttribute('clip-path');
    document.documentElement.classList.remove('motion-initializing');
  }

  function start() {
    if (reduction.matches) return finishWithoutMotion();
    prepareText();
    for (const steps of typing.values()) for (const {line, clip} of steps) {
      line.setAttribute('clip-path', 'url(#' + clip.id + ')');
      clip.firstChild.style.width = '0px';
    }
    page.classList.add('motion-ready');
    document.documentElement.classList.remove('motion-initializing');
    for (const chapter of chapters.slice(1)) sections.observe(chapter);
    for (const scene of page.querySelectorAll('[data-scene]:not([data-structure-row])')) scenes.observe(scene);
    window.addEventListener('scroll', scheduleStructure, {passive: true});
    window.addEventListener('resize', scheduleStructure);
    scheduleStructure();
    commentVisibility.observe(commentField);
    clockVisibility.observe(clock);
    visibleDocument();
    requestAnimationFrame(() => enter(chapters[0]));
  }

  document.addEventListener('visibilitychange', visibleDocument);
  reduction.addEventListener('change', event => {if (event.matches) finishWithoutMotion();});
  document.fonts.ready.then(start).catch(error => {
    finishWithoutMotion();
    console.error(error);
  });
}, {once: true});
