export const conversationFinished = (status: string) => ['COMPLETED','PARTIAL','FAILED','CANCELLED','CANCELED'].includes(status);
