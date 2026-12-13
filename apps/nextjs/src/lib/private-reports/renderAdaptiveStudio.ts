import 'server-only';
import {db} from '@stakeout/db';
import {scanPageReport} from '@/lib/reports';
import type {PrivateReportConfig} from '../privateReportAccess';
import {loadPrivateChromeReport} from './loadChromeReport';
import {mapPrivateChromeReport, privateReportJson, type ChromeReportInput} from './mapChromeReport';
import {chromeReportAsset,assetDataUrl} from './chromeReportAssets';
import {studioModel,matchedBaseline,type StudioModel} from './adaptiveStudio';

async function baseline(scope:PrivateReportConfig,model:StudioModel){
  if(model.scan.status!=='COMPLETED'||!model.pins.length)return null;
  const owner={userId:scope.ownerId,targetType:'mobile_chrome'};
  const current=await db.gridScan.findFirst({where:{...owner,id:scope.scanId},select:{
    campaignId:true,targetBusiness:true,keyword:true,targetDomain:true,targetKgmid:true,targetPlaceId:true,
    gridSize:true,spacingKm:true,centerLat:true,centerLng:true,network:true,trackAiOverviews:true,
    city:true,stateCode:true,totalPins:true,createdAt:true,
  }});
  if(!current)return null;
  const {createdAt,...identity}=current;
  const previous=await db.gridScan.findFirst({
    where:{...owner,...identity,status:'COMPLETED',createdAt:{lt:createdAt}},
    orderBy:{createdAt:'desc'},select:{id:true},
  });
  if(!previous)return null;
  const old=await scanPageReport({...owner,...identity,id:previous.id},{admin:true,hydrateCensus:false});
  const details=old.pins.map(p=>({id:p.id,rowIdx:p.rowIdx,colIdx:p.colIdx,insights:'insights' in p?p.insights:null}));
  return matchedBaseline(model,studioModel(mapPrivateChromeReport(old as ChromeReportInput,details),details));
}

export async function renderAdaptiveStudio(scope:PrivateReportConfig,nonce:string){
  const [report,css,js,logo,regular,bold]=await Promise.all([
    loadPrivateChromeReport(scope),chromeReportAsset('studio.css'),chromeReportAsset('studio.js'),
    chromeReportAsset('brand.svg'),chromeReportAsset('regular.woff'),chromeReportAsset('bold.woff')
  ]);
  const model=studioModel(report,report.detailRows);
  const previous=await baseline(scope,model).catch(()=>null);
  const {status,message,attribution,dataUrl}=report.basemap;
  const payload={...model,previous,map:{status,message,attribution},image:status==='available'?dataUrl:null};
  const styles=css.toString().replace('__REGULAR__',()=>assetDataUrl(regular,'font/woff')).replace('__BOLD__',()=>assetDataUrl(bold,'font/woff'));
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Reporting 2.0 · Stakeout Search</title><style>${styles}</style>
  <body><header><a href="/private/chrome-reports"><img alt="Stakeout Search" src="${assetDataUrl(logo,'image/svg+xml')}"></a>
  <a href="/private/chrome-reports">My Chrome scans</a><a href="${ '/scans/'+encodeURIComponent(scope.scanId)+'/report-v2' }">Classic private report</a>
  <a class="cta" href="${ '/scans/'+encodeURIComponent(scope.scanId)+'/report-v2/executive' }">Client brief ↗</a></header>
  <main></main><dialog id="player"></dialog><script type="application/json" id="payload">${privateReportJson(payload)}</script>
  <script nonce="${nonce}">${js.toString()}</script></body></html>`;
}
