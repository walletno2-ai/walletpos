import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-app.js";
import { getAuth, signInWithPopup, GoogleAuthProvider, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-auth.js";
import {
  getFirestore, doc, getDoc, getDocs, collection, addDoc, setDoc, updateDoc, deleteDoc,
  onSnapshot, query, where, increment, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.7.0/firebase-firestore.js";

// 專案設定區
const firebaseConfig = {
  apiKey: "AIzaSyDjz0VUwlzRaxchvxVz-uWmOcCbEWUlKho",
  authDomain: "wallet-2026pos.firebaseapp.com",
  projectId: "wallet-2026pos"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth();
const db = getFirestore();
const provider = new GoogleAuthProvider();

let currentStoreId = null;
let unsubKitchen = null;
let currentOrders = {};
let futureOrders = [];

// 自動出單狀態追蹤（防止重整網頁或斷線重連時重複印出舊單）
let isInitialSnapshot = true;
const printedOrderIds = new Set(JSON.parse(localStorage.getItem('pos_auto_printed_ids') || '[]'));
const printQueue = [];
let isPrintingQueue = false;

function markOrderAsPrinted(orderId) {
  printedOrderIds.add(orderId);
  // 僅保留最近 300 筆紀錄避免 localStorage 膨脹
  const arr = Array.from(printedOrderIds).slice(-300);
  localStorage.setItem('pos_auto_printed_ids', JSON.stringify(arr));
}

// ==========================================
// 輔助函數：分類排序（飲料排最後）與單號格式化
// ==========================================
function isDrinkCategory(catName = '') {
  return /飲料|飲品|奶茶|紅茶|咖啡|豆漿|鮮奶|茶飲/.test(catName);
}

function getShortCategory(catName = '未分類') {
  const clean = String(catName).trim() || '未分類';
  return clean.length > 2 ? clean.slice(-2) : clean;
}

function groupAndSortItems(items = []) {
  const map = new Map();
  items.forEach(item => {
    const rawCat = item.category || '未分類';
    if (!map.has(rawCat)) {
      map.set(rawCat, {
        category: rawCat,
        shortCategory: getShortCategory(rawCat),
        isDrink: isDrinkCategory(rawCat),
        items: []
      });
    }
    map.get(rawCat).items.push(item);
  });

  const groups = Array.from(map.values());
  groups.sort((a, b) => {
    if (a.isDrink === b.isDrink) return 0;
    return a.isDrink ? 1 : -1;
  });
  return groups;
}

function getDisplayCode(order) {
  if (order.pickupCode) return order.pickupCode;
  const phone = order.phone || '';
  return phone.length >= 3 ? phone.slice(-3) : (phone || '無');
}

function getCouponText(order) {
  if (!order.couponUsed) return '';
  const c = order.couponUsed;
  return c.type === 'item'
    ? `附贈：${c.value}（${c.title}）`
    : `折抵 -$${c.discountAmount || c.value}（${c.title}）`;
}

// 提示音效（新訂單自動出單時同步發出提示音）
function playNewOrderBeep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.15);
    gain.gain.setValueAtTime(0.3, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.5);
  } catch (_) {}
}

