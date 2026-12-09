import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  sendEmailVerification,
  deleteUser,
  EmailAuthProvider,
  reauthenticateWithCredential,
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  addDoc,
  collection,
  query,
  where,
  limit,
  getDocs,
  arrayUnion,
  arrayRemove,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyBcp_2xMi_QuG_4iM_vEEfHQHyaZsW3DaA",
  authDomain: "spotworthhy.firebaseapp.com",
  projectId: "spotworthhy",
  storageBucket: "spotworthhy.firebasestorage.app",
  messagingSenderId: "880938651118",
  appId: "1:880938651118:web:c43d1c1ec2c986623612ff",
  measurementId: "G-0ZHB4NB54P",
};

// Welcome email (sent through EmailJS). Paste the three values from your EmailJS
// dashboard here. While any of them is empty, no welcome email is sent.
const EMAILJS = {
  serviceId: 'service_ayvrpmw',   // Email Services -> your Gmail service -> Service ID
  templateId: 'template_096yk9p',  // Email Templates -> welcome template -> Template ID
  publicKey: 'ZSd_g_HWmeuoblr4w',   // Account -> General -> Public Key
};

function sendWelcomeEmail(toEmail, firstName) {
  if (!EMAILJS.serviceId || !EMAILJS.templateId || !EMAILJS.publicKey) return;
  fetch('https://api.emailjs.com/api/v1.0/email/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      service_id: EMAILJS.serviceId,
      template_id: EMAILJS.templateId,
      user_id: EMAILJS.publicKey,
      template_params: { to_email: toEmail, to_name: firstName || 'there' },
    }),
  }).catch(() => { /* a failed welcome email must never break sign-up */ });
}

const fbApp = initializeApp(firebaseConfig);
const auth = getAuth(fbApp);
auth.languageCode = 'en';
const db = getFirestore(fbApp);

/* ---------------- Cookie-samtykke ---------------- */
const CONSENT_KEY = 'spotworthy-cookies';

function readConsent() {
  try { return localStorage.getItem(CONSENT_KEY); } catch (err) { return null; }
}

function startAnalytics() {
  import("https://www.gstatic.com/firebasejs/11.0.2/firebase-analytics.js")
    .then(({ getAnalytics, isSupported }) => isSupported().then((ok) => { if (ok) getAnalytics(fbApp); }))
    .catch(() => {});
}

function removeAnalyticsCookies() {
  const parts = location.hostname.split('.');
  const domains = ['', location.hostname, '.' + location.hostname, '.' + parts.slice(-2).join('.')];
  document.cookie.split(';').map((c) => c.split('=')[0].trim()).filter((name) => name.startsWith('_ga'))
    .forEach((name) => domains.forEach((domain) => {
      document.cookie = `${name}=; Max-Age=0; path=/${domain ? `; domain=${domain}` : ''}`;
    }));
}

function saveConsent(value) {
  const before = readConsent();
  try { localStorage.setItem(CONSENT_KEY, value); } catch (err) { /* privat vindu: spør igjen neste gang */ }
  document.getElementById('cookie-banner')?.remove();
  if (value === 'yes') {
    startAnalytics();
  } else {
    window[`ga-disable-${firebaseConfig.measurementId}`] = true;
    removeAnalyticsCookies();
    // Analytics kjører allerede på denne siden: last på nytt så den stopper helt.
    if (before === 'yes') location.reload();
  }
}

function showCookieBanner() {
  if (document.getElementById('cookie-banner')) return;
  const banner = document.createElement('div');
  banner.id = 'cookie-banner';
  banner.className = 'cookie-banner';
  banner.setAttribute('role', 'dialog');
  banner.setAttribute('aria-label', 'Cookies');
  banner.innerHTML = `
    <strong>Allow cookies?</strong>
    <p>We use Google Analytics cookies to see how the site is used, so we can improve it. They are only set if you say yes. Logging in works whatever you choose. <a href="privacy.html">Privacy policy</a></p>
    <div class="cookie-actions">
      <button type="button" class="cookie-btn" data-consent="no">No</button>
      <button type="button" class="cookie-btn" data-consent="yes">Yes</button>
    </div>`;
  document.body.appendChild(banner);
}

document.addEventListener('click', (e) => {
  const choice = e.target.closest('[data-consent]');
  if (choice) saveConsent(choice.dataset.consent);
  if (e.target.closest('[data-cookie-settings]')) {
    e.preventDefault();
    document.querySelector('.drawer.open .drawer-close')?.click();
    showCookieBanner();
  }
});

if (readConsent() === 'yes') startAnalytics();
else if (readConsent() !== 'no') showCookieBanner();

let currentUser = null;
let deletingAccount = false;

const PIN_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
  <path d="M12 2C7.58 2 4 5.58 4 10c0 5.25 6.5 11.15 7.15 11.73a1.25 1.25 0 0 0 1.7 0C13.5 21.15 20 15.25 20 10c0-4.42-3.58-8-8-8Z" fill="currentColor"/>
</svg>`;

const HEART_SVG = `<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.3s-7.5-4.6-9.2-9.4C1.7 7.700 3.700 4.700 6.800 4.700c1.900 0 3.500 1 5.200 3 1.700-2 3.300-3 5.200-3 3.100 0 5.100 3 4 6.200-1.700 4.800-9.200 9.400-9.200 9.400Z" class="heart-path"/></svg>`;

// Renders a rating in steps of 0.5 as five stars. Each star is filled 0%, 50% or 100%.
function starString(n) {
  const r = Math.max(0, Math.min(5, Number(n) || 0));
  let out = '';
  for (let i = 0; i < 5; i++) {
    const f = Math.max(0, Math.min(1, r - i));
    out += `<i style="--f:${Math.round(f * 100)}%">★</i>`;
  }
  return `<span class="star-row" role="img" aria-label="${r} out of 5">${out}</span>`;
}

