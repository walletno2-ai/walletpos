import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-app.js";
import { getAuth, signInWithPopup, GoogleAuthProvider, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-auth.js";
import {
  getFirestore, doc, getDoc, getDocs, collection, addDoc, setDoc, updateDoc, deleteDoc,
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

let currentStoreId = null;
let unsubKitchen = null;

window.currentOrders = {};
window.futureOrders = [];

// ==========================================
// 輔助工具函式（分類後兩字、同類歸類＋好夥伴飲料置底）
// ==========================================
function getOrderAmount(order) {
  if (typeof order.finalTotal === 'number') return order.finalTotal;
  if (typeof order.totalAmount === 'number') return order.totalAmount;
  return 0;
}

function getDisplayCode(order) {
  if (order.pickupCode) return order.pickupCode;
  const phone = order.phone || '';
  return phone.length >= 3 ? phone.slice(-3) : '無';
}

function getCouponText(order) {
  if (order.couponUsed) {
    const c = order.couponUsed;
    return c.type === 'gift'
      ? `贈品券：${c.title}（隨單附贈：${c.value}）`
      : `折抵券：${c.title}（-$${c.discountAmount || c.value}）`;
  }
  if (order.couponSummary) return order.couponSummary;
  return '';
}

function getSourceBadgeHtml(source) {
  if (source === 'onsite_dinein') return '<span class="src-badge badge-dinein">🍽️ 內用</span>';
  if (source === 'onsite_takeout') return '<span class="src-badge badge-takeout">🥡 現場外帶</span>';
  if (source === 'offline') return '<span class="src-badge badge-offline">📞 現場/電話</span>';
  return '<span class="src-badge badge-online">🌐 網路預訂</span>';
}

// 擷取分類名稱後兩個字（例：厚道蛋餅 -> 蛋餅、有餡S吐司 -> 吐司、好夥伴飲料 -> 飲料）
function getShortCategory(category) {
  const cat = (category || '未分類').trim();
  return cat.length > 2 ? cat.slice(-2) : cat;
}

// 同類別歸類在一起，並將「好夥伴飲料」強制排至最後順序
function groupAndSortItems(items = []) {
  const groupsMap = new Map();

  items.forEach(item => {
    const cat = (item.category || '未分類').trim();
    if (!groupsMap.has(cat)) groupsMap.set(cat, []);
    groupsMap.get(cat).push(item);
  });

  const sortedCategories = Array.from(groupsMap.keys()).sort((a, b) => {
    const aIsDrink = a === '好夥伴飲料' || a.includes('好夥伴飲料');
    const bIsDrink = b === '好夥伴飲料' || b.includes('好夥伴飲料');
    if (aIsDrink && !bIsDrink) return 1;
    if (!aIsDrink && bIsDrink) return -1;
    return 0;
  });

  return sortedCategories.map(cat => ({
    category: cat,
    shortCategory: getShortCategory(cat),
    items: groupsMap.get(cat)
  }));
}

// ==========================================
// 🖨️ 出單機模組（模擬圖片預覽 / XP-N160II RawBT / 瀏覽器列印 / 關閉）
// ==========================================
const PrinterService = {
  getMode() {
    return localStorage.getItem('pos_printer_mode') || 'simulate';
  },
  setMode(mode) {
    localStorage.setItem('pos_printer_mode', mode);
  },

  // 繪製 80mm (576px) 廚單圖片並回傳 PNG DataURL
  buildReceiptImage(order) {
    const width = 576;
    const grouped = groupAndSortItems(order.items || []);
    const couponNote = getCouponText(order);

    // 動態計算圖片高度
    let totalHeight = 280;
    grouped.forEach((g, gIdx) => {
      if (gIdx > 0) totalHeight += 24;
      g.items.forEach(item => {
        totalHeight += 46;
        if (item.addonsText) totalHeight += 32;
      });
    });
    if (couponNote) totalHeight += 70;
    totalHeight += 120;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = totalHeight;
    const ctx = canvas.getContext('2d');

    // 純白底（熱感紙避免透明變全黑）
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, totalHeight);
    ctx.fillStyle = '#000000';
    ctx.textBaseline = 'top';

    const drawDashed = (yPos) => {
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([10, 8]);
      ctx.lineWidth = 3;
      ctx.moveTo(16, yPos);
      ctx.lineTo(width - 16, yPos);
      ctx.stroke();
      ctx.restore();
    };

    const drawThinLine = (yPos) => {
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([4, 6]);
      ctx.lineWidth = 1.5;
      ctx.moveTo(24, yPos);
      ctx.lineTo(width - 24, yPos);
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

    // 門市抬頭
    ctx.textAlign = 'center';
    ctx.font = "bold 26px 'Microsoft JhengHei', sans-serif";
    ctx.fillText(`門市：${order.storeId || currentStoreId || ''}`, width / 2, y);
    y += 38;

    // 黑底白字單號
    ctx.fillStyle = '#000000';
    ctx.fillRect(16, y, width - 32, 62);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = "bold 38px 'Microsoft JhengHei', sans-serif";
    ctx.fillText(typeLabel, width / 2, y + 12);
    y += 74;

    // 時間
    ctx.fillStyle = '#000000';
    ctx.font = "22px 'Microsoft JhengHei', sans-serif";
    const nowTime = new Date().toLocaleTimeString('zh-TW', { hour12: false });
    ctx.fillText(`取餐：${order.pickupTime || ''} ｜ 出單：${nowTime}`, width / 2, y);
    y += 34;

    drawDashed(y);
    y += 18;

    // 餐點明細（格式：[分類後兩字] 品名 x數量；同類歸類，好夥伴飲料排最後）
    grouped.forEach((group, gIdx) => {
      if (gIdx > 0) {
        drawThinLine(y);
        y += 16;
      }

      group.items.forEach(item => {
        const lineText = `[${group.shortCategory}] ${item.name}`;

        ctx.textAlign = 'left';
        ctx.font = "bold 30px 'Microsoft JhengHei', sans-serif";
        ctx.fillText(lineText, 16, y);

        ctx.textAlign = 'right';
        ctx.font = "bold 34px 'Microsoft JhengHei', sans-serif";
        ctx.fillText(`x${item.qty}`, width - 16, y - 2);
        y += 40;

        if (item.addonsText) {
          ctx.textAlign = 'left';
          ctx.font = "24px 'Microsoft JhengHei', sans-serif";
          ctx.fillText(`   └ ${item.addonsText}`, 16, y);
          y += 32;
        } else {
          y += 6;
        }
      });
    });

    // 優惠券／贈品提醒
    if (couponNote) {
      y += 6;
      drawDashed(y);
      y += 16;
      ctx.textAlign = 'left';
      ctx.font = "bold 25px 'Microsoft JhengHei', sans-serif";
      ctx.fillText(`🎁 ${couponNote}`, 16, y);
      y += 42;
    }

    // 底部金額與付款狀態
    drawDashed(y);
    y += 18;
    ctx.textAlign = 'left';
    ctx.font = "bold 32px 'Microsoft JhengHei', sans-serif";
    ctx.fillText(order.isPaid ? '✅ 已付款' : '💵 待收款', 16, y);

    ctx.textAlign = 'right';
    ctx.fillText(`總計 $${getOrderAmount(order)}`, width - 16, y);
    y += 58;

    // 切紙留白
    ctx.textAlign = 'center';
    ctx.font = "18px 'Microsoft JhengHei', sans-serif";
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

// 綁定模擬預覽視窗關閉
const closePrintPreview = () => document.getElementById('print-preview-modal')?.classList.add('hidden');
document.getElementById('btn-close-print-x')?.addEventListener('click', closePrintPreview);
document.getElementById('btn-close-print-bottom')?.addEventListener('click', closePrintPreview);

// ==========================================
// 1. 權限認證與門市載入
// ==========================================
document.getElementById('btn-google-login').addEventListener('click', () => signInWithPopup(auth, provider));
document.getElementById('btn-logout').addEventListener('click', () => signOut(auth));

const printerSelect = document.getElementById('printer-mode-select');
printerSelect.value = PrinterService.getMode();
printerSelect.addEventListener('change', (e) => PrinterService.setMode(e.target.value));

onAuthStateChanged(auth, async (user) => {
  if (user) {
    document.getElementById('login-section').classList.add('hidden');
    document.getElementById('pos-dashboard').classList.remove('hidden');

    const adminRef = doc(db, "admins", user.uid);
    const adminSnap = await getDoc(adminRef);

    if (adminSnap.exists()) {
      const allowedStores = adminSnap.data().allowedStores || [];
      const select = document.getElementById('store-select');
      select.innerHTML = '';

      allowedStores.forEach(store => {
        const opt = document.createElement('option');
        opt.value = store;
        opt.innerText = store;
        select.appendChild(opt);
      });

      if (allowedStores.length > 0) {
        currentStoreId = allowedStores[0];
        listenToKitchenOrders(currentStoreId);
      }

      select.onchange = (e) => {
        currentStoreId = e.target.value;
        listenToKitchenOrders(currentStoreId);
      };
    } else {
      alert("⚠️ 權限不足：您的帳號尚未開通 POS 系統訪問權限。");
      signOut(auth);
    }
  } else {
    document.getElementById('login-section').classList.remove('hidden');
    document.getElementById('pos-dashboard').classList.add('hidden');
    if (unsubKitchen) { unsubKitchen(); unsubKitchen = null; }
  }
});

// ==========================================
// 2. 核心：即時監聽三欄訂單（待結帳 / 製作中 / 待取餐）與未來預訂單
// ==========================================
function listenToKitchenOrders(storeId) {
  if (unsubKitchen) unsubKitchen();

  const ordersRef = collection(db, "orders");
  const q = query(
    ordersRef,
    where("storeId", "==", storeId),
    where("status", "in", ["unpaid", "pending", "modified", "ready"])
  );

  unsubKitchen = onSnapshot(q, (snapshot) => {
    const unpaidList = document.getElementById('unpaid-list');
    const pendingList = document.getElementById('pending-list');
    const readyList = document.getElementById('ready-list');
    unpaidList.innerHTML = '';
    pendingList.innerHTML = '';
    readyList.innerHTML = '';

    window.currentOrders = {};
    window.futureOrders = [];

    const todayStr = new Date().toLocaleDateString('en-CA');
    const nowMs = Date.now();

    const allOrders = [];
    snapshot.forEach(docSnap => allOrders.push({ id: docSnap.id, ...docSnap.data() }));
    allOrders.sort((a, b) => (a.pickupTime || '').localeCompare(b.pickupTime || ''));

    let countUnpaid = 0, countPending = 0, countReady = 0;

    allOrders.forEach(order => {
      const orderDate = (order.pickupTime || todayStr).split(' ')[0];

      // 未來預訂單（排除未付款廢單）
      if (orderDate > todayStr && order.status !== 'unpaid') {
        window.futureOrders.push(order);
        return;
      }

      window.currentOrders[order.id] = order;
      const code = getDisplayCode(order);
      const payAmt = getOrderAmount(order);
      const couponNote = getCouponText(order);
      const srcBadge = getSourceBadgeHtml(order.source);
      const displayTime = (order.pickupTime || '').length >= 10
        ? order.pickupTime.substring(5)
        : (order.pickupTime || '');

      // === 欄 1：現場待結帳 (unpaid) ===
      if (order.status === 'unpaid') {
        // 自動過濾超過 2 小時未結帳的舊廢單
        const createdMs = order.createdAt?.toMillis?.() || nowMs;
        if (nowMs - createdMs > 2 * 60 * 60 * 1000) return;

        countUnpaid++;
        const grouped = groupAndSortItems(order.items || []);
        const itemsPreview = grouped.map((group, gIdx) => {
          const sep = gIdx > 0 ? '<div style="border-top:1px dashed #eee; margin:4px 0;"></div>' : '';
          return sep + group.items.map(i =>
            `<div style="font-size:0.95em; color:#333; margin:3px 0;">
              <span style="background:#e8daef; color:#732d91; padding:1px 5px; border-radius:4px; font-size:0.82em; font-weight:bold; margin-right:4px;">[${group.shortCategory}]</span>
              ${i.name}${i.addonsText ? ` (+${i.addonsText})` : ''} <strong>x${i.qty}</strong>
            </div>`
          ).join('');
        }).join('');

        unpaidList.innerHTML += `
          <div class="unpaid-card">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
              <div>${srcBadge} <strong style="font-size:1.15em; margin-left:4px;">後三碼 *${code}</strong></div>
              <span style="font-size:0.85em; color:#666;">${order.customerName || '會員'}</span>
            </div>
            <div style="background:white; border:1px solid #f1f1f1; border-radius:6px; padding:8px; margin-bottom:8px;">
              ${itemsPreview}
            </div>
            ${couponNote ? `<div style="background:#fff3cd; color:#856404; padding:5px 8px; border-radius:4px; font-size:0.85em; font-weight:bold; margin-bottom:8px;">🎟️ ${couponNote}</div>` : ''}
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
              <span style="font-size:0.9em; color:#666;">應收金額</span>
              <strong style="font-size:1.35em; color:#dc3545;">$${payAmt}</strong>
            </div>
            <div style="display:flex; gap:6px;">
              <button onclick="confirmOnsitePayment('${order.id}')" style="flex:2; background:#28a745; color:white; border:none; padding:9px; border-radius:6px; font-weight:bold; cursor:pointer; font-size:0.98em;">
                ${order.source === 'onsite_dinein' ? '💰 收款並給號碼牌' : '💰 已收款送廚'}
              </button>
              <button onclick="cancelUnpaidOrder('${order.id}')" style="flex:0.7; background:#6c757d; color:white; border:none; padding:9px; border-radius:6px; font-weight:bold; cursor:pointer; font-size:0.9em;">作廢</button>
            </div>
          </div>
        `;
      }
      // === 欄 2：今日製作中 (pending / modified) ===
      else if (order.status === 'pending' || order.status === 'modified') {
        countPending++;
        const isModified = order.status === 'modified';
        const srcClass = order.source === 'onsite_dinein' ? 'dinein' : (order.source === 'onsite_takeout' ? 'takeout' : '');
        const totalItems = (order.items || []).reduce((sum, i) => sum + (i.qty || 1), 0);
        const codeLabel = order.source === 'onsite_dinein' ? `牌 #${code}` : `*${code}`;

        pendingList.innerHTML += `
          <div class="compact-card pending-card ${srcClass} ${isModified ? 'modified' : ''}" onclick="openOrderModal('${order.id}')">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
              ${srcBadge}
              ${order.isPaid ? '<span class="src-badge badge-paid">已付</span>' : ''}
            </div>
            <div style="font-size: 1.25em; font-weight: bold; color: #d9534f;">${displayTime}</div>
            <div style="font-size: 1.3em; font-weight: 900; color: #222; margin: 4px 0;">${codeLabel}</div>
            <div style="font-size: 0.95em; color: #555; font-weight: bold;">共 ${totalItems} 項</div>
            ${couponNote ? '<div style="color:#d35400; font-size:0.8em; font-weight:bold; margin-top:4px;">🎁 含優惠/贈品</div>' : ''}
            ${isModified ? '<div style="color:#dc3545; font-size:0.85em; font-weight:bold; margin-top:4px;">⚠️ 客人剛修改</div>' : ''}
          </div>
        `;
      }
      // === 欄 3：今日待取餐 (ready) ===
      else if (order.status === 'ready') {
        countReady++;
        const srcClass = order.source === 'onsite_dinein' ? 'dinein'
          : (order.source === 'onsite_takeout' ? 'takeout' : (order.source === 'offline' ? 'offline' : ''));
        const codeTitle = order.source === 'onsite_dinein' ? '內用號碼牌' : '取餐後三碼/單號';
        const payTag = order.isPaid
          ? `<div style="color:#28a745; font-weight:bold; font-size:1em; margin-bottom:10px;">✅ 已付款（直接交餐）</div>`
          : `<div style="color:#d9534f; font-weight:bold; font-size:1.25em; margin-bottom:10px;">💵 待收 $${payAmt}</div>`;

        readyList.innerHTML += `
          <div class="compact-card ready-card ${srcClass}">
            <div style="margin-bottom:4px;">${srcBadge}</div>
            <div style="font-size: 0.85em; color: #777;">${codeTitle}</div>
            <div style="font-size: 2.3em; font-weight: 900; color: #155724; margin: 4px 0;">${code}</div>
            ${payTag}
            <button onclick="markOrderFinished('${order.id}', '${order.uid || ''}', ${payAmt})" style="background: #17a2b8; color: white; border: none; padding: 9px; border-radius: 6px; font-weight: bold; font-size: 1em; cursor: pointer;">
              ${order.isPaid ? '🏁 已交餐消號' : '💰 結帳取餐'}
            </button>
          </div>
        `;
      }
    });

    if (countUnpaid === 0) unpaidList.innerHTML = '<div style="text-align:center; color:#999; padding:25px 0;">目前無現場待結帳訂單</div>';
    if (countPending === 0) pendingList.innerHTML = '<div style="grid-column:1/-1; text-align:center; color:#999; padding:25px 0;">今日目前無製作中訂單</div>';
    if (countReady === 0) readyList.innerHTML = '<div style="grid-column:1/-1; text-align:center; color:#999; padding:25px 0;">今日無待取餐訂單</div>';

    // 更新未來預訂單按鈕
    const futureBtn = document.getElementById('btn-future-orders');
    const futureBadge = document.getElementById('future-count-badge');
    if (window.futureOrders.length > 0) {
      futureBtn.classList.remove('hidden');
      futureBadge.innerText = window.futureOrders.length;
    } else {
      futureBtn.classList.add('hidden');
    }
  });
}

// ==========================================
// 3. 現場待結帳放行（內用輸入號碼牌、外帶後三碼、同步累點＋核銷券＋出單）
// ==========================================
window.confirmOnsitePayment = async (orderId) => {
  const order = window.currentOrders[orderId];
  if (!order) return;

  const payAmt = getOrderAmount(order);
  let finalPickupCode = getDisplayCode(order);

  if (order.source === 'onsite_dinein') {
    const inputCode = prompt(`【內用結帳】應收金額：$${payAmt}\n請輸入發給客人的「號碼牌號碼」：`, '');
    if (!inputCode || !inputCode.trim()) return;
    finalPickupCode = inputCode.trim();
  } else {
    if (!confirm(`【現場外帶結帳】後三碼 *${finalPickupCode}\n確認已收款 $${payAmt} 並送廚房製作？`)) return;
  }

  try {
    await runTransaction(db, async (transaction) => {
      const orderRef = doc(db, "orders", orderId);
      const orderSnap = await transaction.get(orderRef);
      if (!orderSnap.exists() || orderSnap.data().status !== 'unpaid') {
        throw new Error("此單已結帳或已取消，請勿重複操作！");
      }

      if (order.uid && order.pendingCouponId) {
        const couponRef = doc(db, "users", order.uid, "coupons", order.pendingCouponId);
        const couponSnap = await transaction.get(couponRef);
        if (couponSnap.exists() && !couponSnap.data().isUsed) {
          transaction.update(couponRef, {
            isUsed: true,
            usedAt: serverTimestamp(),
            usedBy: `pos_counter_${currentStoreId}`
          });
        }
      }

      transaction.update(orderRef, {
        status: "pending",
        isPaid: true,
        pickupCode: finalPickupCode,
        paidAt: serverTimestamp()
      });

      if (order.uid && payAmt > 0) {
        const userRef = doc(db, "users", order.uid);
        transaction.update(userRef, { totalSpent: increment(payAmt) });
      }
    });

    // 觸發模擬出單機圖片預覽或實體出單機
    await PrinterService.printTicket({ ...order, isPaid: true, pickupCode: finalPickupCode });
  } catch (err) {
    alert("結帳放行失敗：" + err.message);
  }
};

window.cancelUnpaidOrder = async (orderId) => {
  if (!confirm("確定作廢這筆未結帳的現場單？")) return;
  await updateDoc(doc(db, "orders", orderId), { status: "cancelled" });
};

// ==========================================
// 4. 訂單明細彈窗（依分類歸類、飲料置底、點擊劃單、補印廚單、通知完成）
// ==========================================
window.openOrderModal = (orderId) => {
  const order = window.currentOrders[orderId];
  if (!order) return;

  const code = getDisplayCode(order);
  const payAmt = getOrderAmount(order);
  const couponNote = getCouponText(order);
  const displayTime = (order.pickupTime || '').length >= 10
    ? order.pickupTime.substring(5)
    : (order.pickupTime || '');
  const codeDisplay = order.source === 'onsite_dinein' ? `內用號碼牌 #${code}` : `後三碼 *${code}`;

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

  document.getElementById('order-modal-details').innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; border-bottom:2px solid #dee2e6; padding-bottom:10px; margin-bottom:14px;">
      <div>
        ${getSourceBadgeHtml(order.source)}
        <strong style="font-size:1.5em; color:#d9534f; margin-left:6px;">${codeDisplay}</strong>
      </div>
      <div style="text-align:right; font-size:0.95em; color:#555;">
        <div>取餐：<strong>${displayTime}</strong></div>
        <div>客人：${order.customerName || '顧客'}</div>
      </div>
    </div>

    ${order.status === 'modified' ? '<div style="background:#f8d7da; color:#721c24; padding:8px 12px; border-radius:6px; font-weight:bold; margin-bottom:12px;">⚠️ 此單已被客人修改，請重新核對品項！</div>' : ''}
    ${couponNote ? `<div style="background:#fff3cd; border:2px solid #ffc107; color:#856404; padding:10px 12px; border-radius:8px; font-weight:bold; font-size:1.08em; margin-bottom:14px;">🎁 ${couponNote}</div>` : ''}

    <div style="background:#f8f9fa; padding:14px; border-radius:8px; margin-bottom:14px; border:1px solid #e9ecef;">
      <div style="font-size:0.85em; color:#888; margin-bottom:10px; border-bottom:1px dashed #ddd; padding-bottom:6px;">💡 點擊餐點品項可劃線標記已完成（已依類別歸類・飲料置底）</div>
      ${itemsHtml}
    </div>

    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px; font-size:1.15em; font-weight:bold;">
      <span>${order.isPaid ? '<span style="color:#28a745;">✅ 已於櫃檯結帳</span>' : '<span style="color:#d9534f;">💵 取餐時收款</span>'}</span>
      <span style="color:#d9534f; font-size:1.25em;">總計：$${payAmt}</span>
    </div>

    <div style="display:flex; gap:8px;">
      <button onclick="reprintOrder('${order.id}')" style="flex:0.9; background:#34495e; color:white; border:none; padding:14px; font-size:1em; border-radius:6px; cursor:pointer; font-weight:bold;">🖨️ 出單/預覽</button>
      <button onclick="markOrderReadyAndClose('${order.id}')" style="flex:2; background:#28a745; color:white; border:none; padding:14px; font-size:1.2em; border-radius:6px; cursor:pointer; font-weight:bold;">✅ 廚房已做好（推上電視看板）</button>
    </div>
  `;
  document.getElementById('order-modal').classList.remove('hidden');
};

window.reprintOrder = (orderId) => {
  const order = window.currentOrders[orderId];
  if (!order) return;
  if (PrinterService.getMode() === 'off') {
    alert("目前頂部出單機模式為「關閉」，請先切換為「模擬出單機」或實體出單模式。");
    return;
  }
  PrinterService.printTicket(order);
};

function closeOrderModal() {
  document.getElementById('order-modal').classList.add('hidden');
}
document.getElementById('btn-close-order-modal').addEventListener('click', closeOrderModal);

// 廚房按「已完成」→ 同步寫入公開叫號板 ready_board（供智慧電視 board.html 顯示）
window.markOrderReadyAndClose = async (orderId) => {
  const order = window.currentOrders[orderId];
  if (!order) return;
  const code = getDisplayCode(order);

  await updateDoc(doc(db, "orders", orderId), { status: "ready" });
  await setDoc(doc(db, "branches", currentStoreId, "ready_board", orderId), {
    code: code,
    source: order.source || "online",
    updatedAt: serverTimestamp()
  });
  closeOrderModal();
};

// 結案消號（防重複加點：isPaid === true 的現場單不再重複累加 totalSpent）
window.markOrderFinished = async (orderId, uid, amount) => {
  const order = window.currentOrders[orderId];
  const alreadyPaid = order?.isPaid === true;
  const isOnlineMember = uid && uid !== 'null' && uid !== 'undefined' && uid !== '';

  const msg = alreadyPaid
    ? `此單已於點餐時完成付款與累點。\n確認已交餐並從電視看板消號？`
    : (isOnlineMember ? `確認收款 $${amount} 並為會員累加消費進度？` : `確認現場/電話單已取餐結案？`);
  if (!confirm(msg)) return;

  await updateDoc(doc(db, "orders", orderId), { status: "finished" });
  await deleteDoc(doc(db, "branches", currentStoreId, "ready_board", orderId));

  if (!alreadyPaid && isOnlineMember && amount > 0) {
    await updateDoc(doc(db, "users", uid), { totalSpent: increment(amount) });
  }
};

// ==========================================
// 5. 現場 / 電話手動快速叫號
// ==========================================
document.getElementById('btn-add-manual-ready').addEventListener('click', async () => {
  if (!currentStoreId) return alert("請先選擇門市");
  const codeInput = document.getElementById('manual-code');
  const amtInput = document.getElementById('manual-amount');

  const code = codeInput.value.trim();
  const amount = parseInt(amtInput.value, 10) || 0;
  if (!code) return alert("請輸入電話後三碼或現場單號！");

  const todayStr = new Date().toLocaleDateString('en-CA');
  const nowTime = new Date().toTimeString().slice(0, 5);

  const docRef = await addDoc(collection(db, "orders"), {
    storeId: currentStoreId,
    uid: null,
    source: "offline",
    isPaid: false,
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
});

// ==========================================
// 6. 未來預訂單彈窗（備貨清單）
// ==========================================
function openFutureOrdersModal() {
  const listContainer = document.getElementById('future-orders-list');
  listContainer.innerHTML = '';

  if (window.futureOrders.length === 0) {
    listContainer.innerHTML = '<p style="text-align:center; color:#999;">目前無未來預訂單</p>';
  } else {
    const groupedByDate = {};
    window.futureOrders.forEach(order => {
      const date = (order.pickupTime || '').split(' ')[0];
      if (!groupedByDate[date]) groupedByDate[date] = [];
      groupedByDate[date].push(order);
    });

    for (const [date, ordersInDate] of Object.entries(groupedByDate)) {
      let html = `<div style="background:#e9ecef; padding:8px 12px; font-weight:bold; color:#495057; border-radius:4px; margin-top:14px; margin-bottom:8px;">📅 取餐日：${date}（共 ${ordersInDate.length} 單）</div>`;
      ordersInDate.forEach(order => {
        const time = (order.pickupTime || '').split(' ')[1] || '';
        const grouped = groupAndSortItems(order.items || []);
        const itemsText = grouped.flatMap(g =>
          g.items.map(i => `[${g.shortCategory}] ${i.name}${i.addonsText ? `(+${i.addonsText})` : ''} x${i.qty}`)
        ).join('、');
        const couponNote = getCouponText(order);

        html += `
          <div class="future-order-item">
            <div style="display:flex; justify-content:space-between; margin-bottom:4px;">
              <strong style="color:#d9534f;">取餐時間：${time}</strong>
              <span style="color:#555;">${order.customerName || '顧客'} (*${getDisplayCode(order)})</span>
            </div>
            <div style="color:#222; line-height:1.5; font-size:1.05em;">${itemsText}</div>
            ${couponNote ? `<div style="color:#d35400; font-size:0.9em; font-weight:bold; margin-top:3px;">🎁 ${couponNote}</div>` : ''}
            <div style="text-align:right; color:#777; font-size:0.9em;">總計：$${getOrderAmount(order)}</div>
          </div>
        `;
      });
      listContainer.innerHTML += html;
    }
  }
  document.getElementById('future-orders-modal').classList.remove('hidden');
}

function closeFutureOrdersModal() {
  document.getElementById('future-orders-modal').classList.add('hidden');
}
document.getElementById('btn-future-orders').addEventListener('click', openFutureOrdersModal);
document.getElementById('btn-close-future-x').addEventListener('click', closeFutureOrdersModal);
document.getElementById('btn-close-future-bottom').addEventListener('click', closeFutureOrdersModal);

// ==========================================
// 7. 櫃檯現場會員優惠券核銷（依手機號碼查詢）
// ==========================================
const redeemModal = document.getElementById('redeem-coupon-modal');
document.getElementById('btn-open-redeem').addEventListener('click', () => {
  redeemModal.classList.remove('hidden');
  document.getElementById('redeem-phone-input').focus();
});
const closeRedeemModal = () => redeemModal.classList.add('hidden');
document.getElementById('btn-close-redeem-x').addEventListener('click', closeRedeemModal);
document.getElementById('btn-close-redeem-bottom').addEventListener('click', closeRedeemModal);

async function searchMemberCoupons() {
  const phone = document.getElementById('redeem-phone-input').value.trim();
  const infoEl = document.getElementById('redeem-member-info');
  const listEl = document.getElementById('redeem-coupons-list');

  if (!phone) return alert("請輸入客人手機號碼！");
  infoEl.innerText = '查詢中...';
  listEl.innerHTML = '';

  try {
    const userQ = query(collection(db, "users"), where("phone", "==", phone));
    const userSnap = await getDocs(userQ);
    if (userSnap.empty) {
      infoEl.innerText = '';
      listEl.innerHTML = '<div style="text-align:center; color:#dc3545; padding:20px 0;">查無此手機號碼的會員資料</div>';
      return;
    }

    const memberDoc = userSnap.docs[0];
    const member = memberDoc.data();
    const uid = memberDoc.id;
    infoEl.innerText = `👤 會員：${member.name || '顧客'} ｜ 累積消費：$${member.totalSpent || 0}`;

    const couponsSnap = await getDocs(query(collection(db, "users", uid, "coupons"), where("isUsed", "==", false)));
    const todayStr = new Date().toLocaleDateString('en-CA');
    const available = [];
    couponsSnap.forEach(cDoc => {
      const c = { id: cDoc.id, ...cDoc.data() };
      if (!c.expiresAt || c.expiresAt >= todayStr) available.push(c);
    });

    if (available.length === 0) {
      listEl.innerHTML = '<div style="text-align:center; color:#999; padding:20px 0;">此會員目前無可用的優待券</div>';
      return;
    }

    available.forEach(c => {
      const desc = (c.type === 'gift' || c.type === 'item') ? `贈品：${c.value}` : `折抵：$${c.value}`;
      const cond = `${c.minSpend ? `滿 $${c.minSpend} 可用` : '無低消'}${c.weekdayOnly ? '・限平日' : ''}`;
      listEl.innerHTML += `
        <div class="coupon-row">
          <div>
            <div style="font-weight:bold; color:#d35400; font-size:1.05em;">🎟️ ${c.title}</div>
            <div style="font-size:0.9em; color:#333; margin-top:2px;">${desc}（${cond}）</div>
            ${c.expiresAt ? `<div style="font-size:0.8em; color:#888;">效期至：${c.expiresAt}</div>` : ''}
          </div>
          <button onclick="redeemMemberCoupon('${uid}', '${c.id}', '${c.title.replace(/'/g, "\\'")}')" style="background:#28a745; color:white; border:none; padding:8px 14px; border-radius:6px; font-weight:bold; cursor:pointer; white-space:nowrap;">✅ 核銷</button>
        </div>
      `;
    });
  } catch (err) {
    console.error("查詢會員優惠券失敗", err);
    infoEl.innerText = '';
    listEl.innerHTML = '<div style="text-align:center; color:#dc3545; padding:20px 0;">查詢失敗，請檢查網路或權限</div>';
  }
}

document.getElementById('btn-search-member').addEventListener('click', searchMemberCoupons);
document.getElementById('redeem-phone-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') searchMemberCoupons();
});

window.redeemMemberCoupon = async (uid, couponId, title) => {
  if (!confirm(`確認現場核銷優惠券【${title}】？\n核銷後將立即從客人手機上失效。`)) return;
  try {
    await updateDoc(doc(db, "users", uid, "coupons", couponId), {
      isUsed: true,
      usedAt: serverTimestamp(),
      usedBy: `pos_counter_${currentStoreId}`
    });
    alert(`✅ 已核銷【${title}】！`);
    searchMemberCoupons();
  } catch (err) {
    alert("核銷失敗：" + err.message);
  }
};