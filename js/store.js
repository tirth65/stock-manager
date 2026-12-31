/*
 * ShopStock Local Database Layer (IndexedDB + localStorage mirror/fallback)
 *
 * Designed as a clean single storage adapter so you can later swap in a cloud DB
 * (like Supabase or Neon Postgres) by replacing the load/save hooks below.
 */
(function () {
  const DB_NAME = "shopstock_db_v1";
  const DB_STORE = "app_state";
  const DB_KEY = "main";
  const LS_KEY = "shopstock_state_v1";

  const DEFAULT_UNITS = ["pcs", "dozen", "box", "pack", "kg", "g", "liter", "set", "bundle", "bag"];

  function createEmptyState() {
    return {
      version: 1,
      settings: {
        shopName: "My Shop",
        shopPhone: "",
        shopAddress: "",
        orderPrefix: "ORD",
        nextOrderSeq: 1,
        defaultUnit: "pcs",
        updatedAt: new Date().toISOString()
      },
      retailers: [],
      items: [],
      orders: []
    };
  }

  function uid(prefix = "id") {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return `${prefix}_${window.crypto.randomUUID().slice(0, 8)}`;
    }
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function todayISO() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function normalizeQty(val) {
    const n = Number(val);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.round(n * 100) / 100;
  }

  function computeOrderStatus(order) {
    const items = Array.isArray(order.items) ? order.items : [];
    if (items.length === 0) return "pending";
    let totalOrdered = 0;
    let totalReceived = 0;
    let allComplete = true;
    items.forEach((it) => {
      const o = normalizeQty(it.orderedQty);
      const r = normalizeQty(it.receivedQty);
      totalOrdered += o;
      totalReceived += r;
      if (r < o) allComplete = false;
    });
    if (allComplete && totalOrdered > 0) return "completed";
    if (totalReceived > 0) return "partial";
    return "pending";
  }

  function computeOrderTotals(order) {
    const items = Array.isArray(order.items) ? order.items : [];
    let orderedQty = 0;
    let receivedQty = 0;
    let pendingQty = 0;
    let extraQty = 0;
    let pendingItemsCount = 0;
    let completedItemsCount = 0;

    items.forEach((it) => {
      const o = normalizeQty(it.orderedQty);
      const r = normalizeQty(it.receivedQty);
      const diff = normalizeQty(Math.max(0, o - r));
      const extra = normalizeQty(Math.max(0, r - o));
      orderedQty += o;
      receivedQty += r;
      pendingQty += diff;
      extraQty += extra;
      if (diff > 0) pendingItemsCount++;
      else completedItemsCount++;
    });

    return {
      itemCount: items.length,
      orderedQty: normalizeQty(orderedQty),
      receivedQty: normalizeQty(receivedQty),
      pendingQty: normalizeQty(pendingQty),
      extraQty: normalizeQty(extraQty),
      pendingItemsCount,
      completedItemsCount,
      pct: orderedQty > 0 ? Math.min(100, Math.round((Math.min(receivedQty, orderedQty) / orderedQty) * 100)) : 0
    };
  }

  function sanitizeState(raw) {
    const base = createEmptyState();
    if (!raw || typeof raw !== "object") return base;
    const settings = Object.assign({}, base.settings, raw.settings || {});
    settings.shopName = String(settings.shopName || "My Shop").trim() || "My Shop";
    settings.orderPrefix = String(settings.orderPrefix || "ORD").trim().toUpperCase().replace(/[^A-Z0-9-]/g, "") || "ORD";
    settings.nextOrderSeq = Math.max(1, parseInt(settings.nextOrderSeq, 10) || 1);

    const retailers = Array.isArray(raw.retailers) ? raw.retailers : [];
    const items = Array.isArray(raw.items) ? raw.items : [];
    const orders = Array.isArray(raw.orders) ? raw.orders.map((o) => {
      const order = Object.assign({}, o);
      order.items = Array.isArray(o.items) ? o.items.map((it) => ({
        itemId: it.itemId || uid("itm"),
        itemName: String(it.itemName || "").trim(),
        unit: String(it.unit || "pcs").trim() || "pcs",
        orderedQty: normalizeQty(it.orderedQty),
        receivedQty: normalizeQty(it.receivedQty)
      })) : [];
      order.receivingLogs = Array.isArray(o.receivingLogs) ? o.receivingLogs : [];
      order.status = computeOrderStatus(order);
      return order;
    }) : [];

    return {
      version: 1,
      settings,
      retailers,
      items,
      orders
    };
  }

  // IndexedDB helpers with silent fallback to localStorage
  function openDB() {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) {
        reject(new Error("IndexedDB unavailable"));
        return;
      }
      try {
        const req = window.indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(DB_STORE)) {
            db.createObjectStore(DB_STORE);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error("IndexedDB open error"));
      } catch (err) {
        reject(err);
      }
    });
  }

  async function idbGet() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, "readonly");
      const store = tx.objectStore(DB_STORE);
      const req = store.get(DB_KEY);
      req.onsuccess = () => {
        db.close();
        resolve(req.result || null);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  }

  async function idbSet(data) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, "readwrite");
      const store = tx.objectStore(DB_STORE);
      const req = store.put(data, DB_KEY);
      req.onsuccess = () => {
        db.close();
        resolve();
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  }

  function lsGet() {
    try {
      const raw = window.localStorage.getItem(LS_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function lsSet(data) {
    try {
      window.localStorage.setItem(LS_KEY, JSON.stringify(data));
      return true;
    } catch (_) {
      return false;
    }
  }

  const Store = {
    state: createEmptyState(),
    storageMode: "IndexedDB",
    units: DEFAULT_UNITS,
    uid,
    todayISO,
    normalizeQty,
    computeOrderStatus,
    computeOrderTotals,

    async init() {
      let loaded = null;
      try {
        loaded = await idbGet();
        if (loaded) {
          this.storageMode = "IndexedDB (Offline-Safe)";
        }
      } catch (_) {
        this.storageMode = "Local Storage";
      }

      if (!loaded) {
        loaded = lsGet();
        if (loaded && this.storageMode.startsWith("IndexedDB")) {
          // Migrate from localStorage into IndexedDB
          try { await idbSet(loaded); } catch (_) { /* ignore */ }
        }
      }

      this.state = sanitizeState(loaded);
      // Mirror fresh state so both layers stay consistent
      if (!loaded) {
        await this.persist();
      }
      return this.state;
    },

    async persist() {
      const snapshot = sanitizeState(this.state);
      this.state = snapshot;
      lsSet(snapshot);
      try {
        await idbSet(snapshot);
        this.storageMode = "IndexedDB (Offline-Safe)";
      } catch (_) {
        this.storageMode = "Local Storage";
      }
    },

    // --- Settings ---
    async updateSettings(patch) {
      this.state.settings = Object.assign({}, this.state.settings, patch, {
        updatedAt: new Date().toISOString()
      });
      await this.persist();
      return this.state.settings;
    },

    // --- Retailers ---
    getRetailers() {
      return [...this.state.retailers].sort((a, b) => a.name.localeCompare(b.name));
    },

    getRetailer(id) {
      return this.state.retailers.find((r) => r.id === id) || null;
    },

    async addRetailer({ name, phone = "", address = "", notes = "" }) {
      const cleanName = String(name || "").trim();
      if (!cleanName) throw new Error("Retailer shop name is required.");
      const now = new Date().toISOString();
      const retailer = {
        id: uid("ret"),
        name: cleanName,
        phone: String(phone || "").trim(),
        address: String(address || "").trim(),
        notes: String(notes || "").trim(),
        createdAt: now,
        updatedAt: now
      };
      this.state.retailers.push(retailer);
      await this.persist();
      return retailer;
    },

    async updateRetailer(id, patch) {
      const idx = this.state.retailers.findIndex((r) => r.id === id);
      if (idx === -1) throw new Error("Retailer not found.");
      const cleanName = patch.name !== undefined ? String(patch.name).trim() : this.state.retailers[idx].name;
      if (!cleanName) throw new Error("Retailer shop name is required.");
      this.state.retailers[idx] = Object.assign({}, this.state.retailers[idx], {
        name: cleanName,
        phone: patch.phone !== undefined ? String(patch.phone).trim() : this.state.retailers[idx].phone,
        address: patch.address !== undefined ? String(patch.address).trim() : this.state.retailers[idx].address,
        notes: patch.notes !== undefined ? String(patch.notes).trim() : this.state.retailers[idx].notes,
        updatedAt: new Date().toISOString()
      });
      await this.persist();
      return this.state.retailers[idx];
    },

    async deleteRetailer(id, deleteItems = true) {
      this.state.retailers = this.state.retailers.filter((r) => r.id !== id);
      if (deleteItems) {
        this.state.items = this.state.items.filter((i) => i.retailerId !== id);
      }
      await this.persist();
    },

    // --- Items ---
    getItems(retailerId = null) {
      let list = [...this.state.items];
      if (retailerId) list = list.filter((i) => i.retailerId === retailerId);
      return list.sort((a, b) => a.name.localeCompare(b.name));
    },

    getItem(id) {
      return this.state.items.find((i) => i.id === id) || null;
    },

    async addItem({ retailerId, name, unit = "pcs", defaultQty = 0, notes = "" }) {
      const cleanName = String(name || "").trim();
      if (!retailerId) throw new Error("Please select a retailer.");
      if (!cleanName) throw new Error("Item name is required.");
      const now = new Date().toISOString();
      const item = {
        id: uid("itm"),
        retailerId,
        name: cleanName,
        unit: String(unit || this.state.settings.defaultUnit || "pcs").trim() || "pcs",
        defaultQty: normalizeQty(defaultQty),
        notes: String(notes || "").trim(),
        createdAt: now,
        updatedAt: now
      };
      this.state.items.push(item);
      await this.persist();
      return item;
    },

    async addMultipleItems(retailerId, rawNames, unit = "pcs") {
      if (!retailerId) throw new Error("Please select a retailer.");
      const names = String(rawNames || "")
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (names.length === 0) throw new Error("Enter at least one item name.");
      const now = new Date().toISOString();
      const added = [];
      const existingLower = new Set(
        this.state.items
          .filter((i) => i.retailerId === retailerId)
          .map((i) => i.name.toLowerCase())
      );
      names.forEach((name) => {
        if (existingLower.has(name.toLowerCase())) return;
        const item = {
          id: uid("itm"),
          retailerId,
          name,
          unit: String(unit || this.state.settings.defaultUnit || "pcs").trim() || "pcs",
          defaultQty: 0,
          notes: "",
          createdAt: now,
          updatedAt: now
        };
        this.state.items.push(item);
        added.push(item);
        existingLower.add(name.toLowerCase());
      });
      await this.persist();
      return added;
    },

    async updateItem(id, patch) {
      const idx = this.state.items.findIndex((i) => i.id === id);
      if (idx === -1) throw new Error("Item not found.");
      const cleanName = patch.name !== undefined ? String(patch.name).trim() : this.state.items[idx].name;
      if (!cleanName) throw new Error("Item name is required.");
      this.state.items[idx] = Object.assign({}, this.state.items[idx], {
        retailerId: patch.retailerId || this.state.items[idx].retailerId,
        name: cleanName,
        unit: patch.unit !== undefined ? (String(patch.unit).trim() || "pcs") : this.state.items[idx].unit,
        defaultQty: patch.defaultQty !== undefined ? normalizeQty(patch.defaultQty) : this.state.items[idx].defaultQty,
        notes: patch.notes !== undefined ? String(patch.notes).trim() : this.state.items[idx].notes,
        updatedAt: new Date().toISOString()
      });
      await this.persist();
      return this.state.items[idx];
    },

    async deleteItem(id) {
      this.state.items = this.state.items.filter((i) => i.id !== id);
      await this.persist();
    },

    // --- Orders ---
    getOrders() {
      return [...this.state.orders].sort((a, b) => {
        const dCmp = String(b.orderDate || "").localeCompare(String(a.orderDate || ""));
        if (dCmp !== 0) return dCmp;
        return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
      });
    },

    dateDaysAgoISO(days) {
      const d = new Date();
      d.setDate(d.getDate() - days);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      return `${y}-${m}-${day}`;
    },

    monthStartISO() {
      const d = new Date();
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      return `${y}-${m}-01`;
    },

    getOrdersFiltered({ period = "1y", fromDate = "", toDate = "", retailerId = "all", status = "all", search = "" } = {}) {
      let minDate = "";
      let maxDate = "";
      const today = todayISO();

      if (period === "30d") {
        minDate = this.dateDaysAgoISO(30);
        maxDate = today;
      } else if (period === "month") {
        minDate = this.monthStartISO();
        maxDate = today;
      } else if (period === "90d") {
        minDate = this.dateDaysAgoISO(90);
        maxDate = today;
      } else if (period === "180d") {
        minDate = this.dateDaysAgoISO(180);
        maxDate = today;
      } else if (period === "1y") {
        minDate = this.dateDaysAgoISO(365);
        maxDate = today;
      } else if (period === "custom") {
        minDate = fromDate || "";
        maxDate = toDate || "";
      }

      const q = String(search || "").trim().toLowerCase();
      return this.getOrders().filter((o) => {
        const od = String(o.orderDate || "");
        if (minDate && od && od < minDate) return false;
        if (maxDate && od && od > maxDate) return false;
        if (retailerId && retailerId !== "all" && o.retailerId !== retailerId) return false;
        if (status === "open" && o.status === "completed") return false;
        if (status && status !== "all" && status !== "open" && o.status !== status) return false;
        if (q) {
          const hit =
            (o.orderNumber || "").toLowerCase().includes(q) ||
            (o.retailerName || "").toLowerCase().includes(q) ||
            (o.notes || "").toLowerCase().includes(q) ||
            (o.items || []).some((it) => (it.itemName || "").toLowerCase().includes(q));
          if (!hit) return false;
        }
        return true;
      });
    },

    summarizeOrders(orders) {
      let orderedQty = 0;
      let receivedQty = 0;
      let pendingQty = 0;
      let openOrders = 0;
      let completedOrders = 0;
      (orders || []).forEach((o) => {
        const t = computeOrderTotals(o);
        orderedQty += t.orderedQty;
        receivedQty += t.receivedQty;
        pendingQty += t.pendingQty;
        if (o.status === "completed") completedOrders++;
        else openOrders++;
      });
      return {
        orderCount: (orders || []).length,
        openOrders,
        completedOrders,
        orderedQty: normalizeQty(orderedQty),
        receivedQty: normalizeQty(receivedQty),
        pendingQty: normalizeQty(pendingQty)
      };
    },

    getHistoryStats() {
      const all = this.getOrders();
      const lastYear = this.getOrdersFiltered({ period: "1y" });
      const oldest = all.length > 0 ? all[all.length - 1].orderDate : null;
      return {
        totalOrders: all.length,
        lastYearOrders: lastYear.length,
        oldestOrderDate: oldest
      };
    },

    getOrder(id) {
      return this.state.orders.find((o) => o.id === id) || null;
    },

    async createOrder({ retailerId, orderDate, notes = "", items }) {
      const retailer = this.getRetailer(retailerId);
      if (!retailer) throw new Error("Please select a retailer.");
      const validItems = (items || [])
        .map((it) => ({
          itemId: it.itemId || uid("itm"),
          itemName: String(it.itemName || "").trim(),
          unit: String(it.unit || "pcs").trim() || "pcs",
          orderedQty: normalizeQty(it.orderedQty),
          receivedQty: 0
        }))
        .filter((it) => it.itemName && it.orderedQty > 0);
      if (validItems.length === 0) throw new Error("Enter quantity for at least one item.");

      const seq = this.state.settings.nextOrderSeq || 1;
      const prefix = this.state.settings.orderPrefix || "ORD";
      const orderNumber = `${prefix}-${String(seq).padStart(4, "0")}`;
      const now = new Date().toISOString();

      const order = {
        id: uid("ord"),
        orderNumber,
        retailerId: retailer.id,
        retailerName: retailer.name,
        orderDate: orderDate || todayISO(),
        notes: String(notes || "").trim(),
        status: "pending",
        items: validItems,
        receivingLogs: [],
        createdAt: now,
        updatedAt: now
      };

      this.state.orders.unshift(order);
      this.state.settings.nextOrderSeq = seq + 1;
      await this.persist();
      return order;
    },

    async saveOrderReceiving(orderId, receivedMap, receiveDate, note = "") {
      const idx = this.state.orders.findIndex((o) => o.id === orderId);
      if (idx === -1) throw new Error("Order not found.");
      const order = this.state.orders[idx];
      const changes = [];

      order.items = order.items.map((it) => {
        const key = it.itemId;
        const nextQty = Object.prototype.hasOwnProperty.call(receivedMap, key)
          ? normalizeQty(receivedMap[key])
          : normalizeQty(it.receivedQty);
        const prevQty = normalizeQty(it.receivedQty);
        if (nextQty !== prevQty) {
          changes.push({
            itemName: it.itemName,
            unit: it.unit,
            prevQty,
            newQty: nextQty,
            delta: normalizeQty(nextQty - prevQty)
          });
        }
        return Object.assign({}, it, { receivedQty: nextQty });
      });

      if (changes.length > 0 || (note && note.trim())) {
        order.receivingLogs = Array.isArray(order.receivingLogs) ? order.receivingLogs : [];
        order.receivingLogs.unshift({
          id: uid("log"),
          date: receiveDate || todayISO(),
          note: String(note || "").trim(),
          changes,
          createdAt: new Date().toISOString()
        });
      }

      order.status = computeOrderStatus(order);
      order.updatedAt = new Date().toISOString();
      this.state.orders[idx] = order;
      await this.persist();
      return { order, changesCount: changes.length };
    },

    async updateOrderMeta(orderId, { orderDate, notes }) {
      const idx = this.state.orders.findIndex((o) => o.id === orderId);
      if (idx === -1) throw new Error("Order not found.");
      if (orderDate) this.state.orders[idx].orderDate = orderDate;
      if (notes !== undefined) this.state.orders[idx].notes = String(notes).trim();
      this.state.orders[idx].updatedAt = new Date().toISOString();
      await this.persist();
      return this.state.orders[idx];
    },

    async deleteOrder(orderId) {
      this.state.orders = this.state.orders.filter((o) => o.id !== orderId);
      await this.persist();
    },

    // --- Analytics / Pending Items Summary ---
    getPendingSummary() {
      const entries = [];
      let pendingOrders = 0;
      let partialOrders = 0;
      let completedOrders = 0;
      let totalPendingQty = 0;

      this.state.orders.forEach((order) => {
        const st = computeOrderStatus(order);
        if (st === "pending") pendingOrders++;
        else if (st === "partial") partialOrders++;
        else completedOrders++;

        (order.items || []).forEach((it) => {
          const ordered = normalizeQty(it.orderedQty);
          const received = normalizeQty(it.receivedQty);
          const pending = normalizeQty(Math.max(0, ordered - received));
          if (pending > 0) {
            totalPendingQty += pending;
            entries.push({
              orderId: order.id,
              orderNumber: order.orderNumber,
              orderDate: order.orderDate,
              retailerId: order.retailerId,
              retailerName: order.retailerName,
              itemName: it.itemName,
              unit: it.unit,
              orderedQty: ordered,
              receivedQty: received,
              pendingQty: pending
            });
          }
        });
      });

      entries.sort((a, b) => String(b.orderDate || "").localeCompare(String(a.orderDate || "")));
      return {
        pendingOrders,
        partialOrders,
        completedOrders,
        openOrders: pendingOrders + partialOrders,
        totalPendingQty: normalizeQty(totalPendingQty),
        entries
      };
    },

    // --- Backup / Restore / CSV ---
    exportJSON() {
      return JSON.stringify(
        {
          app: "ShopStock",
          exportedAt: new Date().toISOString(),
          data: this.state
        },
        null,
        2
      );
    },

    async importJSON(rawText, mode = "replace") {
      const parsed = JSON.parse(rawText);
      const payload = parsed && parsed.data && typeof parsed.data === "object" ? parsed.data : parsed;
      if (!payload || !Array.isArray(payload.retailers) || !Array.isArray(payload.items) || !Array.isArray(payload.orders)) {
        throw new Error("Invalid backup file format.");
      }
      const incoming = sanitizeState(payload);

      if (mode === "replace") {
        this.state = incoming;
      } else {
        // Merge by ID without duplicating existing records
        const retIds = new Set(this.state.retailers.map((r) => r.id));
        incoming.retailers.forEach((r) => {
          if (!retIds.has(r.id)) this.state.retailers.push(r);
        });
        const itmIds = new Set(this.state.items.map((i) => i.id));
        incoming.items.forEach((i) => {
          if (!itmIds.has(i.id)) this.state.items.push(i);
        });
        const ordIds = new Set(this.state.orders.map((o) => o.id));
        incoming.orders.forEach((o) => {
          if (!ordIds.has(o.id)) this.state.orders.push(o);
        });
        this.state.settings.nextOrderSeq = Math.max(
          this.state.settings.nextOrderSeq || 1,
          incoming.settings.nextOrderSeq || 1
        );
      }

      await this.persist();
      return {
        retailers: this.state.retailers.length,
        items: this.state.items.length,
        orders: this.state.orders.length
      };
    },

    exportCSV(orderList = null) {
      const esc = (v) => {
        const s = String(v ?? "");
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const rows = [
        ["Order No", "Order Date", "Retailer", "Status", "Item", "Unit", "Ordered Qty", "Received Qty", "Pending Qty", "Order Note"]
      ];
      const source = Array.isArray(orderList) ? orderList : this.getOrders();
      source.forEach((o) => {
        (o.items || []).forEach((it) => {
          const ordered = normalizeQty(it.orderedQty);
          const received = normalizeQty(it.receivedQty);
          const pending = normalizeQty(Math.max(0, ordered - received));
          rows.push([
            o.orderNumber,
            o.orderDate,
            o.retailerName,
            o.status,
            it.itemName,
            it.unit,
            ordered,
            received,
            pending,
            o.notes || ""
          ]);
        });
      });
      return rows.map((r) => r.map(esc).join(",")).join("\n");
    },

    async loadSampleData() {
      const now = new Date().toISOString();
      const today = todayISO();
      const d1 = new Date();
      d1.setDate(d1.getDate() - 1);
      const yesterday = `${d1.getFullYear()}-${String(d1.getMonth() + 1).padStart(2, "0")}-${String(d1.getDate()).padStart(2, "0")}`;

      const ramdevId = uid("ret");
      const shreeId = uid("ret");

      const iSmallSpoon = { id: uid("itm"), retailerId: ramdevId, name: "Small Spoon", unit: "dozen", defaultQty: 3, notes: "Steel regular", createdAt: now, updatedAt: now };
      const iBigSpoon = { id: uid("itm"), retailerId: ramdevId, name: "Big Spoon", unit: "dozen", defaultQty: 2, notes: "Heavy gauge", createdAt: now, updatedAt: now };
      const iMiniSpoon = { id: uid("itm"), retailerId: ramdevId, name: "Mini Spoon", unit: "pcs", defaultQty: 2, notes: "Tea/dessert size", createdAt: now, updatedAt: now };
      const iPlate = { id: uid("itm"), retailerId: ramdevId, name: "Steel Plate 10 inch", unit: "pcs", defaultQty: 6, notes: "", createdAt: now, updatedAt: now };

      const iCup = { id: uid("itm"), retailerId: shreeId, name: "Paper Cup 150ml", unit: "pack", defaultQty: 5, notes: "100 pcs/pack", createdAt: now, updatedAt: now };
      const iBag = { id: uid("itm"), retailerId: shreeId, name: "Carry Bag Medium", unit: "kg", defaultQty: 4, notes: "", createdAt: now, updatedAt: now };

      this.state.retailers.push(
        { id: ramdevId, name: "Ramdev", phone: "", address: "Main Bazaar", notes: "Steel utensils supplier", createdAt: now, updatedAt: now },
        { id: shreeId, name: "Shree Traders", phone: "", address: "Market Road", notes: "Packaging & disposables", createdAt: now, updatedAt: now }
      );
      this.state.items.push(iSmallSpoon, iBigSpoon, iMiniSpoon, iPlate, iCup, iBag);

      const seq = this.state.settings.nextOrderSeq || 1;
      const prefix = this.state.settings.orderPrefix || "ORD";
      const ordNum = `${prefix}-${String(seq).padStart(4, "0")}`;
      const sampleOrder = {
        id: uid("ord"),
        orderNumber: ordNum,
        retailerId: ramdevId,
        retailerName: "Ramdev",
        orderDate: yesterday,
        notes: "Example partial order — tap to edit receiving qty!",
        status: "partial",
        items: [
          { itemId: iSmallSpoon.id, itemName: iSmallSpoon.name, unit: iSmallSpoon.unit, orderedQty: 3, receivedQty: 1 },
          { itemId: iBigSpoon.id, itemName: iBigSpoon.name, unit: iBigSpoon.unit, orderedQty: 2, receivedQty: 2 },
          { itemId: iMiniSpoon.id, itemName: iMiniSpoon.name, unit: iMiniSpoon.unit, orderedQty: 2, receivedQty: 0 }
        ],
        receivingLogs: [
          {
            id: uid("log"),
            date: today,
            note: "Partial delivery received",
            changes: [
              { itemName: "Small Spoon", unit: "dozen", prevQty: 0, newQty: 1, delta: 1 },
              { itemName: "Big Spoon", unit: "dozen", prevQty: 0, newQty: 2, delta: 2 }
            ],
            createdAt: now
          }
        ],
        createdAt: now,
        updatedAt: now
      };
      this.state.orders.unshift(sampleOrder);
      this.state.settings.nextOrderSeq = seq + 1;
      await this.persist();
    },

    async clearAllData() {
      const keepShop = Object.assign({}, this.state.settings, { nextOrderSeq: 1 });
      this.state = createEmptyState();
      this.state.settings = keepShop;
      await this.persist();
    }
  };

  window.Store = Store;
})();
