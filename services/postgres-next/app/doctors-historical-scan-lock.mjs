// Historic import and yearly finance scans share a low-priority process lane.
// Interactive document refreshes and API responses never acquire this lock.
let tail=Promise.resolve();
export function withDoctorsHistoricalScan(task){
  const run=tail.then(task,task);
  tail=run.catch(()=>{});
  return run;
}
