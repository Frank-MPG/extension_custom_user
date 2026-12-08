(() => {
  // MPP (mpp.football) : même page /debug que MPG, mais store persistant sous la clé `debug` et header sans <a href>
  // Ligue 1 (ligue1.com, Next.js) : page /en/debug-mode, même store que MPG (`mmkv.default\debug`), boutons <button><h5>
  const IS_MPP = /(^|\.)mpp\.football$/.test(location.hostname), IS_L1 = /(^|\.)ligue1\.com$/.test(location.hostname);
  const SITE = IS_MPP ? 'mpp' : IS_L1 ? 'l1' : 'mpg';
  const MAX = 15, ID = 'mpgcu-entry', STORE = IS_MPP ? 'debug' : 'mmkv.default\\debug';
  const DEBUG_PATH = IS_L1 ? '/en/debug-mode' : '/debug';
  const PILL = IS_L1 ? 'a' : 'div'; // enfant direct de l'entrée qui porte le fond « pilule »
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const currentIds = () => { try { return JSON.parse(localStorage.getItem(STORE)).state.data.identifiers || null; } catch { return null; } };
  const currentUserId = () => { const i = currentIds(); return i && (i.mpgId || i.identifier); };
  const currentIdentifier = () => { try { return JSON.parse(localStorage.getItem(STORE)).state.data.identifiers?.identifier; } catch { return undefined; } };

  // ---------- Réglages ----------
  const DEFAULTS = { rainbow: true, banner: true, forceDesktop: true };
  let settings = { ...DEFAULTS };
  chrome.storage.local.get('settings').then(r => { settings = { ...DEFAULTS, ...(r.settings || {}) }; applySettings(); });
  chrome.storage.onChanged.addListener(ch => { if (ch.settings) { settings = { ...DEFAULTS, ...(ch.settings.newValue || {}) }; applySettings(); } });
  const setSetting = (k, v) => chrome.storage.local.set({ settings: { ...settings, [k]: v } });
  function applySettings() {
    // Blocage du layout mobile : desktop.js le lit au chargement, donc on recharge si l'état change (pas sur ligue1.com)
    if (!IS_L1) syncDesktop();
    const el = document.getElementById(ID);
    if (el) el.classList.toggle('mpgcu-active', !!currentIdentifier() && settings.rainbow);
    applyBanner();
    updateLabel();
  }
  function syncDesktop() {
    const want = settings.forceDesktop ? '1' : '0';
    let stored; try { stored = localStorage.getItem('mpgcu_forceDesktop'); } catch {}
    if ((stored || '1') !== want) {
      try { localStorage.setItem('mpgcu_forceDesktop', want); } catch {}
      if (window.top === window) location.reload();
    }
  }
  // Username du custom user actif, lu dans l'historique (complété par resolve() via user-capture.js)
  let curUsername;
  async function refreshUsername() {
    const ids = currentIds();
    let name;
    if (ids && ids.identifier) {
      const h = await MpgHist.get();
      const e = h.find(x => x.identifier === ids.identifier && x.username) || (ids.mpgId && h.find(x => x.userId === ids.mpgId && x.username));
      name = e ? e.username : undefined;
    }
    if (name !== curUsername) { curUsername = name; updateLabel(); }
  }
  chrome.storage.onChanged.addListener(ch => { if (ch.hist || ch.hist_dev) refreshUsername(); });
  refreshUsername();
  // Libellé du bouton : username (sinon userId) du custom user si le bandeau est caché
  function updateLabel() {
    const el = document.getElementById(ID); if (!el) return;
    const leaf = el.querySelector('[data-mpgcu-label]'); if (!leaf) return;
    const uid = currentUserId(), show = uid && !settings.banner;
    const txt = show ? curUsername || uid : uid ? 'Custom user' : 'Swap';
    if (leaf.textContent !== txt) leaf.textContent = txt;
    leaf.title = show ? 'Connecté avec : ' + uid + (curUsername ? ' - ' + curUsername : '') : '';
  }
  // Bandeau rouge "Connecté avec : <userId>"
  // MPG : <span>Connecté avec : …</span> ; MPP : <div>Connected as: …</div> ; L1 : <h4>Connecté avec: …</h4>. Le parent direct est la barre rouge.
  const BANNER_RE = /^\s*(Connecté avec|Connected (as|with))\s*:/i;
  let bars = [];
  function applyBanner() {
    bars = bars.filter(b => b.isConnected);
    if (!bars.length) {
      for (const el of document.querySelectorAll('span, div, h4')) {
        if (el.children.length || !BANNER_RE.test(el.textContent)) continue;
        if (el.parentElement) bars.push(el.parentElement);
      }
    }
    for (const bar of bars) bar.style.display = settings.banner ? '' : 'none';
  }

  // ---------- Pilote la page /debug dans une iframe cachée (même origine) ----------
  async function viaHiddenDebug(mode, value) {
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;left:-99999px;top:0;width:1300px;height:800px;visibility:hidden;pointer-events:none';
    // Le HTML n'a pas de Cache-Control : sans ce paramètre, Chrome peut servir un /debug périmé dont le bundle JS a disparu (404) → page vide
    f.src = location.origin + DEBUG_PATH + '?mpgcu=' + Date.now();
    document.documentElement.append(f);
    try {
      const label = mode === 'apply' ? 'Apply custom user' : 'Reset custom user';
      // L1 (Next.js) : le HTML SSR est là avant que React n'attache les handlers → attendre l'hydratation
      const hydrated = el => !IS_L1 || Object.keys(el).some(k => k.startsWith('__reactProps'));
      let doc, input, btn;
      for (let i = 0; i < 75; i++) { // ~15s max
        await sleep(200);
        doc = f.contentDocument; if (!doc) continue;
        input = doc.querySelector('input[placeholder="userId / shortId / email"]');
        btn = [...doc.querySelectorAll('div,button,h5')].find(e => e.children.length === 0 && e.textContent.trim() === label);
        if (IS_L1 && btn) btn = btn.closest('button') || btn;
        if (input && btn && hydrated(input) && hydrated(btn)) break;
      }
      if (!btn) return 'Page ' + DEBUG_PATH + ' : bouton « ' + label + ' » introuvable';
      const w = f.contentWindow;
      if (mode === 'apply') {
        Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set.call(input, value);
        input.dispatchEvent(new w.Event('input', { bubbles: true }));
        await sleep(200);
      }
      const t = IS_L1 ? btn : btn.parentElement || btn, o = { bubbles: true, cancelable: true, view: w, button: 0 };
      ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(ty =>
        t.dispatchEvent(ty.startsWith('pointer') ? new w.PointerEvent(ty, { ...o, pointerType: 'mouse', isPrimary: true }) : new w.MouseEvent(ty, o)));
      for (let i = 0; i < 50; i++) { // attend que le store persistant soit mis à jour
        await sleep(200);
        const cur = currentIdentifier();
        if (mode === 'apply' ? cur === value : cur === undefined) return 'ok';
        if (mode === 'apply' && /Invalid user/.test(doc.body.innerText)) return 'Utilisateur invalide : ' + value;
      }
      return 'Pas de confirmation de la page ' + DEBUG_PATH + ' (timeout)';
    } finally { f.remove(); }
  }

  async function run(mode, value) {
    value = (value || '').trim();
    if (mode === 'apply' && !value) return 'Renseigne un userId / shortId / email';
    const hideLoader = showLoader(mode, value);
    document.getElementById(ID)?.classList.add('mpgcu-busy');
    const r = await viaHiddenDebug(mode, value);
    if (r !== 'ok') { hideLoader(); document.getElementById(ID)?.classList.remove('mpgcu-busy'); toast(r, true); return r; }
    if (mode === 'apply') { await MpgHist.add(value, SITE); sessionStorage.setItem('mpgcu_applied', String(Date.now())); }
    sessionStorage.setItem('mpgcu_toast', mode === 'apply' ? 'Custom user : ' + value : 'Custom user reset');
    location.reload();
    return 'ok';
  }

  // Message depuis le popup de l'extension
  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg && msg.mpgcu) { run(msg.mode, msg.value).then(reply); return true; }
  });

  // ---------- Écran de chargement : panneau de remplacement du 4e arbitre ----------
  // Rouge = user qui sort, vert = user qui entre. Reste affiché jusqu'au rechargement (succès) ou retiré (erreur).
  function showLoader(mode, value) {
    const out = curUsername || currentUserId() || 'Moi';
    const inn = mode === 'apply' ? value : 'Moi';
    const lines = mode === 'apply'
      ? ['Le 4e arbitre lève le panneau…', 'Échauffement le long de la ligne…', 'Vérification de la licence…', 'Check VAR en cours…', 'Le coach donne les consignes…']
      : ['Retour au vestiaire…', 'On rend le maillot…', 'Le titulaire revient…', 'Check VAR en cours…'];
    const h = document.createElement('div');
    h.style.cssText = 'position:fixed;inset:0;z-index:2147483647';
    const s = h.attachShadow({ mode: 'open' });
    s.innerHTML = `<style>
      .bg{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:26px;
        background:radial-gradient(ellipse at center,#0d3b22e6,#03140bf2 70%);backdrop-filter:blur(6px);font:600 15px system-ui,sans-serif;color:#e8f2ec;animation:fade .25s ease}
      .bg::before{content:'';position:absolute;inset:0;pointer-events:none;opacity:.04;
        background:repeating-linear-gradient(90deg,#fff 0 80px,transparent 80px 160px)}
      .board{position:relative;width:min(340px,86vw);padding:18px 18px 14px;border-radius:16px;background:#111;border:3px solid #2a2a2a;
        box-shadow:0 0 0 6px #1b1b1b,0 24px 60px #000c;animation:raise .6s cubic-bezier(.3,1.5,.5,1) both}
      .board::after{content:'';position:absolute;left:50%;bottom:-46px;width:16px;height:44px;transform:translateX(-50%);background:linear-gradient(90deg,#222,#444,#222);border-radius:0 0 6px 6px}
      .row{display:flex;align-items:center;gap:12px;padding:10px 12px;border-radius:8px;background:#000;
        background-image:radial-gradient(#ffffff10 1px,transparent 1.5px);background-size:5px 5px}
      .row+.row{margin-top:10px}
      .arr{font-size:26px;line-height:1;animation:bob 1s ease-in-out infinite}
      .num{flex:1;min-width:0;font:700 28px/1.2 ui-monospace,Menlo,monospace;letter-spacing:.06em;text-transform:uppercase;
        overflow:hidden;text-overflow:ellipsis;white-space:nowrap;animation:flick 2.4s steps(1) infinite}
      .out{color:#ff3b3b;text-shadow:0 0 6px #ff3b3b,0 0 18px #ff3b3b88}
      .in{color:#2bff88;text-shadow:0 0 6px #2bff88,0 0 18px #2bff8888}
      .in .arr{animation-direction:reverse}
      .lbl{font-size:10px;letter-spacing:.2em;opacity:.6;color:#fff;text-shadow:none;writing-mode:vertical-rl;transform:rotate(180deg)}
      .msg{min-height:20px;text-shadow:0 1px 4px #000;margin-top:30px;transition:opacity .25s}
      .pitch{position:relative;width:min(300px,76vw);height:2px;background:#ffffff40;border-radius:2px}
      .ball{position:absolute;top:-9px;left:0;font-size:18px;animation:roll 1.8s ease-in-out infinite alternate}
      @keyframes fade{from{opacity:0}}
      @keyframes raise{from{transform:translateY(60px) scale(.9);opacity:0}}
      @keyframes bob{50%{transform:translateY(5px)}}
      @keyframes flick{0%,100%{opacity:1}48%{opacity:1}50%{opacity:.35}52%{opacity:1}}
      @keyframes roll{from{left:0;transform:rotate(0)}to{left:calc(100% - 18px);transform:rotate(720deg)}}
      @media (prefers-reduced-motion: reduce){*{animation:none!important}}
    </style>
    <div class="bg" role="status" aria-live="polite">
      <div class="board">
        <div class="row out"><span class="lbl">OUT</span><span class="arr">▼</span><span class="num"></span></div>
        <div class="row in"><span class="lbl">IN</span><span class="arr">▲</span><span class="num"></span></div>
      </div>
      <div class="msg"></div>
      <div class="pitch"><span class="ball">⚽</span></div>
    </div>`;
    const [o, i] = s.querySelectorAll('.num');
    o.textContent = out; o.title = out; i.textContent = inn; i.title = inn;
    // Username du user entrant s'il est déjà dans l'historique (sinon on garde l'id saisi)
    if (mode === 'apply') MpgHist.get().then(h => {
      const e = h.find(x => (x.identifier === value || x.userId === value) && x.username);
      if (e) { i.textContent = e.username; i.title = value + ' - ' + e.username; }
    });
    const msg = s.querySelector('.msg');
    let k = 0; msg.textContent = lines[0];
    const timer = setInterval(() => {
      msg.style.opacity = 0;
      setTimeout(() => { msg.textContent = lines[++k % lines.length]; msg.style.opacity = 1; }, 250);
    }, 2200);
    document.documentElement.append(h);
    return () => { clearInterval(timer); h.remove(); };
  }

  // ---------- UI ----------
  let host, root, toastEl;
  function toast(t, err) {
    toastEl?.remove();
    const d = toastEl = document.createElement('div');
    d.textContent = t;
    d.style.cssText = `position:fixed;bottom:20px;left:50%;transform:translateX(-50%);background:#06200f;color:${err ? '#ff6b6b' : '#3ddc84'};padding:8px 14px;border-radius:8px;font:600 13px system-ui;z-index:2147483647;box-shadow:0 4px 16px #0006`;
    document.documentElement.append(d); setTimeout(() => d.remove(), t === '…' ? 20000 : 3000);
  }
  function buildPanel() {
    host = document.createElement('div');
    host.style.cssText = 'position:fixed;z-index:2147483647;display:none';
    root = host.attachShadow({ mode: 'open' });
    // Design « Vestiaire » (Claude Design, proposition A) : indigo assorti au header MPG
    root.innerHTML = `<style>
      .p{width:320px;box-sizing:border-box;background:#161b33;border:1px solid #2b3361;border-radius:16px;box-shadow:0 16px 40px #0008;color:#eef0ff;font:13px system-ui,sans-serif;overflow:hidden}
      .sec{padding:14px;display:flex;flex-direction:column;gap:10px}.sec+.sec{border-top:1px solid #232a52}
      .me{display:flex;align-items:center;gap:10px}
      .meav{flex:none;width:32px;height:32px;border-radius:50%;background:#2b3361;color:#c9cff5;display:grid;place-items:center}.meav.on{background:#3ddc84;color:#06200f}
      .meav{overflow:hidden}.meav img{width:100%;height:100%;object-fit:cover;display:block}.meav.img svg{display:none}.meav.img.on{box-shadow:0 0 0 2px #161b33,0 0 0 3.5px #3ddc84}
      .metx{display:flex;flex-direction:column;min-width:0}.who{font-weight:600;font-size:14px}.cur{color:#aab2e0;font-size:12px}
      .who,.cur{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .field{display:flex;align-items:center;gap:8px;height:44px;padding:0 10px;box-sizing:border-box;border-radius:10px;background:#0f1328;border:1.5px solid #2b3361;color:#aab2e0}
      .field:focus-within{border-color:#4a55e0}
      .field input{flex:1;min-width:0;border:0;outline:0;background:transparent;color:#eef0ff;font:14px system-ui,sans-serif;padding:0}
      .field input::placeholder{color:#7e87b5}
      kbd{padding:2px 6px;border-radius:5px;border:1px solid #3a4378;font:11px system-ui,sans-serif}
      .row{display:flex;gap:8px}
      .row button{height:44px;border-radius:10px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px}
      .a{flex:1;border:0;background:#3ddc84;color:#06200f;font:700 14px system-ui,sans-serif}.a:hover{background:#5fe69c}
      .r{flex:none;width:44px;border:1px solid #2b3361;background:transparent;color:#aab2e0}.r:hover{background:#1e2447;color:#fff}
      button:focus-visible,input.sw:focus-visible{outline:2px solid #4a55e0;outline-offset:2px}
      #hsec{padding:10px 8px 8px;gap:6px}
      .hh{display:flex;justify-content:space-between;align-items:center;padding:0 6px;color:#aab2e0;font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase}
      .lnk{border:0;background:none;padding:0;cursor:pointer;color:#aab2e0;font:500 12px system-ui,sans-serif}.lnk:hover{color:#ff8a8a}.lnk.confirm{color:#ff6b6b;font-weight:600}
      .opts{gap:8px;color:#c9cff5;font-size:12px}
      .opts label{display:flex;justify-content:space-between;align-items:center;gap:10px;cursor:pointer}
      input.sw{appearance:none;flex:none;width:30px;height:18px;margin:0;border-radius:9px;background:#3a4378;position:relative;cursor:pointer;transition:background .15s}
      input.sw::after{content:'';position:absolute;left:2px;top:2px;width:14px;height:14px;border-radius:50%;background:#c9cff5;transition:transform .15s}
      input.sw:checked{background:#3ddc84}input.sw:checked::after{transform:translateX(12px);background:#fff}
    </style>
    <div class="p">
      <div class="sec">
        <div class="me"><span class="meav" id="meav" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8.5" r="3.6"/><path d="M5 20c1.2-3.6 3.8-5.4 7-5.4s5.8 1.8 7 5.4"/></svg></span>
          <div class="metx"><span class="who" id="who"></span><span class="cur" id="cur"></span></div></div>
        <label class="field"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input type="text" id="q" autocomplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" placeholder="userId, shortId ou email" aria-label="userId, shortId ou email"><kbd>Entrée</kbd></label>
        <div class="row">
          <button type="button" class="a" id="apply"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 7h11l-3-3M17 17H6l3 3"/></svg>Swap</button>
          <button type="button" class="r" id="reset" title="Revenir à moi" aria-label="Revenir à moi"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4h4"/></svg></button>
        </div>
      </div>
      <div class="sec" id="hsec"><div class="hh" id="hh"><span>Récents</span><button type="button" class="lnk" id="clear">Tout effacer</button></div><ul id="hist"></ul></div>
      <div class="sec opts">
        <label>Arc-en-ciel quand actif<input type="checkbox" class="sw" id="optRainbow"></label>
        <label>Bandeau « Connecté avec »<input type="checkbox" class="sw" id="optBanner"></label>
        <label>Toujours la version Bureau (recharge)<input type="checkbox" class="sw" id="optDesktop"></label>
      </div>
    </div>`;
    const $ = id => root.getElementById(id);
    $('optRainbow').onchange = e => setSetting('rainbow', e.target.checked);
    $('optBanner').onchange = e => setSetting('banner', e.target.checked);
    $('optDesktop').onchange = e => setSetting('forceDesktop', e.target.checked);
    $('apply').onclick = () => { hide(); run('apply', $('q').value); };
    $('reset').onclick = () => { hide(); run('reset'); };
    $('q').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { hide(); run('apply', $('q').value); } if (e.key === 'Escape') hide(); });
    host.addEventListener('mousedown', e => e.stopPropagation());
    document.addEventListener('mousedown', hide);
    document.documentElement.append(host);
  }
  async function renderPanel() {
    root.getElementById('optRainbow').checked = settings.rainbow;
    root.getElementById('optBanner').checked = settings.banner;
    root.getElementById('optDesktop').checked = settings.forceDesktop;
    const cur = currentIdentifier(), uid = currentUserId();
    root.getElementById('who').textContent = 'Connecté en tant que ' + (cur ? curUsername || uid || cur : 'toi');
    root.getElementById('cur').textContent = cur ? 'Custom user : ' + cur : 'Aucun custom user actif';
    const meav = root.getElementById('meav');
    meav.classList.toggle('on', !!cur); meav.classList.remove('img'); meav.querySelector('img')?.remove();
    // Avatar : celui du custom user (historique) ou le sien (dernier GET /user vu par user-capture.js)
    let pic;
    if (cur) pic = (await MpgHist.get()).find(x => (x.identifier === cur || (uid && x.userId === uid)) && x.avatar)?.avatar;
    else try { pic = JSON.parse(localStorage.getItem('mpgcu_viewedUser')).avatar; } catch {}
    if (/^https:\/\//.test(pic || '')) {
      const img = document.createElement('img'); img.alt = ''; img.src = pic;
      img.onload = () => { meav.append(img); meav.classList.add('img'); };
    }
    await MpgHist.render(root.getElementById('hist'), root.getElementById('clear'), root.getElementById('hh'), {
      onApply: id => { hide(); run('apply', id); },
      onChange: renderPanel,
    });
    root.getElementById('hsec').style.display = root.getElementById('hh').style.display; // pas de section vide sans historique
  }
  function hide() { if (host) host.style.display = 'none'; document.getElementById(ID)?.classList.remove('mpgcu-on'); }
  async function toggle(anchor) {
    if (!host) buildPanel();
    if (host.style.display === 'block') return hide();
    const r = anchor.getBoundingClientRect();
    host.style.top = (r.bottom + 6) + 'px';
    host.style.left = Math.max(8, Math.min(r.left, innerWidth - 330)) + 'px';
    host.style.display = 'block';
    anchor.classList.add('mpgcu-on');
    await renderPanel();
    root.getElementById('q').focus();
  }

  // ---------- Entrée dans le header ----------
  // Icône (repère 32×32, cadre en 6.8–25.2) : actif = cadre + personne + pastille rouge ; inactif = personne + « + » (bouton « Swap »)
  const glyph = (c, active) => active
    ? `<rect class="mpgcu-frame" x="6.8" y="6.8" width="18.4" height="18.4" rx="5.6" stroke="${c}" stroke-width="2.4"/>` +
      `<g class="mpgcu-person" stroke="${c}" stroke-width="2.2" stroke-linecap="round">` +
      '<circle cx="16" cy="13.7" r="2.8"/><path d="M11.4 21.3c.9-2.2 2.6-3.3 4.6-3.3s3.7 1.1 4.6 3.3"/></g>' +
      '<circle class="mpgcu-dot" cx="24.6" cy="7.4" r="3.6" fill="#E8394D" stroke="#fff" stroke-width="1.6"/>'
    : `<g class="mpgcu-person" transform="translate(4 4)" stroke="${c}" stroke-width="2" stroke-linecap="round">` +
      '<circle cx="10" cy="8" r="3.5"/><path d="M3.5 19c1-3.4 3.4-5 6.5-5 1.4 0 2.6.3 3.6 1"/><path d="M18 14v6M15 17h6"/></g>';
  function injectStyle() {
    if (document.getElementById('mpgcu-style')) return;
    const st = document.createElement('style'); st.id = 'mpgcu-style';
    st.textContent = `
      #${ID} .mpgcu-icn *{transform-box:fill-box;transform-origin:center}
      #${ID} .mpgcu-frame{transition:fill .25s ease}
      #${ID}.mpgcu-on > ${PILL}{background:rgba(255,255,255,.22);border-color:rgba(255,255,255,.35)}
      #${ID}.mpgcu-on .mpgcu-frame{fill:#4a55e0;animation:mpgcu-frame .5s cubic-bezier(.3,1.6,.5,1)}
      #${ID}.mpgcu-on .mpgcu-person{animation:mpgcu-person .55s cubic-bezier(.3,1.6,.5,1) .05s}
      #${ID}.mpgcu-on .mpgcu-dot{animation:mpgcu-dot .5s ease .15s}
      #${ID}.mpgcu-busy .mpgcu-person{animation:mpgcu-busy .9s ease-in-out infinite}
      @keyframes mpgcu-frame{0%{transform:scale(1)}30%{transform:scale(.8) rotate(-6deg)}65%{transform:scale(1.08) rotate(3deg)}100%{transform:scale(1) rotate(0)}}
      @keyframes mpgcu-person{0%{transform:translateY(0)}30%{transform:translateY(2.5px) scale(.9)}65%{transform:translateY(-2px) scale(1.08)}100%{transform:translateY(0) scale(1)}}
      @keyframes mpgcu-dot{0%,100%{transform:scale(1)}50%{transform:scale(1.4)}}
      @keyframes mpgcu-busy{0%,100%{transform:translateY(0)}50%{transform:translateY(-2px)}}
      #${ID}.mpgcu-active > ${PILL}{position:relative;background:linear-gradient(90deg,#ff004c33,#ff8a0033,#ffe60033,#2bff8833,#00c2ff33,#7a5cff33,#ff00c833,#ff004c33) 0 0/300px 100% repeat-x;animation:mpgcu-rainbow 2.5s linear infinite}
      #${ID}.mpgcu-active > ${PILL}::before{content:'';position:absolute;inset:-1px;border-radius:inherit;padding:2px;background:linear-gradient(90deg,#ff004c,#ff8a00,#ffe600,#2bff88,#00c2ff,#7a5cff,#ff00c8,#ff004c) 0 0/300px 100% repeat-x;animation:mpgcu-rainbow 2.5s linear infinite;-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude;pointer-events:none}
      @keyframes mpgcu-rainbow{to{background-position:300px 0}}
      #${ID}.mpgcu-idle > ${PILL}{border:1.5px dashed rgba(255,255,255,.4)!important;border-radius:999px!important}` +
      (!IS_MPP && !IS_L1 ? `
      #${ID}.mpgcu-idle > div{padding:4px 12px 4px 6px!important}` : '') + `
      @media (prefers-reduced-motion: reduce){#${ID} *{animation:none!important}}` +
      // MPP : l'entrée n'a pas de fond « pilule » → on en crée une sans décaler la mise en page
      (IS_MPP ? `
      #${ID} > div{margin:-6px -9px;padding:5px 8px;border-radius:10px;border:1px solid transparent;transition:background .2s}
      #${ID}:hover > div{background:rgba(255,255,255,.08)}
      #${ID}.mpgcu-on > div{background:rgba(255,255,255,.14);border-color:rgba(255,255,255,.25)}` : '') +
      // L1 : idem sur le <a> cloné du menu
      (IS_L1 ? `
      #${ID} > a{margin:0 -10px 0 -4px;padding:0 10px 0 4px;border-radius:10px;border:1px solid transparent;transition:background .2s}
      #${ID}:hover > a{background:rgba(255,255,255,.08)}
      #${ID}.mpgcu-on > a{background:rgba(255,255,255,.14);border-color:rgba(255,255,255,.25)}` : '');
    (document.head || document.documentElement).append(st);
  }
  // MPP : les entrées du header sont des <div data-testid="(home)|(results)|…"> (React Native Web).
  // On clone une entrée inactive (couleur de texte majoritaire) et on remplace son icône SVG.
  function injectMpp() {
    const items = ['(home)', '(results)', '(rankings)', '(leagues)', '(profile)']
      .map(t => document.querySelector(`[data-testid="${t}"]`)).filter(e => e && e.parentElement);
    if (!items.length) return;
    const leafOf = e => [...e.querySelectorAll('*')].find(x => x.children.length === 0 && x.textContent.trim());
    const look = e => { const l = leafOf(e); if (!l) return ''; const cs = getComputedStyle(l); return cs.color + '|' + cs.fontWeight; };
    const counts = {}; items.forEach(i => { const k = look(i); counts[k] = (counts[k] || 0) + 1; });
    const best = Math.max(...Object.values(counts));
    const withSvg = items.filter(i => i.querySelector('svg'));
    const ref = withSvg.find(i => counts[look(i)] === best) || withSvg[0];
    if (!ref) return;
    const el = ref.cloneNode(true);
    el.id = ID; el.removeAttribute('data-testid'); el.removeAttribute('aria-label'); el.style.cursor = 'pointer';
    const leaf = leafOf(el);
    if (leaf) {
      leaf.dataset.mpgcuLabel = '1';
      leaf.style.cssText += ';max-width:170px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
    }
    const active = !!currentIdentifier();
    if (active) { el.title = 'Custom user actif : ' + currentIdentifier(); if (settings.rainbow) el.classList.add('mpgcu-active'); }
    else el.classList.add('mpgcu-idle');
    injectStyle();
    const refSvg = ref.querySelector('svg'), oldSvg = el.querySelector('svg');
    const r = refSvg.getBoundingClientRect(), c = leafOf(ref) ? getComputedStyle(leafOf(ref)).color : '#fff';
    const w = Math.round(r.width) || 20, h = Math.round(r.height) || 20;
    const tmp = document.createElement('div');
    tmp.innerHTML =
      `<svg class="mpgcu-icn" width="${w}" height="${h}" viewBox="4 4 24 24" fill="none" style="display:block;overflow:visible;flex-shrink:0">` +
      glyph(c, active) + '</svg>';
    const svg = tmp.firstElementChild;
    const ocs = getComputedStyle(refSvg);
    svg.style.marginRight = ocs.marginRight; svg.style.marginLeft = ocs.marginLeft;
    oldSvg.replaceWith(svg);
    el.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); toggle(el); });
    el.addEventListener('mousedown', e => e.stopPropagation());
    ref.parentElement.append(el);
    updateLabel();
  }

  // MPP : header trop chargé → libellés raccourcis et « Menu » masqué (ré-appliqué à chaque re-render)
  const MPP_RENAME = { '(home)': ['Mes Pronos', 'Pronos'], '(leagues)': ['Mes ligues', 'Ligues'] };
  function compactMppHeader() {
    const home = document.querySelector('[data-testid="(home)"]');
    if (!home) return;
    for (const [tid, [from, to]] of Object.entries(MPP_RENAME)) {
      const item = document.querySelector(`[data-testid="${tid}"]`); if (!item) continue;
      for (const el of item.querySelectorAll('*')) {
        const t = el.firstChild;
        if (el.children.length === 0 && t && t.nodeType === 3 && t.data.trim() === from) t.data = to;
      }
    }
    // « Menu » : feuille texte à côté des icônes burger/chevron, dans le même bloc que la nav
    const header = home.parentElement && home.parentElement.parentElement; if (!header) return;
    for (const el of header.querySelectorAll('div')) {
      if (el.children.length === 0 && el.textContent.trim() === 'Menu' && el.style.display !== 'none') el.style.display = 'none';
    }
  }

  // L1 : menu du header desktop = <div><a href="/en/…"><div class="w_20px">(puce si actif)</div><span>Libellé</span></a></div>.
  // On clone une entrée inactive (emplacement de puce vide), on y met l'icône et on l'ajoute en fin de menu.
  function injectL1() {
    const cal = document.querySelector('.show_desktop header nav a[href$="/calendar"]');
    const list = cal && cal.parentElement && cal.parentElement.parentElement;
    if (!list) return;
    const items = [...list.children].filter(c => c.firstElementChild && c.firstElementChild.tagName === 'A');
    const ref = items.find(c => !c.querySelector('a > div svg')) || cal.parentElement;
    const el = ref.cloneNode(true), a = el.querySelector('a');
    el.id = ID;
    a.removeAttribute('href'); a.setAttribute('role', 'button'); a.tabIndex = 0; a.style.cursor = 'pointer';
    const leaf = [...a.querySelectorAll('*')].find(x => x.children.length === 0 && x.textContent.trim());
    if (leaf) {
      leaf.dataset.mpgcuLabel = '1';
      leaf.style.cssText += ';max-width:170px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
    }
    const active = !!currentIdentifier();
    if (active) { el.title = 'Custom user actif : ' + currentIdentifier(); if (settings.rainbow) el.classList.add('mpgcu-active'); }
    else el.classList.add('mpgcu-idle');
    injectStyle();
    const c = leaf ? getComputedStyle(leaf).color : '#fff';
    const slot = a.firstElementChild && a.firstElementChild !== leaf ? a.firstElementChild : null;
    const svg =
      '<svg class="mpgcu-icn" width="20" height="20" viewBox="4 4 24 24" fill="none" style="display:block;overflow:visible">' +
      glyph(c, active) + '</svg>';
    if (slot) { slot.innerHTML = svg; slot.style.marginRight = '6px'; }
    const open = e => { e.preventDefault(); e.stopPropagation(); toggle(el); };
    a.addEventListener('click', open);
    a.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') open(e); });
    el.addEventListener('mousedown', e => e.stopPropagation());
    list.append(el);
    updateLabel();
  }

  function inject() {
    if (IS_MPP) compactMppHeader();
    if (document.getElementById(ID)) return;
    if (IS_MPP) return injectMpp();
    if (IS_L1) return injectL1();
    const ref = document.querySelector('a[href="/newsfeed"]') || document.querySelector('a[href="/profile"]');
    if (!ref || !ref.parentElement) return;
    const el = ref.cloneNode(true);
    el.id = ID; el.removeAttribute('href'); el.style.cursor = 'pointer';
    const leaf = [...el.querySelectorAll('*')].find(e => e.children.length === 0 && e.textContent.trim());
    if (leaf) {
      leaf.dataset.mpgcuLabel = '1';
      leaf.style.cssText += ';max-width:170px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
    }
    const active = !!currentIdentifier();
    if (active) { el.title = 'Custom user actif : ' + currentIdentifier(); if (settings.rainbow) el.classList.add('mpgcu-active'); }
    else el.classList.add('mpgcu-idle');
    injectStyle();
    const iconSlot = el.firstElementChild && el.firstElementChild.firstElementChild;
    if (iconSlot && iconSlot !== leaf) iconSlot.innerHTML =
      '<svg class="mpgcu-icn" width="32" height="32" viewBox="0 0 32 32" fill="none" style="display:block;overflow:visible">' +
      glyph('#fff', active) + '</svg>';
    el.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); toggle(el); });
    el.addEventListener('mousedown', e => e.stopPropagation());
    ref.parentElement.append(el);
    updateLabel();
  }

  if (window.top !== window) return; // pas dans l'iframe cachée
  let raf = 0;
  new MutationObserver(() => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; inject(); if (!settings.banner) applyBanner(); }); })
    .observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  inject();
  // Complète l'historique avec userId + username du user affiché (capturé par user-capture.js)
  (async () => {
    const ids = currentIds(); if (!ids || !ids.identifier) return;
    const appliedTs = +sessionStorage.getItem('mpgcu_applied') || 0;
    sessionStorage.removeItem('mpgcu_applied');
    for (let i = 0; !IS_L1 && i < 40; i++) { // L1 : pas de capture du username (mpgId fourni par le store)
      let v; try { v = JSON.parse(localStorage.getItem('mpgcu_viewedUser')); } catch {}
      if (v && (v.id === ids.mpgId || (appliedTs && v.ts > appliedTs))) { await MpgHist.resolve(ids.identifier, ids.mpgId || v.id, v.username, SITE, v.avatar); return; }
      await sleep(500);
    }
    await MpgHist.resolve(ids.identifier, ids.mpgId, undefined, SITE); // au moins le userId
  })();

  const pending = sessionStorage.getItem('mpgcu_toast');
  if (pending) { sessionStorage.removeItem('mpgcu_toast'); setTimeout(() => toast(pending), 800); }
})();
