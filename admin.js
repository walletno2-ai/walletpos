import { initializeApp, deleteApp } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-app.js";
import {
  getAuth, signInWithPopup, GoogleAuthProvider,
  signInWithEmailAndPassword, createUserWithEmailAndPassword,
  onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.7.0/firebase-auth.js";
import {
  getFirestore, doc, getDoc, getDocs, collection, setDoc, updateDoc, deleteDoc,
  addDoc, onSnapshot, query, where, writeBatch, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.7.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyDjz0VUwlzRaxchvxVz-uWmOcCbEWUlKho",
  authDomain: "wallet-2026pos.firebaseapp.com",
  projectId: "wallet-2026pos"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const provider = new GoogleAuthProvider();

const SHOP_EMAIL_DOMAIN = "@shop.local";
const dayNames = ["日", "一", "二", "三", "四", "五", "六"];

// ==========================================
// 全域狀態與預設資料
// ==========================================
let currentStoreId = null;
let currentIsSuperAdmin = false;
let currentAdminData = { name: '', role: 'manager', allowedStores: [] };
let unsubscribeMenu = null;
let unsubscribeTimeslots = null;
let unsubscribeCalendar = null;

let currentMenuMap = {};
let currentStoreOrders = [];
let currentViewDate = new Date();
let monthlySettings = {};
let selectedDateStr = "";
let allMembersList = [];
let allBranchesCache = [];

// 叫貨與報帳快取
let supplyStores = {};
let allProducts = [];
let schedules = {};
let priceHistory = [];
let supplyOrders = [];
let supplyCart = {};
let dailyReportsList = [];

const timeSlotsList = [];
for (let h = 0; h <= 23; h++) {
  timeSlotsList.push(`${String(h).padStart(2, '0')}:00`);
  timeSlotsList.push(`${String(h).padStart(2, '0')}:30`);
}

let marketingConfig = {
  levels: [
    { name: "偶爾路過的蛋餅人", threshold: 0, couponTitle: "", couponType: "discount", couponValue: "0", minSpend: 0, validDays: 30 },
    { name: "奶茶微糖戰士", threshold: 800, couponTitle: "升級禮 20 元折價券", couponType: "discount", couponValue: "20", minSpend: 100, validDays: 30 },
    { name: "肥貓糾察隊", threshold: 1800, couponTitle: "升級禮大冰奶兌換券", couponType: "item", couponValue: "大冰奶一杯", minSpend: 100, validDays: 30 },
    { name: "大冰奶特級大師", threshold: 2500, couponTitle: "大師升級 50 元折價券", couponType: "discount", couponValue: "50", minSpend: 150, validDays: 30 }
  ],
  achievements: [
    { icon: "👶", name: "早餐初心", threshold: 0 },
    { icon: "🍳", name: "蛋餅愛好者", threshold: 500 },
    { icon: "🥪", name: "吐司邊守護者", threshold: 1000 },
    { icon: "🥛", name: "大冰奶信徒", threshold: 1500 },
    { icon: "🥓", name: "培根起司控", threshold: 2000 },
    { icon: "👑", name: "早起鳥神人", threshold: 3000 },
    { icon: "☕", name: "咖啡因重度患者", threshold: 3500 },
    { icon: "🍟", name: "早晨也要吃炸物", threshold: 4000 },
    { icon: "🥛", name: "腸胃清道夫認證", threshold: 4500 },
    { icon: "🥐", name: "可頌酥皮鑑定師", threshold: 5000 },
    { icon: "🥞", name: "甜鹹雙修大師", threshold: 5500 },
    { icon: "🌅", name: "跟老闆同時開門", threshold: 6500 },
    { icon: "🐱", name: "肥貓糾察隊隊長", threshold: 7000 },
    { icon: "🔥", name: "煎台靈魂伴侶", threshold: 7500 },
    { icon: "🏃", name: "打卡前五分鐘衝刺王", threshold: 8000 },
    { icon: "🧀", name: "萬物皆可加起司", threshold: 8500 },
    { icon: "🥢", name: "醬油膏藝術家", threshold: 9000 },
    { icon: "⭐", name: "早餐店隱藏股東", threshold: 9500 },
    { icon: "💰", name: "萬元早餐俱樂部", threshold: 10000 },
    { icon: "🛵", name: "免下車秒取達人", threshold: 10500 },
    { icon: "🍳", name: "半熟蛋爆漿精算師", threshold: 11000 },
    { icon: "🥤", name: "冰塊甜度控制狂", threshold: 11500 },
    { icon: "🌞", name: "晨間正能量大使", threshold: 12000 },
    { icon: "🏅", name: "全菜單制霸挑戰者", threshold: 12500 },
    { icon: "🦖", name: "暴龍級早午餐胃", threshold: 13000 },
    { icon: "⏰", name: "鬧鐘響一聲就起床", threshold: 13500 },
    { icon: "🎯", name: "閉著眼都會點餐", threshold: 14000 },
    { icon: "🎖️", name: "阿姨都叫我帥哥美女", threshold: 14500 },
    { icon: "🚀", name: "早餐宇宙領航員", threshold: 15000 },
    { icon: "🛸", name: "外星人也想吃這家", threshold: 15500 },
    { icon: "🧙", name: "醬料調配大法師", threshold: 16000 },
    { icon: "🦁", name: "晨間草原之王", threshold: 16500 },
    { icon: "🏆", name: "年度全勤吃貨王", threshold: 17000 },
    { icon: "💎", name: "鑽石級大冰奶教主", threshold: 17500 },
    { icon: "🐉", name: "傳說中的晨間神龍", threshold: 18000 },
    { icon: "🎰", name: "今天吃什麼不用想", threshold: 18500 },
    { icon: "🏰", name: "早餐王國榮譽公爵", threshold: 19000 },
    { icon: "🎉", name: "只差一步就登頂", threshold: 19500 },
    { icon: "🛸", name: "兩萬傳奇・早餐店榮譽董事", threshold: 20000 }
  ],
  monthlyCoupons: {},
  birthdayCoupon: { enabled: false, title: "壽星專屬生日禮", type: "discount", value: "30", minSpend: 100 }
};

function getMemberLevelName(spent = 0) {
  const levels = [...(marketingConfig.levels || [])].sort((a, b) => (a.threshold || 0) - (b.threshold || 0));
  if (levels.length === 0) return "一般會員";
  let levelName = levels[0].name;
  for (const lv of levels) {
    if (spent >= (lv.threshold || 0)) levelName = lv.name;
  }
  return levelName;
}

function formatAccountToEmail(account) {
  const clean = account.trim().toLowerCase();
  return clean.includes('@') ? clean : `${clean}${SHOP_EMAIL_DOMAIN}`;
}

const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, m => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[m]));

// ==========================================
// 1. 主分頁切換邏輯
// ==========================================
function switchTab(targetId) {
  document.querySelectorAll('.tab-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.target === targetId);
  });
  document.querySelectorAll('.tab-pane').forEach(p => {
    p.classList.toggle('active', p.id === targetId);
  });
}

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', (e) => {
    switchTab(e.currentTarget.dataset.target);
  });
});

// ==========================================
// 2. 登入認證與兩類權限分流
// ==========================================
document.getElementById('btn-google-login').addEventListener('click', () => {
  signInWithPopup(auth, provider).catch(err => {
    console.error("Google 登入失敗", err);
    alert("Google 登入失敗：" + err.message);
  });
});

async function handlePasswordLogin() {
  const account = document.getElementById('login-account').value.trim();
  const password = document.getElementById('login-password').value;
  if (!account || !password) return alert("請輸入帳號與密碼！");
  try {
    await signInWithEmailAndPassword(auth, formatAccountToEmail(account), password);
  } catch (err) {
    console.error("帳密登入失敗", err);
    alert("帳號或密碼錯誤，請重新確認！");
  }
}

document.getElementById('btn-password-login').addEventListener('click', handlePasswordLogin);
document.getElementById('login-password').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') handlePasswordLogin();
});
document.getElementById('btn-logout').addEventListener('click', () => signOut(auth));

onAuthStateChanged(auth, async (user) => {
  const loginSection = document.getElementById('login-section');
  const adminDashboard = document.getElementById('admin-dashboard');

  if (user) {
    try {
      const adminSnap = await getDoc(doc(db, "admins", user.uid));
      if (!adminSnap.exists()) {
        alert(`權限不足：非管理員帳號！(您的 UID: ${user.uid})`);
        await signOut(auth);
        return;
      }

      const adminData = adminSnap.data();
      const adminRole = adminData.role || 'manager';
      currentIsSuperAdmin = adminRole === 'super_admin';
      currentAdminData = {
        name: adminData.name || (currentIsSuperAdmin ? '老闆' : '店長'),
        role: adminRole,
        allowedStores: adminData.allowedStores || []
      };

      const marketingTabBtn = document.getElementById('tab-btn-marketing');
      const systemTabBtn = document.getElementById('tab-btn-system');
      const welcomeMsg = document.getElementById('welcome-msg');

      await loadMarketingConfig();

      if (currentIsSuperAdmin) {
        marketingTabBtn.classList.remove('hidden');
        systemTabBtn.classList.remove('hidden');
        welcomeMsg.innerText = `歡迎，${currentAdminData.name}（👑 總部老闆）`;

        loginSection.classList.add('hidden');
        adminDashboard.classList.remove('hidden');

        await refreshBossStoreSelect(currentAdminData.allowedStores);
        await loadSystemManagementData();
      } else {
        marketingTabBtn.classList.add('hidden');
        systemTabBtn.classList.add('hidden');
        switchTab('pane-menu');
        welcomeMsg.innerText = `歡迎，${currentAdminData.name}（🧑‍💼 分店店長）`;

        if (currentAdminData.allowedStores.length === 0) {
          alert("登入失敗：您尚未被指派任何門市權限！");
          await signOut(auth);
          return;
        }

        loginSection.classList.add('hidden');
        adminDashboard.classList.remove('hidden');

        const branchList = [];
        for (const sid of currentAdminData.allowedStores) {
          const bSnap = await getDoc(doc(db, "branches", sid));
          const bName = bSnap.exists() ? (bSnap.data().info?.name || sid) : sid;
          branchList.push({ id: sid, name: bName });
        }
        renderStoreDropdown(branchList);
      }

      loadAllMembers();
      await loadSupplyData();
      await loadDailyReports();
    } catch (err) {
      console.error("驗證管理員權限失敗", err);
      alert("驗證權限失敗，請確認 Firestore 規則設定。");
      await signOut(auth);
    }
  } else {
    cleanupListeners();
    currentIsSuperAdmin = false;
    currentStoreId = null;
    currentAdminData = { name: '', role: 'manager', allowedStores: [] };
    loginSection.classList.remove('hidden');
    adminDashboard.classList.add('hidden');
  }
});

function cleanupListeners() {
  if (unsubscribeMenu) { unsubscribeMenu(); unsubscribeMenu = null; }
  if (unsubscribeTimeslots) { unsubscribeTimeslots(); unsubscribeTimeslots = null; }
  if (unsubscribeCalendar) { unsubscribeCalendar(); unsubscribeCalendar = null; }
}

function renderStoreDropdown(branchList) {
  const select = document.getElementById('store-select');
  const prevVal = currentStoreId;
  select.innerHTML = '';

  branchList.forEach(b => {
    const opt = document.createElement('option');
    opt.value = b.id;
    opt.innerText = b.name && b.name !== b.id ? `${b.name} (${b.id})` : b.id;
    select.appendChild(opt);
  });

  if (branchList.length > 0) {
    currentStoreId = branchList.some(b => b.id === prevVal) ? prevVal : branchList[0].id;
    select.value = currentStoreId;
    loadStoreData(currentStoreId);
  }
}

async function refreshBossStoreSelect(fallbackStores = []) {
  const snap = await getDocs(collection(db, "branches"));
  allBranchesCache = [];
  snap.forEach(d => {
    const data = d.data();
    allBranchesCache.push({
      id: d.id,
      name: data.info?.name || d.id,
      isActive: data.info?.isActive !== false
    });
  });

  if (allBranchesCache.length > 0) renderStoreDropdown(allBranchesCache);
  else if (fallbackStores.length > 0) renderStoreDropdown(fallbackStores.map(id => ({ id, name: id })));
}

document.getElementById('store-select').addEventListener('change', (e) => {
  currentStoreId = e.target.value;
  loadStoreData(currentStoreId);
});

function loadStoreData(storeId) {
  if (!storeId) return;
  loadMenuData(storeId);
  loadTimeslotsData(storeId);
  loadCalendarData(storeId);
  loadStoreOrders(storeId);
}

// ==========================================
// 3. 頁籤 1：菜單管理
// ==========================================
function loadMenuData(storeId) {
  if (unsubscribeMenu) unsubscribeMenu();
  const menuRef = collection(db, "branches", storeId, "menu");

  unsubscribeMenu = onSnapshot(menuRef, (snapshot) => {
    const menuList = document.getElementById('menu-list');
    menuList.innerHTML = '';
    currentMenuMap = {};

    if (snapshot.empty) {
      menuList.innerHTML = '<p style="color: #666; text-align: center;">目前尚未建立任何餐點，請點擊「+ 新增餐點」或使用 Excel 匯入。</p>';
      return;
    }

    const menuByCategory = {};
    snapshot.forEach(docSnap => {
      const item = { id: docSnap.id, ...docSnap.data() };
      currentMenuMap[item.id] = item;
      const cat = item.category || '未分類';
      if (!menuByCategory[cat]) menuByCategory[cat] = [];
      menuByCategory[cat].push(item);
    });

    for (const category of Object.keys(menuByCategory)) {
      const titleDiv = document.createElement('div');
      titleDiv.className = 'category-title';
      titleDiv.innerText = category;
      menuList.appendChild(titleDiv);

      menuByCategory[category].forEach(item => {
        const metaParts = [];
        if (item.tags) metaParts.push(`🏷️ ${item.tags}`);
        if (item.addons) metaParts.push(`➕ ${item.addons} (+$${item.addons_price || 0})`);
        if (item.default_notes) metaParts.push(`📝 ${item.default_notes}`);

        const div = document.createElement('div');
        div.className = 'menu-item';
        div.innerHTML = `
          <div>
            <div class="${item.isAvailable ? '' : 'sold-out'}">
              <strong>${item.name}</strong> - $${item.price}
            </div>
            ${metaParts.length > 0 ? `<div class="menu-meta">${metaParts.join(' ｜ ')}</div>` : ''}
          </div>
          <div class="menu-actions">
            <button class="btn-warning btn-edit-item" data-id="${item.id}">修改</button>
            <button class="${item.isAvailable ? 'btn-secondary' : 'btn-success'} btn-toggle-item" data-id="${item.id}" data-status="${item.isAvailable}">
              ${item.isAvailable ? '設為售完' : '重新上架'}
            </button>
          </div>
        `;
        menuList.appendChild(div);
      });
    }
  });
}

