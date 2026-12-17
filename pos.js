import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-app.js";
import {
  getAuth,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/10.7.0/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  collection,
  onSnapshot,
  query,
  where,
  increment,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.7.0/firebase-firestore.js";

// ==========================================
// TODO: 請替換為您的 Firebase 專案設定
// ==========================================
const firebaseConfig = {
  apiKey: "AIzaSyDjz0VUwlzRaxchvxVz-uWmOcCbEWUlKho",
  authDomain: "wallet-2026pos.firebaseapp.com",
  projectId: "wallet-2026pos"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const provider = new GoogleAuthProvider();

let currentStoreId = null;
let unsubKitchen = null;
let isInitialOrderLoad = true;
const printedOrderIds = new Set(JSON.parse(localStorage.getItem('pos_printed_ids') || '[]'));

window.currentOrders = {};

function markAsPrinted(orderId) {
  printedOrderIds.add(orderId);
  const arr = Array.from(printedOrderIds).slice(-200);
  localStorage.setItem('pos_printed_ids', JSON.stringify(arr));
}

// ==========================================
// 1. 餐點分類與排序工具（飲料排最後）
// ==========================================
function getShortCategory(category) {
  const c = (category || '其他').trim();
  if (c.includes('蛋餅')) return '蛋餅';
  if (c.includes('吐司')) return '吐司';
  if (c.includes('漢堡')) return '漢堡';
  if (c.includes('鐵板麵')) return '鐵板麵';
  if (c.includes('飲料') || c.includes('飲品') || c.includes('好夥伴')) return '飲料';
  return c.length > 2 ? c.slice(-2) : c;
}

function groupAndSortItems(items) {
  const groups = new Map();
  (items || []).forEach(item => {
    const shortCat = getShortCategory(item.category);
    if (!groups.has(shortCat)) groups.set(shortCat, []);
    groups.get(shortCat).push(item);
  });

  return Array.from(groups.entries())
    .map(([shortCategory, list]) => ({ shortCategory, items: list }))
    .sort((a, b) => {
      const aIsDrink = a.shortCategory === '飲料' ? 1 : 0;
      const bIsDrink = b.shortCategory === '飲料' ? 1 : 0;
      return aIsDrink - bIsDrink;
    });
}

// ==========================================
// 2. 🖨️ 出單機服務 (APK 原生藍牙靜默出單 / RawBT / 瀏覽器)
// ==========================================
const PrinterService = {
  getMode() {
    if (window.AndroidPrinter) {
      return localStorage.getItem('pos_printer_mode') || 'rawbt_img';
    }
    return localStorage.getItem('pos_printer_mode') || 'off';
  },
  setMode(mode) {
    localStorage.setItem('pos_printer_mode', mode);
  },

  buildReceiptImage(order) {
    const width = 576;
    const padding = 20;
    const maxTextWidth = width - padding * 2;
    const grouped = groupAndSortItems(order.items || []);

    const measureCanvas = document.createElement('canvas');
    const mCtx = measureCanvas.getContext('2d');

    const wrapText = (text, maxW, font) => {
      mCtx.font = font;
      const lines = [];
      let current = '';
      for (const ch of String(text)) {
        const test = current + ch;
        if (mCtx.measureText(test).width > maxW && current) {
          lines.push(current);
          current = ch;
        } else {
          current = test;
        }
      }
      if (current) lines.push(current);
      return lines;
    };

    const drawQueue = [];
    let y = 24;

    const addText = (text, font, lineHeight, align = 'left', extraGap = 0) => {
      const lines = wrapText(text, maxTextWidth, font);
      lines.forEach(line => {
        drawQueue.push({ type: 'text', text: line, font, y, align });
        y += lineHeight;
      });
      y += extraGap;
    };

    const addDivider = (gap = 14) => {
      y += 6;
      drawQueue.push({ type: 'line', y });
      y += gap;
    };

    // 1. 單別與號碼（從 48px 加大到 60px）
    const phoneSuffix = (order.phone || '').length >= 3 ? order.phone.slice(-3) : '無';
    const typeLabel = order.source === 'onsite_dinein'
      ? `【內用】#${order.pickupCode || ''}`
      : order.source === 'onsite_takeout'
        ? `【外帶】*${order.pickupCode || phoneSuffix}`
        : `【預訂】*${phoneSuffix}`;

    addText(typeLabel, 'bold 60px sans-serif', 74, 'center', 8);

    // 2. 顧客與取餐時間（從 30px/28px 加大到 36px/34px）
    if (order.customerName) {
      addText(`顧客：${order.customerName}`, 'bold 36px sans-serif', 46, 'center');
    }
    const displayTime = order.pickupTime ? order.pickupTime.substring(5) : new Date().toLocaleTimeString('zh-TW', { hour12: false });
    addText(`取餐：${displayTime}`, 'bold 34px sans-serif', 44, 'center', 4);
    addDivider(16);

    // 3. 餐點明細（品項從 36px 加大到 46px；加註從 28px 加大到 36px）
    if (grouped.length === 0) {
      addText('(無明細 / 現場叫號單)', 'bold 34px sans-serif', 46, 'center', 8);
    } else {
      grouped.forEach((group, gIdx) => {
        if (gIdx > 0) addDivider(14);
        group.items.forEach(item => {
          const itemLine = `[${group.shortCategory}] ${item.name}  x${item.qty}`;
          addText(itemLine, 'bold 46px sans-serif', 60, 'left', 4);
          if (item.addonsText) {
            addText(`   +${item.addonsText}`, 'bold 36px sans-serif', 46, 'left', 6);
          }
        });
      });
    }

    // 4. 優惠券／備註（從 30px 加大到 36px）
    if (order.couponSummary) {
      addDivider(14);
      addText(`優惠：${order.couponSummary}`, 'bold 36px sans-serif', 48, 'left', 4);
    }

    addDivider(16);

    // 5. 付款狀態與總計（從 40px 加大到 48px）
    const payStatus = order.isPaid ? '已付款' : '未付款';
    const amount = order.finalTotal ?? order.totalAmount ?? 0;
    addText(`${payStatus}   總計：$${amount}`, 'bold 48px sans-serif', 62, 'center', 10);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = Math.max(y + 32, 200);
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#000000';
    ctx.textBaseline = 'top';

    drawQueue.forEach(cmd => {
      if (cmd.type === 'text') {
        ctx.font = cmd.font;
        if (cmd.align === 'center') {
          ctx.textAlign = 'center';
          ctx.fillText(cmd.text, width / 2, cmd.y);
        } else {
          ctx.textAlign = 'left';
          ctx.fillText(cmd.text, padding, cmd.y);
        }
      } else if (cmd.type === 'line') {
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 4;
        ctx.setLineDash([12, 8]);
        ctx.beginPath();
        ctx.moveTo(padding, cmd.y);
        ctx.lineTo(width - padding, cmd.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    });

    return canvas.toDataURL('image/png');
  },

  async printTicket(order) {
    const mode = this.getMode();
    if (mode === 'off') {
      console.log('[PrinterService] 出單機已關閉：', order);
      return;
    }

    if (mode === 'rawbt_img' || window.AndroidPrinter) {
      const dataUrl = this.buildReceiptImage(order);
      if (window.AndroidPrinter && typeof window.AndroidPrinter.printImage === 'function') {
        window.AndroidPrinter.printImage(dataUrl);
      } else if (mode === 'rawbt_img') {
        window.location.href = `intent:${dataUrl}#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;`;
      }
    } else if (mode === 'browser') {
      this.printViaBrowser(order);
    }
  },

  printViaBrowser(order) {
    const dataUrl = this.buildReceiptImage(order);
    const win = window.open('', '_blank', 'width=380,height=600');
    if (!win) return alert('瀏覽器封鎖了列印視窗，請允許彈出式視窗。');
    win.document.write(`
      <html><head><title>廚單列印</title>
      <style>@page{margin:0;size:80mm auto;}body{margin:0;text-align:center;}img{width:100%;max-width:576px;}</style>
      </head><body><img src="${dataUrl}" onload="window.print();setTimeout(()=>window.close(),500);"/></body></html>
    `);
    win.document.close();
  }
};

window.PrinterService = PrinterService;

const printerSelect = document.getElementById('printer-mode-select');
if (printerSelect) {
  printerSelect.value = PrinterService.getMode();
  printerSelect.addEventListener('change', (e) => PrinterService.setMode(e.target.value));
}

const testPrintBtn = document.getElementById('btn-test-print');
if (testPrintBtn) {
  testPrintBtn.addEventListener('click', () => {
    PrinterService.printTicket({
      id: 'TEST',
      source: 'onsite_takeout',
      pickupCode: '888',
      customerName: '測試顧客',
      phone: '0912345888',
      pickupTime: `${new Date().toLocaleDateString('en-CA')} ${new Date().toTimeString().slice(0, 5)}`,
      items: [
        { category: '蛋餅', name: '培根蛋餅', qty: 1, addonsText: '加起司' },
        { category: '飲料', name: '大杯冰奶茶', qty: 2, addonsText: '微糖' }
      ],
      totalAmount: 115,
      isPaid: true
    });
  });
}

// ==========================================
// 3. 權限認證與門市載入（APK 自動改用 Redirect 登入）
// ==========================================
getRedirectResult(auth).catch((err) => {
  console.error('Redirect 登入失敗：', err);
});

const loginBtn = document.getElementById('btn-google-login');
if (loginBtn) {
  loginBtn.addEventListener('click', () => {
    if (window.AndroidPrinter) {
      signInWithRedirect(auth, provider);
    } else {
      signInWithPopup(auth, provider).catch((err) => console.error('登入失敗：', err));
    }
  });
}

const logoutBtn = document.getElementById('btn-logout');
if (logoutBtn) {
  logoutBtn.addEventListener('click', () => signOut(auth));
}

onAuthStateChanged(auth, async (user) => {
  const loginSection = document.getElementById('login-section');
  const posDashboard = document.getElementById('pos-dashboard');

  if (user) {
    if (loginSection) loginSection.classList.add('hidden');
    if (posDashboard) posDashboard.classList.remove('hidden');

    const adminRef = doc(db, "admins", user.uid);
    const adminSnap = await getDoc(adminRef);

    if (adminSnap.exists()) {
      const allowedStores = adminSnap.data().allowedStores || [];
      const select = document.getElementById('store-select');
      if (select) {
        select.innerHTML = '';
        allowedStores.forEach(store => {
          const opt = document.createElement('option');
          opt.value = store;
          opt.innerText = store;
          select.appendChild(opt);
        });

        select.onchange = (e) => {
          currentStoreId = e.target.value;
          isInitialOrderLoad = true;
          listenToKitchenOrders(currentStoreId);
        };
      }

      if (allowedStores.length > 0) {
        currentStoreId = allowedStores[0];
        isInitialOrderLoad = true;
        listenToKitchenOrders(currentStoreId);
      }
    } else {
      alert("⚠️ 權限不足：您的帳號尚未開通 POS 系統訪問權限。");
      signOut(auth);
    }
  } else {
    if (loginSection) loginSection.classList.remove('hidden');
    if (posDashboard) posDashboard.classList.add('hidden');
    if (unsubKitchen) unsubKitchen();
  }
});

// ==========================================
// 4. 核心：訂單監聽 ＋ 高密度精簡卡片渲染
// ==========================================
window.listenToKitchenOrders = (storeId) => {
  if (unsubKitchen) unsubKitchen();

  const ordersRef = collection(db, "orders");
  const q = query(
    ordersRef,
    where("storeId", "==", storeId),
    where("status", "in", ["pending", "modified", "ready"])
  );

  unsubKitchen = onSnapshot(q, (snapshot) => {
    // 偵測新進訂單並自動靜默出單
    if (!isInitialOrderLoad) {
      snapshot.docChanges().forEach((change) => {
        if (change.type === 'added' || change.type === 'modified') {
          const data = { id: change.doc.id, ...change.doc.data() };
          if ((data.status === 'pending' || data.status === 'modified') && !printedOrderIds.has(data.id)) {
            markAsPrinted(data.id);
            PrinterService.printTicket(data);
          }
        }
      });
    } else {
      snapshot.forEach(docSnap => markAsPrinted(docSnap.id));
      isInitialOrderLoad = false;
    }

    const pendingList = document.getElementById('pending-list');
    const readyList = document.getElementById('ready-list');
    if (pendingList) pendingList.innerHTML = '';
    if (readyList) readyList.innerHTML = '';

    const orders = [];
    window.currentOrders = {};
    snapshot.forEach(docSnap => {
      const order = { id: docSnap.id, ...docSnap.data() };
      window.currentOrders[order.id] = order;
      orders.push(order);
    });

    orders.sort((a, b) => (a.pickupTime || '').localeCompare(b.pickupTime || ''));

    const pendingOrders = orders.filter(o => o.status === 'pending' || o.status === 'modified');
    const readyOrders = orders.filter(o => o.status === 'ready');

    // 左側：新訂單 / 製作中（精簡卡片，點擊開明細彈窗）
    if (pendingList) {
      if (pendingOrders.length === 0) {
        pendingList.innerHTML = '<p style="color:#999; text-align:center; font-size:1.1em; padding:20px; grid-column:1/-1;">目前無新訂單</p>';
      } else {
        pendingOrders.forEach(order => {
          const isModified = order.status === 'modified';
          const borderColor = isModified ? '#dc3545' : '#ffc107';
          const displayTime = order.pickupTime ? order.pickupTime.substring(5) : '';
          const phone = order.phone || '';
          const code = order.pickupCode || (phone.length >= 3 ? phone.slice(-3) : '無');
          const itemCount = (order.items || []).reduce((sum, i) => sum + (Number(i.qty) || 1), 0);

          pendingList.innerHTML += `
            <div onclick="openOrderModal('${order.id}')"
                 style="background:#fff; border:1px solid #e9ecef; border-left:5px solid ${borderColor}; border-radius:10px; padding:14px 10px; text-align:center; cursor:pointer; box-shadow:0 2px 6px rgba(0,0,0,0.06); user-select:none;">
              ${isModified ? `<div style="color:#dc3545; font-size:0.8em; font-weight:bold; margin-bottom:4px;">⚠️ 訂單已修改</div>` : ''}
              <div style="color:#d9534f; font-size:1.15em; font-weight:bold; margin-bottom:4px;">${displayTime}</div>
              <div style="color:#222; font-size:1.15em; font-weight:bold; margin-bottom:4px;">*${code}</div>
              <div style="color:#666; font-size:0.95em;">共 ${itemCount} 項</div>
            </div>
          `;
        });
      }
    }

    // 右側：待取餐（直式置中卡片，完全對應圖一設計）
    if (readyList) {
      if (readyOrders.length === 0) {
        readyList.innerHTML = '<p style="color:#999; text-align:center; font-size:1.1em; padding:20px; grid-column:1/-1;">目前無待取餐訂單</p>';
      } else {
        readyOrders.forEach(order => {
          const isOffline = order.source === 'offline' || order.source === 'onsite_dinein' || order.source === 'onsite_takeout';
          const borderColor = isOffline ? '#fd7e14' : '#28a745';
          const cardBg = isOffline ? '#fff9f2' : '#f3fbf5';
          const badgeBg = isOffline ? '#fd7e14' : '#6f42c1';
          const badgeLabel = isOffline ? '📞 現場/電話' : '🌐 網路預訂';
          const codeColor = isOffline ? '#d9534f' : '#1b5e20';

          const phone = order.phone || '';
          const code = order.pickupCode || (phone.length >= 3 ? phone.slice(-3) : '無');
          const amount = Number(order.finalTotal ?? order.totalAmount ?? 0);
          const amountDisplay = amount === 0 ? '已付/免填' : `$${amount}`;

          readyList.innerHTML += `
            <div style="background:${cardBg}; border:1px solid #e9ecef; border-left:5px solid ${borderColor}; border-radius:10px; padding:12px 10px; text-align:center; box-shadow:0 2px 6px rgba(0,0,0,0.06); display:flex; flex-direction:column; align-items:center; justify-content:space-between; gap:6px;">
              <span style="background:${badgeBg}; color:#fff; padding:3px 10px; border-radius:12px; font-size:0.78em; font-weight:bold; white-space:nowrap;">${badgeLabel}</span>
              <div style="font-size:2em; font-weight:bold; color:${codeColor}; line-height:1.1; margin:2px 0;">${code}</div>
              <div style="font-size:1em; font-weight:bold; color:#555; margin-bottom:2px;">${amountDisplay}</div>
              <button onclick="markOrderFinished('${order.id}', '${order.uid}', ${amount})"
                      style="width:100%; background:#17a2b8; color:#fff; border:none; border-radius:6px; padding:8px 6px; font-size:0.95em; font-weight:bold; cursor:pointer; white-space:nowrap;">
                結帳取餐
              </button>
            </div>
          `;
        });
      }
    }
  });
};

// ==========================================
// 5. 彈出式明細視窗（點擊左側卡片查看明細／補印／按完成）
// ==========================================
function ensureDynamicModal() {
  let overlay = document.getElementById('pos-dynamic-modal');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'pos-dynamic-modal';
    overlay.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.55); z-index:9999; display:none; align-items:center; justify-content:center; padding:16px;';
    overlay.innerHTML = `
      <div style="background:#fff; border-radius:12px; width:100%; max-width:460px; max-height:85vh; overflow-y:auto; padding:20px; box-shadow:0 8px 28px rgba(0,0,0,0.25);">
        <div id="pos-dynamic-modal-body"></div>
      </div>
    `;
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeOrderModal();
    });
    document.body.appendChild(overlay);
  }
  return overlay;
}

