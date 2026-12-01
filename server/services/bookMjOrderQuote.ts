const secondPrefix = "book-mj-second:";
export const secondMjRequestId = (id: string) => secondPrefix + id;
export const isSecondMjOrder = (task: { requestId: string }) =>
  task.requestId.startsWith(secondPrefix);
export const otherMjGateway = (receipt: string) =>
  receipt.startsWith("legnext:") ? ("302" as const) : ("legnext" as const);
