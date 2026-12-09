import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-app.js";
import { getAuth, signInWithPopup, GoogleAuthProvider, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-auth.js";
import {
  getFirestore, doc, getDoc, getDocs, collection, addDoc, setDoc, updateDoc,
  onSnapshot, query, where, increment, serverTimestamp, runTransaction
} from "https://www.gstatic.com/firebasejs/10.7.0/firebase-firestore.js";

// TODO: 請替換為您的 Firebase 專案設定
const firebaseConfig = {
  apiKey: "AIzaSyDjz0VUwlzRaxchvxVz-uWmOcCbEWUlKho",
  authDomain: "wallet-2026pos.firebaseapp.com",
  projectId: "wallet-2026pos"
};
const app = initializeApp(firebaseConfig);
const auth = getAuth();
const db = getFirestore();
const provider = new GoogleAuthProvider();

// ==========================================
// 全域狀態
// ==========================================
const urlParams = new URLSearchParams(window.location.search);
const paramStore = urlParams.get('store');
const paramMode = urlParams.get('mode');

let currentStoreId = '';
let currentOrderMode = paramMode === 'onsite' ? 'onsite_dinein' : 'online';
let currentUserData = null;
let currentStoreSettings = {};
let marketingConfig = {
  levels: [
    { name: '早餐新手', minSpent: 0, rewardTitle: '', type: 'discount', value: 0, minSpend: 0, validDays: 30 },
    { name: '熟客達人', minSpent: 500, rewardTitle: '升級折抵券', type: 'discount', value: 20, minSpend: 100, validDays: 30 },
    { name: '黃金老饕', minSpent: 1500, rewardTitle: '黃金貴賓券', type: 'discount', value: 50, minSpend: 150, validDays: 30 }
  ],
  achievements: [
    { icon: '👶', name: '早餐初心', minSpent: 0 },
    { icon: '🥪', name: '早起鳥兒', minSpent: 300 },
    { icon: '👑', name: '約豊鐵粉', minSpent: 1000 }
  ],
  monthlyCoupons: {},
  birthdayCoupon: { enabled: false }
};

let menuByCategory = {};
let activeCategory = '';
let cart = [];
let userCoupons = [];
let dailySlotsUsed = {};

let unsubMenu = null;
let unsubStore = null;
let unsubDailySlots = null;
let unsubUser = null;
let unsubCoupons = null;
let unsubOrders = null;

const loginStoreSelect = document.getElementById('customer-store-select');
const appStoreSelect = document.getElementById('app-store-select');

// ==========================================
// 1. 動態載入開放中的分店清單
// ==========================================
async function initCustomerBranches() {
  try {
    const snap = await getDocs(collection(db, "branches"));
    const activeBranches = [];
    snap.forEach(d => {
      const data = d.data();
      if (data.info?.isActive !== false) {
        activeBranches.push({ id: d.id, name: data.info?.name || d.id });
      }
    });

    if (activeBranches.length === 0) return;

    const optionsHtml = activeBranches.map(b => `<option value="${b.id}">${b.name}</option>`).join('');
    loginStoreSelect.innerHTML = optionsHtml;
    appStoreSelect.innerHTML = optionsHtml;

    const matched = activeBranches.find(b => b.id === paramStore);
    currentStoreId = matched ? matched.id : activeBranches[0].id;
    loginStoreSelect.value = currentStoreId;
    appStoreSelect.value = currentStoreId;
  } catch (err) {
    console.error("載入門市清單失敗", err);
  }
}
const branchesReadyPromise = initCustomerBranches();

// 載入行銷與等級設定
async function loadMarketingConfig() {
  try {
    const snap = await getDoc(doc(db, "system_config", "marketing"));
    if (snap.exists()) {
      const d = snap.data();
      if (Array.isArray(d.levels) && d.levels.length > 0) marketingConfig.levels = d.levels;
      if (Array.isArray(d.achievements) && d.achievements.length > 0) marketingConfig.achievements = d.achievements;
      if (d.monthlyCoupons) marketingConfig.monthlyCoupons = d.monthlyCoupons;
      if (d.birthdayCoupon) marketingConfig.birthdayCoupon = d.birthdayCoupon;
    }
  } catch (err) {
    console.warn("讀取行銷設定失敗，使用預設值", err);
  }
}

// ==========================================
// 2. 登入與門市切換
// ==========================================
document.getElementById('btn-google-login').addEventListener('click', () => signInWithPopup(auth, provider));
document.getElementById('btn-logout').addEventListener('click', () => signOut(auth));

loginStoreSelect.addEventListener('change', (e) => {
  currentStoreId = e.target.value;
});

appStoreSelect.addEventListener('change', (e) => {
  if (cart.length > 0 && !confirm("切換門市將清空目前購物車，確定要切換嗎？")) {
    e.target.value = currentStoreId;
    return;
  }
  currentStoreId = e.target.value;
  cart = [];
  renderCartBadge();
  startStoreListeners(currentStoreId);
});

onAuthStateChanged(auth, async (user) => {
  if (user) {
    await branchesReadyPromise;
    await loadMarketingConfig();

    if (!currentStoreId) {
      alert("目前暫無開放點餐的門市，請稍後再試。");
      return;
    }

    document.getElementById('login-section').classList.add('hidden');
    document.getElementById('main-app').classList.remove('hidden');
    appStoreSelect.value = currentStoreId;

    const userRef = doc(db, "users", user.uid);
    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) {
      await setDoc(userRef, {
        name: user.displayName || '顧客',
        email: user.email || '',
        phone: '',
        birthMonth: '',
        totalSpent: 0,
        noShowCount: 0,
        isBlacklisted: false,
        createdAt: serverTimestamp()
      });
    }

    listenToUserProfile(user.uid);
    listenToUserCoupons(user.uid);
    listenToUserOrders(user.uid);
    startStoreListeners(currentStoreId);
    setOrderMode(currentOrderMode);
  } else {
    document.getElementById('login-section').classList.remove('hidden');
    document.getElementById('main-app').classList.add('hidden');
    cleanupListeners();
  }
});

