import { getAuthenticatedUser } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
import { InputError } from '@stakeout/core/grid';
import { getOfficeWorkOrder } from '@stakeout/core/officeRuntime';
import { officeSpecialistReportHtml, officeSpecialistReportMarkdown } from '@stakeout/core/officeReporting';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req:Request,context:{params:Promise<{id:string}>}) {
  try {
    const user=await getAuthenticatedUser();
    const order=await getOfficeWorkOrder(user.id,(await context.params).id);
    if(!order?.specialistReport)throw new InputError('A completed specialist report is not available for this assignment.',404);
    const format=new URL(req.url).searchParams.get('format')??'html';
    if(format!=='html'&&format!=='markdown')throw new InputError('Choose HTML or Markdown.');
    const extension=format==='html'?'html':'md';
    const content=format==='html'?officeSpecialistReportHtml(order.specialistReport):officeSpecialistReportMarkdown(order.specialistReport);
    return new Response(content,{headers:{'Content-Type':format==='html'?'text/html; charset=utf-8':'text/markdown; charset=utf-8','Content-Disposition':`attachment; filename="stakeout-${order.specialistReport.specialist}-${order.id}.${extension}"`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"}});
  }catch(error){return errorResponse(error);}
}
