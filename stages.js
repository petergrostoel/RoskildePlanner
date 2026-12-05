// Scener og anslået gåtid i minutter mellem dem. Rettes til, når vi har
// festivalens kort. Ukendte steder (fx en burgerbar) regnes som 10 min.
window.RF_STAGES = (function () {
  const POS = { Orange: [0, 0], Arena: [6, 4], Avalon: [3, 7], Apollo: [9, 1], Pavilion: [7, 8], Gloria: [4, 3], Eos: [10, 6] };
  const walk = {};
  for (const a in POS) {
    walk[a] = {};
    for (const b in POS) {
      const d = Math.hypot(POS[a][0] - POS[b][0], POS[a][1] - POS[b][1]);
      walk[a][b] = a === b ? 0 : 3 + Math.round(1.2 * d);
    }
  }
  return { names: Object.keys(POS), walk };
})();