function cleanupListeners() {
  [unsubMenu, unsubStore, unsubDailySlots, unsubUser, unsubCoupons, unsubOrders].forEach(fn => {
    if (fn) fn();
  });
  unsubMenu = unsubStore = unsubDailySlots = unsubUser = unsubCoupons = unsubOrders = null;
}

// ==========================================
// 3. 會員狀態、自動發券與綁定手機
// ==========================================
function listenToUserProfile(uid) {
  if (unsubUser) unsubUser();
  unsubUser = onSnapshot(doc(db, "users", uid), (snap) => {
    if (!snap.exists()) return;
    currentUserData = { uid, ...snap.data() };

    if (!currentUserData.phone) {
      document.getElementById('phone-modal').classList.remove('hidden');
    } else {
      document.getElementById('phone-modal').classList.add('hidden');
    }

    document.getElementById('system-alert').classList.toggle('hidden', !currentUserData.isBlacklisted);

    renderMemberStatus(currentUserData);
    checkAndAutoIssueCoupons(currentUserData);
  });
}

document.getElementById('btn-save-phone').addEventListener('click', async () => {
  const phone = document.getElementById('input-user-phone').value.trim();
  const birthMonth = document.getElementById('input-user-birthmonth').value;
  if (!/^09\d{8}$/.test(phone)) return alert("請輸入正確的 10 碼台灣手機號碼（09 開頭）！");

  await updateDoc(doc(db, "users", auth.currentUser.uid), {
    phone,
    birthMonth: birthMonth ? parseInt(birthMonth, 10) : ''
  });
  document.getElementById('phone-modal').classList.add('hidden');
});

function renderMemberStatus(user) {
  const spent = user.totalSpent || 0;
  const levels = [...marketingConfig.levels].sort((a, b) => a.minSpent - b.minSpent);

  let currentLvl = levels[0];
  let nextLvl = null;
  for (let i = 0; i < levels.length; i++) {
    if (spent >= levels[i].minSpent) {
      currentLvl = levels[i];
      nextLvl = levels[i + 1] || null;
    }
  }

  document.getElementById('user-level-name').innerText = currentLvl.name;
  document.getElementById('user-spent').innerText = spent;

  if (nextLvl) {
    const diff = Math.max(0, nextLvl.minSpent - spent);
    const range = Math.max(1, nextLvl.minSpent - currentLvl.minSpent);
    const pct = Math.min(100, Math.round(((spent - currentLvl.minSpent) / range) * 100));
    document.getElementById('next-level-name').innerText = nextLvl.name;
    document.getElementById('level-diff').innerText = diff;
    document.getElementById('level-reward').innerText = nextLvl.rewardTitle || '專屬好禮';
    document.getElementById('level-progress').style.width = `${pct}%`;
  } else {
    document.getElementById('next-level-name').innerText = '最高等級';
    document.getElementById('level-diff').innerText = '0';
    document.getElementById('level-reward').innerText = '已全數解鎖';
    document.getElementById('level-progress').style.width = '100%';
  }

  const badgesEl = document.getElementById('user-badges');
  const unlocked = marketingConfig.achievements.filter(a => spent >= (a.minSpent || 0));
  badgesEl.innerHTML = unlocked.map(a => `<span class="badge">${a.icon || '🏅'} ${a.name}</span>`).join('') || '<span class="badge">👶 早餐初心</span>';

  document.getElementById('mc-name').innerText = user.name || '會員';
  document.getElementById('mc-level').innerText = `👑 ${currentLvl.name}`;
  const rawPhone = user.phone || '尚未綁定';
  document.getElementById('mc-phone').innerText = rawPhone.length === 10
    ? `${rawPhone.slice(0, 4)}-${rawPhone.slice(4, 7)}-${rawPhone.slice(7)}`
    : rawPhone;
  document.getElementById('mc-spent').innerText = `$${spent}`;
}

