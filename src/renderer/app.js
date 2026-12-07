'use strict';

const api = window.launcher;
async function openLink(url) {
    try {
        const result = await api.openExternal(url);
        if (!result.ok) toast('warn', 'A hivatkozás nem nyitható meg', 'Csak az engedélyezett, biztonságos webcímek nyithatók meg.');
    } catch { toast('warn', 'A böngésző nem nyitható meg', 'Próbáld újra később.'); }
}
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

// ── Ikonok ──────────────────────────────────────────────────────────────────
const ICONS = {
    minimize: '<path d="M5 12h14"/>',
    maximize: '<rect x="5" y="5" width="14" height="14" rx="1.5"/>',
    restore: '<rect x="4.5" y="8.5" width="11" height="11" rx="1.5"/><path d="M8.5 8.5V6A1.5 1.5 0 0 1 10 4.5h8A1.5 1.5 0 0 1 19.5 6v8a1.5 1.5 0 0 1-1.5 1.5h-2.5"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    refresh: '<path d="M19.5 10.5A7.5 7.5 0 0 0 6 6.3L4 8.5"/><path d="M4 4v4.5h4.5"/><path d="M4.5 13.5A7.5 7.5 0 0 0 18 17.7l2-2.2"/><path d="M20 20v-4.5h-4.5"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    chat: '<path d="M20.5 11.5a8 8 0 0 1-11.7 7.1L4 20l1.4-4.6a8 8 0 1 1 15.1-3.9z"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9s1.3-6.3 3.8-9z"/>',
    book: '<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5z"/><path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3"/>',
    cart: '<circle cx="9" cy="20" r="1.3"/><circle cx="17" cy="20" r="1.3"/><path d="M3 4h2.5l2.2 11h10.6l2-8H6.7"/>',
    folder: '<path d="M3.5 7.5a2 2 0 0 1 2-2h3.8l2 2h7.2a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
    trash: '<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l.9 12.1a2 2 0 0 0 2 1.9h5.2a2 2 0 0 0 2-1.9L17.5 7M10 11v6M14 11v6"/>',
    checkCircle: '<circle cx="12" cy="12" r="9"/><path d="M8 12.3l2.7 2.7L16 9.5"/>',
    alert: '<path d="M10.3 4.2L2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z"/><path d="M12 9.5v4.5M12 17v.2"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.8v.2"/>',
    xCircle: '<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>',
    sparkle: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/>',
    external: '<path d="M14 4h6v6M20 4l-8.5 8.5"/><path d="M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
};

function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    for (const [k, v] of Object.entries({
        viewBox: '0 0 24 24', class: 'i', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8',
        'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
    })) svg.setAttribute(k, v);
    svg.innerHTML = ICONS[name] || '';
    return svg;
}

// ── DOM-segéd: h('div', { class, text, onclick }, ...gyerekek) ─────────────
function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat()) {
        if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
    }
    return el;
}

// ── Formázás ────────────────────────────────────────────────────────────────
const MONTHS = ['január', 'február', 'március', 'április', 'május', 'június', 'július', 'augusztus', 'szeptember', 'október', 'november', 'december'];

function fmtDate(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || '');
    return m ? `${m[1]}. ${MONTHS[Number(m[2]) - 1] || m[2]} ${Number(m[3])}.` : (s || '');
}

function fmtDateTime(ms) {
    const d = new Date(ms);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}. ${p(d.getMonth() + 1)}. ${p(d.getDate())}. ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function fmtBytes(n) {
    if (!n) return '0 MB';
    const gb = n / 1024 ** 3;
    return gb >= 1 ? `${gb.toFixed(1).replace('.', ',')} GB` : `${Math.max(1, Math.round(n / 1024 ** 2))} MB`;
}

