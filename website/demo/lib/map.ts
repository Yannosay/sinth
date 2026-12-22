const roads = ["M-20 120H1420", "M-20 250H1420", "M-20 520H1420", "M120 -20V640", "M330 -20V640", "M560 -20V640", "M790 -20V640", "M1010 -20V640", "M1240 -20V640", "M-20 60L640 640", "M700 -20L1420 470"];
const blocks: string[] = [];
let seed = 7;
const next = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (let y = 10; y < 620; y += 62) for (let x = 10; x < 1400; x += 74) if (next() > 0.28) blocks.push(`<rect x="${x + Math.round(next() * 8)}" y="${y + Math.round(next() * 8)}" width="${36 + Math.round(next() * 22)}" height="${26 + Math.round(next() * 20)}" rx="2"/>`);
const stops = [[330, 250], [560, 396], [790, 520], [1010, 250]];
export default `<svg viewBox="0 0 1400 620" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
<rect width="1400" height="620" fill="var(--land)"/><g fill="var(--block)">${blocks.join("")}</g>
<path d="M820 60h170v150H820zM150 300h150v170H150z" fill="var(--park)"/>
<path d="M-20 430C200 330 380 470 620 400S1000 330 1160 420s180 60 280 20" fill="none" stroke="var(--water)" stroke-width="74"/>
<g fill="none" stroke="var(--road-edge)" stroke-width="15">${roads.map(d => `<path d="${d}"/>`).join("")}</g><g fill="none" stroke="var(--road)" stroke-width="11">${roads.map(d => `<path d="${d}"/>`).join("")}</g>
<path d="M120 120H330V250H560V520H790V250H1010" fill="none" stroke="var(--route)" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/>
<g class="traffic" fill="none" stroke-width="7" stroke-linecap="round"><path d="M330 268V372M560 412V505" stroke="#c2410c"/><path d="M575 520H700" stroke="#d99a06"/></g>
${stops.map(([x, y], i) => `<g><circle cx="${x}" cy="${y}" r="14" fill="var(--route)" stroke="var(--ui-bg)" stroke-width="4"/><text x="${x}" y="${y + 5}" text-anchor="middle" font-size="14" font-weight="700" fill="var(--ui-accent-text)">${i + 1}</text></g>`).join("")}
<g font-size="17" font-weight="600" fill="var(--map-ink)"><text x="850" y="140">Stadtpark</text><text x="620" y="408">Hafenkanal</text><text x="1060" y="96">Nordbahnhof</text></g></svg>`;
