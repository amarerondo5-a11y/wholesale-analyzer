import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import Anthropic from '@anthropic-ai/sdk';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { randomUUID } from 'crypto';

const app = express();
app.use(cors({ origin: process.env.ALLOWED_ORIGIN || '*' }));
app.use(express.json());

// ── Auth middleware ───────────────────────────────────────────────────────────
app.use((req, res, next) => {
  if (req.path === '/health') return next();
  const expected = process.env.ACCESS_CODE;
  if (!expected) return next(); // no code set → open (local dev)
  if (req.headers['x-access-code'] === expected) return next();
  res.status(401).json({ error: 'Invalid access code' });
});

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const DEALS_FILE    = new URL('./deals.json',    import.meta.url).pathname;
const SETTINGS_FILE = new URL('./settings.json', import.meta.url).pathname;

// ── File helpers ──────────────────────────────────────────────────────────────

function loadDeals() {
  if (!existsSync(DEALS_FILE)) return [];
  try { return JSON.parse(readFileSync(DEALS_FILE, 'utf8')); } catch { return []; }
}
function saveDeals(deals) { writeFileSync(DEALS_FILE, JSON.stringify(deals, null, 2)); }

function loadSettings() {
  if (!existsSync(SETTINGS_FILE)) return {};
  try { return JSON.parse(readFileSync(SETTINGS_FILE, 'utf8')); } catch { return {}; }
}
function saveSettings(s) { writeFileSync(SETTINGS_FILE, JSON.stringify(s, null, 2)); }

// ── Fetch with timeout ────────────────────────────────────────────────────────

