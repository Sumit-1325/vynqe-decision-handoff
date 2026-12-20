export const statuses = {
  PENDING_APPROVAL: ['Pending', 'pending'],
  APPROVED: ['Approved', 'success'],
  REJECTED: ['Rejected', 'danger'],
  PENDING_DISPATCH: ['Pending dispatch', 'pending'],
  QUEUED: ['Queued', 'pending'],
  PROCESSING: ['Processing', 'pending'],
  RETRY_SCHEDULED: ['Retry scheduled', 'retry'],
  HANDOFF_ACCEPTED: ['Handoff accepted', 'success'],
  HANDOFF_FAILED: ['Handoff failed', 'danger'],
  UNKNOWN: ['Unknown', 'retry'],
} as const;
export type Status = keyof typeof statuses;

export const rejectionReasons = {
  ALREADY_CONTACTED: 'Already contacted',
  INELIGIBLE: 'Ineligible',
  INCORRECT: 'Incorrect recommendation',
  DUPLICATE: 'Duplicate',
  POLICY: 'Policy restriction',
  OTHER: 'Other',
} as const;