async function checkAndAutoIssueCoupons(user) {
  if (!user.phone || user.isBlacklisted) return;
  const uid = user.uid;
  const spent = user.totalSpent || 0;
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;

  const issueIfMissing = async (docId, payload) => {
    const cRef = doc(db, "users", uid, "coupons", docId);
    const snap = await getDoc(cRef);
    if (!snap.exists()) {
      await setDoc(cRef, { ...payload, isUsed: false, issuedAt: serverTimestamp() });
    }
  };

  for (const lvl of marketingConfig.levels) {
    if (lvl.minSpent > 0 && spent >= lvl.minSpent && lvl.rewardTitle) {
      const exp = new Date(Date.now() + (lvl.validDays || 30) * 86400000).toLocaleDateString('en-CA');
      await issueIfMissing(`lvl_${lvl.minSpent}`, {
        title: lvl.rewardTitle,
        type: lvl.type === 'item' ? 'gift' : (lvl.type || 'discount'),
        value: lvl.value,
        minSpend: Number(lvl.minSpend) || 0,
        weekdayOnly: false,
        expiresAt: exp
      });
    }
  }

  const mCfg = marketingConfig.monthlyCoupons?.[String(month)];
  if (mCfg?.enabled && mCfg.title) {
    const exp = new Date(Date.now() + (mCfg.validDays || 14) * 86400000).toLocaleDateString('en-CA');
    await issueIfMissing(`month_${year}_${month}`, {
      title: mCfg.title,
      type: mCfg.type === 'item' ? 'gift' : (mCfg.type || 'discount'),
      value: mCfg.value,
      minSpend: Number(mCfg.minSpend) || 0,
      weekdayOnly: !!mCfg.weekdayOnly,
      expiresAt: exp
    });
  }

  const bCfg = marketingConfig.birthdayCoupon;
  if (bCfg?.enabled && Number(user.birthMonth) === month && bCfg.title) {
    const lastDay = new Date(year, month, 0).toLocaleDateString('en-CA');
    await issueIfMissing(`bday_${year}_${month}`, {
      title: bCfg.title,
      type: bCfg.type === 'item' ? 'gift' : (bCfg.type || 'discount'),
      value: bCfg.value,
      minSpend: Number(bCfg.minSpend) || 0,
      weekdayOnly: false,
      expiresAt: lastDay
    });
  }
}

function listenToUserCoupons(uid) {
  if (unsubCoupons) unsubCoupons();
  const q = query(collection(db, "users", uid, "coupons"), where("isUsed", "==", false));
  unsubCoupons = onSnapshot(q, (snap) => {
    const todayStr = new Date().toLocaleDateString('en-CA');
    userCoupons = [];
    snap.forEach(d => {
      const c = { id: d.id, ...d.data() };
      if (!c.expiresAt || c.expiresAt >= todayStr) userCoupons.push(c);
    });
    renderCouponsModalList();
    renderCartCouponOptions();
  });
}

function renderCouponsModalList() {
  const el = document.getElementById('coupons-list');
  if (userCoupons.length === 0) {
    el.innerHTML = '<p style="text-align:center; color:#999; padding:20px 0;">目前沒有可用的優待券</p>';
    return;
  }
  el.innerHTML = userCoupons.map(c => {
    const desc = (c.type === 'gift' || c.type === 'item') ? `🎁 贈送：${c.value}` : `💰 折抵：$${c.value}`;
    const cond = `${c.minSpend ? `滿 $${c.minSpend} 可用` : '無低消'}${c.weekdayOnly ? '・限平日' : ''}`;
    return `
      <div style="border:1px solid #ffe082; background:#fffdf5; border-radius:8px; padding:12px; margin-bottom:10px;">
        <div style="font-weight:bold; color:#d35400; font-size:1.05em;">🎟️ ${c.title}</div>
        <div style="font-size:0.92em; margin:4px 0;">${desc}（${cond}）</div>
        <div style="font-size:0.8em; color:#888;">效期至：${c.expiresAt || '無期限'}</div>
      </div>
    `;
  }).join('');
}

// ==========================================
// 4. 點餐模式切換（網路預訂 / 現場內用 / 現場外帶）
// ==========================================
function setOrderMode(mode) {
  currentOrderMode = mode;
  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.classList.remove('active-online', 'active-dinein', 'active-takeout');
    if (btn.dataset.mode === mode) {
      if (mode === 'online') btn.classList.add('active-online');
      if (mode === 'onsite_dinein') btn.classList.add('active-dinein');
      if (mode === 'onsite_takeout') btn.classList.add('active-takeout');
    }
  });
  const isOnsite = mode.startsWith('onsite_');
  document.getElementById('onsite-notice').classList.toggle('hidden', !isOnsite);
  document.getElementById('slot-selection-section').classList.toggle('hidden', isOnsite);

  const btnCheckout = document.getElementById('btn-checkout');
  if (mode === 'onsite_dinein') btnCheckout.innerText = '送出內用單（請至櫃檯結帳）';
  else if (mode === 'onsite_takeout') btnCheckout.innerText = '送出現場外帶單（請至櫃檯結帳）';
  else btnCheckout.innerText = '確認送出網路預訂';

  renderCartModal();
}

document.querySelectorAll('.mode-btn').forEach(btn => {
  btn.addEventListener('click', () => setOrderMode(btn.dataset.mode));
});

// ==========================================
// 5. 監聽門市設定與菜單
// ==========================================
function startStoreListeners(storeId) {
  if (unsubStore) unsubStore();
  if (unsubMenu) unsubMenu();

  unsubStore = onSnapshot(doc(db, "branches", storeId), (snap) => {
    currentStoreSettings = snap.exists() ? (snap.data().settings || {}) : {};
    initPickupDates();
  });

  unsubMenu = onSnapshot(collection(db, "branches", storeId, "menu"), (snap) => {
    menuByCategory = {};
    snap.forEach(d => {
      const item = d.data();
      if (item.isAvailable !== false) {
        const cat = item.category || '未分類';
        if (!menuByCategory[cat]) menuByCategory[cat] = [];
        menuByCategory[cat].push({ id: d.id, ...item, category: cat });
      }
    });
    const cats = Object.keys(menuByCategory);
    if (!cats.includes(activeCategory)) activeCategory = cats[0] || '';
    renderCategoryTabs();
    renderMenuList();
  });
}

