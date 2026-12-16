// The waterfront is drawn on a 480-column pixel grid. Keep its skyline stable on resize.
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
function buildings(seed: number, base: number, colors: string[], step: number) {
  let x = 0;
  function random(max: number) {
    seed = (seed * 16807) % 2147483647;
    return seed % max;
  }
  return range(65).map((i) => {
    const w = 8 + random(11),
      h = 5 + random(step) + (Math.abs(x - 240) > 145 ? random(step) : 0),
      left = x;
    x += w + random(3);
    return (
      <g key={i} transform={`translate(${left} ${base - h})`}>
        <path fill={colors[0]} d={`M0 0h3v-2h4v2h${w - 7}v${h}H0Z`} />
        <rect width={3} height={h} x={w - 3} fill={colors[1]} />
        {range(Math.floor((h - 2) / 4)).map((j) => (
          <path
            key={j}
            stroke={colors[2]}
            strokeDasharray="1 2"
            strokeWidth={2}
            d={`M2 ${3 + j * 4}h${w - 6}`}
          />
        ))}
      </g>
    );
  });
}
function tree(x: number, y: number, s = 1) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path fill="#355882" d="M-1 0v-12h2V0z" />
      <path
        fill="#4d83b3"
        d="M-8-6v-3h-2v-7h3v-5h4v-3h7v3h3v4h3v9H7v3H2v2h-6v-3z"
      />
      <path fill="#88b2ce" d="M-8-10v-6h2v-4h4v-3h6v3h2v4H2v3h-5v3z" />
      <path fill="#b8d1df" d="M-5-17v-3h4v-2h4v2H0v2h-2v1z" />
      <path fill="#30577e" d="M0-5v-7h1v3h2v-2h2v2H3v2H1v2z" />
    </g>
  );
}
function tower(x: number) {
  return (
    <g transform={`translate(${x} 0)`}>
      <path
        fill="#6795bd"
        fillRule="evenodd"
        d="M-9 72V27h2v-3h3v3h8v-3h3v3h2v45h-4V54H-5v18zm3-24h4V34h-1v-2h-2v2h-1zm8 0h4V34H5v-2H3v2H2z"
      />
      <path stroke="#4174a3" d="M9 27v45M-9 29H9M-9 50H9" />
    </g>
  );
}
export function City() {
  return (
    <svg
      className="city"
      viewBox="0 0 480 106"
      preserveAspectRatio="none"
      aria-hidden="true"
      shapeRendering="crispEdges"
    >
      <defs>
        <pattern id="waves" width="55" height="7" patternUnits="userSpaceOnUse">
          <path stroke="#eff5f5" d="M2 1h12m2 0h2m12 3h17m-27 2h5" />
        </pattern>
      </defs>
      {buildings(182, 70, ["#d2e1e9", "#c5d9e5", "#e6eef0"], 24)}
      <path
        fill="#a2c2db"
        d="M85 68V32h3V19h3v-5h2V6h1v8h2v5h3v13h3v36zM130 69V36h3v-5h2v-4h1v-4h2v4h1v4h2v5h3v33z"
      />
      <path
        stroke="#d9e8ee"
        strokeWidth={2}
        d="M89 35v27m4-38v38m4-28v28M134 39v22m5-22v22"
      />
      {buildings(581, 71, ["#adcbe1", "#96b8d3", "#dae7ef"], 16)}
      <g fill="#749fc5">
        <path d="M20 66V39h10v-4h5v-5h3v-4h4v-4h2v-5h2v5h2v4h4v4h3v5h6v4h10v27z" />
        <path
          stroke="#ecf1f1"
          strokeWidth="2"
          d="M30 43h30M32 46v13m5-13v13m5-13v13m6-13v13m5-13v13m5-13v13M35 35h20"
        />
        <path d="M15 64h60v6H15zM29 42l16-7 16 7z" />
      </g>
      <rect y={71} width={480} height={18} fill="#b4d6ea" />
      <rect y={72} width={480} height={18} fill="url(#waves)" />
      <g fill="none" stroke="#5e8eb8">
        <path d="M271 59Q312 56 343 27Q393 67 443 27Q468 50 500 54" />
        {range(19).map((i) => (
          <path
            key={i}
            d={`M${348 + i * 5} ${Math.round(47 - 20 * ((i - 9) / 10) ** 2)}V54`}
          />
        ))}
        {range(11).map((i) => (
          <path
            key={i}
            d={`M${288 + i * 5} ${Math.round(57 - 29 * ((i + 3) / 14) ** 2)}V59`}
          />
        ))}
      </g>
      {tower(343)}
      {tower(443)}
      <path fill="#567fa6" d="M260 59l82-7h103l35 4v4l-35-4H342l-82 6z" />
      <path
        fill="#608db4"
        d="M0 70h115v2h19v3h11v2H0zm480 2h-70v3h-33v2h103z"
      />
      {range(18).map((i) => (
        <g key={i}>
          {tree(i * 7, 74, 0.47 + (i % 4) / 9)}
          {tree(480 - i * 6, 75, 0.45 + (i % 3) / 8)}
        </g>
      ))}
      <path fill="#fffefa" d="M165 77h14l-3 3h-8zm7-10v9h-6zm1 2v7h5z" />
      <rect width={480} y={87} height={19} fill="#7593ad" />
      <path stroke="#466787" strokeWidth={2} d="M0 88H480M0 105H480" />
      <path
        stroke="#d9e7ee"
        strokeWidth={1.6}
        strokeDasharray="13 10"
        d="M0 100H480"
      />
      <path stroke="#e5edf0" d="M0 91H480" />
      <g fill="#6589aa">
        <path d="M0 83h480v2H0z" />
        {range(41).map((i) => (
          <rect key={i} x={i * 12} y="84" width="1" height="4" />
        ))}
      </g>
      {tree(17, 90, 1.65)}
      {tree(41, 89, 1.1)}
      {tree(56, 90, 0.76)}
      {tree(430, 90, 0.88)}
      {tree(451, 90, 1.4)}
      {tree(474, 90, 1.76)}
      <g transform="translate(210 61)">
        <path
          stroke="#2b5078"
          strokeWidth="2"
          fill="#f8fbfb"
          d="M3 3h39v28H3z"
        />
        <path fill="#c2d9e8" d="M5 26h35v3H5zM5 5h2v21H5z" />
        <path
          fill="#2c67ac"
          stroke="#24496e"
          strokeWidth="2"
          d="M42 12h10v3h3v4h3v4h5v10H42z"
        />
        <path fill="#bee1f7" d="M46 15h5v2h2v3h2v3h-9z" />
        <path fill="#254869" d="M1 31h64v4H1zM47 25h4v1h-4z" />
        <path fill="#ffda86" d="M60 26h3v3h-3z" />
        <path
          fill="#336eb2"
          d="M12 14h12v-5h2v2h2v2h2v2h2v2h-2v2h-2v2h-2v2h-2v-5H12z"
        />
        {[13, 51].map((x) => (
          <g key={x} transform={`translate(${x} 35)`}>
            <path fill="#193958" d="M-5-3h2v-2h6v2h2v6H3v2h-6V3h-2z" />
            <rect x="-2" y="-2" width="4" height="4" fill="#bfd4e2" />
          </g>
        ))}
        <path stroke="#4a7eae" d="M-10 12h9m-16 6h12m-4 7h8" />
      </g>
    </svg>
  );
}
export function Clouds() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 480 150"
      className="clouds"
      shapeRendering="crispEdges"
    >
      <defs>
        <g id="cloud">
          <path fill="#fff" d="M0 16v-4h5V8h6V4h4V1h10v3h4v5h7v3h5v4z" />
          <path fill="#d8e6f0" d="M0 16h41v-4h-6v2H19v1H0z" />
        </g>
      </defs>
      <use href="#cloud" x="26" y="42" />
      <use href="#cloud" transform="translate(83 14) scale(.55)" />
      <use href="#cloud" transform="translate(391 22) scale(1.2)" />
      <use href="#cloud" transform="translate(447 93) scale(.65)" />
      <use href="#cloud" transform="translate(57 126) scale(.7)" />
      <path
        fill="none"
        stroke="#6d91ae"
        d="M100 80h2v2h2v-2h2m4-5h2v2h2v-2h2m244-19h2v2h2v-2h2m8 6h2v2h2v-2h2"
      />
    </svg>
  );
}
