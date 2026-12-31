/* ShopStock — Main Application Controller */
(function () {
  const { Store, PDFHelper, icon } = window;

  const App = {
    view: "home", // home | retailers | retailerDetail | items | order | orders | orderDetail | settings
    prevView: "home",
    selectedRetailerId: null,
    selectedOrderId: null,

    // Search & filter states
    retailerSearch: "",
    itemsSubTab: "list", // list | analytics
    itemsSearch: "",
    itemsRetailerFilter: "all",
    ordersFilter: "all", // all | open | pending | partial | completed
    ordersPeriod: "1y", // 1y | month | 30d | 90d | 180d | all | custom
    ordersFromDate: Store.dateDaysAgoISO(365),
    ordersToDate: Store.todayISO(),
    ordersRetailerFilter: "all",
    ordersSearch: "",

    // Item Usage & Analysis filter state
    analytics: {
      period: "1y", // 1y | month | 30d | 90d | 180d | all | custom
      fromDate: Store.dateDaysAgoISO(365),
      toDate: Store.todayISO(),
      retailerId: "all",
      compareMode: "mom", // mom | period
      usePace: false,
      tolerancePct: 15,
      sortBy: "freq", // freq | qty | similar | up | down | recent
      trendFilter: "all", // all | steady | up | down | new_stopped
      search: ""
    },

    // New Order draft (persists while switching tabs to check items)
    orderDraft: {
      retailerId: null,
      orderDate: Store.todayISO(),
      notes: "",
      search: "",
      qtys: {} // itemId -> number
    },

    // Receiving draft for open orderDetail
    receivingDraft: {
      orderId: null,
      receiveDate: Store.todayISO(),
      note: "",
      values: {}, // itemId -> number
      dirty: false
    },

    // --- Helpers ---
    esc(str) {
      return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
    },

    fmtQty(v) {
      return PDFHelper.formatQty(v);
    },

    fmtDate(iso) {
      return PDFHelper.formatDateDisplay(iso);
    },

    statusBadge(status) {
      if (status === "completed") return `<span class="badge badge-completed">Completed</span>`;
      if (status === "partial") return `<span class="badge badge-partial">Partial</span>`;
      return `<span class="badge badge-pending">Pending</span>`;
    },

    initials(name) {
      const words = String(name || "?").trim().split(/\s+/);
      if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
      return String(words[0] || "?").slice(0, 2).toUpperCase();
    },

    toast(message, type = "info", duration = 2900) {
      const root = document.getElementById("toast-root");
      if (!root) return;
      const el = document.createElement("div");
      el.className = `toast ${type}`;
      const ic = type === "success" ? "checkCircle" : type === "error" ? "alert" : type === "warn" ? "clock" : "sparkles";
      el.innerHTML = `${icon(ic)}<span>${this.esc(message)}</span>`;
      root.appendChild(el);
      setTimeout(() => {
        el.style.opacity = "0";
        el.style.transition = "opacity 0.2s ease";
        setTimeout(() => el.remove(), 220);
      }, duration);
    },

    // --- Modal / Bottom Sheet System ---
    openModal({ title, bodyHtml, footerHtml = "", onMount = null, dismissible = true }) {
      const root = document.getElementById("modal-root");
      root.innerHTML = `
        <div class="modal-backdrop" ${dismissible ? 'data-close-modal="1"' : ""}></div>
        <div class="modal-sheet">
          <div class="modal-handle"></div>
          <div class="modal-header">
            <h2 class="modal-title">${this.esc(title)}</h2>
            ${dismissible ? `<button type="button" class="icon-btn-sm" data-close-modal="1" aria-label="Close">${icon("x")}</button>` : ""}
          </div>
          <div class="modal-body">${bodyHtml}</div>
          ${footerHtml ? `<div class="modal-footer">${footerHtml}</div>` : ""}
        </div>
      `;
      root.classList.remove("hidden");
      document.body.style.overflow = "hidden";

      root.querySelectorAll("[data-close-modal]").forEach((btn) => {
        btn.addEventListener("click", () => this.closeModal());
      });

      if (typeof onMount === "function") onMount(root);
    },

    closeModal() {
      const root = document.getElementById("modal-root");
      root.classList.add("hidden");
      root.innerHTML = "";
      document.body.style.overflow = "";
    },

    confirmDialog({ title, message, confirmText = "Confirm", danger = false, onConfirm }) {
      this.openModal({
        title,
        bodyHtml: `<p style="margin:0;color:var(--text-secondary);font-size:14.5px;line-height:1.5">${this.esc(message)}</p>`,
        footerHtml: `
          <button type="button" class="btn btn-secondary" style="flex:1" data-close-modal="1">Cancel</button>
          <button type="button" class="btn ${danger ? "btn-danger" : "btn-primary"}" style="flex:1" id="confirm-modal-ok">${this.esc(confirmText)}</button>
        `,
        onMount: (root) => {
          root.querySelector("#confirm-modal-ok").addEventListener("click", async () => {
            this.closeModal();
            await onConfirm();
          });
        }
      });
    },

    // --- Navigation ---
    navigate(view, opts = {}) {
      if (this.view !== view) {
        this.prevView = this.view;
      }
      this.view = view;
      if (opts.retailerId !== undefined) this.selectedRetailerId = opts.retailerId;
      if (opts.orderId !== undefined) this.selectedOrderId = opts.orderId;
      if (view === "order" && opts.forRetailerId) {
        this.setOrderDraftRetailer(opts.forRetailerId);
      }
      if (view === "orderDetail" && opts.orderId) {
        this.initReceivingDraft(opts.orderId);
      }
      this.render();
      window.scrollTo({ top: 0, behavior: "instant" });
    },

    goBack() {
      if (this.view === "retailerDetail") this.navigate("retailers");
      else if (this.view === "orderDetail") this.navigate("orders");
      else if (this.view === "settings") this.navigate(this.prevView && this.prevView !== "settings" ? this.prevView : "home");
      else this.navigate("home");
    },

    setOrderDraftRetailer(retailerId) {
      if (this.orderDraft.retailerId !== retailerId) {
        this.orderDraft.retailerId = retailerId;
        this.orderDraft.qtys = {};
        this.orderDraft.search = "";
      }
    },

    initReceivingDraft(orderId) {
      const order = Store.getOrder(orderId);
      if (!order) return;
      const values = {};
      (order.items || []).forEach((it) => {
        values[it.itemId] = Store.normalizeQty(it.receivedQty);
      });
      this.receivingDraft = {
        orderId,
        receiveDate: Store.todayISO(),
        note: "",
        values,
        dirty: false
      };
    },

    // --- Initialization ---
    async init() {
      // Populate static icons inside index.html
      document.getElementById("header-back-btn").innerHTML = icon("chevronLeft");
      document.getElementById("header-settings-btn").innerHTML = icon("settings");
      document.querySelectorAll(".nav-icon[data-icon]").forEach((el) => {
        el.innerHTML = icon(el.dataset.icon);
      });

      document.getElementById("header-back-btn").addEventListener("click", () => this.goBack());
      document.getElementById("header-settings-btn").addEventListener("click", () => {
        if (this.view === "settings") this.goBack();
        else this.navigate("settings");
      });

      document.querySelectorAll(".nav-item[data-tab]").forEach((btn) => {
        btn.addEventListener("click", () => this.navigate(btn.dataset.tab));
      });

      // File restore listener
      document.getElementById("restore-file-input").addEventListener("change", (e) => {
        this.handleRestoreFile(e.target.files[0]);
        e.target.value = "";
      });

      // Escape key closes modal
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") this.closeModal();
      });

      // Init local IndexedDB / localStorage
      await Store.init();
      const retailers = Store.getRetailers();
      if (retailers.length > 0 && !this.orderDraft.retailerId) {
        this.orderDraft.retailerId = retailers[0].id;
      }

      // Register service worker on http(s)
      if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
        navigator.serviceWorker.register("/sw.js").catch(() => {});
      }

      this.render();
    },

    // --- Header & Nav Sync ---
    updateChrome() {
      const titleEl = document.getElementById("header-title");
      const subEl = document.getElementById("header-subtitle");
      const backBtn = document.getElementById("header-back-btn");
      const actionBtn = document.getElementById("header-action-btn");
      const settingsBtn = document.getElementById("header-settings-btn");
      const shopName = Store.state.settings.shopName || "ShopStock";

      actionBtn.hidden = true;
      actionBtn.onclick = null;
      backBtn.classList.add("hidden");
      settingsBtn.classList.remove("hidden");

      const pendingSummary = Store.getPendingSummary();
      const badgeEl = document.getElementById("orders-nav-badge");
      if (pendingSummary.openOrders > 0) {
        badgeEl.textContent = pendingSummary.openOrders > 99 ? "99+" : String(pendingSummary.openOrders);
        badgeEl.classList.remove("hidden");
      } else {
        badgeEl.classList.add("hidden");
      }

      // Highlight bottom nav
      const activeTab =
        this.view === "retailerDetail" ? "retailers" :
        this.view === "orderDetail" ? "orders" :
        this.view === "settings" ? "" :
        this.view;

      document.querySelectorAll(".nav-item[data-tab]").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.tab === activeTab);
      });

      if (this.view === "home") {
        titleEl.textContent = shopName;
        subEl.textContent = "Stock & Order Manager";
      } else if (this.view === "retailers") {
        titleEl.textContent = "Retailers";
        subEl.textContent = `${Store.state.retailers.length} supplier shop${Store.state.retailers.length === 1 ? "" : "s"}`;
        actionBtn.hidden = false;
        actionBtn.innerHTML = icon("plus");
        actionBtn.setAttribute("aria-label", "Add Retailer");
        actionBtn.onclick = () => this.openRetailerModal();
      } else if (this.view === "retailerDetail") {
        const ret = Store.getRetailer(this.selectedRetailerId);
        backBtn.classList.remove("hidden");
        titleEl.textContent = ret ? ret.name : "Retailer";
        const count = ret ? Store.getItems(ret.id).length : 0;
        subEl.textContent = `${count} item${count === 1 ? "" : "s"} added`;
        actionBtn.hidden = false;
        actionBtn.innerHTML = icon("edit");
        actionBtn.setAttribute("aria-label", "Edit Retailer");
        actionBtn.onclick = () => ret && this.openRetailerModal(ret);
      } else if (this.view === "items") {
        if (this.itemsSubTab === "analytics") {
          titleEl.textContent = "Usage & Analysis";
          subEl.textContent = "Purchase count & month comparison";
        } else {
          titleEl.textContent = "All Items";
          subEl.textContent = `${Store.state.items.length} item${Store.state.items.length === 1 ? "" : "s"} across all retailers`;
          actionBtn.hidden = false;
          actionBtn.innerHTML = icon("plus");
          actionBtn.setAttribute("aria-label", "Add Item");
          actionBtn.onclick = () => this.openItemModal(null, this.itemsRetailerFilter !== "all" ? this.itemsRetailerFilter : null);
        }
      } else if (this.view === "order") {
        titleEl.textContent = "New Order";
        subEl.textContent = "Enter qty, confirm & share PDF";
      } else if (this.view === "orders") {
        const label = this.getOrdersPeriodLabel();
        titleEl.textContent = "Orders & History";
        subEl.textContent = `${label} · ${pendingSummary.openOrders} open`;
      } else if (this.view === "orderDetail") {
        const order = Store.getOrder(this.selectedOrderId);
        backBtn.classList.remove("hidden");
        titleEl.textContent = order ? order.orderNumber : "Order";
        subEl.textContent = order ? `${order.retailerName} · ${this.fmtDate(order.orderDate)}` : "";
      } else if (this.view === "settings") {
        backBtn.classList.remove("hidden");
        settingsBtn.classList.add("hidden");
        titleEl.textContent = "Settings & Backup";
        subEl.textContent = "Shop profile & data safety";
      }
    },

    setStickyBar(html = "") {
      const bar = document.getElementById("sticky-bar");
      const main = document.getElementById("main-content");
      if (!html) {
        bar.classList.add("hidden");
        bar.innerHTML = "";
        main.classList.remove("has-sticky");
      } else {
        bar.innerHTML = html;
        bar.classList.remove("hidden");
        main.classList.add("has-sticky");
      }
    },

    // --- Main Render Dispatcher ---
    render() {
      this.updateChrome();
      this.setStickyBar("");
      const main = document.getElementById("main-content");

      switch (this.view) {
        case "home":
          main.innerHTML = this.renderHome();
          this.bindHome();
          break;
        case "retailers":
          main.innerHTML = this.renderRetailers();
          this.bindRetailers();
          break;
        case "retailerDetail":
          main.innerHTML = this.renderRetailerDetail();
          this.bindRetailerDetail();
          break;
        case "items":
          main.innerHTML = this.renderItems();
          this.bindItems();
          break;
        case "order":
          main.innerHTML = this.renderNewOrder();
          this.bindNewOrder();
          break;
        case "orders":
          main.innerHTML = this.renderOrders();
          this.bindOrders();
          break;
        case "orderDetail":
          main.innerHTML = this.renderOrderDetail();
          this.bindOrderDetail();
          break;
        case "settings":
          main.innerHTML = this.renderSettings();
          this.bindSettings();
          break;
      }
    },

    // =========================================================================
    // HOME VIEW
    // =========================================================================
    renderHome() {
      const retailers = Store.getRetailers();
      const items = Store.getItems();
      const orders = Store.getOrders();
      const pending = Store.getPendingSummary();
      const shopName = Store.state.settings.shopName || "My Shop";
      const isEmpty = retailers.length === 0 && items.length === 0 && orders.length === 0;

      const hero = `
        <div class="hero-card">
          <div class="hero-kicker">${this.esc(this.fmtDate(Store.todayISO()))}</div>
          <h2 class="hero-title">${this.esc(shopName)}</h2>
          <p class="hero-sub">Make purchase lists, share PDF on WhatsApp &amp; track pending items easily.</p>
          <div class="hero-actions">
            <button type="button" class="btn-hero-primary" data-go="order">${icon("cart")} Make New Order</button>
            <button type="button" class="btn-hero-secondary" id="home-add-retailer">${icon("plus")} Add Retailer</button>
          </div>
        </div>
      `;

      if (isEmpty) {
        return `
          ${hero}
          <div class="section">
            <div class="empty-state">
              <div class="empty-icon">${icon("store")}</div>
              <h3 class="empty-title">Welcome! Let&apos;s set up your shop</h3>
              <p class="empty-text">Add a retailer like <strong>Ramdev</strong>, add items like <strong>Small Spoon, Big Spoon</strong>, and start making PDF orders in seconds.</p>
              <div class="btn-row" style="justify-content:center">
                <button type="button" class="btn btn-primary" id="empty-add-retailer">${icon("plus")} Add First Retailer</button>
                <button type="button" class="btn btn-outline" id="empty-load-sample">${icon("sparkles")} Try Example Data</button>
              </div>
            </div>
          </div>
        `;
      }

      const stats = `
        <div class="stats-grid">
          <button type="button" class="stat-card" data-jump-orders="open">
            <div class="stat-icon amber">${icon("clock")}</div>
            <div>
              <div class="stat-value tabular">${pending.openOrders}</div>
              <div class="stat-label">Open Orders</div>
            </div>
          </button>
          <button type="button" class="stat-card" data-jump-orders="open">
            <div class="stat-icon teal">${icon("package")}</div>
            <div>
              <div class="stat-value tabular">${this.fmtQty(pending.totalPendingQty)}</div>
              <div class="stat-label">Pending Qty</div>
            </div>
          </button>
          <button type="button" class="stat-card" data-go="retailers">
            <div class="stat-icon blue">${icon("store")}</div>
            <div>
              <div class="stat-value tabular">${retailers.length}</div>
              <div class="stat-label">Retailers</div>
            </div>
          </button>
          <button type="button" class="stat-card" data-go="items">
            <div class="stat-icon green">${icon("grid")}</div>
            <div>
              <div class="stat-value tabular">${items.length}</div>
              <div class="stat-label">Total Items</div>
            </div>
          </button>
        </div>
      `;

      const insightSnap = orders.length > 0 ? Store.analyzeItemUsage({ period: "1y", compareMode: "mom", tolerancePct: this.analytics.tolerancePct }) : null;
      const insightBanner = insightSnap ? `
        <div class="home-insight-banner" id="home-open-analytics">
          <div class="home-insight-left">
            <div class="stat-icon teal">${icon("barChart")}</div>
            <div style="min-width:0">
              <div style="font-size:14.5px;font-weight:700;color:var(--text)">Item Usage &amp; Analysis</div>
              <div style="font-size:12px;color:var(--text-muted)">
                ${insightSnap.summary.steadyCount} almost same · ${insightSnap.summary.upCount} up · ${insightSnap.summary.downCount} down (${this.esc(insightSnap.meta.prevLabel)} vs ${this.esc(insightSnap.meta.currLabel)})
              </div>
            </div>
          </div>
          <div class="retailer-chevron">${icon("chevronRight")}</div>
        </div>
      ` : "";

      const pendingSection = pending.entries.length > 0 ? `
        <div class="section">
          <div class="section-header">
            <h3 class="section-title">Pending Items to Receive (${pending.entries.length})</h3>
            <button type="button" class="section-link" data-jump-orders="open">View all ${icon("chevronRight")}</button>
          </div>
          <div class="card">
            ${pending.entries.slice(0, 6).map((p) => `
              <div class="pending-alert-item" data-open-order="${this.esc(p.orderId)}">
                <div class="pending-alert-main">
                  <div class="pending-alert-title">${this.esc(p.itemName)} <span class="text-muted" style="font-weight:500">· ${this.esc(p.retailerName)}</span></div>
                  <div class="pending-alert-sub">${this.esc(this.fmtDate(p.orderDate))} · Ordered ${this.fmtQty(p.orderedQty)}, Received ${this.fmtQty(p.receivedQty)} ${this.esc(p.unit)}</div>
                </div>
                <span class="badge badge-pending tabular">${this.fmtQty(p.pendingQty)} left</span>
              </div>
            `).join("")}
          </div>
        </div>
      ` : "";

      const recentSection = orders.length > 0 ? `
        <div class="section">
          <div class="section-header">
            <h3 class="section-title">Recent Orders</h3>
            <button type="button" class="section-link" data-go="orders">See all ${icon("chevronRight")}</button>
          </div>
          ${orders.slice(0, 4).map((o) => this.renderOrderCard(o)).join("")}
        </div>
      ` : "";

      return `${hero}${stats}${insightBanner}${pendingSection}${recentSection}`;
    },

    bindHome() {
      const main = document.getElementById("main-content");
      const openAnalytics = main.querySelector("#home-open-analytics");
      if (openAnalytics) {
        openAnalytics.addEventListener("click", () => {
          this.itemsSubTab = "analytics";
          this.navigate("items");
        });
      }
      main.querySelectorAll("[data-go]").forEach((el) => {
        el.addEventListener("click", () => this.navigate(el.dataset.go));
      });
      main.querySelectorAll("[data-jump-orders]").forEach((el) => {
        el.addEventListener("click", () => {
          this.ordersFilter = el.dataset.jumpOrders || "all";
          this.navigate("orders");
        });
      });
      main.querySelectorAll("[data-open-order]").forEach((el) => {
        el.addEventListener("click", () => this.navigate("orderDetail", { orderId: el.dataset.openOrder }));
      });
      const addRet = main.querySelector("#home-add-retailer");
      if (addRet) addRet.addEventListener("click", () => this.openRetailerModal());
      const emptyAdd = main.querySelector("#empty-add-retailer");
      if (emptyAdd) emptyAdd.addEventListener("click", () => this.openRetailerModal());
      const emptySample = main.querySelector("#empty-load-sample");
      if (emptySample) {
        emptySample.addEventListener("click", async () => {
          await Store.loadSampleData();
          const rets = Store.getRetailers();
          if (rets.length) this.orderDraft.retailerId = rets[0].id;
          this.toast("Sample data loaded (Ramdev & spoons)!", "success");
          this.render();
        });
      }
    },

    // =========================================================================
    // RETAILERS VIEW
    // =========================================================================
    renderRetailers() {
      const q = this.retailerSearch.trim().toLowerCase();
      const retailers = Store.getRetailers().filter((r) =>
        !q || r.name.toLowerCase().includes(q) || (r.phone || "").toLowerCase().includes(q) || (r.address || "").toLowerCase().includes(q)
      );

      const searchBar = `
        <div class="search-row">
          <div class="search-box">
            ${icon("search")}
            <input type="text" class="search-input" id="retailer-search-input" placeholder="Search retailer shop..." value="${this.esc(this.retailerSearch)}" />
            ${this.retailerSearch ? `<button type="button" class="search-clear" id="retailer-search-clear">${icon("x")}</button>` : ""}
          </div>
          <button type="button" class="btn btn-primary" id="btn-add-retailer">${icon("plus")} Add</button>
        </div>
      `;

      if (retailers.length === 0) {
        return `
          ${searchBar}
          <div class="empty-state">
            <div class="empty-icon">${icon("store")}</div>
            <h3 class="empty-title">${q ? "No retailer found" : "No retailers added yet"}</h3>
            <p class="empty-text">${q ? "Try another search term." : "Add your first supplier shop (for example, Ramdev) to organize your items."}</p>
            ${!q ? `<button type="button" class="btn btn-primary" id="btn-empty-add-retailer">${icon("plus")} Add Retailer Shop</button>` : ""}
          </div>
        `;
      }

      const cards = retailers.map((r) => {
        const itemCount = Store.getItems(r.id).length;
        const openOrders = Store.state.orders.filter((o) => o.retailerId === r.id && o.status !== "completed").length;
        return `
          <div class="card card-clickable retailer-card" data-open-retailer="${this.esc(r.id)}">
            <div class="avatar">${this.esc(this.initials(r.name))}</div>
            <div class="retailer-info">
              <div class="retailer-name">${this.esc(r.name)}</div>
              <div class="retailer-meta">
                <span>${itemCount} item${itemCount === 1 ? "" : "s"}</span>
                ${r.phone ? `<span>· ${this.esc(r.phone)}</span>` : ""}
                ${openOrders > 0 ? `<span class="badge badge-pending">${openOrders} open</span>` : ""}
              </div>
            </div>
            <div class="retailer-chevron">${icon("chevronRight")}</div>
          </div>
        `;
      }).join("");

      return `${searchBar}${cards}`;
    },

    bindRetailers() {
      const main = document.getElementById("main-content");
      const searchInput = main.querySelector("#retailer-search-input");
      searchInput.addEventListener("input", (e) => {
        this.retailerSearch = e.target.value;
        const pos = e.target.selectionStart;
        this.render();
        const next = document.getElementById("retailer-search-input");
        if (next) {
          next.focus();
          next.setSelectionRange(pos, pos);
        }
      });
      const clear = main.querySelector("#retailer-search-clear");
      if (clear) clear.addEventListener("click", () => { this.retailerSearch = ""; this.render(); });

      main.querySelector("#btn-add-retailer").addEventListener("click", () => this.openRetailerModal());
      const emptyBtn = main.querySelector("#btn-empty-add-retailer");
      if (emptyBtn) emptyBtn.addEventListener("click", () => this.openRetailerModal());

      main.querySelectorAll("[data-open-retailer]").forEach((el) => {
        el.addEventListener("click", () => this.navigate("retailerDetail", { retailerId: el.dataset.openRetailer }));
      });
    },

    // =========================================================================
    // RETAILER DETAIL (Manage Items inside Retailer)
    // =========================================================================
    renderRetailerDetail() {
      const ret = Store.getRetailer(this.selectedRetailerId);
      if (!ret) {
        return `<div class="empty-state"><h3 class="empty-title">Retailer not found</h3><button class="btn btn-primary" data-back-ret="1">Back to Retailers</button></div>`;
      }
      const items = Store.getItems(ret.id);
      const retOrders = Store.getOrders().filter((o) => o.retailerId === ret.id);

      const infoCard = `
        <div class="card">
          <div style="display:flex;align-items:center;gap:12px;">
            <div class="avatar">${this.esc(this.initials(ret.name))}</div>
            <div style="flex:1;min-width:0">
              <div style="font-size:18px;font-weight:800;">${this.esc(ret.name)}</div>
              <div class="text-muted" style="font-size:13px;">
                ${ret.phone ? `${this.esc(ret.phone)}` : "No phone saved"}
                ${ret.address ? ` · ${this.esc(ret.address)}` : ""}
              </div>
              ${ret.notes ? `<div class="text-muted" style="font-size:12px;margin-top:3px;">${this.esc(ret.notes)}</div>` : ""}
            </div>
          </div>
          <div class="btn-grid-2 mt-12">
            <button type="button" class="btn btn-primary btn-sm" id="ret-new-order">${icon("cart")} Make Order</button>
            <button type="button" class="btn btn-outline btn-sm" id="ret-add-item">${icon("plus")} Add Item</button>
          </div>
          <div class="btn-row mt-8" style="justify-content:space-between">
            <button type="button" class="btn btn-secondary btn-sm" id="ret-bulk-add">${icon("sparkles")} Quick Add Multiple Items</button>
            <button type="button" class="btn btn-danger-soft btn-sm" id="ret-delete">${icon("trash")} Delete</button>
          </div>
        </div>
      `;

      const itemsHtml = items.length === 0
        ? `
          <div class="section">
            <div class="empty-state">
              <div class="empty-icon">${icon("package")}</div>
              <h3 class="empty-title">No items for ${this.esc(ret.name)} yet</h3>
              <p class="empty-text">Add items like <strong>Small Spoon, Big Spoon, Mini Spoon</strong> so you can just enter quantities when ordering.</p>
              <button type="button" class="btn btn-primary" id="ret-empty-add-item">${icon("plus")} Add Items</button>
            </div>
          </div>
        `
        : `
          <div class="section">
            <div class="section-header">
              <h3 class="section-title">Items from ${this.esc(ret.name)} (${items.length})</h3>
            </div>
            <div class="item-list">
              ${items.map((it) => `
                <div class="item-card">
                  <div class="item-main">
                    <div class="item-name">${this.esc(it.name)}</div>
                    <div class="item-meta">
                      <span class="badge badge-teal">${this.esc(it.unit)}</span>
                      ${it.notes ? `<span>${this.esc(it.notes)}</span>` : ""}
                    </div>
                  </div>
                  <div class="item-actions">
                    <button type="button" class="icon-btn-sm" data-edit-item="${this.esc(it.id)}" aria-label="Edit item">${icon("edit")}</button>
                    <button type="button" class="icon-btn-sm danger" data-del-item="${this.esc(it.id)}" aria-label="Delete item">${icon("trash")}</button>
                  </div>
                </div>
              `).join("")}
            </div>
          </div>
        `;

      const ordersHtml = retOrders.length > 0 ? `
        <div class="section">
          <div class="section-header">
            <h3 class="section-title">Order History (${retOrders.length})</h3>
          </div>
          ${retOrders.slice(0, 5).map((o) => this.renderOrderCard(o)).join("")}
        </div>
      ` : "";

      return `${infoCard}${itemsHtml}${ordersHtml}`;
    },

    bindRetailerDetail() {
      const main = document.getElementById("main-content");
      const ret = Store.getRetailer(this.selectedRetailerId);
      if (!ret) {
        const b = main.querySelector("[data-back-ret]");
        if (b) b.addEventListener("click", () => this.navigate("retailers"));
        return;
      }

      main.querySelector("#ret-new-order").addEventListener("click", () => {
        this.navigate("order", { forRetailerId: ret.id });
      });
      main.querySelector("#ret-add-item").addEventListener("click", () => {
        this.openItemModal(null, ret.id);
      });
      main.querySelector("#ret-bulk-add").addEventListener("click", () => {
        this.openBulkItemsModal(ret);
      });
      const emptyAdd = main.querySelector("#ret-empty-add-item");
      if (emptyAdd) emptyAdd.addEventListener("click", () => this.openBulkItemsModal(ret));

      main.querySelector("#ret-delete").addEventListener("click", () => {
        const count = Store.getItems(ret.id).length;
        this.confirmDialog({
          title: `Delete "${ret.name}"?`,
          message: `This will remove ${ret.name} and its ${count} saved item${count === 1 ? "" : "s"}. Past order records will still be kept.`,
          confirmText: "Delete Retailer",
          danger: true,
          onConfirm: async () => {
            await Store.deleteRetailer(ret.id, true);
            if (this.orderDraft.retailerId === ret.id) {
              const first = Store.getRetailers()[0];
              this.orderDraft.retailerId = first ? first.id : null;
              this.orderDraft.qtys = {};
            }
            this.toast(`Deleted ${ret.name}`, "info");
            this.navigate("retailers");
          }
        });
      });

      main.querySelectorAll("[data-edit-item]").forEach((btn) => {
        btn.addEventListener("click", () => this.openItemModal(Store.getItem(btn.dataset.editItem)));
      });
      main.querySelectorAll("[data-del-item]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const it = Store.getItem(btn.dataset.delItem);
          if (!it) return;
          this.confirmDialog({
            title: `Delete "${it.name}"?`,
            message: "Remove this item from your list? Past orders keep their own copy.",
            confirmText: "Delete",
            danger: true,
            onConfirm: async () => {
              await Store.deleteItem(it.id);
              this.toast("Item deleted", "info");
              this.render();
            }
          });
        });
      });
      main.querySelectorAll("[data-open-order]").forEach((el) => {
        el.addEventListener("click", () => this.navigate("orderDetail", { orderId: el.dataset.openOrder }));
      });
    },

    // =========================================================================
    // ALL ITEMS CATALOG VIEW
    // =========================================================================
    renderItems() {
      const switcher = `
        <div class="segmented" role="tablist" aria-label="Items view switch">
          <button type="button" class="seg-btn ${this.itemsSubTab === "list" ? "active" : ""}" data-items-subtab="list">
            ${icon("grid")} All Items
          </button>
          <button type="button" class="seg-btn ${this.itemsSubTab === "analytics" ? "active" : ""}" data-items-subtab="analytics">
            ${icon("barChart")} Usage &amp; Analysis
          </button>
        </div>
      `;

      if (this.itemsSubTab === "analytics") {
        return `${switcher}${this.renderItemAnalytics()}`;
      }

      const retailers = Store.getRetailers();
      if (this.itemsRetailerFilter !== "all" && !Store.getRetailer(this.itemsRetailerFilter)) {
        this.itemsRetailerFilter = "all";
      }

      const q = this.itemsSearch.trim().toLowerCase();
      const allItems = Store.getItems(this.itemsRetailerFilter === "all" ? null : this.itemsRetailerFilter)
        .filter((it) => {
          if (!q) return true;
          const ret = Store.getRetailer(it.retailerId);
          return (
            it.name.toLowerCase().includes(q) ||
            (it.unit || "").toLowerCase().includes(q) ||
            (ret && ret.name.toLowerCase().includes(q))
          );
        });

      const chips = `
        <div class="chip-scroll">
          <button type="button" class="chip ${this.itemsRetailerFilter === "all" ? "active" : ""}" data-filter-ret="all">All (${Store.state.items.length})</button>
          ${retailers.map((r) => `
            <button type="button" class="chip ${this.itemsRetailerFilter === r.id ? "active" : ""}" data-filter-ret="${this.esc(r.id)}">${this.esc(r.name)} (${Store.getItems(r.id).length})</button>
          `).join("")}
        </div>
      `;

      const searchBar = `
        <div class="search-row">
          <div class="search-box">
            ${icon("search")}
            <input type="text" class="search-input" id="items-search-input" placeholder="Search items (e.g. spoon)..." value="${this.esc(this.itemsSearch)}" />
            ${this.itemsSearch ? `<button type="button" class="search-clear" id="items-search-clear">${icon("x")}</button>` : ""}
          </div>
          <button type="button" class="btn btn-primary" id="btn-add-item-global">${icon("plus")} Add</button>
        </div>
      `;

      if (retailers.length === 0) {
        return `
          ${switcher}
          <div class="empty-state">
            <div class="empty-icon">${icon("store")}</div>
            <h3 class="empty-title">Add a retailer first</h3>
            <p class="empty-text">Before adding items like Small Spoon or Big Spoon, add a retailer shop like Ramdev.</p>
            <button type="button" class="btn btn-primary" id="items-add-ret">${icon("plus")} Add Retailer</button>
          </div>
        `;
      }

      if (allItems.length === 0) {
        return `
          ${switcher}${searchBar}${chips}
          <div class="empty-state">
            <div class="empty-icon">${icon("grid")}</div>
            <h3 class="empty-title">${q ? "No matching items" : "No items added yet"}</h3>
            <p class="empty-text">${q ? "Try searching with another word." : "Add items to your retailers and they will all appear neatly here."}</p>
            ${!q ? `<button type="button" class="btn btn-primary" id="btn-empty-add-item">${icon("plus")} Add First Item</button>` : ""}
          </div>
        `;
      }

      // Group items by retailer
      const grouped = new Map();
      allItems.forEach((it) => {
        if (!grouped.has(it.retailerId)) grouped.set(it.retailerId, []);
        grouped.get(it.retailerId).push(it);
      });

      const sections = [];
      grouped.forEach((list, retId) => {
        const ret = Store.getRetailer(retId);
        const retName = ret ? ret.name : "Other";
        sections.push(`
          <div class="group-heading">
            <span>${this.esc(retName)} (${list.length})</span>
            ${ret ? `<button type="button" class="section-link" style="font-size:12px;text-transform:none" data-order-ret="${this.esc(ret.id)}">Order from ${this.esc(ret.name)} ${icon("chevronRight")}</button>` : ""}
          </div>
          <div class="item-list">
            ${list.map((it) => `
              <div class="item-card">
                <div class="item-main">
                  <div class="item-name">${this.esc(it.name)}</div>
                  <div class="item-meta">
                    <span class="badge badge-teal">${this.esc(it.unit)}</span>
                    ${it.notes ? `<span>${this.esc(it.notes)}</span>` : ""}
                  </div>
                </div>
                <div class="item-actions">
                  <button type="button" class="icon-btn-sm" data-edit-item="${this.esc(it.id)}" aria-label="Edit item">${icon("edit")}</button>
                  <button type="button" class="icon-btn-sm danger" data-del-item="${this.esc(it.id)}" aria-label="Delete item">${icon("trash")}</button>
                </div>
              </div>
            `).join("")}
          </div>
        `);
      });

      return `${switcher}${searchBar}${chips}${sections.join("")}`;
    },

    getAnalyticsPeriodLabel() {
      switch (this.analytics.period) {
        case "month": return "This Month";
        case "30d": return "Last 30 Days";
        case "90d": return "Last 3 Months";
        case "180d": return "Last 6 Months";
        case "1y": return "Last 1 Year";
        case "all": return "All Time";
        case "custom":
          if (this.analytics.fromDate && this.analytics.toDate) {
            return `${this.fmtDate(this.analytics.fromDate)} – ${this.fmtDate(this.analytics.toDate)}`;
          }
          return "Custom Dates";
        default: return "Last 1 Year";
      }
    },

    renderItemAnalytics() {
      const a = this.analytics;
      const retailers = Store.getRetailers();
      if (a.retailerId !== "all" && !Store.getRetailer(a.retailerId)) {
        a.retailerId = "all";
      }

      if (Store.state.orders.length === 0) {
        return `
          <div class="empty-state">
            <div class="empty-icon">${icon("barChart")}</div>
            <h3 class="empty-title">No order history to analyze yet</h3>
            <p class="empty-text">Place orders across days or months and this screen will show <strong>how many times</strong> you buy each item and which items have <strong>almost the same use</strong> month to month.</p>
            <button type="button" class="btn btn-primary" id="an-make-order">${icon("cart")} Make First Order</button>
          </div>
        `;
      }

      const result = Store.analyzeItemUsage(a);
      const { rows, summary, meta } = result;

      const controls = `
        <div class="filter-select-row">
          <select class="form-select" id="an-period-select" aria-label="Duration">
            <option value="1y" ${a.period === "1y" ? "selected" : ""}>Last 1 Year</option>
            <option value="month" ${a.period === "month" ? "selected" : ""}>This Month</option>
            <option value="30d" ${a.period === "30d" ? "selected" : ""}>Last 30 Days</option>
            <option value="90d" ${a.period === "90d" ? "selected" : ""}>Last 3 Months</option>
            <option value="180d" ${a.period === "180d" ? "selected" : ""}>Last 6 Months</option>
            <option value="all" ${a.period === "all" ? "selected" : ""}>All Time</option>
            <option value="custom" ${a.period === "custom" ? "selected" : ""}>Custom Dates</option>
          </select>
          <select class="form-select" id="an-retailer-select" aria-label="Retailer filter">
            <option value="all" ${a.retailerId === "all" ? "selected" : ""}>All Retailers</option>
            ${retailers.map((r) => `<option value="${this.esc(r.id)}" ${a.retailerId === r.id ? "selected" : ""}>${this.esc(r.name)}</option>`).join("")}
          </select>
        </div>

        ${a.period === "custom" ? `
          <div class="custom-range-box">
            <div class="form-row-2">
              <div>
                <label class="form-label" for="an-from-date">From Date</label>
                <input type="date" class="form-input" id="an-from-date" value="${this.esc(a.fromDate)}" style="min-height:38px" />
              </div>
              <div>
                <label class="form-label" for="an-to-date">To Date</label>
                <input type="date" class="form-input" id="an-to-date" value="${this.esc(a.toDate)}" style="min-height:38px" />
              </div>
            </div>
          </div>
        ` : ""}

        <div class="analytics-options-row">
          <select class="form-select" id="an-compare-select" aria-label="Comparison mode">
            <option value="mom" ${a.compareMode === "mom" ? "selected" : ""}>This Month vs Last Month</option>
            <option value="period" ${a.compareMode === "period" ? "selected" : ""} ${a.period === "all" ? "disabled" : ""}>Selected vs Prev Period</option>
          </select>
          <select class="form-select" id="an-tolerance-select" aria-label="Same usage tolerance">
            <option value="10" ${Number(a.tolerancePct) === 10 ? "selected" : ""}>Same: ±10% (Strict)</option>
            <option value="15" ${Number(a.tolerancePct) === 15 ? "selected" : ""}>Same: ±15% (Balanced)</option>
            <option value="20" ${Number(a.tolerancePct) === 20 ? "selected" : ""}>Same: ±20% (Flexible)</option>
          </select>
        </div>

        <div class="analytics-options-row">
          <select class="form-select" id="an-sort-select" aria-label="Sort items">
            <option value="freq" ${a.sortBy === "freq" ? "selected" : ""}>Sort: Most Times Bought</option>
            <option value="qty" ${a.sortBy === "qty" ? "selected" : ""}>Sort: Highest Total Qty</option>
            <option value="similar" ${a.sortBy === "similar" ? "selected" : ""}>Sort: Most Similar (Same)</option>
            <option value="up" ${a.sortBy === "up" ? "selected" : ""}>Sort: Increased Most</option>
            <option value="down" ${a.sortBy === "down" ? "selected" : ""}>Sort: Decreased Most</option>
            <option value="recent" ${a.sortBy === "recent" ? "selected" : ""}>Sort: Longest Gap</option>
          </select>
          <div style="display:flex;align-items:center;justify-content:flex-end;gap:6px">
            <button type="button" class="btn btn-outline btn-sm" id="an-export-pdf" ${rows.length === 0 ? "disabled" : ""} style="min-height:38px;padding:0 10px;font-size:12px">${icon("download")} PDF</button>
            <button type="button" class="btn btn-primary btn-sm" id="an-share-pdf" ${rows.length === 0 ? "disabled" : ""} style="min-height:38px;padding:0 10px;font-size:12px">${icon("share")}</button>
            <button type="button" class="btn btn-secondary btn-sm" id="an-export-csv" ${rows.length === 0 ? "disabled" : ""} style="min-height:38px;padding:0 10px;font-size:12px">${icon("fileText")}</button>
          </div>
        </div>

        ${meta.monthInProgress && meta.compareMode === "mom" ? `
          <div style="margin-bottom:10px;padding:0 2px">
            <label class="pace-toggle">
              <input type="checkbox" id="an-pace-check" ${a.usePace ? "checked" : ""} />
              Fair daily-pace estimate (Day ${meta.elapsedDaysCurrMonth}/${meta.daysInCurrMonth} of ${this.esc(meta.currLabel)})
            </label>
          </div>
        ` : ""}
      `;

      const summaryCard = `
        <div class="history-summary-card">
          <div class="history-summary-top">
            <div class="history-summary-title">${this.esc(meta.prevLabel)} vs ${this.esc(meta.currLabel)}</div>
            <span class="badge badge-teal">${summary.totalOrdersInPeriod} order${summary.totalOrdersInPeriod === 1 ? "" : "s"}</span>
          </div>
          <div class="history-stats-row tabular">
            <div class="history-stat"><div class="history-stat-val text-primary">${summary.totalUniqueItems}</div><div class="history-stat-lbl">Items</div></div>
            <div class="history-stat"><div class="history-stat-val text-success">${summary.steadyCount}</div><div class="history-stat-lbl">Same</div></div>
            <div class="history-stat"><div class="history-stat-val" style="color:var(--info)">${summary.upCount}</div><div class="history-stat-lbl">Up</div></div>
            <div class="history-stat"><div class="history-stat-val text-warn">${summary.downCount + summary.stoppedCount}</div><div class="history-stat-lbl">Down</div></div>
          </div>
        </div>
      `;

      const searchBar = `
        <div class="search-row">
          <div class="search-box">
            ${icon("search")}
            <input type="text" class="search-input" id="an-search-input" placeholder="Search analyzed items..." value="${this.esc(a.search)}" />
            ${a.search ? `<button type="button" class="search-clear" id="an-search-clear">${icon("x")}</button>` : ""}
          </div>
        </div>
      `;

      const trendChips = `
        <div class="chip-scroll">
          <button type="button" class="chip ${a.trendFilter === "all" ? "active" : ""}" data-trend-filter="all">All (${summary.totalUniqueItems})</button>
          <button type="button" class="chip ${a.trendFilter === "steady" ? "active" : ""}" data-trend-filter="steady">${icon("equal")} Almost Same (${summary.steadyCount})</button>
          <button type="button" class="chip ${a.trendFilter === "up" ? "active" : ""}" data-trend-filter="up">${icon("trendUp")} Increased (${summary.upCount})</button>
          <button type="button" class="chip ${a.trendFilter === "down" ? "active" : ""}" data-trend-filter="down">${icon("trendDown")} Decreased (${summary.downCount})</button>
          <button type="button" class="chip ${a.trendFilter === "new_stopped" ? "active" : ""}" data-trend-filter="new_stopped">New / Stopped (${summary.newCount + summary.stoppedCount})</button>
        </div>
      `;

      const trendBadge = (r) => {
        if (r.trend === "steady") {
          return `<span class="badge badge-completed tabular">≈ Same · ${r.similarityScore}%</span>`;
        }
        if (r.trend === "up") {
          return `<span class="badge badge-teal tabular">↑ +${r.changePct}%</span>`;
        }
        if (r.trend === "down") {
          return `<span class="badge badge-pending tabular">↓ ${r.changePct}%</span>`;
        }
        if (r.trend === "new") {
          return `<span class="badge badge-partial">New</span>`;
        }
        if (r.trend === "stopped") {
          return `<span class="badge badge-danger">Not Ordered</span>`;
        }
        return `<span class="badge badge-neutral">Past Only</span>`;
      };

      const cardsHtml = rows.length === 0
        ? `
          <div class="empty-state">
            <div class="empty-icon">${icon("search")}</div>
            <h3 class="empty-title">No items match this filter</h3>
            <p class="empty-text">Try choosing <strong>All</strong> or loosening the steady band to <strong>±20%</strong>.</p>
          </div>
        `
        : rows.map((r) => {
            const maxCmp = Math.max(r.prevQty, r.currEvalQty, 1);
            const prevPct = Math.round((r.prevQty / maxCmp) * 100);
            const currPct = Math.round((r.currEvalQty / maxCmp) * 100);
            const maxSpark = Math.max(...r.monthlySeries.map((m) => m.qty), 1);
            const currBarCls = r.trend === "steady" ? "steady" : r.trend === "up" ? "up" : r.trend === "down" ? "down" : "new";

            return `
              <div class="analytics-card">
                <div class="analytics-top">
                  <div style="min-width:0">
                    <div class="analytics-item-name">${this.esc(r.itemName)}</div>
                    <div class="analytics-item-sub">${this.esc(r.retailerName)} · Unit: ${this.esc(r.unit)}${r.lastOrderDate ? ` · Last: ${this.esc(this.fmtDate(r.lastOrderDate))}` : ""}</div>
                  </div>
                  ${trendBadge(r)}
                </div>

                <div class="analytics-metrics tabular">
                  <span class="metric-pill times">Bought <strong>${r.orderCount}×</strong></span>
                  <span class="metric-pill">Total <strong>${this.fmtQty(r.totalOrderedQty)} ${this.esc(r.unit)}</strong></span>
                  ${r.orderCount > 0 ? `<span class="metric-pill">Avg <strong>${this.fmtQty(r.avgQtyPerOrder)}</strong>/order</span>` : ""}
                  ${r.avgDaysBetween !== null ? `<span class="metric-pill">Every <strong>~${r.avgDaysBetween}d</strong></span>` : ""}
                </div>

                <div class="cmp-box tabular">
                  <div class="cmp-row">
                    <span class="cmp-lbl">${this.esc(meta.prevLabel)}</span>
                    <div class="cmp-track"><div class="cmp-bar prev" style="width:${prevPct}%"></div></div>
                    <span class="cmp-val">${this.fmtQty(r.prevQty)}</span>
                  </div>
                  <div class="cmp-row">
                    <span class="cmp-lbl">${this.esc(meta.currLabel)}</span>
                    <div class="cmp-track"><div class="cmp-bar ${currBarCls}" style="width:${currPct}%"></div></div>
                    <span class="cmp-val">${this.fmtQty(r.currQty)}${meta.paceActive && r.currQty > 0 ? "*" : ""}</span>
                  </div>
                </div>

                <div class="spark-wrap">
                  <div class="spark-bars" title="Last 6 months quantity">
                    ${r.monthlySeries.map((m) => {
                      const h = m.qty > 0 ? Math.max(18, Math.round((m.qty / maxSpark) * 100)) : 8;
                      return `
                        <div class="spark-col">
                          <div class="spark-bar ${m.qty > 0 ? "active" : ""}" style="height:${h}%"></div>
                          <span class="spark-lbl">${this.esc(m.label[0])}</span>
                        </div>
                      `;
                    }).join("")}
                  </div>
                  <div class="spark-meta">
                    ${r.stabilityLabel ? `<div>6m Pattern: <strong>${this.esc(r.stabilityLabel)}</strong></div>` : ""}
                    ${r.suggestedQty > 0 ? `<div>Suggested qty: <strong>${this.fmtQty(r.suggestedQty)} ${this.esc(r.unit)}</strong></div>` : ""}
                  </div>
                </div>
              </div>
            `;
          }).join("");

      const algoNote = `
        <div class="algo-note">
          <strong>How the algorithm works:</strong> Uses a bounded <strong>Symmetric Similarity Score</strong> = <code>1 - |Current - Previous| / max(Current, Previous)</code>. Items within <strong>±${meta.tolerancePct}%</strong> difference in both periods are marked <strong>Almost Same</strong>. 6-month stability uses the <strong>Coefficient of Variation (CV = σ / μ)</strong>, and suggested quantity uses a weighted moving average favoring recent months.${meta.paceActive ? " <em>(*Current month shown as actual; comparison uses daily pace.)</em>" : ""}
        </div>
      `;

      return `${controls}${summaryCard}${searchBar}${trendChips}${cardsHtml}${algoNote}`;
    },

    bindItems() {
      const main = document.getElementById("main-content");
      main.querySelectorAll("[data-items-subtab]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.itemsSubTab = btn.dataset.itemsSubtab;
          this.render();
        });
      });

      if (this.itemsSubTab === "analytics") {
        this.bindItemAnalytics();
        return;
      }

      const addRet = main.querySelector("#items-add-ret");
      if (addRet) {
        addRet.addEventListener("click", () => this.openRetailerModal());
        return;
      }

      const searchInput = main.querySelector("#items-search-input");
      if (searchInput) {
        searchInput.addEventListener("input", (e) => {
          this.itemsSearch = e.target.value;
          const pos = e.target.selectionStart;
          this.render();
          const next = document.getElementById("items-search-input");
          if (next) {
            next.focus();
            next.setSelectionRange(pos, pos);
          }
        });
      }
      const clear = main.querySelector("#items-search-clear");
      if (clear) clear.addEventListener("click", () => { this.itemsSearch = ""; this.render(); });

      const addBtn = main.querySelector("#btn-add-item-global");
      if (addBtn) {
        addBtn.addEventListener("click", () =>
          this.openItemModal(null, this.itemsRetailerFilter !== "all" ? this.itemsRetailerFilter : null)
        );
      }
      const emptyAdd = main.querySelector("#btn-empty-add-item");
      if (emptyAdd) {
        emptyAdd.addEventListener("click", () =>
          this.openItemModal(null, this.itemsRetailerFilter !== "all" ? this.itemsRetailerFilter : null)
        );
      }

      main.querySelectorAll("[data-filter-ret]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.itemsRetailerFilter = btn.dataset.filterRet;
          this.render();
        });
      });

      main.querySelectorAll("[data-order-ret]").forEach((btn) => {
        btn.addEventListener("click", () => this.navigate("order", { forRetailerId: btn.dataset.orderRet }));
      });

      main.querySelectorAll("[data-edit-item]").forEach((btn) => {
        btn.addEventListener("click", () => this.openItemModal(Store.getItem(btn.dataset.editItem)));
      });
      main.querySelectorAll("[data-del-item]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const it = Store.getItem(btn.dataset.delItem);
          if (!it) return;
          this.confirmDialog({
            title: `Delete "${it.name}"?`,
            message: "Remove this item from your catalog?",
            confirmText: "Delete",
            danger: true,
            onConfirm: async () => {
              await Store.deleteItem(it.id);
              this.toast("Item deleted", "info");
              this.render();
            }
          });
        });
      });
    },

    bindItemAnalytics() {
      const main = document.getElementById("main-content");
      const a = this.analytics;

      const makeOrd = main.querySelector("#an-make-order");
      if (makeOrd) {
        makeOrd.addEventListener("click", () => this.navigate("order"));
        return;
      }

      const periodSel = main.querySelector("#an-period-select");
      if (periodSel) {
        periodSel.addEventListener("change", (e) => {
          a.period = e.target.value;
          if (a.period === "all" && a.compareMode === "period") a.compareMode = "mom";
          this.render();
        });
      }

      const retSel = main.querySelector("#an-retailer-select");
      if (retSel) retSel.addEventListener("change", (e) => { a.retailerId = e.target.value; this.render(); });

      const fromEl = main.querySelector("#an-from-date");
      if (fromEl) fromEl.addEventListener("change", (e) => { a.fromDate = e.target.value; this.render(); });
      const toEl = main.querySelector("#an-to-date");
      if (toEl) toEl.addEventListener("change", (e) => { a.toDate = e.target.value; this.render(); });

      const cmpSel = main.querySelector("#an-compare-select");
      if (cmpSel) cmpSel.addEventListener("change", (e) => { a.compareMode = e.target.value; this.render(); });

      const tolSel = main.querySelector("#an-tolerance-select");
      if (tolSel) tolSel.addEventListener("change", (e) => { a.tolerancePct = Number(e.target.value); this.render(); });

      const sortSel = main.querySelector("#an-sort-select");
      if (sortSel) sortSel.addEventListener("change", (e) => { a.sortBy = e.target.value; this.render(); });

      const paceChk = main.querySelector("#an-pace-check");
      if (paceChk) paceChk.addEventListener("change", (e) => { a.usePace = e.target.checked; this.render(); });

      const searchInp = main.querySelector("#an-search-input");
      if (searchInp) {
        searchInp.addEventListener("input", (e) => {
          a.search = e.target.value;
          const pos = e.target.selectionStart;
          this.render();
          const next = document.getElementById("an-search-input");
          if (next) {
            next.focus();
            next.setSelectionRange(pos, pos);
          }
        });
      }
      const searchClr = main.querySelector("#an-search-clear");
      if (searchClr) searchClr.addEventListener("click", () => { a.search = ""; this.render(); });

      main.querySelectorAll("[data-trend-filter]").forEach((btn) => {
        btn.addEventListener("click", () => {
          a.trendFilter = btn.dataset.trendFilter;
          this.render();
        });
      });

      const getExportData = () => {
        const res = Store.analyzeItemUsage(a);
        const ret = a.retailerId !== "all" ? Store.getRetailer(a.retailerId) : null;
        return { res, retName: ret ? ret.name : "All Retailers", periodLabel: this.getAnalyticsPeriodLabel() };
      };

      const pdfBtn = main.querySelector("#an-export-pdf");
      if (pdfBtn) {
        pdfBtn.addEventListener("click", () => {
          const { res, retName, periodLabel } = getExportData();
          const out = PDFHelper.downloadAnalyticsPDF(res.rows, res.meta, Store.state.settings, periodLabel, retName);
          if (out.ok) this.toast(`Saved ${out.fileName}`, "success");
          else this.toast("Opened printable view", "warn");
        });
      }

      const shareBtn = main.querySelector("#an-share-pdf");
      if (shareBtn) {
        shareBtn.addEventListener("click", async () => {
          const { res, retName, periodLabel } = getExportData();
          const out = await PDFHelper.shareAnalyticsPDF(res.rows, res.meta, Store.state.settings, periodLabel, retName);
          if (out.ok && out.method === "native-share") this.toast("Analysis PDF shared!", "success");
          else if (out.ok && out.method === "downloaded-fallback") this.toast("Analysis PDF downloaded!", "info");
        });
      }

      const csvBtn = main.querySelector("#an-export-csv");
      if (csvBtn) {
        csvBtn.addEventListener("click", () => {
          const { res } = getExportData();
          const csv = Store.exportAnalyticsCSV(res.rows, res.meta);
          const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
          const url = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.href = url;
          link.download = `shopstock-item-analysis-${Store.todayISO()}.csv`;
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          this.toast("Analysis CSV exported!", "success");
        });
      }
    },

    // =========================================================================
    // NEW ORDER VIEW
    // =========================================================================
    getOrderDraftSummary() {
      const items = this.orderDraft.retailerId ? Store.getItems(this.orderDraft.retailerId) : [];
      const selected = [];
      let totalQty = 0;
      items.forEach((it) => {
        const q = Store.normalizeQty(this.orderDraft.qtys[it.id] || 0);
        if (q > 0) {
          selected.push({ itemId: it.id, itemName: it.name, unit: it.unit, orderedQty: q });
          totalQty += q;
        }
      });
      return {
        selected,
        count: selected.length,
        totalQty: Store.normalizeQty(totalQty)
      };
    },

    updateOrderStickyBar() {
      const sum = this.getOrderDraftSummary();
      const ret = Store.getRetailer(this.orderDraft.retailerId);
      if (!ret) {
        this.setStickyBar("");
        return;
      }
      this.setStickyBar(`
        <div class="sticky-summary">
          <div class="sticky-summary-main tabular">${sum.count} item${sum.count === 1 ? "" : "s"} · ${this.fmtQty(sum.totalQty)} qty</div>
          <div class="sticky-summary-sub">${sum.count > 0 ? `For ${this.esc(ret.name)}` : "Enter quantities above"}</div>
        </div>
        <button type="button" class="btn btn-primary" id="btn-review-order" ${sum.count === 0 ? "disabled" : ""}>
          Review Order ${icon("chevronRight")}
        </button>
      `);
      const btn = document.getElementById("btn-review-order");
      if (btn) btn.addEventListener("click", () => this.openOrderReviewModal());
    },

    renderNewOrder() {
      const retailers = Store.getRetailers();
      if (retailers.length === 0) {
        return `
          <div class="empty-state">
            <div class="empty-icon">${icon("cart")}</div>
            <h3 class="empty-title">No retailer shops yet</h3>
            <p class="empty-text">First add a retailer shop like <strong>Ramdev</strong> and its items, then make your order list here.</p>
            <button type="button" class="btn btn-primary" id="order-add-retailer">${icon("plus")} Add Retailer Shop</button>
          </div>
        `;
      }

      if (!this.orderDraft.retailerId || !Store.getRetailer(this.orderDraft.retailerId)) {
        this.orderDraft.retailerId = retailers[0].id;
        this.orderDraft.qtys = {};
      }

      const ret = Store.getRetailer(this.orderDraft.retailerId);
      const allRetItems = Store.getItems(ret.id);
      const q = (this.orderDraft.search || "").trim().toLowerCase();
      const visibleItems = allRetItems.filter((it) => !q || it.name.toLowerCase().includes(q));

      const chips = `
        <div class="form-label">Select Retailer Shop</div>
        <div class="chip-scroll">
          ${retailers.map((r) => `
            <button type="button" class="chip ${r.id === ret.id ? "active" : ""}" data-select-ret="${this.esc(r.id)}">${this.esc(r.name)}</button>
          `).join("")}
          <button type="button" class="chip chip-add" id="order-chip-add-ret">${icon("plus")} New</button>
        </div>
      `;

      const dateAndNote = `
        <div class="card mb-12">
          <div class="form-row-2">
            <div class="form-group" style="margin-bottom:0">
              <label class="form-label" for="order-date-input">Order Date</label>
              <input type="date" class="form-input" id="order-date-input" value="${this.esc(this.orderDraft.orderDate)}" />
            </div>
            <div class="form-group" style="margin-bottom:0">
              <label class="form-label" for="order-note-input">Note (optional)</label>
              <input type="text" class="form-input" id="order-note-input" placeholder="e.g. Morning delivery" value="${this.esc(this.orderDraft.notes)}" />
            </div>
          </div>
        </div>
      `;

      if (allRetItems.length === 0) {
        return `
          ${chips}${dateAndNote}
          <div class="empty-state">
            <div class="empty-icon">${icon("package")}</div>
            <h3 class="empty-title">No items in ${this.esc(ret.name)}</h3>
            <p class="empty-text">Add items like Small Spoon, Big Spoon, Mini Spoon to start ordering.</p>
            <button type="button" class="btn btn-primary" id="order-empty-add-items">${icon("plus")} Add Items for ${this.esc(ret.name)}</button>
          </div>
        `;
      }

      const searchBar = allRetItems.length > 5 ? `
        <div class="search-row">
          <div class="search-box">
            ${icon("search")}
            <input type="text" class="search-input" id="order-search-input" placeholder="Filter ${this.esc(ret.name)} items..." value="${this.esc(this.orderDraft.search)}" />
            ${this.orderDraft.search ? `<button type="button" class="search-clear" id="order-search-clear">${icon("x")}</button>` : ""}
          </div>
        </div>
      ` : "";

      const itemRows = visibleItems.map((it) => {
        const qty = Store.normalizeQty(this.orderDraft.qtys[it.id] || 0);
        return `
          <div class="item-card ${qty > 0 ? "selected" : ""}" data-order-row="${this.esc(it.id)}">
            <div class="item-main">
              <div class="item-name">${this.esc(it.name)}</div>
              <div class="item-meta">
                <span class="badge badge-neutral">${this.esc(it.unit)}</span>
                ${it.notes ? `<span>${this.esc(it.notes)}</span>` : ""}
              </div>
            </div>
            <div class="stepper ${qty > 0 ? "active" : ""}" data-stepper="${this.esc(it.id)}">
              <button type="button" class="stepper-btn" data-step="-1" data-item-id="${this.esc(it.id)}" aria-label="Decrease">${icon("minus")}</button>
              <input type="number" inputmode="decimal" min="0" step="any" class="stepper-input tabular" data-qty-input="${this.esc(it.id)}" value="${qty > 0 ? this.fmtQty(qty) : ""}" placeholder="0" aria-label="Order quantity for ${this.esc(it.name)}" />
              <button type="button" class="stepper-btn" data-step="1" data-item-id="${this.esc(it.id)}" aria-label="Increase">${icon("plus")}</button>
            </div>
          </div>
        `;
      }).join("");

      const addMoreBar = `
        <div class="btn-row mt-12" style="justify-content:space-between">
          <button type="button" class="btn btn-secondary btn-sm" id="order-quick-add-item">${icon("plus")} Add new item to ${this.esc(ret.name)}</button>
          <button type="button" class="btn btn-secondary btn-sm" id="order-clear-qtys">${icon("refresh")} Clear Qty</button>
        </div>
      `;

      return `${chips}${dateAndNote}${searchBar}<div class="item-list">${itemRows}</div>${addMoreBar}`;
    },

    bindNewOrder() {
      const main = document.getElementById("main-content");
      const addFirstRet = main.querySelector("#order-add-retailer");
      if (addFirstRet) {
        addFirstRet.addEventListener("click", () => this.openRetailerModal(null, (ret) => {
          this.setOrderDraftRetailer(ret.id);
          this.render();
        }));
        return;
      }

      main.querySelectorAll("[data-select-ret]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.setOrderDraftRetailer(btn.dataset.selectRet);
          this.render();
        });
      });

      const chipAddRet = main.querySelector("#order-chip-add-ret");
      if (chipAddRet) {
        chipAddRet.addEventListener("click", () => this.openRetailerModal(null, (ret) => {
          this.setOrderDraftRetailer(ret.id);
          this.render();
        }));
      }

      const dateInput = main.querySelector("#order-date-input");
      if (dateInput) dateInput.addEventListener("change", (e) => { this.orderDraft.orderDate = e.target.value || Store.todayISO(); });

      const noteInput = main.querySelector("#order-note-input");
      if (noteInput) noteInput.addEventListener("input", (e) => { this.orderDraft.notes = e.target.value; });

      const emptyAddItems = main.querySelector("#order-empty-add-items");
      if (emptyAddItems) {
        emptyAddItems.addEventListener("click", () => {
          const ret = Store.getRetailer(this.orderDraft.retailerId);
          if (ret) this.openBulkItemsModal(ret);
        });
      }

      const searchInput = main.querySelector("#order-search-input");
      if (searchInput) {
        searchInput.addEventListener("input", (e) => {
          this.orderDraft.search = e.target.value;
          const pos = e.target.selectionStart;
          this.render();
          const next = document.getElementById("order-search-input");
          if (next) {
            next.focus();
            next.setSelectionRange(pos, pos);
          }
        });
      }
      const searchClear = main.querySelector("#order-search-clear");
      if (searchClear) searchClear.addEventListener("click", () => { this.orderDraft.search = ""; this.render(); });

      const syncRowUI = (itemId, val) => {
        const card = main.querySelector(`[data-order-row="${itemId}"]`);
        const stepper = main.querySelector(`[data-stepper="${itemId}"]`);
        if (card) card.classList.toggle("selected", val > 0);
        if (stepper) stepper.classList.toggle("active", val > 0);
        this.updateOrderStickyBar();
      };

      main.querySelectorAll("[data-step]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.dataset.itemId;
          const delta = Number(btn.dataset.step);
          const cur = Store.normalizeQty(this.orderDraft.qtys[id] || 0);
          const next = Store.normalizeQty(Math.max(0, cur + delta));
          this.orderDraft.qtys[id] = next;
          const input = main.querySelector(`[data-qty-input="${id}"]`);
          if (input) input.value = next > 0 ? this.fmtQty(next) : "";
          syncRowUI(id, next);
        });
      });

      main.querySelectorAll("[data-qty-input]").forEach((input) => {
        input.addEventListener("input", (e) => {
          const id = e.target.dataset.qtyInput;
          const val = Store.normalizeQty(e.target.value);
          this.orderDraft.qtys[id] = val;
          syncRowUI(id, val);
        });
        input.addEventListener("focus", (e) => {
          setTimeout(() => e.target.select(), 0);
        });
      });

      const quickAdd = main.querySelector("#order-quick-add-item");
      if (quickAdd) {
        quickAdd.addEventListener("click", () => this.openItemModal(null, this.orderDraft.retailerId));
      }
      const clearQtys = main.querySelector("#order-clear-qtys");
      if (clearQtys) {
        clearQtys.addEventListener("click", () => {
          this.orderDraft.qtys = {};
          this.render();
        });
      }

      this.updateOrderStickyBar();
    },

    openOrderReviewModal() {
      const ret = Store.getRetailer(this.orderDraft.retailerId);
      const sum = this.getOrderDraftSummary();
      if (!ret || sum.count === 0) {
        this.toast("Enter quantity for at least one item.", "warn");
        return;
      }

      const bodyHtml = `
        <div class="info-banner">
          ${icon("store")}
          <div><strong>${this.esc(ret.name)}</strong> · ${this.esc(this.fmtDate(this.orderDraft.orderDate))}
            ${this.orderDraft.notes ? `<div style="margin-top:2px">Note: ${this.esc(this.orderDraft.notes)}</div>` : ""}
          </div>
        </div>
        <div>
          ${sum.selected.map((it) => `
            <div class="review-item-row">
              <div>
                <div style="font-weight:600">${this.esc(it.itemName)}</div>
                <div class="text-muted" style="font-size:12px">${this.esc(it.unit)}</div>
              </div>
              <span class="badge badge-teal tabular" style="font-size:13px;padding:4px 10px">${this.fmtQty(it.orderedQty)} ${this.esc(it.unit)}</span>
            </div>
          `).join("")}
        </div>
        <div style="margin-top:12px;padding-top:10px;border-top:1.5px solid var(--border);display:flex;justify-content:space-between;font-weight:700;font-size:15px;">
          <span>Total (${sum.count} items)</span>
          <span class="tabular text-primary">${this.fmtQty(sum.totalQty)} qty</span>
        </div>
      `;

      this.openModal({
        title: "Confirm Order List",
        bodyHtml,
        footerHtml: `
          <button type="button" class="btn btn-secondary" data-close-modal="1">Edit</button>
          <button type="button" class="btn btn-primary" style="flex:1" id="btn-confirm-save-order">${icon("check")} Confirm &amp; Save Order</button>
        `,
        onMount: (root) => {
          root.querySelector("#btn-confirm-save-order").addEventListener("click", async () => {
            try {
              const order = await Store.createOrder({
                retailerId: ret.id,
                orderDate: this.orderDraft.orderDate,
                notes: this.orderDraft.notes,
                items: sum.selected
              });
              // Reset draft qty for next time
              this.orderDraft.qtys = {};
              this.orderDraft.notes = "";
              this.orderDraft.orderDate = Store.todayISO();
              this.updateChrome();
              this.openOrderSuccessModal(order);
            } catch (err) {
              this.toast(err.message || "Could not save order", "error");
            }
          });
        }
      });
    },

    openOrderSuccessModal(order) {
      const ret = Store.getRetailer(order.retailerId);
      const settings = Store.state.settings;
      const totals = Store.computeOrderTotals(order);

      this.openModal({
        title: "Order Confirmed!",
        bodyHtml: `
          <div class="success-hero">
            <div class="success-circle">${icon("check")}</div>
            <div style="font-size:19px;font-weight:800;color:var(--text)">${this.esc(order.orderNumber)}</div>
            <div class="text-muted" style="font-size:13.5px;margin-top:3px">
              ${this.esc(order.retailerName)} · ${this.esc(this.fmtDate(order.orderDate))} · ${totals.itemCount} items (${this.fmtQty(totals.orderedQty)} qty)
            </div>
          </div>

          <div style="display:flex;flex-direction:column;gap:9px">
            <button type="button" class="btn btn-primary btn-block" id="succ-share-pdf">${icon("share")} Share PDF to ${this.esc(order.retailerName)}</button>
            <button type="button" class="btn btn-outline btn-block" id="succ-download-pdf">${icon("download")} Download Order PDF</button>
            <button type="button" class="btn btn-whatsapp btn-block" id="succ-whatsapp">${icon("whatsapp")} Send List on WhatsApp</button>
          </div>
          <p class="form-hint" style="text-align:center;margin-top:10px">On your phone, <strong>Share PDF</strong> opens WhatsApp/Share menu directly with the PDF attached.</p>
        `,
        footerHtml: `
          <button type="button" class="btn btn-secondary" style="flex:1" id="succ-track-receiving">${icon("clipboard")} Track Receiving</button>
          <button type="button" class="btn btn-primary" style="flex:1" id="succ-done">Done</button>
        `,
        onMount: (root) => {
          root.querySelector("#succ-share-pdf").addEventListener("click", async () => {
            const res = await PDFHelper.shareOrderPDF(order, ret, settings, "order");
            if (res.ok && res.method === "native-share") this.toast("PDF shared!", "success");
            else if (res.ok && res.method === "downloaded-fallback") this.toast("PDF downloaded (attach it in WhatsApp)", "info", 3800);
            else if (res.fallback === "print") this.toast("Opened printable view (Save as PDF)", "warn", 3500);
          });
          root.querySelector("#succ-download-pdf").addEventListener("click", () => {
            const res = PDFHelper.downloadOrderPDF(order, ret, settings, "order");
            if (res.ok) this.toast(`Saved ${res.fileName}`, "success");
            else this.toast("Opened printable view (Save as PDF)", "warn", 3500);
          });
          root.querySelector("#succ-whatsapp").addEventListener("click", () => {
            PDFHelper.openWhatsApp(order, ret, settings, "order");
          });
          root.querySelector("#succ-track-receiving").addEventListener("click", () => {
            this.closeModal();
            this.navigate("orderDetail", { orderId: order.id });
          });
          root.querySelector("#succ-done").addEventListener("click", () => {
            this.closeModal();
            this.navigate("orders");
          });
        }
      });
    },

    // =========================================================================
    // ORDERS LIST VIEW
    // =========================================================================
    renderOrderCard(o) {
      const t = Store.computeOrderTotals(o);
      return `
        <div class="card card-clickable" data-open-order="${this.esc(o.id)}">
          <div class="order-card-top">
            <div style="min-width:0">
              <div class="order-num">${this.esc(o.orderNumber)}</div>
              <div class="order-retailer">${this.esc(o.retailerName)}</div>
              <div class="order-date">${icon("calendar")} ${this.esc(this.fmtDate(o.orderDate))}</div>
            </div>
            ${this.statusBadge(o.status)}
          </div>
          <div class="progress-track">
            <div class="progress-fill ${o.status === "completed" ? "done" : ""}" style="width:${t.pct}%"></div>
          </div>
          <div class="order-metrics tabular">
            <span class="order-metric">Ordered: <strong>${this.fmtQty(t.orderedQty)}</strong></span>
            <span class="order-metric done">Rec: <strong>${this.fmtQty(t.receivedQty)}</strong></span>
            <span class="order-metric ${t.pendingQty > 0 ? "pending" : "done"}">${t.pendingQty > 0 ? `Pending: <strong>${this.fmtQty(t.pendingQty)}</strong>` : "<strong>All Done</strong>"}</span>
          </div>
        </div>
      `;
    },

    getOrdersPeriodLabel() {
      switch (this.ordersPeriod) {
        case "month": return "This Month";
        case "30d": return "Last 30 Days";
        case "90d": return "Last 3 Months";
        case "180d": return "Last 6 Months";
        case "1y": return "Last 1 Year";
        case "all": return "All Time";
        case "custom":
          if (this.ordersFromDate && this.ordersToDate) {
            return `${this.fmtDate(this.ordersFromDate)} – ${this.fmtDate(this.ordersToDate)}`;
          }
          return "Custom Range";
        default: return "Last 1 Year";
      }
    },

    formatMonthHeading(iso) {
      if (!iso) return "Earlier";
      const parts = String(iso).split("-");
      if (parts.length < 2) return iso;
      const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
      const m = parseInt(parts[1], 10) - 1;
      return `${months[m] || parts[1]} ${parts[0]}`;
    },

    renderOrders() {
      const retailers = Store.getRetailers();
      if (this.ordersRetailerFilter !== "all" && !Store.getRetailer(this.ordersRetailerFilter)) {
        this.ordersRetailerFilter = "all";
      }

      // Period + retailer scoped orders (for status counts & summary)
      const periodOrders = Store.getOrdersFiltered({
        period: this.ordersPeriod,
        fromDate: this.ordersFromDate,
        toDate: this.ordersToDate,
        retailerId: this.ordersRetailerFilter,
        status: "all",
        search: ""
      });

      const counts = { all: periodOrders.length, open: 0, pending: 0, partial: 0, completed: 0 };
      periodOrders.forEach((o) => {
        counts[o.status] = (counts[o.status] || 0) + 1;
        if (o.status !== "completed") counts.open++;
      });

      const filtered = Store.getOrdersFiltered({
        period: this.ordersPeriod,
        fromDate: this.ordersFromDate,
        toDate: this.ordersToDate,
        retailerId: this.ordersRetailerFilter,
        status: this.ordersFilter,
        search: this.ordersSearch
      });

      const summary = Store.summarizeOrders(filtered);
      const totalSavedOrders = Store.state.orders.length;

      const filterControls = `
        <div class="filter-select-row">
          <select class="form-select" id="orders-period-select" aria-label="History period">
            <option value="1y" ${this.ordersPeriod === "1y" ? "selected" : ""}>Last 1 Year</option>
            <option value="month" ${this.ordersPeriod === "month" ? "selected" : ""}>This Month</option>
            <option value="30d" ${this.ordersPeriod === "30d" ? "selected" : ""}>Last 30 Days</option>
            <option value="90d" ${this.ordersPeriod === "90d" ? "selected" : ""}>Last 3 Months</option>
            <option value="180d" ${this.ordersPeriod === "180d" ? "selected" : ""}>Last 6 Months</option>
            <option value="all" ${this.ordersPeriod === "all" ? "selected" : ""}>All Time</option>
            <option value="custom" ${this.ordersPeriod === "custom" ? "selected" : ""}>Custom Dates</option>
          </select>
          <select class="form-select" id="orders-retailer-select" aria-label="Filter by retailer">
            <option value="all" ${this.ordersRetailerFilter === "all" ? "selected" : ""}>All Retailers</option>
            ${retailers.map((r) => `<option value="${this.esc(r.id)}" ${this.ordersRetailerFilter === r.id ? "selected" : ""}>${this.esc(r.name)}</option>`).join("")}
          </select>
        </div>
        ${this.ordersPeriod === "custom" ? `
          <div class="custom-range-box">
            <div class="form-row-2">
              <div>
                <label class="form-label" for="orders-from-date">From Date</label>
                <input type="date" class="form-input" id="orders-from-date" value="${this.esc(this.ordersFromDate)}" style="min-height:38px" />
              </div>
              <div>
                <label class="form-label" for="orders-to-date">To Date</label>
                <input type="date" class="form-input" id="orders-to-date" value="${this.esc(this.ordersToDate)}" style="min-height:38px" />
              </div>
            </div>
          </div>
        ` : ""}
      `;

      const searchBar = `
        <div class="search-row">
          <div class="search-box">
            ${icon("search")}
            <input type="text" class="search-input" id="orders-search-input" placeholder="Search order #, retailer, or item..." value="${this.esc(this.ordersSearch)}" />
            ${this.ordersSearch ? `<button type="button" class="search-clear" id="orders-search-clear">${icon("x")}</button>` : ""}
          </div>
        </div>
      `;

      const chips = `
        <div class="chip-scroll">
          <button type="button" class="chip ${this.ordersFilter === "all" ? "active" : ""}" data-ord-filter="all">All (${counts.all})</button>
          <button type="button" class="chip ${this.ordersFilter === "open" ? "active" : ""}" data-ord-filter="open">Open (${counts.open})</button>
          <button type="button" class="chip ${this.ordersFilter === "pending" ? "active" : ""}" data-ord-filter="pending">Pending (${counts.pending})</button>
          <button type="button" class="chip ${this.ordersFilter === "partial" ? "active" : ""}" data-ord-filter="partial">Partial (${counts.partial})</button>
          <button type="button" class="chip ${this.ordersFilter === "completed" ? "active" : ""}" data-ord-filter="completed">Completed (${counts.completed})</button>
        </div>
      `;

      const summaryCard = totalSavedOrders > 0 ? `
        <div class="history-summary-card">
          <div class="history-summary-top">
            <div class="history-summary-title">${this.esc(this.getOrdersPeriodLabel())} Summary</div>
            <div class="history-export-btns">
              <button type="button" class="btn btn-outline btn-sm" id="btn-history-analyze" style="min-height:30px;padding:0 9px;font-size:12px">${icon("barChart")} Analyze</button>
              <button type="button" class="btn btn-outline btn-sm" id="btn-history-pdf" ${filtered.length === 0 ? "disabled" : ""} style="min-height:30px;padding:0 9px;font-size:12px">${icon("download")} PDF</button>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-history-csv" ${filtered.length === 0 ? "disabled" : ""} style="min-height:30px;padding:0 9px;font-size:12px">${icon("fileText")} CSV</button>
            </div>
          </div>
          <div class="history-stats-row tabular">
            <div class="history-stat"><div class="history-stat-val text-primary">${summary.orderCount}</div><div class="history-stat-lbl">Orders</div></div>
            <div class="history-stat"><div class="history-stat-val">${this.fmtQty(summary.orderedQty)}</div><div class="history-stat-lbl">Ordered</div></div>
            <div class="history-stat"><div class="history-stat-val text-success">${this.fmtQty(summary.receivedQty)}</div><div class="history-stat-lbl">Received</div></div>
            <div class="history-stat"><div class="history-stat-val ${summary.pendingQty > 0 ? "text-warn" : "text-success"}">${this.fmtQty(summary.pendingQty)}</div><div class="history-stat-lbl">Pending</div></div>
          </div>
        </div>
      ` : "";

      if (totalSavedOrders === 0) {
        return `
          <div class="empty-state">
            <div class="empty-icon">${icon("clipboard")}</div>
            <h3 class="empty-title">No orders placed yet</h3>
            <p class="empty-text">Make your first order list, share the PDF, and full <strong>1-year history</strong> will automatically stay saved here.</p>
            <button type="button" class="btn btn-primary" id="orders-new-btn">${icon("cart")} Make New Order</button>
          </div>
        `;
      }

      if (filtered.length === 0) {
        return `
          ${filterControls}${searchBar}${chips}${summaryCard}
          <div class="empty-state">
            <div class="empty-icon">${icon("calendar")}</div>
            <h3 class="empty-title">No orders in this filter</h3>
            <p class="empty-text">Try switching to <strong>All Time</strong> or changing your retailer/status filter.</p>
          </div>
        `;
      }

      // Group orders by Year-Month (newest first)
      const groups = new Map();
      filtered.forEach((o) => {
        const key = String(o.orderDate || "").slice(0, 7) || "unknown";
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(o);
      });

      const groupedHtml = [];
      groups.forEach((list, ym) => {
        const label = ym === "unknown" ? "Earlier" : this.formatMonthHeading(ym + "-01");
        const mSum = Store.summarizeOrders(list);
        groupedHtml.push(`
          <div class="month-heading">
            <span>${this.esc(label)}</span>
            <span class="tabular" style="font-size:11.5px;font-weight:600;text-transform:none">${list.length} order${list.length === 1 ? "" : "s"}${mSum.pendingQty > 0 ? ` · ${this.fmtQty(mSum.pendingQty)} pend` : ""}</span>
          </div>
          ${list.map((o) => this.renderOrderCard(o)).join("")}
        `);
      });

      return `${filterControls}${searchBar}${chips}${summaryCard}${groupedHtml.join("")}`;
    },

    bindOrders() {
      const main = document.getElementById("main-content");
      const newBtn = main.querySelector("#orders-new-btn");
      if (newBtn) {
        newBtn.addEventListener("click", () => this.navigate("order"));
        return;
      }

      const periodSel = main.querySelector("#orders-period-select");
      if (periodSel) {
        periodSel.addEventListener("change", (e) => {
          this.ordersPeriod = e.target.value;
          if (this.ordersPeriod === "custom" && !this.ordersFromDate) {
            this.ordersFromDate = Store.dateDaysAgoISO(365);
            this.ordersToDate = Store.todayISO();
          }
          this.render();
        });
      }

      const retSel = main.querySelector("#orders-retailer-select");
      if (retSel) {
        retSel.addEventListener("change", (e) => {
          this.ordersRetailerFilter = e.target.value;
          this.render();
        });
      }

      const fromEl = main.querySelector("#orders-from-date");
      if (fromEl) {
        fromEl.addEventListener("change", (e) => {
          this.ordersFromDate = e.target.value;
          this.render();
        });
      }
      const toEl = main.querySelector("#orders-to-date");
      if (toEl) {
        toEl.addEventListener("change", (e) => {
          this.ordersToDate = e.target.value;
          this.render();
        });
      }

      const searchInput = main.querySelector("#orders-search-input");
      if (searchInput) {
        searchInput.addEventListener("input", (e) => {
          this.ordersSearch = e.target.value;
          const pos = e.target.selectionStart;
          this.render();
          const next = document.getElementById("orders-search-input");
          if (next) {
            next.focus();
            next.setSelectionRange(pos, pos);
          }
        });
      }
      const clear = main.querySelector("#orders-search-clear");
      if (clear) clear.addEventListener("click", () => { this.ordersSearch = ""; this.render(); });

      main.querySelectorAll("[data-ord-filter]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.ordersFilter = btn.dataset.ordFilter;
          this.render();
        });
      });

      const analyzeBtn = main.querySelector("#btn-history-analyze");
      if (analyzeBtn) {
        analyzeBtn.addEventListener("click", () => {
          this.analytics.period = this.ordersPeriod;
          this.analytics.fromDate = this.ordersFromDate;
          this.analytics.toDate = this.ordersToDate;
          this.analytics.retailerId = this.ordersRetailerFilter;
          this.itemsSubTab = "analytics";
          this.navigate("items");
        });
      }

      const pdfBtn = main.querySelector("#btn-history-pdf");
      if (pdfBtn) {
        pdfBtn.addEventListener("click", () => {
          const list = Store.getOrdersFiltered({
            period: this.ordersPeriod,
            fromDate: this.ordersFromDate,
            toDate: this.ordersToDate,
            retailerId: this.ordersRetailerFilter,
            status: this.ordersFilter,
            search: this.ordersSearch
          });
          const ret = this.ordersRetailerFilter !== "all" ? Store.getRetailer(this.ordersRetailerFilter) : null;
          const res = PDFHelper.downloadHistoryPDF(list, Store.state.settings, this.getOrdersPeriodLabel(), ret ? ret.name : "All Retailers");
          if (res.ok) this.toast(`Saved ${res.fileName}`, "success");
          else this.toast("Opened printable view", "warn");
        });
      }

      const csvBtn = main.querySelector("#btn-history-csv");
      if (csvBtn) {
        csvBtn.addEventListener("click", () => {
          const list = Store.getOrdersFiltered({
            period: this.ordersPeriod,
            fromDate: this.ordersFromDate,
            toDate: this.ordersToDate,
            retailerId: this.ordersRetailerFilter,
            status: this.ordersFilter,
            search: this.ordersSearch
          });
          const csv = Store.exportCSV(list);
          const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = `shopstock-history-${this.ordersPeriod}-${Store.todayISO()}.csv`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          this.toast("History CSV exported!", "success");
        });
      }

      main.querySelectorAll("[data-open-order]").forEach((el) => {
        el.addEventListener("click", () => this.navigate("orderDetail", { orderId: el.dataset.openOrder }));
      });
    },

    // =========================================================================
    // ORDER DETAIL & RECEIVING TRACKER
    // =========================================================================
    getReceivingDraftStats(order) {
      let ord = 0;
      let rec = 0;
      let pend = 0;
      let dirtyCount = 0;
      (order.items || []).forEach((it) => {
        const o = Store.normalizeQty(it.orderedQty);
        const orig = Store.normalizeQty(it.receivedQty);
        const cur = Object.prototype.hasOwnProperty.call(this.receivingDraft.values, it.itemId)
          ? Store.normalizeQty(this.receivingDraft.values[it.itemId])
          : orig;
        ord += o;
        rec += cur;
        pend += Math.max(0, o - cur);
        if (cur !== orig) dirtyCount++;
      });
      return {
        ordered: Store.normalizeQty(ord),
        received: Store.normalizeQty(rec),
        pending: Store.normalizeQty(pend),
        dirtyCount
      };
    },

    updateReceivingStickyBar(order) {
      const stats = this.getReceivingDraftStats(order);
      this.setStickyBar(`
        <div class="sticky-summary">
          <div class="sticky-summary-main tabular">${stats.dirtyCount > 0 ? `${stats.dirtyCount} item${stats.dirtyCount === 1 ? "" : "s"} changed` : `${stats.pending > 0 ? `${this.fmtQty(stats.pending)} qty pending` : "All items received"}`}</div>
          <div class="sticky-summary-sub">${stats.dirtyCount > 0 ? "Tap save to update order" : "Edit receiving qty above"}</div>
        </div>
        <button type="button" class="btn btn-primary" id="btn-save-receiving">
          ${icon("check")} Save Receiving
        </button>
      `);
      const btn = document.getElementById("btn-save-receiving");
      if (btn) btn.addEventListener("click", () => this.saveReceiving(order));
    },

    renderOrderDetail() {
      const order = Store.getOrder(this.selectedOrderId);
      if (!order) {
        return `<div class="empty-state"><h3 class="empty-title">Order not found</h3><button class="btn btn-primary" data-back-orders="1">Back to Orders</button></div>`;
      }
      if (this.receivingDraft.orderId !== order.id) {
        this.initReceivingDraft(order.id);
      }

      const totals = Store.computeOrderTotals(order);
      const hasPending = totals.pendingQty > 0;

      const headerCard = `
        <div class="card">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
            <div>
              <div class="order-num">${this.esc(order.orderNumber)}</div>
              <div style="font-size:19px;font-weight:800;margin-top:1px">${this.esc(order.retailerName)}</div>
              <div class="order-date">${icon("calendar")} Ordered on ${this.esc(this.fmtDate(order.orderDate))}</div>
            </div>
            ${this.statusBadge(order.status)}
          </div>
          ${order.notes ? `<div style="margin-top:8px;font-size:13px;color:var(--text-secondary);background:var(--surface-subtle);padding:8px 10px;border-radius:8px;">Note: ${this.esc(order.notes)}</div>` : ""}

          <div class="meta-grid tabular">
            <div class="meta-box">
              <div class="meta-box-val teal">${this.fmtQty(totals.orderedQty)}</div>
              <div class="meta-box-label">Ordered</div>
            </div>
            <div class="meta-box">
              <div class="meta-box-val green">${this.fmtQty(totals.receivedQty)}</div>
              <div class="meta-box-label">Received</div>
            </div>
            <div class="meta-box">
              <div class="meta-box-val ${totals.pendingQty > 0 ? "amber" : "green"}">${this.fmtQty(totals.pendingQty)}</div>
              <div class="meta-box-label">Pending</div>
            </div>
          </div>

          <div class="progress-track">
            <div class="progress-fill ${order.status === "completed" ? "done" : ""}" style="width:${totals.pct}%"></div>
          </div>
        </div>
      `;

      const receivingControls = `
        <div class="section">
          <div class="section-header">
            <h3 class="section-title">Receiving Items</h3>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-mark-all-received">${icon("checkCircle")} Mark All Received</button>
          </div>

          <div class="card mb-12" style="padding:11px 13px">
            <div class="form-row-2">
              <div>
                <label class="form-label" for="rec-date-input">Receiving Date</label>
                <input type="date" class="form-input" id="rec-date-input" value="${this.esc(this.receivingDraft.receiveDate)}" style="min-height:40px" />
              </div>
              <div>
                <label class="form-label" for="rec-note-input">Delivery Note</label>
                <input type="text" class="form-input" id="rec-note-input" placeholder="e.g. Partial sent" value="${this.esc(this.receivingDraft.note)}" style="min-height:40px" />
              </div>
            </div>
          </div>

          <div class="rec-table-wrap">
            <div class="rec-header">
              <div>Item</div>
              <div class="col-center">Ord</div>
              <div class="col-center">Receiving Item</div>
              <div class="col-right">Pending</div>
            </div>
            ${(order.items || []).map((it) => {
              const o = Store.normalizeQty(it.orderedQty);
              const r = Object.prototype.hasOwnProperty.call(this.receivingDraft.values, it.itemId)
                ? Store.normalizeQty(this.receivingDraft.values[it.itemId])
                : Store.normalizeQty(it.receivedQty);
              const pend = Store.normalizeQty(Math.max(0, o - r));
              const extra = Store.normalizeQty(Math.max(0, r - o));
              const pendHtml = pend > 0
                ? `<span class="badge badge-pending tabular">${this.fmtQty(pend)}</span>`
                : extra > 0
                  ? `<span class="badge badge-partial tabular">+${this.fmtQty(extra)}</span>`
                  : `<span class="badge badge-completed">Done</span>`;

              return `
                <div class="rec-row ${pend === 0 ? "is-done" : ""}" data-rec-row="${this.esc(it.itemId)}">
                  <div>
                    <div class="rec-item-name">${this.esc(it.itemName)}</div>
                    <div class="rec-item-unit">${this.esc(it.unit)}</div>
                  </div>
                  <div class="rec-ordered tabular">${this.fmtQty(o)}</div>
                  <div class="rec-input-wrap">
                    <div class="rec-input-group">
                      <button type="button" class="rec-mini-btn" data-rec-step="-1" data-rec-id="${this.esc(it.itemId)}" aria-label="Decrease">${icon("minus")}</button>
                      <input type="number" inputmode="decimal" min="0" step="any" class="rec-num-input tabular" data-rec-input="${this.esc(it.itemId)}" value="${this.fmtQty(r)}" aria-label="Received qty for ${this.esc(it.itemName)}" />
                      <button type="button" class="rec-mini-btn" data-rec-step="1" data-rec-id="${this.esc(it.itemId)}" aria-label="Increase">${icon("plus")}</button>
                    </div>
                    ${pend > 0 ? `<button type="button" class="rec-fill-link" data-rec-full="${this.esc(it.itemId)}" data-rec-ord="${o}">Full (${this.fmtQty(o)})</button>` : ""}
                  </div>
                  <div class="rec-pending" data-rec-pend="${this.esc(it.itemId)}">${pendHtml}</div>
                </div>
              `;
            }).join("")}
          </div>
          <p class="form-hint">Example: Ordered <strong>3</strong> Small Spoon, received <strong>1</strong>? Enter <strong>1</strong> in Receiving Item — it automatically shows <strong>2 pending</strong>. Tap <strong>Save Receiving</strong> below.</p>
        </div>
      `;

      const pdfActions = `
        <div class="section">
          <div class="section-header"><h3 class="section-title">PDF &amp; Share Options</h3></div>
          <div class="card">
            <div class="btn-grid-2">
              <button type="button" class="btn btn-primary btn-sm" id="ord-share-order-pdf">${icon("share")} Share Order PDF</button>
              <button type="button" class="btn btn-outline btn-sm" id="ord-download-order-pdf">${icon("download")} Order PDF</button>
            </div>
            <div class="btn-grid-2 mt-8">
              ${hasPending
                ? `<button type="button" class="btn btn-amber btn-sm" id="ord-share-pending-pdf">${icon("share")} Pending PDF</button>`
                : `<button type="button" class="btn btn-whatsapp btn-sm" id="ord-wa-order">${icon("whatsapp")} WhatsApp Order</button>`}
              <button type="button" class="btn btn-secondary btn-sm" id="ord-download-report-pdf">${icon("fileText")} Full Report PDF</button>
            </div>
            ${hasPending ? `
              <div class="mt-8">
                <button type="button" class="btn btn-whatsapp btn-sm btn-block" id="ord-wa-pending">${icon("whatsapp")} Remind Pending on WhatsApp</button>
              </div>
            ` : ""}
            <div class="btn-row mt-12" style="justify-content:space-between;padding-top:10px;border-top:1px solid var(--border)">
              <button type="button" class="btn btn-secondary btn-sm" id="ord-reorder">${icon("refresh")} Re-Order</button>
              <button type="button" class="btn btn-secondary btn-sm" id="ord-edit-meta">${icon("edit")} Edit Note</button>
              <button type="button" class="btn btn-danger-soft btn-sm" id="ord-delete">${icon("trash")} Delete</button>
            </div>
          </div>
        </div>
      `;

      const logsHtml = Array.isArray(order.receivingLogs) && order.receivingLogs.length > 0 ? `
        <div class="section">
          <div class="section-header"><h3 class="section-title">Receiving History</h3></div>
          <div class="card">
            ${order.receivingLogs.map((log) => `
              <div class="log-item">
                <div class="log-date">${this.esc(this.fmtDate(log.date))}</div>
                ${(log.changes || []).length > 0
                  ? `<div class="log-changes">${log.changes.map((c) => `<strong>${this.esc(c.itemName)}</strong>: ${c.delta >= 0 ? "+" : ""}${this.fmtQty(c.delta)} (total ${this.fmtQty(c.newQty)} ${this.esc(c.unit)})`).join(" · ")}</div>`
                  : ""}
                ${log.note ? `<div class="log-note">${this.esc(log.note)}</div>` : ""}
              </div>
            `).join("")}
          </div>
        </div>
      ` : "";

      return `${headerCard}${receivingControls}${pdfActions}${logsHtml}`;
    },

    bindOrderDetail() {
      const main = document.getElementById("main-content");
      const order = Store.getOrder(this.selectedOrderId);
      if (!order) {
        const b = main.querySelector("[data-back-orders]");
        if (b) b.addEventListener("click", () => this.navigate("orders"));
        return;
      }

      const ret = Store.getRetailer(order.retailerId);
      const settings = Store.state.settings;

      const dateEl = main.querySelector("#rec-date-input");
      if (dateEl) dateEl.addEventListener("change", (e) => { this.receivingDraft.receiveDate = e.target.value || Store.todayISO(); });
      const noteEl = main.querySelector("#rec-note-input");
      if (noteEl) noteEl.addEventListener("input", (e) => { this.receivingDraft.note = e.target.value; });

      const updateRowPending = (itemId) => {
        const item = order.items.find((i) => i.itemId === itemId);
        if (!item) return;
        const o = Store.normalizeQty(item.orderedQty);
        const r = Store.normalizeQty(this.receivingDraft.values[itemId] || 0);
        const pend = Store.normalizeQty(Math.max(0, o - r));
        const extra = Store.normalizeQty(Math.max(0, r - o));
        const pendCell = main.querySelector(`[data-rec-pend="${itemId}"]`);
        const row = main.querySelector(`[data-rec-row="${itemId}"]`);
        if (pendCell) {
          pendCell.innerHTML = pend > 0
            ? `<span class="badge badge-pending tabular">${this.fmtQty(pend)}</span>`
            : extra > 0
              ? `<span class="badge badge-partial tabular">+${this.fmtQty(extra)}</span>`
              : `<span class="badge badge-completed">Done</span>`;
        }
        if (row) row.classList.toggle("is-done", pend === 0);
        this.updateReceivingStickyBar(order);
      };

      main.querySelectorAll("[data-rec-step]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.dataset.recId;
          const delta = Number(btn.dataset.recStep);
          const cur = Store.normalizeQty(this.receivingDraft.values[id] || 0);
          const next = Store.normalizeQty(Math.max(0, cur + delta));
          this.receivingDraft.values[id] = next;
          const inp = main.querySelector(`[data-rec-input="${id}"]`);
          if (inp) inp.value = this.fmtQty(next);
          updateRowPending(id);
        });
      });

      main.querySelectorAll("[data-rec-input]").forEach((inp) => {
        inp.addEventListener("input", (e) => {
          const id = e.target.dataset.recInput;
          const val = Store.normalizeQty(e.target.value);
          this.receivingDraft.values[id] = val;
          updateRowPending(id);
        });
        inp.addEventListener("focus", (e) => {
          setTimeout(() => e.target.select(), 0);
        });
      });

      main.querySelectorAll("[data-rec-full]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.dataset.recFull;
          const ord = Store.normalizeQty(btn.dataset.recOrd);
          this.receivingDraft.values[id] = ord;
          const inp = main.querySelector(`[data-rec-input="${id}"]`);
          if (inp) inp.value = this.fmtQty(ord);
          btn.style.display = "none";
          updateRowPending(id);
        });
      });

      main.querySelector("#btn-mark-all-received").addEventListener("click", () => {
        (order.items || []).forEach((it) => {
          this.receivingDraft.values[it.itemId] = Store.normalizeQty(it.orderedQty);
          const inp = main.querySelector(`[data-rec-input="${it.itemId}"]`);
          if (inp) inp.value = this.fmtQty(it.orderedQty);
          updateRowPending(it.itemId);
        });
        this.toast("All set to full qty — tap Save Receiving", "info");
      });

      // PDF & Share Actions
      main.querySelector("#ord-share-order-pdf").addEventListener("click", async () => {
        const res = await PDFHelper.shareOrderPDF(order, ret, settings, "order");
        if (res.ok && res.method === "native-share") this.toast("Order PDF shared!", "success");
        else if (res.ok && res.method === "downloaded-fallback") this.toast("PDF downloaded (share via WhatsApp)", "info", 3400);
        else if (res.fallback === "print") this.toast("Opened printable view (Save as PDF)", "warn");
      });

      main.querySelector("#ord-download-order-pdf").addEventListener("click", () => {
        const res = PDFHelper.downloadOrderPDF(order, ret, settings, "order");
        if (res.ok) this.toast(`Saved ${res.fileName}`, "success");
        else this.toast("Opened printable view (Save as PDF)", "warn");
      });

      main.querySelector("#ord-download-report-pdf").addEventListener("click", () => {
        const res = PDFHelper.downloadOrderPDF(order, ret, settings, "report");
        if (res.ok) this.toast(`Saved ${res.fileName}`, "success");
        else this.toast("Opened printable view (Save as PDF)", "warn");
      });

      const sharePendBtn = main.querySelector("#ord-share-pending-pdf");
      if (sharePendBtn) {
        sharePendBtn.addEventListener("click", async () => {
          const res = await PDFHelper.shareOrderPDF(order, ret, settings, "pending");
          if (res.ok && res.method === "native-share") this.toast("Pending PDF shared!", "success");
          else if (res.ok && res.method === "downloaded-fallback") this.toast("Pending PDF downloaded!", "info");
          else if (res.fallback === "print") this.toast("Opened printable view", "warn");
        });
      }

      const waPend = main.querySelector("#ord-wa-pending");
      if (waPend) waPend.addEventListener("click", () => PDFHelper.openWhatsApp(order, ret, settings, "pending"));
      const waOrd = main.querySelector("#ord-wa-order");
      if (waOrd) waOrd.addEventListener("click", () => PDFHelper.openWhatsApp(order, ret, settings, "order"));

      main.querySelector("#ord-reorder").addEventListener("click", () => {
        if (!Store.getRetailer(order.retailerId)) {
          this.toast("Original retailer was deleted.", "warn");
          return;
        }
        this.orderDraft.retailerId = order.retailerId;
        this.orderDraft.orderDate = Store.todayISO();
        this.orderDraft.notes = "";
        this.orderDraft.qtys = {};
        (order.items || []).forEach((it) => {
          // Match by itemId or item name
          const exists = Store.getItem(it.itemId) || Store.getItems(order.retailerId).find((x) => x.name.toLowerCase() === it.itemName.toLowerCase());
          if (exists) this.orderDraft.qtys[exists.id] = Store.normalizeQty(it.orderedQty);
        });
        this.toast("Items copied into New Order!", "success");
        this.navigate("order");
      });

      main.querySelector("#ord-edit-meta").addEventListener("click", () => this.openOrderMetaModal(order));

      main.querySelector("#ord-delete").addEventListener("click", () => {
        this.confirmDialog({
          title: `Delete ${order.orderNumber}?`,
          message: `Permanently delete this order for ${order.retailerName}?`,
          confirmText: "Delete Order",
          danger: true,
          onConfirm: async () => {
            await Store.deleteOrder(order.id);
            this.toast(`Deleted ${order.orderNumber}`, "info");
            this.navigate("orders");
          }
        });
      });

      this.updateReceivingStickyBar(order);
    },

    async saveReceiving(order) {
      try {
        const { order: updated, changesCount } = await Store.saveOrderReceiving(
          order.id,
          this.receivingDraft.values,
          this.receivingDraft.receiveDate,
          this.receivingDraft.note
        );
        this.receivingDraft.note = "";
        this.initReceivingDraft(updated.id);
        this.render();
        if (updated.status === "completed") {
          this.toast("All items received! Order completed.", "success");
        } else if (changesCount > 0) {
          this.toast(`Receiving saved (${changesCount} item${changesCount === 1 ? "" : "s"} updated)`, "success");
        } else {
          this.toast("Receiving saved", "info");
        }
      } catch (err) {
        this.toast(err.message || "Failed to save receiving", "error");
      }
    },

    // =========================================================================
    // SETTINGS & BACKUP VIEW
    // =========================================================================
    renderSettings() {
      const s = Store.state.settings;
      const hStats = Store.getHistoryStats();
      return `
        <div class="section">
          <div class="section-header"><h3 class="section-title">Your Shop Details (Shown on PDF)</h3></div>
          <div class="card">
            <div class="form-group">
              <label class="form-label" for="set-shop-name">Your Shop Name</label>
              <input type="text" class="form-input" id="set-shop-name" value="${this.esc(s.shopName)}" placeholder="e.g. Patel Steel &amp; Home" />
            </div>
            <div class="form-row-2">
              <div class="form-group">
                <label class="form-label" for="set-shop-phone">Shop Phone</label>
                <input type="tel" class="form-input" id="set-shop-phone" value="${this.esc(s.shopPhone)}" placeholder="Optional" />
              </div>
              <div class="form-group">
                <label class="form-label" for="set-order-prefix">Order # Prefix</label>
                <input type="text" class="form-input" id="set-order-prefix" value="${this.esc(s.orderPrefix)}" placeholder="ORD" maxlength="8" />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label" for="set-shop-address">Shop Address</label>
              <input type="text" class="form-input" id="set-shop-address" value="${this.esc(s.shopAddress)}" placeholder="Optional — printed on PDF header" />
            </div>
            <div class="form-group">
              <label class="form-label" for="set-default-unit">Default Item Unit</label>
              <select class="form-select" id="set-default-unit">
                ${Store.units.map((u) => `<option value="${this.esc(u)}" ${u === s.defaultUnit ? "selected" : ""}>${this.esc(u)}</option>`).join("")}
              </select>
            </div>
            <button type="button" class="btn btn-primary btn-block" id="btn-save-settings">${icon("check")} Save Shop Details</button>
          </div>
        </div>

        <div class="section">
          <div class="section-header"><h3 class="section-title">Backup &amp; Restore Data</h3></div>
          <div class="info-banner">
            ${icon("database")}
            <div>
              <strong>History Retention: 1 Year+ (Never auto-deleted)</strong><br />
              Saved locally via <strong>${this.esc(Store.storageMode)}</strong> · ${hStats.lastYearOrders} order${hStats.lastYearOrders === 1 ? "" : "s"} in last 1 year (${hStats.totalOrders} total${hStats.oldestOrderDate ? ` · oldest: ${this.esc(this.fmtDate(hStats.oldestOrderDate))}` : ""}). Download a JSON backup occasionally to keep a safe copy.
            </div>
          </div>
          <div class="card">
            <div class="setting-row">
              <div>
                <div class="setting-title">Backup Data (JSON)</div>
                <div class="setting-desc">Download all retailers, items &amp; orders</div>
              </div>
              <button type="button" class="btn btn-primary btn-sm" id="btn-backup-json">${icon("download")} Backup</button>
            </div>
            <div class="setting-row">
              <div>
                <div class="setting-title">Restore Backup (JSON)</div>
                <div class="setting-desc">Import a previously saved backup file</div>
              </div>
              <button type="button" class="btn btn-outline btn-sm" id="btn-restore-json">${icon("upload")} Restore</button>
            </div>
            <div class="setting-row">
              <div>
                <div class="setting-title">Export Orders (CSV)</div>
                <div class="setting-desc">Open all orders &amp; pending qty in Excel/Sheets</div>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-export-csv">${icon("fileText")} CSV</button>
            </div>
          </div>
        </div>

        <div class="section">
          <div class="section-header"><h3 class="section-title">Demo &amp; Reset</h3></div>
          <div class="card">
            <div class="setting-row">
              <div>
                <div class="setting-title">Load Sample Data</div>
                <div class="setting-desc">Adds Ramdev with Small/Big/Mini Spoon</div>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-load-sample">${icon("sparkles")} Load</button>
            </div>
            <div class="setting-row">
              <div>
                <div class="setting-title text-danger">Clear All Data</div>
                <div class="setting-desc">Deletes all retailers, items &amp; orders</div>
              </div>
              <button type="button" class="btn btn-danger-soft btn-sm" id="btn-clear-data">${icon("trash")} Clear</button>
            </div>
          </div>
        </div>

        <p class="form-hint" style="text-align:center;margin-top:16px">
          Tip: On your phone browser menu, tap <strong>Add to Home Screen</strong> to use ShopStock like a real app!
        </p>
      `;
    },

    bindSettings() {
      const main = document.getElementById("main-content");
      main.querySelector("#btn-save-settings").addEventListener("click", async () => {
        await Store.updateSettings({
          shopName: main.querySelector("#set-shop-name").value.trim() || "My Shop",
          shopPhone: main.querySelector("#set-shop-phone").value.trim(),
          orderPrefix: main.querySelector("#set-order-prefix").value.trim().toUpperCase() || "ORD",
          shopAddress: main.querySelector("#set-shop-address").value.trim(),
          defaultUnit: main.querySelector("#set-default-unit").value
        });
        this.updateChrome();
        this.toast("Shop details saved!", "success");
      });

      main.querySelector("#btn-backup-json").addEventListener("click", () => {
        const json = Store.exportJSON();
        const blob = new Blob([json], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `shopstock-backup-${Store.todayISO()}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        this.toast("Backup file downloaded!", "success");
      });

      main.querySelector("#btn-restore-json").addEventListener("click", () => {
        document.getElementById("restore-file-input").click();
      });

      main.querySelector("#btn-export-csv").addEventListener("click", () => {
        if (Store.state.orders.length === 0) {
          this.toast("No orders to export yet.", "warn");
          return;
        }
        const csv = Store.exportCSV();
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `shopstock-orders-${Store.todayISO()}.csv`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        this.toast("CSV exported!", "success");
      });

      main.querySelector("#btn-load-sample").addEventListener("click", async () => {
        await Store.loadSampleData();
        const rets = Store.getRetailers();
        if (rets.length && !this.orderDraft.retailerId) this.orderDraft.retailerId = rets[0].id;
        this.toast("Sample data loaded!", "success");
      });

      main.querySelector("#btn-clear-data").addEventListener("click", () => {
        this.confirmDialog({
          title: "Clear ALL data?",
          message: "This will permanently delete every retailer, item, and order on this device. Please download a backup first if needed.",
          confirmText: "Yes, Clear All",
          danger: true,
          onConfirm: async () => {
            await Store.clearAllData();
            this.orderDraft.retailerId = null;
            this.orderDraft.qtys = {};
            this.toast("All data cleared", "info");
            this.navigate("home");
          }
        });
      });
    },

    handleRestoreFile(file) {
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const text = String(reader.result || "");
        try {
          const parsed = JSON.parse(text);
          const d = parsed && parsed.data ? parsed.data : parsed;
          if (!d || !Array.isArray(d.retailers) || !Array.isArray(d.items) || !Array.isArray(d.orders)) {
            throw new Error("This file is not a valid ShopStock backup.");
          }
          this.openModal({
            title: "Restore Backup",
            bodyHtml: `
              <p style="margin:0 0 12px;color:var(--text-secondary)">Found in backup file:</p>
              <div class="meta-grid tabular">
                <div class="meta-box"><div class="meta-box-val teal">${d.retailers.length}</div><div class="meta-box-label">Retailers</div></div>
                <div class="meta-box"><div class="meta-box-val teal">${d.items.length}</div><div class="meta-box-label">Items</div></div>
                <div class="meta-box"><div class="meta-box-val teal">${d.orders.length}</div><div class="meta-box-label">Orders</div></div>
              </div>
              <p class="form-hint mt-12">Choose <strong>Merge</strong> to keep current data and add missing records, or <strong>Replace</strong> to restore exact backup.</p>
            `,
            footerHtml: `
              <button type="button" class="btn btn-outline" style="flex:1" id="restore-merge">Merge</button>
              <button type="button" class="btn btn-primary" style="flex:1" id="restore-replace">Replace All</button>
            `,
            onMount: (root) => {
              root.querySelector("#restore-merge").addEventListener("click", async () => {
                await Store.importJSON(text, "merge");
                this.closeModal();
                this.toast("Backup merged successfully!", "success");
                this.render();
              });
              root.querySelector("#restore-replace").addEventListener("click", async () => {
                await Store.importJSON(text, "replace");
                const rets = Store.getRetailers();
                this.orderDraft.retailerId = rets[0] ? rets[0].id : null;
                this.orderDraft.qtys = {};
                this.closeModal();
                this.toast("Backup restored!", "success");
                this.render();
              });
            }
          });
        } catch (err) {
          this.toast(err.message || "Invalid JSON backup file", "error");
        }
      };
      reader.readAsText(file);
    },

    // =========================================================================
    // REUSABLE MODALS (Retailer, Item, Bulk Items, Order Note)
    // =========================================================================
    openRetailerModal(existing = null, onSaved = null) {
      this.openModal({
        title: existing ? "Edit Retailer Shop" : "Add Retailer Shop",
        bodyHtml: `
          <form id="retailer-form">
            <div class="form-group">
              <label class="form-label" for="ret-name">Retailer Shop Name *</label>
              <input type="text" class="form-input" id="ret-name" required placeholder="e.g. Ramdev" value="${this.esc(existing ? existing.name : "")}" />
            </div>
            <div class="form-group">
              <label class="form-label" for="ret-phone">Phone / WhatsApp Number (optional)</label>
              <input type="tel" class="form-input" id="ret-phone" placeholder="e.g. 919876543210" value="${this.esc(existing ? existing.phone : "")}" />
              <div class="form-hint">Add country code (e.g. 91 for India) to open direct WhatsApp chat.</div>
            </div>
            <div class="form-group">
              <label class="form-label" for="ret-address">Address / Market (optional)</label>
              <input type="text" class="form-input" id="ret-address" placeholder="e.g. Main Bazaar" value="${this.esc(existing ? existing.address : "")}" />
            </div>
            <div class="form-group" style="margin-bottom:0">
              <label class="form-label" for="ret-notes">Note (optional)</label>
              <input type="text" class="form-input" id="ret-notes" placeholder="e.g. Steel utensils supplier" value="${this.esc(existing ? existing.notes : "")}" />
            </div>
          </form>
        `,
        footerHtml: `
          <button type="button" class="btn btn-secondary" data-close-modal="1">Cancel</button>
          <button type="button" class="btn btn-primary" style="flex:1" id="ret-save-btn">${icon("check")} ${existing ? "Save Changes" : "Save Retailer"}</button>
        `,
        onMount: (root) => {
          const nameInput = root.querySelector("#ret-name");
          setTimeout(() => nameInput.focus(), 60);
          const submit = async () => {
            try {
              const payload = {
                name: root.querySelector("#ret-name").value,
                phone: root.querySelector("#ret-phone").value,
                address: root.querySelector("#ret-address").value,
                notes: root.querySelector("#ret-notes").value
              };
              const saved = existing
                ? await Store.updateRetailer(existing.id, payload)
                : await Store.addRetailer(payload);
              this.closeModal();
              this.toast(existing ? "Retailer updated" : `Added "${saved.name}"`, "success");
              if (onSaved) onSaved(saved);
              else if (!existing && this.view === "retailers") {
                this.navigate("retailerDetail", { retailerId: saved.id });
              } else {
                this.render();
              }
            } catch (err) {
              this.toast(err.message, "error");
            }
          };
          root.querySelector("#ret-save-btn").addEventListener("click", submit);
          root.querySelector("#retailer-form").addEventListener("submit", (e) => { e.preventDefault(); submit(); });
        }
      });
    },

    openItemModal(existing = null, defaultRetailerId = null) {
      const retailers = Store.getRetailers();
      if (retailers.length === 0) {
        this.toast("Add a retailer shop first!", "warn");
        this.openRetailerModal();
        return;
      }
      const chosenRetId = existing ? existing.retailerId : (defaultRetailerId || retailers[0].id);
      const chosenUnit = existing ? existing.unit : (Store.state.settings.defaultUnit || "pcs");

      this.openModal({
        title: existing ? "Edit Item" : "Add Item",
        bodyHtml: `
          <form id="item-form">
            <div class="form-group">
              <label class="form-label" for="itm-retailer">Retailer Shop *</label>
              <select class="form-select" id="itm-retailer">
                ${retailers.map((r) => `<option value="${this.esc(r.id)}" ${r.id === chosenRetId ? "selected" : ""}>${this.esc(r.name)}</option>`).join("")}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="itm-name">Item Name *</label>
              <input type="text" class="form-input" id="itm-name" required placeholder="e.g. Small Spoon" value="${this.esc(existing ? existing.name : "")}" />
            </div>
            <div class="form-group">
              <label class="form-label" for="itm-unit">Unit</label>
              <select class="form-select" id="itm-unit">
                ${Store.units.map((u) => `<option value="${this.esc(u)}" ${u === chosenUnit ? "selected" : ""}>${this.esc(u)}</option>`).join("")}
              </select>
            </div>
            <div class="form-group" style="margin-bottom:0">
              <label class="form-label" for="itm-notes">Note (optional)</label>
              <input type="text" class="form-input" id="itm-notes" placeholder="e.g. Steel / Heavy quality" value="${this.esc(existing ? existing.notes : "")}" />
            </div>
          </form>
        `,
        footerHtml: `
          <button type="button" class="btn btn-secondary" data-close-modal="1">Cancel</button>
          <button type="button" class="btn btn-primary" style="flex:1" id="itm-save-btn">${icon("check")} ${existing ? "Save Changes" : "Add Item"}</button>
        `,
        onMount: (root) => {
          const nameInput = root.querySelector("#itm-name");
          setTimeout(() => nameInput.focus(), 60);
          const submit = async () => {
            try {
              const payload = {
                retailerId: root.querySelector("#itm-retailer").value,
                name: root.querySelector("#itm-name").value,
                unit: root.querySelector("#itm-unit").value,
                notes: root.querySelector("#itm-notes").value
              };
              const saved = existing
                ? await Store.updateItem(existing.id, payload)
                : await Store.addItem(payload);
              this.closeModal();
              this.toast(existing ? "Item updated" : `Added "${saved.name}"`, "success");
              this.render();
            } catch (err) {
              this.toast(err.message, "error");
            }
          };
          root.querySelector("#itm-save-btn").addEventListener("click", submit);
          root.querySelector("#item-form").addEventListener("submit", (e) => { e.preventDefault(); submit(); });
        }
      });
    },

    openBulkItemsModal(retailer) {
      const defUnit = Store.state.settings.defaultUnit || "pcs";
      this.openModal({
        title: `Quick Add Items — ${retailer.name}`,
        bodyHtml: `
          <div class="form-group">
            <label class="form-label" for="bulk-names">Enter item names (one per line or comma separated)</label>
            <textarea class="form-textarea" id="bulk-names" rows="4" placeholder="Small Spoon&#10;Big Spoon&#10;Mini Spoon&#10;Steel Plate"></textarea>
          </div>
          <div class="form-group" style="margin-bottom:0">
            <label class="form-label" for="bulk-unit">Unit for these items</label>
            <select class="form-select" id="bulk-unit">
              ${Store.units.map((u) => `<option value="${this.esc(u)}" ${u === defUnit ? "selected" : ""}>${this.esc(u)}</option>`).join("")}
            </select>
          </div>
        `,
        footerHtml: `
          <button type="button" class="btn btn-secondary" data-close-modal="1">Cancel</button>
          <button type="button" class="btn btn-primary" style="flex:1" id="bulk-save-btn">${icon("plus")} Add All Items</button>
        `,
        onMount: (root) => {
          setTimeout(() => root.querySelector("#bulk-names").focus(), 60);
          root.querySelector("#bulk-save-btn").addEventListener("click", async () => {
            try {
              const added = await Store.addMultipleItems(
                retailer.id,
                root.querySelector("#bulk-names").value,
                root.querySelector("#bulk-unit").value
              );
              this.closeModal();
              this.toast(added.length > 0 ? `Added ${added.length} item${added.length === 1 ? "" : "s"}!` : "Items already exist", "success");
              this.render();
            } catch (err) {
              this.toast(err.message, "error");
            }
          });
        }
      });
    },

    openOrderMetaModal(order) {
      this.openModal({
        title: `Edit ${order.orderNumber}`,
        bodyHtml: `
          <div class="form-group">
            <label class="form-label" for="edit-ord-date">Order Date</label>
            <input type="date" class="form-input" id="edit-ord-date" value="${this.esc(order.orderDate)}" />
          </div>
          <div class="form-group" style="margin-bottom:0">
            <label class="form-label" for="edit-ord-note">Order Note</label>
            <textarea class="form-textarea" id="edit-ord-note" placeholder="Optional note...">${this.esc(order.notes || "")}</textarea>
          </div>
        `,
        footerHtml: `
          <button type="button" class="btn btn-secondary" data-close-modal="1">Cancel</button>
          <button type="button" class="btn btn-primary" style="flex:1" id="edit-ord-save">${icon("check")} Save</button>
        `,
        onMount: (root) => {
          root.querySelector("#edit-ord-save").addEventListener("click", async () => {
            await Store.updateOrderMeta(order.id, {
              orderDate: root.querySelector("#edit-ord-date").value,
              notes: root.querySelector("#edit-ord-note").value
            });
            this.closeModal();
            this.toast("Order updated", "success");
            this.render();
          });
        }
      });
    }
  };

  window.App = App;
  document.addEventListener("DOMContentLoaded", () => App.init());
})();
