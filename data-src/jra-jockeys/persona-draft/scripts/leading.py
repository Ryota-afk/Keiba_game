import json,re,csv,sys
sys.path.insert(0,'.')
from clean import strip_templates
P='/tmp/claude-0/-home-user/8710e87f-1c8d-5dd1-beac-9ef7f5207b91/scratchpad/persona/'
c=json.load(open(P+'wiki_misc.json'))['リーディングジョッキー']
i=c.find('=== 中央競馬 ==='); j=c.find('=== 地方競馬 ==='); t=c[i:j]
t=re.sub(r'<ref[^>/]*/>','',t); t=re.sub(r'<ref[^>]*>.*?</ref>','',t,flags=re.S)
def lab(x):
    x=x.strip(); x=re.sub(r'\[\[(?:[^\]|]*\|)?([^\]]*)\]\]',r'\1',x); return x
rows=[]
for blk in t.split('|-')[1:]:
    blk=blk.strip()
    if not blk.startswith('|'): continue
    cells=[x for x in blk.lstrip('|').split('||')]
    if len(cells)<10: continue
    y=re.search(r'(\d{4})',cells[0]).group(1)
    jra=[lab(x) for x in cells[1:4]]; kt=[lab(x) for x in cells[4:7]]; ks=[lab(x) for x in cells[7:10]]
    def nm(x): return re.sub(r'\(\d+\)','',x).strip()
    kw=kt[2]; sw=ks[2]
    kb="'''" in kw; sb="'''" in sw
    kwn=int(re.sub(r"\D","",kw) or 0); swn=int(re.sub(r"\D","",sw) or 0)
    if kb and not sb: top,w='関東',kwn
    elif sb and not kb: top,w='関西',swn
    else: top,w=('関東',kwn) if kwn>=swn else ('関西',swn)
    first=nm(kt[0]) if top=='関東' else nm(ks[0])
    rows.append(dict(year=int(y),first=first,wins=w,east=nm(kt[0]),east_wins=kwn,west=nm(ks[0]),west_wins=swn,jra_award=nm(jra[0]),jra_award_wins=re.sub(r'\D','',jra[2])))
rows=[r for r in rows if 1972<=r['year']<=2024]
url='https://ja.wikipedia.org/wiki/%E3%83%AA%E3%83%BC%E3%83%87%E3%82%A3%E3%83%B3%E3%82%B0%E3%82%B8%E3%83%A7%E3%83%83%E3%82%AD%E3%83%BC'
with open(P+'leading.csv','w',newline='') as f:
    w=csv.writer(f); w.writerow(['年','1位（全国の勝ち数）','勝ち数','関東1位','関東の勝ち数','関西1位','関西の勝ち数','JRA賞最多勝利騎手（1987年〜）','JRA賞の勝ち数（2010年〜の記載のみ）','出典URL','注記'])
    for r in rows:
        note='1位＝関東1位と関西1位のうち記事で太字の方（全国の勝ち数1位）'
        if r['jra_award'] and r['jra_award']!=r['first']: note+='／JRA賞の欄と全国1位が違う'
        w.writerow([r['year'],r['first'],r['wins'],r['east'],r['east_wins'],r['west'],r['west_wins'],r['jra_award'],r['jra_award_wins'],url,note])
print(len(rows)); 
for r in rows: 
    if r['year']>=2008 or r['jra_award'] and r['jra_award']!=r['first']: print(r)