// ==========================================
// 🖨️ 出單機模組（支援自動排隊佇列、模擬預覽、XP-N160II RawBT、瀏覽器列印）
// ==========================================
const PrinterService = {
  getMode() {
    return localStorage.getItem('pos_printer_mode') || 'simulate';
  },
  setMode(mode) {
    localStorage.setItem('pos_printer_mode', mode);
  },

  // 加入列印佇列（避免同時進來多筆新訂單時 Intent 互相覆蓋漏印）
  enqueueTicket(order) {
    if (this.getMode() === 'off') return;
    printQueue.push(order);
    this.processQueue();
  },

  async processQueue() {
    if (isPrintingQueue || printQueue.length === 0) return;
    isPrintingQueue = true;

    while (printQueue.length > 0) {
      const nextOrder = printQueue.shift();
      await this.printTicket(nextOrder);
      // 每張之間緩衝 1.5 秒，確保 RawBT 藍牙緩衝區接收完整
      if (printQueue.length > 0) {
        await new Promise(resolve => setTimeout(resolve, 1500));
      }
    }

    isPrintingQueue = false;
  },

  // 繪製 80mm (576px) 高對比黑白廚單圖片
  // 繪製 80mm (576px) 特大字體高對比黑白廚單圖片
  buildReceiptImage(order) {
    const width = 576;
    const grouped = groupAndSortItems(order.items || []);
    const couponNote = getCouponText(order);

    // 動態計算畫布總高度（配合特大字體加大行高與切紙留白）
    let totalHeight = 310;
    grouped.forEach((g, gIdx) => {
      if (gIdx > 0) totalHeight += 30;
      g.items.forEach(item => {
        totalHeight += 62;
        if (item.addonsText) totalHeight += 42;
      });
    });
    if (couponNote) totalHeight += 84;
    totalHeight += 150;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = totalHeight;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, totalHeight);
    ctx.fillStyle = '#000000';
    ctx.textBaseline = 'top';

    const drawDashed = (yPos) => {
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([12, 8]);
      ctx.lineWidth = 4;
      ctx.moveTo(12, yPos);
      ctx.lineTo(width - 12, yPos);
      ctx.stroke();
      ctx.restore();
    };

    const drawThinLine = (yPos) => {
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([5, 6]);
      ctx.lineWidth = 2;
      ctx.moveTo(20, yPos);
      ctx.lineTo(width - 20, yPos);
      ctx.stroke();
      ctx.restore();
    };

    let y = 16;
    const code = getDisplayCode(order);
    const typeLabel = order.source === 'onsite_dinein'
      ? `【內用】號碼牌 #${code}`
      : order.source === 'onsite_takeout'
        ? `【現場外帶】後三碼 *${code}`
        : `【網路預訂】*${code}`;

    // 門市標題（放大至 32px）
    ctx.textAlign = 'center';
    ctx.font = "bold 32px 'Microsoft JhengHei', sans-serif";
    ctx.fillText(`門市：${order.storeId || currentStoreId || ''}`, width / 2, y);
    y += 46;

    // 黑底白字超大單號（放大至 46px）
    ctx.fillStyle = '#000000';
    ctx.fillRect(12, y, width - 24, 74);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = "bold 46px 'Microsoft JhengHei', sans-serif";
    ctx.fillText(typeLabel, width / 2, y + 14);
    y += 88;

    // 取餐時間與出單時間（放大至 28px）
    ctx.fillStyle = '#000000';
    ctx.font = "bold 28px 'Microsoft JhengHei', sans-serif";
    const nowTime = new Date().toLocaleTimeString('zh-TW', { hour12: false });
    ctx.fillText(`取餐：${order.pickupTime || ''} ｜ 出單：${nowTime}`, width / 2, y);
    y += 42;

    drawDashed(y);
    y += 22;

    // 餐點明細（放大至 40px～44px，依類別歸類，飲料排最後）
    grouped.forEach((group, gIdx) => {
      if (gIdx > 0) {
        drawThinLine(y);
        y += 20;
      }

      group.items.forEach(item => {
        const lineText = `[${group.shortCategory}] ${item.name}`;

        ctx.textAlign = 'left';
        ctx.font = "bold 40px 'Microsoft JhengHei', sans-serif";
        ctx.fillText(lineText, 12, y);

        ctx.textAlign = 'right';
        ctx.font = "bold 44px 'Microsoft JhengHei', sans-serif";
        ctx.fillText(`x${item.qty}`, width - 12, y - 2);
        y += 52;

        if (item.addonsText) {
          ctx.textAlign = 'left';
          ctx.font = "bold 32px 'Microsoft JhengHei', sans-serif";
          ctx.fillText(`  └ ${item.addonsText}`, 12, y);
          y += 42;
        } else {
          y += 10;
        }
      });
    });

    // 優惠券／贈品提醒（放大至 32px）
    if (couponNote) {
      y += 8;
      drawDashed(y);
      y += 20;
      ctx.textAlign = 'left';
      ctx.font = "bold 32px 'Microsoft JhengHei', sans-serif";
      ctx.fillText(`🎁 ${couponNote}`, 12, y);
      y += 50;
    }

    // 底部金額（放大至 38px）
    drawDashed(y);
    y += 22;
    ctx.textAlign = 'left';
    ctx.font = "bold 38px 'Microsoft JhengHei', sans-serif";
    ctx.fillText(`顧客：${order.customerName || '顧客'}`, 12, y);

    ctx.textAlign = 'right';
    ctx.fillText(`總計 $${order.totalAmount || 0}`, width - 12, y);
    y += 72;

    // 底部留白（確保切刀切在文字下方）
    ctx.textAlign = 'center';
    ctx.font = "22px 'Microsoft JhengHei', sans-serif";
    ctx.fillText('--- 廚房出單聯 ---', width / 2, y);

    return canvas.toDataURL('image/png');
  },

  async printTicket(order) {
    const mode = this.getMode();
    if (mode === 'off') return;

    if (mode === 'simulate') {
      const dataUrl = this.buildReceiptImage(order);
      const previewImg = document.getElementById('pos-receipt-preview-img');
      const dlBtn = document.getElementById('btn-download-receipt');
      if (previewImg) previewImg.src = dataUrl;
      if (dlBtn) {
        const code = getDisplayCode(order);
        dlBtn.href = dataUrl;
        dlBtn.download = `廚單_${code}_${Date.now()}.png`;
      }
      document.getElementById('print-preview-modal')?.classList.remove('hidden');
    } else if (mode === 'rawbt_img') {
      const dataUrl = this.buildReceiptImage(order);
      window.location.href = `intent:${dataUrl}#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;`;
    } else if (mode === 'browser') {
      this.printViaBrowser(order);
    }
  },

  printViaBrowser(order) {
    const dataUrl = this.buildReceiptImage(order);
    const win = window.open('', '_blank', 'width=360,height=600');
    if (!win) return alert("瀏覽器阻擋了列印視窗，請允許彈出視窗。");
    win.document.write(`
      <html><head><title>廚單列印</title>
      <style>@page { margin: 0; size: 80mm auto; } body { margin: 0; text-align: center; } img { width: 72mm; }</style>
      </head><body><img src="${dataUrl}" onload="window.print(); setTimeout(() => window.close(), 500);" /></body></html>
    `);
    win.document.close();
  }
};

