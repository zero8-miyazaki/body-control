import { createClient } from './vendor/supabase.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'body-control-auth' } });
const gate = document.getElementById('gate'), CACHE = 'body-control-cache', KEYS = 'body-control-key';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }, del(k) { try { localStorage.removeItem(k); } catch (e) {} } };
const box = h => { gate.innerHTML = `<div class="box"><img src="icons/icon-192.png" alt=""><h1>BODY CONTROL</h1>${h}</div>`; };
const isNet = e => !navigator.onLine || /fetch|network|load failed|abort|timeout/i.test(String(e?.message || e)) || e?.name === 'AuthRetryableFetchError';
const errText = e => { const m = String(e?.message || e || '');
  if (/Invalid login credentials/i.test(m)) return 'メールアドレスかパスワードが違います。';
  if (/Email not confirmed/i.test(m)) return 'メールアドレスの確認がまだです。届いたメールのリンクを押してから、もう一度ログインしてください。';
  if (/already registered/i.test(m)) return 'このメールアドレスは登録済みです。ログインしてください。';
  if (/Password should be/i.test(m)) return 'パスワードは8文字以上にしてください。';
  if (/rate limit|too many|security purposes/i.test(m)) return '短時間に何度も操作されたため、少し待ってからお試しください。';
  if (isNet(e)) return '通信できませんでした。電波の良い場所でもう一度お試しください。';
  if (/relation|schema cache|does not exist/i.test(m)) return '記録の保管場所の準備がまだ終わっていません。';
  return '読み込めませんでした。もう一度お試しください。'; };

/* ---------- ログイン ---------- */
function login(reg, msg) {
  box(`<p>${reg ? 'メールアドレスとパスワードを決めて登録します。「登録する」は1回だけ押してください。' : 'メールアドレスとパスワードを入れてください。'}</p>${msg || ''}
  <form id="lf" style="display:flex;flex-direction:column;gap:14px"><label>メールアドレス<input id="lm" type="email" autocomplete="username" inputmode="email" autocapitalize="none" required></label>
  <label>パスワード${reg ? '（8文字以上）' : ''}<input id="lp" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" minlength="${reg ? 8 : 1}" required></label><p class="err" id="le" role="alert"></p><button id="lb">${reg ? '登録する' : 'ログイン'}</button></form><button class="sub" id="lt">${reg ? 'ログイン画面に戻る' : 'はじめての登録'}</button>`);
  document.getElementById('lt').onclick = () => login(!reg);
  document.getElementById('lf').onsubmit = async ev => { ev.preventDefault(); const b = document.getElementById('lb'), e = document.getElementById('le'), email = document.getElementById('lm').value.trim(), password = document.getElementById('lp').value; if (!email || !password) { e.textContent = 'メールアドレスとパスワードを入れてください。'; return; }
    b.disabled = true; e.textContent = '';
    try { const r = reg ? await sb.auth.signUp({ email, password }) : await sb.auth.signInWithPassword({ email, password }); if (r.error) throw r.error;
      if (reg && !r.data.session) return login(false, '<p class="ok">確認メールを送りました。メールのリンクを押してから、ログインしてください。</p>'); await boot(); }
    catch (x) { b.disabled = false; e.textContent = errText(x); } }; }

/* ---------- 本体を開く（暗号化された1ファイル） ---------- */
const b64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function unlock(key) { const r = await fetch('private.enc'); if (!r.ok) throw new Error('fetch ' + r.status); const d = new Uint8Array(await r.arrayBuffer()), k = await crypto.subtle.importKey('raw', b64(key), 'AES-GCM', false, ['decrypt']);
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: d.slice(0, 12) }, k, d.slice(12)))); }
const addScript = src => new Promise(r => { const s = document.createElement('script'); s.src = src; s.onload = s.onerror = () => r(); document.head.append(s); });

/* ---------- 同期 ---------- */
let uid = null, email = '', cur = null, ver = 0, dirty = false, timer = null, busy = false, again = false, wait = 2000;
const label = t => { const e = document.getElementById('sync'); if (e) { e.textContent = t; e.dataset.s = t; } };
const keep = () => ls.set(CACHE, { uid, email, ver, dirty, state: cur });
/* 2台で同時に書いたとき：記録はIDで突き合わせて両方残す */
function merge(a, b) { if (!a) return b; if (!b) return a; const o = { ...a }; for (const k of Object.keys(b)) { const x = a[k], y = b[k];
    if (Array.isArray(x) && Array.isArray(y) && (x.concat(y)).every(i => i && i.id)) { const m = new Map(x.map(i => [i.id, i])); y.forEach(i => m.set(i.id, i)); o[k] = [...m.values()]; }
    else if (['meds', 'conds', 'days', 'health', 'exTot', 'settings', 'aware'].includes(k) && x && y) o[k] = { ...x, ...y }; else o[k] = y; } return o; }
async function pull() { const { data, error } = await sb.from('body_state').select('state,version').eq('user_id', uid).maybeSingle(); if (error) throw error; return data; }
async function push() { if (busy) { again = true; return; } clearTimeout(timer); timer = null; if (!dirty) return; busy = true; label('保存中');
  try { const sent = JSON.stringify(cur); dirty = false;
    const { data, error } = await sb.from('body_state').update({ state: JSON.parse(sent), version: ver + 1 }).eq('user_id', uid).eq('version', ver).select('version');
    if (error) throw error;
    if (data.length) { ver = data[0].version; wait = 2000; }
    else { const row = await pull(); if (!row) throw new Error('row missing'); cur = merge(row.state, cur); ver = row.version; dirty = true; again = true; api.onRemote && api.onRemote(cur); }
    keep(); label(dirty ? '保存中' : '保存済み'); }
  catch (e) { dirty = true; keep(); label('未保存'); again = false; clearTimeout(timer); timer = setTimeout(push, wait); wait = Math.min(60000, wait * 2); }
  busy = false; if (again) { again = false; if (dirty) push(); } }
