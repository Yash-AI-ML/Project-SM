# 🏪 Sundaram Shop - Inventory & Price Tracker

A clean, modern, and high-performance web application built specifically for physical retail and wholesale shops to:
1. **Track all items purchased for the shop** (Item Name, Purchase Price/Cost, Purchase Date, Selling Price/MRP, Quantity, Unit, Supplier, and Document / Bill Name).
2. **Search which product was sold at which rate** with a dedicated **Product Rate Memory & Intelligence Hub**.
3. **Search any Document / Bill Name anytime** across all purchases and sales to inspect itemized breakdowns and totals.
4. **Export Clean PDF Reports & Invoices** with a single click (Purchases Register, Sales & Sold Rates Register, Individual Bill Receipts, and Product Price Analysis).

---

## 🚀 How to Run the Website

### Option 1: Double-Click Launcher (Easiest for the Shop Owner)
Simply double-click **`Start-Shop.bat`** in this folder!
It will automatically launch the server and open your browser at `http://localhost:5000`.

### Option 2: Terminal / Command Prompt
```bash
# In c:\Sundaram shop
npm start
```
Then open `http://localhost:5000` in your web browser.

### Option 3: Development Mode (with Live Hot-Reload)
```bash
npm run dev
```

---

## 📋 Features Overview

### 1. 📦 Purchases & Stock Entry
- Record each purchased product with:
  - **Item Name** (with smart autocomplete)
  - **Document / Bill Name** (e.g. `BILL-OCT-4412`, `SUP-INV-89`)
  - **Supplier Name**
  - **Purchase Date**
  - **Quantity & Unit** (Pcs, Kg, Box, Packet, Meter, etc.)
  - **Purchase Price (Cost Price)**
  - **Proposed Selling Price (MRP)**
  - **Live Margin % calculation** as you type
- Real-time search by Item Name, Bill Name, Supplier, or Date range.
- **Export to PDF**: Generates a professional formatted inventory register with totals, cost breakdown, and margins.

### 2. 🧾 Sales & Rate Tracker
- Record customer sales:
  - Select item (automatically retrieves the latest purchase rate and suggested selling rate)
  - Enter **Document / Memo No.** (e.g. `CASH-MEMO-101`)
  - Enter **Customer Name / Phone**
  - Enter **Actual Sold Rate** (the negotiated rate you sold it for)
  - Real-time **Net Profit calculation**
- **Export to PDF**: Generates a complete sales register showing dates, customers, documents, rates, and profits.

### 3. 🔍 Product Rate Memory ("Which product was sold at which rate?")
- Dedicated tab designed specifically for this requirement.
- Type any product name (or click quick suggestion chips):
  - Shows **Lowest Sold Rate**, **Average Sold Rate**, and **Highest Sold Rate**.
  - Shows **Latest Buy Rate (Cost)** from purchase bills.
  - Lists every customer who bought that item, the exact date, the bill document number, and the exact rate charged.
  - One-click **Export Rate Analysis to PDF**.

### 4. 📁 Document & Bill Explorer ("Search document names anytime")
- Search any invoice, bill, or cash memo name anytime (e.g. `BILL-OCT-4412`, `SUP-INV`, `CASH-MEMO-101`).
- Displays document type (Purchase Bill vs Sales Memo), party name, date, item count, and total amount.
- Click to view complete itemized breakdown and click **"Download Bill PDF"** to generate a printable formal invoice.

### 5. ⚙️ Shop Profile & Data Safety
- Customize Shop Name (default: *Sundaram Shop*), Owner, Phone, Address, and Currency Symbol (₹).
- **Download Full JSON Backup** anytime to keep records safe on a USB drive or cloud.
- Buttons to **Load Realistic Demo Data** (for testing) or **Clear All Records** (to start fresh).

---

## 🛠️ Technology Stack
- **Frontend**: React 18, Tailwind CSS, Lucide Icons, Vite
- **PDF Engine**: jsPDF & jsPDF-Autotable
- **Backend**: Node.js v24 + Express
- **Database**: Zero-configuration, zero-dependency SQLite (`node:sqlite`), stores everything safely in `shop_inventory.db`
