export function AutumnThemePreview() {
  return (
    <div className="skin-preview skin-preview--autumn" aria-hidden="true">
      <svg className="skin-autumn-hills" viewBox="0 0 240 66" preserveAspectRatio="none">
        <path
          d="M0,36 Q52,22 108,32 T202,27 Q222,25 240,29 L240,66 L0,66 Z"
          fill="rgba(164, 88, 44, 0.46)"
        />
        {/* Miniature crimson maple, golden birch & warm-hearth cottage */}
        <circle cx="20" cy="25" r="12" fill="#b43e27" />
        <circle cx="32" cy="22" r="9" fill="#d98c38" />
        <polygon points="32,30 43,22 54,30 54,40 32,40" fill="#4c3123" />
        <path
          d="M30,30.5 L43,21 L56,30.5"
          fill="none"
          stroke="#724a34"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <rect x="41.5" y="31" width="5" height="4.5" rx="0.7" fill="#f9bb5e" />
        <path d="M0,47 Q70,36 138,44 T240,39 L240,66 L0,66 Z" fill="rgba(196, 118, 52, 0.52)" />
      </svg>

      <div className="skin-autumn-leaves">
        <span className="skin-leaf skin-leaf--1" />
        <span className="skin-leaf skin-leaf--2" />
        <span className="skin-leaf skin-leaf--3" />
        <span className="skin-leaf skin-leaf--4" />
        <span className="skin-leaf skin-leaf--5" />
      </div>

      <div className="skin-mock-composer skin-mock-composer--autumn">
        <span className="skin-mock-leaf-perch skin-mock-leaf-perch--1" />
        <span className="skin-mock-leaf-perch skin-mock-leaf-perch--2" />
        <span className="skin-mock-leaf-perch skin-mock-leaf-perch--3" />
        <span className="skin-mock-line" />
        <span className="skin-mock-send" />
      </div>
    </div>
  );
}