function formatStars(n) {
  const r = Number(n) || 0;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

function escapeHTML(str) {
  const div = document.createElement('div');
  div.textContent = str || '';
  return div.innerHTML;
}

function displayName(u) {
  const name = `${u.firstName || ''} ${u.lastName || ''}`.trim();
  return name || u.username;
}

function formatDate(value) {
  if (!value) return '';
  const date = typeof value === 'string'
    ? new Date(value + 'T00:00:00')
    : (value.seconds ? new Date(value.seconds * 1000) : null);
  if (!date || isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function todayISO() {
  const d = new Date();
  const offset = d.getTimezoneOffset();
  return new Date(d.getTime() - offset * 60000).toISOString().slice(0, 10);
}

function postSortKey(post) {
  if (post.postDate) {
    const t = new Date(post.postDate + 'T00:00:00').getTime();
    if (!isNaN(t)) return t;
  }
  return (post.createdAt?.seconds || 0) * 1000;
}

function resizeToSquare(dataUrl, size) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const sx = (img.naturalWidth - side) / 2;
      const sy = (img.naturalHeight - side) / 2;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      canvas.getContext('2d').drawImage(img, sx, sy, side, side, 0, 0, size, size);
      resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

function errorMessageFor(err) {
  const code = err && err.code ? err.code : '';
  if (code.includes('email-already-in-use')) return 'This email address is already registered.';
  if (code.includes('weak-password')) return 'Password is too weak (at least 6 characters).';
  if (code.includes('invalid-email')) return 'Invalid email address.';
  if (code.includes('network-request-failed')) return 'Network error. Check your internet connection.';
  return 'Something went wrong: ' + (err && err.message ? err.message : 'unknown error');
}

function postToHTML(post, authorUsername, options) {
  const editable = options && options.editable;
  const photo = post.photo
    ? `<img class="post-photo-img" src="${post.photo}" alt="">`
    : `<div class="photo-icon-wrap"><svg width="34" height="34" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6 10.5 12 5l6 5.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M7.5 9.5V18a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1V9.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></div>`;
  const pin = post.address
    ? `<a class="pin-badge" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(post.address)}" target="_blank" rel="noopener" title="View ${escapeHTML(post.address)} on map">${PIN_SVG}</a>`
    : '';
  const visLabel = post.visibility === 'venner' ? 'Friends only' : 'Public';
  const tags = post.tags && post.tags.length
    ? `<div class="post-tags">${post.tags.map((t) => `<span class="tag-pill">#${escapeHTML(t)}</span>`).join('')}</div>`
    : '';
  const actions = editable
    ? `<div class="feed-actions">
        <button type="button" class="btn btn-outline btn-sm edit-post-btn" data-id="${post.id}">Edit</button>
        <button type="button" class="btn btn-outline btn-sm delete-post-btn" data-id="${post.id}">Delete</button>
      </div>`
    : '';
  const authorLink = authorUsername
    ? `<a href="bruker.html?u=${encodeURIComponent(authorUsername)}" class="feed-author-link">@${escapeHTML(authorUsername)}</a>`
    : '<span>@?</span>';
  const dateStr = formatDate(post.postDate || post.createdAt);
  // Older posts (from before place name/address were split) only had "address",
  // used as the heading. Fall back to it to avoid "Unknown place".
  const heading = post.placeName || post.address || 'Unknown place';
  const addressLine = (post.address && post.placeName)
    ? `<a class="post-address-line" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(post.address)}" target="_blank" rel="noopener">${PIN_SVG}<span>${escapeHTML(post.address)}</span></a>`
    : '';

  const likes = Array.isArray(post.likes) ? post.likes : [];
  const liked = !!currentUser && likes.includes(currentUser.uid);
  const likeBtn = `<button type="button" class="like-btn${liked ? ' liked' : ''}" data-id="${post.id}" aria-pressed="${liked}" aria-label="Like this post">${HEART_SVG}<span class="like-count">${likes.length || ''}</span></button>`;

  return `
    <article class="feed-card">
      <div class="polaroid-photo feed-photo photo-1">
        ${photo}
        ${pin}
      </div>
      <div class="polaroid-caption">
        <span class="place-name">${escapeHTML(heading)}</span>
        <span class="stars">${starString(post.stars)}</span>
      </div>
      ${addressLine}
      ${post.text ? `<p class="feed-text">${escapeHTML(post.text)}</p>` : ''}
      ${tags}
      <div class="feed-meta">
        <span class="feed-meta-left">${authorLink}${dateStr ? `<span class="feed-date">${dateStr}</span>` : ''}</span>
        <span class="feed-meta-right">${likeBtn}<span class="vis-pill">${visLabel}</span></span>
      </div>
      ${actions}
    </article>
  `;
}

/* ---------------- Geocoding (address -> coordinates, via OpenStreetMap Nominatim) ---------------- */
const GEO_CACHE_KEY = 'sw_geo_v1';
const GEO_RETRY_MS = 7 * 24 * 3600 * 1000;
let geoChain = Promise.resolve();
let geoLastCall = 0;

function geoKey(address) {
  return String(address || '').trim().toLowerCase().replace(/\s+/g, ' ');
}
function geoCacheRead() {
  try { return JSON.parse(localStorage.getItem(GEO_CACHE_KEY)) || {}; } catch (e) { return {}; }
}
function geoCacheWrite(cache) {
  try { localStorage.setItem(GEO_CACHE_KEY, JSON.stringify(cache)); } catch (e) { /* storage unavailable */ }
}

// Nominatim allows 1 request per second, so every lookup goes through one queue.
function nominatimLookup(q, timeoutMs) {
  const run = async () => {
    const wait = 1100 - (Date.now() - geoLastCall);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    geoLastCall = Date.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs || 8000);
    try {
      const res = await fetch(
        'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=en&q=' + encodeURIComponent(q),
        { signal: ctrl.signal }
      );
      if (!res.ok) throw new Error('geocoder ' + res.status);
      const rows = await res.json();
      if (!rows.length) return null;
      const lat = parseFloat(rows[0].lat);
      const lng = parseFloat(rows[0].lon);
      return isFinite(lat) && isFinite(lng) ? { lat, lng } : null;
    } finally {
      clearTimeout(timer);
    }
  };
  const result = geoChain.then(run, run);
  geoChain = result.catch(() => {});
  return result;
}

// Returns {lat, lng} or null (address not found / lookup failed). Never throws.
async function geocodeAddress(address, placeName, timeoutMs) {
  const key = geoKey(address);
  if (!key) return null;
  const cache = geoCacheRead();
  const hit = cache[key];
  if (hit && hit.lat != null) return { lat: hit.lat, lng: hit.lng };
  if (hit && hit.miss && Date.now() - hit.miss < GEO_RETRY_MS) return null;

  const queries = [address];
  if (placeName) queries.push(`${placeName}, ${address}`);
  // House number missing in OpenStreetMap? Fall back to the street itself.
  const parts = address.split(',');
  const street = parts[0].replace(/\s+\d+\s*[A-Za-z]?(?:\s*[-–/]\s*\d+\s*[A-Za-z]?)?\s*$/, '').trim();
  if (street && street !== parts[0].trim()) queries.push([street, ...parts.slice(1)].join(','));
  try {
    for (const q of queries) {
      const found = await nominatimLookup(q, timeoutMs);
      if (found) {
        const fresh = geoCacheRead();
        fresh[key] = found;
        geoCacheWrite(fresh);
        return found;
      }
    }
    const fresh = geoCacheRead();
    fresh[key] = { miss: Date.now() };
    geoCacheWrite(fresh);
  } catch (e) {
    // Network error or timeout: don't cache, so it is retried next time.
  }
  return null;
}

/* ---------------- Firestore helpers ---------------- */
async function isUsernameTaken(username) {
  const snap = await getDoc(doc(db, 'usernames', username.toLowerCase()));
  return snap.exists();
}

async function fetchAllUsers() {
  const snap = await getDocs(query(collection(db, 'users'), limit(100)));
  return snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
}

async function fetchPostsForUids(uids) {
  if (!uids.length) return [];
  const snap = await getDocs(query(collection(db, 'posts'), where('authorUid', 'in', uids)));
  const posts = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  posts.sort((a, b) => postSortKey(b) - postSortKey(a));
  return posts;
}

async function buildFriendUsersMap() {
  const map = { [currentUser.uid]: currentUser };
  await Promise.all((currentUser.friends || []).map(async (uid) => {
    const s = await getDoc(doc(db, 'users', uid));
    if (s.exists()) map[uid] = { uid, ...s.data() };
  }));
  return map;
}

/* ---------------- Following / followers ----------------
   `friends` on a user document = the people that user follows (approved).
   Followers are found by asking who has you in their `friends` list.
   Public accounts are followed instantly; private accounts get a request. */
function getFriendState(user, uid) {
  if (!user) return 'none';
  if ((user.friends || []).includes(uid)) return 'following';
  if ((user.sentRequests || []).includes(uid)) return 'sent';
  if ((user.incomingRequests || []).includes(uid)) return 'incoming';
  return 'none';
}

function clearSocialCaches() {
  friendsMapCache = null;
  searchPoolCache = null;
  followersCache = null;
}

async function followUser(target) {
  if (target.private) {
    await updateDoc(doc(db, 'users', currentUser.uid), { sentRequests: arrayUnion(target.uid) });
    await updateDoc(doc(db, 'users', target.uid), { incomingRequests: arrayUnion(currentUser.uid) });
    currentUser.sentRequests = [...new Set([...(currentUser.sentRequests || []), target.uid])];
  } else {
    await updateDoc(doc(db, 'users', currentUser.uid), { friends: arrayUnion(target.uid) });
    currentUser.friends = [...new Set([...(currentUser.friends || []), target.uid])];
  }
  clearSocialCaches();
}

async function unfollowUser(uid) {
  await updateDoc(doc(db, 'users', currentUser.uid), { friends: arrayRemove(uid) });
  currentUser.friends = (currentUser.friends || []).filter((u) => u !== uid);
  clearSocialCaches();
}

async function cancelFollowRequest(uid) {
  await updateDoc(doc(db, 'users', currentUser.uid), { sentRequests: arrayRemove(uid) });
  await updateDoc(doc(db, 'users', uid), { incomingRequests: arrayRemove(currentUser.uid) });
  currentUser.sentRequests = (currentUser.sentRequests || []).filter((u) => u !== uid);
}

// Approving a request lets the requester follow you. You do not follow them back automatically.
async function acceptFriendRequest(requesterUid) {
  await updateDoc(doc(db, 'users', currentUser.uid), { incomingRequests: arrayRemove(requesterUid) });
  await updateDoc(doc(db, 'users', requesterUid), {
    friends: arrayUnion(currentUser.uid),
    sentRequests: arrayRemove(currentUser.uid),
  });
  currentUser.incomingRequests = (currentUser.incomingRequests || []).filter((u) => u !== requesterUid);
  clearSocialCaches();
}

async function declineFriendRequest(requesterUid) {
  await updateDoc(doc(db, 'users', currentUser.uid), { incomingRequests: arrayRemove(requesterUid) });
  await updateDoc(doc(db, 'users', requesterUid), { sentRequests: arrayRemove(currentUser.uid) });
  currentUser.incomingRequests = (currentUser.incomingRequests || []).filter((u) => u !== requesterUid);
}

let followersCache = null;
async function fetchFollowers(uid) {
  const snap = await getDocs(query(collection(db, 'users'), where('friends', 'array-contains', uid)));
  return snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
}

async function fetchUsersByIds(uids) {
  const users = await Promise.all((uids || []).map(async (uid) => {
    const s = await getDoc(doc(db, 'users', uid));
    return s.exists() ? { uid, ...s.data() } : null;
  }));
  return users.filter(Boolean);
}

// "Friends only" posts are visible to the people the author follows.
function canSeePost(post, usersMap) {
  if (post.authorUid === currentUser.uid) return true;
  if (post.visibility !== 'venner') return true;
  const author = usersMap[post.authorUid];
  return !!author && (author.friends || []).includes(currentUser.uid);
}

function avatarHTML(u, cls) {
  return `<span class="${cls}">${u.avatar ? `<img src="${u.avatar}" alt="">` : escapeHTML(displayName(u).charAt(0).toUpperCase())}</span>`;
}

/* Sheet that lists the people you follow / who follow you. */
const peopleSheet = (() => {
  let overlay = null;
  let listEl = null;
  let titleEl = null;
  let loader = null;
  let onChange = null;
  let users = [];

  function rowHTML(u) {
    const state = getFriendState(currentUser, u.uid);
    let btn = '';
    if (u.uid !== currentUser.uid) {
      if (state === 'following') btn = `<button type="button" class="btn btn-outline btn-sm people-act" data-act="unfollow" data-uid="${u.uid}">Following</button>`;
      else if (state === 'sent') btn = `<button type="button" class="btn btn-ghost btn-sm people-act" data-act="cancel" data-uid="${u.uid}">Requested</button>`;
      else if (state === 'incoming') btn = `<button type="button" class="btn btn-primary btn-sm people-act" data-act="accept" data-uid="${u.uid}">Accept</button>`;
      else btn = `<button type="button" class="btn btn-primary btn-sm people-act" data-act="follow" data-uid="${u.uid}">Follow</button>`;
    }
    return `
      <div class="search-row">
        <a class="search-row-info people-row-info" href="bruker.html?u=${encodeURIComponent(u.username)}">
          ${avatarHTML(u, 'people-avatar')}
          <span class="people-names"><strong>${escapeHTML(displayName(u))}</strong><span>@${escapeHTML(u.username)}</span></span>
        </a>
        ${btn}
      </div>`;
  }

  function render(emptyText) {
    listEl.innerHTML = users.length
      ? users.map(rowHTML).join('')
      : `<p class="empty-hint">${emptyText}</p>`;
  }

  async function reload(emptyText) {
    listEl.innerHTML = '<p class="empty-hint">Loading…</p>';
    try {
      users = await loader();
    } catch (err) {
      users = [];
    }
    users.sort((a, b) => displayName(a).localeCompare(displayName(b)));
    render(emptyText);
  }

  function init() {
    if (overlay) return true;
    overlay = document.getElementById('people-overlay');
    if (!overlay) return false;
    listEl = document.getElementById('people-list');
    titleEl = document.getElementById('people-title');
    const close = () => overlay.classList.remove('open');
    document.getElementById('people-close')?.addEventListener('click', close);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    listEl.addEventListener('click', async (e) => {
      const btn = e.target.closest('.people-act');
      if (!btn || btn.disabled) return;
      const uid = btn.dataset.uid;
      const person = users.find((u) => u.uid === uid);
      if (!person) return;
      btn.disabled = true;
      try {
        if (btn.dataset.act === 'follow') await followUser(person);
        else if (btn.dataset.act === 'unfollow') {
          if (!confirm(`Unfollow @${person.username}?`)) { btn.disabled = false; return; }
          await unfollowUser(uid);
        } else if (btn.dataset.act === 'cancel') await cancelFollowRequest(uid);
        else if (btn.dataset.act === 'accept') await acceptFriendRequest(uid);
      } catch (err) {
        alert('Something went wrong: ' + (err && err.message ? err.message : 'unknown error'));
      }
      await reload(overlay.dataset.empty);
      if (onChange) onChange();
    });
    return true;
  }

  return {
    async open(title, loadFn, emptyText, changeFn) {
      if (!init()) return;
      loader = loadFn;
      onChange = changeFn;
      titleEl.textContent = title;
      overlay.dataset.empty = emptyText;
      overlay.classList.add('open');
      await reload(emptyText);
    },
  };
})();

function updateRequestBadges() {
  const count = currentUser?.incomingRequests?.length || 0;
  document.querySelectorAll('.nav-badge').forEach((el) => { el.hidden = count === 0; });
  const tabBadge = document.getElementById('requests-badge');
  if (tabBadge) {
    tabBadge.textContent = String(count);
    tabBadge.hidden = count === 0;
  }
}

/* ---------------- Feed rendering ---------------- */
let friendsMapCache = null;
async function getFriendUsersMap() {
  const key = (currentUser.friends || []).join(',');
  if (friendsMapCache && friendsMapCache.key === key) return friendsMapCache.map;
  const map = await buildFriendUsersMap();
  friendsMapCache = { key, map };
  return map;
}

let searchPoolCache = null;
async function getSearchPool() {
  if (searchPoolCache && Date.now() - searchPoolCache.time < 60000) return searchPoolCache;
  const mineAndFriends = [currentUser.uid, ...(currentUser.friends || [])].slice(0, 30);
  const [users, publicSnap, ownPosts] = await Promise.all([
    fetchAllUsers(),
    getDocs(query(collection(db, 'posts'), where('visibility', '==', 'offentlig'), limit(300))),
    fetchPostsForUids(mineAndFriends),
  ]);
  const usersMap = {};
  users.forEach((u) => { usersMap[u.uid] = u; });
  usersMap[currentUser.uid] = currentUser;

  const friendSet = new Set([currentUser.uid, ...(currentUser.friends || [])]);
  const byId = {};
  ownPosts.forEach((p) => { if (canSeePost(p, usersMap)) byId[p.id] = p; });
  publicSnap.docs.forEach((d) => {
    const p = { id: d.id, ...d.data() };
    const author = usersMap[p.authorUid];
    if (!author) return;
    if (author.private && !friendSet.has(p.authorUid)) return;
    byId[p.id] = p;
  });
  searchPoolCache = { time: Date.now(), posts: Object.values(byId), usersMap, friendSet };
  return searchPoolCache;
}

const feedState = { scope: 'alle', sort: 'nyeste' };
let feedRenderId = 0;

function averageStars(posts) {
  const rated = posts.filter((p) => p.stars > 0);
  if (!rated.length) return null;
  return rated.reduce((sum, p) => sum + p.stars, 0) / rated.length;
}

async function renderFeed() {
  const feedList = document.getElementById('feed-list');
  const feedEmpty = document.getElementById('feed-empty');
  if (!feedList || !currentUser) return;
  const myRender = ++feedRenderId;

  const searchInput = document.getElementById('feed-search-input');
  const q = searchInput ? searchInput.value.trim().toLowerCase() : '';
  const words = q.split(/\s+/).map((w) => w.replace(/^#/, '')).filter(Boolean);
  const searching = words.length > 0;
  const tools = document.getElementById('search-tools');
  const summary = document.getElementById('search-summary');
  if (tools) tools.hidden = !searching;

  let posts;
  let usersMap;
  let friendSet;
  if (searching) {
    const pool = await getSearchPool();
    if (myRender !== feedRenderId) return;
    usersMap = pool.usersMap;
    friendSet = pool.friendSet;
    posts = pool.posts.filter((p) => {
      const hay = [p.placeName, p.address, p.text, ...(p.tags || [])].join(' ').toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    if (feedState.scope === 'venner') posts = posts.filter((p) => friendSet.has(p.authorUid));
    if (feedState.scope === 'offentlig') posts = posts.filter((p) => !friendSet.has(p.authorUid));
    if (feedState.sort === 'best') {
      posts.sort((a, b) => (b.stars - a.stars)
        || ((b.likes || []).length - (a.likes || []).length)
        || (postSortKey(b) - postSortKey(a)));
    } else {
      posts.sort((a, b) => postSortKey(b) - postSortKey(a));
    }
  } else {
    const uids = [currentUser.uid, ...(currentUser.friends || [])].slice(0, 30);
    const [friendsMap, ownAndFriends] = await Promise.all([getFriendUsersMap(), fetchPostsForUids(uids)]);
    if (myRender !== feedRenderId) return;
    usersMap = friendsMap;
    posts = ownAndFriends.filter((p) => canSeePost(p, usersMap));
  }

  if (summary) {
    const avg = averageStars(posts);
    summary.innerHTML = searching && posts.length
      ? `<strong>${posts.length}</strong> results for “${escapeHTML(q)}”`
        + (avg ? ` <span class="summary-avg"><span class="stars">★</span> avg ${avg.toFixed(1)} of 5</span>` : '')
      : '';
  }

  if (posts.length === 0) {
    feedEmpty.hidden = false;
    const title = document.getElementById('feed-empty-title');
    const text = document.getElementById('feed-empty-text');
    if (searching) {
      if (title) title.textContent = 'No results';
      if (text) text.textContent = `No reviews match “${q}”. Try another word, for example pizza, coffee or a place name.`;
    } else {
      if (title) title.textContent = 'No reviews yet';
      if (text) text.textContent = 'Follow friends to see what they recommend, or tap + below to post your first review.';
    }
    feedList.innerHTML = '';
    return;
  }
  feedEmpty.hidden = true;
  feedList.innerHTML = posts
    .map((p) => postToHTML(p, usersMap[p.authorUid]?.username, { editable: p.authorUid === currentUser.uid }))
    .join('');
}

async function renderMyPosts() {
  const myPosts = document.getElementById('my-posts');
  if (!myPosts || !currentUser) return;
  const posts = await fetchPostsForUids([currentUser.uid]);
  myPosts.innerHTML = posts.length
    ? posts.map((p) => postToHTML(p, currentUser.username, { editable: true })).join('')
    : '<p class="empty-hint">You haven\'t posted any reviews yet.</p>';
  const countEl = document.getElementById('posts-count');
  if (countEl) countEl.textContent = String(posts.length);
}

(function initFeedSearch() {
  const input = document.getElementById('feed-search-input');
  if (!input) return;
  let timer = null;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(renderFeed, 250);
  });

  function bindChips(selector, key) {
    document.querySelectorAll(selector).forEach((btn) => {
      btn.addEventListener('click', () => {
        feedState[key] = btn.dataset.value;
        document.querySelectorAll(selector).forEach((b) => b.classList.toggle('active', b === btn));
        renderFeed();
      });
    });
  }
  bindChips('.scope-chip', 'scope');
  bindChips('.sort-chip', 'sort');
})();

function setLikeUI(btn, liked, count) {
  btn.classList.toggle('liked', liked);
  btn.setAttribute('aria-pressed', String(liked));
  btn.querySelector('.like-count').textContent = count > 0 ? String(count) : '';
}

document.addEventListener('click', async (e) => {
  const btn = e.target.closest('.like-btn');
  if (!btn || !currentUser || btn.dataset.busy) return;
  btn.dataset.busy = '1';
  const wasLiked = btn.classList.contains('liked');
  const count = parseInt(btn.querySelector('.like-count').textContent || '0', 10) || 0;
  setLikeUI(btn, !wasLiked, Math.max(0, count + (wasLiked ? -1 : 1)));
  try {
    await updateDoc(doc(db, 'posts', btn.dataset.id), {
      likes: wasLiked ? arrayRemove(currentUser.uid) : arrayUnion(currentUser.uid),
    });
    searchPoolCache = null;
  } catch (err) {
    console.warn('Could not save like:', err && err.code ? err.code : err);
    setLikeUI(btn, wasLiked, count);
  } finally {
    delete btn.dataset.busy;
  }
});

document.addEventListener('click', async (e) => {
  const delBtn = e.target.closest('.delete-post-btn');
  if (!delBtn || !currentUser) return;
  if (!confirm('Delete this review? This cannot be undone.')) return;
  await deleteDoc(doc(db, 'posts', delBtn.dataset.id));
  await renderFeed();
  await renderMyPosts();
});

/* ---------------- Photo lightbox ---------------- */
(function initLightbox() {
  const overlay = document.getElementById('lightbox-overlay');
  const lightboxImg = document.getElementById('lightbox-image');
  const closeBtn = document.getElementById('lightbox-close');
  if (!overlay || !lightboxImg) return;

  document.addEventListener('click', (e) => {
    const img = e.target.closest('.post-photo-img');
    if (!img) return;
    lightboxImg.src = img.src;
    overlay.classList.add('open');
  });
  closeBtn?.addEventListener('click', () => overlay.classList.remove('open'));
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) overlay.classList.remove('open');
  });
})();

/* ---------------- Password show/hide toggles ---------------- */
document.querySelectorAll('.password-toggle').forEach((btn) => {
  const input = document.getElementById(btn.dataset.target);
  const eye = btn.querySelector('.icon-eye');
  const eyeOff = btn.querySelector('.icon-eye-off');
  if (!input) return;
  btn.addEventListener('click', () => {
    const showingText = input.type === 'password';
    input.type = showingText ? 'text' : 'password';
    eye.hidden = showingText;
    eyeOff.hidden = !showingText;
  });
});

/* ---------------- Drawer + about modal (index.html) ---------------- */
(function initDrawer() {
  const toggle = document.getElementById('menu-toggle');
  const drawer = document.getElementById('drawer');
  const overlay = document.getElementById('drawer-overlay');
  const closeBtn = document.getElementById('drawer-close');
  if (!toggle || !drawer) return;

  function open() {
    drawer.classList.add('open');
    overlay.classList.add('open');
    toggle.setAttribute('aria-expanded', 'true');
  }
  function close() {
    drawer.classList.remove('open');
    overlay.classList.remove('open');
    toggle.setAttribute('aria-expanded', 'false');
  }

  toggle.addEventListener('click', open);
  closeBtn?.addEventListener('click', close);
  overlay?.addEventListener('click', close);
  drawer.querySelectorAll('.drawer-link').forEach((link) => link.addEventListener('click', close));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

  const modalOverlay = document.getElementById('modal-overlay');
  const modalClose = document.getElementById('modal-close');
  document.querySelector('[data-modal="about"]')?.addEventListener('click', () => {
    close();
    modalOverlay?.classList.add('open');
  });
  modalClose?.addEventListener('click', () => modalOverlay?.classList.remove('open'));
  modalOverlay?.addEventListener('click', (e) => {
    if (e.target === modalOverlay) modalOverlay.classList.remove('open');
  });

  document.getElementById('drawer-login')?.addEventListener('click', () => {
    window.location.href = currentUser ? 'feed.html' : 'logg-inn.html';
  });
})();

function updateDrawerLoginButton() {
  const loginBtn = document.getElementById('drawer-login');
  if (!loginBtn) return;
  loginBtn.textContent = currentUser ? 'Go to feed' : 'Log in';
}

/* ---------------- Registration flow (registrer.html) ---------------- */
// Age limit for creating an account. The date of birth is only checked here and never saved.
const MIN_AGE = 13;
const TERMS_VERSION = '2026-12-09';

function ageFromDate(iso) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y || !m || !d) return NaN;
  const now = new Date();
  let age = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age -= 1;
  return age;
}

