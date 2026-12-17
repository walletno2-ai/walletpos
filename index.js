import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-app.js";
import { getAuth, signInAnonymously } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-auth.js";
import {
  getFirestore, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc,
  collection, onSnapshot, serverTimestamp, runTransaction, query, where
} from "https://www.gstatic.com/firebasejs/10.7.0/firebase-firestore.js";

// ==========================================
// 0. 專案設定區（保留您的真實設定）
// ==========================================
const MY_LIFF_ID = "2013111851-nktf332c";

const firebaseConfig = {
  apiKey: "AIzaSyDjz0VUwlzRaxchvxVz-uWmOcCbEWUlKho",
  authDomain: "wallet-2026pos.firebaseapp.com",
  projectId: "wallet-2026pos"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth();
const db = getFirestore();

// ==========================================
// 1. 全域狀態與網址參數解析
// ==========================================
const urlParams = new URLSearchParams(window.location.search);
const paramStore = urlParams.get('store');
const paramMode = urlParams.get('mode'); // 支援 ?mode=onsite

const loginStoreSelect = document.getElementById('customer-store-select');
const appStoreSelect = document.getElementById('app-store-select');

let currentStoreId = paramStore || '1_鳳山';
let activeLineUserId = null;
let currentOrderMode = paramMode === 'onsite' ? 'onsite_dinein' : 'online';
let currentUserProfile = null;
let cart = [];
let fullMenuData = [];
let currentCategory = '全部';
let selectedCouponId = '';

let unsubUser = null;
let unsubMarketing = null;
let unsubCoupons = null;
let unsubMenu = null;
let unsubBaseSlots = null;
let unsubDailySlots = null;
let unsubOrders = null;

let marketingConfig = {
  levels: [
    { name: "偶爾路過的蛋餅人", threshold: 0, rewardTitle: "無", rewardType: "none" },
    { name: "奶茶微糖戰士", threshold: 800, rewardTitle: "奶茶一杯", rewardType: "item", rewardValue: "奶茶一杯" },
    { name: "肥貓糾察隊", threshold: 1800, rewardTitle: "50$蛋餅任選", rewardType: "discount", rewardValue: 50 },
    { name: "大冰奶特級大師", threshold: 2500, rewardTitle: "雞塊+奶茶一組", rewardType: "item", rewardValue: "雞塊+奶茶一組" }
  ],
  achievements: [{ icon: "👶", name: "早餐初心", threshold: 0 }],
  monthlyCoupons: {},
  birthdayGift: { enabled: false }
};
let userCoupons = [];

let baseSlotsSettings = { weekday: {}, holiday: {} };
let dailySlotsUsage = {};
let calendarSettings10Days = {};

// 00:00 ~ 23:30 每半小時時段陣列（24 小時全天候測試用）
const timeSlotsList = [];
for (let h = 0; h <= 23; h++) {
  timeSlotsList.push(`${String(h).padStart(2, '0')}:00`);
  timeSlotsList.push(`${String(h).padStart(2, '0')}:30`);
}

// ==========================================
// 2. 動態載入分店清單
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

    if (activeBranches.length > 0) {
      const optionsHtml = activeBranches.map(b => `<option value="${b.id}">${b.name}</option>`).join('');
      if (loginStoreSelect) loginStoreSelect.innerHTML = optionsHtml;
      if (appStoreSelect) appStoreSelect.innerHTML = optionsHtml;

      const matched = activeBranches.find(b => b.id === paramStore);
      currentStoreId = matched ? matched.id : activeBranches[0].id;
      if (loginStoreSelect) loginStoreSelect.value = currentStoreId;
      if (appStoreSelect) appStoreSelect.value = currentStoreId;
    }
  } catch (err) {
    console.error("讀取分店清單失敗，使用預設分店：", err);
  }
}
const branchesReadyPromise = initCustomerBranches();

function handleStoreChange(newStoreId) {
  if (!newStoreId) return;
  currentStoreId = newStoreId;
  if (loginStoreSelect) loginStoreSelect.value = newStoreId;
  if (appStoreSelect) appStoreSelect.value = newStoreId;

  if (activeLineUserId && currentUserProfile?.phone) {
    cart = [];
    selectedCouponId = '';
    renderCart();
    loadStoreMenu();
    loadCalendarSettingsFor10Days();
  }
}

loginStoreSelect?.addEventListener('change', (e) => handleStoreChange(e.target.value));
appStoreSelect?.addEventListener('change', (e) => handleStoreChange(e.target.value));

// ==========================================
// 3. LINE 會員登入驗證（對應 #btn-line-login）
// ==========================================
async function initLineLogin() {
  const statusText = document.getElementById('login-status-text');
  const loginBtn = document.getElementById('btn-line-login');

  if (!window.liff) {
    if (statusText) statusText.innerText = "⚠️ LINE SDK 載入失敗，請檢查網路連線並重新整理。";
    return;
  }

  try {
    await window.liff.init({ liffId: MY_LIFF_ID });

    if (window.liff.isLoggedIn()) {
      if (loginBtn) {
        loginBtn.disabled = true;
        loginBtn.innerText = "LINE 會員驗證中...";
      }
      const profile = await window.liff.getProfile();
      await startLineMemberSession(profile);
    }
  } catch (err) {
    console.error("LINE LIFF 初始化失敗：", err);
    if (statusText) statusText.innerText = "LINE 初始化失敗，請確認是從 https://liff.line.me/" + MY_LIFF_ID + " 開啟。";
  }
}

document.getElementById('btn-line-login')?.addEventListener('click', () => {
  if (!window.liff) {
    return alert("LINE SDK 尚未載入完成，請稍候或重新整理網頁。");
  }
  if (!window.liff.isLoggedIn()) {
    window.liff.login({ redirectUri: window.location.href });
  }
});

