/* Number Quest: SQ.drag, a tiny Pointer Events drag helper (finger or mouse).

   var off = SQ.drag.attach(el, {
     targets:  function () { return [Element, ...]; },  // valid drop targets, asked when a drag starts and again on drop
     onStart:  function () {},          // a real drag began (moved past ~8px)
     onTap:    function (ev) {},        // press + release without real movement: NOT a drag (use for tap-to-pick)
     onDrop:   function (target, ev) {} // drag released; target = nearest valid target within `radius` px of the
                                        // pointer, or null. Re-parent/re-render the element here. Return false to
                                        // refuse the drop: the element then glides back to where it came from.
     disabled: function () { return false; },  // optional: true = ignore presses (locked items)
     radius:   56,                      // forgiving snap distance in px (distance to the target's rectangle)
     snap:     true                     // after an accepted drop, glide from the drop point to the new home
   });                                  // returns off(): removes listeners and resets styles
   Hovered targets get class "is-over" while dragging; the dragged element gets "is-dragging".

   SQ.drag.nearest(x, y, els, radius) -> nearest element within radius of a viewport point, or null
   SQ.drag.flip(el, fromRect, ms)     -> glide an element that was just re-parented from where it used to be

   The draggable should be position: static or relative. A drag moves it with transform only (no layout). */
(function () {
  'use strict';
  var SQ = window.SQ = window.SQ || {};
  var THRESHOLD = 8;
  var live = [];   // cancel functions of every attached draggable, so the shell can let go of a drag in progress (rotate card)

  function gap(r, x, y) {
    var dx = Math.max(r.left - x, 0, x - r.right), dy = Math.max(r.top - y, 0, y - r.bottom);
    return Math.sqrt(dx * dx + dy * dy);
  }
  function nearest(x, y, els, radius) {
    var best = null, bd = Infinity;
    for (var i = 0; i < els.length; i++) {
      var d = gap(els[i].getBoundingClientRect(), x, y);
      if (d <= radius && d < bd) { bd = d; best = els[i]; }
    }
    return best;
  }
  function reset(el) {
    el.style.transition = ''; el.style.transform = ''; el.style.zIndex = ''; el.style.position = '';
    el.style.willChange = '';
  }
  function flip(el, from, ms) {
    var to = el.getBoundingClientRect();
    var dx = (from.left + from.width / 2) - (to.left + to.width / 2);
    var dy = (from.top + from.height / 2) - (to.top + to.height / 2);
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    ms = ms || 260;
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    el.style.transition = 'none';
    el.style.zIndex = '900';
    el.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
    void el.offsetWidth;
    el.style.transition = 'transform ' + ms + 'ms cubic-bezier(.2,.8,.3,1)';
    el.style.transform = '';
    setTimeout(function () { reset(el); }, ms + 40);
  }

  function attach(el, o) {
    o = o || {};
    var radius = o.radius || 56;
    var st = null, timer = null, over = null;
    el.style.touchAction = 'none';
    el.style.webkitUserSelect = 'none'; el.style.userSelect = 'none'; el.style.webkitTouchCallout = 'none';
    el.draggable = false;
    el.setAttribute('data-draggable', '1');   // the shell's touch blocker never scrolls from a touch that starts here

    function setOver(t) {
      if (t === over) return;
      if (over) over.classList.remove('is-over');
      over = t;
      if (over) over.classList.add('is-over');
    }
    function pick(x, y) { return nearest(x, y, (o.targets ? o.targets() : []) || [], radius); }
    function settle() { clearTimeout(timer); timer = null; reset(el); el.classList.remove('is-dragging'); }
    function glideBack() {
      el.style.transition = 'transform .28s cubic-bezier(.2,.9,.3,1.15)';
      el.style.transform = '';
      clearTimeout(timer);
      timer = setTimeout(settle, 320);
    }
    function release(e) { try { el.releasePointerCapture(e.pointerId); } catch (x) { /* already released */ } }

    function down(e) {
      if (st) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (o.disabled && o.disabled()) return;
      settle();
      st = { id: e.pointerId, sx: e.clientX, sy: e.clientY, drag: false };
      try { el.setPointerCapture(e.pointerId); } catch (x) { /* synthetic pointers */ }
    }
    function move(e) {
      if (!st || e.pointerId !== st.id) return;
      var dx = e.clientX - st.sx, dy = e.clientY - st.sy;
      if (!st.drag) {
        if (dx * dx + dy * dy < THRESHOLD * THRESHOLD) return;
        st.drag = true;
        if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
        el.style.zIndex = '1000'; el.style.willChange = 'transform'; el.style.transition = 'none';
        el.classList.add('is-dragging');
        if (o.onStart) o.onStart();
      }
      e.preventDefault();
      el.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(1.1)';
      setOver(pick(e.clientX, e.clientY));
    }
    function up(e) {
      if (!st || e.pointerId !== st.id) return;
      var s = st; st = null;
      release(e);
      if (!s.drag) { if (o.onTap) o.onTap(e); return; }
      var target = pick(e.clientX, e.clientY);
      setOver(null);
      var before = el.getBoundingClientRect();
      var res = target && o.onDrop ? o.onDrop(target, e) : (o.onDrop && o.onDrop(null, e), false);
      if (target && res !== false) {
        settle();
        if (o.snap !== false) flip(el, before);
      } else glideBack();
    }
    function cancel(e) {
      if (!st || (e && e.pointerId !== st.id)) return;
      var wasDrag = st.drag; st = null;
      setOver(null);
      if (wasDrag) glideBack(); else settle();
    }
    function stop(e) { e.preventDefault(); }

    function cancelNow() { cancel(null); }
    live.push(cancelNow);
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', cancel);
    el.addEventListener('lostpointercapture', cancel);
    el.addEventListener('dragstart', stop);
    el.addEventListener('contextmenu', stop);
    el.addEventListener('selectstart', stop);
    return function off() {
      var li = live.indexOf(cancelNow); if (li >= 0) live.splice(li, 1);
      el.removeAttribute('data-draggable');
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', cancel);
      el.removeEventListener('lostpointercapture', cancel);
      el.removeEventListener('dragstart', stop);
      el.removeEventListener('contextmenu', stop);
      el.removeEventListener('selectstart', stop);
      setOver(null); st = null; settle();
    };
  }

  // Cancel every drag in progress: the dragged item glides back to where it came from and nothing is dropped.
  function cancelAll() { live.slice().forEach(function (f) { f(); }); }

  SQ.drag = { attach: attach, nearest: nearest, flip: flip, cancelAll: cancelAll };
})();