(function initRegister() {
  const registerForm = document.getElementById('register-form');
  if (!registerForm) return;

  const usernameInput = document.getElementById('reg-username');
  const usernameHint = document.getElementById('username-hint');
  const birthInput = document.getElementById('reg-birthdate');
  const ageError = document.getElementById('age-error');
  let checkTimer = null;

  if (birthInput) {
    birthInput.max = todayISO();
    birthInput.addEventListener('input', () => { ageError.hidden = true; });
  }

  usernameInput?.addEventListener('input', () => {
    clearTimeout(checkTimer);
    const val = usernameInput.value.trim().replace(/^@/, '');
    if (!val) { usernameHint.textContent = ''; usernameHint.classList.remove('field-error'); return; }
    checkTimer = setTimeout(async () => {
      const taken = await isUsernameTaken(val);
      usernameHint.textContent = taken ? 'Taken' : 'Available';
      usernameHint.classList.toggle('field-error', taken);
    }, 350);
  });

  registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = registerForm.querySelector('button[type="submit"]');
    const username = usernameInput.value.trim().replace(/^@/, '').toLowerCase();
    const password = document.getElementById('reg-password').value;
    const passwordConfirm = document.getElementById('reg-password-confirm').value;
    const mismatchError = document.getElementById('password-mismatch-error');
    const email = document.getElementById('reg-email').value.trim();
    const firstName = document.getElementById('reg-first').value.trim();
    const lastName = document.getElementById('reg-last').value.trim();
    const newsletter = !!document.getElementById('reg-newsletter')?.checked;

    if (password !== passwordConfirm) {
      mismatchError.hidden = false;
      return;
    }
    mismatchError.hidden = true;

    const age = ageFromDate(birthInput?.value);
    if (!(age >= MIN_AGE && age < 120)) {
      ageError.textContent = age >= 0 && age < MIN_AGE
        ? `Sorry, you need to be at least ${MIN_AGE} to create an account.`
        : 'Enter a valid date of birth.';
      ageError.hidden = false;
      ageError.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    ageError.hidden = true;

    const termsError = document.getElementById('terms-error');
    if (!document.getElementById('reg-terms')?.checked) {
      termsError.hidden = false;
      termsError.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    termsError.hidden = true;

    submitBtn.disabled = true;
    submitBtn.textContent = 'Creating account...';

    try {
      if (await isUsernameTaken(username)) {
        usernameHint.textContent = 'This username is already taken. Choose another.';
        usernameHint.classList.add('field-error');
        return;
      }

      const cred = await createUserWithEmailAndPassword(auth, email, password);
      const uid = cred.user.uid;

      await setDoc(doc(db, 'usernames', username), { uid });
      await setDoc(doc(db, 'users', uid), {
        firstName, lastName, username,
        bio: '', avatar: '', private: false,
        friends: [], sentRequests: [], incomingRequests: [],
        newsletter, newsletterUpdated: serverTimestamp(),
        ageConfirmed: MIN_AGE,
        termsAccepted: serverTimestamp(), termsVersion: TERMS_VERSION,
      });

      sendEmailVerification(cred.user).catch(() => {});
      sendWelcomeEmail(email, firstName);

      document.getElementById('sent-email').textContent = email;
      document.getElementById('step-1').hidden = true;
      document.getElementById('step-2').hidden = false;
    } catch (err) {
      alert(errorMessageFor(err));
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Create account';
    }
  });

  document.getElementById('go-to-feed')?.addEventListener('click', () => {
    window.location.href = 'feed.html';
  });
})();

