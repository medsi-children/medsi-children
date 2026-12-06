const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'..','chat-overlay/voice-composer.js'),'utf8');
function setup({delayed=false}={}){
  const events=new Map(),calls=[],errors=[],tracks={stops:0};
  function el(){return {children:[],classList:{add(){},remove(){},toggle(){}},setAttribute(){},addEventListener(){},append(...a){this.children.push(...a)},appendChild(a){this.append(a)},replaceChildren(){this.children=[]},insertAdjacentElement(_,a){this.panel=a},remove(){}}}
  const composer=el(),window={addEventListener(){},removeEventListener(){}},document={hidden:false,createElement:el,addEventListener(k,f){events.set(k,f)},removeEventListener(){}};
  let context={profile:'synthetic'},resolvePermission,reject=true;
  const stream={getTracks:()=>[{stop(){tracks.stops++}}]};
  class MediaRecorder{
    static isTypeSupported(v){return v==='audio/mp4'}
    constructor(_,opts){this.mimeType=opts.mimeType;this.state='inactive'}
    start(){this.state='recording'}
    stop(){this.state='inactive';this.ondataavailable?.({data:{size:4,type:'audio/mp4'}});this.onstop?.()}
  }
  class File{constructor(chunks,name,opts){this.size=chunks.reduce((n,c)=>n+c.size,0);this.name=name;this.type=opts.type}}
  vm.runInNewContext(source,{window,document,MediaRecorder,File,navigator:{mediaDevices:{getUserMedia:()=>delayed?new Promise(r=>{resolvePermission=()=>r(stream)}):Promise.resolve(stream)}},URL:{createObjectURL:()=> 'blob:synthetic',revokeObjectURL(){}},setInterval:()=>1,clearInterval(){},crypto:{randomUUID:()=> 'voice-test-id'}});
  const widget=window.MedsiVoiceComposer.mount({composer,getContext:()=>context,canStart:()=>true,onError:e=>errors.push(e),send:async(file,id,c)=>{calls.push({file,id,c});if(reject)throw Error('synthetic failure')}});
  return {widget,composer,calls,errors,tracks,events,document,allow:()=>resolvePermission?.(),success:()=>{reject=false},switchProfile:()=>{context={profile:'other'}}};
}
const flush=()=>new Promise(r=>setImmediate(r));
test('voice is reviewed before upload, releases microphone and retries same file and id',async()=>{
  const h=setup(),mic=h.composer.children[0],actions=h.composer.panel.children[2],submit=actions.children[2];
  mic.onclick();await flush();assert.equal(h.widget.hasDraft(),true);assert.equal(h.calls.length,0);
  mic.onclick();assert.equal(h.tracks.stops,1);assert.equal(h.calls.length,0);assert.equal(submit.hidden,false);
  await submit.onclick();assert.equal(h.calls.length,1);assert.equal(h.widget.hasDraft(),true);
  h.success();await submit.onclick();assert.equal(h.calls.length,2);assert.equal(h.calls[0].file,h.calls[1].file);assert.equal(h.calls[0].id,h.calls[1].id);assert.equal(h.widget.hasDraft(),false);assert.equal(h.tracks.stops,1);
});
test('late microphone permission after navigation is released and cannot create a draft',async()=>{
  const h=setup({delayed:true});h.composer.children[0].onclick();h.switchProfile();h.widget.reset();h.allow();await flush();
  assert.equal(h.tracks.stops,1);assert.equal(h.widget.hasDraft(),false);assert.equal(h.calls.length,0);
});
test('backgrounding stops microphone and retains review without sending',async()=>{
  const h=setup();h.composer.children[0].onclick();await flush();h.document.hidden=true;h.events.get('visibilitychange')();
  assert.equal(h.tracks.stops,1);assert.equal(h.widget.hasDraft(),true);assert.equal(h.calls.length,0);assert.equal(h.composer.panel.children[2].children[2].hidden,false);h.widget.dispose();
});