function fmtDuration(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const p = (n) => String(n).padStart(2, '0');
    return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

// magyar névelő: a / az
const az = (word) => (/^[aáeéiíoóöőuúüű]/i.test(word) ? 'az' : 'a');

// Hír szövege: üres sor = új bekezdés, "- " kezdetű sorok = lista, **félkövér**. Nincs HTML-beszúrás.
function inline(line) {
    const frag = document.createDocumentFragment();
    for (const part of line.split(/(\*\*[^*]+\*\*)/)) {
        if (!part) continue;
        frag.append(/^\*\*[^*]+\*\*$/.test(part) ? h('strong', { text: part.slice(2, -2) }) : part);
    }
    return frag;
}

function richText(text) {
    const frag = document.createDocumentFragment();
    for (const block of String(text || '').replace(/\r/g, '').split(/\n{2,}/)) {
        const lines = block.split('\n').filter((l) => l.trim());
        if (!lines.length) continue;
        if (lines.every((l) => /^\s*[-•]\s+/.test(l))) {
            frag.append(h('ul', {}, lines.map((l) => h('li', {}, inline(l.replace(/^\s*[-•]\s+/, ''))))));
        } else {
            const p = h('p');
            lines.forEach((l, i) => { if (i) p.append(h('br')); p.append(inline(l)); });
            frag.append(p);
        }
    }
    return frag;
}

// Kép, vagy ha nincs / nem tölthető be: fayRPG "márka" háttér.
function art(variant) {
    return h('div', { class: `art art-${variant}` }, h('div', { class: 'art-word' }, 'fay', h('span', { text: 'RPG' })));
}

function cover(url, variant) {
    if (!url) return art(variant);
    const img = h('img', { src: url, alt: '', draggable: 'false' });
    img.addEventListener('error', () => img.replaceWith(art(variant)), { once: true });
    return img;
}

// ── Állapot ─────────────────────────────────────────────────────────────────
const S = {
    version: '',
    packaged: false,
    server: { name: 'fayRPG', address: '' },
    links: {},
    settings: {},
    fivem: { checking: true },
    game: { state: 'idle', since: null },
    launch: { state: 'idle', code: null },
    auth: { state: 'none' },
    channel: 'stable',
    status: { online: null },
    news: { items: [], source: null },
    update: { state: 'none' },
    install: null,
    serial: null,
    identity: null,
    page: 'home',
    hero: 0,
};

// ── Értesítések ─────────────────────────────────────────────────────────────
function toast(kind, title, text, ms = 5000) {
    const icons = { ok: 'checkCircle', warn: 'alert', bad: 'xCircle', info: 'info' };
    const el = h('div', { class: `toast ${kind}` }, icon(icons[kind] || 'info'),
        h('div', {}, h('strong', { text: title }), text ? h('span', { text }) : null));
    const box = $('#toasts');
    box.append(el);
    while (box.children.length > 4) box.firstElementChild.remove();
    setTimeout(() => {
        el.classList.add('out');
        setTimeout(() => el.remove(), 220);
    }, ms);
}

// ── Modal ───────────────────────────────────────────────────────────────────
let modalResolve = null;
let modalLocked = false;

function openModal(content, { narrow = false, locked = false } = {}) {
    const box = $('#modal-box');
    box.className = `modal-box${narrow ? ' narrow' : ''}`;
    box.replaceChildren(content);
    box.scrollTop = 0;
    modalLocked = locked;
    $('#modal').hidden = false;
    const focus = box.querySelector('.modal-actions .btn-primary, .modal-actions .btn-danger') || box.querySelector('button');
    if (focus) focus.focus();
}

function closeModal(result = false) {
    $('#modal').hidden = true;
    $('#modal-box').replaceChildren();
    modalLocked = false;
    const resolve = modalResolve;
    modalResolve = null;
    if (resolve) resolve(result);
}

const modalOpen = () => !$('#modal').hidden;

function confirmModal({ title, text, ok = 'Rendben', cancel = 'Mégse', danger = false }) {
    if (modalResolve) closeModal(false);
    return new Promise((resolve) => {
        openModal(h('div', { class: 'modal-body' },
            h('h2', { text: title }),
            h('div', { class: 'modal-text' }, richText(text)),
            h('div', { class: 'modal-actions' },
                cancel ? h('button', { class: 'btn btn-ghost', onclick: () => closeModal(false) }, cancel) : null,
                h('button', { class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, onclick: () => closeModal(true) }, ok))),
        { narrow: true });
        modalResolve = resolve;
    });
}

function openNews(n) {
    markSeen([n.id]);
    openModal(h('div', {},
        h('button', { class: 'icon-btn modal-close', title: 'Bezárás', onclick: () => closeModal() }, icon('close')),
        n.image ? h('div', { class: 'modal-cover' }, cover(n.image, 'card')) : null,
        h('div', { class: 'modal-body' },
            h('div', { class: 'meta' }, h('span', { class: 'tag', text: n.tag }), h('span', { class: 'date', text: fmtDate(n.date) })),
            h('h2', { text: n.title }),
            h('div', { class: 'modal-text' }, richText(n.body || n.summary)),
            n.url ? h('div', { class: 'modal-actions' },
                h('button', { class: 'btn btn-primary', onclick: () => openLink(n.url) }, 'Megnyitás böngészőben', icon('external'))) : null)));
}

// Tiltás: a szerver már a Játék gombnál jelzi (indok, lejárat, admin), a FiveM el sem indul.
function showBan(res) {
    const row = (label, value) => h('p', {}, h('strong', { text: `${label}: ` }), value);
    openModal(h('div', { class: 'modal-body' },
        h('h2', { text: 'Ki lettél tiltva a szerverről!' }),
        h('div', { class: 'modal-text' },
            row('Indok', res.reason || res.message || 'Nincs megadva'),
            row('Lejár', res.expire ? fmtDateTime(res.expire * 1000) : 'Soha (örökös tiltás)'),
            res.admin ? row('Adminisztrátor', res.admin) : null,
            S.links.discord ? h('p', { text: 'Fellebbezést a Discord szerverünkön nyújthatsz be.' }) : null,
            h('p', { class: 'muted', text: `Serial: ${S.serial || '?'}` })),
        h('div', { class: 'modal-actions' },
            S.links.discord ? h('button', { class: 'btn btn-ghost', onclick: () => openLink(S.links.discord) }, icon('chat'), 'Discord') : null,
            h('button', { class: 'btn btn-primary', onclick: () => closeModal() }, 'Rendben'))),
    { narrow: true });
}

function showTerms(thenPlay = false) {
    const rulesUrl = S.links.rules || S.links.discord || S.links.website;
    openModal(h('div', { class: 'modal-body' },
        h('h2', { text: `Üdv ${az(S.server.name)} ${S.server.name} launcherben!` }),
        h('div', { class: 'modal-text' }, richText(
            'Mielőtt először csatlakozol, kérjük, olvasd el a szerver szabályzatát.\n\n'
            + 'A **Játék** gombbal történő csatlakozással elfogadod a szabályzatot és az adatkezelési feltételeket. '
            + 'A szabályok megszegése kitiltással járhat.')),
        h('div', { class: 'modal-actions' },
            rulesUrl ? h('button', { class: 'btn btn-ghost', onclick: () => openLink(rulesUrl) }, icon('book'), 'Szabályzat') : null,
            h('button', {
                class: 'btn btn-primary',
                onclick: async () => {
                    S.settings = await api.acceptTerms();
                    closeModal();
                    if (thenPlay) onPlay();
                },
            }, 'Elolvastam, elfogadom'))),
    { narrow: true, locked: true });
}

// ── Navigáció ───────────────────────────────────────────────────────────────
function go(page) {
    if (!$(`#page-${page}`)) page = 'home';
    S.page = page;
    $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.page === page));
    $$('.page').forEach((p) => p.classList.toggle('active', p.id === `page-${page}`));
    if (page === 'news') markSeen(S.news.items.map((n) => n.id));
    if (page === 'settings') refreshCacheSize();
}

