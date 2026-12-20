var k = require("kolmafia");
var app = require("../scripts/mallman.js");
var fields = {
  undercut:["Absolute undercut","Meat","Use the smaller of this amount and the percentage amount."],
  undercutpct:["Relative undercut","%","Share of the lowest rival price, rounded down to whole Meat. Zero matches the rival."],
  maxdrop:["Maximum price cut","%","Compared with your current price and recent high."],
  discount:["Below Pricegun","%","Largest allowed discount from the sales reference."],
  mingap:["Minimum gap","Meat","Smaller gaps bypass the two percentage checks above."],
  minvolume:["Low sales volume","units","Below this volume, cuts are limited to 10%."],
  stackcap:["Per stack","Meat","Maximum reduction across all copies of one item."],
  runcap:["Per run","Meat","Total cuts allowed, before any increases."],
  minchange:["Minimum change","Meat","Ignore smaller changes per copy."]
};
function esc(x) {
  return String(x).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
    .replace(/"/g,"&quot;").replace(/'/g,"&#39;");
}
function num(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g,","); }
function version(p) {
  return p ? p.at + "-" + p.changes.filter(function(c){return c.rejected;})
    .map(function(c){return c.id;}).join("-") : "none";
}
function act(f) {
  if (!f.action) return "";
  var key = "mallmanRelayToken", expected = k.getProperty(key);
  if (!expected || f.token !== expected) throw Error("Page expired. Reload Mallman.");
  if (f.action === "save") {
    var args = Object.keys(fields).map(function (name) {
      if (!/^\d+(?:\.\d{1,2})?$/.test(f[name])) throw Error("Invalid value for " + name);
      return name + "=" + f[name];
    });
    app.main("relayset " + expected + " " + args.join(" "));
    return "Settings saved and verified.";
  }
  k.setProperty(key,"");
  if (f.action !== "apply") throw Error("Unknown action.");
  var p = app.current();
  if (!app.valid(p) || f.version !== version(p)) throw Error("Preview changed or expired. Review it again.");
  var ids = p.changes.filter(function(c){return f["pick"+c.id] === "yes";})
    .map(function(c){return c.id;});
  var count = app.reviewed(ids,f.override === "yes");
  if (count !== ids.length) throw Error("Verified " + count + " of " + ids.length + ". Check mallman history.");
  return "Verified " + count + " price changes. Unchecked items were left alone.";
}
var css = [
  "*{box-sizing:border-box}body{margin:0;background:#f3f5f8;color:#17273b;font:15px/1.5 system-ui,sans-serif}",
  "main{max-width:1060px;margin:auto;padding:28px 18px}h1,h2,p{margin:0}h1{font-size:30px;letter-spacing:-1px}h2{font-size:19px}",
  "section{background:white;border:1px solid #d8e0e8;border-radius:12px;margin:18px 0;padding:20px}p,small{color:#53657a}small{display:block;font-size:13px}",
  ".bar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(225px,1fr));gap:20px;margin:20px 0}",
  "button{font:inherit;font-weight:600;cursor:pointer;background:#145e57;color:white;border:0;border-radius:7px;padding:9px 16px}button:disabled{opacity:.5;cursor:default}",
  "input[type=number]{width:100%;border:1px solid #b8c5d3;padding:8px;border-radius:6px;font:inherit;margin:5px 0}input[type=checkbox]{accent-color:#145e57;width:17px;height:17px}",
  ".scroll{overflow:auto;max-height:55vh;margin:16px 0}table{border-collapse:collapse;width:100%;white-space:nowrap;font-variant-numeric:tabular-nums}td,th{text-align:right;padding:9px;border-bottom:1px solid #e2e8ef}th{position:sticky;top:0;background:#edf2f7}td:nth-child(2),th:nth-child(2){text-align:left}",
  ".up{color:#116856}.down{color:#195cbb}.flag{color:#a15400;font-weight:600;white-space:normal;min-width:125px}.note,.error{background:#d9f3e9;padding:12px;margin-top:14px;border-radius:7px}.error{background:#ffe4df;color:#8a2618}details{margin-top:14px}summary{cursor:pointer}a{color:#145e57}"
].join("");
function main() {
  var msg, error = false;
  try { msg = act(k.formFields()); } catch (e) { error = true; msg = String(e); }
  var cfg = app.settings(), p = app.current();
  var token = String(Date.now()) + "-" + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  k.setProperty("mallmanRelayVersion",version(p));
  k.setProperty("mallmanRelayToken",token);
  k.setProperty("mallmanRelaySettings",JSON.stringify(cfg));
  function hidden(name,value) { return '<input type="hidden" name="'+name+'" value="'+esc(value)+'">'; }
  // KoLmafia serves raw JavaScript unless every relay request carries relay=true.
  function form(action) {
    return '<form id="selection" method="post" action="relay_Mallman.js?relay=true">'+hidden("relay","true")+hidden("action",action)+hidden("token",token);
  }
  var h = ['<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Mallman</title><style>'+css+'</style></head><body><main>',
    '<div class="bar"><h1>Mallman</h1><a href="#settings">Pricing settings</a></div>',
    '<p>Store repricing &middot; '+esc(k.myName())+'</p>'];
  if (msg) h.push('<div role="status" class="'+(error?'error':'note')+'">'+esc(msg)+'</div>');
  h.push('<section><div class="bar"><h2>Review changes</h2>'+'<button type="button" id="preview" data-pwd="'+esc(k.myHash())+'" data-at="'+(p?p.at:0)+'">New preview</button></div><p id="progress" role="status"></p>');
  if (!app.valid(p)) h.push('<p>'+(p?'Preview expired or settings changed.':'No active preview.')+' Create a preview here or run mallman in the gCLI.</p>');
  else {
    h.push('<p>Expires '+new Date(p.at+900000).toISOString().slice(11,19)+' UTC. Uncheck items to skip them once. Check flagged rows individually to override their warnings. The run cap still applies.</p>');
    if (p.changes.length) {
      h.push(form("apply")+hidden("version",version(p))+'<div class="scroll"><table><thead><tr><th><input type="checkbox" aria-label="Select all unflagged changes" id="all"></th><th>Item</th><th>Qty</th><th>Current</th><th>Lowest rival</th><th>Proposed</th><th>Pricegun</th><th>Volume</th><th>Review</th></tr></thead><tbody>');
      p.changes.forEach(function(c){
        var name = esc(Item.get(c.id));
        h.push('<tr><td><input type="checkbox" class="pick" data-flag="'+(c.reason?'yes':'no')+'" name="pick'+c.id+'" value="yes" aria-label="'+name+'" data-cut="'+Math.max(0,c.old-c.target)*c.qty+'" '+(c.rejected?'':'checked')+'></td><td>'+name+'</td><td>'+num(c.qty)+'</td><td>'+num(c.old)+'</td><td>'+num(c.competitor)+'</td><td class="'+(c.old>c.target?'down':'up')+'"><b>'+num(c.target)+'</b></td><td>'+num(c.pg||"—")+'</td><td>'+num(c.volume)+'</td><td class="flag">'+esc(c.reason||"")+'</td></tr>');
      });
      h.push('</tbody></table></div>');
      var until = app.guardUntil();
      if (until) h.push('<p class="note">Another live batch is guarded until '+new Date(until).toISOString().slice(0,16).replace("T"," ")+' UTC. <label><input id="override" name="override" value="yes" type="checkbox"> Override the 24-hour guard for this batch only</label></p>');
      h.push('<p>Save selection shares these checkboxes with the gCLI without changing prices.</p><div class="bar"><button id="share" type="button">Save selection</button><span id="summary"></span><button id="apply" type="button" disabled>Apply selected</button></div></form>',
        '<script>(function(){var boxes=Array.from(document.querySelectorAll(".pick")),all=document.getElementById("all"),cap='+p.cfg.runcap+';',
        'var safe=boxes.filter(b=>b.dataset.flag!=="yes");all.disabled=!safe.length;var guard=document.getElementById("override");if(guard)guard.onchange=update;function update(){var chosen=boxes.filter(b=>b.checked),n=chosen.length,cut=chosen.reduce((t,b)=>t+Number(b.dataset.cut),0);all.checked=safe.length>0&&safe.every(b=>b.checked);all.indeterminate=safe.some(b=>b.checked)&&!all.checked;',
        'document.getElementById("summary").textContent=n+" selected · "+cut.toLocaleString()+" Meat in cuts / "+cap.toLocaleString()+" allowed";document.getElementById("apply").disabled=!n||cut>cap||!!(guard&&!guard.checked);}',
        'all.onchange=function(){safe.forEach(b=>b.checked=all.checked);update()};boxes.forEach(b=>b.onchange=update);update()})();</script>');
    } else h.push("<p>No eligible price changes.</p>");
    if (p.warnings.length) {
      h.push('<details><summary>'+p.warnings.length+' blocked items without a valid target</summary>');
      p.warnings.forEach(function(w){h.push('<p>'+esc(Item.get(w.id))+' &mdash; '+esc(w.reason)+'</p>');});
      h.push('</details>');
    }
  }
  h.push('</section><section id="settings"><h2>Pricing settings</h2><p>Saved per character. Changes require a new preview.</p>'+'<form id="preferences" method="post" action="relay_Mallman.js?relay=true" autocomplete="off" data-token="'+esc(token)+'" data-saved="'+esc(JSON.stringify(cfg))+'">'+hidden("relay","true")+hidden("action","save")+hidden("token",token)+'<div class="grid">');
  Object.keys(fields).forEach(function(key){
    var a=fields[key];
    h.push('<label><b>'+a[0]+'</b> ('+a[1]+')<input type="number" required min="0" step="'+(key==="undercutpct"?"0.01":"1")+'" '+(a[1]==="%"?'max="100" ':'')+'name="'+key+'" value="'+cfg[key]+'"><small>'+a[2]+'</small></label>');
  });
  h.push('</div><button id="save" type="submit">Save settings</button><p id="save-status" role="status"></p></form></section></main>');
  // Run network work in the ordinary CLI runtime. Nested relay requests
  // must never become the page returned to the user.
  h.push(
    '<script id="preview-script">(function(){var btn=document.getElementById("preview"),status=document.getElementById("progress");',
    'var key="mallmanPreviousPreview",last=sessionStorage.getItem(key);sessionStorage.removeItem(key);',
    'if(last!==null){status.textContent=btn.dataset.at==="0"||btn.dataset.at===last?"No new preview saved. Check the gCLI for errors.":"Preview updated. Store prices are unchanged.";}',
    'btn.onclick=async function(){var enabled=Array.from(document.querySelectorAll("button:enabled"));enabled.forEach(b=>b.disabled=true);status.textContent="Checking competing stores… Follow progress in the gCLI.";',
    'try{var response=await fetch("/KoLmafia/submitCommand",{method:"POST",body:new URLSearchParams({cmd:"call mallman.js",pwd:btn.dataset.pwd})});',
    'if(!response.ok)throw Error("HTTP "+response.status);await response.text();sessionStorage.setItem(key,btn.dataset.at);location.replace("relay_Mallman.js?relay=true");}',
    'catch(e){status.textContent="Preview failed. Reload Mallman and check the gCLI. "+e;enabled.forEach(b=>b.disabled=false);}}})();</script>');
  h.push(
    "<script id=\"settings-script\">(function(){",
    "  var form=document.getElementById(\"preferences\"), button=document.getElementById(\"save\");",
    "  var status=document.getElementById(\"save-status\"), saved=JSON.parse(form.dataset.saved);",
    "  var names=Object.keys(saved), key=\"mallmanSettingsCheck\";",
    "  var pending=sessionStorage.getItem(key);",
    "  if(pending!==null){",
    "    sessionStorage.removeItem(key);",
    "    var wanted=JSON.parse(pending);",
    "    var ok=names.every(function(name){return wanted[name]===saved[name];});",
    "    status.className=ok?\"note\":\"error\";",
    "    status.textContent=ok?\"Settings saved and verified.\":\"Settings did not match. Review the current values and check the gCLI for errors.\";",
    "  }",
    "  form.onsubmit=async function(event){",
    "    event.preventDefault();",
    "    if(button.disabled)return;",
    "    button.disabled=true;",
    "    status.className=\"\";",
    "    status.textContent=\"Saving settings\u2026\";",
    "    try{",
    "      var values={},token=form.dataset.token;",
    "      if(!/^[0-9]+-[a-z0-9]+$/.test(token))throw Error(\"Invalid page token.\");",
    "      var args=names.map(function(name){",
    "        var raw=form.elements[name].value;",
    "        if(!/^[a-z]+$/.test(name)||!/^\\d+(?:\\.\\d{1,2})?$/.test(raw))throw Error(\"Invalid value for \"+name);",
    "        values[name]=Number(raw);",
    "        return name+\"=\"+raw;",
    "      });",
    "      var body=new URLSearchParams({cmd:\"call mallman.js relayset \"+token+\" \"+args.join(\" \"),pwd:document.getElementById(\"preview\").dataset.pwd});",
    "      var response=await fetch(\"/KoLmafia/submitCommand\",{method:\"POST\",body:body});",
    "      if(!response.ok)throw Error(\"HTTP \"+response.status);",
    "      await response.text();",
    "      sessionStorage.setItem(key,JSON.stringify(values));",
    "      location.replace(\"relay_Mallman.js?relay=true&check=\"+Date.now()+\"#settings\");",
    "    }catch(e){",
    "      status.className=\"error\";",
    "      status.textContent=\"Could not verify settings. Reload Mallman and check the gCLI. \"+e;",
    "      button.disabled=false;",
    "    }",
    "  };",
    "  button.disabled=false;",
    "})();</script>");
  h.splice(3,0,'<p role="status" id="apply-status" data-receipt="'+esc(k.getProperty("mallmanReceipt") || "{}")+'"></p>');
  h.push(
    "<script id=\"apply-script\">(function(){",
    "  var key=\"mallmanApplyTicket\",ticket=sessionStorage.getItem(key);",
    "  var status=document.getElementById(\"apply-status\");",
    "  if(ticket){",
    "    sessionStorage.removeItem(key);",
    "    var result=JSON.parse(status.dataset.receipt);",
    "    status.className=result.ticket===ticket&&result.ok?\"note\":\"error\";",
    "    status.textContent=result.ticket===ticket?result.message:\"No matching confirmation. Check mallman history before retrying.\";",
    "  }",
    "  var form=document.getElementById(\"selection\");",
    "  if(!form)return;",
    "  var button=document.getElementById(\"apply\");",
    "  form.onsubmit=function(e){e.preventDefault();};",
    '  var share=document.getElementById("share"),guard=document.getElementById("override");',
    '  if(share)share.onclick=function(){return submit(true);};',
    '  button.onclick=function(){return submit(false);};',
    '  async function submit(saving){',
    "    if(!saving&&button.disabled)return;",
    "    var mask=Array.from(form.querySelectorAll(\".pick\")).map(b=>b.checked?\"1\":\"0\").join(\"\");",
    "    var token=form.elements.token.value;",
    "    if(!saving&&!mask.includes(\"1\")||!/^[0-9]+-[a-z0-9]+$/.test(token))return;",
    "    document.querySelectorAll(\"button,input\").forEach(b=>b.disabled=true);",
    "    status.textContent=saving?\"Saving selection…\":\"Rechecking selected prices and verifying changes\u2026\";",
    "    try{",
    "      sessionStorage.setItem(key,token);",
    "      var body=new URLSearchParams({cmd:\"call mallman.js relayapply \"+token+\" \"+mask+(saving?\" save\":guard&&guard.checked?\" override\":\"\"),pwd:document.getElementById(\"preview\").dataset.pwd});",
    "      var response=await fetch(\"/KoLmafia/submitCommand\",{method:\"POST\",body:body});",
    "      if(!response.ok)throw Error(\"HTTP \"+response.status);",
    "      await response.text();",
    "      location.replace(\"relay_Mallman.js?relay=true&check=\"+Date.now());",
    "    }catch(e){status.className=\"error\";status.textContent=\"Unconfirmed. Check mallman history before retrying. \"+e;}",
    "  };",
    "})();</script>");
  h.push('</body></html>');
  k.write(h.join(""));
}
exports.main = main;
