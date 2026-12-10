import { classifyBranchText, type BranchId, type BranchQuote } from '@stakeout/core/conversationBranches';
import { FINAL_XML_NAME, FINAL_XML_VERSION } from '@stakeout/core/conversationCapture';
import { phraseKey, type CandidateObservation } from '@stakeout/core/conversationObservations';
import { reportTurns, type ConversationReport } from './conversationReport';
import { turnRankValue } from './conversationTurnRank';

type EvidenceData = {names:string[]; observations:CandidateObservation[]};
type Family = {id:BranchId; label:string; gbp:string; website:string; proof:string};

const families:Family[] = [
  {id:'service',label:'Service & case fit',
    gbp:'Check whether the primary category and service entries describe the specific job named in the conversation.',
    website:'Compare the service page with the requested incident, including which cases the business handles.',
    proof:'Find a service specification or a documented job that demonstrates experience with this case.'},
  {id:'geo',label:'Location & coverage',
    gbp:'Compare the profile address or service area with the city, neighborhood or ZIP in the question.',
    website:'Check whether the service-area page identifies the requested location and explains any coverage limits.',
    proof:'Verify coverage against the current dispatch map or a dated service record for that area.'},
  {id:'availability',label:'Timing & availability',
    gbp:'Check normal and special hours alongside any same-day or after-hours service claim.',
    website:'Review how customers confirm appointment times, emergency coverage and response windows.',
    proof:'Find a current staffing schedule or dispatch policy that supports the stated availability.'},
  {id:'price',label:'Price & payment',
    gbp:'Compare any prices or offers listed on the profile with their current terms.',
    website:'Check the service page for the relevant fees, estimate terms and payment options.',
    proof:'Verify the quoted fee or payment option against a dated price sheet or written estimate.'},
  {id:'technical',label:'Technical & diagnostic fit',
    gbp:'Review service descriptions for the equipment, system or diagnostic method in the question.',
    website:'Check whether the technical service page explains compatibility, testing and how the diagnosis is made.',
    proof:'Find a relevant specification, diagnostic report or documented technician qualification.'},
  {id:'trust',label:'Trust & next action',
    gbp:'Check the displayed contact details, booking link and any credential or warranty claims.',
    website:'Review the contact or booking path and the terms behind any trust claim on the service page.',
    proof:'Test the booking destination or verify a stated credential or warranty against its issuer.'},
];

export type BranchGroup = Family & {
  promptTurns:number; signalTurns:number; offerTurns:number; replyTurns:number; replyPoints:number;
};
export type BranchTurnRow = {
  pinId:string; pointNumber:number; turn:number;
  plannedPrompt:string|null; submittedPrompt:string|null; promptBranches:BranchId[];
  offers:BranchQuote[]; signals:BranchQuote[]; nextPrompt:string|null; nextBranches:BranchId[]; overlap:BranchId[];
  comparison:'overlap'|'different'|'unknown'|'last';
  evidenceState:'ready'|'notAnalyzed'|'unread'|'failed'|'noExcerpt'|'noArchive'|'legacy';
  named:string[]; targetNamed:boolean|null; excerpt:string|null; xmlHref:string|null; sha256:string|null;
};

function distinctQuotes(quotes:BranchQuote[]):BranchQuote[] {
  const byText=new Map<string,Set<BranchId>>();
  for (const quote of quotes) {
    if (!quote.text.trim()) continue;
    const branches=byText.get(quote.text)??new Set<BranchId>();
    for (const family of families) if (quote.branches.includes(family.id)) branches.add(family.id);
    byText.set(quote.text,branches);
  }
  return [...byText].map(([text,branches])=>({text,branches:[...branches]}));
}

function compareNext(last:boolean, offers:BranchQuote[], nextBranches:BranchId[]):Pick<BranchTurnRow,'overlap'|'comparison'> {
  if (last) return {overlap:[],comparison:'last'};
  if (!offers.length || !nextBranches.length) return {overlap:[],comparison:'unknown'};
  const overlap=nextBranches.filter(id=>offers.some(offer=>offer.branches.includes(id)));
  if (overlap.length) return {overlap,comparison:'overlap'};
  // An unclassified direction prevents a conclusion about the remaining choices.
  return {overlap,comparison:offers.every(offer=>offer.branches.length>0)?'different':'unknown'};
}

