import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-app.js";
import {
  getAuth, signInWithPopup, signInAnonymously, GoogleAuthProvider,
  onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.7.0/firebase-auth.js";
import {
  getFirestore, doc, getDoc, getDocs, collection, addDoc, setDoc, updateDoc, deleteDoc,
  onSnapshot, query, where, runTransaction, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.7.0/firebase-firestore.js";

// ==========================================
// 0. 專案設定區（請填入您的 LINE LIFF ID 與 Firebase 設定）
// ==========================================
const MY_LIFF_ID = "2013111851-nktf332c"; // TODO: 替換為步驟一取得的 LIFF ID（例：2001234567-AbCdEfGh）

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
// 1. 全域狀態與網址參數解析
// ==========================================
const urlParams = new URLSearchParams(window.location.search);
const paramStore = urlParams.get('store');
const isOnsiteMode = urlParams.get('mode') === 'onsite';

let currentStoreId = paramStore || '1_鳳山';
let activeMemberId = null; // 統一會員識別碼（LINE 環境為 LINE userId；網頁環境為 Google uid）
let isLiffEnvironment = false;
let appInitialized = false;

let unsubUser = null;
let unsubMarketing = null;
let unsubCoupons = null;
let unsubMenu = null;
let unsubBaseSlots = null;
let unsubCalendar = null;
let unsubDailySlots = null;
let unsubOrders = null;

let fullMenuData = [];
let currentCategory = 'ALL';
let cart = [];
let selectedCouponId = '';

let userProfile = {
  name: '顧客',
  phone: '',
  totalSpent: 0,
  birthMonth: null,
  isBlacklisted: false
};

let marketingConfig = {
  levels: [{ name: "偶爾路過的蛋餅人", threshold: 0, rewardTitle: "", rewardType: "none" }],
  achievements: [{ icon: "👶", name: "早餐初心", threshold: 0 }],
  monthlyCoupons: {},
  birthdayGift: { enabled: false }
};

let userCoupons = [];
let baseSlotsData = { weekday: {}, holiday: {} };
let monthCalendarData = {};
let dailyUsedData = {};
let activePickupOrderId = null;

// ==========================================
// 2. 初始化分店下拉選單
// ==========================================
async function initCustomerBranches() {
  const loginStoreSelect = document.getElementById('login-store-select') || document.getElementById('customer-store-select');
  const appStoreSelect = document.getElementById('app-store-select');

  try {
    const snap = await getDocs(collection(db, "branches"));
    const activeBranches = [];

    snap.forEach(d => {
      const data = d.data();
      if (data.info?.isActive !== false) {
        activeBranches.push({
          id: d.id,
          name: data.info?.name || d.id
        });
      }
    });

    if (activeBranches.length > 0) {
      const optionsHtml = activeBranches.map(b =>
        `<option value="${b.id}">${b.name}</option>`
      ).join('');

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

initCustomerBranches();

function handleStoreChange(newStoreId) {
  if (!newStoreId || newStoreId === currentStoreId) return;
  currentStoreId = newStoreId;

  const loginStoreSelect = document.getElementById('login-store-select') || document.getElementById('customer-store-select');
  const appStoreSelect = document.getElementById('app-store-select');
  if (loginStoreSelect) loginStoreSelect.value = currentStoreId;
  if (appStoreSelect) appStoreSelect.value = currentStoreId;

  if (cart.length > 0) {
    cart = [];
    selectedCouponId = '';
    renderCart();
  }

  if (activeMemberId) {
    loadStoreMenu();
    listenToTimeSlots();
  }
}

document.getElementById('login-store-select')?.addEventListener('change', (e) => handleStoreChange(e.target.value));
document.getElementById('customer-store-select')?.addEventListener('change', (e) => handleStoreChange(e.target.value));
document.getElementById('app-store-select')?.addEventListener('change', (e) => handleStoreChange(e.target.value));

// ==========================================
// 3. 雙軌登入引擎（LINE LIFF 自動無感登入 ＋ 網頁版 Google 登入備援）
// ==========================================
async function startAppAuth() {
  // 檢查是否有載入 LIFF SDK 且已填入 LIFF ID
  if (window.liff && MY_LIFF_ID && MY_LIFF_ID !== "YOUR_LIFF_ID") {
    try {
      await window.liff.init({ liffId: MY_LIFF_ID });

      // 若在 LINE 內建瀏覽器中開啟，直接自動登入，完全不跳出 LINE
      if (window.liff.isInClient()) {
        isLiffEnvironment = true;
        if (!window.liff.isLoggedIn()) {
          window.liff.login({ redirectUri: window.location.href });
          return;
        }

        const profile = await window.liff.getProfile();
        // 背景建立 Firebase 匿名連線以通過 Firestore 安全規則驗證
        if (!auth.currentUser) {
          await signInAnonymously(auth);
        }

        await bootstrapMemberSession({
          memberId: profile.userId,
          displayName: profile.displayName || 'LINE 顧客',
          email: '',
          loginProvider: 'line'
        });
        return;
      }
    } catch (err) {
      console.error("LINE LIFF 初始化失敗，退回網頁登入模式：", err);
    }
  }

  // 非 LINE 內建瀏覽器（電腦或外部 Safari/Chrome）：走原本 Google 登入監聽
  onAuthStateChanged(auth, async (user) => {
    if (isLiffEnvironment) return;
    if (user && !user.isAnonymous) {
      await bootstrapMemberSession({
        memberId: user.uid,
        displayName: user.displayName || '顧客',
        email: user.email || '',
        loginProvider: 'google'
      });
    } else {
      cleanupListeners();
      document.getElementById('login-section')?.classList.remove('hidden');
      document.getElementById('main-app')?.classList.add('hidden');
      document.getElementById('phone-modal')?.classList.add('hidden');
    }
  });
}

async function bootstrapMemberSession({ memberId, displayName, email, loginProvider }) {
  activeMemberId = memberId;
  const userRef = doc(db, "users", memberId);
  const userSnap = await getDoc(userRef);

  if (!userSnap.exists()) {
    await setDoc(userRef, {
      name: displayName,
      email: email,
      loginProvider: loginProvider,
      phone: '',
      totalSpent: 0,
      globalPoints: 0,
      noShowCount: 0,
      isBlacklisted: false,
      role: 'customer',
      createdAt: serverTimestamp()
    });
  } else if (userSnap.data().isBlacklisted === true) {
    alert("抱歉，您的帳號目前已被限制使用線上點餐功能，請直接至門市現場點餐。");
    handleLogout();
    return;
  }

  document.getElementById('login-section')?.classList.add('hidden');
  document.getElementById('main-app')?.classList.remove('hidden');

  // 在 LINE 內建視窗中隱藏登出按鈕（或改為關閉視窗），符合原生操作習慣
  const logoutBtn = document.getElementById('btn-logout');
  if (logoutBtn && isLiffEnvironment) {
    logoutBtn.innerText = '關閉';
  }

  if (!appInitialized) {
    appInitialized = true;
    listenToUserProfile(memberId);
    listenToMarketingConfig();
    listenToUserCoupons(memberId);
    loadStoreMenu();
    listenToTimeSlots();
    listenToUserOrders(memberId);
    initDateSelector();
  }
}

function handleLogout() {
  if (isLiffEnvironment && window.liff) {
    window.liff.closeWindow();
  } else {
    signOut(auth);
  }
}

document.getElementById('btn-google-login')?.addEventListener('click', async () => {
  try {
    await signInWithPopup(auth, provider);
  } catch (error) {
    if (error.code !== 'auth/popup-closed-by-user') {
      console.error("Google 登入錯誤:", error);
      alert("登入失敗，請確認網路連線或改用 LINE 開啟點餐。");
    }
  }
});

document.getElementById('btn-logout')?.addEventListener('click', handleLogout);

function cleanupListeners() {
  if (unsubUser) { unsubUser(); unsubUser = null; }
  if (unsubMarketing) { unsubMarketing(); unsubMarketing = null; }
  if (unsubCoupons) { unsubCoupons(); unsubCoupons = null; }
  if (unsubMenu) { unsubMenu(); unsubMenu = null; }
  if (unsubBaseSlots) { unsubBaseSlots(); unsubBaseSlots = null; }
  if (unsubCalendar) { unsubCalendar(); unsubCalendar = null; }
  if (unsubDailySlots) { unsubDailySlots(); unsubDailySlots = null; }
  if (unsubOrders) { unsubOrders(); unsubOrders = null; }
  activeMemberId = null;
  appInitialized = false;
}

// 啟動登入流程
startAppAuth();

// ==========================================
// 4. 會員資料、手機綁定與生日月份設定
// ==========================================
function listenToUserProfile(memberId) {
  if (unsubUser) unsubUser();
  unsubUser = onSnapshot(doc(db, "users", memberId), (snap) => {
    if (!snap.exists()) return;
    const data = snap.data();

    if (data.isBlacklisted === true) {
      alert("抱歉，您的帳號目前已被限制使用線上點餐功能，請直接至門市現場點餐。");
      handleLogout();
      return;
    }

    userProfile = {
      name: data.name || '顧客',
      phone: data.phone || '',
      totalSpent: data.totalSpent || 0,
      birthMonth: data.birthMonth || null,
      isBlacklisted: false
    };

    const phoneModal = document.getElementById('phone-modal');
    if (phoneModal) {
      if (!userProfile.phone) {
        phoneModal.classList.remove('hidden');
      } else {
        phoneModal.classList.add('hidden');
      }
    }

    const bdayBtn = document.getElementById('btn-open-bday-set');
    const bdayDisplay = document.getElementById('user-bday-display');
    if (userProfile.birthMonth) {
      if (bdayBtn) bdayBtn.classList.add('hidden');
      if (bdayDisplay) bdayDisplay.innerText = `🎂 ${userProfile.birthMonth}月壽星`;
    } else {
      if (bdayBtn) bdayBtn.classList.remove('hidden');
      if (bdayDisplay) bdayDisplay.innerText = '';
    }

    renderUserStatusAndRewards();
  });
}

document.getElementById('btn-save-phone')?.addEventListener('click', async () => {
  if (!activeMemberId) return;
  const phoneVal = document.getElementById('input-user-phone')?.value.trim() || '';
  const bdayVal = document.getElementById('input-user-bday-month')?.value || '';
  if (!/^09\d{8}$/.test(phoneVal)) {
    return alert("請輸入正確的 10 碼手機號碼（例：0912345678）");
  }

  const payload = { phone: phoneVal };
  if (bdayVal) payload.birthMonth = parseInt(bdayVal, 10);

  const btn = document.getElementById('btn-save-phone');
  btn.disabled = true;
  try {
    await setDoc(doc(db, "users", activeMemberId), payload, { merge: true });
    alert("綁定成功！歡迎開始點餐。");
  } catch (err) {
    console.error("綁定失敗", err);
    alert("綁定失敗，請稍後再試。");
  } finally {
    btn.disabled = false;
  }
});

document.getElementById('btn-open-bday-set')?.addEventListener('click', async () => {
  if (!activeMemberId) return;
  const input = prompt("請輸入您的出生月份（1～12 的數字）。\n⚠️ 注意：送出後將鎖定不可修改，每年壽星月自動發送生日禮！");
  if (input === null) return;
  const m = parseInt(input.trim(), 10);
  if (isNaN(m) || m < 1 || m > 12) return alert("請輸入 1 到 12 之間的正確月份！");

  try {
    await setDoc(doc(db, "users", activeMemberId), { birthMonth: m }, { merge: true });
    alert(`🎂 已鎖定您為 ${m} 月壽星！`);
  } catch (err) {
    console.error("設定生日失敗", err);
    alert("設定失敗，可能已設定過或權限不足。");
  }
});

// ==========================================
// 5. 行銷設定、會員等級、成就與自動發券引擎
// ==========================================
function listenToMarketingConfig() {
  if (unsubMarketing) unsubMarketing();
  unsubMarketing = onSnapshot(doc(db, "config", "marketing"), (snap) => {
    if (snap.exists()) {
      const data = snap.data();
      marketingConfig = {
        levels: data.levels?.length ? data.levels : marketingConfig.levels,
        achievements: data.achievements?.length ? data.achievements : marketingConfig.achievements,
        monthlyCoupons: data.monthlyCoupons || {},
        birthdayGift: data.birthdayGift || { enabled: false }
      };
      renderUserStatusAndRewards();
    }
  });
}

function listenToUserCoupons(memberId) {
  if (unsubCoupons) unsubCoupons();
  unsubCoupons = onSnapshot(collection(db, "users", memberId, "coupons"), (snap) => {
    userCoupons = [];
    snap.forEach(d => userCoupons.push({ id: d.id, ...d.data() }));
    updateCouponBadgeAndSelect();
    renderCouponsModalList();
  });
}

async function renderUserStatusAndRewards() {
  const spent = userProfile.totalSpent || 0;
  const greetingEl = document.getElementById('user-greeting');
  const pointsEl = document.getElementById('user-points');
  if (greetingEl) greetingEl.innerText = `哈囉，${userProfile.name}`;
  if (pointsEl) pointsEl.innerText = `累積消費：$${spent}`;

  const sortedLevels = [...marketingConfig.levels].sort((a, b) => (a.threshold || 0) - (b.threshold || 0));
  let currentLevel = sortedLevels[0];
  let nextLevel = null;

  for (let i = 0; i < sortedLevels.length; i++) {
    if (spent >= (sortedLevels[i].threshold || 0)) {
      currentLevel = sortedLevels[i];
      nextLevel = sortedLevels[i + 1] || null;
    }
  }

  const levelNameEl = document.getElementById('user-level-name');
  const progressTextEl = document.getElementById('level-progress-text');
  const progressBarEl = document.getElementById('level-progress-bar');

  if (levelNameEl) levelNameEl.innerText = currentLevel.name;
  if (progressTextEl && progressBarEl) {
    if (nextLevel) {
      const diff = nextLevel.threshold - spent;
      const range = Math.max(1, nextLevel.threshold - (currentLevel.threshold || 0));
      const pct = Math.min(100, Math.max(0, Math.round(((spent - (currentLevel.threshold || 0)) / range) * 100)));
      progressTextEl.innerText = `再消費 $${diff} 升級「${nextLevel.name}」`;
      progressBarEl.style.width = `${pct}%`;
    } else {
      progressTextEl.innerText = `已達最高榮譽等級！`;
      progressBarEl.style.width = `100%`;
    }
  }

  const badgesEl = document.getElementById('user-badges');
  if (badgesEl) {
    const unlocked = marketingConfig.achievements.filter(a => spent >= (a.threshold || 0));
    badgesEl.innerHTML = unlocked.length > 0
      ? unlocked.map(a => `<span class="badge">${a.icon || '🏅'} ${a.name}</span>`).join(' ')
      : '<span class="badge">👶 早餐初心</span>';
  }

  if (activeMemberId && userProfile.phone) {
    await checkAndIssueAutoCoupons(activeMemberId, sortedLevels, spent);
  }
}

async function checkAndIssueAutoCoupons(memberId, sortedLevels, spent) {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const ymKey = `${year}-${String(month).padStart(2, '0')}`;
  const endOfMonth = new Date(year, month, 0).toLocaleDateString('en-CA');

  for (let i = 0; i < sortedLevels.length; i++) {
    const lv = sortedLevels[i];
    if (spent >= (lv.threshold || 0) && lv.rewardType && lv.rewardType !== 'none' && lv.rewardTitle) {
      const couponDocId = `level_${i}_${lv.threshold}`;
      const cRef = doc(db, "users", memberId, "coupons", couponDocId);
      const cSnap = await getDoc(cRef);
      if (!cSnap.exists()) {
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
  if (monthCfg && monthCfg.enabled && monthCfg.title) {
    const mCouponId = `monthly_${ymKey}`;
    const mRef = doc(db, "users", memberId, "coupons", mCouponId);
    const mSnap = await getDoc(mRef);
    if (!mSnap.exists()) {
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
  if (bGift && bGift.enabled && userProfile.birthMonth === month && bGift.title) {
    const bCouponId = `bday_${year}_${month}`;
    const bRef = doc(db, "users", memberId, "coupons", bCouponId);
    const bSnap = await getDoc(bRef);
    if (!bSnap.exists()) {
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

function getValidCoupons() {
  const todayStr = new Date().toLocaleDateString('en-CA');
  return userCoupons.filter(c => !c.isUsed && (!c.expiresAt || c.expiresAt >= todayStr));
}

function updateCouponBadgeAndSelect() {
  const valid = getValidCoupons();
  const badgeEl = document.getElementById('coupon-count-badge');
  if (badgeEl) {
    badgeEl.innerText = valid.length;
    if (valid.length > 0) badgeEl.classList.remove('hidden');
    else badgeEl.classList.add('hidden');
  }

  const selectEl = document.getElementById('checkout-coupon-select');
  if (selectEl) {
    const prevVal = selectedCouponId;
    selectEl.innerHTML = `<option value="">不使用優待券（共 ${valid.length} 張可用）</option>` +
      valid.map(c => {
        const desc = c.type === 'discount' ? `折 $${c.value}` : `贈 ${c.value}`;
        const minTxt = c.minSpend > 0 ? `｜滿$${c.minSpend}` : '';
        const wkTxt = c.weekdayOnly ? `｜限平日` : '';
        return `<option value="${c.id}">${c.title}（${desc}${minTxt}${wkTxt}）</option>`;
      }).join('');

    if (valid.some(c => c.id === prevVal)) {
      selectEl.value = prevVal;
    } else {
      selectedCouponId = '';
      selectEl.value = '';
    }
  }
  renderCart();
}

function renderCouponsModalList() {
  const listEl = document.getElementById('coupons-list');
  if (!listEl) return;

  const todayStr = new Date().toLocaleDateString('en-CA');
  if (userCoupons.length === 0) {
    listEl.innerHTML = '<div style="text-align:center; color:#999; padding:20px 0;">目前尚無優待券</div>';
    return;
  }

  listEl.innerHTML = userCoupons.map(c => {
    const isExpired = c.expiresAt && c.expiresAt < todayStr;
    const statusText = c.isUsed ? '已使用' : (isExpired ? '已過期' : '可使用');
    const opacity = (c.isUsed || isExpired) ? '0.5' : '1';
    const desc = c.type === 'discount' ? `折抵現金 $${c.value}` : `免費兌換：${c.value}`;
    return `
      <div style="background: white; border-left: 5px solid #e67e22; border-radius: 8px; padding: 12px; margin-bottom: 10px; opacity: ${opacity}; box-shadow: 0 1px 3px rgba(0,0,0,0.08);">
        <div style="display:flex; justify-content:space-between; font-weight:bold;">
          <span>🎟️ ${c.title}</span>
          <span style="color: ${c.isUsed || isExpired ? '#999' : '#28a745'};">${statusText}</span>
        </div>
        <div style="color: #d35400; font-weight: bold; margin: 4px 0;">${desc}</div>
        <div style="font-size: 0.85em; color: #666;">低消：$${c.minSpend || 0}${c.weekdayOnly ? '（僅限平日）' : ''} ｜ 效期至：${c.expiresAt || '無限期'}</div>
      </div>
    `;
  }).join('');
}

document.getElementById('btn-my-coupons')?.addEventListener('click', () => {
  renderCouponsModalList();
  document.getElementById('coupons-modal')?.classList.remove('hidden');
});
document.getElementById('btn-close-coupons')?.addEventListener('click', () => {
  document.getElementById('coupons-modal')?.classList.add('hidden');
});

// ==========================================
// 6. 讀取門市菜單、分類頁籤與客製化加料
// ==========================================
function loadStoreMenu() {
  if (!currentStoreId) return;
  if (unsubMenu) unsubMenu();

  const menuRef = collection(db, "branches", currentStoreId, "menu");
  unsubMenu = onSnapshot(menuRef, (snapshot) => {
    fullMenuData = [];
    snapshot.forEach(docSnap => {
      const item = docSnap.data();
      if (item.isAvailable !== false) {
        fullMenuData.push({ id: docSnap.id, ...item });
      }
    });
    renderCategoryTabs();
    renderCustomerMenu();
  });
}

function renderCategoryTabs() {
  const tabsContainer = document.getElementById('category-tabs');
  if (!tabsContainer) return;

  const categories = ['ALL', ...new Set(fullMenuData.map(i => i.category || '其他'))];
  if (!categories.includes(currentCategory)) currentCategory = 'ALL';

  tabsContainer.innerHTML = categories.map(cat => {
    const label = cat === 'ALL' ? '全部餐點' : cat;
    const activeClass = cat === currentCategory ? 'active' : '';
    return `<button class="cat-tab ${activeClass}" data-cat="${cat}">${label}</button>`;
  }).join('');
}

document.getElementById('category-tabs')?.addEventListener('click', (e) => {
  const btn = e.target.closest('.cat-tab');
  if (!btn) return;
  currentCategory = btn.dataset.cat;
  renderCategoryTabs();
  renderCustomerMenu();
});

function renderCustomerMenu() {
  const listEl = document.getElementById('customer-menu-list');
  if (!listEl) return;

  const filtered = currentCategory === 'ALL'
    ? fullMenuData
    : fullMenuData.filter(i => (i.category || '其他') === currentCategory);

  if (filtered.length === 0) {
    listEl.innerHTML = '<p style="text-align:center; color:#999; padding:20px 0;">此分類目前無供應餐點</p>';
    return;
  }

  const grouped = {};
  filtered.forEach(item => {
    const cat = item.category || '其他';
    if (!grouped[cat]) grouped[cat] = [];
    grouped[cat].push(item);
  });

  let html = '';
  for (const [cat, items] of Object.entries(grouped)) {
    html += `<div class="category-title">${cat}</div>`;
    items.forEach(item => {
      const tagsHtml = (item.tags || '').split(/[,，]/).map(t => t.trim()).filter(Boolean)
        .map(t => `<span style="background:${t.includes('素') ? '#28a745' : '#e74c3c'}; color:white; font-size:0.75em; padding:2px 6px; border-radius:4px; margin-left:6px;">${t}</span>`)
        .join('');

      const noteHtml = item.default_notes
        ? `<div style="font-size:0.82em; color:#777; margin-top:3px;">📝 ${item.default_notes}</div>`
        : '';

      const addonsList = (item.addons || '').split(/[,，]/).map(a => a.trim()).filter(Boolean);
      const addonUnitPrice = parseInt(item.addons_price, 10) || 0;
      let addonsHtml = '';
      if (addonsList.length > 0) {
        addonsHtml = `<div style="margin-top:6px; display:flex; flex-wrap:wrap; gap:8px; font-size:0.85em;">` +
          addonsList.map(addon => `
            <label style="background:#f8f9fa; border:1px solid #ddd; padding:3px 8px; border-radius:4px; cursor:pointer;">
              <input type="checkbox" class="addon-chk-${item.id}" value="${addon}" data-price="${addonUnitPrice}"> +${addon}${addonUnitPrice > 0 ? `(+$${addonUnitPrice})` : ''}
            </label>
          `).join('') + `</div>`;
      }

      html += `
        <div class="menu-item" style="flex-direction: column; align-items: stretch;">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <div>
              <strong>${item.name}</strong>${tagsHtml}
              <div style="color:#d35400; font-weight:bold; margin-top:2px;">$${item.price}</div>
              ${noteHtml}
            </div>
            <button class="btn-add btn-add-to-cart" data-item-id="${item.id}">+ 加入</button>
          </div>
          ${addonsHtml}
        </div>
      `;
    });
  }

  listEl.innerHTML = html;
}

document.getElementById('customer-menu-list')?.addEventListener('click', (e) => {
  const btn = e.target.closest('.btn-add-to-cart');
  if (!btn) return;

  const itemId = btn.dataset.itemId;
  const item = fullMenuData.find(i => i.id === itemId);
  if (!item) return;

  const checkedAddons = [...document.querySelectorAll(`.addon-chk-${itemId}:checked`)];
  const addonNames = checkedAddons.map(chk => chk.value);
  const addonExtra = checkedAddons.reduce((sum, chk) => sum + (parseInt(chk.dataset.price, 10) || 0), 0);

  const addonsText = addonNames.join('、');
  const unitPrice = item.price + addonExtra;
  const cartKey = `${item.id}__${addonsText}`;

  const existing = cart.find(c => c.cartKey === cartKey);
  if (existing) {
    existing.qty += 1;
  } else {
    cart.push({
      cartKey,
      id: item.id,
      category: item.category || '未分類',
      name: item.name,
      basePrice: item.price,
      unitPrice,
      addonsText,
      qty: 1
    });
  }

  checkedAddons.forEach(chk => { chk.checked = false; });
  renderCart();
});

// ==========================================
// 7. 浮動購物車與優惠券試算
// ==========================================
function calculateCartSummary() {
  const subtotal = cart.reduce((sum, item) => sum + item.unitPrice * item.qty, 0);
  let discountAmount = 0;
  let appliedCoupon = null;

  if (selectedCouponId) {
    const coupon = getValidCoupons().find(c => c.id === selectedCouponId);
    if (coupon && subtotal >= (coupon.minSpend || 0)) {
      appliedCoupon = coupon;
      if (coupon.type === 'discount') {
        discountAmount = Math.min(subtotal, parseInt(coupon.value, 10) || 0);
      }
    }
  }

  return {
    subtotal,
    discountAmount,
    finalTotal: Math.max(0, subtotal - discountAmount),
    appliedCoupon
  };
}

function renderCart() {
  const totalQty = cart.reduce((sum, i) => sum + i.qty, 0);
  const { subtotal, discountAmount, finalTotal, appliedCoupon } = calculateCartSummary();

  const floatCountEl = document.getElementById('float-cart-count') || document.getElementById('cart-count');
  const floatTotalEl = document.getElementById('float-cart-total');
  if (floatCountEl) floatCountEl.innerText = totalQty;
  if (floatTotalEl) floatTotalEl.innerText = `$${finalTotal}`;

  const cartItemsEl = document.getElementById('cart-items');
  if (cartItemsEl) {
    if (cart.length === 0) {
      cartItemsEl.innerHTML = '<div style="text-align:center; color:#999; padding:15px 0;">(購物車目前是空的)</div>';
    } else {
      cartItemsEl.innerHTML = cart.map((item, idx) => {
        const catBadge = `<span style="background:#e8daef; color:#732d91; padding:2px 6px; border-radius:4px; font-size:0.8em; margin-right:6px;">[${item.category}]</span>`;
        const addonsLine = item.addonsText ? `<div style="font-size:0.85em; color:#732d91;">+${item.addonsText}</div>` : '';
        return `
          <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 0; border-bottom:1px solid #eee;">
            <div>
              <div>${catBadge}<strong>${item.name}</strong></div>
              ${addonsLine}
              <div style="color:#d35400; font-size:0.9em;">$${item.unitPrice} x ${item.qty} = $${item.unitPrice * item.qty}</div>
            </div>
            <div style="display:flex; align-items:center; gap:6px;">
              <button class="btn-cart-qty" data-idx="${idx}" data-delta="-1" style="width:28px; height:28px; padding:0; background:#6c757d;">-</button>
              <span style="min-width:20px; text-align:center; font-weight:bold;">${item.qty}</span>
              <button class="btn-cart-qty" data-idx="${idx}" data-delta="1" style="width:28px; height:28px; padding:0; background:#28a745;">+</button>
            </div>
          </div>
        `;
      }).join('');
    }
  }

  const cartTotalEl = document.getElementById('cart-total');
  if (cartTotalEl) {
    if (appliedCoupon) {
      const bonusText = appliedCoupon.type === 'discount'
        ? `（原價 $${subtotal}，已折 -$${discountAmount}）`
        : `（🎁 附贈：${appliedCoupon.value}）`;
      cartTotalEl.innerHTML = `$${finalTotal} <small style="font-size:0.75em; color:#28a745; display:block;">${bonusText}</small>`;
    } else {
      cartTotalEl.innerText = `$${finalTotal}`;
    }
  }

  const checkoutBtn = document.getElementById('btn-checkout');
  if (checkoutBtn) checkoutBtn.disabled = cart.length === 0;
}

document.getElementById('cart-items')?.addEventListener('click', (e) => {
  const btn = e.target.closest('.btn-cart-qty');
  if (!btn) return;
  const idx = parseInt(btn.dataset.idx, 10);
  const delta = parseInt(btn.dataset.delta, 10);
  if (!cart[idx]) return;

  cart[idx].qty += delta;
  if (cart[idx].qty <= 0) cart.splice(idx, 1);
  renderCart();
});

document.getElementById('checkout-coupon-select')?.addEventListener('change', (e) => {
  selectedCouponId = e.target.value;
  renderCart();
});

document.getElementById('btn-open-cart')?.addEventListener('click', () => {
  renderCart();
  document.getElementById('cart-modal')?.classList.remove('hidden');
});
document.getElementById('btn-close-cart')?.addEventListener('click', () => {
  document.getElementById('cart-modal')?.classList.add('hidden');
});

// ==========================================
// 8. 10 天預訂日期與防超賣時段監聽
// ==========================================
function initDateSelector() {
  const dateSelect = document.getElementById('pickup-date-select');
  const timeWrap = document.getElementById('pickup-time-wrapper');

  if (isOnsiteMode) {
    if (timeWrap) timeWrap.classList.add('hidden');
    return;
  }

  if (!dateSelect) return;
  const options = [];
  const weekNames = ['日', '一', '二', '三', '四', '五', '六'];
  for (let i = 0; i < 10; i++) {
    const d = new Date();
    d.setDate(d.getDate() + i);
    const dateStr = d.toLocaleDateString('en-CA');
    const label = i === 0 ? `今日 (${dateStr} 週${weekNames[d.getDay()]})` : `${dateStr} (週${weekNames[d.getDay()]})`;
    options.push(`<option value="${dateStr}">${label}</option>`);
  }
  dateSelect.innerHTML = options.join('');
  dateSelect.addEventListener('change', () => listenToTimeSlots());
}

function listenToTimeSlots() {
  if (!currentStoreId || isOnsiteMode) return;

  const dateSelect = document.getElementById('pickup-date-select');
  const selectedDate = dateSelect?.value || new Date().toLocaleDateString('en-CA');
  const ym = selectedDate.slice(0, 7);

  if (unsubBaseSlots) unsubBaseSlots();
  unsubBaseSlots = onSnapshot(doc(db, "branches", currentStoreId, "settings", "timeslots"), (snap) => {
    baseSlotsData = snap.exists() ? snap.data() : { weekday: {}, holiday: {} };
    renderTimeSlotOptions();
  });

  if (unsubCalendar) unsubCalendar();
  unsubCalendar = onSnapshot(doc(db, "branches", currentStoreId, "calendar", ym), (snap) => {
    monthCalendarData = snap.exists() ? snap.data() : {};
    renderTimeSlotOptions();
  });

  if (unsubDailySlots) unsubDailySlots();
  unsubDailySlots = onSnapshot(doc(db, "branches", currentStoreId, "daily_slots", selectedDate), (snap) => {
    dailyUsedData = snap.exists() ? snap.data() : {};
    renderTimeSlotOptions();
  });
}

function renderTimeSlotOptions() {
  const timeSelect = document.getElementById('pickup-time-select');
  const dateSelect = document.getElementById('pickup-date-select');
  if (!timeSelect) return;

  const selectedDate = dateSelect?.value || new Date().toLocaleDateString('en-CA');
  const dayConfig = monthCalendarData[selectedDate] || {};

  if (dayConfig.status === 'closed') {
    timeSelect.innerHTML = '<option value="">⛔ 本日店休，不開放預訂</option>';
    return;
  }

  const dObj = new Date(`${selectedDate}T00:00:00`);
  const isWeekend = dObj.getDay() === 0 || dObj.getDay() === 6;
  const mode = dayConfig.mode || (isWeekend ? 'holiday' : 'weekday');
  const slotQuotaMap = baseSlotsData[mode] || {};

  const slots = Object.keys(slotQuotaMap).sort();
  if (slots.length === 0) {
    const fallbackSlots = ['06:30', '07:00', '07:30', '08:00', '08:30', '09:00', '09:30', '10:00'];
    timeSelect.innerHTML = fallbackSlots.map(t => `<option value="${t}">${t}（可預訂）</option>`).join('');
    return;
  }

  const now = new Date();
  const todayStr = now.toLocaleDateString('en-CA');
  const nowHHMM = now.toTimeString().slice(0, 5);

  const validOptions = [];
  slots.forEach(t => {
    if (selectedDate === todayStr && t <= nowHHMM) return;
    const maxQ = dayConfig.slotQuota !== undefined ? dayConfig.slotQuota : (slotQuotaMap[t] ?? 5);
    const usedQ = dailyUsedData[t] || 0;
    const remain = maxQ - usedQ;
    if (remain > 0) {
      validOptions.push(`<option value="${t}">${t}（剩餘 ${remain} 名額）</option>`);
    } else {
      validOptions.push(`<option value="${t}" disabled>${t}（已額滿）</option>`);
    }
  });

  timeSelect.innerHTML = validOptions.length > 0
    ? validOptions.join('')
    : '<option value="">今日已無可預訂時段</option>';
}

// ==========================================
// 9. 送出訂單（現場直出 & 預約防超賣 Transaction）
// ==========================================
document.getElementById('btn-checkout')?.addEventListener('click', async () => {
  if (cart.length === 0) return alert("購物車是空的！");
  if (!activeMemberId || !userProfile.phone) {
    document.getElementById('phone-modal')?.classList.remove('hidden');
    return alert("請先綁定手機號碼再結帳！");
  }

  const { subtotal, discountAmount, finalTotal, appliedCoupon } = calculateCartSummary();

  const targetDateStr = isOnsiteMode
    ? new Date().toLocaleDateString('en-CA')
    : (document.getElementById('pickup-date-select')?.value || new Date().toLocaleDateString('en-CA'));
  const targetDay = new Date(`${targetDateStr}T00:00:00`).getDay();
  if (appliedCoupon?.weekdayOnly && (targetDay === 0 || targetDay === 6)) {
    return alert(`優待券「${appliedCoupon.title}」僅限平日（週一至週五）使用！`);
  }

  const btn = document.getElementById('btn-checkout');
  btn.disabled = true;
  btn.innerText = "訂單送出中...";

  try {
    const couponPayload = appliedCoupon ? {
      id: appliedCoupon.id,
      title: appliedCoupon.title,
      type: appliedCoupon.type,
      value: appliedCoupon.value,
      discountAmount
    } : null;

    if (isOnsiteMode) {
      const nowTime = new Date().toTimeString().slice(0, 5);
      await addDoc(collection(db, "orders"), {
        storeId: currentStoreId,
        uid: activeMemberId,
        customerName: userProfile.name,
        phone: userProfile.phone,
        source: "onsite",
        pickupTime: `${targetDateStr} ${nowTime}`,
        items: cart,
        subtotalAmount: subtotal,
        totalAmount: finalTotal,
        couponUsed: couponPayload,
        status: "pending",
        createdAt: serverTimestamp()
      });

      if (appliedCoupon) {
        await updateDoc(doc(db, "users", activeMemberId, "coupons", appliedCoupon.id), {
          isUsed: true,
          usedAt: serverTimestamp()
        });
      }

      alert("🎉 現場訂單已送出！請稍候叫號取餐。");
    } else {
      const time = document.getElementById('pickup-time-select')?.value;
      if (!time) {
        btn.disabled = false;
        btn.innerText = "確認結帳";
        return alert("請選擇可預訂的取餐時段！");
      }

      const baseSlotRef = doc(db, "branches", currentStoreId, "settings", "timeslots");
      const calRef = doc(db, "branches", currentStoreId, "calendar", targetDateStr.slice(0, 7));
      const dailySlotRef = doc(db, "branches", currentStoreId, "daily_slots", targetDateStr);
      const newOrderRef = doc(collection(db, "orders"));

      await runTransaction(db, async (transaction) => {
        const baseSnap = await transaction.get(baseSlotRef);
        const calSnap = await transaction.get(calRef);
        const dailySnap = await transaction.get(dailySlotRef);

        const calData = calSnap.exists() ? (calSnap.data()[targetDateStr] || {}) : {};
        if (calData.status === 'closed') throw "STORE_CLOSED";

        const baseData = baseSnap.exists() ? baseSnap.data() : { weekday: {}, holiday: {} };
        const isWeekend = targetDay === 0 || targetDay === 6;
        const mode = calData.mode || (isWeekend ? 'holiday' : 'weekday');
        const maxQuota = calData.slotQuota !== undefined
          ? calData.slotQuota
          : (baseData[mode]?.[time] !== undefined ? baseData[mode][time] : 5);

        const dailyData = dailySnap.exists() ? dailySnap.data() : {};
        const usedQuota = dailyData[time] || 0;

        if (usedQuota >= maxQuota) throw "QUOTA_FULL";

        dailyData[time] = usedQuota + 1;
        transaction.set(dailySlotRef, dailyData, { merge: true });

        transaction.set(newOrderRef, {
          storeId: currentStoreId,
          uid: activeMemberId,
          customerName: userProfile.name,
          phone: userProfile.phone,
          source: "online",
          pickupTime: `${targetDateStr} ${time}`,
          items: cart,
          subtotalAmount: subtotal,
          totalAmount: finalTotal,
          couponUsed: couponPayload,
          status: "pending",
          createdAt: serverTimestamp()
        });

        if (appliedCoupon) {
          const couponRef = doc(db, "users", activeMemberId, "coupons", appliedCoupon.id);
          transaction.update(couponRef, { isUsed: true, usedAt: serverTimestamp() });
        }
      });

      alert(`🎉 訂單已成功送出！請於 ${targetDateStr} ${time} 前往門市取餐。`);
    }

    cart = [];
    selectedCouponId = '';
    renderCart();
    document.getElementById('cart-modal')?.classList.add('hidden');
  } catch (error) {
    if (error === "QUOTA_FULL") {
      alert("抱歉！該時段名額剛剛被搶光了，請重新選擇其他時段。");
    } else if (error === "STORE_CLOSED") {
      alert("抱歉！該日期門市店休，請選擇其他日期。");
    } else {
      console.error("結帳失敗：", error);
      alert("系統連線異常，請稍後再試。");
    }
  } finally {
    btn.innerText = "確認結帳";
    btn.disabled = cart.length === 0;
  }
});

// ==========================================
// 10. 即時訂單追蹤、退單重改與綠色取餐提醒
// ==========================================
function listenToUserOrders(memberId) {
  if (unsubOrders) unsubOrders();

  const q = query(collection(db, "orders"), where("uid", "==", memberId));
  unsubOrders = onSnapshot(q, (snapshot) => {
    const orders = [];
    snapshot.forEach(d => orders.push({ id: d.id, ...d.data() }));
    orders.sort((a, b) => (b.pickupTime || '').localeCompare(a.pickupTime || ''));

    const readyOrder = orders.find(o => o.status === 'ready');
    const pickupAlert = document.getElementById('pickup-alert-overlay');
    if (readyOrder && pickupAlert) {
      if (activePickupOrderId !== readyOrder.id) {
        activePickupOrderId = readyOrder.id;
        playPickupChime();
      }
      const alertInfo = document.getElementById('pickup-alert-info');
      if (alertInfo) {
        alertInfo.innerText = `取餐門市：${readyOrder.storeId} ｜ 應付金額：$${readyOrder.totalAmount || 0}`;
      }
      pickupAlert.classList.remove('hidden');
    } else if (pickupAlert) {
      pickupAlert.classList.add('hidden');
    }

    renderOrdersList(orders);
  });
}

function playPickupChime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(0.25, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.6);
  } catch (_) {}
}

function renderOrdersList(orders) {
  const listEl = document.getElementById('orders-list');
  if (!listEl) return;

  if (orders.length === 0) {
    listEl.innerHTML = '<div style="text-align:center; color:#999; padding:20px 0;">目前尚無訂單紀錄</div>';
    return;
  }

  const statusMap = {
    pending: { text: '🕒 廚房準備中', color: '#e67e22', bg: '#fff8e6' },
    modified: { text: '✏️ 已修改待確認', color: '#e67e22', bg: '#fff8e6' },
    ready: { text: '✅ 已完成，請取餐！', color: '#155724', bg: '#d4edda' },
    finished: { text: '✔️ 已結帳取餐', color: '#6c757d', bg: '#f8f9fa' }
  };

  listEl.innerHTML = orders.map(o => {
    const st = statusMap[o.status] || statusMap.pending;
    const itemsHtml = (o.items || []).map(i => {
      const cat = i.category ? `[${i.category}] ` : '';
      const addons = i.addonsText ? ` (+${i.addonsText})` : '';
      return `<div>• ${cat}${i.name}${addons} x${i.qty}</div>`;
    }).join('');

    const canModify = o.status === 'pending' || o.status === 'modified';
    const modifyBtn = canModify
      ? `<button class="btn-modify-order" data-order-id="${o.id}" style="margin-top:8px; background:#dc3545; padding:6px 10px; font-size:0.9em;">🔄 退回購物車重新修改</button>`
      : '';

    return `
      <div style="background:${st.bg}; border-left:5px solid ${st.color}; border-radius:8px; padding:12px; margin-bottom:12px;">
        <div style="display:flex; justify-content:space-between; font-weight:bold; color:${st.color}; margin-bottom:6px;">
          <span>${st.text}</span>
          <span>${o.storeId}</span>
        </div>
        <div style="font-size:0.9em; color:#555; margin-bottom:6px;">取餐時間：${o.pickupTime || '-'}</div>
        <div style="font-size:0.95em; color:#333; line-height:1.5;">${itemsHtml}</div>
        ${o.couponUsed ? `<div style="font-size:0.85em; color:#d35400; margin-top:4px;">🎟️ 使用優惠：${o.couponUsed.title}</div>` : ''}
        <div style="text-align:right; font-weight:bold; color:#d35400; margin-top:6px;">總計：$${o.totalAmount || 0}</div>
        ${modifyBtn}
      </div>
    `;
  }).join('');
}

document.getElementById('orders-list')?.addEventListener('click', async (e) => {
  const btn = e.target.closest('.btn-modify-order');
  if (!btn) return;
  const orderId = btn.dataset.orderId;
  if (!confirm("確定要取消此筆待製作訂單，並將餐點退回購物車重新修改嗎？")) return;

  btn.disabled = true;
  try {
    const orderRef = doc(db, "orders", orderId);
    const snap = await getDoc(orderRef);
    if (!snap.exists()) return;
    const order = snap.data();

    if (order.status !== 'pending' && order.status !== 'modified') {
      return alert("廚房已開始製作或已完成，無法線上修改！");
    }

    cart = (order.items || []).map(i => ({
      cartKey: i.cartKey || `${i.id}__${i.addonsText || ''}`,
      id: i.id,
      category: i.category || '未分類',
      name: i.name,
      basePrice: i.basePrice || i.unitPrice,
      unitPrice: i.unitPrice,
      addonsText: i.addonsText || '',
      qty: i.qty
    }));

    if (order.couponUsed?.id && activeMemberId) {
      await updateDoc(doc(db, "users", activeMemberId, "coupons", order.couponUsed.id), {
        isUsed: false
      });
      selectedCouponId = order.couponUsed.id;
    }

    await deleteDoc(orderRef);
    renderCart();
    document.getElementById('orders-modal')?.classList.add('hidden');
    document.getElementById('cart-modal')?.classList.remove('hidden');
    alert("已將餐點與優惠券退回購物車，修改完成後請重新送出結帳！");
  } catch (err) {
    console.error("退單修改失敗", err);
    alert("操作失敗，請稍後再試。");
    btn.disabled = false;
  }
});

document.getElementById('btn-my-orders')?.addEventListener('click', () => {
  document.getElementById('orders-modal')?.classList.remove('hidden');
});
document.getElementById('btn-close-orders')?.addEventListener('click', () => {
  document.getElementById('orders-modal')?.classList.add('hidden');
});
document.getElementById('btn-dismiss-pickup-alert')?.addEventListener('click', () => {
  document.getElementById('pickup-alert-overlay')?.classList.add('hidden');
});