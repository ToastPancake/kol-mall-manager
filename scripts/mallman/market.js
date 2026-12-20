var k = require("kolmafia");
var DAY = 86400000;

function numeric(x) {
  if (x && typeof x.__decimal__ === "string") x = x.__decimal__;
  return typeof x === "number" || typeof x === "string" ? Number(x) : NaN;
}

// Give each trading day one vote, consistent with store-checker.
function quote(days) {
  var prices = [], volume = 0;
  days.forEach(function (d) {
    if (!d) return;
    var p = numeric(d.price), v = numeric(d.volume);
    if (p > 0 && isFinite(p) && v > 0 && isFinite(v)) {
      prices.push(p);
      volume += v;
    }
  });
  prices.sort(function (a,b) { return a-b; });
  return {price:prices.length >= 3 ? prices[Math.floor((prices.length-1)/2)] : 0,
    volume:volume, at:Date.now()};
}

function load(rows, cache, refresh) {
  var now = Date.now();
  if (refresh || !(now >= cache.mall && now - cache.mall < 60000)) {
    if (!(k.mallPrices("allitems") > 0)) throw Error("Mall refresh failed");
    cache.mall = now;
  }
  var pending = [];
  rows.forEach(function (r) {
    r.mall = k.historicalPrice(r.item);
    r.age = k.historicalAge(r.item);
    var q = cache[r.id];
    if (refresh || !q || typeof q.price !== "number" || typeof q.volume !== "number" ||
        !(now >= q.at && now - q.at < (q.price ? DAY : DAY/24))) pending.push(String(r.id));
  });
  while (pending.length) {
    var ids = pending.splice(0,99);
    var request = ids.indexOf("1") < 0 ? ids.concat("1") : ids;
    var raw = k.visitUrl("https://pricegun.loathers.net/api/" + request.join(",") + "?history=daily", false);
    var records = JSON.parse(String(raw)), found = {};
    if (!Array.isArray(records)) records = [records];
    records.forEach(function (r) {
      if (r && request.indexOf(String(r.itemId)) >= 0 && Array.isArray(r.history))
        found[r.itemId] = quote(r.history);
    });
    if (!Object.keys(found).length) throw Error("No recognizable Pricegun response");
    ids.forEach(function (id) { cache[id] = found[id] || quote([]); });
  }
  rows.forEach(function (r) { r.pg = cache[r.id]; });
}

module.exports = {load:load, quote:quote};
