// Historique des custom users — partagé entre le content script et le popup.
// Entrée : { identifier, userId?, username?, pinned?, sites? }  (identifier = ce qui a été saisi : userId, shortId ou email)
// sites : sous-ensemble de ['l1', 'mpg', 'mpp'] = où le custom user a été utilisé → couleur du userId (vert / bleu / orange / arc-en-ciel si plusieurs)
// Les entrées épinglées restent en tête, ne comptent pas dans la limite et survivent au « Clear all ».
// Un historique par environnement : prod (clé `hist`) et dev (clé `hist_dev`).
// prod = domaine nu ou www. (mpg.football, mpp.football, ligue1.com) ; tout le reste (dev., staging., localhost…) = dev.
const MpgHist = (() => {
  const MAX = 15, PROD = ['mpg.football', 'mpp.football', 'ligue1.com'];
  const envOf = hostname => (PROD.includes(String(hostname).replace(/^www\./, '')) ? 'prod' : 'dev');
  // Content script : env de la page. Popup : fixé par setEnv() d'après l'onglet actif (prod par défaut).
  let env = location.protocol === 'chrome-extension:' ? 'prod' : envOf(location.hostname);
  const key = () => (env === 'dev' ? 'hist_dev' : 'hist');
  const norm = e => (typeof e === 'string' ? { identifier: e } : e); // migration depuis l'ancien format (chaînes)
  const get = async () => { const k = key(); return ((await chrome.storage.local.get(k))[k] || []).map(norm); };
  const save = h => {
    const pinned = h.filter(e => e.pinned), rest = h.filter(e => !e.pinned).slice(0, MAX);
    return chrome.storage.local.set({ [key()]: [...pinned, ...rest] });
  };
  const label = e => (e.userId || e.identifier) + (e.username ? ' - ' + e.username : '');
  const withSite = (sites, site) => (site && !(sites || []).includes(site) ? [...(sites || []), site].sort() : sites);
  const mergeSites = (a, b) => { const m = [...new Set([...(a || []), ...(b || [])])].sort(); return m.length ? m : undefined; };

  // Lignes de l'historique (avatar coloré selon le(s) site(s) d'utilisation) — injecté dans le document / shadow root du rendu
  const CSS = `
    .mpgcu-hist{list-style:none;padding:0;margin:0;max-height:240px;overflow:auto}
    .mpgcu-hist li{position:relative;display:flex;align-items:center;gap:10px;padding:6px;border-radius:10px;cursor:pointer}
    .mpgcu-hist li:hover{background:#1e2447}
    .mpgcu-hist li.pinned+li:not(.pinned){margin-top:9px}
    .mpgcu-hist li.pinned+li:not(.pinned)::before{content:'';position:absolute;left:6px;right:6px;top:-5px;height:1px;background:#232a52}
    .mpgcu-hist .av{flex:none;width:30px;height:30px;border-radius:50%;display:grid;place-items:center;font-weight:700;font-size:13px;background:#2b3361;color:#c9cff5}
    .mpgcu-hist .av.mpg{background:#3ddc84;color:#06200f}
    .mpgcu-hist .av.mpp{background:#4ea1ff;color:#06162b}
    .mpgcu-hist .av.l1{background:#ffa94d;color:#2b1500}
    .mpgcu-hist .av.both{background:conic-gradient(#3ddc84 0 120deg,#4ea1ff 0 240deg,#ffa94d 0);color:#0b0f1a}
    .mpgcu-hist .av.img{box-shadow:0 0 0 2px #161b33,0 0 0 3.5px var(--ring,#2b3361);overflow:hidden}
    .mpgcu-hist .av.img.mpg{--ring:#3ddc84}.mpgcu-hist .av.img.mpp{--ring:#4ea1ff}.mpgcu-hist .av.img.l1{--ring:#ffa94d}.mpgcu-hist .av.img.both{--ring:#c9cff5}
    .mpgcu-hist .av img{width:100%;height:100%;object-fit:cover;display:block}
    .mpgcu-hist .tx{flex:1;min-width:0;display:flex;flex-direction:column}
    .mpgcu-hist .nm,.mpgcu-hist .sub{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .mpgcu-hist .nm{font-weight:600;color:#eef0ff}
    .mpgcu-hist .sub{font-size:12px;color:#aab2e0}
    .mpgcu-hist button{flex:none;width:28px;height:28px;padding:0;border:0;border-radius:8px;background:transparent;color:#aab2e0;display:grid;place-items:center;cursor:pointer;font:16px/1 system-ui,sans-serif;opacity:0;transition:opacity .15s}
    .mpgcu-hist li:hover button,.mpgcu-hist button:focus-visible{opacity:1}
    .mpgcu-hist button:hover{background:#2b3361;color:#fff}
    .mpgcu-hist li.pinned .pin{opacity:1;color:#3ddc84}
    .mpgcu-hist li.pinned .pin svg{fill:currentColor}`;
  const ensureCss = node => {
    const root = node.getRootNode();
    const host = root.head || root; // Document → <head>, ShadowRoot → lui-même
    if (!host.querySelector || host.querySelector('style[data-mpgcu-hist]')) return;
    const st = document.createElement('style'); st.dataset.mpgcuHist = '1'; st.textContent = CSS; host.append(st);
  };
  const siteClass = e => { const s = e.sites || []; return s.length > 1 ? 'both' : s[0] || ''; };
  const SITE_NAMES = { mpg: 'MPG', mpp: 'MPP', l1: 'Ligue 1' };
  const siteTitle = e => {
    const n = (e.sites || []).map(s => SITE_NAMES[s] || s);
    return n.length ? 'Utilisé sur ' + (n.length > 1 ? n.slice(0, -1).join(', ') + ' et ' + n[n.length - 1] : n[0]) : '';
  };

  const PIN_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>';

  const api = {
    get, label, envOf,
    get env() { return env; },
    setEnv(e) { env = e === 'dev' ? 'dev' : 'prod'; },
    async add(identifier, site) {
      const h = await get();
      const prev = h.find(e => e.identifier === identifier || e.userId === identifier);
      const rest = h.filter(e => e !== prev);
      const entry = { ...(prev || {}), identifier };
      const sites = withSite(entry.sites, site); if (sites) entry.sites = sites;
      await save(entry.pinned ? h.map(e => (e === prev ? entry : e)) : [entry, ...rest]);
    },
    // Complète l'entrée avec le userId, le username et l'avatar du user affiché, et dédoublonne par userId
    async resolve(identifier, userId, username, site, avatar) {
      const h = await get();
      const i = h.findIndex(e => e.identifier === identifier);
      if (i < 0) return false;
      const dup = h.find((x, j) => j !== i && x.userId && x.userId === userId);
      const sites = withSite(mergeSites(h[i].sites, dup && dup.sites), site);
      const e = { ...h[i], userId, ...(!h[i].username && dup && dup.username ? { username: dup.username } : {}), ...(username ? { username } : {}), ...(!h[i].avatar && dup && dup.avatar ? { avatar: dup.avatar } : {}), ...(avatar ? { avatar } : {}), ...(dup && dup.pinned ? { pinned: true } : {}), ...(sites ? { sites } : {}) };
      h[i] = e;
      await save(h.filter((x, j) => j === i || !(x.userId && x.userId === userId)));
      return true;
    },
    async togglePin(identifier) {
      await save((await get()).map(e => (e.identifier === identifier ? { ...e, pinned: !e.pinned } : e)));
    },
    async remove(identifier) { await save((await get()).filter(e => e.identifier !== identifier)); },
    async clear() { await save((await get()).filter(e => e.pinned)); },

    // Rendu commun (panneau du header + popup). onApply(identifier), onChange() pour re-rendre.
    async render(ul, clearBtn, header, { onApply, onChange }) {
      const h = await get();
      ensureCss(ul);
      ul.innerHTML = '';
      header.style.display = h.length ? '' : 'none';
      ul.classList.add('mpgcu-hist');
      const title = header.querySelector('span'); if (title) title.textContent = 'Récents' + (env === 'dev' ? ' (dev)' : '');
      const hasUnpinned = h.some(e => !e.pinned);
      clearBtn.style.visibility = hasUnpinned ? '' : 'hidden';
      clearBtn.textContent = 'Tout effacer'; clearBtn.classList.remove('confirm');
      clearBtn.onclick = async () => {
        if (!clearBtn.classList.contains('confirm')) {
          clearBtn.classList.add('confirm'); clearBtn.textContent = 'Confirmer ?';
          setTimeout(() => { clearBtn.classList.remove('confirm'); clearBtn.textContent = 'Tout effacer'; }, 3000);
          return;
        }
        await api.clear(); onChange();
      };
      h.forEach(e => {
        const li = document.createElement('li');
        if (e.pinned) li.className = 'pinned';
        const name = e.username || e.identifier;
        const av = document.createElement('span');
        av.className = 'av ' + siteClass(e); av.setAttribute('aria-hidden', 'true');
        av.textContent = ((name.match(/[\p{L}\p{N}]/u) || ['?'])[0]).toUpperCase();
        if (/^https:\/\//.test(e.avatar || '')) { // avatar du compte (GET /user), l'initiale reste si l'image ne charge pas
          const img = document.createElement('img'); img.alt = ''; img.src = e.avatar;
          img.onload = () => { av.textContent = ''; av.append(img); av.classList.add('img'); };
        }
        const tx = document.createElement('span'); tx.className = 'tx';
        const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = name;
        const id = e.username ? e.userId || e.identifier : e.userId !== e.identifier ? e.userId : '';
        const sites = (e.sites || []).map(s => SITE_NAMES[s] || s).join(' + ');
        const sub = document.createElement('span'); sub.className = 'sub'; sub.textContent = [id, sites].filter(Boolean).join(' · ');
        tx.append(nm, sub);
        li.title = e.identifier + (siteClass(e) ? ' — ' + siteTitle(e) : '');
        li.onclick = () => onApply(e.identifier);
        const pin = document.createElement('button');
        pin.type = 'button'; pin.className = 'pin'; pin.innerHTML = PIN_SVG;
        pin.title = e.pinned ? 'Désépingler' : 'Épingler (gardé au « Tout effacer »)';
        pin.setAttribute('aria-label', (e.pinned ? 'Désépingler ' : 'Épingler ') + name);
        pin.onclick = async ev => { ev.stopPropagation(); await api.togglePin(e.identifier); onChange(); };
        const x = document.createElement('button');
        x.type = 'button'; x.textContent = '×'; x.title = 'Retirer';
        x.setAttribute('aria-label', 'Retirer ' + name);
        x.onclick = async ev => { ev.stopPropagation(); await api.remove(e.identifier); onChange(); };
        li.append(av, tx, pin, x); ul.append(li);
      });
    },
  };
  return api;
})();
