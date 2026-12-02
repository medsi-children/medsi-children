(function(){
  if(window.MedsiStaffPreview)return;
  'use strict';
  const staffRole=window.MedsiStaffRole||'educator';
  const specialist=staffRole==='administrator';
  const DIRECTOR_KEY='medsi_doctor_only_session_v1';
  const PROFILE_KEY='medsi_team_profile_session_v1'+(staffRole==='educator'?'':'_'+staffRole);
  const TUTOR_KEY='medsi_tutor_session_v1'+(specialist?'_administrator':'');
  const nativeFetch=window.fetch.bind(window);
  function tutorToken(){
    try{const selection=window.MedsiTeamRoute?JSON.parse(localStorage.getItem('medsi_team_session_v1')||'null'):null;const team=selection?.role===staffRole?selection.token:'';const profile=localStorage.getItem(PROFILE_KEY);const director=staffRole==='doctor'?localStorage.getItem(DIRECTOR_KEY):'';if(window.MedsiTeamRoute)return {token:String(team||''),staff:staffRole!=='educator'};if(profile)return {token:String(profile),staff:staffRole!=='educator'};return {token:String(director||localStorage.getItem(TUTOR_KEY)||'').trim(),staff:!!director||specialist}}catch(_){return {token:'',staff:false}}
  }
  window.fetch=function(input,init){
    // This compatibility shim only attaches the educator token to same-origin
    // Timeweb push subscription requests. It NEVER redirects to another host.
    try{
      const raw=typeof input==='string'?input:String(input&&input.url||'');
      const url=new URL(raw,window.location.origin);
      if(url.origin===window.location.origin &&
         (url.pathname==='/push/subscribe'||url.pathname==='/push/unsubscribe') &&
         init&&typeof init.body==='string'){
        const body=JSON.parse(init.body);
        if(String(body?.role||'').toLowerCase()==='educator'){
          const {token,staff}=tutorToken();
          if(token)return nativeFetch(input,{...init,body:JSON.stringify({...body,...(staff?{staffSession:token}:{tutorToken:token})})});
        }
      }
    }catch(_){/* leave original request unmodified */}
    return nativeFetch(input,init);
  };
})();