function exportCurrentMenu(format = 'xlsx') {
  if (!currentStoreId) return alert("請先選擇門市");
  const items = Object.values(currentMenuMap);
  if (items.length === 0) return alert("目前此門市沒有任何餐點可供匯出！");

  items.sort((a, b) => {
    const catCmp = (a.category || '未分類').localeCompare(b.category || '未分類', 'zh-TW');
    if (catCmp !== 0) return catCmp;
    return (a.name || '').localeCompare(b.name || '', 'zh-TW');
  });

  const rows = items.map(item => ({
    name: item.name || '',
    price: Number(item.price) || 0,
    category: item.category || '未分類',
    tags: item.tags || '',
    addons: item.addons || '',
    addons_price: Number(item.addons_price) || 0,
    default_notes: item.default_notes || '',
    status: item.isAvailable !== false ? '上架' : '售完'
  }));

  const worksheet = window.XLSX.utils.json_to_sheet(rows, {
    header: ['name', 'price', 'category', 'tags', 'addons', 'addons_price', 'default_notes', 'status']
  });
  const workbook = window.XLSX.utils.book_new();
  window.XLSX.utils.book_append_sheet(workbook, worksheet, '菜單');

  const todayStr = new Date().toLocaleDateString('en-CA');
  const safeStoreName = currentStoreId.replace(/[\\/:*?"<>|]/g, '_');
  if (format === 'csv') window.XLSX.writeFile(workbook, `${safeStoreName}_菜單_${todayStr}.csv`, { bookType: 'csv' });
  else window.XLSX.writeFile(workbook, `${safeStoreName}_菜單_${todayStr}.xlsx`, { bookType: 'xlsx' });
}

document.getElementById('btn-export-xlsx').addEventListener('click', () => exportCurrentMenu('xlsx'));
document.getElementById('btn-export-csv').addEventListener('click', () => exportCurrentMenu('csv'));

document.getElementById('menu-list').addEventListener('click', async (e) => {
  const editBtn = e.target.closest('.btn-edit-item');
  if (editBtn) return openMenuModal(editBtn.dataset.id);

  const toggleBtn = e.target.closest('.btn-toggle-item');
  if (toggleBtn && currentStoreId) {
    const itemId = toggleBtn.dataset.id;
    const currentStatus = toggleBtn.dataset.status === 'true';
    try {
      await updateDoc(doc(db, "branches", currentStoreId, "menu", itemId), { isAvailable: !currentStatus });
    } catch (err) {
      alert("切換失敗，請確認權限。");
    }
  }
});

function openMenuModal(itemId = null) {
  const modal = document.getElementById('menu-form-modal');
  const titleEl = document.getElementById('menu-modal-title');
  if (itemId && currentMenuMap[itemId]) {
    const item = currentMenuMap[itemId];
    titleEl.innerText = '修改餐點';
    document.getElementById('menu-modal-id').value = itemId;
    document.getElementById('menu-modal-name').value = item.name || '';
    document.getElementById('menu-modal-price').value = item.price ?? '';
    document.getElementById('menu-modal-category').value = item.category || '未分類';
    document.getElementById('menu-modal-tags').value = item.tags || '';
    document.getElementById('menu-modal-addons').value = item.addons || '';
    document.getElementById('menu-modal-addons-price').value = item.addons_price || 0;
    document.getElementById('menu-modal-notes').value = item.default_notes || '';
  } else {
    titleEl.innerText = '新增餐點';
    document.getElementById('menu-modal-id').value = '';
    document.getElementById('menu-modal-name').value = '';
    document.getElementById('menu-modal-price').value = '';
    document.getElementById('menu-modal-category').value = '未分類';
    document.getElementById('menu-modal-tags').value = '';
    document.getElementById('menu-modal-addons').value = '';
    document.getElementById('menu-modal-addons-price').value = 0;
    document.getElementById('menu-modal-notes').value = '';
  }
  modal.classList.remove('hidden');
}

document.getElementById('btn-open-add-menu').addEventListener('click', () => openMenuModal(null));
document.getElementById('btn-cancel-menu-modal').addEventListener('click', () => document.getElementById('menu-form-modal').classList.add('hidden'));

document.getElementById('btn-save-menu-item').addEventListener('click', async () => {
  if (!currentStoreId) return alert("請先選擇門市");
  const itemId = document.getElementById('menu-modal-id').value;
  const name = document.getElementById('menu-modal-name').value.trim();
  const price = parseInt(document.getElementById('menu-modal-price').value, 10);
  const category = document.getElementById('menu-modal-category').value.trim() || '未分類';
  const tags = document.getElementById('menu-modal-tags').value.trim();
  const addons = document.getElementById('menu-modal-addons').value.trim();
  const addons_price = parseInt(document.getElementById('menu-modal-addons-price').value, 10) || 0;
  const default_notes = document.getElementById('menu-modal-notes').value.trim();
  if (!name) return alert("請填寫餐點名稱");
  if (isNaN(price)) return alert("請填寫正確的數字價格");

  const btn = document.getElementById('btn-save-menu-item');
  btn.disabled = true;
  try {
    const payload = { name, price, category, tags, addons, addons_price, default_notes };
    if (itemId) await updateDoc(doc(db, "branches", currentStoreId, "menu", itemId), payload);
    else await addDoc(collection(db, "branches", currentStoreId, "menu"), { ...payload, isAvailable: true });
    document.getElementById('menu-form-modal').classList.add('hidden');
  } catch (err) {
    alert("儲存失敗，請確認網路與權限。");
  } finally {
    btn.disabled = false;
  }
});

document.getElementById('btn-import').addEventListener('click', () => {
  if (!currentStoreId) return alert("請先選擇門市");
  const fileInput = document.getElementById('file-import');
  const file = fileInput.files[0];
  if (!file) return alert("請先選擇要匯入的檔案 (.xlsx 或 .csv)");

  const btn = document.getElementById('btn-import');
  btn.innerText = "匯入中..."; btn.disabled = true;

  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      const workbook = window.XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
      const jsonMenu = window.XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]);
      if (jsonMenu.length === 0) return alert("檔案內容為空，請確認格式！");
      if (!confirm(`偵測到 ${jsonMenu.length} 筆餐點。確定要匯入到門市「${currentStoreId}」嗎？`)) return;

      const menuRef = collection(db, "branches", currentStoreId, "menu");
      let successCount = 0;
      for (const item of jsonMenu) {
        const name = item['name'] ? String(item['name']).trim() : '';
        const price = parseInt(item['price'], 10);
        if (name && !isNaN(price)) {
          await addDoc(menuRef, {
            name, price,
            category: item['category'] ? String(item['category']).trim() : '未分類',
            tags: item['tags'] ? String(item['tags']).trim() : '',
            addons: item['addons'] ? String(item['addons']).trim() : '',
            addons_price: parseInt(item['addons_price'], 10) || 0,
            default_notes: item['default_notes'] ? String(item['default_notes']).trim() : '',
            isAvailable: item['status'] !== '售完'
          });
          successCount++;
        }
      }
      alert(`匯入成功！共新增 ${successCount} 筆餐點。`);
      fileInput.value = '';
    } catch (err) {
      alert("匯入失敗，請確認檔案格式是否正確。");
    } finally {
      btn.innerText = "執行匯入"; btn.disabled = false;
    }
  };
  reader.readAsArrayBuffer(file);
});

// ==========================================
// 4. 頁籤 2：時段與產能設定
// ==========================================
function loadTimeslotsData(storeId) {
  if (unsubscribeTimeslots) unsubscribeTimeslots();
  unsubscribeTimeslots = onSnapshot(doc(db, "branches", storeId, "settings", "timeslots"), (snap) => {
    const data = snap.exists() ? snap.data() : { weekday: {}, holiday: {} };
    document.getElementById('toggle-holiday-preorder-only').checked = data.holidayPreorderOnly !== false;
    document.getElementById('toggle-prorate-capacity').checked = data.prorateCapacity !== false;
    document.getElementById('input-min-prep-mins').value = data.minPrepMinutes !== undefined ? data.minPrepMinutes : 5;
    renderSlotInputs('weekday-slots-container', 'weekday', data.weekday || {});
    renderSlotInputs('holiday-slots-container', 'holiday', data.holiday || {});
  });
}

function renderSlotInputs(containerId, mode, savedValues) {
  const container = document.getElementById(containerId);
  container.innerHTML = '';
  timeSlotsList.forEach(time => {
    const val = savedValues[time] !== undefined ? savedValues[time] : 5;
    const div = document.createElement('div');
    div.className = 'slot-item';
    div.innerHTML = `<span style="font-weight: bold;">${time}</span><input type="number" min="0" class="slot-input" data-mode="${mode}" data-time="${time}" value="${val}">`;
    container.appendChild(div);
  });
}

document.getElementById('btn-save-timeslots').addEventListener('click', async () => {
  if (!currentStoreId) return alert("請先選擇門市");
  const btn = document.getElementById('btn-save-timeslots');
  btn.disabled = true;
  const weekday = {}, holiday = {};
  document.querySelectorAll('.slot-input').forEach(input => {
    const val = Math.max(0, parseInt(input.value, 10) || 0);
    if (input.dataset.mode === 'weekday') weekday[input.dataset.time] = val;
    else holiday[input.dataset.time] = val;
  });
  try {
    await setDoc(doc(db, "branches", currentStoreId, "settings", "timeslots"), {
      weekday, holiday,
      holidayPreorderOnly: document.getElementById('toggle-holiday-preorder-only').checked,
      prorateCapacity: document.getElementById('toggle-prorate-capacity').checked,
      minPrepMinutes: Math.max(0, Math.min(29, parseInt(document.getElementById('input-min-prep-mins').value, 10) || 0))
    });
    alert("💾 時段產能與營運規則已儲存！");
  } catch (err) {
    alert("儲存失敗，請確認權限。");
  } finally {
    btn.disabled = false;
  }
});

// ==========================================
// 5. 頁籤 3：營業行事曆
// ==========================================
function loadCalendarData(storeId = currentStoreId) {
  if (!storeId) return;
  if (unsubscribeCalendar) unsubscribeCalendar();
  const yearMonth = `${currentViewDate.getFullYear()}-${String(currentViewDate.getMonth() + 1).padStart(2, '0')}`;
  unsubscribeCalendar = onSnapshot(doc(db, "branches", storeId, "calendar", yearMonth), (docSnap) => {
    monthlySettings = docSnap.exists() ? docSnap.data() : {};
    renderCalendarGrid();
  });
}

function renderCalendarGrid() {
  const year = currentViewDate.getFullYear(), month = currentViewDate.getMonth();
  document.getElementById('calendar-month-label').innerText = `${year} 年 ${month + 1} 月`;
  const grid = document.getElementById('calendar-grid');
  grid.innerHTML = '';
  ['日', '一', '二', '三', '四', '五', '六'].forEach(d => {
    const div = document.createElement('div'); div.className = 'day-name'; div.innerText = d; grid.appendChild(div);
  });
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  for (let i = 0; i < firstDay; i++) {
    const div = document.createElement('div'); div.className = 'calendar-day other-month'; grid.appendChild(div);
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const dayOfWeek = new Date(year, month, day).getDay();
    const defaultMode = (dayOfWeek === 0 || dayOfWeek === 6) ? 'holiday' : 'weekday';
    const dayData = monthlySettings[dateStr] || { isOpen: true, mode: defaultMode };
    let statusHtml = `<span class="day-status status-closed">店休</span>`;
    if (dayData.isOpen) {
      statusHtml = dayData.mode === 'holiday'
        ? `<span class="day-status status-holiday">假日營業</span>`
        : `<span class="day-status status-open">平日營業</span>`;
    }
    const div = document.createElement('div');
    div.className = 'calendar-day';
    div.innerHTML = `<div class="day-number">${day}</div>${statusHtml}`;
    div.addEventListener('click', () => openDaySettingModal(dateStr, dayData));
    grid.appendChild(div);
  }
}

document.getElementById('btn-prev-month').addEventListener('click', () => { currentViewDate.setMonth(currentViewDate.getMonth() - 1); loadCalendarData(); });
document.getElementById('btn-next-month').addEventListener('click', () => { currentViewDate.setMonth(currentViewDate.getMonth() + 1); loadCalendarData(); });

function openDaySettingModal(dateStr, dayData) {
  selectedDateStr = dateStr;
  document.getElementById('modal-date-title').innerText = `設定 ${dateStr}`;
  const isOpenCheckbox = document.getElementById('modal-is-open');
  isOpenCheckbox.checked = dayData.isOpen;
  document.getElementById('modal-mode').value = dayData.mode || 'weekday';
  document.getElementById('modal-mode-section').style.display = dayData.isOpen ? 'block' : 'none';
  document.getElementById('day-setting-modal').classList.remove('hidden');
}

document.getElementById('modal-is-open').addEventListener('change', (e) => {
  document.getElementById('modal-mode-section').style.display = e.target.checked ? 'block' : 'none';
});
document.getElementById('btn-modal-cancel').addEventListener('click', () => document.getElementById('day-setting-modal').classList.add('hidden'));
document.getElementById('btn-modal-save').addEventListener('click', async () => {
  if (!currentStoreId || !selectedDateStr) return;
  try {
    await setDoc(doc(db, "branches", currentStoreId, "calendar", selectedDateStr.substring(0, 7)), {
      [selectedDateStr]: { isOpen: document.getElementById('modal-is-open').checked, mode: document.getElementById('modal-mode').value }
    }, { merge: true });
    document.getElementById('day-setting-modal').classList.add('hidden');
  } catch (err) {
    alert("儲存失敗，請確認權限。");
  }
});

// ==========================================
// 6. 頁籤 4：訂單查詢
// ==========================================
async function loadStoreOrders(storeId) {
  if (!storeId) return;
  const listContainer = document.getElementById('admin-orders-list');
  listContainer.innerHTML = '<p style="color: #999; text-align: center;">訂單資料載入中...</p>';
  try {
    const snapshot = await getDocs(query(collection(db, "orders"), where("storeId", "==", storeId)));
    currentStoreOrders = [];
    snapshot.forEach(docSnap => currentStoreOrders.push({ id: docSnap.id, ...docSnap.data() }));
    currentStoreOrders.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
    renderAdminOrdersList();
  } catch (err) {
    listContainer.innerHTML = '<p style="color: red; text-align: center;">讀取訂單失敗，請確認網路與權限。</p>';
  }
}

function renderAdminOrdersList() {
  const listContainer = document.getElementById('admin-orders-list');
  const keyword = (document.getElementById('order-filter-keyword').value || '').trim().toLowerCase();
  const statusFilter = document.getElementById('order-filter-status').value;

  const filtered = currentStoreOrders.filter(o => {
    if (statusFilter !== 'all' && o.status !== statusFilter) return false;
    if (keyword) return (o.customerName || '').toLowerCase().includes(keyword) || (o.phone || '').includes(keyword);
    return true;
  }).slice(0, 80);

  if (filtered.length === 0) {
    listContainer.innerHTML = '<p style="color: #999; text-align: center; padding: 20px;">查無符合條件的訂單</p>';
    return;
  }

  const statusMap = {
    pending:  { text: '🕒 準備中', bg: '#fff3cd', color: '#856404' },
    modified: { text: '⚠️ 已修改', bg: '#ffeeba', color: '#856404' },
    ready:    { text: '✅ 待取餐', bg: '#d4edda', color: '#155724' },
    finished: { text: '🏁 已結案', bg: '#e2e3e5', color: '#383d41' }
  };

  listContainer.innerHTML = filtered.map(order => {
    const st = statusMap[order.status] || { text: order.status || '-', bg: '#eee', color: '#333' };
    const itemsHtml = (order.items || []).map(i => `<div>• ${i.category ? `[${i.category}] ` : ''}${i.name}${i.addonsText ? ` (+${i.addonsText})` : ''} <strong>x${i.qty}</strong></div>`).join('');
    const couponHtml = (order.couponTitle || order.couponUsed?.title)
      ? `<div style="color: #28a745; font-size: 0.9em; margin-top: 6px;">🎟️ 使用優惠券：${order.couponTitle || order.couponUsed.title}</div>` : '';
    return `
      <div style="border: 1px solid #dee2e6; border-radius: 8px; padding: 14px; margin-bottom: 12px; background: #fafafa;">
        <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px dashed #ddd; padding-bottom: 8px; margin-bottom: 8px; flex-wrap: wrap; gap: 8px;">
          <strong style="color: #d9534f; font-size: 1.05em;">取餐：${order.pickupTime || '-'}</strong>
          <span style="background: ${st.bg}; color: ${st.color}; padding: 3px 10px; border-radius: 12px; font-size: 0.85em; font-weight: bold;">${st.text}</span>
        </div>
        <div style="font-size: 0.92em; color: #333; margin-bottom: 8px;"><strong>客人：</strong>${order.customerName || '顧客'} ｜ <strong>電話：</strong>${order.phone || '未填寫'}</div>
        <div style="background: white; padding: 10px; border-radius: 6px; border: 1px solid #eee; line-height: 1.6; font-size: 0.92em;">${itemsHtml}${couponHtml}</div>
        <div style="text-align: right; font-weight: bold; color: #d9534f; font-size: 1.1em; margin-top: 8px;">實付總計：$${order.totalAmount || 0}</div>
      </div>`;
  }).join('');
}

