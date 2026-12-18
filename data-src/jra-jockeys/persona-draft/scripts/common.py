import json,csv,gzip,re
OUT='/tmp/claude-0/-home-user/8710e87f-1c8d-5dd1-beac-9ef7f5207b91/scratchpad/jockeys/out/'
P='/tmp/claude-0/-home-user/8710e87f-1c8d-5dd1-beac-9ef7f5207b91/scratchpad/persona/'
def targets():
    rows=list(csv.DictReader(gzip.open('/home/user/Keiba_game/data-src/jra-jockeys/jockeys_graded_winners.csv.gz','rt')))
    return [r for r in rows if r['区分'] in ('JRA','地方・海外→JRA移籍','外国（JRA通年免許）')]
_w=None
def wiki():
    global _w
    if _w is None: _w=json.load(open(OUT+'wiki_pages.json'))
    return _w
def page(r):
    w=wiki(); t=r['Wikipedia記事']; n=r['騎手（正規の名前）']
    for k in (t,n):
        if k and w.get(k) and w[k].get('content') and (not t or w[k].get('title')==t):
            return w[k]
    return None
