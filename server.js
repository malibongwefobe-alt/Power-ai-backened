/**
 * POWER AI — Backend Server v1.0
 * Bold Hill (Pty) Ltd
 *
 * Secure API proxy between POWER AI app and:
 *   → Shopify Admin API
 *   → Printify API
 *
 * Deploy FREE on render.com → New Web Service → paste GitHub repo
 */

const express = require("express");
const cors    = require("cors");
const axios   = require("axios");
require("dotenv").config();

const app  = express();
const PORT = process.env.PORT || 3000;

app.use(cors({ origin: "*" }));
app.use(express.json({ limit: "5mb" }));

// ── Helpers ──────────────────────────────────────────────────────────────────

const shopifyBase    = d => `https://${d}/admin/api/2024-01`;
const shopifyHeaders = t => ({ "X-Shopify-Access-Token": t, "Content-Type": "application/json" });
const printifyHdrs   = t => ({ Authorization: `Bearer ${t}`,  "Content-Type": "application/json" });
const PRINTIFY       = "https://api.printify.com/v1";

// ── Health ───────────────────────────────────────────────────────────────────

app.get("/health", (_req, res) =>
  res.json({ status:"live", app:"POWER AI", by:"Bold Hill", time:new Date().toISOString() })
);

// ════════════════════════════════════════════════════════════════════════════
//  SHOPIFY
// ════════════════════════════════════════════════════════════════════════════

// Store info
app.get("/api/shopify/shop", async (req, res) => {
  const { domain, token } = req.headers;
  try {
    const r = await axios.get(`${shopifyBase(domain)}/shop.json`, { headers: shopifyHeaders(token) });
    res.json({ success:true, shop:r.data.shop });
  } catch(e) { res.status(e.response?.status||500).json({ error: e.response?.data||e.message }); }
});

// List products
app.get("/api/shopify/products", async (req, res) => {
  const { domain, token } = req.headers;
  try {
    const r = await axios.get(`${shopifyBase(domain)}/products.json?limit=50`, { headers: shopifyHeaders(token) });
    res.json(r.data);
  } catch(e) { res.status(e.response?.status||500).json({ error: e.response?.data||e.message }); }
});

// Create product
app.post("/api/shopify/products", async (req, res) => {
  const { domain, token } = req.headers;
  const { title, description, price, category, vendor, tags, variants, images } = req.body;
  const payload = {
    product: {
      title,
      body_html:    description || "",
      vendor:       vendor || "POWER AI Store",
      product_type: category || "",
      tags:         tags || "",
      variants: variants?.length
        ? variants.map(v => ({ title:v.name, price:String(v.price ?? price), sku:v.sku||"" }))
        : [{ price: String(price||0), requires_shipping:true }],
      images: images?.map(src=>({ src })) || []
    }
  };
  try {
    const r = await axios.post(`${shopifyBase(domain)}/products.json`, payload, { headers: shopifyHeaders(token) });
    res.json({ success:true, product:r.data.product });
  } catch(e) { res.status(e.response?.status||500).json({ error: e.response?.data||e.message }); }
});

// Update product
app.put("/api/shopify/products/:id", async (req, res) => {
  const { domain, token } = req.headers;
  try {
    const r = await axios.put(`${shopifyBase(domain)}/products/${req.params.id}.json`,
      { product:req.body }, { headers:shopifyHeaders(token) });
    res.json({ success:true, product:r.data.product });
  } catch(e) { res.status(e.response?.status||500).json({ error: e.response?.data||e.message }); }
});

// Delete product
app.delete("/api/shopify/products/:id", async (req, res) => {
  const { domain, token } = req.headers;
  try {
    await axios.delete(`${shopifyBase(domain)}/products/${req.params.id}.json`, { headers:shopifyHeaders(token) });
    res.json({ success:true, deleted_id:req.params.id });
  } catch(e) { res.status(e.response?.status||500).json({ error: e.response?.data||e.message }); }
});

// Create page
app.post("/api/shopify/pages", async (req, res) => {
  const { domain, token } = req.headers;
  const { title, body_html } = req.body;
  try {
    const r = await axios.post(`${shopifyBase(domain)}/pages.json`,
      { page:{ title, body_html, published:true } }, { headers:shopifyHeaders(token) });
    res.json({ success:true, page:r.data.page });
  } catch(e) { res.status(e.response?.status||500).json({ error: e.response?.data||e.message }); }
});

// List pages
app.get("/api/shopify/pages", async (req, res) => {
  const { domain, token } = req.headers;
  try {
    const r = await axios.get(`${shopifyBase(domain)}/pages.json`, { headers:shopifyHeaders(token) });
    res.json(r.data);
  } catch(e) { res.status(e.response?.status||500).json({ error: e.response?.data||e.message }); }
});

// Orders + analytics
app.get("/api/shopify/orders", async (req, res) => {
  const { domain, token } = req.headers;
  const period = req.query.period || "month";
  const from   = new Date();
  if      (period==="today") from.setHours(0,0,0,0);
  else if (period==="week")  from.setDate(from.getDate()-7);
  else if (period==="month") from.setMonth(from.getMonth()-1);
  else if (period==="year")  from.setFullYear(from.getFullYear()-1);
  try {
    const r = await axios.get(
      `${shopifyBase(domain)}/orders.json?status=any&limit=250&created_at_min=${from.toISOString()}`,
      { headers:shopifyHeaders(token) }
    );
    const orders   = r.data.orders || [];
    const revenue  = orders.reduce((s,o)=>s+parseFloat(o.total_price||0),0);
    const avgOrder = orders.length ? (revenue/orders.length).toFixed(2) : 0;
    const topItems = {};
    orders.forEach(o=>o.line_items?.forEach(li=>{ topItems[li.title]=(topItems[li.title]||0)+li.quantity; }));
    const topProduct = Object.entries(topItems).sort((a,b)=>b[1]-a[1])[0]?.[0]||"—";
    res.json({ success:true, period, total_orders:orders.length, total_revenue:revenue.toFixed(2), avg_order_value:avgOrder, top_product:topProduct, orders:orders.slice(0,10) });
  } catch(e) { res.status(e.response?.status||500).json({ error: e.response?.data||e.message }); }
});