/* ---------------- Login flow (logg-inn.html) ---------------- */
(function initLogin() {
  const form = document.getElementById('login-form');
  if (!form) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = form.querySelector('button[type="submit"]');
    const idVal = document.getElementById('login-id').value.trim();
    const password = document.getElementById('login-password').value;
    const errorEl = document.getElementById('login-error');
    errorEl.hidden = true;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Logging in...';

    try {
      // Email only: looking up an email from a username would expose it to anyone.
      if (!idVal.includes('@')) throw { code: 'sw/needs-email' };
      await signInWithEmailAndPassword(auth, idVal, password);
      window.location.href = 'feed.html';
    } catch (err) {
      errorEl.textContent = err.code === 'sw/needs-email'
        ? 'Log in with your email address, not your username.'
        : 'No account found with those details, or wrong password.';
      errorEl.hidden = false;
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Log in';
    }
  });
})();

/* ---------------- Image cropper (shared by create post sheet) ---------------- */
function initCropper(onCropped) {
  const overlay = document.getElementById('crop-overlay');
  const viewport = document.getElementById('crop-viewport');
  const image = document.getElementById('crop-image');
  const zoom = document.getElementById('crop-zoom');
  const cancelBtn = document.getElementById('crop-cancel');
  const confirmBtn = document.getElementById('crop-confirm');
  if (!overlay) return { open: () => {} };

  const VIEWPORT_SIZE = 280;
  const OUTPUT_SIZE = 640;
  let state = { naturalW: 0, naturalH: 0, baseScale: 1, scale: 1, left: 0, top: 0 };
  let dragStart = null;

  function clamp() {
    const totalScale = state.baseScale * state.scale;
    const w = state.naturalW * totalScale;
    const h = state.naturalH * totalScale;
    state.left = Math.min(0, Math.max(VIEWPORT_SIZE - w, state.left));
    state.top = Math.min(0, Math.max(VIEWPORT_SIZE - h, state.top));
  }

  function render() {
    const totalScale = state.baseScale * state.scale;
    image.style.width = `${state.naturalW * totalScale}px`;
    image.style.height = `${state.naturalH * totalScale}px`;
    image.style.left = `${state.left}px`;
    image.style.top = `${state.top}px`;
  }

  viewport.addEventListener('pointerdown', (e) => {
    dragStart = { x: e.clientX, y: e.clientY, left: state.left, top: state.top };
    viewport.setPointerCapture(e.pointerId);
  });
  viewport.addEventListener('pointermove', (e) => {
    if (!dragStart) return;
    state.left = dragStart.left + (e.clientX - dragStart.x);
    state.top = dragStart.top + (e.clientY - dragStart.y);
    clamp();
    render();
  });
  viewport.addEventListener('pointerup', () => { dragStart = null; });
  viewport.addEventListener('pointerleave', () => { dragStart = null; });

  zoom.addEventListener('input', () => {
    state.scale = Number(zoom.value);
    clamp();
    render();
  });

  cancelBtn.addEventListener('click', () => overlay.classList.remove('open'));
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) overlay.classList.remove('open');
  });

  confirmBtn.addEventListener('click', () => {
    const canvas = document.createElement('canvas');
    canvas.width = OUTPUT_SIZE;
    canvas.height = OUTPUT_SIZE;
    const ctx = canvas.getContext('2d');
    const totalScale = state.baseScale * state.scale;
    const outputScale = OUTPUT_SIZE / VIEWPORT_SIZE;
    ctx.drawImage(
      image,
      0, 0, state.naturalW, state.naturalH,
      state.left * outputScale, state.top * outputScale,
      state.naturalW * totalScale * outputScale, state.naturalH * totalScale * outputScale
    );
    overlay.classList.remove('open');
    onCropped(canvas.toDataURL('image/jpeg', 0.8));
  });

  return {
    open(srcDataUrl) {
      image.onload = () => {
        state.naturalW = image.naturalWidth;
        state.naturalH = image.naturalHeight;
        state.baseScale = Math.max(VIEWPORT_SIZE / state.naturalW, VIEWPORT_SIZE / state.naturalH);
        state.scale = 1;
        state.left = (VIEWPORT_SIZE - state.naturalW * state.baseScale) / 2;
        state.top = (VIEWPORT_SIZE - state.naturalH * state.baseScale) / 2;
        render();
      };
      zoom.value = 1;
      image.src = srcDataUrl;
      overlay.classList.add('open');
    },
  };
}