// 初始化出單機選單與測試按鈕
const printerSelect = document.getElementById('printer-mode-select');
if (printerSelect) {
  printerSelect.value = PrinterService.getMode();
  printerSelect.addEventListener('change', (e) => PrinterService.setMode(e.target.value));
}

document.getElementById('btn-test-print')?.addEventListener('click', () => {
  const sampleOrder = {
    storeId: currentStoreId || '1_鳳山',
    source: 'online',
    phone: '0912345678',
    customerName: '測試顧客',
    pickupTime: `${new Date().toLocaleDateString('en-CA')} 08:30`,
    totalAmount: 135,
    couponUsed: { type: 'item', title: '會員升級禮', value: '中杯紅茶一杯' },
    items: [
      { category: '厚道蛋餅', name: '培根蛋餅', addonsText: '加起司', qty: 1 },
      { category: '有餡S吐司', name: '培根吐司', addonsText: '', qty: 1 },
      { category: '好夥伴飲料', name: '大冰奶', addonsText: '微糖少冰', qty: 2 }
    ]
  };
  PrinterService.printTicket(sampleOrder);
});

const closePrintPreview = () => document.getElementById('print-preview-modal')?.classList.add('hidden');
document.getElementById('btn-close-print-x')?.addEventListener('click', closePrintPreview);
document.getElementById('btn-close-print-bottom')?.addEventListener('click', closePrintPreview);

// ==========================================
// 1. 權限認證與門市載入
// ==========================================
document.getElementById('btn-google-login').addEventListener('click', () => {
  signInWithPopup(auth, provider).catch(err => console.error("登入失敗", err));
});

document.getElementById('btn-logout').addEventListener('click', () => signOut(auth));

document.getElementById('store-select').addEventListener('change', (e) => {
  currentStoreId = e.target.value;
  listenToKitchenOrders(currentStoreId);
});

onAuthStateChanged(auth, async (user) => {
  if (user) {
    const adminRef = doc(db, "admins", user.uid);
    const adminSnap = await getDoc(adminRef);

    if (adminSnap.exists()) {
      const adminData = adminSnap.data();
      let allowedStores = adminData.allowedStores || [];

      if (adminData.role === 'super_admin' && allowedStores.length === 0) {
        const bSnap = await getDocs(collection(db, "branches"));
        bSnap.forEach(d => allowedStores.push(d.id));
      }

      if (allowedStores.length === 0) {
        alert("⚠️ 權限不足：您的帳號尚未綁定任何門市。");
        signOut(auth);
        return;
      }

      document.getElementById('login-section').classList.add('hidden');
      document.getElementById('pos-dashboard').classList.remove('hidden');

      const select = document.getElementById('store-select');
      select.innerHTML = '';
      allowedStores.forEach(store => {
        const opt = document.createElement('option');
        opt.value = store;
        opt.innerText = store;
        select.appendChild(opt);
      });

      currentStoreId = allowedStores[0];
      listenToKitchenOrders(currentStoreId);
    } else {
      alert("⚠️ 權限不足：您的帳號尚未開通 POS 系統訪問權限。");
      signOut(auth);
    }
  } else {
    document.getElementById('login-section').classList.remove('hidden');
    document.getElementById('pos-dashboard').classList.add('hidden');
    if (unsubKitchen) {
      unsubKitchen();
      unsubKitchen = null;
    }
  }
});

