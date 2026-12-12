import { memo } from "react";

// A small landscape print. Use a seeded sequence so the shoreline stays still
// when the reader changes the selection or switches color schemes.
export const Landscape = memo(function Landscape() {
  let seed = 137;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const series = (count, fn) => Array.from({ length: count }, (_, i) => fn(i));
  function ridge(points, fill, roughness, forest) {
    const edge = [];
    const trees = [];
    for (let i = 1; i < points.length; i++) {
      const [x0, y0] = points[i - 1],
        [x1, y1] = points[i];
      let drift = 0;
      for (let x = x0; x < x1; x += 2) {
        drift = 0.78 * drift + (random() - 0.5) * roughness;
        const y = Math.round(y0 + ((y1 - y0) * (x - x0)) / (x1 - x0) + drift);
        edge.push(x + "," + y);
        if (forest && random() > 0.52)
          trees.push(
            <use
              key={x}
              href="#pine"
              transform={
                "translate(" +
                x +
                " " +
                (y + 3) +
                ") scale(" +
                forest * (0.05 + 0.22 * random()) +
                ")"
              }
            />,
          );
      }
    }
    return (
      <g fill={fill}>
        <path d={"M" + edge.join(" ") + " V204 H" + points[0][0] + "Z"} />
        {trees}
      </g>
    );
  }
  return (
    <svg
      className="landscape"
      viewBox="0 0 800 290"
      preserveAspectRatio="xMaxYMid slice"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="sky" x2="0" y2="1">
          <stop stopColor="var(--sky)" />
          <stop offset=".68" stopColor="var(--haze)" />
          <stop offset="1" stopColor="var(--lake)" />
        </linearGradient>
        <linearGradient id="water" x2="0" y2="1">
          <stop stopColor="var(--haze)" />
          <stop offset="1" stopColor="var(--lake)" />
        </linearGradient>
        <filter id="paper">
          <feTurbulence baseFrequency=".55" numOctaves="3" stitchTiles="stitch" />
        </filter>
        <path
          id="pine"
          d="M0 0l-1-9-14 3 6-6-5 1 8-8-6 1 8-8-5 1 6-8-4 1 5-7-3 1 5-16 5 16-3-1 5 7-4-1 6 8-4-1 7 8-6-1 8 8-5-1 6 6-14-3L1 0Z"
        />
      </defs>
      <path fill="url(#sky)" d="M0 0H800V290H0z" />
      <circle fill="var(--sun)" cx="525" cy="91" r="53" />
      <g fill="var(--haze)" opacity=".76">
        <path d="M235 73h283l-46-4-10-5-15-2-20 2-15-5-28-2-46 9-24 1zM497 106h211l-46-6-12-7-26-1-28 5-6 5zM580 37h186l-35-5-23 1-22-6-25 1-24 6z" />
      </g>
      {ridge(
        [
          [0, 165],
          [151, 88],
          [246, 126],
          [329, 85],
          [400, 139],
          [430, 132],
          [478, 152],
          [506, 136],
          [530, 140],
          [599, 108],
          [612, 114],
          [671, 75],
          [725, 101],
          [804, 42],
        ],
        "var(--far)",
        3,
      )}
      {ridge(
        [
          [0, 174],
          [215, 129],
          [259, 147],
          [348, 123],
          [394, 154],
          [468, 168],
          [534, 161],
          [618, 130],
          [639, 135],
          [746, 90],
          [804, 102],
        ],
        "var(--middle)",
        2.4,
      )}
      {ridge(
        [
          [0, 127],
          [140, 122],
          [252, 154],
          [296, 140],
          [380, 175],
          [460, 185],
          [550, 205],
          [804, 201],
        ],
        "var(--near)",
        2,
        0.9,
      )}
      {ridge(
        [
          [465, 204],
          [582, 171],
          [619, 170],
          [680, 147],
          [727, 150],
          [803, 111],
        ],
        "var(--near)",
        2,
        1,
      )}
      {ridge(
        [
          [601, 200],
          [690, 178],
          [735, 174],
          [804, 145],
        ],
        "var(--ink)",
        1.8,
        1.6,
      )}
      <path d="M0 195H800v95H0Z" fill="url(#water)" />
      {series(108, (i) => (
        <path
          key={i}
          stroke={i % 3 ? "var(--haze)" : "var(--near)"}
          strokeWidth={random() * 1.5}
          opacity={0.2 + random() * 0.5}
          d={
            "M" +
            Math.floor(230 + 570 * random()) +
            " " +
            Math.floor(195 + random() * 93) +
            "h" +
            Math.floor(9 + random() * 100)
          }
        />
      ))}
      {series(34, (i) => (
        <path
          key={i}
          stroke="var(--shine)"
          strokeWidth={random() * 2.6}
          opacity=".68"
          d={
            "M" +
            Math.floor(465 + random() * 80) +
            " " +
            (196 + i * 2.7) +
            "h" +
            Math.floor(random() * 52)
          }
        />
      ))}
      <g fill="var(--ink)">
        <path d="M800 190l-212 5 94 6-28 2 146 11zM0 160l212 7 109 22 82 7-139 6 35 4L0 215Z" />
        <path d="M439 231q30 5 55-2l-8 7h-38zM468 229v-38l-20 36zM471 198v29h13z" />
        <path opacity=".5" d="M442 240h46l-23 2 10 2-23-1z" />
        <path d="M553 290l55-8 30-12 57-11 32-16 73-15v62Z" />
        {series(43, (i) => (
          <use
            href="#pine"
            key={i}
            transform={
              "translate(" +
              (630 + i * 4.3) +
              " " +
              (285 - i * 1.2) +
              ") scale(" +
              (i + 6) * (0.006 + 0.022 * random()) +
              ")"
            }
          />
        ))}
        <use href="#pine" transform="translate(770 247) scale(2.9)" />
        <use href="#pine" transform="translate(738 260) scale(1.92)" />
        <use href="#pine" transform="translate(684 275) scale(1.34)" />
        {[
          [352, 81, 0.8],
          [397, 61, 1.12],
          [421, 82, 0.62],
          [384, 97, 0.42],
          [322, 104, 0.55],
        ].map(([x, y, s]) => (
          <path
            key={x}
            transform={"translate(" + x + " " + y + ") scale(" + s + ")"}
            d="M-14-5Q-3-4 0 0Q6-8 16-9Q5-5 0 4Q-4-2-14-5"
          />
        ))}
      </g>
      <path
        d="M0 0H800V290H0z"
        filter="url(#paper)"
        opacity=".21"
        style={{ mixBlendMode: "multiply" }}
      />
    </svg>
  );
});