/* ---------------- Create / edit post sheet ---------------- */
(function initCreatePost() {
  const trigger = document.getElementById('create-post-trigger');
  const overlay = document.getElementById('create-overlay');
  if (!trigger || !overlay) return;

  const closeBtn = document.getElementById('create-close');
  const sheetTitle = document.querySelector('#create-overlay .sheet-head h3');
  const form = document.getElementById('create-form');
  const submitBtn = form.querySelector('button[type="submit"]');
  const photoInput = document.getElementById('post-photo');
  const photoPreviewImg = document.getElementById('photo-preview-img');
  const photoPreviewText = document.getElementById('photo-preview-text');
  const starPicker = document.getElementById('star-picker');
  const postText = document.getElementById('post-text');
  const charCount = document.getElementById('char-count');
  const dateInput = document.getElementById('post-date');
  const placeInput = document.getElementById('post-place');
  const addressInput = document.getElementById('post-address');
  const visToggle = document.getElementById('visibility-toggle');
  const tagPicker = document.getElementById('tag-picker');
  const customTagInput = document.getElementById('custom-tag-input');
  const addCustomTagBtn = document.getElementById('add-custom-tag');
  const customTagsList = document.getElementById('custom-tags-list');

  const cropper = initCropper((croppedDataUrl) => {
    currentPhoto = croppedDataUrl;
    photoPreviewImg.src = currentPhoto;
    photoPreviewImg.hidden = false;
    photoPreviewText.hidden = true;
    photoInput.value = '';
  });

  const presetTagValues = [...tagPicker.querySelectorAll('.tag-chip')].map((b) => b.dataset.tag);

  let currentPhoto = '';
  let currentStars = 0;

  // Half-star rating, like Letterboxd: tap the left half of a star for x.5, the right half for a full star.
  const starValueEl = document.createElement('span');
  starValueEl.className = 'star-value';
  starPicker.append(starValueEl);
  const starHint = document.createElement('p');
  starHint.className = 'field-hint';
  starHint.textContent = 'Tap the left half of a star for a half rating.';
  starPicker.after(starHint);

  function paintStars() {
    starPicker.querySelectorAll('.star-btn').forEach((b) => {
      const n = Number(b.dataset.star);
      const f = Math.max(0, Math.min(1, currentStars - (n - 1)));
      b.style.setProperty('--f', `${Math.round(f * 100)}%`);
      b.classList.toggle('active', f > 0);
    });
    starValueEl.textContent = currentStars ? `${formatStars(currentStars)} / 5` : '';
  }
  let currentVis = 'offentlig';
  let currentTags = [];
  let editingPostId = null;
  let editingPost = null;

  function renderCustomTags() {
    const customOnes = currentTags.filter((t) => !presetTagValues.includes(t));
    customTagsList.innerHTML = customOnes.map((t) => `
      <span class="tag-pill removable-tag">#${escapeHTML(t)} <button type="button" class="remove-tag-btn" data-tag="${escapeHTML(t)}">×</button></span>
    `).join('');
  }

  function addCustomTag() {
    const val = customTagInput.value.trim().toLowerCase().replace(/\s+/g, '-');
    if (!val || currentTags.includes(val)) { customTagInput.value = ''; return; }
    currentTags = [...currentTags, val];
    customTagInput.value = '';
    renderCustomTags();
  }

  addCustomTagBtn.addEventListener('click', addCustomTag);
  customTagInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); addCustomTag(); }
  });
  customTagsList.addEventListener('click', (e) => {
    const btn = e.target.closest('.remove-tag-btn');
    if (!btn) return;
    currentTags = currentTags.filter((t) => t !== btn.dataset.tag);
    renderCustomTags();
  });

  function resetForm() {
    form.reset();
    currentPhoto = '';
    currentStars = 0;
    currentVis = 'offentlig';
    currentTags = [];
    editingPostId = null;
    editingPost = null;
    sheetTitle.textContent = 'New post';
    submitBtn.textContent = 'Publish';
    photoPreviewImg.hidden = true;
    photoPreviewText.hidden = false;
    charCount.textContent = '0/100';
    dateInput.value = todayISO();
    paintStars();
    [...visToggle.children].forEach((b) => b.classList.toggle('active', b.dataset.vis === 'offentlig'));
    tagPicker.querySelectorAll('.tag-chip').forEach((b) => b.classList.remove('active'));
    renderCustomTags();
  }

  async function openEditForm(postId) {
    const snap = await getDoc(doc(db, 'posts', postId));
    if (!snap.exists()) return;
    const post = { id: snap.id, ...snap.data() };

    editingPostId = postId;
    editingPost = post;
    currentPhoto = post.photo || '';
    currentStars = post.stars;
    currentVis = post.visibility;
    currentTags = post.tags ? [...post.tags] : [];

    if (currentPhoto) {
      photoPreviewImg.src = currentPhoto;
      photoPreviewImg.hidden = false;
      photoPreviewText.hidden = true;
    } else {
      photoPreviewImg.hidden = true;
      photoPreviewText.hidden = false;
    }
    postText.value = post.text || '';
    charCount.textContent = `${postText.value.length}/100`;
    dateInput.value = post.postDate || todayISO();
    placeInput.value = post.placeName || '';
    addressInput.value = post.address || '';
    paintStars();
    [...visToggle.children].forEach((b) => b.classList.toggle('active', b.dataset.vis === currentVis));
    tagPicker.querySelectorAll('.tag-chip').forEach((b) => b.classList.toggle('active', currentTags.includes(b.dataset.tag)));
    renderCustomTags();

    sheetTitle.textContent = 'Edit post';
    submitBtn.textContent = 'Save changes';
    overlay.classList.add('open');
  }

  trigger.addEventListener('click', () => { resetForm(); overlay.classList.add('open'); });
  closeBtn?.addEventListener('click', () => { overlay.classList.remove('open'); resetForm(); });
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) { overlay.classList.remove('open'); resetForm(); }
  });

  document.addEventListener('click', (e) => {
    const editBtn = e.target.closest('.edit-post-btn');
    if (editBtn) openEditForm(editBtn.dataset.id);
  });

  photoInput.addEventListener('change', () => {
    const file = photoInput.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => cropper.open(reader.result);
    reader.readAsDataURL(file);
  });

  starPicker.addEventListener('click', (e) => {
    const btn = e.target.closest('.star-btn');
    if (!btn) return;
    const n = Number(btn.dataset.star);
    const rect = btn.getBoundingClientRect();
    const leftHalf = (e.clientX - rect.left) < rect.width / 2;
    currentStars = leftHalf ? n - 0.5 : n;
    paintStars();
  });

  postText.addEventListener('input', () => {
    charCount.textContent = `${postText.value.length}/100`;
  });

  visToggle.addEventListener('click', (e) => {
    const btn = e.target.closest('.vis-btn');
    if (!btn) return;
    [...visToggle.children].forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    currentVis = btn.dataset.vis;
  });

  tagPicker.addEventListener('click', (e) => {
    const btn = e.target.closest('.tag-chip');
    if (!btn) return;
    const tag = btn.dataset.tag;
    btn.classList.toggle('active');
    currentTags = btn.classList.contains('active')
      ? [...currentTags, tag]
      : currentTags.filter((t) => t !== tag);
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!currentUser) return;
    if (currentStars === 0) {
      alert('Choose a star rating before publishing.');
      return;
    }

    const postData = {
      photo: currentPhoto,
      stars: currentStars,
      text: postText.value.trim(),
      postDate: dateInput.value || todayISO(),
      placeName: placeInput.value.trim(),
      address: addressInput.value.trim(),
      visibility: currentVis,
      tags: currentTags,
      authorUid: currentUser.uid,
    };

    submitBtn.disabled = true;
    const savedLabel = submitBtn.textContent;
    try {
      // Pin the post on the map: reuse the old coordinates if the address didn't change.
      if (!postData.address) {
        postData.lat = null;
        postData.lng = null;
      } else if (editingPost && editingPost.address === postData.address && editingPost.lat != null) {
        postData.lat = editingPost.lat;
        postData.lng = editingPost.lng;
      } else {
        submitBtn.textContent = 'Locating place…';
        const pos = await geocodeAddress(postData.address, postData.placeName, 6000);
        postData.lat = pos ? pos.lat : null;
        postData.lng = pos ? pos.lng : null;
        submitBtn.textContent = savedLabel;
      }
      if (editingPostId) {
        await updateDoc(doc(db, 'posts', editingPostId), postData);
      } else {
        await addDoc(collection(db, 'posts'), { ...postData, createdAt: serverTimestamp() });
      }
      overlay.classList.remove('open');
      resetForm();
      searchPoolCache = null;
      await renderFeed();
      await renderMyPosts();
      refreshMapPage();
    } catch (err) {
      submitBtn.textContent = savedLabel;
      alert('Could not save the post: ' + err.message);
    } finally {
      submitBtn.disabled = false;
    }
  });
})();

/* ---------------- Search + friend requests sheet ---------------- */
function initSearchAndRequests() {
  const trigger = document.getElementById('search-trigger');
  const overlay = document.getElementById('search-overlay');
  if (!trigger || !overlay || !currentUser) return;

  const closeBtn = document.getElementById('search-close');
  const input = document.getElementById('search-input');
  const results = document.getElementById('search-results');
  const requestsList = document.getElementById('requests-list');
  const tabBtns = document.querySelectorAll('#search-overlay .tab-btn');
  const panels = document.querySelectorAll('#search-overlay .tab-panel');

  function actionButtonHTML(u) {
    const state = getFriendState(currentUser, u.uid);
    if (state === 'following') return `<button type="button" class="btn btn-ghost btn-sm" disabled>Following</button>`;
    if (state === 'sent') return `<button type="button" class="btn btn-ghost btn-sm" disabled>Requested</button>`;
    if (state === 'incoming') return `<button type="button" class="btn btn-primary btn-sm friend-accept-btn" data-uid="${u.uid}">Accept</button>`;
    return `<button type="button" class="btn btn-primary btn-sm friend-request-btn" data-uid="${u.uid}" data-private="${u.private ? '1' : '0'}">Follow</button>`;
  }

  let searchRun = 0;
  async function renderSearch(queryStr) {
    const myRun = ++searchRun;
    const raw = queryStr.trim().toLowerCase();
    const q = raw.replace(/^#/, '');
    const [all, pool] = await Promise.all([fetchAllUsers(), getSearchPool()]);
    if (myRun !== searchRun) return;

    // People (not when the search starts with #)
    const others = all.filter((u) => u.uid !== currentUser.uid);
    const people = raw.startsWith('#')
      ? []
      : (q ? others.filter((f) => displayName(f).toLowerCase().includes(q) || f.username.toLowerCase().includes(q)) : others);

    // Tags used on posts you are allowed to see
    const counts = {};
    pool.posts.forEach((p) => (p.tags || []).forEach((t) => { counts[t] = (counts[t] || 0) + 1; }));
    const tags = Object.keys(counts)
      .filter((t) => !q || t.includes(q))
      .sort((a, b) => (counts[b] - counts[a]) || a.localeCompare(b))
      .slice(0, 14);

    // All posts with a matching tag
    const tagPosts = q
      ? pool.posts
        .filter((p) => (p.tags || []).some((t) => t.includes(q)))
        .sort((a, b) => (Number((b.tags || []).includes(q)) - Number((a.tags || []).includes(q))) || (postSortKey(b) - postSortKey(a)))
        .slice(0, 40)
      : [];

    let html = '';
    if (people.length) {
      html += (q ? '<h4 class="search-section">People</h4>' : '') + people.map((f) => `
        <div class="search-row">
          <a class="search-row-info people-row-info" href="bruker.html?u=${encodeURIComponent(f.username)}">
            ${avatarHTML(f, 'people-avatar')}
            <span class="people-names"><strong>${escapeHTML(displayName(f))}</strong><span>@${escapeHTML(f.username)}</span></span>
          </a>
          ${actionButtonHTML(f)}
        </div>`).join('');
    }
    if (tags.length) {
      html += `<h4 class="search-section">${q ? 'Tags' : 'Popular tags'}</h4>
        <div class="tag-results">${tags.map((t) => `<button type="button" class="tag-result" data-tag="${escapeHTML(t)}">#${escapeHTML(t)} <span>${counts[t]}</span></button>`).join('')}</div>`;
    }
    if (tagPosts.length) {
      html += `<h4 class="search-section">Reviews tagged #${escapeHTML(q)} <span class="char-hint">${tagPosts.length}</span></h4>
        <div class="feed-list search-posts">${tagPosts.map((p) => postToHTML(p, pool.usersMap[p.authorUid]?.username)).join('')}</div>`;
    }
    if (!html) {
      html = q
        ? `<p class="empty-hint">No people or tags match “${escapeHTML(q)}”.</p>`
        : '<p class="empty-hint">No one here yet. As more people join spotworthy, they will show up here.</p>';
    }
    results.innerHTML = html;
  }

  async function renderRequests() {
    if (!requestsList) return;
    const incoming = currentUser.incomingRequests || [];
    const people = (await Promise.all(incoming.map(async (uid) => {
      const s = await getDoc(doc(db, 'users', uid));
      return s.exists() ? { uid, ...s.data() } : null;
    }))).filter(Boolean);

    requestsList.innerHTML = people.length
      ? people.map((f) => `
        <div class="search-row">
          <a class="search-row-info" href="bruker.html?u=${encodeURIComponent(f.username)}">
            <strong>${escapeHTML(displayName(f))}</strong>
            <span>@${escapeHTML(f.username)}</span>
          </a>
          <div class="request-actions">
            <button type="button" class="btn btn-primary btn-sm request-accept-btn" data-uid="${f.uid}">Accept</button>
            <button type="button" class="btn btn-outline btn-sm request-decline-btn" data-uid="${f.uid}">Decline</button>
          </div>
        </div>
      `).join('')
      : '<p class="empty-hint">No pending requests.</p>';
  }

  function switchTab(tab) {
    tabBtns.forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    panels.forEach((p) => { p.hidden = p.dataset.panel !== tab; });
  }

  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  trigger.addEventListener('click', async () => {
    overlay.classList.add('open');
    input.value = '';
    await renderSearch('');
    await renderRequests();
    switchTab((currentUser.incomingRequests?.length || 0) > 0 ? 'requests' : 'search');
  });
  closeBtn?.addEventListener('click', () => overlay.classList.remove('open'));
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) overlay.classList.remove('open');
  });
  input.addEventListener('input', () => renderSearch(input.value));

  results.addEventListener('click', async (e) => {
    const tagBtn = e.target.closest('.tag-result');
    const addBtn = e.target.closest('.friend-request-btn');
    const acceptBtn = e.target.closest('.friend-accept-btn');
    if (tagBtn) {
      input.value = '#' + tagBtn.dataset.tag;
      results.scrollTop = 0;
      await renderSearch(input.value);
    } else if (addBtn) {
      addBtn.disabled = true;
      try {
        await followUser({ uid: addBtn.dataset.uid, private: addBtn.dataset.private === '1' });
      } catch (err) {
        alert('Could not follow: ' + (err && err.message ? err.message : 'unknown error'));
      }
      await renderSearch(input.value);
      await renderFeed();
      await renderFriendsList();
    } else if (acceptBtn) {
      await acceptFriendRequest(acceptBtn.dataset.uid);
      await renderSearch(input.value);
      await renderRequests();
      updateRequestBadges();
      await renderFeed();
      await renderFriendsList();
    }
  });

  requestsList?.addEventListener('click', async (e) => {
    const acceptBtn = e.target.closest('.request-accept-btn');
    const declineBtn = e.target.closest('.request-decline-btn');
    if (acceptBtn) {
      await acceptFriendRequest(acceptBtn.dataset.uid);
      await renderRequests();
      await renderSearch(input.value);
      updateRequestBadges();
      await renderFeed();
      await renderFriendsList();
    } else if (declineBtn) {
      await declineFriendRequest(declineBtn.dataset.uid);
      await renderRequests();
      updateRequestBadges();
    }
  });
}

