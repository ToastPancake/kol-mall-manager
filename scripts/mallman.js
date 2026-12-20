var k = require("kolmafia");
var policy = require("./mallman/pricing.js");
var market = require("./mallman/market.js");
var DAY = 86400000;
var ruleCommands = "exclude include remove floor ceiling fixed margin raiseonly loweronly".split(" ");

function file(key) { return "mallman-" + k.myId() + "-" + key + ".json"; }
function read(key, fallback) {
  var raw = String(k.fileToBuffer(file(key)) || "").trim();
  if (!raw && k.getProperty("mallmanWritten_" + key) !== "true") return fallback;
  if (!raw) throw Error("Missing saved " + key + " file");
  return JSON.parse(raw);
}
function save(key, data) {
  var raw = JSON.stringify(data);
  if (!k.bufferToFile(raw, file(key)) || String(k.fileToBuffer(file(key))).trim() !== raw)
    throw Error("Failed to verify " + file(key));
  k.setProperty("mallmanWritten_" + key, "true");
}
function show(x) { return String(x).replace(/\B(?=(\d{3})+(?!\d))/g, ","); }
function resolve(name) {
  var item = Item.get(/^\d+$/.test(name) ? Number(name) : name);
  if (!item || k.toInt(item) <= 0 || !item.tradeable ||
      (String(item).toLowerCase() !== name.toLowerCase() && String(k.toInt(item)) !== name))
    throw Error("Use an exact tradeable item name or ID: " + name);
  return item;
}
function edit(rules, cmd, args) {
  var valued = ["floor","ceiling","fixed","margin"].indexOf(cmd) >= 0;
  var value = valued ? args.pop() : "";
  var item = resolve(args.join(" ")), id = k.toInt(item), r = rules[id] || {};
  if (cmd === "remove") delete rules[id];
  else {
    if (cmd === "include") delete r.exclude;
    else if (valued) {
      if (!/^-?\d+$/.test(value)) throw Error("Expected an integer after the item name");
      var n = Number(value);
      if (cmd === "margin") {
        if (n < -99 || n > 1000 || r.fixed) throw Error("Margin must be -99 to 1000 and cannot combine with fixed");
      } else if (n < Math.max(100, 2*k.autosellPrice(item)) || n >= policy.max)
        throw Error("Price outside permitted range");
      r[cmd] = n;
      if ((r.floor || 0) > (r.ceiling || policy.max) || (r.fixed &&
          (r.margin !== undefined || r.fixed < (r.floor || 0) || r.fixed > (r.ceiling || policy.max))))
        throw Error("Conflicting rules. Remove the old rules first.");
    } else {
      if (cmd === "raiseonly") delete r.loweronly;
      if (cmd === "loweronly") delete r.raiseonly;
      r[cmd] = true;
    }
    if (Object.keys(r).length) rules[id] = r;
    else delete rules[id];
  }
  save("rules", rules);
  k.print(String(item) + " " + JSON.stringify(rules[id] || {}));
}

function refreshShop() {
  if (k.refreshShop() === false) throw Error("Store refresh failed");
}
function scan(rules, debug) {
  refreshShop();
  var rows = [], excluded = 0, all = Item.all();
  for (var i=0; i<all.length; i++) {
    var it = all[i], qty = k.shopAmount(it);
    if (!(qty > 0)) continue;
    var id = k.toInt(it), old = k.shopPrice(it);
    if ((rules[id] || {}).exclude || old >= policy.max) {
      excluded++;
      if (debug) k.print("Excluded " + it, "gray");
    } else rows.push({id:id, item:it, qty:qty, old:old, min:Math.max(100,2*k.autosellPrice(it))});
  }
  k.print(rows.length + " eligible, " + excluded + " excluded");
  return rows;
}

