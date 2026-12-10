import { FileCode2, MessageCircle, MessagesSquare, Video } from 'lucide-react';
import { evidenceCounts, reportTurns, type ConversationReport } from '@/lib/conversationReport';
import { receiptObservation, usesFinalXml, type ObservationSet } from './ConversationCharts';
import ui from './ConversationWorkspace.module.css';

export default function ConversationHeadline({ report, data, loading }: {
  report: ConversationReport; data: ObservationSet | null; loading: boolean;
}) {
  const points = report.totalPins ?? report.pins.length;
  const counts = evidenceCounts(report);
  const modern = report.pins.some(usesFinalXml);
  const rows = report.pins.flatMap(point => reportTurns(report, point.id).flatMap(turn => {
    if (usesFinalXml(point)) {
      const row = receiptObservation(data, point, turn.turn);
      return row?.state === 'XML_REPLY' && row.finalXml?.excerpt ? [row] : [];
    }
    const receipt = point.insights?.conversation?.progress?.artifacts.find(a => a.name === 't0' + turn.turn + '.copy_candidate.txt');
    const row = receipt && data?.observations.find(o => o.pinId === point.id && o.turn === turn.turn && o.sha256 === receipt.sha256);
    return row?.state === 'READABLE_CANDIDATE' ? [row] : [];
  }));
  const mentions = rows.filter(row => row.mentions?.[0] === true).length;
  const hasSources = counts.candidates + counts.finalXml > 0;
  const awaitingAnalysis = hasSources && !data;
  const unknown = rows.filter(row => row.mentions?.[0] == null).length;
  const cards = [
    { label: modern ? 'Business mentions' : 'Candidate mentions', icon: MessageCircle,
      value: rows.length ? mentions : '—', unit: rows.length ? ' / ' + rows.length : '',
      note: rows.length ? (unknown ? unknown + ' readable ' + (unknown === 1 ? 'turn has' : 'turns have') + ' unknown name visibility' : 'Turns naming ' + report.targetBusiness)
        : loading ? 'Reading evidence…' : 'No readable turns' },
    { label: modern ? 'Readable replies' : 'Readable candidates', icon: MessagesSquare,
      value: awaitingAnalysis || (!rows.length && data?.readFailureCount) ? '—' : rows.length, unit: ' / ' + (4 * points),
      note: 'Across ' + points + ' requested ' + (points === 1 ? 'point' : 'points') },
    { label: modern ? 'Final XML receipts' : 'Prompts submitted', icon: FileCode2,
      value: modern ? counts.finalXml : counts.submitted, unit: ' / ' + (modern ? points : 4 * points),
      note: modern ? 'One archive per captured point' : 'Phone submission checkpoints' },
    { label: 'Recordings', icon: Video, value: counts.videos, unit: '',
      note: counts.videos === 1 ? 'Validated video segment' : 'Validated video segments' },
  ];
  return <section aria-label="Conversation summary" className={ui.metrics}><dl>
    {cards.map(({ label, icon: Icon, value, unit, note }, index) => <div key={label} className={ui.metric} data-featured={index === 0}>
      <dt><Icon size={16} aria-hidden="true"/>{label}</dt>
      <dd className={ui.metricValue}>{value}<span>{unit}</span></dd>
      <dd className={ui.metricNote}>{note}</dd>
    </div>)}
  </dl></section>;
}