function renderCategoryTabs() {
  const tabsEl = document.getElementById('category-tabs');
  const cats = Object.keys(menuByCategory);
  tabsEl.innerHTML = cats.map(cat =>
    `<button type="button" class="tab-btn ${cat === activeCategory ? 'active' : ''}" data-cat="${cat}">${cat}</button>`
  ).join('');
  tabsEl.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      activeCategory = btn.dataset.cat;
      renderCategoryTabs();
      renderMenuList();
    });
  });
}

function renderMenuList() {
  const listEl = document.getElementById('customer-menu-list');
  const items = menuByCategory[activeCategory] || [];
  if (items.length === 0) {
    listEl.innerHTML = '<p style="text-align:center; color:#999;">此分類目前無供應餐點</p>';
    return;
  }

  listEl.innerHTML = items.map(item => {
    let tagHtml = '';
    if (item.tags) {
      const isVeg = item.tags.includes('素食');
      tagHtml = `<span class="tag ${isVeg ? 'tag-vegetarian' : ''}">${item.tags}</span>`;
    }
    const notesHtml = item.default_notes ? `<div class="item-notes">備註：${item.default_notes}</div>` : '';

    let addonsHtml = '';
    const addonOptions = item.addons
      ? String(item.addons).split(/[、,，]/).map(a => a.trim()).filter(Boolean)
      : [];
    const addonPrice = Number(item.addons_price) || 0;

    if (addonOptions.length > 0) {
      addonsHtml = `<div class="addons-box">` + addonOptions.map((opt, idx) => {
        const cid = `addon_${item.id}_${idx}`;
        return `<label class="addon-label" for="${cid}"><input type="checkbox" id="${cid}" value="${opt}" data-price="${addonPrice}">${opt} (+$${addonPrice})</label>`;
      }).join('') + `</div>`;
    }

    return `
      <div class="menu-item-card">
        <div class="item-header">
          <span class="item-name">${item.name}</span>
          ${tagHtml}
        </div>
        ${notesHtml}
        ${addonsHtml}
        <div class="action-area">
          <span class="price-text">$${item.price}</span>
          <button type="button" class="btn-add" data-id="${item.id}" data-count="${addonOptions.length}">加入</button>
        </div>
      </div>
    `;
  }).join('');

  listEl.querySelectorAll('.btn-add').forEach(btn => {
    btn.addEventListener('click', () => {
      const item = items.find(i => i.id === btn.dataset.id);
      if (item) addToCart(item, Number(btn.dataset.count) || 0);
    });
  });
}

// ==========================================
// 6. 購物車與優惠券計算（已加入商品 [分類] 標籤顯示）
// ==========================================
function addToCart(item, addonsCount) {
  let finalPrice = Number(item.price) || 0;
  const selectedAddons = [];

  for (let i = 0; i < addonsCount; i++) {
    const cb = document.getElementById(`addon_${item.id}_${i}`);
    if (cb && cb.checked) {
      selectedAddons.push(cb.value);
      finalPrice += Number(cb.dataset.price) || 0;
      cb.checked = false;
    }
  }

  const category = item.category || activeCategory || '未分類';
  const addonsText = selectedAddons.join('、');
  const cartKey = `${item.id}__${category}__${addonsText}`;
  const existing = cart.find(c => c.cartKey === cartKey);
  if (existing) {
    existing.qty += 1;
  } else {
    cart.push({
      cartKey,
      id: item.id,
      name: item.name,
      category,
      addonsText,
      price: finalPrice,
      qty: 1
    });
  }
  renderCartBadge();
}

function renderCartBadge() {
  const totalQty = cart.reduce((s, i) => s + i.qty, 0);
  document.getElementById('cart-badge').innerText = totalQty;
  document.getElementById('floating-cart-btn').classList.toggle('hidden', totalQty === 0);
}

function getCartSubtotal() {
  return cart.reduce((s, i) => s + i.price * i.qty, 0);
}

function isSelectedDateHoliday() {
  const dateStr = currentOrderMode === 'online'
    ? (document.getElementById('pickup-date-select').value || new Date().toLocaleDateString('en-CA'))
    : new Date().toLocaleDateString('en-CA');
  const cal = currentStoreSettings.calendar?.[dateStr];
  if (cal && cal.mode) return cal.mode === 'holiday';
  const day = new Date(dateStr + 'T00:00:00').getDay();
  return day === 0 || day === 6;
}