document.getElementById('btn-reload-orders').addEventListener('click', () => loadStoreOrders(currentStoreId));
document.getElementById('order-filter-keyword').addEventListener('input', renderAdminOrdersList);
document.getElementById('order-filter-status').addEventListener('change', renderAdminOrdersList);

// ==========================================
// 7. 頁籤 5：會員管理
// ==========================================
async function loadAllMembers() {
  const container = document.getElementById('members-list');
  if (!container) return;
  container.innerHTML = '<p style="color: #999; text-align: center;">會員資料載入中...</p>';
  try {
    const snap = await getDocs(collection(db, "users"));
    allMembersList = [];
    snap.forEach(docSnap => allMembersList.push({ uid: docSnap.id, ...docSnap.data() }));
    allMembersList.sort((a, b) => (b.totalSpent || 0) - (a.totalSpent || 0));
    renderMembersList();
  } catch (err) {
    container.innerHTML = '<p style="color: red; text-align: center;">載入失敗，請確認 Firestore 規則已允許 Admin 讀取 users 集合。</p>';
  }
}

function renderMembersList() {
  const container = document.getElementById('members-list');
  const keyword = (document.getElementById('member-filter-input')?.value || '').trim().toLowerCase();
  const statusFilter = document.getElementById('member-filter-status')?.value || 'all';
  const filtered = allMembersList.filter(m => {
    const isBlack = m.isBlacklisted === true;
    if (statusFilter === 'normal' && isBlack) return false;
    if (statusFilter === 'blacklisted' && !isBlack) return false;
    if (keyword) return (m.name || '').toLowerCase().includes(keyword) || (m.phone || '').includes(keyword);
    return true;
  });
  if (filtered.length === 0) { container.innerHTML = '<p style="color: #999; text-align: center; padding: 20px;">查無符合條件的會員</p>'; return; }
  container.innerHTML = filtered.map(m => {
    const isBlack = m.isBlacklisted === true;
    const badge = isBlack
      ? '<span style="background:#dc3545; color:white; padding:2px 8px; border-radius:10px; font-size:0.8em; font-weight:bold;">🚫 黑名單</span>'
      : '<span style="background:#d4edda; color:#155724; padding:2px 8px; border-radius:10px; font-size:0.8em; font-weight:bold;">正常</span>';
    return `
      <div class="member-row" data-uid="${m.uid}" style="display: flex; justify-content: space-between; align-items: center; padding: 12px 14px; border: 1px solid ${isBlack ? '#f5c6cb' : '#e9ecef'}; background: ${isBlack ? '#fff5f5' : '#fff'}; border-radius: 8px; margin-bottom: 10px; cursor: pointer; flex-wrap: wrap; gap: 10px;">
        <div>
          <div style="font-weight: bold; font-size: 1.05em; margin-bottom: 4px;">${m.name || '未命名會員'} ${badge}</div>
          <div style="font-size: 0.9em; color: #666;">📞 ${m.phone || '尚未綁定手機'} ｜ 👑 ${getMemberLevelName(m.totalSpent)}</div>
        </div>
        <div style="text-align: right;">
          <div style="font-weight: bold; color: #e67e22; font-size: 1.05em;">累積 $${m.totalSpent || 0}</div>
          <div style="font-size: 0.85em; color: #007bff; margin-top: 2px;">點擊查看詳情 ➔</div>
        </div>
      </div>`;
  }).join('');
}

async function openMemberDetailModal(uid) {
  let member = allMembersList.find(m => m.uid === uid);
  if (!member) {
    const snap = await getDoc(doc(db, "users", uid));
    if (!snap.exists()) return alert("找不到該會員資料！");
    member = { uid: snap.id, ...snap.data() };
  }
  renderMemberModalContent(member);
  document.getElementById('member-detail-modal').classList.remove('hidden');

  const ordersContainer = document.getElementById('md-orders-list');
  ordersContainer.innerHTML = '<p style="color: #999; text-align: center; margin: 10px 0;">訂單載入中...</p>';
  try {
    const ordersSnap = await getDocs(query(collection(db, "orders"), where("uid", "==", uid)));
    const orders = [];
    ordersSnap.forEach(d => orders.push({ id: d.id, ...d.data() }));
    orders.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
    if (orders.length === 0) { ordersContainer.innerHTML = '<p style="color: #999; text-align: center; margin: 10px 0;">尚無購買紀錄</p>'; return; }
    ordersContainer.innerHTML = orders.slice(0, 20).map(o => `
      <div style="border-bottom: 1px dashed #eee; padding: 8px 0; font-size: 0.9em;">
        <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
          <strong style="color: #d9534f;">${o.pickupTime || '-'}</strong>
          <span style="color: #666;">${o.storeId || '-'} ｜ <strong>$${o.totalAmount || 0}</strong></span>
        </div>
        <div style="color: #444;">${(o.items || []).map(i => `${i.name} x${i.qty}`).join('、')}</div>
      </div>`).join('');
  } catch (err) {
    ordersContainer.innerHTML = '<p style="color: red; text-align: center;">無法讀取訂單紀錄</p>';
  }
}

function renderMemberModalContent(member) {
  const isBlack = member.isBlacklisted === true;
  const displayName = member.name || member.phone || '未命名會員';
  document.getElementById('md-name').innerText = displayName;
  document.getElementById('md-phone').innerText = member.phone || '尚未綁定';
  document.getElementById('md-birthmonth').innerText = member.birthMonth ? `${member.birthMonth} 月` : '未設定';
  document.getElementById('md-uid').innerText = member.uid || '-';
  document.getElementById('md-level').innerText = getMemberLevelName(member.totalSpent);
  document.getElementById('md-spent').innerText = `$${member.totalSpent || 0}`;

  const badgeEl = document.getElementById('md-status-badge');
  const boxEl = document.getElementById('md-blacklist-box');
  const descEl = document.getElementById('md-blacklist-desc');
  const btnEl = document.getElementById('btn-md-toggle-blacklist');

  if (isBlack) {
    badgeEl.innerHTML = '<span style="background:#dc3545; color:white; padding:4px 10px; border-radius:12px; font-size:0.85em; font-weight:bold;">🚫 黑名單</span>';
    boxEl.style.backgroundColor = '#fff5f5'; boxEl.style.borderColor = '#f5c6cb';
    descEl.innerText = '此會員目前已被禁止使用線上點餐。';
    btnEl.innerText = '✅ 取消黑名單'; btnEl.className = 'btn-success';
  } else {
    badgeEl.innerHTML = '<span style="background:#d4edda; color:#155724; padding:4px 10px; border-radius:12px; font-size:0.85em; font-weight:bold;">正常會員</span>';
    boxEl.style.backgroundColor = '#f8f9fa'; boxEl.style.borderColor = '#dee2e6';
    descEl.innerText = '此會員目前可正常使用線上點餐。';
    btnEl.innerText = '🚫 設為黑名單'; btnEl.className = 'btn-danger';
  }
  btnEl.onclick = () => toggleMemberBlacklist(member.uid, isBlack, displayName);

  const superAdminBox = document.getElementById('md-super-admin-box');
  if (currentIsSuperAdmin) {
    superAdminBox.classList.remove('hidden');
    document.getElementById('input-md-edit-spent').value = member.totalSpent || 0;
    document.getElementById('btn-md-save-spent').onclick = () => updateMemberTotalSpent(member.uid, displayName);
    document.getElementById('btn-md-delete-member').onclick = () => deleteMemberAccount(member.uid, displayName);
  } else {
    superAdminBox.classList.add('hidden');
  }
}

async function updateMemberTotalSpent(uid, displayName) {
  if (!currentIsSuperAdmin) return alert("權限不足：僅總部最高權限可修改消費金額。");
  const newSpent = parseInt(document.getElementById('input-md-edit-spent').value, 10);
  if (isNaN(newSpent) || newSpent < 0) return alert("請輸入大於或等於 0 的有效數字金額！");
  if (!confirm(`確定要將會員「${displayName}」的累積消費金額更新為 $${newSpent} 嗎？`)) return;
  const btn = document.getElementById('btn-md-save-spent');
  btn.disabled = true;
  try {
    await updateDoc(doc(db, "users", uid), { totalSpent: newSpent, globalPoints: newSpent });
    const target = allMembersList.find(m => m.uid === uid);
    if (target) {
      target.totalSpent = newSpent; target.globalPoints = newSpent;
      allMembersList.sort((a, b) => (b.totalSpent || 0) - (a.totalSpent || 0));
      renderMemberModalContent(target); renderMembersList();
    }
    alert(`✅ 已成功將「${displayName}」的累積消費更新為 $${newSpent}！`);
  } catch (err) {
    alert("更新失敗：" + err.message);
  } finally {
    btn.disabled = false;
  }
}

async function deleteMemberAccount(uid, displayName) {
  if (!currentIsSuperAdmin) return alert("權限不足：僅總部最高權限可刪除會員。");
  if (!confirm(`⚠️ 警告：確定要永久刪除會員「${displayName}」嗎？\n此操作將移除該會員檔案與所有優待券紀錄，且無法復原！`)) return;
  const btn = document.getElementById('btn-md-delete-member');
  btn.disabled = true; btn.innerText = "刪除中...";
  try {
    const couponsSnap = await getDocs(collection(db, "users", uid, "coupons"));
    if (!couponsSnap.empty) {
      const batch = writeBatch(db);
      couponsSnap.forEach(cDoc => batch.delete(cDoc.ref));
      await batch.commit();
    }
    await deleteDoc(doc(db, "users", uid));
    allMembersList = allMembersList.filter(m => m.uid !== uid);
    renderMembersList();
    document.getElementById('member-detail-modal').classList.add('hidden');
    alert(`🗑️ 已永久刪除會員「${displayName}」！`);
  } catch (err) {
    alert("刪除失敗：" + err.message);
  } finally {
    btn.disabled = false; btn.innerText = "🗑️ 刪除此會員";
  }
}

async function toggleMemberBlacklist(uid, currentStatus, displayName) {
  const actionText = currentStatus ? '取消黑名單（恢復點餐權限）' : '設為黑名單（禁止線上點餐）';
  if (!confirm(`確定要將「${displayName}」${actionText}嗎？`)) return;
  const btnEl = document.getElementById('btn-md-toggle-blacklist');
  btnEl.disabled = true;
  try {
    await updateDoc(doc(db, "users", uid), { isBlacklisted: !currentStatus });
    const target = allMembersList.find(m => m.uid === uid);
    if (target) { target.isBlacklisted = !currentStatus; renderMemberModalContent(target); renderMembersList(); }
    alert(`已成功${actionText}！`);
  } catch (err) {
    alert("更新失敗，請確認權限。");
  } finally {
    btnEl.disabled = false;
  }
}

document.getElementById('members-list').addEventListener('click', (e) => {
  const row = e.target.closest('.member-row');
  if (row && row.dataset.uid) openMemberDetailModal(row.dataset.uid);
});
document.getElementById('member-filter-input').addEventListener('input', renderMembersList);
document.getElementById('member-filter-status').addEventListener('change', renderMembersList);
document.getElementById('btn-reload-members').addEventListener('click', loadAllMembers);
document.getElementById('btn-close-member-modal').addEventListener('click', () => document.getElementById('member-detail-modal').classList.add('hidden'));

// ==========================================
// 8. 頁籤 6：🚚 叫貨與廠商管理（完整權限控管 + 標記已收貨）
// ==========================================
const hasStoreAccess = (storeId) => {
  if (currentIsSuperAdmin) return true;
  const allowed = currentAdminData.allowedStores || [];
  return allowed.includes('ALL') || allowed.includes(storeId);
};

const isVendorAllowed = (vendor) => {
  if (currentIsSuperAdmin) return true;
  const vSched = schedules[vendor] || {};
  if (vSched.bossOnly === true) return false;
  if (vSched.bossOnly === undefined && vendor === '老闆專屬清單') return false;
  return true;
};

const parseIsActive = (val) => val === true || val === 1 || ['TRUE','1','上架','Y','YES'].includes(String(val ?? '').trim().toUpperCase());
const parseDaysStr = (str) => {
  if (str === undefined || str === null || String(str).trim() === '') return null;
  const arr = String(str).split(/[,，]/).map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n) && n >= 0 && n <= 6);
  return arr.length > 0 ? arr : null;
};

const getAccessibleSupplyStores = (includeInactive = false) => {
  const all = Object.values(supplyStores).filter(s => includeInactive || s.isActive !== false);
  return currentIsSuperAdmin ? all : all.filter(s => hasStoreAccess(s.id));
};

const getAllowedVendors = () => {
  const set = new Set([...allProducts.map(p => p.vendor), ...Object.keys(schedules)]);
  return Array.from(set).filter(Boolean).filter(v => isVendorAllowed(v));
};

const getLatestPriceChange = (docId) => priceHistory.find(h => h.docId === docId) || null;

// 子分頁切換（含權限攔截）
document.querySelectorAll('.sub-tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.subTarget;
    if (!currentIsSuperAdmin && ['sub-vendors', 'sub-price-history', 'sub-stores'].includes(target)) {
      return alert('權限不足：此功能僅限總部老闆 (super_admin) 使用！');
    }
    document.querySelectorAll('.sub-tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.sub-pane').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(target).classList.add('active');
  });
});

function applySupplyPermissionUI() {
  const bossTabs = ['sub-tab-btn-vendors', 'sub-tab-btn-price-history', 'sub-tab-btn-stores'];
  const bossPanes = ['sub-vendors', 'sub-price-history', 'sub-stores'];
  bossTabs.forEach(id => document.getElementById(id).classList.toggle('hidden', !currentIsSuperAdmin));
  if (!currentIsSuperAdmin && bossPanes.some(id => document.getElementById(id).classList.contains('active'))) {
    document.querySelector('.sub-tab-btn[data-sub-target="sub-order"]').click();
  }

  refreshSupplyStoreDropdowns();
  refreshSupplyVendorDropdowns();
  renderOrderProducts();
  renderSupplyOrders();
  if (currentIsSuperAdmin) {
    renderManageProducts();
    renderPriceHistory();
    renderStoresManageList();
  }
  checkDeliveryDay();
}

async function loadSupplyData() {
  try {
    const allowed = currentAdminData.allowedStores || [];
    const ordersQuery = (!currentIsSuperAdmin && !allowed.includes('ALL') && allowed.length > 0)
      ? query(collection(db, "supply_orders"), where("storeId", "in", allowed.slice(0, 10)))
      : collection(db, "supply_orders");

    const [branchesSnap, stSnap, pSnap, sSnap, oSnap, phSnap] = await Promise.all([
      getDocs(collection(db, "branches")),
      getDoc(doc(db, "settings", "supply_stores")),
      getDocs(collection(db, "products")),
      getDoc(doc(db, "settings", "schedules")),
      getDocs(ordersQuery),
      currentIsSuperAdmin ? getDocs(collection(db, "price_history")) : Promise.resolve(null)
    ]);

    const savedStores = stSnap.exists() ? (stSnap.data().stores || {}) : {};
    supplyStores = {};
    branchesSnap.forEach(d => {
      const bData = d.data();
      const saved = savedStores[d.id] || {};
      supplyStores[d.id] = {
        id: d.id,
        name: saved.name || bData.info?.name || d.id,
        phone: saved.phone || bData.info?.phone || '',
        address: saved.address || bData.info?.address || '',
        isActive: saved.isActive !== undefined ? saved.isActive : (bData.info?.isActive !== false),
        fromBranches: true
      };
    });
    Object.entries(savedStores).forEach(([id, s]) => {
      if (!supplyStores[id]) supplyStores[id] = { ...s, id, fromBranches: false };
    });

    allProducts = pSnap.docs.map(d => ({ docId: d.id, ...d.data() }));
    schedules = sSnap.exists() ? sSnap.data() : {};
    supplyOrders = oSnap.docs
      .map(d => ({ docId: d.id, ...d.data() }))
      .filter(o => hasStoreAccess(o.storeId))
      .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
    priceHistory = phSnap
      ? phSnap.docs.map(d => d.data()).sort((a, b) => (b.changedAtMs || 0) - (a.changedAtMs || 0))
      : [];

    applySupplyPermissionUI();
    refreshDailyReportStoreDropdowns();
  } catch (err) {
    console.error("載入叫貨資料失敗", err);
  }
}

