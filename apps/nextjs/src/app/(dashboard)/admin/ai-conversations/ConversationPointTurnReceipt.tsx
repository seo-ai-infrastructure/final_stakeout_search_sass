import { ArrowUpRight, Video, VideoOff } from 'lucide-react';
import { reportTurns, type ConversationReport } from '@/lib/conversationReport';
import { isTurnRecommendation, turnRankValue } from '@/lib/conversationTurnRank';
import { receiptObservation, type ObservationSet } from './ConversationCharts';
import ConversationTurnTimeline from './ConversationTurnTimeline';
import styles from './ConversationPointTurnReceipt.module.css';

type Props = {
  report: ConversationReport;
  point: ConversationReport['pins'][number];
  turn: number;
  data: ObservationSet | null;
  loading: boolean;
  onTurn: (turn: number) => void;
  recordingHref?: string;
};

export default function ConversationPointTurnReceipt({report,point,turn,data,loading,onTurn,recordingHref}:Props) {
  const steps = reportTurns(report, point.id).map(step => {
    const observation = receiptObservation(data, point, step.turn);
    const rank = turnRankValue(observation);
    return {
      turn: step.turn, prompt: step.prompt ?? null, submitted: Boolean(step.submittedAt && step.exactPromptMatch === true),
      rank, rankSource: observation?.rankSource, competitors: observation?.competitors, competitorRoster: observation?.competitorRoster,
      excerpt: observation?.state === 'XML_REPLY' ? observation.finalXml?.excerpt : null,
      recommendationExcerpt: isTurnRecommendation(rank) ? observation?.recommendation?.excerpt : null,
    };
  });
  return <div className={styles.receipt}>
    <ConversationTurnTimeline steps={steps} turn={turn} onTurn={onTurn} loading={loading}/>
    <div className={styles.video}>
      {recordingHref ? <a href={recordingHref} target="_blank" rel="noopener noreferrer">
        <Video size={15} aria-hidden="true"/> View point recording <ArrowUpRight size={13} aria-hidden="true"/>
        <span className={styles.srOnly}> (opens in a new tab)</span>
      </a> : <span><VideoOff size={15} aria-hidden="true"/> No recording for this attempt</span>}
    </div>
  </div>;
}