async function fetchTimeout(url, opts = {}, ms = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

// ── Feature 3: FEMA flood zone ────────────────────────────────────────────────

async function geocodeAddress(address) {
  const url = `https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?address=${encodeURIComponent(address)}&benchmark=2020&format=json`;
  const res = await fetchTimeout(url, {}, 7000);
  const json = await res.json();
  const match = json?.result?.addressMatches?.[0];
  if (!match) return null;
  return { lat: match.coordinates.y, lon: match.coordinates.x };
}

async function femaFloodZone(lat, lon) {
  const url = `https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/28/query` +
    `?geometry=${lon},${lat}&geometryType=esriGeometryPoint&inSR=4326` +
    `&spatialRel=esriSpatialRelIntersects&outFields=FLD_ZONE,ZONE_SUBTYPE` +
    `&returnGeometry=false&f=json`;
  const res = await fetchTimeout(url, {}, 8000);
  const json = await res.json();
  const feat = json?.features?.[0]?.attributes;
  if (!feat) return null;
  return { zone: feat.FLD_ZONE || 'Unknown', subtype: feat.ZONE_SUBTYPE || '' };
}

async function getFloodInfo(address) {
  try {
    const coords = await geocodeAddress(address);
    if (!coords) return { status: 'unavailable', message: 'Could not geocode address — check FEMA maps manually.' };
    const flood = await femaFloodZone(coords.lat, coords.lon);
    if (!flood) return { status: 'unavailable', message: 'Flood zone: could not verify — check FEMA maps manually.' };
    const zone = flood.zone.toUpperCase();
    const isHighRisk = /^(A|AE|AH|AO|AR|A99|V|VE|V1-30)/.test(zone);
    const isModerate = /^(B|X500|0\.2PCT)/.test(zone) || zone === 'X SHADED';
    return {
      status: isHighRisk ? 'high' : isModerate ? 'moderate' : 'low',
      zone: zone + (flood.subtype ? ` (${flood.subtype})` : ''),
      message: isHighRisk
        ? `Zone ${zone} — flood insurance likely required`
        : isModerate
        ? `Zone ${zone} — moderate flood risk`
        : `Zone ${zone} — minimal flood risk`
    };
  } catch {
    return { status: 'unavailable', message: 'Flood zone: could not verify — check FEMA maps manually.' };
  }
}

// ── Feature 4: Regrid parcel data ─────────────────────────────────────────────

async function regridLookup(address) {
  const key = process.env.REGRID_API_KEY;
  if (!key) return null;
  try {
    const url = `https://app.regrid.com/api/v1/parcel/address?query=${encodeURIComponent(address)}&token=${key}&limit=1`;
    const res = await fetchTimeout(url, {}, 8000);
    if (!res.ok) return null;
    const json = await res.json();
    const fields = json?.parcels?.[0]?.properties?.fields;
    if (!fields) return null;
    return {
      owner:          fields.owner        || null,
      ownerMailAddr:  fields.mailadd      || null,
      lotSizeAcres:   fields.gisacre      || fields.ll_gisacre || null,
      lastSalePrice:  fields.saleprice    || null,
      lastSaleDate:   fields.saledatetx   || fields.saledate   || null,
      assessedValue:  fields.taxtotalvalue || fields.assessedval || null,
    };
  } catch {
    return null;
  }
}

// ── Analyze endpoint ──────────────────────────────────────────────────────────

app.post('/analyze', async (req, res) => {
  const { address } = req.body;
  if (!address) return res.status(400).json({ error: 'Address required' });

  const systemPrompt = `You are a professional real estate wholesaler with 15+ years of experience analyzing vacant lots and land deals. When given a property address, use web search to find real comps, tax records, and market data, then provide wholesale due diligence.

Return ONLY a raw JSON object with NO markdown fences, NO preamble. Structure:
{
  "address": "full address as provided",
  "lotSize": "estimated lot size e.g. 0.25 acres",
  "zoning": "zoning classification",
  "taxValue": "estimated county tax assessed value",
  "onlineEstimate": "Zillow/Redfin estimate range if found",
  "marketValueLow": 25000,
  "marketValueHigh": 32000,
  "marketValueNote": "1-2 sentence reasoning from comps",
  "comps": [
    { "address": "123 Nearby St", "size": "0.25 ac", "price": 28000, "source": "Redfin", "type": "sold" },
    { "address": "456 Other Ave", "size": "0.23 ac", "price": 32000, "source": "MLS", "type": "active" }
  ],
  "cashOfferMin": 13000,
  "cashOfferMax": 18000,
  "cashOfferNote": "1 sentence on discount reasoning",
  "endBuyerMin": 22000,
  "endBuyerMax": 26000,
  "endBuyerNote": "1 sentence on builder/investor appeal",
  "assignmentFeeMin": 5000,
  "assignmentFeeMax": 8000,
  "risks": ["Flood zone status", "Utilities at road", "Gopher tortoise", "Title/liens"],
  "finalNote": "1-2 sentence actionable advice specific to this deal"
}

All number fields are plain integers (no $ or commas). Use real market data from web search. Include a maximum of 4 comps. Keep every text field (marketValueNote, cashOfferNote, endBuyerNote, finalNote) to 1-2 sentences maximum. Be concise.`;

  const claudeParams = {
    model: 'claude-sonnet-4-6',
    max_tokens: 4000,
    tools: [{ type: 'web_search_20250305', name: 'web_search' }],
    system: systemPrompt,
    messages: [{ role: 'user', content: `Run wholesale due diligence on this vacant lot: ${address}` }]
  };

  function extractJson(response) {
    const text = response.content.filter(b => b.type === 'text').map(b => b.text).join('');
    const start = text.indexOf('{');
    const end   = text.lastIndexOf('}');
    if (start === -1 || end === -1) throw new Error('No JSON in response');
    return JSON.parse(text.slice(start, end + 1));
  }

  try {
    const [claudeResult, floodResult, parcelResult] = await Promise.allSettled([
      client.messages.create(claudeParams),
      getFloodInfo(address),
      regridLookup(address),
    ]);

    if (claudeResult.status === 'rejected') throw claudeResult.reason;

    let data;
    try {
      data = extractJson(claudeResult.value);
    } catch (parseErr) {
      console.warn('JSON parse failed, retrying Claude call once:', parseErr.message);
      const retry = await client.messages.create(claudeParams);
      data = extractJson(retry);
    }

    const flood  = floodResult.status === 'fulfilled'  ? floodResult.value  : { status: 'unavailable', message: 'Flood zone: could not verify — check FEMA maps manually.' };
    const parcel = parcelResult.status === 'fulfilled' ? parcelResult.value : null;

    const deals = loadDeals();
    const deal = {
      id: randomUUID(),
      ...data,
      flood,
      parcel: parcel || (process.env.REGRID_API_KEY ? null : 'no_key'),
      status: 'New',
      analyzedAt: new Date().toISOString(),
    };
    deals.unshift(deal);
    saveDeals(deals);

    res.json({ success: true, data: deal });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// ── Deal endpoints ────────────────────────────────────────────────────────────

app.get('/deals', (req, res) => res.json(loadDeals()));

app.patch('/deals/:id', (req, res) => {
  const deals = loadDeals();
  const idx = deals.findIndex(d => d.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Deal not found' });
  deals[idx] = { ...deals[idx], ...req.body };
  saveDeals(deals);
  res.json(deals[idx]);
});

app.delete('/deals/:id', (req, res) => {
  const deals = loadDeals();
  const idx = deals.findIndex(d => d.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Deal not found' });
  deals.splice(idx, 1);
  saveDeals(deals);
  res.json({ ok: true });
});

// ── Settings endpoints ────────────────────────────────────────────────────────

app.get('/settings', (req, res) => res.json(loadSettings()));

app.post('/settings', (req, res) => {
  const current = loadSettings();
  const updated = { ...current, ...req.body };
  saveSettings(updated);
  res.json(updated);
});

// ── Health ────────────────────────────────────────────────────────────────────

app.get('/health', (_, res) => res.json({ ok: true }));

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