async function saveSupplyStores() {
  if (!currentIsSuperAdmin) return alert('權限不足！');
  const cleanStores = {};
  Object.entries(supplyStores).forEach(([id, s]) => {
    cleanStores[id] = { id, name: s.name, phone: s.phone || '', address: s.address || '', isActive: s.isActive !== false };
  });
  await setDoc(doc(db, "settings", "supply_stores"), { stores: cleanStores, updatedAt: serverTimestamp() });
}

async function saveProductDoc(prodObj) {
  if (!currentIsSuperAdmin) return alert('權限不足：僅限總部老闆可修改商品主檔！');
  const idx = allProducts.findIndex(p => p.docId === prodObj.docId);
  if (idx >= 0) allProducts[idx] = prodObj; else allProducts.push(prodObj);
  const { docId, ...data } = prodObj;
  await setDoc(doc(db, "products", docId), data, { merge: true });
}

async function saveSchedules() {
  if (!currentIsSuperAdmin) return alert('權限不足！');
  await setDoc(doc(db, "settings", "schedules"), schedules);
}

async function recordPriceChange({ docId, vendor, itemId, itemName, oldPrice, newPrice, source, note }) {
  const oldP = Number(oldPrice) || 0, newP = Number(newPrice) || 0;
  if (oldP === newP) return false;
  const diff = Number((newP - oldP).toFixed(2));
  const diffPct = oldP > 0 ? Number((((newP - oldP) / oldP) * 100).toFixed(2)) : null;
  const nowMs = Date.now();
  const record = {
    docId, vendor, itemId, itemName, oldPrice: oldP, newPrice: newP, diff, diffPct,
    source, note: note || '', updatedBy: currentAdminData.name || currentAdminData.role,
    changedAtMs: nowMs, changedAtStr: new Date(nowMs).toLocaleString('zh-TW', { hour12: false })
  };
  priceHistory.unshift(record);
  await addDoc(collection(db, "price_history"), { ...record, changedAt: serverTimestamp() });
  return true;
}

async function saveSupplyOrder(orderObj) {
  if (!hasStoreAccess(orderObj.storeId)) return alert('權限不足：無法建立非授權門市的叫貨單！');
  orderObj.createdAtMs = Date.now();
  orderObj.createdAtStr = new Date(orderObj.createdAtMs).toLocaleString('zh-TW', { hour12: false });
  const docRef = await addDoc(collection(db, "supply_orders"), { ...orderObj, createdAt: serverTimestamp() });
  orderObj.docId = docRef.id;
  supplyOrders.unshift(orderObj);
}

