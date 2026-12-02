import json,sys,math; sys.path.insert(0,'.')
from common import *
fp=json.load(open(P+'fairplay.json')); yrs=json.load(open(P+'jra_years.json'))
fp['藤田伸二']=[y for y in fp['藤田伸二'] if y!=2006]  # 規定により除外（記事の注記）
el={}
for n,yy in yrs.items():
    el[n]=[int(y) for y,v in yy.items() if 1986<=int(y)<=2025 and v['flat_w']+v['jump_w']>=30]
from collections import defaultdict
tot=defaultdict(int); aw=defaultdict(int)
for n,ys in el.items():
    for y in ys:
        tot[y]+=1; aw[y]+= y in fp.get(n,[])
p={y:aw[y]/tot[y] for y in tot}
out={}
for n,ys in el.items():
    if not ys: continue
    O=sum(y in fp.get(n,[]) for y in ys); E=sum(p[y] for y in ys); V=sum(p[y]*(1-p[y]) for y in ys)
    z=(O-E)/math.sqrt(V) if V>0 else 0
    out[n]=dict(eligible=len(ys),awards=O,expected=round(E,2),z=round(z,2))
json.dump(out,open(P+'fp_score.json','w'),ensure_ascii=False)
print({y:round(p[y],2) for y in sorted(p)})
L=sorted(out.items(),key=lambda kv:kv[1]['z'])
for k,v in L:
    if v['eligible']>=5 and (v['z']<=-1.5 or v['z']>=1.5): print(k,v)
