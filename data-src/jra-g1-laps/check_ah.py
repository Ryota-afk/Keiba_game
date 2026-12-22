"""JRAの勝ちタイム・距離・馬場を、優駿達の蹄跡（手元のjson.gz）と突き合わせる。"""
import gzip, json, sys, glob, os, re
R = json.load(open(sys.argv[1]))
AH = {}
for p in glob.glob('/home/user/Keiba_game/data-src/ahonoora/*.json.gz'):
    for x in json.load(gzip.open(p)):
        AH.setdefault(x.get('date'), []).append(x)


def ts(s):
    s = (s or '').lstrip('R')
    m = re.fullmatch(r'(?:(\d+):)?(\d+\.\d)', s)
    return round(int(m.group(1) or 0) * 60 + float(m.group(2)), 1) if m else None


def norm(n):
    return re.sub(r'[\s　]', '', n or '')


n = ok = 0
miss = []
diff = []
for r in R:
    w = [h for h in r['horses'] if h['place'] == '1']
    if not w or not r.get('date'):
        continue
    cands = AH.get(r['date'], [])
    hit = None
    for x in cands:
        e = [e for e in x['entries'] if e['pos'].startswith('1')]
        if e and norm(e[0]['name']) == norm(w[0]['name']):
            hit = (x, e[0])
    if not hit:
        miss.append(f"{r['key']}{r['year']}")
        continue
    n += 1
    x, e = hit
    t = ts(e['timeOrMargin'])
    probs = []
    if t != w[0]['timeSec']:
        probs.append(f"time {t} vs {w[0]['timeSec']}")
    if x.get('distance') != r.get('distance'):
        probs.append(f"dist {x.get('distance')} vs {r.get('distance')}")
    if x.get('track') != r.get('going'):
        probs.append(f"going {x.get('track')} vs {r.get('going')}")
    if probs:
        diff.append(f"{r['key']}{r['year']}: " + '; '.join(probs))
    else:
        ok += 1
print(f'照合できた {n}本 / 全項目一致 {ok}本 / 照合できない {len(miss)}本')
print('照合できない:', ' '.join(miss))
print('食い違い:'); print('\n'.join(diff))
