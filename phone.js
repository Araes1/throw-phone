// What a phone sees after scanning a code on the Mac: a camera for the wall, or the remote.
// This page is only text from a public server. What it does happens in an encrypted channel between the phone and the Mac.
import { readInvitation, connect, sendCamera } from './link.js';

const screen = document.getElementById('screen');
const invitation = readInvitation(location.hash);
// The secret leaves the address bar and the history at once. It is not kept anywhere.
history.replaceState(null, '', location.pathname);

function make(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'on') for (const [event, body] of Object.entries(value)) node.addEventListener(event, body);
    else if (key === 'class') node.className = value;
    else if (key.includes('-') || key === 'role') node.setAttribute(key, value);
    else node[key] = value;
  }
  node.append(...children);
  return node;
}
const button = (text, press, className = '') => make('button', { type: 'button', class: className, on: { click: press } }, text);
const put = (node, text) => { if (node.textContent !== text) node.textContent = text; };
const clock = seconds => {
  const s = Math.max(0, Math.ceil(seconds - 0.001)), pad = n => String(n).padStart(2, '0');
  return s >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`;
};
const show = node => screen.replaceChildren(node);
const say = (title, more) => show(make('div', { class: 'page say' }, make('span', { class: 'word' }, 'Throw'), make('h1', {}, title), make('p', { class: 'dim', role: 'status' }, more)));

function deviceName() {
  const agent = navigator.userAgent;
  if (/iPhone/.test(agent)) return 'iPhone';
  if (/iPad/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1)) return 'iPad';
  const model = /Android [^;)]*; ([^;)]+?)(?: Build|\))/.exec(agent);
  return model && model[1].length > 2 ? model[1].slice(0, 24) : /Android/.test(agent) ? 'Android phone' : 'Browser';
}

let lock = null;
async function stayAwake() { try { lock = await navigator.wakeLock.request('screen'); } catch { lock = null; } }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && lock) stayAwake(); });

const AGAIN = 'To come back, show a new code on the Mac and scan it.';
let link = null, view = null, isOver = false;
function over(title, more = AGAIN) {
  if (isOver) return;
  isOver = true;
  if (view && view.stop) view.stop();
  if (link) link.close();
  say(title, more);
}

// ---------------------------------------------------------------- Camera

async function camera() {
  stayAwake();
  let facing = 'environment', stream = null, sending = null;
  const film = make('video', { muted: true, autoplay: true, playsInline: true, 'aria-label': 'What this camera sees' });
  const state = make('div', { class: 'state', role: 'status' }, 'Starting');
  const flip = button('Flip', async () => { facing = facing === 'environment' ? 'user' : 'environment'; flip.disabled = true; await open(); flip.disabled = false; });
  const stop = button('Stop', () => over('Stopped'));
  const ask = () => navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 25, max: 30 } } });
  async function open() {
    if (stream) stream.getTracks().forEach(track => track.stop());
    try { stream = await ask(); } catch (error) {
      const no = error.name === 'NotAllowedError';
      return over(no ? 'This page may not use the camera' : 'The camera did not start', no ? `Allow the camera for this page in the browser. ${AGAIN}` : AGAIN);
    }
    film.srcObject = stream;
    const track = stream.getVideoTracks()[0];
    track.addEventListener('ended', () => { if (stream && stream.getVideoTracks()[0] === track) over('The camera stopped'); });
    if (sending) await sending.pc.getSenders()[0].replaceTrack(track);
    else sending = await sendCamera(stream, link, 2_500_000);
  }
  view = {
    async message(m) {
      if (m.t === 'answer') { await sending.answer(m.sdp); put(state, 'On the Mac'); view.isOn = true; view.rec(); }
      if (m.t === 'refused') over('The Mac cannot read this camera', 'It needs a browser that sends H.264: Safari on an iPhone, Chrome on Android.');
      if (m.t === 'rec') { view.isRec = m.on === true; view.rec(); }
    },
    rec() { if (view.isOn) { put(state, view.isRec ? 'The Mac is recording' : 'On the Mac'); state.classList.toggle('rec', view.isRec === true); } },
    stop() { if (sending) sending.stop(); if (stream) stream.getTracks().forEach(track => track.stop()); stream = null; },
  };
  show(make('div', { class: 'camera' }, film, state, make('div', { class: 'bar' }, flip, stop)));
  if (!navigator.mediaDevices) return over('This browser has no camera');
  await open();
}

// ---------------------------------------------------------------- Remote

function remote() {
  stayAwake();
  const SVG = 'http://www.w3.org/2000/svg';
  let layout = { w: 16, h: 9, surfaces: [] }, catalog = { effects: [], presets: [] }, now = { s: {} }, at = 0, heard = performance.now();
  let chosen = null, sheet = null, turn = 0, note = '', noteEnds = 0;
  const pending = new Map();

  function order(message, done) {
    const n = ++turn, timer = setTimeout(() => { pending.delete(n); done(false, 'The Mac did not answer.'); }, 6000);
    pending.set(n, (ok, why) => { clearTimeout(timer); done(ok, why); });
    link.send({ ...message, n });
  }
  const complain = why => { note = why || 'That did not work.'; noteEnds = performance.now() + 6000; draw(); };
  const own = () => now.s[chosen];
  const left = one => (one && one.left != null ? Math.max(0, one.left - (one.paused ? 0 : (performance.now() - at) / 1000)) : null);

  // The wall
  const tv = make('span', { class: 'grow dim cut', role: 'status' });
  const black = make('button', { type: 'button', class: 'black' }, 'Hold for blackout');
  let holding = null;
  const letGo = () => { clearTimeout(holding); holding = null; black.classList.remove('held'); };
  const hold = event => {
    if (event.type === 'keydown' && (event.repeat || ![' ', 'Enter'].includes(event.key))) return;
    letGo(); black.classList.add('held');
    holding = setTimeout(() => { letGo(); order({ t: 'black', on: !now.black }, (ok, why) => { if (!ok) complain(why); }); }, 500);
  };
  black.addEventListener('pointerdown', hold); black.addEventListener('keydown', hold);
  for (const end of ['pointerup', 'pointercancel', 'pointerleave', 'keyup', 'blur']) black.addEventListener(end, letGo);
  black.addEventListener('contextmenu', event => event.preventDefault());

  const map = document.createElementNS(SVG, 'svg');
  map.setAttribute('class', 'map'); map.setAttribute('role', 'img'); map.setAttribute('aria-label', 'The surfaces where they are on the wall');
  const tabs = make('div', { class: 'tabs', role: 'group', 'aria-label': 'Surfaces' });
  const head = make('div', { class: 'cut' }), time = make('div', { class: 'time' }), name = make('div', { class: 'name' }), next = make('div', { class: 'dim' }), trouble = make('div', { class: 'note', role: 'alert' });
  const info = make('div', { class: 'now grow' }, head, time, name, next, trouble);
  const source = button('Source', () => openSource(), 'big'), effect = button('Effect', () => openEffect(), 'big');
  const back = button('Back to list', () => {
    const one = own();
    if (one) order({ t: 'finish', s: chosen, a: one.a }, (ok, why) => { if (!ok) complain(why); });
  }, 'main');
  const keys = make('div', { class: 'keys' }, make('div', { class: 'pair' }, source, effect), back);
  const live = make('div', { class: 'page live' }, make('div', { class: 'row' }, make('span', { class: 'word' }, 'Throw'), tv, black), map, tabs, info, keys);

  function choose(id) { chosen = id; note = ''; draw(); }
  function drawMap() {
    const { w, h, surfaces } = layout;
    map.setAttribute('viewBox', `0 0 ${w} ${h}`);
    map.replaceChildren(...surfaces.map(one => {
      const group = document.createElementNS(SVG, 'g'), shape = document.createElementNS(SVG, 'polygon'), text = document.createElementNS(SVG, 'text');
      const xs = one.p.map(p => p[0] * w), ys = one.p.map(p => p[1] * h), wide = Math.max(...xs) - Math.min(...xs), tall = Math.max(...ys) - Math.min(...ys);
      const size = Math.max(40, Math.min(104, wide * 0.75, tall * 0.8));
      shape.setAttribute('points', one.p.map(p => `${p[0] * w},${p[1] * h}`).join(' '));
      text.setAttribute('x', xs.reduce((a, b) => a + b, 0) / xs.length); text.setAttribute('y', ys.reduce((a, b) => a + b, 0) / ys.length + size * 0.35);
      text.setAttribute('font-size', size); text.textContent = one.id;
      group.append(shape, text); group.dataset.id = one.id;
      group.addEventListener('click', () => choose(one.id));
      return group;
    }));
    tabs.replaceChildren(...surfaces.map(s => s.id).sort().map(id => {
      const key = button(id, () => choose(id));
      key.dataset.id = id; key.setAttribute('aria-label', surfaces.find(s => s.id === id).name);
      return key;
    }));
  }
  function draw() {
    const silent = performance.now() - heard > 6500;
    put(tv, silent ? 'Not answering' : now.rec ? '● Rec' : now.tv ? '■ Fire TV' : '');
    put(black, now.black ? 'Hold to show again' : 'Hold for blackout');
    black.classList.toggle('lit', now.black === true);
    for (const group of map.children) {
      const id = group.dataset.id, one = now.s[id];
      group.setAttribute('class', `${id === chosen ? 'chosen' : ''} ${one && one.manual ? 'manual' : ''}`);
    }
    for (const key of tabs.children) {
      const one = now.s[key.dataset.id];
      key.setAttribute('aria-pressed', key.dataset.id === chosen);
      key.classList.toggle('manual', !!(one && one.manual));
    }
    const one = own(), surface = layout.surfaces.find(s => s.id === chosen), seconds = left(one);
    info.classList.toggle('manual-ink', !!(one && one.manual));
    put(head, surface ? surface.name + (one && one.word ? `, ${one.word}` : '') : '');
    time.hidden = seconds == null;
    if (seconds != null) { put(time, clock(seconds)); time.classList.toggle('end', seconds <= 10 && !one.paused); }
    put(name, !surface ? 'Draw a surface on the Mac' : !one || !one.m ? 'Nothing on the wall' : one.m + (one.e ? `, ${one.e}` : ''));
    put(next, one && one.next ? `Then ${one.next} from its start` : '');
    if (note && performance.now() > noteEnds) note = '';
    put(trouble, note);
    source.disabled = !surface; effect.disabled = !one || !one.m;
    back.hidden = !(one && one.manual);
    put(back, one && one.list ? 'Back to list' : 'End');
    if (sheet) sheet.draw();
  }
  setInterval(draw, 250);

  const closeSheet = () => { sheet = null; show(live); draw(); };
  function frame(kind, ...body) {
    const id = chosen, letter = make('span', { class: 'letter' }, id), title = make('span', { class: 'grow title cut' }, layout.surfaces.find(s => s.id === id).name);
    show(make('div', { class: `page sheet ${kind}` }, make('div', { class: 'row' }, letter, title, button('Close', closeSheet)), ...body));
    return id;
  }

  // Source: a video or a camera, and for how long.
  let query = '', isCameras = false, span = 60;
  const strips = new Map();
  function openSource() {
    let picked = null, items = [], asked = 0;
    const list = make('div', { class: 'list grow' }), search = make('input', { class: 'search', type: 'search', placeholder: 'Search', value: query, autocomplete: 'off', autocapitalize: 'off', spellcheck: false, 'aria-label': 'Search videos' });
    const videos = button('Videos', () => { isCameras = false; find(); }), cameras = button('Cameras', () => { isCameras = true; find(); });
    const lengths = [[null, '∞'], [30, '0:30'], [60, '1:00'], [120, '2:00'], [300, '5:00']].map(([value, text]) => {
      const key = button(text, () => { span = value; sheet.draw(); });
      key.setAttribute('aria-label', value == null ? 'Until I change it' : text);
      return { key, value };
    });
    const why = make('div', { class: 'why dim' });
    const go = button('', () => {
      go.disabled = true; put(go, 'Preparing');
      order({ t: 'throw', s: id, m: picked, d: span }, (ok, reason) => { if (ok) { chosen = id; closeSheet(); } else { put(why, reason); sheet.isFailed = true; picked = null; sheet.draw(); } });
    }, 'main');
    const id = frame('source', make('div', { class: 'pair two' }, videos, cameras), search, list, make('div', { class: 'lengths' }, ...lengths.map(l => l.key)), why, go);
    function find() {
      videos.setAttribute('aria-pressed', !isCameras); cameras.setAttribute('aria-pressed', isCameras);
      search.hidden = isCameras;
      asked = ++turn;
      link.send({ t: 'find', q: isCameras ? '' : query, k: isCameras ? 'camera' : 'clip', n: asked });
    }
    let typing = null;
    search.addEventListener('input', () => { query = search.value.slice(0, 80); clearTimeout(typing); typing = setTimeout(find, 180); });
    sheet = {
      found(m) {
        if (m.n !== asked) return;
        items = m.items;
        list.replaceChildren(...items.map(item => {
          const row = make('button', { type: 'button', class: `item ${isCameras ? 'plain' : ''}`, on: { click: () => { picked = item.id; sheet.isFailed = false; sheet.draw(); } } }, make('span', { class: 'cut' }, item.name), make('span', { class: 'long' }, item.len == null ? '' : clock(item.len)));
          row.dataset.id = item.id;
          if (strips.has(item.id)) row.prepend(make('img', { alt: '', src: strips.get(item.id) }));
          return row;
        }));
        if (!items.length) list.append(make('p', { class: 'dim' }, isCameras ? 'No camera is connected.' : query ? 'Nothing is called like that.' : 'Link a folder on the Mac first.'));
        else if (m.more > 0) list.append(make('p', { class: 'dim' }, `${m.more} more. Search to find them.`));
        if (!items.some(item => item.id === picked)) picked = null;
        list.scrollTop = 0;
        sheet.draw();
      },
      strip(m) { const row = [...list.children].find(r => r.dataset.id === m.id); if (row && !row.querySelector('img')) row.prepend(make('img', { alt: '', src: strips.get(m.id) })); },
      draw() {
        for (const row of list.children) if (row.dataset.id) row.setAttribute('aria-pressed', row.dataset.id === picked);
        for (const { key, value } of lengths) key.setAttribute('aria-pressed', value === span);
        const one = now.s[id];
        if (!sheet.isFailed) put(why, one && one.after ? `Cuts into the list. Then ${one.after} plays from its start.` : 'It goes on the wall at once.');
        if (go.textContent !== 'Preparing' || sheet.isFailed) { go.disabled = !picked; put(go, `Throw to ${id}`); }
      },
    };
    sheet.draw();
    find();
  }

  // Effect: on what is on the wall now. The clock goes on.
  function openEffect() {
    const pads = make('div', { class: 'pads grow' }), why = make('div', { class: 'note', role: 'alert' });
    const id = frame('effect', pads, why);
    const all = [{ id: 'original', name: 'No effect' }, ...catalog.effects, ...catalog.presets];
    for (const fx of all) {
      const key = button(fx.name, () => { const one = now.s[id]; if (one) order({ t: 'effect', s: id, a: one.a, e: fx.id }, (ok, reason) => put(why, ok ? '' : reason)); }, 'cut');
      key.dataset.id = fx.id; pads.append(key);
    }
    sheet = { draw() { const one = now.s[id]; for (const key of pads.children) key.setAttribute('aria-pressed', !!one && (one.p ? key.dataset.id === one.p : key.dataset.id === one.k)); } };
    sheet.draw();
  }

  view = {
    message(m) {
      heard = performance.now();
      if (m.t === 'map') {
        layout = m;
        if (!m.surfaces.some(s => s.id === chosen)) { chosen = m.surfaces.length ? m.surfaces.map(s => s.id).sort()[0] : null; if (sheet) closeSheet(); }
        drawMap(); draw();
      } else if (m.t === 'catalog') catalog = m;
      else if (m.t === 'state') { now = m; at = performance.now(); draw(); }
      else if (m.t === 'found') { if (sheet && sheet.found) sheet.found(m); }
      else if (m.t === 'strip' && /^[A-Za-z0-9+/=]+$/.test(m.jpg)) {
        if (strips.size > 300) strips.delete(strips.keys().next().value);
        strips.set(m.id, `data:image/jpeg;base64,${m.jpg}`);
        if (sheet && sheet.strip) sheet.strip(m);
      } else if (m.t === 'done') { const done = pending.get(m.n); pending.delete(m.n); if (done) done(m.ok === true, m.why); }
    },
  };
  show(live);
}

// ---------------------------------------------------------------- In

if (window.top !== window.self) say('Open this page on its own', 'It does not work inside another page.');
else if (!invitation) say('Scan the code on the Mac', 'In Throw, press Phones and point this phone’s camera at the code. Each code works once.');
else if (!window.RTCPeerConnection) say('This browser cannot connect', 'Use Safari on an iPhone or Chrome on Android.');
else {
  const name = deviceName(), role = invitation.role;
  say('Connecting', 'This phone and the Mac have to be on the same Wi-Fi.');
  const slow = setTimeout(() => over('The Mac does not answer', `Both have to be on the same Wi-Fi, and a guest network may keep them apart. ${AGAIN}`), 15000);
  connect(invitation, name, {
    onState(state) {
      if (state === 'asking') { clearTimeout(slow); say('Allow it on the Mac', role === 'control' ? `“${name}” is asking to be the remote.` : `“${name}” is asking to be a camera. It never uses the microphone.`); }
      if (state === 'approved') { if (role === 'control') remote(); else camera(); }
      if (state === 'closed') { clearTimeout(slow); over('Not connected'); }
    },
    onMessage(message) { if (view && !isOver) view.message(message); },
  }).then(made => { link = made; }, () => { clearTimeout(slow); over('It could not connect'); });
}
