const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const policy = require("../scripts/mallman/pricing.js");
const cfg = policy.options({}, []);
function decision(fields={},rule={},anchor=0) {
  return policy.decide({old:10000,qty:1,min:100,mall:9001,age:0,
    pg:{price:10000,volume:8},...fields},rule,cfg,anchor);
}
test("safety boundaries and historical anchor",()=>{
  assert.equal(decision({mall:7501}).status,"change");
  assert.match(decision({mall:7500}).reason,/Pricegun/);
  assert.match(decision({mall:6999}).reason,/maximum/);
  assert.match(decision({qty:101}).reason,/stack/);
  assert.match(decision({}, {}, 15000).reason,/seven-day/);
  assert.equal(decision({age:0.1}).status,"flag");
  assert.equal(decision({mall:0}).status,"flag");
  assert.equal(decision({pg:{}}).status,"flag");
  assert.equal(decision({pg:{},mall:11000}).status,"change");
  assert.equal(decision({pg:{volume:1,price:9000},mall:8999}).status,"flag");
  assert.equal(decision({old:3000000000}).status,"skip");
});
test("custom targets retain safety checks",()=>{
  assert.equal(decision({},{margin:10}).target,9900);
  assert.equal(decision({},{floor:9600}).target,9600);
  assert.equal(decision({},{ceiling:8500}).target,8500);
  assert.equal(decision({},{fixed:500}).status,"flag");
  assert.equal(decision({},{raiseonly:true}).status,"skip");
  assert.equal(decision({mall:12000},{loweronly:true}).status,"skip");
  assert.throws(()=>policy.options({},["maxdrop=101"]));
});

let shop, files, prefs, calls, fail, partial, refreshes, race, output;
const items = ["seal tooth","shadow glass"].map((name,i)=>({
  id:i+1,tradeable:true,toString:()=>name
}));
global.Item = {all:()=>items,get:x=>items.find(it=>it.id===x || String(it)===x)};
const mock = {
  myId:()=>123, fileToBuffer:f=>files[f]||"", bufferToFile:(s,f)=>{files[f]=s;return true;},
  setProperty:(n,v)=>prefs[n]=v,getProperty:n=>prefs[n],print:s=>output.push(s),
  toInt:i=>i.id,autosellPrice:()=>10, shopPrice:i=>shop[i.id].old,shopAmount:i=>shop[i.id].qty,
  refreshShop:()=>{if (++refreshes===2 && race) shop[1].old++;},
  mallPrices:()=>2000,historicalPrice:i=>shop[i.id].mall,historicalAge:()=>0,
  myHash:()=>"mock",entityDecode:s=>s,urlEncode:encodeURIComponent,
  shopLimit:()=>0,
  cliExecuteOutput:cmd=>{
    const item=items.find(it=>cmd==='searchmall "'+it+'"');
    assert.ok(item,cmd);
    const row=shop[item.id];
    return 'Searching for "'+item+'"...\n  '+row.qty+' @ '+row.old+' meat\n'+
      (row.mall?'  5 @ '+(row.mall+1)+' meat\n':'');
  },
  visitUrl:url=>{
    assert.ok(url.startsWith("https://pricegun.loathers.net/"));
    calls++;return fail ? "{}" : JSON.stringify(items.map(i=>({itemId:i.id,
    history:[9000,10000,11000].map(p=>({price:{__decimal__:String(p)},volume:2}))})));},
  batchOpen:()=>{},batchClose:()=>!partial,
  repriceShop:(...args)=>{assert.equal(args.length,2);const [price,it]=args;
    if (!(partial && it.id===2)) shop[it.id].old=price;}
};
const original = Module._load;
Module._load = function(id,...rest){return id==="kolmafia"?mock:original.call(this,id,...rest);};
const market=require("../scripts/mallman/market.js");
const relay = require("../relay/relay_Mallman.js").main;
const main = require("../scripts/mallman.js").main;
Module._load = original;
test.beforeEach(()=>{
  shop={1:{old:10000,mall:9000,qty:2},2:{old:10000,mall:15000,qty:3}};
  files={};prefs={};calls=refreshes=0;fail=partial=race=false;output=[];
});
test("preview, cache, daily guard, undo and changed quantities",()=>{
  main(""); assert.equal(shop[1].old,10000);
  main("apply"); assert.equal(calls,1);assert.equal(shop[1].old,9000);
  assert.throws(()=>main("apply"),/24 hours/);
  main("undo");assert.equal(shop[1].old,9000);
  shop[2].qty--;
  main("undo apply");assert.equal(shop[1].old,10000);assert.equal(shop[2].old,15000);
  main("history");assert.ok(output.some(x=>x.includes("verified")));
});
test("gross cap stops increases too",()=>{
  assert.throws(()=>main("apply runcap=1999"),/cap/);
  assert.equal(shop[2].old,10000);
});
test("partial batch can be undone",()=>{
  partial=true;main("apply");partial=false;
  assert.equal(shop[1].old,9000);assert.equal(shop[2].old,10000);
  main("undo apply");assert.equal(shop[1].old,10000);
});
test("failed API and unknown arguments block application",()=>{
  fail=true;assert.throws(()=>main("apply"),/Pricegun/);
  assert.throws(()=>main("apply force"),/Unknown/);
  assert.equal(shop[1].old,10000);
});
test("changed listing aborts batch",()=>{
  race=true;assert.throws(()=>main("apply"),/Listing changed/);
  assert.equal(shop[2].old,10000);
});
test("persistent rules, settings and exclusions",()=>{
  main("floor seal tooth 9700");main("exclude 2");main("set minchange=200");
  main("apply");assert.equal(shop[1].old,9700);assert.equal(shop[2].old,10000);
  main("include 2");main("remove seal tooth");main("apply override refresh");
  assert.equal(shop[2].old,15000);assert.equal(calls,2);
});
test("lost rules fail closed",()=>{
  main("exclude 1");delete files["mallman-123-rules.json"];
  assert.throws(()=>main("apply"),/Missing saved/);
});

