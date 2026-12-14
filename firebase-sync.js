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
    loadScript(base + 'firebase-firestore-compat.js', function () {
      loadScript(base + 'firebase-storage-compat.js', start);
    });
  });

  function start() {
    firebase.initializeApp(CONFIG);
    var db = firebase.firestore();
    var storage = firebase.storage();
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

    /* ===== 기억 저장소 (사진·동영상): 파일은 Storage, 정보는 Firestore ===== */
    var memReady = false;
    var uploading = false;

    // 예전 방식으로 이 폰에 저장돼 있던 사진·영상 (한 번만 새 저장소로 옮김)
    var legacy = [];
    try {
      legacy = (memories || []).filter(function (m) {
        return m && typeof m.mediaUrl === 'string' && m.mediaUrl.indexOf('data:') === 0;
      });
    } catch (e) {}

    function status(msg, keep) {
      var el = document.getElementById('syncStatus');
      if (!el) {
        el = document.createElement('div');
        el.id = 'syncStatus';
        el.style.cssText = 'position:fixed;left:12px;right:12px;bottom:16px;z-index:300;background:#111827;color:#fff;padding:12px 14px;border-radius:12px;font-size:14px;font-weight:600;text-align:center;display:none;';
        document.body.appendChild(el);
      }
      clearTimeout(status.t);
      if (!msg) { el.style.display = 'none'; return; }
      el.textContent = msg;
      el.style.display = 'block';
      if (!keep) status.t = setTimeout(function () { el.style.display = 'none'; }, 3500);
    }

    function fileInfo(file) {
      var name = file.name || '';
      var ext = (name.indexOf('.') >= 0 ? name.split('.').pop() : '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5);
      var map = {
        mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/mp4', '3gp': 'video/3gpp', webm: 'video/webm',
        jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic'
      };
      var type = file.type || map[ext] || '';
      return { ext: ext || 'bin', type: type };
    }

    function uploadErrorText(err) {
      var code = (err && err.code) || '';
      if (code === 'storage/unauthorized') return '올리기가 거부됐어요. 저장소 규칙을 확인해야 해요. (storage/unauthorized)';
      if (code === 'storage/retry-limit-exceeded') return '인터넷이 불안정해서 올리지 못했어요. 잠시 뒤 다시 시도해 주세요.';
      if (code === 'storage/canceled') return '올리기가 취소됐어요.';
      return '올리기에 실패했어요: ' + (code || err);
    }

    window.saveMemory = function () {
      if (uploading) return;
      var fileInput = document.getElementById('inputMemoryFile');
      var when = document.getElementById('inputMemoryWhen').value.trim();
      var story = document.getElementById('inputMemoryStory').value.trim();
      if (!fileInput.files || !fileInput.files[0]) return alert('사진 또는 영상을 선택해 주세요.');
      if (!when || !story) return alert('언제 찍었는지와 어떤 상황이었는지 적어주세요.');

      var file = fileInput.files[0];
      var info = fileInfo(file);
      var isImage = info.type.indexOf('image/') === 0;
      var isVideo = info.type.indexOf('video/') === 0;
      if (!isImage && !isVideo) return alert('사진이나 영상 파일만 올릴 수 있어요.');
      if (file.size >= 100 * 1024 * 1024) return alert('파일이 너무 커요. 100MB보다 작은 파일을 골라 주세요.');

      uploading = true;
      var id = Date.now();
      var path = 'memories/' + id + '.' + info.ext;
      var task = storage.ref(path).put(file, { contentType: info.type });
      status('올리는 중… 0%', true);

      task.on('state_changed', function (s) {
        var pct = s.totalBytes ? Math.round(s.bytesTransferred / s.totalBytes * 100) : 0;
        status('올리는 중… ' + pct + '%', true);
      }, function (err) {
        uploading = false;
        status('');
        alert(uploadErrorText(err));
      }, function () {
        task.snapshot.ref.getDownloadURL().then(function (url) {
          return db.collection('memories').doc(String(id)).set({
            id: id,
            mediaUrl: url,
            storagePath: path,
            isVideo: isVideo,
            when: when,
            story: story,
            author: userProfile.name,
            color: userProfile.color,
            comments: []
          });
        }).then(function () {
          uploading = false;
          closeModal('memoryModal');
          status('추억이 저장됐어요 ✅');
        }).catch(function (err) {
          uploading = false;
          status('');
          alert('저장 중 문제가 생겼어요: ' + ((err && err.code) || err));
        });
      });
    };

    window.deleteMemory = function (id) {
      if (!confirm('이 추억 게시물을 삭제할까요?')) return;
      var m = memories.filter(function (x) { return x.id === id; })[0];
      db.collection('memories').doc(String(id)).delete().then(function () {
        if (m && m.storagePath) storage.ref(m.storagePath).delete().catch(function () {});
      }).catch(function (e) {
        alert('삭제하지 못했어요: ' + ((e && e.code) || e));
      });
    };

    window.addMemoryComment = function (memId) {
      var input = document.getElementById('mcmt_' + memId);
      var text = input.value.trim();
      if (!text) return;
      db.collection('memories').doc(String(memId)).update({
        comments: firebase.firestore.FieldValue.arrayUnion({ author: userProfile.name, text: text })
      }).then(function () {
        input.value = '';
      }).catch(function (e) {
        alert('댓글을 저장하지 못했어요: ' + ((e && e.code) || e));
      });
    };

    function migrateLegacy() {
      if (!legacy.length) return Promise.resolve(true);
      var total = legacy.length;
      var chain = Promise.resolve();
      legacy.forEach(function (m, i) {
        chain = chain.then(function () {
          status('폰에 있던 옛 사진·영상을 옮기는 중… (' + (i + 1) + '/' + total + ')', true);
          return fetch(m.mediaUrl).then(function (r) { return r.blob(); }).then(function (blob) {
            var type = blob.type || (m.isVideo ? 'video/mp4' : 'image/jpeg');
            var ext = (type.split('/')[1] || 'bin').replace(/[^a-z0-9]/g, '').slice(0, 5);
            if (ext === 'jpeg') ext = 'jpg';
            if (ext === 'quicktime') ext = 'mov';
            var path = 'memories/' + m.id + '.' + ext;
            return storage.ref(path).put(blob, { contentType: type }).then(function (snap) {
              return snap.ref.getDownloadURL();
            }).then(function (url) {
              return db.collection('memories').doc(String(m.id)).set({
                id: m.id,
                mediaUrl: url,
                storagePath: path,
                isVideo: !!m.isVideo,
                when: m.when || '',
                story: m.story || '',
                author: m.author || '',
                color: m.color || '#2563eb',
                comments: m.comments || []
              });
            });
          });
        });
      });
      return chain.then(function () {
        status('옛 사진·영상을 모두 옮겼어요 ✅');
        return true;
      }).catch(function (e) {
        console.warn('migrate error', e);
        status('');
        alert('폰에 있던 옛 사진·영상을 옮기지 못했어요. 인터넷을 확인하고 앱을 다시 열어 주세요. (기존 사진은 지워지지 않았어요)');
        return false;
      });
    }

    function listenMemories() {
      db.collection('memories').onSnapshot(function (snap) {
        if (snap.metadata.fromCache && !memReady) return;

        var firstLoad = !memReady;
        var added = [];
        if (!firstLoad) {
          snap.docChanges().forEach(function (ch) {
            if (ch.type === 'added' && !ch.doc.metadata.hasPendingWrites) added.push(ch.doc.data());
          });
        }

        var list = snap.docs.map(function (d) { return d.data(); })
          .sort(function (a, b) { return b.id - a.id; });

        applying = true;
        memories = list;
        originalSave();
        var a = document.activeElement;
        var typing = a && a.id && a.id.indexOf('mcmt_') === 0 && a.value;
        if (!typing) renderMemories();
        applying = false;
        memReady = true;

        added.forEach(function (m) {
          if (m.author !== userProfile.name) {
            notify('새 추억이 올라왔어요', m.author + ' 님이 가족 추억을 올렸어요');
          }
        });
      }, function (err) { console.warn('memories listen error', err); });
    }

    listen('events');
    listen('pinned');
    addBellButton();
    migrateLegacy().then(function (ok) {
      if (ok) listenMemories();
    });
  }
})();