async function startLineMemberSession(lineProfile) {
  await branchesReadyPromise;
  if (!currentStoreId) {
    alert("目前暫無開放線上點餐的門市，請稍後再試。");
    return;
  }

  if (!auth.currentUser) {
    await signInAnonymously(auth);
  }

  activeLineUserId = lineProfile.userId;
  document.getElementById('login-section')?.classList.add('hidden');
  if (appStoreSelect) appStoreSelect.value = currentStoreId;

  const userRef = doc(db, "users", activeLineUserId);
  const userSnap = await getDoc(userRef);

  if (!userSnap.exists()) {
    await setDoc(userRef, {
      name: lineProfile.displayName || 'LINE 顧客',
      pictureUrl: lineProfile.pictureUrl || '',
      loginProvider: 'line',
      phone: "",
      globalPoints: 0,
      totalSpent: 0,
      noShowCount: 0,
      isBlacklisted: false,
      createdAt: serverTimestamp()
    });
  } else if (lineProfile.displayName && userSnap.data().name !== lineProfile.displayName) {
    await setDoc(userRef, { name: lineProfile.displayName }, { merge: true });
  }

  if (unsubUser) unsubUser();
  let appInitialized = false;

  unsubUser = onSnapshot(userRef, (snap) => {
    if (!snap.exists()) return;
    currentUserProfile = snap.data();

    if (!currentUserProfile.phone) {
      document.getElementById('main-app')?.classList.add('hidden');
      document.getElementById('phone-modal')?.classList.remove('hidden');
    } else {
      document.getElementById('phone-modal')?.classList.add('hidden');
      document.getElementById('main-app')?.classList.remove('hidden');
      renderUserStatus(currentUserProfile);

      if (!appInitialized) {
        appInitialized = true;
        applyOrderModeUI(currentOrderMode);
        listenToMarketingConfig();
        listenToUserCoupons(activeLineUserId);
        loadStoreMenu();
        loadCalendarSettingsFor10Days();
        listenToUserOrders(activeLineUserId);
      }
    }
  });
}

document.getElementById('btn-logout')?.addEventListener('click', () => {
  if (window.liff && window.liff.isInClient()) {
    window.liff.closeWindow();
  } else if (window.liff && window.liff.isLoggedIn()) {
    window.liff.logout();
    window.location.reload();
  }
});

initLineLogin();

// ==========================================
// 4. 新客綁定手機與生日月份（對應 #input-user-birthmonth）
// ==========================================
document.getElementById('btn-save-phone')?.addEventListener('click', async () => {
  if (!activeLineUserId) return;
  const phoneVal = document.getElementById('input-user-phone')?.value.trim() || '';
  const birthVal = document.getElementById('input-user-birthmonth')?.value || '';

  if (!/^09\d{8}$/.test(phoneVal)) {
    return alert("請輸入正確的 10 碼手機號碼（例：0912345678）");
  }

  const payload = { phone: phoneVal };
  if (birthVal) payload.birthMonth = parseInt(birthVal, 10);

  const btn = document.getElementById('btn-save-phone');
  btn.disabled = true;
  try {
    await setDoc(doc(db, "users", activeLineUserId), payload, { merge: true });
    alert("綁定成功！歡迎開始點餐。");
  } catch (err) {
    console.error("綁定手機失敗", err);
    alert("綁定失敗，請稍後再試。");
  } finally {
    btn.disabled = false;
  }
});

// ==========================================
// 5. 會員狀態看板、數位會員名片與優待券系統
// ==========================================
function listenToMarketingConfig() {
  if (unsubMarketing) unsubMarketing();
  unsubMarketing = onSnapshot(doc(db, "config", "marketing"), (snap) => {
    if (snap.exists()) {
      const data = snap.data();
      if (data.levels?.length) marketingConfig.levels = data.levels;
      if (data.achievements?.length) marketingConfig.achievements = data.achievements;
      marketingConfig.monthlyCoupons = data.monthlyCoupons || {};
      marketingConfig.birthdayGift = data.birthdayGift || { enabled: false };
      if (currentUserProfile) renderUserStatus(currentUserProfile);
    }
  });
}

function listenToUserCoupons(memberId) {
  if (unsubCoupons) unsubCoupons();
  unsubCoupons = onSnapshot(collection(db, "users", memberId, "coupons"), (snap) => {
    userCoupons = [];
    snap.forEach(d => userCoupons.push({ id: d.id, ...d.data() }));
    updateCouponDropdown();
    renderCouponsModal();
  });
}

function getValidCoupons() {
  const todayStr = new Date().toLocaleDateString('en-CA');
  return userCoupons.filter(c => !c.isUsed && (!c.expiresAt || c.expiresAt >= todayStr));
}

async function renderUserStatus(profile) {
  const spent = profile.totalSpent || 0;
  const greetingEl = document.getElementById('user-greeting');
  const spentEl = document.getElementById('user-spent');
  if (greetingEl) greetingEl.innerText = profile.name || 'LINE 會員';
  if (spentEl) spentEl.innerText = spent;

  const sortedLevels = [...marketingConfig.levels].sort((a, b) => (a.threshold || 0) - (b.threshold || 0));
  let currentLevel = sortedLevels[0];
  let nextLevel = sortedLevels[1] || { name: "封頂滿等", threshold: currentLevel.threshold, rewardTitle: "最高榮譽" };

  for (let i = 0; i < sortedLevels.length; i++) {
    if (spent >= (sortedLevels[i].threshold || 0)) {
      currentLevel = sortedLevels[i];
      nextLevel = sortedLevels[i + 1] || { name: "封頂滿等", threshold: currentLevel.threshold, rewardTitle: "最高榮譽" };
    }
  }

  document.getElementById('user-level-name').innerText = currentLevel.name;
  document.getElementById('next-level-name').innerText = nextLevel.name;

  const diff = nextLevel.threshold - spent;
  document.getElementById('level-diff').innerText = diff > 0 ? diff : 0;
  document.getElementById('level-reward').innerText = nextLevel.rewardTitle || nextLevel.reward || "無";

  const progressPercent = diff > 0
    ? Math.min(100, Math.max(0, ((spent - currentLevel.threshold) / (nextLevel.threshold - currentLevel.threshold)) * 100))
    : 100;
  document.getElementById('level-progress').style.width = `${progressPercent}%`;

  const badgesContainer = document.getElementById('user-badges');
  const unlocked = marketingConfig.achievements.filter(a => spent >= (a.threshold || 0));
  badgesContainer.innerHTML = unlocked.length > 0
    ? unlocked.map(a => `<span class="badge">${a.icon || '🏅'} ${a.name}</span>`).join('')
    : '<span class="badge">👶 早餐初心</span>';

  // 更新數位會員名片資料
  document.getElementById('mc-name').innerText = profile.name || 'LINE 會員';
  document.getElementById('mc-level').innerText = `👑 ${currentLevel.name}`;
  const rawPhone = profile.phone || '';
  document.getElementById('mc-phone').innerText = rawPhone.length === 10
    ? `${rawPhone.slice(0, 4)}-${rawPhone.slice(4, 7)}-${rawPhone.slice(7)}`
    : rawPhone;
  document.getElementById('mc-spent').innerText = `$${spent}`;

  // 黑名單防護
  const alertBox = document.getElementById('system-alert');
  const btnCheckout = document.getElementById('btn-checkout');
  if (profile.isBlacklisted === true) {
    alertBox.classList.remove('hidden');
    btnCheckout.disabled = true;
    btnCheckout.innerText = "帳號已限制點餐";
  } else {
    alertBox.classList.add('hidden');
    btnCheckout.innerText = "確認送出訂單";
    btnCheckout.disabled = cart.length === 0;
  }

  if (activeLineUserId && profile.phone) {
    await checkAndIssueAutoCoupons(activeLineUserId, sortedLevels, spent, profile.birthMonth);
  }
}