function renderCartCouponOptions() {
  const select = document.getElementById('cart-coupon-select');
  const prevVal = select.value;
  const subtotal = getCartSubtotal();
  const isHoliday = isSelectedDateHoliday();

  select.innerHTML = '<option value="">不使用優待券</option>';
  userCoupons.forEach(c => {
    const minSpend = Number(c.minSpend) || 0;
    const lockedBySpend = subtotal < minSpend;
    const lockedByDay = c.weekdayOnly && isHoliday;
    const disabled = lockedBySpend || lockedByDay;
    let reason = '';
    if (lockedByDay) reason = '（限平日）';
    else if (lockedBySpend) reason = `（未滿$${minSpend}）`;

    const desc = (c.type === 'gift' || c.type === 'item') ? `贈:${c.value}` : `折$${c.value}`;
    const opt = document.createElement('option');
    opt.value = c.id;
    opt.disabled = disabled;
    opt.innerText = `${c.title} [${desc}] ${reason}`;
    select.appendChild(opt);
  });

  if ([...select.options].some(o => o.value === prevVal && !o.disabled)) {
    select.value = prevVal;
  } else {
    select.value = '';
  }
}

function renderCartModal() {
  const itemsEl = document.getElementById('cart-items');
  if (cart.length === 0) {
    itemsEl.innerHTML = '<p style="text-align:center; color:#999;">購物車目前是空的</p>';
  } else {
    itemsEl.innerHTML = cart.map((item, idx) => `
      <div class="cart-row">
        <div style="flex:1;">
          <div style="margin-bottom: 3px;">
            <span style="background:#e8daef; color:#732d91; padding:2px 6px; border-radius:4px; font-size:0.8em; font-weight:bold; margin-right:5px;">[${item.category || '未分類'}]</span>
            <strong>${item.name}</strong>
          </div>
          ${item.addonsText ? `<div style="font-size:0.85em; color:#732d91;">+${item.addonsText}</div>` : ''}
          <div style="font-size:0.88em; color:#e74c3c;">$${item.price}</div>
        </div>
        <div style="display:flex; align-items:center; gap:8px;">
          <button type="button" class="qty-btn" data-idx="${idx}" data-delta="-1">-</button>
          <strong>${item.qty}</strong>
          <button type="button" class="qty-btn" data-idx="${idx}" data-delta="1">+</button>
        </div>
      </div>
    `).join('');

    itemsEl.querySelectorAll('.qty-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.idx);
        const delta = Number(btn.dataset.delta);
        cart[idx].qty += delta;
        if (cart[idx].qty <= 0) cart.splice(idx, 1);
        renderCartBadge();
        renderCartModal();
      });
    });
  }

  renderCartCouponOptions();
  updateCartTotals();
}

function updateCartTotals() {
  const subtotal = getCartSubtotal();
  const couponId = document.getElementById('cart-coupon-select').value;
  const coupon = userCoupons.find(c => c.id === couponId);

  let discount = 0;
  if (coupon && coupon.type !== 'gift' && coupon.type !== 'item') {
    discount = Math.min(subtotal, Number(coupon.value) || 0);
  }
  const finalTotal = Math.max(0, subtotal - discount);

  document.getElementById('cart-subtotal').innerText = `$${subtotal}`;
  document.getElementById('cart-discount-row').classList.toggle('hidden', discount === 0);
  document.getElementById('cart-discount').innerText = `-$${discount}`;
  document.getElementById('cart-total').innerText = `$${finalTotal}`;

  const timeVal = document.getElementById('pickup-time-select').value;
  const blocked = currentUserData?.isBlacklisted === true;
  const canCheckout = !blocked && cart.length > 0 && (currentOrderMode !== 'online' || !!timeVal);
  document.getElementById('btn-checkout').disabled = !canCheckout;
}

document.getElementById('cart-coupon-select').addEventListener('change', updateCartTotals);

// ==========================================
// 7. 網路預訂：10 天日期、時段產能即時監聽
// ==========================================
function initPickupDates() {
  const dateSelect = document.getElementById('pickup-date-select');
  const prev = dateSelect.value;
  dateSelect.innerHTML = '';

  const today = new Date();
  for (let i = 0; i < 10; i++) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
    const dateStr = d.toLocaleDateString('en-CA');
    const weekNames = ['日', '一', '二', '三', '四', '五', '六'];
    const cal = currentStoreSettings.calendar?.[dateStr];
    const isClosed = cal && cal.isOpen === false;
    const label = `${dateStr} (週${weekNames[d.getDay()]})${i === 0 ? ' [今日]' : ''}${isClosed ? ' - 店休' : ''}`;
    const opt = document.createElement('option');
    opt.value = dateStr;
    opt.disabled = isClosed;
    opt.innerText = label;
    dateSelect.appendChild(opt);
  }

  if (prev && [...dateSelect.options].some(o => o.value === prev && !o.disabled)) {
    dateSelect.value = prev;
  } else {
    const firstOpen = [...dateSelect.options].find(o => !o.disabled);
    if (firstOpen) dateSelect.value = firstOpen.value;
  }
  listenDailySlots(dateSelect.value);
}

document.getElementById('pickup-date-select').addEventListener('change', (e) => {
  listenDailySlots(e.target.value);
  renderCartCouponOptions();
  updateCartTotals();
});

function listenDailySlots(dateStr) {
  if (!currentStoreId || !dateStr) return;
  if (unsubDailySlots) unsubDailySlots();
  unsubDailySlots = onSnapshot(doc(db, "branches", currentStoreId, "daily_slots", dateStr), (snap) => {
    dailySlotsUsed = snap.exists() ? snap.data() : {};
    renderTimeSlots(dateStr);
  });
}

