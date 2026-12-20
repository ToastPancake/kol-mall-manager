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

// searchmall aggregates purchasable quantities by price. Remove our own
// contribution at our current price, retaining any additional tied stock.
function competitor(output, old, qty, limit) {
  var own = limit > 0 ? Math.min(qty,limit) : qty;
  var best = Infinity;
  String(output).replace(/<br\s*\/?\s*>/gi,"\n").replace(/<[^>]*>/g,"")
    .replace(/&nbsp;|\u00a0/g," ").split(/[\r\n]+/).forEach(function(line) {
      var m = /^\s*([\d,]+)\s*@\s*([\d,]+)\s+meat\s*$/i.exec(line);
      if (!m) return;
      var count = Number(m[1].replace(/,/g,""));
      var price = Number(m[2].replace(/,/g,""));
      if (price === old) count -= own;
      if (count > 0 && price > 0 && price < 999999999) best = Math.min(best,price);
    });
  return isFinite(best) ? best : 0;
}

function search(r, debug) {
  var name = String(k.entityDecode(String(r.item)));
  if (/[;\r\n]/.test(name) || /with limit/i.test(name)) {
    r.problem = "name cannot be searched safely";
    return 0;
  }
  var result = String(k.cliExecuteOutput('searchmall "' + name + '"'));
  var limit = k.shopLimit(r.item);
  var price = competitor(result,r.old,r.qty,limit);
  if (!price && !/@\s*[\d,]+\s+meat/i.test(result))
    r.problem = "searchmall returned no readable prices";
  if (debug && !price) k.print("searchmall " + name + " | " +
    (result.trim().slice(0,300) || "(empty response)"),"gray");
  return price;
}

function load(rows, cache, refresh, debug) {
  var now = Date.now();
  var pending = [];
  rows.forEach(function (r, i) {
    if (i % 25 === 0) k.print("Checking competing stores " + (i+1) + "/" + rows.length);
    r.mall = search(r, debug);
    r.checkedAt = Date.now();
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

module.exports = {load:load, quote:quote, competitor:competitor};
