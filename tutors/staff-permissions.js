(function(root,factory){
  const permissions=factory();
  if(typeof module==='object'&&module.exports)module.exports=permissions;
  else if(root)root.MedsiStaffPermissions=permissions;
})(typeof window==='undefined'?null:window,function(){
  'use strict';
  const common=['calendar','patients','phones','therapy','notifications'];
  const manage=['chats','dailyReports','archive','directory','manage'];
  const matrix=Object.freeze({
    educator:Object.freeze([...common,...manage,'therapySubmit']),
    doctor:Object.freeze([...common,'discharge','archive','directory','therapyView']),
    psychologist:Object.freeze([...common,'discharge','therapySubmit']),
    administrator:Object.freeze([...common,...manage,'discharge','accounts','therapyView','therapySubmit'])
  });
  const roleOf=profile=>profile==='director'?'doctor':profile;
  const can=(role,feature)=>Object.hasOwn(matrix,roleOf(role))&&matrix[roleOf(role)].includes(feature);
  const reportKinds=role=>['morning','evening','psychology'].filter(kind=>canSubmitReport(role,kind));
  const canSubmitReport=(role,kind)=>kind==='psychology'?can(role,'therapySubmit'):['morning','evening'].includes(kind)&&can(role,'dailyReports');
  const canEditReport=(role,kind)=>can(role,'manage')&&['morning','evening','psychology'].includes(kind);
  return Object.freeze({roleOf,can,canSubmitReport,canEditReport,reportKinds});
});
