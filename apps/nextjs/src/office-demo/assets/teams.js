window.OFFICES = {
  agency: {
    label: "Agency office",
    people: [
      {
        id: "manager", name: "Avery Brooks", role: "Agency manager", shortRole: "Manager", initials: "AB", color: "#315F50",
        engine: "Claude", status: "ready", task: "Route the Brooklyn review",
        assignment: "Give the audit analyst and AI researcher a shared question: where do the local pack and AI answer tell different stories?",
        steps: ["Assign the local grid to Maya.", "Send the same pins to the AI researcher.", "Route both findings to the client reporter."],
        handoff: "Maya and Priya’s findings go to Ben for the client brief.",
        defaultPermission: "Allowed within scope", pins: [15, 16, 20],
        outputTitle: "Brooklyn assignment sheet",
        outputText: "Maya owns local rank. Priya owns the AI cards and citations. Ben brings their findings together in one brief with three point receipts."
      },
      {
        id: "analyst", name: "Maya Chen", role: "Audit analyst", shortRole: "Audit", initials: "MC", color: "#B83A3A",
        engine: "OpenAI", status: "working", task: "Compare adjacent Brooklyn pins",
        assignment: "Trace the difference between two neighboring #1 local results and the pin immediately south in Brandon J. Broderick’s December 5 scan.",
        steps: ["Match R4 · C1 to the next pin east.", "Compare local results at all three pins.", "Attach the original receipts to the finding."],
        handoff: "Pass the three local results to Priya and Ben.",
        defaultPermission: "Allowed within scope", pins: [15, 16, 20],
        outputTitle: "Three-pin audit note",
        outputText: "R4 · C1 and R4 · C2 both put the firm first locally. The first had an AI answer and the second had none. South at R5 · C1, Google showed no map pack."
      },
      {
        id: "strategist", name: "Luis Ortega", role: "GBP strategist", shortRole: "GBP", initials: "LO", color: "#987021",
        engine: "Claude", status: "review", task: "Plan the next comparable scan",
        assignment: "Prepare a repeat of the Brooklyn search so Maya can measure change at matching locations.",
        steps: ["Carry forward the keyword and business.", "Keep the 5 × 5 grid and two-mile spacing.", "Submit the repeat-scan plan for sign-off."],
        handoff: "An approved plan goes to Maya’s demo work queue.",
        defaultPermission: "Approval required", pins: [15, 16],
        outputTitle: "Repeat-scan plan",
        outputText: "Repeat “best personal injury lawyers near me” on the same Brooklyn grid. Compare only completed matching points, and report the local and AI changes separately.",
        approval: {title: "Approve the Brooklyn scan plan", detail: "Place the repeat-scan specification in Maya’s demo queue. This preview spends zero scan credits.", approveLabel: "Approve plan"}
      },
      {
        id: "researcher", name: "Priya Shah", role: "AI Overview researcher", shortRole: "AI research", initials: "PS", color: "#74599B",
        engine: "Claude", status: "working", task: "Verify the first AI card",
        assignment: "Read the preserved AI card and source flags at R5 · C1, then cross-check the neighboring receipts.",
        steps: ["Open the captured answer at R5 · C1.", "Check card position, prose mention and sources.", "Pass the verified claim to the reporter."],
        handoff: "Send Ben the exact AI card finding and its pin receipt.",
        defaultPermission: "Draft only", pins: [20, 15, 16],
        outputTitle: "AI card evidence note",
        outputText: "At R5 · C1, the firm occupied AI card #1 of 10. The receipt records a Google listing citation, no prose mention and no website citation. At R4 · C1, the firm held AI card #1 of 6."
      },
      {
        id: "reporter", name: "Ben Carter", role: "Client reporter", shortRole: "Reporting", initials: "BC", color: "#3F6C85",
        engine: "OpenAI", status: "review", task: "Package the owner’s brief",
        assignment: "Turn Maya and Priya’s findings into a short owner update with the denominator for each metric and the underlying point receipts.",
        steps: ["Check all counts against the completed scan.", "Attach the contrasting pin receipts.", "Stage the brief for owner review."],
        handoff: "Approved copy goes into the demo outbox for the client account.",
        defaultPermission: "Approval required", pins: [20, 15, 16],
        outputTitle: "Brooklyn client brief",
        outputText: "Brandon J. Broderick made the local top three at 5 of 23 pins with a map pack. An AI Overview appeared at 22 of 25 pins, and 8 pins cited the business. The linked receipts show where those outcomes diverged.",
        approval: {title: "Sign off on the client brief", detail: "Move the reviewed brief to the demo outbox. The client receives no message from this preview.", approveLabel: "Approve brief"}
      },
      {
        id: "data-scientist", name: "Nina Patel", role: "Data Scientist", shortRole: "Data science", initials: "NP", color: "#286B78", engine: "OpenAI", status: "working",
        task: "Explain the shift in mobile conversions",
        assignment: "Compare two 28-day periods for Demo Plumbing Co. Read Search Console for visibility, Analytics for sessions and submissions, and Business Profile for listing interactions.",
        steps: ["Scope the two mobile service pages and the Lakeland listing.", "Compare search traffic, qualified sessions and listing activity.", "Pass the conversion-rate change to the CRO specialist."],
        handoff: "Leah gets the landing-page sessions and qualified submissions for her funnel review.",
        defaultPermission: "Draft only", pins: [], outputTitle: "Search and conversion scorecard",
        outputText: "In the illustrative Lakeland account, mobile organic sessions grew from 320 to 400. Qualified submission sessions grew from 32 to 36, so the session conversion rate fell from 10% to 9%. Inspect the two forms separately. GBP call clicks, website clicks and direction requests describe distinct interactions."
      },
      {
        id: "cro", name: "Leah Morgan", role: "Conversion Rate Optimization Specialist", shortRole: "CRO", initials: "LM", color: "#976332", engine: "Claude", status: "review",
        task: "Design a test for the water heater form",
        assignment: "Use Nina’s session-level findings to identify where the two mobile service pages lose qualified enquiries. Stage one measurable experiment for the agency owner.",
        steps: ["Compare form starts and qualified submissions on both pages.", "Estimate outcomes at different form completion rates.", "Request approval for the proposed form experiment."],
        handoff: "Send the approved test plan back to Nina to measure qualified submissions per eligible mobile landing session.",
        defaultPermission: "Approval required", pins: [], outputTitle: "Mobile form experiment",
        outputText: "In the sample data, both pages start forms in 25% of sessions. Only 8 of 40 water heater starts produce a qualified submission. Randomly assign eligible water heater visitors to the current form or one with optional service details. Compare qualified submissions per eligible session and monitor lead quality.",
        approval: {title: "Approve the mobile form test", detail: "Route Leah’s experiment brief to Nina’s measurement queue. This demo records the handoff in this browser.", approveLabel: "Approve experiment"}
      }
    ]
  },
  ops: {
    label: "Internal ops",
    people: [
      {
        id: "ops-manager", name: "Jordan Ellis", role: "Operations manager", shortRole: "Ops manager", initials: "JE", color: "#3F655A",
        engine: "Claude", status: "working", task: "Triage the operations inbox",
        assignment: "Route the example setup question, fleet alert and research request to the employees who own them.",
        steps: ["Separate the three demo inbox items.", "Assign a specialist to each item.", "Escalate items that need owner sign-off."],
        handoff: "Kai gets the fleet alert, Elena the setup question and Omar the research request.",
        defaultPermission: "Allowed within scope", pins: [],
        outputTitle: "Morning handoff",
        outputText: "Fleet has the sample device alert. Customer success is drafting a first-scan reply. Research is preparing a field note from the December 5 Brooklyn scan."
      },
      {
        id: "fleet", name: "Kai Bennett", role: "Telemetry & fleet engineer", shortRole: "Fleet", initials: "KB", color: "#406B85",
        engine: "OpenAI", status: "review", task: "Review a stalled-device alert",
        assignment: "Work through a simulated missing heartbeat and stage a single-device diagnostic for review.",
        steps: ["Identify the affected device in the sample alert.", "Prepare one heartbeat and queue check.", "Queue the diagnostic plan for approval."],
        handoff: "Return the approved diagnostic plan to Jordan for the demo runbook.",
        defaultPermission: "Approval required", pins: [],
        outputTitle: "Single-device diagnostic plan",
        outputText: "Check the last heartbeat and worker lease, then inspect the queued job’s status before considering a retry. The alert and affected device are simulated.",
        approval: {title: "Approve a fleet diagnostic", detail: "Stage one read-only diagnostic in the demo runbook. Live devices and worker queues stay untouched.", approveLabel: "Approve diagnostic"}
      },
      {
        id: "briefing", name: "Omar Reed", role: "Research & briefing analyst", shortRole: "Research", initials: "OR", color: "#795B8D",
        engine: "Claude", status: "working", task: "Write a Brooklyn field note",
        assignment: "Use the three recorded Brooklyn pins to explain how local-pack and AI-card visibility vary within one scan.",
        steps: ["Read Maya’s three source receipts.", "Check each statement against its evidence.", "Hand the verified field note to content."],
        handoff: "Give Val the approved facts and source pins for the story.",
        defaultPermission: "Draft only", pins: [15, 16, 20],
        outputTitle: "Stakeout Intelligence field note",
        outputText: "Two adjacent pins both ranked the firm first locally. One showed an AI Overview, the other did not. At a third pin, the first AI card featured the firm even though there was no map pack."
      },
      {
        id: "success", name: "Elena Park", role: "Customer success & onboarding", shortRole: "Onboarding", initials: "EP", color: "#A76542",
        engine: "Claude", status: "review", task: "Draft a first-scan reply",
        assignment: "Answer an example support question: how does a new agency owner inspect the evidence behind a map pin?",
        steps: ["Read the example onboarding question.", "Draft the path from grid to original recording.", "Request approval for the reply."],
        handoff: "Approved copy goes to the demo support outbox.",
        defaultPermission: "Approval required", pins: [],
        outputTitle: "First-scan support reply",
        outputText: "Open your completed scan, select a point on the grid and open Evidence. You’ll see the local result and any AI answer for that point. Choose the original recording to watch the search on the device.",
        approval: {title: "Approve the onboarding reply", detail: "Move Elena’s reply into the demo support outbox. This preview never emails a customer.", approveLabel: "Approve reply"}
      },
      {
        id: "growth", name: "Val Torres", role: "Growth & content producer", shortRole: "Growth", initials: "VT", color: "#9A524B",
        engine: "OpenAI", status: "ready", task: "Storyboard a pin-receipt clip",
        assignment: "Turn the Brooklyn field note into a short screen-recording sequence for the Stakeout audience.",
        steps: ["Open with the two neighboring local #1 results.", "Cut to the AI-only pin and its original recording.", "Leave the storyboard in the editorial queue."],
        handoff: "Jordan can review the clip sequence in the editorial queue.",
        defaultPermission: "Draft only", pins: [15, 16, 20],
        outputTitle: "Three-shot clip outline",
        outputText: "Shot 1: R4 · C1, local #1 with an AI card. Shot 2: R4 · C2, the same local rank with no AI answer. Shot 3: R5 · C1, first AI card and no map pack. Finish on the original device receipt."
      }
    ]
  }
};
