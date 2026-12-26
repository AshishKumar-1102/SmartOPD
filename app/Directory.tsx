import React, { useState } from "react";
import { Search, Clock3, UsersRound, Building2 } from "lucide-react";
import type { Summary } from "../lib/clinic";
import { Portrait } from "./Artwork";
import { minutes, useSearch, type Tr } from "./controls";

function HospitalArt({ index }: { index: number }) {
  const variant = index % 3;
  const heights = [
    [56, 22, 72],
    [37, 49, 18],
    [62, 29, 62],
  ][variant];
  return (
    <svg
      viewBox="0 0 340 145"
      aria-hidden="true"
      className={"hospital-art facade-" + variant}
    >
      <circle cx={variant === 1 ? 252 : 79} cy="52" r="29" fill="#e9af72" />
      <path
        d="M5 120V82h34V65h37v55m176 0V55h44v36h38v29"
        fill="currentColor"
        opacity=".12"
      />
      <path
        d="M36 52h66q-5-10-18-7-11-19-29-3-13-1-19 10m175-24h57q-5-8-15-7-8-14-24-3-13 1-18 10"
        fill="#fffffa"
      />
      <path
        d="M116 25q5-1 8 4 5-7 11-6m5-11q6 0 9 4 3-6 8-5"
        stroke="currentColor"
        strokeWidth="1.6"
        fill="none"
      />
      {heights.map((y, i) => (
        <g transform={"translate(" + (52 + 79 * i) + " " + y + ")"} key={i}>
          <rect
            width="79"
            height={123 - y}
            fill={i === 1 ? "currentColor" : "#fffaf1"}
          />
          <rect
            x="-4"
            width="87"
            height="5"
            fill={i === 1 ? "#c5854c" : "currentColor"}
          />
          {i === 1 ? (
            <>
              <path d="M35 14h9v9h9v9h-9v9h-9v-9h-9v-9h9z" fill="#fff" />
              <rect x="16" y={95 - y} width="47" height="28" fill="#ecc58c" />
              <path
                stroke="currentColor"
                strokeWidth="2"
                d={`M39 ${95 - y}v28`}
              />
              <rect x="6" y={90 - y} width="67" height="6" fill="#fffaf1" />
            </>
          ) : (
            Array.from({ length: Math.floor((115 - y) / 18) * 4 }, (_, j) => (
              <g
                key={j}
                transform={`translate(${9 + 16 * (j % 4)} ${11 + Math.floor(j / 4) * 18})`}
              >
                <path fill="currentColor" opacity=".65" d="M0 0h11v13H0Z" />
                <path d="M0 6h11M5 0v13" stroke="#fff" />
              </g>
            ))
          )}
        </g>
      ))}
      {[23, 50, 289, 318].map((x, i) => (
        <g key={x} transform={`translate(${x} 123)`}>
          <ellipse
            cy="-29"
            rx={i === 0 || i === 3 ? 15 : 19}
            ry={i === 0 || i === 3 ? 19 : 30}
            fill={i % 2 ? "#417472" : "#7ea08e"}
          />
          <path
            d="M0 0v-37m0 20-10-11m10 4 8-9"
            stroke="#213e4e"
            fill="none"
            strokeWidth="2"
          />
        </g>
      ))}
      <path
        d="M0 123h340m-245 8h46m38 6h33"
        stroke="currentColor"
        opacity=".6"
        strokeWidth="2"
      />
    </svg>
  );
}
export function Directory({
  doctors,
  hospital,
  chooseHospital,
  chooseDoctor,
  back,
  t,
}: {
  doctors: Summary[];
  hospital?: string;
  chooseHospital: (d: Summary) => void;
  chooseDoctor: (d: Summary) => void;
  back: () => void;
  t: Tr;
}) {
  const [query, set] = useState("");
  const groups = React.useMemo(() => {
    const map = new Map<string, Summary[]>();
    for (const d of doctors) {
      if (d.hidden) continue;
      const name = d.hospital!;
      if (!map.has(name)) map.set(name, []);
      map.get(name)!.push(d);
    }
    return map;
  }, [doctors]);
  const names = [...groups.keys()];
  const search = useSearch(query);
  const matches = (d: Summary) =>
    [d.doctor, d.specialty, d.code].join(" ").toLowerCase().includes(search);
  const found = hospital
    ? (groups.get(hospital) || []).filter(matches)
    : [];
  const hospitals = names.filter(
    (n) =>
      n.toLowerCase().includes(search) ||
      groups.get(n)!.some(matches),
  );
  return (
    <main className="container directory enter">
      <div className="kicker">
        {t("Patient portal", "मरीज़ पोर्टल")} ·{" "}
        {hospital
          ? t("Step 2 of 3", "चरण 2 / 3")
          : t("Step 1 of 3", "चरण 1 / 3")}
      </div>
      <div className="directory-top">
        <h1>
          {hospital
            ? t("Choose a doctor", "डॉक्टर चुनें")
            : t("Choose a hospital", "अस्पताल चुनें")}
        </h1>
        <label className="field">
          <Search size={20} />
          <input
            type="search"
            value={query}
            onChange={(e) => set(e.target.value)}
            placeholder={
              hospital
                ? t("Doctor or specialty", "डॉक्टर या विशेषज्ञता")
                : t(
                    "Hospital, doctor or specialty",
                    "अस्पताल, डॉक्टर या विशेषज्ञता",
                  )
            }
            aria-label={t("Search directory", "खोजें")}
          />
        </label>
      </div>
      {hospital ? (
        <div className="row chosen-hospital">
          <Building2 size={19} />
          <b className="wrap">{hospital}</b>
          <button className="text" onClick={back}>
            {t("Change hospital", "अस्पताल बदलें")}
          </button>
        </div>
      ) : (
        <p className="muted">
          {t(
            "All hospitals in this directory are for demonstration only.",
            "ये सभी अस्पताल केवल डेमो के लिए हैं।",
          )}
        </p>
      )}
      <div className="directory-grid">
        {hospital
          ? found.map((d) => (
              <button
                key={d.code}
                className="directory-choice doctor-choice"
                onClick={() => chooseDoctor(d)}
              >
                <span className="row">
                  <Portrait id={d.portrait} name={d.doctor} />
                  <span className="wrap">
                    <b>{d.doctor}</b>
                    <small>{d.specialty}</small>
                  </span>
                </span>
                <span className="row wait-line">
                  <UsersRound size={18} />
                  {d.waiting.length} {t("waiting", "प्रतीक्षारत")}
                  <Clock3 size={18} />
                  {d.paused
                    ? t("Paused", "रुकी है")
                    : minutes(d) + t(" min est.", " मिनट")}
                </span>
                <span className="choice-tail row spread">
                  {t("Room ", "कक्ष ")}
                  {d.room}
                  <strong>{t("View queue", "कतार देखें")}</strong>
                </span>
              </button>
            ))
          : hospitals.map((n) => {
              const group = groups.get(n)!;
              return (
                <button
                  key={n}
                  className="directory-choice"
                  onClick={() => chooseHospital(group[0])}
                >
                  <HospitalArt index={names.indexOf(n)} />
                  <span className="choice-copy">
                    <b className="wrap">{n}</b>
                    <small>
                      {[...new Set(group.map((d) => d.specialty))].join(" · ")}
                    </small>
                  </span>
                  <span className="choice-tail row spread">
                    {group.length}{" "}
                    {t(group.length === 1 ? "doctor" : "doctors", "डॉक्टर")}
                    <strong>{t("View doctors", "डॉक्टर देखें")}</strong>
                  </span>
                </button>
              );
            })}
      </div>
      {!(hospital ? found : hospitals).length && (
        <div className="card empty results-empty" role="status">
          <Search aria-hidden="true" />
          <h2>{search ? t("No matching listings", "कोई मिलान नहीं मिला") :
            t("No listings available", "कोई सूची उपलब्ध नहीं है")}</h2>
          <p className="muted">{search
            ? t("Try a shorter name or a specialty.", "छोटा नाम या विशेषज्ञता खोजें।")
            : t("Check back later or contact reception.", "बाद में देखें या रिसेप्शन से संपर्क करें।")}</p>
          {query && (
            <button className="text" onClick={() => set("")}>
              {t("Clear search", "खोज हटाएँ")}
            </button>
          )}
        </div>
      )}
    </main>
  );
}
