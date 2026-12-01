'use strict';
// ---------- helpers ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COLORS = [['#ff885e', '#ff516a'], ['#ffcd6a', '#ffa85c'], ['#82b1ff', '#665fff'], ['#a0de7e', '#54cb68'], ['#53edd6', '#28c9b7'], ['#72d5fd', '#2a9ef1'], ['#e0a2f3', '#d669ed']];
const colorIdx = id => { const n = Math.abs(parseInt(String(id ?? '').slice(-6), 10)); return Number.isFinite(n) ? n % 7 : 0; };
const grad = id => { const c = COLORS[colorIdx(id)]; return `linear-gradient(135deg,${c[0]},${c[1]})`; };
const nameColor = id => COLORS[colorIdx(id)][1];
const initials = t => { const s = String(t || '?').trim(); const c = [...s][0] || '?'; if (/[\u3400-\u9fff\uac00-\ud7af\u3040-\u30ff]/.test(c) || /\p{Extended_Pictographic}/u.test(c)) return c; const w = s.split(/\s+/).filter(x => /^[\p{L}\p{N}]/u.test(x)); return ((w[0] || s)[0] + (w[1] && /^[A-Za-z0-9]/.test(w[1]) ? w[1][0] : '')).toUpperCase(); };
const fmtSize = b => !b ? '' : b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : b < 1073741824 ? (b / 1048576).toFixed(1) + ' MB' : (b / 1073741824).toFixed(2) + ' GB';
const fmtDur = s => { s = Math.floor(s || 0); if (!s) return ''; const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
const pad = n => String(n).padStart(2, '0');
const hm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const msgTime = iso => { const d = new Date(iso); return S.cfg && S.cfg.time_seconds ? `${hm(d)}:${pad(d.getSeconds())}` : hm(d); };
function dlgTime(iso) {
  if (!iso) return ''; const d = new Date(iso), now = new Date();
  if (d.toDateString() === now.toDateString()) return hm(d);
  const diff = (now - d) / 86400000;
  if (diff < 6) return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
  return d.getFullYear() === now.getFullYear() ? `${d.getMonth() + 1}/${d.getDate()}` : `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}
function dayLabel(d) {
  const now = new Date(), y = new Date(now - 86400000);
  if (d.toDateString() === now.toDateString()) return '今天';
  if (d.toDateString() === y.toDateString()) return '昨天';
  return d.getFullYear() === now.getFullYear() ? `${d.getMonth() + 1}月${d.getDate()}日` : `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}
function lastSeen(s) {
  if (!s) return ''; if (!s.startsWith('last:')) return s;
  const d = new Date(s.slice(5)), m = (Date.now() - d) / 60000;
  if (m < 60) return `${Math.max(1, Math.round(m))} 分钟前在线`;
  if (m < 1440) return `${Math.round(m / 60)} 小时前在线`;
  return `${dlgTime(s.slice(5))} 在线`;
}
const _recentToasts = new Map();
function toast(title, body = '', kind = '', onclick) {
  const k = title + '|' + body; if (Date.now() - (_recentToasts.get(k) || 0) < 10000) return; _recentToasts.set(k, Date.now());
  const el = document.createElement('div'); el.className = 'toast ' + kind;
  el.innerHTML = `<b>${esc(title)}</b>${esc(body)}`; el.onclick = () => { el.remove(); onclick && onclick(); };
  $('#toasts').appendChild(el); setTimeout(() => el.remove(), kind === 'err' ? 6000 : 4000);
}
let API;
async function call(name, ...args) {
  const r = await API[name](...args);
  if (!r || !r.ok) throw new Error(r ? r.error : '无响应');
  return r.data;
}
async function tryCall(name, ...args) { try { return await call(name, ...args); } catch (e) { toast('出错了', e.message, 'err'); return undefined; } }
function linkify(text, ents, hl) {
  let s = esc(text);
  s = s.replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"）。，])/g, '<a data-url="$1">$1</a>')
    .replace(/(^|[\s(])@([a-zA-Z][\w]{3,31})/g, '$1<a data-user="$2">@$2</a>')
    .replace(/(^|\s)#([\p{L}\w]+)/gu, '$1<a data-tag="$2">#$2</a>');
  if (ents) for (const e of ents) if (e.u && e.t === 'MessageEntityTextUrl') {
    const piece = esc(text.substr(e.o, e.l));
    if (piece) s = s.replace(piece, `<a data-url="${esc(e.u)}">${piece}</a>`);
  }
  if (hl) { const re = new RegExp('(' + hl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi'); s = s.replace(/(^|>)([^<]+)(?=<|$)/g, (m, a, b) => a + b.replace(re, '<mark>$1</mark>')); }
  return s;
}

// ---------- state ----------
const S = {
  cfg: null, me: null, dialogs: [], folder: 'all', query: '', globalRes: null,
  cur: null, msgs: [], loadingOld: false, noMore: false, reply: null, editing: null,
  showFiltered: false, pendingDlg: new Map(), avatars: new Map(), media: new Map(), typing: new Map(), unseen: 0, findQ: '',
};
const BUILTIN = [['all', '全部'], ['unread', '未读'], ['user', '私聊'], ['group', '群组'], ['channel', '频道'], ['bot', '机器人'], ['archived', '归档']];
let FOLDERS = BUILTIN;

// ---------- avatars & media (lazy) ----------
const avQueue = []; const avFails = new Map(); const avInflight = new Set(); let avBusy = 0;
function avatarHTML(id, title, size = '', hasPhoto = true, online = false) {
  const cached = S.avatars.get(String(id));
  const bg = cached ? `background-image:url(${cached})` : `background:${grad(id)}`;
  return `<div class="avatar ${size}" data-av="${id}" data-ph="${hasPhoto ? 1 : 0}" style="${bg}">${cached ? '' : esc(initials(title))}${online ? '<i class="dot"></i>' : ''}</div>`;
}
const avObs = new IntersectionObserver(es => es.forEach(e => {
  if (!e.isIntersecting) return; avObs.unobserve(e.target);
  const id = e.target.dataset.av; if (S.avatars.has(id) || avInflight.has(id) || e.target.dataset.ph === '0') return;
  avInflight.add(id); avQueue.push(id); pumpAv();
}), { rootMargin: '200px' });
async function pumpAv() {
  while (avBusy < 4 && avQueue.length) {
    const id = avQueue.shift(); if (S.avatars.has(id)) continue; avBusy++;
    API.avatar(Number(id)).then(r => {
      avInflight.delete(id);
      if (!r || !r.ok) { const n = (avFails.get(id) || 0) + 1; avFails.set(id, n); if (n < 4) setTimeout(() => { if (!S.avatars.has(id)) { avQueue.push(id); pumpAv(); } }, 4000 * n); return; }
      S.avatars.set(id, r.data);
      if (r && r.ok && r.data) $$(`[data-av="${id}"]`).forEach(el => { el.style.background = ''; el.style.backgroundImage = `url(${r.data})`; el.style.backgroundSize = 'cover'; el.firstChild && el.firstChild.nodeType === 3 && el.firstChild.remove(); });
    }).finally(() => { avBusy--; pumpAv(); });
  }
}
function observeAvatars(root) { $$('[data-av]', root).forEach(el => { if (!S.avatars.has(el.dataset.av)) avObs.observe(el); }); }
const mObs = new IntersectionObserver(es => es.forEach(e => {
  if (!e.isIntersecting) return; mObs.unobserve(e.target); loadMedia(e.target);
}), { rootMargin: '400px' });
async function loadMedia(box) {
  const key = box.dataset.media; const [chat, id] = key.split(':').map(Number);
  let url = S.media.get(key);
  if (url === undefined) {
    let r;
    for (let i = 0; i < 3; i++) { r = await API.media(chat, id); if (r && r.ok) break; await new Promise(z => setTimeout(z, 2000 * (i + 1))); }
    url = r && r.ok ? r.data : null; if (r && r.ok) S.media.set(key, url);
  }
  if (box.querySelector('video')) return;
  if (!url) { box.classList.remove('skeleton'); box.innerHTML = box.dataset.fallback || ''; return; }
  const keep = box.querySelector('.play');
  box.classList.remove('skeleton'); box.style.minHeight = ''; box.innerHTML = `<img src="${url}">`; if (keep) box.appendChild(keep);
}

// ---------- boot ----------
function hydrateIcons(root = document.body) { root.innerHTML = root.innerHTML.replace(/\$\{ICON\.(\w+)\}/g, (m, k) => ICON[k] || ''); }
window.addEventListener('DOMContentLoaded', () => {
  hydrateIcons($('#app'));
  const start = () => { API = window.pywebview ? window.pywebview.api : window.MOCK_API; boot(); };
  if (window.pywebview && window.pywebview.api) start();
  else { window.addEventListener('pywebviewready', start); setTimeout(() => { if (!API && window.MOCK_API) start(); }, 800); }
});
async function boot() {
  const st = await call('get_state');
  try { S.ver = (await call('version')).version; } catch { S.ver = ''; }
  S.cfg = st.cfg; applyTheme();
  bindStatic();
  if (!st.has_api) return showAuth('api');
  showAuth('connecting');
  await connectFlow();
}
function syncTitlebar() {
  if (!API || !API.set_titlebar) return;
  requestAnimationFrame(() => {
    const cs = getComputedStyle(document.documentElement);
    const toHex = c => { const m = c.trim().match(/^#([0-9a-f]{6})$/i); return m ? '#' + m[1] : ''; };
    API.set_titlebar(S.cfg.theme === 'dark', toHex(cs.getPropertyValue('--panel-2')), toHex(cs.getPropertyValue('--text')));
  });
}
function applyTheme() {
  document.documentElement.dataset.theme = S.cfg.theme;
  document.documentElement.style.setProperty('--accent', S.cfg.accent);
  const a2 = { '#3b82f6': '#6366f1', '#10b981': '#06b6d4', '#f43f5e': '#f97316', '#8b5cf6': '#ec4899', '#f59e0b': '#ef4444', '#0ea5e9': '#22c55e', '#64748b': '#334155' }[S.cfg.accent] || S.cfg.accent;
  document.documentElement.style.setProperty('--accent-2', a2);
  const b = $('#btn-theme'); if (b) b.innerHTML = S.cfg.theme === 'dark' ? ICON.sun : ICON.moon;
  syncTitlebar();
}

// ---------- auth ----------
function showAuth(step) {
  $('#auth').classList.remove('hidden'); $('#main').classList.add('hidden');
  $('#auth-err').classList.add('hidden');
  $('#step-api').classList.toggle('hidden', step !== 'api');
  $('#step-login').classList.toggle('hidden', step !== 'login');
  if (step === 'api') {
    const p = S.cfg.proxy;
    $('#f-api-id').value = S.cfg.api_id || ''; $('#f-api-hash').value = S.cfg.api_hash || '';
    $('#f-px-on').checked = !!p.enabled; $('#f-px-type').value = p.type; $('#f-px-host').value = p.host; $('#f-px-port').value = p.port;
  }
  if (step === 'connecting') { $('#step-api').classList.add('hidden'); }
}
function authErr(msg) { const e = $('#auth-err'); e.textContent = msg; e.classList.remove('hidden'); }
async function connectFlow() {
  try {
    const r = await call('connect');
    if (r.authorized) { S.me = r.me; return enterMain(); }
    showAuth('login'); startQR();
  } catch (e) {
    showAuth('api'); authErr('连不上 Telegram：' + e.message + '。检查代理是否开着、端口对不对。');
  }
}
async function startQR() {
  $('#qr-img').classList.add('skeleton'); $('#qr-img').innerHTML = '';
  try { const r = await call('start_qr'); $('#qr-img').classList.remove('skeleton'); $('#qr-img').innerHTML = r.svg; }
  catch (e) { authErr(e.message); }
}
function needPassword() { $$('.lt').forEach(x => x.classList.add('hidden')); $('.tabs-mini').classList.add('hidden'); $('#pw-box').classList.remove('hidden'); $('#f-pw').focus(); }

// ---------- main ----------
async function enterMain() {
  $('#auth').classList.add('hidden'); $('#main').classList.remove('hidden');
  renderMe(); renderFolders();
  $('#dlg-list').innerHTML = Array(9).fill('<div class="dlg"><div class="avatar skeleton"></div><div class="d-body"><div class="skeleton" style="height:12px;width:60%;border-radius:6px"></div><div class="skeleton" style="height:10px;width:85%;border-radius:6px;margin-top:8px"></div></div></div>').join('');
  await loadDialogs();
  if (S.cfg.screen_privacy) API.set_screen_privacy(true);
  // warm up the chats you are most likely to open next
  setTimeout(async () => { for (const d of S.dialogs.filter(x => !x.archived).slice(0, 6)) { await prefetchChat(d.id); await new Promise(r => setTimeout(r, 400)); } }, 4000);
  loadLearn().then(() => { if (LEARN.ads.length && S.cur) renderMsgs(); });
  setTimeout(async () => { const r = await API.pending_link(); if (r && r.ok && r.data) handleLink(r.data); }, 1500);
  if (S.cfg.auto_update !== false) { setTimeout(autoUpdate, 6000); setInterval(autoUpdate, 6 * 3600 * 1000); }
}
function renderMe() {
  const m = S.me || {};
  $('#me-box').innerHTML = `${avatarHTML(m.id, m.name, 'sm')}<div style="min-width:0"><div class="nm">${esc(m.name)}</div><div class="sub">${m.username ? '@' + esc(m.username) : '+' + esc(m.phone || '')}</div></div>`;
  observeAvatars($('#me-box'));
}
let _loadingDialogs = null;
function loadDialogs() {
  if (!_loadingDialogs) _loadingDialogs = _loadDialogs().finally(() => { _loadingDialogs = null; });
  return _loadingDialogs;
}
async function _loadDialogs() {
  // 1) instant: last session's list from disk
  if (!S.dialogs.length) { try { const c = await call('cached_dialogs'); if (c && c.length) { S.dialogs = c; renderFolders(); renderDialogs(); } } catch {} }
  // 2) fast: newest 120 chats + folders in parallel
  const [a, fs] = await Promise.all([
    call('get_dialogs', false, 120).catch(e => (toast('加载聊天失败', e.message, 'err'), null)),
    loadFolders(true),
  ]);
  if (a) mergeDialogs(a, false);
  renderFolders(); renderDialogs();
  // 3) background: everything incl. archive (folders often reference older chats)
  API.load_all_dialogs();
}
let _fillBusy = false;
async function fillFolderChats() {
  if (_fillBusy || !S.tgFolders) return;
  const have = new Set(S.dialogs.map(d => d.id)), want = new Set();
  for (const f of Object.values(S.tgFolders)) for (const id of [...f.pinned, ...f.include]) if (!have.has(id)) want.add(id);
  if (!want.size) return;
  _fillBusy = true;
  try { const r = await call('fetch_dialogs', [...want]); if (r && r.length) { mergeDialogs(r, false); scheduleListRender(); } } catch (e) { toast('分组里的部分聊天加载失败', e.message, 'err'); }
  _fillBusy = false;
}
function mergeDialogs(list, full) {
  if (full) { const m = new Map(); for (const d of list) if (!m.has(d.id)) m.set(d.id, d); S.dialogs = [...m.values()]; return; }
  const byId = new Map(S.dialogs.map(d => [d.id, d]));
  for (const d of list) byId.set(d.id, { ...(byId.get(d.id) || {}), ...d });
  S.dialogs = [...byId.values()];
}
function folderDialog(d) {
  const fs = Object.values(S.tgFolders || {});
  modalSmall(`<h2 style="font-size:17px">「${esc(d.title)}」放在哪些文件夹</h2>
    <div class="card" style="padding:6px 0;margin-top:12px;max-height:360px;overflow:auto">${fs.map(f => `<label class="switch-line" style="padding:9px 16px;margin:0;display:flex;justify-content:space-between;align-items:center"><span>${f.emoticon && /\p{Extended_Pictographic}/u.test(f.emoticon) ? f.emoticon + ' ' : ''}${esc(f.title)}${f.chatlist ? ' <small class="muted">（共享，不能改）</small>' : ''}</span><input type="checkbox" class="switch" data-fid="${f.id}" ${tgMatch(d, f) ? 'checked' : ''} ${f.chatlist ? 'disabled' : ''}></label>`).join('')}</div>
    <div style="display:flex;justify-content:flex-end;margin-top:12px"><button class="btn primary" onclick="closeModal()">完成</button></div>`);
  $$('[data-fid]').forEach(cb => cb.onchange = async () => {
    cb.disabled = true;
    const ok = await tryCall('folder_set', +cb.dataset.fid, d.id, cb.checked);
    if (!ok) cb.checked = !cb.checked; else await loadFolders(true);
    cb.disabled = false;
  });
}
async function loadFolders(silent) {
  let fs;
  try { fs = await call('get_folders'); } catch (e) { fs = []; toast('读取聊天分组失败', e.message, 'err'); }
  S.tgFolders = {};
  const custom = (fs || []).filter(f => !f.default);
  if (custom.length) {
    FOLDERS = [];
    for (const f of fs) {
      if (f.default) FOLDERS.push(['all', '全部']);
      else { S.tgFolders['tg' + f.id] = f; FOLDERS.push(['tg' + f.id, f.title, f.emoticon && /\p{Extended_Pictographic}/u.test(f.emoticon) ? f.emoticon : '']); }
    }
    if (!FOLDERS.some(x => x[0] === 'all')) FOLDERS.unshift(['all', '全部']);
    FOLDERS.push(['archived', '归档']);
    if (S.cfg.hide_all_folder) FOLDERS = FOLDERS.filter(f => f[0] !== 'all');
  } else FOLDERS = BUILTIN;
  if (!FOLDERS.some(x => x[0] === S.folder)) S.folder = 'all';
  fillFolderChats();
  if (!silent) { renderFolders(); renderDialogs(); }
}
let _unreadT;
function pushUnread() { clearTimeout(_unreadT); _unreadT = setTimeout(() => { const n = S.dialogs.filter(d => !d.archived && !d.muted).reduce((a, d) => a + (d.unread || 0), 0); API.set_unread && API.set_unread(n); document.title = n ? `(${n}) LiteGram` : 'LiteGram'; }, 300); }
function folderLayout() {
  const m = S.cfg.folder_layout || 'auto';
  return m === 'auto' ? (FOLDERS.length > 5 ? 'rail' : 'top') : m;
}
// Like Telegram Desktop: a folder without an emoji gets an icon from what it contains
function defaultFolderIcon(f) {
  if (!f) return 'folder';
  const types = [['user', f.contacts || f.non_contacts], ['users', f.groups], ['megaphone', f.broadcasts], ['bot', f.bots]].filter(x => x[1]);
  if (!f.include.length && !f.pinned.length && types.length === 1) return types[0][0];
  if (!f.include.length && !f.pinned.length && f.exclude_read && types.length >= 3) return 'bell';
  return 'folder';
}
function folderIconHTML(k, emo) {
  const c = (S.cfg.folder_icons || {})[k];
  if (c) return c.startsWith('i:') ? (ICON[c.slice(2)] || ICON.folder) : `<span class="emo">${esc(c)}</span>`;
  if (emo) return `<span class="emo">${emo}</span>`;
  return ICON[FOLDER_ICO[k] || defaultFolderIcon(S.tgFolders && S.tgFolders[k])] || ICON.folder;
}
const ICON_CHOICES = ['chats', 'folder', 'user', 'users', 'megaphone', 'bot', 'bell', 'film', 'music', 'globe', 'shield', 'database', 'hash', 'rss', 'archive', 'map'];
const EMOJI_CHOICES = '💬 📢 🤖 👥 👤 ⭐ ❤️ 🔥 💼 🏠 🎮 🎬 🎵 📚 📰 💰 📈 🛒 ✈️ 🚗 🍔 ☕ 🐱 🐶 🌸 🌙 ☀️ ⚡ 🔒 🔔 📌 🎁 💡 🛠️ 💻 🖥️ 📱 🌐 🧲 🏴‍☠️ 🎯 🧪 📦 🗂️ ✅ 🆕 🔞 🏆'.split(' ');
function folderIconPicker(k) {
  const name = (FOLDERS.find(f => f[0] === k) || [, k])[1];
  const cur = (S.cfg.folder_icons || {})[k] || '';
  modalSmall(`<h2 style="font-size:17px">「${esc(name)}」的图标</h2><p class="muted small" style="margin-top:4px">只改这台电脑上的显示，不影响手机</p>
    <div class="ip-grid">${ICON_CHOICES.map(i => `<button class="ip-cell ${cur === 'i:' + i ? 'on' : ''}" data-ic="i:${i}">${ICON[i]}</button>`).join('')}</div>
    <div class="ip-grid">${EMOJI_CHOICES.map(e => `<button class="ip-cell emo ${cur === e ? 'on' : ''}" data-ic="${e}">${e}</button>`).join('')}</div>
    <label style="margin-top:12px">或输入任意 emoji<input id="ip-custom" maxlength="8" placeholder="🙂" style="font-size:18px"></label>
    <div style="display:flex;justify-content:space-between;gap:8px;margin-top:14px"><button class="btn ghost" id="ip-reset">恢复默认</button><button class="btn primary" id="ip-ok">使用输入的</button></div>`);
  const save = async v => { S.cfg.folder_icons = { ...(S.cfg.folder_icons || {}) }; if (v) S.cfg.folder_icons[k] = v; else delete S.cfg.folder_icons[k]; await tryCall('save_config', { folder_icons: S.cfg.folder_icons }); closeModal(); renderFolders(); };
  $$('.ip-cell').forEach(b => b.onclick = () => save(b.dataset.ic));
  $('#ip-reset').onclick = () => save(null);
  $('#ip-ok').onclick = () => { const v = $('#ip-custom').value.trim(); if (v) save(v); };
}
const FOLDER_ICO = { all: 'chats', unread: 'bell', user: 'user', group: 'users', channel: 'megaphone', bot: 'bot', archived: 'archive' };
function renderFolders() {
  pushUnread();
  const cnt = k => S.dialogs.filter(d => folderMatch(d, k) && d.unread && !d.muted).length;
  const rail = folderLayout() === 'rail';
  document.body.classList.toggle('rail-mode', rail);
  if (rail) {
    $('#fold-rail').innerHTML = FOLDERS.map(([k, n, emo]) => { const c = k === 'archived' ? 0 : cnt(k);
      return `<button class="rail-item ${S.folder === k ? 'on' : ''}" data-f="${k}" title="${esc(n)}"><span class="ri-ico">${folderIconHTML(k, emo)}${c ? `<span class="ri-cnt">${c > 99 ? '99+' : c}</span>` : ''}</span><span class="ri-name">${esc(n)}</span></button>`; }).join('') + `<button class="rail-item ${S.cur && S.me && S.cur.id === S.me.id ? 'on' : ''}" data-railsaved="1" title="收藏夹（Saved Messages）"><span class="ri-ico">${ICON.bookmark}</span><span class="ri-name">收藏</span></button><div class="rail-spacer"></div><button class="rail-item rail-menu" data-railmenu="1" title="设置"><span class="ri-ico">${ICON.menu}</span><span class="ri-name">设置</span></button>`;
    $('#folders').innerHTML = '';
  } else {
    $('#fold-rail').innerHTML = '';
    $('#folders').innerHTML = FOLDERS.map(([k, n, emo]) => { const c = k === 'archived' ? 0 : cnt(k); return `<button class="folder ${S.folder === k ? 'on' : ''}" data-f="${k}">${emo ? emo + ' ' : ''}${esc(n)}${c ? `<span class="cnt">${c}</span>` : ''}</button>`; }).join('');
    const on = $('#folders .folder.on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}
// Same rules as Telegram Desktop's ChatFilter::contains
function tgMatch(d, f) {
  if (f.exclude.includes(d.id)) return false;
  if (f.pinned.includes(d.id) || f.include.includes(d.id)) return true;
  const flag = d.kind === 'bot' ? f.bots : d.kind === 'user' ? (d.contact ? f.contacts : f.non_contacts) : d.kind === 'group' ? f.groups : d.kind === 'channel' ? f.broadcasts : false;
  if (!flag) return false;
  if (f.exclude_muted && d.muted && !(d.mentions && !d.archived)) return false;
  if (f.exclude_read && !d.unread && !d.mentions && !d.unread_mark) return false;
  if (f.exclude_archived && d.archived) return false;
  return true;
}
function folderMatch(d, f) {
  if (S.tgFolders && S.tgFolders[f]) return tgMatch(d, S.tgFolders[f]);
  if (f === 'archived') return d.archived;
  if (d.archived) return false;
  if (f === 'all') return true; if (f === 'unread') return d.unread > 0 || d.mentions > 0;
  return d.kind === f;
}
const KIND_ICO = { group: 'users', channel: 'megaphone', bot: 'bot' };
function dialogHTML(d) {
  const on = S.cur && S.cur.id === d.id;
  const typing = S.typing.get(d.id);
  return `<div class="dlg ${on ? 'on' : ''}" data-id="${d.id}">
    ${avatarHTML(d.id, d.title, '', d.has_photo, d.online === '在线')}
    <div class="d-body"><div class="d-top"><div class="d-title">${KIND_ICO[d.kind] ? `<span class="d-ico">${ICON[KIND_ICO[d.kind]]}</span>` : ''}<span style="overflow:hidden;text-overflow:ellipsis">${esc(d.title)}</span>${d.verified ? `<span class="verified">${ICON.verified}</span>` : ''}${d.muted ? `<span class="d-ico">${ICON.bellOff}</span>` : ''}</div><span class="d-time">${dlgTime(d.date)}</span></div>
    <div class="d-bot"><div class="d-last">${typing ? '<span style="color:var(--accent)">正在输入…</span>' : esc(d.last)}</div>${d.mentions ? '<span class="badge at">@</span>' : ''}${d.unread ? `<span class="badge ${d.muted ? 'muted' : ''}">${d.unread > 999 ? '999+' : d.unread}</span>` : d.pinned ? `<span class="d-ico">${ICON.pin}</span>` : ''}</div></div></div>`;
}
// dialog list: coalesce bursts of updates into one paint, render the top of the list first and the rest when idle
let _rdPending = false, _rdChunk = 0;
function renderDialogs() {
  if (_rdPending) return; _rdPending = true;
  requestAnimationFrame(() => { _rdPending = false; renderDialogsNow(); });
}
function renderDialogsNow() {
  const q = S.query.trim().toLowerCase();
  let list = S.dialogs.filter(d => folderMatch(d, S.folder) || (q && true));
  if (q) list = S.dialogs.filter(d => d.title.toLowerCase().includes(q) || (d.username || '').toLowerCase().includes(q));
  const tf = S.tgFolders && S.tgFolders[S.folder];
  if (tf && !q) {
    const pin = id => { const i = tf.pinned.indexOf(id); return i < 0 ? 1e9 : i; };
    list.sort((a, b) => (pin(a.id) - pin(b.id)) || (new Date(b.date) - new Date(a.date)));
  } else list.sort((a, b) => (b.pinned - a.pinned) || (new Date(b.date) - new Date(a.date)));
  const FIRST = 80, box = $('#dlg-list'), keepTop = box.scrollTop;
  const head = list.slice(0, Math.max(FIRST, Math.ceil((keepTop + box.clientHeight) / 60) + 20)), rest = list.slice(head.length);
  let html = head.map(dialogHTML).join('');
  const chunk = ++_rdChunk;
  if (rest.length) setTimeout(() => { if (chunk !== _rdChunk) return; const tmp = document.createElement('template'); tmp.innerHTML = rest.map(dialogHTML).join(''); const tail = box.querySelector('.list-head'); box.insertBefore(tmp.content, tail || null); observeAvatars(box); }, 30);
  if (S.globalRes) html += `<div class="list-head">全网搜索</div>` + (S.globalRes.length ? S.globalRes.map(r => `<div class="dlg" data-gid="${r.id}">${avatarHTML(r.id, r.title)}<div class="d-body"><div class="d-title">${esc(r.title)}</div><div class="d-last">${r.username ? '@' + esc(r.username) : ''}${r.members ? ' · ' + r.members + ' 人' : ''}</div></div></div>`).join('') : '<div class="list-head" style="font-weight:400">没找到</div>');
  if (!html) html = `<div class="empty" style="padding:40px 10px"><p class="muted">这里空空的</p></div>`;
  box.innerHTML = html; box.scrollTop = keepTop; observeAvatars(box);
}
function upsertDialog(chatId, msg) {
  let d = S.dialogs.find(x => x.id === chatId);
  if (!d) {
    if (S.pendingDlg.has(chatId)) { S.pendingDlg.get(chatId).push(msg); return; }
    S.pendingDlg.set(chatId, [msg]);
    API.dialog_info(chatId).then(r => {
      const msgs = S.pendingDlg.get(chatId) || []; S.pendingDlg.delete(chatId);
      if (!r || !r.ok || S.dialogs.some(x => x.id === chatId)) return;
      S.dialogs.push(r.data); msgs.forEach(m => m && upsertDialog(chatId, m));
    });
    return;
  }
  if (msg) {
    let t = msg.service ? msg.text : ((mediaTag(msg.media) + ' ' + (msg.text || '')).trim());
    if (d.kind === 'group' && !msg.out && msg.sender) t = msg.sender + ': ' + t; else if (msg.out && d.kind !== 'channel') t = '你: ' + t;
    d.last = t.slice(0, 120); d.date = msg.date;
    if (!msg.out && !(S.cur && S.cur.id === chatId && document.hasFocus())) d.unread++;
  }
  scheduleListRender();
}
let _listRaf = 0;
function scheduleListRender() { if (_listRaf) return; _listRaf = setTimeout(() => { _listRaf = 0; renderDialogs(); renderFolders(); }, 150); }
const mediaTag = m => !m ? '' : ({ photo: '[图片]', sticker: '[贴纸]', video: '[视频]', voice: '[语音]', file: '[文件]', gif: '[GIF]', audio: '[音乐]', round: '[视频消息]', poll: '[投票]', geo: '[位置]', contact: '[名片]' }[m.kind] || '');

// ---------- open chat ----------
// recently opened / prefetched chats keep their last page in memory, so clicking one shows it instantly
const MC = new Map();   // chat id -> {msgs, t}
function cacheMsgs(id, msgs) { if (!msgs || !msgs.length) return; MC.delete(id); MC.set(id, { msgs: msgs.slice(-80), t: Date.now() }); while (MC.size > 40) MC.delete(MC.keys().next().value); }
const chatPrefetching = new Set();
async function prefetchChat(id) {
  if (MC.has(id) && Date.now() - MC.get(id).t < 60000) return;
  if (chatPrefetching.has(id) || chatPrefetching.size >= 3) return;
  chatPrefetching.add(id);
  try { const r = await API.get_messages(id, 0, 50); if (r && r.ok && !(S.cur && S.cur.id === id)) cacheMsgs(id, r.data); } finally { chatPrefetching.delete(id); }
}
function markActiveDialog(id) {
  $$('#dlg-list .dlg.on').forEach(el => el.classList.remove('on'));
  const el = $(`#dlg-list .dlg[data-id="${id}"]`); if (el) el.classList.add('on'); else renderDialogsNow();
}
async function openChat(id) {
  const d = S.dialogs.find(x => x.id === id) || (S.globalRes || []).find(x => x.id === id);
  if (!d) return;
  if (document.body.classList.contains('cmt-open')) closeComments();
  if (S.cur && S.msgs.length && !S.findQ && !S.fromMode) cacheMsgs(S.cur.id, S.msgs);
  S.fromMode = false; S.hasNewer = false; S.unreadFrom = 0; S.readSent = 0; const seq = S.openSeq = (S.openSeq || 0) + 1;
  S.cur = d; S.msgs = []; S.noMore = false; S.reply = null; S.editing = null; S.showFiltered = false; S.unseen = 0; S.findQ = '';
  $('#empty').classList.add('hidden'); $('#feed-view').classList.add('hidden'); $('#video-view').classList.add('hidden'); $('#chat-view').classList.remove('hidden'); $('#find-bar').classList.add('hidden');
  $('#reply-bar').classList.add('hidden'); $('#info-panel').classList.add('hidden');
  renderHead(); markActiveDialog(id); loadPinned(id);
  const ro = d.kind === 'channel';
  $('.comp-row').classList.toggle('hidden', ro); $('#readonly').classList.toggle('hidden', !ro);
  if (!ro) $('#input').focus();
  // unread chat: open at the first unread message, read marks follow your scrolling
  if (d.unread > 0 && d.read_max && d.kind !== 'bot') {
    $('#msgs-inner').innerHTML = '<div class="msg-skel">' + [62, 40, 75].map((w, i) => `<div class="mrow ${i % 2 ? 'out' : ''}"><div class="bubble skeleton" style="width:${w}%;height:38px"></div></div>`).join('') + '</div>';
    const r = await API.get_unread_page(id, d.read_max, 15, 50);
    if (!S.cur || S.cur.id !== id || S.openSeq !== seq) return;
    if (r && r.ok) {
      S.msgs = r.data.msgs; S.hasNewer = r.data.has_newer; S.unreadFrom = d.read_max; S.readSent = d.read_max;
      renderMsgs(false); scrollToUnread(); setTimeout(checkRead, 400); return;
    }
  }
  const cached = MC.get(id);
  if (cached) { S.msgs = cached.msgs.slice(); renderMsgs(true); }
  else $('#msgs-inner').innerHTML = '<div class="msg-skel">' + [62, 40, 75, 52, 30].map((w, i) => `<div class="mrow ${i % 2 ? 'out' : ''}"><div class="bubble skeleton" style="width:${w}%;height:${i === 2 ? 64 : 38}px"></div></div>`).join('') + '</div>';
  const ms = await tryCall('get_messages', id, 0, 50);
  if (!S.cur || S.cur.id !== id || !ms || S.openSeq !== seq) return;
  // keep anything that arrived live while we were loading
  const have = new Set(ms.map(x => x.id)), extra = S.msgs.filter(x => !have.has(x.id) && x.id > (ms.length ? ms[ms.length - 1].id : 0));
  const fresh = ms.concat(extra);
  const same = cached && fresh.length === S.msgs.length && fresh.every((m, i) => m.id === S.msgs[i].id && m.text === S.msgs[i].text && m.edit_date === S.msgs[i].edit_date);
  S.msgs = fresh; cacheMsgs(id, fresh);
  if (!same) renderMsgs(!cached || nearBottom());
  if (d.unread || d.mentions) setTimeout(checkRead, 300);
}
function scrollToUnread() {
  const el = $('#msgs-inner .unread-div'); const box = $('#msgs');
  if (el) box.scrollTop = Math.max(0, el.offsetTop - 60); else box.scrollTop = box.scrollHeight;
}
// mark as read only what has actually been on screen
let _crT = 0, _mrT;
function checkRead() {
  const d = S.cur; if (!d || !S.msgs.length) return;
  const now = Date.now(); if (now - _crT < 250) { clearTimeout(checkRead._t); checkRead._t = setTimeout(checkRead, 260); return; } _crT = now;
  const box = $('#msgs'), bottom = box.getBoundingClientRect().bottom;
  const rows = $$('#msgs-inner .mrow[data-mid]'); let maxVis = 0;
  for (let i = rows.length - 1; i >= 0; i--) { const r = rows[i].getBoundingClientRect(); if (r.top < bottom - 20) { maxVis = Number(rows[i].dataset.mid); break; } }
  if (!S.hasNewer && nearBottom()) maxVis = Math.max(maxVis, S.msgs[S.msgs.length - 1].id);
  if (!maxVis || maxVis <= (S.readSent || 0)) return;
  const before = S.readSent || 0; S.readSent = maxVis;
  const newlyRead = S.msgs.filter(m => !m.out && m.id > before && m.id <= maxVis).length;
  const left = S.hasNewer ? Math.max(0, (d.unread || 0) - newlyRead) : S.msgs.filter(m => !m.out && m.id > maxVis).length;
  d.unread = Math.min(d.unread || 0, left); if (!d.unread) d.mentions = 0; d.read_max = maxVis;
  markActiveDialog(d.id); const el = $(`#dlg-list .dlg[data-id="${d.id}"]`); if (el) { const tmp = document.createElement('template'); tmp.innerHTML = dialogHTML(d); el.replaceWith(tmp.content.firstElementChild); }
  renderFolders();
  clearTimeout(_mrT); const cid = d.id; _mrT = setTimeout(() => API.mark_read(cid, maxVis), 400);
}
// double-click a chat (or the ↓ button): skip the unread backlog and go to the newest message
async function jumpLatest(id) {
  if (!S.cur || S.cur.id !== id) openChat(id);
  if (!S.cur || S.cur.id !== id) return;
  const seq = S.openSeq = (S.openSeq || 0) + 1;
  if (S.hasNewer || S.unreadFrom || (S.cur.unread > 0 && S.cur.read_max)) {
    const ms = await tryCall('get_messages', id, 0, 50);
    if (!ms || !S.cur || S.cur.id !== id || S.openSeq !== seq) return;
    S.msgs = ms; S.hasNewer = false; S.unreadFrom = 0; S.noMore = false; cacheMsgs(id, ms);
    renderMsgs(true);
  } else { const box = $('#msgs'); box.scrollTop = box.scrollHeight; }
  setTimeout(checkRead, 200);
}
// ---------- bot auto check-in ----------
function autoclickDialog(label) {
  const d = S.cur;
  modalSmall(`<h2 style="font-size:17px">每日自动签到</h2><p class="muted small" style="margin-top:4px">每天到点自动在「${esc(d.title)}」里点「${esc(label)}」。如果按钮已经不在了，会先发一条命令把菜单叫出来再点。</p>
    <div class="card" style="padding:14px;display:flex;flex-direction:column;gap:10px;margin-top:12px">
      <label>按钮里包含的文字<input id="ac-btn" value="${esc(label.replace(/^[^\p{L}\p{N}]+/u, '').trim() || label)}"></label>
      <div class="row2" style="margin:0"><label>每天几点<input id="ac-time" type="time" value="09:00"></label><label>菜单不在时先发<input id="ac-cmd" value="/start"></label></div>
    </div>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px"><button class="btn ghost" onclick="closeModal()">取消</button><button class="btn" id="ac-test">保存并马上试一次</button><button class="btn primary" id="ac-ok">保存</button></div>`);
  const save = async () => { const l = await tryCall('autoclick_add', d.id, d.title, $('#ac-btn').value.trim() || label, $('#ac-cmd').value.trim() || '/start', $('#ac-time').value || '09:00'); if (l) S.cfg.autoclick = l; return l; };
  $('#ac-ok').onclick = async () => { if (await save()) { closeModal(); toast('已设置自动签到', `每天 ${$('#ac-time') ? '' : ''}${(S.cfg.autoclick.at(-1) || {}).time} 自动点`); } };
  $('#ac-test').onclick = async () => { const l = await save(); if (!l) return; $('#ac-test').disabled = true; $('#ac-test').textContent = '签到中…'; const r = await tryCall('autoclick_now', l.length - 1); closeModal(); if (r) { S.cfg.autoclick = r.list; toast(r.ok ? '签到完成' : '签到失败', (r.text || '').slice(0, 120), r.ok ? '' : 'err'); } };
}
async function loadNewer() {
  if (S.loadingNew || !S.hasNewer || !S.cur || !S.msgs.length) return;
  S.loadingNew = true; const id = S.cur.id, last = S.msgs[S.msgs.length - 1].id;
  const r = await API.get_newer(id, last, 50); S.loadingNew = false;
  if (!S.cur || S.cur.id !== id || !r || !r.ok) return;
  const have = new Set(S.msgs.map(m => m.id));
  S.msgs = S.msgs.concat(r.data.msgs.filter(m => !have.has(m.id))); S.hasNewer = r.data.has_newer;
  renderMsgs(false);
}
function renderHead() {
  const d = S.cur; if (!d) return;
  const typing = S.typing.get(d.id);
  let sub = d.kind === 'user' ? lastSeen(d.online) || '' : d.kind === 'bot' ? '机器人' : d.members ? `${d.members.toLocaleString()} ${d.kind === 'channel' ? '订阅者' : '成员'}` : d.kind === 'channel' ? '频道' : '群组';
  $('#ch-left').innerHTML = `${avatarHTML(d.id, d.title, 'sm', d.has_photo)}<div style="min-width:0"><div class="ch-title">${esc(d.title)}${d.verified ? `<span class="verified">${ICON.verified}</span>` : ''}</div><div class="ch-sub ${typing || d.online === '在线' ? 'live' : ''}">${typing ? '正在输入…' : esc(sub)}</div></div>`;
  $('#btn-autotr').classList.toggle('on', autoTrOn(d.id));
  $('#btn-mute').innerHTML = d.muted ? ICON.bellOff : ICON.bell; $('#btn-mute').title = d.muted ? '取消静音' : '静音';
  observeAvatars($('#ch-left'));
}

// ---------- filtering ----------
let _rx = null, _rxKey = '';
function compiledRules() {
  const f = S.cfg.filters, key = JSON.stringify(f.rules);
  if (key !== _rxKey) {
    _rxKey = key;
    _rx = f.rules.filter(r => r.pattern).map(r => { try { return { re: r.regex ? new RegExp(r.pattern, 'i') : null, p: r.pattern.toLowerCase(), action: r.action, raw: r.pattern, chat: r.chat || null }; } catch { return null; } }).filter(Boolean);
  }
  return _rx;
}
// whitelist: chats, people and words that are never filtered (keywords, AI, learned marks, comment rules)
const WL = () => { const w = S.cfg.filters.whitelist || (S.cfg.filters.whitelist = { chats: [], senders: [], words: [] }); w.chats ||= []; w.senders ||= []; w.words ||= []; return w; };
function isWhite(m) {
  const w = S.cfg.filters.whitelist; if (!w) return false;
  const cid = m.chat || (S.cur && S.cur.id);
  if (w.chats && w.chats.some(c => c.id === cid || (CM.chat && c.id === CM.chat && cid === (CM.list[0] || {}).chat))) return true;
  if (w.senders && m.sender_id && w.senders.some(x => x.id === m.sender_id)) return true;
  if (w.words && w.words.length) { const t = (m.text || '').toLowerCase(); if (w.words.some(x => x && t.includes(x.toLowerCase()))) return true; }
  return false;
}
async function toggleWhite(kind, id, name) {
  const w = WL(), list = w[kind], i = list.findIndex(x => x.id === id);
  if (i >= 0) list.splice(i, 1); else list.push(kind === 'chats' ? { id, title: name } : { id, name });
  await tryCall('save_config', { filters: S.cfg.filters });
  toast(i >= 0 ? '已移出白名单' : '已加入白名单', i >= 0 ? '' : (kind === 'chats' ? `「${name}」里的消息不再过滤` : `${name} 的消息不再被屏蔽`));
  renderMsgs(); if (document.body.classList.contains('cmt-open')) renderComments(false);
}
function filterOf(m, kind) {
  const f = S.cfg.filters; if (!f.enabled || m.out || m.service) return null;
  if (isWhite(m)) return null;
  if (f.hide_blocked && m.sender_id && f.blocked_senders.some(b => b.id === m.sender_id)) return { action: 'hide', why: '已屏蔽的人' };
  if ((kind || (S.cur && S.cur.kind)) === 'user') return null;
  const hay = (m.text || '') + ' ' + (m.media && m.media.title ? m.media.title + ' ' + (m.media.desc || '') : '') + ' ' + (m.buttons || []).flat().map(b => b.text).join(' ');
  const low = hay.toLowerCase();
  const cid = m.chat || (S.cur && S.cur.id);
  for (const r of compiledRules()) { if (r.chat && r.chat !== cid) continue; if (r.re ? r.re.test(hay) : low.includes(r.p)) return { action: r.action, why: r.raw }; }
  const ai = S.cfg.ai || {};
  const isChan = (kind || (S.cur && S.cur.id === cid && S.cur.kind)) === 'channel' || m.post;
  const v = cid != null ? AI.res.get(`${cid}:${m.id}`) : undefined;
  if (v === 'ad') return { action: ai.action || 'collapse', why: '你标记的广告', ai: true };
  if (v === 'ok') return null;
  const lv = learnedVerdict(m, cid);
  if (lv === 'ad') return { action: ai.action || 'collapse', why: '和你标记的广告相似', ai: true };
  if (lv === 'ok') return null;
  if (ai.enabled && cid != null && !isChan && v === true) return { action: ai.action || 'collapse', why: 'AI 判定为广告', ai: true };
  return null;
}

// ---------- messages ----------
function msgHTML(m, prev, next) {
  const chat = S.cur, isGroup = chat.kind === 'group';
  if (m.service) return `<div class="svc">${esc(m.text)}${m.date ? ` · ${msgTime(m.date)}` : ''}</div>`;
  const same = (a, b) => a && b && !a.service && !b.service && a.sender_id === b.sender_id && a.out === b.out && Math.abs(new Date(a.date) - new Date(b.date)) < 300000 && new Date(a.date).toDateString() === new Date(b.date).toDateString();
  const first = !same(prev, m), last = !same(m, next);
  const showName = isGroup && !m.out && first;
  const md = m.media; const onlyMedia = (m.album ? true : md && ['photo', 'gif', 'video', 'round'].includes(md.kind)) && !m.text;
  let inner = '';
  if (showName) inner += `<div class="sname" style="color:${nameColor(m.sender_id)}" data-sender="${m.sender_id}">${esc(m.sender)}</div>`;
  if (m.fwd) inner += `<div class="fwd">转发自 <b>${esc(m.fwd)}</b></div>`;
  if (m.reply_to) { const r = S.msgs.find(x => x.id === m.reply_to); inner += `<div class="rq" data-jump="${m.reply_to}"><div><b>${esc(r ? (r.out ? '你' : r.sender || chat.title) : '回复')}</b><span>${esc(r ? (mediaTag(r.media) + ' ' + (r.text || '')).trim() : '一条较早的消息')}</span></div></div>`; }
  const key = `${chat.id}:${m.id}`;
  if (m.album) {
    const parts = m.album.filter(x => x.media && ['photo', 'video', 'gif'].includes(x.media.kind));
    const n = parts.length;
    inner += `<div class="album a${Math.min(n, 7)}">${parts.map(x => `<div class="media-box skeleton" data-media="${chat.id}:${x.id}" data-open="${x.media.kind === 'photo' ? 1 : 0}">${x.media.kind !== 'photo' ? `<div class="play" data-play="${x.id}" data-kind="${x.media.kind}">${ICON.play}</div>` : ''}</div>`).join('')}</div>`;
    const files = m.album.filter(x => x.media && ['file', 'audio'].includes(x.media.kind));
    files.forEach(x => { inner += `<div class="filebox" data-dl="${x.id}"><div class="fb-ico">${ICON.file}</div><div><div class="fb-name">${esc(x.media.name || '文件')}</div><div class="fb-sub">${fmtSize(x.media.size)} · 点击下载</div></div></div>`; });
  } else if (md) {
    if (md.kind === 'photo' || md.kind === 'gif' || md.kind === 'video' || md.kind === 'round')
      inner += `<div class="media-box skeleton" data-media="${key}" data-open="${md.kind === 'photo' ? 1 : 0}" data-fallback="${esc(`<div class='muted small' style='padding:20px'>${mediaTag(md)}</div>`)}">${md.kind !== 'photo' ? `<div class="play" data-play="${m.id}" data-kind="${md.kind}">${ICON.play}</div>` : ''}</div>`;
    else if (md.kind === 'sticker') inner += md.static ? `<div class="media-box stk skeleton" data-media="${key}" style="background:transparent;min-width:0" data-fallback="<span style='font-size:64px'>${esc(md.emoji)}</span>"></div>` : `<span style="font-size:64px;line-height:1.1">${esc(md.emoji || '🎭')}</span>`;
    else if (['file', 'audio', 'voice'].includes(md.kind)) {
      const ico = md.kind === 'audio' ? ICON.music : md.kind === 'voice' ? ICON.mic : ICON.file;
      const nm = md.kind === 'voice' ? '语音消息' : md.name || '文件';
      const sub = md.kind === 'voice' ? fmtDur(md.duration) : [md.performer, fmtSize(md.size)].filter(Boolean).join(' · ');
      const playable = md.kind === 'voice' || md.kind === 'audio';
      inner += `<div class="filebox" ${playable ? `data-aplay="${m.id}"` : `data-dl="${m.id}"`}><div class="fb-ico">${playable ? ICON.play : ico}</div><div><div class="fb-name">${esc(nm)}</div><div class="fb-sub">${esc(sub)} · ${playable ? '点击播放' : '点击下载'}</div></div></div>`;
    } else if (md.kind === 'geo') inner += `<div class="filebox" data-url="https://maps.google.com/?q=${md.lat},${md.long}"><div class="fb-ico">${ICON.map}</div><div><div class="fb-name">位置</div><div class="fb-sub">${md.lat.toFixed(4)}, ${md.long.toFixed(4)}</div></div></div>`;
    else if (md.kind === 'poll') inner += `<div class="filebox"><div class="fb-ico">${ICON.filter}</div><div><div class="fb-name">${esc(md.q)}</div><div class="fb-sub">投票（请在手机上参与）</div></div></div>`;
    else if (md.kind === 'contact') inner += `<div class="filebox"><div class="fb-ico">${ICON.user}</div><div><div class="fb-name">${esc(md.name)}</div><div class="fb-sub">${esc(md.phone)}</div></div></div>`;
  }
  if (m.text) inner += `<div class="text">${linkify(m.text, m.entities, S.findQ)}</div>`;
  if (md && md.kind === 'webpage') inner += `<div class="webp" data-url="${esc(md.url)}"><b>${esc(md.site || md.title || '')}</b>${md.site && md.title ? `<div style="font-weight:600">${esc(md.title)}</div>` : ''}<p>${esc(md.desc)}</p></div>`;
  if (m.translated) inner += `<div class="tr"><b>译文</b>${esc(m.translated)}</div>`;
  const metaBits = [];
  if (m.deleted) metaBits.push('<span class="del-tag">已撤回</span>');
  if (m.edited_count) metaBits.push(`<span class="ed" data-hist="${m.id}">已编辑×${m.edited_count}</span>`); else if (m.edit_date) metaBits.push('<span>已编辑</span>');
  if (m.views && !onlyMedia) metaBits.push(`<span>${m.views >= 10000 ? (m.views / 10000).toFixed(1) + '万' : m.views} 次</span>`);
  metaBits.push(`<span title="消息 ID ${m.id} · ${new Date(m.date).toLocaleString()}">${msgTime(m.date)}</span>`);
  if (!onlyMedia || m.deleted) inner += `<span class="meta">${metaBits.join('')}</span>`;
  if (m.buttons && m.buttons.length) inner += `<div class="kb">${m.buttons.map((r, ri) => `<div class="kb-row">${r.map((b, ci) => `<button ${b.url && b.k === 'url' ? `data-url="${esc(b.url)}"` : `data-btn="${m.id}:${ri}:${ci}"`}>${esc(b.text)}${b.k === 'url' || b.k === 'webview' || b.k === 'simplewebview' ? '<i class="kb-arrow">↗</i>' : ''}</button>`).join('')}</div>`).join('')}</div>`;
  if (m.comments != null) inner += `<div class="cmt-btn" data-cmt="${m.id}">${ICON.chats}<span>${m.comments ? m.comments + ' 条评论' : '发表评论'}</span><i>›</i></div>`;
  const av = isGroup && !m.out ? avatarHTML(m.sender_id, m.sender, 'sm') : '';
  const cls = ['bubble', onlyMedia ? 'media-only' : '', md && md.kind === 'sticker' ? 'sticker' : '', m.deleted ? 'deleted' : ''].join(' ');
  return `<div class="mrow ${m.out ? 'out' : ''} ${first ? 'first' : ''} ${last ? 'last' : ''}" data-mid="${m.id}">${av}<div class="${cls}">${inner}</div></div>`;
}
// a single new message at the bottom: add just that bubble instead of re-rendering the whole chat
function appendMsgFast(m, prev, toBottom) {
  try {
    if (!prev || m.grouped || m.service || S.showFiltered || S.findQ || filterOf(m) || isAlbumish(prev)) return false;
    if (new Date(m.date).toDateString() !== new Date(prev.date).toDateString()) return false;
    const inner = $('#msgs-inner'), last = inner.lastElementChild;
    if (!last || !last.matches('[data-mid="' + prev.id + '"]')) return false;
    const tmp = document.createElement('template'); tmp.innerHTML = msgHTML(m, prev, null);
    const node = tmp.content.firstElementChild; if (!node) return false;
    // the previous bubble is no longer the last of its run: re-render it with its new neighbour
    const pp = S.msgs[S.msgs.length - 3] || null, t2 = document.createElement('template'); t2.innerHTML = msgHTML(prev, pp, m);
    if (t2.content.firstElementChild) last.replaceWith(t2.content.firstElementChild);
    inner.appendChild(node);
    observeAvatars(inner); $$('[data-media]', node).forEach(b => { if (S.media.has(b.dataset.media)) loadMedia(b); else mObs.observe(b); });
    if (toBottom) { const box = $('#msgs'); box.scrollTop = box.scrollHeight; }
    try { renderBotUI(); } catch (e) { }
    return true;
  } catch (e) { return false; }
}
const isAlbumish = m => !!(m && m.grouped);
function renderMsgs(toBottom, keepAnchor) {
  const box = $('#msgs'), inner = $('#msgs-inner');
  const oldH = box.scrollHeight, oldTop = box.scrollTop;
  const vis = []; let hidden = 0, collapsed = 0;
  // an album is several messages sharing grouped_id with the caption on only one: filter the whole album together
  const gf = new Map();
  for (const m of S.msgs) if (m.grouped) { const f = filterOf(m); if (f && (!gf.has(m.grouped) || f.action === 'hide')) gf.set(m.grouped, f); }
  const seenGroup = new Set();
  for (const m of S.msgs) {
    const f = (m.grouped && gf.get(m.grouped)) || filterOf(m);
    if (f && m.grouped && !S.showFiltered) { if (seenGroup.has(m.grouped)) { if (f.action === 'hide') hidden++; continue; } seenGroup.add(m.grouped); }
    if (f && !S.showFiltered) { if (f.action === 'hide') { hidden++; continue; } collapsed++; vis.push({ col: true, m, why: f.why }); continue; }
    vis.push({ m });
  }
  // merge consecutive album parts into one bubble, like the phone app
  for (let i = vis.length - 1; i > 0; i--) {
    const a = vis[i - 1], b = vis[i];
    if (!a.col && !b.col && a.m.grouped && a.m.grouped === b.m.grouped) {
      const parts = [...(a.m.album || [a.m]), ...(b.m.album || [b.m])];
      const cap = parts.find(x => x.text) || parts[0];
      a.m = { ...cap, album: parts, date: parts[parts.length - 1].date, media: null, comments: parts.map(x => x.comments).find(x => x != null) ?? null };
      vis.splice(i, 1);
    }
  }
  let html = '', lastDay = ''; S._divDone = false;
  vis.forEach((v, i) => {
    const d = new Date(v.m.date).toDateString();
    if (d !== lastDay) { html += `<div class="day">${dayLabel(new Date(v.m.date))}</div>`; lastDay = d; }
    if (v.col) { html += `<div class="collapsed" data-uncol="${v.m.id}">${ICON.eyeOff}已折叠${v.m.sender ? ' ' + esc(v.m.sender) + ' 的' : ''}一条消息 · ${['AI 判定为广告', '你标记的广告'].includes(v.why) ? v.why : `命中「${esc(v.why)}」`}</div>`; return; }
    if (S.unreadFrom && !S._divDone && v.m.id > S.unreadFrom && !v.m.out) { html += '<div class="unread-div"><span>以下为未读消息</span></div>'; S._divDone = true; }
    const p = vis[i - 1], n = vis[i + 1];
    html += msgHTML(v.m, p && !p.col ? p.m : null, n && !n.col ? n.m : null);
  });
  if (S.noMore && S.msgs.length) html = '<div class="svc">— 到顶了 —</div>' + html;
  inner.innerHTML = html;
  const fb = $('#filter-bar'), n = hidden + collapsed;
  if (n || S.showFiltered) { fb.classList.remove('hidden'); fb.innerHTML = `${ICON.filter}<span>${S.showFiltered ? '正在显示被过滤的消息' : `已过滤 ${hidden ? hidden + ' 条隐藏' : ''}${hidden && collapsed ? '，' : ''}${collapsed ? collapsed + ' 条折叠' : ''}`}</span><a id="toggle-filtered">${S.showFiltered ? '恢复过滤' : '全部显示'}</a>`; }
  else fb.classList.add('hidden');
  observeAvatars(inner); $$('[data-media]', inner).forEach(b => { if (S.media.has(b.dataset.media)) loadMedia(b); else mObs.observe(b); });
  if (toBottom) box.scrollTop = box.scrollHeight;
  else if (keepAnchor) box.scrollTop = box.scrollHeight - oldH + oldTop;
  else box.scrollTop = oldTop;
  if (S.cur && autoTrOn(S.cur.id)) queueAutoTr();
  try { renderBotUI(); } catch (e) { console.error(e); }
  // AI only judges group chats and comment sections: a channel's own posts are what you subscribed to
  if (S.cur && S.cur.kind === 'group') aiQueue(S.cur.id, S.cur.title, S.msgs);
  else if (S.cur && S.cur.kind === 'channel') aiLoadMarks(S.cur.id, S.msgs);
}

// ---------- AI ad detection ----------
const AI = { res: new Map(), asked: new Set(), busy: false, q: [], errShown: 0 };
function aiCandidates(chat, msgs) {
  return msgs.filter(m => !m.out && !m.service && !AI.asked.has(`${chat}:${m.id}`) && ((m.text || '').trim().length >= 6 || (m.buttons || []).length))
    .map(m => ({ id: m.id, text: [(m.text || ''), (m.buttons || []).flat().map(b => b.text + (b.url ? ' ' + b.url : '')).join(' '), m.fwd ? '转发自 ' + m.fwd : '', m.media && m.media.kind === 'webpage' ? (m.media.title || '') + ' ' + (m.media.url || '') : ''].filter(Boolean).join(' | ') }));
}
async function aiQueue(chat, title, msgs) {
  const ai = S.cfg.ai || {}; if (!ai.enabled || !ai.api_key) return;
  const items = aiCandidates(chat, msgs).filter(x => !(filterOf({ ...msgs.find(m => m.id === x.id), chat }) || {}).why); if (!items.length) return;
  items.forEach(x => AI.asked.add(`${chat}:${x.id}`));
  // 1) cached verdicts, instantly
  try { const c = await call('ai_cached', chat, items.map(x => x.id)); let hit = false; for (const [k, v] of Object.entries(c)) { AI.res.set(`${chat}:${k}`, v); if (v) hit = true; } if (hit) aiRerender(chat); const rest = items.filter(x => !(String(x.id) in c)); if (!rest.length) return; AI.q.push({ chat, title, items: rest.slice(-60) }); } catch { return; }
  aiPump();
}
// ---------- learning from your marks: similar messages get marked automatically (works offline, also in channels) ----------
const LEARN = { ads: [], oks: [], cache: new Map() };
const normTxt = t => (t || '').toLowerCase().replace(/https?:\/\/\S+/g, u => ' ' + u.replace(/[?#].*$/, '') + ' ').replace(/[\d０-９]+/g, '0').replace(/[\s\p{P}\p{S}]+/gu, ' ').trim();
const grams = t => { const s = normTxt(t).replace(/ /g, ''); const g = new Set(); for (let i = 0; i < s.length - 1; i++) g.add(s.slice(i, i + 2)); return g; };
const handles = t => new Set(((t || '').toLowerCase().match(/(@[a-z0-9_]{4,}|t\.me\/[a-z0-9_+/]{4,}|https?:\/\/[^\s/]+)/g) || []).filter(h => !/t\.me\/(c|s)\b/.test(h)));
const jacc = (a, b) => { if (!a.size || !b.size) return 0; let n = 0; const [x, y] = a.size < b.size ? [a, b] : [b, a]; for (const g of x) if (y.has(g)) n++; return n / (a.size + b.size - n); };
async function loadLearn() {
  const r = await API.ai_examples(); if (!r || !r.ok) return;
  LEARN.ads = r.data.ads.map(e => ({ t: e.t, g: grams(e.t), h: handles(e.t) }));
  LEARN.oks = r.data.oks.map(e => ({ t: e.t, g: grams(e.t), h: handles(e.t) }));
  LEARN.cache.clear();
}
function learnedVerdict(m, cid) {
  if (!LEARN.ads.length) return null;
  const text = [m.text || '', (m.buttons || []).flat().map(b => (b.text || '') + ' ' + (b.url || '')).join(' ')].join(' ').trim();
  if (text.length < 8) return null;
  const key = `${cid}:${m.id}`; if (LEARN.cache.has(key)) return LEARN.cache.get(key);
  const g = grams(text), h = handles(text);
  let ad = 0, ok = 0;
  for (const e of LEARN.ads) { let sc = jacc(g, e.g); if (sc >= 0.2) for (const x of h) if (e.h.has(x) && !/^https?:\/\/(t\.me|telegram\.me|www\.)?$/.test(x)) sc = Math.max(sc, 0.9); if (sc > ad) ad = sc; }
  for (const e of LEARN.oks) { const sc = jacc(g, e.g); if (sc > ok) ok = sc; }
  const th = (S.cfg.ai || {}).learn_threshold || 0.45;
  const v = ad >= th && ad > ok ? 'ad' : (ok >= th && ok >= ad ? 'ok' : null);
  LEARN.cache.set(key, v); return v;
}
async function aiLoadMarks(chat, msgs) {
  const ids = msgs.filter(m => !AI.res.has(`${chat}:${m.id}`) && !AI.asked.has(`m${chat}:${m.id}`)).map(m => m.id); if (!ids.length) return;
  ids.forEach(i => AI.asked.add(`m${chat}:${i}`));
  const r = await API.ai_cached(chat, ids); if (!r || !r.ok) return;
  let hit = false; for (const [k, v] of Object.entries(r.data)) { AI.res.set(`${chat}:${k}`, v); if (v === 'ad') hit = true; }
  if (hit) aiRerender(chat);
}
async function aiPump() {
  if (AI.busy || !AI.q.length) return; AI.busy = true;
  const job = AI.q.shift();
  try {
    const r = await call('ai_classify', job.chat, job.items, job.title);
    let hit = false; for (const [k, v] of Object.entries(r)) { AI.res.set(`${job.chat}:${k}`, v); if (v) hit = true; }
    if (hit) aiRerender(job.chat);
  } catch (e) {
    job.items.forEach(x => AI.asked.delete(`${job.chat}:${x.id}`));
    if (Date.now() - AI.errShown > 60000) { AI.errShown = Date.now(); toast('AI 识别广告出错', e.message.replace(/^\w+: /, ''), 'err'); }
  }
  AI.busy = false; setTimeout(aiPump, 300);
}
let _aiRT;
function aiRerender(chat) { clearTimeout(_aiRT); _aiRT = setTimeout(() => { if (document.body.classList.contains('cmt-open') && CM.list.length && CM.list[0].chat === chat) renderComments(false); if (S.cur && S.cur.id === chat && !$('#chat-view').classList.contains('hidden')) renderMsgs(nearBottom()); if (!$('#feed-view').classList.contains('hidden')) renderFeed(); }, 200); }
async function aiMark(m, isAd) {
  const chat = m.chat || S.cur.id;
  const ids = m.album ? m.album.map(x => x.id) : (m.grouped ? S.msgs.filter(x => x.grouped === m.grouped).map(x => x.id) : [m.id]);
  const text = m.text || (m.album || []).map(x => x.text).find(Boolean) || '';
  for (const [i, id] of ids.entries()) { AI.res.set(`${chat}:${id}`, isAd ? 'ad' : 'ok'); await tryCall('ai_mark', chat, id, isAd, i === 0 ? text : ''); }
  await loadLearn();
  toast(isAd ? '已标为广告' : '已标为不是广告', isAd ? (text.length >= 8 ? '已记住，以后类似的消息会自动折叠' : '这条已折叠') : '以后类似的不会再被当成广告'); renderMsgs();
}
const AI_PRESETS = { jev: ['https://api.typesafe.ai/v1/systemone', 'jev-latest', true], deepseek: ['https://api.deepseek.com', 'deepseek-chat', false], openai: ['https://api.openai.com/v1', 'gpt-4o-mini', true], custom: ['', '', false] };

// ---------- translation (Turrit-style) ----------
const autoTrOn = id => (S.cfg.auto_tr_chats || []).includes(id);
const looksLike = (text, tl) => {
  const t = text.replace(/https?:\/\/\S+|@\w+|[\d\s\p{P}\p{S}]/gu, '');
  if (!t) return true;
  const cjk = (t.match(/[\u4e00-\u9fff]/g) || []).length / t.length;
  if (tl.startsWith('zh')) return cjk > 0.3;
  if (tl === 'en') return /^[\x00-\x7f]+$/.test(t);
  return false;
};
let trBusy = 0, trTimer;
function queueAutoTr() {
  const tl = S.cfg.translate_to || 'zh-CN', chat = S.cur.id;
  const todo = S.msgs.filter(m => m.text && !m.out && !m.translated && !m._trTried && !looksLike(m.text, tl)).slice(-30);
  for (const m of todo) {
    if (trBusy >= 2) break;
    m._trTried = true; trBusy++;
    API.translate(m.text).then(r => { if (r && r.ok && r.data && r.data.trim() !== m.text.trim()) m.translated = r.data; })
      .finally(() => { trBusy--; clearTimeout(trTimer); trTimer = setTimeout(() => { if (S.cur && S.cur.id === chat) renderMsgs(nearBottom()); }, 250); });
  }
}
async function toggleAutoTr() {
  const id = S.cur.id; let l = S.cfg.auto_tr_chats || [];
  l = l.includes(id) ? l.filter(x => x !== id) : [...l, id];
  S.cfg.auto_tr_chats = l; await tryCall('save_config', { auto_tr_chats: l });
  renderHead(); toast(autoTrOn(id) ? '已开启自动翻译' : '已关闭自动翻译', S.cur.title);
  if (autoTrOn(id)) queueAutoTr(); else { S.msgs.forEach(m => { m.translated = null; m._trTried = false; }); renderMsgs(); }
}
const TL_OPTS = [['en', 'English'], ['zh-CN', '简体中文'], ['zh-TW', '繁體中文'], ['ja', '日本語'], ['ko', '한국어'], ['ru', 'Русский'], ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['vi', 'Tiếng Việt'], ['th', 'ไทย'], ['ar', 'العربية']];
async function translateInput() {
  const ta = $('#input'), text = ta.value.trim(); if (!text) return toast('先输入要发的内容', '翻译后再发送');
  const tl = S.cfg.send_translate_to || 'en';
  $('#btn-tr').classList.add('on');
  const t = await tryCall('translate', text, tl);
  $('#btn-tr').classList.remove('on');
  if (t) { S.trUndo = text; ta.value = t; autoGrow(); ta.focus(); toast('已翻译成 ' + (TL_OPTS.find(x => x[0] === tl) || [, tl])[1], '按 Ctrl+Z 或 Esc 换回原文'); }
}
function chooseSendLang(e) {
  e.preventDefault();
  showCtx(e.clientX, e.clientY - 300, TL_OPTS.map(([k, n]) => ({ icon: (S.cfg.send_translate_to || 'en') === k ? 'check' : 'globe', label: '发送时翻译成 ' + n, fn: async () => { S.cfg.send_translate_to = k; await tryCall('save_config', { send_translate_to: k }); toast('发送翻译语言', n); } })));
}

// ---------- channel feed ----------
let feedItems = [];
async function openFeed(refresh) {
  S.cur = null; renderDialogs();
  $('#empty').classList.add('hidden'); $('#chat-view').classList.add('hidden'); $('#video-view').classList.add('hidden'); $('#info-panel').classList.add('hidden'); $('#feed-view').classList.remove('hidden');
  if (feedItems.length && !refresh) return renderFeed();
  $('#feed-inner').innerHTML = Array(4).fill('<div class="fcard"><div class="skeleton" style="height:14px;width:40%;border-radius:6px"></div><div class="skeleton" style="height:60px;border-radius:8px;margin-top:10px"></div></div>').join('');
  $('#feed-sub').textContent = '正在拉取最近更新的频道…';
  const r = await tryCall('get_feed', 6, 40, !!S.cfg.feed_include_muted);
  feedItems = r || []; renderFeed();
  if (false) { const by = new Map(); feedItems.forEach(m => { if (!by.has(m.chat)) by.set(m.chat, []); by.get(m.chat).push(m); }); for (const [c, ms] of by) aiQueue(c, ms[0].chat_title, ms); }
}
function renderFeed() {
  let hidden = 0;
  const fgf = new Map();
  for (const m of feedItems) if (m.grouped) { const f = filterOf(m, 'channel'); if (f) fgf.set(m.chat + ':' + m.grouped, f); }
  const fOf = m => (m.grouped && fgf.get(m.chat + ':' + m.grouped)) || filterOf(m, 'channel');
  const fSeen = new Set();
  const items = feedItems.filter(m => { const f = fOf(m); if (f && f.action === 'hide') { hidden++; return false; } if (f && m.grouped) { const k = m.chat + ':' + m.grouped; if (fSeen.has(k)) return false; fSeen.add(k); } return true; });
  $('#feed-sub').textContent = `${new Set(items.map(m => m.chat)).size} 个频道 · ${items.length} 条${hidden ? ' · 已过滤 ' + hidden + ' 条' : ''}`;
  $('#feed-inner').innerHTML = items.map(m => {
    const md = m.media, key = `${m.chat}:${m.id}`, f = fOf(m);
    if (f) return `<div class="collapsed" style="margin:0" data-fopen="${key}">${ICON.eyeOff}已折叠「${esc(m.chat_title)}」的一条 · 命中「${esc(f.why)}」</div>`;
    const img = md && ['photo', 'video', 'gif'].includes(md.kind) ? `<div class="media-box skeleton" data-media="${key}" data-open="${md.kind === 'photo' ? 1 : 0}" data-fallback="">${md.kind !== 'photo' ? `<div class="play">${ICON.play}</div>` : ''}</div>` : '';
    const tag = md && !img && mediaTag(md) ? `<div class="fc-foot">${mediaTag(md)} ${esc(md.name || '')}</div>` : '';
    return `<div class="fcard" data-fopen="${key}"><div class="fc-head">${avatarHTML(m.chat, m.chat_title, 'sm', m.has_photo)}<div><b>${esc(m.chat_title)}</b><small>${new Date(m.date).toDateString() === new Date().toDateString() ? '今天 ' : dlgTime(m.date) + ' '}${hm(new Date(m.date))}</small></div></div>
      ${m.text ? `<div class="fc-text">${linkify(m.text, m.entities)}</div>` : ''}${img}${tag}
      ${md && md.kind === 'webpage' ? `<div class="webp" data-url="${esc(md.url)}"><b>${esc(md.site || md.title || '')}</b><p>${esc(md.desc)}</p></div>` : ''}
      <div class="fc-foot">${m.views ? `${m.views >= 10000 ? (m.views / 10000).toFixed(1) + '万' : m.views} 次浏览` : ''}<span style="margin-left:auto">打开频道 →</span></div></div>`;
  }).join('') || '<div class="empty"><p class="muted">还没有订阅频道</p></div>';
  observeAvatars($('#feed-inner')); $$('[data-media]', $('#feed-inner')).forEach(b => S.media.has(b.dataset.media) ? loadMedia(b) : mObs.observe(b));
}
async function openFromFeed(key) {
  const [chat, id] = key.split(':').map(Number);
  if (!S.dialogs.some(d => d.id === chat)) { const it = feedItems.find(m => m.chat === chat); S.dialogs.push({ id: chat, title: it ? it.chat_title : '', kind: 'channel', unread: 0, mentions: 0, last: '', date: null, has_photo: true, temp: true }); }
  await openChat(chat);
  setTimeout(() => jumpTo(id), 300);
}

// ---------- downloads ----------
async function showDownloads() {
  const l = await tryCall('list_downloads') || [];
  modalSmall(`<h2 style="font-size:17px">下载管理</h2><p class="muted small" style="margin-top:4px">文件在 下载\\LiteGram，不会被自动清理</p><div class="pick-list" id="dl-list">${l.map((x, i) => `<div class="dl-item ${x.exists ? '' : 'missing'}"><div class="fb-ico">${ICON.file}</div><div class="t"><b>${esc(x.name)}</b><small>${fmtSize(x.size)} · ${esc(x.chat_title || '')} · ${dlgTime(x.date)}${x.exists ? '' : ' · 文件已不在'}</small></div>${x.exists ? `<button class="btn small" data-dlo="${i}">打开</button><button class="btn small ghost" data-dlf="${i}">文件夹</button>` : ''}<button class="icon-btn small" data-dlr="${i}" title="从列表移除">${ICON.x}</button></div>`).join('') || '<p class="muted small" style="padding:20px 0">还没下载过文件。右键消息 →「下载到本地」。</p>'}</div>`);
  $('#dl-list').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.dlo) tryCall('open_path', l[b.dataset.dlo].path, false);
    if (b.dataset.dlf) tryCall('open_path', l[b.dataset.dlf].path, true);
    if (b.dataset.dlr) { await tryCall('remove_download', l[b.dataset.dlr].path, false); showDownloads(); }
  };
}
async function loadOlder() {
  if (S.loadingOld || S.noMore || !S.cur || !S.msgs.length) return;
  S.loadingOld = true; const id = S.cur.id;
  const oldest = S.msgs.find(m => !m.deleted)?.id || S.msgs[0].id;
  const ms = await tryCall('get_messages', id, oldest, 50);
  S.loadingOld = false;
  if (!S.cur || S.cur.id !== id || !ms) return;
  if (!ms.length) { S.noMore = true; renderMsgs(false, true); return; }
  const have = new Set(S.msgs.map(m => m.id));
  S.msgs = [...ms.filter(m => !have.has(m.id)), ...S.msgs].sort((a, b) => a.id - b.id);
  renderMsgs(false, true);
}
function nearBottom() { const b = $('#msgs'); return b.scrollHeight - b.scrollTop - b.clientHeight < 160; }
function jumpTo(id) {
  const el = $(`[data-mid="${id}"] .bubble`);
  if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
  else jumpFar(id);
}
async function jumpFar(id) {
  if (!S.cur) return; const chat = S.cur.id;
  const r = await API.get_around(chat, id, 50);
  if (!S.cur || S.cur.id !== chat) return;
  if (!r || !r.ok || !r.data.msgs.length) return toast('找不到这条消息', '可能已被删除');
  S.msgs = r.data.msgs; S.hasNewer = r.data.has_newer; S.noMore = false; S.findQ = '';
  renderMsgs(false);
  setTimeout(() => { const el = $(`[data-mid="${id}"] .bubble`); if (el) { el.scrollIntoView({ block: 'center' }); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); } }, 60);
}
// ---------- pinned messages bar (like Telegram: shows one, click jumps there and moves to the next older) ----------
const PIN = { chat: null, list: [], i: 0 };
async function loadPinned(id) {
  PIN.chat = id; PIN.list = []; PIN.i = 0; $('#pin-bar').classList.add('hidden');
  const r = await API.get_pinned(id);
  if (PIN.chat !== id || !S.cur || S.cur.id !== id || !r || !r.ok) return;
  PIN.list = r.data || []; renderPinBar();
}
function renderPinBar() {
  const bar = $('#pin-bar'), L = PIN.list;
  const hid = Number(localStorage.getItem('pinHide:' + PIN.chat) || 0);
  if (!L.length || (hid && hid === L[0].id)) return bar.classList.add('hidden');
  if (PIN.i >= L.length) PIN.i = 0;
  const p = L[PIN.i];
  $('#pb-title').textContent = L.length > 1 ? `置顶消息 #${L.length - PIN.i}` : '置顶消息';
  $('#pb-text').textContent = p.text ? p.text.replace(/\s+/g, ' ') : (mediaTag({ kind: p.mk }) || '[消息]');
  const n = Math.min(L.length, 4), line = $('#pb-line');
  line.classList.toggle('multi', L.length > 1);
  line.innerHTML = L.length > 1 ? Array.from({ length: n }, (_, k) => `<i class="${k === Math.min(PIN.i, n - 1) ? 'on' : ''}"></i>`).join('') : '';
  bar.classList.remove('hidden');
}


// ---------- inline playback (streams from Telegram through a local server, seekable) ----------
async function mediaBase() { if (!S.mediaBase) S.mediaBase = await call('media_base'); return S.mediaBase; }
async function playVideo(btn) {
  const id = Number(btn.dataset.play), kind = btn.dataset.kind;
  if (kind === 'gif' || kind === 'round') return playInline(btn);
  // playlist = the videos loaded in this chat, oldest -> newest
  const list = S.msgs.filter(m => m.media && m.media.kind === 'video').map(m => ({ id: m.id, chat: S.cur.id, title: m.media.name || (m.text || '').split('\n')[0].slice(0, 80) || '视频 ' + m.id, duration: m.media.duration, size: m.media.size, w: m.media.w, h: m.media.h, chatTitle: S.cur.title }));
  const i = list.findIndex(v => v.id === id);
  openPlayer(list, i < 0 ? 0 : i);
}
async function playInline(btn) {
  const box = btn.closest('.media-box'), id = btn.dataset.play, kind = btn.dataset.kind;
  let base; try { base = await mediaBase(); } catch (e) { return toast('播放失败', e.message, 'err'); }
  box.classList.remove('skeleton'); box.dataset.open = '0';
  box.innerHTML = `<video src="${base}/v/${S.cur.id}/${id}" ${kind === 'gif' ? 'autoplay loop muted' : 'controls autoplay'} playsinline style="display:block;max-width:100%;max-height:460px;${kind === 'round' ? 'border-radius:50%;width:260px;height:260px;object-fit:cover' : ''}"></video>`;
}

// ---------- TMPlayer-style player ----------
const P = { list: [], i: 0, saveT: 0, nextT: 0, watch: null };
const epNum = t => { const m = /S(\d{1,2})\s*E(\d{1,3})|(\d{1,2})x(\d{2,3})|第\s*(\d{1,4})\s*[集话話]|\bE[Pp]?\s*(\d{1,3})\b/.exec(t || ''); if (!m) return null; if (m[1]) return +m[1] * 1000 + +m[2]; if (m[3]) return +m[3] * 1000 + +m[4]; return +(m[5] || m[6]); };
const vkey = v => `${v.chat}:${v.id}`;
async function loadWatch() { if (!P.watch) { try { P.watch = await call('get_watch'); } catch { P.watch = {}; } } return P.watch; }
function plToast(html, ms = 5000) { const t = $('#pl-toast'); t.innerHTML = html; t.classList.remove('hidden'); clearTimeout(plToast.t); if (ms) plToast.t = setTimeout(() => t.classList.add('hidden'), ms); }
async function openPlayer(list, i, gallery) {
  if (!list.length) return;
  P.list = list; P.gallery = !!gallery; await loadWatch();
  $('#player').classList.remove('hidden');
  $('#pl-autonext').checked = S.cfg.autonext !== false;
  playAt(i);
}
async function playAt(i) {
  clearTimeout(P.nextT); $('#pl-toast').classList.add('hidden');
  if (i < 0 || i >= P.list.length) return;
  P.i = i; const v = P.list[i], vid = $('#pl-video'), pimg = $('#pl-img');
  $('#player').classList.toggle('pl-photo', !!v.photo);
  if (v.photo) {
    // a picture in the same player: same frame, same controls, just no timeline
    saveProgress(false); vid.pause(); vid.removeAttribute('src'); vid.load(); vid.classList.add('hidden'); pimg.classList.remove('hidden');
    $('#pl-title').textContent = v.title || '图片';
    $('#pl-sub').textContent = [v.chatTitle, `${i + 1}/${P.list.length}`].filter(Boolean).join(' · ');
    $('#pl-prev').disabled = i === 0; $('#pl-next').disabled = i === P.list.length - 1;
    const fr = $('#pl-frame'), key = vkey(v), th = S.media.get(key);
    fr.classList.remove('loading', 'buffering'); fr.style.backgroundImage = '';
    P.ar = v.w && v.h ? v.w / v.h : (P.ar || 1); fitFrame();
    pimg.onload = () => { if (P.list[P.i] !== v) return; P.ar = pimg.naturalWidth / pimg.naturalHeight || P.ar; fitFrame(); try { glow && glow(); } catch (e) { } };
    if (th) pimg.src = th; else { pimg.removeAttribute('src'); fr.classList.add('loading'); const r = await API.media(v.chat, v.id); fr.classList.remove('loading'); if (r && r.ok && r.data) { S.media.set(key, r.data); if (P.list[P.i] === v) pimg.src = r.data; } }
    renderPlaylist();
    const nv = P.list[i + 1]; if (nv && nv.photo && !S.media.has(vkey(nv))) API.media(nv.chat, nv.id).then(r => { if (r && r.ok) S.media.set(vkey(nv), r.data); });
    return;
  }
  pimg.classList.add('hidden'); pimg.removeAttribute('src'); vid.classList.remove('hidden');
  let base; try { base = await mediaBase(); } catch (e) { return toast('播放失败', e.message, 'err'); }
  $('#pl-title').textContent = v.title;
  $('#pl-sub').textContent = [v.chatTitle, fmtSize(v.size), `${i + 1}/${P.list.length}`].filter(Boolean).join(' · ');
  $('#pl-prev').disabled = i === 0; $('#pl-next').disabled = i === P.list.length - 1;
  const fr = $('#pl-frame'), th = S.media.get(vkey(v));
  P.ar = v.w && v.h ? v.w / v.h : 16 / 9; fitFrame();
  fr.style.backgroundImage = th ? `url(${th})` : ''; fr.classList.add('loading'); fr.classList.remove('buffering');
  $('#pl-loadtxt').textContent = '正在缓冲…';
  vid.src = `${base}/v/${v.chat}/${v.id}`;
  renderPlaylist();
  vid.playbackRate = Number($('#pl-speed').value);
  const w = P.watch[vkey(v)];
  vid.onloadedmetadata = () => {
    if (w && !w.done && w.pos > 10 && w.pos < vid.duration - 20) {
      vid.currentTime = w.pos;
      plToast(`从 ${fmtDur(Math.floor(w.pos))} 继续播放 <button id="pl-restart">从头开始</button>`, 6000);
      $('#pl-restart').onclick = () => { vid.currentTime = 0; $('#pl-toast').classList.add('hidden'); };
    }
  };
  vid.onerror = () => plToast(`这个格式浏览器内核播不了（常见于 MKV/HEVC）。<button id="pl-dl2">下载后用本地播放器打开</button>`, 0) || ($('#pl-dl2') && ($('#pl-dl2').onclick = () => download2(v)));
  vid.play().catch(() => {});
}
function fitFrame() {
  const st = $('#pl-stage'), fr = $('#pl-frame'); if (!st || !fr) return;
  const cs = getComputedStyle(st), W = st.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), H = st.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  const ar = P.ar || 16 / 9; let w = W, h = W / ar; if (h > H) { h = H; w = H * ar; }
  fr.style.width = Math.max(200, w | 0) + 'px'; fr.style.height = Math.max(120, h | 0) + 'px';
}
window.addEventListener('resize', () => { if (!$('#player').classList.contains('hidden')) fitFrame(); });
document.addEventListener('fullscreenchange', () => setTimeout(fitFrame, 50));
function renderPlaylist() {
  try { const n = P.list.length; $('#pl-navl').classList.toggle('hidden', n < 2 || P.i === 0); $('#pl-navr').classList.toggle('hidden', n < 2 || P.i >= n - 1); } catch (e) { }
  const box = $('#pll-items'); if (!box || $('#pl-list').classList.contains('hidden')) return;
  $('#pll-count').textContent = `${P.i + 1} / ${P.list.length}`;
  box.innerHTML = P.list.map((v, i) => {
    const w = (P.watch || {})[vkey(v)], pct = w && w.dur ? Math.min(100, w.pos / w.dur * 100) : 0, th = S.media.get(vkey(v));
    return `<div class="pll-item ${i === P.i ? 'on' : ''}" data-pi="${i}" title="${esc(v.title)}"><div class="pll-thumb ${th ? '' : 'skeleton'}" data-pth="${vkey(v)}" style="${th ? `background-image:url(${th})` : ''}">${pct ? `<span class="bar" style="width:${w.done ? 100 : pct}%"></span>` : ''}</div></div>`;
  }).join('');
  $$('[data-pth]', box).forEach(el => { if (!S.media.has(el.dataset.pth)) pthObs.observe(el); });
  box.querySelector('.pll-item.on')?.scrollIntoView({ block: 'nearest' });
}
const pthObs = new IntersectionObserver(es => es.forEach(async e => {
  if (!e.isIntersecting) return; pthObs.unobserve(e.target);
  const key = e.target.dataset.pth, [c, i] = key.split(':').map(Number);
  let url = S.media.get(key);
  if (url === undefined) { const r = await API.media(c, i); url = r && r.ok ? r.data : null; if (r && r.ok) S.media.set(key, url); }
  e.target.classList.remove('skeleton'); if (url) e.target.style.backgroundImage = `url(${url})`;
}), { root: null, rootMargin: '200px' });
function togglePlaylist(force) {
  const el = $('#pl-list'), show = force ?? el.classList.contains('hidden');
  el.classList.toggle('hidden', !show); if (show) renderPlaylist();
}
function saveProgress(done) {
  const vid = $('#pl-video'), v = P.list[P.i]; if (!v || v.photo || !vid.duration) return;
  const info = { pos: done ? vid.duration : vid.currentTime, dur: vid.duration, done: !!done || vid.currentTime > vid.duration - 15, title: v.title, chat: v.chat, chatTitle: v.chatTitle, id: v.id, size: v.size, ts: Date.now() };
  P.watch[vkey(v)] = info; API.set_watch(vkey(v), info);
}
function closePlayer() {
  saveProgress(false);
  const vid = $('#pl-video'); vid.pause(); vid.removeAttribute('src'); vid.load();
  clearTimeout(P.nextT); $('#player').classList.add('hidden'); $('#player').classList.remove('pl-photo'); $('#pl-img').classList.add('hidden'); $('#pl-img').removeAttribute('src'); P.gallery = false;
  if (document.fullscreenElement) document.exitFullscreen();
  if (!$('#video-view').classList.contains('hidden')) renderVideos();
}
async function download2(v) { toast('开始下载', v.title); const p = await tryCall('download', v.chat, v.id); if (p) toast('下载完成', p.split(/[\\/]/).pop()); }
function bindPlayer() {
  const vid = $('#pl-video'), pl = $('#player');
  // auto-hide controls after 2.5s of no mouse movement while playing
  let idleT; const wake = () => { pl.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => { if (!vid.paused) pl.classList.add('idle'); }, 2500); };
  pl.addEventListener('mousemove', wake); vid.addEventListener('play', wake); vid.addEventListener('pause', () => { pl.classList.remove('idle'); clearTimeout(idleT); });
  // click the blurred area around the video to close (like a lightbox)
  const chev = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>';
  $('#pl-navl').innerHTML = chev; $('#pl-navr').innerHTML = chev;
  $('#pl-navl').onclick = e => { e.stopPropagation(); $('#pl-prev').click(); };
  $('#pl-navr').onclick = e => { e.stopPropagation(); $('#pl-next').click(); };
  $('#pl-stage').addEventListener('click', e => {
    if (e.target.id !== 'pl-stage' && e.target.id !== 'pl-glow') return;
    closePlayer();
  });
  let wheelT = 0;
  $('#pl-stage').addEventListener('wheel', e => { if (!P.gallery || !(P.list[P.i] || {}).photo) return; e.preventDefault(); if (Date.now() < wheelT || Math.abs(e.deltaY) < 15) return; wheelT = Date.now() + 250; $((e.deltaY > 0) ? '#pl-next' : '#pl-prev').click(); }, { passive: false });
  // ambient glow: sample the poster/frame colour
  const glow = () => { try { const c = document.createElement('canvas'); c.width = c.height = 8; const x = c.getContext('2d'); x.drawImage(vid, 0, 0, 8, 8); const d = x.getImageData(0, 0, 8, 8).data; let r = 0, g = 0, b = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; } const n = d.length / 4; $('#pl-glow').style.background = `rgb(${r / n | 0},${g / n | 0},${b / n | 0})`; } catch {} };
  vid.addEventListener('loadeddata', glow);
  const fr = $('#pl-frame');
  vid.addEventListener('loadedmetadata', () => { if (vid.videoWidth && vid.videoHeight) { P.ar = vid.videoWidth / vid.videoHeight; fitFrame(); } });
  vid.addEventListener('canplay', () => fr.classList.remove('loading', 'buffering'));
  vid.addEventListener('playing', () => fr.classList.remove('loading', 'buffering'));
  vid.addEventListener('waiting', () => { if (!fr.classList.contains('loading')) fr.classList.add('buffering'); });
  vid.addEventListener('error', () => fr.classList.remove('loading', 'buffering')); setInterval(() => { if (!pl.classList.contains('hidden') && !vid.paused) glow(); }, 3000);
  vid.addEventListener('timeupdate', () => { if (Date.now() - P.saveT > 5000) { P.saveT = Date.now(); saveProgress(false); } });
  vid.addEventListener('pause', () => saveProgress(false));
  vid.addEventListener('progress', () => { try { const b = vid.buffered; if (b.length && vid.duration) $('#pl-buf').textContent = `已缓冲 ${Math.round(b.end(b.length - 1) / vid.duration * 100)}%`; } catch {} });
  vid.addEventListener('ended', () => {
    saveProgress(true);
    if ($('#pl-autonext').checked && P.i < P.list.length - 1 && !(P.list[P.i + 1] || {}).photo) {
      let n = 5; const tick = () => { plToast(`${n} 秒后播放下一个：${esc(P.list[P.i + 1].title)} <button id="pl-cancel-next">取消</button>`, 0); $('#pl-cancel-next').onclick = () => { clearTimeout(P.nextT); $('#pl-toast').classList.add('hidden'); }; if (n-- <= 0) return playAt(P.i + 1); P.nextT = setTimeout(tick, 1000); };
      tick();
    }
  });
  $('#pl-close').onclick = closePlayer;
  $('#pl-listbtn').onclick = () => togglePlaylist();
  $('#pll-close').onclick = () => togglePlaylist(false);
  $('#pll-items').onclick = e => { const it = e.target.closest('[data-pi]'); if (!it) return; saveProgress(false); playAt(+it.dataset.pi); };
  pl.addEventListener('contextmenu', e => {
    if (e.target.closest('#pl-list')) return; e.preventDefault();
    showCtx(e.clientX, e.clientY, [
      { icon: 'menu', label: $('#pl-list').classList.contains('hidden') ? '播放列表' : '隐藏播放列表', fn: () => togglePlaylist() },
      { icon: 'skipBack', label: '上一个', fn: () => $('#pl-prev').click() },
      { icon: 'skipFwd', label: '下一个', fn: () => $('#pl-next').click() },
      { icon: 'pip', label: '画中画', fn: () => $('#pl-pip').click() },
      { icon: 'download', label: '下载这个视频', fn: () => $('#pl-dl').click() },
      { icon: 'x', label: '关闭播放器', fn: closePlayer },
    ]);
  });
  $('#pl-prev').onclick = () => { saveProgress(false); playAt(P.i - 1); };
  $('#pl-next').onclick = () => { saveProgress(false); playAt(P.i + 1); };
  $('#pl-back10').onclick = () => vid.currentTime = Math.max(0, vid.currentTime - 10);
  $('#pl-fwd10').onclick = () => vid.currentTime = Math.min(vid.duration || 1e9, vid.currentTime + 10);
  $('#pl-speed').onchange = e => vid.playbackRate = Number(e.target.value);
  $('#pl-autonext').onchange = e => { S.cfg.autonext = e.target.checked; API.save_config({ autonext: e.target.checked }); };
  $('#pl-pip').onclick = () => { if (document.pictureInPictureElement) document.exitPictureInPicture(); else vid.requestPictureInPicture && vid.requestPictureInPicture().catch(e => toast('画中画不可用', e.message, 'err')); };
  $('#pl-fs').onclick = () => document.fullscreenElement ? document.exitFullscreen() : $('#player').requestFullscreen();
  $('#pl-dl').onclick = () => download2(P.list[P.i]);
  document.addEventListener('keydown', e => {
    if ($('#player').classList.contains('hidden') || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    const k = e.key.toLowerCase(); let used = true;
    const cur = P.list[P.i] || {};
    // browsing pictures (and the videos among them): ←/→ move between items, Shift+←/→ seeks inside a video
    if (P.gallery && !e.shiftKey && (k === 'arrowleft' || k === 'arrowright')) { $(k === 'arrowleft' ? '#pl-prev' : '#pl-next').click(); }
    else if (cur.photo && k === ' ') $('#pl-next').click();
    else if (k === ' ') vid.paused ? vid.play() : vid.pause();
    else if (k === 'arrowleft') vid.currentTime = Math.max(0, vid.currentTime - (e.shiftKey ? 30 : 10));
    else if (k === 'arrowright') vid.currentTime += e.shiftKey ? 30 : 10;
    else if (k === 'arrowup') vid.volume = Math.min(1, vid.volume + .1);
    else if (k === 'arrowdown') vid.volume = Math.max(0, vid.volume - .1);
    else if (k === 'f') $('#pl-fs').click();
    else if (k === 'm') vid.muted = !vid.muted;
    else if (k === 'n') $('#pl-next').click();
    else if (k === 'p') $('#pl-prev').click();
    else if (k === '>' || k === '.') { const o = [...$('#pl-speed').options], j = o.findIndex(x => x.selected); if (j < o.length - 1) { $('#pl-speed').selectedIndex = j + 1; vid.playbackRate = +o[j + 1].value; plToast(o[j + 1].text + ' 倍速', 1200); } }
    else if (k === '<' || k === ',') { const o = [...$('#pl-speed').options], j = o.findIndex(x => x.selected); if (j > 0) { $('#pl-speed').selectedIndex = j - 1; vid.playbackRate = +o[j - 1].value; plToast(o[j - 1].text + ' 倍速', 1200); } }
    else if (k === 'escape') { if (!document.fullscreenElement) closePlayer(); }
    else used = false;
    if (used) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  // hold the right mouse... no: hold "Z" to play at 2x while pressed (TMPlayer's hold-for-2x)
  let held = false, prevRate = 1;
  document.addEventListener('keydown', e => { if ($('#player').classList.contains('hidden') || e.key.toLowerCase() !== 'z' || held) return; held = true; prevRate = vid.playbackRate; vid.playbackRate = 2; plToast('2× 快进中（松开恢复）', 0); });
  document.addEventListener('keyup', e => { if (e.key.toLowerCase() !== 'z' || !held) return; held = false; vid.playbackRate = prevRate; $('#pl-toast').classList.add('hidden'); });
}

// ---------- chat video library (poster wall) ----------
let VV = { chat: null, list: [] };
async function openVideos() {
  const d = S.cur; if (!d) return;
  VV.chat = d; $('#chat-view').classList.add('hidden'); $('#video-view').classList.remove('hidden');
  $('#vv-title').textContent = d.title + ' · 视频'; $('#vv-sub').textContent = '正在找视频…';
  $('#vgrid').innerHTML = Array(8).fill('<div class="vtile"><div class="media-box skeleton"></div><div class="vt-info"><div class="skeleton" style="height:12px;border-radius:6px"></div></div></div>').join('');
  await loadWatch();
  const r = await tryCall('list_videos', d.id, 0, 80);
  if (VV.chat !== d) return;
  VV.list = r || []; renderVideos();
}
function sortedVideos() {
  const l = [...VV.list], mode = $('#vv-sort').value;
  if (mode === 'old') l.sort((a, b) => a.id - b.id);
  else if (mode === 'big') l.sort((a, b) => b.size - a.size);
  else if (mode === 'ep') l.sort((a, b) => (epNum(a.title) ?? 1e9) - (epNum(b.title) ?? 1e9) || a.id - b.id);
  else l.sort((a, b) => b.id - a.id);
  return l;
}
function resBadge(h) { return h >= 2000 ? '4K' : h >= 1000 ? '1080P' : h >= 700 ? '720P' : h ? h + 'P' : ''; }
function renderVideos() {
  const l = sortedVideos(), total = l.reduce((a, v) => a + v.size, 0);
  $('#vv-sub').textContent = l.length ? `${l.length} 个视频 · ${fmtSize(total)}` : '这个聊天里没有视频';
  $('#vgrid').innerHTML = l.map((v, i) => {
    const w = (P.watch || {})[vkey(v)], pct = w && w.dur ? Math.min(100, w.pos / w.dur * 100) : 0;
    return `<div class="vtile" data-vi="${i}"><div class="media-box skeleton" data-media="${v.chat}:${v.id}">${resBadge(v.h) ? `<span class="vt-badge">${resBadge(v.h)}</span>` : ''}${w && w.done ? '<span class="vt-done">已看完</span>' : ''}${v.duration ? `<span class="vt-dur">${fmtDur(v.duration)}</span>` : ''}${pct && !(w && w.done) ? `<span class="vt-prog" style="width:${pct}%"></span>` : ''}</div>
      <div class="vt-info"><b>${esc(v.title)}</b><small>${fmtSize(v.size)} · ${dlgTime(v.date)}</small></div></div>`;
  }).join('') || '<div class="empty"><p class="muted">没有找到视频</p></div>';
  $$('[data-media]', $('#vgrid')).forEach(b => { const keep = b.innerHTML; b.dataset.keep = keep; S.media.has(b.dataset.media) ? loadMediaKeep(b) : vObs.observe(b); });
}
const vObs = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { vObs.unobserve(e.target); loadMediaKeep(e.target); } }), { rootMargin: '300px' });
async function loadMediaKeep(box) {
  const key = box.dataset.media; let url = S.media.get(key);
  if (url === undefined) { const [c, i] = key.split(':').map(Number); const r = await API.media(c, i); url = r && r.ok ? r.data : null; if (r && r.ok) S.media.set(key, url); }
  box.classList.remove('skeleton');
  box.innerHTML = (url ? `<img src="${url}">` : `<div class="play" style="position:static">${ICON.play}</div>`) + (box.dataset.keep || '');
}
async function showContinue() {
  const w = await loadWatch();
  const items = Object.values(w).filter(x => !x.done && x.pos > 10).sort((a, b) => b.ts - a.ts).slice(0, 30);
  modalSmall(`<h2 style="font-size:17px">继续观看</h2><p class="muted small" style="margin-top:4px">没看完的视频，点一下从上次的位置接着放</p>
    <div class="cw-grid pick-list" id="cw-list">${items.map((x, i) => { const k = `${x.chat}:${x.id}`, th = S.media.get(k); return `<div class="cw-item" data-cw="${i}" title="${esc(x.title)}"><div class="cw-thumb ${th ? '' : 'skeleton'}" data-cwth="${k}" style="${th ? `background-image:url(${th})` : ''}"><span class="cw-bar" style="width:${Math.round(x.pos / x.dur * 100)}%"></span><button class="cw-x" data-cwx="${i}" title="移除">${ICON.x}</button></div></div>`; }).join('') || '<p class="muted small" style="padding:20px 0">还没有看了一半的视频</p>'}</div>`);
  $('#modal-card').classList.add('cw-modal');
  $$('[data-cwth]').forEach(el => { if (!S.media.has(el.dataset.cwth)) pthObs.observe(el); });
  $('#cw-list').onclick = e => {
    const x = e.target.closest('[data-cwx]'); if (x) { e.stopPropagation(); const it = items[x.dataset.cwx]; delete P.watch[`${it.chat}:${it.id}`]; API.set_watch(`${it.chat}:${it.id}`, null); return showContinue(); }
    const r = e.target.closest('[data-cw]'); if (!r) return; closeModal();
    const list = items.map(it => ({ id: it.id, chat: it.chat, title: it.title, size: it.size, chatTitle: it.chatTitle }));
    openPlayer(list, +r.dataset.cw);
  };
}

async function playAudio(el) {
  const id = el.dataset.aplay;
  let base; try { base = await mediaBase(); } catch (e) { return toast('播放失败', e.message, 'err'); }
  $$('audio.inline').forEach(a => a.pause());
  el.outerHTML = `<audio class="inline" src="${base}/v/${S.cur.id}/${id}" controls autoplay style="width:280px;margin:4px 0"></audio>`;
}

// ---------- image viewer with left / right browsing ----------
const VW = { keys: [], i: 0, wheelT: 0 };
function openViewer(img) { return openGallery(img); }
function msgByKey(key) {
  const [c, id] = key.split(':').map(Number);
  return (S.cur && S.cur.id === c && S.msgs.find(m => m.id === id)) || (CM.list || []).find(m => m.id === id && m.chat === c) || (typeof feedItems !== 'undefined' && (feedItems || []).find(m => m.id === id && m.chat === c)) || null;
}
function openGallery(img) {
  const box = img.closest('.media-box'), root = img.closest('#cmt-list, #feed-inner, #msgs-inner') || document;
  const boxes = $$('.media-box[data-media]', root).filter(b => b.dataset.open === '1' || b.querySelector('[data-play], [data-cplay]'));
  const seen = new Set(), list = [];
  for (const b of boxes) {
    const k = b.dataset.media; if (!k || seen.has(k)) continue; seen.add(k);
    const [c, id] = k.split(':').map(Number), m = msgByKey(k) || {}, md = m.media || {}, photo = b.dataset.open === '1';
    list.push({ id, chat: c, photo, title: photo ? '' : (md.name || (m.text || '').split('\n')[0].slice(0, 80) || '视频 ' + id), w: md.w, h: md.h, size: md.size, duration: md.duration, chatTitle: S.cur && S.cur.id === c ? S.cur.title : '' });
  }
  const i = Math.max(0, list.findIndex(x => `${x.chat}:${x.id}` === (box && box.dataset.media)));
  openPlayer(list, i, true);
}
function openViewerOld(img) {
  const box = img.closest('.media-box'), root = img.closest('#cmt-list, #feed-inner, #msgs-inner') || document;
  // photos and videos, in the order they appear
  const boxes = $$('.media-box[data-media]', root).filter(b => b.dataset.open === '1' || b.querySelector('[data-play], [data-cplay]'));
  VW.items = []; const seen = new Set();
  for (const b of boxes) { const k = b.dataset.media; if (!k || seen.has(k)) continue; seen.add(k); VW.items.push({ key: k, video: b.dataset.open !== '1' }); }
  VW.keys = VW.items.map(x => x.key);
  VW.i = Math.max(0, VW.keys.indexOf(box && box.dataset.media));
  showViewerItem(img.src);
  $('#viewer').classList.remove('hidden'); viewerUI();
}
async function showViewerItem(src) {
  const it = VW.items[VW.i], img = $('#viewer-img'), vid = $('#viewer-vid');
  if (it && it.video) {
    img.classList.add('hidden'); vid.classList.remove('hidden');
    const [c, id] = it.key.split(':'); const base = await mediaBase();
    if (VW.items[VW.i] !== it) return;
    const th = S.media.get(it.key); vid.poster = th || '';
    vid.src = `${base}/v/${c}/${id}`; vid.play().catch(() => { });
  } else {
    vid.pause(); vid.removeAttribute('src'); vid.load(); vid.classList.add('hidden'); img.classList.remove('hidden');
    if (src) img.src = src;
  }
}
function closeViewer() { const v = $('#viewer-vid'); v.pause(); v.removeAttribute('src'); v.load(); $('#viewer').classList.add('hidden'); }
async function viewerStep(d) {
  const j = VW.i + d; if (j < 0 || j >= VW.keys.length) return;
  VW.i = j; const key = VW.keys[j]; viewerUI();
  if (VW.items[j] && VW.items[j].video) return showViewerItem();
  showViewerItem(S.media.get(key) || '');
  let url = S.media.get(key);
  if (!url) { const [c, id] = key.split(':').map(Number); const r = await API.media(c, id); url = r && r.ok ? r.data : null; if (url) S.media.set(key, url); }
  if (VW.keys[VW.i] === key && url) $('#viewer-img').src = url;
  const nk = VW.keys[j + d]; if (nk && !S.media.has(nk) && !(VW.items[j + d] || {}).video) { const [c, id] = nk.split(':').map(Number); API.media(c, id).then(r => { if (r && r.ok) S.media.set(nk, r.data); }); }
}
function viewerUI() {
  const n = VW.keys.length;
  $('#vw-prev').classList.toggle('off', VW.i <= 0); $('#vw-next').classList.toggle('off', VW.i >= n - 1);
  $('#vw-count').textContent = n > 1 ? `${VW.i + 1} / ${n}` : '';
}

// ---------- channel comments ----------
const CM = { chat: null, post: null, list: [] };
async function openComments(postId) {
  const d = S.cur; const post = S.msgs.find(x => x.id === postId) || {};
  CM.chat = d.id; CM.post = postId; CM.list = [];
  const p = $('#info-panel'); p.classList.remove('hidden'); p.classList.add('cmt-panel'); document.body.classList.add('cmt-open');
  p.innerHTML = `<div class="cmt-head"><button class="icon-btn" id="cmt-close" title="返回 (Esc)">${ICON.reply}</button><div class="cmt-ttl"><b>评论</b><small id="cmt-count"></small></div><span class="cmt-from">${esc(d.title)}</span><button class="icon-btn small" id="cmt-filter" title="评论区屏蔽设置">${ICON.filter}</button></div>
    <div class="cmt-list" id="cmt-list"><div class="skeleton" style="height:60px;border-radius:12px"></div></div>
    <div class="cmt-comp"><textarea id="cmt-input" rows="1" placeholder="写评论…  Enter 发送"></textarea><button class="send-btn" id="cmt-send">${ICON.send}</button></div>`;
  $('#cmt-close').onclick = closeComments;
  $('#cmt-filter').onclick = cmtFilterDialog;
  $('#cmt-send').onclick = sendComment;
  $('#cmt-input').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendComment(); } };
  $('#cmt-list').oncontextmenu = e => {
    const el = e.target.closest('.cmt'); if (!el) return; e.preventDefault();
    const m = (CM.vis || []).find(x => x.id === Number(el.dataset.cid)); if (!m) return;
    const sel = String(getSelection() || '').trim();
    const cctx = { chatId: m.chat, chatTitle: (d.title || '') + ' 评论区', allowSender: true, after: () => renderComments(false) };
    const items = [
      { icon: 'copy', label: sel ? '复制选中' : '复制文字', fn: () => navigator.clipboard.writeText(sel || m.text || '') },
      { icon: 'filter', label: sel ? `把「${sel.slice(0, 10)}」加入屏蔽词` : '添加屏蔽词…', fn: () => ruleDialog(m, sel, cctx) },
    ];
    if (m.sender_id) items.push({ icon: 'ban', label: `屏蔽 ${m.sender || '此人'} 的消息`, fn: async () => { if (!S.cfg.filters.blocked_senders.some(b => b.id === m.sender_id)) S.cfg.filters.blocked_senders.push({ id: m.sender_id, name: m.sender }); await tryCall('save_config', { filters: S.cfg.filters }); renderComments(false); toast('已屏蔽', `${m.sender || '此人'} 的评论和消息不再显示`); } });
    if (m.sender_id) items.push({ icon: 'shieldOk', label: WL().senders.some(x => x.id === m.sender_id) ? '移出白名单' : `信任 ${m.sender || '此人'}（白名单）`, fn: () => toggleWhite('senders', m.sender_id, m.sender) });
    if (m.text) items.push({ icon: 'globe', label: '翻译', fn: async () => { const t = await tryCall('translate', m.text); if (t) { m.translated = t; toast('译文', t.slice(0, 140)); } } });
    showCtx(e.clientX, e.clientY, items);
  };
  $('#cmt-list').onclick = e => { const bl = e.target.closest('.cmt-blur'); if (bl) { bl.classList.remove('cmt-blur'); return; } const mb = e.target.closest('.media-box'), pv = e.target.closest('[data-cplay]') || (mb && mb.querySelector('[data-cplay]')); if (pv) return playCommentVideo(pv.dataset.cplay); const img = e.target.closest('.media-box[data-open="1"] img'); if (img) openViewer(img); };
  const r = await API.get_comments(d.id, postId, 0, 40, true);
  if (CM.post !== postId) return;
  if (!r || !r.ok) { $('#cmt-list').innerHTML = `<p class="muted small" style="padding:30px 10px;text-align:center">评论加载失败：${esc(r ? r.error.replace(/^\w+: /, '') : '无响应')}<br><a id="cmt-retry">重试</a></p>`; $('#cmt-retry').onclick = () => openComments(postId); return; }
  CM.list = r.data; CM.noMore = r.data.length < 40; renderComments(false); $('#cmt-list').scrollTop = 0;
  if (CM.list.length) aiQueue(CM.list[0].chat, (d.title || '') + ' 评论区', CM.list);
  // comments read from the first one down; load the next page near the bottom
  $('#cmt-list').onscroll = async ev => {
    const box = ev.target; if (box.scrollHeight - box.scrollTop - box.clientHeight > 300 || CM.loading || CM.noMore || !CM.list.length) return;
    CM.loading = true; const top = box.scrollTop;
    const more = await API.get_comments(CM.chat, CM.post, CM.list[CM.list.length - 1].id, 40, true); CM.loading = false;
    if (!more || !more.ok || CM.post !== postId) return;
    if (more.data.length < 40) CM.noMore = true;
    const have = new Set(CM.list.map(x => x.id)); CM.list = [...CM.list, ...more.data.filter(x => !have.has(x.id))];
    renderComments(false); box.scrollTop = top;
  };
}
function cmtFilterDialog() {
  const cf = S.cfg.cmt_filter || {};
  modalSmall(`<h2 style="font-size:17px">评论区屏蔽</h2><p class="muted small" style="margin-top:4px">评论区里的垃圾视频多半是：只发图片视频不写字、或者用频道身份发。对所有频道的评论区生效。</p>
    <div class="card" style="margin-top:12px">${opt('cf-mo', '隐藏只有图片/视频、没有文字的评论', '最常见的引流方式，推荐开', cf.no_media_only)}${opt('cf-ch', '隐藏以频道身份发的评论', '引流号常用频道马甲发言', cf.no_channel)}${opt('cf-all', '隐藏所有带图片/视频的评论', '只看文字评论', cf.no_media)}${opt('cf-blur', '评论里的图片视频先模糊，点一下再看', '', cf.blur)}</div>
    <div style="display:flex;justify-content:flex-end;gap:8px"><button class="btn ghost" onclick="closeModal()">取消</button><button class="btn primary" id="cf-ok">保存</button></div>`);
  $('#cf-ok').onclick = async () => {
    S.cfg.cmt_filter = { no_media_only: $('#cf-mo').checked, no_channel: $('#cf-ch').checked, no_media: $('#cf-all').checked, blur: $('#cf-blur').checked };
    await tryCall('save_config', { cmt_filter: S.cfg.cmt_filter }); closeModal(); renderComments(false);
  };
}
function closeComments() {
  const p = $('#info-panel'); p.classList.add('hidden'); p.classList.remove('cmt-panel'); document.body.classList.remove('cmt-open'); CM.post = null;
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('cmt-open') && $('#player').classList.contains('hidden') && $('#modal').classList.contains('hidden')) closeComments(); });
function renderComments(toBottom) {
  const box = $('#cmt-list'); if (!box) return;
  const raw = CM.list.filter(m => !m.service && !(filterOf({ ...m }, 'group') || {}).action);
  // merge album parts (same grouped id) into one comment, like the phone app
  const vis = [];
  for (const m of raw) {
    const last = vis[vis.length - 1];
    if (last && m.grouped && last.grouped === m.grouped) {
      const parts = [...(last.album || [last]), m], cap = parts.find(x => x.text) || parts[0];
      vis[vis.length - 1] = { ...cap, album: parts, date: m.date };
    } else vis.push(m);
  }
  // comment-section spam rules (spam usually = media with no text, or posted "as a channel")
  const cf = S.cfg.cmt_filter || {};
  let dropped = 0;
  const kept = vis.filter(m => {
    if (isWhite(m)) return true;
    const hasMedia = (m.album || [m]).some(x => x.media && ['photo', 'video', 'gif', 'round'].includes(x.media.kind));
    if (cf.no_media_only && hasMedia && !(m.text || '').trim()) { dropped++; return false; }
    if (cf.no_channel && m.sender_id && m.sender_id < 0) { dropped++; return false; }
    if (cf.no_media && hasMedia) { dropped++; return false; }
    return true;
  });
  vis.length = 0; vis.push(...kept); CM.dropped = dropped;
  CM.vis = vis;
  $('#cmt-count').textContent = (vis.length ? `${vis.length} 条` : '') + (CM.dropped ? ` · 已屏蔽 ${CM.dropped} 条` : '');
  const one = m => { try { return cmtHTML(m); } catch (e) { console.error(e); return ''; } };
  box.innerHTML = vis.map(one).join('') || '<p class="muted small" style="padding:30px 0;text-align:center">还没有评论，来抢沙发</p>';
  observeAvatars(box); $$('[data-media]', box).forEach(b => S.media.has(b.dataset.media) ? loadMedia(b) : mObs.observe(b));
  if (toBottom) box.scrollTop = box.scrollHeight;
}
function cmtMediaHTML(m) {
  const blur = (S.cfg.cmt_filter || {}).blur ? ' cmt-blur' : '';
  return cmtMediaInner(m).replace(/^<div class="(cmt-media-wrap|album cmt-album[^"]*)"/, (x, c) => `<div class="${c}${blur}"`);
}
function cmtMediaInner(m) {
  const parts = (m.album || [m]).filter(x => x.media && ['photo', 'video', 'gif', 'round'].includes(x.media.kind));
  if (!parts.length) return m.media && m.media.kind === 'sticker' ? `<span style="font-size:42px">${esc(m.media.emoji || '🎭')}</span>` : '';
  const tile = x => `<div class="media-box skeleton" data-media="${x.chat}:${x.id}" data-open="${x.media.kind === 'photo' ? 1 : 0}">${x.media.kind !== 'photo' ? `<div class="play" data-cplay="${x.chat}:${x.id}">${ICON.play}</div>` : ''}</div>`;
  if (parts.length === 1) return `<div class="cmt-media-wrap">${tile(parts[0]).replace('class="media-box skeleton"', 'class="media-box skeleton cmt-media"')}</div>`;
  return `<div class="album cmt-album a${Math.min(parts.length, 7)}">${parts.map(tile).join('')}</div>`;
}
function playCommentVideo(key) {
  const vids = []; (CM.vis || []).forEach(m => (m.album || [m]).forEach(x => { if (x.media && ['video', 'gif', 'round'].includes(x.media.kind)) vids.push({ id: x.id, chat: x.chat, title: x.media.name || (x.text || '').slice(0, 60) || '评论视频', duration: x.media.duration, size: x.media.size, w: x.media.w, h: x.media.h, chatTitle: '评论区' }); }));
  const i = vids.findIndex(v => `${v.chat}:${v.id}` === key);
  if (i >= 0) openPlayer(vids, i);
}
function cmtHTML(m) {
  return `<div class="cmt" data-cid="${m.id}"><div>${avatarHTML(m.sender_id, m.sender, 'sm')}</div><div class="cmt-b"><div class="cmt-n"><b style="color:${nameColor(m.sender_id)}">${esc(m.sender || '匿名')}</b><small>${new Date(m.date).toDateString() === new Date().toDateString() ? hm(new Date(m.date)) : dlgTime(m.date) + ' ' + hm(new Date(m.date))}</small></div>
    ${m.reply_to && m.reply_to !== CM.post ? (() => { const r = CM.list.find(x => x.id === m.reply_to); return r ? `<div class="rq"><div><b>${esc(r.sender || '')}</b><span>${esc((r.text || '').slice(0, 60))}</span></div></div>` : ''; })() : ''}
    ${cmtMediaHTML(m)}
    ${m.text ? `<div class="text">${linkify(m.text, m.entities)}</div>` : ''}</div></div>`;
}
async function sendComment() {
  const ta = $('#cmt-input'), t = ta.value.trim(); if (!t) return; ta.value = '';
  const m = await tryCall('send_comment', CM.chat, CM.post, t);
  if (m) { CM.list.push(m); renderComments(true); const pm = S.msgs.find(x => x.id === CM.post); if (pm) { pm.comments = (pm.comments || 0) + 1; renderMsgs(); } }
}

// ---------- send ----------
async function doSend() {
  const ta = $('#input'), text = ta.value.trim(); if (!text || !S.cur) return;
  const id = S.cur.id;
  if (S.editing) {
    const mid = S.editing; S.editing = null; ta.value = ''; autoGrow(); $('#reply-bar').classList.add('hidden');
    const m = await tryCall('edit', id, mid, text); if (m) { const i = S.msgs.findIndex(x => x.id === mid); if (i >= 0) S.msgs[i] = { ...S.msgs[i], ...m, edited_count: (S.msgs[i].edited_count || 0) + 1 }; renderMsgs(); }
    return;
  }
  S.trUndo = null;
  const reply = S.reply; S.reply = null; $('#reply-bar').classList.add('hidden');
  ta.value = ''; autoGrow();
  const m = await tryCall('send', id, text, reply);
  if (m && S.cur && S.cur.id === id && !S.msgs.some(x => x.id === m.id)) { S.msgs.push(m); renderMsgs(true); upsertDialog(id, m); }
}
// ---------- paste / drop images & files ----------
const readB64 = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(f); });
async function filesFromTransfer(dt) {
  const out = [];
  for (const it of dt.items || []) if (it.kind === 'file') { const f = it.getAsFile(); if (f) out.push({ name: f.name && f.name !== 'image.png' ? f.name : `paste_${Date.now()}${out.length}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, b64: await readB64(f), type: f.type, size: f.size }); }
  if (!out.length) {
    // copied from a web page: the clipboard holds HTML with <img src>, not the picture itself
    const html = dt.getData && dt.getData('text/html');
    if (html) { const doc = new DOMParser().parseFromString(html, 'text/html'); [...doc.images].map(i => i.getAttribute('src')).filter(u => u && /^(https?:|data:image)/.test(u)).slice(0, 10).forEach((u, k) => out.push(u.startsWith('data:') ? { name: `paste_${Date.now()}${k}.png`, b64: u, type: 'image/png' } : { name: (u.split('?')[0].split('/').pop() || `web_${k}`).slice(-60), url: u, type: 'image/web' })); }
  }
  return out;
}
function pasteDialog(files) {
  if (!S.cur || !files.length) return;
  const imgs = files.every(f => (f.type || '').startsWith('image'));
  modalSmall(`<h2 style="font-size:17px">发送 ${files.length} 个${imgs ? '图片' : '文件'}到「${esc(S.cur.title.slice(0, 16))}」</h2>
    <div class="paste-grid">${files.map(f => (f.type || '').startsWith('image') ? `<div class="paste-th" style="background-image:url('${f.b64 || f.url}')"></div>` : `<div class="paste-th file">${ICON.file}<small>${esc(f.name)}</small></div>`).join('')}</div>
    <textarea id="paste-cap" rows="2" placeholder="加个说明（可不填）" style="width:100%;margin-top:10px">${esc($('#input').value)}</textarea>
    ${imgs ? `<label class="switch-line" style="font-size:13px;margin-top:8px"><span>按文件发送（不压缩原图）</span><input type="checkbox" id="paste-asfile" class="switch"></label>` : ''}
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px"><button class="btn ghost" onclick="closeModal()">取消</button><button class="btn primary" id="paste-send">发送</button></div>`);
  const cap = $('#paste-cap'); cap.focus();
  const go = async () => {
    const btn = $('#paste-send'); btn.disabled = true; btn.textContent = '发送中…';
    const r = await tryCall('send_blobs', S.cur.id, files.map(f => ({ name: f.name, b64: f.b64, url: f.url })), cap.value.trim(), S.reply, imgs ? !!($('#paste-asfile') || {}).checked : true);
    closeModal(); if (!r) return;
    $('#input').value = ''; autoGrow(); S.reply = null; $('#reply-bar').classList.add('hidden');
    r.forEach(m => { if (!S.msgs.some(x => x.id === m.id)) S.msgs.push(m); }); renderMsgs(true);
  };
  $('#paste-send').onclick = go;
  cap.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); go(); } };
}
function autoGrow() { const ta = $('#input'); ta.style.height = 'auto'; ta.style.height = Math.min(180, ta.scrollHeight) + 'px'; }
let lastTyping = 0;
function setReply(m, editing) {
  S.reply = editing ? null : m.id; S.editing = editing ? m.id : null;
  $('#rb-title').textContent = editing ? '编辑消息' : '回复 ' + (m.out ? '自己' : m.sender || S.cur.title);
  $('#rb-text').textContent = (mediaTag(m.media) + ' ' + (m.text || '')).trim();
  $('#reply-bar').classList.remove('hidden');
  if (editing) { $('#input').value = m.text || ''; autoGrow(); }
  $('#input').focus();
}

