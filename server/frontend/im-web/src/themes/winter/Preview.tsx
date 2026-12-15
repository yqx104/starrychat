export function WinterThemePreview() {
  return (
    <div className="skin-preview skin-preview--winter" aria-hidden="true">
      <svg className="skin-winter-hills" viewBox="0 0 240 62" preserveAspectRatio="none">
        <path
          d="M0,34 Q46,20 98,30 T192,26 Q218,24 240,28 L240,62 L0,62 Z"
          fill="rgba(122, 148, 182, 0.24)"
        />
        {/* Miniature snow-roofed cabin with warm amber window on the left slope */}
        <polygon points="24,27 36,19 48,27 48,37 24,37" fill="#231b17" />
        <path
          d="M21.5,27.5 Q30,21 36,18.2 Q42,21 50.5,27.5"
          fill="none"
          stroke="#b8cce4"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        <rect x="34" y="27.5" width="5.5" height="5" rx="0.8" fill="#f6b965" />
        <path d="M0,44 Q64,34 128,41 T240,37 L240,62 L0,62 Z" fill="rgba(154, 180, 212, 0.28)" />
      </svg>

      <div className="skin-winter-flakes">
        <span className="skin-flake skin-flake--1" />
        <span className="skin-flake skin-flake--2" />
        <span className="skin-flake skin-flake--3" />
        <span className="skin-flake skin-flake--4" />
        <span className="skin-flake skin-flake--5" />
        <span className="skin-flake skin-flake--6" />
        <span className="skin-flake skin-flake--7" />
      </div>

      <div className="skin-mock-composer skin-mock-composer--winter">
        <svg className="skin-mock-snowbank" viewBox="0 0 240 12" preserveAspectRatio="none">
          <path
            d="M10,12 Q18,5 28,6.5 T48,4.5 T70,6 T94,3.8 T118,5.8 T144,4 T170,6.2 T196,4.5 T216,6.8 Q224,8 230,12 Z"
            fill="#f4f8ff"
          />
        </svg>
        <span className="skin-mock-line" />
        <span className="skin-mock-send" />
      </div>
    </div>
  );
}