function refreshSupplyStoreDropdowns() {
  const accessible = getAccessibleSupplyStores(false);
  const orderSel = document.getElementById('order-store-select');
  const prevOrder = orderSel.value;
  orderSel.innerHTML = accessible.length
    ? accessible.map(s => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)} (${escapeHtml(s.id)})</option>`).join('')
    : '<option value="">無可用叫貨門市</option>';
  if (accessible.some(s => s.id === prevOrder)) orderSel.value = prevOrder;
  updateSupplyStoreInfo();

  const histSel = document.getElementById('hist-store-filter');
  const prevHist = histSel.value;
  if (currentIsSuperAdmin) {
    histSel.innerHTML = '<option value="all">全部分店</option>' +
      Object.values(supplyStores).map(s => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)} (${escapeHtml(s.id)})</option>`).join('');
  } else {
    histSel.innerHTML = (accessible.length > 1 ? '<option value="all">所有授權分店</option>' : '') +
      accessible.map(s => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)} (${escapeHtml(s.id)})</option>`).join('');
  }
  if (Array.from(histSel.options).some(o => o.value === prevHist)) histSel.value = prevHist;
}

function refreshSupplyVendorDropdowns() {
  const vendors = getAllowedVendors();
  const fill = (id, first) => {
    const el = document.getElementById(id);
    const prev = el.value;
    el.innerHTML = first + vendors.map(v => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join('');
    if (vendors.includes(prev)) el.value = prev;
  };
  fill('order-vendor-select', '<option value="">-- 請選擇叫貨廠商 --</option>');
  fill('hist-vendor-filter', '<option value="all">全部廠商</option>');
  fill('manage-vendor-select', '<option value="all">全部廠商</option>');
  fill('ph-vendor-filter', '<option value="all">全部廠商</option>');
  fill('sm-vendor', '');
}

function updateSupplyStoreInfo() {
  const s = supplyStores[document.getElementById('order-store-select').value];
  document.getElementById('order-store-address').innerText = s?.address || '尚未設定（請老闆至「叫貨門市管理」補填）';
  document.getElementById('order-store-phone').innerText = s?.phone || '尚未設定';
}

function checkDeliveryDay() {
  const storeId = document.getElementById('order-store-select').value;
  const vendor = document.getElementById('order-vendor-select').value;
  const dateStr = document.getElementById('order-delivery-date').value;
  const box = document.getElementById('delivery-reminder-box');
  if (!storeId || !vendor || !dateStr) { box.classList.add('hidden'); return; }

  const vSched = schedules[vendor] || {};
  const allowedDays = vSched[storeId] || vSched.default || null;
  const minAmount = (vSched.minAmounts?.[storeId] > 0) ? vSched.minAmounts[storeId] : (vSched.minAmounts?.default || 0);
  const minText = minAmount > 0 ? `<br><span style="color:#e65100;">💰 最低叫貨門檻：<b>$${minAmount.toLocaleString()}</b></span>` : '';

  const selectedDate = new Date(dateStr + 'T00:00:00');
  const dow = selectedDate.getDay();

  if (allowedDays && !allowedDays.includes(dow)) {
    const nextDate = new Date(selectedDate);
    for (let i = 1; i <= 7; i++) { nextDate.setDate(nextDate.getDate() + 1); if (allowedDays.includes(nextDate.getDay())) break; }
    const nextStr = nextDate.toISOString().split('T')[0];
    box.className = 'reminder-warn';
    box.innerHTML = `
      ⚠️ <strong>注意：</strong>【${escapeHtml(vendor)}】送往【${escapeHtml(supplyStores[storeId]?.name || storeId)}】固定配送日為 <b>${allowedDays.map(d => '星期' + dayNames[d]).join('、')}</b>！${minText}
      <br><button class="btn-danger btn-sm" style="margin-top:8px;" id="btn-fix-date">👉 改為下一個配送日：${nextStr} (星期${dayNames[nextDate.getDay()]})</button>`;
    box.classList.remove('hidden');
    document.getElementById('btn-fix-date').onclick = () => { document.getElementById('order-delivery-date').value = nextStr; checkDeliveryDay(); };
  } else if (allowedDays || minAmount > 0) {
    box.className = 'reminder-ok';
    box.innerHTML = (allowedDays ? `✅ 【${escapeHtml(vendor)}】送貨日確認無誤 (星期${dayNames[dow]})` : `✅ 【${escapeHtml(vendor)}】不限星期皆可配送`) + minText;
    box.classList.remove('hidden');
  } else box.classList.add('hidden');
}

function renderOrderProducts() {
  const vendor = document.getElementById('order-vendor-select').value;
  const kw = document.getElementById('order-product-search').value.trim().toLowerCase();
  const wrap = document.getElementById('order-product-list');
  if (!vendor) { wrap.innerHTML = '<p style="color:#666;">請先選擇廠商以載入商品目錄。</p>'; return; }
  if (!isVendorAllowed(vendor)) { wrap.innerHTML = '<p style="color:#c62828;">您沒有權限叫購此廠商商品。</p>'; return; }

  const items = allProducts.filter(p => p.vendor === vendor && p.isActive && (!kw || p.name.toLowerCase().includes(kw) || p.id.toLowerCase().includes(kw)));
  if (items.length === 0) { wrap.innerHTML = '<p style="color:#999;">查無符合條件的上架商品。</p>'; return; }

  wrap.innerHTML = `<table><thead><tr><th>編號</th><th>品名 / 規格</th><th>單價</th><th style="width:185px;">數量 / 加入</th></tr></thead><tbody>
    ${items.map(p => {
      const latest = currentIsSuperAdmin ? getLatestPriceChange(p.docId) : null;
      const badge = latest ? `<span class="badge ${latest.diff > 0 ? 'badge-up' : 'badge-down'}">${latest.diff > 0 ? '▲ +' : '▼ '}$${latest.diff}</span>` : '';
      return `<tr>
        <td><small style="color:#666;">${escapeHtml(p.id)}</small></td>
        <td><strong>${escapeHtml(p.name)}</strong><br><small style="color:#666;">${escapeHtml(p.unit || '-')}</small></td>
        <td><strong>$${p.price}</strong> ${badge}</td>
        <td><div class="qty-controls">
          <button class="qty-btn" data-act="dec" data-id="${escapeHtml(p.docId)}">-</button>
          <input type="number" class="qty-input" id="lq-${escapeHtml(p.docId)}" value="1" min="1">
          <button class="qty-btn" data-act="inc" data-id="${escapeHtml(p.docId)}">+</button>
          <button class="btn-success btn-sm" data-act="add" data-id="${escapeHtml(p.docId)}">加入</button>
        </div></td></tr>`;
    }).join('')}</tbody></table>`;
}

document.getElementById('order-product-list').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const docId = btn.dataset.id, input = document.getElementById(`lq-${docId}`);
  if (btn.dataset.act === 'dec') input.value = Math.max(1, (parseInt(input.value, 10) || 1) - 1);
  if (btn.dataset.act === 'inc') input.value = (parseInt(input.value, 10) || 1) + 1;
  if (btn.dataset.act === 'add') {
    const prod = allProducts.find(p => p.docId === docId);
    if (!prod || !isVendorAllowed(prod.vendor)) return;
    const qty = Math.max(1, parseInt(input.value, 10) || 1);
    if (supplyCart[docId]) supplyCart[docId].qty += qty;
    else supplyCart[docId] = { docId, vendor: prod.vendor, id: prod.id, name: prod.name, unit: prod.unit || '-', price: Number(prod.price) || 0, originalPrice: Number(prod.price) || 0, qty };
    input.value = 1; renderSupplyCart();
  }
});

function renderSupplyCart() {
  const wrap = document.getElementById('order-cart-container');
  const keys = Object.keys(supplyCart);
  const show = keys.length > 0;
  document.getElementById('order-total-box').classList.toggle('hidden', !show);
  document.getElementById('btn-export-png').classList.toggle('hidden', !show);
  document.getElementById('btn-submit-order').classList.toggle('hidden', !show);
  if (!show) { wrap.innerHTML = '<p style="color:#666;">購物車目前是空的。</p>'; return; }

  let total = 0;
  wrap.innerHTML = `<table><thead><tr><th>品名 / 規格</th><th>單價（可改）</th><th>數量</th><th class="text-right">小計</th><th>操作</th></tr></thead><tbody>
    ${keys.map(docId => {
      const i = supplyCart[docId], sub = i.price * i.qty; total += sub;
      return `<tr>
        <td><strong>${escapeHtml(i.name)}</strong><br><small>${escapeHtml(i.unit)}</small></td>
        <td>$<input type="number" step="any" min="0" value="${i.price}" data-cart-price="${escapeHtml(docId)}" style="width:74px; color:#d32f2f; font-weight:bold;">${i.price !== i.originalPrice ? `<br><small style="color:#d32f2f;">原價 $${i.originalPrice}</small>` : ''}</td>
        <td><div class="qty-controls"><button class="qty-btn" data-cart-act="dec" data-id="${escapeHtml(docId)}">-</button><span style="min-width:26px; text-align:center;">${i.qty}</span><button class="qty-btn" data-cart-act="inc" data-id="${escapeHtml(docId)}">+</button></div></td>
        <td class="text-right"><strong>$${sub.toLocaleString()}</strong></td>
        <td><button class="btn-danger btn-sm" data-cart-act="del" data-id="${escapeHtml(docId)}">移除</button></td></tr>`;
    }).join('')}</tbody></table>`;
  document.getElementById('order-grand-total').innerText = total.toLocaleString();
}

document.getElementById('order-cart-container').addEventListener('change', (e) => {
  const docId = e.target.dataset.cartPrice;
  if (!docId || !supplyCart[docId]) return;
  const val = parseFloat(e.target.value);
  supplyCart[docId].price = isNaN(val) || val < 0 ? 0 : val;
  renderSupplyCart();
});
document.getElementById('order-cart-container').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-cart-act]');
  if (!btn || !supplyCart[btn.dataset.id]) return;
  const id = btn.dataset.id;
  if (btn.dataset.cartAct === 'dec') { supplyCart[id].qty -= 1; if (supplyCart[id].qty <= 0) delete supplyCart[id]; }
  else if (btn.dataset.cartAct === 'inc') supplyCart[id].qty += 1;
  else if (btn.dataset.cartAct === 'del') delete supplyCart[id];
  renderSupplyCart();
});

document.getElementById('btn-export-png').addEventListener('click', () => {
  const store = supplyStores[document.getElementById('order-store-select').value];
  const vendor = document.getElementById('order-vendor-select').value;
  const date = document.getElementById('order-delivery-date').value;
  if (!store || !date) return alert('請確認門市與送貨日期！');
  document.getElementById('print-store-name').innerText = store.name;
  document.getElementById('print-store-phone').innerText = store.phone || '-';
  document.getElementById('print-store-address').innerText = store.address || '-';
  document.getElementById('print-delivery-date').innerText = date;
  document.getElementById('print-vendor-name').innerText = vendor;
  let total = 0;
  document.getElementById('print-cart-items').innerHTML = Object.values(supplyCart).map(i => {
    const sub = i.price * i.qty; total += sub;
    return `<tr><td style="text-align:left;">${escapeHtml(i.name)}</td><td>${escapeHtml(i.unit)}</td><td>$${i.price}</td><td>${i.qty}</td><td style="text-align:right;">$${sub}</td></tr>`;
  }).join('');
  document.getElementById('print-grand-total').innerText = `$${total.toLocaleString()}`;
  const area = document.getElementById('print-area');
  area.style.display = 'block';
  window.html2canvas(area, { scale: 2 }).then(canvas => {
    const a = document.createElement('a');
    a.download = `訂購單_${store.name}_${vendor}_${date}.png`;
    a.href = canvas.toDataURL('image/png');
    a.click();
    area.style.display = 'none';
  });
});

document.getElementById('btn-submit-order').addEventListener('click', async () => {
  const storeId = document.getElementById('order-store-select').value;
  const store = supplyStores[storeId];
  const vendor = document.getElementById('order-vendor-select').value;
  const date = document.getElementById('order-delivery-date').value;
  if (!store || !hasStoreAccess(storeId)) return alert('請選擇有效的授權叫貨門市！');
  if (!vendor || !isVendorAllowed(vendor)) return alert('您沒有權限叫購此廠商！');
  if (Object.keys(supplyCart).length === 0) return alert('購物車是空的！');
  if (!date) return alert('請選擇送貨日期！');

  const vSched = schedules[vendor] || {};
  const allowedDays = vSched[storeId] || vSched.default || null;
  if (allowedDays && !allowedDays.includes(new Date(date + 'T00:00:00').getDay())) {
    return alert(`❌ 【${vendor}】僅配送 ${allowedDays.map(d => '星期' + dayNames[d]).join('、')}，請先調整送貨日期。`);
  }
  const items = Object.values(supplyCart).map(i => ({ ...i, subtotal: i.price * i.qty }));
  const grandTotal = items.reduce((s, i) => s + i.subtotal, 0);
  const minLimit = (vSched.minAmounts?.[storeId] > 0) ? vSched.minAmounts[storeId] : (vSched.minAmounts?.default || 0);
  if (minLimit > 0 && grandTotal < minLimit) return alert(`❌ 未達最低叫貨門檻 $${minLimit.toLocaleString()}（目前 $${grandTotal.toLocaleString()}）。`);

  const changedItems = items.filter(i => i.price !== i.originalPrice);
  if (currentIsSuperAdmin && changedItems.length > 0 && confirm(`偵測到 ${changedItems.length} 筆品項單價與主檔不同，是否同步更新主檔並記錄價格浮動？`)) {
    for (const ci of changedItems) {
      const prod = allProducts.find(p => p.docId === ci.docId);
      if (prod) {
        await recordPriceChange({ docId: prod.docId, vendor: prod.vendor, itemId: prod.id, itemName: prod.name, oldPrice: prod.price, newPrice: ci.price, source: '叫貨調價', note: `於叫貨單 (${date} / ${store.name}) 調整` });
        await saveProductDoc({ ...prod, price: ci.price });
      }
    }
  }

  await saveSupplyOrder({ storeId, storeName: store.name, vendor, deliveryDate: date, items, grandTotal, status: '待收貨', createdBy: currentAdminData.name || currentAdminData.role });
  supplyCart = {}; renderSupplyCart(); renderOrderProducts(); renderSupplyOrders();
  if (currentIsSuperAdmin) { renderManageProducts(); renderPriceHistory(); }
  alert('✅ 叫貨單已成功儲存！');
});

function renderSupplyOrders() {
  const storeFilter = document.getElementById('hist-store-filter').value;
  const vendorFilter = document.getElementById('hist-vendor-filter').value;
  const statusFilter = document.getElementById('hist-status-filter')?.value || 'all';
  const dateStart = document.getElementById('hist-date-start').value;
  const dateEnd = document.getElementById('hist-date-end').value;

  const filtered = supplyOrders.filter(o => {
    if (!hasStoreAccess(o.storeId)) return false;
    if (!isVendorAllowed(o.vendor)) return false;
    if (storeFilter && storeFilter !== 'all' && o.storeId !== storeFilter) return false;
    if (vendorFilter && vendorFilter !== 'all' && o.vendor !== vendorFilter) return false;
    const oStatus = o.status || '待收貨';
    if (statusFilter !== 'all' && oStatus !== statusFilter) return false;
    if (dateStart && (o.deliveryDate || '') < dateStart) return false;
    if (dateEnd && (o.deliveryDate || '') > dateEnd) return false;
    return true;
  });

  const totalAmt = filtered.reduce((s, o) => s + (Number(o.grandTotal) || 0), 0);
  document.getElementById('hist-stat-count').innerText = filtered.length;
  document.getElementById('hist-stat-total').innerText = `$${totalAmt.toLocaleString()}`;

  const wrap = document.getElementById('supply-orders-list');
  if (filtered.length === 0) { wrap.innerHTML = '<p style="color:#666; text-align:center; padding:18px;">查無符合條件的叫貨紀錄。</p>'; return; }

  wrap.innerHTML = filtered.map(o => {
    const isReceived = o.status === '已收貨';
    const statusBadge = isReceived
      ? `<span class="badge badge-on">✅ 已收貨</span>`
      : `<span class="badge" style="background:#fff3cd; color:#856404;">🕒 待收貨</span>`;
    const receivedMeta = isReceived && o.receivedBy
      ? `<div style="font-size:0.82em; color:#28a745; margin-top:4px;">驗收人：${escapeHtml(o.receivedBy)} ｜ ${escapeHtml(o.receivedAtStr || '')}</div>`
      : '';
    const actionBtn = !isReceived
      ? `<button class="btn-success btn-sm" data-receive-order="${escapeHtml(o.docId)}">✅ 標記已收貨</button>`
      : (currentIsSuperAdmin
          ? `<button class="btn-secondary btn-sm" data-unreceive-order="${escapeHtml(o.docId)}">↩ 恢復待收貨</button>`
          : '');

    return `
      <div style="border:1px solid ${isReceived ? '#c3e6cb' : '#dee2e6'}; border-radius:6px; padding:12px; margin-bottom:10px; background:${isReceived ? '#f4fbf5' : '#fafafa'};">
        <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:8px; border-bottom:1px dashed #ccc; padding-bottom:6px; margin-bottom:6px;">
          <div>
            ${statusBadge}
            <strong style="margin-left:6px;">${escapeHtml(o.storeName || o.storeId)}</strong> → <strong>${escapeHtml(o.vendor)}</strong>
            ｜ 到貨日：<strong>${escapeHtml(o.deliveryDate)}</strong>
          </div>
          <div><small style="color:#666;">開單：${escapeHtml(o.createdBy || '-')} ｜ ${escapeHtml(o.createdAtStr || '')}</small></div>
        </div>
        <div style="font-size:0.9em; line-height:1.6;">
          ${(o.items || []).map(i => `• ${escapeHtml(i.name)} (${escapeHtml(i.unit)}) $${i.price} × ${i.qty} = $${i.subtotal}`).join('<br>')}
        </div>
        ${receivedMeta}
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-top:8px;">
          <div>${actionBtn}</div>
          <div style="font-weight:bold; color:#d32f2f; font-size:1.05em;">總金額：$${Number(o.grandTotal || 0).toLocaleString()}</div>
        </div>
      </div>`;
  }).join('');
}

document.getElementById('supply-orders-list').addEventListener('click', async (e) => {
  const receiveBtn = e.target.closest('button[data-receive-order]');
  if (receiveBtn) {
    const docId = receiveBtn.dataset.receiveOrder;
    const order = supplyOrders.find(o => o.docId === docId);
    if (!order || !hasStoreAccess(order.storeId)) return alert('權限不足！');
    if (!confirm(`確認【${order.storeName || order.storeId}】已收到【${order.vendor}】的貨物（$${Number(order.grandTotal || 0).toLocaleString()}）？`)) return;

    const nowMs = Date.now();
    const receivedAtStr = new Date(nowMs).toLocaleString('zh-TW', { hour12: false });
    const receivedBy = currentAdminData.name || currentAdminData.role;
    try {
      await updateDoc(doc(db, "supply_orders", docId), {
        status: '已收貨',
        receivedBy,
        receivedAtMs: nowMs,
        receivedAtStr,
        receivedAt: serverTimestamp()
      });
      Object.assign(order, { status: '已收貨', receivedBy, receivedAtMs: nowMs, receivedAtStr });
      renderSupplyOrders();
      fetchDailySystemHint(false);
    } catch (err) {
      alert('更新收貨狀態失敗：' + err.message);
    }
    return;
  }

  const unreceiveBtn = e.target.closest('button[data-unreceive-order]');
  if (unreceiveBtn && currentIsSuperAdmin) {
    const docId = unreceiveBtn.dataset.unreceiveOrder;
    if (!confirm('確定要將此叫貨單恢復為「待收貨」狀態嗎？')) return;
    try {
      await updateDoc(doc(db, "supply_orders", docId), {
        status: '待收貨',
        receivedBy: '',
        receivedAtMs: 0,
        receivedAtStr: ''
      });
      const order = supplyOrders.find(o => o.docId === docId);
      if (order) Object.assign(order, { status: '待收貨', receivedBy: '', receivedAtMs: 0, receivedAtStr: '' });
      renderSupplyOrders();
      fetchDailySystemHint(false);
    } catch (err) {
      alert('操作失敗：' + err.message);
    }
  }
});

document.getElementById('btn-range-7d').addEventListener('click', () => {
  const end = new Date(), start = new Date(); start.setDate(end.getDate() - 6);
  document.getElementById('hist-date-start').value = start.toISOString().split('T')[0];
  document.getElementById('hist-date-end').value = end.toISOString().split('T')[0];
  renderSupplyOrders();
});
document.getElementById('btn-range-month').addEventListener('click', () => {
  const now = new Date();
  document.getElementById('hist-date-start').value = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split('T')[0];
  document.getElementById('hist-date-end').value = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().split('T')[0];
  renderSupplyOrders();
});
document.getElementById('btn-range-all').addEventListener('click', () => {
  document.getElementById('hist-date-start').value = '';
  document.getElementById('hist-date-end').value = '';
  renderSupplyOrders();
});

// 叫貨門市管理（老闆專屬）
function renderStoresManageList() {
  const wrap = document.getElementById('stores-manage-list');
  if (!currentIsSuperAdmin) { wrap.innerHTML = ''; return; }
  const list = Object.values(supplyStores);
  if (list.length === 0) { wrap.innerHTML = '<p style="color:#666;">尚無叫貨門市，請點擊「+ 新增叫貨門市」。</p>'; return; }
  wrap.innerHTML = `<table><thead><tr><th>門市代碼 ID</th><th>顯示名稱</th><th>聯絡電話</th><th>送貨地址</th><th>來源 / 狀態</th><th>操作</th></tr></thead><tbody>
    ${list.map(s => `<tr>
      <td><code>${escapeHtml(s.id)}</code></td>
      <td><strong>${escapeHtml(s.name)}</strong></td>
      <td>${escapeHtml(s.phone || '-')}</td>
      <td>${escapeHtml(s.address || '-')}</td>
      <td><span class="badge ${s.isActive !== false ? 'badge-on' : 'badge-off'}">${s.isActive !== false ? '啟用中' : '已停用'}</span>${s.fromBranches ? '<small style="color:#007bff;"> (同步分店)</small>' : ''}</td>
      <td><button class="btn-warning btn-sm" data-edit-store="${escapeHtml(s.id)}">✏️ 修改</button></td></tr>`).join('')}</tbody></table>`;
}

function openStoreModal(store = null) {
  if (!currentIsSuperAdmin) return alert('僅限總部老闆 (super_admin) 操作！');
  document.getElementById('stm-title').innerText = store ? '✏️ 修改叫貨門市' : '➕ 新增叫貨門市';
  document.getElementById('stm-id').value = store ? store.id : '';
  document.getElementById('stm-id').disabled = !!store;
  document.getElementById('stm-name').value = store ? store.name : '';
  document.getElementById('stm-phone').value = store ? (store.phone || '') : '';
  document.getElementById('stm-address').value = store ? (store.address || '') : '';
  document.getElementById('stm-active').value = store ? String(store.isActive !== false) : 'true';
  document.getElementById('store-modal').classList.remove('hidden');
}

document.getElementById('btn-open-store-modal').addEventListener('click', () => openStoreModal(null));
document.getElementById('btn-stm-cancel').addEventListener('click', () => document.getElementById('store-modal').classList.add('hidden'));
document.getElementById('stores-manage-list').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-edit-store]');
  if (btn) openStoreModal(supplyStores[btn.dataset.editStore]);
});
document.getElementById('btn-stm-save').addEventListener('click', async () => {
  if (!currentIsSuperAdmin) return alert('權限不足！');
  const id = document.getElementById('stm-id').value.trim();
  const name = document.getElementById('stm-name').value.trim();
  if (!id || !name) return alert('門市代碼與顯示名稱為必填！');
  if (id.includes('/')) return alert('門市代碼不可包含斜線 /');
  supplyStores[id] = { id, name, phone: document.getElementById('stm-phone').value.trim(), address: document.getElementById('stm-address').value.trim(), isActive: document.getElementById('stm-active').value === 'true', fromBranches: supplyStores[id]?.fromBranches || false };
  await saveSupplyStores();
  document.getElementById('store-modal').classList.add('hidden');
  applySupplyPermissionUI();
  refreshDailyReportStoreDropdowns();
  alert(`✅ 門市「${name} (${id})」已儲存！`);
});

// 廠商叫貨權限彈窗（老闆專屬）
document.getElementById('btn-open-vendor-perm-modal').addEventListener('click', () => {
  if (!currentIsSuperAdmin) return alert('僅限總部老闆操作！');
  const vendors = Array.from(new Set([...allProducts.map(p => p.vendor), ...Object.keys(schedules)])).filter(Boolean);
  if (vendors.length === 0) return alert('尚無廠商資料，請先匯入 Excel！');
  document.getElementById('vendor-perm-list').innerHTML = vendors.map(v => {
    const isBossOnly = schedules[v]?.bossOnly === true || (schedules[v]?.bossOnly === undefined && v === '老闆專屬清單');
    return `<label style="display:flex; justify-content:space-between; align-items:center; padding:10px; border-bottom:1px solid #eee; cursor:pointer;">
      <span><strong>${escapeHtml(v)}</strong></span>
      <span style="font-size:0.88em; color:${isBossOnly ? '#c62828' : '#2e7d32'};">
        <input type="checkbox" class="vp-cb" data-vendor="${escapeHtml(v)}" ${isBossOnly ? 'checked' : ''} style="transform:scale(1.15); margin-right:6px;">
        ${isBossOnly ? '👑 僅限老闆' : '👥 全部店長可用'}
      </span></label>`;
  }).join('');
  document.getElementById('vendor-perm-modal').classList.remove('hidden');
});

document.getElementById('vendor-perm-list').addEventListener('change', (e) => {
  if (!e.target.classList.contains('vp-cb')) return;
  const span = e.target.parentElement;
  span.style.color = e.target.checked ? '#c62828' : '#2e7d32';
  span.lastChild.textContent = e.target.checked ? ' 👑 僅限老闆' : ' 👥 全部店長可用';
});
document.getElementById('btn-vp-cancel').addEventListener('click', () => document.getElementById('vendor-perm-modal').classList.add('hidden'));
document.getElementById('btn-vp-save').addEventListener('click', async () => {
  if (!currentIsSuperAdmin) return alert('權限不足！');
  document.querySelectorAll('.vp-cb').forEach(cb => {
    const v = cb.dataset.vendor;
    if (!schedules[v]) schedules[v] = {};
    schedules[v].bossOnly = cb.checked;
  });
  await saveSchedules();
  document.getElementById('vendor-perm-modal').classList.add('hidden');
  applySupplyPermissionUI();
  alert('✅ 廠商叫貨權限已更新！');
});

// 廠商 Excel 匯入 / 匯出（老闆專屬）
document.getElementById('btn-vendor-import').addEventListener('click', () => {
  if (!currentIsSuperAdmin) return alert('權限不足！');
  const file = document.getElementById('file-vendor-import').files[0];
  if (!file) return alert('請先選擇 約豊材料商.xlsx 或 CSV 檔案！');
  const btn = document.getElementById('btn-vendor-import');
  btn.disabled = true; btn.innerText = '⏳ 匯入中...';
  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      const wb = window.XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
      let prodCount = 0, priceChangedCount = 0;
      for (const sheetName of wb.SheetNames) {
        const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { defval: '' });
        if (sheetName.trim() === '送貨班表') {
          rows.forEach(row => {
            const vName = String(row['廠商名稱'] || '').trim();
            if (!vName) return;
            const sObj = {}, minAmounts = {};
            Object.keys(row).forEach(col => {
              if (col === '廠商名稱') return;
              if (col.endsWith('_低消')) { const m = parseInt(row[col], 10) || 0; if (m > 0) minAmounts[col.replace('_低消', '')] = m; }
              else if (col === '預設低消') { const m = parseInt(row[col], 10) || 0; if (m > 0) minAmounts.default = m; }
              else { const d = parseDaysStr(row[col]); if (d) sObj[col] = d; }
            });
            if (Object.keys(minAmounts).length > 0) sObj.minAmounts = minAmounts;
            if (schedules[vName]?.bossOnly !== undefined) sObj.bossOnly = schedules[vName].bossOnly;
            schedules[vName] = sObj;
          });
          await saveSchedules();
          continue;
        }
        const vendor = sheetName.trim();
        for (const row of rows) {
          const id = String(row['商品編號 (ID)'] || row['ID'] || '').trim();
          const name = String(row['品名 (Name)'] || row['品名'] || '').trim();
          if (!id || !name) continue;
          const docId = `${vendor}_${id}`;
          const newPrice = parseFloat(row['單價 (Price)'] ?? row['單價']) || 0;
          const existing = allProducts.find(p => p.docId === docId);
          if (existing && Number(existing.price) !== newPrice) {
            await recordPriceChange({ docId, vendor, itemId: id, itemName: name, oldPrice: existing.price, newPrice, source: 'Excel匯入', note: `匯入：${file.name}` });
            priceChangedCount++;
          }
          await saveProductDoc({ docId, vendor, id, name, unit: String(row['規格/單位 (Unit)'] || row['規格'] || '-').trim(), category: String(row['分類 (Category)'] || row['分類'] || '').trim(), price: newPrice, isActive: parseIsActive(row['是否上架 (IsActive)'] ?? row['是否上架'] ?? true) });
          prodCount++;
        }
      }
      refreshSupplyVendorDropdowns(); renderOrderProducts(); renderManageProducts(); renderPriceHistory();
      document.getElementById('file-vendor-import').value = '';
      alert(`✅ 匯入完成！\n• 更新商品：${prodCount} 筆\n• 價格變動紀錄：${priceChangedCount} 筆`);
    } catch (err) { alert('匯入失敗：' + err.message); }
    finally { btn.disabled = false; btn.innerText = '📥 執行匯入'; }
  };
  reader.readAsArrayBuffer(file);
});

document.getElementById('btn-vendor-export').addEventListener('click', () => {
  if (!currentIsSuperAdmin) return alert('權限不足！');
  const wb = window.XLSX.utils.book_new();
  const vendors = Array.from(new Set([...allProducts.map(p => p.vendor), ...Object.keys(schedules)])).filter(Boolean);
  const storeIds = Object.keys(supplyStores);
  const schedRows = vendors.map(v => {
    const s = schedules[v] || {}, row = { '廠商名稱': v };
    storeIds.forEach(sid => { row[sid] = s[sid]?.join(',') || ''; });
    row['default'] = s.default?.join(',') || '';
    storeIds.forEach(sid => { row[`${sid}_低消`] = s.minAmounts?.[sid] || ''; });
    row['預設低消'] = s.minAmounts?.default || '';
    return row;
  });
  window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(schedRows), '送貨班表');
  vendors.forEach(v => {
    const rows = allProducts.filter(p => p.vendor === v).map(p => ({ '商品編號 (ID)': p.id, '品名 (Name)': p.name, '規格/單位 (Unit)': p.unit || '', '分類 (Category)': p.category || '', '單價 (Price)': p.price, '是否上架 (IsActive)': p.isActive ? 'TRUE' : 'FALSE' }));
    if (rows.length > 0) window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(rows), v.slice(0, 31));
  });
  window.XLSX.writeFile(wb, `約豊材料商_匯出_${new Date().toISOString().split('T')[0]}.xlsx`);
});

function renderManageProducts() {
  if (!currentIsSuperAdmin) return;
  const vFilter = document.getElementById('manage-vendor-select').value;
  const kw = document.getElementById('manage-product-search').value.trim().toLowerCase();
  const sFilter = document.getElementById('manage-status-filter').value;
  const items = allProducts.filter(p => isVendorAllowed(p.vendor) && (vFilter === 'all' || p.vendor === vFilter) && (sFilter !== 'active' || p.isActive) && (sFilter !== 'inactive' || !p.isActive) && (!kw || `${p.id} ${p.name} ${p.category} ${p.vendor}`.toLowerCase().includes(kw)));
  const wrap = document.getElementById('manage-product-list');
  if (items.length === 0) { wrap.innerHTML = '<p style="color:#666;">查無商品資料。</p>'; return; }
  wrap.innerHTML = `<table><thead><tr><th>廠商</th><th>編號</th><th>品名 / 規格</th><th>分類</th><th>單價 / 最近波動</th><th>狀態</th><th>操作</th></tr></thead><tbody>
    ${items.map(p => {
      const isBossOnly = schedules[p.vendor]?.bossOnly === true || (schedules[p.vendor]?.bossOnly === undefined && p.vendor === '老闆專屬清單');
      const l = getLatestPriceChange(p.docId);
      const trend = l ? `<br><small class="badge ${l.diff > 0 ? 'badge-up' : 'badge-down'}">${l.diff > 0 ? '▲' : '▼'} ${l.oldPrice}→${l.newPrice} (${l.diffPct ?? '-'}%)</small>` : '';
      return `<tr><td>${escapeHtml(p.vendor)}${isBossOnly ? ' <span class="badge badge-boss">僅老闆</span>' : ''}</td><td><small>${escapeHtml(p.id)}</small></td><td><strong>${escapeHtml(p.name)}</strong><br><small style="color:#666;">${escapeHtml(p.unit || '-')}</small></td><td>${escapeHtml(p.category || '-')}</td><td><strong>$${p.price}</strong>${trend}</td><td><span class="badge ${p.isActive ? 'badge-on' : 'badge-off'}">${p.isActive ? '上架' : '下架'}</span></td><td><button class="btn-warning btn-sm" data-edit-prod="${escapeHtml(p.docId)}">✏️ 修改 / 調價</button></td></tr>`;
    }).join('')}</tbody></table>`;
}

function openProductModal(p = null) {
  if (!currentIsSuperAdmin) return alert('權限不足！');
  document.getElementById('pm-is-edit').value = p ? '1' : '0';
  document.getElementById('pm-title').innerText = p ? '✏️ 修改商品與調價' : '➕ 新增廠商商品';
  document.getElementById('pm-vendor').value = p ? p.vendor : (document.getElementById('manage-vendor-select').value !== 'all' ? document.getElementById('manage-vendor-select').value : '');
  document.getElementById('pm-vendor').disabled = !!p;
  document.getElementById('pm-id').value = p ? p.id : ''; document.getElementById('pm-id').disabled = !!p;
  document.getElementById('pm-name').value = p ? p.name : '';
  document.getElementById('pm-unit').value = p ? (p.unit || '') : '';
  document.getElementById('pm-category').value = p ? (p.category || '') : '';
  document.getElementById('pm-price').value = p ? p.price : 0;
  document.getElementById('pm-old-price').value = p ? p.price : 0;
  document.getElementById('pm-active').value = p ? String(p.isActive) : 'true';
  document.getElementById('pm-note').value = '';
  document.getElementById('product-modal').classList.remove('hidden');
}

document.getElementById('manage-product-list').addEventListener('click', (e) => { const b = e.target.closest('button[data-edit-prod]'); if (b) openProductModal(allProducts.find(x => x.docId === b.dataset.editProd)); });
document.getElementById('btn-open-product-modal').addEventListener('click', () => openProductModal(null));
document.getElementById('btn-pm-cancel').addEventListener('click', () => document.getElementById('product-modal').classList.add('hidden'));
document.getElementById('btn-pm-save').addEventListener('click', async () => {
  if (!currentIsSuperAdmin) return alert('權限不足！');
  const vendor = document.getElementById('pm-vendor').value.trim(), id = document.getElementById('pm-id').value.trim(), name = document.getElementById('pm-name').value.trim();
  if (!vendor || !id || !name) return alert('廠商、商品編號、品名為必填！');
  const docId = `${vendor}_${id}`, oldPrice = parseFloat(document.getElementById('pm-old-price').value) || 0, newPrice = parseFloat(document.getElementById('pm-price').value) || 0;
  if (document.getElementById('pm-is-edit').value === '1' && oldPrice !== newPrice) {
    await recordPriceChange({ docId, vendor, itemId: id, itemName: name, oldPrice, newPrice, source: '網頁修改', note: document.getElementById('pm-note').value.trim() });
  }
  await saveProductDoc({ docId, vendor, id, name, unit: document.getElementById('pm-unit').value.trim() || '-', category: document.getElementById('pm-category').value.trim(), price: newPrice, isActive: document.getElementById('pm-active').value === 'true' });
  document.getElementById('product-modal').classList.add('hidden');
  refreshSupplyVendorDropdowns(); renderManageProducts(); renderOrderProducts(); renderPriceHistory();
});

function fillScheduleForm() {
  const v = document.getElementById('sm-vendor').value, s = schedules[v] || {}, stores = Object.values(supplyStores);
  document.getElementById('sm-dynamic-stores').innerHTML = `<div class="grid-2">
    ${stores.map(st => `<div class="form-group"><label>${escapeHtml(st.name)} (${escapeHtml(st.id)}) 送貨日</label><input type="text" class="sm-day" data-sid="${escapeHtml(st.id)}" value="${s[st.id]?.join(',') || ''}" placeholder="例: 1,4"></div>
    <div class="form-group"><label>${escapeHtml(st.name)} 低消 ($)</label><input type="number" class="sm-min" data-sid="${escapeHtml(st.id)}" min="0" value="${s.minAmounts?.[st.id] || 0}"></div>`).join('')}
    <div class="form-group"><label>預設 (default) 送貨日</label><input type="text" id="sm-def" value="${s.default?.join(',') || ''}" placeholder="例: 1,3,5"></div>
    <div class="form-group"><label>預設 低消 ($)</label><input type="number" id="sm-min-def" min="0" value="${s.minAmounts?.default || 0}"></div></div>`;
}
document.getElementById('btn-open-schedule-modal').addEventListener('click', () => {
  if (!currentIsSuperAdmin) return alert('權限不足！');
  if (!getAllowedVendors().length) return alert('請先匯入廠商！');
  fillScheduleForm(); document.getElementById('schedule-modal').classList.remove('hidden');
});
document.getElementById('sm-vendor').addEventListener('change', fillScheduleForm);
document.getElementById('btn-sm-cancel').addEventListener('click', () => document.getElementById('schedule-modal').classList.add('hidden'));
document.getElementById('btn-sm-save').addEventListener('click', async () => {
  if (!currentIsSuperAdmin) return alert('權限不足！');
  const v = document.getElementById('sm-vendor').value, sObj = {}, minAmounts = {};
  document.querySelectorAll('.sm-day').forEach(el => { const d = parseDaysStr(el.value); if (d) sObj[el.dataset.sid] = d; });
  document.querySelectorAll('.sm-min').forEach(el => { const m = parseInt(el.value, 10) || 0; if (m > 0) minAmounts[el.dataset.sid] = m; });
  const df = parseDaysStr(document.getElementById('sm-def').value); if (df) sObj.default = df;
  const md = parseInt(document.getElementById('sm-min-def').value, 10) || 0; if (md > 0) minAmounts.default = md;
  if (Object.keys(minAmounts).length > 0) sObj.minAmounts = minAmounts;
  if (schedules[v]?.bossOnly !== undefined) sObj.bossOnly = schedules[v].bossOnly;
  schedules[v] = sObj; await saveSchedules();
  document.getElementById('schedule-modal').classList.add('hidden'); checkDeliveryDay();
  alert(`✅ 已儲存【${v}】送貨班表！`);
});

function getFilteredPriceHistory() {
  const v = document.getElementById('ph-vendor-filter').value, src = document.getElementById('ph-source-filter').value, kw = document.getElementById('ph-search').value.trim().toLowerCase();
  return priceHistory.filter(h => isVendorAllowed(h.vendor) && (v === 'all' || h.vendor === v) && (src === 'all' || h.source === src) && (!kw || `${h.itemId} ${h.itemName} ${h.note}`.toLowerCase().includes(kw)));
}
function renderPriceHistory() {
  if (!currentIsSuperAdmin) return;
  const rows = getFilteredPriceHistory(), wrap = document.getElementById('price-history-list');
  if (!rows.length) { wrap.innerHTML = '<p style="color:#666;">目前無符合條件的價格異動紀錄。</p>'; return; }
  wrap.innerHTML = `<table><thead><tr><th>異動時間</th><th>廠商</th><th>編號 / 品名</th><th>舊價 → 新價</th><th>漲跌</th><th>來源</th><th>備註</th></tr></thead><tbody>
    ${rows.map(h => { const sign = h.diff > 0 ? '+' : ''; return `<tr><td><small>${escapeHtml(h.changedAtStr)}</small></td><td>${escapeHtml(h.vendor)}</td><td><small>${escapeHtml(h.itemId)}</small><br><strong>${escapeHtml(h.itemName)}</strong></td><td>$${h.oldPrice} → <strong>$${h.newPrice}</strong></td><td><span class="badge ${h.diff > 0 ? 'badge-up' : 'badge-down'}">${sign}$${h.diff}${h.diffPct !== null ? ` (${sign}${h.diffPct}%)` : ''}</span></td><td>${escapeHtml(h.source)}</td><td><small>${escapeHtml(h.note || '-')}</small></td></tr>`; }).join('')}</tbody></table>`;
}
document.getElementById('btn-export-price-history').addEventListener('click', () => {
  if (!currentIsSuperAdmin) return alert('權限不足！');
  const rows = getFilteredPriceHistory().map(h => ({ '異動時間': h.changedAtStr, '廠商': h.vendor, '商品編號': h.itemId, '品名': h.itemName, '舊單價': h.oldPrice, '新單價': h.newPrice, '漲跌金額': h.diff, '漲跌幅(%)': h.diffPct ?? '', '來源': h.source, '備註': h.note || '', '操作人員': h.updatedBy || '' }));
  if (!rows.length) return alert('無資料可匯出');
  const wb = window.XLSX.utils.book_new(); window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(rows), '價格浮動紀錄');
  window.XLSX.writeFile(wb, `價格浮動紀錄_${new Date().toISOString().split('T')[0]}.xlsx`);
});

// 叫貨事件綁定
const supplyTomorrow = new Date(); supplyTomorrow.setDate(supplyTomorrow.getDate() + 1);
document.getElementById('order-delivery-date').value = supplyTomorrow.toISOString().split('T')[0];
document.getElementById('order-store-select').addEventListener('change', () => { updateSupplyStoreInfo(); checkDeliveryDay(); });
document.getElementById('order-delivery-date').addEventListener('change', checkDeliveryDay);
document.getElementById('order-vendor-select').addEventListener('change', () => { renderOrderProducts(); checkDeliveryDay(); });
document.getElementById('order-product-search').addEventListener('input', renderOrderProducts);
document.getElementById('hist-store-filter').addEventListener('change', renderSupplyOrders);
document.getElementById('hist-vendor-filter').addEventListener('change', renderSupplyOrders);
document.getElementById('hist-status-filter').addEventListener('change', renderSupplyOrders);
document.getElementById('hist-date-start').addEventListener('change', renderSupplyOrders);
document.getElementById('hist-date-end').addEventListener('change', renderSupplyOrders);
document.getElementById('btn-refresh-supply').addEventListener('click', loadSupplyData);
document.getElementById('manage-vendor-select').addEventListener('change', renderManageProducts);
document.getElementById('manage-product-search').addEventListener('input', renderManageProducts);
document.getElementById('manage-status-filter').addEventListener('change', renderManageProducts);
document.getElementById('ph-vendor-filter').addEventListener('change', renderPriceHistory);
document.getElementById('ph-source-filter').addEventListener('change', renderPriceHistory);
document.getElementById('ph-search').addEventListener('input', renderPriceHistory);

// ==========================================
// 9. 頁籤 7：💰 每日報帳（含公式勾選試算 & 老闆刪除權限）
// ==========================================
function refreshDailyReportStoreDropdowns() {
  const accessible = getAccessibleSupplyStores(false);
  const drSel = document.getElementById('dr-store-select');
  const filterSel = document.getElementById('dr-filter-store');
  if (!drSel || !filterSel) return;

  const prevDr = drSel.value;
  drSel.innerHTML = accessible.length
    ? accessible.map(s => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)} (${escapeHtml(s.id)})</option>`).join('')
    : '<option value="">無授權門市</option>';
  if (accessible.some(s => s.id === prevDr)) drSel.value = prevDr;

  const prevFilter = filterSel.value;
  if (currentIsSuperAdmin) {
    filterSel.innerHTML = '<option value="all">全部分店</option>' +
      Object.values(supplyStores).map(s => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)} (${escapeHtml(s.id)})</option>`).join('');
  } else {
    filterSel.innerHTML = (accessible.length > 1 ? '<option value="all">所有授權分店</option>' : '') +
      accessible.map(s => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)} (${escapeHtml(s.id)})</option>`).join('');
  }
  if (Array.from(filterSel.options).some(o => o.value === prevFilter)) filterSel.value = prevFilter;
}

