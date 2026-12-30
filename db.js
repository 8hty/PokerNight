// Database add-on: Players screen, Save night, Copy results.
// The calculator never touches Firebase; it only loads when you open Players or press Save.
const config = {
  apiKey: 'AIzaSyAmZO8mVnAF6CEoPUnKmx-RgFekjEEK79A',
  authDomain: 'poker-night-3bb44.firebaseapp.com',
  projectId: 'poker-night-3bb44',
  appId: '1:349533141381:web:f61f00ee4bbaa536c5ecec'
};
const EMAIL = 'group@pokernight.app'; // the one shared account
const ADMIN = 'admin@pokernight.app'; // only this one can remove things

let fb;
let accessButton;

const isAdmin = () => fb?.auth?.currentUser?.email === ADMIN;
window.pokerIsAdmin = isAdmin;

function refreshAccess() {
  const email = fb?.auth?.currentUser?.email;
  const admin = email === ADMIN;
  if (accessButton) accessButton.textContent = admin ? 'Admin access' : email ? 'Group access' : 'Sign in';
  $('clear').hidden = !admin;
  render();

  // Update the open leaderboard/profile immediately when the role changes.
  if (currentLeaderboardData && !panel.hidden) {
    if (currentProfileId && currentLeaderboardData.players[currentProfileId]) {
      showProfile(currentLeaderboardData, currentProfileId);
    } else {
      showList(currentLeaderboardData);
    }
  }
}

async function load() {
  if (fb) return;
  const url = n => `https://www.gstatic.com/firebasejs/12.0.0/firebase-${n}.js`;
  const [app, auth, fs] = await Promise.all(['app', 'auth', 'firestore-lite'].map(n => import(url(n))));
  const a = app.initializeApp(config);
  fb = {
    ...fs,
    auth: auth.getAuth(a),
    signIn: auth.signInWithEmailAndPassword,
    signOut: auth.signOut,
    onAuthStateChanged: auth.onAuthStateChanged,
    ref: fs.doc(fs.getFirestore(a), 'club', 'data')
  };
  fb.onAuthStateChanged(fb.auth, refreshAccess);
}

// Everything lives in one record: 1 read to view, 1 write to save
async function read() {
  const d = (await fb.getDoc(fb.ref)).data() || {};
  const data = { players: d.players || {}, nights: d.nights || {} };
  suggest(Object.values(data.players).map(p => p.name));
  return data;
}
const write = (payload, fields) => fb.setDoc(fb.ref, payload, { mergeFields: fields });

async function login() {
  await fb.auth.authStateReady();
  if (fb.auth.currentUser) return true;
  const password = prompt('Group password');
  if (!password) return false;
  await fb.signIn(fb.auth, EMAIL, password);
  return true;
}

async function adminLogin() {
  await fb.auth.authStateReady();
  if (fb.auth.currentUser?.email === ADMIN) return true;
  const password = prompt('Admin password');
  if (!password) return false;
  await fb.signIn(fb.auth, ADMIN, password);
  return true;
}

async function manageAccess() {
  await fb.auth.authStateReady();
  const current = fb.auth.currentUser;
  const choice = prompt(
    'Choose access:\n1. Group access (add players and edit starting totals)\n2. Admin access (includes deletion)\n3. Sign out',
    current?.email === ADMIN ? '2' : '1'
  );
  if (choice === '1') {
    if (current?.email === ADMIN) alert('You already have admin access.');
    else await login();
  } else if (choice === '2') {
    await adminLogin();
  } else if (choice === '3' && current) {
    await fb.signOut(fb.auth);
  }
  refreshAccess();
}

const run = fn => async () => {
  try { await load(); await fn(); }
  catch (e) { alert(e.code === 'auth/invalid-credential' ? 'Wrong password' : `Didn't work: ${e.code || e.message}`); }
};

// Name suggestions, kept on the phone
const names = el('datalist', { id: 'names' });
document.body.append(names);
function suggest(list) {
  names.replaceChildren(...list.map(value => el('option', { value })));
  try { localStorage.setItem('poker-names', JSON.stringify(list)); } catch {}
}
try { suggest(JSON.parse(localStorage.getItem('poker-names')) || []); } catch {}
document.addEventListener('focusin', e => {
  if (e.target.matches('#players .card > .row > input')) e.target.setAttribute('list', 'names');
});