async function refresh() { if (busy || !uid) return; if (dirty) return push(); try { const row = await pull(); if (row && row.version !== ver && !dirty && !busy) { ver = row.version; cur = row.state || cur; keep(); api.onRemote && api.onRemote(cur); } label('保存済み'); } catch (e) { label(isNet(e) ? 'オフライン' : '未保存'); } }
const api = window.__bcx = {
  initial: null, girl: '', onRemote: null, get email() { return email; },
  save(s) { const t = JSON.stringify(s); if (t === JSON.stringify(cur)) return true; cur = JSON.parse(t); dirty = true; const ok = keep(); label('保存中'); if (!busy) { clearTimeout(timer); timer = setTimeout(push, 700); } else again = true; return ok; },
  async photos() { const { data, error } = await sb.from('body_photos').select('id,data').eq('user_id', uid); return error ? [] : data.map(p => [p.id, p.data]); },
  async putPhoto(id, data) { try { const { error } = await sb.from('body_photos').upsert({ user_id: uid, id, data }); return !error; } catch (e) { return false; } },
  async delPhoto(id) { try { await sb.from('body_photos').delete().eq('user_id', uid).eq('id', id); } catch (e) {} },
  async clearPhotos() { try { await sb.from('body_photos').delete().eq('user_id', uid); } catch (e) {} },
  async download({ filename, data }) { const f = new File([data], filename, { type: /csv$/.test(filename) ? 'text/csv' : 'application/json' }); if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === 'AbortError') throw { code: 'declined' }; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000); },
  async signOut() { if (dirty) await push(); if (dirty) return false; await sb.auth.signOut({ scope: 'local' }); ls.del(CACHE); ls.del(KEYS); location.reload(); return true; }
};
async function open(key, offline) { const p = await unlock(key); ls.set(KEYS, { uid, key }); api.initial = cur;
  const g = new Blob([b64(p.girl)], { type: 'image/webp' }); api.girl = URL.createObjectURL(g);
  for (const href of p.fonts) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.append(l); }
  const st = document.createElement('style'); st.textContent = p.css; document.head.append(st);
  await addScript('vendor/motion.js'); document.title = p.title; gate.remove(); document.body.insertAdjacentHTML('afterbegin', p.html);
  const s = document.createElement('script'); s.textContent = p.js; document.body.append(s); label(offline ? 'オフライン' : dirty ? '保存中' : '保存済み');
  addScript('vendor/number-flow.js').then(() => dispatchEvent(new Event('nf-ready'))); if (dirty) push(); }

async function boot() {
  const m = location.hash.match(/^#setup-([\w-]{40,60})$/), setup = m ? m[1] : null, c = ls.get(CACHE), k0 = ls.get(KEYS);
  box('<p style="text-align:center">読み込み中…</p>'); let session = null, off = false;
  try { const r = await sb.auth.getSession(); session = r.data.session; if (!session && r.error) off = isNet(r.error); } catch (e) { off = isNet(e); }
  if (!session && !(c && k0 && c.uid === k0.uid && (off || !navigator.onLine))) return login(false, setup ? '<p>初回の準備です。ネイル記録やFORGEと同じメールアドレスとパスワードでログインできます。</p>' : '');
  uid = session ? session.user.id : c.uid; email = session ? session.user.email : c.email;
  const mine = c && c.uid === uid ? c : null; let row;
  try { const { data, error } = await sb.from('body_state').select('state,version,app_key').eq('user_id', uid).maybeSingle(); if (error) throw error; row = data; }
  catch (e) { if (mine && k0 && k0.uid === uid && isNet(e)) { cur = mine.state; ver = mine.ver; dirty = mine.dirty; try { return await open(k0.key, true); } catch (x) {} }
    box(`<p class="err">${esc(errText(e))}</p><button id="rt">もう一度</button>`); document.getElementById('rt').onclick = boot; return; }
  let key = setup || row?.app_key;
  if (!key) { box(`<p>このアカウントは、まだ準備が終わっていません。Claudeから受け取った「セットアップ用リンク」を開いてください。</p><button id="so" class="sub">別のアカウントでログイン</button>`); document.getElementById('so').onclick = async () => { await sb.auth.signOut({ scope: 'local' }); login(false); }; return; }
  try { if (setup) await unlock(setup); } catch (e) { key = row?.app_key; if (!key) { box('<p class="err">セットアップ用リンクが正しくないようです。リンク全体をもう一度コピーしてください。</p>'); return; } }
  try {
    if (!row) { const { data, error } = await sb.from('body_state').insert({ user_id: uid, app_key: key }).select('version').single(); if (error) throw error; row = { state: null, version: data.version, app_key: key }; }
    else if (row.app_key !== key) { const { error } = await sb.from('body_state').update({ app_key: key }).eq('user_id', uid); if (error) throw error; }
    if (setup) history.replaceState(null, '', location.pathname);
    cur = row.state; ver = row.version; dirty = false;
    if (mine && mine.dirty) { cur = mine.ver === row.version ? mine.state : merge(row.state, mine.state); dirty = true; }
    keep(); await open(key);
  } catch (e) { box(`<p class="err">${esc(errText(e))}</p><button id="rt">もう一度</button>`); document.getElementById('rt').onclick = () => location.reload(); }
}
document.addEventListener('visibilitychange', () => { if (!uid || !api.onRemote) return; if (document.hidden) { if (dirty) push(); } else refresh(); });
addEventListener('online', refresh); addEventListener('offline', () => label('オフライン'));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
boot();