test("one-time rejection never becomes a permanent rule",()=>{
  main("");main("reject seal tooth");
  assert.throws(()=>main("apply"),/Pending/);
  main("apply reviewed");
  assert.equal(shop[1].old,10000); assert.equal(shop[2].old,15000);
  assert.throws(()=>main("apply reviewed"),/Missing/);
  main("");main("apply reviewed override"); assert.equal(shop[1].old,9000);
});
test("selection is locked to previewed targets and settings",()=>{
  main("");shop[2].mall++;
  assert.throws(()=>main("apply reviewed"),/changed/);
  assert.equal(shop[1].old,10000);
  main("set maxdrop=20");assert.throws(()=>main("apply reviewed"),/outdated/);
});
function page(form={}) {
  let html;
  Object.assign(mock,{myName:()=>"Tester",formFields:()=>form,write:x=>html=x});
  relay();return html;
}
function hidden(html,name) {
  return html.match(new RegExp('name="'+name+'" value="([^"]*)"'))[1].replaceAll("&quot;",'"');
}
test("relay shares settings and applies only checked rows",async()=>{
  main("");const html=page();
  assert.match(html,/pick1/);
  if (process.env.SNAPSHOT) require("fs").writeFileSync(process.env.SNAPSHOT,html);
  const request={action:"apply",token:hidden(html,"token"),version:hidden(html,"version"),pick2:"yes"};
  const result=page(request);
  assert.match(result,/Verified 1 price/);assert.equal(shop[1].old,10000);
  assert.equal(shop[2].old,15000);assert.match(page(request),/Page expired/);
  assert.match(await saveForm(page(),{maxdrop:"15"}),/Settings saved and verified/);
  assert.equal(JSON.parse(files["mallman-123-settings.json"]).maxdrop,15);
});
test("changed review and empty selection never submit a batch",()=>{
  main("");const html=page();main("reject 1");
  assert.match(page({action:"apply",token:hidden(html,"token"),version:hidden(html,"version"),pick1:"yes"}),/Preview changed/);
  const updated=page();
  assert.match(page({action:"apply",token:hidden(updated,"token"),version:hidden(updated,"version")}),/No changes selected/);
  assert.equal(shop[1].old,10000);assert.equal(shop[2].old,10000);
});
test("relay selection updates totals and enforces the run cap",()=>{
  main("runcap=2000");
  const script=page().match(/<script>([\s\S]*?)<\/script>/)[1];
  const nodes={all:{},summary:{},apply:{}};
  const boxes=[2000,0].map(cut=>({checked:true,dataset:{cut}}));
  require("node:vm").runInNewContext(script,{document:{
    querySelectorAll:()=>boxes,getElementById:id=>nodes[id]
  }});
  assert.equal(nodes.apply.disabled,false);
  boxes[0].checked=false;boxes[0].onchange();
  assert.match(nodes.summary.textContent,/1 selected · 0 Meat/);
  assert.equal(nodes.all.indeterminate,true);
  nodes.all.checked=false;nodes.all.onchange();assert.equal(nodes.apply.disabled,true);
  boxes[0].dataset.cut=2001;nodes.all.checked=true;nodes.all.onchange();
  assert.equal(nodes.apply.disabled,true);
});

