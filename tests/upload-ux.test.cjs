const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'..','chat-overlay/upload-ux.js'),'utf8');
function fixture(){
  const nodes=[],timers=[];
  function element(){
    const children=new Map(),classes=new Set();
    return {style:{},textContent:'',removed:false,classList:{add(...c){c.forEach(v=>classes.add(v))},remove(...c){c.forEach(v=>classes.delete(v))},contains(v){return classes.has(v)}},
      setAttribute(){},querySelector(s){if(!children.has(s))children.set(s,element());return children.get(s)},
      replaceChildren(...v){this.children=v},remove(){this.removed=true},querySelectorAll(){return []},
      insertAdjacentElement(_where,el){nodes.push(el)},closest(){return this}};
  }
  const compose=element(),window={MedsiOverlayTransport:{upload:async()=>({ok:true})}};
  const document={head:{appendChild(){}},body:element(),createElement:element,querySelector:()=>compose,querySelectorAll:()=>[]};
  vm.runInNewContext(source,{window,document,MutationObserver:class{observe(){}},setTimeout:f=>{timers.push(f);return timers.length},clearTimeout(){}});
  return {api:window.MedsiUploadUX,compose,nodes,timers};
}
test('batch stays visible across files and message confirmation, with nondecreasing real progress',()=>{
  const {api,compose,nodes,timers}=fixture();
  const status=api.beginBatch([{size:100,type:'video/mp4'},{size:100,type:'image/jpeg'}],compose),el=nodes[0];
  const label=el.querySelector('.medsi-upload-label'),fill=el.querySelector('.medsi-upload-fill');
  assert.equal(el.classList.contains('is-indeterminate'),true);
  status.progress(0,50);assert.equal(fill.style.width,'24%');
  status.progress(0,20);assert.equal(fill.style.width,'24%');
  status.progress(0,100);status.progress(1,100);assert.equal(fill.style.width,'96%');
  status.confirm();assert.equal(label.textContent,'Завершаем отправку…');assert.equal(el.removed,false);
  status.done();assert.equal(label.textContent,'Отправлено');assert.equal(fill.style.width,'100%');
  timers.at(-1)();assert.equal(el.removed,true);
});
test('failed batch offers a single retry, and replacing a batch removes its old indicator',()=>{
  const {api,compose,nodes}=fixture();let retried=0;
  const status=api.beginBatch([{size:10,type:'video/mp4'}],compose);
  status.fail(()=>retried++,()=>{});
  const el=nodes[0];assert.equal(el.classList.contains('is-paused'),true);
  el.querySelector('.medsi-upload-actions').children[0].onclick();assert.equal(retried,1);assert.equal(el.removed,true);
  api.beginBatch([{size:10,type:'video/mp4'}],compose);api.beginBatch([{size:20,type:'video/mp4'}],compose);
  assert.equal(nodes[1].removed,true);assert.equal(nodes[2].removed,false);
});
