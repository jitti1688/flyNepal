"""Build a Nepal-only airport catalogue from the public-domain OurAirports export."""
import csv, io, json
from pathlib import Path
from urllib.request import urlopen

with urlopen('https://ourairports.com/countries/NP/airports.csv',timeout=45) as response:
    rows=csv.DictReader(io.TextIOWrapper(response,encoding='utf-8-sig'))
    airports=sorted([r['icao_code'] or r['ident'],r['name'],float(r['latitude_deg']),float(r['longitude_deg'])] for r in rows if r['iso_country']=='NP' and r['type']!='closed')
if not any(a[0]=='VNKT' for a in airports):
    raise ValueError('Nepal airport export incomplete')
Path('airports.json').write_text(json.dumps(airports))
print(f'Loaded {len(airports)} Nepal airports')
