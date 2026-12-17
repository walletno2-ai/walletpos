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

// 記錄已列印的訂單 ID，避免重整頁面時重複吐紙
function markAsPrinted(orderId) {
  printedOrderIds.add(orderId);
  // 最多保留最近 200 筆紀錄避免 localStorage 過大
  const arr = Array.from(printedOrderIds).slice(-200);
  localStorage.setItem('pos_printed_ids', JSON.stringify(arr));
}

// ==========================================
// 1. 餐點分類與排序工具（飲料排最後）
// ==========================================
function getShortCategory(category) {
  const c = category || '其他';
  if (c.includes('蛋餅')) return '蛋餅';
  if (c.includes('吐司')) return '吐司';
  if (c.includes('漢堡')) return '漢堡';
  if (c.includes('鐵板麵')) return '鐵板麵';
  if (c.includes('飲料') || c.includes('飲品') || c.includes('好夥伴')) return '飲料';
  return c.slice(0, 4);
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
    // 在 Android APK 環境內預設直接啟用靜默出單
    if (window.AndroidPrinter) {
      return localStorage.getItem('pos_printer_mode') || 'rawbt_img';
    }
    return localStorage.getItem('pos_printer_mode') || 'off';
  },
  setMode(mode) {
    localStorage.setItem('pos_printer_mode', mode);
  },

  // 產生 80mm 高對比大字體廚單圖片 (576px 寬，適合 XP-N160II)
  buildReceiptImage(order) {
    const width = 576;
    const padding = 24;
    const maxTextWidth = width - padding * 2;
    const grouped = groupAndSortItems(order.items || []);

    // 先用離線 Canvas 計算所有行與總高度
    const measureCanvas = document.createElement('canvas');
    const mCtx = measureCanvas.getContext('2d');

    // 自動換行 helper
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

    const addDivider = (gap = 12) => {
      y += 4;
      drawQueue.push({ type: 'line', y });
      y += gap;
    };

    // 單別標題
    const phoneSuffix = (order.phone || '').length >= 3 ? order.phone.slice(-3) : '無';
    const typeLabel = order.source === 'onsite_dinein'
      ? `【內用】#${order.pickupCode || ''}`
      : order.source === 'onsite_takeout'
        ? `【外帶】*${order.pickupCode || phoneSuffix}`
        : `【預訂】*${phoneSuffix}`;

    addText(typeLabel, 'bold 48px sans-serif', 60, 'center', 6);
    if (order.customerName) {
      addText(`顧客：${order.customerName}`, 'bold 30px sans-serif', 40, 'center');
    }
    const displayTime = order.pickupTime ? order.pickupTime.substring(5) : new Date().toLocaleTimeString('zh-TW', { hour12: false });
    addText(`取餐：${displayTime}`, 'bold 28px sans-serif', 38, 'center', 4);
    addDivider(14);

    // 餐點明細（分類 + 加購 + 數量）
    if (grouped.length === 0) {
      addText('(無明細 / 現場叫號單)', 'bold 28px sans-serif', 40, 'center', 6);
    } else {
      grouped.forEach((group, gIdx) => {
        if (gIdx > 0) addDivider(12);
        group.items.forEach(item => {
          const itemLine = `[${group.shortCategory}] ${item.name}  x${item.qty}`;
          addText(itemLine, 'bold 36px sans-serif', 48, 'left');
          if (item.addonsText) {
            addText(`   +${item.addonsText}`, 'bold 28px sans-serif', 38, 'left', 4);
          }
        });
      });
    }

    if (order.couponSummary) {
      addDivider(12);
      addText(`優惠：${order.couponSummary}`, 'bold 30px sans-serif', 40, 'left', 4);
    }

    addDivider(14);
    const payStatus = order.isPaid ? '已付款' : '未付款';
    const amount = order.finalTotal ?? order.totalAmount ?? 0;
    addText(`${payStatus}   總計：$${amount}`, 'bold 40px sans-serif', 54, 'center', 8);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = Math.max(y + 30, 180);
    const ctx = canvas.getContext('2d');

    // 純白底、純黑字確保熱感列印最清晰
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
        ctx.lineWidth = 3;
        ctx.setLineDash([10, 6]);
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
      // 優先走 Android APK 原生藍牙靜默出單（免跳轉、免確認、自動切紙）
      if (window.AndroidPrinter && typeof window.AndroidPrinter.printImage === 'function') {
        window.AndroidPrinter.printImage(dataUrl);
      } else if (mode === 'rawbt_img') {
        // 非 APK 環境下改用 RawBT Intent 備援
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

// 綁定出單機下拉選單（若 pos.html 有該元素）
const printerSelect = document.getElementById('printer-mode-select');
if (printerSelect) {
  printerSelect.value = PrinterService.getMode();
  printerSelect.addEventListener('change', (e) => PrinterService.setMode(e.target.value));
}

// 綁定「測試出單」按鈕（若 pos.html 有該元素）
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
      // Android APK WebView 內使用跳轉登入，避免 popup 關不掉卡白畫面
      signInWithRedirect(auth, provider);
    } else {
      // 電腦瀏覽器維持彈窗登入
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
// 4. 核心：訂單監聽、分流渲染與新單自動出單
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
    // 偵測「新進訂單」並自動靜默出單（略過剛打開頁面時的初次載入）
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
      // 初次載入時，先把畫面上已存在的訂單標記為已處理，避免重開 App 時瘋狂重印舊單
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

    if (pendingList && pendingOrders.length === 0) {
      pendingList.innerHTML = '<p style="color:#999; text-align:center; font-size:1.2em; padding:20px;">目前無新訂單</p>';
    }
    if (readyList && readyOrders.length === 0) {
      readyList.innerHTML = '<p style="color:#999; text-align:center; font-size:1.2em; padding:20px;">目前無待取餐訂單</p>';
    }

    // 渲染準備中 / 新訂單
    if (pendingList) {
      pendingOrders.forEach(order => {
        const groupedItems = groupAndSortItems(order.items || []);
        const itemsText = groupedItems.map((group, gIdx) => {
          const divider = gIdx > 0 ? '<div style="border-top:1px dashed #ddd; margin:8px 0;"></div>' : '';
          const rows = group.items.map(i => {
            const addonsText = i.addonsText ? ` <span style="color:#732d91; font-size:0.9em;">(+${i.addonsText})</span>` : '';
            const catBadge = `<span style="background-color:#e8daef; color:#732d91; padding:3px 8px; border-radius:6px; font-size:0.75em; margin-right:8px; vertical-align:middle;">${group.shortCategory}</span>`;
            return `
              <div onclick="this.style.textDecoration = this.style.textDecoration === 'line-through' ? 'none' : 'line-through'; this.style.opacity = this.style.opacity === '0.4' ? '1' : '0.4';"
                   style="font-size:1.25em; font-weight:bold; margin-bottom:10px; color:#333; cursor:pointer; user-select:none;">
                ${catBadge}👉 ${i.name}${addonsText} <span style="color:#e74c3c; margin-left:5px;">x${i.qty}</span>
              </div>`;
          }).join('');
          return divider + rows;
        }).join('');

        const isModified = order.status === 'modified';
        const cardClass = isModified ? 'order-card modified' : 'order-card';
        const modifiedAlert = isModified ? `<div style="color:red; font-weight:bold; margin-bottom:10px; font-size:1.1em;">⚠️ 客人剛修改訂單！</div>` : '';
        const displayTime = order.pickupTime ? order.pickupTime.substring(5) : '';
        const phone = order.phone || '';
        const phoneSuffix = phone.length >= 3 ? phone.slice(-3) : '無';
        const customerDisplay = `${order.customerName || '顧客'} (*${phoneSuffix})`;

        pendingList.innerHTML += `
          <div class="${cardClass}">
            <div class="order-header">
              <span class="pickup-time">取餐：${displayTime}</span>
              <span class="customer-name">客人：${customerDisplay}</span>
            </div>
            ${modifiedAlert}
            <div style="margin-bottom:15px; line-height:1.5; padding:12px; background:white; border-radius:6px; border:1px solid #ddd;">
              <div style="font-size:0.85em; color:#888; margin-bottom:10px; border-bottom:1px dashed #eee; padding-bottom:4px;">💡 點擊下方餐點可畫線標記已完成</div>
              ${itemsText}
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
              <button onclick="reprintOrder('${order.id}')" style="padding:8px 14px; background:#6c757d; color:white; border:none; border-radius:6px; cursor:pointer; font-weight:bold;">🖨️ 補印廚單</button>
              <span style="color:#d9534f; font-weight:bold; font-size:1.3em;">總計: $${order.finalTotal ?? order.totalAmount}</span>
            </div>
            <button onclick="markOrderReady('${order.id}')" class="btn-ready">✅ 廚房已做好 (通知客人)</button>
          </div>
        `;
      });
    }

    // 渲染待取餐（簡潔大字體：電話後三碼 / 現場單號 + 金額）
    if (readyList) {
      readyOrders.forEach(order => {
        const isOffline = order.source === 'offline' || order.source === 'onsite_dinein' || order.source === 'onsite_takeout';
        const badgeColor = isOffline ? '#e67e22' : '#28a745';
        const badgeLabel = isOffline ? '現場/電話' : '網路預訂';
        const phone = order.phone || '';
        const code = order.pickupCode || (phone.length >= 3 ? phone.slice(-3) : '無');
        const amount = order.finalTotal ?? order.totalAmount ?? 0;

        readyList.innerHTML += `
          <div class="order-card" style="display:flex; justify-content:space-between; align-items:center; gap:15px;">
            <div>
              <span style="background:${badgeColor}; color:white; padding:3px 8px; border-radius:4px; font-size:0.85em; font-weight:bold;">${badgeLabel}</span>
              <div style="font-size:2em; font-weight:bold; color:#222; margin-top:6px;">*${code}</div>
            </div>
            <div style="text-align:right;">
              <div style="font-size:1.6em; font-weight:bold; color:#d9534f; margin-bottom:10px;">$${amount}</div>
              <button onclick="markOrderFinished('${order.id}', '${order.uid}', ${amount})" class="btn-finish" style="width:auto; padding:10px 18px;">🏁 結帳取餐</button>
            </div>
          </div>
        `;
      });
    }
  });
};

// ==========================================
// 5. 狀態推進、補印與公開叫號板同步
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

// 綁定「+ 現場叫號」按鈕（若 pos.html 有該元素）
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