async function checkAndIssueAutoCoupons(memberId, sortedLevels, spent, birthMonth) {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const ymKey = `${year}-${String(month).padStart(2, '0')}`;
  const endOfMonth = new Date(year, month, 0).toLocaleDateString('en-CA');

  for (let i = 0; i < sortedLevels.length; i++) {
    const lv = sortedLevels[i];
    if (spent >= (lv.threshold || 0) && lv.rewardType && lv.rewardType !== 'none' && lv.rewardTitle) {
      const cRef = doc(db, "users", memberId, "coupons", `level_${i}_${lv.threshold}`);
      if (!(await getDoc(cRef)).exists()) {
        await setDoc(cRef, {
          title: lv.rewardTitle,
          type: lv.rewardType,
          value: lv.rewardValue,
          minSpend: lv.minSpend || 0,
          weekdayOnly: Boolean(lv.weekdayOnly),
          expiresAt: new Date(year, month + 2, 0).toLocaleDateString('en-CA'),
          isUsed: false,
          issuedAt: serverTimestamp()
        });
      }
    }
  }

  const monthCfg = marketingConfig.monthlyCoupons?.[String(month)] || marketingConfig.monthlyCoupons?.[ymKey];
  if (monthCfg?.enabled && monthCfg.title) {
    const mRef = doc(db, "users", memberId, "coupons", `monthly_${ymKey}`);
    if (!(await getDoc(mRef)).exists()) {
      await setDoc(mRef, {
        title: monthCfg.title,
        type: monthCfg.type || 'discount',
        value: monthCfg.value,
        minSpend: monthCfg.minSpend || 0,
        weekdayOnly: Boolean(monthCfg.weekdayOnly),
        expiresAt: endOfMonth,
        isUsed: false,
        issuedAt: serverTimestamp()
      });
    }
  }

  const bGift = marketingConfig.birthdayGift;
  if (bGift?.enabled && birthMonth === month && bGift.title) {
    const bRef = doc(db, "users", memberId, "coupons", `bday_${year}_${month}`);
    if (!(await getDoc(bRef)).exists()) {
      await setDoc(bRef, {
        title: bGift.title,
        type: bGift.type || 'item',
        value: bGift.value,
        minSpend: bGift.minSpend || 0,
        weekdayOnly: Boolean(bGift.weekdayOnly),
        expiresAt: endOfMonth,
        isUsed: false,
        issuedAt: serverTimestamp()
      });
    }
  }
}

function updateCouponDropdown() {
  const select = document.getElementById('cart-coupon-select');
  if (!select) return;
  const valid = getValidCoupons();
  const prev = selectedCouponId;

  select.innerHTML = `<option value="">不使用優待券（共 ${valid.length} 張可用）</option>` +
    valid.map(c => {
      const desc = c.type === 'discount' ? `折 $${c.value}` : `贈 ${c.value}`;
      const minTxt = c.minSpend > 0 ? `｜滿$${c.minSpend}` : '';
      const wkTxt = c.weekdayOnly ? `｜限平日` : '';
      return `<option value="${c.id}">${c.title}（${desc}${minTxt}${wkTxt}）</option>`;
    }).join('');

  if (valid.some(c => c.id === prev)) {
    select.value = prev;
  } else {
    selectedCouponId = '';
    select.value = '';
  }
  renderCart();
}

function renderCouponsModal() {
  const list = document.getElementById('coupons-list');
  if (!list) return;
  const valid = getValidCoupons();
  if (valid.length === 0) {
    list.innerHTML = '<div style="text-align: center; color: #999; padding: 20px 0;">目前尚無可用優待券</div>';
    return;
  }

  list.innerHTML = valid.map(c => {
    const desc = c.type === 'discount' ? `折抵現金 $${c.value}` : `免費兌換：${c.value}`;
    return `
      <div style="background: #fffdf5; border: 1px solid #ffe082; border-left: 5px solid #e67e22; padding: 12px; border-radius: 8px; margin-bottom: 10px;">
        <div style="font-weight: bold; font-size: 1.05em; color: #333;">🎟️ ${c.title}</div>
        <div style="color: #d35400; font-weight: bold; margin: 4px 0;">${desc}</div>
        <div style="font-size: 0.85em; color: #666;">低消：$${c.minSpend || 0}${c.weekdayOnly ? '（限平日）' : ''} ｜ 效期至：${c.expiresAt || '無限期'}</div>
      </div>
    `;
  }).join('');
}

document.getElementById('cart-coupon-select')?.addEventListener('change', (e) => {
  selectedCouponId = e.target.value;
  renderCart();
});

// ==========================================
// 6. 點餐模式三軌切換（網路預訂 / 現場內用 / 現場外帶）
// ==========================================
function applyOrderModeUI(mode) {
  currentOrderMode = mode;
  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.classList.remove('active-online', 'active-dinein', 'active-takeout');
    if (btn.dataset.mode === mode) {
      if (mode === 'online') btn.classList.add('active-online');
      if (mode === 'onsite_dinein') btn.classList.add('active-dinein');
      if (mode === 'onsite_takeout') btn.classList.add('active-takeout');
    }
  });

  const onsiteNotice = document.getElementById('onsite-notice');
  const slotSection = document.getElementById('slot-selection-section');

  if (mode === 'online') {
    onsiteNotice?.classList.add('hidden');
    slotSection?.classList.remove('hidden');
  } else {
    onsiteNotice?.classList.remove('hidden');
    slotSection?.classList.add('hidden');
  }
}

