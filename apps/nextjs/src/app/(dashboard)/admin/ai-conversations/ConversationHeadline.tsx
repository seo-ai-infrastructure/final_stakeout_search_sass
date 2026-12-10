import { evidenceCounts, reportTurns, type ConversationReport } from '@/lib/conversationReport';
import { receiptObservation, usesFinalXml, type ObservationSet } from './ConversationCharts';
import ReportMetricValues from '@/components/ReportMetricValues';

type Props = {
  report: ConversationReport;
  data: ObservationSet | null;
  loading: boolean;
  failed: boolean;
};

export default function ConversationHeadline({ report, data, loading, failed }: Props) {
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
  const observed = rows.filter(row => row.mentions?.[0] != null);
  const mentions = observed.filter(row => row.mentions?.[0] === true).length;
  const unknown = rows.length - observed.length;
  const unreadable = failed || (!rows.length && !!data?.readFailureCount);
  const reading = loading ? 'Reading receipt text…' : unreadable ? 'Receipt text unavailable' : 'No readable turns';
  return <ReportMetricValues label="Conversation summary" metrics={[
    {
      label: modern ? 'Business mentions' : 'Candidate mentions',
      value: observed.length ? String(mentions) : '—',
      unit: rows.length ? '/ ' + rows.length : undefined,
      context: modern ? 'Readable replies naming the business' : 'Readable candidates naming the business',
      detail: rows.length ? (unknown ? unknown + ' with unknown name visibility' : report.targetBusiness) : reading,
    },
    {
      label: modern ? 'Readable replies' : 'Readable candidates',
      value: loading || unreadable ? '—' : String(rows.length),
      unit: '/ ' + (points * 4),
      context: 'Requested turns across the scan',
      detail: points + (points === 1 ? ' point' : ' points') + ' · 4 turns per point',
    },
    {
      label: modern ? 'Final XML receipts' : 'Prompts submitted',
      value: String(modern ? counts.finalXml : counts.submitted),
      unit: '/ ' + (modern ? points : points * 4),
      context: modern ? 'Points with a conversation archive' : 'Submissions recorded by the phone',
    },
    {
      label: 'Recordings', value: String(counts.videos),
      context: 'Original video segments',
      detail: counts.videos ? 'Available in the point receipt' : 'No recording received yet',
    },
  ]}/>;
}