test("baconstone ring stays at 46,996 against 46,997 and 46,998",()=>{
  const rival=market.competitor("  1 @ 46,996 meat\n  4 @ 46,997 meat\n  3 @ 46,998 meat",46996,1,0);
  assert.equal(rival,46997);
  assert.equal(decision({old:46996,mall:rival}).status,"skip");
  assert.equal(decision({old:46997,mall:rival}).target,46996);
  assert.equal(decision({old:46995,mall:rival}).target,46996);
  assert.equal(decision({old:101,mall:100}).target,100);
});
test("only own store or unavailable listings cannot be approved",()=>{
  shop[1].mall=0;main("");
  assert.throws(()=>main("accept 1"),/not in the proposed/);
  assert.doesNotMatch(page(),/name="pick1"/);
  main("apply reviewed");assert.equal(shop[1].old,10000);
});
test("flagged cut requires explicit approval and rechecks rival",()=>{
  shop[1].mall=4000;main("");
  const html=page();
  assert.match(html,/data-flag="yes" name="pick1"[^>]*"12000" >/);
  assert.match(html,/maximum drop/);
  main("accept 1");shop[1].mall++;
  assert.throws(()=>main("apply reviewed"),/changed/);
  assert.equal(shop[1].old,10000);
  shop[1].mall--;main("apply reviewed");assert.equal(shop[1].old,4000);
});
test("relay approval can include only a flagged item",()=>{
  shop[1].mall=4000;main("");
  const html=page();
  const result=page({action:"apply",token:hidden(html,"token"),version:hidden(html,"version"),pick1:"yes"});
  assert.match(result,/Verified 1 price/);
  assert.equal(shop[1].old,4000);assert.equal(shop[2].old,10000);
});
test("bulk selection never approves warnings, and ordinary apply skips them",()=>{
  shop[1].mall=4000;main("");
  const script=page().match(/<script>([\s\S]*?)<\/script>/)[1];
  const nodes={all:{},summary:{},apply:{}};
  const boxes=["yes","no"].map(flag=>({checked:false,dataset:{cut:"0",flag}}));
  require("node:vm").runInNewContext(script,{document:{
    querySelectorAll:()=>boxes,getElementById:id=>nodes[id]
  }});
  nodes.all.checked=true;nodes.all.onchange();
  assert.deepEqual(boxes.map(b=>b.checked),[false,true]);
  main("apply");assert.equal(shop[1].old,10000);assert.equal(shop[2].old,15000);
});
test("reviewed flags still respect run cap",()=>{
  shop[1].mall=4000;main("runcap=10000");main("accept 1");
  assert.throws(()=>main("apply reviewed"),/run cap/);
  assert.equal(shop[2].old,10000);
});
test("new preview submits CLI command and reloads without displaying raw response",async()=>{
  const script=page().match(/<script id="preview-script">([\s\S]*?)<\/script>/)[1];
  const btn={dataset:{pwd:"mock",at:"0"}},status={};
  let destination,command;
  require("node:vm").runInNewContext(script,{
    document:{getElementById:id=>id==="preview"?btn:status,querySelectorAll:()=>[btn]},
    sessionStorage:{getItem:()=>null,setItem(){},removeItem(){}},URLSearchParams,
    location:{replace:url=>destination=url},
    fetch:async(url,opts)=>{
      assert.equal(url,"/KoLmafia/submitCommand");assert.equal(opts.body.get("pwd"),"mock");
      command=opts.body.get("cmd");main("");return {ok:true,text:async()=>'{"raw":true}'};
    }
  });
  await btn.onclick();
  assert.equal(command,"call mallman.js");assert.equal(destination,"relay_Mallman.js?relay=true");
  assert.doesNotMatch(status.textContent,/raw/);assert.match(page(),/name="pick1"/);
});