const signed = c => (c < 0 ? '−' : '+') + money(c);
const signedCents = v => (/[-−]/.test(v) ? -1 : 1) * cents(v);
const tone = c => c > 0 ? 'up' : c < 0 ? 'down' : '';
const day = t => new Date(t).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' });
const newId = () => 'p' + Math.random().toString(36).slice(2, 10);
const findId = (data, name) => Object.keys(data.players).find(id => data.players[id].name.toLowerCase() === name.toLowerCase());

// Uses the "Send $" amounts already on screen, so tax matches exactly
function results() {
  const sent = document.querySelectorAll('#list .line strong');
  return players
    .map((p, i) => ({ p, name: p.name.trim() || `Player ${i + 1}`, paid: p.buys.reduce((s, v) => s + cents(v), 0), out: cents(p.out) }))
    .filter(r => r.paid || r.out)
    .map((r, k) => ({ ...r, sent: cents(sent[k].textContent) }));
}

async function copy() {
  const list = results();
  if (!list.length) return alert('Nothing to copy yet');
  const text = [`Poker Night, ${day(Date.now())}`, ...list.map(r => `${r.name}: send ${money(r.sent)} (${signed(r.sent - r.paid)})`)].join('\n');
  try { await navigator.clipboard.writeText(text); alert('Copied'); }
  catch { prompt('Copy this', text); }
}

async function save() {
  const list = results();
  const left = list.reduce((s, r) => s + r.paid - r.out, 0);
  if (!list.some(r => r.paid)) return alert('Add buy-ins first');
  if (left > 0) return alert(`${money(left)} isn't cashed out yet`);
  if (list.some(r => !r.p.name.trim())) return alert('Name everyone first');
  if (!await login()) return;
  const data = await read();
  const fresh = list.filter(r => !findId(data, r.name)).map(r => r.name);
  if (fresh.length && !confirm(`Add as new players: ${fresh.join(', ')}?`)) return;

  // Saving again updates the same night until Clear is pressed
  let night = players.find(p => p.night)?.night;
  if (night && data.nights[night] && !confirm(`Update the night saved ${day(+night.slice(1))}? For a new game, tap Cancel, then Clear.`)) return;
  if (!night || !data.nights[night]) night = 'n' + Date.now();

  const net = {}, fields = [`nights.${night}`];
  for (const r of list) {
    let id = findId(data, r.name);
    if (!id) {
      id = newId();
      data.players[id] = { name: r.name, start: 0 };
      fields.push(`players.${id}`);
    }
    net[id] = (net[id] || 0) + r.sent - r.paid;
  }
  await write({ players: data.players, nights: { [night]: net } }, fields);
  players.forEach(p => p.night = night);
  update();
  alert('Night saved ✓');
}

// Players screen
const panel = el('div', { className: 'overlay', hidden: true });
const box = el('div', { className: 'clock' });
let currentLeaderboardData = null;
let currentProfileId = null;
panel.append(box);
document.body.append(panel);

const btn = (textContent, onclick, className = 'soft') => el('button', { textContent, onclick, className });
const head = (title, back) => el('div', { className: 'top' },
  el('h2', { textContent: title }),
  btn(back ? '←' : '✕', back || (() => panel.hidden = true), 'x'));
const row = (label, value, className = '') => el('div', { className: 'line' },
  el('span', { textContent: label }), el('strong', { textContent: value, className }));

function stats(data, id) {
  const start = data.players[id].start || 0;
  const games = Object.keys(data.nights).sort().map(k => data.nights[k][id]).filter(v => v !== undefined);
  let total = start;
  const line = [start, ...games.map(v => total += v)];
  return { games, line, total };
}

function graph(v) {
  if (v.length < 2) v = [v[0], v[0]];
  const hi = Math.max(0, ...v), lo = Math.min(0, ...v);
  const raw = (hi - lo || 400) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = mag * [1, 2, 5, 10].find(m => m * mag >= raw);
  const bottom = Math.floor(lo / step) * step;
  const top = Math.max(Math.ceil(hi / step) * step, bottom + step);
  const y = c => 130 - (c - bottom) / (top - bottom) * 120;
  let axis = '';
  for (let t = bottom; t <= top; t += step) {
    axis += `<line x1="48" x2="296" y1="${y(t)}" y2="${y(t)}" stroke="var(--edge)" ${t ? 'stroke-dasharray="3"' : ''}/>
      <text x="44" y="${y(t) + 4}" text-anchor="end" font-size="11" fill="var(--muted)">${t < 0 ? '−' : ''}${money(t)}</text>`;
  }
  const points = v.map((c, i) => `${48 + i * 248 / (v.length - 1)},${y(c)}`).join(' ');
  return `<svg viewBox="0 0 300 140" width="100%" aria-label="Running total in dollars">${axis}
    <polyline points="${points}" fill="none" stroke="var(--${v.at(-1) < 0 ? 'down' : 'up'})" stroke-width="3"/></svg>`;
}