document.querySelectorAll('.mode-btn').forEach(btn => {
  btn.addEventListener('click', () => applyOrderModeUI(btn.dataset.mode));
});

// ==========================================
// 7. 菜單讀取、分類頁籤與加購渲染
// ==========================================
function parseAddons(addonsStr) {
  if (!addonsStr) return [];
  return String(addonsStr).split(/[、,，]/).map(a => a.trim()).filter(Boolean);
}

function loadStoreMenu() {
  if (unsubMenu) unsubMenu();
  const menuRef = collection(db, "branches", currentStoreId, "menu");

  unsubMenu = onSnapshot(menuRef, (snapshot) => {
    fullMenuData = [];
    const categories = new Set();

    snapshot.forEach(docSnap => {
      const item = { id: docSnap.id, ...docSnap.data() };
      if (item.isAvailable !== false) {
        fullMenuData.push(item);
        categories.add(item.category || '未分類');
      }
    });

    const catList = ['全部', ...Array.from(categories)];
    if (!catList.includes(currentCategory)) currentCategory = '全部';
    renderCategoryTabs(catList);
    renderMenu();
  });
}

function renderCategoryTabs(cats) {
  const tabsContainer = document.getElementById('category-tabs');
  if (!tabsContainer) return;
  tabsContainer.innerHTML = '';
  cats.forEach(c => {
    const btn = document.createElement('button');
    btn.className = `tab-btn ${c === currentCategory ? 'active' : ''}`;
    btn.innerText = c;
    btn.addEventListener('click', () => {
      currentCategory = c;
      renderCategoryTabs(cats);
      renderMenu();
    });
    tabsContainer.appendChild(btn);
  });
}

function renderMenu() {
  const list = document.getElementById('customer-menu-list');
  if (!list) return;
  list.innerHTML = '';
  const filtered = currentCategory === '全部'
    ? fullMenuData
    : fullMenuData.filter(i => (i.category || '未分類') === currentCategory);

  if (filtered.length === 0) {
    list.innerHTML = '<div style="text-align: center; color: #999; padding: 20px 0;">此分類目前無供應餐點</div>';
    return;
  }

  filtered.forEach(item => {
    const addonOptions = parseAddons(item.addons);
    const addonPrice = item.addons_price || 0;
    let addonsHtml = '';

    if (addonOptions.length > 0) {
      addonsHtml = `<div class="addons-box">`;
      addonOptions.forEach((opt, idx) => {
        const checkboxId = `addon_${item.id}_${idx}`;
        addonsHtml += `
          <label class="addon-label" for="${checkboxId}">
            <input type="checkbox" id="${checkboxId}" value="${opt}" data-price="${addonPrice}">
            ${opt}${addonPrice > 0 ? ` (+$${addonPrice})` : ''}
          </label>`;
      });
      addonsHtml += `</div>`;
    }

    const isVeg = item.tags && String(item.tags).includes('素食');
    const tagHtml = item.tags ? `<span class="tag ${isVeg ? 'tag-vegetarian' : ''}">${item.tags}</span>` : '';
    const catBadge = `<span style="background:#e8daef; color:#732d91; padding:2px 6px; border-radius:4px; font-size:0.78em;">${item.category || '未分類'}</span>`;

    const div = document.createElement('div');
    div.className = 'menu-item-card';
    div.innerHTML = `
      <div class="item-header">${catBadge}<span class="item-name">${item.name}</span>${tagHtml}</div>
      ${item.default_notes ? `<div class="item-notes">${item.default_notes}</div>` : ''}
      ${addonsHtml}
      <div class="action-area">
        <span class="price-text">$${item.price}</span>
        <button class="btn-add" data-item-id="${item.id}">加入</button>
      </div>
    `;
    list.appendChild(div);
  });
}

// ==========================================
// 8. 浮動購物車與優惠券試算（對應 #floating-cart-btn 與 #cart-badge）
// ==========================================
function addToCart(itemId) {
  if (currentUserProfile?.isBlacklisted) {
    return alert("抱歉，您的帳號目前已被限制使用線上點餐功能，請直接至門市現場點餐。");
  }

  const item = fullMenuData.find(i => i.id === itemId);
  if (!item) return;

  let finalPrice = item.price;
  const selectedAddons = [];
  const addonOptions = parseAddons(item.addons);

  addonOptions.forEach((_, idx) => {
    const checkbox = document.getElementById(`addon_${item.id}_${idx}`);
    if (checkbox && checkbox.checked) {
      selectedAddons.push(checkbox.value);
      finalPrice += parseInt(checkbox.dataset.price, 10) || 0;
      checkbox.checked = false;
    }
  });

  const addonsText = selectedAddons.join('、');
  const cartKey = `${item.id}-${addonsText}`;
  const existing = cart.find(i => i.cartKey === cartKey);

  if (existing) {
    existing.qty += 1;
  } else {
    cart.push({
      cartKey,
      id: item.id,
      category: item.category || '未分類',
      name: item.name,
      addonsText,
      price: finalPrice,
      qty: 1
    });
  }
  renderCart();
}

function updateQty(idx, delta) {
  if (!cart[idx]) return;
  cart[idx].qty += delta;
  if (cart[idx].qty <= 0) cart.splice(idx, 1);
  renderCart();
}

function getCartPricing() {
  const subtotal = cart.reduce((sum, i) => sum + i.price * i.qty, 0);
  let discount = 0;
  let appliedCoupon = null;

  if (selectedCouponId) {
    const c = getValidCoupons().find(item => item.id === selectedCouponId);
    if (c && subtotal >= (c.minSpend || 0)) {
      appliedCoupon = c;
      if (c.type === 'discount') {
        discount = Math.min(subtotal, parseInt(c.value, 10) || 0);
      }
    }
  }

  return {
    subtotal,
    discount,
    finalTotal: Math.max(0, subtotal - discount),
    appliedCoupon
  };
}