// ── Hírek ───────────────────────────────────────────────────────────────────
const SEEN_KEY = 'fay.seenNews';

function seenIds() {
    try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]')); } catch { return new Set(); }
}

function markSeen(ids) {
    const seen = seenIds();
    ids.forEach((id) => seen.add(id));
    try { localStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-200))); } catch { /* nem kritikus */ }
    renderNewsBadge();
}

function renderNewsBadge() {
    const seen = seenIds();
    $('#news-badge').hidden = S.news.source === 'bundled' || S.news.items.every((n) => seen.has(n.id));
}

const heroItems = () => S.news.items.slice(0, 5);
let heroTimer = null;
let heroPaused = false;

function renderHero() {
    const items = heroItems();
    if (S.hero >= items.length) S.hero = 0;
    const n = items[S.hero] || null;

    const media = $('#hero-media');
    const key = n ? `${n.id}|${n.image}` : 'none';
    if (media.dataset.key !== key) {
        media.dataset.key = key;
        const layer = h('div', { class: 'hero-layer' }, n && n.image ? cover(n.image, 'hero') : art('hero'));
        media.append(layer);
        requestAnimationFrame(() => requestAnimationFrame(() => layer.classList.add('show')));
        const old = Array.from(media.children).slice(0, -1);
        setTimeout(() => old.forEach((el) => el.remove()), 800);
    }

    $('#hero-tag').textContent = n ? n.tag : '';
    $('#hero-date').textContent = n ? fmtDate(n.date) : '';
    $('#hero-title').textContent = n ? n.title : `Üdv ${az(S.server.name)} ${S.server.name} szerveren!`;
    $('#hero-summary').textContent = n ? (n.summary || n.body.split('\n')[0]) : 'Hírek betöltése…';
    $('#hero-read').hidden = !n || !(n.body || n.url);

    const dots = $('#hero-dots');
    dots.replaceChildren(...(items.length > 1 ? items.map((_, i) => h('button', {
        class: i === S.hero ? 'active' : null,
        title: `${i + 1}. hír`,
        onclick: () => { S.hero = i; renderHero(); restartHeroTimer(); },
    })) : []));
}

function restartHeroTimer() {
    clearInterval(heroTimer);
    heroTimer = setInterval(() => {
        if (heroPaused || modalOpen() || S.page !== 'home' || document.hidden) return;
        const count = heroItems().length;
        if (count < 2) return;
        S.hero = (S.hero + 1) % count;
        renderHero();
    }, 8000);
}

