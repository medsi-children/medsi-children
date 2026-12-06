const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'..','chat-overlay/voice-composer.js'),'utf8');
function setup({delayed=false,slowSend=false,ordinaryControls=false}={}){
  const events=new Map(),windowEvents=new Map(),calls=[],errors=[],tracks={stops:0};let hasText=false;
  function el(){const handlers=new Map(),attrs={},classes=new Set();return {children:[],style:{},dataset:{},attrs,handlers,paused:true,duration:2,currentTime:0,classList:{add(...v){v.forEach(x=>classes.add(x))},remove(...v){v.forEach(x=>classes.delete(x))},toggle(v,on){if(on)classes.add(v);else classes.delete(v)},contains(v){return classes.has(v)}},setAttribute(k,v){attrs[k]=v},addEventListener(k,f){handlers.set(k,f)},append(...a){this.children.push(...a)},appendChild(a){this.append(a)},replaceChildren(){this.children=[]},remove(){},load(){},play(){this.paused=false;handlers.get('play')?.();return Promise.resolve()},pause(){this.paused=true;handlers.get('pause')?.()}}}
  const composer=el(),window={PointerEvent:function(){},addEventListener(k,f){windowEvents.set(k,f)},removeEventListener(k){windowEvents.delete(k)}},document={hidden:false,createElement:el,addEventListener(k,f){events.set(k,f)},removeEventListener(){}};
  if(ordinaryControls){composer.append(el(),el(),el());}
  let context={profile:'synthetic'},resolvePermission,rejectPermission,resolveSend,reject=true;
  const stream={getTracks:()=>[{stop(){tracks.stops++}}]};
  class MediaRecorder{
    static isTypeSupported(v){return v==='audio/mp4'}
    constructor(_,opts){this.mimeType=opts.mimeType;this.state='inactive'}
    start(){this.state='recording'}
    stop(){this.state='inactive';this.ondataavailable?.({data:{size:4,type:'audio/mp4'}});this.onstop?.()}
  }
  class File{constructor(chunks,name,opts){this.size=chunks.reduce((n,c)=>n+c.size,0);this.name=name;this.type=opts.type}}
  vm.runInNewContext(source,{window,document,MediaRecorder,File,navigator:{mediaDevices:{getUserMedia:()=>delayed?new Promise((r,j)=>{resolvePermission=()=>r(stream);rejectPermission=()=>j(Object.assign(Error('denied'),{name:'NotAllowedError'}))}):Promise.resolve(stream)}},URL:{createObjectURL:()=> 'blob:synthetic',revokeObjectURL(){}},setInterval:()=>1,clearInterval(){},crypto:{randomUUID:()=> 'voice-test-id'}});
  const widget=window.MedsiVoiceComposer.mount({composer,hasContent:()=>hasText,getContext:()=>context,canStart:()=>true,onError:e=>errors.push(e),send:async(file,id,c)=>{calls.push({file,id,c});if(slowSend)await new Promise(r=>{resolveSend=r});if(reject)throw Error('synthetic failure')}});
  return {api:window.MedsiVoiceComposer,widget,composer,calls,errors,tracks,events,document,windowEvents,setText(v){hasText=v;widget.sync()},allow:()=>resolvePermission?.(),deny:()=>rejectPermission?.(),success:()=>{reject=false;resolveSend?.()},switchProfile:()=>{context={profile:'other'}}};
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

test('recording and ordinary layers share a stable grid, with reversible CSS transitions',()=>{
  const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
  const css=read('chat-overlay/voice-composer.css');
  const active=['#parentChatCompose.medsi-voice-enabled','.educator-exact-clone #screenChatThread .chat-compose.medsi-voice-enabled'];
  for(const scope of active){
    assert.ok(css.includes(scope+'.is-voice-active>.medsi-voice-ordinary'));
    assert.ok(css.includes(scope+'>.medsi-voice-draft[hidden]'));
    assert.ok(css.includes(scope+'>.medsi-voice-draft[data-layout="holding"]'));
  }
  assert.match(css,/grid-template-rows:minmax\(48px,auto\)!important/);
  assert.match(css,/\.medsi-voice-draft\[hidden\]\{display:flex!important;opacity:0!important;visibility:hidden!important/);
  assert.match(css,/visibility 0s linear \.2s!important/);
  for(const page of ['index.html','tutors.html'])assert.ok(read(page).includes('voice-composer.css?v=20261206-permission-flow-1'));
});

test('holding microphone keeps the original mic visible and sends on release, short tap retains manual review',async()=>{
  const h=setup(),mic=h.composer.children[0],panel=h.composer.children[1],stop=panel.children[2].children[1];
  const ev=(timeStamp)=>({pointerId:1,isPrimary:true,button:0,timeStamp,preventDefault(){}});
  mic.handlers.get('pointerdown')(ev(100));await flush();
  assert.equal(panel.dataset.mode,'recording');assert.equal(stop.hidden,true);
  assert.equal(h.composer.classList.contains('is-voice-holding'),true);assert.equal(mic.classList.contains('is-voice-recording'),true);
  h.success();h.windowEvents.get('pointerup')(ev(800));await flush();
  assert.equal(panel.dataset.mode,'idle');assert.equal(h.tracks.stops,1);assert.equal(h.calls.length,1);
  assert.equal(h.composer.classList.contains('is-voice-holding'),false);
  mic.handlers.get('pointerdown')(ev(1000));await flush();h.windowEvents.get('pointerup')(ev(1100));
  assert.equal(panel.dataset.mode,'recording');assert.equal(stop.hidden,false);stop.onclick();assert.equal(panel.dataset.mode,'review');assert.equal(h.calls.length,1);
  h.widget.dispose();
});
test('first permission grant after an interrupted hold starts manual recording without another press',async()=>{
  const h=setup({delayed:true}),mic=h.composer.children[0],panel=h.composer.children[1],stop=panel.children[2].children[1];
  const ev=timeStamp=>({pointerId:1,isPrimary:true,button:0,timeStamp,preventDefault(){}});
  mic.handlers.get('pointerdown')(ev(0));
  assert.equal(panel.dataset.mode,'requesting');assert.equal(panel.hidden,true);
  assert.equal(mic.classList.contains('is-voice-recording'),false);
  h.windowEvents.get('pointerup')(ev(500));
  assert.equal(panel.dataset.mode,'requesting');assert.equal(panel.hidden,true);
  h.allow();await flush();
  assert.equal(panel.dataset.mode,'recording');assert.equal(panel.hidden,false);
  assert.equal(stop.hidden,false);assert.equal(h.calls.length,0);
  stop.onclick();assert.equal(panel.dataset.mode,'review');assert.equal(h.tracks.stops,1);
  h.widget.reset();
  mic.handlers.get('pointerdown')(ev(1000));h.windowEvents.get('pointerup')(ev(1500));h.allow();await flush();
  assert.equal(h.widget.hasDraft(),false);assert.equal(h.tracks.stops,2);assert.equal(h.calls.length,0);
});

test('text and attachments reserve the shared action for send, empty input restores mic',()=>{
  const h=setup(),mic=h.composer.children[0];assert.equal(h.composer.classList.contains('is-send-mode'),false);
  h.setText(true);assert.equal(h.composer.classList.contains('is-send-mode'),true);assert.equal(mic.disabled,true);
  mic.onclick();assert.equal(h.widget.hasDraft(),false);
  h.setText(false);assert.equal(h.composer.classList.contains('is-send-mode'),false);assert.equal(mic.disabled,false);
});

test('permission acquisition has no misleading permission banner; selection is blocked only during a hold',async()=>{
  const h=setup({delayed:true}),mic=h.composer.children[0],panel=h.composer.children[1];
  let prevented=0;const ev={pointerId:1,isPrimary:true,button:0,timeStamp:0,preventDefault(){prevented++}};
  mic.handlers.get('pointerdown')(ev);
  assert.equal(panel.children[0].textContent,'');assert.equal(panel.hidden,true);assert.equal(panel.children[2].children[1].hidden,true);
  const before=prevented;h.events.get('selectstart')(ev);h.events.get('touchmove')(ev);assert.equal(prevented,before+2);
  h.widget.reset();h.events.get('selectstart')(ev);assert.equal(prevented,before+2);
  h.allow();await flush();assert.equal(h.tracks.stops,1);
});
test('pointer cancel never auto-sends and left swipe discards the recording',async()=>{
  const h=setup(),mic=h.composer.children[0],panel=h.composer.children[1];
  const ev=(timeStamp,clientX)=>({pointerId:1,isPrimary:true,button:0,timeStamp,clientX,preventDefault(){}});
  mic.handlers.get('pointerdown')(ev(0,200));await flush();h.windowEvents.get('pointercancel')(ev(500,200));
  assert.equal(panel.dataset.mode,'review');assert.equal(h.calls.length,0);
  h.widget.reset();mic.handlers.get('pointerdown')(ev(600,200));await flush();h.windowEvents.get('pointerup')(ev(1100,100));
  assert.equal(panel.dataset.mode,'idle');assert.equal(h.calls.length,0);assert.equal(h.tracks.stops,2);
});
test('failed automatic send keeps the same draft available for retry',async()=>{
  const h=setup(),mic=h.composer.children[0],panel=h.composer.children[1];
  const ev=timeStamp=>({pointerId:1,isPrimary:true,button:0,timeStamp,preventDefault(){}});
  mic.handlers.get('pointerdown')(ev(0));await flush();h.windowEvents.get('pointerup')(ev(800));await flush();
  assert.equal(panel.dataset.mode,'review');assert.equal(h.calls.length,1);h.success();
  await panel.children[2].children[2].onclick();assert.equal(h.calls.length,2);assert.equal(h.calls[0].id,h.calls[1].id);assert.equal(h.calls[0].file,h.calls[1].file);
});

test('slow voice send restores normal input immediately with no intermediate sending label',async()=>{
  const h=setup({slowSend:true}),mic=h.composer.children[0],panel=h.composer.children[1];
  const ev=timeStamp=>({pointerId:1,isPrimary:true,button:0,timeStamp,preventDefault(){}});
  mic.handlers.get('pointerdown')(ev(0));await flush();h.windowEvents.get('pointerup')(ev(800));await flush();
  assert.equal(panel.dataset.mode,'sending');assert.equal(panel.hidden,true);
  assert.equal(panel.children[0].textContent,'');assert.equal(h.composer.classList.contains('is-voice-active'),false);
  assert.equal(h.composer.classList.contains('is-voice-pending'),true);assert.equal(h.widget.hasDraft(),true);
  assert.equal(h.calls.length,1);h.success();await flush();
  assert.equal(panel.dataset.mode,'idle');assert.equal(h.widget.hasDraft(),false);assert.equal(h.composer.classList.contains('is-voice-pending'),false);
});
test('new message animation is limited to appended rows, not optimistic confirmation or edits',()=>{
  const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
  for(const name of ['parents/chat-screen.js','chat-overlay/educator-chat.js']){
    const source=read(name),start=source.indexOf('const newest=previousRows.length'),end=source.indexOf('const node=messageNode',start);
    assert.ok(start>=0&&end>start);
    const evaluate=new Function('previousRows','initialMessagesRendered','stick','quietAllNew','m','index','updatedRows','pending','animateInitial','hadMessages',source.slice(start,end)+'return {append,quiet}');
    const row={timestamp:100},rows=[row],newRow={timestamp:200};
    const run=(opts={})=>evaluate(rows,true,opts.stick??true,opts.resync??false,opts.row||newRow,1,[row,newRow],opts.pending??false,false,true);
    assert.equal(run().quiet,false);assert.equal(run({pending:true}).quiet,true);assert.equal(run({resync:true}).quiet,true);assert.equal(run({stick:false}).quiet,true);assert.equal(run({row:{timestamp:50}}).quiet,true);
  }
  assert.match(read('chat-overlay/chat-motion-ui.css'),/@keyframes medsiMessageArrive/);
});

test('holding and release crossfade the same elements and deactivate only hidden controls',async()=>{
  const h=setup({slowSend:true,ordinaryControls:true});
  const [attach,input,send,mic,panel]=h.composer.children;
  assert.equal(panel.hidden,true);assert.equal(panel.inert,true);
  assert.equal(attach.inert,false);assert.equal(input.inert,false);
  const ev=timeStamp=>({pointerId:1,isPrimary:true,button:0,timeStamp,preventDefault(){}});
  mic.handlers.get('pointerdown')(ev(0));await flush();
  assert.equal(panel.hidden,false);assert.equal(panel.inert,false);
  assert.equal(panel.dataset.layout,'holding');
  assert.equal(attach.inert,true);assert.equal(input.inert,true);assert.equal(send.inert,true);
  h.windowEvents.get('pointerup')(ev(800));await flush();
  assert.equal(panel.hidden,true);assert.equal(panel.inert,true);
  assert.equal(panel.dataset.layout,'holding');
  assert.equal(input.inert,false);assert.equal(h.composer.children[3],mic);
  assert.equal(h.calls.length,1);h.success();await flush();
  assert.equal(panel.dataset.mode,'idle');
});

test('permission prompt pointercancel keeps the request but explicit cancellation never starts recording',async()=>{
  const h=setup({delayed:true}),mic=h.composer.children[0],panel=h.composer.children[1];
  const ev=timeStamp=>({pointerId:1,isPrimary:true,button:0,timeStamp,preventDefault(){}});
  mic.handlers.get('pointerdown')(ev(0));h.windowEvents.get('pointercancel')(ev(100));
  assert.equal(panel.dataset.mode,'requesting');assert.equal(panel.hidden,true);assert.equal(mic.disabled,false);
  h.allow();await flush();assert.equal(panel.dataset.mode,'recording');assert.equal(h.calls.length,0);
  h.widget.reset();
  const other=setup({delayed:true}),m=other.composer.children[0],p=other.composer.children[1];
  m.handlers.get('pointerdown')(ev(0));other.windowEvents.get('pointercancel')(ev(100));m.handlers.get('pointerdown')(ev(200));
  other.allow();await flush();assert.equal(p.dataset.mode,'idle');assert.equal(other.tracks.stops,1);assert.equal(other.calls.length,0);
});
test('permission denial and backgrounding return to idle without phantom recording or upload',async()=>{
  const h=setup({delayed:true}),mic=h.composer.children[0],panel=h.composer.children[1];
  const ev=timeStamp=>({pointerId:1,isPrimary:true,button:0,timeStamp,preventDefault(){}});
  mic.handlers.get('pointerdown')(ev(0));h.windowEvents.get('pointercancel')(ev(100));h.deny();await flush();
  assert.equal(panel.hidden,true);assert.equal(panel.dataset.mode,'idle');assert.equal(h.errors.length,1);assert.equal(h.calls.length,0);
  mic.handlers.get('pointerdown')(ev(200));h.windowEvents.get('pointercancel')(ev(300));h.document.hidden=true;h.events.get('visibilitychange')();h.allow();await flush();
  assert.equal(panel.dataset.mode,'idle');assert.equal(h.tracks.stops,1);assert.equal(h.calls.length,0);
});
