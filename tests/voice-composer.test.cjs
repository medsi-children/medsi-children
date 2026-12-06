const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'..','chat-overlay/voice-composer.js'),'utf8');
function setup({delayed=false}={}){
  const events=new Map(),calls=[],errors=[],tracks={stops:0};
  function el(){const handlers=new Map(),attrs={};return {children:[],style:{},dataset:{},attrs,handlers,paused:true,duration:2,currentTime:0,classList:{add(){},remove(){},toggle(){}},setAttribute(k,v){attrs[k]=v},addEventListener(k,f){handlers.set(k,f)},append(...a){this.children.push(...a)},appendChild(a){this.append(a)},replaceChildren(){this.children=[]},remove(){},load(){},play(){this.paused=false;handlers.get('play')?.();return Promise.resolve()},pause(){this.paused=true;handlers.get('pause')?.()}}}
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
  return {api:window.MedsiVoiceComposer,widget,composer,calls,errors,tracks,events,document,allow:()=>resolvePermission?.(),success:()=>{reject=false},switchProfile:()=>{context={profile:'other'}}};
}
const flush=()=>new Promise(r=>setImmediate(r));
test('voice is reviewed before upload, releases microphone and retries same file and id',async()=>{
  const h=setup(),mic=h.composer.children[0],actions=h.composer.children[1].children[2],submit=actions.children[2];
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
  assert.equal(h.tracks.stops,1);assert.equal(h.widget.hasDraft(),true);assert.equal(h.calls.length,0);assert.equal(h.composer.children[1].children[2].children[2].hidden,false);h.widget.dispose();
});

test('compact custom player uses real duration, seek, play/pause and exclusive playback',()=>{
  const h=setup(),one=h.api.player('blob:one'),two=h.api.player('blob:two');
  const [toggle,body,audio]=one.children,[timeline,time]=body.children,seek=timeline.children[1];
  assert.equal(audio.hidden,true);assert.notEqual(audio.controls,true);assert.equal(time.textContent,'0:02');
  toggle.onclick();assert.equal(audio.paused,false);assert.equal(toggle.attrs['aria-label'],'Пауза');
  seek.value='500';seek.handlers.get('input')();assert.equal(audio.currentTime,1);assert.equal(time.textContent,'0:01');
  two.children[0].onclick();assert.equal(audio.paused,true);assert.equal(two.children[2].paused,false);
  h.api.pauseAll();assert.equal(two.children[2].paused,true);
  audio.handlers.get('ended')();assert.equal(audio.currentTime,0);assert.equal(time.textContent,'0:02');
  audio.handlers.get('error')();assert.equal(toggle.attrs['aria-label'],'Повторить воспроизведение');toggle.onclick();assert.equal(audio.paused,false);
});

test('voice mode replaces the entire original composer in both panels, including ID-styled send controls',()=>{
  const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
  const css=read('chat-overlay/voice-composer.css');
  const active=['#parentChatCompose.medsi-voice-enabled.is-voice-active','.educator-exact-clone #screenChatThread .chat-compose.medsi-voice-enabled.is-voice-active'];
  for(const scope of active){
    assert.ok(css.includes(scope+'{display:flex!important')||css.includes(scope+','));
    assert.ok(css.includes(scope+'>:not(.medsi-voice-draft)'));
    assert.ok(css.includes(scope+'>.medsi-voice-draft:not([hidden])'));
  }
  assert.match(css,/>:not\(\.medsi-voice-draft\)\{display:none!important\}/);
  assert.match(css,/\.medsi-voice-draft:not\(\[hidden\]\)\{display:flex!important;flex:1 1 100%!important;width:100%!important/);
  assert.match(css,/grid-template-columns:none!important;grid-template-areas:none!important/);
  for(const page of ['index.html','tutors.html'])assert.ok(read(page).includes('voice-composer.css?v=20261206-single-row-1'));
});
