
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const source=fs.readFileSync(require.resolve('../extension/runner.js'),'utf8');
const manifest=require('../extension/manifest.json');
const retry='もう1回 人生をやり直す', hard='パイロット人生スロット・むずかしい';
async function harness(saved={}) {
  let now=0,pending=0,actions=[],buttons=[],writes=[],queue=[],ping,body={innerText:''},field=null;
  const button=(id,scope,label,screen=null)=>({id,disabled:false,isConnected:true,innerText:label,getClientRects:()=>[1],getAttribute:()=>null,closest:s=>s===scope?(screen||true):null,click:()=>actions.push(label)});
  const element=()=>({value:'',disabled:true,addEventListener(_type,f){this.handle=f},focus(){}});
  const start=element(),stop=element(),player=element(),target={...element(),value:'100',get valueAsNumber(){return this.value === '' ? NaN : Number(this.value)}},status={textContent:''};
  const ui={getElementById:id=>({start,stop,player,target})[id],querySelector:()=>status};
  const document={body,querySelector:q=>q==='input#nm'?field:null,createElement:()=>({style:{},attachShadow:()=>ui}),documentElement:{append(){}},querySelectorAll:()=>buttons,createTreeWalker:()=>({nextNode:()=>null})};
  const window={addEventListener(){}};window.top=window;
  vm.runInNewContext(source,{window,document,Event:class{constructor(type){this.type=type}},chrome:{storage:{local:{get:async()=>saved,set:async v=>writes.push({...v})}}},queueMicrotask:f=>queue.push(f),
    NodeFilter:{SHOW_TEXT:4},performance:{now:()=>now},getComputedStyle:()=>({visibility:'visible'}),MutationObserver:class{constructor(f){ping=f}observe(){}},setTimeout:(_f,ms)=>{pending=ms;return 1},clearTimeout(){}});
  await new Promise(setImmediate);
  function advance(at,list,txt=''){now=at;buttons=list;body.innerText=txt;if(!queue.length) ping();while(queue.length)queue.shift()();return pending;}
  function first(at=10,maxLength=20){field={...button('nm','#s0','名前'),value:'',maxLength,events:[],dispatchEvent(e){this.events.push(e.type)}};return advance(at,[button('go','#s0','はじめる 1回目の人生'),button('hard','#s0','むずかしい 0.0005%')],'100万人に5人');}
  function result(at,n,v,mode=hard){return advance(at,[button('again','#s5',retry,{innerText:n+'回目の人生\nシンクロ率（上位 100%）\n'+v})],mode);}
  return {start,stop,player,target,status,actions,writes,advance,first,result,button,get field(){return field}};
}
test('extension version, site scope and local storage only',()=>{assert.equal(manifest.version,'1.2.1');assert.deepEqual(manifest.permissions,['storage']);assert.deepEqual(manifest.content_scripts[0].matches,['https://eva-pilot-slot.pages.dev/*']);});
test('restores saved name, validates, persists and actually fills custom name',async()=>{
  const h=await harness({pilotSlotPlayerName:'前回'});
  assert.equal(h.player.value,'前回');assert.equal(h.start.disabled,false);
  for(const invalid of ['   ','<img src=x>','x"y']){
    h.player.value=invalid;h.start.handle();assert.match(h.status.textContent,/名前を入力/);assert.equal(h.actions.length,0);
  }
  h.player.value='  新しい名前  ';h.start.handle();h.first();
  assert.equal(h.field.value,'新しい名前');assert.equal(h.player.disabled,true);
  assert.deepEqual(h.field.events,['input','change']);
  assert.deepEqual(h.writes,[{pilotSlotPlayerName:'新しい名前',pilotSlotStopRate:100}]);
  assert.match(h.actions.at(-1),/はじめる/);
  h.stop.handle();assert.equal(h.player.disabled,false);
  h.player.value='長すぎる';h.start.handle();h.first(20,2);
  assert.match(h.status.textContent,/上限/);assert.equal(h.start.disabled,false);
});
test('ignores old results and intermediate 100; retries 99.9, rejection and overtime; halts at hard final 100',async()=>{
  const h=await harness();h.player.value='新規';h.start.handle();
  h.result(10,1,'100%');assert.equal(h.actions.at(-1),retry);assert.doesNotMatch(h.status.textContent,/達成/);
  h.first(20);
  const spin=h.button('spin','#s1','回す');
  assert.equal(h.advance(30,[spin],'シンクロ率\n100%'),30);
  h.advance(59,[spin]);assert.equal(h.actions.filter(x=>x==='回す').length,1);
  h.advance(60,[spin]);assert.equal(h.actions.filter(x=>x==='回す').length,2);
  spin.disabled=true;h.advance(61,[spin]);assert.equal(h.actions.filter(x=>x==='回す').length,2);
  h.advance(70,[h.button('tgo','#s4','延長戦へ')]);assert.equal(h.actions.at(-1),'延長戦へ');
  h.advance(80,[h.button('bgo2','#s7','出撃')]);assert.equal(h.actions.at(-1),'出撃');
  h.result(100,2,'最終選考落選');assert.match(h.status.textContent,/1周.*最終選考落選/);
  h.first(110);h.result(120,3,'99.9%');assert.match(h.status.textContent,/2周.*99.9/);
  h.first(130);const n=h.actions.length;h.result(140,4,'100.0％');
  assert.match(h.status.textContent,/達成：最終シンクロ率 100％/);assert.equal(h.actions.length,n);
});

(function extra() {
test('stop line persists; below and rejection retry; equality and above stop',async()=>{
  const h=await harness({pilotSlotPlayerName:'テスト',pilotSlotStopRate:50.5});
  assert.equal(h.target.value,'50.5');
  for(const invalid of ['','-0.1','100.1','50.55']){
    h.target.value=invalid; h.start.handle(); assert.match(h.status.textContent,/停止ライン/); assert.equal(h.writes.length,0);
  }
  h.target.value='50.5';h.start.handle();assert.equal(h.target.disabled,true);assert.equal(h.writes.at(-1).pilotSlotStopRate,50.5);
  h.first();h.result(30,1,'50.4%');assert.equal(h.actions.at(-1),retry);
  h.first(40);const n=h.actions.length;h.result(50,2,'50.5%');
  assert.equal(h.actions.length,n);assert.match(h.status.textContent,/達成.*50.5％/);assert.equal(h.target.disabled,false);
  h.target.value='0';h.start.handle();h.result(55,2,'50.5%');h.first(60);h.result(70,3,'最終選考落選');assert.equal(h.actions.at(-1),retry);
  h.first(80);const z=h.actions.length;h.result(90,4,'0%');assert.equal(h.actions.length,z);assert.match(h.status.textContent,/達成.*0％/);
  const high=await harness();high.player.value='別名';high.target.value='50';high.start.handle();high.first();high.result(20,1,'51%');assert.match(high.status.textContent,/達成.*51％/);
});
})();

test('hard final 400% is recorded once and never retried at target 100',async()=>{
  const h=await harness();h.player.value='Pilot';h.start.handle();h.first();
  const before=h.actions.length;
  h.advance(30,[h.button('again','#s5',retry,{innerText:'1回目の人生\nシンクロ率\n400.0%'})],hard);
  assert.match(h.status.textContent,/達成.*400.*1周/);
  assert.equal(h.actions.length,before);
});
test('out-of-range final values fail closed',async()=>{
  const h=await harness();h.player.value='Pilot';h.start.handle();h.first();
  const before=h.actions.length;h.result(30,1,'400.1%');
  assert.match(h.status.textContent,/読み取れず停止/);assert.equal(h.actions.length,before);
});
