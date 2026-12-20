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

// Match the store links used by KoLmafia's MallSearchRequest. A bulk
// snapshot cannot tell us which price is ours or identify the cheapest seller.
function competitor(html, id, own) {
  var links = /whichstore=(\d+)&searchitem=(\d+)&searchprice=(\d+)\b/g;
  var best = Infinity, match;
  html = String(html).replace(/&amp;/gi,"&");
  while ((match = links.exec(html))) {
    var seller = Number(match[1]), price = Number(match[3]);
    if (seller > 0 && seller !== Number(own) && Number(match[2]) === id &&
        price > 0 && price < 999999999) best = Math.min(best,price);
  }
  return isFinite(best) ? best : 0;
}

function search(r) {
  var name = k.entityDecode(String(r.item));
  var url = "mall.php?category=allitems&consumable_byme=0&weaponattribute=3" +
    "&wearable_byme=0&nolimits=0&max_price=0&sortresultsby=price&justitems=0" +
    "&x_cheapest=5&pudnuggler=" + k.urlEncode('"' + name + '"');
  return competitor(k.visitUrl(url,false,true),r.id,k.myId());
}

function load(rows, cache, refresh) {
  var now = Date.now();
  var pending = [];
  rows.forEach(function (r, i) {
    if (i % 25 === 0) k.print("Checking competing stores " + (i+1) + "/" + rows.length);
    r.mall = search(r);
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