function updateDailyReportPreview() {
  const num = (id) => Math.max(0, Number(document.getElementById(id)?.value) || 0);
  const totalIncome = num('dr-cash') + num('dr-epay') + num('dr-delivery') + num('dr-other-income');
  const totalExpense = num('dr-purchase') + num('dr-misc');
  const net = totalIncome - totalExpense;
  document.getElementById('dr-preview-income').innerText = `$${totalIncome.toLocaleString()}`;
  document.getElementById('dr-preview-expense').innerText = `$${totalExpense.toLocaleString()}`;
  document.getElementById('dr-preview-net').innerText = `$${net.toLocaleString()}`;
}

async function fetchDailySystemHint(autoFill = false) {
  const storeId = document.getElementById('dr-store-select').value;
  const dateStr = document.getElementById('dr-date').value;
  const hintEl = document.getElementById('dr-system-hint');
  if (!storeId || !dateStr) return;

  try {
    const ordersSnap = await getDocs(query(collection(db, "orders"), where("storeId", "==", storeId)));
    let onlineTotal = 0;
    ordersSnap.forEach(d => {
      const o = d.data();
      if (o.status === 'finished' && (o.pickupTime || '').startsWith(dateStr)) {
        onlineTotal += Number(o.finalTotal ?? o.totalAmount ?? 0);
      }
    });

    const receivedSupplyTotal = supplyOrders
      .filter(o => o.storeId === storeId && o.deliveryDate === dateStr && o.status === '已收貨')
      .reduce((s, o) => s + (Number(o.grandTotal) || 0), 0);

    hintEl.innerHTML = `💡 系統參考：當日已完成線上訂單 <strong>$${onlineTotal.toLocaleString()}</strong> ｜ 當日已收貨叫貨單 <strong>$${receivedSupplyTotal.toLocaleString()}</strong>`;

    if (autoFill) {
      document.getElementById('dr-purchase').value = receivedSupplyTotal;
      if (onlineTotal > 0 && Number(document.getElementById('dr-cash').value) === 0) {
        document.getElementById('dr-cash').value = onlineTotal;
      }
      updateDailyReportPreview();
    }
  } catch (err) {
    console.error("讀取當日系統參考金額失敗", err);
  }
}