function renderMiniNews() {
    const list = $('#mini-news');
    const items = S.news.items.slice(0, 6);
    list.replaceChildren(...(items.length ? items.map((n) => h('li', {},
        h('button', { onclick: () => openNews(n) },
            h('div', { class: 'thumb' }, cover(n.image, 'thumb')),
            h('div', { class: 'mini-text' },
                h('span', { class: 'mini-title', text: n.title }),
                h('span', { class: 'date', text: fmtDate(n.date) })))))
        : [h('li', { class: 'empty', text: 'Még nincsenek hírek.' })]));
}

function renderNewsGrid() {
    const items = S.news.items;
    $('#news-grid').replaceChildren(...(items.length ? items.map((n) => h('button', { class: 'news-card', onclick: () => openNews(n) },
        h('div', { class: 'cover' }, cover(n.image, 'card')),
        h('div', { class: 'body' },
            h('div', { class: 'meta' }, h('span', { class: 'tag', text: n.tag }), h('span', { class: 'date', text: fmtDate(n.date) })),
            h('h3', { text: n.title }),
            n.summary ? h('p', { text: n.summary }) : null)))
        : [h('div', { class: 'empty-state', text: 'Még nincsenek hírek.' })]));

    $('#news-source').textContent = {
        cache: 'A szerver most nem elérhető, a legutóbb letöltött hírek láthatók.',
        bundled: 'A hírek most nem érhetők el.',
    }[S.news.source] || '';
}

function renderNews() {
    renderHero();
    renderMiniNews();
    renderNewsGrid();
    renderNewsBadge();
}

// ── Szerver-státusz ─────────────────────────────────────────────────────────
function renderStatus() {
    const st = S.status || {};
    const online = st.online === true;
    $('#status-dot').className = `dot ${online ? 'ok' : st.online === false ? 'bad' : 'wait'}`;
    $('#status-text').textContent = online ? 'Online' : st.online === false ? 'Offline' : 'Kapcsolódás…';
    $('#players-num').textContent = online ? st.players : '–';
    $('#players-max').textContent = online && st.maxPlayers ? `/ ${st.maxPlayers} játékos` : '';
    $('#players-meter').style.width = online && st.maxPlayers ? `${Math.min(100, (st.players / st.maxPlayers) * 100)}%` : '0%';
    $('#stat-queue').textContent = online && st.queue != null ? `${st.queue} fő` : '–';
    $('#stat-ping').textContent = online && st.ping != null ? `${st.ping} ms` : '–';

    $('#play-info-title').textContent = S.server.name;
    $('#play-info-sub').textContent = online
        ? `${st.players}/${st.maxPlayers} játékos online${st.queue ? ` · ${st.queue} fő a sorban` : ''}`
        : st.online === false ? 'A szerver nem elérhető' : 'Szerver keresése…';
}

// ── FiveM + Játék gomb ──────────────────────────────────────────────────────
function renderFivem() {
    const f = S.fivem;
    const state = $('#fivem-state');
    if (f.checking) {
        state.className = 'fivem-state';
        state.replaceChildren('FiveM keresése…');
    } else if (f.path) {
        state.className = 'fivem-state ok';
        state.replaceChildren(icon('checkCircle'), 'FiveM telepítve');
    } else {
        state.className = 'fivem-state bad';
        state.replaceChildren(icon('alert'), 'A FiveM nincs telepítve');
    }

    $('#fivem-path').textContent = f.checking ? 'Keresés…' : (f.path || 'Nem található');
    const mode = $('#fivem-mode');
    mode.textContent = f.checking ? '' : f.path ? (f.custom ? 'Egyéni' : 'Automatikus') : 'Hiányzik';
    mode.className = `pill ${f.path ? 'ok' : f.checking ? '' : 'bad'}`;
    $('#fivem-open').disabled = !f.path;
    $('#fivem-reset').disabled = !S.settings.fivemPath;
    $('#cache-clear').disabled = !f.path;
    $('#logs-fivem').disabled = !f.path;
    renderPlay();
}

