# Wholesale Land Analyzer

A private tool for wholesale real estate due diligence. Enter any vacant lot address and get comps, market value, cash offer range, and assignment fee in seconds.

---

## What you need before starting

- **Node.js** (v18 or newer) — download at https://nodejs.org
- **An Anthropic API key** — get one at https://console.anthropic.com (pay-as-you-go, ~$0.01–0.03 per analysis)

---

## Setup (takes about 5 minutes)

### Step 1 — Download the project
If you received this as a zip, unzip it. You should have a folder called `wholesale-analyzer` with two subfolders: `backend` and `frontend`.

### Step 2 — Set up the backend

Open your terminal (Mac: search "Terminal", Windows: search "Command Prompt") and run:

```
cd wholesale-analyzer/backend
npm install
```

Then create your environment file:
```
cp .env.example .env
```

Open `.env` in any text editor and replace `your_api_key_here` with your actual Anthropic API key:
```
ANTHROPIC_API_KEY=sk-ant-xxxxxxxxxxxxxxxx
PORT=3001
```

### Step 3 — Start the backend

```
npm start
```

You should see: `Server running on port 3001`

Leave this terminal window open.

### Step 4 — Open the frontend

Open the file `frontend/index.html` directly in your browser (just double-click it).

That's it. Type any vacant lot address and click Analyze.

---

## Usage

1. Make sure the backend is running (`npm start` in the `backend` folder)
2. Open `frontend/index.html` in your browser
3. Enter a vacant lot address (include city and state)
4. Click Analyze — takes 10–20 seconds to pull comps and run numbers
5. Get your deal card: market value, cash offer range, end buyer price, assignment fee, comps, and risks

---

## Cost

Each analysis uses:
- 1 Anthropic API call with web search: ~$0.02–0.05
- No other paid services required

At 50 analyses/month: roughly $1–3/month total.

---

## Running it again later

Every time you want to use the app:
1. Open terminal, `cd wholesale-analyzer/backend`, run `npm start`
2. Open `frontend/index.html` in your browser

---

## Deploying online (optional)

If you want to access it from any device (phone, etc.) instead of just your computer, you can deploy the backend to Railway (https://railway.app) for free:

1. Push the `backend` folder to a GitHub repo
2. Connect it to Railway
3. Add your `ANTHROPIC_API_KEY` as an environment variable in Railway
4. Update the `BACKEND` variable in `frontend/index.html` to your Railway URL
5. Open the HTML file from anywhere or host it on GitHub Pages

---

## Troubleshooting

**"Failed to fetch" error** — Make sure the backend is running (`npm start`) before opening the frontend.

**"Invalid API key"** — Double-check your `.env` file has the correct key with no extra spaces.

**Analysis takes too long** — Normal, web search adds 10–20 seconds. If it times out, try again.
