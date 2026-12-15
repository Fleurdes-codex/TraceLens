'use strict';
const $ = id => document.getElementById(id);
const data = JSON.parse($('data').textContent);
const esc = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = x => Number(x).toLocaleString('en-US');
const pct = (n,total) => (total ? 100*n/total : 0).toFixed(2)+'%';
const clock = (m,full=false) => new Date((m+480)*60000).toISOString().replace('T',' ').slice(full?0:11,16);
const period = (a,b,full=false) => clock(a,full)+' – '+clock(b,clock(a,true).slice(0,10)!==clock(b,true).slice(0,10));
const paths = {
  requests:'M2 12h5l3-9 4 18 3-9h5',
  alert:'M10.3 4a2 2 0 0 1 3.4 0L22 18a2 2 0 0 1-1.7 3H3.7A2 2 0 0 1 2 18Z M12 9v4m0 4v.2',
  time:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  layers:'m12 3 10 5-10 5L2 8Z M2 12l10 5 10-5M2 16l10 5 10-5',
  info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v5m0-9v.3',
  down:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  chevron:'m6 9 6 6 6-6',
  pulse:'M3 12a9 9 0 0 1 18 0M3 16h4l2-5 3 9 3-12 2 8h4',
  calendar:'M4 5h16v16H4ZM8 3v4m8-4v4M4 10h16'
};
const icon = (name,size=18) => '<svg width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[name]+'"/></svg>';
let tab=0, start=data.start, end=data.end, step=1, stats, rows, series, sort='errors', order=-1;
const sortedEvents = [...data.events].sort((a,b)=>b.errors-a.errors);
const windows = [{start,end}, ...sortedEvents];
const mixedDates = clock(start,true).slice(0,10)!==clock(end,true).slice(0,10);
$('source').textContent = data.demo?'模拟数据':'离线报告';
$('badge').textContent=data.events.length;
$('download').insertAdjacentHTML('afterbegin',icon('down',16));
$('help').innerHTML=icon('info',20);
$('filter').insertAdjacentHTML('afterbegin',icon('time',16));
$('filter').insertAdjacentHTML('beforeend',icon('chevron',16));
$('range').innerHTML=windows.map((w,i)=>'<option value="'+i+'">'+(i?'异常 · '+period(w.start,w.end,mixedDates):'全部时段')+'</option>').join('');
const blank=()=>({count:0,errors:0,timed:0,lat:new Map(),codes:{},slow:0,client:0});
function add(s,code,n,h){
  s.count+=n;
  if(code>=500)s.errors+=n;
  if(code>=400&&code<500)s.client+=n;
  s.codes[code]=(s.codes[code]||0)+n;
  for(let i=0;i<h.length;i+=2){
    s.timed+=h[i+1];
    s.lat.set(h[i],(s.lat.get(h[i])||0)+h[i+1]);
    if(h[i]>=1000)s.slow+=h[i+1];
  }
}
function finish(s){
  s.rate=s.count?s.errors/s.count:0;
  s.p95=null;
  let rank=Math.ceil(.95*s.timed);
  for(const ms of [...s.lat.keys()].sort((a,b)=>a-b)){
    rank-=s.lat.get(ms);
    if(rank<=0){s.p95=ms;break;}
  }
  return s;
}
function aggregate(a,b,points=false){
  const total=blank(), routes=new Map(), trend=[];
  if(points){
    step=Math.max(1,Math.ceil((b-a)/100));
    for(let i=a;i<b;i+=step)trend.push({...blank(),t:i});
  }
  for(const [t,id,code,n,h] of data.buckets){
    if(t<a||t>=b)continue;
    if(!routes.has(id))routes.set(id,{id,...blank()});
    add(total,code,n,h);add(routes.get(id),code,n,h);
    if(points)add(trend[Math.floor((t-a)/step)],code,n,h);
  }
  return {stats:finish(total),rows:[...routes.values()].map(finish),series:trend.map(finish)};
}
function insight(w){
  const report=aggregate(w.start,w.end);
  const top=report.rows.sort((a,b)=>b.errors-a.errors)[0];
  const [method,path]=data.routes[top.id];
  return {top,method,path,share:pct(top.errors,w.errors),rate:pct(w.errors,w.requests)};
}
function spark(values,color,id){
  if(values.length<2)return '';
  const max=Math.max(1,...values), min=Math.min(...values)*.85;
  const d=values.map((v,i)=>(i?'L':'M')+(i*100/(values.length-1)).toFixed(2)+' '+(38-34*(v-min)/(max-min)).toFixed(1)).join(' ');
  return `<svg class="spark" viewBox="0 0 100 43" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="s${id}" x2="0" y2="1"><stop stop-color="${color}" stop-opacity=".22"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs><path d="${d} L100 43H0Z" fill="url(#s${id})"/><path d="${d}" fill="none" stroke="${color}" stroke-width="1.65" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>`;
}
function metrics(){
  const s=stats;
  const cards=[
    ['requests','请求总量',fmt(s.count),'','平均 '+fmt(Math.round(s.count/(end-start)))+' 次 / 分钟','#009e91','count'],
    ['alert','5xx 错误率',pct(s.errors,s.count).slice(0,-1),'%',fmt(s.errors)+' 次服务端错误','#ef704d','rate'],
    ['time','P95 响应时间',s.timed?fmt(s.p95):'—',s.timed?'ms':'',s.timed?'耗时覆盖率 '+pct(s.timed,s.count):'日志缺少耗时字段','#597ce4','p95'],
    ['layers','4xx 错误率',pct(s.client,s.count).slice(0,-1),'%',fmt(s.client)+' 次客户端错误','#8a6ad9','clientRate']
  ];
  $('metrics').innerHTML=cards.map(([ic,label,n,unit,desc,c,key],i)=>{
    let values=series.map(x=>key==='clientRate'?(x.client/(x.count||1)):x[key]||0);
    if(values.length>36)values=values.filter((_,j)=>j%2===0).map((v,j)=>(v+(values[j*2+1]??v))/2);
    return `<div class="metric"><div class="metric-label"><span class="tile" style="background:${c}15;color:${c}">${icon(ic)}</span>${label}</div><div class="big">${n}<em>${unit}</em></div><div class="sub">${desc}</div>${s.timed||i!==2?spark(values,c,i):''}</div>`;
  }).join('');
}
function plot(){
  const el=$('plot'), w=el.clientWidth,h=el.clientHeight;
  if(!w)return;
  const left=w<420?32:44,right=w-19,top=22,base=h-30,n=series.length,cell=(right-left)/n;
  const maximum=Math.max(...series.map(x=>x.count),1);
  const factor=10**Math.floor(Math.log10(maximum));
  const max=Math.max(4,Math.ceil(maximum/factor*2)*factor/2);
  const x=i=>left+(i+.5)*cell, y=v=>base-(base-top)*v/max;
  const label=(xx,yy,s,anchor='middle',color='#6b7d91')=>`<text x="${xx}" y="${yy}" text-anchor="${anchor}" fill="${color}" font-size="11">${s}</text>`;
  let svg='<defs><linearGradient id="a" x2="0" y2="1"><stop stop-color="#07b4a2" stop-opacity=".25"/><stop offset="1" stop-color="#07b4a2" stop-opacity=".025"/></linearGradient></defs>';
  const ticks=Number.isInteger(max/5)?5:4;
  for(let j=0;j<=ticks;j++){
    const v=j*max/ticks;
    svg+=`<path d="M${left} ${y(v)} H${right}" stroke="#dfe7ec" stroke-dasharray="4 4"/>`+label(left-8,y(v)+4,v>=10000?+(v/1000).toFixed(1)+'k':+v.toFixed(1),'end');
  }
  const every=Math.max(1,Math.ceil(n/Math.max(2,Math.min(6,Math.floor(w/(mixedDates?115:62))))));
  for(let j=0;j<n;j+=every){
    const t=series[j].t;
    svg+=label(x(j),base+21,mixedDates?clock(t,true).slice(5):clock(t),j===0&&mixedDates?'start':'middle');
  }
  for(const e of data.events){
    if(e.start>=end||e.end<=start)continue;
    const a=left+cell*(Math.max(e.start,start)-start)/step,b=Math.min(right,left+cell*(e.end-start)/step);
    svg+=`<rect x="${a}" y="${top-4}" width="${b-a}" height="${base-top+4}" fill="#ff8252" opacity=".12"/><path d="M${a} ${top-4}V${base} M${b} ${top-4}V${base}" stroke="#ed967e" stroke-dasharray="4 4"/>`;
    if(b-a>46)svg+=label((a+b)/2,11,'异常时段','middle','#d35d39');
  }
  for(const key of ['count','errors']){
    const d=series.map((p,i)=>(i?'L':'M')+x(i)+' '+y(p[key])).join(' ');
    const c=key==='count'?'#069f91':'#f0744f';
    svg+=`<path d="${d} L${x(n-1)} ${base}H${x(0)}Z" fill="${key==='count'?'url(#a)':'#ff85512b'}"/><path d="${d}" stroke="${c}" stroke-width="2.6" stroke-linejoin="round" fill="none"/>`;
    if(n<12)series.forEach((p,i)=>svg+=`<circle cx="${x(i)}" cy="${y(p[key])}" r="3.5" fill="${c}"/>`);
  }
  el.innerHTML=`<svg role="img" aria-label="每 ${step} 分钟请求总量与 5xx 数量">${svg}<path id="cursor" d="M0 ${top}V${base}" stroke="#74859a" stroke-dasharray="3 3" visibility="hidden"/></svg><div id="tip" hidden></div>`;
  el.onpointermove=ev=>{
    const i=Math.min(n-1,Math.max(0,Math.floor((ev.clientX-el.getBoundingClientRect().left-left)/cell)));
    const p=series[i],tip=$('tip');
    $('cursor').setAttribute('transform','translate('+x(i)+' 0)');
    $('cursor').setAttribute('visibility','visible');
    tip.hidden=false;
    tip.innerHTML=period(p.t,Math.min(p.t+step,end),mixedDates)+'<br>请求量　'+fmt(p.count)+'<br>5xx　　 '+fmt(p.errors)+' ('+pct(p.errors,p.count)+')<br>P95　　 '+(p.timed?fmt(p.p95)+' ms':'—');
    tip.style.left=Math.max(0,Math.min(w-tip.offsetWidth,x(i)>w*.5?x(i)-tip.offsetWidth-12:x(i)+12))+'px';
  };
  el.onpointerleave=()=>{$('tip').hidden=true;$('cursor').setAttribute('visibility','hidden');};
}
function codes(){
  const groups=[2,3,4,5,1].map((g,i)=>({label:g+'xx',color:['#0aaa9b','#6385e6','#efbb55','#f37957','#a7b7c7'][i],
    value:Object.entries(stats.codes).reduce((a,[key,v])=>a+(key.startsWith(g)?v:0),0)})).filter(g=>g.label!=='1xx'||g.value);
  let offset=0,circles='',labels='';
  for(const g of groups){
    const f=100*g.value/stats.count;
    if(f)circles+=`<circle cx="60" cy="60" r="50" fill="none" stroke="${g.color}" stroke-width="13" pathLength="100" stroke-dasharray="${f-Math.min(.55,f*.12)} 100" stroke-dashoffset="${-offset}"/>`;
    offset+=f;
    labels+=`<div title="${fmt(g.value)} 次"><span><i class="dot" style="background:${g.color}"></i>${g.label}</span><b>${pct(g.value,stats.count)}</b></div>`;
  }
  $('codes').innerHTML=`<div class="ring"><svg viewBox="0 0 120 120" style="transform:rotate(-90deg)">${circles}</svg><div><strong>${fmt(stats.count)}</strong><small>总请求</small></div></div><div class="labels">${labels}</div>`;
}
function table(){
  const query=tab===1?$('search').value.trim().toLowerCase():'';
  const filtered=rows.filter(x=>data.routes[x.id].join(' ').toLowerCase().includes(query))
    .sort((a,b)=>((a[sort]??-1)-(b[sort]??-1))*order||b.count-a.count);
  const most=Math.max(1,...filtered.map(x=>x.errors));
  let html='<table><thead><tr><th>请求接口</th>';
  for(const [key,title] of [['count','请求量'],['errors','5xx 次数'],['rate','5xx 占比'],['p95','P95']]){
    html+='<th><button data-sort="'+key+'">'+title+(sort===key?(order<0?' ↓':' ↑'):'')+'</button></th>';
  }
  html+='</tr></thead><tbody>';
  for(const r of filtered.slice(0,tab===0?5:filtered.length)){
    const [method,path]=data.routes[r.id];
    html+=`<tr data-id="${r.id}"><td><span class="method ${method==='GET'?'':'post'}">${method}</span><button class="path" title="${esc(path)}">${esc(path)}</button></td><td>${fmt(r.count)}</td><td>${fmt(r.errors)}<span class="mini"><i style="width:${r.errors/most*100}%"></i></span></td><td class="${r.rate*100>=data.threshold?'hot':''}">${pct(r.errors,r.count)}</td><td>${r.timed?fmt(r.p95)+' ms':'—'}</td></tr>`;
  }
  $('table').innerHTML=html+'</tbody></table>'+(!filtered.length?'<p style="padding:24px">没有匹配的接口</p>':'');
}
function showDialog(title,html){
  $('dialogtitle').textContent=title;
  $('content').innerHTML=html;
  $('dialog').showModal();
}
function routeDialog(id){
  const r=rows.find(x=>x.id===id);
  const codes=Object.entries(r.codes).sort((a,b)=>b[1]-a[1]).map(([c,v])=>`<div class="row split"><code>HTTP ${c}</code><span>${fmt(v)} 次　${pct(v,r.count)}</span></div>`).join('');
  showDialog('接口明细',`<h3><code>${esc(data.routes[id].join(' '))}</code></h3><p>${period(start,end,true)} · UTC+8</p><p>共 ${fmt(r.count)} 次请求，5xx 占比 ${pct(r.errors,r.count)}。</p>${r.timed?'<p>含耗时的请求 '+fmt(r.timed)+' 次，其中耗时 ≥ 1 秒的有 '+fmt(r.slow)+' 次。P95 为 '+fmt(r.p95)+' ms。</p>':'<p>未记录请求耗时。</p>'}<h3>状态码明细</h3>${codes}`);
}
function events(){
  const e=windows[+$('range').value]===windows[0]?sortedEvents[0]:windows[+$('range').value];
  const head='<h2>'+icon('pulse',21)+'异常摘要</h2>';
  if(!e){
    $('insight').innerHTML=head+'<div class="best">未触发告警</div><p>当前日志没有满足样本量和 5xx 错误率阈值的分钟。</p><button id="focus">查看判断规则</button>';
    $('focus').onclick=help;
    $('events').innerHTML='<section>没有符合规则的异常时段。</section>';return;
  }
  const a=insight(e);
  const selected=+$('range').value>0;
  $('insight').innerHTML=`<div class="row split">${head}<span class="pill">5xx 异常</span></div>
   <div class="best">${period(e.start,e.end)} <small style="color:#b1c9d9;font-weight:400">持续 ${e.end-e.start} 分钟</small></div>
   <p>${mixedDates?clock(e.start,true).slice(0,10)+' · ':''}共 <strong>${fmt(e.errors)}</strong> 次服务端错误，分钟错误率峰值达 <strong>${e.peak.toFixed(2)}%</strong>。其中 <strong>${a.share}</strong> 的错误集中在 <code>${esc(a.method+' '+a.path)}</code>。</p>
   <button id="focus">${selected?'查看该接口明细':'查看异常时段'}　→</button>`;
  $('focus').onclick=()=>selected?routeDialog(a.top.id):choose(1);
  if(tab===2)$('events').innerHTML=sortedEvents.map((w,i)=>{
    const r=insight(w);
    return `<section><div class="row split"><h2>${period(w.start,w.end,true)}</h2><span class="hot">${r.rate}</span></div><p>${w.end-w.start} 分钟内有 ${fmt(w.requests)} 次请求，其中 ${fmt(w.errors)} 次返回 5xx。错误最多的接口为 <code>${esc(r.method+' '+r.path)}</code>，占该时段全部 5xx 的 ${r.share}。</p><button class="link" data-window="${i+1}">分析该时段 →</button></section>`;
  }).join('');
}
function render(){
  const w=windows[+$('range').value];
  start=w.start;end=w.end;
  ({stats,rows,series}=aggregate(start,end,true));
  document.querySelectorAll('nav button').forEach((b,i)=>b.classList.toggle('active',i===tab));
  $('title').textContent=['访问日志概览','接口明细','异常时段'][tab];
  $('info').innerHTML=icon('calendar',15)+period(start,end,true)+' (UTC+8) <b> / </b> '+fmt(rows.length)+' 个接口 <b> / </b> '+(tab===2?'每分钟 ≥ '+data.minimum+' 次请求且 5xx ≥ '+data.threshold+'%':'每 '+step+' 分钟聚合');
  $('notice').textContent=data.skipped?'全文件共有 '+fmt(data.skipped)+' 行未成功解析，已排除在统计之外。':'';
  $('filter').hidden=tab===2;
  $('overview').hidden=tab!==0;$('events').hidden=tab!==2;$('lower').hidden=tab===2;
  $('lower').classList.toggle('grid',tab===0);$('lower').style.marginBottom='18px';
  $('insight').hidden=tab!==0;$('more').hidden=tab!==0;$('searchbox').hidden=tab!==1;
  $('rtTitle').textContent=tab===1?'全部接口':'接口错误排行';
  metrics();table();events();
  if(tab===0){plot();codes();}
}
function choose(i){
  $('range').value=i;
  switchTab(0);
}
function switchTab(i){
  tab=i;if(i===2)$('range').value=0;
  sort='errors';order=-1;$('search').value='';
  render();window.scrollTo(0,0);
}
function help(){
  showDialog('分析说明',`<h3>数据范围</h3><p>${data.demo?'模拟高校选课服务的访问日志，仅用于演示。':'本地解析生成的聚合报告。'}全文件解析成功 ${fmt(data.summary.requests)} 行，跳过 ${fmt(data.skipped)} 行。时间统一为 UTC+8，起始分钟包含在内，结束分钟不包含在内。无记录的分钟按零请求绘图。</p>
    <h3>异常判断</h3><p>一分钟内请求数 ≥ ${data.minimum} 且 5xx 比例 ≥ ${data.threshold}%，连续满足条件的分钟合为一个时段。按 5xx 次数降序展示。概览摘要优先显示错误次数最多的时段。</p>
    <h3>耗时与接口</h3><p>只统计有耗时的记录，按毫秒四舍五入后升序排列，取第 ⌈0.95 × N⌉ 项。路径去除查询参数，将数字、长十六进制串和 UUID 段合并为 :id。请求方法不同则分开统计。</p>
    <p>表头可排序，点击接口可查看具体状态码。复盘导出包含当前时段的所有接口，不受搜索框影响。仅凭访问日志无法确认故障根因。</p>`);
}
function download(){
  const s=stats, chosen=+$('range').value;
  const asCode=val=>'\x60'+val.replaceAll('\x60','%60').replaceAll('|','%7C')+'\x60';
  const md=['# TraceLens · Nginx 日志复盘', '', data.demo?'**模拟选课日志，非生产事故。**':'本地访问日志分析。','',
    period(start,end,true)+'（UTC+8，左闭右开）','',
    '请求 '+fmt(s.count)+' 次，5xx '+fmt(s.errors)+' 次（'+pct(s.errors,s.count)+'），4xx '+fmt(s.client)+' 次。P95 '+(s.timed?fmt(s.p95)+' ms':'缺少数据')+'，耗时覆盖率 '+pct(s.timed,s.count)+'。全文件未解析 '+data.skipped+' 行。','',
    '## 异常时段','', '判定规则为每分钟至少 '+data.minimum+' 次请求，且 5xx 比例达到 '+data.threshold+'%。',''];
  if(!sortedEvents.length)md.push('没有满足规则的时段。');
  for(const e of chosen?[windows[chosen]]:sortedEvents){
    const r=insight(e);
    md.push('- '+period(e.start,e.end,true)+'，5xx 共 '+e.errors+' 次，占请求的 '+r.rate+'。'+asCode(r.method+' '+r.path)+' 占本时段 5xx 的 '+r.share+'。');
  }
  md.push('','## 接口统计','','|接口|请求量|5xx|5xx 占比|P95 (ms)|','|---|---:|---:|---:|---:|');
  for(const r of [...rows].sort((a,b)=>b.errors-a.errors))md.push('|'+[asCode(data.routes[r.id].join(' ')),r.count,r.errors,pct(r.errors,r.count),r.p95??'—'].join('|')+'|');
  md.push('','## 待验证事项','','访问日志仅能证明错误分布。根因、处理过程与恢复情况需要另行核实。','','- [ ] 核对同一时段的 Nginx 错误日志和应用日志。','- [ ] 核对上游服务的延迟、资源占用和发布记录。','- [ ] 补充处理动作、责任人及恢复验证结果。');
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([md.join('\n')],{type:'text/markdown;charset=utf-8'}));
  a.download='TraceLens-'+start+'.md';document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
$('range').onchange=render;
$('help').onclick=$('details').onclick=help;
$('close').onclick=()=>$('dialog').close();
$('download').onclick=download;
$('search').oninput=table;
$('more').onclick=()=>switchTab(1);
document.querySelector('nav').onclick=e=>{const b=e.target.closest('button');if(b)switchTab(+b.dataset.tab);};
$('events').onclick=e=>{const b=e.target.closest('[data-window]');if(b)choose(+b.dataset.window);};
$('table').onclick=e=>{
  const b=e.target.closest('[data-sort]'),tr=e.target.closest('[data-id]');
  if(b){order=sort===b.dataset.sort?-order:-1;sort=b.dataset.sort;table();}
  if(tr)routeDialog(+tr.dataset.id);
};
window.addEventListener('resize',()=>{if(!tab)plot();});
render();