function renderPlay() {
    const inst = S.install;
    let mode = 'play';
    let label = 'JÁTÉK';
    let sub = `Csatlakozás: ${S.server.name}`;
    let disabled = false;
    let progress = 0;

    if (inst && ['downloading', 'verifying', 'running'].includes(inst.state)) {
        mode = 'install';
        disabled = true;
        if (inst.state === 'downloading') {
            label = inst.percent != null ? `LETÖLTÉS · ${inst.percent}%` : 'LETÖLTÉS…';
            sub = 'FiveM telepítő';
            progress = inst.percent || 0;
        } else if (inst.state === 'verifying') {
            label = 'ELLENŐRZÉS…';
            sub = 'Digitális aláírás ellenőrzése';
        } else {
            label = 'TELEPÍTÉS…';
            sub = 'Kövesd a FiveM telepítő lépéseit';
        }
    } else if (S.fivem.checking) {
        disabled = true;
        sub = 'FiveM keresése…';
    } else if (!S.fivem.path) {
        mode = 'install';
        label = 'FIVEM TELEPÍTÉSE';
        sub = 'A játékhoz FiveM szükséges';
    } else if (['checking', 'authenticating', 'starting', 'waiting-process'].includes(S.launch.state)) {
        mode = 'launching';
        disabled = true;
        label = S.launch.state === 'authenticating' ? 'HITELESÍTÉS…' : 'INDÍTÁS…';
        sub = { checking: 'FiveM ellenőrzése', authenticating: 'A szerver válaszára várunk', starting: 'FiveM megnyitása', 'waiting-process': 'A FiveM elindulására várunk' }[S.launch.state];
    } else if (S.game.state === 'running') {
        mode = 'running';
        label = 'ÚJRACSATLAKOZÁS';
        sub = S.auth.state === 'authenticated' ? `FiveM fut · ${fmtDuration(Date.now() - (S.game.since || Date.now()))}` : 'Új hitelesítés és csatlakozás szükséges';
        if (S.launch.state === 'process-unknown') sub = 'A FiveM állapota most nem ellenőrizhető';
    } else if (S.launch.state === 'error') {
        label = 'ÚJRAPRÓBÁLÁS';
        sub = S.launch.code === 'AUTH_UNAVAILABLE' ? 'A hitelesítés nem érhető el' : S.launch.code === 'START_TIMEOUT' ? 'A FiveM nem indult el időben' : 'Az előző indítás nem sikerült';
    }

    if (S.auth.state === 'pairing-required' && !disabled) {
        label = 'PÁROSÍTÁS';
        sub = 'Add meg a FiveM képernyőjén látható kódot';
    }
    const btn = $('#play-btn');
    btn.dataset.mode = mode;
    btn.disabled = disabled;
    $('#play-label').textContent = label;
    $('#play-sub').textContent = sub;
    $('#play-progress').style.width = `${progress}%`;
    renderFooterStatus();
}

// Lábléc folyamat-sáv: FiveM-telepítés / launcher-frissítés / csatlakozás állapota (mint a SeeRPG-nél).
function renderFooterStatus() {
    const inst = S.install;
    const upd = S.update || {};
    let text = null;
    let pct = null;   // null = határozatlan (pörgő) sáv
    if (inst && inst.state === 'downloading') { text = 'FiveM telepítő letöltése'; pct = inst.percent ?? null; }
    else if (inst && inst.state === 'verifying') { text = 'Digitális aláírás ellenőrzése'; }
    else if (inst && inst.state === 'running') { text = 'FiveM telepítése folyamatban…'; }
    else if (upd.state === 'downloading') { text = 'Launcher-frissítés letöltése'; pct = upd.percent ?? null; }
    else if (S.check && S.check.text) { text = S.check.text; pct = S.check.percent ?? null; }   // indítás előtti ellenőrzés (programok / TPM / RPF)
    else if (['checking', 'authenticating', 'starting', 'waiting-process'].includes(S.launch.state)) {
        text = S.launch.state === 'authenticating' ? 'Hitelesítés folyamatban…' : 'FiveM indítása folyamatban…';
    }

    const bar = $('#footer-status');
    if (!text) { bar.hidden = true; return; }
    bar.hidden = false;
    $('#footer-status-text').textContent = pct != null ? `${text} · ${pct}%` : text;
    const indet = pct == null;
    bar.classList.toggle('indet', indet);
    $('#footer-status-fill').style.width = indet ? '' : `${Math.max(0, Math.min(100, pct))}%`;
}

