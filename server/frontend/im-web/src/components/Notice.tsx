import { Icon } from './Icon';

export function Notice({
  text,
  onRetry,
  compact = false,
}: {
  text: string;
  onRetry?: () => void;
  compact?: boolean;
}) {
  return (
    <div role="alert" className={`notice ${compact ? 'notice--compact' : ''}`}>
      <span className="notice-lead">
        <Icon name="alert" className="notice-icon" />
        <span>{text}</span>
      </span>
      {onRetry && (
        <button type="button" className="notice-action" onClick={onRetry}>
          重试
        </button>
      )}
    </div>
  );
}