async function loadDailyReports() {
  refreshDailyReportStoreDropdowns();
  const dateInput = document.getElementById('dr-date');
  if (!dateInput.value) dateInput.value = new Date().toLocaleDateString('en-CA');

  try {
    const allowed = currentAdminData.allowedStores || [];
    const q = (!currentIsSuperAdmin && !allowed.includes('ALL') && allowed.length > 0)
      ? query(collection(db, "daily_reports"), where("storeId", "in", allowed.slice(0, 10)))
      : collection(db, "daily_reports");
    const snap = await getDocs(q);
    dailyReportsList = snap.docs
      .map(d => ({ docId: d.id, ...d.data() }))
      .filter(r => hasStoreAccess(r.storeId))
      .sort((a, b) => (b.reportDate || '').localeCompare(a.reportDate || ''));
    renderDailyReportsList();
    fetchDailySystemHint(false);
  } catch (err) {
    console.error("載入每日報帳失敗", err);
    document.getElementById('dr-history-list').innerHTML = '<p style="color:#c62828;">載入失敗，請確認 firestore.rules 已新增 daily_reports 規則。</p>';
  }
}

function getFilteredDailyReports() {
  const sFilter = document.getElementById('dr-filter-store').value;
  const start = document.getElementById('dr-filter-start').value;
  const end = document.getElementById('dr-filter-end').value;
  return dailyReportsList.filter(r => {
    if (!hasStoreAccess(r.storeId)) return false;
    if (sFilter && sFilter !== 'all' && r.storeId !== sFilter) return false;
    if (start && (r.reportDate || '') < start) return false;
    if (end && (r.reportDate || '') > end) return false;
    return true;
  });
}

function getSelectedIncomeFields() {
  return Array.from(document.querySelectorAll('.dr-formula-cb:checked')).map(cb => cb.value);
}

function calcFormulaIncome(report, fields) {
  return fields.reduce((sum, key) => sum + (Number(report[key]) || 0), 0);
}

function renderDailyReportsList() {
  const rows = getFilteredDailyReports();
  const fields = getSelectedIncomeFields();
  const labelMap = {
    cashSales: '現金',
    epaySales: '電支',
    deliverySales: '外送',
    otherIncome: '其他'
  };
  const formulaLabel = fields.length > 0 ? fields.map(f => labelMap[f]).join(' + ') : '未選取';

  const sumIn = rows.reduce((s, r) => s + calcFormulaIncome(r, fields), 0);
  const sumOut = rows.reduce((s, r) => s + (Number(r.totalExpense) || 0), 0);

  document.getElementById('dr-stat-count').innerText = rows.length;
  document.getElementById('dr-stat-income').innerText = `$${sumIn.toLocaleString()}`;
  document.getElementById('dr-stat-expense').innerText = `$${sumOut.toLocaleString()}`;
  document.getElementById('dr-stat-net').innerText = `$${(sumIn - sumOut).toLocaleString()}`;

  const wrap = document.getElementById('dr-history-list');
  if (rows.length === 0) {
    wrap.innerHTML = '<p style="color:#666; text-align:center; padding:16px;">查無符合條件的報帳紀錄。</p>';
    return;
  }

  wrap.innerHTML = `<table>
    <thead>
      <tr>
        <th>日期</th>
        <th>門市</th>
        <th>選取收入<br><small style="color:#155724; font-weight:normal;">(${formulaLabel})</small></th>
        <th>總支出</th>
        <th>結餘</th>
        <th>備註 / 填報人</th>
        <th>操作</th>
      </tr>
    </thead>
    <tbody>
      ${rows.map(r => {
        const selectedIncome = calcFormulaIncome(r, fields);
        const totalExpense = Number(r.totalExpense) || 0;
        const net = selectedIncome - totalExpense;
        const deleteBtn = currentIsSuperAdmin
          ? `<button class="btn-danger btn-sm" data-delete-dr="${escapeHtml(r.docId)}" style="margin-left:4px;">🗑️ 刪除</button>`
          : '';
        return `
        <tr>
          <td><strong>${escapeHtml(r.reportDate)}</strong></td>
          <td>${escapeHtml(r.storeName || r.storeId)}</td>
          <td style="color:#155724;">
            <strong>$${selectedIncome.toLocaleString()}</strong>
            <br><small style="color:#666;">原總收 $${Number(r.totalIncome || 0).toLocaleString()}</small>
          </td>
          <td style="color:#c62828;">$${totalExpense.toLocaleString()}</td>
          <td><strong style="color:#007bff;">$${net.toLocaleString()}</strong></td>
          <td><small>${escapeHtml(r.note || '-')}<br>填報：${escapeHtml(r.updatedBy || '-')}</small></td>
          <td style="white-space:nowrap;">
            <button class="btn-warning btn-sm" data-edit-dr="${escapeHtml(r.docId)}">帶入修改</button>
            ${deleteBtn}
          </td>
        </tr>`;
      }).join('')}
    </tbody></table>`;
}

document.getElementById('btn-dr-save').addEventListener('click', async () => {
  const storeId = document.getElementById('dr-store-select').value;
  const reportDate = document.getElementById('dr-date').value;
  if (!storeId || !reportDate) return alert('請選擇門市與報帳日期！');
  if (!hasStoreAccess(storeId)) return alert('權限不足：無法填報非授權門市！');

  const num = (id) => Math.max(0, Number(document.getElementById(id).value) || 0);
  const cashSales = num('dr-cash'), epaySales = num('dr-epay'), deliverySales = num('dr-delivery'), otherIncome = num('dr-other-income');
  const purchaseExpense = num('dr-purchase'), miscExpense = num('dr-misc');
  const totalIncome = cashSales + epaySales + deliverySales + otherIncome;
  const totalExpense = purchaseExpense + miscExpense;
  const netAmount = totalIncome - totalExpense;
  const docId = `${storeId}_${reportDate}`;

  const payload = {
    storeId,
    storeName: supplyStores[storeId]?.name || storeId,
    reportDate,
    cashSales, epaySales, deliverySales, otherIncome,
    purchaseExpense, miscExpense,
    totalIncome, totalExpense, netAmount,
    note: document.getElementById('dr-note').value.trim(),
    updatedBy: currentAdminData.name || currentAdminData.role,
    updatedAt: serverTimestamp()
  };

  try {
    await setDoc(doc(db, "daily_reports", docId), payload, { merge: true });
    alert(`✅ 已儲存 ${payload.storeName}（${reportDate}）每日報帳！`);
    await loadDailyReports();
  } catch (err) {
    alert('儲存失敗：' + err.message);
  }
});

