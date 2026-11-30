import type { Conversation } from '@whikol/core';
import type { StoredMessage } from '@whikol/sdk';

export interface SyncSnapshot {
  conversations: Conversation[];
  messages: StoredMessage[];
}

export interface SyncBackend {
  readonly id: string;
  pull(): Promise<SyncSnapshot | undefined>;
  // 条件写入使用本轮读取的快照，避免多个设备覆盖对方已上传的修改。
  push(snapshot: SyncSnapshot, baseline?: SyncSnapshot): Promise<void>;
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
