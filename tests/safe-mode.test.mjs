import {test} from "node:test";
import assert from "node:assert/strict";
import {makeServer} from "../server.mjs";
import vm from "node:vm";
import {readFileSync} from "node:fs";
test("safe mode applies to both products and boot script without changing saved preferences",async t=>{
  const state={appearance:"dark",accent:"ochre"};
  const server=makeServer({postgres:{sessionInfo:async()=>({user:"u",state})}});
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  t.after(()=>server.close());
  for(const path of ["/","/focus/"]){
    const html=await (await fetch("http://127.0.0.1:"+server.address().port+path+"?safe=1")).text();
    assert.match(html.slice(0,400),/data-safe-mode="1"/);
  }
  const dataset={...state};
  vm.runInNewContext(readFileSync("src/public/theme-boot.js","utf8"),{location:{search:"?safe=1"},document:{documentElement:{dataset},querySelector:()=>null}});
  assert.equal(dataset.appearance,"auto");
  assert.equal(state.appearance,"dark");
});