// ==========================================
// 2. 核心：訂單監聽、新單自動出單、當日/未來分流
// ==========================================
function listenToKitchenOrders(storeId) {
  if (!storeId) return;
  if (unsubKitchen) unsubKitchen();

  // 每次重新監聽時，先將初次載入旗標設為 true，避免把既有的 pending 訂單全部重印
  isInitialSnapshot = true;

  const ordersRef = collection(db, "orders");
  const q = query(
    ordersRef,
    where("storeId", "==", storeId),
    where("status", "in", ["pending", "modified", "ready"])
  );

  unsubKitchen = onSnapshot(q, (snapshot) => {
    const todayStr = new Date().toLocaleDateString('en-CA');

    // 🌟 偵測即時進來的新訂單（非初次載入）並自動出單
    if (isInitialSnapshot) {
      // 初次載入時，將畫面上已存在的單號加入已印清單，防止之後誤印
      snapshot.forEach(docSnap => markOrderAsPrinted(docSnap.id));
      isInitialSnapshot = false;
    } else {
      let hasNewIncomingOrder = false;
      snapshot.docChanges().forEach((change) => {
        if (change.type === 'added') {
          const order = { id: change.doc.id, ...change.doc.data() };
          const orderDate = (order.pickupTime || '').split(' ')[0] || todayStr;

          // 條件：狀態為 pending、屬於今日訂單、非純手動空項目叫號單、且尚未自動印過
          const isTodayOrder = orderDate <= todayStr;
          const hasItems = Array.isArray(order.items) && order.items.length > 0;
          if (order.status === 'pending' && isTodayOrder && hasItems && !printedOrderIds.has(order.id)) {
            markOrderAsPrinted(order.id);
            PrinterService.enqueueTicket(order);
            hasNewIncomingOrder = true;
          }
        }
      });

      if (hasNewIncomingOrder) {
        playNewOrderBeep();
      }
    }

    const pendingList = document.getElementById('pending-list');
    const readyList = document.getElementById('ready-list');
    pendingList.innerHTML = '';
    readyList.innerHTML = '';

    currentOrders = {};
    futureOrders = [];

    const allOrders = [];
    snapshot.forEach(docSnap => allOrders.push({ id: docSnap.id, ...docSnap.data() }));
    allOrders.sort((a, b) => (a.pickupTime || '').localeCompare(b.pickupTime || ''));

    let pendingCount = 0;
    let readyCount = 0;

    allOrders.forEach(order => {
      const pickupTimeStr = order.pickupTime || '';
      const orderDate = pickupTimeStr.split(' ')[0] || todayStr;

      if (orderDate > todayStr) {
        futureOrders.push(order);
        return;
      }

      currentOrders[order.id] = order;

      const phone = order.phone || "";
      const phoneSuffix = phone.length >= 3 ? phone.slice(-3) : (phone || "無");
      const displayTime = pickupTimeStr.length >= 5 ? pickupTimeStr.substring(5) : pickupTimeStr;
      const c = order.couponUsed || null;

      if (order.status === 'pending' || order.status === 'modified') {
        pendingCount++;
        const isModified = order.status === 'modified';
        const cardClass = isModified ? 'compact-card pending-card modified' : 'compact-card pending-card';
        const totalItems = (order.items || []).reduce((sum, i) => sum + (i.qty || 1), 0);

        let couponBadge = '';
        if (c) {
          couponBadge = c.type === 'item'
            ? `<div class="gift-pill">🎁 贈：${c.value}</div>`
            : `<div class="discount-pill">🎟️ 已折 $${c.discountAmount || c.value}</div>`;
        }

        pendingList.innerHTML += `
          <div class="${cardClass}" data-order-id="${order.id}">
            <div style="font-size: 1.35em; font-weight: bold; color: #d9534f; margin-bottom: 4px;">${displayTime}</div>
            <div style="font-size: 1.1em; font-weight: bold; color: #333;">*${phoneSuffix}</div>
            <div style="font-size: 0.95em; color: #555; margin-top: 6px; font-weight: bold;">共 ${totalItems} 項</div>
            ${couponBadge}
            ${isModified ? '<div style="color:#dc3545; font-size: 0.85em; font-weight:bold; margin-top:4px;">⚠️ 客人修改</div>' : ''}
          </div>
        `;
      } else if (order.status === 'ready') {
        readyCount++;
        const isOffline = order.source === 'offline';
        const displayCode = isOffline ? (order.pickupCode || phoneSuffix) : phoneSuffix;
        const cardClass = isOffline ? 'compact-card ready-card offline-card' : 'compact-card ready-card';
        const badgeHtml = isOffline
          ? '<div style="background:#fd7e14; color:white; font-size:0.75em; padding:2px 7px; border-radius:4px; display:inline-block; margin-bottom:4px; font-weight:bold;">📞 現場/電話</div>'
          : '<div style="background:#8e44ad; color:white; font-size:0.75em; padding:2px 7px; border-radius:4px; display:inline-block; margin-bottom:4px; font-weight:bold;">🌐 網路預訂</div>';

        const readyGiftReminder = (c && c.type === 'item')
          ? `<div class="gift-pill" style="margin-bottom: 6px;">🎁 附贈：${c.value}</div>`
          : '';

        readyList.innerHTML += `
          <div class="${cardClass}">
            <div>${badgeHtml}</div>
            <div style="font-size: 2.3em; font-weight: bold; color: ${isOffline ? '#d9534f' : '#155724'}; margin: 4px 0; letter-spacing: 1px;">${displayCode}</div>
            ${readyGiftReminder}
            <div style="font-size: 1.1em; font-weight: bold; color: #555; margin-bottom: 10px;">
              ${order.totalAmount > 0 ? '$' + order.totalAmount : '已付/免填'}
            </div>
            <button class="btn-finish-order" data-order-id="${order.id}" style="background: #17a2b8; color: white; border: none; padding: 9px; border-radius: 6px; font-weight: bold; font-size: 1em; cursor: pointer;">結帳取餐</button>
          </div>
        `;
      }
    });

    if (pendingCount === 0) {
      pendingList.innerHTML = '<div style="grid-column: 1 / -1; text-align:center; color:#999; padding: 24px;">今日目前無新訂單</div>';
    }
    if (readyCount === 0) {
      readyList.innerHTML = '<div style="grid-column: 1 / -1; text-align:center; color:#999; padding: 24px;">今日無待取餐</div>';
    }

    const futureBtn = document.getElementById('btn-future-orders');
    const futureBadge = document.getElementById('future-count-badge');
    if (futureOrders.length > 0) {
      futureBtn.classList.remove('hidden');
      futureBadge.innerText = futureOrders.length;
    } else {
      futureBtn.classList.add('hidden');
    }
  });
}

