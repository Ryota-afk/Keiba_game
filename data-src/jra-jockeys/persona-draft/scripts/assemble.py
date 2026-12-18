import json,sys,re,csv,math,statistics
sys.path.insert(0,'.')
from common import *
T=targets()
cum=json.load(open(P+'jra_cum.json')); yrs=json.load(open(P+'jra_years.json')); tsu=json.load(open(P+'wiki_tsu.json'))
fps=json.load(open(P+'fp_score.json'))
# manual totals from article text (not infobox)
MAN={'北橋修二':4616,'湯浅三郎':1450,'大和田稔':2464,'沢峰次':1020,'安藤正敏':2473,'福永甲':1914,'佐野清広':2702}
MANSRC={'北橋修二':'騎手通算4616戦587勝','湯浅三郎':'騎手成績は1450戦161勝','大和田稔':'騎手成績は中央競馬通算2464戦316勝','沢峰次':'騎手成績は中央競馬通算1020戦127勝','安藤正敏':'騎手成績は2473戦272勝','福永甲':'騎手として通算1914戦140勝','佐野清広':'騎手成績はJRA通算2702戦206勝'}
PENALTY={('岩田康誠','+1'),('福永祐一','+1'),('河内洋','-1'),('柴田政人','-1'),('戸崎圭太','-1'),('村本善之','-1'),('木幡巧也','+2'),('川須栄彦','+2'),('栗田伸一','+1'),('野平祐二','-1'),('藤井勘一郎','-1')}
codes={}
for line in open(P+'codes.tsv'):
    if line.startswith('#') or not line.strip(): continue
    n,f,v,ev,idx,note=(line.rstrip('\n').split('\t')+[''])[:6]
    codes.setdefault(n,[]).append(dict(field=f,value=v,ev=ev,idx=idx,note=note))
def firstyear(r,c):
    if r['区分']=='JRA': return int(r['JRAデビュー年'])
    m=re.search(r'^\|\s*初\s*=\s*\D*?(\d{4})',c,re.M)
    return int(m.group(1)) if m else int(r['JRAデビュー年'])
rec=[]
for r in T:
    n=r['騎手（正規の名前）']; p=page(r); c=p['content'] if p else ''
    deb=int(r['JRAデビュー年']); active=r['現役'].startswith('現役'); ret=int(r['JRA引退年']) if r['JRA引退年'] else 2026
    Yj=ret-deb+1; f0=firstyear(r,c); Yt=ret-f0+1
    rides=None; rsrc=None
    if n in cum and 'JRA合計' in cum[n]: rides=cum[n]['JRA合計']['rides']; rsrc='JRA公式・累計成績'
    elif n in tsu and tsu[n]['rides']: rides=tsu[n]['rides']; rsrc='Wikipedia・騎手の表「通」'
    elif n in MAN: rides=MAN[n]; rsrc='Wikipedia本文「'+MANSRC[n]+'」'
    yy=yrs.get(n,{})
    peak=max(((v['flat_r']+v['jump_r']),int(y)) for y,v in yy.items()) if yy else None
    rec.append(dict(r=r,n=n,active=active,deb=deb,ret=ret,Yj=Yj,f0=f0,Yt=Yt,rides=rides,rsrc=rsrc,R=(rides/Yj if rides else None),peak=peak,title=(p['title'] if p else '')))
# percentiles
def pct(vals,x):
    lo=sum(1 for v in vals if v<x); eq=sum(1 for v in vals if v==x)
    return (lo+0.5*eq)/len(vals)
