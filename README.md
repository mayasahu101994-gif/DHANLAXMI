# Dhanlaxmi Smart Hisab AI — CSC & Sewa Kendra Ledger (Full Source & PWA)

Complete, production-ready source code for **Dhanlaxmi Smart Hisab AI** — bilingual Hindi + English shop accounting, 3-Bucket Tally Dr./Cr. ledger, AI Handwritten/PDF Register Scanner, Khatabook View-Only Vault, UPI & Scanner App Hub, Customer KYC Search & Vault, Universal Swipe/Convert Type, and Night Closing Hisab.

---

## 1. Run Locally (PC / Laptop)

Requirements: **Node.js 20+** (or Node 22 LTS).

```bash
# 1. Install all dependencies
npm install

# 2. (Optional) Create .env file from .env.example and add your Gemini API Key
#    Or set the API Key anytime inside the app via "🔑 Set API Key"
cp .env.example .env

# 3. Start full-stack dev server (Frontend + Express /api routes on Port 3000)
npm run dev
```

Open **http://localhost:3000** in Chrome or Edge.

---

## 2. Production Build & Deploy as Website

### Option A: Render / Railway / VPS / Node Server (Full-Stack with `/api/*`)
```bash
npm install
npm run build
NODE_ENV=production PORT=3000 npm start
```
Set environment variable `GEMINI_API_KEY` in your hosting dashboard (or configure it inside the app via `🔑 Set API Key`).

### Option B: Vercel / Static Hosting
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- Note: For AI extraction (`/api/gemini/*`) and MacroDroid SMS webhook (`/api/sms-webhook`), deploy the Express backend (`server.ts`) on a Node host (Render/Railway/Fly.io/Cloud Run) or attach serverless routes. All Supabase accounting, 3-Bucket ledger, KYC Vault, Khatabook Vault, Swipe/Convert, and Night Closing run directly against Supabase (`SHOP_ID: "DHANLAXMI-SHOP"`).

---

## 3. Install as Standalone Android App & Windows Desktop App (PWA)

This build includes a full Web App Manifest, Workbox Service Worker, and 192px/512px/maskable/Apple icons:

1. **Android (Chrome):**
   - Open your hosted HTTPS URL in Google Chrome.
   - Tap **Install App** in the top header (or Chrome Menu `⋮` → **Install app / Add to Home screen**).
   - To generate a Play Store / direct `.apk` file: upload your hosted HTTPS URL to **https://www.pwabuilder.com/** and click **Package for Stores → Android**.
2. **Windows 10/11 (Chrome or Microsoft Edge):**
   - Open your hosted HTTPS URL in Chrome or Edge.
   - Click **Install App** in the top header (or the install icon in the address bar) to run Dhanlaxmi Smart Hisab AI as a standalone Windows app with its own taskbar icon and window.
3. **iPhone / iPad (Safari):**
   - Tap **Share** → **Add to Home Screen**.

---

## 4. Database & Backup Files Included

- **Supabase Shop ID:** `DHANLAXMI-SHOP` (`src/lib/supabase.ts`)
- **Master Prompt Specification:** `public/dhanlaxmi-master-prompt.txt`
- **Full Prompt + Code Text Bundle:** `public/dhanlaxmi-full-code-bundle.txt`