function renderTimeSlots(dateStr) {
  const select = document.getElementById('pickup-time-select');
  const hintEl = document.getElementById('slot-status-hint');
  select.innerHTML = '';
  hintEl.innerText = '';

  const todayStr = new Date().toLocaleDateString('en-CA');
  const cal = currentStoreSettings.calendar?.[dateStr];
  const day = new Date(dateStr + 'T00:00:00').getDay();
  const mode = cal?.mode || (day === 0 || day === 6 ? 'holiday' : 'weekday');

  if (cal?.isOpen === false) {
    hintEl.innerText = '⚠️ 當日店休不開放網路預訂。';
    updateCartTotals();
    return;
  }

  if (dateStr === todayStr && mode === 'holiday' && currentStoreSettings.holidayPreorderOnly) {
    hintEl.innerText = '⚠️ 今日為假日模式，網路預訂僅限提前預約其他日期；若您已在店內請改選「現場內用／現場外帶」。';
    updateCartTotals();
    return;
  }

  const defaultSlots = mode === 'holiday'
    ? { ...(currentStoreSettings.holidaySlots || {}) }
    : { ...(currentStoreSettings.weekdaySlots || {}) };

  if (Object.keys(defaultSlots).length === 0) {
    ['07:00', '07:30', '08:00', '08:30', '09:00', '09:30', '10:00'].forEach(t => defaultSlots[t] = 5);
  }

  const now = new Date();
  const minPrep = Number(currentStoreSettings.minPrepMins ?? 5);
  const prorate = !!currentStoreSettings.prorateCapacity;
  let availableCount = 0;

  Object.keys(defaultSlots).sort().forEach(timeStr => {
    let maxQuota = Number(defaultSlots[timeStr]) || 0;
    if (maxQuota <= 0) return;

    if (dateStr === todayStr) {
      const [hh, mm] = timeStr.split(':').map(Number);
      const slotTime = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm);
      const diffMins = (slotTime - now) / 60000;
      if (diffMins < minPrep) return;
      if (prorate && diffMins < 30) {
        maxQuota = Math.max(1, Math.floor((maxQuota * diffMins) / 30));
      }
    }

    const used = Number(dailySlotsUsed[timeStr]) || 0;
    const left = Math.max(0, maxQuota - used);
    const opt = document.createElement('option');
    opt.value = timeStr;
    opt.disabled = left <= 0;
    opt.innerText = left > 0 ? `${timeStr}（剩 ${left} 單）` : `${timeStr}（已額滿）`;
    select.appendChild(opt);
    if (left > 0) availableCount++;
  });

  if (availableCount === 0) {
    hintEl.innerText = '⚠️ 該日期目前無可預約時段，請改選其他日期。';
  }
  updateCartTotals();
}

document.getElementById('pickup-time-select').addEventListener('change', updateCartTotals);