test("smaller undercut wins, relative amount rounds down and respects legal floor",()=>{
  function target(mall, absolute=50, pct=0.5) {
    const settings=policy.options({},["undercut="+absolute,"undercutpct="+pct]);
    return policy.decide({old:200,qty:1,min:100,mall,age:0,pg:{price:100,volume:10}}, {},settings,0).target;
  }
  assert.equal(target(4000),3980);
  assert.equal(target(20000),19950);
  assert.equal(target(4999),4975);
  assert.equal(target(199),199);
  assert.equal(target(10000,50,0.29),9971);
  assert.equal(target(120,50,100),100);
  assert.equal(target(4000,0),4000);
  assert.equal(target(4000,50,0),4000);
  assert.throws(()=>policy.options({},["undercutpct=100.01"]));
  assert.throws(()=>policy.options({},["undercutpct=0.001"]));
  assert.throws(()=>policy.options({},["undercut=2.5"]));
});
test("relay saves fractional undercut and invalidates the previous review",async()=>{
  main("");const html=page();
  assert.match(html,/step="0.01" max="100" name="undercutpct"/);
  const saved=await saveForm(html,{undercut:"50",undercutpct:"0.5"});
  assert.match(saved,/Settings saved/);
  assert.throws(()=>main("apply reviewed"),/outdated/);
  main("");main("apply reviewed");
  assert.equal(shop[1].old,8956);
  assert.equal(shop[2].old,14951);
});

async function saveForm(html,edits,execute=main){
  const storage=new Map();
  let destination,prevented=false;
  function render(markup){
    const script=markup.match(/<script id="settings-script">([\s\S]*?)<\/script>/)[1];
    const token=markup.match(/data-token="([^"]+)"/)[1];
    const saved=markup.match(/data-saved="([^"]+)"/)[1].replaceAll("&quot;",'"');
    const elements={};
    for(const name of Object.keys(JSON.parse(saved))){
      elements[name]={value:edits[name]??markup.match(new RegExp('name="'+name+'" value="([^"]*)"'))[1]};
    }
    const nodes={preferences:{dataset:{token,saved},elements},save:{disabled:true},
      "save-status":{},preview:{dataset:{pwd:"mock"}}};
    require("node:vm").runInNewContext(script,{
      document:{getElementById:id=>nodes[id]},URLSearchParams,
      sessionStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
      location:{replace:url=>destination=url},
      fetch:async(url,opts)=>{
        assert.equal(url,"/KoLmafia/submitCommand");
        assert.equal(opts.body.get("pwd"),"mock");
        const command=opts.body.get("cmd");
        assert.match(command,/^call mallman\.js relayset /);
        execute(command.slice("call mallman.js ".length));
        return {ok:true,text:async()=>'{"ignored":"command output"}'};
      }
    });
    return nodes;
  }
  const nodes=render(html);
  await nodes.preferences.onsubmit({preventDefault(){prevented=true;}});
  assert.ok(prevented);
  if(!destination)return nodes["save-status"].textContent;
  assert.match(destination,/^relay_Mallman\.js\?relay=true&check=\d+#settings$/);
  return render(page())["save-status"].textContent;
}
test("HTTP success without a settings write does not report success",async()=>{
  assert.match(await saveForm(page(),{maxdrop:"9"},()=>{}),/did not match/);
});
test("stale relay page cannot overwrite a newer CLI edit",async()=>{
  const old=page();main("set maxdrop=19");
  assert.match(await saveForm(old,{maxdrop:"22"}),/Settings or page changed/);
  assert.equal(JSON.parse(files["mallman-123-settings.json"]).maxdrop,19);
});
test("Save and status exist before the inline script runs, with and without a preview",()=>{
  for(const html of [page(),(main(""),page())]){
    const before=html.split('<script id="settings-script">')[0];
    assert.ok(before.includes('<button id="save" type="submit">'),"Save must be present and enabled");
    assert.ok(before.includes('id="save-status"'));
    assert.ok(before.indexOf('</form>',before.indexOf('id="preferences"'))>0);
  }
});
test("native Save fallback validates, persists, and rejects repeat submissions",()=>{
  const html=page(), token=html.match(/data-token="([^"]+)"/)[1];
  const form={...cfg,action:"save",token,undercut:"42",undercutpct:"0.75"};
  assert.match(page(form),/Settings saved and verified/);
  assert.equal(JSON.parse(files["mallman-123-settings.json"]).undercutpct,0.75);
  assert.match(page(form),/Page expired/);
  assert.equal(shop[1].old,10000);
});
test("both native POSTs request relay execution instead of static JS",()=>{
  main("");
  const forms=page().match(/<form\b[^>]*>[\s\S]*?<\/form>/g);
  assert.equal(forms.length,2);
  for(const form of forms) {
    assert.match(form,/method="post" action="relay_Mallman.js\?relay=true"/);
    assert.equal(hidden(form,"relay"),"true");
  }
});