// ==========================================
// 3. 現場 / 電話手動快速叫號
// ==========================================
async function addManualReadyOrder() {
  if (!currentStoreId) return alert("請先選擇門市");

  const codeInput = document.getElementById('manual-code');
  const amtInput = document.getElementById('manual-amount');
  const btn = document.getElementById('btn-add-manual-ready');

  const code = codeInput.value.trim();
  const amount = parseInt(amtInput.value, 10) || 0;
  if (!code) return alert("請輸入電話後三碼或現場單號！");

  const todayStr = new Date().toLocaleDateString('en-CA');
  const nowTime = new Date().toTimeString().slice(0, 5);

  btn.disabled = true;
  try {
    const docRef = await addDoc(collection(db, "orders"), {
      storeId: currentStoreId,
      uid: null,
      source: "offline",
      pickupCode: code,
      customerName: "現場/電話客",
      phone: code,
      pickupTime: `${todayStr} ${nowTime}`,
      items: [],
      totalAmount: amount,
      status: "ready",
      createdAt: serverTimestamp()
    });

    await setDoc(doc(db, "branches", currentStoreId, "ready_board", docRef.id), {
      code: code,
      source: "offline",
      updatedAt: serverTimestamp()
    });

    codeInput.value = '';
    amtInput.value = '';
    codeInput.focus();
  } catch (err) {
    console.error("新增現場叫號失敗", err);
    alert("新增失敗，請確認網路與 Firestore 權限規則。");
  } finally {
    btn.disabled = false;
  }
}

document.getElementById('btn-add-manual-ready').addEventListener('click', addManualReadyOrder);
document.getElementById('manual-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') addManualReadyOrder(); });
document.getElementById('manual-amount').addEventListener('keydown', (e) => { if (e.key === 'Enter') addManualReadyOrder(); });

