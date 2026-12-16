export function SpringThemePreview() {
  return (
    <div className="skin-preview skin-preview--spring" aria-hidden="true">
      <svg className="skin-spring-hills" viewBox="0 0 240 66" preserveAspectRatio="none">
        <path
          d="M0,36 Q52,22 108,32 T202,27 Q222,25 240,29 L240,66 L0,66 Z"
          fill="rgba(130, 206, 128, 0.56)"
        />
        {/* Miniature blooming sakura tree & sunlit timber cottage on the left */}
        <circle cx="22" cy="24" r="13" fill="#f7bdd2" />
        <circle cx="34" cy="21" r="10" fill="#ffd8e6" />
        <polygon points="34,31 45,23 56,31 56,41 34,41" fill="#9a775b" />
        <path
          d="M32,31.5 L45,22 L58,31.5"
          fill="none"
          stroke="#6d5952"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <rect x="43" y="32" width="5" height="4.5" rx="0.8" fill="#fff2d6" />
        <path d="M0,47 Q70,35 138,44 T240,39 L240,66 L0,66 Z" fill="rgba(96, 186, 102, 0.72)" />
      </svg>

      <div className="skin-spring-petals">
        <span className="skin-petal skin-petal--1" />
        <span className="skin-petal skin-petal--2" />
        <span className="skin-petal skin-petal--3" />
        <span className="skin-petal skin-petal--4" />
        <span className="skin-petal skin-petal--5" />
        <span className="skin-petal skin-petal--6" />
      </div>

      <div className="skin-mock-composer skin-mock-composer--spring">
        <span className="skin-mock-perch-petal skin-mock-perch-petal--1" />
        <span className="skin-mock-perch-petal skin-mock-perch-petal--2" />
        <span className="skin-mock-perch-petal skin-mock-perch-petal--3" />
        <span className="skin-mock-line" />
        <span className="skin-mock-send" />
      </div>
    </div>
  );
}