function renderCart() {
  const totalQty = cart.reduce((sum, i) => sum + i.qty, 0);
  const floatBtn = document.getElementById('floating-cart-btn');
  const badgeEl = document.getElementById('cart-badge');
  if (badgeEl) badgeEl.innerText = totalQty;

  if (floatBtn) {
    if (totalQty > 0) floatBtn.classList.remove('hidden');
    else floatBtn.classList.add('hidden');
  }

  const list = document.getElementById('cart-items');
  if (!list) return;
  const { subtotal, discount, finalTotal, appliedCoupon } = getCartPricing();

  document.getElementById('cart-subtotal').innerText = `$${subtotal}`;
  const discountRow = document.getElementById('cart-discount-row');
  if (discount > 0) {
    discountRow.classList.remove('hidden');
    document.getElementById('cart-discount').innerText = `-$${discount}`;
  } else {
    discountRow.classList.add('hidden');
  }

  if (appliedCoupon && appliedCoupon.type === 'item') {
    document.getElementById('cart-total').innerHTML = `$${finalTotal} <small style="font-size:0.72em; color:#28a745; display:block;">🎁 附贈：${appliedCoupon.value}</small>`;
  } else {
    document.getElementById('cart-total').innerText = `$${finalTotal}`;
  }

  if (cart.length === 0) {
    list.innerHTML = '<div style="color:#999; text-align:center; padding:10px 0;">(購物車目前是空的)</div>';
    document.getElementById('btn-checkout').disabled = true;
    return;
  }

  list.innerHTML = cart.map((item, idx) => {
    const addonsHtml = item.addonsText ? `<div style="color: #732d91; font-size: 0.85em; margin-top: 2px;">加購：${item.addonsText}</div>` : '';
    return `
      <div class="cart-row">
        <div>
          <span style="background:#e8daef; color:#732d91; padding:2px 6px; border-radius:4px; font-size:0.8em; margin-right:4px;">${item.category || '未分類'}</span>
          <strong style="font-size: 1.05em;">${item.name}</strong>
          ${addonsHtml}
        </div>
        <div style="display: flex; align-items: center; gap: 6px;">
          <button class="qty-btn btn-qty-change" data-idx="${idx}" data-delta="-1">-</button>
          <span style="font-weight:bold; min-width: 18px; text-align: center;">${item.qty}</span>
          <button class="qty-btn btn-qty-change" data-idx="${idx}" data-delta="1">+</button>
          <strong style="margin-left: 8px; color:#e74c3c; min-width: 45px; text-align: right;">$${item.price * item.qty}</strong>
        </div>
      </div>
    `;
  }).join('');

  document.getElementById('btn-checkout').disabled = cart.length === 0 || currentUserProfile?.isBlacklisted === true;
}

document.getElementById('customer-menu-list')?.addEventListener('click', (e) => {
  const addBtn = e.target.closest('.btn-add');
  if (addBtn?.dataset.itemId) addToCart(addBtn.dataset.itemId);
});

document.getElementById('cart-items')?.addEventListener('click', (e) => {
  const qtyBtn = e.target.closest('.btn-qty-change');
  if (qtyBtn) updateQty(parseInt(qtyBtn.dataset.idx, 10), parseInt(qtyBtn.dataset.delta, 10));
});

// ==========================================
// 9. 10 天內預訂日期、假日鎖當日與時間平均產能計算
// ==========================================
function getEffectiveMode(dateStr, daySetting) {
  if (daySetting?.mode) return daySetting.mode;
  const dObj = new Date(`${dateStr}T00:00:00`);
  return (dObj.getDay() === 0 || dObj.getDay() === 6) ? 'holiday' : 'weekday';
}

function calculateEffectiveRemaining(selectedDate, time, maxQuota, usedQuota, settingsObj) {
  if (maxQuota <= 0) return { remaining: 0, reason: 'closed' };

  let remaining = maxQuota - usedQuota;
  if (remaining <= 0) return { remaining: 0, reason: 'full' };

  const now = new Date();
  const todayStr = now.toLocaleDateString('en-CA');
  if (selectedDate !== todayStr) return { remaining, reason: 'ok' };

  const [hour, minute] = time.split(':').map(Number);
  const slotTime = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0, 0);
  const diffMins = (slotTime.getTime() - now.getTime()) / (1000 * 60);

  const minPrep = settingsObj?.minPrepMinutes !== undefined ? settingsObj.minPrepMinutes : 5;
  if (diffMins < minPrep) return { remaining: 0, reason: 'cutoff' };

  const enableProrate = settingsObj?.prorateCapacity !== false;
  if (enableProrate && diffMins < 30) {
    const timeAllowed = Math.floor(maxQuota * (diffMins / 30));
    remaining = Math.min(remaining, timeAllowed);
    if (remaining <= 0) return { remaining: 0, reason: 'cutoff' };
  }

  return { remaining, reason: 'ok' };
}

async function loadCalendarSettingsFor10Days() {
  if (!currentStoreId) return;
  const today = new Date();
  const todayStr = today.toLocaleDateString('en-CA');
  const datesToGenerate = [];
  const monthsToFetch = new Set();

  for (let i = 0; i < 10; i++) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
    const dateStr = d.toLocaleDateString('en-CA');
    datesToGenerate.push(dateStr);
    monthsToFetch.add(dateStr.substring(0, 7));
  }

  try {
    const baseSnap = await getDoc(doc(db, "branches", currentStoreId, "settings", "timeslots"));
    if (baseSnap.exists()) baseSlotsSettings = baseSnap.data();
  } catch (err) {
    console.error("讀取時段設定失敗", err);
  }

  calendarSettings10Days = {};
  for (const yearMonth of monthsToFetch) {
    try {
      const calSnap = await getDoc(doc(db, "branches", currentStoreId, "calendar", yearMonth));
      if (calSnap.exists()) Object.assign(calendarSettings10Days, calSnap.data());
    } catch (err) {
      console.error("讀取行事曆失敗", err);
    }
  }

  const dateSelect = document.getElementById('pickup-date-select');
  if (!dateSelect) return;

  dateSelect.innerHTML = '';
  const weekdaysCh = ['日', '一', '二', '三', '四', '五', '六'];
  const holidayPreorderOnly = baseSlotsSettings.holidayPreorderOnly !== false;
  let hasSelectedFirstValid = false;

  datesToGenerate.forEach(dateStr => {
    const dObj = new Date(`${dateStr}T00:00:00`);
    const dayData = calendarSettings10Days[dateStr] || { isOpen: true, mode: getEffectiveMode(dateStr, null) };
    const mode = getEffectiveMode(dateStr, dayData);

    const opt = document.createElement('option');
    opt.value = dateStr;
    const displayDate = `${dObj.getMonth() + 1}/${dObj.getDate()} (${weekdaysCh[dObj.getDay()]})`;

    if (dayData.isOpen === false) {
      opt.disabled = true;
      opt.innerText = `${displayDate} - (店休)`;
    } else if (dateStr === todayStr && mode === 'holiday' && holidayPreorderOnly) {
      opt.disabled = true;
      opt.innerText = `${displayDate} - (假日僅限提前預訂)`;
    } else {
      opt.innerText = displayDate;
      if (!hasSelectedFirstValid) {
        opt.selected = true;
        hasSelectedFirstValid = true;
      }
    }
    dateSelect.appendChild(opt);
  });

  if (hasSelectedFirstValid) {
    listenToTimeSlots(dateSelect.value);
  } else {
    document.getElementById('pickup-time-select').innerHTML = '<option value="">目前無可預訂日期</option>';
  }
}

