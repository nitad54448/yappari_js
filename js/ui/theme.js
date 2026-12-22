/*  Theme: the look of everything the program draws itself (canvas plots, dataset colours, circuit drawing, report)
 *  comes from the CSS variables of style.css, which is the one place that decides the appearance.
 *    Y.theme.get()          values of the theme shown on the page (cached; refresh() after a theme switch)
 *    Y.theme.get('light')   values of the light theme whatever the page shows: reports are always light
 *    Y.theme.seriesVar(n)   colour of dataset n (0-based) for HTML, as var(--series-k): follows the theme by itself
 *    Y.theme.partVars()     the contribution colours as var(--part-k), for the circuit drawing
 *    Y.theme.ramp(n)        n colours along the 3D colour map (--map-k stops, interpolated), lowest z first
 *  The fallbacks are only used when style.css lacks a variable. Series sizes and widths in the code are given for
 *  3.2 px markers and 1.5 px lines; ms and ls scale them to --plot-marker-size and --plot-line-width.
 */
Y.theme = (function () {
  'use strict';
  var cache = {}, probe = null;

  function read(cs) {
    function str(n) { return (cs.getPropertyValue(n) || '').trim(); }
    function col(n) { return str(n) || str('--ink') || 'gray'; }
    function num(n, d) { var v = parseFloat(str(n)); return isFinite(v) && v >= 0 ? v : d; }
    function list(prefix) { var out = []; for (var i = 1; i <= 64; i++) { var v = str(prefix + i); if (!v) break; out.push(v); } return out; }
    var t = {
      bg: col('--plot-bg'), grid: col('--plot-grid'), minor: col('--plot-minor'), axis: col('--plot-axis'),
      ink: col('--ink'), ink2: col('--ink-2'), blue: col('--blue'), panel: col('--panel'), rule: col('--rule'), rule2: col('--rule-2'),
      font: str('--font-ui') || 'sans-serif', fontCode: str('--font-code') || 'monospace',
      zoomFill: col('--plot-zoom-fill'), zoomLine: col('--plot-zoom-line'),
      fontSize: num('--plot-font-size', 11), titleSize: num('--plot-title-size', 12),
      marker: num('--plot-marker-size', 3.2), line: num('--plot-line-width', 1.5),
      masked: num('--plot-masked-opacity', 0.45), area: num('--plot-area-opacity', 0.3), band: num('--plot-band-opacity', 0.15), errorbar: num('--plot-errorbar-opacity', 0.5),
      series: list('--series-'), parts: list('--part-'), map: list('--map-'),
      drt: { g: col('--drt-g'), zr: col('--drt-zr'), zi: col('--drt-zi'), misfit: col('--drt-misfit'), cv: col('--drt-cv'), chosen: col('--drt-chosen') },
      reportZr: col('--report-zr'), reportZi: col('--report-zi'),
      schematic: { wire: str('--schematic-wire') || '1px', line: str('--schematic-line') || '1px', box: str('--schematic-box') || '1px',
                   font: str('--schematic-font-size') || '12px', symbol: str('--schematic-symbol-size') || '11px' }
    };
    if (!t.series.length) t.series = [t.ink];
    if (!t.parts.length) t.parts = [t.ink2];
    if (t.map.length < 2) t.map = [t.blue, t.ink];
    t.ms = t.marker / 3.2; t.ls = t.line / 1.5;
    return t;
  }

  function get(which) {
    var key = which || 'page';
    if (!cache[key]) {
      var el = document.documentElement;
      if (which) {                           // a hidden element that carries the requested theme
        if (!probe) { probe = document.createElement('i'); probe.hidden = true; document.body.appendChild(probe); }
        probe.setAttribute('data-theme', which);
        el = probe;
      }
      cache[key] = read(getComputedStyle(el));
    }
    return cache[key];
  }
  // Export the light tokens and a CSS-authored template without fetching local files.
  function exportCSS(name) {
    get('light');
    probe.setAttribute('data-theme', 'light');
    var cs = getComputedStyle(probe), template = cs.getPropertyValue('--' + name + '-css').trim();
    if (!template) throw new Error('Missing export styles in style.css: ' + name);
    var declarations = [];
    for (var i = 0; i < cs.length; i++) {
      var key = cs[i];
      if (key.indexOf('--') === 0 && !/-css$/.test(key))
        declarations.push(key + ':' + cs.getPropertyValue(key).trim() + ';');
    }
    return ':root{' + declarations.join('') + '}' + JSON.parse(template);
  }
  function refresh() { cache = {}; ramps = {}; }
  // the --map-k stops interpolated to n colours; a stop that is not #rrggbb is used as it is (no interpolation)
  var ramps = {};
  function ramp(n) {
    var stops = get().map, key = n + '|' + stops.join(',');
    if (ramps[key]) return ramps[key];
    function rgb(s) { var m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(s); return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : null; }
    var out = [], last = stops.length - 1;
    for (var i = 0; i < n; i++) {
      var x = n > 1 ? i / (n - 1) * last : 0, j = Math.min(Math.floor(x), last - 1), f = x - j, a = rgb(stops[j]), b = rgb(stops[j + 1]);
      if (!a || !b) { out.push(stops[Math.round(x)]); continue; }
      out.push('rgb(' + Math.round(a[0] + (b[0] - a[0]) * f) + ',' + Math.round(a[1] + (b[1] - a[1]) * f) + ',' + Math.round(a[2] + (b[2] - a[2]) * f) + ')');
    }
    return (ramps[key] = out);
  }
  function seriesVar(n) { return 'var(--series-' + (n % get().series.length + 1) + ')'; }
  function partVars() { return get().parts.map(function (c, i) { return 'var(--part-' + (i + 1) + ')'; }); }

  return { exportCSS: exportCSS, get: get, refresh: refresh, seriesVar: seriesVar, partVars: partVars, ramp: ramp };
})();
