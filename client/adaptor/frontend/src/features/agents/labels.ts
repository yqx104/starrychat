import type { HarnessInfo } from '../../api/types';

export const connectionLabels: Record<string, string> = {
  disabled: '已停用',
  connecting: '连接中',
  online: '已连接',
  reconnecting: '等待重连',
  auth_required: '需要认证',
  conflict: '连接冲突',
};

export function harnessLabel(harnesses: HarnessInfo[], id: string) {
  return harnesses.find((harness) => harness.id === id)?.label ?? id;
}