document.getElementById('pickup-date-select')?.addEventListener('change', (e) => {
  listenToTimeSlots(e.target.value);
});

function listenToTimeSlots(selectedDate) {
  if (!selectedDate || !currentStoreId) return;

  const baseSlotRef = doc(db, "branches", currentStoreId, "settings", "timeslots");
  const dailySlotRef = doc(db, "branches", currentStoreId, "daily_slots", selectedDate);

  if (unsubBaseSlots) unsubBaseSlots();
  if (unsubDailySlots) unsubDailySlots();

  dailySlotsUsage = {};

  unsubBaseSlots = onSnapshot(baseSlotRef, (snap) => {
    baseSlotsSettings = snap.exists() ? snap.data() : { weekday: {}, holiday: {} };
    renderTimeSlotDropdown(selectedDate);
  });

  unsubDailySlots = onSnapshot(dailySlotRef, (snap) => {
    dailySlotsUsage = snap.exists() ? snap.data() : {};
    renderTimeSlotDropdown(selectedDate);
  });
}

function renderTimeSlotDropdown(selectedDate) {
  const select = document.getElementById('pickup-time-select');
  const hintEl = document.getElementById('slot-status-hint');
  if (!select || !selectedDate) return;

  const currentSelection = select.value;
  select.innerHTML = '<option value="">-- 請選擇取餐時段 --</option>';
  if (hintEl) hintEl.innerText = '';

  const dayData = calendarSettings10Days[selectedDate] || null;
  const mode = getEffectiveMode(selectedDate, dayData);
  let availableCount = 0;

  timeSlotsList.forEach(time => {
    const maxQuota = baseSlotsSettings[mode]?.[time] !== undefined ? baseSlotsSettings[mode][time] : 5;
    if (maxQuota === 0) return;

    const usedQuota = dailySlotsUsage[time] || 0;
    const { remaining, reason } = calculateEffectiveRemaining(
      selectedDate, time, maxQuota, usedQuota, baseSlotsSettings
    );

    if (reason === 'cutoff' || reason === 'closed') return;

    const opt = document.createElement('option');
    opt.value = time;
    if (remaining <= 0) {
      opt.disabled = true;
      opt.innerText = `${time} (已額滿)`;
    } else {
      opt.innerText = `${time} (剩 ${remaining} 份)`;
      availableCount++;
    }
    select.appendChild(opt);
  });

  if (availableCount === 0 && select.options.length === 1) {
    select.innerHTML = '<option value="">當日已無可預訂時段，請改選其他日期</option>';
    if (hintEl) hintEl.innerText = '⚠️ 當日已無可預訂時段，請改選其他日期或使用現場點餐。';
    return;
  }

  if (currentSelection) {
    const optionExists = Array.from(select.options).find(o => o.value === currentSelection && !o.disabled);
    if (optionExists) select.value = currentSelection;
  }
}