/** Branches in verified submitted questions and branches in retained replies have separate denominators. */
export function buildConversationBranchReport(report:ConversationReport|null,data:EvidenceData|null) {
  const rows:BranchTurnRow[]=[];
  const points=report?.pins??[];
  const names=data?.names??[];
  const targetIndex=report?names.findIndex(name=>phraseKey(name)===phraseKey(report.targetBusiness)):-1;
  const trackedNames=report&&targetIndex<0?[report.targetBusiness,...names]:names;
  for (const [index,point] of points.entries()) {
    const conversation=point.insights?.conversation;
    const file=conversation?.progress?.artifacts.find(a=>a.name===FINAL_XML_NAME&&a.contentType==='application/xml'&&/^[a-f0-9]{64}$/.test(a.sha256));
    const modern=(conversation?.progress?.templateVersion??conversation?.templateVersion)===FINAL_XML_VERSION||!!file;
    const xmlHref=file&&report?'/api/admin/conversations/'+encodeURIComponent(report.id)+'/artifact?'+
      new URLSearchParams({pinId:point.id,name:file.name,sha256:file.sha256}).toString():null;
    const turns=reportTurns(report,point.id).map(turn=>{
      const submittedPrompt=turn.submittedAt&&turn.exactPromptMatch===true?turn.prompt:null;
      return {turn:turn.turn,plannedPrompt:turn.prompt,submittedPrompt,promptBranches:submittedPrompt?classifyBranchText(submittedPrompt,trackedNames):[]};
    });
    for (const [turnIndex,t] of turns.entries()) {
      const next=turns[turnIndex+1];
      const observation=file&&data?.observations.find(o=>o.pinId===point.id&&o.turn===t.turn&&o.sha256===file.sha256&&
        (o.finalXml?o.finalXml.name===file.name&&o.finalXml.sha256===file.sha256:o.state==='UNAVAILABLE'));
      const readable=!!t.submittedPrompt&&observation?.state==='XML_REPLY'&&!!observation.finalXml&&!observation.readError;
      const evidence=readable?observation?.branchEvidence:undefined;
      const offers=distinctQuotes(evidence?.offers??[]);
      const signals=distinctQuotes(evidence?.signals??[]);
      let evidenceState:BranchTurnRow['evidenceState'];
      if (!modern) evidenceState='legacy';
      else if (!file) evidenceState='noArchive';
      else if (!observation) evidenceState='unread';
      else if (observation.readError || !observation.finalXml) evidenceState='failed';
      else if (!readable) evidenceState='noExcerpt';
      else evidenceState=evidence?'ready':'notAnalyzed';
      const named=readable&&targetIndex>=0?names.filter((_,i)=>observation.mentions?.[i]===true):[];
      const nextBranches=next?.promptBranches??[];
      rows.push({
        pinId:point.id,pointNumber:index+1,...t,offers,signals,nextPrompt:next?.submittedPrompt??null,nextBranches,
        ...compareNext(!next,offers,nextBranches),evidenceState,named,
        targetNamed:readable&&targetIndex>=0&&observation.mentions?.[targetIndex]===true?true:
          readable&&targetIndex===0&&turnRankValue(observation)==='absent'?false:null,
        excerpt:readable?observation.finalXml?.excerpt??null:null,xmlHref,sha256:file?.sha256??null,
      });
    }
  }
  const analyzed=rows.filter(row=>row.evidenceState==='ready');
  const groups:BranchGroup[]=families.map(family=>{
    const has=(quotes:BranchQuote[])=>quotes.some(quote=>quote.branches.includes(family.id));
    const matching=analyzed.filter(row=>has(row.offers)||has(row.signals));
    return {...family,promptTurns:rows.filter(row=>row.promptBranches.includes(family.id)).length,
      signalTurns:analyzed.filter(row=>has(row.signals)).length,offerTurns:analyzed.filter(row=>has(row.offers)).length,
      replyTurns:matching.length,replyPoints:new Set(matching.map(row=>row.pinId)).size};
  });
  const plannedPoints=report?.totalPins??points.length;
  const offered=analyzed.flatMap(row=>row.offers);
  const classifiedQuestions=offered.filter(offer=>offer.branches.length>0).length;
  return {rows,groups,totals:{
    plannedPoints,plannedTurns:plannedPoints*4,submittedTurns:rows.filter(row=>row.submittedPrompt).length,
    readableXmlTurns:rows.filter(row=>row.evidenceState==='ready'||row.evidenceState==='notAnalyzed').length,
    analyzedReplyTurns:analyzed.length,analyzedPoints:new Set(analyzed.map(row=>row.pinId)).size,
    offeredTurns:analyzed.filter(row=>row.offers.length>0).length,
    offeredQuestions:offered.length,classifiedQuestions,unclassifiedQuestions:offered.length-classifiedQuestions,
  }};
}
