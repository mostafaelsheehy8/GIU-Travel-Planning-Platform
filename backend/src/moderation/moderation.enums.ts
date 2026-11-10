/** GEN-10: an open report ends dismissed, or with its content hidden or deleted. */
export enum ReportStatus {
  OPEN = 'OPEN',
  DISMISSED = 'DISMISSED',
  HIDDEN = 'HIDDEN',
  DELETED = 'DELETED',
}

/** What an admin can do with an open report (GEN-10). */
export enum ReportAction {
  DISMISS = 'dismiss',
  HIDE = 'hide',
  DELETE = 'delete',
}
