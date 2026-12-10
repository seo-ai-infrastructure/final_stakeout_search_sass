CREATE TABLE "ConversationReportShare" (
    "token" TEXT NOT NULL,
    "scanId" TEXT NOT NULL,
    "snapshotHash" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ConversationReportShare_pkey" PRIMARY KEY ("token"),
    CONSTRAINT "ConversationReportShare_scanId_fkey" FOREIGN KEY ("scanId")
        REFERENCES "GridScan"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ConversationReportShare_scanId_snapshotHash_key"
    ON "ConversationReportShare"("scanId", "snapshotHash");