test("searchmall removes own stock with limits and keeps other sellers at the same price",()=>{
  const summary="Searching...<br>  2 @ 1,500 meat<br>  1,234 @ 2,000 meat";
  assert.equal(market.competitor(summary,1500,50,2),2000);
  assert.equal(market.competitor(summary,1500,50,1),1500);
  assert.equal(market.competitor(summary,1500,2,0),2000);
  assert.equal(market.competitor("",1500,1,0),0);
});

test("Apply button queues only checked rows and shows a matching verified receipt",async()=>{
  main("");
  const html=page(),storage=new Map();
  let command,destination;
  function render(markup){
    const script=markup.match(/<script id="apply-script">([\s\S]*?)<\/script>/)[1];
    const nodes={preview:{dataset:{pwd:"mock"}},apply:{disabled:false},
      "apply-status":{dataset:{receipt:markup.match(/data-receipt="([^"]+)"/)[1].replaceAll("&quot;",'"')}}};
    if(markup.includes('id="selection"'))nodes.selection={elements:{token:{value:hidden(markup,"token")}},
      querySelectorAll:()=>[{checked:false},{checked:true}]};
    require("node:vm").runInNewContext(script,{
      document:{getElementById:id=>nodes[id],querySelectorAll:()=>[nodes.apply]},
      sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
      URLSearchParams,location:{replace:url=>destination=url},
      fetch:async(url,opts)=>{
        assert.equal(url,"/KoLmafia/submitCommand");
        command=opts.body.get("cmd").slice("call mallman.js ".length);
        main(command);return {ok:true,text:async()=>"ignored"};
      }
    });
    return nodes;
  }
  assert.match(html,/id="apply" type="button"/);
  await render(html).apply.onclick();
  assert.match(destination,/relay=true/);
  assert.equal(shop[1].old,10000);assert.equal(shop[2].old,15000);
  assert.match(render(page())["apply-status"].textContent,/Verified 1 of 1/);
  assert.throws(()=>main(command),/expired/);
});
test("queued apply reports stale selections and changed listings",()=>{
  main("");let html=page();main("reject 1");
  main("relayapply "+hidden(html,"token")+" 11");
  assert.match(JSON.parse(prefs.mallmanReceipt).message,/preview changed/);
  html=page();shop[2].mall++;
  main("relayapply "+hidden(html,"token")+" 01");
  assert.equal(JSON.parse(prefs.mallmanReceipt).ok,false);
  assert.equal(shop[2].old,10000);
});
test("browser override applies only selected rows during the guard",()=>{
  main("apply");shop[1].mall=11000;shop[2].mall=16000;main("");
  const html=page();
  assert.match(html,/id="override"/);
  main("relayapply "+hidden(html,"token")+" 01 override");
  assert.equal(shop[1].old,9000);assert.equal(shop[2].old,16000);
  assert.equal(JSON.parse(prefs.mallmanReceipt).ok,true);
  assert.throws(()=>main("apply"),/24 hours/);
});
test("save selection transfers checked rows to reviewed CLI override",()=>{
  main("apply");shop[1].mall=11000;shop[2].mall=16000;main("");
  main("relayapply "+hidden(page(),"token")+" 10 save");
  assert.equal(shop[1].old,9000);
  assert.throws(()=>main("apply reviewed"),/24 hours/);
  main("apply reviewed override");
  assert.equal(shop[1].old,11000);assert.equal(shop[2].old,15000);
});