// Persist intent before submitting a batch. A partial batch can be reversed
// only where the store still matches its recorded target and quantity.
function execute(changes, state, undo) {
  refreshShop();
  changes.forEach(function (c) {
    var it = Item.get(c.id);
    if (k.shopAmount(it) !== c.qty || k.shopPrice(it) !== c.old)
      throw Error("Listing changed during planning: " + it + ". Run again.");
  });
  var run = {at:Date.now(), undo:undo, changes:changes};
  state.log.unshift(run);
  state.log = state.log.slice(0,30);
  if (!undo) {
    state.last = run.at;
    state.restore = changes;
  }
  save("state",state);
  var ok = false;
  try {
    k.batchOpen();
    try {
      changes.forEach(function (c) { k.repriceShop(c.target, Item.get(c.id)); });
    } finally { ok = k.batchClose(); }
  } finally {
    refreshShop();
    var count = 0;
    changes.forEach(function (c) {
      c.verified = k.shopPrice(Item.get(c.id)) === c.target;
      if (c.verified) count++;
      else k.print("Unverified: " + Item.get(c.id), "red");
    });
    if (undo) {
      state.restore = state.restore.filter(function (original) {
        return !changes.some(function (c) { return c.id === original.id && c.verified; });
      });
    }
    save("state",state);
    k.print("Verified " + count + " of " + changes.length + " changes.");
    if (!ok || count !== changes.length) k.print("Check mallman history before retrying.", "red");
  }
}

function restore(state, rules, apply) {
  refreshShop();
  var changes = [];
  (state.restore || []).forEach(function (c) {
    var it = Item.get(c.id);
    if ((rules[c.id] || {}).exclude || c.verified === false ||
        k.shopPrice(it) !== c.target || k.shopAmount(it) !== c.qty) return;
    changes.push({id:c.id, qty:c.qty, old:c.target, target:c.old});
    k.print("Restore " + it + " " + show(c.target) + " -> " + show(c.old));
  });
  if (!changes.length) k.print("No matching listings to restore.");
  else if (apply) execute(changes,state,true);
  else k.print("Preview only. Use mallman undo apply to restore these prices.");
}

