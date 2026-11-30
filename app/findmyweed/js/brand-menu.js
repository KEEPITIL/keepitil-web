// FIRST-BRAND MENU (scaffolding, KODE/Grok 2026-11-29): a distributor brand's products and images drawn from STATIC site data (data/brand-menus.json), text nodes only.
// VISIBILITY (Muse 16:24 citing Joe): customers see products, images and company info and NEVER prices for this brand. Its wholesale prices show only to a verified
// RETAILER business account, and only after the brand is released. Until then they are dark for everyone, and NO price data is in the public JSON at all:
// clean() keeps only the fields listed in PRODUCT_KEYS/BRAND_KEYS and problems() rejects any price, tier, license or "verified" text, so a price cannot ship by accident.
// Pending state: no rep seat, no claim link, no badge. A product without an image draws a neutral "No photo yet" tile (no img element, no src).
(function (root) {
  var SLUG = /^[a-z0-9][a-z0-9-]{1,39}$/, ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/, IMG = /^[a-z0-9][a-z0-9_-]*\.(?:webp|jpg|png)$/;
  var BRAND_KEYS = ['slug', 'name', 'category', 'about', 'released', 'products'], PRODUCT_KEYS = ['id', 'name', 'category', 'size', 'description', 'image', 'soldOut'];
  var PRICEY = /\$|\bpric|\btier|\bwholesale\b|\bmsrp\b|\bmoq\b|\bper\s+(?:case|unit|gram|ounce|pound)\b|\b\d+(?:\.\d+)?\s*\/\s*(?:g|oz|lb|unit|ea)\b/i;
  var LICENSEY = /licen[sc]e|\bverified\b|\bverify\b|\bDCC\b|\bC\d{1,2}-\d/i;
  var COPY = { pending: 'Not released yet', pendingNote: 'This company is not open on Find My Weed yet. Products and photos are shown for reference.', noPhoto: 'No photo yet', soldOut: 'Sold out', products: 'Products', about: 'About' };
  function str(v, max) { return typeof v === 'string' && v.trim() && v.length <= max && !/[<>]/.test(v) ? v.trim() : ''; }
  function textBad(s) { return PRICEY.test(s) || LICENSEY.test(s); }
  // Public shape: allow-listed keys only, so any extra field in a source file (a price, a tier table, a license) is dropped, never drawn.
  function cleanProduct(p) {
    if (!p || typeof p !== 'object') return null;
    var o = { id: String(p.id || ''), name: str(p.name, 80), category: str(p.category, 40), size: str(p.size, 30), description: str(p.description, 400), image: typeof p.image === 'string' && IMG.test(p.image) ? p.image : '', soldOut: p.soldOut === true };
    return ID.test(o.id) && o.id.length <= 60 && o.name ? o : null;
  }
  function clean(b) {
    if (!b || typeof b !== 'object' || !SLUG.test(String(b.slug || '')) || !str(b.name, 80)) return null;
    var products = (Array.isArray(b.products) ? b.products : []).map(cleanProduct).filter(Boolean);
    return { slug: b.slug, name: str(b.name, 80), category: str(b.category, 40), about: str(b.about, 1200), released: b.released === true, products: products };
  }
  // Source-file problems (the build guard and tests use this): unknown keys, price/tier/license text, bad image names, duplicate ids.
  function problems(b) {
    var p = [], seen = Object.create(null);
    if (!clean(b)) return ['brand'];
    Object.keys(b).forEach(function (k) { if (BRAND_KEYS.indexOf(k) < 0) p.push('brand-key:' + k); });
    [b.name, b.category, b.about].forEach(function (t, i) { if (typeof t === 'string' && textBad(t)) p.push('brand-text' + i); });
    (b.products || []).forEach(function (x, i) {
      if (!cleanProduct(x)) { p.push('product' + i); return; }
      Object.keys(x).forEach(function (k) { if (PRODUCT_KEYS.indexOf(k) < 0) p.push('product' + i + '-key:' + k); });
      ['name', 'category', 'size', 'description'].forEach(function (k) { if (typeof x[k] === 'string' && textBad(x[k])) p.push('product' + i + '-text:' + k); });
      if (x.image != null && x.image !== '' && !IMG.test(String(x.image))) p.push('product' + i + '-image');
      if (seen[x.id]) p.push('product' + i + '-dup'); seen[x.id] = true;
    });
    return p;
  }
  // The ONE gate for wholesale prices: a verified retailer business session AND a released brand. Anything else: dark.
  function canSeePrices(session, brand) { return !!(session && session.business === true && session.retailer === true && brand && brand.released === true); }
  function el(doc, tag, cls, text) { var n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  // render(doc, box, brandEntry, opts): opts.session = { business, retailer }, opts.imageBase = folder of product images, opts.prices = { productId: 'text' } delivered
  // by the signed-in retailer channel (never the public JSON); it is read ONLY when canSeePrices() is true.
  function render(doc, box, entry, opts) {
    opts = opts || {}; var b = clean(entry); if (!b) return null;
    var sec = el(doc, 'section', 'brand-menu'), show = canSeePrices(opts.session, b), base = typeof opts.imageBase === 'string' ? opts.imageBase : 'img/brand-menus/';
    sec.appendChild(el(doc, 'h2', 'brand-menu-h', b.name));
    if (!b.released) { sec.appendChild(el(doc, 'p', 'brand-menu-pending', COPY.pending)); sec.appendChild(el(doc, 'p', 'brand-menu-note', COPY.pendingNote)); }
    if (b.about) sec.appendChild(el(doc, 'p', 'brand-menu-about', b.about));
    sec.appendChild(el(doc, 'h3', 'brand-menu-sub', COPY.products));
    var grid = el(doc, 'ul', 'brand-menu-grid');
    b.products.forEach(function (p) {
      var li = el(doc, 'li', 'brand-menu-card' + (p.soldOut ? ' is-soldout' : '')), pic = el(doc, 'div', 'brand-menu-pic');
      if (p.image) { var im = el(doc, 'img', 'brand-menu-img'); im.setAttribute('src', base + p.image); im.setAttribute('alt', p.name); im.setAttribute('loading', 'lazy'); pic.appendChild(im); }
      else pic.appendChild(el(doc, 'span', 'brand-menu-nophoto', COPY.noPhoto));
      li.appendChild(pic); li.appendChild(el(doc, 'h4', 'brand-menu-name', p.name));
      if (p.size) li.appendChild(el(doc, 'p', 'brand-menu-size', p.size));
      if (p.description) li.appendChild(el(doc, 'p', 'brand-menu-desc', p.description));
      if (p.soldOut) li.appendChild(el(doc, 'p', 'brand-menu-sold', COPY.soldOut));
      var pr = show && opts.prices && typeof opts.prices[p.id] === 'string' ? opts.prices[p.id] : '';
      if (pr) li.appendChild(el(doc, 'p', 'brand-menu-price', pr));
      grid.appendChild(li);
    });
    sec.appendChild(grid); if (box) box.appendChild(sec); return sec;
  }
  function find(data, slug) { return data && Array.isArray(data.brands) ? data.brands.filter(function (x) { return x && x.slug === slug; }).map(clean).filter(Boolean)[0] || null : null; }
  var api = { clean: clean, problems: problems, canSeePrices: canSeePrices, render: render, find: find, COPY: COPY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FMW_BRAND_MENU = api;
})(typeof window !== 'undefined' ? window : globalThis);