async function onPlay() {
    if (S.auth.state === 'pairing-required') return showPairing();
    if (!S.fivem.path) return onInstallFiveM();
    if (['checking', 'authenticating', 'starting', 'waiting-process'].includes(S.launch.state)) return;
    if (!S.settings.termsAcceptedAt) return showTerms(true);
    if (S.status.online === false) {
        const go = await confirmModal({
            title: 'A szerver nem elérhető',
            text: `${az(S.server.name) === 'az' ? 'Az' : 'A'} ${S.server.name} szerver most nem válaszol, lehet, hogy éppen újraindul. Mégis elindítod a FiveM-et?`,
            ok: 'Indítás mégis',
        });
        if (!go) return;
    }

    const wasRunning = S.game.state === 'running';
    const res = await api.play();
    if (!res.ok) {
        if (res.code === 'NO_FIVEM') toast('bad', 'A FiveM nem található', 'Telepítsd a FiveM-et, vagy add meg az elérési útját a Beállításokban.');
        else if (res.code === 'BANNED') showBan(res);
        else if (res.code === 'INTEGRITY') toast('bad', 'Nem engedélyezett program fut', res.message || 'Zárd be a HTTP-elemző / dumper programot, majd próbáld újra.', 12000);
        else if (res.code === 'OUTDATED') toast('warn', 'Elavult a launcher', res.message, 8000);
        else if (res.code !== 'BUSY') toast('bad', 'Az indítás nem sikerült', res.message || 'Próbáld újra.');
        return;
    }
    if (res.pairingRequired) return showPairing();
    if (res.warning) toast('warn', 'Figyelem', res.warning, 8000);
    else if (wasRunning) toast('info', 'Újracsatlakozás…', 'A futó FiveM átkapcsol a szerverre.');
    else toast('ok', 'A FiveM indul…', `Csatlakozás: ${S.server.address}`);
}

function showPairing() {
    const input = h('input', { type: 'text', maxlength: '19', placeholder: 'ABCD-1234-EF56-7890', 'aria-label': 'FiveM párosítási kód' });
    input.className = 'pairing-code';
    const submit = h('button', { class: 'btn btn-primary', text: 'Párosítás', onclick: async () => {
        submit.disabled = true;
        try {
            const result = await api.pair(input.value.trim());
            if (result.ok) { closeModal(true); toast('ok', 'Sikeres párosítás', 'A FiveM folytatja a csatlakozást.'); }
            else toast('bad', 'A párosítás nem sikerült', result.message);
        } catch { toast('bad', 'A párosítás nem sikerült', 'Próbáld újra.'); }
        finally { submit.disabled = false; }
    } });
    openModal(h('div', { class: 'modal-body' }, h('h2', { text: 'FiveM párosítása' }),
        h('p', { text: 'A FiveM csatlakozási képernyőjén megjelenő kódot add meg itt. Csak a saját játékod kódját használd; két percig érvényes.' }), input,
        h('div', { class: 'modal-actions' }, h('button', { class: 'btn btn-ghost', text: 'Később', onclick: () => closeModal(false) }), submit)));
    input.focus();
}

async function onInstallFiveM() {
    const ok = await confirmModal({
        title: 'FiveM telepítése',
        text: 'A játékhoz a **FiveM** kliens szükséges. A launcher letölti a hivatalos telepítőt (runtime.fivem.net), ellenőrzi a digitális aláírását, majd elindítja.\n\n'
            + 'A FiveM-hez megvásárolt **GTA V** kell (Steam, Epic Games vagy Rockstar Games Launcher).',
        ok: 'Letöltés és telepítés',
    });
    if (!ok) return;
    const res = await api.installFiveM();
    if (!res.ok && res.message) toast('bad', 'A FiveM telepítése nem sikerült', res.message);
}

// ── Beállítások ─────────────────────────────────────────────────────────────
const LINKS = [
    ['discord', 'Discord', 'chat'],
    ['website', 'Weboldal', 'globe'],
    ['shop', 'Webshop', 'cart'],
    ['rules', 'Szabályzat', 'book'],
];

function renderLinks() {
    const present = LINKS.filter(([key]) => S.links[key]);
    $('#socials').replaceChildren(...present.map(([key, label, ic]) =>
        h('button', { class: `social ${key}`, onclick: () => openLink(S.links[key]) }, icon(ic), label)));
    $('#about-links').replaceChildren(...present.map(([key, label, ic]) =>
        h('button', { class: 'btn btn-ghost btn-sm', onclick: () => openLink(S.links[key]) }, icon(ic), label)));
}

function renderSettings() {
    const guardState = S.guard?.state || 'idle';
    $('#about-guard').textContent = ({
        idle: 'Játékindításra vár', connecting: 'Kapcsolódás…', 'waiting-game': 'A játékfolyamat indulására vár',
        monitoring: 'Megfigyelés aktív', unavailable: 'Nem aktív — a driver vagy a hozzáférés nem érhető el',
    })[guardState] || 'Nem aktív';
    if (guardState === 'monitoring' && S.guard.observations) $('#about-guard').textContent += ` · ${S.guard.observations} esemény`;
    if (guardState === 'monitoring' && S.guard.signatureChecks) $('#about-guard').textContent += ` · ${S.guard.signatureChecks} aláírásvizsgálat`;
    $$('#after-launch button').forEach((b) => b.classList.toggle('active', b.dataset.value === S.settings.afterLaunch));
    $('#autostart').checked = !!S.settings.autostart;
    $('#about-version').textContent = `Verzió: ${S.version} · ${S.channel}${S.packaged ? '' : ' · helyi fejlesztés'}`;
    $('#about-serial').textContent = S.serial || '–';
    $('#about-identity').textContent = !S.identity ? 'Azonosító ellenőrzése…' : S.identity.strong ? 'Hardveradatokból képzett azonosító' : 'Tartalék azonosító; támogatási ellenőrzés szükséges lehet';
    $('#about-auth').textContent = { none: 'Még nincs hitelesítve', authenticating: 'Hitelesítés folyamatban…', 'pairing-required': 'Add meg a FiveM párosítási kódját', authenticated: 'Hitelesített munkamenet', rejected: 'A munkamenet megszűnt', 'reauth-required': 'Új hitelesítés szükséges', disabled: 'Hitelesítés kikapcsolva' }[S.auth.state] || 'Még nincs hitelesítve';
    $('#update-check').disabled = !S.packaged;
}