var TTL = 15 * 60000;
function settings() { return policy.options(read("settings",{}),[]); }
function current() { return read("preview",null); }
function valid(p) {
  return p && p.schema === 2 && Date.now() >= p.at && Date.now()-p.at < TTL &&
    p.settings === JSON.stringify(settings()) && p.rules === JSON.stringify(read("rules",{}));
}
function requirePreview(p) {
  if (!valid(p)) throw Error("Missing, expired or outdated preview. Run mallman again.");
}
function reviewed(ids, override) {
  var p = current(), selected = {};
  requirePreview(p);
  p.changes.forEach(function (c) {
    if (ids ? ids.indexOf(c.id) >= 0 : !c.rejected) selected[c.id] = c;
  });
  if (!Object.keys(selected).length) throw Error("No changes selected.");
  return plan(override ? ["apply","override"] : ["apply"],read("rules",{}),
    read("state",{log:[]}),policy.options(p.cfg,[]),selected);
}
function plan(args, rules, state, cfg, selected) {
  var live = args.indexOf("apply") >= 0, debug = args.indexOf("debug") >= 0;
  var flagged = args.indexOf("flagged") >= 0, now = Date.now();
  if (live && flagged) throw Error("flagged is preview only");
  if (live && state.last && now-state.last < DAY && args.indexOf("override") < 0)
    throw Error("Already submitted a batch within 24 hours. Use override to rerun.");
  k.print(live ? "LIVE repricing" : "PREVIEW only");
  var rows = scan(rules,debug);
  if (selected) {
    rows = rows.filter(function (r) { return !!selected[r.id]; });
    if (rows.length !== Object.keys(selected).length) throw Error("Store changed. Preview again.");
  }
  if (!rows.length && live) return;
  var cache = read("cache",{});
  market.load(rows,cache,args.indexOf("refresh") >= 0,debug);
  save("cache",cache);
  var warnings = [], changes = [], risk = 0, net = 0, flags = 0, skipped = 0, up = 0;
  var history = read("observations",{});
  var day = Math.floor(now/DAY);
  Object.keys(history).forEach(function (d) { if (+d < day-7) delete history[d]; });
  history[day] = history[day] || {};
  rows.forEach(function (r) {
    var anchor = r.old;
    Object.keys(history).forEach(function (d) {
      var past = history[d][r.id];
      if (past) anchor = Math.max(anchor,past[0]);
    });
    var prior = history[day][r.id];
    history[day][r.id] = [Math.max(r.old,prior ? prior[0] : 0), r.mall, r.pg.price, r.pg.volume];
    r.age = (Date.now() - r.checkedAt) / DAY;
    var result = policy.decide(r,rules[r.id] || {},cfg,anchor);
    var proposal = {id:r.id, qty:r.qty, old:r.old, target:result.target,
      competitor:r.mall, pg:r.pg.price, volume:r.pg.volume};
    var label = String(r.item) + " x" + r.qty + " | " + show(r.old) + " -> " +
      show(result.target || r.mall || "N/A") + " | Rival " + show(r.mall || "N/A") + " | PG " + show(r.pg.price || "N/A") + " vol " + r.pg.volume;
    if (result.status === "flag") {
      flags++;
      if (!result.reviewable) {
        warnings.push({id:r.id, reason:result.reason});
        k.print("BLOCKED " + label + " | " + result.reason,"#a15400");
        return;
      }
      proposal.reason = result.reason;
      proposal.rejected = true;
      if (!selected || !selected[r.id] || selected[r.id].reason !== result.reason) {
        k.print("FLAG " + label + " | " + result.reason,"#a15400");
        if (!live && !flagged) changes.push(proposal);
        return;
      }
      proposal.rejected = false;
      risk += (r.old - result.target) * r.qty;
      net += (result.target - r.old) * r.qty;
      changes.push(proposal);
      k.print("APPROVED " + label + " | " + result.reason,"#a15400");
    } else if (result.status === "skip") {
      skipped++;
      if (debug && !flagged) k.print(label + " | " + result.reason,"gray");
    } else {
      if (result.target > r.old) up++;
      if (!flagged) k.print(label,result.target > r.old ? "#116856" : "#195cbb");
      risk += result.risk;
      net += (result.target-r.old)*r.qty;
      changes.push(proposal);
    }
  });
  save("observations",history);
  k.print(up + " increases, " + (changes.filter(function(c){return !c.reason;}).length-up) + " decreases, " + flags + " flagged, " + skipped + " skipped");
  k.print("Gross reductions " + show(risk) + " | Net listed value change " + show(net) + " Meat");
  if (!live && !flagged) {
    save("preview",{schema:2,at:Date.now(),cfg:cfg,rules:JSON.stringify(rules),
      settings:JSON.stringify(settings()),changes:changes,warnings:warnings});
    k.print("Review for 15 minutes in Mallman or use mallman reject ITEM, then mallman apply reviewed.");
  }
  if (selected && (changes.length !== rows.length || changes.some(function (c) {
    var prior = selected[c.id];
    return prior.old !== c.old || prior.qty !== c.qty || prior.target !== c.target || prior.reason !== c.reason;
  }))) throw Error("Selected listing, price or safety check changed. Preview again.");
  if (risk > cfg.runcap) throw Error("Gross reductions exceed run cap. No prices changed.");
  if (live && changes.length) {
    save("preview",null);
    execute(changes,state,false);
    return changes.filter(function (c) { return c.verified; }).length;
  }
}

