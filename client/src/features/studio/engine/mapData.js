/*
 * World map data for map animations: Natural Earth country outlines (world-atlas, public domain),
 * loaded on first use (its own chunk) and turned once into ready-to-draw shapes:
 *   countries  [{ name, path }]   Path2D in Web Mercator units (the world is the unit square)
 *   land       Path2D             every country but Antarctica
 *   borders    Path2D             lines between countries
 *   flatDots   Float32Array       [x, y, …] a dotted world on the Mercator square
 *   globeDots  Float32Array       [cosLat, sinLat, cosLon, sinLon, …] dots spread evenly on the sphere
 * Nothing goes over the network: the data ships with the app.
 */

const MAX_LAT = 85.05;
const RAD = Math.PI / 180;

export const mercX = (lon) => (lon + 180) / 360;
export function mercY(lat) {
  const p = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * RAD;
  return (1 - Math.log(Math.tan(Math.PI / 4 + p / 2)) / Math.PI) / 2;
}
export const mercLat = (y) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / RAD;

/** Great-circle distance in km. */
export function haversine(a, b) {
  const dLat = (b.lat - a.lat) * RAD, dLon = (b.lon - a.lon) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

let data = null;
let loading = null;
const listeners = new Set();

/** The map data if it has loaded (starts loading it otherwise), else null. */
export function mapData() {
  if (!data && !loading && typeof window !== 'undefined') loadMapData().catch(() => {});
  return data;
}

/** Call `fn` once the map data is ready (now, if it already is). Returns an unsubscribe. */
export function onMapData(fn) {
  if (data) {
    fn();
    return () => {};
  }
  listeners.add(fn);
  mapData();
  return () => listeners.delete(fn);
}

export function loadMapData() {
  if (data) return Promise.resolve(data);
  loading ||= (async () => {
    const [{ feature, mesh }, mod] = await Promise.all([import('topojson-client'), import('world-atlas/countries-50m.json')]);
    const topo = mod.default || mod;
    data = build(feature(topo, topo.objects.countries), mesh(topo, topo.objects.countries, (a, b) => a !== b));
    for (const fn of listeners) fn();
    listeners.clear();
    return data;
  })().catch((e) => {
    loading = null;
    console.warn('[studio] map data failed to load', e);
    throw e;
  });
  return loading;
}

function polygons(geom) {
  if (!geom) return [];
  if (geom.type === 'Polygon') return [geom.coordinates];
  if (geom.type === 'MultiPolygon') return geom.coordinates;
  return [];
}

function build(countriesFc, bordersMesh) {
  const land = new Path2D();
  const countries = [];
  // an equirectangular land mask (0.5° a pixel) to place the dots
  const MW = 720, MH = 360;
  const mask = makeCanvas(MW, MH);
  const mctx = mask.getContext('2d', { willReadFrequently: true });
  mctx.fillStyle = '#fff';
  for (const f of countriesFc.features) {
    const name = f.properties?.name || '';
    const antarctica = name === 'Antarctica';
    const path = new Path2D();
    const parts = []; // per polygon: bbox and area of its outer ring, for framing the camera
    let longest = 0;
    mctx.beginPath();
    for (const poly of polygons(f.geometry)) {
      poly.forEach((ring, ri) => {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, area = 0, len = 0, px = null, py = null;
        // a ring that crosses the date line is unwrapped (runs past ±180°) instead of jumping across
        // the whole map; the drawing repeats the world sideways, so the overflow still shows
        let shift = 0, prev = null;
        ring.forEach(([lon0, lat], i) => {
          if (prev != null && lon0 + shift - prev > 180) shift -= 360;
          else if (prev != null && lon0 + shift - prev < -180) shift += 360;
          const lon = lon0 + shift;
          prev = lon;
          const x = mercX(lon), y = mercY(lat);
          if (i) path.lineTo(x, y);
          else path.moveTo(x, y);
          if (px != null) {
            area += px * y - x * py;
            len += Math.hypot(x - px, y - py);
          }
          px = x;
          py = y;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
          const ex = ((lon + 180) / 360) * MW, ey = ((90 - lat) / 180) * MH;
          if (i) mctx.lineTo(ex, ey);
          else mctx.moveTo(ex, ey);
        });
        path.closePath();
        mctx.closePath();
        longest = Math.max(longest, len);
        if (ri === 0) parts.push({ bbox: [x0, y0, x1, y1], area: Math.abs(area) / 2 });
      });
    }
    mctx.fill('evenodd');
    if (!antarctica) {
      land.addPath(path);
      countries.push({ name, key: name.toLowerCase(), path, bbox: mainBox(parts), len: longest });
    }
  }
  const borders = new Path2D();
  for (const line of bordersMesh.coordinates || []) {
    line.forEach(([lon, lat], i) => (i ? borders.lineTo(mercX(lon), mercY(lat)) : borders.moveTo(mercX(lon), mercY(lat))));
  }
  const px = mctx.getImageData(0, 0, MW, MH).data;
  const isLand = (lat, lon) => {
    const x = Math.min(MW - 1, Math.max(0, Math.floor(((lon + 180) / 360) * MW)));
    const y = Math.min(MH - 1, Math.max(0, Math.floor(((90 - lat) / 180) * MH)));
    return px[(y * MW + x) * 4 + 3] > 127;
  };
  // flat: a square grid on the Mercator map
  const flat = [];
  const N = 200;
  for (let j = 0; j < N; j++) {
    const y = (j + 0.5) / N;
    const lat = mercLat(y);
    for (let i = 0; i < N; i++) {
      const x = (i + 0.5) / N;
      if (isLand(lat, x * 360 - 180)) flat.push(x, y);
    }
  }
  // globe: rows of latitude, each with as many dots as its circumference allows
  const globe = [];
  const step = 1.5;
  for (let lat = -88; lat <= 88; lat += step) {
    const c = Math.cos(lat * RAD);
    const n = Math.max(1, Math.round((360 / step) * c));
    for (let i = 0; i < n; i++) {
      const lon = -180 + (i + 0.5) * (360 / n);
      if (isLand(lat, lon)) globe.push(c, Math.sin(lat * RAD), Math.cos(lon * RAD), Math.sin(lon * RAD));
    }
  }
  const byName = new Map(countries.map((c) => [c.key, c]));
  return { countries, byName, land, borders, flatDots: new Float32Array(flat), globeDots: new Float32Array(globe) };
}

/** The box around a country's main land: far-off islands and territories are left out. */
function mainBox(parts) {
  if (!parts.length) return [0, 0, 1, 1];
  const max = Math.max(...parts.map((p) => p.area));
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of parts) {
    if (p.area < max * 0.15) continue;
    box[0] = Math.min(box[0], p.bbox[0]);
    box[1] = Math.min(box[1], p.bbox[1]);
    box[2] = Math.max(box[2], p.bbox[2]);
    box[3] = Math.max(box[3], p.bbox[3]);
  }
  return box;
}