allY=[x['Yt'] for x in rec]
def cohort(y): return min(max((y//10)*10,1950),2020)
for x in rec:
    pY=pct(allY,x['Yt'])
    x['pY']=max(pY,0.5) if x['active'] else pY
    if x['R'] is not None:
        coh=[z['R'] for z in rec if z['R'] is not None and cohort(z['deb'])==cohort(x['deb'])]
        x['pR']=pct(coh,x['R']); x['coh_n']=len(coh)
    else: x['pR']=None
    ps=[v for v in (x['pY'],x['pR']) if v is not None]
    x['physnum']=sum(ps)/len(ps)
LV={'+2':2,'+1':1,'-1':-1,'-2':-2}
def parse_sd(v):
    out={}
    for part in v.split(','):
        m=re.match(r'(.)([+-]\d)',part)
        out[m.group(1)]=int(m.group(2))
    return out
SMAP={'逃':'逃げ','先':'先行','差':'差し','追':'追込'}
DMAP={'短':'短距離','マ':'マイル','中':'中距離','長':'長距離'}
def deltas(units,keys):
    raw={k:{2:4,1:2,-1:-2,-2:-4}.get(units.get(k,0),0) for k in keys}
    if not any(raw.values()): return None
    m=sum(raw.values())/len(raw)
    return {k:round(raw[k]-m,1) for k in keys}
rows=[]
for x in rec:
    n=x['n']; cs=codes.get(n,[])
    fs=fps.get(n); hasfp=fs and fs['eligible']>=5
    bold_codes=[]; bsum=0
    for cc in cs:
        if cc['field']!='bold': continue
        pen=(n,cc['value']) in PENALTY
        if pen and hasfp: continue
        bsum+=LV[cc['value']]; bold_codes.append(cc)
    fpc=0
    if hasfp:
        if fs['z']<=-1.5: fpc=1
        elif fs['z']>=1.5: fpc=-1
    btot=max(-3,min(3,bsum+fpc))
    has_bold=bool(bold_codes) or fpc!=0
    dokyo=55+10*btot
    psum=sum(LV[cc['value']] for cc in cs if cc['field']=='phys'); psum=max(-2,min(2,psum))
    tairyoku=max(5,min(99,round(35+45*x['physnum'])+10*psum))
    su={}; du={}
    for cc in cs:
        if cc['field']=='style':
            for k,v in parse_sd(cc['value']).items(): su[k]=su.get(k,0)+v
        if cc['field']=='dist':
            for k,v in parse_sd(cc['value']).items(): du[k]=du.get(k,0)+v
    sd=deltas({k:max(-2,min(2,v)) for k,v in su.items()},['逃','先','差','追'])
    dd=deltas({k:max(-2,min(2,v)) for k,v in du.items()},['短','マ','中','長'])
    def ev(field):
        L=[cc for cc in cs if cc['field']==field]
        src=lambda cc: ('Wikipedia「'+cc['idx'].split(':')[0]+'」' if ':' in cc['idx'] else 'Wikipedia「'+x['title']+'」')
        def one(cc):
            t=f"{cc['value']}「{cc['ev']}」（{src(cc)}）"
            if cc['note']: t+=f"［{cc['note']}］"
            if field=='bold' and (n,cc['value']) in PENALTY and hasfp: t+='［制裁の記述：フェアプレー賞の数字があるので点に入れない］'
            return t
        return ' ／ '.join(one(cc) for cc in L[:2]) + (f' ほか{len(L)-2}件' if len(L)>2 else '')
    fptext=(f"JRAフェアプレー賞 {fs['awards']}回／対象になりうる年（JRA30勝以上）{fs['eligible']}年・期待{fs['expected']}回・z={fs['z']}（Wikipedia「フェアプレー賞」＋JRA公式の年度別成績）" if fs else '')
    phys_ev=f"現役{ x['Yt']}年（{x['f0']}〜{x['ret'] if not x['active'] else '現役'}）"
    if x['R'] is not None: phys_ev+=f"／JRA通算{x['rides']}騎乗÷{x['Yj']}年＝年{round(x['R'])}騎乗（{x['rsrc']}）"
    if x['peak']: phys_ev+=f"／最多の年{x['peak'][0]}騎乗（{x['peak'][1]}年・JRA公式の年度別成績・1986年以降）"
    pev=ev('phys')
    rows.append({
      '騎手':n,'区分':x['r']['区分'],'Wikipedia記事':x['title'] or '（記事なし）',
      '度胸':dokyo,'度胸の段（−3〜+3）':btot,'度胸の記述の点':bsum,'フェアプレー賞の点':fpc,
      '度胸の根拠':ev('bold'),'フェアプレー賞の数字':fptext,'度胸の記述なし':'' if bold_codes else '記述なし',
      '体力':tairyoku,'体力の数の点（0〜1）':round(x['physnum'],3),'長さの順位（0〜1）':round(x['pY'],3),'騎乗量の順位（同じ年代・0〜1）':(round(x['pR'],3) if x['pR'] is not None else ''),'体力の記述の点':psum,
      '体力の根拠（数字）':phys_ev,'体力の根拠（記述）':pev,'体力の記述なし':'' if pev else '記述なし','騎乗量の数字なし':'' if x['R'] is not None else '騎乗数なし（年数だけ）',
      '戦法の差（逃/先/差/追・段）':('/'.join(f"{sd[k]:+.1f}" for k in ['逃','先','差','追']) if sd else ''),'戦法の根拠':ev('style'),'戦法の記述なし':'' if sd else '記述なし',
      '距離の差（短/マ/中/長・段）':('/'.join(f"{dd[k]:+.1f}" for k in ['短','マ','中','長']) if dd else ''),'馬場の差（芝/ダ）':'','距離・馬場の根拠':ev('dist'),'距離・馬場の記述なし':'' if dd else '記述なし',
      '参考（換算しない記述）':ev('note'),
      '_active':x['active'],'_Yt':x['Yt'],'_R':x['R']})
json.dump(rows,open(P+'persona_rows.json','w'),ensure_ascii=False)
cols=[k for k in rows[0] if not k.startswith('_')]
with open(P+'persona.csv','w',newline='') as f:
    w=csv.DictWriter(f,fieldnames=cols,extrasaction='ignore'); w.writeheader(); w.writerows(rows)
print(len(rows))
from collections import Counter
print('度胸',Counter(r['度胸'] for r in rows))
print('bold text',sum(1 for r in rows if not r['度胸の記述なし']),'fp',sum(1 for r in rows if r['フェアプレー賞の点']!=0),'any',sum(1 for r in rows if r['度胸']!=55 or r['度胸の記述点' if False else '度胸の記述の点']!=0))
print('style',sum(1 for r in rows if r['戦法の差（逃/先/差/追・段）']),'dist',sum(1 for r in rows if r['距離の差（短/マ/中/長・段）']),'phystext',sum(1 for r in rows if r['体力の根拠（記述）']),'norides',sum(1 for r in rows if r['騎乗量の数字なし']))
t=[r['体力'] for r in rows]; print('体力',min(t),statistics.median(t),max(t),round(statistics.mean(t),1),round(statistics.pstdev(t),1))