function main(input) {
  var raw = String(input || "").trim(), args = raw ? raw.split(/\s+/) : [];
  var cmd = (args[0] || "").toLowerCase();
  if (cmd === "help") {
    k.print("mallman [apply] [debug] [refresh] [override] [flagged] [key=value ...]");
    k.print("mallman reject ITEM | accept ITEM | apply reviewed [override]");
    k.print("mallman rules | settings | set key=value ... | history | undo [apply]");
    k.print("mallman " + ruleCommands.join(" / ") + " ITEM [number]");
    return;
  }
  var rules = read("rules",{});
  if (ruleCommands.indexOf(cmd) >= 0) return edit(rules,cmd,args.slice(1));
  if (cmd === "rules") {
    k.print("Rules: " + Object.keys(rules).length);
    Object.keys(rules).forEach(function (id) { k.print(Item.get(+id) + " " + JSON.stringify(rules[id])); });
    return;
  }
  var settings = read("settings",{});
  if (cmd === "relayapply") {
    var ticket = args[1], mask = args[2] || "";
    if (!ticket || ticket !== k.getProperty("mallmanRelayToken")) throw Error("Page expired.");
    k.setProperty("mallmanRelayToken","");
    var receipt = {ticket:ticket,ok:false,message:"Submission interrupted. Check mallman history."};
    k.setProperty("mallmanReceipt",JSON.stringify(receipt));
    try {
      var preview = current();
      requirePreview(preview);
      var revision = preview.at + "-" + preview.changes.filter(function(c){return c.rejected;})
        .map(function(c){return c.id;}).join("-");
      if (revision !== k.getProperty("mallmanRelayVersion") || (args.length !== 3 &&
          !(args.length === 4 && (args[3] === "override" || args[3] === "save"))) ||
          !/^[01]+$/.test(mask) || mask.length !== preview.changes.length)
        throw Error("Selection or preview changed. Preview again.");
      var ids = preview.changes.filter(function(c,i){return mask.charAt(i)==="1";})
        .map(function(c){return c.id;});
      preview.changes.forEach(function(c,i){ c.rejected = mask.charAt(i) !== "1"; });
      save("preview",preview);
      if (args[3] === "save") {
        receipt.ok = true;
        receipt.message = "Saved " + ids.length + " selections for mallman apply reviewed. Store unchanged.";
        k.setProperty("mallmanReceipt",JSON.stringify(receipt));
        return;
      }
      var verified = reviewed(ids,args[3] === "override");
      receipt.ok = verified === ids.length;
      receipt.message = "Verified " + verified + " of " + ids.length + " selected price changes." +
        (receipt.ok ? "" : " Check mallman history before retrying.");
    } catch (e) { receipt.message = String(e); }
    k.setProperty("mallmanReceipt",JSON.stringify(receipt));
    k.print(receipt.message,receipt.ok ? "green" : "red");
    return;
  }
  if (cmd === "relayset") {
    // The browser carries only numeric options and a single-use page token.
    var token = args[1], previous = policy.options(settings,[]);
    if (!token || token !== k.getProperty("mallmanRelayToken") ||
        JSON.stringify(previous) !== k.getProperty("mallmanRelaySettings"))
      throw Error("Settings or page changed. Reload Mallman.");
    k.setProperty("mallmanRelayToken","");
    var next = policy.options(previous,args.slice(2));
    save("settings",next);
    return;
  }
  if (cmd === "set" || cmd === "settings") {
    var cfg = policy.options(settings,args.slice(1));
    if (cmd === "set") save("settings",cfg);
    k.print(JSON.stringify(cfg));
    return;
  }
  var state = read("state",{log:[]});
  if (cmd === "history") {
    k.print(state.log.length + " recent batches");
    state.log.forEach(function (run) {
      k.print(new Date(run.at).toISOString() + (run.undo ? " undo" : " apply"));
      run.changes.forEach(function (c) {
        k.print(Item.get(c.id) + " " + c.old + " -> " + c.target + (c.verified ? " verified" : " unverified"));
      });
    });
    return;
  }
  if (cmd === "undo") {
    if (args.length > 2 || (args.length === 2 && args[1] !== "apply")) throw Error("Use undo [apply]");
    return restore(state,rules,args.length === 2);
  }
  if (cmd === "reject" || cmd === "accept") {
    var p = current();
    requirePreview(p);
    var it = resolve(args.slice(1).join(" ")), id = k.toInt(it);
    var match = p.changes.filter(function (c) { return c.id === id; })[0];
    if (!match) throw Error("Item is not in the proposed changes.");
    match.rejected = cmd === "reject";
    save("preview",p);
    k.print((match.rejected ? "Rejected " : "Approved ") + it + " for this preview only.");
    return;
  }
  if (args.indexOf("reviewed") >= 0) {
    if (args.indexOf("apply") < 0 || args.some(function (a) {
      return ["reviewed","apply","override"].indexOf(a) < 0;
    })) throw Error("Use mallman apply reviewed [override]");
    return reviewed(null,args.indexOf("override") >= 0);
  }
  var overrides = args.filter(function (a) {
    return ["apply","debug","refresh","override","flagged"].indexOf(a) < 0;
  });
  var config = policy.options(settings,overrides);
  if (args.indexOf("apply") >= 0) {
    var prior = current();
    if (prior && prior.changes.some(function (c) { return c.reason ? !c.rejected : c.rejected; }))
      throw Error("Pending rejections or approvals. Use mallman apply reviewed or start a new preview.");
  } else if (args.indexOf("flagged") < 0) save("preview",null);
  plan(args,rules,state,config);
}
exports.main = main;

exports.settings = settings;
exports.current = current;
exports.valid = valid;
exports.reviewed = reviewed;

exports.guardUntil = function() {
  var last = read("state",{}).last;
  return last && last + DAY > Date.now() ? last + DAY : 0;
};
