export const LIBRARY_QUEUE = 'library';
export const THUMBS_QUEUE = 'thumbs';
/** Write operations run here with concurrency 1, so they never race each other. */
export const OPERATIONS_QUEUE = 'operations';

export const JOB_SCAN = 'scan';
export const JOB_SCAN_SCHEDULE = 'scan-schedule';
export const JOB_THUMBS = 'thumbs';
export const JOB_TRANSCODE = 'transcode';
export const JOB_RUN_OPERATION = 'run-operation';

export interface ScanJobData {
  /** Root names to scan; all roots when omitted. */
  roots?: string[];
  /** Re-read metadata even when size and mtime did not change. */
  force?: boolean;
  reason?: string;
}

export interface ThumbsJobData {
  mediaId: string;
  force?: boolean;
}

export interface OperationJobData {
  operationId: string;
}
