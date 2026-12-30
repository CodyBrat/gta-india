"""Downloads the CC0 HDRIs, PBR textures and props from Poly Haven into public/assets."""
import json, os, urllib.request, concurrent.futures as cf
H = {'User-Agent': 'asset-fetch/1.0'}
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'assets')
HDRI = {'sunset': 'qwantani_sunset_puresky', 'day': 'kloofendal_48d_partly_cloudy_puresky', 'night': 'qwantani_night_puresky', 'overcast': 'kloofendal_overcast_puresky'}
TEX = {'asphalt': 'asphalt_02', 'paving': 'concrete_pavers_02', 'plaster': 'painted_plaster_wall', 'grime': 'worn_plaster_wall',
       'stone': 'large_sandstone_blocks_01', 'grass': 'sparse_grass', 'concrete': 'concrete_floor_worn_001', 'sand': 'red_sand', 'promenade': 'square_concrete_pavers'}
HEIGHT = ('asphalt', 'paving', 'promenade') # for parallax occlusion mapping
MODELS = ['jacaranda_tree', 'coast_rocks_05']
def get(u): return urllib.request.urlopen(urllib.request.Request(u, headers=H), timeout=120).read()
def files(a): return json.loads(get('https://api.polyhaven.com/files/' + a))
def save(u, *p):
    p = os.path.join(OUT, *p)
    if os.path.exists(p): return os.path.getsize(p)
    os.makedirs(os.path.dirname(p), exist_ok=True); b = get(u); open(p, 'wb').write(b); return len(b)
jobs = []
def hdri(n, a):
    f = files(a); return n, save(f['hdri']['2k']['hdr']['url'], 'hdri', n + '.hdr')
def tex(n, a):
    f = files(a); s = 0
    for k, o in (('Diffuse', 'color'), ('nor_gl', 'normal'), ('arm', 'arm')):
        if k in f: s += save(f[k]['1k']['jpg']['url'], 'tex', n + '_' + o + '.jpg')
        else: print('missing', a, k, list(f))
    if n in HEIGHT: s += save(f['Displacement']['1k']['jpg']['url'], 'tex', n + '_height.jpg')
    return n, s
if __name__ == '__main__':
    with cf.ThreadPoolExecutor(8) as ex:
        r = [ex.submit(hdri, *i) for i in HDRI.items()] + [ex.submit(tex, *i) for i in TEX.items()]
        for x in r: 
            try: print(*x.result())
            except Exception as e: print('ERR', e)
