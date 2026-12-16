export function SummerThemePreview() {
  return (
    <div className="skin-preview skin-preview--summer" aria-hidden="true">
      <svg className="skin-summer-cove" viewBox="0 0 240 66" preserveAspectRatio="none">
        <path d="M0,34 Q56,22 114,31 T240,28 L240,66 L0,66 Z" fill="rgba(26, 76, 108, 0.58)" />
        {/* Translucent twilight cove water */}
        <rect x="0" y="38" width="240" height="28" fill="rgba(30, 96, 128, 0.56)" />
        {/* Miniature emerald shore trees & warm-lit pier cottage */}
        <circle cx="20" cy="28" r="10" fill="#235c4e" />
        <polygon points="30,30 40,22 50,30 50,39 30,39" fill="#463831" />
        <rect x="38.5" y="31" width="4.5" height="4" rx="0.6" fill="#f7c26b" />
        <rect x="50" y="36" width="12" height="2.2" fill="#3b302a" />
        <circle cx="61" cy="34" r="1.8" fill="#ffd98a" />
        {/* Broken-gold reflection & water ripple lines */}
        <line x1="36" y1="45" x2="54" y2="45" stroke="#f7c876" strokeWidth="1.4" opacity="0.6" />
        <line x1="40" y1="50" x2="50" y2="50" stroke="#f7c876" strokeWidth="1.1" opacity="0.4" />
        <line x1="112" y1="47" x2="156" y2="47" stroke="#7fdbf0" strokeWidth="1.2" opacity="0.34" />
        <line x1="162" y1="54" x2="204" y2="54" stroke="#7fdbf0" strokeWidth="1.1" opacity="0.28" />
      </svg>

      <div className="skin-summer-fireflies">
        <span className="skin-firefly skin-firefly--1" />
        <span className="skin-firefly skin-firefly--2" />
        <span className="skin-firefly skin-firefly--3" />
        <span className="skin-firefly skin-firefly--4" />
        <span className="skin-firefly skin-firefly--5" />
      </div>

      <div className="skin-mock-composer skin-mock-composer--summer">
        <span className="skin-mock-firefly-perch skin-mock-firefly-perch--1" />
        <span className="skin-mock-firefly-perch skin-mock-firefly-perch--2" />
        <span className="skin-mock-line" />
        <span className="skin-mock-send" />
      </div>
    </div>
  );
}