/** Country names for pickers (empty until the data has loaded). */
export const countryNames = () => (data ? data.countries.map((c) => c.name).sort((a, b) => a.localeCompare(b)) : []);

/** One country by name (or alias), or null. */
export function findCountry(name) {
  if (!data || !name) return null;
  const k = String(name).trim().toLowerCase();
  return data.byName.get(ALIASES[k] || k) || data.countries.find((x) => x.key.startsWith(k)) || null;
}

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export const ALIASES = {
  usa: 'united states of america', us: 'united states of america', 'united states': 'united states of america', america: 'united states of america',
  uk: 'united kingdom', england: 'united kingdom', britain: 'united kingdom', 'great britain': 'united kingdom', scotland: 'united kingdom',
  uae: 'united arab emirates', russia: 'russia', 'south korea': 'south korea', korea: 'south korea', 'north korea': 'north korea',
  czechia: 'czechia', 'czech republic': 'czechia', holland: 'netherlands', 'the netherlands': 'netherlands', turkey: 'turkey', türkiye: 'turkey',
  'ivory coast': "côte d'ivoire", burma: 'myanmar', 'bosnia': 'bosnia and herz.', 'dominican republic': 'dominican rep.', drc: 'dem. rep. congo', congo: 'congo',
};

let lastKey = null, lastSet = [];
/** The countries named in a comma-separated list (as drawn shapes). */
export function countriesNamed(list) {
  if (!data || !list) return [];
  if (list === lastKey) return lastSet;
  const out = [];
  for (const raw of list.split(',')) {
    const k = raw.trim().toLowerCase();
    if (!k) continue;
    const c = data.byName.get(ALIASES[k] || k) || data.countries.find((x) => x.key.startsWith(k));
    if (c && !out.includes(c)) out.push(c);
  }
  lastKey = list;
  lastSet = out;
  return out;
}

