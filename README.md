# ShopStock — Mobile Shop Stock & Order Manager

A fast, simple, mobile-first website for managing your shop's retailer suppliers, items, purchase orders, PDF sharing, and receiving/pending item tracking.

**Zero build step required!** It deploys cleanly on **Vercel** in under 1 minute and also works offline on your phone via **"Add to Home Screen"**.

---

## Features

- **Retailers** — Add supplier shops like `Ramdev` with optional phone/WhatsApp number, address, and notes.
- **Items Inside Retailer & All Items View** — Add items like `Small Spoon`, `Big Spoon`, `Mini Spoon` (one-by-one or **Quick Add Multiple Items** at once). Browse, search, and filter every item across all retailers in the **Items** tab.
- **Fast New Order List** — Pick a retailer, see all saved items automatically, tap `+`/`-` or type the quantity you need, review, and confirm.
- **Instant PDF Download & Share** — Right after confirming an order:
  - **Share PDF** opens your phone's Share menu so you can send the PDF directly on WhatsApp!
  - **Download Order PDF** saves a clean printable purchase order PDF.
  - **Send List on WhatsApp** opens a pre-filled text order message.
- **Receiving Item Tracker (Partial Deliveries)** — Open any past order (e.g., 1 Jan) and update the **Receiving Item** column:
  - Ordered `3` Small Spoon, received `1`? Enter `1` → automatically calculates **`2` pending**!
  - Records a **Receiving History** log with delivery date and note.
  - Download/Share a **Pending Items PDF** or send a **WhatsApp Reminder** for remaining items.
  - One-tap **Mark All Received** and **Re-Order** buttons.
- **Backup & Restore** — Data is saved safely in your browser (**IndexedDB** with `localStorage` backup). Use **Settings → Backup Data (JSON)** anytime to save a copy or move data to a new phone, plus **Export Orders (CSV)** for Excel/Google Sheets.
- **Works Like a Mobile App (PWA)** — Installable to your phone's home screen with offline caching.

---

## How to Deploy on Vercel (Easiest Way)

No Node.js or build setup is needed!

### Option 1: Via GitHub (Recommended — Auto Updates)
1. Create a new repository on [GitHub](https://github.com/new) (e.g., `shop-stock-manager`).
2. Upload all files from this folder (`index.html`, `styles.css`, `manifest.json`, `sw.js`, `vercel.json`, `icons/`, `js/`).
3. Go to [Vercel](https://vercel.com), sign in, and click **Add New → Project**.
4. Import your GitHub repository.
5. Leave **Framework Preset** as **Other** (no build command needed) and click **Deploy**.
6. Open your live Vercel URL on your phone!

### Option 2: Using Vercel CLI (If Node.js is installed later)
```bash
npm i -g vercel
vercel --prod
```

---

## Install on Your Mobile Phone

- **Android (Chrome):** Open your Vercel link → tap the **⋮ menu** → **Add to Home screen** / **Install app**.
- **iPhone (Safari):** Open your Vercel link → tap the **Share** icon → **Add to Home Screen**.

---

## Project Structure

```text
stock_manager/
├── index.html          # Mobile-first app shell
├── styles.css          # Responsive UI styling
├── js/
│   ├── icons.js        # Inline SVG icons (zero external dependency)
│   ├── store.js        # IndexedDB + localStorage database, Backup/Restore, CSV export
│   ├── pdf.js          # PDF generation (Order, Full Report, Pending Balance) & Share/WhatsApp
│   └── app.js          # All screens, modals, receiving tracker, and navigation
├── icons/
│   └── icon.svg        # App icon for PWA / home screen
├── manifest.json       # Web app manifest
├── sw.js               # Service worker for offline caching
├── vercel.json         # Vercel headers & clean URL config
└── README.md           # This guide
```

---

## Data Note & Future Cloud Database

All retailers, items, and orders are currently stored **locally in your phone's browser** (`IndexedDB` + `localStorage`), so:
- It works instantly with zero login and zero database cost.
- If you want to move data to another phone or clear browser data, first tap **Settings → Backup Data (JSON)** and restore it anytime.
- Later, if you ever want live sync across multiple phones, you only need to connect the `init()` and `persist()` methods inside [`js/store.js`](./js/store.js) to a cloud database like Supabase or Neon Postgres.