// ==========================================
// 8. 送出訂單（現場 unpaid 分流 vs. 網路預訂 Transaction）
// ==========================================
document.getElementById('btn-checkout').addEventListener('click', async () => {
  if (!auth.currentUser || !currentUserData) return;
  if (currentUserData.isBlacklisted) return alert("您的帳號目前無法下單。");
  if (!currentUserData.phone) return document.getElementById('phone-modal').classList.remove('hidden');
  if (cart.length === 0) return;

  const btn = document.getElementById('btn-checkout');
  btn.disabled = true;

  const subtotal = getCartSubtotal();
  const couponId = document.getElementById('cart-coupon-select').value;
  const coupon = userCoupons.find(c => c.id === couponId) || null;
  let discount = 0;
  let couponSummary = '';
  if (coupon) {
    if (coupon.type === 'gift' || coupon.type === 'item') {
      couponSummary = `贈品券：${coupon.title}（隨單附贈：${coupon.value}）`;
    } else {
      discount = Math.min(subtotal, Number(coupon.value) || 0);
      couponSummary = `折抵券：${coupon.title}（-$${discount}）`;
    }
  }
  const finalTotal = Math.max(0, subtotal - discount);
  const phoneSuffix = currentUserData.phone.slice(-3);

  try {
    // 路徑 A：現場內用 / 現場外帶（狀態 unpaid，待櫃檯收款放行）
    if (currentOrderMode === 'onsite_dinein' || currentOrderMode === 'onsite_takeout') {
      const todayStr = new Date().toLocaleDateString('en-CA');
      const nowTime = new Date().toTimeString().slice(0, 5);

      await addDoc(collection(db, "orders"), {
        storeId: currentStoreId,
        uid: auth.currentUser.uid,
        source: currentOrderMode,
        status: "unpaid",
        isPaid: false,
        pickupCode: phoneSuffix,
        pickupTime: `${todayStr} ${nowTime}`,
        customerName: currentUserData.name || '會員',
        phone: currentUserData.phone,
        items: cart,
        totalAmount: subtotal,
        finalTotal: finalTotal,
        pendingCouponId: coupon ? coupon.id : null,
        couponSummary: couponSummary,
        createdAt: serverTimestamp()
      });

      cart = [];
      renderCartBadge();
      document.getElementById('cart-modal').classList.add('hidden');

      document.getElementById('unpaid-phone-suffix').innerText = phoneSuffix;
      document.getElementById('unpaid-amount').innerText = `$${finalTotal}`;
      document.getElementById('unpaid-overlay').classList.remove('hidden');
      return;
    }

    // 路徑 B：網路預訂（Transaction 防超賣 + 核銷優惠券）
    const dateStr = document.getElementById('pickup-date-select').value;
    const timeStr = document.getElementById('pickup-time-select').value;
    if (!dateStr || !timeStr) throw new Error("請選擇取餐日期與時段！");

    const slotRef = doc(db, "branches", currentStoreId, "daily_slots", dateStr);
    const newOrderRef = doc(collection(db, "orders"));

    await runTransaction(db, async (tx) => {
      const slotSnap = await tx.get(slotRef);
      const currentUsed = slotSnap.exists() ? (Number(slotSnap.data()[timeStr]) || 0) : 0;

      const cal = currentStoreSettings.calendar?.[dateStr];
      const day = new Date(dateStr + 'T00:00:00').getDay();
      const mode = cal?.mode || (day === 0 || day === 6 ? 'holiday' : 'weekday');
      const slotsCfg = mode === 'holiday' ? currentStoreSettings.holidaySlots : currentStoreSettings.weekdaySlots;
      const maxQuota = Number(slotsCfg?.[timeStr]) || 5;

      if (currentUsed >= maxQuota) {
        throw new Error(`很抱歉，${timeStr} 時段剛剛額滿，請改選其他時段！`);
      }

      let couponUsedObj = null;
      if (coupon) {
        const cRef = doc(db, "users", auth.currentUser.uid, "coupons", coupon.id);
        const cSnap = await tx.get(cRef);
        if (!cSnap.exists() || cSnap.data().isUsed) {
          throw new Error("此優惠券已使用過，請重新選擇！");
        }
        tx.update(cRef, { isUsed: true, usedAt: serverTimestamp(), usedBy: `online_${currentStoreId}` });
        couponUsedObj = {
          id: coupon.id,
          title: coupon.title,
          type: (coupon.type === 'gift' || coupon.type === 'item') ? 'gift' : 'discount',
          value: coupon.value,
          discountAmount: discount
        };
      }

      tx.set(slotRef, { [timeStr]: currentUsed + 1 }, { merge: true });
      tx.set(newOrderRef, {
        storeId: currentStoreId,
        uid: auth.currentUser.uid,
        source: "online",
        status: "pending",
        isPaid: false,
        pickupCode: phoneSuffix,
        pickupTime: `${dateStr} ${timeStr}`,
        customerName: currentUserData.name || '會員',
        phone: currentUserData.phone,
        items: cart,
        totalAmount: subtotal,
        finalTotal: finalTotal,
        couponUsed: couponUsedObj,
        couponSummary: couponSummary,
        createdAt: serverTimestamp()
      });
    });

    cart = [];
    renderCartBadge();
    document.getElementById('cart-modal').classList.add('hidden');
    alert(`✅ 網路預訂成功！預計取餐：${dateStr} ${timeStr}`);
    document.getElementById('orders-modal').classList.remove('hidden');
  } catch (err) {
    alert("送單失敗：" + err.message);
  } finally {
    btn.disabled = false;
  }
});

