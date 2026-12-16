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

// ==========================================
// 全域狀態與預設資料
// ==========================================
let currentStoreId = null;
let currentIsSuperAdmin = false;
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

// 00:00 ~ 23:30 每半小時時段陣列（24 小時全天候測試用）
const timeSlotsList = [];
for (let h = 0; h <= 23; h++) {
  timeSlotsList.push(`${String(h).padStart(2, '0')}:00`);
  timeSlotsList.push(`${String(h).padStart(2, '0')}:30`);
}

// 預設行銷設定（首次載入若資料庫尚無資料時使用）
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
  birthdayCoupon: {
    enabled: false,
    title: "壽星專屬生日禮",
    type: "discount",
    value: "30",
    minSpend: 100
  }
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

// ==========================================
// 1. 分頁切換邏輯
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
    const email = formatAccountToEmail(account);
    await signInWithEmailAndPassword(auth, email, password);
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

      const marketingTabBtn = document.getElementById('tab-btn-marketing');
      const systemTabBtn = document.getElementById('tab-btn-system');
      const welcomeMsg = document.getElementById('welcome-msg');

      await loadMarketingConfig();

      if (currentIsSuperAdmin) {
        marketingTabBtn.classList.remove('hidden');
        systemTabBtn.classList.remove('hidden');
        welcomeMsg.innerText = `歡迎，${adminData.name || '老闆'}（👑 總部老闆）`;

        loginSection.classList.add('hidden');
        adminDashboard.classList.remove('hidden');

        await refreshBossStoreSelect(adminData.allowedStores || []);
        await loadSystemManagementData();
      } else {
        marketingTabBtn.classList.add('hidden');
        systemTabBtn.classList.add('hidden');
        switchTab('pane-menu');
        welcomeMsg.innerText = `歡迎，${adminData.name || '店長'}（🧑‍💼 分店店長）`;

        const allowedStores = adminData.allowedStores || [];
        if (allowedStores.length === 0) {
          alert("登入失敗：您尚未被指派任何門市權限！");
          await signOut(auth);
          return;
        }

        loginSection.classList.add('hidden');
        adminDashboard.classList.remove('hidden');

        const branchList = [];
        for (const sid of allowedStores) {
          const bSnap = await getDoc(doc(db, "branches", sid));
          const bName = bSnap.exists() ? (bSnap.data().info?.name || sid) : sid;
          branchList.push({ id: sid, name: bName });
        }
        renderStoreDropdown(branchList);
      }

      loadAllMembers();
    } catch (err) {
      console.error("驗證管理員權限失敗", err);
      alert("驗證權限失敗，請確認 Firestore 規則設定。");
      await signOut(auth);
    }
  } else {
    cleanupListeners();
    currentIsSuperAdmin = false;
    currentStoreId = null;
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

  if (allBranchesCache.length > 0) {
    renderStoreDropdown(allBranchesCache);
  } else if (fallbackStores.length > 0) {
    renderStoreDropdown(fallbackStores.map(id => ({ id, name: id })));
  }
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
// 3. 頁籤 1：菜單管理（含 Excel .xlsx / CSV 匯出與匯入）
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

// 匯出目前分店菜單為 Excel (.xlsx) 或 CSV（欄位完全對齊匯入範本）
function exportCurrentMenu(format = 'xlsx') {
  if (!currentStoreId) return alert("請先選擇門市");
  const items = Object.values(currentMenuMap);
  if (items.length === 0) return alert("目前此門市沒有任何餐點可供匯出！");

  // 依分類與名稱排序，方便新店檢視與修改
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

  if (format === 'csv') {
    window.XLSX.writeFile(workbook, `${safeStoreName}_菜單_${todayStr}.csv`, { bookType: 'csv' });
  } else {
    window.XLSX.writeFile(workbook, `${safeStoreName}_菜單_${todayStr}.xlsx`, { bookType: 'xlsx' });
  }
}

document.getElementById('btn-export-xlsx').addEventListener('click', () => exportCurrentMenu('xlsx'));
document.getElementById('btn-export-csv').addEventListener('click', () => exportCurrentMenu('csv'));

document.getElementById('menu-list').addEventListener('click', async (e) => {
  const editBtn = e.target.closest('.btn-edit-item');
  if (editBtn) {
    openMenuModal(editBtn.dataset.id);
    return;
  }

  const toggleBtn = e.target.closest('.btn-toggle-item');
  if (toggleBtn && currentStoreId) {
    const itemId = toggleBtn.dataset.id;
    const currentStatus = toggleBtn.dataset.status === 'true';
    try {
      await updateDoc(doc(db, "branches", currentStoreId, "menu", itemId), {
        isAvailable: !currentStatus
      });
    } catch (err) {
      console.error("狀態切換失敗", err);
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
document.getElementById('btn-cancel-menu-modal').addEventListener('click', () => {
  document.getElementById('menu-form-modal').classList.add('hidden');
});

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
    if (itemId) {
      await updateDoc(doc(db, "branches", currentStoreId, "menu", itemId), payload);
    } else {
      await addDoc(collection(db, "branches", currentStoreId, "menu"), {
        ...payload,
        isAvailable: true
      });
    }
    document.getElementById('menu-form-modal').classList.add('hidden');
  } catch (err) {
    console.error("儲存餐點失敗", err);
    alert("儲存失敗，請確認網路與權限。");
  } finally {
    btn.disabled = false;
  }
});

// 批次匯入菜單 (SheetJS)
document.getElementById('btn-import').addEventListener('click', () => {
  if (!currentStoreId) return alert("請先選擇門市");

  const fileInput = document.getElementById('file-import');
  const file = fileInput.files[0];
  if (!file) return alert("請先選擇要匯入的檔案 (.xlsx 或 .csv)");

  const btn = document.getElementById('btn-import');
  btn.innerText = "匯入中...";
  btn.disabled = true;

  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      const data = new Uint8Array(e.target.result);
      const workbook = window.XLSX.read(data, { type: 'array' });
      const worksheet = workbook.Sheets[workbook.SheetNames[0]];
      const jsonMenu = window.XLSX.utils.sheet_to_json(worksheet);

      if (jsonMenu.length === 0) {
        alert("檔案內容為空，請確認格式！");
        return;
      }

      if (!confirm(`偵測到 ${jsonMenu.length} 筆餐點。確定要匯入到門市「${currentStoreId}」嗎？`)) {
        return;
      }

      const menuRef = collection(db, "branches", currentStoreId, "menu");
      let successCount = 0;

      for (const item of jsonMenu) {
        const name = item['name'] ? String(item['name']).trim() : '';
        const price = parseInt(item['price'], 10);

        if (name && !isNaN(price)) {
          await addDoc(menuRef, {
            name,
            price,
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
      console.error("匯入失敗", err);
      alert("匯入失敗，請確認檔案格式是否正確。");
    } finally {
      btn.innerText = "執行匯入";
      btn.disabled = false;
    }
  };
  reader.readAsArrayBuffer(file);
});

// ==========================================
// 4. 頁籤 2：時段與產能設定
// ==========================================
function loadTimeslotsData(storeId) {
  if (unsubscribeTimeslots) unsubscribeTimeslots();
  const slotRef = doc(db, "branches", storeId, "settings", "timeslots");

  unsubscribeTimeslots = onSnapshot(slotRef, (snap) => {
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
    div.innerHTML = `
      <span style="font-weight: bold;">${time}</span>
      <input type="number" min="0" class="slot-input" data-mode="${mode}" data-time="${time}" value="${val}">
    `;
    container.appendChild(div);
  });
}

document.getElementById('btn-save-timeslots').addEventListener('click', async () => {
  if (!currentStoreId) return alert("請先選擇門市");

  const btn = document.getElementById('btn-save-timeslots');
  btn.disabled = true;

  const weekday = {};
  const holiday = {};
  document.querySelectorAll('.slot-input').forEach(input => {
    const mode = input.dataset.mode;
    const time = input.dataset.time;
    const val = Math.max(0, parseInt(input.value, 10) || 0);
    if (mode === 'weekday') weekday[time] = val;
    else holiday[time] = val;
  });

  const holidayPreorderOnly = document.getElementById('toggle-holiday-preorder-only').checked;
  const prorateCapacity = document.getElementById('toggle-prorate-capacity').checked;
  const minPrepMinutes = Math.max(0, Math.min(29, parseInt(document.getElementById('input-min-prep-mins').value, 10) || 0));

  try {
    await setDoc(doc(db, "branches", currentStoreId, "settings", "timeslots"), {
      weekday,
      holiday,
      holidayPreorderOnly,
      prorateCapacity,
      minPrepMinutes
    });
    alert("💾 時段產能與營運規則已儲存！");
  } catch (err) {
    console.error("儲存時段失敗", err);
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
  const calendarRef = doc(db, "branches", storeId, "calendar", yearMonth);

  unsubscribeCalendar = onSnapshot(calendarRef, (docSnap) => {
    monthlySettings = docSnap.exists() ? docSnap.data() : {};
    renderCalendarGrid();
  });
}

function renderCalendarGrid() {
  const year = currentViewDate.getFullYear();
  const month = currentViewDate.getMonth();
  document.getElementById('calendar-month-label').innerText = `${year} 年 ${month + 1} 月`;

  const grid = document.getElementById('calendar-grid');
  grid.innerHTML = '';

  ['日', '一', '二', '三', '四', '五', '六'].forEach(d => {
    const div = document.createElement('div');
    div.className = 'day-name';
    div.innerText = d;
    grid.appendChild(div);
  });

  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  for (let i = 0; i < firstDay; i++) {
    const div = document.createElement('div');
    div.className = 'calendar-day other-month';
    grid.appendChild(div);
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

document.getElementById('btn-prev-month').addEventListener('click', () => {
  currentViewDate.setMonth(currentViewDate.getMonth() - 1);
  loadCalendarData();
});

document.getElementById('btn-next-month').addEventListener('click', () => {
  currentViewDate.setMonth(currentViewDate.getMonth() + 1);
  loadCalendarData();
});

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

document.getElementById('btn-modal-cancel').addEventListener('click', () => {
  document.getElementById('day-setting-modal').classList.add('hidden');
});

document.getElementById('btn-modal-save').addEventListener('click', async () => {
  if (!currentStoreId || !selectedDateStr) return;

  const isOpen = document.getElementById('modal-is-open').checked;
  const mode = document.getElementById('modal-mode').value;
  const yearMonth = selectedDateStr.substring(0, 7);

  try {
    await setDoc(doc(db, "branches", currentStoreId, "calendar", yearMonth), {
      [selectedDateStr]: { isOpen, mode }
    }, { merge: true });
    document.getElementById('day-setting-modal').classList.add('hidden');
  } catch (err) {
    console.error("儲存行事曆失敗", err);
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
    const q = query(collection(db, "orders"), where("storeId", "==", storeId));
    const snapshot = await getDocs(q);
    currentStoreOrders = [];
    snapshot.forEach(docSnap => currentStoreOrders.push({ id: docSnap.id, ...docSnap.data() }));
    currentStoreOrders.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
    renderAdminOrdersList();
  } catch (err) {
    console.error("讀取訂單失敗", err);
    listContainer.innerHTML = '<p style="color: red; text-align: center;">讀取訂單失敗，請確認網路與權限。</p>';
  }
}

function renderAdminOrdersList() {
  const listContainer = document.getElementById('admin-orders-list');
  const keyword = (document.getElementById('order-filter-keyword').value || '').trim().toLowerCase();
  const statusFilter = document.getElementById('order-filter-status').value;

  const filtered = currentStoreOrders.filter(o => {
    if (statusFilter !== 'all' && o.status !== statusFilter) return false;
    if (keyword) {
      const nameMatch = (o.customerName || '').toLowerCase().includes(keyword);
      const phoneMatch = (o.phone || '').includes(keyword);
      return nameMatch || phoneMatch;
    }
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
    const itemsHtml = (order.items || []).map(i => {
      const cat = i.category ? `[${i.category}] ` : '';
      const addons = i.addonsText ? ` (+${i.addonsText})` : '';
      return `<div>• ${cat}${i.name}${addons} <strong>x${i.qty}</strong></div>`;
    }).join('');
    const couponHtml = (order.couponTitle || order.couponUsed?.title)
      ? `<div style="color: #28a745; font-size: 0.9em; margin-top: 6px;">🎟️ 使用優惠券：${order.couponTitle || order.couponUsed.title}</div>`
      : '';

    return `
      <div style="border: 1px solid #dee2e6; border-radius: 8px; padding: 14px; margin-bottom: 12px; background: #fafafa;">
        <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px dashed #ddd; padding-bottom: 8px; margin-bottom: 8px; flex-wrap: wrap; gap: 8px;">
          <strong style="color: #d9534f; font-size: 1.05em;">取餐：${order.pickupTime || '-'}</strong>
          <span style="background: ${st.bg}; color: ${st.color}; padding: 3px 10px; border-radius: 12px; font-size: 0.85em; font-weight: bold;">${st.text}</span>
        </div>
        <div style="font-size: 0.92em; color: #333; margin-bottom: 8px;">
          <strong>客人：</strong>${order.customerName || '顧客'} ｜ <strong>電話：</strong>${order.phone || '未填寫'}
        </div>
        <div style="background: white; padding: 10px; border-radius: 6px; border: 1px solid #eee; line-height: 1.6; font-size: 0.92em;">
          ${itemsHtml}
          ${couponHtml}
        </div>
        <div style="text-align: right; font-weight: bold; color: #d9534f; font-size: 1.1em; margin-top: 8px;">
          實付總計：$${order.totalAmount || 0}
        </div>
      </div>
    `;
  }).join('');
}

document.getElementById('btn-reload-orders').addEventListener('click', () => loadStoreOrders(currentStoreId));
document.getElementById('order-filter-keyword').addEventListener('input', renderAdminOrdersList);
document.getElementById('order-filter-status').addEventListener('change', renderAdminOrdersList);

// ==========================================
// 7. 頁籤 5：會員管理（含總部老闆專屬：修改消費金額 & 刪除此會員）
// ==========================================
async function loadAllMembers() {
  const container = document.getElementById('members-list');
  if (!container) return;
  container.innerHTML = '<p style="color: #999; text-align: center;">會員資料載入中...</p>';

  try {
    const snap = await getDocs(collection(db, "users"));
    allMembersList = [];
    snap.forEach(docSnap => {
      allMembersList.push({ uid: docSnap.id, ...docSnap.data() });
    });
    allMembersList.sort((a, b) => (b.totalSpent || 0) - (a.totalSpent || 0));
    renderMembersList();
  } catch (err) {
    console.error("載入會員列表失敗", err);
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
    if (keyword) {
      const nameMatch = (m.name || '').toLowerCase().includes(keyword);
      const phoneMatch = (m.phone || '').includes(keyword);
      return nameMatch || phoneMatch;
    }
    return true;
  });

  if (filtered.length === 0) {
    container.innerHTML = '<p style="color: #999; text-align: center; padding: 20px;">查無符合條件的會員</p>';
    return;
  }

  container.innerHTML = filtered.map(m => {
    const isBlack = m.isBlacklisted === true;
    const badge = isBlack
      ? '<span style="background:#dc3545; color:white; padding:2px 8px; border-radius:10px; font-size:0.8em; font-weight:bold;">🚫 黑名單</span>'
      : '<span style="background:#d4edda; color:#155724; padding:2px 8px; border-radius:10px; font-size:0.8em; font-weight:bold;">正常</span>';

    return `
      <div class="member-row" data-uid="${m.uid}" style="display: flex; justify-content: space-between; align-items: center; padding: 12px 14px; border: 1px solid ${isBlack ? '#f5c6cb' : '#e9ecef'}; background: ${isBlack ? '#fff5f5' : '#fff'}; border-radius: 8px; margin-bottom: 10px; cursor: pointer; flex-wrap: wrap; gap: 10px;">
        <div>
          <div style="font-weight: bold; font-size: 1.05em; margin-bottom: 4px;">
            ${m.name || '未命名會員'} ${badge}
          </div>
          <div style="font-size: 0.9em; color: #666;">
            📞 ${m.phone || '尚未綁定手機'} ｜ 👑 ${getMemberLevelName(m.totalSpent)}
          </div>
        </div>
        <div style="text-align: right;">
          <div style="font-weight: bold; color: #e67e22; font-size: 1.05em;">累積 $${m.totalSpent || 0}</div>
          <div style="font-size: 0.85em; color: #007bff; margin-top: 2px;">點擊查看詳情 ➔</div>
        </div>
      </div>
    `;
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
    const q = query(collection(db, "orders"), where("uid", "==", uid));
    const ordersSnap = await getDocs(q);
    const orders = [];
    ordersSnap.forEach(d => orders.push({ id: d.id, ...d.data() }));
    orders.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));

    if (orders.length === 0) {
      ordersContainer.innerHTML = '<p style="color: #999; text-align: center; margin: 10px 0;">尚無購買紀錄</p>';
      return;
    }

    ordersContainer.innerHTML = orders.slice(0, 20).map(o => {
      const itemsSummary = (o.items || []).map(i => `${i.name} x${i.qty}`).join('、');
      return `
        <div style="border-bottom: 1px dashed #eee; padding: 8px 0; font-size: 0.9em;">
          <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
            <strong style="color: #d9534f;">${o.pickupTime || '-'}</strong>
            <span style="color: #666;">${o.storeId || '-'} ｜ <strong>$${o.totalAmount || 0}</strong></span>
          </div>
          <div style="color: #444;">${itemsSummary}</div>
        </div>
      `;
    }).join('');
  } catch (err) {
    console.error("讀取會員訂單失敗", err);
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
    boxEl.style.backgroundColor = '#fff5f5';
    boxEl.style.borderColor = '#f5c6cb';
    descEl.innerText = '此會員目前已被禁止使用線上點餐。';
    btnEl.innerText = '✅ 取消黑名單';
    btnEl.className = 'btn-success';
  } else {
    badgeEl.innerHTML = '<span style="background:#d4edda; color:#155724; padding:4px 10px; border-radius:12px; font-size:0.85em; font-weight:bold;">正常會員</span>';
    boxEl.style.backgroundColor = '#f8f9fa';
    boxEl.style.borderColor = '#dee2e6';
    descEl.innerText = '此會員目前可正常使用線上點餐。';
    btnEl.innerText = '🚫 設為黑名單';
    btnEl.className = 'btn-danger';
  }

  btnEl.onclick = () => toggleMemberBlacklist(member.uid, isBlack, displayName);

  // 👑 僅總部老闆 (super_admin) 可見「修改累積消費金額」與「刪除此會員」
  const superAdminBox = document.getElementById('md-super-admin-box');
  if (currentIsSuperAdmin) {
    superAdminBox.classList.remove('hidden');
    const spentInput = document.getElementById('input-md-edit-spent');
    spentInput.value = member.totalSpent || 0;

    document.getElementById('btn-md-save-spent').onclick = () =>
      updateMemberTotalSpent(member.uid, displayName);

    document.getElementById('btn-md-delete-member').onclick = () =>
      deleteMemberAccount(member.uid, displayName);
  } else {
    superAdminBox.classList.add('hidden');
  }
}

// 總部老闆專屬：修改會員累積消費金額
async function updateMemberTotalSpent(uid, displayName) {
  if (!currentIsSuperAdmin) return alert("權限不足：僅總部最高權限可修改消費金額。");

  const inputEl = document.getElementById('input-md-edit-spent');
  const newSpent = parseInt(inputEl.value, 10);
  if (isNaN(newSpent) || newSpent < 0) {
    return alert("請輸入大於或等於 0 的有效數字金額！");
  }

  if (!confirm(`確定要將會員「${displayName}」的累積消費金額更新為 $${newSpent} 嗎？`)) return;

  const btn = document.getElementById('btn-md-save-spent');
  btn.disabled = true;

  try {
    await updateDoc(doc(db, "users", uid), {
      totalSpent: newSpent,
      globalPoints: newSpent
    });

    const target = allMembersList.find(m => m.uid === uid);
    if (target) {
      target.totalSpent = newSpent;
      target.globalPoints = newSpent;
      allMembersList.sort((a, b) => (b.totalSpent || 0) - (a.totalSpent || 0));
      renderMemberModalContent(target);
      renderMembersList();
    }
    alert(`✅ 已成功將「${displayName}」的累積消費更新為 $${newSpent}！`);
  } catch (err) {
    console.error("修改累積消費失敗", err);
    alert("更新失敗：" + err.message);
  } finally {
    btn.disabled = false;
  }
}

// 總部老闆專屬：刪除此會員（一併清除其優惠券子集合）
async function deleteMemberAccount(uid, displayName) {
  if (!currentIsSuperAdmin) return alert("權限不足：僅總部最高權限可刪除會員。");

  const confirm1 = confirm(`⚠️ 警告：確定要永久刪除會員「${displayName}」嗎？\n此操作將移除該會員檔案與所有優待券紀錄，且無法復原！`);
  if (!confirm1) return;

  const btn = document.getElementById('btn-md-delete-member');
  btn.disabled = true;
  btn.innerText = "刪除中...";

  try {
    // 1. 先刪除該會員底下的 coupons 子集合文件
    const couponsSnap = await getDocs(collection(db, "users", uid, "coupons"));
    if (!couponsSnap.empty) {
      const batch = writeBatch(db);
      couponsSnap.forEach(cDoc => batch.delete(cDoc.ref));
      await batch.commit();
    }

    // 2. 再刪除會員主文件
    await deleteDoc(doc(db, "users", uid));

    allMembersList = allMembersList.filter(m => m.uid !== uid);
    renderMembersList();
    document.getElementById('member-detail-modal').classList.add('hidden');
    alert(`🗑️ 已永久刪除會員「${displayName}」！`);
  } catch (err) {
    console.error("刪除會員失敗", err);
    alert("刪除失敗：" + err.message);
  } finally {
    btn.disabled = false;
    btn.innerText = "🗑️ 刪除此會員";
  }
}

async function toggleMemberBlacklist(uid, currentStatus, displayName) {
  const actionText = currentStatus ? '取消黑名單（恢復點餐權限）' : '設為黑名單（禁止線上點餐）';
  if (!confirm(`確定要將「${displayName}」${actionText}嗎？`)) return;

  const btnEl = document.getElementById('btn-md-toggle-blacklist');
  btnEl.disabled = true;

  try {
    const newStatus = !currentStatus;
    await updateDoc(doc(db, "users", uid), { isBlacklisted: newStatus });

    const target = allMembersList.find(m => m.uid === uid);
    if (target) {
      target.isBlacklisted = newStatus;
      renderMemberModalContent(target);
      renderMembersList();
    }
    alert(`已成功${actionText}！`);
  } catch (err) {
    console.error("更新黑名單失敗", err);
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
document.getElementById('btn-close-member-modal').addEventListener('click', () => {
  document.getElementById('member-detail-modal').classList.add('hidden');
});

// ==========================================
// 8. 頁籤 6：等級、成就與優惠券設定（老闆專屬）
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
    <button type="button" class="btn-danger btn-remove-row" style="padding: 6px 10px;">✕</button>
  `;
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
      name,
      threshold: Math.max(0, parseInt(row.querySelector('.lv-threshold').value, 10) || 0),
      couponTitle: row.querySelector('.lv-ctitle').value.trim(),
      couponType: row.querySelector('.lv-ctype').value,
      couponValue: row.querySelector('.lv-cval').value.trim(),
      minSpend: Math.max(0, parseInt(row.querySelector('.lv-minspend').value, 10) || 0),
      validDays: Math.max(1, parseInt(row.querySelector('.lv-days').value, 10) || 30)
    });
  });

  levels.sort((a, b) => a.threshold - b.threshold);
  try {
    await setDoc(doc(db, "config", "marketing"), { levels }, { merge: true });
    marketingConfig.levels = levels;
    renderLevelConfigRows();
    renderMembersList();
    alert("💾 會員等級與升級優待券已儲存！");
  } catch (err) {
    console.error("儲存等級失敗", err);
    alert("儲存失敗，請確認您擁有總部老闆 (super_admin) 權限。");
  }
});

// 成就徽章
function renderAchievementConfigRows() {
  const container = document.getElementById('achievement-config-list');
  container.innerHTML = '';
  (marketingConfig.achievements || []).forEach(ach => appendAchievementRow(ach));
}

function appendAchievementRow(ach = {}) {
  const container = document.getElementById('achievement-config-list');
  const row = document.createElement('div');
  row.className = 'ach-row';
  row.innerHTML = `
    <input type="text" class="ach-icon" placeholder="圖示" value="${ach.icon || '🏆'}" style="text-align: center;">
    <input type="text" class="ach-name" placeholder="成就名稱" value="${ach.name || ''}">
    <input type="number" class="ach-threshold" placeholder="達標累積金額" min="0" value="${ach.threshold ?? 0}">
    <button type="button" class="btn-danger btn-remove-row" style="padding: 6px 10px;">✕</button>
  `;
  row.querySelector('.btn-remove-row').addEventListener('click', () => row.remove());
  container.appendChild(row);
}

document.getElementById('btn-add-ach-row').addEventListener('click', () => appendAchievementRow());

document.getElementById('btn-save-achievements').addEventListener('click', async () => {
  const achievements = [];
  document.querySelectorAll('#achievement-config-list .ach-row').forEach(row => {
    const name = row.querySelector('.ach-name').value.trim();
    if (!name) return;
    achievements.push({
      icon: row.querySelector('.ach-icon').value.trim() || '🏆',
      name,
      threshold: Math.max(0, parseInt(row.querySelector('.ach-threshold').value, 10) || 0)
    });
  });

  achievements.sort((a, b) => a.threshold - b.threshold);
  try {
    await setDoc(doc(db, "config", "marketing"), { achievements }, { merge: true });
    marketingConfig.achievements = achievements;
    renderAchievementConfigRows();
    alert("💾 金額成就徽章已儲存！");
  } catch (err) {
    console.error("儲存成就失敗", err);
    alert("儲存失敗，請確認總部老闆權限。");
  }
});

// 獨立月份優待券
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

document.getElementById('mk-month-select').addEventListener('change', (e) => {
  loadMonthCouponForm(e.target.value);
});

function getMonthCouponFormData() {
  return {
    enabled: document.getElementById('mk-month-enabled').checked,
    weekdayOnly: document.getElementById('mk-month-weekday-only').checked,
    title: document.getElementById('mk-month-title').value.trim(),
    type: document.getElementById('mk-month-type').value,
    value: document.getElementById('mk-month-value').value.trim(),
    minSpend: Math.max(0, parseInt(document.getElementById('mk-month-minspend').value, 10) || 0),
    validDays: Math.max(1, parseInt(document.getElementById('mk-month-days').value, 10) || 14)
  };
}

document.getElementById('btn-save-month-coupon').addEventListener('click', async () => {
  const monthStr = document.getElementById('mk-month-select').value;
  const formData = getMonthCouponFormData();
  if (formData.enabled && !formData.title) return alert("請填寫優待券名稱！");

  try {
    marketingConfig.monthlyCoupons[monthStr] = formData;
    await setDoc(doc(db, "config", "marketing"), {
      monthlyCoupons: marketingConfig.monthlyCoupons
    }, { merge: true });
    alert(`💾 ${monthStr} 月份優待券設定已儲存！`);
  } catch (err) {
    console.error("儲存月份券失敗", err);
    alert("儲存失敗，請確認總部老闆權限。");
  }
});

document.getElementById('btn-push-month-coupon').addEventListener('click', async () => {
  const monthStr = document.getElementById('mk-month-select').value;
  const formData = getMonthCouponFormData();
  if (!formData.title || !formData.value) return alert("請先填寫完整的優待券名稱與折抵/贈品內容！");

  const normalMembers = allMembersList.filter(m => m.isBlacklisted !== true);
  if (normalMembers.length === 0) return alert("目前沒有可派發的正常會員。");

  if (!confirm(`確定要立即將「${formData.title}」派發給全品牌 ${normalMembers.length} 位正常會員嗎？`)) return;

  const btn = document.getElementById('btn-push-month-coupon');
  btn.disabled = true;
  btn.innerText = "派發中...";

  try {
    const year = new Date().getFullYear();
    const couponId = `monthly_${year}_${monthStr.padStart(2, '0')}`;
    const expireDate = new Date();
    expireDate.setDate(expireDate.getDate() + formData.validDays);

    const chunkSize = 400;
    for (let i = 0; i < normalMembers.length; i += chunkSize) {
      const batch = writeBatch(db);
      const chunk = normalMembers.slice(i, i + chunkSize);
      chunk.forEach(m => {
        const ref = doc(db, "users", m.uid, "coupons", couponId);
        batch.set(ref, {
          title: formData.title,
          type: formData.type,
          value: formData.type === 'discount' ? (parseInt(formData.value, 10) || 0) : formData.value,
          minSpend: formData.minSpend,
          weekdayOnly: formData.weekdayOnly,
          isUsed: false,
          expiresAt: expireDate.toISOString(),
          createdAt: serverTimestamp()
        }, { merge: true });
      });
      await batch.commit();
    }

    alert(`🚀 派發成功！已將「${formData.title}」發送給 ${normalMembers.length} 位會員。`);
  } catch (err) {
    console.error("批次派發失敗", err);
    alert("派發失敗：" + err.message);
  } finally {
    btn.disabled = false;
    btn.innerText = "🚀 立即批次派發給所有正常會員";
  }
});

// 壽星生日禮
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
    enabled: document.getElementById('mk-bday-enabled').checked,
    title: document.getElementById('mk-bday-title').value.trim() || '壽星專屬生日禮',
    type: document.getElementById('mk-bday-type').value,
    value: document.getElementById('mk-bday-value').value.trim(),
    minSpend: Math.max(0, parseInt(document.getElementById('mk-bday-minspend').value, 10) || 0)
  };

  try {
    await setDoc(doc(db, "config", "marketing"), { birthdayCoupon }, { merge: true });
    marketingConfig.birthdayCoupon = birthdayCoupon;
    alert("🎂 壽星生日禮設定已儲存！");
  } catch (err) {
    console.error("儲存生日禮失敗", err);
    alert("儲存失敗，請確認總部老闆權限。");
  }
});

// ==========================================
// 9. 頁籤 7：門市與店長權限管理（老闆專屬）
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
    allBranchesCache.push({
      id: d.id,
      name: data.info?.name || d.id,
      isActive: data.info?.isActive !== false
    });
  });

  const cbContainer = document.getElementById('new-mgr-stores-checkboxes');
  if (cbContainer) {
    cbContainer.innerHTML = allBranchesCache.map(b => `
      <label style="cursor: pointer; background: white; padding: 5px 10px; border: 1px solid #ddd; border-radius: 4px; font-size: 0.92em;">
        <input type="checkbox" class="new-mgr-store-cb" value="${b.id}"> ${b.name} (${b.id})
      </label>
    `).join('');
  }

  const listEl = document.getElementById('branches-manage-list');
  if (!listEl) return;
  const baseUrl = window.location.href.replace(/admin\.html.*$/, 'index.html');

  if (allBranchesCache.length === 0) {
    listEl.innerHTML = '<p style="color: #999; text-align: center;">尚未建立任何分店</p>';
    return;
  }

  listEl.innerHTML = allBranchesCache.map(b => {
    const orderUrl = `${baseUrl}?store=${encodeURIComponent(b.id)}`;
    return `
      <div style="display: flex; justify-content: space-between; align-items: center; padding: 12px; border: 1px solid #eee; border-radius: 6px; margin-bottom: 8px; background: ${b.isActive ? '#fff' : '#f8f9fa'}; flex-wrap: wrap; gap: 10px;">
        <div>
          <strong style="font-size: 1.05em;">${b.name}</strong>
          <span style="color: #666; font-size: 0.9em;">(${b.id})</span>
          <span style="margin-left: 8px; padding: 2px 8px; border-radius: 10px; font-size: 0.8em; background: ${b.isActive ? '#d4edda' : '#f8d7da'}; color: ${b.isActive ? '#155724' : '#721c24'};">
            ${b.isActive ? '客人端顯示中' : '已隱藏'}
          </span>
          <div style="font-size: 0.85em; color: #007bff; margin-top: 4px; word-break: break-all;">專屬點餐網址：${orderUrl}</div>
        </div>
        <button class="btn-toggle-branch" data-id="${b.id}" data-active="${b.isActive}" style="background: ${b.isActive ? '#6c757d' : '#28a745'};">
          ${b.isActive ? '從客人端隱藏' : '重新開放顯示'}
        </button>
      </div>
    `;
  }).join('');
}

document.getElementById('branches-manage-list').addEventListener('click', async (e) => {
  const btn = e.target.closest('.btn-toggle-branch');
  if (!btn) return;
  const branchId = btn.dataset.id;
  const currentActive = btn.dataset.active === 'true';

  try {
    await updateDoc(doc(db, "branches", branchId), { "info.isActive": !currentActive });
    await renderBranchesManageList();
  } catch (err) {
    console.error("切換分店狀態失敗", err);
    alert("操作失敗，請確認權限。");
  }
});

document.getElementById('btn-create-branch').addEventListener('click', async () => {
  const id = document.getElementById('new-branch-id').value.trim();
  const name = document.getElementById('new-branch-name').value.trim();
  if (!id || !name) return alert("請填寫門市代碼與顯示名稱！");
  if (id.includes('/')) return alert("門市代碼不可包含斜線 /");

  try {
    await setDoc(doc(db, "branches", id), {
      info: { name, isActive: true },
      settings: { isOpen: false, mode: "weekday", slotQuota: 5 },
      createdAt: serverTimestamp()
    }, { merge: true });

    document.getElementById('new-branch-id').value = '';
    document.getElementById('new-branch-name').value = '';
    alert(`🎉 新分店「${name} (${id})」已建立！您現在可從上方切換至該店匯入菜單與設定時段。`);
    await refreshBossStoreSelect();
    await loadSystemManagementData();
  } catch (err) {
    console.error("建立分店失敗", err);
    alert("建立失敗，請確認您擁有總部老闆 (super_admin) 權限。");
  }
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
  btn.disabled = true;
  btn.innerText = "建立中...";

  const secondaryApp = initializeApp(firebaseConfig, `SecondaryApp_${Date.now()}`);
  const secondaryAuth = getAuth(secondaryApp);

  try {
    const email = formatAccountToEmail(account);
    const userCred = await createUserWithEmailAndPassword(secondaryAuth, email, password);
    const newUid = userCred.user.uid;
    await signOut(secondaryAuth);

    await setDoc(doc(db, "admins", newUid), {
      name,
      account,
      email,
      role: "manager",
      allowedStores: checkedStores,
      createdAt: serverTimestamp()
    });

    alert(`✅ 店長帳號建立成功！\n\n稱呼：${name}\n登入帳號：${account}\n密碼：${password}\n授權門市：${checkedStores.join(', ')}`);

    document.getElementById('new-mgr-name').value = '';
    document.getElementById('new-mgr-account').value = '';
    document.getElementById('new-mgr-password').value = '';
    document.querySelectorAll('.new-mgr-store-cb').forEach(cb => cb.checked = false);

    await renderAdminsManageList();
  } catch (err) {
    console.error("建立店長失敗", err);
    if (err.code === 'auth/email-already-in-use') {
      alert("這個帳號已經被使用過了，請換一個帳號名稱！");
    } else {
      alert("建立失敗：" + err.message);
    }
  } finally {
    await deleteApp(secondaryApp);
    btn.disabled = false;
    btn.innerText = "✅ 建立店長並發放權限";
  }
});

async function renderAdminsManageList() {
  const listEl = document.getElementById('admins-manage-list');
  if (!listEl) return;

  const snap = await getDocs(collection(db, "admins"));
  listEl.innerHTML = '';

  snap.forEach(docSnap => {
    const uid = docSnap.id;
    const data = docSnap.data();
    const isBoss = data.role === 'super_admin';
    const stores = data.allowedStores || [];

    const storeCheckboxes = !isBoss ? allBranchesCache.map(b => `
      <label style="margin-right: 10px; font-size: 0.9em; cursor: pointer;">
        <input type="checkbox" class="edit-store-cb-${uid}" value="${b.id}" ${stores.includes(b.id) ? 'checked' : ''}> ${b.name} (${b.id})
      </label>
    `).join('') : '<span style="color: #856404;">全品牌所有門市 ＋ 等級優惠券與系統管理權限</span>';

    const card = document.createElement('div');
    card.style.cssText = `border: 1px solid #dee2e6; border-radius: 8px; padding: 12px; margin-bottom: 10px; background: ${isBoss ? '#fffdf0' : '#fff'};`;
    card.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; flex-wrap: wrap; gap: 8px;">
        <div>
          <strong>${isBoss ? '👑 ' : '🧑‍💼 '}${data.name || '未命名'}</strong>
          <span style="color: #666; font-size: 0.9em; margin-left: 6px;">帳號：${data.account || data.email || 'Google 登入'}</span>
        </div>
        ${!isBoss ? `
          <div style="display: flex; gap: 8px;">
            <button class="btn-save-mgr-stores" data-uid="${uid}" style="font-size: 0.85em; padding: 5px 10px;">💾 儲存門市權限</button>
            <button class="btn-danger btn-revoke-mgr" data-uid="${uid}" data-name="${data.name || '此店長'}" style="font-size: 0.85em; padding: 5px 10px;">🗑️ 移除權限</button>
          </div>
        ` : '<span style="background: #ffc107; color: #222; padding: 2px 8px; border-radius: 4px; font-size: 0.8em; font-weight: bold;">總部老闆</span>'}
      </div>
      <div style="background: #f8f9fa; padding: 8px; border-radius: 4px;">
        ${storeCheckboxes}
      </div>
    `;
    listEl.appendChild(card);
  });
}

document.getElementById('admins-manage-list').addEventListener('click', async (e) => {
  const saveBtn = e.target.closest('.btn-save-mgr-stores');
  if (saveBtn) {
    const uid = saveBtn.dataset.uid;
    const newStores = Array.from(document.querySelectorAll(`.edit-store-cb-${uid}:checked`)).map(cb => cb.value);
    if (newStores.length === 0) return alert("請至少勾選一間門市（若要停權請按右側「移除權限」）");

    try {
      await updateDoc(doc(db, "admins", uid), { allowedStores: newStores });
      alert("✅ 門市權限已更新！");
    } catch (err) {
      console.error("更新門市權限失敗", err);
      alert("更新失敗");
    }
    return;
  }

  const revokeBtn = e.target.closest('.btn-revoke-mgr');
  if (revokeBtn) {
    const uid = revokeBtn.dataset.uid;
    const name = revokeBtn.dataset.name;
    if (!confirm(`確定要移除「${name}」的管理員權限嗎？\n移除後對方將立刻無法登入後台與操作門市資料。`)) return;

    try {
      await deleteDoc(doc(db, "admins", uid));
      alert(`已移除「${name}」的權限！`);
      await renderAdminsManageList();
    } catch (err) {
      console.error("移除權限失敗", err);
      alert("移除失敗");
    }
  }
});