async function refreshCacheSize() {
    if (!S.fivem.path) { $('#cache-size').textContent = ''; return; }
    const size = await api.cacheSize();
    $('#cache-size').textContent = size ? `Jelenleg: ${fmtBytes(size)}.` : '';
}

async function onClearCache() {
    const ok = await confirmModal({
        title: 'FiveM cache törlése',
        text: 'Törlöd a FiveM ideiglenes fájljait (**cache**, **server-cache**, **server-cache-priv**)?\n\n'
            + 'A következő csatlakozáskor a szerver fájljai újra letöltődnek. A GTA V fájljai és a beállításaid megmaradnak.',
        ok: 'Törlés',
        danger: true,
    });
    if (!ok) return;
    const btn = $('#cache-clear');
    btn.disabled = true;
    try {
        const res = await api.clearCache();
        if (res.ok) toast('ok', 'Cache törölve', `${fmtBytes(res.freed)} felszabadítva.`);
        else toast('bad', 'A cache törlése nem sikerült', res.message || `Nem törölhető: ${(res.failed || []).join(', ')}. Zárd be a FiveM-et, és próbáld újra.`);
    } finally {
        btn.disabled = !S.fivem.path;
        refreshCacheSize();
    }
}

// ── Frissítés ───────────────────────────────────────────────────────────────
let manualUpdateCheck = false;

function renderUpdate() {
    const u = S.update || {};
    $('#update-banner').hidden = u.state !== 'ready';
    if (u.state === 'ready') $('#update-text').textContent = `Új launcher-verzió érhető el (v${u.version}).`;

    let text = `Launcher v${S.version} · ${S.channel}`;
    if (u.state === 'downloading') text += ` · frissítés letöltése${u.percent != null ? ` ${u.percent}%` : '…'}`;
    else if (u.state === 'ready') text += ' · frissítés kész';
    else if (!S.packaged) text += ' · fejlesztői mód';
    $('#footer-version').textContent = text;

    if (manualUpdateCheck && ['latest', 'error', 'downloading'].includes(u.state)) {
        manualUpdateCheck = false;
        if (u.state === 'latest') toast('ok', 'A launcher naprakész', `v${S.version}`);
        else if (u.state === 'error') toast('bad', 'A frissítések keresése nem sikerült', 'Próbáld újra később.');
        else toast('info', 'Frissítés letöltése…', 'A launcher szól, ha kész.');
    }
}

