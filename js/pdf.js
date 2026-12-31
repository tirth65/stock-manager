/*
 * PDF Export, Mobile File Share & WhatsApp Helper
 * Uses jsPDF + jsPDF-AutoTable (loaded via CDN and cached offline by sw.js).
 * Includes a clean print-dialog fallback if opened completely offline before first load.
 */
(function () {
  function formatDateDisplay(iso) {
    if (!iso) return "-";
    const parts = String(iso).split("-");
    if (parts.length !== 3) return iso;
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const m = parseInt(parts[1], 10) - 1;
    const d = parseInt(parts[2], 10);
    return `${d} ${months[m] || parts[1]} ${parts[0]}`;
  }

  function formatQty(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return "0";
    return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
  }

  function sanitizeFilename(name) {
    return String(name || "order").trim().replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
  }

  function statusLabel(status) {
    if (status === "completed") return "COMPLETED";
    if (status === "partial") return "PARTIAL";
    return "PENDING";
  }

  function hasJsPDF() {
    return Boolean(window.jspdf && window.jspdf.jsPDF);
  }

  /**
   * Builds a jsPDF document.
   * mode: "order" (clean purchase list to send supplier)
   *     | "report" (full order + receiving + pending columns + delivery log)
   *     | "pending" (only items still pending!)
   */
  function buildOrderDoc(order, retailer, settings, mode = "order") {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 38;
    const teal = [15, 118, 110];
    const slate = [15, 23, 42];
    const muted = [100, 116, 139];
    const amber = [180, 83, 9];
    const lightBg = [241, 245, 249];

    // Top accent bar
    doc.setFillColor(...teal);
    doc.rect(0, 0, pageW, 10, "F");

    // Shop header (Left)
    let y = 42;
    doc.setTextColor(...slate);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(20);
    doc.text(String(settings.shopName || "My Shop"), margin, y);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(...muted);
    if (settings.shopPhone) {
      y += 15;
      doc.text(`Phone: ${settings.shopPhone}`, margin, y);
    }
    if (settings.shopAddress) {
      y += 13;
      const addrLines = doc.splitTextToSize(settings.shopAddress, 250);
      doc.text(addrLines, margin, y);
      y += (addrLines.length - 1) * 12;
    }

    // Document badge (Right)
    const titles = {
      order: "PURCHASE ORDER",
      report: "ORDER & RECEIVING REPORT",
      pending: "PENDING ITEMS BALANCE"
    };
    const title = titles[mode] || titles.order;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(mode === "order" ? 16 : 13);
    doc.setTextColor(...(mode === "pending" ? amber : teal));
    doc.text(title, pageW - margin, 42, { align: "right" });

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(...slate);
    doc.text(`Order #: ${order.orderNumber}`, pageW - margin, 60, { align: "right" });
    doc.text(`Order Date: ${formatDateDisplay(order.orderDate)}`, pageW - margin, 74, { align: "right" });
    if (mode !== "order") {
      doc.setFont("helvetica", "bold");
      doc.setTextColor(...(order.status === "completed" ? [5, 150, 105] : order.status === "partial" ? amber : muted));
      doc.text(`Status: ${statusLabel(order.status)}`, pageW - margin, 88, { align: "right" });
    }

    // Retailer info card
    const boxY = Math.max(y + 22, 102);
    doc.setFillColor(...lightBg);
    doc.roundedRect(margin, boxY, pageW - margin * 2, 54, 6, 6, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...muted);
    doc.text("TO RETAILER / SUPPLIER", margin + 14, boxY + 17);

    doc.setFontSize(13);
    doc.setTextColor(...slate);
    doc.text(String(order.retailerName || (retailer && retailer.name) || "Retailer"), margin + 14, boxY + 35);

    const retMeta = [];
    if (retailer && retailer.phone) retMeta.push(`Ph: ${retailer.phone}`);
    if (retailer && retailer.address) retMeta.push(retailer.address);
    if (retMeta.length) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(...muted);
      doc.text(retMeta.join("  |  "), margin + 14, boxY + 48);
    }

    // Prepare table rows
    const rawItems = Array.isArray(order.items) ? order.items : [];
    const items = mode === "pending"
      ? rawItems.filter((it) => Number(it.orderedQty) - Number(it.receivedQty) > 0)
      : rawItems;

    let totalOrdered = 0;
    let totalReceived = 0;
    let totalPending = 0;

    let head;
    let body;
    if (mode === "order") {
      head = [["#", "Item Name", "Order Qty", "Unit"]];
      body = items.map((it, idx) => {
        const o = Number(it.orderedQty) || 0;
        totalOrdered += o;
        return [String(idx + 1), it.itemName, formatQty(o), it.unit || "pcs"];
      });
    } else {
      head = [["#", "Item Name", "Unit", "Ordered", "Received", "Pending"]];
      body = items.map((it, idx) => {
        const o = Number(it.orderedQty) || 0;
        const r = Number(it.receivedQty) || 0;
        const p = Math.max(0, Math.round((o - r) * 100) / 100);
        const extra = r > o ? ` (+${formatQty(r - o)})` : "";
        totalOrdered += o;
        totalReceived += r;
        totalPending += p;
        return [String(idx + 1), it.itemName, it.unit || "pcs", formatQty(o), formatQty(r) + extra, p > 0 ? formatQty(p) : "Done"];
      });
    }

    const colStyles = mode === "order"
      ? {
          0: { cellWidth: 36, halign: "center" },
          1: { cellWidth: "auto" },
          2: { cellWidth: 92, halign: "right", fontStyle: "bold" },
          3: { cellWidth: 78, halign: "center" }
        }
      : {
          0: { cellWidth: 32, halign: "center" },
          1: { cellWidth: "auto" },
          2: { cellWidth: 58, halign: "center" },
          3: { cellWidth: 66, halign: "right" },
          4: { cellWidth: 72, halign: "right" },
          5: { cellWidth: 68, halign: "right", fontStyle: "bold" }
        };

    doc.autoTable({
      startY: boxY + 68,
      head,
      body,
      theme: "grid",
      margin: { left: margin, right: margin },
      styles: {
        font: "helvetica",
        fontSize: 10,
        cellPadding: 8,
        textColor: slate,
        lineColor: [226, 232, 240],
        lineWidth: 0.6
      },
      headStyles: {
        fillColor: mode === "pending" ? amber : teal,
        textColor: [255, 255, 255],
        fontStyle: "bold",
        fontSize: 9.5
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252]
      },
      columnStyles: colStyles,
      didParseCell(data) {
        if (mode !== "order" && data.section === "body" && data.column.index === 5) {
          const val = String(data.cell.raw || "");
          data.cell.styles.textColor = val === "Done" ? [5, 150, 105] : amber;
        }
      }
    });

    let afterY = doc.lastAutoTable.finalY + 14;

    // Totals summary bar
    doc.setFillColor(...lightBg);
    doc.roundedRect(margin, afterY, pageW - margin * 2, 34, 5, 5, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(...slate);
    if (mode === "order") {
      doc.text(`Total Items: ${items.length}`, margin + 14, afterY + 21);
      doc.text(`Total Quantity: ${formatQty(totalOrdered)}`, pageW - margin - 14, afterY + 21, { align: "right" });
    } else {
      doc.text(`Items: ${items.length}`, margin + 14, afterY + 21);
      doc.text(
        `Ordered: ${formatQty(totalOrdered)}   |   Received: ${formatQty(totalReceived)}   |   Pending: ${formatQty(totalPending)}`,
        pageW - margin - 14,
        afterY + 21,
        { align: "right" }
      );
    }
    afterY += 50;

    // Notes
    if (order.notes) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.setTextColor(...slate);
      doc.text("Notes:", margin, afterY);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(...muted);
      const nLines = doc.splitTextToSize(order.notes, pageW - margin * 2);
      doc.text(nLines, margin, afterY + 14);
      afterY += 20 + nLines.length * 12;
    }

    // Delivery log (for full report)
    if (mode === "report" && Array.isArray(order.receivingLogs) && order.receivingLogs.length > 0) {
      if (afterY > pageH - 120) {
        doc.addPage();
        afterY = 44;
      }
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.setTextColor(...teal);
      doc.text("Receiving History", margin, afterY);
      afterY += 8;

      const logRows = order.receivingLogs.slice(0, 12).map((log) => {
        const summary = (log.changes || [])
          .map((c) => `${c.itemName}: ${c.delta >= 0 ? "+" : ""}${formatQty(c.delta)} (total ${formatQty(c.newQty)})`)
          .join(", ");
        return [formatDateDisplay(log.date), summary || "-", log.note || "-"];
      });

      doc.autoTable({
        startY: afterY,
        head: [["Date", "Items Updated", "Note"]],
        body: logRows,
        theme: "striped",
        margin: { left: margin, right: margin },
        styles: { fontSize: 8.5, cellPadding: 5.5, textColor: slate },
        headStyles: { fillColor: [71, 85, 105], textColor: [255, 255, 255], fontSize: 8.5 }
      });
      afterY = doc.lastAutoTable.finalY + 16;
    }

    // Helpful footer note on order & pending PDFs
    if (mode === "order") {
      doc.setFont("helvetica", "italic");
      doc.setFontSize(9);
      doc.setTextColor(...muted);
      doc.text("Please confirm availability and dispatch the above items. Thank you!", margin, Math.min(afterY + 8, pageH - 54));
    } else if (mode === "pending") {
      doc.setFont("helvetica", "italic");
      doc.setFontSize(9);
      doc.setTextColor(...amber);
      doc.text(`Reminder: The items listed above are still pending from Order #${order.orderNumber} (${formatDateDisplay(order.orderDate)}).`, margin, Math.min(afterY + 8, pageH - 54));
    }

    // Page footer
    const pages = doc.getNumberOfPages();
    for (let p = 1; p <= pages; p++) {
      doc.setPage(p);
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, pageH - 36, pageW - margin, pageH - 36);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(...muted);
      doc.text(`Generated by ${settings.shopName || "ShopStock"} on ${formatDateDisplay(window.Store.todayISO())}`, margin, pageH - 22);
      doc.text(`Page ${p} of ${pages}`, pageW - margin, pageH - 22, { align: "right" });
    }

    const suffix = mode === "pending" ? "_PENDING" : mode === "report" ? "_REPORT" : "";
    const fileName = `${sanitizeFilename(order.orderNumber)}_${sanitizeFilename(order.retailerName)}${suffix}.pdf`;
    return { doc, fileName };
  }

  function buildWhatsAppText(order, settings, mode = "order") {
    const items = Array.isArray(order.items) ? order.items : [];
    const lines = [];
    const shop = settings.shopName || "My Shop";
    if (mode === "pending") {
      const pendingItems = items.filter((it) => Number(it.orderedQty) - Number(it.receivedQty) > 0);
      lines.push(`*Pending Items Reminder*`);
      lines.push(`From: ${shop}`);
      lines.push(`To: ${order.retailerName}`);
      lines.push(`Order: ${order.orderNumber} (${formatDateDisplay(order.orderDate)})`);
      lines.push(`--------------------`);
      pendingItems.forEach((it, i) => {
        const o = Number(it.orderedQty) || 0;
        const r = Number(it.receivedQty) || 0;
        const p = Math.max(0, Math.round((o - r) * 100) / 100);
        lines.push(`${i + 1}. *${it.itemName}* — Pending: *${formatQty(p)} ${it.unit}* (Ord ${formatQty(o)}, Rec ${formatQty(r)})`);
      });
      lines.push(`--------------------`);
      lines.push(`Please send the remaining items. Thank you!`);
    } else {
      lines.push(`*Purchase Order — ${shop}*`);
      lines.push(`To: ${order.retailerName}`);
      lines.push(`Order #: ${order.orderNumber}`);
      lines.push(`Date: ${formatDateDisplay(order.orderDate)}`);
      lines.push(`--------------------`);
      items.forEach((it, i) => {
        lines.push(`${i + 1}. ${it.itemName} — *${formatQty(it.orderedQty)} ${it.unit}*`);
      });
      lines.push(`--------------------`);
      if (order.notes) lines.push(`Note: ${order.notes}`);
      lines.push(`Please confirm and send. Thank you!`);
    }
    return lines.join("\n");
  }

  function openWhatsApp(order, retailer, settings, mode = "order") {
    const text = buildWhatsAppText(order, settings, mode);
    let digits = retailer && retailer.phone ? String(retailer.phone).replace(/[^\d]/g, "") : "";
    // Auto-add +91 country code if user typed a 10-digit Indian number (or 0-prefixed 11-digit number)
    if (digits.length === 10) {
      digits = `91${digits}`;
    } else if (digits.length === 11 && digits.startsWith("0")) {
      digits = `91${digits.slice(1)}`;
    }
    const url = digits
      ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  // Fallback printable HTML window (used if user is offline on very first visit and jsPDF CDN couldn't load)
  function printFallback(order, retailer, settings, mode = "order") {
    const items = (order.items || []).filter((it) =>
      mode === "pending" ? Number(it.orderedQty) - Number(it.receivedQty) > 0 : true
    );
    const rowsHtml = items.map((it, i) => {
      const o = Number(it.orderedQty) || 0;
      const r = Number(it.receivedQty) || 0;
      const p = Math.max(0, Math.round((o - r) * 100) / 100);
      if (mode === "order") {
        return `<tr><td>${i + 1}</td><td>${it.itemName}</td><td style="text-align:right;font-weight:700">${formatQty(o)}</td><td>${it.unit}</td></tr>`;
      }
      return `<tr><td>${i + 1}</td><td>${it.itemName}</td><td>${it.unit}</td><td style="text-align:right">${formatQty(o)}</td><td style="text-align:right">${formatQty(r)}</td><td style="text-align:right;font-weight:700">${p > 0 ? formatQty(p) : "Done"}</td></tr>`;
    }).join("");

    const win = window.open("", "_blank");
    if (!win) {
      window.print();
      return;
    }
    win.document.write(`<!doctype html><html><head><title>${order.orderNumber} - ${order.retailerName}</title>
      <style>
        body { font-family: system-ui, sans-serif; padding: 28px; color: #0f172a; }
        h1 { margin: 0 0 4px; font-size: 22px; color: #0f766e; }
        .meta { color: #475569; margin-bottom: 18px; font-size: 13px; }
        table { width: 100%; border-collapse: collapse; margin-top: 12px; }
        th, td { border: 1px solid #cbd5e1; padding: 9px 10px; text-align: left; font-size: 13px; }
        th { background: #0f766e; color: white; }
        @media print { button { display: none; } }
      </style></head><body>
      <h1>${settings.shopName || "My Shop"}</h1>
      <div class="meta"><strong>${order.orderNumber}</strong> · Date: ${formatDateDisplay(order.orderDate)} · Retailer: <strong>${order.retailerName}</strong> ${retailer && retailer.phone ? `(${retailer.phone})` : ""}</div>
      <table><thead><tr>${mode === "order" ? "<th>#</th><th>Item</th><th style='text-align:right'>Qty</th><th>Unit</th>" : "<th>#</th><th>Item</th><th>Unit</th><th style='text-align:right'>Ordered</th><th style='text-align:right'>Received</th><th style='text-align:right'>Pending</th>"}</tr></thead><tbody>${rowsHtml}</tbody></table>
      ${order.notes ? `<p style="margin-top:16px;font-size:13px;"><strong>Note:</strong> ${order.notes}</p>` : ""}
      <p style="margin-top:24px"><button onclick="window.print()" style="padding:10px 18px;background:#0f766e;color:white;border:none;border-radius:8px;font-size:14px;cursor:pointer">Print / Save as PDF</button></p>
      </body></html>`);
    win.document.close();
  }

  function buildHistoryDoc(orders, settings, periodLabel = "Last 1 Year", retailerLabel = "All Retailers") {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 36;
    const teal = [15, 118, 110];
    const slate = [15, 23, 42];
    const muted = [100, 116, 139];
    const amber = [180, 83, 9];
    const lightBg = [241, 245, 249];

    // Accent bar
    doc.setFillColor(...teal);
    doc.rect(0, 0, pageW, 10, "F");

    let y = 40;
    doc.setTextColor(...slate);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(19);
    doc.text(String(settings.shopName || "My Shop"), margin, y);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(...muted);
    if (settings.shopPhone) {
      y += 14;
      doc.text(`Phone: ${settings.shopPhone}`, margin, y);
    }

    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(...teal);
    doc.text("ORDER HISTORY REPORT", pageW - margin, 40, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(...slate);
    doc.text(`Period: ${periodLabel}`, pageW - margin, 57, { align: "right" });
    doc.text(`Retailer: ${retailerLabel}`, pageW - margin, 71, { align: "right" });

    // Totals summary bar
    const summary = window.Store.summarizeOrders(orders);
    const boxY = Math.max(y + 18, 88);
    doc.setFillColor(...lightBg);
    doc.roundedRect(margin, boxY, pageW - margin * 2, 36, 6, 6, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(...slate);
    doc.text(`Orders: ${summary.orderCount} (${summary.completedOrders} Completed, ${summary.openOrders} Open)`, margin + 12, boxY + 22);
    doc.text(
      `Ord: ${formatQty(summary.orderedQty)}  |  Rec: ${formatQty(summary.receivedQty)}  |  Pending: ${formatQty(summary.pendingQty)}`,
      pageW - margin - 12,
      boxY + 22,
      { align: "right" }
    );

    // Flat itemized history table
    const body = [];
    (orders || []).forEach((o) => {
      const items = Array.isArray(o.items) ? o.items : [];
      if (items.length === 0) {
        body.push([formatDateDisplay(o.orderDate), o.orderNumber, o.retailerName, "-", "0", "0", "0", statusLabel(o.status)]);
        return;
      }
      items.forEach((it, idx) => {
        const ord = Number(it.orderedQty) || 0;
        const rec = Number(it.receivedQty) || 0;
        const pend = Math.max(0, Math.round((ord - rec) * 100) / 100);
        body.push([
          idx === 0 ? formatDateDisplay(o.orderDate) : "",
          idx === 0 ? o.orderNumber : "",
          idx === 0 ? o.retailerName : "",
          `${it.itemName} (${it.unit || "pcs"})`,
          formatQty(ord),
          formatQty(rec),
          pend > 0 ? formatQty(pend) : "Done",
          idx === 0 ? statusLabel(o.status) : ""
        ]);
      });
    });

    doc.autoTable({
      startY: boxY + 48,
      head: [["Date", "Order #", "Retailer", "Item", "Ord", "Rec", "Pend", "Status"]],
      body,
      theme: "grid",
      margin: { left: margin, right: margin },
      styles: {
        font: "helvetica",
        fontSize: 8.3,
        cellPadding: 5,
        textColor: slate,
        lineColor: [226, 232, 240],
        lineWidth: 0.5
      },
      headStyles: {
        fillColor: teal,
        textColor: [255, 255, 255],
        fontStyle: "bold",
        fontSize: 8.3
      },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: {
        0: { cellWidth: 62 },
        1: { cellWidth: 56 },
        2: { cellWidth: 74 },
        3: { cellWidth: "auto" },
        4: { cellWidth: 38, halign: "right" },
        5: { cellWidth: 38, halign: "right" },
        6: { cellWidth: 42, halign: "right", fontStyle: "bold" },
        7: { cellWidth: 58, halign: "center" }
      },
      didParseCell(data) {
        if (data.section === "body" && data.column.index === 6) {
          const val = String(data.cell.raw || "");
          data.cell.styles.textColor = val === "Done" ? [5, 150, 105] : amber;
        }
      }
    });

    const pages = doc.getNumberOfPages();
    for (let p = 1; p <= pages; p++) {
      doc.setPage(p);
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, pageH - 32, pageW - margin, pageH - 32);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(...muted);
      doc.text(`${settings.shopName || "ShopStock"} · History (${periodLabel}) · Generated ${formatDateDisplay(window.Store.todayISO())}`, margin, pageH - 18);
      doc.text(`Page ${p} of ${pages}`, pageW - margin, pageH - 18, { align: "right" });
    }

    const fileName = `${sanitizeFilename(settings.shopName || "ShopStock")}_History_${sanitizeFilename(periodLabel)}_${window.Store.todayISO()}.pdf`;
    return { doc, fileName };
  }

  function buildAnalyticsDoc(rows, meta, settings, periodLabel = "Last 1 Year", retailerLabel = "All Retailers") {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 34;
    const teal = [15, 118, 110];
    const slate = [15, 23, 42];
    const muted = [100, 116, 139];
    const green = [5, 150, 105];
    const amber = [180, 83, 9];
    const lightBg = [241, 245, 249];

    doc.setFillColor(...teal);
    doc.rect(0, 0, pageW, 10, "F");

    let y = 38;
    doc.setTextColor(...slate);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(18);
    doc.text(String(settings.shopName || "My Shop"), margin, y);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.setTextColor(...teal);
    doc.text("ITEM USAGE & ANALYSIS REPORT", pageW - margin, y, { align: "right" });

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(...muted);
    y += 15;
    doc.text(`Duration: ${periodLabel}  |  Retailer: ${retailerLabel}`, margin, y);
    doc.text(`Compare: ${meta.prevLabel} vs ${meta.currLabel} (±${meta.tolerancePct}% steady band)`, pageW - margin, y, { align: "right" });

    const steadyCount = rows.filter((r) => r.trend === "steady").length;
    const upCount = rows.filter((r) => r.trend === "up").length;
    const downCount = rows.filter((r) => r.trend === "down").length;

    const boxY = y + 14;
    doc.setFillColor(...lightBg);
    doc.roundedRect(margin, boxY, pageW - margin * 2, 34, 6, 6, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(...slate);
    doc.text(`Items Analyzed: ${rows.length}`, margin + 12, boxY + 21);
    doc.text(
      `Almost Same: ${steadyCount}   |   Increased: ${upCount}   |   Decreased: ${downCount}`,
      pageW - margin - 12,
      boxY + 21,
      { align: "right" }
    );

    const trendText = (r) => {
      if (r.trend === "steady") return `Same (${r.similarityScore}%)`;
      if (r.trend === "up") return `Up +${r.changePct}%`;
      if (r.trend === "down") return `Down ${r.changePct}%`;
      if (r.trend === "new") return "New";
      if (r.trend === "stopped") return "Stopped";
      return "-";
    };

    const body = rows.map((r) => [
      r.itemName,
      r.retailerName,
      `${r.orderCount}x`,
      `${formatQty(r.totalOrderedQty)} ${r.unit}`,
      formatQty(r.prevQty),
      formatQty(r.currQty),
      r.similarityScore === null ? "-" : `${r.similarityScore}%`,
      trendText(r)
    ]);

    doc.autoTable({
      startY: boxY + 46,
      head: [["Item", "Retailer", "Times", "Total Qty", meta.prevLabel, meta.currLabel, "Match", "Trend"]],
      body,
      theme: "grid",
      margin: { left: margin, right: margin },
      styles: {
        font: "helvetica",
        fontSize: 8.2,
        cellPadding: 5,
        textColor: slate,
        lineColor: [226, 232, 240],
        lineWidth: 0.5
      },
      headStyles: {
        fillColor: teal,
        textColor: [255, 255, 255],
        fontStyle: "bold",
        fontSize: 8.2
      },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: {
        0: { cellWidth: "auto" },
        1: { cellWidth: 70 },
        2: { cellWidth: 38, halign: "center", fontStyle: "bold" },
        3: { cellWidth: 66, halign: "right" },
        4: { cellWidth: 48, halign: "right" },
        5: { cellWidth: 48, halign: "right" },
        6: { cellWidth: 42, halign: "center" },
        7: { cellWidth: 68, halign: "center", fontStyle: "bold" }
      },
      didParseCell(data) {
        if (data.section === "body" && data.column.index === 7) {
          const val = String(data.cell.raw || "");
          if (val.startsWith("Same")) data.cell.styles.textColor = green;
          else if (val.startsWith("Up")) data.cell.styles.textColor = teal;
          else if (val.startsWith("Down") || val === "Stopped") data.cell.styles.textColor = amber;
        }
      }
    });

    const pages = doc.getNumberOfPages();
    for (let p = 1; p <= pages; p++) {
      doc.setPage(p);
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, pageH - 32, pageW - margin, pageH - 32);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.8);
      doc.setTextColor(...muted);
      doc.text(`Similarity = 1 - |Curr - Prev| / max(Curr, Prev). Steady = within ±${meta.tolerancePct}% difference.`, margin, pageH - 18);
      doc.text(`Page ${p} of ${pages}`, pageW - margin, pageH - 18, { align: "right" });
    }

    const fileName = `${sanitizeFilename(settings.shopName || "ShopStock")}_Item_Analysis_${window.Store.todayISO()}.pdf`;
    return { doc, fileName };
  }

  window.PDFHelper = {
    formatDateDisplay,
    formatQty,

    downloadOrderPDF(order, retailer, settings, mode = "order") {
      if (!hasJsPDF()) {
        printFallback(order, retailer, settings, mode);
        return { ok: false, fallback: "print" };
      }
      const { doc, fileName } = buildOrderDoc(order, retailer, settings, mode);
      doc.save(fileName);
      return { ok: true, fileName };
    },

    async shareOrderPDF(order, retailer, settings, mode = "order") {
      if (!hasJsPDF()) {
        printFallback(order, retailer, settings, mode);
        return { ok: false, fallback: "print" };
      }
      const { doc, fileName } = buildOrderDoc(order, retailer, settings, mode);
      const blob = doc.output("blob");
      const file = new File([blob], fileName, { type: "application/pdf" });

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            title: `${order.orderNumber} — ${order.retailerName}`,
            text: buildWhatsAppText(order, settings, mode),
            files: [file]
          });
          return { ok: true, method: "native-share", fileName };
        } catch (err) {
          if (err && err.name === "AbortError") {
            return { ok: false, cancelled: true };
          }
          // Fall through to download
        }
      }

      // Graceful fallback for desktop / browsers without file share API
      doc.save(fileName);
      return { ok: true, method: "downloaded-fallback", fileName };
    },

    downloadHistoryPDF(orders, settings, periodLabel = "Last 1 Year", retailerLabel = "All Retailers") {
      if (!hasJsPDF()) {
        window.print();
        return { ok: false, fallback: "print" };
      }
      const { doc, fileName } = buildHistoryDoc(orders, settings, periodLabel, retailerLabel);
      doc.save(fileName);
      return { ok: true, fileName };
    },

    async shareHistoryPDF(orders, settings, periodLabel = "Last 1 Year", retailerLabel = "All Retailers") {
      if (!hasJsPDF()) {
        window.print();
        return { ok: false, fallback: "print" };
      }
      const { doc, fileName } = buildHistoryDoc(orders, settings, periodLabel, retailerLabel);
      const blob = doc.output("blob");
      const file = new File([blob], fileName, { type: "application/pdf" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            title: `Order History — ${periodLabel}`,
            text: `${settings.shopName || "My Shop"} order history (${periodLabel} · ${retailerLabel})`,
            files: [file]
          });
          return { ok: true, method: "native-share", fileName };
        } catch (err) {
          if (err && err.name === "AbortError") return { ok: false, cancelled: true };
        }
      }
      doc.save(fileName);
      return { ok: true, method: "downloaded-fallback", fileName };
    },

    downloadAnalyticsPDF(rows, meta, settings, periodLabel = "Last 1 Year", retailerLabel = "All Retailers") {
      if (!hasJsPDF()) {
        window.print();
        return { ok: false, fallback: "print" };
      }
      const { doc, fileName } = buildAnalyticsDoc(rows, meta, settings, periodLabel, retailerLabel);
      doc.save(fileName);
      return { ok: true, fileName };
    },

    async shareAnalyticsPDF(rows, meta, settings, periodLabel = "Last 1 Year", retailerLabel = "All Retailers") {
      if (!hasJsPDF()) {
        window.print();
        return { ok: false, fallback: "print" };
      }
      const { doc, fileName } = buildAnalyticsDoc(rows, meta, settings, periodLabel, retailerLabel);
      const blob = doc.output("blob");
      const file = new File([blob], fileName, { type: "application/pdf" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            title: `Item Usage Analysis — ${periodLabel}`,
            text: `${settings.shopName || "My Shop"} item usage & month comparison (${meta.prevLabel} vs ${meta.currLabel})`,
            files: [file]
          });
          return { ok: true, method: "native-share", fileName };
        } catch (err) {
          if (err && err.name === "AbortError") return { ok: false, cancelled: true };
        }
      }
      doc.save(fileName);
      return { ok: true, method: "downloaded-fallback", fileName };
    },

    openWhatsApp
  };
})();
