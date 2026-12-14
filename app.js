(function () {
  'use strict';

  var STORAGE_KEY = 'gd3_hook_swipe_v1';
  var CONFIG = window.HOOK_CONFIG || {};
  var VIDEOS = Array.isArray(CONFIG.videos) ? CONFIG.videos : [];
  var HOOK_CAP = typeof CONFIG.hookDurationSec === 'number' ? CONFIG.hookDurationSec : 3.0;
  var VIDEO_MAP = {};
  VIDEOS.forEach(function (v) { VIDEO_MAP[v.id] = v; });

  var state = loadState();
  var cardMode = 'hook'; // 'hook' | 'unlocked' | 'transitioning'
  var isMuted = false;
  var rafId = null;
  var drag = { active: false, startX: 0, startY: 0, dx: 0, startTime: 0, lockedAxis: null };

  var videoEl = document.getElementById('active-video');
  var preloadEl = document.getElementById('preload-video');
  var cardEl = document.getElementById('swipe-card');

  function makeSessionId() {
    var rand = Math.random().toString(36).slice(2, 8);
    return 'sess_' + Date.now().toString(36) + '_' + rand;
  }

  function shuffleArray(arr) {
    var copy = arr.slice();
    for (var i = copy.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function createDefaultState() {
    var ids = VIDEOS.map(function (v) { return v.id; });
    return {
      version: 1,
      sessionId: makeSessionId(),
      startedAt: '',
      completedAt: '',
      student: { name: '', period: '' },
      order: shuffleArray(ids),
      currentIndex: 0,
      interactions: [],
      pendingQueue: [],
      completeLogSent: false
    };
  }

  function loadState() {
    var fallback = createDefaultState();
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return fallback;

      var allIds = VIDEOS.map(function (v) { return v.id; });
      var order = Array.isArray(parsed.order)
        ? parsed.order.filter(function (id) { return Boolean(VIDEO_MAP[id]); })
        : [];
      allIds.forEach(function (id) {
        if (order.indexOf(id) === -1) order.push(id);
      });

      var idx = typeof parsed.currentIndex === 'number'
        ? Math.max(0, Math.min(order.length, parsed.currentIndex))
        : 0;

      return {
        version: 1,
        sessionId: typeof parsed.sessionId === 'string' && parsed.sessionId ? parsed.sessionId : makeSessionId(),
        startedAt: typeof parsed.startedAt === 'string' ? parsed.startedAt : '',
        completedAt: typeof parsed.completedAt === 'string' ? parsed.completedAt : '',
        student: {
          name: parsed.student && typeof parsed.student.name === 'string' ? parsed.student.name : '',
          period: parsed.student && typeof parsed.student.period === 'string' ? parsed.student.period : ''
        },
        order: order,
        currentIndex: idx,
        interactions: Array.isArray(parsed.interactions) ? parsed.interactions : [],
        pendingQueue: Array.isArray(parsed.pendingQueue) ? parsed.pendingQueue : [],
        completeLogSent: Boolean(parsed.completeLogSent)
      };
    } catch (e) {
      return fallback;
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      // Ignore storage quota errors
    }
  }

  function setSyncDot(status) {
    var dot = document.getElementById('sync-dot');
    if (!dot) return;
    dot.className = 'sync-dot' + (status ? ' ' + status : '');
  }

  function postPayload(payload) {
    var url = (CONFIG.appsScriptUrl || '').trim();
    if (!url) {
      return Promise.resolve({ skipped: true });
    }
    setSyncDot('busy');
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.text();
      })
      .then(function (txt) {
        var parsed = {};
        try { parsed = JSON.parse(txt); } catch (e) { /* ok */ }
        if (parsed && parsed.ok === false) {
          throw new Error(parsed.error || 'Rejected by server');
        }
        setSyncDot('ok');
        return { ok: true };
      })
      .catch(function (err) {
        setSyncDot('warn');
        throw err;
      });
  }

  function flushPendingQueue() {
    var url = (CONFIG.appsScriptUrl || '').trim();
    if (!url || state.pendingQueue.length === 0) return Promise.resolve();

    var nextItem = state.pendingQueue[0];
    return postPayload(nextItem)
      .then(function () {
        state.pendingQueue.shift();
        saveState();
        return flushPendingQueue();
      })
      .catch(function () {
        // Keep remaining items queued for retry
      });
  }

  function sendOrQueue(payload) {
    var url = (CONFIG.appsScriptUrl || '').trim();
    if (!url) return Promise.resolve({ skipped: true });

    return postPayload(payload)
      .then(function (res) {
        flushPendingQueue();
        return res;
      })
      .catch(function () {
        state.pendingQueue.push(payload);
        saveState();
        return { queued: true };
      });
  }

  function updateSoundButton() {
    var btn = document.getElementById('btn-sound');
    if (!btn) return;
    btn.textContent = isMuted ? 'Sound: OFF' : 'Sound: ON';
  }

  function showScreen(name) {
    document.getElementById('screen-welcome').classList.toggle('hidden', name !== 'welcome');
    document.getElementById('screen-deck').classList.toggle('hidden', name !== 'deck');
    document.getElementById('screen-done').classList.toggle('hidden', name !== 'done');
    document.getElementById('btn-sound').classList.toggle('hidden', name !== 'deck');
    document.getElementById('progress-pill').classList.toggle('hidden', name !== 'deck');
  }

  function getActiveVideoObj() {
    var id = state.order[state.currentIndex];
    return VIDEO_MAP[id] || null;
  }

  function preloadNextVideo() {
    var nextIdx = state.currentIndex + 1;
    if (nextIdx >= state.order.length) {
      preloadEl.removeAttribute('src');
      return;
    }
    var nextObj = VIDEO_MAP[state.order[nextIdx]];
    if (nextObj) {
      preloadEl.src = nextObj.src;
      preloadEl.load();
    }
  }

  function stopProgressLoop() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function startProgressLoop() {
    stopProgressLoop();
    function tick() {
      updatePlaybackProgress();
      if (!document.getElementById('screen-deck').classList.contains('hidden')) {
        rafId = requestAnimationFrame(tick);
      }
    }
    rafId = requestAnimationFrame(tick);
  }

  function updatePlaybackProgress() {
    var vObj = getActiveVideoObj();
    if (!vObj) return;
    var dur = (videoEl.duration && isFinite(videoEl.duration)) ? videoEl.duration : vObj.durationSec;
    var cap = Math.min(HOOK_CAP, dur);
    var t = videoEl.currentTime || 0;

    var fill = document.getElementById('progress-fill');
    var timer = document.getElementById('timer-badge');

    if (cardMode === 'hook') {
      if (t >= cap && cap > 0 && !videoEl.paused) {
        videoEl.currentTime = 0;
        t = 0;
      }
      var pct = cap > 0 ? Math.min(100, (t / cap) * 100) : 0;
      fill.style.width = pct.toFixed(1) + '%';
      fill.classList.remove('unlocked');
      timer.textContent = t.toFixed(1) + 's / ' + cap.toFixed(1) + 's';
    } else if (cardMode === 'unlocked') {
      var pctFull = dur > 0 ? Math.min(100, (t / dur) * 100) : 100;
      fill.style.width = pctFull.toFixed(1) + '%';
      fill.classList.add('unlocked');
      timer.textContent = t.toFixed(1) + 's / ' + dur.toFixed(1) + 's';
    }
  }

  function resetCardTransform() {
    cardEl.classList.remove('card-animating', 'fly-left', 'fly-right');
    cardEl.style.transform = '';
    cardEl.style.opacity = '';
    document.getElementById('stamp-left').style.opacity = '0';
    document.getElementById('stamp-right').style.opacity = '0';
  }

  function renderActiveCard(autoPlay) {
    if (state.currentIndex >= state.order.length) {
      finishSession();
      return;
    }

    var vObj = getActiveVideoObj();
    cardMode = 'hook';
    resetCardTransform();

    document.getElementById('progress-pill').textContent = (state.currentIndex + 1) + ' / ' + state.order.length;
    document.getElementById('hook-title').textContent = vObj.label;
    document.getElementById('hook-sub').textContent = 'Swipe left to pass \u2022 Swipe right to watch more';

    var badge = document.getElementById('phase-badge');
    badge.textContent = 'First 3 Seconds \u2014 Swipe to Decide';
    badge.classList.remove('unlocked');

    document.getElementById('hook-controls').classList.remove('hidden');
    document.getElementById('unlocked-controls').classList.add('hidden');
    document.getElementById('btn-next-video').classList.remove('pulse');

    videoEl.muted = isMuted;
    videoEl.src = vObj.src;
    videoEl.currentTime = 0;

    if (autoPlay) {
      var p = videoEl.play();
      if (p && typeof p.catch === 'function') {
        p.catch(function () {
          // Fallback to muted if mobile browser rejected unmuted autoplay
          isMuted = true;
          videoEl.muted = true;
          updateSoundButton();
          videoEl.play().catch(function () {});
        });
      }
    }

    preloadNextVideo();
    startProgressLoop();
  }

  function recordDecision(decision) {
    var vObj = getActiveVideoObj();
    if (!vObj) return null;

    var existing = state.interactions.find(function (item) { return item.videoId === vObj.id; });
    if (existing) return existing;

    var score = decision === 'right' ? 1 : 0;
    var record = {
      videoId: vObj.id,
      videoLabel: vObj.label,
      orderShown: state.currentIndex + 1,
      decision: decision,
      score: score,
      superLike: false,
      bonusScore: 0,
      totalScore: score,
      timestamp: new Date().toISOString()
    };

    state.interactions.push(record);
    saveState();

    sendOrQueue({
      eventType: 'swipe',
      sessionId: state.sessionId,
      student: state.student,
      interaction: record
    });

    return record;
  }

  function commitSwipeLeft() {
    if (cardMode !== 'hook') return;
    cardMode = 'transitioning';
    recordDecision('left');

    cardEl.classList.add('card-animating', 'fly-left');
    document.getElementById('stamp-left').style.opacity = '1';

    setTimeout(function () {
      state.currentIndex += 1;
      saveState();
      renderActiveCard(true);
    }, 260);
  }

  function commitSwipeRight() {
    if (cardMode !== 'hook') return;
    recordDecision('right');
    cardMode = 'unlocked';

    // Reset card cleanly & show brief approval flash before unlocking full video
    cardEl.classList.add('card-animating');
    cardEl.style.transform = '';
    var rightStamp = document.getElementById('stamp-right');
    rightStamp.style.opacity = '1';
    setTimeout(function () {
      rightStamp.style.opacity = '0';
    }, 550);

    var vObj = getActiveVideoObj();
    var dur = (videoEl.duration && isFinite(videoEl.duration)) ? videoEl.duration : vObj.durationSec;

    var badge = document.getElementById('phase-badge');
    badge.classList.add('unlocked');
    if (dur <= HOOK_CAP + 0.35) {
      badge.textContent = 'Full Clip (' + dur.toFixed(0) + 's) \u2014 Approved';
      videoEl.currentTime = 0;
    } else {
      badge.textContent = 'Full Video Unlocked';
    }

    document.getElementById('hook-sub').textContent = 'Playing full clip \u2022 Tap Next Video when ready';
    document.getElementById('hook-controls').classList.add('hidden');
    document.getElementById('unlocked-controls').classList.remove('hidden');

    if (videoEl.paused) {
      videoEl.play().catch(function () {});
    }
  }

  function advanceAfterUnlock() {
    if (cardMode !== 'unlocked') return;
    cardMode = 'transitioning';
    cardEl.classList.add('card-animating', 'fly-right');
    setTimeout(function () {
      state.currentIndex += 1;
      saveState();
      renderActiveCard(true);
    }, 220);
  }

  function buildBackupLogPayload() {
    return {
      eventType: 'complete',
      schemaVersion: 1,
      sessionId: state.sessionId,
      startedAt: state.startedAt,
      completedAt: state.completedAt || new Date().toISOString(),
      student: state.student,
      orderShown: state.order.slice(),
      interactions: state.interactions.slice()
    };
  }

  function sendCompleteBackupLog() {
    var statusEl = document.getElementById('done-sync-status');
    var retryBtn = document.getElementById('btn-retry-sync');
    var url = (CONFIG.appsScriptUrl || '').trim();

    if (!url) {
      statusEl.className = 'status-card warn';
      statusEl.textContent = 'Offline / Local Mode: Tap "Download Backup Swipe Log (.json)" below and attach it in Google Classroom if your teacher requests a file.';
      retryBtn.classList.add('hidden');
      return;
    }

    statusEl.className = 'status-card';
    statusEl.textContent = 'Syncing final backup swipe log to instructor...';
    retryBtn.classList.add('hidden');

    flushPendingQueue()
      .then(function () {
        return postPayload(buildBackupLogPayload());
      })
      .then(function () {
        state.completeLogSent = true;
        saveState();
        statusEl.className = 'status-card ok';
        statusEl.textContent = 'Submitted! Your live swipes and end-of-session backup swipe log were received by your instructor.';
        retryBtn.classList.add('hidden');
      })
      .catch(function (err) {
        statusEl.className = 'status-card warn';
        statusEl.textContent = 'Could not reach instructor server (' + err.message + '). Tap "Retry Sending Log" or download the backup .json file below.';
        retryBtn.classList.remove('hidden');
      });
  }

  function finishSession() {
    stopProgressLoop();
    videoEl.pause();
    if (!state.completedAt) {
      state.completedAt = new Date().toISOString();
      saveState();
    }
    showScreen('done');
    sendCompleteBackupLog();
  }

  function downloadBackupJson() {
    var payload = buildBackupLogPayload();
    var safeName = (payload.student.name || 'Student').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Student';
    var filename = 'GD3-HookLog_' + safeName + '.json';
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  /* ---------- POINTER SWIPE GESTURES ---------- */
  function onPointerDown(e) {
    if (cardMode !== 'hook') return;
    if (e.button && e.button !== 0) return;
    drag.active = true;
    drag.startX = e.clientX;
    drag.startY = e.clientY;
    drag.dx = 0;
    drag.startTime = Date.now();
    drag.lockedAxis = null;
    cardEl.classList.remove('card-animating');
    if (cardEl.setPointerCapture) {
      try { cardEl.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    }
  }

  function onPointerMove(e) {
    if (!drag.active || cardMode !== 'hook') return;
    var dx = e.clientX - drag.startX;
    var dy = e.clientY - drag.startY;

    if (!drag.lockedAxis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      drag.lockedAxis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
    }
    if (drag.lockedAxis !== 'x') return;

    drag.dx = dx;
    var rot = dx * 0.04;
    cardEl.style.transform = 'translateX(' + dx + 'px) rotate(' + rot + 'deg)';

    var progress = Math.min(1, Math.abs(dx) / 95);
    document.getElementById('stamp-left').style.opacity = dx < 0 ? String(progress) : '0';
    document.getElementById('stamp-right').style.opacity = dx > 0 ? String(progress) : '0';
  }

  function onPointerEnd() {
    if (!drag.active) return;
    drag.active = false;
    if (cardMode !== 'hook') return;

    var elapsed = Math.max(1, Date.now() - drag.startTime);
    var velocity = Math.abs(drag.dx) / elapsed;
    var thresholdMet = Math.abs(drag.dx) >= 85 || (Math.abs(drag.dx) >= 42 && velocity >= 0.45);

    if (drag.lockedAxis === 'x' && thresholdMet) {
      if (drag.dx < 0) commitSwipeLeft();
      else commitSwipeRight();
    } else {
      cardEl.classList.add('card-animating');
      resetCardTransform();
    }
  }

  /* ---------- INIT ---------- */
  function init() {
    if (CONFIG.studyTitle) {
      document.title = CONFIG.studyTitle;
      document.getElementById('app-title').textContent = CONFIG.studyTitle;
    }

    var nameInput = document.getElementById('student-name');
    var periodInput = document.getElementById('student-period');
    nameInput.value = state.student.name;
    periodInput.value = state.student.period;

    videoEl.addEventListener('ended', function () {
      if (cardMode === 'unlocked') {
        document.getElementById('btn-next-video').classList.add('pulse');
      } else if (cardMode === 'hook') {
        videoEl.currentTime = 0;
        videoEl.play().catch(function () {});
      }
    });

    document.getElementById('btn-start').addEventListener('click', function () {
      var errEl = document.getElementById('welcome-error');
      var nm = nameInput.value.trim();
      if (!nm) {
        errEl.textContent = 'Please enter your full name before starting.';
        errEl.classList.remove('hidden');
        nameInput.focus();
        return;
      }
      errEl.classList.add('hidden');
      state.student.name = nm;
      state.student.period = periodInput.value;
      if (!state.startedAt) state.startedAt = new Date().toISOString();
      saveState();

      // Synchronously unlock audio on mobile Safari / Android Chrome inside tap gesture
      isMuted = false;
      updateSoundButton();
      showScreen('deck');
      renderActiveCard(true);
    });

    document.getElementById('btn-sound').addEventListener('click', function () {
      isMuted = !isMuted;
      videoEl.muted = isMuted;
      updateSoundButton();
      if (videoEl.paused) videoEl.play().catch(function () {});
    });

    document.getElementById('btn-pass').addEventListener('click', commitSwipeLeft);
    document.getElementById('btn-approve').addEventListener('click', commitSwipeRight);
    document.getElementById('btn-replay-hook').addEventListener('click', function () {
      videoEl.currentTime = 0;
      videoEl.play().catch(function () {});
    });
    document.getElementById('btn-replay-full').addEventListener('click', function () {
      document.getElementById('btn-next-video').classList.remove('pulse');
      videoEl.currentTime = 0;
      videoEl.play().catch(function () {});
    });
    document.getElementById('btn-next-video').addEventListener('click', advanceAfterUnlock);

    document.getElementById('btn-retry-sync').addEventListener('click', sendCompleteBackupLog);
    document.getElementById('btn-download-log').addEventListener('click', downloadBackupJson);
    document.getElementById('btn-reset-session').addEventListener('click', function () {
      if (!confirm('Clear this session and start fresh for a new student?')) return;
      localStorage.removeItem(STORAGE_KEY);
      state = createDefaultState();
      nameInput.value = '';
      periodInput.value = '';
      showScreen('welcome');
    });

    cardEl.addEventListener('pointerdown', onPointerDown);
    cardEl.addEventListener('pointermove', onPointerMove);
    cardEl.addEventListener('pointerup', onPointerEnd);
    cardEl.addEventListener('pointercancel', onPointerEnd);

    document.addEventListener('keydown', function (e) {
      if (document.getElementById('screen-deck').classList.contains('hidden')) return;
      if (e.key === 'ArrowLeft') commitSwipeLeft();
      if (e.key === 'ArrowRight') {
        if (cardMode === 'hook') commitSwipeRight();
        else if (cardMode === 'unlocked') advanceAfterUnlock();
      }
      if (e.key === ' ' || e.key === 'r') {
        e.preventDefault();
        videoEl.currentTime = 0;
        videoEl.play().catch(function () {});
      }
    });

    // Resume directly if student already started & hasn't finished, or show done if finished
    if (state.student.name && state.currentIndex >= state.order.length) {
      finishSession();
    } else if (state.student.name && state.startedAt) {
      showScreen('deck');
      renderActiveCard(false);
    } else {
      showScreen('welcome');
    }
  }

  init();
})();
