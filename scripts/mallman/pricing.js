// Pure policy. All amounts are per copy except stack and run exposure.
var MAX = 999999999;
var defaults = {undercut:1, undercutpct:100, maxdrop:30, discount:25, mingap:1000, minvolume:5,
  stackcap:100000, runcap:500000, minchange:1};

function integer(n) {
  return typeof n === "number" && isFinite(n) && Math.floor(n) === n &&
    n >= 0 && n <= 9007199254740991;
}

function options(base, args) {
  var out = {};
  Object.keys(defaults).forEach(function (key) {
    out[key] = base[key] === undefined ? defaults[key] : base[key];
  });
  args.forEach(function (arg) {
    var m = /^([a-z]+)=(\d+(?:\.\d{1,2})?)$/.exec(arg);
    if (!m || !Object.prototype.hasOwnProperty.call(defaults, m[1]))
      throw Error("Unknown setting: " + arg);
    if (m[1] !== "undercutpct" && m[2].indexOf(".") >= 0)
      throw Error("Expected a whole number for " + m[1]);
    out[m[1]] = Number(m[2]);
  });
  Object.keys(out).forEach(function (key) {
    if (key === "undercutpct") {
      var pct = out[key];
      if (typeof pct !== "number" || !isFinite(pct) || pct < 0 || pct > 100 ||
          Math.round(pct * 100) / 100 !== pct) throw Error("Invalid undercutpct");
      return;
    }
    if (!integer(out[key]) || (["maxdrop","discount"].indexOf(key) >= 0 && out[key] > 100))
      throw Error("Invalid " + key);
  });
  return out;
}

function decide(row, rule, cfg, anchor) {
  var old = row.old, pg = row.pg || {}, target = row.mall;
  function skip(reason) { return {status:"skip", reason:reason}; }
  function flag(reason, reviewable) { return {status:"flag", reason:reason, target:target, reviewable:!!reviewable}; }
  if (rule.exclude || old >= MAX) return skip("excluded");
  if (!integer(old) || old < row.min || !integer(row.qty) || !row.qty ||
      !integer(row.min) || row.min < 100) return flag("invalid listing");
  if (!integer(target) || target < row.min || target >= MAX) return flag(row.problem || "no valid competing listing");
  if (!(row.age >= 0 && row.age <= 5 / 1440)) return flag("competing listing older than five minutes");
  // Work in basis points so decimal percentages round down to whole Meat reliably.
  var relative = Math.floor(target * Math.round(cfg.undercutpct * 100) / 10000);
  target = Math.max(row.min, target - Math.min(cfg.undercut, relative));
  if (rule.fixed !== undefined) target = rule.fixed;
  else if (rule.margin !== undefined) target = Math.round(target * (100 + rule.margin) / 100);
  target = Math.max(row.min, rule.floor || 0, target);
  if (rule.ceiling) target = Math.min(target, rule.ceiling);
  if (!integer(target) || target < row.min || target >= MAX) return flag("invalid target");
  var cut = old - target;
  if (!cut || Math.abs(cut) < cfg.minchange) return skip("unchanged or below minchange");
  if ((cut > 0 && rule.raiseonly) || (cut < 0 && rule.loweronly)) return skip("direction rule");
  if (cut > 0) {
    if (!integer(cut * row.qty)) return flag("invalid stack value");
    if (cut * row.qty > cfg.stackcap) return flag("stack cap",true);
    if (cut >= cfg.mingap && cut * 100 > old * cfg.maxdrop) return flag("maximum drop",true);
    if (anchor > target && anchor - target >= cfg.mingap &&
        (anchor - target) * 100 > anchor * cfg.maxdrop) return flag("seven-day reduction",true);
    if (!(pg.price > 0 && pg.volume > 0)) return flag("no reliable Pricegun history",true);
    if (pg.volume < cfg.minvolume && cut * 100 > old * 10) return flag("low volume, drop over 10%",true);
    if (pg.price - target >= cfg.mingap && (pg.price - target) * 100 > pg.price * cfg.discount)
      return flag("below Pricegun reference",true);
  }
  return {status:"change", target:target, risk:Math.max(0, cut) * row.qty};
}

module.exports = {max:MAX, integer:integer, options:options, decide:decide};
