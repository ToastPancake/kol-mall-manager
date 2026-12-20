const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const policy = require("../scripts/mallman/pricing.js");
const cfg = policy.options({}, []);
function decision(fields={},rule={},anchor=0) {
  return policy.decide({old:10000,qty:1,min:100,mall:9000,age:0,
    pg:{price:10000,volume:8},...fields},rule,cfg,anchor);
}
test("safety boundaries and historical anchor",()=>{
  assert.equal(decision({mall:7500}).status,"change");
  assert.match(decision({mall:7499}).reason,/Pricegun/);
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
  visitUrl:()=>{calls++;return fail ? "{}" : JSON.stringify(items.map(i=>({itemId:i.id,
    history:[9000,10000,11000].map(p=>({price:{__decimal__:String(p)},volume:2}))})));},
  batchOpen:()=>{},batchClose:()=>!partial,
  repriceShop:(...args)=>{assert.equal(args.length,2);const [price,it]=args;
    if (!(partial && it.id===2)) shop[it.id].old=price;}
};
const original = Module._load;
Module._load = function(id,...rest){return id==="kolmafia"?mock:original.call(this,id,...rest);};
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