// ==========================================
// 10. 送出訂單（三軌分流：網路預訂防超賣 / 現場內用・現場外帶先至櫃檯結帳）
// ==========================================
document.getElementById('btn-checkout')?.addEventListener('click', async () => {
  if (currentUserProfile?.isBlacklisted) {
    return alert("抱歉，您的帳號目前已被限制使用線上點餐功能。");
  }
  if (!activeLineUserId) return;

  const { subtotal, discount, finalTotal, appliedCoupon } = getCartPricing();
  const couponPayload = appliedCoupon ? {
    id: appliedCoupon.id,
    title: appliedCoupon.title,
    type: appliedCoupon.type,
    value: appliedCoupon.value,
    discountAmount: discount
  } : null;

  const btn = document.getElementById('btn-checkout');
  btn.disabled = true;
  btn.innerText = "訂單送出中...";

  try {
    // 路徑 A：現場內用 / 現場外帶（不佔預約名額，狀態 unpaid，需先至櫃檯結帳才進廚房）
    if (currentOrderMode === 'onsite_dinein' || currentOrderMode === 'onsite_takeout') {
      const now = new Date();
      const todayStr = now.toLocaleDateString('en-CA');
      const nowTime = now.toTimeString().slice(0, 5);

      if (appliedCoupon?.weekdayOnly && (now.getDay() === 0 || now.getDay() === 6)) {
        btn.disabled = false;
        btn.innerText = "確認送出訂單";
        return alert(`優待券「${appliedCoupon.title}」僅限平日（週一至週五）使用！`);
      }

      await addDoc(collection(db, "orders"), {
        storeId: currentStoreId,
        uid: activeLineUserId,
        source: currentOrderMode,
        customerName: currentUserProfile.name || 'LINE 顧客',
        phone: currentUserProfile.phone || '',
        pickupTime: `${todayStr} ${nowTime}`,
        items: cart,
        subtotalAmount: subtotal,
        totalAmount: finalTotal,
        couponUsed: couponPayload,
        status: "unpaid",
        isPaid: false,
        createdAt: serverTimestamp()
      });

      const phoneSuffix = (currentUserProfile.phone || '').slice(-3) || '---';
      document.getElementById('unpaid-phone-suffix').innerText = phoneSuffix;
      document.getElementById('unpaid-amount').innerText = `$${finalTotal}`;
      document.getElementById('unpaid-overlay').classList.remove('hidden');

      cart = [];
      selectedCouponId = '';
      renderCart();
      document.getElementById('cart-modal').classList.add('hidden');
      return;
    }

    // 路徑 B：網路預訂（防超賣 Transaction）
    const selectedDate = document.getElementById('pickup-date-select').value;
    const time = document.getElementById('pickup-time-select').value;
    if (!selectedDate || !time) {
      btn.disabled = false;
      btn.innerText = "確認送出訂單";
      return alert("請完整選擇取餐日期與時段！");
    }

    const targetDay = new Date(`${selectedDate}T00:00:00`).getDay();
    if (appliedCoupon?.weekdayOnly && (targetDay === 0 || targetDay === 6)) {
      btn.disabled = false;
      btn.innerText = "確認送出訂單";
      return alert(`優待券「${appliedCoupon.title}」僅限平日（週一至週五）使用！`);
    }

    const todayStr = new Date().toLocaleDateString('en-CA');
    const yearMonth = selectedDate.substring(0, 7);
    const baseSlotRef = doc(db, "branches", currentStoreId, "settings", "timeslots");
    const dailySlotRef = doc(db, "branches", currentStoreId, "daily_slots", selectedDate);
    const calendarRef = doc(db, "branches", currentStoreId, "calendar", yearMonth);
    const newOrderRef = doc(collection(db, "orders"));

    await runTransaction(db, async (transaction) => {
      const baseSnap = await transaction.get(baseSlotRef);
      const dailySnap = await transaction.get(dailySlotRef);
      const calSnap = await transaction.get(calendarRef);

      const monthData = calSnap.exists() ? calSnap.data() : {};
      const daySetting = monthData[selectedDate] || null;
      if (daySetting && daySetting.isOpen === false) throw "STORE_CLOSED";

      const baseData = baseSnap.exists() ? baseSnap.data() : { weekday: {}, holiday: {} };
      const mode = getEffectiveMode(selectedDate, daySetting);

      const holidayPreorderOnly = baseData.holidayPreorderOnly !== false;
      if (selectedDate === todayStr && mode === 'holiday' && holidayPreorderOnly) {
        throw "HOLIDAY_PREORDER_ONLY";
      }

      const maxQuota = baseData[mode]?.[time] !== undefined ? baseData[mode][time] : 5;
      const dailyData = dailySnap.exists() ? dailySnap.data() : {};
      const usedQuota = dailyData[time] || 0;

      const { remaining, reason } = calculateEffectiveRemaining(
        selectedDate, time, maxQuota, usedQuota, baseData
      );
      if (reason === 'cutoff') throw "SLOT_CUTOFF";
      if (remaining <= 0) throw "QUOTA_FULL";

      dailyData[time] = usedQuota + 1;
      transaction.set(dailySlotRef, dailyData, { merge: true });

      transaction.set(newOrderRef, {
        storeId: currentStoreId,
        uid: activeLineUserId,
        source: "online",
        customerName: currentUserProfile.name || 'LINE 顧客',
        phone: currentUserProfile.phone || '',
        pickupTime: `${selectedDate} ${time}`,
        items: cart,
        subtotalAmount: subtotal,
        totalAmount: finalTotal,
        couponUsed: couponPayload,
        status: "pending",
        createdAt: serverTimestamp()
      });

      if (appliedCoupon) {
        const cRef = doc(db, "users", activeLineUserId, "coupons", appliedCoupon.id);
        transaction.update(cRef, { isUsed: true, usedAt: serverTimestamp() });
      }
    });

    alert(`🎉 訂單已成功送出！請於 ${selectedDate} ${time} 前往門市取餐。`);
    cart = [];
    selectedCouponId = '';
    renderCart();
    document.getElementById('cart-modal').classList.add('hidden');

  } catch (error) {
    if (error === "QUOTA_FULL") {
      alert("抱歉！該時段名額剛剛被搶光了，請重新選擇其他時段。");
    } else if (error === "SLOT_CUTOFF") {
      alert("抱歉！距離取餐備餐時間已不足，請改選下一個時段。");
    } else if (error === "HOLIDAY_PREORDER_ONLY") {
      alert("抱歉！今日為假日模式，僅開放提前預訂明天以後的餐點。");
    } else if (error === "STORE_CLOSED") {
      alert("抱歉！該日期門市店休，請改選其他日期。");
    } else {
      console.error("交易發生錯誤", error);
      alert("送出失敗，請確認網路連線或帳號狀態。");
    }
  } finally {
    btn.innerText = currentUserProfile?.isBlacklisted ? "帳號已限制點餐" : "確認送出訂單";
    if (cart.length > 0 && !currentUserProfile?.isBlacklisted) btn.disabled = false;
  }
});

