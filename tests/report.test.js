// Headless logic tests with a minimal DOM test double. Node 18+.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const html=fs.readFileSync(path.resolve(__dirname,'../TraceLens.html'),'utf8');
const json=html.match(/<script id="data" type="application\/json">([\s\S]*?)<\/script>/)[1];
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
const node=()=>({value:'',style:{},clientWidth:720,clientHeight:233,innerHTML:'',textContent:'',
  classList:{toggle(){}},insertAdjacentHTML(){},showModal(){},close(){},remove(){},click(){}});
const elements={data:{textContent:json},range:{...node(),value:'0'}};
const get=id=>elements[id]??=node();
const document={getElementById:get,querySelector:get,querySelectorAll:()=>[],createElement:node,body:{append(){}}};
let blob;
const context=vm.createContext({document,window:{addEventListener(){},scrollTo(){}},Blob,
  URL:{createObjectURL(b){blob=b;return 'blob:demo';}},setTimeout(){}});
const run=source=>vm.runInContext(source,context);
run(script);
assert.equal(run('stats.count'),15752);
assert.equal(run('stats.p95'),403);
assert.match(get('insight').innerHTML,/74.17%/);
assert.match(get('plot').innerHTML,/异常时段/);
get('focus').onclick();
assert.equal(run('stats.count'),2973);
assert.equal(run('stats.errors'),391);
get('focus').onclick();
assert.match(get('content').innerHTML,/api\/enroll/);
get('download').onclick();
const exported=blob;
get('more').onclick();
get('search').value='schedule';
get('search').oninput();
assert.match(get('table').innerHTML,/api\/schedule/);
assert.doesNotMatch(get('table').innerHTML,/api\/enroll/);
run('switchTab(2)');
assert.match(get('events').innerHTML,/14:32/);
run('data.events.length=0; sortedEvents.length=0; switchTab(0)');
assert.match(get('insight').innerHTML,/未触发告警/);
exported.text().then(s=>{
  assert.match(s,/2,973/);
  assert.match(s,/74.17%/);
  console.log('Report logic OK: overview, time selection, routes, search, events, empty state, Markdown');
});
