/** Public shapes only. The gated course content is loaded by the server route. */
export type CourseProofCallPage = {
  id: string;
  path: string;
  title: string;
  intent: string;
  activeUsers: number;
  views: number;
  calls: number;
  callRatePct: number;
  averageEngagement: string;
};

export type CourseProofScanSnapshot = {
  keyword: string;
  grid: string;
  solvPct: number;
  changePoints: number | null;
  observations: string[];
};

export type CourseProofIntakeRow = {
  market: string;
  caseType: string;
  cases: number;
  atLeast: boolean;
  callCount: number | null;
  trackingStatus: string;
  /** Attribution claimed in the supplied presentation, not independently established. */
  reportedChannel: string;
  valueContext: string;
};

export type CourseProofCaseStudy = {
  id: string;
  title: string;
  client: string;
  summary: string;
  provenance: {
    label: string;
    description: string;
    periodNote: string;
    channelNote: string;
  };
  source: { filename: string; sha256: string };
  callPages: {
    title: string;
    period: string;
    segment: string;
    reportedCalls: number;
    tableCalls: number;
    totalNote: string;
    rateNote: string;
    rows: CourseProofCallPage[];
  };
  scanVisibility: {
    title: string;
    period: string;
    reportedScanCount: number;
    receiptClaim: string;
    note: string;
    aio: { keyword: string; shown: number; total: number };
    rows: CourseProofScanSnapshot[];
  };
  signedCases: {
    title: string;
    period: string;
    reportedRetainers: number;
    reportedTruckingRetainers: number;
    reportedMissingShare: string;
    reconciliationNote: string;
    attributionNote: string;
    rows: CourseProofIntakeRow[];
  };
  valueContext: {
    title: string;
    period: string;
    /** Monetary amounts are USD, not cents. */
    benchmark: {
      perCall: number;
      sampleSpend: number;
      sampleLeads: number;
      reportedRange: { low: number; high: number };
      reportedSpend: number;
    };
    comparisonNote: string;
    rows: { label: string; calls: number; equivalent: number }[];
    settlementExamples: { market: string; amount: number }[];
    settlementNote: string;
    mobile: { period: string; users: number; total: number; percentage: number; note: string };
  };
};

/** Server-only source document; never import its JSON into a client component. */
export type CourseProofSource = {
  filename: string;
  sha256: string;
  html: string;
};