/** Places to pick from: [name, country, lat, lon]. Anything else can be typed as coordinates. */
export const PLACES = [
  // India
  ['New Delhi', 'India', 28.6139, 77.209], ['Mumbai', 'India', 19.076, 72.8777], ['Bengaluru', 'India', 12.9716, 77.5946], ['Chennai', 'India', 13.0827, 80.2707],
  ['Kolkata', 'India', 22.5726, 88.3639], ['Hyderabad', 'India', 17.385, 78.4867], ['Pune', 'India', 18.5204, 73.8567], ['Ahmedabad', 'India', 23.0225, 72.5714],
  ['Jaipur', 'India', 26.9124, 75.7873], ['Udaipur', 'India', 24.5854, 73.7125], ['Jodhpur', 'India', 26.2389, 73.0243], ['Jaisalmer', 'India', 26.9157, 70.9083],
  ['Agra', 'India', 27.1767, 78.0081], ['Varanasi', 'India', 25.3176, 82.9739], ['Rishikesh', 'India', 30.0869, 78.2676], ['Amritsar', 'India', 31.634, 74.8723],
  ['Chandigarh', 'India', 30.7333, 76.7794], ['Shimla', 'India', 31.1048, 77.1734], ['Manali', 'India', 32.2432, 77.1892], ['Leh', 'India', 34.1526, 77.5771],
  ['Srinagar', 'India', 34.0837, 74.7973], ['Goa', 'India', 15.2993, 74.124], ['Kochi', 'India', 9.9312, 76.2673], ['Munnar', 'India', 10.0889, 77.0595],
  ['Lucknow', 'India', 26.8467, 80.9462], ['Indore', 'India', 22.7196, 75.8577], ['Bhopal', 'India', 23.2599, 77.4126], ['Guwahati', 'India', 26.1445, 91.7362],
  ['Darjeeling', 'India', 27.036, 88.2627], ['Gangtok', 'India', 27.3389, 88.6065], ['Port Blair', 'India', 11.6234, 92.7265], ['Mysuru', 'India', 12.2958, 76.6394],
  ['Pondicherry', 'India', 11.9416, 79.8083], ['Surat', 'India', 21.1702, 72.8311], ['Nagpur', 'India', 21.1458, 79.0882], ['Patna', 'India', 25.5941, 85.1376],
  ['Thiruvananthapuram', 'India', 8.5241, 76.9366], ['Visakhapatnam', 'India', 17.6868, 83.2185], ['Coimbatore', 'India', 11.0168, 76.9558], ['Ooty', 'India', 11.4102, 76.695],
  // South & East Asia
  ['Kathmandu', 'Nepal', 27.7172, 85.324], ['Colombo', 'Sri Lanka', 6.9271, 79.8612], ['Malé', 'Maldives', 4.1755, 73.5093], ['Dhaka', 'Bangladesh', 23.8103, 90.4125],
  ['Thimphu', 'Bhutan', 27.4728, 89.639], ['Karachi', 'Pakistan', 24.8607, 67.0011], ['Lahore', 'Pakistan', 31.5204, 74.3587], ['Bangkok', 'Thailand', 13.7563, 100.5018],
  ['Phuket', 'Thailand', 7.8804, 98.3923], ['Chiang Mai', 'Thailand', 18.7883, 98.9853], ['Singapore', 'Singapore', 1.3521, 103.8198], ['Kuala Lumpur', 'Malaysia', 3.139, 101.6869],
  ['Bali', 'Indonesia', -8.3405, 115.092], ['Jakarta', 'Indonesia', -6.2088, 106.8456], ['Hanoi', 'Vietnam', 21.0278, 105.8342], ['Ho Chi Minh City', 'Vietnam', 10.8231, 106.6297],
  ['Manila', 'Philippines', 14.5995, 120.9842], ['Hong Kong', 'China', 22.3193, 114.1694], ['Beijing', 'China', 39.9042, 116.4074], ['Shanghai', 'China', 31.2304, 121.4737],
  ['Taipei', 'Taiwan', 25.033, 121.5654], ['Seoul', 'South Korea', 37.5665, 126.978], ['Tokyo', 'Japan', 35.6762, 139.6503], ['Kyoto', 'Japan', 35.0116, 135.7681],
  ['Osaka', 'Japan', 34.6937, 135.5023], ['Siem Reap', 'Cambodia', 13.3671, 103.8448],
  // Middle East & Africa
  ['Dubai', 'UAE', 25.2048, 55.2708], ['Abu Dhabi', 'UAE', 24.4539, 54.3773], ['Doha', 'Qatar', 25.2854, 51.531], ['Riyadh', 'Saudi Arabia', 24.7136, 46.6753],
  ['Mecca', 'Saudi Arabia', 21.3891, 39.8579], ['Muscat', 'Oman', 23.588, 58.3829], ['Istanbul', 'Turkey', 41.0082, 28.9784], ['Cappadocia', 'Turkey', 38.6431, 34.8289],
  ['Tel Aviv', 'Israel', 32.0853, 34.7818], ['Cairo', 'Egypt', 30.0444, 31.2357], ['Marrakech', 'Morocco', 31.6295, -7.9811], ['Cape Town', 'South Africa', -33.9249, 18.4241],
  ['Johannesburg', 'South Africa', -26.2041, 28.0473], ['Nairobi', 'Kenya', -1.2921, 36.8219], ['Zanzibar', 'Tanzania', -6.1659, 39.2026], ['Lagos', 'Nigeria', 6.5244, 3.3792],
  ['Mauritius', 'Mauritius', -20.3484, 57.5522], ['Seychelles', 'Seychelles', -4.6796, 55.492],
  // Europe
  ['London', 'UK', 51.5074, -0.1278], ['Edinburgh', 'UK', 55.9533, -3.1883], ['Paris', 'France', 48.8566, 2.3522], ['Nice', 'France', 43.7102, 7.262],
  ['Amsterdam', 'Netherlands', 52.3676, 4.9041], ['Brussels', 'Belgium', 50.8503, 4.3517], ['Berlin', 'Germany', 52.52, 13.405], ['Munich', 'Germany', 48.1351, 11.582],
  ['Zurich', 'Switzerland', 47.3769, 8.5417], ['Interlaken', 'Switzerland', 46.6863, 7.8632], ['Vienna', 'Austria', 48.2082, 16.3738], ['Prague', 'Czechia', 50.0755, 14.4378],
  ['Budapest', 'Hungary', 47.4979, 19.0402], ['Rome', 'Italy', 41.9028, 12.4964], ['Venice', 'Italy', 45.4408, 12.3155], ['Florence', 'Italy', 43.7696, 11.2558],
  ['Milan', 'Italy', 45.4642, 9.19], ['Amalfi', 'Italy', 40.634, 14.6027], ['Barcelona', 'Spain', 41.3874, 2.1686], ['Madrid', 'Spain', 40.4168, -3.7038],
  ['Lisbon', 'Portugal', 38.7223, -9.1393], ['Porto', 'Portugal', 41.1579, -8.6291], ['Athens', 'Greece', 37.9838, 23.7275], ['Santorini', 'Greece', 36.3932, 25.4615],
  ['Dubrovnik', 'Croatia', 42.6507, 18.0944], ['Copenhagen', 'Denmark', 55.6761, 12.5683], ['Stockholm', 'Sweden', 59.3293, 18.0686], ['Oslo', 'Norway', 59.9139, 10.7522],
  ['Tromsø', 'Norway', 69.6492, 18.9553], ['Helsinki', 'Finland', 60.1699, 24.9384], ['Reykjavík', 'Iceland', 64.1466, -21.9426], ['Dublin', 'Ireland', 53.3498, -6.2603],
  ['Warsaw', 'Poland', 52.2297, 21.0122], ['Moscow', 'Russia', 55.7558, 37.6173],
  // Americas
  ['New York', 'USA', 40.7128, -74.006], ['Los Angeles', 'USA', 34.0522, -118.2437], ['San Francisco', 'USA', 37.7749, -122.4194], ['Las Vegas', 'USA', 36.1699, -115.1398],
  ['Chicago', 'USA', 41.8781, -87.6298], ['Miami', 'USA', 25.7617, -80.1918], ['Seattle', 'USA', 47.6062, -122.3321], ['Washington, D.C.', 'USA', 38.9072, -77.0369],
  ['Boston', 'USA', 42.3601, -71.0589], ['Austin', 'USA', 30.2672, -97.7431], ['Grand Canyon', 'USA', 36.1069, -112.1129], ['Honolulu', 'USA', 21.3069, -157.8583],
  ['Anchorage', 'USA', 61.2181, -149.9003], ['Toronto', 'Canada', 43.6532, -79.3832], ['Vancouver', 'Canada', 49.2827, -123.1207], ['Banff', 'Canada', 51.1784, -115.5708],
  ['Montreal', 'Canada', 45.5017, -73.5673], ['Mexico City', 'Mexico', 19.4326, -99.1332], ['Cancún', 'Mexico', 21.1619, -86.8515], ['Havana', 'Cuba', 23.1136, -82.3666],
  ['Bogotá', 'Colombia', 4.711, -74.0721], ['Lima', 'Peru', -12.0464, -77.0428], ['Machu Picchu', 'Peru', -13.1631, -72.545], ['Rio de Janeiro', 'Brazil', -22.9068, -43.1729],
  ['São Paulo', 'Brazil', -23.5505, -46.6333], ['Buenos Aires', 'Argentina', -34.6037, -58.3816], ['Santiago', 'Chile', -33.4489, -70.6693], ['Patagonia', 'Argentina', -50.3379, -72.2648],
  // Oceania
  ['Sydney', 'Australia', -33.8688, 151.2093], ['Melbourne', 'Australia', -37.8136, 144.9631], ['Brisbane', 'Australia', -27.4698, 153.0251], ['Perth', 'Australia', -31.9505, 115.8605],
  ['Cairns', 'Australia', -16.9186, 145.7781], ['Auckland', 'New Zealand', -36.8485, 174.7633], ['Queenstown', 'New Zealand', -45.0312, 168.6626], ['Fiji', 'Fiji', -17.7134, 178.065],
];

export function findPlace(name) {
  const k = String(name || '').trim().toLowerCase();
  return PLACES.find((p) => p[0].toLowerCase() === k) || null;
}