// ==========================================
// 4. 當日訂單明細彈窗（類別分組、飲料排最後、手動補印廚單）
// ==========================================
function openOrderModal(orderId) {
  const order = currentOrders[orderId];
  if (!order) return;

  const phone = order.phone || "";
  const phoneSuffix = phone.length >= 3 ? phone.slice(-3) : (phone || "無");
  const displayTime = (order.pickupTime || '').length >= 5 ? order.pickupTime.substring(5) : (order.pickupTime || '-');

  const groupedItems = groupAndSortItems(order.items || []);
  const itemsHtml = groupedItems.map((group, gIdx) => {
    const divider = gIdx > 0 ? '<div style="border-top: 1px dashed #ccc; margin: 10px 0;"></div>' : '';
    const rows = group.items.map(i => {
      const addonsText = i.addonsText ? ` <span style="color:#732d91; font-size:0.88em;">(+${i.addonsText})</span>` : '';
      const catBadge = `<span style="background:#e8daef; color:#732d91; padding:3px 8px; border-radius:6px; font-size:0.78em; margin-right:8px; vertical-align:middle;">[${group.shortCategory}]</span>`;
      return `
        <div onclick="this.style.textDecoration = this.style.textDecoration === 'line-through' ? 'none' : 'line-through'; this.style.opacity = this.style.opacity === '0.4' ? '1' : '0.4';"
             style="font-size:1.25em; font-weight:bold; margin-bottom:10px; color:#222; cursor:pointer; user-select:none; line-height:1.4;">
          ${catBadge}${i.name}${addonsText} <span style="color:#e74c3c; margin-left:6px;">x${i.qty}</span>
        </div>`;
    }).join('');
    return divider + rows;
  }).join('');

  let couponAlertHtml = '';
  if (order.couponUsed) {
    const c = order.couponUsed;
    if (c.type === 'item') {
      couponAlertHtml = `
        <div class="coupon-alert-box">
          🎁 隨單附贈：${c.value}
          <div style="font-size: 0.78em; font-weight: normal; color: #555; margin-top: 4px;">（使用優惠券：${c.title}，系統已自動核銷）</div>
        </div>`;
    } else {
      couponAlertHtml = `
        <div class="coupon-alert-box" style="background: #e8f5e9; border-color: #28a745; color: #1b5e20;">
          🎟️ 優惠券折抵：-$${c.discountAmount || c.value}
          <div style="font-size: 0.78em; font-weight: normal; color: #555; margin-top: 4px;">（原價 $${order.subtotalAmount || order.totalAmount}｜${c.title}，系統已自動核銷）</div>
        </div>`;
    }
  }

  document.getElementById('order-modal-details').innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items: flex-end; border-bottom: 2px solid #ccc; padding-bottom: 10px; margin-bottom: 18px; flex-wrap: wrap; gap: 8px;">
      <strong style="font-size: 1.7em; color: #d9534f;">取餐：${displayTime}</strong>
      <span style="font-size: 1.15em; font-weight:bold; color:#555;">客人：${order.customerName || '顧客'} (*${phoneSuffix})</span>
    </div>
    ${order.status === 'modified' ? '<div style="color:red; font-size:1.15em; font-weight:bold; margin-bottom:14px;">⚠️ 此單已被客人修改，請重新確認品項！</div>' : ''}
    ${couponAlertHtml}
    <div style="background: #f8f9fa; padding: 15px; border-radius: 8px; margin-bottom: 18px; border: 1px solid #eee;">
      ${itemsHtml || '<div style="color:#999;">無餐點明細</div>'}
    </div>
    <div style="text-align: right; font-size: 1.5em; font-weight: bold; color: #d9534f; margin-bottom: 16px;">
      應收總計：$${order.totalAmount || 0}
    </div>
    <div style="display: flex; gap: 10px;">
      <button id="btn-modal-print-ticket" data-order-id="${order.id}" style="flex: 1; background: #007bff; color: white; border: none; padding: 14px; font-size: 1.1em; border-radius: 6px; cursor: pointer; font-weight: bold;">🖨️ 補印廚單</button>
      <button id="btn-modal-mark-ready" data-order-id="${order.id}" style="flex: 2; background: #28a745; color: white; border: none; padding: 14px; font-size: 1.15em; border-radius: 6px; cursor: pointer; font-weight: bold;">✅ 廚房已做好（通知客人）</button>
    </div>
  `;

  document.getElementById('order-modal').classList.remove('hidden');
}

function closeOrderModal() {
  document.getElementById('order-modal').classList.add('hidden');
}

async function markOrderReadyAndClose(orderId) {
  const order = currentOrders[orderId];
  if (!order) return;

  const phone = order.phone || "";
  const code = phone.length >= 3 ? phone.slice(-3) : (phone || "無");

  try {
    await updateDoc(doc(db, "orders", orderId), { status: "ready" });
    await setDoc(doc(db, "branches", currentStoreId, "ready_board", orderId), {
      code: code,
      source: "online",
      updatedAt: serverTimestamp()
    });
    closeOrderModal();
  } catch (err) {
    console.error("更新完成狀態失敗", err);
    alert("操作失敗，請確認網路與 Firestore 權限規則。");
  }
}

async function markOrderFinished(orderId) {
  const order = currentOrders[orderId];
  if (!order) return;

  const isOnlineMember = Boolean(order.uid && order.source !== 'offline');
  const amount = order.totalAmount || 0;
  const giftTip = order.couponUsed?.type === 'item' ? `\n🎁 提醒：本單附贈「${order.couponUsed.value}」` : '';
  const confirmMsg = isOnlineMember
    ? `確認結帳取餐，並為會員累加 $${amount} 消費進度？${giftTip}`
    : `確認現場/電話單（${order.pickupCode || order.phone || ''}）已結帳取餐？`;

  if (!confirm(confirmMsg)) return;

  try {
    await updateDoc(doc(db, "orders", orderId), { status: "finished" });
    await deleteDoc(doc(db, "branches", currentStoreId, "ready_board", orderId));

    if (isOnlineMember && amount > 0) {
      await updateDoc(doc(db, "users", order.uid), {
        totalSpent: increment(amount)
      });
    }
  } catch (err) {
    console.error("結帳結案失敗", err);
    alert("結案失敗，請確認網路與權限。");
  }
}

document.getElementById('pending-list').addEventListener('click', (e) => {
  const card = e.target.closest('.pending-card');
  if (card && card.dataset.orderId) openOrderModal(card.dataset.orderId);
});

document.getElementById('order-modal-details').addEventListener('click', (e) => {
  const printBtn = e.target.closest('#btn-modal-print-ticket');
  if (printBtn && printBtn.dataset.orderId) {
    const order = currentOrders[printBtn.dataset.orderId];
    if (order) PrinterService.printTicket(order);
    return;
  }

  const readyBtn = e.target.closest('#btn-modal-mark-ready');
  if (readyBtn && readyBtn.dataset.orderId) {
    readyBtn.disabled = true;
    markOrderReadyAndClose(readyBtn.dataset.orderId);
  }
});

document.getElementById('ready-list').addEventListener('click', (e) => {
  const finishBtn = e.target.closest('.btn-finish-order');
  if (finishBtn && finishBtn.dataset.orderId) markOrderFinished(finishBtn.dataset.orderId);
});

document.getElementById('btn-close-order-modal').addEventListener('click', closeOrderModal);

// ==========================================
// 5. 未來預訂單彈窗（備貨預期）
// ==========================================
function openFutureOrdersModal() {
  const listContainer = document.getElementById('future-orders-list');
  listContainer.innerHTML = '';

  if (futureOrders.length === 0) {
    listContainer.innerHTML = '<p style="text-align:center; color:#999;">目前無未來預訂單</p>';
    document.getElementById('future-orders-modal').classList.remove('hidden');
    return;
  }

  const groupedByDate = {};
  futureOrders.forEach(order => {
    const date = (order.pickupTime || '').split(' ')[0] || '未指定日期';
    if (!groupedByDate[date]) groupedByDate[date] = [];
    groupedByDate[date].push(order);
  });

  for (const [date, ordersInDate] of Object.entries(groupedByDate)) {
    let html = `<div style="background: #e9ecef; padding: 8px 12px; font-weight: bold; color: #495057; border-radius: 4px; margin-top: 12px; margin-bottom: 8px;">📅 取餐日：${date}（共 ${ordersInDate.length} 單）</div>`;

    ordersInDate.forEach(order => {
      const time = (order.pickupTime || '').split(' ')[1] || '-';
      const phone = order.phone || '';
      const phoneSuffix = phone.length >= 3 ? `(*${phone.slice(-3)})` : '';
      const itemsText = (order.items || []).map(i => {
        const cat = i.category ? `[${i.category}] ` : '';
        const addons = i.addonsText ? `(+${i.addonsText})` : '';
        return `${cat}${i.name}${addons} x${i.qty}`;
      }).join('、');

      const giftLine = order.couponUsed?.type === 'item'
        ? `<div style="color: #d84315; font-weight: bold; font-size: 0.95em; margin-top: 4px;">🎁 隨單附贈：${order.couponUsed.value}</div>`
        : '';

      html += `
        <div class="future-order-item">
          <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
            <strong style="color: #d9534f;">取餐時間：${time}</strong>
            <span style="color: #555;">${order.customerName || '顧客'} ${phoneSuffix}</span>
          </div>
          <div style="color: #333; line-height: 1.5; font-size: 1.02em;">${itemsText}</div>
          ${giftLine}
          <div style="text-align: right; color: #888; font-size: 0.9em; margin-top: 4px;">應收：$${order.totalAmount || 0}</div>
        </div>
      `;
    });

    listContainer.innerHTML += html;
  }

  document.getElementById('future-orders-modal').classList.remove('hidden');
}

function closeFutureOrdersModal() {
  document.getElementById('future-orders-modal').classList.add('hidden');
}

document.getElementById('btn-future-orders').addEventListener('click', openFutureOrdersModal);
document.getElementById('btn-close-future-modal').addEventListener('click', closeFutureOrdersModal);
document.getElementById('btn-close-future-modal-x').addEventListener('click', closeFutureOrdersModal);

// ==========================================
// 6. 現場客人優惠券查詢與核銷
// ==========================================
let currentRedeemUid = null;

function openRedeemModal() {
  document.getElementById('redeem-phone-input').value = '';
  document.getElementById('redeem-member-info').innerText = '';
  document.getElementById('redeem-coupons-list').innerHTML = '';
  currentRedeemUid = null;
  document.getElementById('redeem-coupon-modal').classList.remove('hidden');
  document.getElementById('redeem-phone-input').focus();
}

function closeRedeemModal() {
  document.getElementById('redeem-coupon-modal').classList.add('hidden');
}

async function searchMemberCoupons() {
  const phone = document.getElementById('redeem-phone-input').value.trim();
  const infoEl = document.getElementById('redeem-member-info');
  const listEl = document.getElementById('redeem-coupons-list');

  if (!phone) return alert("請輸入客人手機號碼！");
  infoEl.innerText = "查詢中...";
  listEl.innerHTML = '';

  try {
    const userQ = query(collection(db, "users"), where("phone", "==", phone));
    const userSnap = await getDocs(userQ);

    if (userSnap.empty) {
      infoEl.innerText = "❌ 查無此手機號碼的會員資料。";
      return;
    }

    const memberDoc = userSnap.docs[0];
    const member = memberDoc.data();
    currentRedeemUid = memberDoc.id;
    infoEl.innerText = `👤 會員：${member.name || '顧客'}（累積消費 $${member.totalSpent || 0}）`;

    const couponsSnap = await getDocs(collection(db, "users", currentRedeemUid, "coupons"));
    const todayStr = new Date().toLocaleDateString('en-CA');
    const validList = [];

    couponsSnap.forEach(d => {
      const c = { id: d.id, ...d.data() };
      if (!c.isUsed && (!c.expiresAt || c.expiresAt >= todayStr)) validList.push(c);
    });

    if (validList.length === 0) {
      listEl.innerHTML = '<div style="text-align:center; color:#999; padding: 20px 0;">此會員目前沒有可用的優待券。</div>';
      return;
    }

    listEl.innerHTML = validList.map(c => {
      const desc = c.type === 'discount' ? `折抵現金 $${c.value}` : `贈送：${c.value}`;
      const weekdayTag = c.weekdayOnly ? ' <span style="background:#fff3cd; color:#856404; padding:2px 6px; border-radius:4px; font-size:0.8em;">僅限平日</span>' : '';
      return `
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; background: #fff8e6; border: 1px solid #ffe082; border-radius: 8px; padding: 12px; margin-bottom: 10px;">
          <div>
            <div style="font-weight: bold; color: #333;">🎟️ ${c.title}${weekdayTag}</div>
            <div style="color: #d84315; font-weight: bold; margin: 2px 0;">${desc}</div>
            <div style="font-size: 0.82em; color: #666;">低消：$${c.minSpend || 0} ｜ 效期至 ${c.expiresAt || '無限期'}</div>
          </div>
          <button class="btn-redeem-now" data-coupon-id="${c.id}" data-coupon-title="${c.title}" style="background: #28a745; color: white; border: none; padding: 10px 14px; border-radius: 6px; font-weight: bold; cursor: pointer; white-space: nowrap;">✅ 核銷</button>
        </div>
      `;
    }).join('');
  } catch (err) {
    console.error("查詢會員優惠券失敗", err);
    infoEl.innerText = "查詢失敗，請檢查網路或權限設定。";
  }
}

document.getElementById('redeem-coupons-list').addEventListener('click', async (e) => {
  const btn = e.target.closest('.btn-redeem-now');
  if (!btn || !currentRedeemUid) return;

  const couponId = btn.dataset.couponId;
  const title = btn.dataset.couponTitle;
  if (!confirm(`確定要現場核銷「${title}」嗎？核銷後即無法恢復。`)) return;

  btn.disabled = true;
  try {
    await updateDoc(doc(db, "users", currentRedeemUid, "coupons", couponId), {
      isUsed: true,
      usedAt: serverTimestamp(),
      usedBy: `pos_counter_${currentStoreId}`
    });
    alert(`✅ 已成功核銷「${title}」！`);
    searchMemberCoupons();
  } catch (err) {
    console.error("核銷失敗", err);
    alert("核銷失敗，請確認權限。");
    btn.disabled = false;
  }
});

document.getElementById('btn-open-redeem-modal').addEventListener('click', openRedeemModal);
document.getElementById('btn-close-redeem').addEventListener('click', closeRedeemModal);
document.getElementById('btn-close-redeem-x').addEventListener('click', closeRedeemModal);
document.getElementById('btn-search-member-coupons').addEventListener('click', searchMemberCoupons);
document.getElementById('redeem-phone-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') searchMemberCoupons(); });