// ==========================================
// 9. 即時訂單監聽（含商品 [分類] 顯示、綠屏音效、退單保留分類）
// ==========================================
function listenToUserOrders(uid) {
  if (unsubOrders) unsubOrders();
  const q = query(collection(db, "orders"), where("uid", "==", uid));

  unsubOrders = onSnapshot(q, (snapshot) => {
    snapshot.docChanges().forEach((change) => {
      if (change.type === "modified" && change.doc.data().status === "ready") {
        document.getElementById('ready-overlay').classList.remove('hidden');
        document.getElementById('sound-ready').play().catch(() => {});
      }
    });

    const listEl = document.getElementById('orders-list');
    if (snapshot.empty) {
      listEl.innerHTML = '<p style="text-align:center; color:#999; padding:20px 0;">目前沒有訂單紀錄</p>';
      return;
    }

    const orders = [];
    snapshot.forEach(d => {
      const o = { id: d.id, ...d.data() };
      if (o.status !== 'cancelled') orders.push(o);
    });
    orders.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));

    listEl.innerHTML = orders.slice(0, 15).map(order => {
      let statusBadge = '';
      if (order.status === 'unpaid') statusBadge = `<span style="background:#f8d7da; color:#721c24; padding:3px 8px; border-radius:4px; font-weight:bold; font-size:0.85em;">💳 請至櫃檯結帳</span>`;
      else if (order.status === 'pending' || order.status === 'modified') statusBadge = `<span style="background:#fff3cd; color:#856404; padding:3px 8px; border-radius:4px; font-weight:bold; font-size:0.85em;">🕒 廚房製作中</span>`;
      else if (order.status === 'ready') statusBadge = `<span style="background:#d4edda; color:#155724; padding:3px 8px; border-radius:4px; font-weight:bold; font-size:0.85em;">✅ 已完成・請取餐</span>`;
      else statusBadge = `<span style="background:#e2e3e5; color:#383d41; padding:3px 8px; border-radius:4px; font-weight:bold; font-size:0.85em;">🏁 已結案</span>`;

      const modeTag = order.source === 'onsite_dinein'
        ? `🍽️ 內用${order.isPaid ? `（號碼牌 #${order.pickupCode}）` : ''}`
        : order.source === 'onsite_takeout'
          ? `🥡 現場外帶（*${order.pickupCode}）`
          : `🌐 網路預訂（${order.pickupTime}）`;

      const itemsText = (order.items || []).map(i =>
        `[${i.category || '未分類'}] ${i.name}${i.addonsText ? ` (+${i.addonsText})` : ''} x${i.qty}`
      ).join('<br>');

      let modifyHtml = '';
      if (order.source === 'online' && order.status === 'pending' && order.pickupTime) {
        const pickupDt = new Date(order.pickupTime.replace(' ', 'T'));
        const minsLeft = (pickupDt - new Date()) / 60000;
        if (minsLeft >= 60) {
          modifyHtml = `<button onclick="triggerModifyOrder('${order.id}')" style="margin-top:8px; background:#ffc107; color:#222; font-size:0.9em; padding:7px;">✏️ 退回此單重新點餐</button>`;
        } else {
          modifyHtml = `<div style="margin-top:6px; font-size:0.82em; color:#dc3545;">🚫 距離取餐不到一小時，廚房已備料無法修改</div>`;
        }
      }

      const payAmt = typeof order.finalTotal === 'number' ? order.finalTotal : order.totalAmount;

      return `
        <div style="background:white; padding:12px; border-radius:8px; margin-bottom:12px; border:1px solid #e9ecef; border-left:5px solid ${order.status === 'ready' ? '#28a745' : (order.status === 'unpaid' ? '#dc3545' : '#3498db')};">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; gap:6px; flex-wrap:wrap;">
            <strong style="font-size:0.95em;">${modeTag}</strong>
            ${statusBadge}
          </div>
          <div style="color:#555; font-size:0.9em; line-height:1.5; margin-bottom:6px;">${itemsText}</div>
          ${order.couponSummary ? `<div style="color:#d35400; font-size:0.85em; font-weight:bold; margin-bottom:6px;">🎟️ ${order.couponSummary}</div>` : ''}
          <div style="display:flex; justify-content:space-between; align-items:center; border-top:1px dashed #eee; padding-top:6px;">
            <span style="font-size:0.85em; color:${order.isPaid ? '#28a745' : '#666'};">${order.isPaid ? '✅ 已付款' : '💵 現場付款'}</span>
            <strong style="color:#e74c3c; font-size:1.05em;">$${payAmt}</strong>
          </div>
          ${modifyHtml}
        </div>
      `;
    }).join('');
  });
}

window.triggerModifyOrder = async (orderId) => {
  if (!confirm("確定要作廢這筆訂單，並將餐點退回購物車重新修改嗎？")) return;
  try {
    const orderRef = doc(db, "orders", orderId);
    const snap = await getDoc(orderRef);
    if (!snap.exists()) return;
    const order = snap.data();

    const [dateStr, timeStr] = (order.pickupTime || '').split(' ');
    await updateDoc(orderRef, { status: "cancelled" });

    if (dateStr && timeStr) {
      const slotRef = doc(db, "branches", order.storeId, "daily_slots", dateStr);
      await updateDoc(slotRef, { [timeStr]: increment(-1) }).catch(() => {});
    }
    if (order.couponUsed?.id) {
      await updateDoc(doc(db, "users", auth.currentUser.uid, "coupons", order.couponUsed.id), {
        isUsed: false
      }).catch(() => {});
    }

    cart = (order.items || []).map(i => ({
      ...i,
      category: i.category || '未分類'
    }));
    renderCartBadge();
    document.getElementById('orders-modal').classList.add('hidden');
    document.getElementById('cart-modal').classList.remove('hidden');
    renderCartModal();
  } catch (err) {
    alert("退單失敗：" + err.message);
  }
};

// ==========================================
// 10. 各彈窗開關綁定
// ==========================================
document.getElementById('floating-cart-btn').addEventListener('click', () => {
  renderCartModal();
  if (currentOrderMode === 'online') {
    listenDailySlots(document.getElementById('pickup-date-select').value);
  }
  document.getElementById('cart-modal').classList.remove('hidden');
});
document.getElementById('btn-close-cart').addEventListener('click', () => document.getElementById('cart-modal').classList.add('hidden'));
document.getElementById('btn-my-orders').addEventListener('click', () => document.getElementById('orders-modal').classList.remove('hidden'));
document.getElementById('btn-close-orders').addEventListener('click', () => document.getElementById('orders-modal').classList.add('hidden'));
document.getElementById('btn-my-coupons').addEventListener('click', () => document.getElementById('coupons-modal').classList.remove('hidden'));
document.getElementById('btn-close-coupons').addEventListener('click', () => document.getElementById('coupons-modal').classList.add('hidden'));
document.getElementById('btn-member-card').addEventListener('click', () => document.getElementById('member-card-modal').classList.remove('hidden'));
document.getElementById('btn-close-member-card').addEventListener('click', () => document.getElementById('member-card-modal').classList.add('hidden'));
document.getElementById('btn-close-unpaid').addEventListener('click', () => document.getElementById('unpaid-overlay').classList.add('hidden'));
document.getElementById('btn-close-ready').addEventListener('click', () => document.getElementById('ready-overlay').classList.add('hidden'));