function nightCard(data, key) {
  const list = Object.entries(data.nights[key])
    .map(([id, net]) => ({ name: data.players[id]?.name || 'Removed player', net }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const card = el('details', { className: 'card' },
    el('summary', { textContent: `${day(+key.slice(1))}, ${list.length} players`, style: 'cursor:pointer' }),
    ...list.map(r => row(r.name, signed(r.net), tone(r.net))));
  if (isAdmin()) {
    card.append(confirmTap(el('button', { textContent: 'Delete night', className: 'soft', style: 'margin-top:10px' }), () => true, run(async () => {
      if (!await adminLogin()) return;
      await fb.updateDoc(fb.ref, { [`nights.${key}`]: fb.deleteField() });
      delete data.nights[key];
      showList(data);
    }), 'Tap again'));
  }
  return card;
}

function showList(data) {
  currentLeaderboardData = data;
  currentProfileId = null;
  const all = Object.entries(data.players)
    .map(([id, p]) => ({ id, name: p.name, total: stats(data, id).total }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  box.replaceChildren(head('Leaderboard'),
    ...all.map(p => {
      const line = row(p.name, signed(p.total), tone(p.total));
      line.style.cursor = 'pointer';
      line.onclick = () => showProfile(data, p.id);
      return line;
    }),
    btn('+ Add player', run(addPlayer)),
    el('p', { className: 'label' }, 'Saved nights'),
    ...Object.keys(data.nights).sort().reverse().map(key => nightCard(data, key)));
}

function showProfile(data, id) {
  currentLeaderboardData = data;
  currentProfileId = id;
  const p = data.players[id];
  const { games, line, total } = stats(data, id);
  const edit = btn(`Starting amount: ${signed(p.start)} (edit)`, run(async () => {
    if (!await login()) return;
    const value = prompt('Starting amount (use - for losses)', p.start / 100);
    if (value === null) return;
    p.start = signedCents(value);
    await write({ players: { [id]: p } }, [`players.${id}`]);
    showProfile(data, id);
  }));
  box.replaceChildren(head(p.name, () => showList(data)),
    el('div', { innerHTML: graph(line) }),
    row('All-time total', signed(total), tone(total)),
    row('Nights played', games.length),
    row('Best night', games.length ? signed(Math.max(...games)) : '–'),
    row('Worst night', games.length ? signed(Math.min(...games)) : '–'),
    edit);
  if (!games.length && isAdmin()) box.append(confirmTap(btn('Remove player'), () => true, run(async () => {
    if (!await adminLogin()) return;
    await fb.updateDoc(fb.ref, { [`players.${id}`]: fb.deleteField() });
    delete data.players[id];
    showList(data);
  }), 'Tap again'));
}

async function addPlayer() {
  if (!await login()) return;
  const name = prompt('Name')?.trim();
  if (!name) return;
  const data = await read();
  if (findId(data, name)) return alert('That name is taken');
  const value = prompt('Winnings from before (use - for losses)', '0');
  if (value === null) return;
  const id = newId();
  data.players[id] = { name, start: signedCents(value) };
  await write({ players: data.players }, [`players.${id}`]);
  showList(data);
}

async function open() {
  box.replaceChildren(head('Loading…'));
  panel.hidden = false;
  showList(await read());
}

// Add the buttons to the page. Sign-in stays available even when no delete controls are shown.
const top = el('div', { className: 'row' });
$('clear').before(top);
accessButton = btn('Sign in', run(manageAccess), '');
top.append(btn('Leaderboard', run(open), ''), accessButton, $('clear'));
$('clear').hidden = true;
refreshAccess();

// Restore an existing Firebase session so the correct controls are shown immediately.
load().then(() => fb.auth.authStateReady()).then(refreshAccess).catch(() => {});
const saveButton = btn('Save night', async () => {
  saveButton.disabled = true;
  await run(save)();
  saveButton.disabled = false;
});
$('status').after(el('div', { className: 'row', style: 'margin-top:12px' }, btn('Copy results', copy), saveButton));
