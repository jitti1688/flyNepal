FlyNepal — educational aviation map
Airports: OurAirports Nepal public-domain data, refreshed on build. METAR/SPECI: NOAA Aviation Weather Center, last six hours, cached one minute per station.
Airways: 19 chart-derived routes from the supplied GIS archive referencing AIP Nepal ENR 6.1-1, AMDT 09/2026 (12 October 2026). Asterisks denote unidentified endpoints. REVIEW flags and separate line parts are retained. Route GeoJSON: /airways.json.
Upper winds: Open-Meteo GFS. Wind barbs use forecast hours in UTC and six pressure levels. Samples beneath the model surface are omitted.
Clipping boundary: VATSIM VAT-Spy Data Project, CC BY-SA 4.0, https://github.com/vatsimnetwork/vatspy-data-project . The boundary represents simulation airspace.
Run with Node 22 or newer: node server.mjs

Province basemap: Survey Department of Nepal via geoBoundaries gbOpen NPL ADM1, CC BY 3.0 IGO (https://creativecommons.org/licenses/by/3.0/igo/). Commercial denotes scheduled service in OurAirports. Unscheduled facilities without a documented type are grouped under Other.

OpenNav reference points are stored in nepal.sqlite. GET /api/opennav returns the original record URL, coordinates in decimal degrees and the verification date. The Nepal waypoint directory does not specify an AIRAC effective date or airway sequence. https://opennav.com/waypoint/NP
