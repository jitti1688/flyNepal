"""Cache GFS forecasts by area, sharing one download across pressure levels."""
import base64
import gzip
import json
import os
from pathlib import Path
import threading
import time
from urllib.parse import urlencode
from urllib.request import urlopen

from visit_stats import sql

ROOT = Path(__file__).resolve().parent
NEPAL = (ROOT / 'server.mjs').exists()
SITE = 'nepal' if NEPAL else 'thailand'
LEVELS = (850, 700, 500, 300, 250, 200)
if NEPAL:
    LATS = [14, 20, 24, 26, 28, 30, 32, 36, 42]
    LONS = [60, 70, 76, 78, 80, 82, 84, 86, 88, 90, 94, 100, 108]
else:
    LATS = [-10, -2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 28, 36]
    LONS = [66, 78, 88, 94, 96, 98, 100, 102, 104, 106, 110, 116, 126, 138]

LOCK = threading.Lock()
CACHE = {}
NEXT_REFRESH = 0
LOADED = False
REFRESHING = False
DDL = 'CREATE TABLE IF NOT EXISTS wind_forecast_v1(site TEXT PRIMARY KEY, fetched INTEGER, payload TEXT)'


def download():
    points = [(lat, lon) for lat in LATS for lon in LONS]
    fields = [v + str(level) + 'hPa' for level in LEVELS for v in ('wind_speed_', 'wind_direction_')]
    rows = []
    for start in range(0, len(points), 80):
        batch = points[start:start+80]
        query = urlencode(dict(latitude=','.join(str(p[0]) for p in batch),
                               longitude=','.join(str(p[1]) for p in batch),
                               hourly=','.join(fields + ['surface_pressure']), wind_speed_unit='kn',
                               forecast_days=3, timezone='GMT', cell_selection='nearest'))
        with urlopen('https://api.open-meteo.com/v1/gfs?' + query, timeout=20) as response:
            result = json.load(response)
        if len(result) != len(batch):
            raise ValueError('Incomplete GFS batch')
        rows.extend(row['hourly'] for row in result)
    return pack(rows, LATS, LONS, int(time.time()*1000))


def pack(rows, lats, lons, fetched):
    times = rows[0]['time']
    if not times or len(rows) != len(lats)*len(lons) or any(r['time'] != times for r in rows):
        raise ValueError('Inconsistent forecast grid')
    layers = {}
    for level in LEVELS:
        cells = []
        for row in rows:
            speeds = row[f'wind_speed_{level}hPa']
            directions = row[f'wind_direction_{level}hPa']
            if not len(speeds) == len(directions) == len(row['surface_pressure']) == len(times):
                raise ValueError('Missing forecast hours')
            if NEPAL:
                speeds = [v if p is not None and p >= level else None for v,p in zip(speeds,row['surface_pressure'])]
            cells.append([speeds, directions])
        layers[str(level)] = cells
    return dict(fetched_at=fetched,lats=lats,lons=lons,times=times,layers=layers)


def usable(data):
    return bool(data) and time.strftime('%Y-%m-%dT%H:00', time.gmtime()) in data['times']


def refresh():
    global CACHE, NEXT_REFRESH, LOADED, REFRESHING
    try:
        if not LOADED and os.getenv('TURSO_DATABASE_URL'):
            try:
                sql(DDL)
                rows = sql('SELECT payload FROM wind_forecast_v1 WHERE site=?', [SITE])
                if rows:
                    stored = json.loads(gzip.decompress(base64.b64decode(rows[0][0])))
                    if usable(stored) and stored['fetched_at'] > CACHE.get('fetched_at', 0):
                        CACHE = stored
                LOADED = True
            except Exception as exc:
                print('Forecast cache read:', type(exc).__name__, flush=True)
        if usable(CACHE) and not CACHE.get('seed') and time.time()-CACHE['fetched_at']/1000 < 21600:
            NEXT_REFRESH = CACHE['fetched_at']/1000 + 21600
            return
        fresh = download()
        if not usable(fresh):
            raise ValueError('Missing current forecast')
        payload = gzip.compress(json.dumps(fresh, separators=(',', ':'), allow_nan=False).encode())
        CACHE = fresh
        NEXT_REFRESH = time.time() + 21600
        if os.getenv('TURSO_DATABASE_URL'):
            sql(DDL)
            sql('INSERT INTO wind_forecast_v1 VALUES(?,?,?) ON CONFLICT(site) DO UPDATE SET fetched=excluded.fetched,payload=excluded.payload WHERE excluded.fetched>wind_forecast_v1.fetched',
                [SITE, fresh['fetched_at'], base64.b64encode(payload).decode()])
    except Exception as exc:
        print('Forecast refresh:', type(exc).__name__, getattr(exc,'code',''), flush=True)
        NEXT_REFRESH = time.time() + 600
    finally:
        with LOCK:
            REFRESHING = False


def grid(level):
    global CACHE, REFRESHING
    if level not in LEVELS:
        raise ValueError('Unknown pressure level')
    with LOCK:
        if not CACHE:
            seed = ROOT/'wind_seed.json.gz'
            if seed.exists():
                seed_data = json.loads(gzip.decompress(seed.read_bytes()))
                if usable(seed_data):
                    CACHE = seed_data
        if not REFRESHING and time.time() >= NEXT_REFRESH:
            REFRESHING = True
            threading.Thread(target=refresh, daemon=True).start()
    # A cold instance may need to restore its persisted forecast first.
    for _ in range(60):
        if usable(CACHE) or not REFRESHING:
            break
        time.sleep(.1)
    current = CACHE
    if not usable(current):
        raise ValueError('No valid forecast')
    result = {k:current[k] for k in ('lats','lons','times','fetched_at')}
    result['cells'] = current['layers'][str(level)]
    result['backup'] = bool(current.get('seed')) or time.time()-current['fetched_at']/1000 >= 21600
    return json.dumps(result,separators=(',', ':'),allow_nan=False).encode()
