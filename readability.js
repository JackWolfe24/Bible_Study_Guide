/* ===================================================================
   READABILITY — Visual & navigational enhancements for long chapters.
   - Top progress bar
   - Reading time badges per section
   - Auto-generated section summary cards
   - Drop caps on opening paragraphs
   - Section-level collapse on h2 click
   - Focused reading mode (one section at a time)
   - Floating "back to top" button
   =================================================================== */

(function () {
  'use strict';

  let focusMode = false;
  let allSectionIds = [];

  // ---------------------------------------------------------------------
  // Wrap each section's content in a div.section-content
  // (skipping any leading p.sub which stays beside the h2)
  // ---------------------------------------------------------------------
  function wrapSections() {
    const main = document.querySelector('main');
    if (!main) return;
    const h2s = Array.from(main.querySelectorAll('h2.section'));
    h2s.forEach(h2 => {
      if (h2.dataset.wrapped === 'yes') return;
      h2.dataset.wrapped = 'yes';
      allSectionIds.push(h2.id);

      // Find the first element to start wrapping (skip h2 and any p.sub)
      let cursor = h2.nextElementSibling;
      if (cursor && cursor.classList && cursor.classList.contains('sub')) {
        cursor = cursor.nextElementSibling;
      }
      if (!cursor) return;

      // Collect all elements until next h2.section
      const items = [];
      let el = cursor;
      while (el && !(el.tagName === 'H2' && el.classList.contains('section'))) {
        const next = el.nextElementSibling;
        items.push(el);
        el = next;
      }
      if (items.length === 0) return;

      const wrapper = document.createElement('div');
      wrapper.className = 'section-content';
      wrapper.dataset.sectionId = h2.id;
      // Place wrapper just before the first content item, then move items in
      items[0].parentNode.insertBefore(wrapper, items[0]);
      items.forEach(it => wrapper.appendChild(it));
    });
  }

  // ---------------------------------------------------------------------
  // Calculate reading time per section and append a badge to each h2
  // ---------------------------------------------------------------------
  function addReadingTimes() {
    document.querySelectorAll('h2.section').forEach(h2 => {
      const wrapper = findContentWrapper(h2);
      if (!wrapper) return;
      const text = wrapper.innerText || wrapper.textContent || '';
      const words = text.trim().split(/\s+/).filter(Boolean).length;
      const minutes = Math.max(1, Math.round(words / 200));
      if (h2.querySelector('.section-time')) return;
      const badge = document.createElement('span');
      badge.className = 'section-time';
      badge.title = `${words} words · approx ${minutes} min at 200 wpm`;
      badge.innerHTML = `<span class="section-time-icon">⏱</span> ${minutes} min`;
      h2.appendChild(badge);
    });
  }

  function findContentWrapper(h2) {
    let el = h2.nextElementSibling;
    while (el) {
      if (el.classList && el.classList.contains('section-content')) return el;
      if (el.tagName === 'H2' && el.classList.contains('section')) return null;
      el = el.nextElementSibling;
    }
    return null;
  }

  // ---------------------------------------------------------------------
  // Auto-generated section summary card from h3 subheadings
  // ---------------------------------------------------------------------
  function injectSummaryCards() {
    document.querySelectorAll('h2.section').forEach(h2 => {
      const wrapper = findContentWrapper(h2);
      if (!wrapper) return;
      // Find h3 elements in the wrapper, dedupe, take up to 7
      const h3s = Array.from(wrapper.querySelectorAll('h3'))
        .map(h => h.textContent.trim())
        .filter(t => t.length > 2);
      const unique = [...new Set(h3s)];
      if (unique.length < 3) return; // not worth a summary card

      const card = document.createElement('div');
      card.className = 'section-summary';
      const items = unique.slice(0, 7).map(t => `<li>${escapeHtml(t)}</li>`).join('');
      card.innerHTML = `
        <div class="section-summary-label">In this section</div>
        <ul>${items}</ul>
      `;
      wrapper.insertBefore(card, wrapper.firstChild);
    });
  }

  function escapeHtml(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // ---------------------------------------------------------------------
  // Drop cap on the first content paragraph of each section
  // ---------------------------------------------------------------------
  function applyDropCaps() {
    document.querySelectorAll('h2.section').forEach(h2 => {
      const wrapper = findContentWrapper(h2);
      if (!wrapper) return;
      // Find the first <p> in the wrapper that isn't inside a special container
      const candidates = wrapper.querySelectorAll(':scope > p, :scope > .section-summary + p');
      let target = null;
      for (const p of candidates) {
        if (p.classList.contains('sub')) continue;
        const text = (p.textContent || '').trim();
        if (text.length < 30) continue;
        // Skip if inside a panel/word-card/scripture
        if (p.closest('.panel, .word-card, .scripture, .verse-block, .pullquote, .section-summary')) continue;
        target = p;
        break;
      }
      if (target && !target.classList.contains('section-opener')) {
        target.classList.add('section-opener');
      }
    });
  }

  // ---------------------------------------------------------------------
  // Section-level collapse: click h2 to toggle the wrapper hidden
  // ---------------------------------------------------------------------
  function enableSectionCollapse() {
    document.querySelectorAll('h2.section').forEach(h2 => {
      h2.classList.add('collapsible');
      h2.addEventListener('click', (e) => {
        // Don't toggle when clicking the time badge or another interactive element
        if (e.target.closest('.section-time, a, button')) return;
        // Don't toggle when in focus mode (focus mode manages visibility itself)
        if (focusMode) return;
        const wrapper = findContentWrapper(h2);
        if (!wrapper) return;
        const isCollapsed = h2.classList.toggle('collapsed');
        wrapper.classList.toggle('collapsed', isCollapsed);
        // Also collapse the p.sub if it's between the h2 and wrapper
        const sub = h2.nextElementSibling;
        if (sub && sub.classList.contains('sub')) {
          sub.classList.toggle('collapsed', isCollapsed);
        }
      });
    });
  }

  // ---------------------------------------------------------------------
  // Top progress bar
  // ---------------------------------------------------------------------
  function buildProgressBar() {
    const bar = document.createElement('div');
    bar.className = 'progress-bar-top';
    document.body.appendChild(bar);
    const update = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const pct = max > 0 ? (window.scrollY / max) * 100 : 0;
      bar.style.width = `${Math.min(100, Math.max(0, pct))}%`;
    };
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update, { passive: true });
    update();
  }


  // ---------------------------------------------------------------------
  // Focused reading mode — show only one section at a time
  // ---------------------------------------------------------------------
  function buildFocusMode() {
    // Build floating focus toggle button
    const toggle = document.createElement('button');
    toggle.className = 'focus-toggle';
    toggle.title = 'Focused reading mode';
    toggle.setAttribute('aria-label', 'Focused reading mode');
    toggle.innerHTML = '<span class="focus-icon">⊞</span>';
    document.body.appendChild(toggle);

    // Build focus nav toolbar (hidden by default)
    const nav = document.createElement('div');
    nav.className = 'focus-nav';
    nav.innerHTML = `
      <button class="focus-prev" title="Previous section">‹ Previous</button>
      <div class="focus-current">
        <div class="focus-label">Section</div>
        <div class="focus-title">—</div>
      </div>
      <button class="focus-next" title="Next section">Next ›</button>
      <button class="focus-exit" title="Exit focused reading">✕</button>
    `;
    document.body.appendChild(nav);

    toggle.addEventListener('click', () => {
      enterFocusMode();
    });
    nav.querySelector('.focus-prev').addEventListener('click', () => navigate(-1));
    nav.querySelector('.focus-next').addEventListener('click', () => navigate(1));
    nav.querySelector('.focus-exit').addEventListener('click', exitFocusMode);

    // Hijack TOC clicks in focus mode to switch sections
    document.querySelectorAll('aside.toc a').forEach(a => {
      a.addEventListener('click', (e) => {
        if (!focusMode) return;
        const hash = a.getAttribute('href') || '';
        if (!hash.startsWith('#')) return;
        const id = hash.slice(1);
        const target = document.getElementById(id);
        if (!target) return;
        // Find which top-level section this anchor belongs to
        const h2 = findOwningH2(target);
        if (h2) {
          e.preventDefault();
          setActiveSection(h2.id);
        }
      });
    });
  }

  function findOwningH2(element) {
    if (element.tagName === 'H2' && element.classList.contains('section')) return element;
    const content = element.closest('.section-content');
    if (content) {
      let prev = content.previousElementSibling;
      while (prev) {
        if (prev.tagName === 'H2' && prev.classList.contains('section')) return prev;
        prev = prev.previousElementSibling;
      }
    }
    return null;
  }

  function enterFocusMode() {
    // STEP 1: While the page is still in its full (non-focus) layout, detect
    // which section the user is currently looking at. Compare each h2's top
    // to where the viewport is and pick the last one above a small offset.
    let activeId = allSectionIds[0];
    // Use a threshold a bit above the viewport top so a section "just below"
    // the viewport counts as the current one when the user is reading its
    // last paragraph.
    const threshold = Math.max(160, window.innerHeight * 0.25);
    for (const id of allSectionIds) {
      const el = document.getElementById(id);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.top < threshold) {
        activeId = id;
      } else {
        break;
      }
    }
    // STEP 2: Apply focus mode now that we know which section to show.
    focusMode = true;
    document.body.classList.add('focus-mode');
    setActiveSection(activeId);
  }

  function exitFocusMode() {
    focusMode = false;
    document.body.classList.remove('focus-mode');
    document.querySelectorAll('.focus-active').forEach(el => el.classList.remove('focus-active'));
  }

  function setActiveSection(id) {
    // Clear all
    document.querySelectorAll('.focus-active').forEach(el => el.classList.remove('focus-active'));
    const h2 = document.getElementById(id);
    if (!h2) return;
    h2.classList.add('focus-active');
    // Also mark p.sub if present
    const sub = h2.nextElementSibling;
    if (sub && sub.classList && sub.classList.contains('sub')) {
      sub.classList.add('focus-active');
    }
    const wrapper = findContentWrapper(h2);
    if (wrapper) wrapper.classList.add('focus-active');
    // Update toolbar
    const idx = allSectionIds.indexOf(id);
    const titleEl = document.querySelector('.focus-title');
    const labelEl = document.querySelector('.focus-label');
    if (titleEl) {
      const titleText = h2.cloneNode(true);
      // Remove the section-time badge before reading text
      titleText.querySelectorAll('.section-time').forEach(t => t.remove());
      titleEl.textContent = (titleText.textContent || '').replace(/^§\s*\d+\s*/, '').trim();
    }
    if (labelEl) labelEl.textContent = `§ ${idx + 1} of ${allSectionIds.length}`;
    const prevBtn = document.querySelector('.focus-prev');
    const nextBtn = document.querySelector('.focus-next');
    if (prevBtn) prevBtn.disabled = idx <= 0;
    if (nextBtn) nextBtn.disabled = idx >= allSectionIds.length - 1;
    // Scroll the h2 into view
    h2.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function navigate(direction) {
    const currentActive = document.querySelector('h2.section.focus-active');
    if (!currentActive) return;
    const idx = allSectionIds.indexOf(currentActive.id);
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= allSectionIds.length) return;
    setActiveSection(allSectionIds[targetIdx]);
  }

  // ---------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------
  function init() {
    wrapSections();
    addReadingTimes();
    injectSummaryCards();
    applyDropCaps();
    enableSectionCollapse();
    buildProgressBar();
    buildFocusMode();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