/* ---------------- Delete account ---------------- */
// Removes everything this user owns. The sign-in itself is deleted last,
// because the database rules need the user to still be signed in.
async function deleteAccountData(uid) {
  const userSnap = await getDoc(doc(db, 'users', uid));
  const user = userSnap.exists() ? userSnap.data() : {};

  const mine = await getDocs(query(collection(db, 'posts'), where('authorUid', '==', uid)));
  await Promise.all(mine.docs.map((d) => deleteDoc(doc(db, 'posts', d.id))));

  // Likes and follow requests live on other people's documents. A failure here
  // must not stop the account from being deleted.
  try {
    const liked = await getDocs(query(collection(db, 'posts'), where('likes', 'array-contains', uid)));
    await Promise.allSettled(liked.docs.map((d) => updateDoc(doc(db, 'posts', d.id), { likes: arrayRemove(uid) })));
  } catch (err) { /* ignore */ }
  await Promise.allSettled([
    ...(user.sentRequests || []).map((other) => updateDoc(doc(db, 'users', other), { incomingRequests: arrayRemove(uid) })),
    ...(user.incomingRequests || []).map((other) => updateDoc(doc(db, 'users', other), { sentRequests: arrayRemove(uid) })),
  ]);

  if (user.username) {
    const nameRef = doc(db, 'usernames', user.username.toLowerCase());
    const nameSnap = await getDoc(nameRef);
    if (nameSnap.exists() && nameSnap.data().uid === uid) await deleteDoc(nameRef);
  }
  await deleteDoc(doc(db, 'users', uid));
}

function initDeleteAccount() {
  const openBtn = document.getElementById('delete-account-btn');
  const overlay = document.getElementById('delete-overlay');
  if (!openBtn || !overlay) return;

  const form = document.getElementById('delete-form');
  const password = document.getElementById('delete-password');
  const errorEl = document.getElementById('delete-error');
  const confirmBtn = document.getElementById('delete-confirm');
  const closers = [document.getElementById('delete-close'), document.getElementById('delete-cancel')];

  function showError(text) {
    errorEl.textContent = text;
    errorEl.hidden = !text;
  }
  function close() {
    if (deletingAccount) return;
    overlay.classList.remove('open');
    form.reset();
    showError('');
  }

  openBtn.addEventListener('click', () => overlay.classList.add('open'));
  closers.forEach((btn) => btn.addEventListener('click', close));
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (deletingAccount) return;
    if (!password.value) { showError('Enter your password to continue.'); return; }
    showError('');
    deletingAccount = true;
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'Deleting...';
    try {
      const fbUser = auth.currentUser;
      await reauthenticateWithCredential(fbUser, EmailAuthProvider.credential(fbUser.email, password.value));
      await deleteAccountData(fbUser.uid);
      await deleteUser(fbUser);
      alert('Your account has been deleted.');
      window.location.href = 'index.html';
    } catch (err) {
      deletingAccount = false;
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'Delete my account';
      if (err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential') {
        showError('Wrong password. Nothing was deleted.');
      } else if (err.code === 'auth/too-many-requests') {
        showError('Too many attempts. Please wait a little and try again.');
      } else {
        showError('Something went wrong. Please try again, or email spotworthymail@gmail.com.');
      }
    }
  });
}

/* ---------------- Own profile page (profil.html) ---------------- */
function initProfilePage() {
  const usernameEl = document.getElementById('profile-username');
  if (!usernameEl || !currentUser) return;

  const nameEl = document.getElementById('profile-name');
  const usernameInput = document.getElementById('username-input');
  const usernameHint = document.getElementById('username-hint');
  const bioInput = document.getElementById('bio-input');
  const bioCount = document.getElementById('bio-count');
  const privateToggle = document.getElementById('private-toggle');
  const newsletterToggle = document.getElementById('newsletter-toggle');
  const avatarImg = document.getElementById('avatar-img');
  const avatarPlaceholder = document.getElementById('avatar-placeholder');
  const avatarInput = document.getElementById('avatar-input');
  const saveBtn = document.getElementById('save-profile');
  const logoutBtn = document.getElementById('logout-btn');
  let unameTimer = null;

  function refresh() {
    usernameEl.textContent = '@' + currentUser.username;
    nameEl.textContent = displayName(currentUser);
    usernameInput.value = currentUser.username;
    bioInput.value = currentUser.bio || '';
    bioCount.textContent = `${bioInput.value.length}/100`;
    privateToggle.checked = !!currentUser.private;
    if (newsletterToggle) newsletterToggle.checked = !!currentUser.newsletter;
    if (currentUser.avatar) {
      avatarImg.src = currentUser.avatar;
      avatarImg.hidden = false;
      avatarPlaceholder.hidden = true;
    }
  }
  refresh();

  usernameInput.addEventListener('input', () => {
    clearTimeout(unameTimer);
    const val = usernameInput.value.trim().replace(/^@/, '');
    if (!val || val.toLowerCase() === currentUser.username.toLowerCase()) {
      usernameHint.textContent = '';
      usernameHint.classList.remove('field-error');
      return;
    }
    unameTimer = setTimeout(async () => {
      const taken = await isUsernameTaken(val);
      usernameHint.textContent = taken ? 'Taken' : 'Available';
      usernameHint.classList.toggle('field-error', taken);
    }, 350);
  });

  bioInput.addEventListener('input', () => {
    bioCount.textContent = `${bioInput.value.length}/100`;
  });

  avatarInput.addEventListener('change', () => {
    const file = avatarInput.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      avatarImg.src = await resizeToSquare(reader.result, 400);
      avatarImg.hidden = false;
      avatarPlaceholder.hidden = true;
    };
    reader.readAsDataURL(file);
  });

  saveBtn.addEventListener('click', async () => {
    const newUsername = usernameInput.value.trim().replace(/^@/, '').toLowerCase();
    saveBtn.disabled = true;
    try {
      if (newUsername && newUsername !== currentUser.username) {
        if (await isUsernameTaken(newUsername)) {
          usernameHint.textContent = 'This username is taken.';
          usernameHint.classList.add('field-error');
          return;
        }
        await setDoc(doc(db, 'usernames', newUsername), { uid: currentUser.uid });
        await deleteDoc(doc(db, 'usernames', currentUser.username));
        currentUser.username = newUsername;
      }

      const updates = {
        username: currentUser.username,
        bio: bioInput.value.trim(),
        private: privateToggle.checked,
        ...(newsletterToggle && newsletterToggle.checked !== !!currentUser.newsletter
          ? { newsletter: newsletterToggle.checked, newsletterUpdated: serverTimestamp() }
          : {}),
        avatar: avatarImg.hidden ? '' : avatarImg.src,
      };
      await updateDoc(doc(db, 'users', currentUser.uid), updates);
      Object.assign(currentUser, updates);

      refresh();
      await renderMyPosts();
      saveBtn.textContent = 'Saved!';
      setTimeout(() => { saveBtn.textContent = 'Save profile'; }, 1500);
    } catch (err) {
      alert('Could not save: ' + err.message);
    } finally {
      saveBtn.disabled = false;
    }
  });

  logoutBtn?.addEventListener('click', async () => {
    await signOut(auth);
    window.location.href = 'index.html';
  });

  initDeleteAccount();
  initFollowStats();
  renderMyPosts();
  renderFriendsList();
}

// Updates the Following / Followers counts on your own profile.
async function renderFriendsList() {
  const followingEl = document.getElementById('following-count');
  const followersEl = document.getElementById('followers-count');
  if (!followingEl || !currentUser) return;
  followingEl.textContent = String((currentUser.friends || []).length);
  try {
    followingEl.textContent = String((await fetchUsersByIds(currentUser.friends)).length);
    followersCache = await fetchFollowers(currentUser.uid);
    followersEl.textContent = String(followersCache.length);
  } catch (err) {
    followersEl.textContent = '–';
  }
}

function initFollowStats() {
  const followingBtn = document.getElementById('following-btn');
  const followersBtn = document.getElementById('followers-btn');
  if (!followingBtn || !followersBtn || !currentUser) return;
  followingBtn.addEventListener('click', () => peopleSheet.open(
    'Following',
    () => fetchUsersByIds(currentUser.friends || []),
    'You are not following anyone yet. Use search at the bottom to find people.',
    () => { renderFriendsList(); renderFeed(); }
  ));
  followersBtn.addEventListener('click', () => peopleSheet.open(
    'Followers',
    () => fetchFollowers(currentUser.uid),
    'No followers yet. Share your profile and post a few reviews!',
    () => { renderFriendsList(); renderFeed(); }
  ));
}

