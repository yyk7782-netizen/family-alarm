(function () {
  var CONFIG = {
    apiKey: "AIzaSyDzCqbrpNerDVzccLJ8f4c6vKiagpf_G7M",
    authDomain: "family-alarm-d1739.firebaseapp.com",
    projectId: "family-alarm-d1739",
    storageBucket: "family-alarm-d1739.firebasestorage.app",
    messagingSenderId: "490671828624",
    appId: "1:490671828624:web:5f63fe11058c9168a77215"
  };

  function addTag(tag, attrs) {
    var el = document.createElement(tag);
    for (var k in attrs) el.setAttribute(k, attrs[k]);
    document.head.appendChild(el);
  }
  addTag('link', { rel: 'manifest', href: 'manifest.json' });
  addTag('meta', { name: 'theme-color', content: '#2563eb' });
  addTag('link', { rel: 'apple-touch-icon', href: 'icon-192.png' });
  addTag('meta', { name: 'apple-mobile-web-app-capable', content: 'yes' });
  addTag('meta', { name: 'mobile-web-app-capable', content: 'yes' });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }

  function notify(title, body) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    var opts = { body: body, icon: 'icon-192.png', badge: 'icon-192.png' };
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready.then(function (reg) {
        reg.showNotification(title, opts);
      }).catch(function () {});
    } else {
      try { new Notification(title, opts); } catch (e) {}
    }
  }

  function addBellButton() {
    if (!('Notification' in window) || Notification.permission === 'granted') return;
    var header = document.querySelector('header');
    var badge = document.querySelector('.user-badge');
    if (!header || !badge) return;
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = '🔔 알림 켜기';
    b.className = 'user-badge';
    b.onclick = function () {
      Notification.requestPermission().then(function (p) {
        if (p === 'granted') {
          b.remove();
          notify('알림이 켜졌어요', '가족 일정이 올라오면 알려드릴게요.');
          checkReminders();
        }
      });
    };
    header.insertBefore(b, badge);
  }

  function checkReminders() {
    try {
      var done = JSON.parse(localStorage.getItem('fam_notified') || '{}');
      var now = new Date();
      var todayStr = formatDate(now);
      var t1 = new Date(now); t1.setDate(t1.getDate() + 1);
      var t7 = new Date(now); t7.setDate(t7.getDate() + 7);
      var tomorrow = formatDate(t1), nextWeek = formatDate(t7);
      var changed = false;
      events.forEach(function (ev) {
        var al = ev.alarms || [];
        var kind = null;
        if (ev.date === todayStr) kind = '오늘';
        else if (ev.date === tomorrow && al.indexOf('하루 전 알림') >= 0) kind = '내일';
        else if (ev.date === nextWeek && al.indexOf('1주일 전 알림') >= 0) kind = '1주일 뒤';
        if (!kind) return;
        var key = ev.id + '_' + kind + '_' + todayStr;
        if (done[key]) return;
        if (Notification.permission === 'granted') {
          notify(kind + ' 일정: ' + ev.title, ev.memo || ev.author + ' 님이 등록했어요');
          done[key] = 1;
          changed = true;
        }
      });
      if (changed) localStorage.setItem('fam_notified', JSON.stringify(done));
    } catch (e) {}
  }

  function loadScript(src, cb) {
    var s = document.createElement('script');
    s.src = src;
    s.onload = cb;
    document.body.appendChild(s);
  }

  var base = 'https://www.gstatic.com/firebasejs/10.12.2/';
  loadScript(base + 'firebase-app-compat.js', function () {
    loadScript(base + 'firebase-firestore-compat.js', start);
  });

  function start() {
    firebase.initializeApp(CONFIG);
    var db = firebase.firestore();
    var known = { events: new Set(), pinned: new Set() };
    var ready = { events: false, pinned: false };
    var applying = false;
    var originalSave = window.saveAll;

    function getLocal(name) { return name === 'events' ? events : pinnedItems; }

    function push(name, arr) {
      var col = db.collection(name);
      var batch = db.batch();
      var ids = {};
      arr.forEach(function (x) {
        ids[String(x.id)] = 1;
        batch.set(col.doc(String(x.id)), JSON.parse(JSON.stringify(x)));
      });
      known[name].forEach(function (id) {
        if (!ids[id]) batch.delete(col.doc(id));
      });
      batch.commit().catch(function (e) { console.warn('sync error', e); });
    }

    window.saveAll = function () {
      originalSave();
      if (applying || !ready.events || !ready.pinned) return;
      push('events', events);
      push('pinned', pinnedItems);
    };

    function listen(name) {
      db.collection(name).onSnapshot(function (snap) {
        if (snap.metadata.fromCache && !ready[name]) return;

        if (!ready[name] && snap.empty && getLocal(name).length) {
          ready[name] = true;
          known[name] = new Set();
          push(name, getLocal(name));
          return;
        }

        var firstLoad = !ready[name];
        var added = [];
        if (!firstLoad) {
          snap.docChanges().forEach(function (ch) {
            if (ch.type === 'added' && !ch.doc.metadata.hasPendingWrites) added.push(ch.doc.data());
          });
        }

        known[name] = new Set(snap.docs.map(function (d) { return d.id; }));
        var list = snap.docs.map(function (d) { return d.data(); })
          .sort(function (a, b) { return a.id - b.id; });

        applying = true;
        if (name === 'events') events = list; else pinnedItems = list;
        originalSave();
        renderCalendar();
        renderPinned();
        var a = document.activeElement;
        var typing = a && a.id && a.id.indexOf('cmt_') === 0 && a.value;
        if (!typing) renderEvents();
        applying = false;
        ready[name] = true;

        if (name === 'events') {
          added.forEach(function (ev) {
            if (ev.author !== userProfile.name) {
              notify('새 일정: ' + ev.title, ev.author + ' 님이 ' + ev.date + ' 일정을 올렸어요');
            }
          });
          checkReminders();
        }
      }, function (err) { console.warn('listen error', err); });
    }

    listen('events');
    listen('pinned');
    addBellButton();
  }
})();