// ==========================================
// 11. 即時訂單追蹤、取餐綠屏音效與退單修改
// ==========================================
function listenToUserOrders(memberId) {
  const ordersRef = collection(db, "orders");
  const q = query(ordersRef, where("uid", "==", memberId));

  if (unsubOrders) unsubOrders();

  unsubOrders = onSnapshot(q, (snapshot) => {
    snapshot.docChanges().forEach((change) => {
      if (change.type === "modified") {
        const order = change.doc.data();
        if (order.status === "ready") {
          document.getElementById('ready-overlay')?.classList.remove('hidden');
          const audio = document.getElementById('sound-ready');
          if (audio) audio.play().catch(e => console.log("需使用者互動才能播音", e));
        }
      }
    });

    const listContainer = document.getElementById('orders-list');
    if (!listContainer) return;
    if (snapshot.empty) {
      listContainer.innerHTML = '<div style="text-align: center; color: #999; padding: 20px 0;">目前沒有訂單紀錄</div>';
      return;
    }

    const orders = [];
    snapshot.forEach(docSnap => orders.push({ id: docSnap.id, ...docSnap.data() }));
    orders.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));

    listContainer.innerHTML = orders.map(order => {
      let statusHtml = '';
      if (order.status === 'unpaid') {
        statusHtml = `<span style="background: #f8d7da; color: #721c24; padding: 4px 8px; border-radius: 4px; font-weight: bold; font-size: 0.85em;">💳 待櫃檯結帳</span>`;
      } else if (order.status === 'pending') {
        statusHtml = `<span style="background: #fff3cd; color: #856404; padding: 4px 8px; border-radius: 4px; font-weight: bold; font-size: 0.85em;">🕒 廚房準備中</span>`;
      } else if (order.status === 'modified') {
        statusHtml = `<span style="background: #ffeeba; color: #856404; padding: 4px 8px; border-radius: 4px; font-weight: bold; font-size: 0.85em; border: 1px solid #ffc107;">⚠️ 訂單已修改</span>`;
      } else if (order.status === 'ready') {
        statusHtml = `<span style="background: #d4edda; color: #155724; padding: 4px 8px; border-radius: 4px; font-weight: bold; font-size: 0.85em;">✅ 已完成，請取餐！</span>`;
      } else if (order.status === 'finished') {
        statusHtml = `<span style="background: #e2e3e5; color: #383d41; padding: 4px 8px; border-radius: 4px; font-weight: bold; font-size: 0.85em;">🏁 已結案</span>`;
      }

      const now = new Date();
      const pickupTimeObj = new Date((order.pickupTime || '').replace(' ', 'T'));
      const diffMinutes = (pickupTimeObj.getTime() - now.getTime()) / (1000 * 60);
      const canModify = order.status === 'unpaid' || (diffMinutes >= 60 && (order.status === 'pending' || order.status === 'modified'));

      let modifyBtnHtml = '';
      if (canModify) {
        modifyBtnHtml = `<button class="btn-modify-order" data-order-id="${order.id}" style="background-color: #ffc107; color: black; padding: 5px 10px; font-size: 0.85em; width: auto;">✏️ 重新點餐並退回此單</button>`;
      } else if (order.status === 'pending' || order.status === 'modified') {
        modifyBtnHtml = `<div style="color: #e74c3c; font-size: 0.8em; font-weight: bold;">🚫 距離取餐不到一小時，無法修改</div>`;
      }

      const itemsText = (order.items || []).map(i => {
        const cat = i.category ? `[${i.category}] ` : '';
        const addons = i.addonsText ? ` (+${i.addonsText})` : '';
        return `${cat}${i.name}${addons} x${i.qty}`;
      }).join('<br>');

      const modeBadge = order.source === 'onsite_dinein' ? '🍽️ 現場內用'
        : (order.source === 'onsite_takeout' ? '🥡 現場外帶' : '🌐 網路預訂');

      return `
        <div style="background: white; padding: 15px; border-radius: 8px; margin-bottom: 12px; box-shadow: 0 2px 5px rgba(0,0,0,0.05); border-left: 5px solid ${order.status === 'ready' ? '#28a745' : (order.status === 'unpaid' ? '#dc3545' : '#3498db')};">
          <div style="display: flex; justify-content: space-between; margin-bottom: 8px; align-items: center; gap: 8px;">
            <strong style="font-size: 1.05em; color: #333;">${modeBadge}・${order.pickupTime}</strong>
            ${statusHtml}
          </div>
          <div style="font-size: 0.85em; color: #888; margin-bottom: 8px;">門市：${order.storeId || '-'}</div>
          <div style="color: #555; font-size: 0.95em; line-height: 1.6; margin-bottom: 10px;">
            ${itemsText}
          </div>
          ${order.couponUsed ? `<div style="font-size:0.85em; color:#d35400; margin-bottom:6px;">🎟️ 套用優惠：${order.couponUsed.title}</div>` : ''}
          <div style="display: flex; justify-content: space-between; align-items: center; border-top: 1px dashed #eee; padding-top: 10px; gap: 10px;">
            <div>${modifyBtnHtml}</div>
            <div style="text-align: right; font-weight: bold; color: #e74c3c; font-size: 1.1em;">
              總計：$${order.totalAmount}
            </div>
          </div>
        </div>
      `;
    }).join('');
  });
}

async function triggerModifyOrder(orderId) {
  if (!confirm("確定要修改訂單嗎？這將會取消原本的訂單，並將餐點退回購物車讓您重新結帳。")) return;

  const orderRef = doc(db, "orders", orderId);
  try {
    const snap = await getDoc(orderRef);
    if (snap.exists()) {
      const oldOrder = snap.data();
      cart = (oldOrder.items || []).map(i => ({
        ...i,
        cartKey: i.cartKey || `${i.id}-${i.addonsText || ''}`
      }));

      if (oldOrder.couponUsed?.id && activeLineUserId) {
        if (oldOrder.status !== 'unpaid') {
          await updateDoc(doc(db, "users", activeLineUserId, "coupons", oldOrder.couponUsed.id), {
            isUsed: false
          });
        }
        selectedCouponId = oldOrder.couponUsed.id;
        updateCouponDropdown();
      }

      renderCart();
      await deleteDoc(orderRef);
      document.getElementById('orders-modal').classList.add('hidden');
      document.getElementById('cart-modal').classList.remove('hidden');
      alert("舊訂單已取消，餐點已退回購物車，請修改後重新結帳！");
    }
  } catch (err) {
    console.error("修改訂單失敗", err);
    alert("修改失敗，請稍後再試。");
  }
}

document.getElementById('orders-list')?.addEventListener('click', (e) => {
  const modifyBtn = e.target.closest('.btn-modify-order');
  if (modifyBtn?.dataset.orderId) triggerModifyOrder(modifyBtn.dataset.orderId);
});

// ==========================================
// 12. 通用彈窗按鈕事件綁定（完整對應 index.html 所有按鈕）
// ==========================================
document.getElementById('floating-cart-btn')?.addEventListener('click', () => {
  const selectedDate = document.getElementById('pickup-date-select')?.value;
  if (selectedDate && currentOrderMode === 'online') renderTimeSlotDropdown(selectedDate);
  document.getElementById('cart-modal')?.classList.remove('hidden');
});
document.getElementById('btn-close-cart')?.addEventListener('click', () => document.getElementById('cart-modal')?.classList.add('hidden'));
document.getElementById('btn-my-orders')?.addEventListener('click', () => document.getElementById('orders-modal')?.classList.remove('hidden'));
document.getElementById('btn-close-orders')?.addEventListener('click', () => document.getElementById('orders-modal')?.classList.add('hidden'));
document.getElementById('btn-my-coupons')?.addEventListener('click', () => document.getElementById('coupons-modal')?.classList.remove('hidden'));
document.getElementById('btn-close-coupons')?.addEventListener('click', () => document.getElementById('coupons-modal')?.classList.add('hidden'));
document.getElementById('btn-member-card')?.addEventListener('click', () => document.getElementById('member-card-modal')?.classList.remove('hidden'));
document.getElementById('btn-close-member-card')?.addEventListener('click', () => document.getElementById('member-card-modal')?.classList.add('hidden'));
document.getElementById('btn-close-unpaid')?.addEventListener('click', () => document.getElementById('unpaid-overlay')?.classList.add('hidden'));
document.getElementById('btn-close-ready')?.addEventListener('click', () => document.getElementById('ready-overlay')?.classList.add('hidden'));