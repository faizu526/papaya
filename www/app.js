/* Papaya Vault v3 — offline-first, vendored deps, classic script (no ESM import).
 * Dependencies: window.hashwasm (argon2id), window.QRMini (toCanvas)
 */
(function () {
  "use strict";

  if (!window.hashwasm) {
    console.error("[papaya] hash-wasm vendor missing");
  }
  if (!window.QRMini) {
    console.error("[papaya] qrcode-mini vendor missing");
  }

  var DB_NAME = "papaya-vault";
  var DB_VER  = 1;
  var STORE_META  = "meta";
  var STORE_BLOBS = "blobs";
  var STORE_INDEX = "index";
  var ARGON = { parallelism: 1, iterations: 3, memorySize: 64 * 1024, hashLength: 32 };

  // IDLE_LOCK_MS now from settings
  var AUTOSAVE_MS  = 1000;  // debounce only

  var enc = new TextEncoder();
  var dec = new TextDecoder();

  var $  = function (q, r) { return (r || document).querySelector(q); };
  var $$ = function (q, r) { return Array.prototype.slice.call((r || document).querySelectorAll(q)); };
  var rand = function (n) { return crypto.getRandomValues(new Uint8Array(n)); };
  var b64  = function (u) {
    var arr = new Uint8Array(u);
    var CHUNK = 0x8000, out = "";
    for (var i = 0; i < arr.length; i += CHUNK) {
      out += String.fromCharCode.apply(null, arr.subarray(i, i + CHUNK));
    }
    return btoa(out);
  };
  var ub64 = function (s) { return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); };
  var b32  = function (u) {
    var A="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", s="", b=0, v=0;
    var arr = new Uint8Array(u);
    for (var i=0; i<arr.length; i++) { v=(v<<8)|arr[i]; b+=8; while(b>=5){ s+=A[(v>>>(b-5))&31]; b-=5; } }
    if (b>0) s+=A[(v<<(5-b))&31];
    return s;
  };
  function escapeHtml(s) { return (s||"").replace(/[&<>"']/g, function (c) { return ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]); }); }
  function human(n) { var u=["B","KB","MB","GB"], i=0; while(n>=1024 && i<u.length-1){ n/=1024; i++; } return n.toFixed(n<10?1:0)+" "+u[i]; }
  function fileIconLetter(name) { var e=(name.split(".").pop()||"").toUpperCase().slice(0,3); return e || "•"; }

  function setMsg(el, text, cls) {
    if (!el) return;
    if (cls === "load") el.innerHTML = '<span class="spinner"></span>' + escapeHtml(text);
    else el.textContent = text;
    el.className = "msg " + (cls === "load" ? "" : (cls || ""));
  }

  function toast(text, cls, ms) {
    var host = $("#toastHost"); if (!host) return;
    var t = document.createElement("div"); t.className = "toast " + (cls || ""); t.textContent = text;
    host.appendChild(t);
    setTimeout(function () { t.classList.add("out"); setTimeout(function () { t.remove(); }, 300); }, ms || 2600);
  }

  function loader(on, text) {
    var el = $("#loader"); if (!el) return;
    var t = $("#loaderText"); if (t) t.textContent = text || "Working…";
    el.classList.toggle("show", !!on);
    el.setAttribute("aria-hidden", on ? "false" : "true");
  }

  function haptic(type) {
    if (!settings.haptics) return;
    try {
      var cap = window.Capacitor;
      if (cap && cap.Plugins && cap.Plugins.Haptics) {
        var H = cap.Plugins.Haptics;
        if (type === "selection") return H.selectionChanged();
        return H.impact({ style: type === "heavy" ? "HEAVY" : type === "medium" ? "MEDIUM" : "LIGHT" });
      }
    } catch (e) {}
    try { if (navigator.vibrate) navigator.vibrate(type === "heavy" ? 20 : type === "medium" ? 12 : 6); } catch (e) {}
  }

  function confirmModal(opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var m   = $("#modal"), ok = $("#modalOk"), can = $("#modalCancel");
      $("#modalTitle").textContent = opts.title || "Confirm";
      $("#modalBody").textContent  = opts.body  || "Are you sure?";
      ok.textContent = opts.okText || "Confirm";
      ok.className   = opts.okClass || "danger";
      function close(val) {
        m.classList.remove("show");
        ok.removeEventListener("click", onOk);
        can.removeEventListener("click", onCancel);
        m.removeEventListener("click", onBackdrop);
        document.removeEventListener("keydown", onKey);
        resolve(val);
      }
      function onOk()      { close(true); }
      function onCancel()  { close(false); }
      function onBackdrop(e) { if (e.target === m) close(false); }
      function onKey(e)    { if (e.key === "Escape") close(false); if (e.key === "Enter") close(true); }
      ok.addEventListener("click", onOk);
      can.addEventListener("click", onCancel);
      m.addEventListener("click", onBackdrop);
      document.addEventListener("keydown", onKey);
      m.classList.add("show");
      setTimeout(function () { can.focus(); }, 60);
    });
  }

  /* IndexedDB */
  function openDB() {
    return new Promise(function (res, rej) {
      var r = indexedDB.open(DB_NAME, DB_VER);
      r.onupgradeneeded = function () {
        var db = r.result;
        if (!db.objectStoreNames.contains(STORE_META))  db.createObjectStore(STORE_META);
        if (!db.objectStoreNames.contains(STORE_BLOBS)) db.createObjectStore(STORE_BLOBS, { keyPath: "id" });
        if (!db.objectStoreNames.contains(STORE_INDEX)) db.createObjectStore(STORE_INDEX, { keyPath: "id" });
      };
      r.onsuccess = function () { res(r.result); };
      r.onerror   = function () { rej(r.error); };
    });
  }
  function dbTx(db, stores, mode) { return db.transaction(stores, mode || "readonly"); }
  function dbPut(db, store, val, key) {
    return new Promise(function (res, rej) {
      var t = dbTx(db, [store], "readwrite");
      var r = key !== undefined ? t.objectStore(store).put(val, key) : t.objectStore(store).put(val);
      r.onsuccess = function () { res(r.result); };
      r.onerror   = function () { rej(r.error); };
    });
  }
  function dbGet(db, store, key) {
    return new Promise(function (res, rej) {
      var r = dbTx(db, [store]).objectStore(store).get(key);
      r.onsuccess = function () { res(r.result); };
      r.onerror   = function () { rej(r.error); };
    });
  }
  function dbAll(db, store) {
    return new Promise(function (res, rej) {
      var r = dbTx(db, [store]).objectStore(store).getAll();
      r.onsuccess = function () { res(r.result || []); };
      r.onerror   = function () { rej(r.error); };
    });
  }
  function dbDel(db, store, key) {
    return new Promise(function (res, rej) {
      var r = dbTx(db, [store], "readwrite").objectStore(store).delete(key);
      r.onsuccess = function () { res(); };
      r.onerror   = function () { rej(r.error); };
    });
  }

  /* Crypto */
  async function deriveMaster(pw, salt) {
    // Normalize password to a UTF-8 byte array so string encoding never varies across
    // WebView versions. hash-wasm accepts Uint8Array consistently.
    var pwBytes = pw instanceof Uint8Array ? pw : enc.encode(String(pw));
    if (!window.hashwasm || !window.hashwasm.argon2id) {
      throw new Error("Crypto engine not loaded. Reinstall the app.");
    }
    var raw = await window.hashwasm.argon2id({
      password: pwBytes,
      salt: salt,
      parallelism: ARGON.parallelism,
      iterations:  ARGON.iterations,
      memorySize:  ARGON.memorySize,
      hashLength:  ARGON.hashLength,
      outputType:  "binary"
    });
    return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  }
  async function aesEncrypt(key, plaintext, aad) {
    var iv = rand(12);
    var params = { name: "AES-GCM", iv: iv }; if (aad) params.additionalData = aad;
    var ct = await crypto.subtle.encrypt(params, key, plaintext);
    return { iv: b64(iv), ct: b64(ct) };
  }
  async function aesDecrypt(key, obj, aad) {
    var params = { name: "AES-GCM", iv: ub64(obj.iv) }; if (aad) params.additionalData = aad;
    return new Uint8Array(await crypto.subtle.decrypt(params, key, ub64(obj.ct)));
  }

  /* TOTP */
  async function totpCode(secretBytes, t, step, digits) {
    t = t || Math.floor(Date.now() / 1000); step = step || 30; digits = digits || 6;
    var counter = Math.floor(t / step);
    var buf = new ArrayBuffer(8); new DataView(buf).setBigUint64(0, BigInt(counter));
    var key = await crypto.subtle.importKey("raw", secretBytes, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
    var mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, buf));
    var o = mac[mac.length - 1] & 0x0f;
    var bin = ((mac[o] & 0x7f) << 24) | ((mac[o+1] & 0xff) << 16) | ((mac[o+2] & 0xff) << 8) | (mac[o+3] & 0xff);
    return (bin % Math.pow(10, digits)).toString().padStart(digits, "0");
  }
  async function totpVerify(secretBytes, code, win) {
    if (win == null) win = 1;
    var t = Math.floor(Date.now() / 1000);
    for (var w = -win; w <= win; w++) { if (code === await totpCode(secretBytes, t + w*30)) return true; }
    return false;
  }

  /* State */
  var state = {
    db: null, masterKey: null, totpSecret: null, lockerKey: null,
    currentTab: "images",
    metaCache: { main: null, locker: null },
    blobUrls: new Map(), blobUrlOrder: [], blobUrlBytes: 0,
    blobUrlBudget: 300 * 1024 * 1024,
    idleTimer: null, _pendingSecret: null, autoSaveTimer: null
  };
  function clearBlobUrlCache() {
    state.blobUrls.forEach(function (r) { try { URL.revokeObjectURL(r.url); } catch (e) {} });
    state.blobUrls.clear();
    state.blobUrlOrder.length = 0;
    state.blobUrlBytes = 0;
  }
  function cacheBlobUrl(id, bytes, mime) {
    if (state.blobUrls.has(id)) return state.blobUrls.get(id).url;
    while (state.blobUrlBytes + bytes.byteLength > state.blobUrlBudget && state.blobUrlOrder.length) {
      var oldId = state.blobUrlOrder.shift();
      var rec = state.blobUrls.get(oldId);
      if (rec) { try { URL.revokeObjectURL(rec.url); } catch (e) {} state.blobUrlBytes -= rec.size; state.blobUrls.delete(oldId); }
    }
    var url = URL.createObjectURL(new Blob([bytes], { type: mime || "application/octet-stream" }));
    state.blobUrls.set(id, { url: url, size: bytes.byteLength });
    state.blobUrlOrder.push(id);
    state.blobUrlBytes += bytes.byteLength;
    return url;
  }
  function invalidateMeta(scope) { state.metaCache[scope] = null; }

  async function unlock(pw, code) {
    var meta = await dbGet(state.db, STORE_META, "vault");
    if (!meta) throw new Error("No vault found. Use first-time setup.");
    if (!/^\d{6}$/.test(code)) throw new Error("Code must be exactly 6 digits.");
    var master;
    try { master = await deriveMaster(pw, ub64(meta.salt)); }
    catch (e) { throw new Error("Key derivation failed: " + (e && e.message ? e.message : e)); }
    var secret;
    try { secret = await aesDecrypt(master, meta.wrappedSecret, enc.encode("totp-secret")); }
    catch (e) {
      // AES-GCM decrypt failure means either wrong key or tampered data.
      // Wrong passphrase is the overwhelmingly common case.
      throw new Error("Wrong passphrase.");
    }
    if (!(await totpVerify(secret, code, 1))) throw new Error("Wrong authenticator code.");
    state.masterKey = master; state.totpSecret = secret;
  }

  function newId() { return crypto.randomUUID(); }

  async function addBlob(o) {
    var key = o.locker ? state.lockerKey : state.masterKey;
    if (!key) throw new Error("Vault not unlocked for this scope.");
    var id = newId();
    var aad = enc.encode(id + "|" + o.kind);
    var enc1 = await aesEncrypt(key, o.bytes, aad);
    var meta = { id: id, kind: o.kind, name: o.name, mime: o.mime, size: o.bytes.byteLength, created: Date.now(), locker: !!o.locker };
    var enc2 = await aesEncrypt(key, enc.encode(JSON.stringify(meta)), enc.encode(id + "|meta"));
    await dbPut(state.db, STORE_BLOBS, { id: id, data: enc1, locker: !!o.locker });
    await dbPut(state.db, STORE_INDEX, { id: id, meta: enc2, locker: !!o.locker });
    invalidateMeta(o.locker ? "locker" : "main");
    return id;
  }
  async function listBlobs(locker) {
    var scope = locker ? "locker" : "main";
    if (state.metaCache[scope]) return state.metaCache[scope];
    var key = locker ? state.lockerKey : state.masterKey;
    if (!key) return [];
    var idx = (await dbAll(state.db, STORE_INDEX)).filter(function (r) { return !!r.locker === !!locker; });
    var out = [];
    for (var i = 0; i < idx.length; i++) {
      var r = idx[i];
      try {
        var m = JSON.parse(dec.decode(await aesDecrypt(key, r.meta, enc.encode(r.id + "|meta"))));
        out.push(m);
      } catch (e) {}
    }
    out.sort(function (a, b) { return b.created - a.created; });
    state.metaCache[scope] = out;
    return out;
  }
  async function readBlob(id, kind, locker) {
    var key = locker ? state.lockerKey : state.masterKey;
    var rec = await dbGet(state.db, STORE_BLOBS, id);
    return await aesDecrypt(key, rec.data, enc.encode(id + "|" + kind));
  }
  async function removeBlob(id, locker) {
    await dbDel(state.db, STORE_BLOBS, id);
    await dbDel(state.db, STORE_INDEX, id);
    var rec = state.blobUrls.get(id);
    if (rec) { try { URL.revokeObjectURL(rec.url); } catch (e) {} state.blobUrlBytes -= rec.size; state.blobUrls.delete(id); var i = state.blobUrlOrder.indexOf(id); if (i >= 0) state.blobUrlOrder.splice(i, 1); }
    invalidateMeta(locker ? "locker" : "main");
  }

  /* UI */
  function show(screenId) { $$(".screen").forEach(function (s) { s.classList.toggle("active", s.id === screenId); }); }
  
  /* ===== Settings system ===== */
  var SETTINGS_KEY = "papaya_settings_v1";
  var defaultSettings = {
    screenshotBlock: false,  // opt-in; user enables from Settings
    idleLockMs: 5 * 60 * 1000,
    bgGraceMs: 15000,
    haptics: true,
    reducedMotion: false,
    autosaveNotes: true,
    blobBudgetMb: 300
  };
  var settings = Object.assign({}, defaultSettings);
  function loadSettings() {
    try {
      var raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) settings = Object.assign({}, defaultSettings, JSON.parse(raw));
    } catch (e) {}
    applySettings();
  }
  function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) {}
  }
  function applySettings() {
    state.blobUrlBudget = settings.blobBudgetMb * 1024 * 1024;
    document.body.classList.toggle("papaya-reduced-motion", !!settings.reducedMotion);
    // Reflect every control
    document.querySelectorAll("[data-setting]").forEach(function (el) {
      var key = el.dataset.setting;
      if (!(key in settings)) return;
      if (el.type === "checkbox") el.checked = !!settings[key];
      else el.value = String(settings[key]);
    });
  }
  // Lazy plugin resolver: Capacitor's native-bridge.js may inject AFTER our script runs,
  // so we resolve + register on-demand, not at module init.
  var _papayaSecurityProxy = null;
  function getPapayaSecurity() {
    if (_papayaSecurityProxy) return _papayaSecurityProxy;
    var cap = window.Capacitor;
    if (!cap) return null;
    // Preferred path: Capacitor already exposed the plugin via capacitor.plugins.json wiring
    if (cap.Plugins && cap.Plugins.PapayaSecurity) {
      _papayaSecurityProxy = cap.Plugins.PapayaSecurity;
      return _papayaSecurityProxy;
    }
    // Fallback: explicit registerPlugin() builds a proxy
    try {
      if (typeof cap.registerPlugin === "function") {
        _papayaSecurityProxy = cap.registerPlugin("PapayaSecurity");
        return _papayaSecurityProxy;
      }
    } catch (e) { console.warn("registerPlugin PapayaSecurity failed:", e && e.message); }
    return null;
  }

  // Wait up to N ms for Capacitor + plugin to be ready
  async function waitForPapayaSecurity(maxMs) {
    maxMs = maxMs || 3000;
    var start = Date.now();
    while (Date.now() - start < maxMs) {
      var p = getPapayaSecurity();
      if (p) return p;
      await new Promise(function (r) { setTimeout(r, 100); });
    }
    return null;
  }
  async function applyScreenshotBlockNative(enabled) {
    var plugin = await waitForPapayaSecurity(1500);
    if (!plugin) {
      toast("Native bridge missing — reinstall the app", "err", 4000);
      return false;
    }
    try {
      var res = await plugin.setScreenshotBlock({ enabled: !!enabled });
      // Confirm by reading back
      var verify = await plugin.getScreenshotBlock();
      if (verify && !!verify.enabled === !!enabled) {
        toast("Screenshot block " + (enabled ? "ON" : "OFF"), "ok");
        return true;
      }
      toast("Toggle didn't stick — try again", "err");
      return false;
    } catch (e) {
      toast("Toggle failed: " + (e && e.message ? e.message : e), "err", 4000);
      return false;
    }
  }

  async function wireSettings() {
    loadSettings();
    // Wait up to 3s for Capacitor's native bridge to inject and plugin to be registered
    var plugin = await waitForPapayaSecurity(3000);
    if (plugin) {
      try {
        var res = await plugin.getScreenshotBlock();
        if (res && typeof res.enabled !== "undefined") {
          settings.screenshotBlock = !!res.enabled;
          saveSettings(); applySettings();
        }
      } catch (e) {
        console.warn("Screenshot state sync failed:", e && e.message ? e.message : e);
      }
    } else {
      console.warn("PapayaSecurity plugin never became available");
    }

    document.querySelectorAll("[data-setting]").forEach(function (el) {
      var key = el.dataset.setting;
      el.addEventListener("change", async function () {
        var val;
        if (el.type === "checkbox") val = !!el.checked;
        else if (el.tagName === "SELECT") val = isNaN(Number(el.value)) ? el.value : Number(el.value);
        else val = el.value;
        settings[key] = val;
        saveSettings();
        if (key === "screenshotBlock") {
          var okNative = await applyScreenshotBlockNative(val);
          if (!okNative) {
            // Revert the toggle UI since native state didn't change
            settings.screenshotBlock = !val; saveSettings(); applySettings();
            return;
          }
        }
        if (key === "reducedMotion") document.body.classList.toggle("papaya-reduced-motion", !!val);
        if (key === "blobBudgetMb") state.blobUrlBudget = val * 1024 * 1024;
        if (key === "idleLockMs" && state.masterKey) resetIdleTimer();
        haptic("selection");
      });
    });

    // Storage buttons
    var sr = $("#refreshStorage"); if (sr) sr.addEventListener("click", refreshStorage);
    var cc = $("#clearCache"); if (cc) cc.addEventListener("click", function () {
      clearBlobUrlCache(); toast("Cache cleared", "ok"); haptic("light");
    });
    // Permissions refresh + request + open system settings
    async function refreshPermissions() {
      var plugin = getPapayaSecurity();
      if (!plugin) return;
      try {
        var st = await plugin.getPermissionStatus();
        ["camera","mediaImages","notifications"].forEach(function (k) {
          var badge = document.querySelector('[data-perm-badge="'+k+'"]');
          var sub   = document.querySelector('[data-perm="'+k+'"]');
          var v = st[k] || "unknown";
          if (badge) {
            badge.className = "perm-badge " + (v === "granted" ? "granted" : v === "denied" ? "denied" : "pending");
            badge.textContent = v === "granted" ? "Granted" : v === "denied" ? "Denied" : "Pending";
          }
          if (sub) {
            sub.textContent = v === "granted" ? "Allowed by Android" : v === "denied" ? "Not granted — tap Request or open system settings" : "Status unknown";
          }
        });
      } catch (e) { console.warn("perm refresh failed:", e); }
    }

    var rp = $("#requestPerms");
    if (rp) rp.addEventListener("click", async function () {
      var plugin = getPapayaSecurity();
      if (!plugin) { toast("Native bridge missing", "err"); return; }
      pauseBgLock(60000);
      try {
        var res = await plugin.requestAllPermissions();
        if (res.alreadyGranted) toast("All permissions already granted", "ok");
        else toast("Android prompt opened", "ok");
        setTimeout(refreshPermissions, 1200);
        setTimeout(refreshPermissions, 3000);
      } catch (e) { toast("Request failed: " + (e.message || e), "err"); }
      haptic("medium");
    });

    var oas = $("#openAppSettings");
    if (oas) oas.addEventListener("click", async function () {
      var plugin = getPapayaSecurity();
      if (!plugin) { toast("Native bridge missing", "err"); return; }
      pauseBgLock(120000);  // 2 minutes — user may navigate settings
      try { await plugin.openAppSettings(); toast("Opened system settings — you'll stay signed in", "ok"); }
      catch (e) { toast("Couldn't open settings: " + (e.message || e), "err"); }
      haptic("light");
    });

    // Refresh permissions when Settings tab is opened
    var setTab = document.querySelector('[data-tab="settings"]');
    if (setTab) setTab.addEventListener("click", refreshPermissions);
    // Also initial refresh now in case Settings is the first tab seen
    refreshPermissions();

        var nv = $("#nukeVault"); if (nv) nv.addEventListener("click", async function () {
      if (!(await confirmModal({
        title:"Erase vault?",
        body:"Every encrypted blob, note and vault metadata on this device will be destroyed. You will need to run first-time setup again. This cannot be undone.",
        okText:"Erase forever"
      }))) return;
      if (!(await confirmModal({
        title:"Really erase?",
        body:"Last chance. This is irreversible.",
        okText:"Yes, erase"
      }))) return;
      try {
        // Close all DB handles, delete the DB
        try { state.db.close(); } catch (e) {}
        state.db = null;
        await new Promise(function (res, rej) {
          var r = indexedDB.deleteDatabase(DB_NAME);
          r.onsuccess = res; r.onerror = function () { rej(r.error); }; r.onblocked = res;
        });
        clearBlobUrlCache();
        state.masterKey = null; state.lockerKey = null; state.totpSecret = null;
        toast("Vault erased", "ok", 3000); haptic("heavy");
        setTimeout(function () { location.reload(); }, 800);
      } catch (e) { toast("Erase failed: " + e.message, "err", 4000); }
    });
  }

  async function refreshStorage() {
    var el = $("#storageUsage"); if (!el) return;
    try {
      var totalBytes = 0, blobCount = 0;
      if (state.masterKey) {
        var all = await dbAll(state.db, STORE_BLOBS);
        blobCount = all.length;
        all.forEach(function (r) {
          try { totalBytes += (r.data.ct.length * 3 / 4) | 0; } catch (e) {}
        });
      }
      var storageStr = "";
      if (navigator.storage && navigator.storage.estimate) {
        var est = await navigator.storage.estimate();
        storageStr = " · Quota: " + human(est.usage || 0) + " used of " + human(est.quota || 0);
      }
      el.textContent = (state.masterKey ? (blobCount + " blobs · ~" + human(totalBytes) + " encrypted") : "Unlock the vault to see per-item usage") + storageStr;
    } catch (e) { el.textContent = "Usage unavailable"; }
  }


  function switchTab(name) {
    state.currentTab = name;
    $$(".tab").forEach(function (t) { t.classList.toggle("active", t.dataset.tab === name); });
    $$(".view").forEach(function (v) { v.classList.toggle("active", v.dataset.view === name); });
    var fab = $("#fab");
    if (fab) fab.classList.toggle("show", (name !== "notes" && name !== "locker") || (name === "locker" && !!state.lockerKey));
    if (name === "locker") renderLocker(); else renderTab(name);
    haptic("selection");
  }
  function kindFromMime(m) {
    if (!m) return "files";
    if (m.indexOf("image/") === 0) return "images";
    if (m.indexOf("video/") === 0) return "videos";
    return "files";
  }

  var searchTerms = { images:"", videos:"", files:"", notes:"", locker:"" };
  function filterByName(items, term) {
    if (!term) return items;
    var t = term.toLowerCase();
    return items.filter(function (m) { return (m.name||"").toLowerCase().indexOf(t) >= 0; });
  }
  function updateChip(name, n) { var c = document.querySelector('[data-chip="'+name+'"]'); if (c) c.textContent = String(n); }

  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (e.isIntersecting) { io.unobserve(e.target); if (e.target.__fill) e.target.__fill(); }
    });
  }, { rootMargin: "120px" });

  function lazyFill(cell, m, locker) {
    cell.__fill = async function () {
      try {
        var bytes = await readBlob(m.id, m.kind, locker);
        var url = cacheBlobUrl(m.id, bytes, m.mime);
        var skel = cell.querySelector(".skel"); if (skel) skel.remove();
        var el;
        if (m.kind === "videos") {
          el = document.createElement("video");
          el.src = url; el.muted = true; el.playsInline = true; el.preload = "metadata";
        } else {
          el = document.createElement("img");
          el.src = url; el.alt = m.name; el.loading = "lazy"; el.decoding = "async";
        }
        cell.insertBefore(el, cell.firstChild);
      } catch (e) {
        var sk = cell.querySelector(".skel");
        if (sk) { sk.style.animation = "none"; sk.style.background = "#4a1220"; }
      }
    };
    io.observe(cell);
  }

  async function renderTab(name) {
    var host = $("#grid-"+name);
    if (!host) return;  // tabs without a grid (e.g. settings) — nothing to render
    var empty = document.querySelector('[data-empty="'+name+'"]');
    var count = document.querySelector('[data-count="'+name+'"]');
    host.innerHTML = "";
    var items = (await listBlobs(false)).filter(function (m) { return name === "notes" ? m.kind === "note" : m.kind === name; });
    updateChip(name, items.length);
    items = filterByName(items, searchTerms[name]);
    if (count) count.textContent = String(items.length);
    if (!items.length) { if (empty) empty.classList.add("show"); return; }
    if (empty) empty.classList.remove("show");

    if (name === "files" || name === "notes") {
      items.forEach(function (m) {
        var row = document.createElement("div"); row.className = "row";
        row.innerHTML =
          '<div class="ficon">' + (name === "notes" ? "📝" : escapeHtml(fileIconLetter(m.name))) + '</div>' +
          '<div class="col">' +
            '<div class="name">' + escapeHtml(m.name) + '</div>' +
            '<div class="sub">' + human(m.size) + ' · ' + new Date(m.created).toLocaleDateString() + '</div>' +
          '</div>';
        var btns = document.createElement("div"); btns.className = "btns";
        var open = document.createElement("button");
        open.className = "ghost small"; open.textContent = name === "notes" ? "Open" : "Save";
        open.onclick = async function () {
          try {
            var b = await readBlob(m.id, m.kind, false);
            if (name === "notes") {
              var pad = $("#notePad");
              pad.value = dec.decode(b);
              pad.dataset.editingId = m.id;
              setNoteStatus("saved", "Opened");
              pad.focus();
            } else {
              var url = cacheBlobUrl(m.id, b, m.mime);
              var a = document.createElement("a"); a.href = url; a.download = m.name; a.click();
              toast("Downloaded " + m.name, "ok");
            }
            haptic("light");
          } catch (e) { toast("Decrypt failed", "err"); }
        };
        var rm = document.createElement("button");
        rm.className = "danger small"; rm.textContent = "Delete";
        rm.onclick = async function () {
          if (await confirmModal({ title: "Delete " + (m.name || "item"), body: "This cannot be undone.", okText: "Delete" })) {
            await removeBlob(m.id, false); renderTab(name); toast("Deleted", "ok"); haptic("medium");
          }
        };
        btns.appendChild(open); btns.appendChild(rm); row.appendChild(btns); host.appendChild(row);
      });
    } else {
      items.forEach(function (m) {
        var cell = document.createElement("div"); cell.className = "cell";
        cell.innerHTML = '<div class="skel"></div><div class="badge">' + (m.kind === "videos" ? "VID" : "IMG") + '</div>';
        var meta = document.createElement("div"); meta.className = "meta";
        meta.innerHTML = '<span class="name">' + escapeHtml(m.name) + '</span><span class="size">' + human(m.size) + '</span>';
        var x = document.createElement("button"); x.className = "del"; x.setAttribute("aria-label","Delete"); x.textContent = "×";
        x.onclick = async function (e) {
          e.stopPropagation();
          if (await confirmModal({ title: "Delete " + (m.name || "item"), body: "This cannot be undone.", okText: "Delete" })) {
            await removeBlob(m.id, false); renderTab(name); toast("Deleted","ok"); haptic("medium");
          }
        };
        cell.appendChild(meta); cell.appendChild(x);
        cell.setAttribute("tabindex","0"); cell.setAttribute("role","button"); cell.setAttribute("aria-label", m.name);
        host.appendChild(cell);
        lazyFill(cell, m, false);
        cell.onclick = async function () {
          try { var b = await readBlob(m.id, m.kind, false); openPreview(m, b); haptic("light"); }
          catch (e) { toast("Decrypt failed","err"); }
        };
        cell.onkeydown = function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); cell.click(); } };
      });
    }
  }

  async function renderLocker() {
    var count = document.querySelector('[data-count="locker"]');
    if (!state.lockerKey) {
      $("#lockerGate").style.display = ""; $("#lockerBody").style.display = "none"; return;
    }
    $("#lockerGate").style.display = "none"; $("#lockerBody").style.display = "";
    var host = $("#grid-locker"); host.innerHTML = "";
    var empty = document.querySelector('[data-empty="locker"]');
    var items = await listBlobs(true);
    items = filterByName(items, searchTerms.locker);
    if (count) count.textContent = String(items.length);
    if (!items.length) { if (empty) empty.classList.add("show"); return; }
    if (empty) empty.classList.remove("show");
    items.forEach(function (m) {
      var cell = document.createElement("div"); cell.className = "cell";
      cell.innerHTML = '<div class="skel"></div><div class="badge">' + (m.kind || "file").slice(0,3).toUpperCase() + '</div>';
      var meta = document.createElement("div"); meta.className = "meta";
      meta.innerHTML = '<span class="name">' + escapeHtml(m.name) + '</span><span class="size">' + human(m.size) + '</span>';
      var x = document.createElement("button"); x.className = "del"; x.setAttribute("aria-label","Delete"); x.textContent = "×";
      x.onclick = async function (e) {
        e.stopPropagation();
        if (await confirmModal({ title: "Delete " + (m.name || "item"), body: "This cannot be undone.", okText: "Delete" })) {
          await removeBlob(m.id, true); renderLocker(); toast("Deleted","ok"); haptic("medium");
        }
      };
      cell.appendChild(meta); cell.appendChild(x);
      cell.setAttribute("tabindex","0"); cell.setAttribute("role","button");
      host.appendChild(cell);
      if (m.kind === "images" || m.kind === "videos") {
        lazyFill(cell, m, true);
      } else {
        var sk = cell.querySelector(".skel"); if (sk) sk.remove();
        var panel = document.createElement("div");
        panel.style.cssText = "display:grid;place-items:center;height:100%;color:#cfd9ff;padding:10px;text-align:center;font-size:12px;gap:6px";
        panel.innerHTML = '<div style="font-size:26px">📄</div><div>' + escapeHtml(m.name) + '</div>';
        cell.insertBefore(panel, cell.firstChild);
      }
      cell.onclick = async function () {
        try { var b = await readBlob(m.id, m.kind, true); openPreview(m, b); haptic("light"); }
        catch (e) { toast("Decrypt failed","err"); }
      };
      cell.onkeydown = function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); cell.click(); } };
    });
  }

  function openPreview(m, bytes) {
    var body = $("#prevBody"); body.innerHTML = "";
    var url = cacheBlobUrl(m.id, bytes, m.mime);
    if (m.kind === "videos") {
      var v = document.createElement("video"); v.src = url; v.controls = true; v.autoplay = true; v.playsInline = true; body.appendChild(v);
    } else if (m.kind === "images") {
      var i = document.createElement("img"); i.src = url; i.alt = m.name; body.appendChild(i);
    } else if (m.kind === "note") {
      var pre = document.createElement("pre");
      pre.style.cssText = "max-width:80vw;max-height:80vh;overflow:auto;color:#eaefff;padding:16px;background:#0b1220;border-radius:12px;border:1px solid rgba(180,196,219,0.26);font-family:ui-monospace,monospace;font-size:13px;line-height:1.55";
      pre.textContent = dec.decode(bytes);
      body.appendChild(pre);
    } else {
      var a = document.createElement("a"); a.href = url; a.download = m.name; a.textContent = "Download " + m.name;
      a.className = "primary"; a.style.cssText = "padding:12px 18px;text-decoration:none;color:#fff;display:inline-block;border-radius:10px";
      body.appendChild(a);
    }
    $("#preview").hidden = false;
  }

  /* Idle lock */
  function resetIdleTimer() {
    if (state.idleTimer) clearTimeout(state.idleTimer);
    if (!state.masterKey) return;
    if (!settings.idleLockMs || settings.idleLockMs <= 0) return; state.idleTimer = setTimeout(function () { lockVault("Auto-locked after inactivity."); }, settings.idleLockMs);
  }
  // When user triggers an in-app flow that briefly takes them out of the app
  // (permission prompt, app settings, share sheet), pause bg-lock so they aren't logged out.
  function pauseBgLock(ms) {
    state._bgLockPauseUntil = Date.now() + (ms || 60000);
  }
  function bgLockIsPaused() {
    return state._bgLockPauseUntil && Date.now() < state._bgLockPauseUntil;
  }

    function lockVault(reason) {
    state.masterKey = null; state.totpSecret = null; state.lockerKey = null;
    state.metaCache = { main:null, locker:null };
    clearBlobUrlCache();
    if (state.idleTimer) { clearTimeout(state.idleTimer); state.idleTimer = null; }
    if (state.autoSaveTimer) { clearTimeout(state.autoSaveTimer); state.autoSaveTimer = null; }
    var pad = $("#notePad"); if (pad) { pad.value = ""; delete pad.dataset.editingId; }
    $("#lockerGate").style.display = ""; $("#lockerBody").style.display = "none";
    $("#preview").hidden = true;
    show("lock");
    if (reason) toast(reason);
  }

  function setNoteStatus(kind, label) {
    var s = $("#noteStatus"); if (!s) return;
    s.classList.remove("dirty","saved");
    if (kind === "dirty") s.classList.add("dirty");
    if (kind === "saved") s.classList.add("saved");
    var lab = s.querySelector(".label"); if (lab) lab.textContent = label;
  }

  async function autosaveNote() {
    var pad = $("#notePad"); var text = pad.value.trim();
    if (!text) { setNoteStatus("", "New note"); return; }
    var name = (text.split("\n")[0] || "note").slice(0, 40);
    var bytes = enc.encode(text);
    try {
      if (pad.dataset.editingId) await removeBlob(pad.dataset.editingId, false);
      var id = await addBlob({ kind:"note", name:name, mime:"text/plain", bytes:bytes, locker:false });
      pad.dataset.editingId = id;
      setNoteStatus("saved", "Saved · " + new Date().toLocaleTimeString());
      if (state.currentTab === "notes") renderTab("notes");
    } catch (e) {
      setNoteStatus("dirty", "Save failed");
      toast("Note save failed", "err");
    }
  }

  function beginEnrollment() {
    var secret = rand(20);
    state._pendingSecret = secret;
    var label  = encodeURIComponent("Papaya Vault");
    var issuer = encodeURIComponent("Papaya");
    var uri = "otpauth://totp/" + label + "?secret=" + b32(secret) + "&issuer=" + issuer + "&algorithm=SHA1&digits=6&period=30";
    try {
      window.QRMini.toCanvas($("#qr"), uri, { size: 220, margin: 2, dark: "#0b1220", light: "#ffffff" });
    } catch (e) {
      toast("QR render failed", "err", 4500);
      console.error("QR fail", e);
    }
    $("#secretText").textContent = "Manual key: " + b32(secret);
  }

  /* Boot */
  async function boot() {
    try {
      state.db = await openDB();
    } catch (e) {
      toast("Failed to open vault DB", "err", 5000);
      console.error(e);
      return;
    }

    var meta = await dbGet(state.db, STORE_META, "vault");
    var hasVault = !!meta;
    if (!hasVault) {
      show("enroll");
      beginEnrollment();
    }

    $$("[data-toggle]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var input = $("#" + btn.dataset.toggle);
        if (!input) return;
        var reveal = input.type === "password";
        input.type = reveal ? "text" : "password";
        btn.textContent = reveal ? "Hide" : "Show";
        haptic("selection");
      });
    });

    $("#unlockForm").addEventListener("submit", async function (e) {
      e.preventDefault();
      var m = $("#lockMsg"); setMsg(m, "Deriving key…", "load");
      loader(true, "Unlocking vault");
      try {
        await unlock($("#pw").value, $("#otp").value.trim());
        $("#pw").value = ""; $("#otp").value = "";
        setMsg(m, "");
        show("vault"); switchTab("images"); resetIdleTimer();
        haptic("medium");
        toast("Vault unlocked", "ok", 1500);
      } catch (err) { setMsg(m, err.message, "err"); haptic("heavy"); }
      finally { loader(false); }
    });

    $("#enrollBtn").addEventListener("click", function () {
      show("enroll"); beginEnrollment();
    });

    var back = $("#backToLockBtn");
    if (back) back.addEventListener("click", function () { show("lock"); });

    $("#secretText").addEventListener("click", async function () {
      var v = $("#secretText").textContent.replace(/^Manual key:\s*/, "");
      try { await navigator.clipboard.writeText(v); toast("Secret copied", "ok"); haptic("light"); }
      catch (e) { toast("Copy failed", "err"); }
    });

    $("#finishEnrollBtn").addEventListener("click", async function () {
      var m = $("#enrollMsg");
      var pw = $("#newPw").value, pw2 = $("#newPw2").value, code = $("#enrollOtp").value.trim();
      if (pw.length < 10) return setMsg(m, "Passphrase must be at least 10 characters.", "err");
      if (pw !== pw2)     return setMsg(m, "Passphrases do not match.", "err");
      if (!/^\d{6}$/.test(code)) return setMsg(m, "Enter the 6-digit code from your authenticator app.", "err");
      setMsg(m, "Deriving key, wrapping secrets…", "load");
      loader(true, "Creating vault");
      try {
        var secret = state._pendingSecret;
        if (!secret) throw new Error("No secret generated. Reopen enrollment.");
        // Verify TOTP code matches the generated secret BEFORE spending time on Argon2id.
        if (!(await totpVerify(secret, code, 1))) {
          throw new Error("Code didn't match. Open your authenticator app and use the CURRENT code for Papaya.");
        }
        var salt = rand(16);
        var master = await deriveMaster(pw, salt);
        var wrapped = await aesEncrypt(master, secret, enc.encode("totp-secret"));
        await dbPut(state.db, STORE_META, {
          kdf:"argon2id", argon:ARGON, salt:b64(salt), wrappedSecret:wrapped, created:Date.now()
        }, "vault");
        // Sanity round-trip: immediately try to decrypt what we just wrote.
        // If this fails, the vault wouldn't unlock either — fail loud now.
        var verify = await aesDecrypt(master, wrapped, enc.encode("totp-secret"));
        if (verify.length !== secret.length) throw new Error("Internal verification failed (length mismatch).");
        for (var vi = 0; vi < secret.length; vi++) {
          if (verify[vi] !== secret[vi]) throw new Error("Internal verification failed (byte mismatch).");
        }
        state.masterKey = master; state.totpSecret = secret; state._pendingSecret = null;
        setMsg(m, "Vault created.", "ok");
        show("vault"); switchTab("images"); resetIdleTimer();
        toast("Vault created", "ok"); haptic("heavy");
      } catch (err) {
        setMsg(m, err && err.message ? err.message : String(err), "err");
        haptic("heavy");
      }
      finally { loader(false); }
    });

    $$(".tab").forEach(function (t) { t.addEventListener("click", function () { switchTab(t.dataset.tab); }); });

    var addHandler = function () {
      pauseBgLock(300000);  // 5 min — user may browse gallery / take a photo
      $("#pickFile").click();
    };
    $("#addBtn").addEventListener("click", addHandler);
    $("#fab").addEventListener("click", addHandler);
    $("#pickFile").addEventListener("change", async function (e) {
      // Extend pause through the entire encryption step too
      pauseBgLock(600000);
      var files = Array.prototype.slice.call(e.target.files || []);
      if (!files.length) return;
      var locker = state.currentTab === "locker" && !!state.lockerKey;
      if (state.currentTab === "locker" && !state.lockerKey) { toast("Open the locker first", "err"); e.target.value = ""; return; }
      // If the user was on Settings when they tapped Add, render the correct target tab after.
      var targetTab = state.currentTab;
      if (targetTab === "settings") targetTab = "images";
      loader(true, "Encrypting " + files.length + " file" + (files.length > 1 ? "s" : ""));
      var okCount = 0, failCount = 0, errors = [];
      for (var i = 0; i < files.length; i++) {
        var f = files[i];
        try {
          loader(true, "Encrypting " + (i+1) + " of " + files.length + ": " + (f.name || "file"));
          var bytes = new Uint8Array(await f.arrayBuffer());
          var kind = targetTab === "notes" ? "note"
                   : targetTab === "files" ? "files"
                   : kindFromMime(f.type);
          await addBlob({ kind: kind, name: f.name, mime: f.type, bytes: bytes, locker: locker });
          okCount++;
        } catch (err) {
          failCount++;
          errors.push((f.name || "file") + ": " + (err && err.message ? err.message : err));
          console.warn("Add failed for", f.name, err);
        }
      }
      e.target.value = "";
      loader(false);
      if (okCount) toast(okCount + " added", "ok");
      if (failCount) {
        toast(failCount + " failed: " + (errors[0] || "unknown error"), "err", 5000);
        console.warn("All add failures:", errors);
      }
      haptic("medium");
      try {
        if (locker) renderLocker();
        else renderTab(targetTab);
      } catch (err) {
        console.warn("Post-add render failed:", err);
      }
    });

    $("#saveNote").addEventListener("click", async function () {
      await autosaveNote(); toast("Note saved", "ok"); haptic("light");
    });
    $("#newNote").addEventListener("click", function () {
      var pad = $("#notePad"); pad.value = ""; delete pad.dataset.editingId;
      setNoteStatus("", "New note"); pad.focus();
    });
    $("#notePad").addEventListener("input", function () {
      setNoteStatus("dirty", "Editing…");
      if (!settings.autosaveNotes) return;
      if (state.autoSaveTimer) clearTimeout(state.autoSaveTimer);
      state.autoSaveTimer = setTimeout(autosaveNote, AUTOSAVE_MS);
    });

    $("#lockBtn").addEventListener("click", function () { lockVault(); haptic("heavy"); });

    $("#openLocker").addEventListener("click", async function () {
      var m = $("#lockerMsg");
      try {
        var pw = $("#lockerPw").value;
        if (pw.length < 8) throw new Error("Need 8+ chars.");
        setMsg(m, "Deriving locker key…", "load");
        loader(true, "Opening locker");
        var meta = await dbGet(state.db, STORE_META, "vault");
        var saltBytes = ub64(meta.salt);
        var combined = new Uint8Array(7 + saltBytes.length);
        combined.set(enc.encode("locker|"), 0); combined.set(saltBytes, 7);
        state.lockerKey = await deriveMaster(pw, combined);
        state.metaCache.locker = null;
        $("#lockerPw").value = ""; setMsg(m, "");
        renderLocker();
        toast("Locker open", "ok"); haptic("medium");
        var fab = $("#fab"); if (fab) fab.classList.add("show");
      } catch (err) { setMsg(m, err.message, "err"); haptic("heavy"); }
      finally { loader(false); }
    });
    var cl = $("#closeLocker");
    if (cl) cl.addEventListener("click", function () {
      state.lockerKey = null; state.metaCache.locker = null;
      $("#lockerGate").style.display = ""; $("#lockerBody").style.display = "none";
      toast("Locker closed", "ok");
    });

    $("#closePrev").addEventListener("click", function () { $("#preview").hidden = true; });
    $("#preview").addEventListener("click", function (e) { if (e.target.id === "preview") $("#preview").hidden = true; });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("#preview").hidden) $("#preview").hidden = true; });

    $$("[data-search]").forEach(function (inp) {
      inp.addEventListener("input", function () {
        var name = inp.dataset.search;
        searchTerms[name] = inp.value;
        if (name === "locker") renderLocker(); else renderTab(name);
      });
    });

    ["pointerdown","keydown","touchstart","input","wheel"].forEach(function (ev) {
      window.addEventListener(ev, function () { if (state.masterKey) resetIdleTimer(); }, { passive: true });
    });

    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden" && state.masterKey) {
        setTimeout(function () {
          if (bgLockIsPaused()) return;
          if (document.visibilityState === "hidden" && state.masterKey) lockVault("Locked when backgrounded.");
        }, settings.bgGraceMs);
      }
    });
    window.addEventListener("pagehide", function () { if (state.masterKey) lockVault(); });

    try {
      var cap = window.Capacitor;
      if (cap && cap.Plugins && cap.Plugins.App) {
        cap.Plugins.App.addListener("appStateChange", function (st) {
          if (!st.isActive && state.masterKey) setTimeout(function () {
            if (bgLockIsPaused()) return;
            if (state.masterKey) lockVault("Locked in background.");
          }, settings.bgGraceMs);
        });
        cap.Plugins.App.addListener("backButton", async function (ev) {
          // 1. Preview overlay open? close it
          if (!$("#preview").hidden) { $("#preview").hidden = true; return; }
          // 2. Confirm modal open? cancel it
          if ($("#modal").classList.contains("show")) { $("#modalCancel").click(); return; }
          // 3. Locker is open with content? close locker body first
          if (state.lockerKey && state.currentTab === "locker") {
            var lcl = $("#closeLocker"); if (lcl) { lcl.click(); return; }
          }
          // 4. In vault on a non-Images tab? go back to Images (preserves session)
          if (state.masterKey && state.currentTab && state.currentTab !== "images") {
            switchTab("images");
            return;
          }
          // 5. In vault on Images tab? ask to confirm exit (DON'T auto-lock)
          if (state.masterKey) {
            var out = await confirmModal({
              title:"Exit app?",
              body:"Your vault will stay unlocked for the background-lock grace period, then auto-lock. Tap Exit to leave, or Lock now to lock immediately.",
              okText:"Exit", okClass:"primary"
            });
            if (out) { try { cap.Plugins.App.exitApp(); } catch (e) {} }
            return;
          }
          // 6. Not logged in — exit cleanly
          try { cap.Plugins.App.exitApp(); } catch (e) {}
        });
      }
    } catch (e) {}

    try {
      var cap2 = window.Capacitor;
      if (cap2 && cap2.Plugins && cap2.Plugins.StatusBar) {
        cap2.Plugins.StatusBar.setBackgroundColor({ color: "#0b1220" });
        cap2.Plugins.StatusBar.setStyle({ style: "DARK" });
      }
    } catch (e) {}
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(function () {});
  }
})();
