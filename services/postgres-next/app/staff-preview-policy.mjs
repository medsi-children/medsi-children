// Preview grants never authenticate writes, push, media or legacy API methods.
const lab=new Set(['/admin/reports/dashboard','/staff/child-report-history','/staff/therapy/current','/staff/therapy/history','/admin/reports/history-review','/admin/roster','/admin/name-variants','/parents','/broadcast/preview','/admin/parent-directory','/chats','/parent-delete/pending']);
const doctors=new Set(['/educator-session','/educator-patients','/educator-calendar','/educator-calendar/staff','/educator-calendar/shift','/session','/calendar','/calendar/staff','/calendar/shift','/patients','/patient-history','/plan-history','/history-documents','/history-document','/patient-documents','/patient-document','/phones','/reports','/parent-directory']);
export const allowStaffPreviewLab=(method,path)=>method==='GET'&&(lab.has(path)||/^\/threads\/(?:[78])?\d{10}$/.test(path));
export const allowStaffPreviewDoctors=(method,path)=>method==='GET'&&doctors.has(path);
