import React from "react";
export function Portrait({ name }: { name: string; id?: number }) {
  const names = name.replace(/^Dr\.?\s*/i, "").split(/\s+/);
  return (
    <span aria-hidden="true" className="avatar initials">
      {names[0]?.[0]}
      {names.length > 1 && names.at(-1)?.[0]}
    </span>
  );
}
// Architectural linework sits within the queue display.
export function ClinicDrawing() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 510 225"
      preserveAspectRatio="xMidYMax meet"
      className="drawing"
      fill="none"
      stroke="currentColor"
    >
      <g strokeWidth=".8">
        <path d="M50 223V142L190 111V77L235 65L235 41L326 5L450 44V76L510 93M50 145L190 116L212 119V101L326 70L474 100V225M235 49L326 13L450 51M236 56L326 21L448 57M235 72L326 44L450 75M326 5V71M450 75V225M190 111V225M235 56V96M211 100V226M327 71V225M213 110L326 79L474 110M213 119L326 90L474 119M52 182L190 163L210 165M50 189L190 170M327 203L473 207L510 206" />
        <path d="M171 225V192H93V225M154 225V193M126 193V225M92 192H82L177 187H195M330 171H484L460 161L328 159M219 166L329 159M219 174L330 171M232 175V219H467V171M223 224H480M330 171V218M353 172V218M440 172V218M361 180H431V217M395 180V217" />
        {Array.from({ length: 12 }, (_, i) => (
          <path
            key={"w" + i}
            d={"M" + (58 + i * 11) + " " + (145 - 2.25 * i) + "v30m5-30v29"}
          />
        ))}
        {Array.from({ length: 8 }, (_, i) => (
          <path
            key={"a" + i}
            d={
              "M" +
              (223 + i * 13) +
              " " +
              (122 - 3.45 * i) +
              "v36h7v-" +
              (38 + i * 0.2) +
              "Z"
            }
          />
        ))}
        {Array.from({ length: 10 }, (_, i) => (
          <path
            key={"b" + i}
            d={
              "M" +
              (336 + i * 13) +
              " " +
              (98 + 2.6 * i) +
              "V156h7V" +
              (99 + 2.6 * i) +
              "Z"
            }
          />
        ))}
        {Array.from({ length: 9 }, (_, i) => (
          <path
            key={"c" + i}
            d={"M" + (242 + i * 9) + " " + (71 - i * 2.75) + "v17m4-18v17"}
          />
        ))}
        <path
          d="M383 55v-9l10 3v9l10 3v10l-10-3v10l-10-2V65l-10-2V53z"
          fill="currentColor"
        />
        <path d="M48 225Q25 209 34 188Q22 159 43 144Q44 120 62 128Q82 118 85 148Q108 177 82 196Q83 213 67 225M60 224V150M43 170L60 193L79 160M502 225V139M479 156L501 183L510 165M460 204Q458 180 466 161Q454 140 475 124Q489 97 510 117" />
      </g>
    </svg>
  );
}

