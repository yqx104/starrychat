export function LightThemePreview() {
  return (
    <div className="skin-preview skin-preview--light" aria-hidden="true">
      <div className="skin-mock-messages">
        <span className="skin-mock-bubble skin-mock-bubble--left" />
        <span className="skin-mock-bubble skin-mock-bubble--right" />
      </div>
      <div className="skin-mock-composer skin-mock-composer--light">
        <span className="skin-mock-line" />
        <span className="skin-mock-send" />
      </div>
    </div>
  );
}
