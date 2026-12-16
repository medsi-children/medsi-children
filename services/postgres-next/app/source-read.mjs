// Retry one transient failure on idempotent reads only. Never replay a write,
// token exchange, permission error or invalid response. Long waits belong to
// the next scheduled cycle, not the current patient request.
export async function sourceRead(send, sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))){
  let response,delay=300;
  try{
    response=await send();
  }catch(error){
    if(!['TimeoutError','TypeError','NetworkError'].includes(error?.name))throw error;
  }
  if(response){
    if(![408,429,500,502,503,504].includes(response.status))return response;
    const after=response.headers?.get?.('retry-after');
    if(after){
      const ms=/^\d+$/.test(after)?Number(after)*1000:Date.parse(after)-Date.now();
      if(!Number.isFinite(ms)||ms>1500)return response;
      delay=Math.max(delay,ms);
    }
    await response.body?.cancel?.();
  }
  await sleep(delay);
  return send();
}
