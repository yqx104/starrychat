import type { MainSession } from '../../api/types';

export interface ConfigDialogProps {
  agentId: string;
  onSaved: (state: MainSession) => void;
  onClose: () => void;
  onOpenCredentials?: () => void;
}