// ---------- context menu ----------
function showCtx(x, y, items) {
  const c = $('#ctx');
  c.innerHTML = items.map((it, i) => it === '-' ? '<hr>' : `<button data-i="${i}" class="${it.danger ? 'danger' : ''}">${ICON[it.icon] || ''}${esc(it.label)}</button>`).join('');
  c.classList.remove('hidden');
  const r = c.getBoundingClientRect();
  c.style.left = Math.min(x, innerWidth - r.width - 8) + 'px'; c.style.top = Math.min(y, innerHeight - r.height - 8) + 'px';
  c.onclick = e => { const b = e.target.closest('button'); if (!b) return; c.classList.add('hidden'); items[b.dataset.i].fn(); };
}
function msgCtx(e, m) {
  e.preventDefault();
  const sel = String(getSelection() || '').trim();
  const items = [];
  if (S.cur.kind !== 'channel') items.push({ icon: 'reply', label: '回复', fn: () => setReply(m) });
  items.push({ icon: 'copy', label: sel ? '复制选中' : '复制文字', fn: () => navigator.clipboard.writeText(sel || m.text || '') });
  if (m.text) items.push({ icon: 'globe', label: m.translated ? '收起译文' : '翻译', fn: () => translateMsg(m) });
  items.push({ icon: 'fwd', label: '转发', fn: () => forwardPicker(m) });
  items.push({ icon: 'archive', label: '转发到收藏夹', fn: async () => { if (await tryCall('forward', S.cur.id, [m.id], S.me.id, false)) toast('已存到收藏夹'); } });
  if (S.cur.kind === 'group' && !m.out) items.push({ icon: 'reply', label: '+1 复读', fn: async () => { if (await tryCall('repeat', S.cur.id, m.id)) toast('已复读'); } });
  if (S.cur.kind === 'group' && m.sender_id) items.push({ icon: 'search', label: `搜索 ${m.sender || 'TA'} 的消息`, fn: () => searchFrom(m.sender_id, m.sender) });
  if (S.cur.kind === 'group' && m.sender_id && !m.out) items.push({ icon: 'shieldOk', label: WL().senders.some(x => x.id === m.sender_id) ? `把 ${m.sender || 'TA'} 移出白名单` : `信任 ${m.sender || 'TA'}（加入白名单）`, fn: () => toggleWhite('senders', m.sender_id, m.sender) });
  if (!m.deleted && !m.service) { const pinned = PIN.chat === S.cur.id && PIN.list.some(p => p.id === m.id); items.push({ icon: 'pin', label: pinned ? '取消置顶' : '置顶', fn: async () => { if (await tryCall('pin_message', S.cur.id, m.id, !pinned) !== undefined) { toast(pinned ? '已取消置顶' : '已置顶'); loadPinned(S.cur.id); } } }); }
  if (m.edited_count) items.push({ icon: 'history', label: '编辑历史', fn: () => showHistory(m) });
  if (m.media && ['file', 'audio', 'voice', 'video', 'photo', 'gif', 'round'].includes(m.media.kind)) items.push({ icon: 'download', label: '下载到本地', fn: () => download(m.id) });
  if (m.out && !m.media && !m.deleted) items.push({ icon: 'edit', label: '编辑', fn: () => setReply(m, true) });
  items.push('-');
  items.push({ icon: 'filter', label: sel ? `把「${sel.slice(0, 10)}」加入屏蔽词` : '添加屏蔽词…', fn: () => ruleDialog(m, sel) });
  if (!m.out && S.cur.kind !== 'user') { const v = AI.res.get(`${S.cur.id}:${m.id}`), isAd = v === 'ad' || (v === true && (S.cfg.ai || {}).enabled && S.cur.kind === 'group'); items.push({ icon: 'bot', label: isAd ? '不是广告（取消标记）' : '标为广告', fn: () => aiMark(m, !isAd) }); }
  if (!m.out && m.sender_id && S.cur.kind === 'group') items.push({ icon: 'ban', label: `屏蔽 ${m.sender || '此人'} 的消息`, fn: () => blockSender(m.sender_id, m.sender) });
  items.push({ icon: 'hash', label: `复制消息 ID（${m.id}）`, fn: () => navigator.clipboard.writeText(String(m.id)) });
  if (m.sender_id) items.push({ icon: 'user', label: `复制发送者 ID`, fn: () => navigator.clipboard.writeText(String(m.sender_id)) });
  if ((m.out || S.cur.kind === 'user') && !m.deleted) items.push({ icon: 'trash', label: '删除', danger: true, fn: () => delMsg(m) });
  showCtx(e.clientX, e.clientY, items);
}
async function translateMsg(m) {
  if (m.translated) { m.translated = null; return renderMsgs(); }
  const t = await tryCall('translate', m.text); if (t) { m.translated = t; renderMsgs(); }
}
async function download(id) { toast('开始下载', '保存在 下载/LiteGram 文件夹'); const p = await tryCall('download', S.cur.id, id); if (p) toast('下载完成', p.split(/[\\/]/).pop()); }
async function delMsg(m) {
  if (!confirm('删除这条消息？对方那边也会删除。')) return;
  if (await tryCall('delete', S.cur.id, [m.id], true)) { S.msgs = S.msgs.filter(x => x.id !== m.id); renderMsgs(); }
}
async function showHistory(m) {
  const h = await tryCall('edit_history', S.cur.id, m.id) || [];
  modalSmall(`<h2 style="font-size:17px">编辑历史</h2><p class="muted small" style="margin-top:4px">按时间从早到晚</p><div class="pick-list">${h.map(x => `<div class="hist-item"><small>${x.date ? new Date(x.date).toLocaleString() : ''}</small>${esc(x.text)}</div>`).join('')}<div class="hist-item" style="outline:1px solid var(--accent)"><small>当前</small>${esc(m.text)}</div></div>`);
}
function forwardPicker(m) {
  const list = S.dialogs.filter(d => !d.archived && d.kind !== 'channel').slice(0, 300);
  modalSmall(`<h2 style="font-size:17px">转发到…</h2><input id="fp-q" placeholder="搜索" style="margin-top:12px"><label class="switch-line" style="margin-top:10px;font-size:13px"><span>隐藏原作者（无引用转发）</span><input type="checkbox" id="fp-hide" class="switch"></label><div class="pick-list" id="fp-list"></div>`);
  const draw = () => { const q = $('#fp-q').value.toLowerCase(); $('#fp-list').innerHTML = list.filter(d => d.title.toLowerCase().includes(q)).map(dialogHTML).join(''); observeAvatars($('#fp-list')); };
  draw(); $('#fp-q').oninput = draw; $('#fp-q').focus();
  $('#fp-list').onclick = async e => { const d = e.target.closest('.dlg'); if (!d) return; closeModal(); if (await tryCall('forward', S.cur.id, [m.id], Number(d.dataset.id), $('#fp-hide')?.checked)) toast('已转发'); };
}
// Pick block words from a message: selection, links, @names, #tags, 【…】 phrases, first line
function ruleCandidates(m, sel) {
  const t = (m.text || '') + ' ' + ((m.buttons || []).flat().map(b => b.text + ' ' + (b.url || '')).join(' '));
  const c = [];
  const add = x => { x = (x || '').trim(); if (x && x.length >= 2 && x.length <= 40 && !c.includes(x)) c.push(x); };
  if (sel) add(sel);
  (t.match(/t\.me\/[\w+/-]+/gi) || []).forEach(add);
  (t.match(/@[a-zA-Z][\w]{3,31}/g) || []).forEach(add);
  (t.match(/#[\p{L}\w]+/gu) || []).forEach(add);
  (t.match(/【([^】]{2,20})】/g) || []).forEach(x => add(x.slice(1, -1)));
  (t.match(/https?:\/\/([^\s/]+)/g) || []).forEach(x => add(x.replace(/^https?:\/\//, '')));
  add((m.text || '').split('\n').map(x => x.trim()).find(Boolean)?.slice(0, 20));
  if (m.fwd) add(m.fwd);
  return c.slice(0, 12);
}
function ruleDialog(m, sel, ctx) {
  ctx = ctx || { chatId: S.cur.id, chatTitle: S.cur.title, allowSender: S.cur.kind === 'group', after: () => renderMsgs() };
  const cands = ruleCandidates(m, sel);
  modalSmall(`<h2 style="font-size:17px">添加屏蔽词</h2><p class="muted small" style="margin-top:4px">勾选或自己输入，消息里只要出现就会被屏蔽</p>
    <div id="rd-cands" style="margin-top:12px">${cands.map((x, i) => `<label class="chip rd-chip" style="cursor:pointer"><input type="checkbox" data-rc="${i}" ${i === 0 && sel ? 'checked' : ''}> ${esc(x)}</label>`).join('') || '<span class="muted small">没找到明显的关键词，直接在下面输入</span>'}</div>
    <label style="margin-top:12px">自定义（多个用空格或逗号隔开）<input id="rd-custom" placeholder="例如：广告 推广 t.me/xxx"></label>
    <div class="row2" style="grid-template-columns:1fr 1fr;margin:12px 0 0">
      <label>处理方式<select id="rd-action"><option value="hide">直接隐藏</option><option value="collapse">折叠成一行</option></select></label>
      <label>生效范围<select id="rd-scope"><option value="all">所有群和频道</option><option value="chat">只在「${esc((ctx.chatTitle || '').slice(0, 10))}」</option></select></label>
    </div>
    ${m.sender_id && !m.out && ctx.allowSender ? `<label class="switch-line" style="margin-top:12px;font-size:13px"><span>同时屏蔽发送者「${esc(m.sender || '')}」</span><input type="checkbox" id="rd-sender" class="switch"></label>` : ''}
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px"><button class="btn ghost" onclick="closeModal()">取消</button><button class="btn primary" id="rd-ok">屏蔽</button></div>`);
  $('#rd-ok').onclick = async () => {
    const picked = $$('[data-rc]').filter(x => x.checked).map(x => cands[+x.dataset.rc]);
    const custom = $('#rd-custom').value.split(/[\s,，、]+/).map(x => x.trim()).filter(Boolean);
    const words = [...new Set([...picked, ...custom])];
    const blockSender = $('#rd-sender')?.checked;
    if (!words.length && !blockSender) return toast('还没选屏蔽词');
    const action = $('#rd-action').value, chat = $('#rd-scope').value === 'chat' ? ctx.chatId : null;
    for (const w of words) if (!S.cfg.filters.rules.some(r => r.pattern === w && (r.chat || null) === chat)) S.cfg.filters.rules.push({ pattern: w, regex: false, action, ...(chat ? { chat, chat_title: ctx.chatTitle } : {}) });
    if (blockSender && !S.cfg.filters.blocked_senders.some(b => b.id === m.sender_id)) S.cfg.filters.blocked_senders.push({ id: m.sender_id, name: m.sender });
    S.cfg.filters.enabled = true;
    await tryCall('save_config', { filters: S.cfg.filters }); closeModal(); ctx.after();
    toast('已屏蔽', words.join('、') + (blockSender ? (words.length ? '，' : '') + '以及 ' + m.sender : ''));
  };
}
async function addRule(p) { S.cfg.filters.rules.push({ pattern: p, regex: false, action: 'collapse' }); await call('save_config', { filters: S.cfg.filters }); renderMsgs(); toast('已加入过滤词', p); }
async function blockSender(id, name) {
  if (!S.cfg.filters.blocked_senders.some(b => b.id === id)) S.cfg.filters.blocked_senders.push({ id, name });
  await call('save_config', { filters: S.cfg.filters }); renderMsgs(); toast('已屏蔽', `${name} 的消息不再显示，可在设置里解除`);
}

// ---------- info panel ----------
async function toggleInfo() {
  const p = $('#info-panel'); if (!p.classList.contains('hidden') && !p.classList.contains('cmt-panel')) return p.classList.add('hidden');
  const d = S.cur; p.classList.remove('hidden'); p.classList.remove('cmt-panel'); document.body.classList.remove('cmt-open');
  p.innerHTML = `<button class="icon-btn close-x" id="ip-close" style="position:sticky;float:right;top:0">${ICON.x}</button><div class="ip-top">${avatarHTML(d.id, d.title, 'lg', d.has_photo)}<h3>${esc(d.title)}</h3><p class="muted small" id="ip-sub"></p></div><div class="kv" id="ip-kv"><div class="skeleton" style="height:120px;border-radius:12px"></div></div>`;
  observeAvatars(p); $('#ip-close').onclick = () => p.classList.add('hidden');
  const i = await tryCall('chat_info', d.id); if (!i || S.cur !== d) return;
  $('#ip-sub').textContent = d.kind === 'user' ? lastSeen(i.status) : i.members ? `${i.members.toLocaleString()} ${d.kind === 'channel' ? '订阅者' : '成员'}` : '';
  const rows = [];
  if (i.about) rows.push(['info', i.about, '简介']);
  if (i.username) rows.push(['user', '@' + i.username, '用户名（点击复制链接）', 'https://t.me/' + i.username]);
  if (i.phone) rows.push(['user', '+' + i.phone, '手机号']);
  rows.push(['hash', String(i.id), '聊天 ID（点击复制）']);
  if (i.raw_id !== i.id) rows.push(['hash', String(i.raw_id), '原始 ID']);
  $('#ip-kv').innerHTML = rows.map(r => `<div class="kv-row" data-copy="${esc(r[3] || r[1])}">${ICON[r[0]]}<div><b>${linkify(r[1])}</b><small>${r[2]}</small></div></div>`).join('') +
    `<div class="kv-row" id="ip-mute">${d.muted ? ICON.bellOff : ICON.bell}<div><b>${d.muted ? '已静音' : '通知开启'}</b><small>点击切换</small></div></div>` +
    (S.cfg.ghost.no_read ? `<div class="kv-row" id="ip-read">${ICON.check}<div><b>手动标为已读</b><small>幽灵模式下不会自动发已读</small></div></div>` : '');
  $$('[data-copy]', p).forEach(el => el.onclick = e => { if (e.target.closest('a')) return; navigator.clipboard.writeText(el.dataset.copy); toast('已复制', el.dataset.copy); });
  $('#ip-mute').onclick = () => $('#btn-mute').click();
  if ($('#ip-read')) $('#ip-read').onclick = async () => { if (await tryCall('force_read', d.id)) { d.unread = 0; renderDialogs(); toast('已标为已读'); } };
}

// ---------- modal / settings ----------
function closeModal() { $('#modal').classList.add('hidden'); $('#modal-card').className = 'modal-card'; }
function modalSmall(html) { const c = $('#modal-card'); c.className = 'modal-card small'; c.innerHTML = `<button class="icon-btn close-x" onclick="closeModal()">${ICON.x}</button>` + html; $('#modal').classList.remove('hidden'); }
const SET_TABS = [['filter', 'filter', '消息过滤'], ['ai', 'bot', 'AI 识别广告'], ['auto', 'clock', '自动签到'], ['privacy', 'ban', '防骚扰与隐私'], ['ghost', 'ghost', '幽灵模式'], ['shield', 'shield', '防撤回'], ['look', 'palette', '外观'], ['net', 'wifi', '网络与翻译'], ['data', 'database', '存储与账号']];
let setTab = 'filter', draft = null;
function openSettings(tab) {
  draft = JSON.parse(JSON.stringify(S.cfg)); setTab = tab || setTab;
  const c = $('#modal-card'); c.className = 'modal-card';
  c.innerHTML = `<nav class="set-nav"><h3>设置</h3>${SET_TABS.map(([k, ic, n]) => `<button data-st="${k}" class="${k === setTab ? 'on' : ''}">${ICON[ic]}${n}</button>`).join('')}</nav><div class="set-body" id="set-body"></div>`;
  $('#modal').classList.remove('hidden'); drawSet();
  $('.set-nav', c).onclick = e => { const b = e.target.closest('[data-st]'); if (!b) return; setTab = b.dataset.st; $$('.set-nav button', c).forEach(x => x.classList.toggle('on', x === b)); drawSet(); };
}
const opt = (id, title, desc, on) => `<div class="opt"><div class="ot"><b>${title}</b><small>${desc}</small></div><input type="checkbox" class="switch" id="${id}" ${on ? 'checked' : ''}></div>`;
function drawSet() {
  const b = $('#set-body'), f = draft.filters, g = draft.ghost; let h = '';
  if (setTab === 'filter') {
    h = `<h2>消息过滤</h2><p class="desc">频道里的「广告」赞助消息永远不会出现（客户端根本不请求）。这里再按关键词或正则屏蔽群聊/频道里的消息：<b>隐藏</b>直接看不见，<b>折叠</b>留一行可点开。私聊不过滤。右键选中文字也能一键加词。</p>
    <div class="card">${opt('s-f-on', '启用关键词过滤', '关掉后所有消息照常显示', f.enabled)}${opt('s-f-blk', '隐藏已屏蔽的人', '被你屏蔽的人在群里发的消息完全不显示', f.hide_blocked)}</div>
    <div class="card" id="rules">${f.rules.map((r, i) => `<div class="rule"><input type="text" class="pat" data-r="${i}" value="${esc(r.pattern)}" placeholder="关键词"><label class="rx"><input type="checkbox" data-rx="${i}" ${r.regex ? 'checked' : ''}>正则</label><select data-ra="${i}"><option value="collapse" ${r.action === 'collapse' ? 'selected' : ''}>折叠</option><option value="hide" ${r.action === 'hide' ? 'selected' : ''}>隐藏</option></select>${r.chat ? `<span class="chip" style="margin:0;font-size:11.5px" title="只在这个聊天生效">${esc((r.chat_title || '某聊天').slice(0, 8))}</span>` : ''}<button class="icon-btn small" data-rd="${i}">${ICON.trash}</button></div>`).join('') || '<p class="muted small" style="padding:12px 0">还没有过滤词</p>'}</div>
    <button class="btn small" id="add-rule">${'＋'} 添加过滤词</button>
    <h2 style="margin-top:24px;font-size:15px">已屏蔽的人</h2><p class="desc" style="margin-bottom:8px">在群里右键某人的消息 →「屏蔽」即可加入。</p>
    <div>${f.blocked_senders.map((x, i) => `<span class="chip">${esc(x.name || x.id)}<button data-ub="${i}">${ICON.x}</button></span>`).join('') || '<span class="muted small">无</span>'}</div>
    <h2 style="margin-top:24px;font-size:15px">白名单</h2><p class="desc" style="margin-bottom:8px">白名单里的聊天、人、词永远不会被过滤（关键词、AI、学习标记、评论区规则都不管）。聊天列表右键聊天、群里右键某人的消息都能加入。</p>
    <div class="wl-sec"><b>聊天</b><div>${(f.whitelist?.chats || []).map((x, i) => `<span class="chip">${esc(x.title || x.id)}<button data-uwc="${i}">${ICON.x}</button></span>`).join('') || '<span class="muted small">无</span>'}</div></div>
    <div class="wl-sec"><b>人</b><div>${(f.whitelist?.senders || []).map((x, i) => `<span class="chip">${esc(x.name || x.id)}<button data-uws="${i}">${ICON.x}</button></span>`).join('') || '<span class="muted small">无</span>'}</div></div>
    <div class="wl-sec"><b>词</b><div style="flex:1"><input id="s-wl-words" value="${esc((f.whitelist?.words || []).join(' '))}" placeholder="含有这些词的消息不过滤，空格隔开，例如：官方 公告" style="width:100%"></div></div>`;
  } else if (setTab === 'privacy') {
    h = `<h2>防骚扰与隐私</h2><p class="desc">这些是你 Telegram 账号的设置，改了手机上也生效。推荐：陌生人不能拉你进群、隐藏手机号、陌生人私信自动归档静音。</p>
    <div class="card" id="priv-box"><div class="skeleton" style="height:180px;border-radius:10px;margin:10px 0"></div></div>
    <div class="card">${opt('s-feed-muted', '频道动态里包含已静音的频道', '默认不显示静音频道的更新', S.cfg.feed_include_muted)}${opt('s-shot', '防截屏', '截图、录屏、共享屏幕时这个窗口显示为黑块（Win10 2004 以上）', S.cfg.screen_privacy)}</div>
    <p class="muted small">本客户端只在你点开时加载图片缩略图，文件从不自动下载，不怕木马自动下载。</p>`;
  } else if (setTab === 'auto') {
    const L = S.cfg.autoclick || [];
    h = `<h2>自动签到</h2><p class="desc">每天到点自动点机器人的按钮（签到、领取之类）。在机器人消息的按钮上点右键 →「每天自动点…」就能添加。LiteGram 需要开着（托盘里也行）。</p>
    <div class="card">${L.map((t, i) => `<div class="ac-row"><div style="flex:1;min-width:0"><b>${esc(t.title || t.chat)}</b> · 点「${esc(t.button)}」<div class="muted small">${t.at ? `${t.at} ${t.ok ? '✅' : '❌'} ${esc((t.result || '').slice(0, 60))}` : '还没执行过'}</div></div>
      <input type="time" data-act="${i}" value="${esc(t.time || '09:00')}" style="width:92px"><label class="switch-line" style="margin:0"><input type="checkbox" class="switch" data-aon="${i}" ${t.off ? '' : 'checked'}></label>
      <button class="btn small" data-arun="${i}">现在签</button><button class="icon-btn small" data-adel="${i}" title="删除">${ICON.x}</button></div>`).join('') || '<p class="muted small" style="padding:16px">还没有。去机器人对话里，右键「签到」按钮添加。</p>'}</div>
    <div class="card">${opt('s-ac-notify', '签到后弹通知告诉我结果', '', S.cfg.autoclick_notify !== false)}</div>`;
  } else if (setTab === 'ai') {
    const a = { enabled: false, provider: 'jev', base_url: 'https://api.typesafe.ai/v1/systemone', model: 'jev-latest', api_key: '', use_proxy: true, action: 'collapse', in_feed: true, threshold: 0.7, ...(draft.ai || {}) };
    h = `<h2>AI 识别广告</h2><p class="desc">关键词抓不住的软广、引流、喊单交给 AI 判断。默认用 TypeSafe 的 Jev：专门做「是/否」判断的模型，一次请求判断几十条、约 0.1 秒，每百万字符只要几分钱；也能换成 DeepSeek 或 OpenAI。只判断群聊和频道评论区（频道自己发的帖子不判断），私聊不发送；每条只判断一次，结果存在本机。</p>
    <div class="card">${opt('s-ai-on', '启用 AI 识别广告', '打开聊天和频道动态时，自动判断新消息', a.enabled)}</div>
    <div class="card" style="padding:14px;display:flex;flex-direction:column;gap:12px">
      <div class="row2" style="margin:0;grid-template-columns:1fr 1fr"><label>服务商<select id="s-ai-prov"><option value="jev" ${a.provider === 'jev' ? 'selected' : ''}>TypeSafe Jev（推荐：快、便宜，走代理）</option><option value="deepseek" ${a.provider === 'deepseek' ? 'selected' : ''}>DeepSeek（国内直连）</option><option value="openai" ${a.provider === 'openai' ? 'selected' : ''}>OpenAI（走代理）</option><option value="custom" ${a.provider === 'custom' ? 'selected' : ''}>自定义（兼容 OpenAI 接口）</option></select></label>
      <label>判定为广告后<select id="s-ai-act"><option value="collapse" ${a.action === 'collapse' ? 'selected' : ''}>折叠成一行</option><option value="hide" ${a.action === 'hide' ? 'selected' : ''}>直接隐藏</option></select></label></div>
      <label>API Key<input id="s-ai-key" type="password" value="${esc(a.api_key)}" placeholder="sk-..."></label>
      <div class="row2" style="margin:0"><label>模型<input id="s-ai-model" value="${esc(a.model)}"></label><label>接口地址<input id="s-ai-url" value="${esc(a.base_url)}"></label></div>
      <label>判定阈值（Jev 返回广告概率，高于这个才算广告）<select id="s-ai-thr">${[['0.5', '0.5 宽松，多抓'], ['0.7', '0.7 推荐'], ['0.85', '0.85 严格，少误杀']].map(([k, n]) => `<option value="${k}" ${String(a.threshold || 0.7) === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label class="switch-line" style="font-size:13px"><span>请求走上面「网络」里的代理</span><input type="checkbox" id="s-ai-px" class="switch" ${a.use_proxy ? 'checked' : ''}></label>
      <div><button class="btn small" id="s-ai-test">测试连接</button> <span class="muted small" id="s-ai-msg"></span></div>
    </div>
    <div class="card" style="padding:14px"><b style="font-size:14px">从你的标记里学习</b><p class="muted small" style="margin-top:3px">右键「标为广告」的消息会被记住：以后和它相似的消息（文字相近，或带同一个 @账号、链接）自动折叠，不用 AI 也生效，频道里也管用；开了 AI 时这些例子也会一起发给模型参考。标成「不是广告」的同理。</p>
      <div id="learn-list" class="learn-list"></div></div>
    <p class="muted small">判错了可以右键消息 →「不是广告（取消标记）」。</p>`;
  } else if (setTab === 'ghost') {
    h = `<h2>幽灵模式</h2><p class="desc">看消息不留痕迹。注意：发消息、回复等主动操作仍会让你上线，这是服务器端限制。Telegram 条款不鼓励这类功能，自用即可。</p>
    <div class="card">${opt('s-g-read', '不发送已读回执', '打开聊天后对方仍显示未读，可在聊天信息里手动标已读', g.no_read)}${opt('s-g-type', '不发送「正在输入」', '打字时对方看不到输入状态', g.no_typing)}${opt('s-g-off', '保持离线', '每 20 秒向服务器报告离线，别人看你一直是“最近上线”', g.offline)}</div>`;
  } else if (setTab === 'shield') {
    h = `<h2>防撤回与编辑历史</h2><p class="desc">把收到的消息存到本机数据库。对方撤回后，消息仍然显示，并标红「已撤回」；对方改过的消息会显示「已编辑×N」，点一下看每个历史版本。只对开启后收到/加载过的消息有效。</p>
    <div class="card">${opt('s-ar', '启用防撤回 + 编辑历史', '数据只存在本机，不上传', draft.antirecall)}</div>`;
  } else if (setTab === 'look') {
    const ACC = ['#3b82f6', '#8b5cf6', '#10b981', '#f43f5e', '#f59e0b', '#0ea5e9', '#64748b'];
    h = `<h2>外观</h2><p class="desc">深浅色和主题色。</p>
    <div class="card">${opt('s-dark', '深色模式', '左下角的月亮按钮也能切', draft.theme === 'dark')}${opt('s-notify', '新消息桌面通知', '窗口不在前台时弹 Windows 通知；静音设置和手机同步', draft.notify)}${opt('s-notify-at', '静音的聊天里 @我 / 回复我 仍然提醒', '和官方客户端一样；关掉后静音聊天完全不弹', draft.notify_mentions !== false)}${opt('s-secs', '消息时间显示到秒', '鼠标停在时间上还能看到消息 ID 和完整日期', draft.time_seconds)}${opt('s-hideall', '隐藏「全部」分组', '有自建分组时，竖栏里不显示「全部」', draft.hide_all_folder)}</div>
    <div class="card" style="padding:14px"><label>分组显示方式<select id="s-flayout">${[['auto', '自动（分组多时放左侧竖栏）'], ['rail', '左侧竖栏（像官方桌面版）'], ['top', '顶部标签（可滚轮左右滑）']].map(([k, n]) => `<option value="${k}" ${(draft.folder_layout || 'auto') === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div>
    <h2 style="font-size:15px;margin:18px 0 10px">主题色</h2><div class="swatches">${ACC.map(c => `<div class="sw ${draft.accent === c ? 'on' : ''}" data-acc="${c}" style="background:${c}"></div>`).join('')}</div>`;
  } else if (setTab === 'net') {
    const p = draft.proxy;
    h = `<h2>网络与翻译</h2><p class="desc">国内需要代理才能连上 Telegram。改了代理会自动重连。</p>
    <div class="card">${opt('s-px-on', '使用代理', 'Clash 一般是 HTTP 127.0.0.1:7890', p.enabled)}<div class="row3" style="padding-bottom:14px"><label>类型<select id="s-px-type"><option value="http" ${p.type === 'http' ? 'selected' : ''}>HTTP</option><option value="socks5" ${p.type === 'socks5' ? 'selected' : ''}>SOCKS5</option></select></label><label>地址<input id="s-px-host" value="${esc(p.host)}"></label><label>端口<input id="s-px-port" value="${esc(p.port)}"></label></div>
    <div class="row2" style="margin-top:0;padding-bottom:14px"><label>用户名（可空）<input id="s-px-user" value="${esc(p.user)}"></label><label>密码（可空）<input id="s-px-pass" type="password" value="${esc(p.password)}"></label></div></div>
    <div class="card" style="padding:14px"><label>翻译成<select id="s-tl">${[['zh-CN', '简体中文'], ['zh-TW', '繁体中文'], ['en', 'English'], ['ja', '日本語'], ['ru', 'Русский']].map(([k, n]) => `<option value="${k}" ${draft.translate_to === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label><p class="muted small" style="margin-top:8px">右键消息 →「翻译」，走上面的代理。</p></div>`;
  } else if (setTab === 'data') {
    h = `<h2>存储与账号</h2><p class="desc">登录信息、配置和防撤回数据库都在本机。</p>
    <div class="card" style="padding:14px"><label>下载加速（大文件同时下载几块）<select id="s-boost">${[[1, '关闭'], [4, '4 路'], [8, '8 路（推荐）'], [16, '16 路（网络好时更快）']].map(([k, n]) => `<option value="${k}" ${Number(S.cfg.dl_boost || 1) === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label><p class="muted small" style="margin-top:6px">8MB 以上的文件生效，借鉴 64Gram 的加速下载</p></div>
    <div class="card" style="padding:14px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn small" id="s-open-dir">打开数据文件夹</button><button class="btn small" id="s-clear">清理图片/头像缓存</button><button class="btn small" id="s-readall">全部聊天标为已读</button><button class="btn small" id="s-copylog">复制诊断日志</button></div>
    <div class="card" style="padding:14px;display:flex;align-items:center;gap:12px"><div style="flex:1"><b style="font-size:14px">设为默认 Telegram 客户端</b><p class="muted small" style="margin-top:3px">网页上的「在 Telegram 中打开」、tg:// 链接都用 LiteGram 打开${S.cfg.tg_default ? '（已设置）' : ''}</p></div><button class="btn small primary" id="s-tgdef">${S.cfg.tg_default ? '重新设置' : '设为默认'}</button></div>
    <div class="card" style="padding:14px"><b>${esc(S.me?.name || '')}</b><p class="muted small">${S.me?.username ? '@' + esc(S.me.username) + ' · ' : ''}ID ${S.me?.id || ''}</p><button class="btn small danger" id="s-logout" style="margin-top:10px">退出登录</button></div>
    <div class="card"><div class="opt"><div class="ot"><b>LiteGram v${esc(S.ver || '')}</b><small id="upd-status">基于 Telethon · 界面 WebView2</small></div><button class="btn small primary" id="s-check-upd">检查更新</button></div>
    <div class="opt"><div class="ot"><b>自动检查更新</b><small>启动时和每 6 小时检查一次</small></div><input type="checkbox" class="switch" id="s-auto-upd" ${S.cfg.auto_update !== false ? 'checked' : ''}></div>
    <div class="opt"><div class="ot"><b>自动下载并安装</b><small>后台悄悄下载，退出时自动装好；关掉则每次弹窗问你</small></div><input type="checkbox" class="switch" id="s-auto-ins" ${S.cfg.auto_install !== false ? 'checked' : ''}></div>
    <div class="opt"><div class="ot"><b>关闭窗口时最小化到托盘</b><small>右下角托盘图标常驻（不显示红点，鼠标悬停可看未读数）；右键托盘图标可退出</small></div><input type="checkbox" class="switch" id="s-tray" ${S.cfg.close_to_tray !== false ? 'checked' : ''}></div></div>`;
  }
  const dirty = ['filter', 'ai', 'ghost', 'shield', 'look', 'net'].includes(setTab);
  b.innerHTML = `<button class="icon-btn close-x" id="set-close">${ICON.x}</button>` + h + (dirty ? `<div class="set-foot"><button class="btn ghost" id="set-cancel">取消</button><button class="btn primary" id="set-save">保存</button></div>` : '');
  bindSet(b);
  const quick = (id, key) => { const el = $('#' + id); if (el) el.onchange = async () => { S.cfg[key] = el.checked; draft[key] = el.checked; await tryCall('save_config', { [key]: el.checked }); }; };
  const td = $('#s-tgdef'); if (td) td.onclick = async () => { const r = await tryCall('register_tg', false); if (r) { S.cfg.tg_default = true; toast('已设为默认', r.cleared ? '网页里的 Telegram 链接会用 LiteGram 打开' : '在弹出的系统设置里把 tg 协议选成 LiteGram'); } };
  const bs = $('#s-boost'); if (bs) bs.onchange = async () => { S.cfg.dl_boost = Number(bs.value); await tryCall('save_config', { dl_boost: S.cfg.dl_boost }); toast('已保存', '下载加速 ' + (S.cfg.dl_boost > 1 ? S.cfg.dl_boost + ' 路' : '关闭')); };
  const sh = $('#s-shot'); if (sh) sh.onchange = async () => { S.cfg.screen_privacy = sh.checked; await tryCall('save_config', { screen_privacy: sh.checked }); await tryCall('set_screen_privacy', sh.checked); toast(sh.checked ? '已开启防截屏' : '已关闭防截屏'); };
  quick('s-auto-upd', 'auto_update'); quick('s-tray', 'close_to_tray'); quick('s-auto-ins', 'auto_install'); quick('s-feed-muted', 'feed_include_muted');
  if (setTab === 'privacy') loadPrivacy();
  if (setTab === 'auto') {
    const body = $('#set-body') || document;
    body.onchange = async e => {
      const t = e.target;
      if (t.dataset.act != null) { const l = await tryCall('autoclick_update', +t.dataset.act, { time: t.value }); if (l) S.cfg.autoclick = l; }
      if (t.dataset.aon != null) { const l = await tryCall('autoclick_update', +t.dataset.aon, { off: !t.checked }); if (l) S.cfg.autoclick = l; }
      if (t.id === 's-ac-notify') { S.cfg.autoclick_notify = t.checked; tryCall('save_config', { autoclick_notify: t.checked }); }
    };
    body.onclick = async e => {
      const run = e.target.closest('[data-arun]'), del = e.target.closest('[data-adel]');
      if (run) { run.disabled = true; run.textContent = '签到中…'; const r = await tryCall('autoclick_now', +run.dataset.arun); if (r) { S.cfg.autoclick = r.list; toast(r.ok ? '签到完成' : '签到失败', (r.text || '').slice(0, 120), r.ok ? '' : 'err'); } drawSet(); }
      if (del) { const l = await tryCall('autoclick_remove', +del.dataset.adel); if (l) { S.cfg.autoclick = l; drawSet(); } }
    };
  }
  if (setTab === 'ai') {
    const renderLearn = () => { const box = $('#learn-list'); if (!box) return; const all = [...LEARN.ads.map(e => [e, 1]), ...LEARN.oks.map(e => [e, 0])]; box.innerHTML = all.length ? all.reverse().slice(0, 60).map(([e, ad]) => `<div class="learn-row"><span class="tag ${ad ? 'bad' : 'good'}">${ad ? '广告' : '不是'}</span><span class="lt">${esc(e.t.slice(0, 90))}</span><button class="icon-btn small" data-forget="${esc(e.t)}" title="忘掉这条">${ICON.x}</button></div>`).join('') : '<p class="muted small" style="margin-top:8px">还没有标记过</p>'; };
    renderLearn();
    $('#learn-list').onclick = async e => { const b = e.target.closest('[data-forget]'); if (!b) return; await tryCall('ai_forget_example', b.dataset.forget); await loadLearn(); renderLearn(); };
    $('#s-ai-prov').onchange = e => { const p = AI_PRESETS[e.target.value]; if (p[0]) { $('#s-ai-url').value = p[0]; $('#s-ai-model').value = p[1]; $('#s-ai-px').checked = p[2]; } };
    $('#s-ai-test').onclick = async () => {
      readSet(); const msg = $('#s-ai-msg'); msg.textContent = '测试中…';
      await tryCall('save_config', { ai: draft.ai }); S.cfg.ai = draft.ai;
      const r = await API.ai_test(); msg.textContent = r && r.ok ? '✅ 连接正常，能认出广告' : '❌ ' + (r ? r.error.replace(/^\w+: /, '') : '');
    };
  }
}
const PRIV_ROWS = [
  ['invites', '谁能拉我进群', '设为「联系人」后，陌生人拉群需要你同意', ['everybody', 'contacts']],
  ['phone', '谁能看到我的手机号', '', ['everybody', 'contacts', 'nobody']],
  ['find_by_phone', '谁能通过手机号找到我', '设为「联系人」可以防止通讯录里的人知道你在用电报', ['everybody', 'contacts']],
  ['calls', '谁能给我打电话', '', ['everybody', 'contacts', 'nobody']],
  ['last_seen', '谁能看到我的上线时间', '', ['everybody', 'contacts', 'nobody']],
  ['photo', '谁能看到我的头像', '', ['everybody', 'contacts', 'nobody']],
  ['forwards', '转发我的消息时谁能看到来源', '', ['everybody', 'contacts', 'nobody']],
];
const PRIV_NAME = { everybody: '所有人', contacts: '我的联系人', nobody: '没有人' };
async function loadPrivacy() {
  const p = await tryCall('get_privacy'); const box = $('#priv-box'); if (!p || !box) return;
  box.innerHTML = `<div class="opt"><div class="ot"><b>陌生人私信自动归档并静音</b><small>非联系人第一次私聊你时，直接进归档、不弹通知</small></div><input type="checkbox" class="switch" id="pv-arch" ${p.archive_strangers ? 'checked' : ''}></div>` +
    PRIV_ROWS.map(([k, t, d, vals]) => `<div class="opt"><div class="ot"><b>${t}</b>${d ? `<small>${d}</small>` : ''}</div><select data-pv="${k}" style="width:auto">${vals.map(v => `<option value="${v}" ${p[k] === v ? 'selected' : ''}>${PRIV_NAME[v]}</option>`).join('')}</select></div>`).join('');
  $('#pv-arch').onchange = async e => {
    const r = await API.set_privacy('archive_strangers', e.target.checked);
    if (r && r.ok) return toast('已保存', '陌生人私信' + (e.target.checked ? '会自动归档' : '正常显示'));
    e.target.checked = !e.target.checked; toast('开不了这个', r ? r.error.replace(/^\w+: /, '') : '', 'err');
  };
  $$('[data-pv]', box).forEach(sel => sel.onchange = async () => { if (await tryCall('set_privacy', sel.dataset.pv, sel.value)) toast('已保存', PRIV_ROWS.find(r => r[0] === sel.dataset.pv)[1] + '：' + PRIV_NAME[sel.value]); });
}
function readSet() {
  const v = id => $('#' + id), f = draft.filters;
  if (setTab === 'filter') {
    f.enabled = v('s-f-on').checked; f.hide_blocked = v('s-f-blk').checked;
    f.whitelist = f.whitelist || { chats: [], senders: [], words: [] }; f.whitelist.words = v('s-wl-words').value.split(/[\s,，]+/).map(x => x.trim()).filter(Boolean);
    $$('[data-r]').forEach(el => f.rules[el.dataset.r].pattern = el.value.trim());
    $$('[data-rx]').forEach(el => f.rules[el.dataset.rx].regex = el.checked);
    $$('[data-ra]').forEach(el => f.rules[el.dataset.ra].action = el.value);
  } else if (setTab === 'ai') draft.ai = { enabled: v('s-ai-on').checked, provider: v('s-ai-prov').value, action: v('s-ai-act').value, api_key: v('s-ai-key').value.trim(), model: v('s-ai-model').value.trim(), base_url: v('s-ai-url').value.trim(), use_proxy: v('s-ai-px').checked, threshold: Number(v('s-ai-thr').value) };
  else if (setTab === 'ghost') draft.ghost = { no_read: v('s-g-read').checked, no_typing: v('s-g-type').checked, offline: v('s-g-off').checked };
  else if (setTab === 'shield') draft.antirecall = v('s-ar').checked;
  else if (setTab === 'look') { draft.theme = v('s-dark').checked ? 'dark' : 'light'; draft.notify = v('s-notify').checked; draft.notify_mentions = v('s-notify-at').checked; draft.time_seconds = v('s-secs').checked; draft.hide_all_folder = v('s-hideall').checked; draft.folder_layout = v('s-flayout').value; }
  else if (setTab === 'net') { draft.proxy = { enabled: v('s-px-on').checked, type: v('s-px-type').value, host: v('s-px-host').value.trim(), port: Number(v('s-px-port').value) || 0, user: v('s-px-user').value, password: v('s-px-pass').value }; draft.translate_to = v('s-tl').value; }
}
function bindSet(b) {
  b.onclick = async e => {
    const t = e.target.closest('button,[data-acc]'); if (!t) return;
    if (t.id === 'set-close' || t.id === 'set-cancel') return closeModal();
    if (t.id === 'add-rule') { readSet(); draft.filters.rules.push({ pattern: '', regex: false, action: 'collapse' }); drawSet(); $$('[data-r]').pop()?.focus(); return; }
    if (t.dataset.rd != null) { readSet(); draft.filters.rules.splice(+t.dataset.rd, 1); return drawSet(); }
    if (t.dataset.ub != null) { readSet(); draft.filters.blocked_senders.splice(+t.dataset.ub, 1); return drawSet(); }
    if (t.dataset.uwc != null) { readSet(); draft.filters.whitelist.chats.splice(+t.dataset.uwc, 1); return drawSet(); }
    if (t.dataset.uws != null) { readSet(); draft.filters.whitelist.senders.splice(+t.dataset.uws, 1); return drawSet(); }
    if (t.dataset.acc) { draft.accent = t.dataset.acc; $$('.sw').forEach(s => s.classList.toggle('on', s === t)); return; }
    if (t.id === 's-open-dir') return tryCall('open_data_dir');
    if (t.id === 's-clear') { const n = await tryCall('clear_cache'); S.avatars.clear(); S.media.clear(); return toast('已清理', `${n} 个缓存文件`); }
    if (t.id === 's-readall') return readAll();
    if (t.id === 's-copylog') { const l = await tryCall('read_log', 300); if (l !== undefined) { await navigator.clipboard.writeText(l || '(日志为空)'); toast('已复制诊断日志', '直接粘贴发给 Hark 即可'); } return; }
    if (t.id === 's-check-upd') return checkUpdate(true);
    if (t.id === 's-logout') { if (confirm('确定退出登录？')) { await tryCall('logout'); location.reload(); } return; }
    if (t.id === 'set-save') {
      readSet(); draft.filters.rules = draft.filters.rules.filter(r => r.pattern);
      for (const r of draft.filters.rules) if (r.regex) try { new RegExp(r.pattern) } catch { return toast('正则写错了', r.pattern, 'err'); }
      const r = await tryCall('save_config', draft); if (!r) return;
      S.cfg = draft; applyTheme(); closeModal(); toast('已保存'); renderFolders(); AI.asked.clear();
      if (r.reconnect) { toast('正在用新代理重连…'); const c = await tryCall('connect'); if (c && c.authorized) loadDialogs(); }
      if (S.cur) renderMsgs();
    }
  };
}
async function readAll() { toast('正在把所有聊天标为已读…'); const n = await tryCall('read_all'); if (n !== undefined) { S.dialogs.forEach(d => { d.unread = 0; d.mentions = 0; }); renderDialogs(); renderFolders(); toast('完成', `${n} 个聊天已读`); } }

// ---------- self update ----------
let prefetching = false;
async function autoUpdate() {
  if (S.cfg.auto_update === false || prefetching || S.updReady) return;
  let r; try { r = await call('check_update'); } catch { return; }
  if (!r.has_update || S.cfg.skip_version === r.latest) return;
  if (S.cfg.auto_install !== false && r.url) {
    prefetching = true;
    try { await call('prefetch_update', r.url, r.latest); } catch (e) { prefetching = false; checkUpdate(false); }
  } else checkUpdate(false);
}
function showUpdBanner(v) {
  S.updReady = v; let b = $('#upd-banner');
  if (!b) { b = document.createElement('div'); b.id = 'upd-banner'; b.className = 'upd-banner'; $('#folders').after(b); }
  b.innerHTML = `<b>v${esc(v)} 已下载，退出时自动安装</b><button id="upd-now">立即重启</button>`;
  $('#upd-now').onclick = async () => { $('#upd-now').textContent = '正在重启…'; await tryCall('restart_to_update'); };
}
async function checkUpdate(manual) {
  let r;
  try { r = await call('check_update'); } catch (e) { if (manual) toast('检查更新失败', e.message, 'err'); return; }
  const st = $('#upd-status');
  if (!r.has_update) { if (st) st.textContent = '已是最新版本'; if (manual) toast('已是最新版本', 'v' + r.current); return; }
  if (!manual && S.cfg.skip_version === r.latest) return;
  modalSmall(`<h2 style="font-size:17px">发现新版本 v${esc(r.latest)}</h2><p class="muted small" style="margin-top:4px">当前 v${esc(r.current)} · ${fmtSize(r.size)}</p>
    <div class="hist-item" style="max-height:220px;overflow:auto">${esc(r.notes || '修复与改进')}</div>
    <div id="upd-bar-wrap" class="hidden" style="margin-top:14px;background:var(--hover);border-radius:6px;overflow:hidden;height:8px"><div id="upd-bar" class="upload" style="width:0;height:8px"></div></div>
    <p id="upd-msg" class="muted small" style="margin-top:6px"></p>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px"><button class="btn ghost" id="upd-skip">跳过此版本</button><button class="btn ghost" id="upd-later">以后再说</button><button class="btn primary" id="upd-go">立即更新</button></div>`);
  $('#upd-later').onclick = closeModal;
  $('#upd-skip').onclick = async () => { S.cfg.skip_version = r.latest; await tryCall('save_config', { skip_version: r.latest }); closeModal(); };
  $('#upd-go').onclick = async () => {
    $('#upd-go').disabled = true; $('#upd-skip').disabled = true; $('#upd-later').disabled = true;
    $('#upd-bar-wrap').classList.remove('hidden'); $('#upd-msg').textContent = '正在下载…';
    try { await call('do_update', r.url); $('#upd-msg').textContent = '下载完成，正在重启…'; }
    catch (e) { $('#upd-msg').textContent = '更新失败：' + e.message; $('#upd-go').disabled = false; $('#upd-later').disabled = false; }
  };
}

// ---------- live events ----------
window.onCore = ev => {
  const d = ev.data;
  switch (ev.type) {
    case 'qr_update': $('#qr-img').innerHTML = d.svg; break;
    case 'link': if (S.me) handleLink(d); break;
    case 'qr_done': S.me = d.me; enterMain(); break;
    case 'qr_password': needPassword(); break;
    case 'qr_error': authErr('扫码登录出错：' + d.error); break;
    case 'new': {
      upsertDialog(d.chat, d.msg);
      S.typing.delete(d.chat);
      if (S.cur && S.cur.id === d.chat && S.hasNewer) { const dl = S.dialogs.find(x => x.id === d.chat); if (dl && !d.msg.out) { dl.unread = (dl.unread || 0) + 1; renderDialogs(); } }
      else if (S.cur && S.cur.id === d.chat && !S.msgs.some(x => x.id === d.msg.id)) {
        const nb = nearBottom(); const prev = S.msgs[S.msgs.length - 1]; S.msgs.push(d.msg);
        if (!appendMsgFast(d.msg, prev, nb)) renderMsgs(nb);
        if (!nb && !d.msg.out) { S.unseen++; $('#tb-count').textContent = S.unseen; }
        if (document.hasFocus() && !d.msg.out && nb) API.mark_read(d.chat).then(r => { if (r && r.ok && r.data !== 'ghost') { const dl = S.dialogs.find(x => x.id === d.chat); if (dl) { dl.unread = 0; renderDialogs(); } } });
        renderHead();
      }
      break;
    }
    case 'edit':
      if (S.cur && S.cur.id === d.chat) { const i = S.msgs.findIndex(x => x.id === d.msg.id); if (i >= 0) { S.msgs[i] = { ...S.msgs[i], ...d.msg }; renderMsgs(); } }
      break;
    case 'deleted':
      if (S.cur) {
        let ch = false;
        for (const m of S.msgs) if (d.ids.includes(m.id) && (d.chat == null || d.chat === S.cur.id) && (d.chat != null || (d.items || []).some(([c, i]) => c === S.cur.id && i === m.id) || !d.keep)) { if (d.keep) m.deleted = true; else m._gone = true; ch = true; }
        if (ch) { S.msgs = S.msgs.filter(m => !m._gone); renderMsgs(); }
      }
      break;
    case 'typing': {
      S.typing.set(d.chat, Date.now()); clearTimeout(window['_ty' + d.chat]);
      window['_ty' + d.chat] = setTimeout(() => { S.typing.delete(d.chat); renderDialogs(); if (S.cur && S.cur.id === d.chat) renderHead(); }, 5000);
      renderDialogs(); if (S.cur && S.cur.id === d.chat) renderHead(); break;
    }
    case 'status': { const dl = S.dialogs.find(x => x.id === d.user); if (dl) { dl.online = d.online ? '在线' : 'last:' + new Date().toISOString(); if (S.cur === dl) renderHead(); } break; }
    case 'notify': {
      if (!S.cfg.notify) break;
      if (S.cfg.filters.enabled && compiledRules().some(r => r.re ? r.re.test(d.body) : d.body.toLowerCase().includes(r.p))) break;
      if (!document.hasFocus()) API.toast(d.title, d.body, d.chat);
      else if (!S.cur || S.cur.id !== d.chat) toast(d.title, d.body, '', () => openChat(d.chat));
      break;
    }
    case 'mute': { const dl = S.dialogs.find(x => x.id === d.chat); if (dl) { dl.muted = d.muted; renderDialogs(); renderFolders(); if (S.cur === dl) renderHead(); } break; }
    case 'mute_defaults': API.load_all_dialogs(); break;
    case 'folders': loadFolders(false); break;
    case 'pinned': if (S.cur && S.cur.id === d.chat) loadPinned(d.chat); break;
    case 'dialogs_all': mergeDialogs(d, true); fillFolderChats(); renderFolders(); renderDialogs(); if (S.cur) { const c = S.dialogs.find(x => x.id === S.cur.id); if (c) S.cur = c; } break;
    case 'dialogs_all_failed': toast('完整聊天列表加载失败', d.error, 'err'); break;
    case 'update_ready': showUpdBanner(d.version); toast('新版本已下载', `v${d.version}，下次退出自动安装，也可以点左上角立即重启`); break;
    case 'update_progress': { const b = $('#upd-bar'); if (b) b.style.width = (d.p * 100) + '%'; const m = $('#upd-msg'); if (m && d.total) m.textContent = `正在下载… ${fmtSize(d.got)} / ${fmtSize(d.total)}`; break; }
    case 'upload': { let u = $('#upbar'); if (!u) { u = document.createElement('div'); u.id = 'upbar'; u.className = 'upload'; $('.composer').prepend(u); } u.style.width = (d.p * 100) + '%'; if (d.p >= 1) setTimeout(() => u.remove(), 600); break; }
  }
};

// ---------- bindings ----------
function bindStatic() {
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-url]'); if (a) { e.preventDefault(); const u = a.dataset.url; if (/^(tg:|https?:\/\/(t|telegram)\.me\/(?!(addstickers|addemoji|proxy|socks|share)\b))/i.test(u)) handleLink(u); else API.open_url(u); return; }
    const u = e.target.closest('[data-user]'); if (u) { e.preventDefault(); openUsername(u.dataset.user); return; }
    const tg = e.target.closest('[data-tag]'); if (tg && S.cur) { e.preventDefault(); $('#find-bar').classList.remove('hidden'); $('#find-input').value = '#' + tg.dataset.tag; findInChat('#' + tg.dataset.tag); return; }
    if (!e.target.closest('#ctx')) $('#ctx').classList.add('hidden');
  });
  $('#modal').addEventListener('mousedown', e => { if (e.target.id === 'modal') closeModal(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeModal(); $('#ctx').classList.add('hidden'); if (!$('#viewer').classList.contains('hidden')) closeViewer(); if (S.reply || S.editing) { S.reply = S.editing = null; $('#reply-bar').classList.add('hidden'); } if (S.trUndo && document.activeElement === $('#input')) { $('#input').value = S.trUndo; S.trUndo = null; autoGrow(); } } if (e.ctrlKey && e.key === 'f' && S.cur) { e.preventDefault(); $('#btn-find').click(); } });
  // auth
  $('#btn-api-next').onclick = async () => {
    const id = $('#f-api-id').value.trim(), hash = $('#f-api-hash').value.trim();
    if (!/^\d+$/.test(id) || hash.length < 20) return authErr('API ID 是纯数字，API Hash 是 32 位字符');
    const btn = $('#btn-api-next'); btn.disabled = true; btn.textContent = '连接中…';
    S.cfg.api_id = id; S.cfg.api_hash = hash;
    S.cfg.proxy = { ...S.cfg.proxy, enabled: $('#f-px-on').checked, type: $('#f-px-type').value, host: $('#f-px-host').value.trim(), port: Number($('#f-px-port').value) || 0 };
    await call('save_config', S.cfg); await connectFlow(); btn.disabled = false; btn.textContent = '连接';
  };
  $('#btn-back-api').onclick = () => showAuth('api');
  $('.tabs-mini').onclick = e => { const b = e.target.closest('[data-lt]'); if (!b) return; $$('.tabs-mini button').forEach(x => x.classList.toggle('on', x === b)); $$('.lt').forEach(x => x.classList.add('hidden')); $('#lt-' + b.dataset.lt).classList.remove('hidden'); };
  $('#btn-send-code').onclick = async () => { const p = $('#f-phone').value.replace(/[\s-]/g, ''); if (!p) return; try { await call('send_code', p); $('#code-box').classList.remove('hidden'); $('#f-code').focus(); } catch (e) { authErr(e.message); } };
  $('#btn-sign-in').onclick = async () => { try { const r = await call('sign_in', $('#f-code').value.trim()); if (r.need_password) return needPassword(); S.me = r.me; enterMain(); } catch (e) { authErr(e.message); } };
  $('#f-code').onkeydown = e => { if (e.key === 'Enter') $('#btn-sign-in').click(); };
  $('#btn-pw').onclick = async () => { try { const r = await call('check_password', $('#f-pw').value); S.me = r.me; enterMain(); } catch (e) { authErr(e.message); } };
  $('#f-pw').onkeydown = e => { if (e.key === 'Enter') $('#btn-pw').click(); };
  // sidebar
  $('#folders').oncontextmenu = e => { e.preventDefault(); showCtx(e.clientX, e.clientY, [{ icon: 'history', label: '重新同步分组', fn: async () => { await loadFolders(false); toast('分组已同步', `${Object.keys(S.tgFolders || {}).length} 个分组`); } }]); };
  $('#fold-rail').onclick = e => { if (e.target.closest('[data-railmenu]')) return $('#btn-menu').click(); if (e.target.closest('[data-railsaved]')) return openSaved(); const b = e.target.closest('[data-f]'); if (!b) return; S.folder = b.dataset.f; renderFolders(); renderDialogs(); };
  $('#fold-rail').oncontextmenu = e => {
    e.preventDefault(); const b = e.target.closest('[data-f]');
    const items = [{ icon: 'history', label: '重新同步分组', fn: async () => { await loadFolders(false); toast('分组已同步', `${Object.keys(S.tgFolders || {}).length} 个分组`); } }];
    if (b) items.unshift({ icon: 'palette', label: '更换图标…', fn: () => folderIconPicker(b.dataset.f) });
    showCtx(e.clientX, e.clientY, items);
  };
  $('#folders').addEventListener('wheel', e => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); $('#folders').scrollLeft += e.deltaY; } }, { passive: false });
  $('#folders').onclick = e => { const b = e.target.closest('[data-f]'); if (!b) return; S.folder = b.dataset.f; renderFolders(); renderDialogs(); };
  $('#dlg-list').onclick = e => { const d = e.target.closest('.dlg'); if (!d) return; if (d.dataset.gid) { const id = Number(d.dataset.gid); const r = S.globalRes.find(x => x.id === id); if (!S.dialogs.some(x => x.id === id)) S.dialogs.push({ ...r, unread: 0, mentions: 0, last: '', date: null, has_photo: true, temp: true }); openChat(id); } else openChat(Number(d.dataset.id)); };
  $('#dlg-list').addEventListener('dblclick', e => { const el = e.target.closest('.dlg[data-id]'); if (!el) return; e.preventDefault(); getSelection().removeAllRanges(); jumpLatest(Number(el.dataset.id)); });
  let hovT; $('#dlg-list').addEventListener('mouseover', e => { const el = e.target.closest('.dlg[data-id]'); if (!el) return; clearTimeout(hovT); hovT = setTimeout(() => prefetchChat(Number(el.dataset.id)), 120); });
  $('#dlg-list').oncontextmenu = e => {
    const el = e.target.closest('.dlg[data-id]'); if (!el) return; e.preventDefault();
    const d = S.dialogs.find(x => x.id === Number(el.dataset.id));
    showCtx(e.clientX, e.clientY, [
      { icon: 'check', label: '标为已读', fn: async () => { if (await tryCall('force_read', d.id)) { d.unread = 0; d.mentions = 0; renderDialogs(); renderFolders(); } } },
      { icon: d.muted ? 'bell' : 'bellOff', label: d.muted ? '取消静音' : '静音', fn: () => muteChat(d) },
      { icon: 'pin', label: d.pinned ? '取消置顶' : '置顶', fn: async () => { if (await tryCall('set_pinned', d.id, !d.pinned)) { d.pinned = !d.pinned; scheduleListRender(); } } },
      { icon: 'archive', label: d.archived ? '取消归档' : '归档', fn: async () => { if (await tryCall('set_archived', d.id, !d.archived)) { d.archived = !d.archived; d.folder_id = d.archived ? 1 : 0; scheduleListRender(); toast(d.archived ? '已归档' : '已移出归档', d.title); } } },
      ...(Object.keys(S.tgFolders || {}).length ? [{ icon: 'folder', label: '添加到 / 移出文件夹…', fn: () => folderDialog(d) }] : []),
      ...(d.kind !== 'user' ? [{ icon: 'shieldOk', label: WL().chats.some(c => c.id === d.id) ? '移出过滤白名单' : '加入过滤白名单（不过滤这个聊天）', fn: () => toggleWhite('chats', d.id, d.title) }] : []),
      { icon: 'hash', label: `复制 ID（${d.id}）`, fn: () => navigator.clipboard.writeText(String(d.id)) },
      { icon: 'trash', label: d.kind === 'user' || d.kind === 'bot' ? '删除聊天' : '退出并删除', danger: true, fn: async () => { if (!confirm(`确定${d.kind === 'user' || d.kind === 'bot' ? '删除和' : '退出并删除'}「${d.title}」${d.kind === 'user' || d.kind === 'bot' ? '的聊天' : ''}？`)) return; if (await tryCall('delete_dialog', d.id)) { S.dialogs = S.dialogs.filter(x => x.id !== d.id); if (S.cur && S.cur.id === d.id) location.reload(); scheduleListRender(); } } },
    ]);
  };
  let st; $('#dlg-search').oninput = e => { S.query = e.target.value; S.globalRes = null; clearTimeout(st); st = setTimeout(renderDialogs, 80); };
  $('#dlg-search').onkeydown = async e => { if (e.key === 'Enter' && S.query.trim().length >= 3) { S.globalRes = await tryCall('global_search', S.query.trim()) || []; renderDialogs(); } if (e.key === 'Escape') { e.target.value = ''; S.query = ''; S.globalRes = null; renderDialogs(); } };
  $('#btn-menu').onclick = () => openSettings();
  $('#btn-theme').onclick = async () => { S.cfg.theme = S.cfg.theme === 'dark' ? 'light' : 'dark'; applyTheme(); await call('save_config', { theme: S.cfg.theme }); };
  $('#btn-readall').onclick = () => { if (confirm('把所有聊天标为已读？')) readAll(); };
  // chat
  const box = $('#msgs');
  $('#pin-bar').onclick = e => {
    if (e.target.closest('#pb-close')) { if (PIN.list[0]) localStorage.setItem('pinHide:' + PIN.chat, PIN.list[0].id); $('#pin-bar').classList.add('hidden'); toast('置顶栏已隐藏', '有新的置顶时会再出现'); return; }
    const p = PIN.list[PIN.i]; if (!p) return; jumpTo(p.id); PIN.i = (PIN.i + 1) % PIN.list.length; renderPinBar();
  };
  box.addEventListener('scroll', () => { if (box.scrollTop < 300) loadOlder(); if (S.hasNewer && box.scrollHeight - box.scrollTop - box.clientHeight < 600) loadNewer(); if (S.cur && (S.cur.unread || S.cur.mentions)) checkRead(); const nb = nearBottom(); $('#to-bottom').classList.toggle('hidden', nb); if (nb) { S.unseen = 0; $('#tb-count').textContent = ''; } });
  $('#to-bottom').onclick = () => { if (S.hasNewer && S.cur) return jumpLatest(S.cur.id); box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' }); };
  $('#msgs-inner').onclick = e => {
    const j = e.target.closest('[data-jump]'); if (j) return jumpTo(Number(j.dataset.jump));
    const h = e.target.closest('[data-hist]'); if (h) return showHistory(S.msgs.find(m => m.id === Number(h.dataset.hist)));
    const c = e.target.closest('[data-uncol]'); if (c) { const m = S.msgs.find(x => x.id === Number(c.dataset.uncol)); c.outerHTML = msgHTML(m, null, null); observeAvatars($('#msgs-inner')); $$('[data-media]', $('#msgs-inner')).forEach(b => mObs.observe(b)); return; }
    if (e.target.id === 'toggle-filtered') return;
    const cm = e.target.closest('[data-cmt]'); if (cm) return openComments(Number(cm.dataset.cmt));
    const bb = e.target.closest('[data-btn]'); if (bb) return clickBotButton(bb);
    const mb = e.target.closest('.media-box'), pl = e.target.closest('[data-play]') || (mb && !mb.querySelector('video') && mb.querySelector('[data-play]'));
    if (pl) return playVideo(pl);
    const ap = e.target.closest('[data-aplay]'); if (ap) return playAudio(ap);
    const dl = e.target.closest('[data-dl]'); if (dl) return download(Number(dl.dataset.dl));
    const img = e.target.closest('.media-box[data-open="1"] img'); if (img) openViewer(img);
    const sn = e.target.closest('[data-sender]'); if (sn) { const n = sn.textContent; $('#input').value += '@' + n + ' '; $('#input').focus(); }
  };
  $('#filter-bar').onclick = e => { if (e.target.id === 'toggle-filtered') { S.showFiltered = !S.showFiltered; renderMsgs(); } };
  $('#msgs-inner').oncontextmenu = e => {
    const bb = e.target.closest('[data-btn]');
    if (bb && S.cur) { e.preventDefault(); const label = bb.textContent.replace('↗', '').trim(); return showCtx(e.clientX, e.clientY, [
      { icon: 'clock', label: `每天自动点「${label.slice(0, 12)}」`, fn: () => autoclickDialog(label) },
      { icon: 'bot', label: '现在点一下', fn: () => clickBotButton(bb) },
    ]); }
    const r = e.target.closest('.mrow'); if (!r) return; const m = S.msgs.find(x => x.id === Number(r.dataset.mid)); if (m) msgCtx(e, m); };
  $('#msgs-inner').ondblclick = e => { if (e.target.closest('.text, .sname, .fwd, .webp, .fb-name')) return; const r = e.target.closest('.mrow'); if (!r || S.cur.kind === 'channel') return; const m = S.msgs.find(x => x.id === Number(r.dataset.mid)); if (m) { getSelection().removeAllRanges(); setReply(m); } };
  $('#viewer').onclick = e => { if (e.target.closest('.vw-nav, video')) return; closeViewer(); };
  $('#vw-prev').onclick = () => viewerStep(-1); $('#vw-next').onclick = () => viewerStep(1);
  document.addEventListener('keydown', e => { if ($('#viewer').classList.contains('hidden')) return; if (e.key === 'ArrowLeft') { e.preventDefault(); viewerStep(-1); } if (e.key === 'ArrowRight') { e.preventDefault(); viewerStep(1); } });
  $('#viewer').addEventListener('wheel', e => { e.preventDefault(); if (Math.abs(e.deltaY) + Math.abs(e.deltaX) < 20 || VW.wheelT > Date.now()) return; VW.wheelT = Date.now() + 250; viewerStep((e.deltaY || e.deltaX) > 0 ? 1 : -1); }, { passive: false });
  const ta = $('#input');
  ta.addEventListener('input', () => { autoGrow(); if (S.cur && Date.now() - lastTyping > 5000) { lastTyping = Date.now(); API.typing(S.cur.id); } });
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); doSend(); } if (e.key === 'ArrowUp' && !ta.value) { const m = [...S.msgs].reverse().find(x => x.out && !x.media && !x.deleted); if (m) { e.preventDefault(); setReply(m, true); } } });
  $('#btn-send').onclick = doSend;
  $('#btn-botkb').onclick = () => { BOT.kbOpen = !BOT.kbOpen; renderBotUI(); };
  $('#bot-kb').onclick = async e => { const b = e.target.closest('[data-kbt]'); if (!b) return; const kb = currentKb(); await sendQuick(b.dataset.kbt); if (kb && kb.once) { BOT.kbOpen = false; renderBotUI(); } };
  $('#btn-botmenu').onclick = e => { e.stopPropagation(); const box = $('#bot-cmds'); if (!box.classList.contains('hidden')) return box.classList.add('hidden'); showBotCmds(null); };
  $('#bot-cmds').onclick = e => { const c = e.target.closest('[data-cmd]'), u = e.target.closest('[data-burl]'); $('#bot-cmds').classList.add('hidden'); if (c) { $('#input').value = ''; autoGrow(); sendQuick(c.dataset.cmd); } if (u) API.open_url(u.dataset.burl); };
  document.addEventListener('click', e => { if (!e.target.closest('#bot-cmds, #btn-botmenu')) $('#bot-cmds').classList.add('hidden'); });
  $('#input').addEventListener('input', () => { const v = $('#input').value; if (/^\/\w*$/.test(v) && BOT.info.get(S.cur && S.cur.id)) showBotCmds(v); else if (!/^\//.test(v)) $('#bot-cmds').classList.add('hidden'); });
  $('#input').addEventListener('paste', async e => {
    const dt = e.clipboardData; if (!dt) return;
    const hasFile = [...(dt.items || [])].some(i => i.kind === 'file');
    const html = dt.getData('text/html') || '';
    if (!hasFile && !/<img/i.test(html)) return;          // plain text: normal paste
    if (!hasFile && dt.getData('text/plain').trim() && !/^\s*<img/i.test(html.replace(/<(meta|html|body|!--)[^>]*>/gi, '').trim())) {
      // text with pictures mixed in: paste the text, offer the pictures
      const files = await filesFromTransfer(dt); if (files.length) setTimeout(() => pasteDialog(files), 50); return;
    }
    e.preventDefault(); pasteDialog(await filesFromTransfer(dt));
  });
  const cv = $('#chat');
  cv.addEventListener('dragover', e => { if (S.cur && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); cv.classList.add('drop-on'); } });
  cv.addEventListener('dragleave', e => { if (e.target === cv || !cv.contains(e.relatedTarget)) cv.classList.remove('drop-on'); });
  cv.addEventListener('drop', async e => { cv.classList.remove('drop-on'); if (!S.cur) return; e.preventDefault(); pasteDialog(await filesFromTransfer(e.dataTransfer)); });
  $('#rb-close').onclick = () => { if (S.editing) { $('#input').value = ''; autoGrow(); } S.reply = S.editing = null; $('#reply-bar').classList.add('hidden'); };
  $('#btn-attach').onclick = async () => { if (!S.cur) return; const cap = $('#input').value.trim(); const ms = await tryCall('send_files', S.cur.id, cap); if (ms) { if (cap) { $('#input').value = ''; autoGrow(); } ms.forEach(m => { if (!S.msgs.some(x => x.id === m.id)) S.msgs.push(m); }); renderMsgs(true); upsertDialog(S.cur.id, ms[ms.length - 1]); } };
  $('#btn-tr').onclick = translateInput; $('#btn-tr').oncontextmenu = chooseSendLang;
  $('#btn-autotr').onclick = toggleAutoTr;
  $('#btn-feed').onclick = () => openFeed(false);
  $('#feed-refresh').onclick = () => openFeed(true);
  $('#feed-close').onclick = () => { $('#feed-view').classList.add('hidden'); $('#empty').classList.remove('hidden'); };
  $('#feed-inner').onclick = e => {
    if (e.target.closest('[data-url]')) return;
    const img = e.target.closest('.media-box[data-open="1"] img'); if (img) { openViewer(img); return; }
    const t = e.target.closest('.fc-text'); if (t && !t.classList.contains('open') && t.scrollHeight > t.clientHeight + 4) { t.classList.add('open'); return; }
    const c = e.target.closest('[data-fopen]'); if (c) openFromFeed(c.dataset.fopen);
  };
  $('#btn-downloads').onclick = showDownloads;
  $('#btn-videos').onclick = openVideos; $('#btn-continue').onclick = showContinue;
  $('#vv-close').onclick = () => { $('#video-view').classList.add('hidden'); $('#chat-view').classList.remove('hidden'); };
  $('#vv-refresh').onclick = openVideos; $('#vv-sort').onchange = renderVideos;
  $('#vgrid').onclick = e => { const t = e.target.closest('[data-vi]'); if (!t) return; const l = sortedVideos().map(v => ({ ...v, chatTitle: VV.chat.title })); openPlayer(l, +t.dataset.vi); };
  bindPlayer();
  $('#btn-info').onclick = toggleInfo; $('#ch-left').onclick = toggleInfo;
  $('#btn-mute').onclick = () => muteChat(S.cur);
  $('#btn-find').onclick = () => { $('#find-bar').classList.toggle('hidden'); $('#find-input').focus(); };
  $('#find-close').onclick = () => { $('#find-bar').classList.add('hidden'); $('#find-input').placeholder = '在当前聊天里搜索，回车'; if (S.findQ || S.fromMode) { S.findQ = ''; S.fromMode = false; openChat(S.cur.id); } };
  $('#find-input').onkeydown = e => { if (e.key === 'Enter') findInChat(e.target.value.trim()); };
}
async function muteChat(d) { const want = !d.muted; if (await tryCall('toggle_mute', d.id, want) !== undefined) { d.muted = want; renderDialogs(); if (S.cur === d) renderHead(); toast(want ? '已静音' : '已取消静音', d.title); } }
async function searchFrom(uid, name) {
  const ms = await tryCall('search_from', S.cur.id, uid, 0, 80); if (!ms) return;
  S.findQ = ''; S.fromMode = true; S.msgs = ms; S.noMore = true; renderMsgs(true);
  $('#find-bar').classList.remove('hidden'); $('#find-input').value = ''; $('#find-input').placeholder = `正在看 ${name || 'TA'} 的 ${ms.length} 条消息，点「关闭」回到聊天`;
  toast(`${name || 'TA'} 的消息`, `${ms.length} 条`);
}
async function findInChat(q) {
  if (!q || !S.cur) return; S.findQ = q;
  const ms = await tryCall('get_messages', S.cur.id, 0, 100, q); if (!ms) return;
  S.msgs = ms; S.noMore = true; renderMsgs(true);
  toast(ms.length ? `找到 ${ms.length} 条` : '没找到', q);
}
// ---------- bots: inline buttons, reply keyboard, command menu ----------
async function clickBotButton(el) {
  const [mid, r, c] = el.dataset.btn.split(':').map(Number);
  if (el.classList.contains('busy')) return; el.classList.add('busy');
  const res = await API.click_button(S.cur.id, mid, r, c); el.classList.remove('busy');
  if (!res || !res.ok) return toast('按钮没反应', res ? res.error.replace(/^\w+: /, '') : '', 'err');
  const d = res.data;
  if (d.msg) { const i = S.msgs.findIndex(x => x.id === mid); if (i >= 0) { S.msgs[i] = { ...S.msgs[i], ...d.msg }; renderMsgs(); } }
  if (d.inline !== undefined) { const bot = S.cur.username ? '@' + S.cur.username + ' ' : ''; $('#input').value = bot + d.inline; autoGrow(); $('#input').focus(); }
  if (d.url) { if (/^(tg:|https?:\/\/(t|telegram)\.me\/)/i.test(d.url)) handleLink(d.url); else API.open_url(d.url); }
  if (d.message) { if (d.alert) modalSmall(`<p style="white-space:pre-wrap;font-size:14px;line-height:1.6">${esc(d.message)}</p><div style="display:flex;justify-content:flex-end;margin-top:14px"><button class="btn primary" onclick="closeModal()">好</button></div>`); else toast(d.message.slice(0, 80)); }
}
const BOT = { info: new Map(), kbOpen: true };
function currentKb() {
  for (let i = S.msgs.length - 1; i >= 0; i--) { const m = S.msgs[i]; if (m.out) continue; if (m.kb_hide) return null; if (m.kb) return m.kb; }
  return null;
}
function renderBotUI() {
  const d = S.cur, isBot = d && (d.kind === 'bot' || d.bot);
  const kb = d && d.kind !== 'channel' ? currentKb() : null;
  const kbBox = $('#bot-kb'), kbBtn = $('#btn-botkb');
  if (kb) {
    kbBtn.classList.remove('hidden');
    kbBox.innerHTML = kb.rows.map(r => `<div class="bkb-row">${r.map(t => `<button data-kbt="${esc(t)}">${esc(t)}</button>`).join('')}</div>`).join('');
    kbBox.classList.toggle('hidden', !BOT.kbOpen);
    if (kb.placeholder) $('#input').placeholder = kb.placeholder;
  } else { kbBtn.classList.add('hidden'); kbBox.classList.add('hidden'); }
  if (!kb || !kb.placeholder) $('#input').placeholder = '写消息…  Enter 发送，Shift+Enter 换行';
  const info = isBot ? BOT.info.get(d.id) : null;
  $('#btn-botmenu').classList.toggle('hidden', !(info && (info.commands.length || info.menu)));
  if (isBot && !BOT.info.has(d.id)) { BOT.info.set(d.id, null); API.bot_info(d.id).then(r => { if (r && r.ok) { BOT.info.set(d.id, r.data); if (S.cur && S.cur.id === d.id) renderBotUI(); } else BOT.info.delete(d.id); }); }
}
function showBotCmds(filter) {
  const info = BOT.info.get(S.cur && S.cur.id); const box = $('#bot-cmds');
  if (!info) return box.classList.add('hidden');
  const q = (filter || '').replace(/^\//, '').toLowerCase();
  const list = info.commands.filter(c => !q || c.c.toLowerCase().startsWith(q) || (c.d || '').toLowerCase().includes(q));
  if (!list.length && !(info.menu && filter == null)) return box.classList.add('hidden');
  box.innerHTML = (info.menu && filter == null ? `<div class="bc-item webapp" data-burl="${esc(info.menu.url)}"><b>${esc(info.menu.text || '打开应用')}</b><span>↗ 在浏览器打开</span></div>` : '') +
    list.map(c => `<div class="bc-item" data-cmd="/${esc(c.c)}"><b>/${esc(c.c)}</b><span>${esc(c.d || '')}</span></div>`).join('');
  box.classList.remove('hidden');
}
async function sendQuick(text) { if (!S.cur) return; const r = await tryCall('send', S.cur.id, text, null); if (r) { if (!S.msgs.some(x => x.id === r.id)) S.msgs.push(r); renderMsgs(true); } }

// ---------- tg:// / t.me links ----------
async function handleLink(link) {
  const r = await tryCall('open_link', link); if (!r) return;
  if (r.web) return API.open_url(r.web);
  if (r.share) { if (S.cur) { $('#input').value = r.share; autoGrow(); $('#input').focus(); } return; }
  if (r.invite) {
    modalSmall(`<h2 style="font-size:17px">加入${r.channel ? '频道' : '群组'}</h2><p style="margin-top:8px"><b>${esc(r.title)}</b></p><p class="muted small">${r.members ? r.members + ' 位成员' : ''}${r.about ? ' · ' + esc(r.about.slice(0, 80)) : ''}</p>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px"><button class="btn ghost" onclick="closeModal()">取消</button><button class="btn primary" id="jn-ok">加入</button></div>`);
    $('#jn-ok').onclick = async () => { const j = await tryCall('join_invite', r.invite); closeModal(); if (j) { addTempDialog(j, r.channel ? 'channel' : 'group'); openChat(j.id); } };
    return;
  }
  if (!r.id) return;
  addTempDialog(r, r.kind || 'user');
  await openChat(r.id);
  if (r.post) setTimeout(() => jumpTo(r.post), 300);
  if (r.start && r.bot) { $('#input').value = '/start ' + r.start; autoGrow(); }
}
function addTempDialog(r, kind) { if (!S.dialogs.some(d => d.id === r.id)) S.dialogs.push({ id: r.id, title: r.title, kind, unread: 0, mentions: 0, last: '', date: null, has_photo: true, temp: true }); }
function openSaved() {
  if (!S.me) return;
  let d = S.dialogs.find(x => x.id === S.me.id);
  if (!d) { d = { id: S.me.id, title: '收藏夹', kind: 'user', unread: 0, mentions: 0, last: '', date: null, has_photo: false, temp: true }; S.dialogs.push(d); }
  d.title = '收藏夹';
  openChat(S.me.id).then(() => renderFolders());
}
async function openUsername(u) {
  const r = await tryCall('join_or_open', u); if (!r) return;
  if (!S.dialogs.some(d => d.id === r.id)) S.dialogs.push({ id: r.id, title: r.title, kind: 'user', unread: 0, mentions: 0, last: '', date: null, has_photo: true, temp: true });
  openChat(r.id);
}