window.closeOrderModal = () => {
  const modal = document.getElementById('pos-dynamic-modal');
  if (modal) modal.style.display = 'none';
};

window.openOrderModal = (orderId) => {
  const order = window.currentOrders[orderId];
  if (!order) return;

  const groupedItems = groupAndSortItems(order.items || []);
  const itemsHtml = groupedItems.length === 0
    ? '<p style="color:#888; text-align:center;">(無明細)</p>'
    : groupedItems.map((group, gIdx) => {
        const divider = gIdx > 0 ? '<div style="border-top:1px dashed #ccc; margin:10px 0;"></div>' : '';
        const rows = group.items.map(i => {
          const addonsText = i.addonsText ? ` <span style="color:#732d91; font-size:0.88em;">(+${i.addonsText})</span>` : '';
          const catBadge = `<span style="background:#e8daef; color:#732d91; padding:3px 8px; border-radius:6px; font-size:0.78em; margin-right:6px;">${group.shortCategory}</span>`;
          return `
            <div style="font-size:1.2em; font-weight:bold; margin-bottom:10px; color:#222; line-height:1.4;">
              ${catBadge}${i.name}${addonsText} <span style="color:#e74c3c; margin-left:6px;">x${i.qty}</span>
            </div>`;
        }).join('');
        return divider + rows;
      }).join('');

  const phone = order.phone || '';
  const code = order.pickupCode || (phone.length >= 3 ? phone.slice(-3) : '無');
  const displayTime = order.pickupTime ? order.pickupTime.substring(5) : '';
  const amount = order.finalTotal ?? order.totalAmount ?? 0;

  const overlay = ensureDynamicModal();
  const body = document.getElementById('pos-dynamic-modal-body');
  body.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:2px solid #eee; padding-bottom:10px; margin-bottom:14px;">
      <div>
        <div style="font-size:1.3em; font-weight:bold; color:#d9534f;">取餐：${displayTime}</div>
        <div style="font-size:1.05em; color:#333; margin-top:2px;">客人：${order.customerName || '顧客'} (*${code})</div>
      </div>
      <button onclick="closeOrderModal()" style="background:#e9ecef; color:#333; border:none; border-radius:50%; width:36px; height:36px; font-size:1.1em; font-weight:bold; cursor:pointer;">✕</button>
    </div>
    ${order.status === 'modified' ? '<div style="background:#fff3cd; color:#856404; padding:8px; border-radius:6px; font-weight:bold; margin-bottom:12px;">⚠️ 客人剛修改訂單！</div>' : ''}
    <div style="margin-bottom:16px;">${itemsHtml}</div>
    <div style="display:flex; justify-content:space-between; align-items:center; border-top:1px solid #eee; padding-top:12px; margin-bottom:14px;">
      <button onclick="reprintOrder('${order.id}')" style="padding:10px 14px; background:#6c757d; color:#fff; border:none; border-radius:6px; font-weight:bold; cursor:pointer;">🖨️ 補印廚單</button>
      <span style="color:#d9534f; font-weight:bold; font-size:1.35em;">總計：$${amount}</span>
    </div>
    <button onclick="markOrderReady('${order.id}'); closeOrderModal();" style="width:100%; padding:14px; background:#28a745; color:#fff; border:none; border-radius:8px; font-size:1.15em; font-weight:bold; cursor:pointer;">
      ✅ 廚房已做好 (通知客人)
    </button>
  `;
  overlay.style.display = 'flex';
};

// ==========================================
// 6. 狀態推進、補印與公開叫號板同步
// ==========================================
window.reprintOrder = (orderId) => {
  const order = window.currentOrders[orderId];
  if (order) PrinterService.printTicket(order);
};

window.markOrderReady = async (orderId) => {
  const order = window.currentOrders[orderId];
  const phone = order?.phone || '';
  const code = order?.pickupCode || (phone.length >= 3 ? phone.slice(-3) : '無');

  await updateDoc(doc(db, "orders", orderId), { status: "ready" });
  if (currentStoreId) {
    await setDoc(doc(db, "branches", currentStoreId, "ready_board", orderId), {
      code: code,
      source: order?.source || "online",
      updatedAt: serverTimestamp()
    });
  }
};

window.markOrderFinished = async (orderId, uid, amount) => {
  const isOnlineMember = uid && uid !== 'null' && uid !== 'undefined';
  const msg = isOnlineMember
    ? `確認結帳並發放 ${amount} 元會員消費進度？`
    : `確認現場/電話單已取餐結帳？`;
  if (!confirm(msg)) return;

  await updateDoc(doc(db, "orders", orderId), { status: "finished" });
  if (currentStoreId) {
    await deleteDoc(doc(db, "branches", currentStoreId, "ready_board", orderId));
  }

  if (isOnlineMember && amount > 0) {
    await updateDoc(doc(db, "users", uid), { totalSpent: increment(amount) });
  }
};

const manualReadyBtn = document.getElementById('btn-add-manual-ready');
if (manualReadyBtn) {
  manualReadyBtn.addEventListener('click', async () => {
    if (!currentStoreId) return alert("請先選擇門市");
    const codeInput = document.getElementById('manual-code');
    const amtInput = document.getElementById('manual-amount');
    const code = codeInput ? codeInput.value.trim() : '';
    const amount = amtInput ? (parseInt(amtInput.value, 10) || 0) : 0;
    if (!code) return alert("請輸入電話後三碼或現場單號！");

    const todayStr = new Date().toLocaleDateString('en-CA');
    const nowTime = new Date().toTimeString().slice(0, 5);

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

    if (codeInput) codeInput.value = '';
    if (amtInput) amtInput.value = '';
  });
}