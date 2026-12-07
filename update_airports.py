"""Build a Nepal-only airport catalogue from the public-domain OurAirports export."""
import csv, io, json
from pathlib import Path
from urllib.request import urlopen

def category(row):
    name=row['name'].lower()
    if row['type'] in ('closed', 'heliport'):
        return row['type']
    if row['scheduled_service'].strip().lower() in ('1', 'yes', 'true'):
        return 'commercial'
    # An unscheduled airport is not necessarily private.
    if 'private' in name:
        return 'private'
    if any(word in name for word in ('airstrip', 'airfield', 'airpark')):
        return 'strip'
    return 'other'

with urlopen('https://ourairports.com/countries/NP/airports.csv',timeout=45) as response:
    rows=csv.DictReader(io.TextIOWrapper(response,encoding='utf-8-sig'))
    airports=sorted([r['icao_code'] or r['ident'],r['name'],float(r['latitude_deg']),float(r['longitude_deg']),category(r)] for r in rows if r['iso_country']=='NP')
if not any(a[0]=='VNKT' for a in airports):
    raise ValueError('Nepal airport export incomplete')
Path('airports.json').write_text(json.dumps(airports))
print(f'Loaded {len(airports)} Nepal airports')

# Cache province polygons at deployment so the boundary basemap works without tiles.
# GitHub's media endpoint serves the actual GeoJSON for Git LFS files.
url='https://media.githubusercontent.com/media/wmgeolab/geoBoundaries/main/releaseData/gbOpen/NPL/ADM1/geoBoundaries-NPL-ADM1_simplified.geojson'
with urlopen(url,timeout=60) as response:
    provinces=json.load(response)
if len(provinces['features'])!=7:
    raise ValueError('Incomplete province boundaries')
Path('provinces.json').write_text(json.dumps(provinces,separators=(',',':')))
