import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {renderAdaptiveStudio} from '@/lib/private-reports/renderAdaptiveStudio';
import {privateReportConfiguration} from '@/lib/privateReportAccess';
export const dynamic='force-dynamic';
export const maxDuration=45;
const allowed=new Set(["ecc39facc2d9b412c56366d4afdda7e36d21654a357c7484b729de692be0b86f","da0439afc846af0ac8e27adc8c4bfd31c6992e1d989b3a8509bd6609488f579c","ddf0a74c4198022c9bce86517ff22971bfaf97c4546f9b0a21169257fabe37f8","a27989e48514440dbe0977826e029f794c8d7afcb14a755ade44fc1737cec9b5","795109268014a1a77bdc28616408af4a69d1f8466f23026b4f56fa03421e9b6e","e808dc043e1bc6020715826664ed45812ab2e45bc6d42ee2bd6833b20cd33e32"]);
export async function GET(req:Request){
 const url=new URL(req.url),key=url.searchParams.get('key')||'',conf=privateReportConfiguration();
 if(process.env.VERCEL_ENV!=='preview'||!process.env.STUDIO_PREVIEW_DATABASE_URL||!conf||!allowed.has(createHash('sha256').update(key).digest('hex')))return new Response(null,{status:404});
 const scanId=key.split('-')[0];
 const {body}=await renderAdaptiveStudio({ownerId:conf.ownerId,scanId},'static');
 const parts=body.split('<script nonce="static" type="application/json" id="report-payload">');
 const [json,other]=parts[1].split('</script>\n  <script nonce="static">');
 const payload=JSON.parse(json);
 payload.scan.share='#overview';
 payload.reviewed=null;
 for(const p of payload.scan.pins){p.receipt=null;p.video=null}
 for(const s of payload.history||[])s.share='#overview';
 const text=url.searchParams.has('shell')?parts[0]+'<script nonce="static" type="application/json" id="report-payload">__REPORT_DATA__</script><script nonce="static">'+other:JSON.stringify(payload);
 const bytes=gzipSync(text).toString('base64');
 const size=160000,offset=Number(url.searchParams.get('part')||0)*size;
 return Response.json({length:bytes.length,chunk:bytes.slice(offset,offset+size)},{headers:{'Cache-Control':'private, no-store','X-Robots-Tag':'noindex','Referrer-Policy':'no-referrer'}});
}