/* ---------------- Viewed (friend) profile page (bruker.html) ---------------- */
async function initViewedProfilePage() {
  const usernameEl = document.getElementById('viewed-username');
  if (!usernameEl || !currentUser) return;

  const params = new URLSearchParams(window.location.search);
  const targetUsername = (params.get('u') || '').replace(/^@/, '').toLowerCase();
  const friendBtn = document.getElementById('viewed-friend-btn');

  const unameSnap = await getDoc(doc(db, 'usernames', targetUsername));
  if (!unameSnap.exists()) {
    usernameEl.textContent = 'User not found';
    if (friendBtn) friendBtn.hidden = true;
    return;
  }
  const targetUid = unameSnap.data().uid;

  if (targetUid === currentUser.uid) {
    window.location.href = 'profil.html';
    return;
  }

  const targetSnap = await getDoc(doc(db, 'users', targetUid));
  if (!targetSnap.exists()) {
    usernameEl.textContent = 'User not found';
    if (friendBtn) friendBtn.hidden = true;
    return;
  }
  const target = { uid: targetUid, ...targetSnap.data() };

  const nameEl = document.getElementById('viewed-name');
  const bioEl = document.getElementById('viewed-bio');
  const avatarImg = document.getElementById('viewed-avatar-img');
  const avatarInitial = document.getElementById('viewed-avatar-initial');
  const lockedEl = document.getElementById('viewed-locked');
  const postsTitle = document.getElementById('viewed-posts-title');
  const postsEl = document.getElementById('viewed-posts');

  usernameEl.textContent = '@' + target.username;
  nameEl.textContent = displayName(target);
  bioEl.textContent = target.bio || '';
  if (target.avatar) {
    avatarImg.src = target.avatar;
    avatarImg.hidden = false;
    avatarInitial.hidden = true;
  } else {
    avatarInitial.textContent = displayName(target).charAt(0).toUpperCase();
  }

  function renderFriendButton() {
    const state = getFriendState(currentUser, target.uid);
    friendBtn.classList.remove('btn-outline', 'btn-primary', 'btn-ghost');
    friendBtn.disabled = false;
    if (state === 'following') {
      friendBtn.textContent = 'Following';
      friendBtn.classList.add('btn-outline');
    } else if (state === 'sent') {
      friendBtn.textContent = 'Requested';
      friendBtn.classList.add('btn-ghost');
    } else if (state === 'incoming') {
      friendBtn.textContent = 'Accept request';
      friendBtn.classList.add('btn-primary');
    } else {
      friendBtn.textContent = 'Follow';
      friendBtn.classList.add('btn-primary');
    }
  }

  const followingBtn = document.getElementById('viewed-following-btn');
  const followersBtn = document.getElementById('viewed-followers-btn');
  const followingCountEl = document.getElementById('viewed-following-count');
  const followersCountEl = document.getElementById('viewed-followers-count');
  const postsCountEl = document.getElementById('viewed-posts-count');

  function isLocked() {
    return !!target.private && !(currentUser.friends || []).includes(target.uid);
  }

  async function refreshCounts() {
    if (followingCountEl) followingCountEl.textContent = String((await fetchUsersByIds(target.friends)).length);
    if (followersCountEl) {
      try { followersCountEl.textContent = String((await fetchFollowers(target.uid)).length); }
      catch (err) { followersCountEl.textContent = '–'; }
    }
  }

  async function renderPosts() {
    if (isLocked()) {
      lockedEl.hidden = false;
      postsTitle.hidden = true;
      postsEl.innerHTML = '';
      if (postsCountEl) postsCountEl.textContent = '–';
      return;
    }
    lockedEl.hidden = true;
    postsTitle.hidden = false;
    const snap = await getDocs(query(collection(db, 'posts'), where('authorUid', '==', target.uid)));
    let posts = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    // "Friends only" posts are for the people this user follows
    const inTheirCircle = (target.friends || []).includes(currentUser.uid);
    posts = posts.filter((p) => p.visibility !== 'venner' || inTheirCircle);
    posts.sort((a, b) => postSortKey(b) - postSortKey(a));
    if (postsCountEl) postsCountEl.textContent = String(posts.length);
    postsEl.innerHTML = posts.length
      ? posts.map((p) => postToHTML(p, target.username)).join('')
      : '<p class="empty-hint">No visible reviews.</p>';
  }

  friendBtn.addEventListener('click', async () => {
    const state = getFriendState(currentUser, target.uid);
    friendBtn.disabled = true;
    try {
      if (state === 'none') await followUser(target);
      else if (state === 'incoming') await acceptFriendRequest(target.uid);
      else if (state === 'sent') await cancelFollowRequest(target.uid);
      else if (state === 'following') {
        if (!confirm(`Unfollow @${target.username}?`)) { friendBtn.disabled = false; return; }
        await unfollowUser(target.uid);
      }
    } catch (err) {
      alert('Something went wrong: ' + (err && err.message ? err.message : 'unknown error'));
    }
    friendBtn.disabled = false;
    renderFriendButton();
    await renderPosts();
    await refreshCounts();
    updateRequestBadges();
  });

  function openList(title, loader, empty) {
    if (isLocked()) { alert('Follow this account to see who they follow.'); return; }
    peopleSheet.open(title, loader, empty, () => { renderFriendButton(); renderPosts(); refreshCounts(); });
  }
  followingBtn?.addEventListener('click', () => openList(
    `Following · @${target.username}`, () => fetchUsersByIds(target.friends || []), 'Not following anyone yet.'));
  followersBtn?.addEventListener('click', () => openList(
    `Followers · @${target.username}`, () => fetchFollowers(target.uid), 'No followers yet.'));

  renderFriendButton();
  await renderPosts();
  await refreshCounts();
}

/* ---------------- App shell guard ---------------- */
function guardAppPages() {
  if (!document.body.classList.contains('app-body')) return;
  if (!currentUser) {
    window.location.href = 'logg-inn.html';
  } else {
    updateRequestBadges();
  }
}

/* ---------------- Recommendations on the home page (index.html) ---------------- */
async function initLandingRecs() {
  const section = document.getElementById('landing-recs');
  const grid = document.getElementById('landing-recs-grid');
  if (!section || !grid) return;
  try {
    const snap = await getDocs(query(collection(db, 'posts'), where('visibility', '==', 'offentlig'), limit(12)));
    const posts = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      .filter((p) => p.stars >= 4 && (p.placeName || p.address))
      .sort((a, b) => (Number(!!b.photo) - Number(!!a.photo)) || (b.stars - a.stars) || (postSortKey(b) - postSortKey(a)))
      .slice(0, 6);
    if (!posts.length) return;
    grid.innerHTML = posts.map((p) => recToHTML(p)).join('');
    section.hidden = false;
  } catch (err) {
    // No access or network error: show the home page without recommendations.
  }
}

function recToHTML(post) {
  const photo = post.photo
    ? `<img class="rec-photo-img" src="${post.photo}" alt="" loading="lazy">`
    : `<div class="photo-icon-wrap"><svg width="34" height="34" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6 10.5 12 5l6 5.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M7.5 9.5V18a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1V9.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></div>`;
  const heading = post.placeName || post.address;
  const tags = post.tags && post.tags.length
    ? `<div class="post-tags">${post.tags.slice(0, 4).map((t) => `<span class="tag-pill">#${escapeHTML(t)}</span>`).join('')}</div>`
    : '';
  const dateStr = formatDate(post.postDate || post.createdAt);
  return `
    <article class="feed-card rec-card">
      <div class="polaroid-photo feed-photo photo-1">${photo}</div>
      <div class="polaroid-caption">
        <span class="place-name">${escapeHTML(heading)}</span>
        <span class="stars">${starString(post.stars)}</span>
      </div>
      ${post.text ? `<p class="feed-text">${escapeHTML(post.text)}</p>` : ''}
      ${tags}
      ${dateStr ? `<div class="feed-meta"><span class="feed-date">${dateStr}</span></div>` : ''}
    </article>
  `;
}

initLandingRecs();

/* ---------------- Map page (kart.html) ---------------- */
const mapState = { scope: 'alle', top: false };
let mapCtl = null;

const MAP_PIN_SVG = `<svg viewBox="0 0 100 120" aria-hidden="true"><path d="M50 4 C26 4 8 22 8 46 C8 76 50 116 50 116 C50 116 92 76 92 46 C92 22 74 4 50 4 Z" fill="currentColor" stroke="#fff" stroke-width="6"/><path stroke-linejoin="round" d="M50 21 L56.2 37.5 L73.8 38.3 L60 49.2 L64.7 66.2 L50 56.5 L35.3 66.2 L40 49.2 L26.2 38.3 L43.8 37.5 Z" fill="#fff"/></svg>`;

function mapPinIcon(count) {
  return L.divIcon({
    className: 'sw-pin-icon',
    html: `<div class="sw-pin">${MAP_PIN_SVG}${count > 1 ? `<span class="sw-pin-count">${count}</span>` : ''}</div>`,
    iconSize: [40, 48],
    iconAnchor: [20, 46],
  });
}

function validCoord(p) {
  return typeof p.lat === 'number' && typeof p.lng === 'number' && isFinite(p.lat) && isFinite(p.lng);
}