// Collections
app.post("/api/shopify/collections", async (req, res) => {
  const { domain, token } = req.headers;
  const { title, description } = req.body;
  try {
    const r = await axios.post(`${shopifyBase(domain)}/custom_collections.json`,
      { custom_collection:{ title, body_html:description||"", published:true } },
      { headers:shopifyHeaders(token) });
    res.json({ success:true, collection:r.data.custom_collection });
  } catch(e) { res.status(e.response?.status||500).json({ error: e.response?.data||e.message }); }
});

// Themes
app.get("/api/shopify/themes", async (req, res) => {
  const { domain, token } = req.headers;
  try {
    const r = await axios.get(`${shopifyBase(domain)}/themes.json`, { headers:shopifyHeaders(token) });
    res.json({ success:true, themes:r.data.themes });
  } catch(e) { res.status(e.response?.status||500).json({ error: e.response?.data||e.message }); }
});

// ════════════════════════════════════════════════════════════════════════════
//  PRINTIFY
// ════════════════════════════════════════════════════════════════════════════

// Shops
app.get("/api/printify/shops", async (req, res) => {
  const token = req.headers["x-printify-token"];
  try {
    const r = await axios.get(`${PRINTIFY}/shops.json`, { headers:printifyHdrs(token) });
    res.json({ success:true, shops:r.data });
  } catch(e) { res.status(e.response?.status||500).json({ error: e.response?.data||e.message }); }
});

// Blueprints catalog
app.get("/api/printify/blueprints", async (req, res) => {
  const token = req.headers["x-printify-token"];
  try {
    const r = await axios.get(`${PRINTIFY}/catalog/blueprints.json`, { headers:printifyHdrs(token) });
    res.json({ success:true, blueprints:r.data });
  } catch(e) { res.status(e.response?.status||500).json({ error: e.response?.data||e.message }); }
});

// Create Printify product (smart defaults: Gildan Softstyle Tee)
app.post("/api/printify/products", async (req, res) => {
  const token = req.headers["x-printify-token"];
  const { shop_id, title, description, blueprint_id=12, print_provider_id=99, retail_price=34900, design_url, variant_ids } = req.body;
  if (!shop_id) return res.status(400).json({ error:"Missing shop_id" });

  const defaultVariants = [
    { id:17390, price:retail_price, is_enabled:true },
    { id:17391, price:retail_price, is_enabled:true },
    { id:17392, price:retail_price, is_enabled:true },
    { id:17393, price:retail_price, is_enabled:true },
    { id:17394, price:retail_price, is_enabled:true },
    { id:17395, price:retail_price, is_enabled:true },
    { id:17396, price:retail_price, is_enabled:true },
  ];
  const usedVariants = variant_ids || defaultVariants;
  const printUrl     = design_url  || "https://images.printify.com/mockup/5/1/unisex-softstyle-t-shirt.jpg";

  const payload = {
    title,
    description: description||"",
    blueprint_id,
    print_provider_id,
    variants: usedVariants,
    print_areas:[{
      variant_ids: usedVariants.map(v=>v.id),
      placeholders:[{ position:"front", images:[{ id:"placeholder", x:0.5, y:0.5, scale:1, angle:0, src:printUrl }] }]
    }]
  };
  try {
    const r = await axios.post(`${PRINTIFY}/shops/${shop_id}/products.json`, payload, { headers:printifyHdrs(token) });
    res.json({ success:true, product:r.data });
  } catch(e) { res.status(e.response?.status||500).json({ error: e.response?.data||e.message }); }
});

// List Printify products
app.get("/api/printify/products", async (req, res) => {
  const token   = req.headers["x-printify-token"];
  const { shop_id } = req.query;
  try {
    const r = await axios.get(`${PRINTIFY}/shops/${shop_id}/products.json`, { headers:printifyHdrs(token) });
    res.json({ success:true, data:r.data });
  } catch(e) { res.status(e.response?.status||500).json({ error: e.response?.data||e.message }); }
});

// Publish Printify product to Shopify
app.post("/api/printify/publish", async (req, res) => {
  const token = req.headers["x-printify-token"];
  const { shop_id, product_id } = req.body;
  if (!shop_id||!product_id) return res.status(400).json({ error:"Missing shop_id or product_id" });
  try {
    const r = await axios.post(`${PRINTIFY}/shops/${shop_id}/products/${product_id}/publish.json`,
      { title:true, description:true, images:true, variants:true, tags:true, keyFeatures:true, shipping_template:true },
      { headers:printifyHdrs(token) });
    res.json({ success:true, result:r.data });
  } catch(e) { res.status(e.response?.status||500).json({ error: e.response?.data||e.message }); }
});

// Printify orders
app.get("/api/printify/orders", async (req, res) => {
  const token   = req.headers["x-printify-token"];
  const { shop_id } = req.query;
  try {
    const r = await axios.get(`${PRINTIFY}/shops/${shop_id}/orders.json`, { headers:printifyHdrs(token) });
    res.json({ success:true, data:r.data });
  } catch(e) { res.status(e.response?.status||500).json({ error: e.response?.data||e.message }); }
});

// ── Start ─────────────────────────────────────────────────────────────────────

app.listen(PORT, () => console.log(`⚡ POWER AI Backend live on port ${PORT}`));
