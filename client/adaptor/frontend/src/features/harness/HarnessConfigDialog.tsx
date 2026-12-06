import type { ComponentType } from 'react';
import { Modal } from '../../components/Modal';
import { PiConfigDialog } from './pi/PiConfigDialog';
import type { ConfigDialogProps } from './types';

// Each harness provides its own configuration form; the backend validates every field.
const dialogs: Record<string, ComponentType<ConfigDialogProps>> = { pi: PiConfigDialog };

export function HarnessConfigDialog({
  harness,
  label,
  ...props
}: ConfigDialogProps & { harness: string; label: string }) {
  const Dialog = dialogs[harness];
  if (Dialog) return <Dialog {...props} />;
  return (
    <Modal
      titleId="runtime-title"
      title={`${label} 运行配置`}
      className="runtime-dialog"
      onClose={props.onClose}
    >
      <p>当前页面尚未提供此运行器的配置界面。</p>
      <div className="dialog-actions">
        <button type="button" onClick={props.onClose}>
          关闭
        </button>
      </div>
    </Modal>
  );
}