// ── Események ───────────────────────────────────────────────────────────────
function wire() {
    $$('[data-icon]').forEach((el) => el.prepend(icon(el.dataset.icon)));

    $('#win-min').addEventListener('click', () => api.minimize());
    $('#win-max').addEventListener('click', () => api.toggleMaximize());
    $('#win-close').addEventListener('click', () => api.close());
    $('.titlebar').addEventListener('dblclick', (e) => { if (!e.target.closest('button')) api.toggleMaximize(); });

    $$('.tab').forEach((t) => t.addEventListener('click', () => go(t.dataset.page)));

    const hero = $('#hero');
    hero.addEventListener('mouseenter', () => { heroPaused = true; });
    hero.addEventListener('mouseleave', () => { heroPaused = false; });
    $('#hero-read').addEventListener('click', () => {
        const n = heroItems()[S.hero];
        if (n) openNews(n);
    });

    $('#status-refresh').addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        btn.classList.add('spin');
        try { S.status = await api.refreshStatus(); renderStatus(); } finally { btn.classList.remove('spin'); }
    });
    $('#news-refresh').addEventListener('click', async () => {
        S.news = await api.refreshNews();
        renderNews();
        markSeen(S.news.items.map((n) => n.id));
        toast(S.news.source === 'remote' ? 'ok' : 'warn', S.news.source === 'remote' ? 'Hírek frissítve' : 'A hírek most nem érhetők el');
    });

    $('#play-btn').addEventListener('click', onPlay);

    $('#fivem-browse').addEventListener('click', async () => {
        const res = await api.browseFiveM();
        if (res.message) toast('bad', 'Hibás fájl', res.message);
        if (res.ok) toast('ok', 'FiveM beállítva', res.fivem.path);
    });
    $('#fivem-reset').addEventListener('click', async () => {
        S.settings.fivemPath = '';
        await api.resetFiveM();
        toast('info', 'Automatikus felismerés', 'A launcher újra magától keresi a FiveM-et.');
    });
    $('#fivem-open').addEventListener('click', () => api.openFolder('fivem'));
    $('#cache-clear').addEventListener('click', onClearCache);
    $('#logs-fivem').addEventListener('click', () => api.openFolder('fivemLogs'));
    $('#logs-launcher').addEventListener('click', () => api.openFolder('launcherLogs'));
    $('#open-screenshots').addEventListener('click', () => api.openFolder('screenshots'));

    $$('#after-launch button').forEach((b) => b.addEventListener('click', async () => {
        S.settings = await api.setSetting('afterLaunch', b.dataset.value);
        renderSettings();
    }));
    $('#autostart').addEventListener('change', async (e) => {
        S.settings = await api.setSetting('autostart', e.target.checked);
        renderSettings();
    });
    $('#update-check').addEventListener('click', () => {
        manualUpdateCheck = true;
        api.checkUpdate();
    });
    $('#update-install').addEventListener('click', async () => {
        const res = await api.installUpdate();
        if (!res.ok) toast('bad', 'A frissítés nem indítható', res.message);
    });

    $('#modal').addEventListener('mousedown', (e) => {
        if (e.target === e.currentTarget && !modalLocked) closeModal(false);
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && modalOpen() && !modalLocked) closeModal(false);
    });

    api.onStatus((s) => { S.status = s; renderStatus(); });
    api.onNews((n) => { S.news = n; renderNews(); });
    api.onFivem((f) => { S.fivem = f; renderFivem(); if (S.page === 'settings') refreshCacheSize(); });
    api.onInstall((i) => {
        S.install = i;
        renderPlay();
        if (i && i.state === 'running') toast('info', 'FiveM telepítő elindítva', 'Kövesd a telepítő lépéseit. A launcher magától észleli, ha kész.', 8000);
        if (i && i.state === 'error') toast('bad', 'A FiveM telepítése nem sikerült', i.message);
    });
    api.onGame((g) => {
        const prev = S.game.state;
        S.game = g;
        renderPlay();
        if (prev === 'running' && g.state === 'idle') toast('info', 'A játék bezárult', 'Várunk vissza!');
        if (g.state === 'idle') renderSettings();
    });
    api.onLaunch((value) => { S.launch = value; renderPlay(); });
    api.onUpdate((u) => { S.update = u; renderUpdate(); renderFooterStatus(); });
    api.onSerial((s) => { S.serial = s; renderSettings(); });
    api.onIdentity((value) => { S.identity = value; renderSettings(); });
    api.onGuard((value) => { S.guard = value; renderSettings(); });
    api.onAuth((a) => {
        const previous = S.auth.state;
        S.auth = a;
        renderPlay();
        renderSettings();
        if (a.state === 'rejected' && previous === 'authenticated') toast('bad', 'A hitelesített munkamenet megszűnt', 'Csatlakozz újra a launcherből.', 12000);
    });
    api.onCheck((c) => { S.check = c; renderFooterStatus(); });
    api.onIntegrity((e) => {
        if (!e || !e.tools || !e.tools.length) return;
        toast('bad', 'Nem engedélyezett program fut',
            `Zárd be: ${e.tools.join(', ')}. Amíg fut, a szerver kiléptethet a játékból.`, 12000);
    });
    api.onWindow((w) => {
        const btn = $('#win-max');
        btn.replaceChildren(icon(w.maximized ? 'restore' : 'maximize'));
        btn.title = w.maximized ? 'Előző méret' : 'Teljes méret';
    });

    // játékidő-számláló a gombon
    setInterval(() => { if (S.game.state === 'running') renderPlay(); }, 1000);
}

// ── Indulás ─────────────────────────────────────────────────────────────────
async function init() {
    wire();
    const data = await api.init();
    Object.assign(S, data, { page: 'home' });

    renderLinks();
    renderStatus();
    renderNews();
    renderFivem();
    renderSettings();
    renderUpdate();
    if (data.maximized) $('#win-max').replaceChildren(icon('restore'));

    go(data.page && data.page !== 'terms' && data.page !== 'pairing' ? data.page : 'home');
    restartHeroTimer();
    if (!S.settings.termsAcceptedAt && (!data.page || data.page === 'terms')) showTerms();
    if (data.page === 'pairing') showPairing();
}

init();
