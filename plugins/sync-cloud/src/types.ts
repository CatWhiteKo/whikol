import type { Conversation } from '@whikol/core';
import type { StoredMessage } from '@whikol/sdk';

export interface SyncSnapshot {
  conversations: Conversation[];
  messages: StoredMessage[];
}

export interface SyncBackend {
  readonly id: string;
  pull(): Promise<SyncSnapshot | undefined>;
  push(snapshot: SyncSnapshot): Promise<void>;
}

export interface SyncConflict {
  kind: 'conversation';
  id: string;
  localUpdatedAt: string;
  remoteUpdatedAt: string;
  resolved: 'local' | 'remote';
}

export interface MergeResult {
  snapshot: SyncSnapshot;
  conflicts: SyncConflict[];
}
