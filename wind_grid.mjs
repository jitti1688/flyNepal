// Share one GFS download across all six levels on Render and in the browser.
const levels = [850, 700, 500, 300, 250, 200];
const lats = [24, 26, 28, 30, 32];
const lons = [78, 80, 82, 84, 86, 88, 90];
const points = lats.flatMap(lat => lons.map(lon => [lat, lon]));
const fields = levels.flatMap(level => ['wind_speed_'+level+'hPa', 'wind_direction_'+level+'hPa']);
const lifetime = 6 * 3600000;
let shared, expires = 0;

async function download() {
  const query = new URLSearchParams({
    latitude: points.map(p => p[0]).join(','),
    longitude: points.map(p => p[1]).join(','),
    hourly: [...fields, 'surface_pressure'].join(','),
    wind_speed_unit: 'kn', timezone: 'GMT', cell_selection: 'nearest', forecast_days: 2
  });
  const response = await fetch('https://api.open-meteo.com/v1/gfs?' + query, {signal: AbortSignal.timeout(20000)});
  if (!response.ok) throw Error('Wind provider status ' + response.status);
  const rows = await response.json();
  if (rows.length !== points.length) throw Error('Incomplete wind grid');
  const times = rows[0].hourly.time;
  if (rows.some(r => r.hourly.time.join() !== times.join())) throw Error('Forecast times differ');
  const result = {times, rows: rows.map(r => r.hourly), fetched_at: Date.now()};
  if (typeof window !== 'undefined') {
    try { localStorage.setItem('nepal-wind-v1', JSON.stringify(result)); } catch {}
  }
  return result;
}

export async function loadWindGrid(level) {
  if (!levels.includes(level)) throw Error('Unknown level');
  if (!shared && typeof window !== 'undefined') {
    try {
      const stored = JSON.parse(localStorage.getItem('nepal-wind-v1'));
      if (stored && stored.fetched_at + lifetime > Date.now()) {
        shared = Promise.resolve(stored);
        expires = stored.fetched_at + lifetime;
      }
    } catch {}
  }
  if (Date.now() >= expires) {
    expires = Date.now() + lifetime;
    shared = download().catch(error => {
      expires = Date.now() + 60000;
      throw error;
    });
  }
  const {times, rows, fetched_at} = await shared;
  // Discard pressure surfaces that would be below the Himalayan terrain.
  const cells = rows.map(row => [
    row['wind_speed_'+level+'hPa'].map((speed,i) => row.surface_pressure[i] >= level ? speed : null),
    row['wind_direction_'+level+'hPa']
  ]);
  return {lats, lons, times, cells, fetched_at};
}