document.getElementById('dr-history-list').addEventListener('click', async (e) => {
  const delBtn = e.target.closest('button[data-delete-dr]');
  if (delBtn) {
    if (!currentIsSuperAdmin) return alert('權限不足：僅限總部最高權限可刪除報帳紀錄！');
    const docId = delBtn.dataset.deleteDr;
    const r = dailyReportsList.find(x => x.docId === docId);
    if (!r) return;
    if (!confirm(`⚠️ 確定要永久刪除「${r.storeName || r.storeId}」於 ${r.reportDate} 的報帳紀錄嗎？此操作無法復原。`)) return;

    delBtn.disabled = true;
    try {
      await deleteDoc(doc(db, "daily_reports", docId));
      dailyReportsList = dailyReportsList.filter(x => x.docId !== docId);
      renderDailyReportsList();
      alert(`🗑️ 已刪除 ${r.storeName || r.storeId}（${r.reportDate}）的報帳紀錄！`);
    } catch (err) {
      alert('刪除失敗：' + err.message);
      delBtn.disabled = false;
    }
    return;
  }

  const btn = e.target.closest('button[data-edit-dr]');
  if (!btn) return;
  const r = dailyReportsList.find(x => x.docId === btn.dataset.editDr);
  if (!r) return;
  document.getElementById('dr-store-select').value = r.storeId;
  document.getElementById('dr-date').value = r.reportDate;
  document.getElementById('dr-cash').value = r.cashSales || 0;
  document.getElementById('dr-epay').value = r.epaySales || 0;
  document.getElementById('dr-delivery').value = r.deliverySales || 0;
  document.getElementById('dr-other-income').value = r.otherIncome || 0;
  document.getElementById('dr-purchase').value = r.purchaseExpense || 0;
  document.getElementById('dr-misc').value = r.miscExpense || 0;
  document.getElementById('dr-note').value = r.note || '';
  updateDailyReportPreview();
  fetchDailySystemHint(false);
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

document.getElementById('btn-dr-export').addEventListener('click', () => {
  const fields = getSelectedIncomeFields();
  const rows = getFilteredDailyReports().map(r => {
    const selectedIncome = calcFormulaIncome(r, fields);
    return {
      '日期': r.reportDate, '門市': r.storeName || r.storeId,
      '現金營收': r.cashSales || 0, '電子支付': r.epaySales || 0,
      '外送平台': r.deliverySales || 0, '其他收入': r.otherIncome || 0,
      '總收入': r.totalIncome || 0,
      '公式選取收入': selectedIncome,
      '現金進貨支出': r.purchaseExpense || 0, '雜支/零用金': r.miscExpense || 0,
      '總支出': r.totalExpense || 0,
      '當日結餘(原)': r.netAmount || 0,
      '結餘(選取收入-支出)': selectedIncome - (Number(r.totalExpense) || 0),
      '備註': r.note || '', '填報人': r.updatedBy || ''
    };
  });
  if (!rows.length) return alert('目前無資料可匯出。');
  const wb = window.XLSX.utils.book_new();
  window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(rows), '每日報帳');
  window.XLSX.writeFile(wb, `每日報帳_${new Date().toLocaleDateString('en-CA')}.xlsx`);
});

['dr-cash', 'dr-epay', 'dr-delivery', 'dr-other-income', 'dr-purchase', 'dr-misc'].forEach(id => {
  document.getElementById(id).addEventListener('input', updateDailyReportPreview);
});
document.querySelectorAll('.dr-formula-cb').forEach(cb => {
  cb.addEventListener('change', renderDailyReportsList);
});
document.getElementById('btn-dr-autofill').addEventListener('click', () => fetchDailySystemHint(true));
document.getElementById('dr-store-select').addEventListener('change', () => fetchDailySystemHint(false));
document.getElementById('dr-date').addEventListener('change', () => fetchDailySystemHint(false));
document.getElementById('dr-filter-store').addEventListener('change', renderDailyReportsList);
document.getElementById('dr-filter-start').addEventListener('change', renderDailyReportsList);
document.getElementById('dr-filter-end').addEventListener('change', renderDailyReportsList);
document.getElementById('btn-dr-reload').addEventListener('click', loadDailyReports);

// ==========================================
// 10. 頁籤 8：等級、成就與優惠券設定（老闆專屬）
// ==========================================
async function loadMarketingConfig() {
  try {
    const snap = await getDoc(doc(db, "config", "marketing"));
    if (snap.exists()) {
      const data = snap.data();
      marketingConfig = {
        levels: data.levels || marketingConfig.levels,
        achievements: data.achievements || marketingConfig.achievements,
        monthlyCoupons: data.monthlyCoupons || {},
        birthdayCoupon: data.birthdayCoupon || marketingConfig.birthdayCoupon
      };
    }
  } catch (err) {
    console.error("讀取行銷設定失敗", err);
  }
  if (currentIsSuperAdmin) {
    renderLevelConfigRows();
    renderAchievementConfigRows();
    const currentMonth = String(new Date().getMonth() + 1);
    document.getElementById('mk-month-select').value = currentMonth;
    loadMonthCouponForm(currentMonth);
    loadBirthdayCouponForm();
  }
}

function renderLevelConfigRows() {
  const container = document.getElementById('level-config-list');
  container.innerHTML = '';
  (marketingConfig.levels || []).forEach(lv => appendLevelRow(lv));
}

function appendLevelRow(lv = {}) {
  const container = document.getElementById('level-config-list');
  const row = document.createElement('div');
  row.className = 'level-row';
  row.innerHTML = `
    <input type="text" class="lv-name" placeholder="稱號" value="${lv.name || ''}">
    <input type="number" class="lv-threshold" placeholder="金額" min="0" value="${lv.threshold ?? 0}">
    <input type="text" class="lv-ctitle" placeholder="升級券名稱 (可留空)" value="${lv.couponTitle || ''}">
    <select class="lv-ctype">
      <option value="discount" ${lv.couponType !== 'item' ? 'selected' : ''}>折抵現金</option>
      <option value="item" ${lv.couponType === 'item' ? 'selected' : ''}>贈送餐點</option>
    </select>
    <input type="text" class="lv-cval" placeholder="折抵金額/贈品" value="${lv.couponValue ?? ''}">
    <input type="number" class="lv-minspend" placeholder="低消" min="0" value="${lv.minSpend ?? 0}">
    <input type="number" class="lv-days" placeholder="天數" min="1" value="${lv.validDays ?? 30}">
    <button type="button" class="btn-danger btn-remove-row" style="padding: 6px 10px;">✕</button>`;
  row.querySelector('.btn-remove-row').addEventListener('click', () => row.remove());
  container.appendChild(row);
}

document.getElementById('btn-add-level-row').addEventListener('click', () => appendLevelRow());
document.getElementById('btn-save-levels').addEventListener('click', async () => {
  const levels = [];
  document.querySelectorAll('#level-config-list .level-row').forEach(row => {
    const name = row.querySelector('.lv-name').value.trim();
    if (!name) return;
    levels.push({
      name, threshold: Math.max(0, parseInt(row.querySelector('.lv-threshold').value, 10) || 0),
      couponTitle: row.querySelector('.lv-ctitle').value.trim(), couponType: row.querySelector('.lv-ctype').value,
      couponValue: row.querySelector('.lv-cval').value.trim(), minSpend: Math.max(0, parseInt(row.querySelector('.lv-minspend').value, 10) || 0),
      validDays: Math.max(1, parseInt(row.querySelector('.lv-days').value, 10) || 30)
    });
  });
  levels.sort((a, b) => a.threshold - b.threshold);
  try {
    await setDoc(doc(db, "config", "marketing"), { levels }, { merge: true });
    marketingConfig.levels = levels; renderLevelConfigRows(); renderMembersList();
    alert("💾 會員等級與升級優待券已儲存！");
  } catch (err) { alert("儲存失敗，請確認您擁有總部老闆權限。"); }
});

function renderAchievementConfigRows() {
  const container = document.getElementById('achievement-config-list');
  container.innerHTML = '';
  (marketingConfig.achievements || []).forEach(ach => appendAchievementRow(ach));
}
function appendAchievementRow(ach = {}) {
  const container = document.getElementById('achievement-config-list');
  const row = document.createElement('div'); row.className = 'ach-row';
  row.innerHTML = `
    <input type="text" class="ach-icon" placeholder="圖示" value="${ach.icon || '🏆'}" style="text-align: center;">
    <input type="text" class="ach-name" placeholder="成就名稱" value="${ach.name || ''}">
    <input type="number" class="ach-threshold" placeholder="達標累積金額" min="0" value="${ach.threshold ?? 0}">
    <button type="button" class="btn-danger btn-remove-row" style="padding: 6px 10px;">✕</button>`;
  row.querySelector('.btn-remove-row').addEventListener('click', () => row.remove());
  container.appendChild(row);
}
document.getElementById('btn-add-ach-row').addEventListener('click', () => appendAchievementRow());
document.getElementById('btn-save-achievements').addEventListener('click', async () => {
  const achievements = [];
  document.querySelectorAll('#achievement-config-list .ach-row').forEach(row => {
    const name = row.querySelector('.ach-name').value.trim();
    if (!name) return;
    achievements.push({ icon: row.querySelector('.ach-icon').value.trim() || '🏆', name, threshold: Math.max(0, parseInt(row.querySelector('.ach-threshold').value, 10) || 0) });
  });
  achievements.sort((a, b) => a.threshold - b.threshold);
  try {
    await setDoc(doc(db, "config", "marketing"), { achievements }, { merge: true });
    marketingConfig.achievements = achievements; renderAchievementConfigRows();
    alert("💾 金額成就徽章已儲存！");
  } catch (err) { alert("儲存失敗，請確認總部老闆權限。"); }
});

function loadMonthCouponForm(monthStr) {
  const cfg = (marketingConfig.monthlyCoupons || {})[monthStr] || {};
  document.getElementById('mk-month-enabled').checked = cfg.enabled === true;
  document.getElementById('mk-month-weekday-only').checked = cfg.weekdayOnly === true;
  document.getElementById('mk-month-title').value = cfg.title || '';
  document.getElementById('mk-month-type').value = cfg.type || 'discount';
  document.getElementById('mk-month-value').value = cfg.value || '';
  document.getElementById('mk-month-minspend').value = cfg.minSpend ?? 100;
  document.getElementById('mk-month-days').value = cfg.validDays ?? 14;
}
document.getElementById('mk-month-select').addEventListener('change', (e) => loadMonthCouponForm(e.target.value));
function getMonthCouponFormData() {
  return {
    enabled: document.getElementById('mk-month-enabled').checked, weekdayOnly: document.getElementById('mk-month-weekday-only').checked,
    title: document.getElementById('mk-month-title').value.trim(), type: document.getElementById('mk-month-type').value,
    value: document.getElementById('mk-month-value').value.trim(), minSpend: Math.max(0, parseInt(document.getElementById('mk-month-minspend').value, 10) || 0),
    validDays: Math.max(1, parseInt(document.getElementById('mk-month-days').value, 10) || 14)
  };
}
document.getElementById('btn-save-month-coupon').addEventListener('click', async () => {
  const monthStr = document.getElementById('mk-month-select').value, formData = getMonthCouponFormData();
  if (formData.enabled && !formData.title) return alert("請填寫優待券名稱！");
  try {
    marketingConfig.monthlyCoupons[monthStr] = formData;
    await setDoc(doc(db, "config", "marketing"), { monthlyCoupons: marketingConfig.monthlyCoupons }, { merge: true });
    alert(`💾 ${monthStr} 月份優待券設定已儲存！`);
  } catch (err) { alert("儲存失敗，請確認總部老闆權限。"); }
});
document.getElementById('btn-push-month-coupon').addEventListener('click', async () => {
  const monthStr = document.getElementById('mk-month-select').value, formData = getMonthCouponFormData();
  if (!formData.title || !formData.value) return alert("請先填寫完整的優待券名稱與折抵/贈品內容！");
  const normalMembers = allMembersList.filter(m => m.isBlacklisted !== true);
  if (normalMembers.length === 0) return alert("目前沒有可派發的正常會員。");
  if (!confirm(`確定要立即將「${formData.title}」派發給全品牌 ${normalMembers.length} 位正常會員嗎？`)) return;
  const btn = document.getElementById('btn-push-month-coupon'); btn.disabled = true; btn.innerText = "派發中...";
  try {
    const couponId = `monthly_${new Date().getFullYear()}_${monthStr.padStart(2, '0')}`;
    const expireDate = new Date(); expireDate.setDate(expireDate.getDate() + formData.validDays);
    for (let i = 0; i < normalMembers.length; i += 400) {
      const batch = writeBatch(db);
      normalMembers.slice(i, i + 400).forEach(m => {
        batch.set(doc(db, "users", m.uid, "coupons", couponId), {
          title: formData.title, type: formData.type, value: formData.type === 'discount' ? (parseInt(formData.value, 10) || 0) : formData.value,
          minSpend: formData.minSpend, weekdayOnly: formData.weekdayOnly, isUsed: false, expiresAt: expireDate.toISOString(), createdAt: serverTimestamp()
        }, { merge: true });
      });
      await batch.commit();
    }
    alert(`🚀 派發成功！已發送給 ${normalMembers.length} 位會員。`);
  } catch (err) { alert("派發失敗：" + err.message); }
  finally { btn.disabled = false; btn.innerText = "🚀 立即批次派發給所有正常會員"; }
});

function loadBirthdayCouponForm() {
  const bday = marketingConfig.birthdayCoupon || {};
  document.getElementById('mk-bday-enabled').checked = bday.enabled === true;
  document.getElementById('mk-bday-title').value = bday.title || '壽星專屬生日禮';
  document.getElementById('mk-bday-type').value = bday.type || 'discount';
  document.getElementById('mk-bday-value').value = bday.value || '30';
  document.getElementById('mk-bday-minspend').value = bday.minSpend ?? 100;
}
document.getElementById('btn-save-bday-coupon').addEventListener('click', async () => {
  const birthdayCoupon = {
    enabled: document.getElementById('mk-bday-enabled').checked, title: document.getElementById('mk-bday-title').value.trim() || '壽星專屬生日禮',
    type: document.getElementById('mk-bday-type').value, value: document.getElementById('mk-bday-value').value.trim(),
    minSpend: Math.max(0, parseInt(document.getElementById('mk-bday-minspend').value, 10) || 0)
  };
  try {
    await setDoc(doc(db, "config", "marketing"), { birthdayCoupon }, { merge: true });
    marketingConfig.birthdayCoupon = birthdayCoupon; alert("🎂 壽星生日禮設定已儲存！");
  } catch (err) { alert("儲存失敗，請確認總部老闆權限。"); }
});

// ==========================================
// 11. 頁籤 9：門市與店長權限管理（老闆專屬）
// ==========================================
async function loadSystemManagementData() {
  await renderBranchesManageList();
  await renderAdminsManageList();
}

async function renderBranchesManageList() {
  const snap = await getDocs(collection(db, "branches"));
  allBranchesCache = [];
  snap.forEach(d => {
    const data = d.data();
    allBranchesCache.push({ id: d.id, name: data.info?.name || d.id, isActive: data.info?.isActive !== false });
  });

  const cbContainer = document.getElementById('new-mgr-stores-checkboxes');
  if (cbContainer) {
    cbContainer.innerHTML = allBranchesCache.map(b => `
      <label style="cursor: pointer; background: white; padding: 5px 10px; border: 1px solid #ddd; border-radius: 4px; font-size: 0.92em;">
        <input type="checkbox" class="new-mgr-store-cb" value="${b.id}"> ${b.name} (${b.id})
      </label>`).join('');
  }

  const listEl = document.getElementById('branches-manage-list');
  if (!listEl) return;
  const baseUrl = window.location.href.replace(/admin\.html.*$/, 'index.html');
  if (allBranchesCache.length === 0) { listEl.innerHTML = '<p style="color: #999; text-align: center;">尚未建立任何分店</p>'; return; }
  listEl.innerHTML = allBranchesCache.map(b => `
    <div style="display: flex; justify-content: space-between; align-items: center; padding: 12px; border: 1px solid #eee; border-radius: 6px; margin-bottom: 8px; background: ${b.isActive ? '#fff' : '#f8f9fa'}; flex-wrap: wrap; gap: 10px;">
      <div>
        <strong style="font-size: 1.05em;">${b.name}</strong> <span style="color: #666; font-size: 0.9em;">(${b.id})</span>
        <span style="margin-left: 8px; padding: 2px 8px; border-radius: 10px; font-size: 0.8em; background: ${b.isActive ? '#d4edda' : '#f8d7da'}; color: ${b.isActive ? '#155724' : '#721c24'};">${b.isActive ? '客人端顯示中' : '已隱藏'}</span>
        <div style="font-size: 0.85em; color: #007bff; margin-top: 4px; word-break: break-all;">專屬點餐網址：${baseUrl}?store=${encodeURIComponent(b.id)}</div>
      </div>
      <button class="btn-toggle-branch" data-id="${b.id}" data-active="${b.isActive}" style="background: ${b.isActive ? '#6c757d' : '#28a745'};">${b.isActive ? '從客人端隱藏' : '重新開放顯示'}</button>
    </div>`).join('');
}

document.getElementById('branches-manage-list').addEventListener('click', async (e) => {
  const btn = e.target.closest('.btn-toggle-branch');
  if (!btn) return;
  try {
    await updateDoc(doc(db, "branches", btn.dataset.id), { "info.isActive": btn.dataset.active !== 'true' });
    await renderBranchesManageList();
    await loadSupplyData();
  } catch (err) { alert("操作失敗，請確認權限。"); }
});

document.getElementById('btn-create-branch').addEventListener('click', async () => {
  const id = document.getElementById('new-branch-id').value.trim();
  const name = document.getElementById('new-branch-name').value.trim();
  if (!id || !name) return alert("請填寫門市代碼與顯示名稱！");
  if (id.includes('/')) return alert("門市代碼不可包含斜線 /");
  try {
    await setDoc(doc(db, "branches", id), { info: { name, isActive: true }, settings: { isOpen: false, mode: "weekday", slotQuota: 5 }, createdAt: serverTimestamp() }, { merge: true });
    document.getElementById('new-branch-id').value = ''; document.getElementById('new-branch-name').value = '';
    alert(`🎉 新分店「${name} (${id})」已建立！已同步至叫貨門市與報帳清單。`);
    await refreshBossStoreSelect();
    await loadSystemManagementData();
    await loadSupplyData();
  } catch (err) { alert("建立失敗，請確認總部老闆權限。"); }
});

document.getElementById('btn-create-manager').addEventListener('click', async () => {
  const name = document.getElementById('new-mgr-name').value.trim();
  const account = document.getElementById('new-mgr-account').value.trim();
  const password = document.getElementById('new-mgr-password').value;
  const checkedStores = Array.from(document.querySelectorAll('.new-mgr-store-cb:checked')).map(cb => cb.value);
  if (!name || !account || !password) return alert("請完整填寫店長稱呼、帳號與密碼！");
  if (password.length < 6) return alert("密碼長度至少需要 6 碼！");
  if (checkedStores.length === 0) return alert("請至少勾選一間授權門市！");

  const btn = document.getElementById('btn-create-manager');
  btn.disabled = true; btn.innerText = "建立中...";
  const secondaryApp = initializeApp(firebaseConfig, `SecondaryApp_${Date.now()}`);
  const secondaryAuth = getAuth(secondaryApp);
  try {
    const email = formatAccountToEmail(account);
    const userCred = await createUserWithEmailAndPassword(secondaryAuth, email, password);
    await signOut(secondaryAuth);
    await setDoc(doc(db, "admins", userCred.user.uid), { name, account, email, role: "manager", allowedStores: checkedStores, createdAt: serverTimestamp() });
    alert(`✅ 店長帳號建立成功！\n\n稱呼：${name}\n登入帳號：${account}\n密碼：${password}\n授權門市：${checkedStores.join(', ')}`);
    document.getElementById('new-mgr-name').value = ''; document.getElementById('new-mgr-account').value = ''; document.getElementById('new-mgr-password').value = '';
    document.querySelectorAll('.new-mgr-store-cb').forEach(cb => cb.checked = false);
    await renderAdminsManageList();
  } catch (err) {
    alert(err.code === 'auth/email-already-in-use' ? "這個帳號已經被使用過了，請換一個帳號名稱！" : "建立失敗：" + err.message);
  } finally {
    await deleteApp(secondaryApp);
    btn.disabled = false; btn.innerText = "✅ 建立店長並發放權限";
  }
});

async function renderAdminsManageList() {
  const listEl = document.getElementById('admins-manage-list');
  if (!listEl) return;
  const snap = await getDocs(collection(db, "admins"));
  listEl.innerHTML = '';
  snap.forEach(docSnap => {
    const uid = docSnap.id, data = docSnap.data(), isBoss = data.role === 'super_admin', stores = data.allowedStores || [];
    const storeCheckboxes = !isBoss ? allBranchesCache.map(b => `
      <label style="margin-right: 10px; font-size: 0.9em; cursor: pointer;">
        <input type="checkbox" class="edit-store-cb-${uid}" value="${b.id}" ${stores.includes(b.id) ? 'checked' : ''}> ${b.name} (${b.id})
      </label>`).join('') : '<span style="color: #856404;">全品牌所有門市 ＋ 叫貨管理、每日報帳、等級優惠券與系統管理權限</span>';
    const card = document.createElement('div');
    card.style.cssText = `border: 1px solid #dee2e6; border-radius: 8px; padding: 12px; margin-bottom: 10px; background: ${isBoss ? '#fffdf0' : '#fff'};`;
    card.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; flex-wrap: wrap; gap: 8px;">
        <div><strong>${isBoss ? '👑 ' : '🧑‍💼 '}${data.name || '未命名'}</strong> <span style="color: #666; font-size: 0.9em; margin-left: 6px;">帳號：${data.account || data.email || 'Google 登入'}</span></div>
        ${!isBoss ? `<div style="display: flex; gap: 8px;"><button class="btn-save-mgr-stores" data-uid="${uid}" style="font-size: 0.85em; padding: 5px 10px;">💾 儲存門市權限</button><button class="btn-danger btn-revoke-mgr" data-uid="${uid}" data-name="${data.name || '此店長'}" style="font-size: 0.85em; padding: 5px 10px;">🗑️ 移除權限</button></div>` : '<span style="background: #ffc107; color: #222; padding: 2px 8px; border-radius: 4px; font-size: 0.8em; font-weight: bold;">總部老闆</span>'}
      </div>
      <div style="background: #f8f9fa; padding: 8px; border-radius: 4px;">${storeCheckboxes}</div>`;
    listEl.appendChild(card);
  });
}

document.getElementById('admins-manage-list').addEventListener('click', async (e) => {
  const saveBtn = e.target.closest('.btn-save-mgr-stores');
  if (saveBtn) {
    const uid = saveBtn.dataset.uid;
    const newStores = Array.from(document.querySelectorAll(`.edit-store-cb-${uid}:checked`)).map(cb => cb.value);
    if (newStores.length === 0) return alert("請至少勾選一間門市（若要停權請按右側「移除權限」）");
    try { await updateDoc(doc(db, "admins", uid), { allowedStores: newStores }); alert("✅ 門市權限已更新！"); }
    catch (err) { alert("更新失敗"); }
    return;
  }
  const revokeBtn = e.target.closest('.btn-revoke-mgr');
  if (revokeBtn) {
    if (!confirm(`確定要移除「${revokeBtn.dataset.name}」的管理員權限嗎？`)) return;
    try { await deleteDoc(doc(db, "admins", revokeBtn.dataset.uid)); alert(`已移除「${revokeBtn.dataset.name}」的權限！`); await renderAdminsManageList(); }
    catch (err) { alert("移除失敗"); }
  }
});