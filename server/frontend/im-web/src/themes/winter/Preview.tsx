export function WinterThemePreview() {
  return (
    <div className="skin-preview skin-preview--winter" aria-hidden="true">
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