// A layered streetscape for the clinic entrance.
export function ClinicScene() {
  const tree = (
    x: number,
    y: number,
    scale: number,
    crown: string,
    shade: string,
  ) => (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <path
        fill={crown}
        d="M-8-24C-42-24-44-62-33-77Q-37-96-21-103C-5-159 34-117 27-88C52-65 38-19 4-23Z"
      />
      <path
        fill={shade}
        d="M-9-25Q28-34 13-72Q23-94 10-124Q32-114 27-88C52-65 38-19 4-23Z"
      />
      <path
        d="M0 0V-99 M0-60l21-23M0-71l-16-17M0-43l-25-25"
        fill="none"
        stroke="#28564e"
        strokeWidth="2.3"
        strokeLinecap="round"
      />
    </g>
  );
  return (
    <svg
      className="clinic-scene"
      aria-hidden="true"
      viewBox="0 0 610 455"
      fill="none"
    >
      <defs>
        <pattern
          id="sunlit-glass"
          width="34"
          height="45"
          patternUnits="userSpaceOnUse"
        >
          <path fill="#2c645f" d="M0 0h25v31H0Z" />
          <path fill="#86b6af" d="M2 2h23v29H2Z" />
          <path
            fill="#c3dfd4"
            d="M2 21 18 2h7v6L6 31H2ZM11 31 25 14v4L15 31Z"
          />
          <path d="M12 0v31M0 9h25" stroke="#fffdf4" strokeWidth="2" />
          <path d="M0 32h27" stroke="#b7b6ac" strokeWidth="2" />
        </pattern>
        <pattern
          id="tower-glass"
          width="24"
          height="41"
          patternUnits="userSpaceOnUse"
        >
          <path fill="#2d6961" d="M0 0h24v41H0Z" />
          <path fill="#57938b" d="M2 2h21v37H2Z" />
          <path d="M2 4h21v3H2Z" fill="#6b91a3" />
        </pattern>
      </defs>
      <circle fill="#e0efe9" cx="301" cy="231" r="213" />
      <circle fill="#f1bb83" cx="182" cy="111" r="54" />
      <path
        fill="#fafbf9"
        d="M47 119h141c-4-13-14-17-29-15-7-20-36-23-49-3q-22-6-29 8-25-4-34 10m326-21h149q-11-12-33-10c-9-15-26-21-39-13-19-28-52-14-56 8q-17 2-21 15"
      />
      <path
        d="M228 64q9-1 13 7 6-12 16-12m-1 22q6-1 10 5 5-8 11-8m125 49q8 1 12 8 5-10 14-10"
        stroke="#4a756f"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <path
        fill="#cbded6"
        d="M53 359v-86h35v-67h13v-21h36v21h15v153m297 0V187h45v42h35v38h30v92"
      />
      <path
        d="M472 180v-20M90 227h60m-60 13h60m306-26h32m-32 12h32"
        stroke="#dae6e8"
        strokeWidth="5"
      />
      <path
        fill="#adc2bb"
        d="M22 375q-8-41 18-45 0-37 37-28 33-41 65-2v78m330 0v-52q16-39 45-15 29-31 53-2 27 1 21 65"
      />
      <path fill="#b5c0c0" d="M144 161h79v38h-79ZM360 142h41v59h-41Z" />
      <path
        d="M151 170h64m-64 7h64m-64 7h64"
        stroke="#e8efef"
        strokeWidth="3"
      />
      <path fill="#faf9f2" d="M105 186h371v188H105Z" />
      <path fill="#deded6" d="m476 186 21 13v175h-21ZM105 186h371v16H105Z" />
      <path fill="#d6ba9e" d="M96 184h384v9H96ZM104 264h381v6H104Z" />
      <path fill="#fffdf7" d="M99 181h381v5H99Z" />
      <path
        fill="url(#sunlit-glass)"
        d="M130 220h319v40H130ZM130 312h319v43H130Z"
      />
      <path fill="#f9f8f4" d="M221 171h162v194H221Z" />
      <path fill="#bdd6ca" d="M228 171h151v203H228Z" />
      <path fill="#19594f" d="M246 106h116v268H246Z" />
      <path fill="#307468" d="M362 106l12 9v259h-12Z" />
      <path
        fill="#fffdf4"
        d="M297 124h15v17h17v15h-17v17h-15v-17h-17v-15h17Z"
      />
      <path fill="url(#tower-glass)" d="M256 193h96v100h-96Z" />
      <path
        fill="#90c7b3"
        opacity=".43"
        d="m256 287 82-94h-36l-46 53Zm56 1 40-53v-25l-62 78Z"
      />
      <path d="M256 243h96" stroke="#24534b" strokeWidth="5" />
      <path fill="#21564e" d="M215 282h181v16H215Z" />
      <path fill="#f5ecdb" d="M208 270h190v17H208Z" />
      <path fill="#c89056" d="M208 284h190v5H208Z" />
      <path fill="#d2d5d0" d="M223 298h17v77h-17Zm145 0h16v77h-16Z" />
      <path fill="#fffcf4" d="M223 298h11v77h-11Zm145 0h10v77h-10Z" />
      <path fill="#e6bb87" d="M255 306h96v59h-96Z" />
      <path fill="#7595a2" d="M255 306h18v59h-18Zm78 0h18v59h-18Z" />
      <path
        stroke="#295e58"
        strokeWidth="3"
        d="M273 305v60m60-60v60m-30-60v60m-49-45h98"
      />
      <path d="M298 337v11m10-11v11" stroke="white" strokeWidth="2" />
      <path fill="#c9d2d2" d="M241 364h124v5H241Zm-8 6h139v6H233Z" />
      <path d="M27 376h562" stroke="#5f827b" strokeWidth="2" />
      <path fill="#dfe4e3" d="M56 387h490l39-11H22Zm182-4-47 38h236l-64-38Z" />
      <path fill="#c1cdce" d="M22 376h189l-25 15H32Zm391 0h176l-11 15H431Z" />
      {tree(513, 376, 1.53, "#71948c", "#547b76")}
      {tree(557, 376, 1.02, "#daa46e", "#c98b58")}
      {tree(75, 376, 1.69, "#416e70", "#31555d")}
      {tree(117, 376, 1.03, "#89a79c", "#648f83")}
      <path
        d="M15 376q-6-23 14-20 8-29 32-10 6-16 22-5 24-10 27 14 32-16 37 21Zm438 0q1-24 24-21 10-23 29-5 28-22 44 4 31-10 35 22Z"
        fill="#264f59"
      />
      <path
        d="M21 376q9-17 26-10 17-24 32-1 14-5 20 11Zm493 0q3-16 18-12 20-23 30-1 17-6 27 13Z"
        fill="#4c7c71"
      />
      <g transform="translate(152 352)">
        <path d="M3 8v24m49-24v24" stroke="#193b51" strokeWidth="4" />
        <path d="M-1 1h57M-1 8h57M-1 17h57" stroke="#b67848" strokeWidth="5" />
      </g>
      <g transform="translate(411 310)">
        <path d="M0 69V0h35" stroke="#18364f" strokeWidth="4" />
        <rect
          x="-4"
          width="46"
          height="15"
          fill="#f8efe1"
          stroke="#28465c"
          strokeWidth="2"
          rx="2"
        />
        <path d="M6 8h25" stroke="#b37e55" strokeWidth="3" />
      </g>
      <g transform="translate(276 369)">
        <circle cx="0" cy="-34" r="5.2" fill="#ac6040" />
        <path d="M-6-33q-3-10 6-9 6 0 6 6l-6 1-3 5Z" fill="#1e3e51" />
        <path
          d="M-1-17-6 5m7-21 6 21"
          stroke="#223c58"
          strokeLinecap="round"
          strokeWidth="5"
        />
        <path d="M-7-13v-12q5-9 13 0l2 12Z" fill="#d38e52" />
        <path
          d="m5-24 7 10m-17-9-7 9"
          stroke="#b67045"
          strokeWidth="3.7"
          strokeLinecap="round"
        />
      </g>
      <g transform="translate(341 386)">
        <path
          d="M-4-21 -10 4m13-23L9 5"
          stroke="#1c394e"
          strokeWidth="6"
          strokeLinecap="round"
        />
        <circle cy="-49" r="6.5" fill="#be7752" />
        <path d="M-7-49q-1-11 10-8 8 2 7 16l-8-2v-9Z" fill="#193349" />
        <path d="M-10-13q0-32 7-31h5q8-2 11 32Z" fill="#3c7179" />
        <path
          d="m-5-40-12 18m21-17 11 14"
          stroke="#538e92"
          strokeLinecap="round"
          strokeWidth="5"
        />
        <rect x="-22" y="-24" width="13" height="14" rx="2" fill="#bb8152" />
      </g>
      <path
        d="M100 405h97m-66 8h33m238-12h70m13 0h23M261 435h104"
        stroke="#c0cccd"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}
