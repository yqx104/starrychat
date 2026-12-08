export function DefaultThemePreview() {
  return (
    <div className="skin-preview skin-preview--none" aria-hidden="true">
      <div className="skin-mock-messages">
        <span className="skin-mock-bubble skin-mock-bubble--left" />
        <span className="skin-mock-bubble skin-mock-bubble--right" />
      </div>
      <div className="skin-mock-composer">
        <span className="skin-mock-line" />
        <span className="skin-mock-send" />
      </div>
    </div>
  );
}