function mapCardHTML(group) {
  const posts = [...group.posts].sort((a, b) => postSortKey(b) - postSortKey(a));
  const named = posts.find((p) => p.placeName) || posts[0];
  const heading = named.placeName || named.address;
  const avg = averageStars(posts);
  const gmaps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(named.address)}`;
  const many = posts.length > 1;

  const slides = posts.map((p) => {
    const author = group.usersMap[p.authorUid];
    const who = author
      ? `<a href="bruker.html?u=${encodeURIComponent(author.username)}" class="feed-author-link">@${escapeHTML(author.username)}</a>`
      : '<span>@?</span>';
    const photo = p.photo
      ? `<img src="${p.photo}" alt="" loading="lazy">`
      : `<span class="map-thumb-empty">${PIN_SVG}</span>`;
    const date = formatDate(p.postDate || p.createdAt);
    const vis = p.visibility === 'venner' ? '<span class="vis-pill">Friends only</span>' : '';
    const tags = p.tags && p.tags.length
      ? `<div class="post-tags">${p.tags.map((t) => `<span class="tag-pill">#${escapeHTML(t)}</span>`).join('')}</div>`
      : '';
    const likes = Array.isArray(p.likes) ? p.likes : [];
    const liked = likes.includes(currentUser.uid);
    const likeBtn = `<button type="button" class="like-btn${liked ? ' liked' : ''}" data-id="${p.id}" aria-pressed="${liked}" aria-label="Like this review">${HEART_SVG}<span class="like-count">${likes.length || ''}</span></button>`;
    return `
      <article class="map-slide">
        <div class="map-polaroid">
          <div class="map-polaroid-photo">${photo}</div>
          <div class="map-polaroid-cap">${starString(p.stars)}</div>
        </div>
        <div class="map-slide-body">
          <div class="map-review-top"><span class="map-score">${formatStars(p.stars)}</span>${vis}</div>
          ${p.text ? `<p class="map-review-text">${escapeHTML(p.text)}</p>` : '<p class="map-review-text map-review-empty">No comment.</p>'}
          ${tags}
          <div class="map-review-meta"><span class="map-review-who">${who}${date ? `<span class="feed-date">${date}</span>` : ''}</span>${likeBtn}</div>
        </div>
      </article>`;
  }).join('');

  const dots = many
    ? `<div class="map-dots" aria-hidden="true">${posts.map((_, i) => `<button type="button" class="map-dot${i === 0 ? ' active' : ''}" data-i="${i}" tabindex="-1"></button>`).join('')}<span class="map-count">1 / ${posts.length}</span></div>`
    : '';
  const navBtns = many
    ? `<button type="button" class="map-nav map-prev" aria-label="Previous review" hidden>‹</button><button type="button" class="map-nav map-next" aria-label="Next review">›</button>`
    : '';

  return `
    <div class="map-card-head">
      <div class="map-card-title">
        <h3>${escapeHTML(heading)}</h3>
        <div class="map-card-sub">${starString(Math.round((avg || 0) * 2) / 2)}<span>${avg ? formatStars(Math.round(avg * 10) / 10) : '–'} · ${posts.length} ${posts.length === 1 ? 'review' : 'reviews'}</span></div>
        <a class="post-address-line" href="${gmaps}" target="_blank" rel="noopener">${PIN_SVG}<span>${escapeHTML(named.address)}</span></a>
      </div>
      <button type="button" class="modal-close" id="map-card-close" aria-label="Close">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M5 5l14 14M19 5 5 19" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
      </button>
    </div>
    <div class="map-slider-wrap">
      <div class="map-slider" tabindex="0" aria-label="${many ? 'Reviews, swipe to see the next one' : 'Review'}">${slides}</div>
      ${navBtns}
    </div>
    ${dots}`;
}

// Swipe (or tap the arrows/dots) to move between reviews of the same place.
function bindMapSlider(card) {
  const slider = card.querySelector('.map-slider');
  if (!slider || slider.children.length < 2) return;
  const n = slider.children.length;
  const dots = [...card.querySelectorAll('.map-dot')];
  const count = card.querySelector('.map-count');
  const prev = card.querySelector('.map-prev');
  const next = card.querySelector('.map-next');
  const index = () => Math.max(0, Math.min(n - 1, Math.round(slider.scrollLeft / Math.max(1, slider.clientWidth))));
  const go = (i) => slider.scrollTo({ left: Math.max(0, Math.min(n - 1, i)) * slider.clientWidth, behavior: 'smooth' });
  const update = () => {
    const i = index();
    dots.forEach((d, k) => d.classList.toggle('active', k === i));
    if (count) count.textContent = `${i + 1} / ${n}`;
    if (prev) prev.hidden = i === 0;
    if (next) next.hidden = i === n - 1;
  };
  slider.addEventListener('scroll', update, { passive: true });
  prev?.addEventListener('click', () => go(index() - 1));
  next?.addEventListener('click', () => go(index() + 1));
  dots.forEach((d) => d.addEventListener('click', () => go(Number(d.dataset.i))));
  slider.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); go(index() + 1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(index() - 1); }
  });
}

async function initMapPage() {
  const el = document.getElementById('map');
  if (!el || !currentUser || mapCtl) return;
  const status = document.getElementById('map-status');
  const empty = document.getElementById('map-empty');
  const card = document.getElementById('map-card');

  if (typeof L === 'undefined') {
    status.textContent = 'The map could not load. Check your internet connection and reload.';
    status.hidden = false;
    return;
  }

  const map = L.map(el, { zoomControl: false, worldCopyJump: true }).setView([59.91, 10.75], 11);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
  }).addTo(map);
  L.control.zoom({ position: 'topright' }).addTo(map);

  // "Find me" button
  const Locate = L.Control.extend({
    onAdd() {
      const btn = L.DomUtil.create('button', 'map-locate');
      btn.type = 'button';
      btn.setAttribute('aria-label', 'Show my location');
      btn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="12" cy="12" r="3.2" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="7.5" stroke="currentColor" stroke-width="1.8"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
      L.DomEvent.disableClickPropagation(btn);
      L.DomEvent.on(btn, 'click', () => map.locate({ setView: true, maxZoom: 15 }));
      return btn;
    },
  });
  new Locate({ position: 'topright' }).addTo(map);

  let meDot = null;
  let statusTimer = null;
  function flash(msg, ms) {
    status.textContent = msg;
    status.hidden = false;
    clearTimeout(statusTimer);
    if (ms) statusTimer = setTimeout(() => { status.hidden = true; }, ms);
  }
  map.on('locationfound', (e) => {
    if (meDot) meDot.remove();
    meDot = L.circleMarker(e.latlng, { radius: 8, color: '#fff', weight: 3, fillColor: '#2fb989', fillOpacity: 1 }).addTo(map);
  });
  map.on('locationerror', () => flash('Couldn’t get your location. Check your browser’s location permission.', 4000));

  const layer = L.layerGroup().addTo(map);
  let touched = false;
  el.addEventListener('pointerdown', () => { touched = true; });

  function closeCard() {
    card.hidden = true;
    el.querySelectorAll('.sw-pin.selected').forEach((n) => n.classList.remove('selected'));
  }
  map.on('click', closeCard);
  card.addEventListener('click', (e) => { if (e.target.closest('#map-card-close')) closeCard(); });

  let pool = null;
  let located = [];   // posts that have coordinates
  let missing = [];   // posts with an address but no coordinates yet
  let noAddress = 0;
  let runId = 0;

  function applyCoords(post, pos) {
    post.lat = pos.lat;
    post.lng = pos.lng;
  }

  function draw(fit) {
    layer.clearLayers();
    closeCard();
    const friendSet = pool.friendSet;
    let list = located;
    if (mapState.scope === 'venner') list = list.filter((p) => friendSet.has(p.authorUid));
    if (mapState.scope === 'offentlig') list = list.filter((p) => !friendSet.has(p.authorUid));
    if (mapState.top) list = list.filter((p) => p.stars >= 4);

    const groups = {};
    list.forEach((p) => {
      const key = `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
      (groups[key] = groups[key] || { lat: p.lat, lng: p.lng, posts: [], usersMap: pool.usersMap }).posts.push(p);
    });
    const all = Object.values(groups);
    all.forEach((g) => {
      const marker = L.marker([g.lat, g.lng], { icon: mapPinIcon(g.posts.length), keyboard: true, title: (g.posts.find((p) => p.placeName) || g.posts[0]).placeName || '' });
      marker.on('click', (e) => {
        if (e.originalEvent) L.DomEvent.stopPropagation(e.originalEvent);
        closeCard();
        card.innerHTML = mapCardHTML(g);
        card.scrollTop = 0;
        bindMapSlider(card);
        card.hidden = false;
        const node = marker.getElement()?.querySelector('.sw-pin');
        if (node) node.classList.add('selected');
        // Move the pin into the free space above the card so it isn't hidden behind it.
        const pt = map.latLngToContainerPoint([g.lat, g.lng]);
        const freeH = el.clientHeight - card.offsetHeight - 12;
        const wantY = Math.max(90, freeH / 2 + 24);
        map.panBy([pt.x - el.clientWidth / 2, pt.y - wantY], { animate: true });
      });
      marker.addTo(layer);
    });

    if (!all.length && located.length) flash('No pins match this filter.', 2500);
    const nothingYet = located.length === 0 && missing.length === 0;
    empty.hidden = !(nothingYet && !all.length);
    if (fit && all.length) {
      const bounds = L.latLngBounds(all.map((g) => [g.lat, g.lng]));
      map.fitBounds(bounds, { padding: [60, 60], maxZoom: 15, animate: false });
    }
    return all.length;
  }

  async function load() {
    const myRun = ++runId;
    flash('Loading reviews…');
    pool = await getSearchPool();
    if (myRun !== runId) return;
    const cache = geoCacheRead();
    located = [];
    missing = [];
    noAddress = 0;
    pool.posts.forEach((p) => {
      if (validCoord(p)) { located.push(p); return; }
      if (!p.address) { noAddress += 1; return; }
      const hit = cache[geoKey(p.address)];
      if (hit && hit.lat != null) { applyCoords(p, hit); located.push(p); return; }
      if (hit && hit.miss && Date.now() - hit.miss < GEO_RETRY_MS) return; // address not found
      missing.push(p);
    });
    touched = false;
    draw(true);
    status.hidden = true;

    // Older posts have no coordinates yet: look them up one by one, pins appear as they are found.
    const byAddress = {};
    missing.forEach((p) => { (byAddress[geoKey(p.address)] = byAddress[geoKey(p.address)] || []).push(p); });
    const addresses = Object.keys(byAddress);
    let left = addresses.length;
    for (const key of addresses) {
      if (myRun !== runId) return;
      flash(`Placing ${left} ${left === 1 ? 'spot' : 'spots'} on the map…`);
      const first = byAddress[key][0];
      const pos = await geocodeAddress(first.address, first.placeName);
      left -= 1;
      if (myRun !== runId) return;
      if (pos) {
        byAddress[key].forEach((p) => {
          applyCoords(p, pos);
          located.push(p);
          // Save the coordinates on your own posts so they are only looked up once.
          if (p.authorUid === currentUser.uid) {
            updateDoc(doc(db, 'posts', p.id), { lat: pos.lat, lng: pos.lng }).catch(() => {});
          }
        });
        draw(!touched);
      }
    }
    status.hidden = true;
  }

  // Filters
  document.querySelectorAll('.map-scope').forEach((b) => b.addEventListener('click', () => {
    mapState.scope = b.dataset.value;
    document.querySelectorAll('.map-scope').forEach((x) => x.classList.toggle('active', x === b));
    if (pool) draw(true);
  }));
  const topBtn = document.getElementById('map-top');
  topBtn?.addEventListener('click', () => {
    mapState.top = !mapState.top;
    topBtn.classList.toggle('active', mapState.top);
    topBtn.setAttribute('aria-pressed', String(mapState.top));
    if (pool) draw(true);
  });

  mapCtl = { map, reload: load };
  try {
    await load();
  } catch (err) {
    flash('Could not load reviews: ' + (err && err.message ? err.message : 'unknown error'));
  }
}

// Called after a post is saved so the map picks up the new pin.
function refreshMapPage() {
  if (mapCtl) mapCtl.reload().catch(() => {});
}

/* ---------------- Auth state entry point ---------------- */
onAuthStateChanged(auth, async (fbUser) => {
  // Deleting the account signs the user out; the delete flow handles the redirect.
  if (deletingAccount) return;
  if (fbUser) {
    const snap = await getDoc(doc(db, 'users', fbUser.uid));
    currentUser = snap.exists() ? { uid: fbUser.uid, ...snap.data() } : null;
  } else {
    currentUser = null;
  }

  updateDrawerLoginButton();
  guardAppPages();
  initSearchAndRequests();
  initProfilePage();
  await initViewedProfilePage();
  await renderFeed();
  await initMapPage();
});
